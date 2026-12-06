import { expect, test } from "vitest";
import { PgWorkspaceStore } from "../../src/workspaces/infra/workspace-store.pg.js";
import { PgWebhookDeliveries } from "../../src/shared/webhook-deliveries.pg.js";
import { useFreshDatabase } from "../fixtures/database.js";

const database = useFreshDatabase();
const store = () => new PgWorkspaceStore(database().db);

let nextId = 1000;
function installation() {
  nextId += 1;
  return {
    githubAccountId: nextId,
    githubLogin: `Team-${String(nextId)}`,
    accountType: "Organization",
    installationId: nextId * 10,
  };
}
function repo(id: number, name = `repo-${String(id)}`) {
  return { githubRepoId: id, remote: `github.com/team/${name}`, defaultBranch: "main", isPrivate: true };
}

test("installing creates an active Workspace and one active Project per repo", async () => {
  const account = installation();
  const result = await store().install(account, [repo(1), repo(2)]);
  expect(result).toMatchObject({
    created: true,
    previousStatus: undefined,
    workspace: { ...account, status: "active" },
  });
  expect(result.added.map((project) => [project.githubRepoId, project.status])).toEqual([
    [1, "active"],
    [2, "active"],
  ]);
  expect(result.added.every((project) => project.workspaceId === result.workspace.id)).toBe(true);
});

test("replaying the same installation changes nothing", async () => {
  const account = installation();
  const first = await store().install(account, [repo(11)]);
  const again = await store().install(account, [repo(11)]);
  expect(again).toEqual({ workspace: first.workspace, created: false, previousStatus: "active", added: [] });
});

test("a repo removed then added again is the same Project, active again", async () => {
  const account = installation();
  const { workspace, added } = await store().install(account, [repo(21)]);
  const removed = await store().removeProjects(workspace, [21, 999_999]);
  expect(removed).toEqual([{ ...added[0], status: "removed" }]);
  expect(await store().removeProjects(workspace, [21])).toEqual([]);
  const back = await store().addProjects(workspace, [{ ...repo(21), defaultBranch: null }]);
  // installation_repositories payloads carry no default branch, so the known one is kept.
  expect(back).toEqual([{ ...added[0], status: "active" }]);
});

test("status changes keep the Workspace and its Projects, and report only real changes", async () => {
  const account = installation();
  const { workspace } = await store().install(account, [repo(31)]);
  const change = await store().setStatus(workspace, "uninstalled");
  expect(change).toEqual({ previousStatus: "active", workspace: { ...workspace, status: "uninstalled" } });
  expect(await store().setStatus(workspace, "uninstalled")).toBeUndefined();
  expect(await store().findByInstallation(account.installationId)).toMatchObject({ status: "uninstalled" });
  const reinstalled = await store().install(account, [repo(31)]);
  expect(reinstalled).toMatchObject({ created: false, previousStatus: "uninstalled", added: [] });
  expect(reinstalled.workspace.status).toBe("active");
});

test("a delivery is processed once: recorded after success, then known", async () => {
  const deliveries = new PgWebhookDeliveries(database().db);
  expect(await deliveries.isProcessed("d-1")).toBe(false);
  await deliveries.record("d-1", "installation");
  await deliveries.record("d-1", "installation");
  expect(await deliveries.isProcessed("d-1")).toBe(true);
});
