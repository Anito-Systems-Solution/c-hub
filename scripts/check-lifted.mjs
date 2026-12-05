#!/usr/bin/env node
// The LIFTED.md gate (ADR 0001, ADR 0025): every lifted file says where it came from in its header, LIFTED.md
// has a matching row, every vendored pack has its folder and licence, and NOTICE has one section per upstream.
// Usage: node scripts/check-lifted.mjs [--format=json]
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const isJson = process.argv.slice(2).includes("--format=json");
const LICENCES = ["MIT", "Apache-2.0", "EPL-2.0", "BSD-3-Clause", "ISC"];
const MODES = ["copy", "edit", "port"];
// Header key → Files-table column, in table order after the chub path.
const FIELDS = [
  ["lifted-from", "upstream"],
  ["lifted-path", "path"],
  ["lifted-commit", "commit"],
  ["lifted-licence", "licence"],
  ["lifted-mode", "mode"],
];
const COMMENT_STYLES = [
  [/\.(ts|tsx|js|jsx|mjs|cjs)$/, /^\s*\/\/\s?(.*)$/],
  [/\.(py|sh|bash|ps1)$/, /^\s*#\s?(.*)$/],
];
const LIFTED_FOLDER = /^(.*?(?:^|\/)lifted\/[^/]+\/)(.*)$/;

const log = (level, event, fields) =>
  console.log(JSON.stringify({ time: new Date().toISOString(), level, module: "scripts", event, ...fields }));

function listFiles() {
  const listed = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], {
    encoding: "utf8",
  });
  // Other gates' fixtures fake `lifted/` folders to test size rules; they are test data, never shipped code.
  return listed
    .split("\0")
    .filter((path) => path && !path.startsWith("tests/fixtures/") && existsSync(path) && statSync(path).isFile());
}

/** The first comment block's text lines, or [] when the file type has no known comment style. */
function leadingComment(path, text) {
  const lines = text.split("\n");
  if (lines[0]?.startsWith("#!")) lines.shift();
  if (/\.html?$/.test(path)) {
    const match = /^\s*<!--([\s\S]*?)-->/.exec(lines.join("\n"));
    return match ? match[1].split("\n") : [];
  }
  const style = COMMENT_STYLES.find(([extension]) => extension.test(path));
  if (!style) return [];
  const block = [];
  for (const line of lines) {
    const match = style[1].exec(line);
    if (!match) break;
    block.push(match[1]);
  }
  return block;
}

/** The header's five values keyed by Files-table column, or undefined when the file has no header. */
function readHeader(path) {
  const values = {};
  for (const line of leadingComment(path, readFileSync(path, "utf8"))) {
    const match = /^\s*(lifted-[a-z]+):\s*(\S+)\s*$/.exec(line);
    const field = match && FIELDS.find(([key]) => key === match[1]);
    if (field) values[field[1]] = match[2];
  }
  return Object.keys(values).length > 0 ? values : undefined;
}

/** The rows of the first Markdown table after `heading`, as arrays of cells with backticks stripped. */
function tableRows(markdown, heading) {
  const start = markdown.indexOf(`\n${heading}\n`);
  if (start < 0) return [];
  const lines = markdown.slice(start + heading.length + 2).split("\n");
  const first = lines.findIndex((line) => line.trim().startsWith("|"));
  if (first < 0) return [];
  const table = [];
  for (const line of lines.slice(first + 2)) {
    if (!line.trim().startsWith("|")) break;
    table.push(
      line
        .trim()
        .replace(/^\||\|$/g, "")
        .split("|")
        .map((cell) => cell.trim().replace(/^`|`$/g, "")),
    );
  }
  return table;
}

function readLedger() {
  const markdown = existsSync("LIFTED.md") ? readFileSync("LIFTED.md", "utf8") : "";
  const files = tableRows(markdown, "## Lifted files").map(([chubPath, ...rest]) => ({
    chubPath,
    ...Object.fromEntries(FIELDS.map(([, column], index) => [column, rest[index] ?? ""])),
  }));
  const packs = tableRows(markdown, "## Vendored packs").map(([folder, upstream, , commit, licence, licenceFile]) => ({
    folder,
    upstream,
    commit: commit ?? "",
    licence: licence ?? "",
    licenceFile: licenceFile ?? "",
  }));
  return { files, packs };
}

function isExempt(path) {
  const match = LIFTED_FOLDER.exec(path);
  if (!match) return true;
  const inside = match[2];
  return inside === "index.ts" || /(^|\/)(NOTICE|LICEN[CS]E[^/]*)$/.test(inside);
}

/** Commit and licence are checked on every row and header; mode only where the table has one (not packs). */
function checkValues(values, source, path) {
  const violations = [];
  for (const [key, column] of FIELDS.slice(0, 2)) {
    if (!values[column]) violations.push({ reason: "missing-field", field: column, source, path, key });
  }
  if (!/^[0-9a-f]{40}$/.test(values.commit ?? ""))
    violations.push({ reason: "malformed-commit", field: "commit", source, path, value: values.commit });
  if (!LICENCES.includes(values.licence ?? ""))
    violations.push({ reason: "unknown-licence", field: "licence", source, path, value: values.licence });
  if (source !== "pack" && !MODES.includes(values.mode ?? ""))
    violations.push({ reason: "unknown-mode", field: "mode", source, path, value: values.mode });
  return violations;
}

