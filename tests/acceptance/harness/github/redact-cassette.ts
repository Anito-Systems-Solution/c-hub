// Redaction before a cassette is written (M0-14, verification.md §4): no credential, key, email or known Secret
// may reach a committed recording. The same value always becomes the same `REDACTED-<n>` within one cassette, so
// a recorded token still lines up with the request that used it.
import type { Cassette } from "./cassette.js";
import { secretKeys } from "./request-match.js";
import { TEST_SECRETS } from "../test-secrets.js";

const droppedKeys = new Set(["authorization", "set-cookie", "cookie"]);
const privateKeyBlock = /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g;
const jwt = /eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*/g;
const githubToken = /\b(?:gh[pousr]_[A-Za-z0-9]{16,}|github_pat_[A-Za-z0-9_]{16,})/g;
const formSecret = new RegExp(`\\b(${[...secretKeys].join("|")})=([^&\\s"']+)`, "g");
const email = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
// Clone URLs (`git@github.com:owner/repo.git`) look like an address but name no person.
const notAnEmail = new Set(["git@github.com"]);
const isRedacted = (value: string) => /^REDACTED-\d+$/.test(value);

class Redactor {
  private readonly labels = new Map<string, string>();
  private readonly secrets: string[];

  constructor(secretValues: readonly string[]) {
    // Longest first, so a Secret that contains a shorter one is replaced whole.
    this.secrets = [...new Set(secretValues)].filter((value) => value.length > 0).sort((a, b) => b.length - a.length);
  }

  private label(value: string): string {
    if (isRedacted(value)) return value;
    const existing = this.labels.get(value);
    if (existing !== undefined) return existing;
    const label = `REDACTED-${String(this.labels.size + 1)}`;
    this.labels.set(value, label);
    return label;
  }

  private text(value: string): string {
    let out = this.secrets.reduce((text, secret) => text.split(secret).join(this.label(secret)), value);
    for (const pattern of [privateKeyBlock, jwt, githubToken]) out = out.replace(pattern, (match) => this.label(match));
    out = out.replace(formSecret, (_match, key: string, secret: string) => `${key}=${this.label(secret)}`);
    return out.replace(email, (match) => (notAnEmail.has(match) ? match : "redacted@example.com"));
  }

  value(value: unknown, key = ""): unknown {
    if (typeof value === "string") return secretKeys.has(key) && value !== "" ? this.label(value) : this.text(value);
    if (Array.isArray(value)) return value.map((inner) => this.value(inner));
    if (value === null || typeof value !== "object") return value;
    return Object.fromEntries(
      Object.entries(value)
        .filter(([name]) => !droppedKeys.has(name.toLowerCase()))
        .map(([name, inner]) => [this.text(name), this.value(inner, name)]),
    );
  }
}

/** A copy of `cassette` with every secret replaced; `secretValues` are known Secrets to remove wherever they appear. */
export function redactCassette(cassette: Cassette, secretValues: readonly string[]): Cassette {
  return new Redactor(secretValues).value(cassette) as Cassette;
}

const secretName = /TOKEN|SECRET|KEY|PASSWORD/;

/** What a recording must never contain: the test Secrets and every secret-named variable in the environment. */
export function recordingSecrets(env: NodeJS.ProcessEnv = process.env): string[] {
  const fromEnvironment = Object.entries(env)
    .filter(([name, value]) => secretName.test(name) && value !== undefined && value.length >= 8)
    .map(([, value]) => value ?? "");
  return [...Object.values(TEST_SECRETS), ...fromEnvironment];
}
