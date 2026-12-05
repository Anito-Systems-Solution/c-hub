// Cassettes (M0-14, ADR 0011): real exchanges with a sandbox repo, committed under tests/fixtures/recorded/github/,
// with the sandbox's real owner and repo replaced by placeholders so a recording replays on any fork.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { repoRoot } from "../failure-bundle.js";

export type SandboxKind = "org" | "personal";

export const placeholder = {
  owner: "sandbox-owner",
  repo: "sandbox-repo",
  fullName: "sandbox-owner/sandbox-repo",
  reader: "sandbox-reader",
} as const;

export interface RecordedRequest {
  method: string;
  path: string;
  /** The query string with its parameters sorted, without `?`. */
  query: string;
  /** sha256 of the normalised body (request-match.ts), or null for an empty body. */
  body_hash: string | null;
  body?: unknown;
}

export interface RecordedResponse {
  status: number;
  /** Only headers that are safe and useful to replay (content type, location, link, media type). */
  headers: Record<string, string>;
  /** Parsed JSON, text, or null for an empty body. */
  body: unknown;
}

export interface Interaction {
  request: RecordedRequest;
  response: RecordedResponse;
}

export interface RecordedWebhook {
  event: string;
  action?: string;
  payload: unknown;
}

export interface Cassette {
  recorded_at: string;
  sandbox_kind: SandboxKind;
  sandbox_repo: string;
  /** The authorization code the OAuth browser leg hands back in replay. */
  oauth?: { code: string };
  interactions: Interaction[];
  webhooks: RecordedWebhook[];
}

export interface CassetteName {
  suite: string;
  kind: SandboxKind;
  scenarioId: string;
}

/** `tests/fixtures/recorded/github/<suite>/<kind>/<scenario-id>.json`. */
export function cassettePath({ suite, kind, scenarioId }: CassetteName): string {
  return join(repoRoot, "tests", "fixtures", "recorded", "github", suite, kind, `${scenarioId}.json`);
}

export function emptyCassette(kind: SandboxKind): Cassette {
  return {
    recorded_at: new Date().toISOString(),
    sandbox_kind: kind,
    sandbox_repo: placeholder.fullName,
    interactions: [],
    webhooks: [],
  };
}

/** The cassette at `path`, or undefined when nothing was recorded there yet. */
export function loadCassette(path: string): Cassette | undefined {
  if (!existsSync(path)) return undefined;
  return JSON.parse(readFileSync(path, "utf8")) as Cassette;
}

function sortedKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortedKeys);
  if (value === null || typeof value !== "object") return value;
  const entries = Object.entries(value).sort(([a], [b]) => (a < b ? -1 : Number(a > b)));
  return Object.fromEntries(entries.map(([key, inner]) => [key, sortedKeys(inner)]));
}

/** Pretty JSON with sorted keys and a trailing newline, so a re-recording diffs only where GitHub changed. */
export function stableJson(value: unknown, indent = 2): string {
  return `${JSON.stringify(sortedKeys(value), null, indent)}\n`;
}

export function saveCassette(path: string, cassette: Cassette): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, stableJson(cassette));
}

/** The real names behind the placeholders: `owner/name` of the sandbox repo and the reader's login. */
export interface SandboxNames {
  fullName: string;
  readerLogin?: string | undefined;
}

const escape = (text: string) => text.replaceAll(/[.*+?^${}()|[\]\\]/g, "\\$&");
// A login is a whole word: not part of a longer login or name.
const word = (text: string) => new RegExp(`(?<![A-Za-z0-9_-])${escape(text)}(?![A-Za-z0-9_-])`, "gi");

interface Swap {
  real: RegExp;
  placeholder: RegExp;
  realText: string;
  placeholderText: string;
}

function swap(real: string, placeholderText: string): Swap {
  return { real: word(real), placeholder: word(placeholderText), realText: real, placeholderText };
}

/**
 * Swaps real sandbox names and placeholders: requests going out become real, responses coming back become
 * placeholders, in record and live alike, so a scenario asserts the same names in every mode.
 */
export class Placeholders {
  private readonly swaps: Swap[];

  constructor(names: SandboxNames) {
    const [owner = "", repo = ""] = names.fullName.split("/");
    const isIdentity = names.fullName === placeholder.fullName;
    const reader = names.readerLogin ? [swap(names.readerLogin, placeholder.reader)] : [];
    this.swaps = isIdentity
      ? []
      : [
          swap(names.fullName, placeholder.fullName),
          swap(owner, placeholder.owner),
          // The bare repo name is too common a word, so only a whole JSON string value is swapped.
          swap(JSON.stringify(repo), JSON.stringify(placeholder.repo)),
          ...reader,
        ];
  }

  toReal(text: string): string {
    return this.swaps.reduce((out, { placeholder: from, realText }) => out.replace(from, realText), text);
  }

  toPlaceholder(text: string): string {
    return this.swaps.reduce((out, { real, placeholderText }) => out.replace(real, placeholderText), text);
  }
}
