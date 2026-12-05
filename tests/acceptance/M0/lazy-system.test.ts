import { spawn, spawnSync } from "node:child_process";
import { expect, inject, test } from "vitest";
import { inheritedRunVariable } from "../harness/global-setup.js";
import { repoRoot } from "./repo-fixture.js";

interface DockerEvent {
  Type: string;
  Action: string;
  Actor: { Attributes: Record<string, string> };
}

/** Every container and network created while `run` runs, read from `docker events` afterwards. */
async function dockerCreatesDuring(run: () => Promise<void>): Promise<DockerEvent[]> {
  const since = Math.floor(Date.now() / 1000).toString();
  await run();
  const until = (Math.floor(Date.now() / 1000) + 1).toString();
  const filters = ["--filter", "event=create", "--filter", "type=container", "--filter", "type=network"];
  const result = spawnSync(
    "docker",
    ["events", "--since", since, "--until", until, ...filters, "--format", "{{json .}}"],
    { encoding: "utf8" },
  );
  expect(result.status, result.stderr).toBe(0);
  return result.stdout
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as DockerEvent);
}

test("#211 an acceptance run of the layout scenario starts no container", async () => {
  // This run's own containers are chub-acc-<id>-…; anything else named chub-acc- comes from the child run.
  const ownPrefix = `chub-acc-${inject("chubRun").id}`;
  // A run of its own, not this run's inherited one (which failure-bundle.test.ts hands its child runs).
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => key !== inheritedRunVariable));
  let output = "";
  let status: number | null = null;

  const created = await dockerCreatesDuring(
    () =>
      new Promise((resolve) => {
        const child = spawn("pnpm", ["test:acceptance", "tests/acceptance/M0/layout.test.ts"], { cwd: repoRoot, env });
        const append = (chunk: Buffer) => {
          output += chunk.toString();
        };
        child.stdout.on("data", append);
        child.stderr.on("data", append);
        child.on("close", (code) => {
          status = code;
          resolve();
        });
      }),
  );

  const fromChild = created
    .map((event) => `${event.Type} ${event.Actor.Attributes.name ?? ""}`)
    .filter((name) => name.includes("chub-acc-") && !name.includes(ownPrefix));
  expect(fromChild).toEqual([]);
  expect(status, output).toBe(0);
});
