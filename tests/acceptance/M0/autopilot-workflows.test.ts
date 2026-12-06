import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { parse } from "yaml";
import { repoRoot } from "./repo-fixture.js";

// Workflow wiring: AC6, AC7, AC8, AC10 (placement) and AC-R1.

interface Step {
  name?: string;
  id?: string;
  if?: string;
  uses?: string;
  run?: string;
  with?: Record<string, unknown>;
  env?: Record<string, string>;
}
interface Job {
  if?: string;
  needs?: string | string[];
  outputs?: Record<string, string>;
  "runs-on": string;
  "timeout-minutes"?: number;
  permissions?: Record<string, string>;
  steps: Step[];
}
interface Workflow {
  on: Record<string, { inputs?: Record<string, Record<string, unknown>> } | null>;
  permissions: Record<string, string>;
  concurrency?: { group: string; "cancel-in-progress"?: boolean | string };
  jobs: Record<string, Job>;
}

const files = ["required", "autopilot-setup", "autopilot-ticket", "autopilot-post-merge"].map(
  (name) => `.github/workflows/${name}.yml`,
);
const load = (file: string) => parse(readFileSync(join(repoRoot, file), "utf8")) as Workflow;
const steps = (file: string) => Object.values(load(file).jobs).flatMap((job) => job.steps);

const KILL_SWITCH = "node scripts/autopilot.mjs enabled";
/** The build job holds no token that can read variables, so its switch decides on the `vars` value. */
const KILL_SWITCH_FROM_VARS = 'node scripts/autopilot.mjs enabled --value "$CHUB_AUTOPILOT_ENABLED"';
const GUARD_TOKEN = "${{ steps.guard-token.outputs.token }}";
const KILL_SWITCH_IF = "vars.CHUB_AUTOPILOT_ENABLED == 'true'";
/** Steps that write to GitHub: the claim, the push, the PR, auto-merge and the close. */
const WRITES = /claim-ticket\.sh|git\b[^\n|;&]*\bpush\b|gh pr create|gh pr merge|close-ticket\.sh/;
const SCAN = "node scripts/scan-bundle.mjs";
const CLAUDE_SECRETS = ["CLAUDE_CODE_OAUTH_TOKEN", "ANTHROPIC_API_KEY"];
const WRITE_SECRETS = ["BOT_GITHUB_TOKEN", "AUTOPILOT_APP_PRIVATE_KEY"];
const secretEnv = (name: string) => `\${{ secrets.${name} }}`;
const READ_ONLY = new Set(["read", "none"]);

/** Every step is pinned, keeps expressions out of run:, and scans right before it uploads. */
function expectSafeJob(file: string, name: string, job: Job): void {
  expect(job["runs-on"], `${file} ${name}`).toBe("ubuntu-latest");
  job.steps.forEach((step, index) => {
    if (step.uses !== undefined)
      expect(step.uses, `${file}: pinned by SHA`).toMatch(/^[\w.-]+\/[\w./-]+@[0-9a-f]{40}$/);
    // Untrusted strings (titles, bodies, comments, inputs) reach shell only through env:.
    expect(step.run ?? "", `${file}: no expression in run:`).not.toContain("${{");
    if (step.uses?.startsWith("actions/upload-artifact@") !== true) return;
    expect(step.with?.["retention-days"], `${file} upload retention`).toBeLessThanOrEqual(7);
    expect(job.steps[index - 1]?.run, `${file}: scan-bundle right before the upload`).toMatch(
      /^node scripts\/scan-bundle\.mjs (--refuse-secrets )?"\$RUNNER_TEMP\/[\w-]+"$/,
    );
  });
}

/** The kill switch gates the job, runs first and runs again right before every write. */
function expectKillSwitch(file: string, name: string, job: Job): void {
  expect(job.if, `${file} ${name}: job-level kill switch`).toContain(KILL_SWITCH_IF);
  // Only the checkout and the App token (which the switch reads with) come before it.
  const first = job.steps.findIndex((step) => step.run !== undefined);
  expect(job.steps[first]?.run, `${file} ${name}: first command`).toBe(
    name === "build" ? KILL_SWITCH_FROM_VARS : KILL_SWITCH,
  );
  for (const step of job.steps.slice(0, first))
    expect(step.uses, `${file} ${name}`).toMatch(/^actions\/(checkout|create-github-app-token)@/);
  job.steps.forEach((step, index) => {
    if (!WRITES.test(step.run ?? "")) return;
    const guard = job.steps[index - 1];
    expect(guard?.run, `${file} ${name}: kill switch before ${step.name ?? step.id ?? ""}`).toBe(KILL_SWITCH);
    expect(guard?.env?.["GH_TOKEN"]).toBe(GUARD_TOKEN);
  });
}

