// The acceptance harness (ADR 0011, verification.md): what scenarios in tests/acceptance/<milestone>/ import.
import { capabilities, describeEachSandbox, onlySandbox, reader, sandboxKinds } from "./github/sandboxes.js";
import { githubMode } from "./github/proxy-session.js";
import { deliverWebhooks } from "./github/webhook-delivery.js";

export { browser, waitForText } from "./browser.js";
export { useChub, type Chub, type ChubDatabase, type ChubOptions } from "./chub-system.js";
export { docker, dockerRun } from "./global-setup.js";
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
  deliverWebhooks,
  describeEachSandbox,
  onlySandbox,
};
