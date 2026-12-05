#!/usr/bin/env bash
# Closes a finished Ticket with its completion comment (see docs/agents/working-on-tickets.md, step 7).
# Usage: scripts/close-ticket.sh <issue-number> <commit-sha> <summary-file>
set -euo pipefail

number=${1:?usage: close-ticket.sh <issue-number> <commit-sha> <summary-file>}
commit=${2:?commit sha on the integration branch is required}
summary=${3:?summary file is required}
repo=$(gh repo view --json nameWithOwner --jq .nameWithOwner)

[[ -s "$summary" ]] || { echo "Refused: summary file is empty or missing."; exit 1; }

# Evidence, not claims: every CI run on this commit must have finished green.
runs=$(gh run list --repo "$repo" --commit "$commit" --json conclusion,status,url)
total=$(jq 'length' <<<"$runs")
green=$(jq '[.[] | select(.status == "completed" and .conclusion == "success")] | length' <<<"$runs")
if (( total == 0 )); then echo "Refused: no CI run found for $commit."; exit 1; fi
if (( green != total )); then
  echo "Refused: $((total - green)) of $total CI run(s) on $commit are not green:"
  jq -r '.[] | select(.conclusion != "success") | "  \(.status)/\(.conclusion // "-")  \(.url)"' <<<"$runs"
  exit 1
fi
links=$(jq -r '.[] | "- \(.url)"' <<<"$runs")

body=$(printf '## Done\n\n%s\n\nMerged into the integration branch as %s.\n\nGreen CI:\n%s\n' "$(cat "$summary")" "$commit" "$links")
gh issue comment "$number" --repo "$repo" --body "$body" >/dev/null
gh issue edit "$number" --repo "$repo" --remove-label in-progress >/dev/null
gh issue close "$number" --repo "$repo" --reason completed >/dev/null
echo "Closed #$number."
