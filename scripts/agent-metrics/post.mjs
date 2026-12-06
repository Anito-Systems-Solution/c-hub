#!/usr/bin/env node
// A chat session's metrics record (#300, plan #297), posted on the issue it worked on. GitHub stays the only
// record: the comment carries the record as `<!-- agent-metrics {json} -->` plus a 3-line summary for people,
// and `parseComment` reads it back for the scorecard. The autopilot writes `cost.json` instead (record.mjs).
//
//   node scripts/agent-metrics/post.mjs --issue <n> [--step close|handoff] [--transcript <f>] [--repo <r>] [--print]
//     posts the comment on issue <n>, or with --print writes the comment to stdout and posts nothing.
//   node scripts/agent-metrics/post.mjs [--transcript <f>]
//     no issue: writes the record to stdout, marked `unattributed` (the scorecard counts it in totals only).
//
// The transcript is --transcript, else $AGENT_METRICS_TRANSCRIPT, else this session's own:
// `$CLAUDE_CONFIG_DIR/projects/*/$CLAUDE_CODE_SESSION_ID.jsonl` (CLAUDE_CONFIG_DIR defaults to ~/.claude), with its
// `subagents/` folder. No transcript found is not an error: it says so on stderr, posts nothing and exits 0, so a
// close or a handoff never fails over metrics.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { fileURLToPath } from "node:url";
import { parseTranscript } from "./parse.mjs";

export const MARKER = "agent-metrics";
const COMMENT = new RegExp(`<!-- ${MARKER} (\\{[\\s\\S]*?\\}) -->`);

/** This session's transcript path, or null. `env` is process.env in real use. */
export function findTranscript(env = process.env) {
  if (env.AGENT_METRICS_TRANSCRIPT)
    return existsSync(env.AGENT_METRICS_TRANSCRIPT) ? env.AGENT_METRICS_TRANSCRIPT : null;
  const session = env.CLAUDE_CODE_SESSION_ID;
  if (!session) return null;
  const projects = join(env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude"), "projects");
  if (!existsSync(projects)) return null;
  for (const dir of readdirSync(projects)) {
    const file = join(projects, dir, `${session}.jsonl`);
    if (existsSync(file)) return file;
  }
  return null;
}

/** The chat record: the same field names as the autopilot's `cost.json` where they mean the same thing. */
export function chatRecord(metrics, { issue = null, step = null } = {}) {
  return {
    schema: metrics.schema,
    kind: "chat",
    issue,
    attribution: issue ? "issue" : "unattributed",
    step,
    session_id: metrics.sessionId,
    total_cost_usd: metrics.total.cost,
    model: metrics.models[0] ?? null,
    models: metrics.models,
    effort: metrics.effort,
    start_context: metrics.context.start,
    peak_context: metrics.context.peak,
    compactions: metrics.compactions,
    turns: metrics.turns,
    tokens: metrics.tokens,
    cost_by_type: metrics.cost,
    unpriced_turns: metrics.unpricedTurns,
    tool_calls: metrics.toolCalls,
    polling: metrics.polling,
    past_context: metrics.pastContext,
    tool_result_tokens: metrics.toolResultTokens,
    subagents: {
      ...metrics.subagents,
      list: metrics.subagents.list.map(({ agentType, models, turns, cost, peakContext, resumed }) => ({
        ...{ agentType, models, turns, cost, peakContext, resumed },
      })),
    },
  };
}

/** The issue comment. `>` is written as > inside the JSON, so no string in it can close the HTML comment. */
export function commentBody(record) {
  const json = JSON.stringify(record).replace(/>/g, "\\u003e");
  const money = (n) => `$${n.toFixed(2)}`;
  const k = (n) => `${Math.round(n / 1000)}k`;
  const sub = record.subagents;
  return [
    `<!-- ${MARKER} ${json} -->`,
    `**Session metrics** (${record.step ?? "session"}): ${money(record.total_cost_usd)} over ${record.turns} turns, ${record.models.join(", ") || "no model"}.`,
    `Context ${k(record.start_context)} at start, ${k(record.peak_context)} at peak, ${record.compactions} compactions; ${money(record.past_context["120k"].cost)} spent past 120k.`,
    `Sub-agents ${sub.count} (${money(sub.cost)}, ${sub.resumed} resumed); polling ${record.polling.turns} turns (${money(record.polling.cost)}).`,
    "",
  ].join("\n");
}

/** The record in a comment written by `commentBody`, or null when the comment has none. */
export function parseComment(body) {
  const match = COMMENT.exec(body ?? "");
  return match ? JSON.parse(match[1]) : null;
}

const USAGE =
  "Usage: node scripts/agent-metrics/post.mjs [--issue <n>] [--step close|handoff] [--transcript <f>] [--repo <r>] [--print]\n";

const OPTIONS = {
  issue: { type: "string" },
  step: { type: "string" },
  transcript: { type: "string" },
  repo: { type: "string" },
  print: { type: "boolean" },
};

/** The command line's options, or null (after printing the usage) when --issue isn't a number. */
function readOptions(argv) {
  const { values } = parseArgs({ args: argv, options: OPTIONS }); // an unknown option throws, naming it
  if (!values.issue || /^\d+$/.test(values.issue)) return values;
  process.stderr.write(`--issue ${values.issue} is not a number.\n${USAGE}`);
  return null;
}

/** Posts the comment on the record's issue, or writes it to stdout with --print. */
function deliver(record, { repo, print }) {
  const body = commentBody(record);
  if (print) return void process.stdout.write(body);
  const where = repo ? ["--repo", repo] : [];
  execFileSync("gh", ["issue", "comment", String(record.issue), ...where, "--body", body], {
    stdio: ["ignore", "ignore", "inherit"],
  });
  process.stdout.write(`Posted the session's metrics on #${record.issue} ($${record.total_cost_usd.toFixed(2)}).\n`);
}

function main(argv) {
  const values = readOptions(argv);
  if (!values) return 2;
  const transcript = values.transcript ?? findTranscript();
  if (!transcript || !existsSync(transcript)) {
    process.stderr.write("agent-metrics: no session transcript found, so no metrics record was made.\n");
    return 0;
  }
  const issue = values.issue ? Number(values.issue) : null;
  const record = chatRecord(parseTranscript(transcript), { issue, step: values.step ?? null });
  if (issue) deliver(record, values);
  else process.stdout.write(`${JSON.stringify(record, null, 2)}\n`);
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1])
  process.exitCode = main(process.argv.slice(2));
