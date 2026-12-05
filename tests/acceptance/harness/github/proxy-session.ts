// One scenario's exchange with GitHub (M0-14): which sandbox and mode it runs in, the cassette it replays or
// records, and the problems that fail it at the end (a replay mismatch fails it even when the client coped).
import { relative } from "node:path";
import { repoRoot } from "../failure-bundle.js";
import {
  cassettePath,
  emptyCassette,
  loadCassette,
  placeholder,
  Placeholders,
  saveCassette,
  stableJson,
  type Cassette,
  type Interaction,
  type RecordedRequest,
  type RecordedWebhook,
  type SandboxKind,
} from "./cassette.js";
import { recordingSecrets, redactCassette } from "./redact-cassette.js";
import { isSameRequest, requestLine, summaryOf } from "./request-match.js";

export type GithubMode = "replay" | "record" | "live";

/** `CHUB_GITHUB_MODE`: `replay` (the default, PR CI), `record` or `live`. */
export function githubMode(): GithubMode {
  const mode = process.env.CHUB_GITHUB_MODE ?? "replay";
  if (mode === "replay" || mode === "record" || mode === "live") return mode;
  throw new Error(`CHUB_GITHUB_MODE must be replay, record or live, not ${mode}`);
}

const repoVariable: Record<SandboxKind, string> = { org: "SANDBOX_REPO", personal: "SANDBOX_PERSONAL_REPO" };

/** The real `owner/name` of a sandbox (record and live), from `SANDBOX_REPO` or `SANDBOX_PERSONAL_REPO`. */
export function realSandboxRepo(kind: SandboxKind): string {
  const repo = process.env[repoVariable[kind]];
  if (!repo?.includes("/")) throw new Error(`${repoVariable[kind]} must be set to owner/name outside replay mode`);
  return repo;
}

export interface SessionOptions {
  suite: string;
  kind: SandboxKind;
  scenarioId: string;
  /** Overrides `CHUB_GITHUB_MODE` for this scenario (the harness's own fixtures force replay). */
  mode?: GithubMode;
  /** Overrides the cassette path (a proxy-behaviour fixture rather than a GitHub recording). */
  cassettePath?: string;
}

export class ProxySession {
  readonly mode: GithubMode;
  readonly kind: SandboxKind;
  readonly cassettePath: string;
  /** The cassette path from the repo root, as logs show it. */
  readonly cassetteName: string;
  readonly startedAt = new Date();
  readonly placeholders: Placeholders;
  readonly cassette: Cassette;
  /** The recorded cassette text after `finish()` in record mode, for the leak check. */
  savedText: string | undefined;
  private readonly used = new Set<number>();
  private readonly problems: string[] = [];

  constructor(options: SessionOptions) {
    this.mode = options.mode ?? githubMode();
    this.kind = options.kind;
    this.cassettePath = options.cassettePath ?? cassettePath(options);
    this.cassetteName = relative(repoRoot, this.cassettePath);
    const isReplay = this.mode === "replay";
    this.placeholders = new Placeholders(
      isReplay
        ? { fullName: placeholder.fullName }
        : { fullName: realSandboxRepo(options.kind), readerLogin: process.env.READER_GITHUB_LOGIN },
    );
    this.cassette = (isReplay ? loadCassette(this.cassettePath) : undefined) ?? emptyCassette(options.kind);
  }

  /** The first unused recorded interaction that matches, in cassette order. */
  take(request: RecordedRequest): Interaction | undefined {
    const index = this.cassette.interactions.findIndex(
      (interaction, at) => !this.used.has(at) && isSameRequest(interaction.request, request),
    );
    if (index === -1) return undefined;
    this.used.add(index);
    return this.cassette.interactions[index];
  }

  /** The next unused recorded request, as a mismatch reports it. */
  expected(): ReturnType<typeof summaryOf> | null {
    const next = this.cassette.interactions.find((_interaction, at) => !this.used.has(at));
    return next === undefined ? null : summaryOf(next.request);
  }

  mismatch(request: RecordedRequest): void {
    this.problems.push(`replay.mismatch: ${requestLine(request)}`);
  }

  fail(problem: string): void {
    this.problems.push(problem);
  }

  record(interaction: Interaction): void {
    this.cassette.interactions.push(interaction);
  }

  recordWebhook(webhook: RecordedWebhook): void {
    this.cassette.webhooks.push(webhook);
  }

  recordOauthCode(code: string): void {
    this.cassette.oauth = { code };
  }

  /**
   * Ends the scenario: in record mode redacts and writes the cassette, unless nothing was exchanged (a scenario
   * skipped on this kind). Returns what fails the scenario.
   */
  finish(): string[] {
    const isEmpty = this.cassette.interactions.length === 0 && this.cassette.webhooks.length === 0;
    if (this.mode === "record" && !isEmpty) {
      const redacted = redactCassette(this.cassette, recordingSecrets());
      saveCassette(this.cassettePath, redacted);
      this.savedText = stableJson(redacted);
    }
    return this.problems;
  }
}