/** Every scan gets every secret its job may hold, so their values are redacted. */
function expectScansGetSecrets(file: string, name: string, job: Job): void {
  // The build job holds only Claude's: naming the others there would ship them to Claude's runner.
  const wanted = name === "build" ? CLAUDE_SECRETS : [...CLAUDE_SECRETS, ...WRITE_SECRETS];
  for (const step of job.steps.filter((each) => each.run?.startsWith(SCAN) === true)) {
    for (const secret of wanted)
      expect(step.env?.[secret], `${file} ${name} ${String(step.id)}`).toBe(secretEnv(secret));
  }
}

const ticket = () => load(".github/workflows/autopilot-ticket.yml");

test("M0-15a/AC6 The workflows are wired safely", () => {
  const lint = spawnSync("actionlint", files, { cwd: repoRoot, encoding: "utf8" });
  expect(lint.error, "actionlint must be on PATH").toBeUndefined();
  expect(lint.status, lint.stdout + lint.stderr).toBe(0);

  for (const file of files) {
    const workflow = load(file);
    // Write access is granted per job, never to the whole workflow.
    for (const access of Object.values(workflow.permissions)) expect(READ_ONLY, file).toContain(access);
    for (const [name, job] of Object.entries(workflow.jobs)) expectSafeJob(file, name, job);
  }
  expect(ticket().concurrency?.group).toBe("autopilot-ticket-${{ inputs.issue }}");
  for (const job of Object.values(ticket().jobs)) expect(job["timeout-minutes"]).toBeLessThanOrEqual(120);
});

test("M0-15a/AC6 The claim comes back whenever build or publish didn't succeed (sad path)", () => {
  const releaseJob = ticket().jobs["release"];
  expect(releaseJob?.needs).toEqual(["prepare", "build", "publish"]);
  expect(releaseJob?.if).toBe(
    "always() && needs.prepare.outputs.claimed == 'true' && (needs.build.result != 'success' || needs.publish.result != 'success')",
  );
  const release = releaseJob?.steps.find((step) => step.name === "Release the claim");
  expect(release?.run).toContain("<!-- autopilot:attempt failed -->");
  expect(release?.run).toContain("--remove-label in-progress --remove-assignee");
  expectOnlyRealFailuresMarked(releaseJob?.steps ?? []);
});

/** Only a real failure uses an attempt: infra gets its own marker; the kill switch and a cancellation none. */
function expectOnlyRealFailuresMarked(releaseSteps: Step[]): void {
  const release = releaseSteps.find((step) => step.name === "Release the claim");
  const verdict = releaseSteps.find((step) => step.id === "verdict");
  expect(release?.run).toContain("<!-- autopilot:attempt %s -->");
  expect(release?.env?.["VERDICT"]).toBe("${{ steps.verdict.outputs.verdict }}");
  expect(verdict?.run).toContain('node scripts/autopilot.mjs classify-failure --run "$GITHUB_RUN_ID" --issue "$ISSUE"');
  expect(verdict?.run).toContain("verdict=none");
}

test("M0-15a/AC6 Claude's runner holds no write token; publish applies its patches with no hooks", () => {
  const build = JSON.stringify(ticket().jobs["build"]);
  for (const name of WRITE_SECRETS) expect(build, `build names ${name}`).not.toContain(name);
  expect(build).not.toContain("create-github-app-token");
  const publish = ticket().jobs["publish"];
  expect(publish?.needs).toEqual(["prepare", "build"]);
  for (const step of publish?.steps.filter((each) => /\bgit\b.*\b(am|push)\b/.test(each.run ?? "")) ?? [])
    expect(step.run).toContain("-c core.hooksPath=/dev/null");
  const appToken = publish?.steps.find((step) => step.id === "app-token");
  expect(appToken?.with).toMatchObject({ "permission-contents": "write", "permission-pull-requests": "write" });

  // Every App token that writes asks for named permissions; only the kill switch's guard-token can't.
  const tokens = files.flatMap((file) =>
    steps(file).filter(
      (step) => step.uses?.startsWith("actions/create-github-app-token@") && step.id !== "guard-token",
    ),
  );
  for (const step of tokens)
    expect(
      Object.keys(step.with ?? {}).some((key) => key.startsWith("permission-")),
      String(step.id),
    ).toBe(true);
});

