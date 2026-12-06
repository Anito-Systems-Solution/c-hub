// The execution file claude-code-action writes (#299, plan #297): one JSON array of SDK messages, where the
// sub-agents' replies sit inline, tagged with the `parent_tool_use_id` of the Task call that started them.
// It gives the same metrics record as a Claude Code transcript (parse.mjs).
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { isApiReply, summarise, toolUses, withSubagents } from "./parse.mjs";

/** Parses an execution file: the main session's messages, and each sub-agent's by its Task call. */
export function parseExecution(file) {
  let messages;
  try {
    messages = JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    throw new Error(`${file} is not JSON; the run may have stopped while writing it.`, { cause: error });
  }
  if (!Array.isArray(messages)) throw new Error(`${file} is not a claude-code-action execution file (a JSON array).`);
  const main = messages.filter((m) => !m.parent_tool_use_id);
  const agentTypes = new Map(
    main.flatMap((m) => toolUses(m.message?.content).map((call) => [call.id, call.input.subagent_type ?? null])),
  );
  // Background shells and other tools tag their progress with a parent_tool_use_id too; only replies make an agent.
  const byParent = Map.groupBy(
    messages.filter((m) => m.parent_tool_use_id),
    (m) => m.parent_tool_use_id,
  );
  const subagents = [...byParent]
    .filter(([, records]) => records.some(isApiReply))
    .map(([id, records]) => ({ id, agentType: agentTypes.get(id) ?? null, lines: { records, skipped: 0 } }));
  return withSubagents(summarise({ records: main, skipped: 0 }, basename(file)), subagents);
}
