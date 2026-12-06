import { ChubError, LOG_LEVELS, type LogLevel } from "@chub/core";
import { z } from "zod";

const masterKeyBytes = 32;

// Key order is the order invalid variables are reported in.
const schema = z.object({
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  CHUB_PUBLIC_URL: z.url(),
  CHUB_PORT: z.coerce.number().int().min(1).max(65_535).default(8080),
  CHUB_LOG_LEVEL: z.enum(LOG_LEVELS).default("info"),
  CHUB_MASTER_KEY: z.base64().refine((key) => Buffer.from(key, "base64").length === masterKeyBytes),
  CHUB_GITHUB_CLIENT_ID: z.string().min(1),
  CHUB_GITHUB_CLIENT_SECRET: z.string().min(1),
  CHUB_GITHUB_APP_ID: z.string().regex(/^\d+$/),
  CHUB_GITHUB_APP_PRIVATE_KEY: z.string().min(1),
  CHUB_GITHUB_WEBHOOK_SECRET: z.string().min(1),
  CHUB_GITHUB_API_URL: z.url().default("https://api.github.com"),
  CHUB_GITHUB_WEB_URL: z.url().default("https://github.com"),
});

export interface ServerConfig {
  databaseUrl: string;
  /** Without a trailing slash, so paths can be appended. */
  publicUrl: string;
  port: number;
  logLevel: LogLevel;
  masterKey: Buffer;
  /** The GitHub App's OAuth client, its id, key and webhook secret, and where GitHub is (the replay proxy in tests). */
  github: {
    clientId: string;
    clientSecret: string;
    appId: string;
    appPrivateKey: string;
    webhookSecret: string;
    apiUrl: string;
    webUrl: string;
  };
}

/**
 * Reads the server's configuration from environment variables. Throws CHUB_E_CONFIG_INVALID naming every bad
 * variable in `details.variables`, never their values: CHUB_MASTER_KEY, CHUB_GITHUB_CLIENT_SECRET,
 * CHUB_GITHUB_APP_PRIVATE_KEY, CHUB_GITHUB_WEBHOOK_SECRET and DATABASE_URL are Secrets.
 */
export function loadServerConfig(env: Readonly<Record<string, string | undefined>>): ServerConfig {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const variables = [...new Set(parsed.error.issues.map((issue) => String(issue.path[0])))];
    throw new ChubError("CHUB_E_CONFIG_INVALID", { details: { variables } });
  }
  const values = parsed.data;
  return {
    databaseUrl: values.DATABASE_URL,
    publicUrl: values.CHUB_PUBLIC_URL.replace(/\/$/, ""),
    port: values.CHUB_PORT,
    logLevel: values.CHUB_LOG_LEVEL,
    masterKey: Buffer.from(values.CHUB_MASTER_KEY, "base64"),
    github: {
      clientId: values.CHUB_GITHUB_CLIENT_ID,
      clientSecret: values.CHUB_GITHUB_CLIENT_SECRET,
      appId: values.CHUB_GITHUB_APP_ID,
      appPrivateKey: values.CHUB_GITHUB_APP_PRIVATE_KEY,
      webhookSecret: values.CHUB_GITHUB_WEBHOOK_SECRET,
      apiUrl: values.CHUB_GITHUB_API_URL.replace(/\/$/, ""),
      webUrl: values.CHUB_GITHUB_WEB_URL.replace(/\/$/, ""),
    },
  };
}
