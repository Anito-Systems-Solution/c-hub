#!/usr/bin/env node
// The shared agent-metrics parser (#298, plan #297). It reads one Claude Code transcript (JSONL, main session or
// sub-agent) and returns one metrics record: turns, context, tokens and dollars by type, tool calls per turn,
// polling, tool-result size by tool family, sub-agents, and what was spent past 120k and 150k of context.
//
// Claude Code writes one line per content block, so one API reply shows up as several `assistant` lines that
// repeat the same usage. Everything here is counted once per `message.id`, or the totals come out 1.6–2× high.
// A claude-code-action execution file (`.json`) is read by execution.mjs (#299).
//
//   node scripts/agent-metrics/parse.mjs <transcript.jsonl | execution.json> [--subagents <dir>] [--json]
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const SCHEMA_VERSION = 1;
const PRICES = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "prices.json"), "utf8"));
const THRESHOLDS = { "120k": 120_000, "150k": 150_000 };
const TOKEN_TYPES = ["input", "cacheWrite5m", "cacheWrite1h", "cacheRead", "output"];
// Tool-result tokens are estimated from text length; transcripts don't carry a per-result token count.
const CHARS_PER_TOKEN = 4;

/** Parses a transcript file, plus its sub-agents (`<transcript>/subagents/` unless `subagentsDir` is given). */
export function parseTranscript(file, { subagentsDir } = {}) {
  const record = summarise(readLines(file), basename(file));
  const dir = subagentsDir ?? join(dirname(file), basename(file, ".jsonl"), "subagents");
  return withSubagents(record, existsSync(dir) ? subagentsFromDir(dir) : []);
}

/** Adds the sub-agents (`{ id, agentType, lines: { records, skipped } }`) and the session's total to a record. */
export function withSubagents(record, subagents) {
  record.subagents = subagents.length ? subagentSummary(subagents) : emptySubagents();
  record.total = { cost: round(record.cost.total + record.subagents.cost) };
  return record;
}

/** The transcript's records. A half-written last line (the session is still running) is skipped, not an error. */
function readLines(file) {
  const lines = readFileSync(file, "utf8")
    .split("\n")
    .filter((line) => line.trim());
  const partial = lines.length > 0 && !lines.at(-1).trimEnd().endsWith("}");
  const complete = partial ? lines.slice(0, -1) : lines;
  const records = complete.map((line, i) => {
    try {
      return JSON.parse(line);
    } catch (error) {
      throw new Error(`${file} record ${i + 1} is not JSON; is this a Claude Code transcript?`, { cause: error });
    }
  });
  return { records, skipped: partial ? 1 : 0 };
}

export function summarise({ records, skipped }, source) {
  const turns = collectTurns(records);
  const seenCommands = new Set();
  for (const turn of turns) {
    turn.cost = priceTurn(turn);
    turn.dollars = turn.cost?.total ?? 0;
    turn.polling = turn.calls.length > 0 && turn.calls.map((call) => isPolling(call, seenCommands)).every(Boolean);
  }
  return {
    schema: SCHEMA_VERSION,
    source,
    sessionId: records.find((r) => r.sessionId)?.sessionId ?? null,
    models: unique(turns.map((t) => t.model)),
    effort: unique(turns.map((t) => t.effort).filter(Boolean)),
    turns: turns.length,
    context: { start: turns[0]?.context ?? 0, peak: Math.max(0, ...turns.map((t) => t.context)) },
    tokens: sumTypes(turns, (t) => t.tokens),
    cost: roundAll({ ...sumTypes(turns, (t) => t.cost ?? zero()), total: spend(turns).cost }),
    unpricedTurns: turns.filter((t) => t.cost === null).length,
    toolCalls: toolCallShape(turns),
    polling: spend(turns.filter((t) => t.polling)),
    toolResultTokens: toolResultTokens(records, new Map(turns.flatMap((t) => t.calls.map((c) => [c.id, c])))),
    pastContext: Object.fromEntries(
      Object.entries(THRESHOLDS).map(([key, limit]) => [key, spend(turns.filter((t) => t.context >= limit))]),
    ),
    compactions: records.filter((r) => r.type === "system" && r.subtype === "compact_boundary").length,
    skippedLines: skipped,
  };
}

const sumTypes = (turns, pick) =>
  Object.fromEntries(TOKEN_TYPES.map((type) => [type, turns.reduce((sum, t) => sum + pick(t)[type], 0)]));
const spend = (turns) => roundAll({ turns: turns.length, cost: turns.reduce((sum, t) => sum + t.dollars, 0) });

