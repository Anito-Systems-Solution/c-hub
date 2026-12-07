import { ChubError } from "@chub/core";
import { type Command } from "commander";
import { runCommand } from "../../shared/run-command.js";
import { bodyOf, remoteErrorOf } from "../../shared/server-client.js";
import { originRemote } from "../infra/git-remote.fs.js";

const field = (value: unknown): string => (typeof value === "string" ? value : "?");
const record = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};

export function registerStatus(program: Command): void {
  program
    .command("status")
    .description("Show the server, who is signed in, and the Workspace and Project of this repo")
    .action(async () => {
      await runCommand("status", {}, async (context) => {
        const notSignedIn = () =>
          new ChubError("CHUB_E_NOT_LOGGED_IN", { message: "You're not signed in. Run `chub login --server <url>`." });
        const server = context.server;
        const stored = server === undefined ? undefined : context.store.read(server);
        if (server === undefined || stored === undefined) throw notSignedIn();
        const client = context.client();

        const meReply = await client.request("GET", "/v1/me", { token: stored.token });
        if (meReply.status === 401) throw notSignedIn();
        const me = bodyOf(meReply);
        context.print(`Server: ${server}`);
        context.print(`Person: ${field(me.login)}`);
        context.print(
          stored.store === "keychain" ? "Token: OS keychain" : `Token: file ${context.store.filePath} (no OS keychain)`,
        );

        const remote = await originRemote(process.cwd());
        if (remote === undefined) {
          const { message, hint, code } = new ChubError("CHUB_E_NO_GIT_REMOTE");
          context.print(`⚠ ${message} ${hint}   [${code}]`);
          return;
        }
        const path = `/v1/projects/resolve?remote=${encodeURIComponent(remote)}`;
        const reply = await client.request("GET", path, { token: stored.token });
        if (!reply.ok) throw remoteErrorOf(reply);
        const body = bodyOf(reply);
        context.logger.info("cli.status.resolved", { server });
        context.print(`Workspace: ${field(record(body.workspace).github_login)}`);
        context.print(`Project: ${field(record(body.project).remote)}`);
      });
    });
}
