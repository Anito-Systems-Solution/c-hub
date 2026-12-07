// The frame every command runs in: a correlation id, a log file, started/completed lines and the error format.
import { ChubError, newCorrelationId, type Logger } from "@chub/core";
import { chubHome, readConfig } from "./cli-config.fs.js";
import { openCliLogger } from "./cli-logger.fs.js";
import { CredentialStore, loadKeychain } from "./credential-store.js";
import { describeError, tildePath } from "./print-error.js";
import { createServerClient, type ServerClient } from "./server-client.js";

export interface CommandContext {
  correlationId: string;
  logger: Logger;
  home: string;
  store: CredentialStore;
  /** The server named by `--server`, else by the config; undefined when neither is set. */
  server: string | undefined;
  /** A client for `server`, or a NOT_LOGGED_IN error when it's unset. */
  client(): ServerClient;
  print(line: string): void;
}

/** CHUB_E_NOT_LOGGED_IN with the instruction a person needs. */
export function notSignedIn(): ChubError {
  return new ChubError("CHUB_E_NOT_LOGGED_IN", { message: "You're not signed in. Run `chub login --server <url>`." });
}

function contextOf(parts: Pick<CommandContext, "correlationId" | "logger" | "home" | "store" | "server">) {
  const { correlationId, server } = parts;
  const context: CommandContext = {
    ...parts,
    logger: parts.logger.child({ correlation_id: correlationId }),
    client() {
      if (server === undefined) throw notSignedIn();
      return createServerClient({ server, correlationId, logger: context.logger });
    },
    print: (line) => {
      process.stdout.write(`${line}\n`);
    },
  };
  return context;
}

/** Runs `action` as the command `name`; exits 1 with the §4 error lines when it throws. */
export async function runCommand(
  name: string,
  options: { server?: string | undefined },
  action: (context: CommandContext) => Promise<void>,
): Promise<void> {
  const home = chubHome();
  const correlationId = newCorrelationId();
  const { logger, path } = openCliLogger({ home, command: name });
  const started = Date.now();
  const completed = { correlation_id: correlationId, command: name };
  logger.info("cli.command.started", completed);
  try {
    const store = new CredentialStore(home, await loadKeychain(), logger);
    const server = options.server ?? readConfig(home).server;
    await action(contextOf({ correlationId, logger, home, store, server }));
    logger.info("cli.command.completed", { ...completed, duration_ms: Date.now() - started });
  } catch (err) {
    const printed = describeError(err, { correlationId, logPath: tildePath(path, process.env.HOME) });
    logger.error("cli.command.failed", err, { ...completed, error_code: printed.code });
    logger.info("cli.command.completed", { ...completed, duration_ms: Date.now() - started, error_code: printed.code });
    process.stderr.write(`${printed.lines.join("\n")}\n`);
    process.exitCode = 1;
  }
}
