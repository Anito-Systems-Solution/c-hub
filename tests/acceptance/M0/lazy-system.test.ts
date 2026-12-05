import { spawn, spawnSync } from "node:child_process";
import { expect, inject, test } from "vitest";
import { inheritedRunVariable } from "../harness/global-setup.js";
import { ensureRunStarted } from "../harness/run.js";
import { repoRoot } from "./repo-fixture.js";

interface DockerEvent {
  Type: string;
  Action: string;
  Actor: { Attributes: Record<string, string> };
}

/** The containers and networks created, and the images tagged, while `run` runs, read from `docker events`. */
async function dockerEventsDuring(run: () => Promise<void>): Promise<DockerEvent[]> {
  const since = Math.floor(Date.now() / 1000).toString();
  await run();
  const until = (Math.floor(Date.now() / 1000) + 1).toString();
  const filters = ["type=container", "type=network", "type=image", "event=create", "event=tag"].flatMap((filter) => [
    "--filter",
    filter,
  ]);
  const result = spawnSync(
    "docker",
    ["events", "--since", since, "--until", until, ...filters, "--format", "{{json .}}"],
    {
      encoding: "utf8",
    },
  );
  expect(result.status, result.stderr).toBe(0);
  return result.stdout
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as DockerEvent);
}

function runAcceptance(file: string, env: NodeJS.ProcessEnv): Promise<{ status: number | null; output: string }> {
  const child = spawn("pnpm", ["test:acceptance", file], { cwd: repoRoot, env });
  let output = "";
  const append = (chunk: Buffer) => {
    output += chunk.toString();
  };
  child.stdout.on("data", append);
  child.stderr.on("data", append);
  return new Promise((resolve) => {
    child.on("close", (status) => {
      resolve({ status, output });
    });
  });
}

test("#211 an acceptance run of the layout scenario starts no container", async () => {
  // This run finishes its own start first, so a chub:acceptance tag seen below can only come from the child run.
  const ownPrefix = `chub-acc-${(await ensureRunStarted(inject("chubRun"))).id}`;
  // A run of its own (not this one, inherited), with no CHUB_IMAGE, so an eager start would build the image too.
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => key !== inheritedRunVariable && key !== "CHUB_IMAGE"),
  );
  let child = { status: null as number | null, output: "" };

  const events = await dockerEventsDuring(async () => {
    child = await runAcceptance("tests/acceptance/M0/layout.test.ts", env);
  });

  const fromChild = events
    .map((event) => `${event.Type} ${event.Action} ${event.Actor.Attributes.name ?? ""}`)
    .filter((line) => (line.includes("chub-acc-") && !line.includes(ownPrefix)) || line.endsWith("chub:acceptance"));
  expect(fromChild).toEqual([]);
  expect(child.status, child.output).toBe(0);
});