test("M0-15b/AC6 builds the dispatcher starts reach Claude; no other bot does", () => {
  // The dispatcher starts autopilot-ticket with `gh workflow run` on github.token, so the run's actor is
  // github-actions[bot]; claude-code-action refuses bots that aren't listed. Never '*'.
  const claude = ticket().jobs["build"]?.steps.find((step) => step.uses?.startsWith("anthropics/claude-code-action@"));
  const bots = String(claude?.with?.["allowed_bots"]).split(",");
  expect(bots).toEqual(["${{ needs.prepare.outputs.app-slug }}", "github-actions"]);
});

test("M0-15a/AC6 The aggregate check runs trusted code and never cancels a merge's run", () => {
  const required = load(".github/workflows/required.yml");
  const checkout = required.jobs["all-checks"]?.steps.find((step) => step.uses?.startsWith("actions/checkout@"));
  expect(checkout?.with?.["ref"]).toBe("${{ github.event.pull_request.base.sha || github.sha }}");
  expect(required.concurrency?.["cancel-in-progress"]).toBe("${{ github.event_name == 'pull_request' }}");
});

test("M0-15a/AC7 The kill switch gates every job, runs first and right before every write", () => {
  for (const file of [".github/workflows/autopilot-ticket.yml", ".github/workflows/autopilot-post-merge.yml"]) {
    for (const [name, job] of Object.entries(load(file).jobs)) {
      // Releasing the claim is the one write that still runs when the switch is off.
      if (name !== "release") expectKillSwitch(file, name, job);
    }
  }
});

test("M0-15a/AC8 Builds run at medium effort; the effort is an input", () => {
  const ticket = load(".github/workflows/autopilot-ticket.yml");
  expect(ticket.on["workflow_dispatch"]?.inputs?.["effort"]).toMatchObject({
    type: "choice",
    options: ["medium", "high"],
    default: "medium",
  });
  expect(ticket.on["workflow_call"]?.inputs?.["effort"]).toMatchObject({ default: "medium" });
  const claude = steps(".github/workflows/autopilot-ticket.yml").find((step) =>
    step.uses?.startsWith("anthropics/claude-code-action@"),
  );
  expect(claude?.with?.["claude_args"]).toContain("--model ${{ env.MODEL }} --effort ${{ inputs.effort }}");
  const summary = steps(".github/workflows/autopilot-ticket.yml").find((step) => step.name === "Check the effort");
  expect(summary?.run).toContain('echo "Effort: $EFFORT" >> "$GITHUB_STEP_SUMMARY"');
});

test("M0-15a/AC10 Every artifact is scanned before upload, and the transcript is uploaded as session-<n>", () => {
  const uploads = steps(".github/workflows/autopilot-ticket.yml").filter((step) =>
    step.uses?.startsWith("actions/upload-artifact@"),
  );
  expect(uploads.map((step) => step.with?.["name"])).toEqual([
    "autopilot-cost",
    "session-${{ inputs.issue }}",
    "patch-${{ inputs.issue }}",
  ]);
  for (const upload of uploads) expect(upload.if).toMatch(/steps\.scan-[\w-]+\.outcome == 'success'/);
  expect(uploads.at(-1)?.with?.["retention-days"]).toBe(1);
  for (const file of files) {
    for (const [name, job] of Object.entries(load(file).jobs)) expectScansGetSecrets(file, name, job);
  }
});

test("M0-15a/AC10 The transcript for the retro comes only from an autopilot-ticket run on main", () => {
  const find = steps(".github/workflows/autopilot-post-merge.yml").find((step) => step.id === "find-session");
  for (const rule of [".github/workflows/autopilot-ticket.yml", '.head_branch == "main"', "referenced_workflows"])
    expect(find?.run).toContain(rule);
});

