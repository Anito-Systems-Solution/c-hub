// The `gh` the autopilot write tests put first on PATH (gh-replay.ts): the replay layer for scripts that write to
// GitHub through `gh` (verification.md §2). It answers each call from a recording and logs it, so a test sees both
// what the script asked GitHub to do and what GitHub answered.
//   GH_RECORDING  JSON object keyed by the command line without `gh` (arguments joined by spaces; a key ending in `*`
//                 matches by prefix). A string value is the command's stdout; `{"exit": n, "stderr": "…"}` is a refusal.
//   GH_CALLS      file each call is appended to, one JSON line `{"args": [...], "input": "…"}`
// A call with no recorded answer fails, so a script that changes what it sends fails its test instead of passing.
import { appendFileSync, readFileSync } from "node:fs";

const args = process.argv.slice(2);
const line = args.join(" ");
const input = readFileSync(0, "utf8");
appendFileSync(process.env.GH_CALLS, `${JSON.stringify({ args, input })}\n`);

const recording = JSON.parse(readFileSync(process.env.GH_RECORDING, "utf8"));
const key = Object.keys(recording).find((k) => k === line || (k.endsWith("*") && line.startsWith(k.slice(0, -1))));
const answer =
  key === undefined ? { exit: 1, stderr: `gh-replay: no recorded answer for: gh ${line}` } : recording[key];
if (typeof answer === "string") {
  process.stdout.write(answer);
} else {
  process.stderr.write(`${answer.stderr}\n`);
  process.exitCode = answer.exit;
}
