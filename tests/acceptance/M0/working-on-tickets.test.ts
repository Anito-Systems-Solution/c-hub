import { expect, test } from "vitest";
import { readRepoFile } from "./repo-fixture.js";

/** The numbered step of the Ticket lifecycle that starts with the bold `label`, up to the next numbered step. */
function lifecycleStep(markdown: string, label: string): string {
  const start = markdown.indexOf(`. **${label}**`);
  expect(start, `step "**${label}**"`).toBeGreaterThan(-1);
  const end = markdown.slice(start + 1).search(/\n\d+\. \*\*/);
  return markdown.slice(start, end === -1 ? undefined : start + 1 + end);
}

// Bug #210: a PR that conflicts with its base starts no `pull_request` runs, and `gh pr checks` only says
// "no checks reported", so an agent waiting for PR checks waited on nothing.
test("#210 the PR-checks guidance says what to do when no checks start", () => {
  const finish = lifecycleStep(readRepoFile("docs/agents/working-on-tickets.md"), "Finish:");
  expect(finish).toMatch(/wait for every PR check to pass/);
  expect(finish).toMatch(/no checks start after a push/);
  expect(finish).toContain("`gh pr view <n> --json mergeable`");
  expect(finish).toContain("`CONFLICTING`");
  expect(finish).toMatch(/merge the PR's base branch \(the integration branch, or `main`\) into the branch/);
});
