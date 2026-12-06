// M0-08a: installing chub's GitHub App creates the team's Workspace and its Projects, from recorded webhooks.
import { createHmac, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { expect, test } from "vitest";
import {
  github,
  TEST_SECRETS,
  useChub,
  useGithubProxy,
  waitFor,
  type Cassette,
  type Chub,
  type SandboxKind,
} from "../harness/index.js";

type LogLine = Record<string, unknown>;
type Skip = (note: string) => void;

const remote = "github.com/sandbox-owner/sandbox-repo";
const errorLines = (lines: LogLine[]) => lines.filter((line) => line.level === "error");
const withId = (lines: LogLine[], id: string) => lines.filter((line) => line.correlation_id === id);
const eventsOf = (lines: LogLine[]) => lines.map((line) => line.event);
const idOf = (response: Response) => response.headers.get("x-chub-correlation-id") ?? "";

/** Waits for `event` with this correlation id, then returns every server log line. */
function logsWith(chub: Chub, id: string, event: string): Promise<LogLine[]> {
  return waitFor(`${event} for ${id}`, () => chub.logs(), {
    until: (lines) => withId(lines, id).some((line) => line.event === event),
  });
}

const sign = (body: string, secret: string) => `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;

/** Posts one delivery straight to the server, for the scenarios that pick its id or its signature. */
function post(
  chub: Chub,
  delivery: { event: string; body: string; deliveryId: string; signature: string | undefined },
): Promise<Response> {
  const headers: Record<string, string> = {
    "content-type": "application/json",
    "x-github-event": delivery.event,
    "x-github-delivery": delivery.deliveryId,
    connection: "close",
  };
  if (delivery.signature !== undefined) headers["x-hub-signature-256"] = delivery.signature;
  return fetch(new URL("/v1/github/webhooks", chub.baseUrl), { method: "POST", headers, body: delivery.body });
}

const webhookUrl = (chub: Chub) => new URL("/v1/github/webhooks", chub.baseUrl).href;

/**
 * The scenarios replay cassettes recorded with `scripts/record-fixtures.sh workspaces` in Actions. Until a recording
 * exists, replay can't run them, so they say so and skip rather than pass on a hand-written stand-in.
 */
function skipUntilRecorded(skip: Skip, kind: SandboxKind, scenarioId: string): void {
  const path = github.cassettePath({ suite: "workspaces", kind, scenarioId });
  if (github.mode() === "replay" && !existsSync(path))
    skip(`no cassette at ${path}: dispatch record-fixtures.yml with suite=workspaces`);
}

/** AC1's delivery on each kind, which AC3 posts again and AC6 delivers while GitHub is down. */
const installed = new Map<SandboxKind, { deliveryId: string; body: string }>();

function installedOn(kind: SandboxKind, skip: Skip): { deliveryId: string; body: string } {
  const delivery = installed.get(kind);
  if (delivery === undefined) skip(`M0-08a/AC1 didn't deliver an installation on [${kind}]`);
  return delivery ?? { deliveryId: "", body: "" };
}

/** Each kind's run starts from empty tables, as if on a fresh database: both sandboxes' owners read `sandbox-owner`. */
const emptyTables = (chub: Chub) => {
  chub.db.execute("delete from projects; delete from workspaces; delete from webhook_deliveries");
};

const count = (chub: Chub, table: string) =>
  chub.db.query<{ n: number }>(`select count(*)::int as n from ${table}`)[0]?.n;

/** Rows in each of the feature's tables: Workspaces, Projects and processed deliveries. */
const counts = (chub: Chub) => ["workspaces", "projects", "webhook_deliveries"].map((table) => count(chub, table));

/** The sandbox repo's GitHub id, as `GET /installation/repositories` answered in the recording (none in live mode). */
function recordedRepoId(cassette: Cassette): number | undefined {
  const listed = cassette.interactions.find((interaction) => interaction.request.path === "/installation/repositories");
  const answer = listed?.response.body as { repositories?: { id: number; full_name: string }[] } | undefined;
  return answer?.repositories?.find((repo) => repo.full_name === "sandbox-owner/sandbox-repo")?.id;
}

/**
 * Recording takes the sandbox installation's own `created` delivery, which GitHub's log keeps for three days:
 * after that, the sandbox's owner reinstalls the test App on github.com before re-recording.
 */
const installationCreated = {
  events: ["installation"],
  actions: ["created"],
  since: new Date(0),
  installationOnly: true,
  limit: 1,
};