test("M0-15a/AC-R1 The retro runs read-only at medium effort before the close", () => {
  const post = steps(".github/workflows/autopilot-post-merge.yml");
  const retro = post.findIndex((step) => step.id === "retro");
  const args = String(post[retro]?.with?.["claude_args"]);
  expect(args).toContain("--model claude-opus-5-5 --effort medium");
  expect(args).toContain("--allowedTools Read,Glob,Grep,Skill");
  expect(String(post[retro]?.with?.["prompt"])).toMatch(/^\/retro /);
  expect(post[retro - 1]?.run).toBe(KILL_SWITCH);
  const comment = post.find((step) => step.name === "Post the retro")?.run ?? "";
  for (const event of ["retro.failed", "retro.empty", "retro.posted", "<!-- retro:ticket -->", "transcript_missing"])
    expect(comment).toContain(event);
  const close = post.findIndex((step) => step.run?.includes("scripts/close-ticket.sh") === true);
  expect(close).toBeGreaterThan(retro);
  expect(post[close]?.env).toMatchObject({ CLOSE_TICKET_IGNORE_RUN_ID: "${{ github.run_id }}" });
});

test("BUG-233/AC1 A bug is built by the bug-fixer agent, which comes from main and asks for a root cause", () => {
  const prepare = ticket().jobs["prepare"] as Job;
  expect(prepare.outputs).toMatchObject({ kind: "${{ steps.kind.outputs.kind }}" });
  expect(String(prepare.steps.find((step) => step.id === "kind")?.run)).toContain('"bug"');

  const build = (ticket().jobs["build"] as Job).steps;
  const bring = build.findIndex((step) => step.name === "Bring the bug-fixer agent");
  const claude = build.findIndex((step) => step.id === "claude");
  expect(bring).toBeGreaterThan(-1);
  expect(bring, "the agent is in place before Claude starts").toBeLessThan(claude);
  const agentStep = build[bring] as Step;
  expect(agentStep.if).toBe("needs.prepare.outputs.kind == 'bug'");
  expect(String(agentStep.run)).toContain('git show "$GITHUB_SHA:$agent"');
  const { claude_args: args, prompt } = (build[claude] as Step).with ?? {};
  expect(String(args)).toContain("${{ needs.prepare.outputs.kind == 'bug' && '--agent bug-fixer' || '' }}");
  expect(String(prompt)).toContain("bug-verdict.md");
  expect(String(build.find((step) => step.name === "Export the commits")?.run)).toContain("Bug verdict:");
});

/** The bug-fixer's frontmatter and prompt body. */
function bugFixer(): { meta: { name: string; description: string; skills: string[] }; body: string } {
  const file = readFileSync(join(repoRoot, ".claude/agents/bug-fixer.md"), "utf8");
  const [, frontmatter = "", body = ""] = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(file) ?? [];
  return { meta: parse(frontmatter) as { name: string; description: string; skills: string[] }, body };
}

test("BUG-233/AC2 The bug-fixer agent preloads only skills it can load and demands an RCA", () => {
  const { meta, body } = bugFixer();
  expect(meta.name).toBe("bug-fixer");
  expect(meta.description).not.toBe("");
  expect(meta.skills).toEqual(expect.arrayContaining(["diagnosing-bugs", "tdd"]));
  for (const skill of meta.skills) {
    // A skill with disable-model-invocation can't be preloaded; it would be skipped silently.
    const skillFile = readFileSync(join(repoRoot, ".agents/skills", skill, "SKILL.md"), "utf8");
    expect(skillFile, skill).not.toMatch(/^disable-model-invocation:\s*true/m);
  }
  for (const section of ["## Root cause analysis", "Why no gate caught it", "Regression test", "already-fixed:"])
    expect(body, section).toContain(section);
});

test("BUG-289/AC1 A headless build never ends its turn waiting on background work, and commits before review (sad path)", () => {
  // Runs 47621234190 (#200) and 47621446065 (#281) did the work, started review agents in the background, ended
  // their turn to wait and so lost everything uncommitted: "Claude produced no commits."
  const build = (ticket().jobs["build"] as Job).steps;
  const { claude_args: args, prompt } = (build.find((step) => step.id === "claude") as Step).with ?? {};
  expect(String(args)).toMatch(/--disallowedTools [^\n]*ScheduleWakeup/);
  expect(String(args)).toMatch(/--disallowedTools [^\n]*Monitor/);
  const text = String(prompt);
  expect(text).toContain("Never end your turn while work is still running");
  expect(text.indexOf("Commit your work"), "work is committed before the review").toBeLessThan(
    text.indexOf("/code-review"),
  );
});