function toolCallShape(turns) {
  const perTurn = { 0: 0, 1: 0, 2: 0, "3+": 0 };
  for (const turn of turns) perTurn[turn.calls.length >= 3 ? "3+" : turn.calls.length] += 1;
  return {
    total: turns.reduce((sum, t) => sum + t.calls.length, 0),
    perTurn,
    singleCallShare: turns.length ? round(perTurn[1] / turns.length, 3) : 0,
  };
}

/** One entry per API reply: the lines sharing a `message.id`, with usage taken once and tool calls gathered. */
function collectTurns(records) {
  const byId = new Map();
  for (const r of records.filter(isApiReply)) {
    const { message } = r;
    const turn = byId.get(message.id) ?? { model: message.model, effort: r.effort ?? null, calls: [] };
    byId.set(message.id, turn);
    turn.usage = message.usage; // every line repeats the same usage; the last one is the final word
    turn.calls.push(...toolUses(message.content));
  }
  return [...byId.values()].map(withTokens);
}

/** A line of a real API reply: the harness's own `<synthetic>` replies carry no usage worth counting. */
export const isApiReply = (r) =>
  r.type === "assistant" && Boolean(r.message?.id && r.message.usage) && r.message.model !== "<synthetic>";

export const toolUses = (content) =>
  (Array.isArray(content) ? content : [])
    .filter((b) => b.type === "tool_use")
    .map((b) => ({ id: b.id, name: b.name, input: b.input ?? {} }));

function withTokens(turn) {
  const u = turn.usage;
  const write = u.cache_creation_input_tokens ?? 0;
  const split = u.cache_creation;
  const tokens = {
    input: u.input_tokens ?? 0,
    cacheWrite5m: split ? (split.ephemeral_5m_input_tokens ?? 0) : write,
    cacheWrite1h: split?.ephemeral_1h_input_tokens ?? 0,
    cacheRead: u.cache_read_input_tokens ?? 0,
    output: u.output_tokens ?? 0,
  };
  return { ...turn, tokens, context: tokens.input + write + tokens.cacheRead, fast: u.speed === "fast" };
}

function priceTurn(turn) {
  const model = PRICES.models[turn.model];
  if (!model) return null;
  const rates = model.longPrompt && turn.context > model.longPrompt.aboveTokens ? model.longPrompt : model;
  const multiplier = turn.fast ? (model.fastMultiplier ?? 1) : 1;
  const cost = { total: 0 };
  for (const type of TOKEN_TYPES) {
    cost[type] = (turn.tokens[type] * rates[type] * multiplier) / 1_000_000;
    cost.total += cost[type];
  }
  return cost;
}

/** Waiting turns: `sleep`, `gh run watch`, a repeated `gh run view/list`, or a background-wait / status tool. */
function isPolling(call, seenCommands) {
  if (/(^|__)(t3_background_wait|task_status)$/.test(call.name)) return true;
  if (call.name !== "Bash") return false;
  const segments = commandSegments(call.input.command);
  if (segments.some((s) => /^sleep\b/.test(s) || /^gh run watch\b/.test(s))) return true;
  const runQuery = segments.find((s) => /^gh run (view|list)\b/.test(s));
  if (!runQuery) return false;
  const repeat = seenCommands.has(runQuery);
  seenCommands.add(runQuery);
  return repeat;
}

/** The commands of a shell line, without `cd …` steps and leading `VAR=value` assignments. */
function commandSegments(command) {
  return String(command ?? "")
    .split(/&&|\|\||;|\|/)
    .map((s) => s.trim().replace(/^(\w+=\S*\s+)+/, ""))
    .filter((s) => s && !/^cd\b/.test(s));
}

const BASH_FAMILIES = [
  ["bash:gh-issue", /^gh issue\b/],
  ["bash:gh-pr", /^gh pr\b/],
  ["bash:gh-run", /^gh run\b/],
  ["bash:git", /^git\b/],
  ["bash:cat-sed-head", /^(cat|sed|head|tail)\b/],
  ["bash:grep-rg", /^(grep|rg)\b/],
  ["bash:pnpm", /^pnpm\b/],
];

const TOOL_FAMILIES = { Read: "Read", Grep: "Grep", Agent: "Agent", Task: "Agent" };

function toolFamily(call) {
  if (!call) return "other";
  if (call.name === "Bash") {
    const first = commandSegments(call.input.command)[0] ?? "";
    return BASH_FAMILIES.find(([, pattern]) => pattern.test(first))?.[0] ?? "bash:other";
  }
  if (call.name.startsWith("mcp__")) return "mcp";
  return TOOL_FAMILIES[call.name] ?? "other";
}

function toolResultTokens(records, toolNames) {
  const families = {};
  for (const r of records) {
    if (r.type !== "user" || !Array.isArray(r.message?.content)) continue;
    for (const block of r.message.content) {
      if (block.type !== "tool_result") continue;
      const family = toolFamily(toolNames.get(block.tool_use_id));
      families[family] = (families[family] ?? 0) + Math.ceil(textLength(block.content) / CHARS_PER_TOKEN);
    }
  }
  return Object.fromEntries(Object.entries(families).sort(([, a], [, b]) => b - a));
}

