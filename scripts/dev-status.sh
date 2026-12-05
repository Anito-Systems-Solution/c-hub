#!/usr/bin/env bash
# Development status: progress per milestone, what's in progress now, and the next Ticket.
set -euo pipefail

repo=$(gh repo view --json nameWithOwner --jq .nameWithOwner)

echo "Milestones (closed / total issues):"
gh api --paginate "repos/$repo/milestones?state=all" --jq 'sort_by(.number) | .[]
  | "  \(.title): \(.closed_issues) / \(.open_issues + .closed_issues)\(if .state == "closed" then "  ✓ released" else "" end)"'

echo
echo "In progress:"
gh issue list --repo "$repo" --label in-progress --state open --json number,title,assignees \
  --jq 'if length == 0 then "  (nothing)" else .[] | "  #\(.number) \(.title) — \([.assignees[].login] | join(", "))" end'

echo
echo "Next: $("$(dirname "$0")/next-ticket.sh")"
