import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync, cpSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, expect, onTestFinished, test } from "vitest";
import { parse } from "yaml";
import { useChub } from "../harness/index.js";
import { jsonLines, outputTail, repoRoot, type CommandResult } from "./repo-fixture.js";

interface Step {
  id?: string;
  if?: string;
  uses?: string;
  run?: string;
  env?: Record<string, string>;
  with?: Record<string, string | boolean>;
}

interface Job {
  if?: string;
  needs?: string | string[];
  permissions?: Record<string, string>;
  outputs?: Record<string, string>;
  steps: Step[];
}

interface Workflow {
  on: Record<string, { branches?: string[] } | null>;
  permissions?: Record<string, string>;
  jobs: Record<string, Job>;
}

const workflowFiles = [".github/workflows/release-please.yml", ".github/workflows/release-dry-run.yml"];
const version = (JSON.parse(readFileSync(join(repoRoot, "package.json"), "utf8")) as { version: string }).version;

const workflow = (file: string): Workflow => parse(readFileSync(join(repoRoot, file), "utf8")) as Workflow;
const stepUsing = (job: Job, action: string): Step | undefined =>
  job.steps.find((step) => step.uses?.startsWith(`${action}@`) === true);

function script(args: string[], env: NodeJS.ProcessEnv = process.env): CommandResult {
  const result = spawnSync("bash", ["scripts/release-artifacts.sh", ...args], {
    cwd: repoRoot,
    encoding: "utf8",
    env,
    maxBuffer: 64 << 20,
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

/** A tarball laid out like `pnpm pack` output: `package/package.json` and the given files. */
function tarball(dir: string, options: { version: string; files: string[] }): string {
  const root = join(dir, `src-${options.version}-${String(options.files.length)}`);
  mkdirSync(join(root, "package", "dist"), { recursive: true });
  writeFileSync(join(root, "package", "package.json"), JSON.stringify({ name: "c-hub", version: options.version }));
  for (const file of options.files) cpSync(join(repoRoot, file), join(root, "package", file));
  writeFileSync(join(root, "package", "dist", "chub.js"), "");
  const file = join(dir, `c-hub-${options.version}-${String(options.files.length)}.tgz`);
  execFileSync("tar", ["-czf", file, "-C", root, "package"]);
  return file;
}

/** A missing job, so the assertions below fail on its fields instead of throwing. */
const missingJob: Job = { steps: [] };
const runsScript = (job: Job, subcommand: string): Step | undefined =>
  job.steps.find((step) => step.run?.includes(`scripts/release-artifacts.sh ${subcommand}`) === true);

function expectGatedOnRelease(job: Job): void {
  expect(job.needs).toContain("release-please");
  expect(job.if).toBe("needs.release-please.outputs.release_created == 'true'");
  expect(stepUsing(job, "actions/checkout")?.with?.["ref"]).toBe("${{ needs.release-please.outputs.tag_name }}");
}

function expectImageJob(image: Job): void {
  expect(image.permissions).toEqual({
    contents: "read",
    packages: "write",
    "id-token": "write",
    attestations: "write",
  });
  expect(image.outputs?.["image_digest"]).toBe("${{ steps.push.outputs.digest }}");
  const push = image.steps.find((step) => step.id === "push");
  expect(push?.uses).toMatch(/^docker\/build-push-action@/);
  expect(push?.with).toMatchObject({ platforms: "linux/amd64,linux/arm64", push: true });
  const tags = String(stepUsing(image, "docker/metadata-action")?.with?.["tags"]);
  const releaseVersion = "value=${{ needs.release-please.outputs.version }}";
  expect(tags).toContain(`type=semver,pattern={{version}},${releaseVersion}`);
  expect(tags).toContain(`type=semver,pattern={{major}}.{{minor}},${releaseVersion}`);
  expect(tags).toContain("type=raw,value=latest");
  expect(stepUsing(image, "actions/attest-build-provenance")?.with).toMatchObject({
    "subject-digest": "${{ steps.push.outputs.digest }}",
    "push-to-registry": true,
  });
  expect(runsScript(image, "publish-image")).toBeDefined();
}

function expectNpmJob(npm: Job): void {
  expect(npm.permissions).toEqual({ contents: "read", "id-token": "write" });
  expect(runsScript(npm, "publish-npm")?.env).toMatchObject({ NPM_TOKEN: "${{ secrets.NPM_TOKEN }}" });
  const scriptSource = readFileSync(join(repoRoot, "scripts/release-artifacts.sh"), "utf8");
  expect(scriptSource).toMatch(/npm publish "\$tarball" --provenance --access public/);
}

/** Every action pinned by SHA, and NPM_TOKEN only ever in an `env:` map. */
function expectPinnedAndTokenInEnv(file: Workflow): void {
  for (const step of Object.values(file.jobs).flatMap((job) => (job.steps as Step[] | undefined) ?? [])) {
    if (step.uses) expect(step.uses).toMatch(/@[0-9a-f]{40}$/);
    expect(`${step.run ?? ""}${JSON.stringify(step.with ?? {})}${step.if ?? ""}`).not.toContain("secrets.NPM_TOKEN");
  }
}

test("M0-10/AC1 the release job publishes the right things, wired correctly", () => {
  const lint = spawnSync("actionlint", workflowFiles, { cwd: repoRoot, encoding: "utf8" });
  expect(lint.error, "actionlint must be on PATH").toBeUndefined();
  expect(lint.status, lint.stdout + lint.stderr).toBe(0);

  const release = workflow(workflowFiles[0] ?? "");
  expect(release.permissions).toEqual({});
  expect(release.jobs["release-please"]?.outputs).toMatchObject({
    release_created: "${{ steps.release.outputs.release_created }}",
    tag_name: "${{ steps.release.outputs.tag_name }}",
    version: "${{ steps.release.outputs.version }}",
  });
  const image = release.jobs["publish-image"] ?? missingJob;
  const npm = release.jobs["publish-npm"] ?? missingJob;
  expectGatedOnRelease(image);
  expectGatedOnRelease(npm);
  expectImageJob(image);
  expectNpmJob(npm);

  const dryRun = workflow(workflowFiles[1] ?? "");
  expect(dryRun.on).toEqual({ pull_request: null, push: { branches: ["milestone/**"] } });
  expect(dryRun.permissions).toEqual({ contents: "read" });
  expect(Object.values(dryRun.jobs).some((job) => runsScript(job, "dry-run") !== undefined)).toBe(true);

  expectPinnedAndTokenInEnv(release);
  expectPinnedAndTokenInEnv(dryRun);
});

// AC2 and AC4 share one dry run: it builds the image (or reuses CI's `CHUB_IMAGE`, built from this same tree) and packs.
let dryRun: CommandResult;

beforeAll(() => {
  const image = process.env.CHUB_IMAGE;
  dryRun = script(image ? ["dry-run", "--image", image] : ["dry-run"]);
}, 600_000);

test("M0-10/AC2 the dry run builds the real image and the real tarball", () => {
  expect(dryRun.status, outputTail(dryRun)).toBe(0);
  const lines = jsonLines(dryRun.stdout);
  expect(lines.filter((line) => line.level === "error")).toEqual([]);
  expect(lines).toContainEqual(expect.objectContaining({ event: "release.image_checked", image_version: version }));
  const listed = lines.find((line) => line.event === "release.npm_dry_run")?.files;
  expect(listed).toEqual(expect.arrayContaining(["dist/chub.js", "package.json", "LICENSE", "NOTICE"]));
  expect(lines.at(-1)).toMatchObject({ event: "release.dry_run.completed", version, level: "info" });

  const image = `chub:${version}`;
  for (const file of ["/app/LICENSE", "/app/NOTICE"]) {
    const check = spawnSync("docker", ["run", "--rm", image, "test", "-s", file], { encoding: "utf8" });
    expect(check.status, `${image} lacks ${file}`).toBe(0);
  }
});

test("M0-10/AC3 a version mismatch blocks publishing", () => {
  const work = mkdtempSync(join(tmpdir(), "chub-release-"));
  onTestFinished(() => {
    rmSync(work, { recursive: true, force: true });
  });
  const stale = tarball(work, { version: "0.0.3", files: ["LICENSE", "NOTICE"] });
  const mismatch = script(["verify", "--version", "0.0.4", "--tarball", stale]);
  expect(mismatch.status, outputTail(mismatch)).toBe(1);
  expect(jsonLines(mismatch.stdout)).toContainEqual(
    expect.objectContaining({
      level: "error",
      event: "release.version_mismatch",
      tarball_version: "0.0.3",
      release_version: "0.0.4",
    }),
  );
  expect(mismatch.stdout + mismatch.stderr).not.toMatch(/npm publish|release\.npm_published/);

  const noNotice = tarball(work, { version: "0.0.4", files: ["LICENSE"] });
  const missing = script(["verify", "--version", "0.0.4", "--tarball", noNotice]);
  expect(missing.status, outputTail(missing)).toBe(1);
  expect(jsonLines(missing.stdout)).toContainEqual(
    expect.objectContaining({ level: "error", event: "release.notice_missing", missing: ["NOTICE"] }),
  );

  const good = tarball(work, { version: "0.0.4", files: ["LICENSE", "NOTICE"] });
  const passed = script(["verify", "--version", "0.0.4", "--tarball", good]);
  expect(passed.status, outputTail(passed)).toBe(0);
  expect(jsonLines(passed.stdout)).toContainEqual(expect.objectContaining({ event: "release.verified" }));
});

test("M0-10/AC4 the image published at a version runs that version", async () => {
  expect(dryRun.status, outputTail(dryRun)).toBe(0);
  const chub = await useChub();
  await chub.replaceImage(`chub:${version}`);

  const response = await chub.request("/healthz");
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ status: "ok", version });
});
