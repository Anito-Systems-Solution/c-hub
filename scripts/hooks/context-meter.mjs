#!/usr/bin/env node
// The context meter (#304, plan #297): a Claude Code PostToolUse hook that tells the session when to hand off.
// A written "hand off at 120k" rule was passed by 20 of 28 sessions; this puts the number in front of the model.
//
// After each tool call it reads the session's latest API reply from the transcript (the metrics parser's
// `isApiReply`, and the same context sum) and, the first time context crosses a line, adds a note to the model's
// context: at 110k "finish this step, then hand off", at 140k "hand off now". It speaks once per line crossed,
// so it costs nothing below 110k and one short note per line above it. A compaction drops the context below the
// line again, and the next crossing speaks again.
//
// Registered in .claude/settings.json. Input: the hook's JSON on stdin (`session_id`, `transcript_path`).
// Output: `{ hookSpecificOutput: { hookEventName: "PostToolUse", additionalContext } }`, or nothing.
// It never fails a tool call: any error means it stays silent.
import { closeSync, existsSync, fstatSync, mkdirSync, openSync, readFileSync, readSync, writeFileSync } from "node:fs";
import { Buffer } from "node:buffer";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { isApiReply } from "../agent-metrics/parse.mjs";

const LINES = [
  {
    at: 110_000,
    say: (k) =>
      `Context meter: ${k}k of the 150k cap. Finish the step you're on, then hand off: post a \`## Handoff\` ` +
      "comment on the issue, launch the next session and stop (docs/agents/sessions.md). Don't start a new slice.",
  },
  {
    at: 140_000,
    say: (k) =>
      `Context meter: ${k}k of the 150k cap. Hand off now: post the \`## Handoff\` comment on the issue, ` +
      "launch the next session and stop (docs/agents/sessions.md). Do no other work in this session.",
  },
];
/** The context one API reply was sent with, summed as parse.mjs does: fresh input, cache writes, cache reads. */
const contextOf = (u) =>
  (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0);
// Only the end of the transcript matters, and transcripts reach tens of megabytes.
const TAIL_BYTES = 512 * 1024;

/** The context of the transcript's latest real API reply, or null when it has none yet. */
function latestContext(transcriptPath) {
  for (const line of tail(transcriptPath).split("\n").reverse()) {
    if (!line.trim()) continue;
    let record;
    try {
      record = JSON.parse(line);
      // eslint-disable-next-line chub/silent-catch -- the tail's first line is cut and its last may be half-written
    } catch {
      continue;
    }
    if (isApiReply(record) && !record.isSidechain) return contextOf(record.message.usage);
  }
  return null;
}

function tail(file) {
  const fd = openSync(file, "r");
  try {
    const size = fstatSync(fd).size;
    const length = Math.min(size, TAIL_BYTES);
    const buffer = Buffer.alloc(length);
    readSync(fd, buffer, 0, length, size - length);
    return buffer.toString("utf8");
  } finally {
    closeSync(fd);
  }
}

/** How many lines `context` is past (0, 1 or 2). */
const levelOf = (context) => LINES.filter((line) => context >= line.at).length;

/**
 * The note for this tool call, or null. `last` is the level already spoken for this session; the caller stores
 * the returned `level` so each line is said once until the context falls below it again.
 */
function meter(context, last = 0) {
  const level = context === null ? last : levelOf(context);
  const note = level > last ? LINES[level - 1].say(Math.floor(context / 1000)) : null;
  return { level, note };
}

const stateFile = (dir, sessionId) => join(dir, `${String(sessionId).replace(/[^\w-]/g, "_")}.json`);

/** Runs the hook on one stdin payload; returns the hook's stdout (empty when it has nothing to say). */
function run(payload, { stateDir = join(tmpdir(), "chub-context-meter") } = {}) {
  const { session_id: sessionId, transcript_path: transcript } = payload;
  if (!sessionId || !transcript || !existsSync(transcript)) return "";
  const file = stateFile(stateDir, sessionId);
  const last = existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")).level ?? 0) : 0;
  const { level, note } = meter(latestContext(transcript), last);
  if (level !== last) {
    mkdirSync(stateDir, { recursive: true });
    writeFileSync(file, JSON.stringify({ level }));
  }
  if (!note) return "";
  return JSON.stringify({ hookSpecificOutput: { hookEventName: "PostToolUse", additionalContext: note } });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    const output = run(JSON.parse(readFileSync(0, "utf8")), {
      stateDir: process.env.CONTEXT_METER_STATE_DIR || undefined,
    });
    if (output) process.stdout.write(`${output}\n`);
    // eslint-disable-next-line chub/silent-catch -- a broken meter must never block the session's work
  } catch {
    // stay silent
  }
}