async function installs(kind: SandboxKind, skip: Skip): Promise<void> {
  skipUntilRecorded(skip, kind, "M0-08a-AC1");
  const chub = await useChub();
  emptyTables(chub);
  const responses = await github.deliverWebhooks(webhookUrl(chub), installationCreated);
  expect(responses.map((response) => response.status)).toEqual([200]);
  const id = idOf(responses[0] as Response);

  const workspaces = chub.db.query<{ id: string; status: string; installation_id: string }>(
    "select id, status, installation_id::text from workspaces where github_login = 'sandbox-owner'",
  );
  expect(workspaces).toEqual([expect.objectContaining({ status: "active" })]);
  const projects = chub.db.query<{ remote: string; github_repo_id: string; status: string }>(
    `select remote, github_repo_id::text, status from projects where workspace_id = '${workspaces[0]?.id ?? ""}'`,
  );
  const matching = projects.filter((project) => project.remote === remote);
  expect(matching).toHaveLength(1);
  const [sandboxRepo] = matching;
  expect(sandboxRepo).toMatchObject({ status: "active" });
  const { cassette } = (await useGithubProxy()).current;
  const recordedId = recordedRepoId(cassette);
  // Live mode keeps no recording, so only replay and record can name the repo's id.
  if (github.mode() !== "live") expect(sandboxRepo?.github_repo_id).toBe(String(recordedId));

  const lines = await logsWith(chub, id, "project.added");
  expect(eventsOf(withId(lines, id))).toEqual(
    expect.arrayContaining(["webhook.received", "workspace.created", "project.added"]),
  );
  expect(errorLines(lines)).toEqual([]);

  const replayed = (await useGithubProxy()).logs().find((line) => line.event === "webhook.replayed");
  const webhook = cassette.webhooks.find((recorded) => recorded.event === "installation");
  if (typeof replayed?.delivery === "string" && webhook !== undefined)
    installed.set(kind, { deliveryId: replayed.delivery, body: JSON.stringify(webhook.payload) });
}

async function processesOnce(kind: SandboxKind, skip: Skip): Promise<void> {
  const { deliveryId, body } = installedOn(kind, skip);
  const chub = await useChub();
  const before = counts(chub);
  const response = await post(chub, {
    event: "installation",
    body,
    deliveryId,
    signature: sign(body, TEST_SECRETS.webhookSecret),
  });
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ duplicate: true });
  expect(counts(chub)).toEqual(before);
  const lines = await logsWith(chub, idOf(response), "webhook.duplicate");
  expect(withId(lines, idOf(response))).toContainEqual(
    expect.objectContaining({ event: "webhook.duplicate", delivery_id: deliveryId }),
  );
}

async function followsRepos(kind: SandboxKind, skip: Skip): Promise<void> {
  skipUntilRecorded(skip, kind, "M0-08a-AC4");
  installedOn(kind, skip);
  const chub = await useChub();
  if (github.mode() === "record") await github.addAndRemoveSecondRepo(kind);
  const responses = await github.deliverWebhooks(webhookUrl(chub), {
    events: ["installation_repositories"],
    installationOnly: true,
    atLeast: 2,
  });
  expect(responses.map((response) => response.status)).toEqual([200, 200]);
  const [addedId, removedId] = responses.map(idOf);
  const added = (await logsWith(chub, addedId ?? "", "project.added")).find(
    (line) => line.correlation_id === addedId && line.event === "project.added",
  );
  const removed = (await logsWith(chub, removedId ?? "", "project.removed")).find(
    (line) => line.correlation_id === removedId && line.event === "project.removed",
  );
  expect(removed?.project_id).toBe(added?.project_id);
  expect(added?.remote).not.toBe(remote);
  const statuses = chub.db.query<{ remote: string; status: string }>("select remote, status from projects");
  expect(statuses).toContainEqual({ remote: added?.remote, status: "removed" });
  expect(statuses).toContainEqual({ remote, status: "active" });
}

async function keepsDataOnUninstall(kind: SandboxKind, skip: Skip): Promise<void> {
  skipUntilRecorded(skip, kind, "M0-08a-AC5");
  installedOn(kind, skip);
  const chub = await useChub();
  const projectsBefore = count(chub, "projects");
  if (github.mode() === "record") await github.uninstallApp(kind);
  const responses = await github.deliverWebhooks(webhookUrl(chub), {
    events: ["installation"],
    actions: ["deleted"],
    limit: 1,
    atLeast: 1,
  });
  expect(responses.map((response) => response.status)).toEqual([200]);
  const id = idOf(responses[0] as Response);
  const lines = await logsWith(chub, id, "workspace.status_changed");
  expect(withId(lines, id)).toContainEqual(
    expect.objectContaining({ event: "workspace.status_changed", from: "active", to: "uninstalled" }),
  );
  const workspaces = chub.db.query<{ status: string }>(
    "select status from workspaces where github_login = 'sandbox-owner'",
  );
  expect(workspaces).toEqual([{ status: "uninstalled" }]);
  expect(count(chub, "projects")).toBe(projectsBefore);
}

