// The keychain tests run on macOS (the `test` workflow's keychain job); the file fallback runs everywhere.
import { mkdtempSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createLogger } from "@chub/core";
import { describe, expect, test } from "vitest";
import { CredentialStore, type Keychain, loadKeychain } from "../../src/shared/credential-store.js";

const server = "https://chub.example.com";

function logged() {
  const lines: Record<string, unknown>[] = [];
  const logger = createLogger({
    module: "cli",
    destination: { write: (chunk: string) => void lines.push(JSON.parse(chunk) as Record<string, unknown>) },
  });
  return { lines, logger };
}

const noKeychain: Keychain = {
  get: () => {
    throw new Error("no secret service");
  },
  set: () => {
    throw new Error("no secret service");
  },
  remove: () => {
    throw new Error("no secret service");
  },
};

describe("without a keychain service", () => {
  test("the token goes to credentials.json with mode 0600 and the warning is logged once", () => {
    const home = mkdtempSync(join(tmpdir(), "chub-cred-"));
    const { lines, logger } = logged();
    const store = new CredentialStore(home, noKeychain, logger);
    expect(store.write(server, "chub_cli_abc")).toBe("file");
    expect(store.read(server)).toEqual({ token: "chub_cli_abc", store: "file" });
    expect(statSync(join(home, "credentials.json")).mode & 0o777).toBe(0o600);
    expect(lines.filter((line) => line.event === "auth.keychain_unavailable")).toHaveLength(1);
    expect(lines[0]).toMatchObject({ level: "warn" });
    expect(JSON.stringify(lines)).not.toContain("chub_cli_abc");
  });

  test("removing the token empties the store", () => {
    const home = mkdtempSync(join(tmpdir(), "chub-cred-"));
    const store = new CredentialStore(home, noKeychain, logged().logger);
    store.write(server, "chub_cli_abc");
    store.remove(server);
    expect(store.read(server)).toBeUndefined();
  });

  test("tokens of other servers are kept", () => {
    const home = mkdtempSync(join(tmpdir(), "chub-cred-"));
    const store = new CredentialStore(home, noKeychain, logged().logger);
    store.write(server, "one");
    store.write("https://other.example.com", "two");
    store.remove(server);
    expect(JSON.parse(readFileSync(join(home, "credentials.json"), "utf8"))).toEqual({
      "https://other.example.com": "two",
    });
  });
});

describe("with a keychain", () => {
  test("the token goes to the keychain, not the file", () => {
    const entries = new Map<string, string>();
    const keychain: Keychain = {
      get: (account) => entries.get(account),
      set: (account, token) => void entries.set(account, token),
      remove: (account) => entries.delete(account),
    };
    const home = mkdtempSync(join(tmpdir(), "chub-cred-"));
    const store = new CredentialStore(home, keychain, logged().logger);
    expect(store.write(server, "chub_cli_abc")).toBe("keychain");
    expect(store.read(server)).toEqual({ token: "chub_cli_abc", store: "keychain" });
    store.remove(server);
    expect(store.read(server)).toBeUndefined();
  });
});

describe.skipIf(process.platform !== "darwin")("the real macOS keychain", () => {
  test("stores, reads and deletes a token", async () => {
    const account = `https://chub-test-${String(Date.now())}.example.com`;
    const home = mkdtempSync(join(tmpdir(), "chub-cred-"));
    const store = new CredentialStore(home, await loadKeychain(), logged().logger);
    try {
      expect(store.write(account, "chub_cli_keychain")).toBe("keychain");
      expect(store.read(account)).toEqual({ token: "chub_cli_keychain", store: "keychain" });
    } finally {
      store.remove(account);
    }
    expect(store.read(account)).toBeUndefined();
  });
});
