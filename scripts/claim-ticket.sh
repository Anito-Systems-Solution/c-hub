#!/usr/bin/env bash
# Claims a Ticket: refuses if assigned or blocked, else assigns you, labels it in-progress and comments.
# Usage: scripts/claim-ticket.sh <issue-number> [branch]
set -euo pipefail

number=${1:?usage: claim-ticket.sh <issue-number> [branch]}
branch=${2:-"ticket/$number"}
repo=$(gh repo view --json nameWithOwner --jq .nameWithOwner)
me=$(gh api user --jq .login)

read -r assignees blockers state labelled < <(gh api "repos/$repo/issues/$number" \
  --jq '"\(.assignees | length) \(.issue_dependencies_summary.blocked_by) \(.state) \([.labels[].name] | index("in-progress") != null)"')

if [[ "$state" != "open" ]]; then echo "Refused: #$number is $state."; exit 1; fi
if (( assignees > 0 )) || [[ "$labelled" == "true" ]]; then echo "Refused: #$number is already claimed."; exit 1; fi
if (( blockers > 0 )); then echo "Refused: #$number has $blockers open blocker(s)."; exit 1; fi

gh issue edit "$number" --repo "$repo" --add-assignee "$me" --add-label in-progress >/dev/null

# GitHub has no atomic claim: re-read, and back off if someone else got in at the same time.
claimants=$(gh api "repos/$repo/issues/$number" --jq '[.assignees[].login] | join(",")')
if [[ "$claimants" != "$me" ]]; then
  gh issue edit "$number" --repo "$repo" --remove-assignee "$me" >/dev/null
  # Leave the label only if someone else still holds the Ticket.
  [[ -z "$(gh api "repos/$repo/issues/$number" --jq '.assignees[].login')" ]] && \
    gh issue edit "$number" --repo "$repo" --remove-label in-progress >/dev/null
  echo "Refused: #$number was claimed at the same time by $claimants."
  exit 1
fi

agent=${CHUB_AGENT:-"unknown agent"}
gh issue comment "$number" --repo "$repo" \
  --body "Claimed by @$me ($agent) on branch \`$branch\` at $(date -u +%FT%TZ)." >/dev/null
echo "Claimed #$number."
