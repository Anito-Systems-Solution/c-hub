#!/usr/bin/env bash
# Closes a finished Ticket with its completion comment (see docs/agents/working-on-tickets.md, step 8).
# Usage: scripts/close-ticket.sh <issue-number> <commit-sha> <summary-file>
#   CLOSE_TICKET_IGNORE_RUN_ID  a run id to leave out of the CI check: the autopilot's own, still-running closer run.
#   GH_RECORDING                tests only: serve every `gh` call from this JSON file instead of GitHub. Its keys are
#                               `gh` command lines (without `gh`, bash patterns allowed); its values the output, a
#                               string printed as is or JSON printed compact.
set -euo pipefail

if [[ -n "${GH_RECORDING:-}" ]]; then
  gh() {
    local key
    while IFS= read -r key; do
      # shellcheck disable=SC2053 # the key is a pattern on purpose
      if [[ "$*" == $key ]]; then
        jq -r --arg key "$key" '.[$key] | if type == "string" then . else tojson end' "$GH_RECORDING"
        return
      fi
    done < <(jq -r 'keys[]' "$GH_RECORDING")
    echo "GH_RECORDING: no recorded output for: gh $*" >&2
    return 1
  }
fi

number=${1:?usage: close-ticket.sh <issue-number> <commit-sha> <summary-file>}
commit=${2:?commit sha on the integration branch is required}
summary=${3:?summary file is required}
repo=$(gh repo view --json nameWithOwner --jq .nameWithOwner)

[[ -s "$summary" ]] || { echo "Refused: summary file is empty or missing."; exit 1; }

# Evidence, not claims: every CI run on this commit must have finished green.
# Per workflow, judge only its latest run: success, skipped and neutral pass; a cancelled run
# superseded by a later green run of the same workflow passes; anything else (or still running) refuses.
# The closer's own run (CLOSE_TICKET_IGNORE_RUN_ID) is still running while it checks, so it is left out.
runs=$(gh run list --repo "$repo" --commit "$commit" --json workflowName,conclusion,status,url,createdAt,databaseId)
latest=$(jq --arg ignore "${CLOSE_TICKET_IGNORE_RUN_ID:-}" \
  '[.[] | select((.databaseId | tostring) != $ignore)] | [group_by(.workflowName)[] | max_by(.createdAt)]' <<<"$runs")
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
