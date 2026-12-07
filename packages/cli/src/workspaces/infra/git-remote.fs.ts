// The `.fs` role suffix: asks git for the `origin` remote of the folder the command runs in.
import { execFile } from "node:child_process";

/** `git remote get-url origin` in `cwd`, or undefined outside a repo or without that remote. */
export function originRemote(cwd: string): Promise<string | undefined> {
  return new Promise((resolve) => {
    execFile("git", ["remote", "get-url", "origin"], { cwd, timeout: 5000 }, (err, stdout) => {
      const url = stdout.trim();
      resolve(err !== null || url === "" ? undefined : url);
    });
  });
}
