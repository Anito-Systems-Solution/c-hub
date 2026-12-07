import { type Command } from "commander";
import { runCommand } from "../../shared/run-command.js";

export function registerLogout(program: Command): void {
  program
    .command("logout")
    .description("Remove the stored token")
    .action(async () => {
      await runCommand("logout", {}, (context) => {
        if (context.server !== undefined) context.store.remove(context.server);
        context.print(context.server === undefined ? "Not signed in." : `Signed out of ${context.server}.`);
        return Promise.resolve();
      });
    });
}
