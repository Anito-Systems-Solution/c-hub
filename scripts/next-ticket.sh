#!/usr/bin/env bash
# Prints the next Ticket: the first open, unassigned, unblocked Ticket of the earliest open milestone Spec.
# See docs/agents/working-on-tickets.md. Replaced by `chub next` once M2 ships.
set -euo pipefail

repo=$(gh repo view --json nameWithOwner --jq .nameWithOwner)
spec=$(gh issue list --repo "$repo" --label spec --state open --json number,milestone \
  --jq 'sort_by(.milestone.number // 9999) | .[0].number // empty')

if [[ -z "$spec" ]]; then
  echo "No open milestone Spec: all milestones are done."
  exit 0
fi

next=$(gh api --paginate "repos/$repo/issues/$spec/sub_issues" --jq '.[]
  | select(.state == "open" and (.assignees | length) == 0 and .issue_dependencies_summary.blocked_by == 0)
  | select([.labels[].name] | index("ready-for-human") | not)
  | "#\(.number) \(.title)"' | head -n 1)

if [[ -z "$next" ]]; then
  echo "Spec #$spec: no Ticket is free right now (all claimed, blocked or done)."
  exit 0
fi
echo "$next"
