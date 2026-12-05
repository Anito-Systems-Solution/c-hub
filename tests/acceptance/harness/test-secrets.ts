// The known test Secret values (ADR 0024): the harness hands them to the server, and the leak check and
// scripts/scan-bundle.mjs look for them. They are random test values, never real credentials.
import { readFileSync } from "node:fs";

export interface TestSecrets {
  /** Base64 of 32 bytes, the server's CHUB_MASTER_KEY. */
  masterKey: string;
  webhookSecret: string;
  appPrivateKey: string;
  clientSecret: string;
}

export const TEST_SECRETS: Readonly<TestSecrets> = Object.freeze(
  JSON.parse(readFileSync(new URL("test-secrets.json", import.meta.url), "utf8")) as TestSecrets,
);

/** The server environment that carries the test Secrets. Variables the server doesn't read yet are harmless. */
export function secretEnvironment(): Record<string, string> {
  return {
    CHUB_MASTER_KEY: TEST_SECRETS.masterKey,
    CHUB_GITHUB_WEBHOOK_SECRET: TEST_SECRETS.webhookSecret,
    CHUB_GITHUB_APP_PRIVATE_KEY: TEST_SECRETS.appPrivateKey,
    CHUB_GITHUB_CLIENT_SECRET: TEST_SECRETS.clientSecret,
  };
}
