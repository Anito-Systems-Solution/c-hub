import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { expect, test } from "vitest";
import { ghReplay } from "./gh-replay.js";
import { jsonLines, repoRoot } from "./repo-fixture.js";

// The sweep carrying out its plan: reads from a recording (--from), writes through a `gh` that replays GitHub's
// answers to the machine user's token, which has only the `repo` scope (#279).
const recordings = join(repoRoot, "tests/fixtures/recorded/github/autopilot");
const NOW = "2026-12-05T16:30:00Z";

test("M0-15b/AC11 a conflicting sync PR is flagged with only the `repo` scope (#279, sad path)", () => {
  const gh = ghReplay(join(recordings, "gh-sweep-sync-conflict.json"));
  const result = spawnSync(
    "node",
    ["scripts/autopilot.mjs", "sweep", "--now", NOW, "--from", join(recordings, "sweep-sync-conflict.json")],
    {
      cwd: repoRoot,
      encoding: "utf8",
      env: { ...process.env, ...gh.env, AUTOPILOT_OWNER: "", GITHUB_REPOSITORY: "Anito-Systems-Solution/c-hub" },
    },
  );

  const logs = jsonLines(result.stderr);
  expect(logs.filter((line) => line.level === "error")).toEqual([]);
  expect(logs).toContainEqual(expect.objectContaining({ event: "autopilot.sweep.done", type: "flag-sync-conflict" }));
  // `gh pr edit` reads review requests' team and org fields, which need `read:org`: labels go through REST.
  const calls = gh.calls();
  expect(calls.map((call) => call.args[1])).not.toContain("edit");
  const label = calls.find((call) => call.args.includes("repos/Anito-Systems-Solution/c-hub/issues/274/labels"));
  expect(label?.args.slice(0, 3)).toEqual(["api", "-X", "POST"]);
  expect(JSON.parse(label?.input ?? "null")).toEqual({ labels: ["ready-for-human"] });
  const comment = calls.find((call) => call.args[0] === "pr" && call.args[1] === "comment");
  expect(comment?.args.join(" ")).toContain("@Anito-Systems-Solution this sync PR can't merge");
});
