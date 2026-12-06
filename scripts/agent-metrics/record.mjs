#!/usr/bin/env node
// The autopilot's metrics record (#299, plan #297) and its `context_overrun` Signal (ADR 0028).
//
//   record   --execution-file <f> --issue <n> --run <id> [--effort <e>] [--model <m>] [--step <s>] [--outcome <o>]
//            stdout the `cost.json` record: the old fields (issue, run_id, effort, total_cost_usd, step) and the
//            parser's metrics. `model` is the one the build was started with (the model test, AE-12), else the
//            first the transcript names. An unreadable execution file still gives the old fields, with cost 0 (exit 0).
//   overrun  --record <cost.json> --ticket <ticket.md> --run-url <url>
//            stdout the overrun comment when the peak passed 150k or the session compacted, else nothing (exit 0).
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { fileURLToPath } from "node:url";
import { log } from "../autopilot-github.mjs";
import { parseExecution } from "./execution.mjs";

export const CONTEXT_CAP = 150_000;
export const OVERRUN_MARKER = "<!-- autopilot:context_overrun -->";

/** The run's record. `total_cost_usd` stays the action's own figure, which old readers and the spend cap use. */
export function autopilotRecord(executionFile, { issue, runId, effort, model, step, outcome }) {
  const base = { issue, run_id: runId, ...(step ? { step } : {}), effort: effort ?? null, model: model ?? null };
  let text;
  let metrics;
  try {
    text = readFileSync(executionFile, "utf8");
    metrics = parseExecution(executionFile);
  } catch (error) {
    log.warn("autopilot.metrics.missing", { file: executionFile, reason: error.message });
    return { ...base, total_cost_usd: 0, outcome: outcome ?? null, metrics_error: error.message };
  }
  return {
    ...base,
    total_cost_usd: resultCost(text) ?? metrics.total.cost,
    schema: metrics.schema,
    model: model ?? metrics.models[0] ?? null,
    models: metrics.models,
    start_context: metrics.context.start,
    peak_context: metrics.context.peak,
    compactions: metrics.compactions,
    turns: metrics.turns,
    tokens: metrics.tokens,
    cost_by_type: metrics.cost,
    tool_calls: metrics.toolCalls,
    polling: metrics.polling,
    past_context: metrics.pastContext,
    subagents: metrics.subagents,
    outcome: outcome ?? null,
  };
}

function resultCost(text) {
  const messages = JSON.parse(text);
  const result = messages.findLast((m) => m?.type === "result");
  return typeof result?.total_cost_usd === "number" ? result.total_cost_usd : null;
}

/** The Ticket's own estimate, from its `## Context budget` section ("About 70k", or a table's Total row), or null. */
export function contextEstimate(ticketText) {
  const section = /^##\s+Context budget\s*$([\s\S]*?)(?=^##\s|(?![\s\S]))/im.exec(ticketText)?.[1] ?? "";
  // A table of items ends with a **Total** row; its first number is the estimate, not the first item's.
  const total = section.split("\n").find((line) => /\btotal\b/i.test(line)) ?? section;
  const match = /(\d+(?:\.\d+)?)\s*k\b/i.exec(total);
  return match ? Math.round(Number(match[1]) * 1000) : null;
}

/** The `context_overrun` comment, or null when the run stayed under the cap and never compacted. */
export function overrunComment(record, ticketText, runUrl) {
  const peak = record.peak_context ?? 0;
  const compactions = record.compactions ?? 0;
  if (peak <= CONTEXT_CAP && compactions === 0) return null;
  const estimate = contextEstimate(ticketText);
  const ratio = estimate ? ` (${(peak / estimate).toFixed(1)}× the estimate)` : "";
  return [
    OVERRUN_MARKER,
    `Autopilot run on #${record.issue} went past the ${CONTEXT_CAP / 1000}k context cap (ADR 0028).`,
    "",
    `Peak: ${peak} tokens${ratio}`,
    `Estimate: ${estimate ? `${estimate} tokens` : "none (the Ticket has no ## Context budget)"}`,
    `Compactions: ${compactions}`,
    `Run: ${runUrl}`,
    "",
  ].join("\n");
}

const USAGE = [
  "Usage:",
  "  node scripts/agent-metrics/record.mjs record --execution-file <f> --issue <n> --run <id> [--effort <e>] [--model <m>] [--step <s>] [--outcome <o>]",
  "  node scripts/agent-metrics/record.mjs overrun --record <cost.json> --ticket <ticket.md> --run-url <url>",
  "",
].join("\n");

const COMMANDS = {
  record: {
    needs: ["execution-file", "issue", "run"],
    run: (values) => {
      const { effort, model, step, outcome } = values;
      const record = autopilotRecord(values["execution-file"], {
        ...{ effort, model, step, outcome },
        issue: Number(values.issue),
        runId: values.run,
      });
      return `${JSON.stringify(record, null, 2)}\n`;
    },
  },
  overrun: {
    needs: ["record", "ticket", "run-url"],
    run: (values) => {
      const record = JSON.parse(readFileSync(values.record, "utf8"));
      return overrunComment(record, readFileSync(values.ticket, "utf8"), values["run-url"]) ?? "";
    },
  },
};

const OPTIONS = ["execution-file", "issue", "run", "effort", "model", "step", "outcome", "record", "ticket", "run-url"];

function main(argv) {
  const [name, ...rest] = argv;
  const options = Object.fromEntries(OPTIONS.map((option) => [option, { type: "string" }]));
  const { values } = parseArgs({ args: rest, options });
  const command = COMMANDS[name];
  if (!command || command.needs.some((option) => !values[option])) {
    process.stderr.write(USAGE);
    return 2;
  }
  process.stdout.write(command.run(values));
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1])
  process.exitCode = main(process.argv.slice(2));
