// The autopilot's shared plumbing: JSON log lines, the GitHub reader (live `gh api` or a recording), and the
// small helpers every subcommand uses. scripts/autopilot.mjs registers the subcommands; see its header.
import { execFileSync, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { closeSync, mkdtempSync, openSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const TRUSTED = new Set(["OWNER", "MEMBER", "COLLABORATOR"]);
const GITHUB_TIMEOUT_MS = 30_000;
const GITHUB_ATTEMPTS = 3;
const GITHUB_BACKOFF_MS = 2000;
const PAGE_SIZE = 100;
const MAX_PAGES = 10;

const correlationId = process.env.CHUB_CORRELATION_ID ?? process.env.GITHUB_RUN_ID ?? randomUUID();
const write =
  (level) =>
  (event, fields = {}) =>
    console.error(
      JSON.stringify({
        time: new Date().toISOString(),
        level,
        module: "scripts",
        feature: "autopilot",
        event,
        correlation_id: correlationId,
        ...fields,
      }),
    );
export const log = { info: write("info"), warn: write("warn"), error: write("error") };

const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/**
 * A reader of `repos/{owner}/{repo}/<path>` returning `{ status, body }`, from a recording or from `gh api`.
 * `read.zipEntry(path, entry)` returns one JSON file from a zip download (an artifact), parsed; in a recording the
 * path's body is that file's content. `read.text(path)` returns a plain-text download (a job log), or null when
 * GitHub has none.
 */
export function githubReader(from) {
  if (from) return recordingReader(from);
  const repo = repoName();
  const once = (path) => {
    // --include keeps the status line, so a 404 can be told apart from a 500 or no answer at all (status 0).
    // A page of 100 issues with their bodies passes the 1 MB default buffer, and a cut-off page isn't JSON.
    const result = spawnSync("gh", ["api", "--include", `repos/${repo}/${path}`], {
      encoding: "utf8",
      timeout: GITHUB_TIMEOUT_MS,
      maxBuffer: 64 * 1024 * 1024,
    });
    const [head = "", ...rest] = (result.stdout ?? "").split(/\r?\n\r?\n/);
    const status = Number(/^HTTP\/\S+ (\d{3})/.exec(head)?.[1] ?? 0);
    const text = rest.join("\n\n").trim();
    // A 5xx can carry an HTML page: its body is dropped and the status alone decides.
    return { status, body: text && status < 500 ? JSON.parse(text) : null };
  };
  // Tried up to 3 times on no answer (status 0) or a 5xx; a 4xx is GitHub's final word.
  const read = (path) => {
    for (let attempt = 1; ; attempt += 1) {
      const response = once(path);
      if ((response.status !== 0 && response.status < 500) || attempt === GITHUB_ATTEMPTS) return response;
      log.warn("autopilot.github.retry", { path, status: response.status, attempt });
      sleep(GITHUB_BACKOFF_MS * attempt);
    }
  };
  read.zipEntry = (path, entry) => liveZipEntry(`repos/${repo}/${path}`, entry);
  read.text = (path) => liveText(`repos/${repo}/${path}`);
  return read;
}

/** `owner/repo` of the repository the autopilot works on. */
export function repoName() {
  return (
    process.env.GITHUB_REPOSITORY ??
    execFileSync("gh", ["repo", "view", "--json", "nameWithOwner", "--jq", ".nameWithOwner"], {
      encoding: "utf8",
      timeout: GITHUB_TIMEOUT_MS,
    }).trim()
  );
}

function recordingReader(from) {
  const recording = JSON.parse(readFileSync(from, "utf8"));
  const read = (path) => {
    if (!(path in recording)) throw new Error(`${from} has no recorded response for ${path}`);
    return recording[path];
  };
  read.zipEntry = (path) => ok(read(path), path);
  read.text = (path) => {
    const response = read(path);
    return response.status === 200 ? response.body : null;
  };
  return read;
}

/** A text download; job logs carry terminal colours, so escape sequences are allowed through. */
function liveText(path) {
  const result = spawnSync("gh", ["api", "--allow-escape-sequences", path], {
    encoding: "utf8",
    timeout: GITHUB_TIMEOUT_MS,
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.status === 0) return result.stdout;
  log.warn("autopilot.github.text_missing", { path, error: String(result.stderr).trim() });
  return null;
}

/** Downloads a zip with `gh api` into a temporary file and returns one JSON entry of it, parsed. */
function liveZipEntry(path, entry) {
  const dir = mkdtempSync(join(tmpdir(), "autopilot-zip-"));
  const file = join(dir, "download.zip");
  try {
    const fd = openSync(file, "w");
    const download = spawnSync("gh", ["api", path], { stdio: ["ignore", fd, "pipe"], timeout: GITHUB_TIMEOUT_MS });
    closeSync(fd);
    if (download.status !== 0) throw new Error(`downloading ${path} failed: ${String(download.stderr).trim()}`);
    return JSON.parse(execFileSync("unzip", ["-p", file, entry], { encoding: "utf8", timeout: GITHUB_TIMEOUT_MS }));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** The body of a 200 response; anything else is an unexpected error. */
export function ok(response, path) {
  if (response.status !== 200) throw new Error(`GitHub answered ${response.status} for ${path}`);
  return response.body;
}

/**
 * Every item of a paged listing (`<path>` already carries `per_page=100`); `items` picks the array out of a page.
 * A dropped page would silently drop data, so a listing longer than 10 pages fails.
 */
export function allPages(read, path, items = (body) => body) {
  const all = [];
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const pagePath = page === 1 ? path : `${path}&page=${page}`;
    const batch = items(ok(read(pagePath), pagePath));
    all.push(...batch);
    if (batch.length < PAGE_SIZE) return all;
  }
  throw new Error(`${path} has more than ${MAX_PAGES * PAGE_SIZE} items, not all read`);
}

/** Every comment on an issue, page by page. */
export const allComments = (number, read) => allPages(read, `issues/${number}/comments?per_page=${PAGE_SIZE}`);

const slug = (text) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

/** A milestone's integration branch (`M0 Foundations` → `milestone/M0-foundations`), or null for another title. */
export function integrationBranch(milestoneTitle) {
  const match = /^(M\d+)\s+(.+)$/.exec(milestoneTitle ?? "");
  return match ? `milestone/${match[1]}-${slug(match[2])}` : null;
}

/** A Ticket's branch (`bug/` for a bug), from its title without the `M0-07a` prefix. */
export function ticketBranch(ticket) {
  const kind = (ticket.labels ?? []).some((label) => label.name === "bug") ? "bug" : "ticket";
  return `${kind}/${ticket.number}-${slug(ticket.title.replace(/^M\d+-\d+[a-z]?\s+/i, ""))}`;
}

/** An issue body's `## Where the code goes` section, or "" when it has none. */
export const whereTheCodeGoes = (body) =>
  /^## Where the code goes\n[\s\S]*?(?=^## |(?![\s\S]))/m.exec(body ?? "")?.[0] ?? "";

// The machinery ADR 0030 lets go straight to main: the Autopilot, CI, Project Scripts and agent docs. Tests go with
// whatever they test, so they decide nothing.
const MACHINERY =
  /^(?:scripts\/|\.github\/|\.claude\/|\.agents\/|docs\/agents\/|(?:AGENTS|CLAUDE|CODING_STANDARDS)\.md$)/;
const TEST = /^tests\//;

/** Whether a bug's `## Where the code goes` names machinery and nothing else but tests (backticked paths). */
export function isMachineryBug(issue) {
  if (!(issue.labels ?? []).some((label) => label.name === "bug")) return false;
  const paths = [...whereTheCodeGoes(issue.body).matchAll(/`([^`\s]+)`/g)].map(([, path]) => path.replace(/:\d+$/, ""));
  const decisive = paths.filter((path) => !TEST.test(path));
  return decisive.length > 0 && decisive.every((path) => MACHINERY.test(path));
}

export const issueNumber = (options) => {
  const number = Number(options.issue);
  if (!Number.isInteger(number) || number <= 0) throw new Error("--issue <n> is required");
  return number;
};

export const required = (options, name) => {
  if (!options[name]) throw new Error(`--${name} is required`);
  return options[name];
};

/** The instant `--now` names (default: now), so day boundaries and back-offs can be tested. */
export function nowOf(options) {
  const now = options.now === undefined ? new Date() : new Date(options.now);
  if (Number.isNaN(now.getTime())) throw new Error(`--now must be an ISO time, got ${options.now}`);
  return now;
}
