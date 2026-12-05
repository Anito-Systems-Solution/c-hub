// `attempts`: retry once, then step aside (ADR 0013, working-on-tickets.md §The autopilot).
// The autopilot marks each ended attempt with a comment whose first line is a marker:
//   <!-- autopilot:attempt failed -->              an attempt used. Then `Autopilot attempt failed: <reason>` (or
//                                                  `Reason: <reason>`), optionally `PR: #<n>` (the attempt's PR),
//                                                  and `Run: <url>` (autopilot-ticket.yml, autopilot-pr-failed.yml)
//   <!-- autopilot:attempt conflict -->            a PR that conflicted and was rebuilt: the first one is free,
//                                                  every later one is an attempt. `Reason: <reason>`
//   <!-- autopilot:attempt infra next=<ISO> -->    an infrastructure failure: never an attempt; the item waits
//                                                  until <ISO>
// Only trusted authors' markers count (ADR 0024), so nobody can push a Ticket aside, or back in, by commenting.
import { allComments, issueNumber, log, ok, TRUSTED } from "./autopilot-github.mjs";

const FAILED = "<!-- autopilot:attempt failed -->";
const CONFLICT = "<!-- autopilot:attempt conflict -->";
const INFRA = /<!-- autopilot:attempt infra next=(\S+) -->/;

const reasonOf = (body) =>
  /^(?:Autopilot attempt failed|Reason): (.+)$/m.exec(body)?.[1].trim() ??
  body.split("\n").find((line) => line.trim() && !line.startsWith("<!--")) ??
  "no reason given";

/** What the next attempt on an issue is, from its comments in order. */
export function attemptState(comments) {
  const marked = comments.filter((comment) => TRUSTED.has(comment.author_association));
  const failed = marked.filter((comment) => comment.body.includes(FAILED));
  const conflicts = marked.filter((comment) => comment.body.includes(CONFLICT));
  const failures = marked.filter((comment) => failed.includes(comment) || conflicts.indexOf(comment) > 0);
  const infraNext =
    marked
      .map((comment) => INFRA.exec(comment.body)?.[1])
      .filter(Boolean)
      .at(-1) ?? null;
  const prLine = /^PR: #(\d+)\s*$/m.exec(failed.at(-1)?.body ?? "");
  const pr = prLine ? Number(prLine[1]) : null;
  const reasons = failures.map((comment) => reasonOf(comment.body));
  if (failures.length === 0) return { next: "build", failures: 0, infraNext };
  if (failures.length === 1) return { next: "retry", pr, failures: 1, infraNext, reasons };
  return { next: "step-aside", failures: failures.length, infraNext, reasons };
}

/** Who a Ticket that steps aside is handed to: AUTOPILOT_OWNER, else the repository's owner. */
export const ownerOf = (issue) => process.env.AUTOPILOT_OWNER || issue.repository_url.split("/").at(-2);

export function attempts(options, read) {
  const number = issueNumber(options);
  const issue = ok(read(`issues/${number}`), `issues/${number}`);
  const state = attemptState(allComments(number, read));
  const result =
    state.next === "step-aside"
      ? { next: state.next, reasons: state.reasons, notify: ownerOf(issue) }
      : { next: state.next, ...(state.next === "retry" ? { pr: state.pr } : {}) };
  log.info("autopilot.attempts", { issue: number, failures: state.failures, infra_next: state.infraNext, ...result });
  console.log(JSON.stringify(result));
  return 0;
}
