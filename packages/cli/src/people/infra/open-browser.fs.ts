// The `.fs` role suffix: starts the system's browser, best effort.
import { spawn } from "node:child_process";
import { type Logger } from "@chub/core";

const openers: Record<string, (url: string) => [string, string[]]> = {
  darwin: (url) => ["open", [url]],
  win32: (url) => ["cmd", ["/c", "start", "", url]],
};

/** Opens `url` in the default browser when a person is at a terminal. A failure is logged; the URL is printed too. */
export function openBrowser(url: string, logger: Logger): void {
  if (!process.stdout.isTTY) return;
  const [command, args] = (openers[process.platform] ?? ((target) => ["xdg-open", [target]]))(url);
  const child = spawn(command, args, { stdio: "ignore", detached: true });
  child.on("error", (err) => {
    logger.warn("cli.login.browser_unavailable", { reason: err.message });
  });
  child.unref();
}
