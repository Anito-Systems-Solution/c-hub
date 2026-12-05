// After every test file: no known test Secret may appear in any log the harness collected (verification.md §4).
import { TEST_SECRETS, type TestSecrets } from "./test-secrets.js";

export interface LogText {
  /** Where the text came from, e.g. `server container chub-acc-…` or `cli log /tmp/…/2026-12-05.jsonl`. */
  source: string;
  text: string;
}

type LogCollector = () => LogText[];

const collectors: LogCollector[] = [];

/** Adds a log source to this file's leak check. */
export function collectLogs(collector: LogCollector): void {
  collectors.push(collector);
}

/** The forms a Secret can take in a log line: as is, JSON-escaped, and each long line of a multi-line value. */
function formsOf(value: string): string[] {
  const escaped = JSON.stringify(value).slice(1, -1);
  const lines = value.split("\n").filter((line) => line.length >= 24 && !line.startsWith("-----"));
  return [...new Set([value, escaped, ...lines])];
}

/** Every place a Secret appears, by name, source and line number. Never includes the value itself. */
export function findLeaks(logs: LogText[], secrets: Readonly<TestSecrets> = TEST_SECRETS): string[] {
  const named = Object.entries(secrets).map(([name, value]) => ({ name, forms: formsOf(value) }));
  const findings: string[] = [];
  for (const { source, text } of logs) {
    text.split("\n").forEach((line, index) => {
      for (const { name, forms } of named) {
        if (forms.some((form) => line.includes(form)))
          findings.push(`TEST_SECRETS.${name} in ${source} line ${String(index + 1)}`);
      }
    });
  }
  return findings;
}

/** Fails the file with `secret.leaked` when any collected log contains a known test Secret. */
export function checkForLeaks(): void {
  const findings = findLeaks(collectors.flatMap((collect) => collect()));
  if (findings.length > 0) throw new Error(`secret.leaked: ${findings.join("; ")}`);
}
