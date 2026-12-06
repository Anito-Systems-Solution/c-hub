#!/usr/bin/env node
// The agent header gate (#306, plan #297): every `.claude/agents/*.md` file has a frontmatter block Claude Code can
// load. A broken header makes an agent silently disappear from the Agent tool, and an alias model (`opus`) or no
// model at all runs the sub-agent on the parent's model. So: valid YAML frontmatter, a `name` that matches the file,
// a `description`, a full model ID, known tool names and skills that exist, and no unknown fields.
// Usage: node scripts/check-agents.mjs [--dir <agents folder>] [--format=json]
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { parseDocument } from "yaml";

const { values } = parseArgs({
  options: { dir: { type: "string", default: ".claude/agents" }, format: { type: "string", default: "text" } },
});
const isJson = values.format === "json";
const ROOT = resolve(import.meta.dirname, "..");
const AGENTS_DIR = resolve(ROOT, values.dir);
const SKILLS_DIR = join(ROOT, ".claude/skills");

/** The frontmatter fields Claude Code reads for a subagent. Anything else is a typo. */
const FIELDS = new Set([
  "name",
  "description",
  "model",
  "tools",
  "disallowedTools",
  "skills",
  "color",
  "permissionMode",
  "maxTurns",
  "mcpServers",
  "hooks",
  "memory",
  "background",
  "effort",
  "isolation",
  "initialPrompt",
]);
const TOOLS = new Set([
  "Agent",
  "AskUserQuestion",
  "Bash",
  "Edit",
  "Glob",
  "Grep",
  "LSP",
  "Monitor",
  "MultiEdit",
  "NotebookEdit",
  "Read",
  "SendMessage",
  "Skill",
  "Task",
  "TaskStop",
  "TodoWrite",
  "ToolSearch",
  "WebFetch",
  "WebSearch",
  "Write",
]);
// A full model ID, such as claude-sonnet-5-5 or claude-haiku-4-5-20251001; never an alias like `sonnet` or `inherit`.
const MODEL_ID = /^claude-(opus|sonnet|haiku|fable)-\d+(-\d+)?(-\d{8})?$/;
const NAME = /^[a-z][a-z0-9-]*$/;

const log = (level, event, fields) =>
  console.log(JSON.stringify({ time: new Date().toISOString(), level, module: "scripts", event, ...fields }));

/** The frontmatter as an object, or a string saying why it can't be read. */
function frontmatter(text) {
  const match = /^---\n([\s\S]*?)\n---\n/.exec(text);
  if (!match) return "no frontmatter: the file must start with a --- block";
  const doc = parseDocument(match[1]);
  const [error] = doc.errors;
  if (error) return `frontmatter is not valid YAML: ${error.message.split("\n")[0] ?? ""}`;
  const data = doc.toJS();
  return data !== null && typeof data === "object" && !Array.isArray(data) ? data : "frontmatter is not a mapping";
}

/** A tools value as a list of names: Claude Code takes a comma-separated string or a YAML list. */
const toolList = (value) =>
  (Array.isArray(value) ? value.map(String) : String(value).split(/,(?![^(]*\))/))
    .map((tool) => tool.trim())
    .filter(Boolean);

function checkName(name, file) {
  const expected = basename(file, ".md");
  if (typeof name !== "string" || !NAME.test(name)) return ["name must be lowercase-kebab"];
  return name === expected ? [] : [`name "${name}" doesn't match the file name "${expected}"`];
}

function checkModel(model) {
  if (typeof model === "string" && MODEL_ID.test(model)) return [];
  return [`model must be a full model ID such as claude-sonnet-5-5 (got ${JSON.stringify(model)})`];
}

function checkTools(data) {
  return ["tools", "disallowedTools"]
    .filter((field) => data[field] !== undefined)
    .flatMap((field) =>
      toolList(data[field])
        .filter((tool) => {
          const base = tool.replace(/\(.*\)$/, "");
          return !TOOLS.has(base) && !base.startsWith("mcp__");
        })
        .map((tool) => `unknown tool "${tool}" in ${field}`),
    );
}

function checkSkills(skills) {
  if (skills === undefined) return [];
  if (!Array.isArray(skills)) return ["skills must be a list"];
  return skills
    .map(String)
    .filter((skill) => !existsSync(join(SKILLS_DIR, skill, "SKILL.md")))
    .map((skill) => `unknown skill "${skill}"`);
}

/** The reasons one agent file would fail to load or run on the wrong model; [] when it's fine. */
function checkAgent(file, raw) {
  const text = raw.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
  const data = frontmatter(text);
  if (typeof data === "string") return [data];
  const described = typeof data.description === "string" && data.description.trim() !== "";
  const body = text.replace(/^---\n[\s\S]*?\n---\n/, "").trim();
  return [
    ...Object.keys(data)
      .filter((field) => !FIELDS.has(field))
      .map((field) => `unknown field "${field}"`),
    ...checkName(data.name, file),
    ...(described ? [] : ["description is missing"]),
    ...checkModel(data.model),
    ...checkTools(data),
    ...checkSkills(data.skills),
    ...(body === "" ? ["the prompt body is empty"] : []),
  ];
}

function check() {
  // Claude Code loads agents from subfolders too, so every .md file below the folder counts.
  const files = existsSync(AGENTS_DIR)
    ? readdirSync(AGENTS_DIR, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile() && entry.name.endsWith(".md"))
        .map((entry) => join(entry.parentPath, entry.name))
    : [];
  const violations = files.flatMap((path) =>
    checkAgent(path, readFileSync(path, "utf8")).map((reason) => ({ path, reason })),
  );
  // A gate that checked nothing has proved nothing: a wrong --dir must not pass.
  if (files.length === 0) violations.push({ path: values.dir, reason: "no agent files found" });
  for (const violation of violations) {
    if (isJson) log("error", "agents.violation", { code: "CHUB_E_AGENT_HEADER", ...violation });
    else console.log(`✖ ${violation.path}: ${violation.reason}`);
  }
  const summary = { agents: files.length, violations: violations.length };
  if (isJson) log(violations.length > 0 ? "error" : "info", "agents.checked", summary);
  else console.log(`agents: ${summary.agents} files, ${summary.violations} violations`);
  return violations.length > 0 ? 1 : 0;
}

// exitCode rather than exit(), so stdout piped on macOS is flushed in full.
process.exitCode = check();
