import { ChubError } from "@chub/core";
import { expect, test } from "vitest";
import { loadServerConfig } from "../../src/shared/server-config.js";

const valid = {
  DATABASE_URL: "postgres://chub:hunter2@localhost:5432/chub",
  CHUB_PUBLIC_URL: "http://localhost:8080",
  CHUB_MASTER_KEY: Buffer.alloc(32, 7).toString("base64"),
  CHUB_GITHUB_CLIENT_ID: "Iv23test",
  CHUB_GITHUB_CLIENT_SECRET: "client-secret-value",
  CHUB_GITHUB_APP_ID: "123456",
  CHUB_GITHUB_APP_PRIVATE_KEY: "-----BEGIN RSA PRIVATE KEY-----\\nkey\\n-----END RSA PRIVATE KEY-----",
  CHUB_GITHUB_WEBHOOK_SECRET: "webhook-secret-value",
};

test("a valid environment gives the config, with defaults for port and log level", () => {
  const config = loadServerConfig(valid);
  expect(config).toMatchObject({ databaseUrl: valid.DATABASE_URL, port: 8080, logLevel: "info" });
  expect(config.masterKey).toHaveLength(32);
});

test("GitHub defaults to github.com, and its URLs lose a trailing slash", () => {
  expect(loadServerConfig(valid).github).toEqual({
    clientId: "Iv23test",
    clientSecret: "client-secret-value",
    appId: "123456",
    appPrivateKey: valid.CHUB_GITHUB_APP_PRIVATE_KEY,
    webhookSecret: "webhook-secret-value",
    apiUrl: "https://api.github.com",
    webUrl: "https://github.com",
  });
  const proxied = loadServerConfig({
    ...valid,
    CHUB_GITHUB_API_URL: "http://proxy:1/",
    CHUB_GITHUB_WEB_URL: "http://proxy:1/_web/",
  });
  expect(loadServerConfig({ ...valid, CHUB_PUBLIC_URL: "https://chub.example/" }).publicUrl).toBe(
    "https://chub.example",
  );
  expect(proxied.github).toMatchObject({ apiUrl: "http://proxy:1", webUrl: "http://proxy:1/_web" });
});

test("invalid variables are named in schema order, never with their values", async () => {
  const masterKey = Buffer.alloc(16).toString("base64");
  const env = {
    ...valid,
    DATABASE_URL: undefined,
    CHUB_PORT: "abc",
    CHUB_MASTER_KEY: masterKey,
    CHUB_GITHUB_CLIENT_SECRET: undefined,
    CHUB_GITHUB_APP_ID: "my-app",
    CHUB_GITHUB_WEBHOOK_SECRET: "",
  };
  const loading = Promise.resolve().then(() => loadServerConfig(env));
  await expect(loading).rejects.toBeInstanceOf(ChubError);
  await expect(loading).rejects.toMatchObject({
    code: "CHUB_E_CONFIG_INVALID",
    details: {
      variables: [
        "DATABASE_URL",
        "CHUB_PORT",
        "CHUB_MASTER_KEY",
        "CHUB_GITHUB_CLIENT_SECRET",
        "CHUB_GITHUB_APP_ID",
        "CHUB_GITHUB_WEBHOOK_SECRET",
      ],
    },
  });
  await expect(loading.catch((err: unknown) => JSON.stringify(err))).resolves.not.toContain(masterKey);
});
