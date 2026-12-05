import { ChubError } from "@chub/core";
import { expect, test } from "vitest";
import { loadServerConfig } from "../../src/shared/server-config.js";

const valid = {
  DATABASE_URL: "postgres://chub:hunter2@localhost:5432/chub",
  CHUB_PUBLIC_URL: "http://localhost:8080",
  CHUB_MASTER_KEY: Buffer.alloc(32, 7).toString("base64"),
};

test("a valid environment gives the config, with defaults for port and log level", () => {
  const config = loadServerConfig(valid);
  expect(config).toMatchObject({ databaseUrl: valid.DATABASE_URL, port: 8080, logLevel: "info" });
  expect(config.masterKey).toHaveLength(32);
});

test("invalid variables are named in schema order, never with their values", async () => {
  const masterKey = Buffer.alloc(16).toString("base64");
  const env = { ...valid, DATABASE_URL: undefined, CHUB_PORT: "abc", CHUB_MASTER_KEY: masterKey };
  const loading = Promise.resolve().then(() => loadServerConfig(env));
  await expect(loading).rejects.toBeInstanceOf(ChubError);
  await expect(loading).rejects.toMatchObject({
    code: "CHUB_E_CONFIG_INVALID",
    details: { variables: ["DATABASE_URL", "CHUB_PORT", "CHUB_MASTER_KEY"] },
  });
  await expect(loading.catch((err: unknown) => JSON.stringify(err))).resolves.not.toContain(masterKey);
});