function compare(header, row) {
  return FIELDS.filter(([, column]) => header[column] !== row[column]).map(([, column]) => ({
    reason: "field-mismatch",
    field: column,
    path: row.chubPath,
    header: header[column],
    row: row[column],
  }));
}

function checkFiles(paths, rows) {
  const violations = [];
  const headers = new Map();
  for (const path of paths) {
    const header = readHeader(path);
    if (header) headers.set(path, header);
    else if (!isExempt(path)) violations.push({ reason: "missing-header", path });
  }
  for (const [path, header] of headers) {
    violations.push(...checkValues(header, "header", path));
    const row = rows.find((candidate) => candidate.chubPath === path);
    if (row) violations.push(...compare(header, row));
    else violations.push({ reason: "missing-row", path });
  }
  for (const row of rows) {
    if (!existsSync(row.chubPath)) violations.push({ reason: "missing-file", path: row.chubPath });
    violations.push(...checkValues(row, "row", row.chubPath));
  }
  return { violations, headers };
}

function checkApacheNotices(headers) {
  const folders = new Set();
  for (const [path, header] of headers) {
    const match = LIFTED_FOLDER.exec(path);
    if (match && header.licence === "Apache-2.0") folders.add(match[1]);
  }
  return [...folders]
    .filter((folder) => !existsSync(join(folder, "NOTICE")))
    .map((folder) => ({ reason: "missing-notice", path: folder }));
}

/** A licence file path, or a glob with one `*` segment meaning "in every folder there". */
function missingLicences(pattern) {
  const star = pattern.indexOf("/*/");
  if (star < 0) return existsSync(pattern) ? [] : [pattern];
  const parent = pattern.slice(0, star);
  const name = pattern.slice(star + 3);
  if (!existsSync(parent)) return [pattern];
  return readdirSync(parent, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !existsSync(join(parent, entry.name, name)))
    .map((entry) => join(parent, entry.name, name));
}

function checkPacks(packs) {
  const violations = [];
  for (const pack of packs) {
    if (!existsSync(pack.folder)) violations.push({ reason: "missing-pack-folder", path: pack.folder });
    const { commit, licence } = pack;
    violations.push(
      ...checkValues({ upstream: pack.upstream, path: pack.folder, commit, licence }, "pack", pack.folder),
    );
    for (const path of missingLicences(pack.licenceFile))
      violations.push({ reason: "missing-pack-licence", path, pack: pack.folder });
  }
  return violations;
}

const normalise = (url) => url.replace(/\/+$/, "").replace(/\.git$/, "");

/** NOTICE sections are headed by a bare upstream URL on the line just above the closing `====` rule. */
function noticeSections() {
  const lines = existsSync("NOTICE") ? readFileSync("NOTICE", "utf8").split("\n") : [];
  return lines
    .filter((line, index) => /^https?:\/\/\S+$/.test(line.trim()) && lines[index + 1]?.startsWith("===="))
    .map((line) => normalise(line.trim()));
}

function checkNotice(ledger) {
  const upstreams = new Set([...ledger.files, ...ledger.packs].map((row) => normalise(row.upstream)));
  const readme = existsSync("README.md") ? readFileSync("README.md", "utf8") : "";
  // Upstreams planned in README's table may have NOTICE sections before their first file is lifted.
  const tableLines = readme.split("\n").filter((line) => line.trim().startsWith("|"));
  const planned = new Set(
    tableLines.flatMap((line) =>
      [...line.matchAll(/https:\/\/github\.com\/[\w.-]+\/[\w.-]+/g)].map(([url]) => normalise(url)),
    ),
  );
  const sections = new Set(noticeSections());
  const missing = [...upstreams]
    .filter((upstream) => !sections.has(upstream))
    .map((upstream) => ({ reason: "missing-notice-section", path: "NOTICE", upstream }));
  const stale = [...sections]
    .filter((section) => !upstreams.has(section) && !planned.has(section))
    .map((upstream) => ({ reason: "stale-notice-section", path: "NOTICE", upstream }));
  return [...missing, ...stale];
}

function describe(violation) {
  const { reason, path, ...details } = violation;
  const extras = Object.entries(details).map(([key, value]) => `${key}: ${String(value)}`);
  return `✖ ${path}: ${reason}${extras.length > 0 ? ` (${extras.join(", ")})` : ""}`;
}

function check() {
  const ledger = readLedger();
  const { violations, headers } = checkFiles(listFiles(), ledger.files);
  violations.push(...checkApacheNotices(headers), ...checkPacks(ledger.packs), ...checkNotice(ledger));
  for (const violation of violations) {
    if (isJson) log("error", "lifted.violation", violation);
    else console.log(describe(violation));
  }
  const summary = { files: ledger.files.length, packs: ledger.packs.length, violations: violations.length };
  if (isJson) log(violations.length > 0 ? "error" : "info", "lifted.checked", summary);
  else console.log(`LIFTED.md: ${summary.files} files, ${summary.packs} packs, ${summary.violations} violations`);
  return violations.length > 0 ? 1 : 0;
}

// exitCode rather than exit(), so stdout piped on macOS is flushed in full.
process.exitCode = check();
