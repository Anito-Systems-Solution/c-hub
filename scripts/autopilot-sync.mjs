// The sync PR's head commit (#273). Sync PRs squash, so the integration branch never contains main's own commits and
// git's merge base for the two stays at the first commit they shared: every sync would replay all of main since then
// and conflict with the copies the earlier syncs already carried. The head is built as a merge of main whose base is
// the main commit the last merged sync carried, so only main's new commits are applied. The sweep builds it through
// GitHub's API (autopilot-sweep-actions.mjs); a person resolving a sync by hand builds it in a local clone:
//
//   node scripts/autopilot-sync.mjs --dir <clone> --base <ref> --main <ref> [--last-synced <sha>] --branch <name>
//                                   [--title <message>]
//   stdout {"sha":"<head>"} (exit 0) | {"conflict":true} (exit 1): both sides changed the same lines since
//   --last-synced, so nothing was merged
import { execFileSync, spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { syncTitle } from "./autopilot-sweep-read.mjs";

/**
 * Builds `branch` as main merged into the integration branch. With an earlier sync, it starts from a commit with the
 * integration branch's tree whose parents are the integration branch and `lastSynced`, which records that main up to
 * `lastSynced` is already in; git's merge base for that commit and main is then `lastSynced`. The head's first parent
 * line holds the integration branch, so its PR can't conflict.
 *
 * git: { treeOf(sha), commit(tree, parents, message) -> sha, branch(name, sha), merge(name, head, message) ->
 * {sha} | {conflict: true, reason} }, where merge merges `head` into branch `name` with git's merge base, as
 * `POST /repos/{owner}/{repo}/merges` does. Returns the merge's result.
 */
export function buildSyncHead(git, { base, main, lastSynced, branch, title }) {
  const start = lastSynced
    ? git.commit(git.treeOf(base), [base, lastSynced], `${title}: main up to ${lastSynced} is already in`)
    : base;
  git.branch(branch, start);
  return git.merge(branch, main, title);
}

/** The git calls buildSyncHead needs, made in the local repo at `dir`. */
function localGit(dir) {
  const git = (...args) => execFileSync("git", args, { cwd: dir, encoding: "utf8" }).trim();
  const commit = (tree, parents, message) =>
    git("commit-tree", tree, ...parents.flatMap((parent) => ["-p", parent]), "-m", message);
  const branch = (name, sha) => git("update-ref", `refs/heads/${name}`, sha);
  const merge = (name, head, message) => {
    const merged = spawnSync("git", ["merge-tree", "--write-tree", `refs/heads/${name}`, head], {
      cwd: dir,
      encoding: "utf8",
    });
    if (merged.status !== 0) return { conflict: true, reason: merged.stdout.split("\n").slice(1).join("\n").trim() };
    const sha = commit(merged.stdout.split("\n")[0], [git("rev-parse", `refs/heads/${name}`), head], message);
    branch(name, sha);
    return { sha };
  };
  return { git, treeOf: (sha) => git("rev-parse", `${sha}^{tree}`), commit, branch, merge };
}

function cli(argv) {
  const { values } = parseArgs({
    args: argv,
    options: Object.fromEntries(
      ["dir", "base", "main", "last-synced", "branch", "title"].map((name) => [name, { type: "string" }]),
    ),
  });
  const local = localGit(values.dir);
  const result = buildSyncHead(local, {
    base: local.git("rev-parse", values.base),
    main: local.git("rev-parse", values.main),
    lastSynced: values["last-synced"] ? local.git("rev-parse", values["last-synced"]) : null,
    branch: values.branch,
    title: values.title ?? syncTitle(values.base),
  });
  console.log(JSON.stringify(result.conflict ? { conflict: true } : { sha: result.sha }));
  return result.conflict ? 1 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = cli(process.argv.slice(2));
