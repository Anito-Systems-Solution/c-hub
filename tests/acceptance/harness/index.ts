// The acceptance harness (ADR 0011, verification.md): what scenarios in tests/acceptance/<milestone>/ import.
import { capabilities, describeEachSandbox, onlySandbox, reader, sandboxKinds } from "./github/sandboxes.js";
import { cassettePath } from "./github/cassette.js";
import { githubMode } from "./github/proxy-session.js";
import { deliverWebhooks } from "./github/webhook-delivery.js";
import { addAndRemoveSecondRepo, uninstallApp } from "./github/sandbox-changes.js";
import { authorize, signInAndAuthorise } from "./github/oauth-authorize.js";

export { browser, waitForText } from "./browser.js";
export { useChub, type Chub, type ChubDatabase, type ChubOptions } from "./chub-system.js";
export { docker, dockerRun } from "./run.js";
export { installCli, isolatedHome, type InstalledCli } from "./cli-install.js";
export { step } from "./failure-bundle.js";
export { findLeaks } from "./secret-leak-check.js";
export { TEST_SECRETS } from "./test-secrets.js";
export { waitFor, type WaitOptions } from "./wait-for.js";
export type { Cassette, SandboxKind } from "./github/cassette.js";
export { redactCassette } from "./github/redact-cassette.js";
export { useGithubProxy, type ReplayProxy } from "./github/replay-proxy.js";
export { describeEachSandbox, onlySandbox, type Capabilities, type Sandbox } from "./github/sandboxes.js";

/** GitHub through the replay proxy (M0-14): both sandboxes, the read-only member, capabilities and webhooks. */
export const github = {
  sandboxes: sandboxKinds,
  /** `CHUB_GITHUB_MODE`: `replay` (default), `record` or `live`. */
  mode: githubMode,
  reader,
  capabilities,
  /** Where a scenario's cassette lives: `tests/fixtures/recorded/github/<suite>/<kind>/<scenario-id>.json`. */
  cassettePath,
  deliverWebhooks,
  /** Record mode: adds `<sandbox-repo>-second` to the test App's installation, then removes it. */
  addAndRemoveSecondRepo,
  /** Record mode: uninstalls the test App from the sandbox (its owner reinstalls it on github.com). */
  uninstallApp,
  /** The OAuth browser leg: chub's redirect to GitHub in, GitHub's callback URL (code and state) out. */
  authorize,
  /** On a page at github.com's sign-in or authorize page (record and live): signs in and authorises the test App. */
  signInAndAuthorise,
  describeEachSandbox,
  onlySandbox,
};
