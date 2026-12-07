import { ChubError, createLogger } from "@chub/core";
import { expect, test } from "vitest";
import { type AccessLevel, type ProjectPermission } from "../../src/workspaces/domain/repo-permission.port.js";
import { ProjectAccess } from "../../src/workspaces/domain/repo-access.js";
import { PgAccessCache } from "../../src/workspaces/infra/access-cache.pg.js";
import { PgWorkspaceStore } from "../../src/workspaces/infra/workspace-store.pg.js";
import { useFreshDatabase } from "../fixtures/database.js";

const database = useFreshDatabase();

/** GitHub's answers by login, counting each question; `down` makes it fail. */
class FakePermissions implements ProjectPermission {
  asked = 0;
  down = false;
  constructor(public level: AccessLevel) {}
  levelFor(): Promise<AccessLevel> {
    this.asked += 1;
    if (this.down) return Promise.reject(new ChubError("CHUB_E_GITHUB_UNAVAILABLE"));
    return Promise.resolve(this.level);
  }
}

const quiet = createLogger({ module: "test", destination: { write: () => undefined } });

async function setup(options: { isPrivate?: boolean; level: AccessLevel }) {
  const { db } = database();
  const store = new PgWorkspaceStore(db);
  const n = Math.floor(Math.random() * 1e9);
  const { workspace, added } = await store.install(
    { githubAccountId: n, githubLogin: `team-${String(n)}`, accountType: "Organization", installationId: n },
    [
      {
        githubRepoId: n,
        remote: `github.com/team/r${String(n)}`,
        defaultBranch: "main",
        isPrivate: options.isPrivate ?? true,
      },
    ],
  );
  const person = await db
    .insertInto("people")
    .values({ github_user_id: n, login: `p${String(n)}`, name: null, avatar_url: "" })
    .returning("id")
    .executeTakeFirstOrThrow();
  const clock = { now: new Date("2026-01-01T00:00:00Z") };
  const permissions = new FakePermissions(options.level);
  const access = new ProjectAccess({
    permissions,
    cache: new PgAccessCache(db),
    workspaces: store,
    logger: quiet,
    now: () => clock.now,
  });
  const project = added[0];
  if (project === undefined) throw new Error("no project");
  return { access, permissions, clock, store, workspace, project, person: { id: person.id, login: `p${String(n)}` } };
}

test("an answer is reused for 5 minutes, then GitHub is asked again", async () => {
  const { access, permissions, clock, project, person } = await setup({ level: "write" });
  expect(await access.canWrite(person, project)).toBe(true);
  clock.now = new Date(clock.now.getTime() + 4 * 60_000 + 59_000);
  expect(await access.canRead(person, project)).toBe(true);
  expect(permissions.asked).toBe(1);
  clock.now = new Date(clock.now.getTime() + 2_000);
  permissions.level = "read";
  expect(await access.canWrite(person, project)).toBe(false);
  expect(permissions.asked).toBe(2);
});

test("a person with no access can neither read nor write", async () => {
  const { access, project, person } = await setup({ level: "none" });
  expect(await access.canRead(person, project)).toBe(false);
  expect(await access.canWrite(person, project)).toBe(false);
});

test("a public Project is readable without asking GitHub, but writing is asked", async () => {
  const { access, permissions, project, person } = await setup({ isPrivate: false, level: "read" });
  expect(await access.canRead(person, project)).toBe(true);
  expect(permissions.asked).toBe(0);
  expect(await access.canWrite(person, project)).toBe(false);
  expect(permissions.asked).toBe(1);
});

test("a removed Project and a Workspace that isn't active are never readable", async () => {
  const removed = await setup({ isPrivate: false, level: "write" });
  const [gone] = await removed.store.removeProjects(removed.workspace, [removed.project.githubRepoId]);
  expect(await removed.access.canRead(removed.person, gone ?? removed.project)).toBe(false);
  const suspended = await setup({ isPrivate: false, level: "write" });
  await suspended.store.setStatus(suspended.workspace, "suspended");
  expect(await suspended.access.canRead(suspended.person, suspended.project)).toBe(false);
});

test("GitHub being unavailable denies access with CHUB_E_GITHUB_UNAVAILABLE and caches nothing", async () => {
  const { access, permissions, project, person } = await setup({ level: "write" });
  permissions.down = true;
  await expect(access.canRead(person, project)).rejects.toMatchObject({ code: "CHUB_E_GITHUB_UNAVAILABLE" });
  permissions.down = false;
  expect(await access.canRead(person, project)).toBe(true);
  expect(permissions.asked).toBe(2);
});
