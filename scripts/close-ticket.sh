#!/usr/bin/env bash
# Closes a finished Ticket with its completion comment (see docs/agents/working-on-tickets.md, step 8).
# Usage: scripts/close-ticket.sh <issue-number> <commit-sha> <summary-file>
set -euo pipefail

number=${1:?usage: close-ticket.sh <issue-number> <commit-sha> <summary-file>}
commit=${2:?commit sha on the integration branch is required}
summary=${3:?summary file is required}
repo=$(gh repo view --json nameWithOwner --jq .nameWithOwner)

[[ -s "$summary" ]] || { echo "Refused: summary file is empty or missing."; exit 1; }

# Evidence, not claims: every CI run on this commit must have finished green.
# Per workflow, judge only its latest run: success, skipped and neutral pass; a cancelled run
# superseded by a later green run of the same workflow passes; anything else (or still running) refuses.
runs=$(gh run list --repo "$repo" --commit "$commit" --json workflowName,conclusion,status,url,createdAt)
latest=$(jq '[group_by(.workflowName)[] | max_by(.createdAt)]' <<<"$runs")
total=$(jq 'length' <<<"$latest")
bad=$(jq '[.[] | select(.status != "completed" or (.conclusion | IN("success","skipped","neutral") | not))]' <<<"$latest")
if (( total == 0 )); then echo "Refused: no CI run found for $commit."; exit 1; fi
if (( $(jq 'length' <<<"$bad") > 0 )); then
  echo "Refused: CI on $commit is not green:"
  jq -r '.[] | "  \(.workflowName): \(.status)/\(.conclusion // "-")  \(.url)"' <<<"$bad"
  exit 1
fi
links=$(jq -r '.[] | "- \(.workflowName): \(.url)"' <<<"$latest")

body=$(printf '## Done\n\n%s\n\nMerged into the integration branch as %s.\n\nGreen CI:\n%s\n' "$(cat "$summary")" "$commit" "$links")
gh issue comment "$number" --repo "$repo" --body "$body" >/dev/null
gh issue edit "$number" --repo "$repo" --remove-label in-progress >/dev/null
gh issue close "$number" --repo "$repo" --reason completed >/dev/null
echo "Closed #$number."
