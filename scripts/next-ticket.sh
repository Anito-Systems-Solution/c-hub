#!/usr/bin/env bash
# Prints the next Ticket: the first open, unassigned, unblocked Ticket of the earliest open milestone Spec. When none
# is free, it says who holds each claimed Ticket, which wait for a person and which open Tickets block the rest.
# See docs/agents/working-on-tickets.md. Replaced by `chub next` once M2 ships.
set -euo pipefail

repo=$(gh repo view --json nameWithOwner --jq .nameWithOwner)
spec=$(gh issue list --repo "$repo" --label spec --state open --json number,milestone \
  --jq 'sort_by(.milestone.number // 9999) | .[0].number // empty')

if [[ -z "$spec" ]]; then
  echo "No open milestone Spec: all milestones are done."
  exit 0
fi

open=$(gh api --paginate "repos/$repo/issues/$spec/sub_issues" --jq '.[] | select(.state == "open")' | jq -s .)
next=$(jq -r '.[]
  | select((.assignees | length) == 0 and .issue_dependencies_summary.blocked_by == 0)
  | select([.labels[].name] | index("ready-for-human") | not)
  | "#\(.number) \(.title)"' <<<"$open" | head -n 1)

if [[ -n "$next" ]]; then
  echo "$next"
  # Where the Ticket fits in the system map (#282). Fail-soft: a map that can't be read never hides the Ticket.
  number=${next%% *}
  component=$(node "$(dirname "$0")/map.mjs" show --ticket "${number#\#}" --json 2>/dev/null |
    jq -r '"Map: \(.id) (\(.name)); `pnpm map \(.id)` for its Tickets, dependencies and paths"') || component=""
  echo "${component:-Map: no component lists $number yet (pnpm map)}"
  exit 0
fi

# Nothing free is normal while others build: say who holds each claimed Ticket and what blocks the rest.
echo "Spec #$spec: no Ticket is free right now (all claimed, blocked or done)."
for number in $(jq -r '.[] | select((.assignees | length) > 0) | .number' <<<"$open"); do
  login=$(jq -r --argjson n "$number" '.[] | select(.number == $n) | .assignees[0].login' <<<"$open")
  # The latest claim comment from claim-ticket.sh names the agent: "Claimed by @<login> (<agent>) on branch ...".
  agent=$(gh api --paginate "repos/$repo/issues/$number/comments" \
    --jq '.[].body | capture("^Claimed by @[^ ]+ \\((?<agent>[^)]*)\\)") | .agent' | tail -n 1)
  if [[ "$agent" == autopilot ]]; then
    echo "  #$number is being built by the autopilot ($login)"
  else
    echo "  #$number is claimed by @$login${agent:+ ($agent)}"
  fi
done
for number in $(jq -r '.[] | select((.assignees | length) == 0)
  | select([.labels[].name] | index("ready-for-human")) | .number' <<<"$open"); do
  echo "  #$number waits for a person (ready-for-human)"
done
blocked=$(jq -r '.[] | select((.assignees | length) == 0 and .issue_dependencies_summary.blocked_by > 0) | .number' <<<"$open")
for number in $blocked; do
  gh api "repos/$repo/issues/$number/dependencies/blocked_by" \
    --jq ".[] | select(.state == \"open\") | \"\\(.number) $number\""
done | sort -n -k1,1 -k2,2 | awk -v chained=" $(tr '\n' ' ' <<<"$blocked")" '
  # Only the Tickets that hold the rest up: a blocker that is itself blocked waits behind another, so it is left out.
  index(chained, " " $1 " ") { next }
  $1 != last { if (last) print line; line = "  #" $1 " blocks #" $2; last = $1; next }
  { line = line ", #" $2 }
  END { if (last) print line }'
exit 0
