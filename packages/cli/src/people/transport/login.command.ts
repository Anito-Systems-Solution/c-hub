import { hostname } from "node:os";
import { setTimeout as sleep } from "node:timers/promises";
import { ChubError } from "@chub/core";
import { type Command } from "commander";
import { normalizeServer, writeConfig } from "../../shared/cli-config.fs.js";
import { runCommand } from "../../shared/run-command.js";
import { bodyOf, remoteErrorOf, type Reply } from "../../shared/server-client.js";
import { type PollAnswer, waitForApproval } from "../domain/device-login.js";
import { openBrowser } from "../infra/open-browser.fs.js";

const text = (value: unknown, name: string): string => {
  if (typeof value !== "string" || value === "")
    throw new ChubError("CHUB_E_INTERNAL", { message: `The server's answer has no "${name}".` });
  return value;
};

/** One poll's reply as the domain's answer. */
function answerOf(reply: Reply): PollAnswer {
  const body = typeof reply.body === "object" && reply.body !== null ? (reply.body as Record<string, unknown>) : {};
  if (reply.ok) {
    const person = (body.person ?? {}) as Record<string, unknown>;
    return {
      kind: "approved",
      grant: { token: text(body.access_token, "access_token"), login: text(person.login, "person.login") },
    };
  }
  switch (body.error) {
    case "authorization_pending":
      return { kind: "pending" };
    case "slow_down":
      return { kind: "slow_down", intervalSeconds: typeof body.interval === "number" ? body.interval : undefined };
    case "expired_token":
      return { kind: "expired" };
    case "access_denied":
      return { kind: "denied" };
    default:
      throw remoteErrorOf(reply);
  }
}

export function registerLogin(program: Command): void {
  program
    .command("login")
    .description("Sign in to a chub server through the browser")
    .option("--server <url>", "the chub server's URL")
    .action(async (options: { server?: string }) => {
      const server = options.server === undefined ? undefined : normalizeServer(options.server);
      await runCommand("login", { server }, async (context) => {
        const client = context.client();
        const code = bodyOf(await client.request("POST", "/v1/auth/device", { body: { machine_name: hostname() } }));
        const deviceCode = text(code.device_code, "device_code");
        const url = text(code.verification_uri_complete, "verification_uri_complete");
        context.print(`Open ${url}`);
        context.print(`and approve the code ${text(code.user_code, "user_code")}`);
        context.logger.info("cli.login.code_shown", { server: client.server });
        openBrowser(url, context.logger);

        const grant = await waitForApproval({
          poll: async () =>
            answerOf(await client.request("POST", "/v1/auth/device/token", { body: { device_code: deviceCode } })),
          sleep: (milliseconds) => sleep(milliseconds),
          now: Date.now,
          intervalSeconds: typeof code.interval === "number" ? code.interval : 5,
          expiresInSeconds: typeof code.expires_in === "number" ? code.expires_in : 900,
        });
        const store = context.store.write(client.server, grant.token);
        writeConfig(context.home, { server: client.server });
        context.logger.info("cli.login.completed", { server: client.server, login: grant.login, store });
        context.print(`Signed in to ${client.server} as ${grant.login}`);
      });
    });
}
