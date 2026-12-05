#!/usr/bin/env node
// The pre-upload scan of failure bundles and Playwright traces (ADR 0024: the repo is public). Every known Secret
// value and every token-shaped string becomes REDACTED in text files and inside zip entries (unzipped, rewritten,
// re-zipped). A match in a file it can't rewrite fails the scan before anything is changed, so nothing is uploaded.
// Usage: node scripts/scan-bundle.mjs <dir>
// Exit 0: clean or redacted (`bundle.redacted`). Exit 1: `bundle.unredactable`, or a bad argument.
// Usage: node scripts/scan-bundle.mjs --refuse-secrets <dir>
// For code (the autopilot's patch artifact), which turns public on push anyway and must apply unchanged: nothing is
// rewritten, token shapes and test secrets are allowed (tests use them), and a known Secret value from the job's
// environment fails the scan. Exit 0: `bundle.checked`. Exit 1: `bundle.secret_found` (file and count, no value).
import { Buffer } from "node:buffer";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { unzipSync, zipSync } from "fflate";
import { log } from "./log.mjs";

const REDACTED = "REDACTED";
// The job's secret environment. Values shorter than MIN_LENGTH ("true", "1") are too common to redact safely.
const SECRET_ENV = [
  "CLAUDE_CODE_OAUTH_TOKEN",
  "ANTHROPIC_API_KEY",
  "OPENAI_API_KEY",
  "EMBEDDINGS_API_KEY",
  "GITHUB_TOKEN",
  "GH_TOKEN",
  "ACTIONS_RUNTIME_TOKEN",
  "ACTIONS_ID_TOKEN_REQUEST_TOKEN",
  "BOT_GITHUB_TOKEN",
  "BOT_GITHUB_PASSWORD",
  "AUTOPILOT_APP_PRIVATE_KEY",
  "CHUB_BOT_PASSWORD",
  "CHUB_BOT_TOTP_SECRET",
  "CHUB_MASTER_KEY",
  "CHUB_GITHUB_APP_PRIVATE_KEY",
  "CHUB_GITHUB_WEBHOOK_SECRET",
  "CHUB_GITHUB_CLIENT_SECRET",
  "DATABASE_URL",
  // The GitHub sandbox credentials of record-fixtures and nightly-live (M0-14).
  "TEST_APP_PRIVATE_KEY",
  "TEST_APP_CLIENT_SECRET",
  "TEST_APP_WEBHOOK_SECRET",
  "BOT_GITHUB_TOKEN",
  "BOT_GITHUB_PASSWORD",
  "BOT_GITHUB_TOTP_SECRET",
  "READER_GITHUB_TOKEN",
];
const MIN_LENGTH = 8;
// A token's start: the start of the text, a non-word character, or an escaped \n, \t or \r. A plain \b misses a token
// right after an escaped newline in JSON (`"line\nghp_…"`): `n` and `g` are both word characters. An escaped backslash
// before a literal `n` (`"C:\\nghp_…"`) is redacted too: over-redaction is the safe side.
const TOKEN_START = String.raw`(?<=^|[^A-Za-z0-9_]|\\[ntr])`;
const tokenPattern = (shape) => new RegExp(TOKEN_START + shape, "g");
const TOKEN_PATTERNS = [
  /-----BEGIN [A-Z0-9 ]+-----[\s\S]*?-----END [A-Z0-9 ]+-----/g,
  tokenPattern(String.raw`eyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]{8,}`),
  tokenPattern(String.raw`chub_cli_[\w-]{8,}`),
  tokenPattern(String.raw`gh[soupr]_[A-Za-z0-9]{20,}`),
  tokenPattern(String.raw`github_pat_\w{20,}`),
  tokenPattern(String.raw`sk-ant-[\w-]{10,}`),
  tokenPattern(String.raw`sk-[\w-]{20,}`),
  // A Cookie or Set-Cookie header's value, up to the end of the line or of the JSON string holding it. No \b: in
  // JSON the header often follows an escaped newline (`\nCookie:`). An already redacted value is skipped.
  /(?<=Cookie:[ \t]*)(?!REDACTED(?:[\s"\\]|$))[^\s"\\][^\r\n"\\]*/gi,
];
const BINARY_EXTENSIONS = /\.(png|jpe?g|gif|webp|webm|mp4|ico|woff2?|ttf|pdf|gz|tgz|wasm)$/i;

const envValues = () => SECRET_ENV.map((name) => process.env[name] ?? "");

/** Known values, longest first, each also in its JSON-escaped form (traces store strings as JSON). */
function knownValues(includeTestSecrets = true) {
  const testSecrets = new URL("../tests/acceptance/harness/test-secrets.json", import.meta.url);
  const values = [
    ...(includeTestSecrets ? Object.values(JSON.parse(readFileSync(testSecrets, "utf8"))) : []),
    ...envValues(),
  ].filter((value) => value.length >= MIN_LENGTH);
  const variants = values.flatMap((value) => [value, JSON.stringify(value).slice(1, -1)]);
  return [...new Set(variants)].sort((a, b) => b.length - a.length);
}

/** The text with every secret replaced, and how many replacements were made. */
function redact(text, values) {
  let count = 0;
  let result = text;
  for (const value of values) {
    const parts = result.split(value);
    count += parts.length - 1;
    result = parts.join(REDACTED);
  }
  for (const pattern of TOKEN_PATTERNS) {
    result = result.replace(pattern, () => {
      count += 1;
      return REDACTED;
    });
  }
  return { text: result, count };
}

const isText = (name, bytes) => !BINARY_EXTENSIONS.test(name) && !bytes.subarray(0, 8192).includes(0);

/** Rewrites one file's bytes; `unredactable` names the parts holding a match it can't rewrite. */
function scanBytes(name, bytes, values) {
  if (isText(name, bytes)) {
    const { text, count } = redact(Buffer.from(bytes).toString("utf8"), values);
    return { bytes: count > 0 ? Buffer.from(text, "utf8") : bytes, count, unredactable: [] };
  }
  // ASCII secrets read the same in latin1, so a binary can be searched without decoding it.
  const { count } = redact(Buffer.from(bytes).toString("latin1"), values);
  return { bytes, count, unredactable: count > 0 ? [name] : [] };
}

function scanZip(name, bytes, values) {
  const entries = unzipSync(bytes);
  let count = 0;
  const unredactable = [];
  for (const [entry, content] of Object.entries(entries)) {
    const scanned = scanBytes(entry, content, values);
    count += scanned.count;
    unredactable.push(...scanned.unredactable.map((part) => `${name}!${part}`));
    entries[entry] = scanned.bytes;
  }
  return { bytes: count > 0 ? zipSync(entries) : bytes, count, unredactable };
}

function listFiles(dir) {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .sort();
}

/** Counts known Secret values per file without changing anything. */
function refuseSecrets(dir) {
  const values = knownValues(false);
  const found = listFiles(dir)
    .map((path) => {
      const text = readFileSync(path).toString("latin1");
      return { file: relative(dir, path), count: values.reduce((sum, value) => sum + text.split(value).length - 1, 0) };
    })
    .filter((each) => each.count > 0);
  for (const each of found) log.error("bundle.secret_found", each);
  if (found.length > 0) return 1;
  log.info("bundle.checked", { dir });
  return 0;
}

function main() {
  const refuse = process.argv[2] === "--refuse-secrets";
  const dir = process.argv[refuse ? 3 : 2];
  if (!dir) {
    log.error("bundle.usage", { message: "Usage: node scripts/scan-bundle.mjs [--refuse-secrets] <dir>" });
    return 1;
  }
  if (!existsSync(dir)) {
    log.info("bundle.empty", { dir, message: `Nothing to scan: ${dir} does not exist.` });
    return 0;
  }
  if (refuse) return refuseSecrets(dir);
  const values = knownValues();
  const scanned = listFiles(dir).map((path) => {
    const name = relative(dir, path);
    const scan = /\.zip$/i.test(name) ? scanZip : scanBytes;
    return { path, name, ...scan(name, readFileSync(path), values) };
  });
  const unredactable = scanned.flatMap((file) => file.unredactable);
  if (unredactable.length > 0) {
    for (const file of unredactable) log.error("bundle.unredactable", { file });
    return 1;
  }
  for (const file of scanned.filter((each) => each.count > 0)) writeFileSync(file.path, file.bytes);
  const counts = Object.fromEntries(scanned.map((file) => [file.name, file.count]));
  const total = scanned.reduce((sum, file) => sum + file.count, 0);
  log.info("bundle.redacted", { dir, files: counts, total });
  return 0;
}

process.exitCode = main();
