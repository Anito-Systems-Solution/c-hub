// The `.fs` role suffix: reads and writes `~/.chub/config.json` (or `$CHUB_HOME/config.json`).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { ChubError } from "@chub/core";

export interface CliConfig {
  server?: string;
}

/** The folder chub keeps its config, credentials and logs in: `$CHUB_HOME`, else `~/.chub`. */
export function chubHome(env: NodeJS.ProcessEnv = process.env): string {
  const override = env.CHUB_HOME;
  return override !== undefined && override !== "" ? override : join(homedir(), ".chub");
}

/** A server URL as chub stores and sends to it: no trailing slash. */
export function normalizeServer(url: string): string {
  return url.trim().replace(/\/+$/, "");
}

/** A JSON file of `home` as an object, `{}` when it isn't there; CHUB_E_CONFIG_INVALID when it isn't JSON. */
export function readJsonFile(home: string, name: string): Record<string, unknown> {
  const path = join(home, name);
  if (!existsSync(path)) return {};
  try {
    const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
    return typeof parsed === "object" && parsed !== null ? (parsed as Record<string, unknown>) : {};
  } catch (err) {
    throw new ChubError("CHUB_E_CONFIG_INVALID", {
      message: `${path} isn't valid JSON.`,
      hint: `Fix or delete ${path}, then try again.`,
      cause: err,
    });
  }
}

export function readConfig(home: string): CliConfig {
  const { server } = readJsonFile(home, "config.json");
  return typeof server === "string" && server !== "" ? { server } : {};
}

export function writeConfig(home: string, config: CliConfig): void {
  mkdirSync(home, { recursive: true });
  writeFileSync(join(home, "config.json"), `${JSON.stringify(config, null, 2)}\n`);
}