function textLength(content) {
  if (typeof content === "string") return content.length;
  if (!Array.isArray(content)) return 0;
  return content.reduce((sum, part) => sum + (typeof part.text === "string" ? part.text.length : 0), 0);
}

/** A transcript folder's sub-agents: `agent-<id>.jsonl`, with the agent type in `agent-<id>.meta.json`. */
function subagentsFromDir(dir) {
  return readdirSync(dir)
    .filter((name) => /^agent-.+\.jsonl$/.test(name))
    .sort()
    .map((name) => {
      const metaFile = join(dir, name.replace(/\.jsonl$/, ".meta.json"));
      const meta = existsSync(metaFile) ? JSON.parse(readFileSync(metaFile, "utf8")) : {};
      return {
        id: name.replace(/^agent-|\.jsonl$/g, ""),
        agentType: meta.agentType ?? null,
        lines: readLines(join(dir, name)),
      };
    });
}

function subagentSummary(subagents) {
  const list = subagents.map(({ id, agentType, lines }) => {
    const own = summarise(lines, id);
    return {
      id,
      agentType,
      models: own.models,
      turns: own.turns,
      cost: own.cost.total,
      peakContext: own.context.peak,
      resumed: promptCount(lines.records) > 1,
    };
  });
  return {
    count: list.length,
    turns: list.reduce((sum, a) => sum + a.turns, 0),
    cost: round(list.reduce((sum, a) => sum + a.cost, 0)),
    resumed: list.filter((a) => a.resumed).length,
    resumedCost: round(list.filter((a) => a.resumed).reduce((sum, a) => sum + a.cost, 0)),
    list,
  };
}

/** Real prompts in a transcript: user lines with text, not tool results and not harness-injected (`isMeta`). */
function promptCount(records) {
  return records.filter((r) => {
    if (r.type !== "user" || r.isMeta) return false;
    const content = r.message?.content;
    return typeof content === "string" || (Array.isArray(content) && content.some((c) => c.type === "text"));
  }).length;
}

const emptySubagents = () => ({ count: 0, turns: 0, cost: 0, resumed: 0, resumedCost: 0, list: [] });

const zero = () => Object.fromEntries(TOKEN_TYPES.map((t) => [t, 0]));
const unique = (values) => [...new Set(values)];
const round = (n, places = 6) => Math.round(n * 10 ** places) / 10 ** places;
const roundAll = (o) =>
  Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === "number" ? round(v) : v]));

function formatSummary(r) {
  const money = (n) => `$${n.toFixed(2)}`;
  return [
    `${r.source}  ${r.models.join(", ") || "no model"}${r.effort.length ? `  effort ${r.effort.join("/")}` : ""}`,
    `turns ${r.turns}  context start ${r.context.start}  peak ${r.context.peak}`,
    `cost ${money(r.cost.total)}  (sub-agents ${money(r.subagents.cost)}, total ${money(r.total.cost)})`,
    `polling turns ${r.polling.turns} (${money(r.polling.cost)})  single-call turns ${Math.round(r.toolCalls.singleCallShare * 100)}%`,
    `past 120k ${r.pastContext["120k"].turns} turns (${money(r.pastContext["120k"].cost)})  past 150k ${r.pastContext["150k"].turns} turns (${money(r.pastContext["150k"].cost)})`,
    `sub-agents ${r.subagents.count}, resumed ${r.subagents.resumed}`,
  ].join("\n");
}

async function main(argv) {
  const args = [...argv];
  const json = args.includes("--json");
  const at = args.indexOf("--subagents");
  const subagentsDir = at >= 0 ? args[at + 1] : undefined;
  const file = args.find((a, i) => !a.startsWith("--") && (at < 0 || i !== at + 1));
  if (!file) {
    process.stderr.write(
      "Usage: node scripts/agent-metrics/parse.mjs <transcript.jsonl | execution.json> [--subagents <dir>] [--json]\n",
    );
    return 2;
  }
  if (!existsSync(file)) {
    process.stderr.write(`No transcript at ${file}. Pass the path of a Claude Code session .jsonl file.\n`);
    return 1;
  }
  // Imported here, once this module has finished loading: execution.mjs builds on its exports.
  const { parseExecution } = await import("./execution.mjs");
  const record = file.endsWith(".json") ? parseExecution(file) : parseTranscript(file, { subagentsDir });
  process.stdout.write(json ? `${JSON.stringify(record, null, 2)}\n` : `${formatSummary(record)}\n`);
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1])
  void main(process.argv.slice(2)).then((code) => (process.exitCode = code)); // no top-level await: see main
