import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Commit, Manifest as ManifestType, ReleasePullRequest, Strategy } from "release-please";
import { Manifest } from "release-please";
// Deep imports into release-please are safe only because package.json pins it exactly, at the version
// release-please-action bundles (17.6.0 in v5.0.0). Bump both together.
import { parseConventionalCommits } from "release-please/build/src/commit.js";
import { buildStrategy } from "release-please/build/src/factory.js";
import type { Scm } from "release-please/build/src/scm.js";
import { TagName } from "release-please/build/src/util/tag-name.js";
import { Version } from "release-please/build/src/version.js";
import { repoRoot } from "./repo-fixture.js";

const branch = "main";

/**
 * release-please's source-control interface, answered from the working tree instead of the GitHub API.
 * Only the read calls that config parsing and the Node strategy make are answered; anything else throws,
 * so a test can never reach GitHub. This is not a GitHub fake (verification.md §2): no GitHub exchange is under
 * test, only how release-please reads this repo's own files, and those are the real files.
 */
function workingTreeScm(root: string, overrides: Record<string, string>): Scm {
  const read = (path: string): string => overrides[path] ?? readFileSync(join(root, path), "utf8");
  const answers = {
    repository: { owner: "Anito-Systems-Solution", repo: "c-hub", defaultBranch: branch },
    getFileJson: (path: string): Promise<unknown> => Promise.resolve(JSON.parse(read(path))),
    getFileContentsOnBranch: (path: string) => {
      const parsedContent = read(path);
      const content = Buffer.from(parsedContent).toString("base64");
      return Promise.resolve({ sha: "working-tree", content, parsedContent, mode: "100644" });
    },
  };
  return new Proxy(answers, {
    get(target, property) {
      if (property in target) return target[property as keyof typeof target];
      if (property === "then") return undefined;
      throw new Error(`release-please asked for ${String(property)}, which these tests never answer`);
    },
  }) as unknown as Scm;
}

/** The root package's strategy, built by release-please from this repo's config and the given manifest. */
export async function rootStrategy(manifest = "{}"): Promise<{ manifest: ManifestType; strategy: Strategy }> {
  const scm = workingTreeScm(repoRoot, { ".release-please-manifest.json": manifest });
  const loaded = await Manifest.fromManifest(scm, branch);
  const config = loaded.repositoryConfig["."];
  if (!config) throw new Error("release-please-config.json has no root package");
  const strategy = await buildStrategy({ ...config, github: scm, path: ".", targetBranch: branch });
  return { manifest: loaded, strategy };
}

export function commit(message: string): Commit {
  return { sha: "abc1234", message, files: [] };
}

/**
 * The Release PR release-please would open for these commits, after the given release (or the first one).
 * Commits are parsed first, as `Manifest.buildPullRequests` does before handing them to the strategy.
 */
export async function releasePullRequest(
  strategy: Strategy,
  commits: Commit[],
  latest?: string,
): Promise<ReleasePullRequest> {
  const latestRelease = latest
    ? { tag: new TagName(Version.parse(latest), undefined, "-", true), sha: "def5678", notes: "" }
    : undefined;
  const pullRequest = await strategy.buildReleasePullRequest(parseConventionalCommits(commits), latestRelease);
  if (!pullRequest) throw new Error("release-please found nothing to release");
  return pullRequest;
}
