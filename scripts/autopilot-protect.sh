#!/usr/bin/env bash
# Creates or updates the two branch rulesets the autopilot relies on (ADR 0013): `main` and `milestone/**` need a
# PR, merge by squash only, refuse force-push and deletion, and need the one aggregate check `required / all-checks`.
# Idempotent: a ruleset with the same name is updated in place. Needs a token with administration: write (the App).
# Usage: GH_TOKEN=<app token> scripts/autopilot-protect.sh
set -euo pipefail

repo=${GITHUB_REPOSITORY:-$(gh repo view --json nameWithOwner --jq .nameWithOwner)}

# One correlation id per action: the workflow sets CHUB_CORRELATION_ID; a run by hand gets its own.
correlation_id=${CHUB_CORRELATION_ID:-local-$(date -u +%Y%m%dT%H%M%SZ)-$$}

log() {
  jq -nc --arg level "$1" --arg event "$2" --arg ruleset "$3" --arg correlation_id "$correlation_id" \
    '{time: (now | todate), level: $level, module: "scripts", feature: "autopilot", event: $event,
      correlation_id: $correlation_id, ruleset: $ruleset}' >&2
}

# GitHub names a check run after the job, so job `all-checks` in workflow `required` reports the context `all-checks`
# (the UI shows it as `required / all-checks`). integration_id 15368 is GitHub Actions: only Actions can satisfy it.
# do_not_enforce_on_create: GitHub otherwise refuses to create milestone/** (422), even from a green main commit.
# Merges into the branch still need all-checks.
ruleset() {
  local name=$1 include=$2
  jq -n --arg name "$name" --arg include "$include" '{
    name: $name,
    target: "branch",
    enforcement: "active",
    conditions: { ref_name: { include: [$include], exclude: [] } },
    bypass_actors: [],
    rules: [
      { type: "deletion" },
      { type: "non_fast_forward" },
      { type: "pull_request", parameters: {
          required_approving_review_count: 0,
          dismiss_stale_reviews_on_push: false,
          require_code_owner_review: false,
          require_last_push_approval: false,
          required_review_thread_resolution: false,
          allowed_merge_methods: ["squash"] } },
      { type: "required_status_checks", parameters: {
          strict_required_status_checks_policy: false,
          do_not_enforce_on_create: true,
          required_status_checks: [{ context: "all-checks", integration_id: 15368 }] } }
    ]
  }'
}

apply() {
  local name=$1 include=$2 id
  id=$(gh api "repos/$repo/rulesets?includes_parents=false" --paginate \
    --jq ".[] | select(.name == \"$name\") | .id" | head -n1)
  if [[ -n "$id" ]]; then
    ruleset "$name" "$include" | gh api --method PUT "repos/$repo/rulesets/$id" --input - >/dev/null
    log info autopilot.ruleset.updated "$name"
  else
    ruleset "$name" "$include" | gh api --method POST "repos/$repo/rulesets" --input - >/dev/null
    log info autopilot.ruleset.created "$name"
  fi
}

apply "autopilot: main" "refs/heads/main"
apply "autopilot: milestone" "refs/heads/milestone/**"
