import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { parse } from "yaml";
import { repoRoot } from "./repo-fixture.js";

// The model test (AE-12, #309): the dispatcher alternates Sonnet and Opus while AUTOPILOT_MODEL_TEST is on, and
// autopilot-ticket.yml builds with the model it's given. Which item gets which model: autopilot-loop.test.ts.

interface Step {
  name?: string;
  id?: string;
  run?: string;
  env?: Record<string, string>;
}
interface Workflow {
  on: Record<string, { inputs: Record<string, Record<string, unknown>> }>;
  jobs: Record<string, { env?: Record<string, string>; steps: Step[] }>;
}

const load = (file: string) => parse(readFileSync(join(repoRoot, `.github/workflows/${file}`), "utf8")) as Workflow;
const stepsOf = (workflow: Workflow) => Object.values(workflow.jobs).flatMap((job) => job.steps);
const named = (steps: Step[], name: string): Step => steps.find((step) => step.name === name || step.id === name) ?? {};

const OPUS = "claude-opus-5-5";

test("AE-12 the model is an input, Opus by default, checked before Claude starts and recorded", () => {
  const ticket = load("autopilot-ticket.yml");
  expect(ticket).toMatchObject({
    on: {
      workflow_dispatch: { inputs: { model: { type: "choice", options: [OPUS, "claude-sonnet-5-5"], default: OPUS } } },
      workflow_call: { inputs: { model: { default: OPUS } } },
    },
    jobs: { build: { env: { MODEL: `\${{ inputs.model || '${OPUS}' }}` } } },
  });
  const steps = stepsOf(ticket);
  expect(named(steps, "Check the effort").run).toContain(`case "$MODEL" in ${OPUS} | claude-sonnet-5-5) ;;`);
  expect(named(steps, "Record the cost").run).toContain('--model "$MODEL"');
});

test("AE-12 the dispatcher reads the variable and passes each item's model on", () => {
  const steps = stepsOf(load("autopilot.yml"));
  expect(named(steps, "select").env).toMatchObject({ AUTOPILOT_MODEL_TEST: "${{ vars.AUTOPILOT_MODEL_TEST }}" });
  const start = named(steps, "Start the Ticket build");
  expect(start.env).toMatchObject({ MODEL: `\${{ matrix.model || '${OPUS}' }}` });
  expect(start.run).toContain('-f model="$MODEL"');
});
