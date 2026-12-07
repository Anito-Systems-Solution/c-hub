import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { originRemote } from "../../src/workspaces/infra/git-remote.fs.js";

const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, stdio: "pipe" });

test("reads origin from a repo, whatever form the URL has", async () => {
  const repo = mkdtempSync(join(tmpdir(), "chub-git-"));
  git(repo, "init", "-q");
  expect(await originRemote(repo)).toBeUndefined();
  git(repo, "remote", "add", "origin", "git@github.com:sandbox-owner/sandbox-repo.git");
  expect(await originRemote(repo)).toBe("git@github.com:sandbox-owner/sandbox-repo.git");
});

test("a folder that isn't a repo has no origin", async () => {
  expect(await originRemote(mkdtempSync(join(tmpdir(), "chub-nogit-")))).toBeUndefined();
});
