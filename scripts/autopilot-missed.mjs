// `autopilot.mjs missed-closes`: the catch-up close (#281). A merge whose own push's checks didn't pass skipped its
// close in autopilot-post-merge; the next green commit that contains it closes it instead.
import { log, ok, required } from "./autopilot-github.mjs";

/**
 * The Ticket a merged PR closes: only a PR from `ticket/<n>-*` or `bug/<n>-*` maps to one. On `main` only the App's
 * machinery bugs do (ADR 0030); a person's merge there is attended work that closes itself.
 */
export function ticketOf(pr, branch) {
  const match = /^(ticket|bug)\/(\d+)(?:-|$)/.exec(pr.head.ref);
  if (!match) return { skip: "not-a-ticket-branch" };
  if (branch === "main" && match[1] !== "bug") return { skip: "not-a-bug-branch" };
  if (branch === "main" && pr.user?.type !== "Bot") return { skip: "not-the-autopilot" };
  return { issue: Number(match[2]), pr: pr.number };
}

/**
 * Earlier merges into `branch` whose Ticket a green `sha` should close too: their own push's checks didn't pass (a
 * newer push cancelled them, say), so their own close was skipped. A merge counts when it maps to a Ticket, isn't
 * `sha` itself, its issue is open and wasn't closed after the merge (closed and reopened is a person's call), and its
 * merge commit is an ancestor of `sha`. Oldest merge first.
 */
function missedMerges({ pulls, sha, branch }, read) {
  return pulls
    .filter((pull) => pull.merged_at && pull.merge_commit_sha !== sha)
    .map((pull) => ({ pull, ticket: ticketOf(pull, branch) }))
    .filter(({ ticket }) => ticket.issue !== undefined)
    .filter(({ pull, ticket }) => {
      const issue = ok(read(`issues/${ticket.issue}`), `issues/${ticket.issue}`);
      return issue.state === "open" && !(issue.closed_at && issue.closed_at > pull.merged_at);
    })
    .filter(({ pull }) => {
      // `ahead` or `identical`: sha has every commit of the merge, so the merge rode in on it.
      const path = `compare/${pull.merge_commit_sha}...${sha}?per_page=1`;
      return ["ahead", "identical"].includes(ok(read(path), path).status);
    })
    .sort((a, b) => a.pull.merged_at.localeCompare(b.pull.merged_at))
    .map(({ pull, ticket }) => ({ ...ticket, merge_commit: pull.merge_commit_sha }));
}

export function missedCloses(options, read) {
  const sha = required(options, "sha");
  const branch = required(options, "branch");
  // The last 100 closed PRs into the branch: a missed close is caught by the next green merge, so it is never older.
  const path = `pulls?state=closed&base=${branch}&sort=updated&direction=desc&per_page=100`;
  const result = missedMerges({ pulls: ok(read(path), path), sha, branch }, read);
  log.info("autopilot.missed_closes", { sha, branch, count: result.length, issues: result.map((item) => item.issue) });
  console.log(JSON.stringify(result));
  return 0;
}