async function recoversFromGithubDown(kind: SandboxKind, skip: Skip): Promise<void> {
  // The redelivery replays AC1's recording, the same GitHub exchange as installing.
  skipUntilRecorded(skip, kind, "M0-08a-AC1");
  const { body } = installedOn(kind, skip);
  const chub = await useChub();
  emptyTables(chub);
  const delivery = {
    event: "installation",
    body,
    deliveryId: randomUUID(),
    signature: sign(body, TEST_SECRETS.webhookSecret),
  };

  // Nothing listens on port 1 inside the server's container: a real connection failure.
  await chub.reconfigure({ CHUB_GITHUB_API_URL: "http://127.0.0.1:1" });
  const failed = await post(chub, delivery);
  expect(failed.status).toBe(502);
  expect(await failed.json()).toMatchObject({
    error: { code: "CHUB_E_GITHUB_UNAVAILABLE", correlation_id: idOf(failed) },
  });
  expect(counts(chub)).toEqual([0, 0, 0]);
  const lines = await logsWith(chub, idOf(failed), "http.request.failed");
  expect(errorLines(withId(lines, idOf(failed)))).toContainEqual(
    expect.objectContaining({ error: expect.objectContaining({ code: "CHUB_E_GITHUB_UNAVAILABLE" }) as unknown }),
  );

  await chub.reconfigure({});
  if (github.mode() === "replay") {
    const cassettePath = github.cassettePath({ suite: "workspaces", kind, scenarioId: "M0-08a-AC1" });
    (await useGithubProxy()).begin({ suite: "workspaces", kind, scenarioId: "M0-08a-AC6", cassettePath });
  }
  const redelivered = await post(chub, delivery);
  expect(redelivered.status).toBe(200);
  expect(chub.db.query("select status from workspaces where github_login = 'sandbox-owner'")).toEqual([
    { status: "active" },
  ]);
  expect(chub.db.query(`select status from projects where remote = '${remote}'`)).toEqual([{ status: "active" }]);
}

test("M0-08a/AC2 A forged webhook is refused", async () => {
  const chub = await useChub();
  const before = counts(chub);
  const marker = `payload-${randomUUID()}`;
  const body = JSON.stringify({
    action: "created",
    installation: { id: 1, account: { id: 2, login: marker, type: "Organization" } },
  });
  const forged = await post(chub, {
    event: "installation",
    body,
    deliveryId: randomUUID(),
    signature: sign(body, "not-chub-s-webhook-secret"),
  });
  const unsigned = await post(chub, { event: "installation", body, deliveryId: randomUUID(), signature: undefined });
  for (const response of [forged, unsigned]) {
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({
      error: { code: "CHUB_E_WEBHOOK_SIGNATURE", correlation_id: idOf(response) },
    });
  }
  expect(counts(chub)).toEqual(before);
  expect(chub.db.query(`select id from workspaces where github_login = '${marker}'`)).toEqual([]);
  const lines = await logsWith(chub, idOf(unsigned), "webhook.rejected");
  const rejected = lines.filter((line) => line.event === "webhook.rejected");
  expect(rejected.map((line) => line.correlation_id)).toEqual([idOf(forged), idOf(unsigned)]);
  expect(JSON.stringify(lines)).not.toContain(marker);
});

github.describeEachSandbox("workspaces", (sandbox) => {
  test("M0-08a/AC1 Installing the App creates the Workspace and its Projects", ({ skip }) =>
    installs(sandbox.kind, skip));
  test("M0-08a/AC3 A repeated delivery is processed once", ({ skip }) => processesOnce(sandbox.kind, skip));
  test("M0-08a/AC4 Repos added and removed are reflected", ({ skip }) => followsRepos(sandbox.kind, skip));
  // AC6 before AC5: recording AC5 uninstalls the test App, and AC6's redelivery needs it installed.
  test("M0-08a/AC6 GitHub failing during installation is reported, and a redelivery recovers", ({ skip }) =>
    recoversFromGithubDown(sandbox.kind, skip));
  test("M0-08a/AC5 Uninstalling keeps the data", ({ skip }) => keepsDataOnUninstall(sandbox.kind, skip));
});
