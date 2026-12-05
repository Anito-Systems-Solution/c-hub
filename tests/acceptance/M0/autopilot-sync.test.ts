import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { repoRoot } from "./repo-fixture.js";

const IDENTITY = { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" };

// A real local git repo; the sweep makes the same git calls through GitHub's API.
function repo() {
  const dir = mkdtempSync(join(tmpdir(), "chub-sync-"));
  const env = { ...process.env, ...IDENTITY };
  const git = (...args: string[]) => execFileSync("git", args, { cwd: dir, encoding: "utf8", env }).trim();
  git("init", "-q", "-b", "main");
  git("commit", "-q", "--allow-empty", "-m", "start");
  const commitFile = (branch: string, file: string, text: string) => {
    git("checkout", "-q", branch);
    writeFileSync(join(dir, file), text);
    git("add", file);
    git("commit", "-q", "-m", `${file} on ${branch}`);
    return git("rev-parse", "HEAD");
  };
  /** A squash merge: one new commit on `base` with the head's tree. */
  const squash = (base: string, head: string) => {
    const sha = git("commit-tree", `${head}^{tree}`, "-p", base, "-m", "squash");
    git("update-ref", `refs/heads/${base}`, sha);
  };
  const syncHead = (main: string, lastSynced: string | null, branch: string) => {
    const synced = lastSynced ? ["--last-synced", lastSynced] : [];
    const args = ["--dir", dir, "--base", "milestone", "--main", main, ...synced, "--branch", branch];
    const result = spawnSync("node", ["scripts/autopilot-sync.mjs", ...args], { cwd: repoRoot, encoding: "utf8", env });
    return { status: result.status, stdout: JSON.parse(result.stdout) as unknown };
  };
  return { dir, git, commitFile, squash, syncHead };
}

test("M0-15b/AC11 after a squash-merged sync, the next sync applies only main's new commits (#273)", () => {
  const { dir, git, commitFile, squash, syncHead } = repo();
  git("branch", "milestone");
  // The first sync carries a file main added; it is squash-merged, so the integration branch has no link to main.
  const synced = commitFile("main", "config.yml", "a: 1\n");
  expect(syncHead(synced, null, "sync/main-1").status).toBe(0);
  squash("milestone", "sync/main-1");
  commitFile("milestone", "ticket.md", "work\n");
  // main changes that file again: with git's own merge base, both sides added config.yml, an add/add conflict.
  const next = commitFile("main", "config.yml", "a: 2\n");
  expect(spawnSync("git", ["merge-tree", "--write-tree", "milestone", next], { cwd: dir }).status).toBe(1);

  const result = syncHead(next, synced, "sync/main-2");

  expect(result).toMatchObject({ status: 0, stdout: { sha: git("rev-parse", "sync/main-2") } });
  expect(git("diff", "--name-status", "milestone", "sync/main-2")).toBe("M\tconfig.yml");
  expect(git("show", "sync/main-2:config.yml")).toBe("a: 2");
  expect(git("show", "sync/main-2:ticket.md")).toBe("work");
  // The head contains the integration branch, so its PR can't conflict.
  expect(git("merge-base", "milestone", "sync/main-2")).toBe(git("rev-parse", "milestone"));
});

test("M0-15b/AC11 a real conflict since the last sync is reported, not merged (sad path)", () => {
  const { commitFile, git, syncHead } = repo();
  const synced = commitFile("main", "config.yml", "a: 1\n");
  git("branch", "milestone");
  commitFile("milestone", "config.yml", "a: milestone\n");
  const next = commitFile("main", "config.yml", "a: main\n");

  expect(syncHead(next, synced, "sync/main-2")).toEqual({ status: 1, stdout: { conflict: true } });
});
