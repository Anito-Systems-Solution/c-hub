// A stand-in for `gh` that serves recorded output instead of calling GitHub (format in
// tests/fixtures/recorded/github/merge-on-green/README.md). GH_RECORDING names the recording; each call is appended
// to GH_CALLS as one JSON line with its command line, its GH_TOKEN and any `--body-file -` body read from stdin.
import { appendFileSync, readFileSync } from "node:fs";

const line = process.argv.slice(2).join(" ");
const body = line.includes("--body-file -") ? readFileSync(0, "utf8") : undefined;
appendFileSync(process.env.GH_CALLS, `${JSON.stringify({ line, token: process.env.GH_TOKEN, body })}\n`);

const recording = JSON.parse(readFileSync(process.env.GH_RECORDING, "utf8"));
const matches = (key) =>
  new RegExp(
    `^${key
      .split("*")
      .map(RegExp.escape ?? escape)
      .join(".*")}$`,
  ).test(line);
function escape(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
const key = Object.keys(recording).find(matches);
if (key === undefined) {
  process.stderr.write(`fake gh: no recorded output for: gh ${line}\n`);
  process.exit(1);
}
const out = recording[key];
if (out?.exitCode) {
  process.stderr.write(out.stderr);
  process.exit(out.exitCode);
}
process.stdout.write(typeof out === "string" ? out : JSON.stringify(out));
