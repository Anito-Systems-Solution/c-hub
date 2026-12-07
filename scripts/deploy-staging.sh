#!/usr/bin/env bash
# Deploys a chub release to the owner's Dokploy server as staging, through the Dokploy API only (M0-11, ADR 0011).
# Prints JSON lines (scripts/log.mjs) and, for `plan`, one plain line per step. Needs bash, curl, jq, openssl and node.
# Usage:
#   scripts/deploy-staging.sh <version>                         plan, snapshot, deploy, wait for /healthz, set the App's webhook URL
#   scripts/deploy-staging.sh plan --version <v> [--from <state.json>]   the list of API calls; read-only (live without --from)
#   scripts/deploy-staging.sh record-state                      the current Dokploy state as JSON, env values redacted
#   scripts/deploy-staging.sh wait --url <healthz-url> --version <v> [--timeout <seconds>]
#   scripts/deploy-staging.sh snapshot-command <file-name>      the shell command a snapshot schedule runs in `postgres`
#   scripts/deploy-staging.sh restore-snapshot <file-name>      restore /snapshots/<file-name> through a Dokploy schedule
#   scripts/deploy-staging.sh restore-snapshot --local <file>   the same on a local stack (LOCAL_COMPOSE, default `docker compose -f compose.dokploy.yaml`)
# Environment: DOKPLOY_URL, DOKPLOY_API_TOKEN, DOKPLOY_PROJECT_ID, STAGING_DOMAIN, CHUB_STAGING_MASTER_KEY,
# CHUB_STAGING_POSTGRES_PASSWORD, TEST_APP_ID, TEST_APP_PRIVATE_KEY, TEST_APP_WEBHOOK_SECRET, TEST_APP_CLIENT_ID,
# TEST_APP_CLIENT_SECRET, and GITHUB_REPOSITORY_OWNER (the image owner, lower-cased).
set -euo pipefail
cd "$(dirname "$0")/.."

app_name=c-hub-staging
compose_file=compose.dokploy.yaml
snapshot_keep=3
predeploy_schedule=pre-deploy-snapshot
nightly_schedule=nightly-backup
nightly_cron="0 3 * * *"

# log <level> <event> [<key> <value>]…  A key ending in `:json` takes a JSON value.
log() {
  node --input-type=module -e '
    import { log } from "./scripts/log.mjs";
    const [level, event, ...pairs] = process.argv.slice(1);
    const fields = {};
    for (let i = 0; i < pairs.length; i += 2) {
      const key = pairs[i];
      if (key.endsWith(":json")) fields[key.slice(0, -5)] = JSON.parse(pairs[i + 1]);
      else fields[key] = pairs[i + 1];
    }
    log[level](event, fields);
  ' "$@"
}

fail() {
  log error "$@"
  exit 1
}

need_env() {
  local missing=() name
  for name in "$@"; do [[ -n "${!name:-}" ]] || missing+=("$name"); done
  if ((${#missing[@]} > 0)); then
    fail deploy.missing_env missing:json "$(printf '%s\n' "${missing[@]}" | jq -R . | jq -sc .)"
  fi
}

# ---- the Dokploy API -------------------------------------------------------------------------------------------------

# api <GET|POST> <procedure> [<json body | query string>]: sets api_status and api_body. The token never reaches a log.
api() {
  local method="$1" procedure="$2" payload="${3:-}" url out
  need_env DOKPLOY_URL DOKPLOY_API_TOKEN
  url="${DOKPLOY_URL%/}/api/$procedure"
  out=$(mktemp)
  if [[ "$method" == GET ]]; then
    api_status=$(curl -sS -o "$out" -w '%{http_code}' --max-time 60 -H @<(printf 'x-api-key: %s\n' "$DOKPLOY_API_TOKEN") \
      -G "$url" ${payload:+--data-urlencode "$payload"}) || api_status=000
  else
    api_status=$(curl -sS -o "$out" -w '%{http_code}' --max-time 60 -H @<(printf 'x-api-key: %s\n' "$DOKPLOY_API_TOKEN") \
      -H 'content-type: application/json' -X POST --data "${payload:-{\}}" "$url") || api_status=000
  fi
  api_body=$(cat "$out")
  rm -f "$out"
  [[ -n "$api_body" ]] || api_body=null
  jq -e . >/dev/null 2>&1 <<<"$api_body" || api_body=$(jq -Rn --arg body "$api_body" '$body')
}

# api_ok <method> <procedure> [<payload>]: like api, but any status but 2xx stops the deploy.
api_ok() {
  api "$@"
  [[ "$api_status" == 2* ]] || fail deploy.dokploy_failed procedure "$2" status "$api_status"
}

# ---- state: what Dokploy has now -------------------------------------------------------------------------------------

# Redacts every `env` string: each value but CHUB_VERSION becomes `***`.
redact_filter='walk(if type == "object" and (.env | type) == "string"
  then .env |= (split("\n") | map(if test("^[A-Za-z_][A-Za-z0-9_]*=") and (test("^CHUB_VERSION=") | not)
    then sub("=.*$"; "=***") else . end) | join("\n"))
  else . end)'

# record_state: {"project_all", "compose_one", "schedules"}, each {"status", "body"} (null when there is no Compose app).
record_state() {
  need_env DOKPLOY_PROJECT_ID
  local project_all compose_id compose_one=null schedules=null
  api GET project.all
  project_all=$(jq -n --argjson status "$api_status" --argjson body "$api_body" '{status: $status, body: $body}')
  if [[ "$api_status" == 200 ]]; then
    compose_id=$(jq -r --arg project "$DOKPLOY_PROJECT_ID" --arg name "$app_name" '
      [.[] | select(.projectId == $project) | ((.environments // [])[]?.compose // [])[], (.compose // [])[]
        | select(.name == $name) | .composeId][0] // empty' <<<"$api_body")
    if [[ -n "$compose_id" ]]; then
      api GET compose.one "composeId=$compose_id"
      compose_one=$(jq -n --argjson status "$api_status" --argjson body "$api_body" '{status: $status, body: $body}')
      api GET schedule.list "id=$compose_id&scheduleType=compose"
      schedules=$(jq -n --argjson status "$api_status" --argjson body "$api_body" '{status: $status, body: $body}')
    fi
  fi
  jq -n --argjson a "$project_all" --argjson b "$compose_one" --argjson c "$schedules" \
    '{project_all: $a, compose_one: $b, schedules: $c}' | jq "$redact_filter"
}

# ---- the env Dokploy gets --------------------------------------------------------------------------------------------

# env_sources: which input each variable of the Compose file's env comes from (never a value).
env_sources='{
  "CHUB_VERSION": "<version>",
  "CHUB_IMAGE_OWNER": "GITHUB_REPOSITORY_OWNER",
  "CHUB_PUBLIC_URL": "STAGING_DOMAIN",
  "CHUB_MASTER_KEY": "CHUB_STAGING_MASTER_KEY",
  "POSTGRES_PASSWORD": "CHUB_STAGING_POSTGRES_PASSWORD",
  "DATABASE_URL": "CHUB_STAGING_POSTGRES_PASSWORD",
  "CHUB_GITHUB_APP_ID": "TEST_APP_ID",
  "CHUB_GITHUB_APP_PRIVATE_KEY": "TEST_APP_PRIVATE_KEY",
  "CHUB_GITHUB_WEBHOOK_SECRET": "TEST_APP_WEBHOOK_SECRET",
  "CHUB_GITHUB_CLIENT_ID": "TEST_APP_CLIENT_ID",
  "CHUB_GITHUB_CLIENT_SECRET": "TEST_APP_CLIENT_SECRET"
}'

# desired_env <version>: the dotenv text for Dokploy. The private key is double-quoted with `\n` escapes.
desired_env() {
  need_env GITHUB_REPOSITORY_OWNER STAGING_DOMAIN CHUB_STAGING_MASTER_KEY CHUB_STAGING_POSTGRES_PASSWORD \
    TEST_APP_ID TEST_APP_PRIVATE_KEY TEST_APP_WEBHOOK_SECRET TEST_APP_CLIENT_ID TEST_APP_CLIENT_SECRET
  local password_uri owner key
  password_uri=$(jq -rn --arg value "$CHUB_STAGING_POSTGRES_PASSWORD" '$value | @uri')
  owner=$(tr '[:upper:]' '[:lower:]' <<<"$GITHUB_REPOSITORY_OWNER")
  key=$(jq -rn --arg value "$TEST_APP_PRIVATE_KEY" '$value | gsub("\r"; "") | rtrimstr("\n") | gsub("\n"; "\\n")')
  printf '%s\n' \
    "CHUB_VERSION=$1" \
    "CHUB_IMAGE_OWNER=$owner" \
    "CHUB_PUBLIC_URL=https://$STAGING_DOMAIN" \
    "CHUB_MASTER_KEY=$CHUB_STAGING_MASTER_KEY" \
    "POSTGRES_PASSWORD=$CHUB_STAGING_POSTGRES_PASSWORD" \
    "DATABASE_URL=postgres://chub:$password_uri@postgres:5432/chub" \
    "CHUB_GITHUB_APP_ID=$TEST_APP_ID" \
    "CHUB_GITHUB_APP_PRIVATE_KEY=\"$key\"" \
    "CHUB_GITHUB_WEBHOOK_SECRET=$TEST_APP_WEBHOOK_SECRET" \
    "CHUB_GITHUB_CLIENT_ID=$TEST_APP_CLIENT_ID" \
    "CHUB_GITHUB_CLIENT_SECRET=$TEST_APP_CLIENT_SECRET"
}

# ---- snapshots -------------------------------------------------------------------------------------------------------

# The commands the schedules run inside the `postgres` service. Local sockets are trusted in the image.
snapshot_command() {
  printf "pg_dump -Fc -U chub -d chub -f /snapshots/%s && ls -1t /snapshots/predeploy-*.dump | tail -n +%s | xargs -r rm -f" \
    "$1" "$((snapshot_keep + 1))"
}

nightly_command() {
  printf "pg_dump -Fc -U chub -d chub -f /snapshots/nightly-\$(date -u +%%Y%%m%%d).dump && find /snapshots -name 'nightly-*.dump' -mtime +14 -delete"
}

# restore_command <file-name>: drops and recreates the database, then restores into it. Dropping first is what removes
# tables a newer migration added after the snapshot.
restore_command() {
  printf "psql -v ON_ERROR_STOP=1 -U chub -d postgres -c 'DROP DATABASE IF EXISTS chub WITH (FORCE)' -c 'CREATE DATABASE chub' && pg_restore --clean --if-exists --no-owner -U chub -d chub /snapshots/%s" "$1"
}

# ---- plan ------------------------------------------------------------------------------------------------------------

# plan <version> <state-json>: sets `steps` (a bash array), `previous_version`, and the ids the steps need.
plan() {
  local version="$1" state="$2" status
  need_env DOKPLOY_PROJECT_ID STAGING_DOMAIN
  status=$(jq -r '.project_all.status' <<<"$state")
  if [[ "$status" != 200 ]]; then
    fail deploy.dokploy_refused procedure project.all status "$status"
  fi
  project_found=$(jq -r --arg project "$DOKPLOY_PROJECT_ID" '[.project_all.body[] | select(.projectId == $project)] | length' <<<"$state")
  [[ "$project_found" != 0 ]] || fail deploy.project_not_found project "$DOKPLOY_PROJECT_ID"
  steps=()
  previous_version=""
  compose_id=$(jq -r '.compose_one.body.composeId // empty' <<<"$state")
  if [[ -z "$compose_id" ]]; then
    steps=("create compose" "update compose file" "update env" "create domain" "deploy")
    return
  fi
  previous_version=$(jq -r '.compose_one.body.env // "" | split("\n")[] | select(startswith("CHUB_VERSION=")) | sub("^CHUB_VERSION="; "")' <<<"$state" | head -n1)
  if [[ -n "$previous_version" ]]; then
    if [[ $(jq -r --arg a "$predeploy_schedule" --arg b "$nightly_schedule" \
      '[.schedules.body[]? | .name] | (index($a) != null) and (index($b) != null)' <<<"$state") != true ]]; then
      steps+=("create snapshot schedule")
    fi
    steps+=("run snapshot schedule")
  fi
  local current_file desired_file
  current_file=$(jq -r '.compose_one.body.composeFile // ""' <<<"$state")
  desired_file=$(cat "$compose_file")
  [[ "$current_file" == "$desired_file" ]] || steps+=("update compose file")
  local current_env desired
  current_env=$(jq -r '.compose_one.body.env // ""' <<<"$state" | sort)
  desired=$(desired_env "$version" | sort)
  [[ "$current_env" == "$desired" ]] || steps+=("update env")
  if [[ $(jq -r --arg host "$STAGING_DOMAIN" '[.compose_one.body.domains[]? | select(.host == $host)] | length' <<<"$state") == 0 ]]; then
    steps+=("create domain")
  fi
  steps+=("deploy")
}

# print_plan <version>: the plain lines and the `deploy.planned` event.
print_plan() {
  local version="$1" env_keys
  [[ -z "$previous_version" ]] || echo "previous_version: $previous_version"
  printf '%s\n' "${steps[@]}"
  env_keys=$(desired_env "$version" | jq -Rn --argjson sources "$env_sources" '
    [inputs | capture("^(?<key>[A-Z_]+)=") | .key] | map({key: ., value: "***"}) | from_entries
    | {values: ., sources: $sources}')
  log info deploy.planned version "$version" previous_version "$previous_version" \
    steps:json "$(printf '%s\n' "${steps[@]}" | jq -R . | jq -sc .)" env:json "$(jq -c .values <<<"$env_keys")" \
    sources:json "$(jq -c .sources <<<"$env_keys")"
}

# ---- wait ------------------------------------------------------------------------------------------------------------

wait_healthy() {
  local url="" version="" timeout=300 interval="${WAIT_INTERVAL:-5}"
  while (($# > 0)); do
    case "$1" in
      --url) url="${2:?}"; shift 2 ;;
      --version) version="${2:?}"; shift 2 ;;
      --timeout) timeout="${2:?}"; shift 2 ;;
      *) usage ;;
    esac
  done
  [[ -n "$url" && -n "$version" ]] || usage
  local start=$SECONDS body="" seen="" code
  while :; do
    body=$(curl -sS --max-time 5 -w '\n%{http_code}' "$url" 2>/dev/null) || body=$'\n000'
    code="${body##*$'\n'}"
    body="${body%$'\n'*}"
    seen=$(jq -r '.version // empty' <<<"$body" 2>/dev/null || true)
    if [[ "$code" == 200 && "$seen" == "$version" && $(jq -r '.database // empty' <<<"$body") == ok ]]; then
      log info deploy.healthy version "$version" url "$url"
      return 0
    fi
    ((SECONDS - start < timeout)) || break
    sleep "$interval"
  done
  fail deploy.unhealthy url "$url" expected_version "$version" last_version "$seen" last_status "$code" last_body "${body:0:500}"
}

# ---- apply -----------------------------------------------------------------------------------------------------------

# schedule_json <name> <cron> <command>
create_schedule() {
  api_ok POST schedule.create "$(jq -nc --arg name "$1" --arg cron "$2" --arg command "$3" --arg id "$compose_id" '{
    name: $name, cronExpression: $cron, command: $command, shellType: "bash", scheduleType: "compose",
    composeId: $id, serviceName: "postgres", enabled: true}')"
}

ensure_schedules() {
  local state names
  api_ok GET schedule.list "id=$compose_id&scheduleType=compose"
  names=$(jq -r '.[]?.name' <<<"$api_body")
  grep -qx "$predeploy_schedule" <<<"$names" || create_schedule "$predeploy_schedule" "0 0 31 2 *" "$(snapshot_command predeploy-initial.dump)"
  grep -qx "$nightly_schedule" <<<"$names" || create_schedule "$nightly_schedule" "$nightly_cron" "$(nightly_command)"
}

# run_schedule <name> <command>: points the schedule at <command>, runs it and waits for it to finish.
run_schedule() {
  local name="$1" command="$2" id
  api_ok GET schedule.list "id=$compose_id&scheduleType=compose"
  id=$(jq -r --arg name "$name" '[.[] | select(.name == $name)][0].scheduleId // empty' <<<"$api_body")
  [[ -n "$id" ]] || fail deploy.schedule_missing schedule "$name"
  api_ok POST schedule.update "$(jq -c --arg command "$command" --arg name "$name" '[.[] | select(.name == $name)][0] | .command = $command' <<<"$api_body")"
  api_ok POST schedule.runManually "$(jq -nc --arg id "$id" '{scheduleId: $id}')"
  local waited=0 state=""
  while ((waited < 300)); do
    sleep 3
    waited=$((waited + 3))
    api_ok GET deployment.allByType "id=$id&type=schedule"
    state=$(jq -r '(sort_by(.createdAt) | last | .status) // "running"' <<<"$api_body")
    [[ "$state" != running ]] && break
  done
  [[ "$state" == "done" ]]
}

apply() {
  local version="$1" state step env_id file ts
  need_env DOKPLOY_URL DOKPLOY_API_TOKEN STAGING_DOMAIN
  state=$(record_state)
  plan "$version" "$state"
  ts=$(date -u +%Y%m%dT%H%M%SZ)
  file="predeploy-${previous_version:-none}-$ts.dump"
  echo "previous_version: ${previous_version:-none}"
  echo "snapshot_file: $file"
  print_plan "$version" >/dev/null
  log info deploy.started version "$version" previous_version "${previous_version:-}" snapshot_file "$file"
  env_id=$(jq -r --arg project "$DOKPLOY_PROJECT_ID" '[.project_all.body[] | select(.projectId == $project)][0].environments[0].environmentId // empty' <<<"$state")
  for step in "${steps[@]}"; do
    case "$step" in
      "create compose")
        api_ok POST compose.create "$(jq -nc --arg name "$app_name" --arg env "$env_id" \
          '{name: $name, composeType: "docker-compose"} + (if $env == "" then {} else {environmentId: $env} end)')"
        compose_id=$(jq -r '.composeId // .compose.composeId // empty' <<<"$api_body")
        [[ -n "$compose_id" ]] || fail deploy.dokploy_failed procedure compose.create status "$api_status"
        ;;
      "update compose file")
        api_ok POST compose.update "$(jq -nc --arg id "$compose_id" --rawfile file "$compose_file" \
          '{composeId: $id, sourceType: "raw", composeFile: $file}')"
        ;;
      "update env")
        api_ok POST compose.update "$(jq -nc --arg id "$compose_id" --arg env "$(desired_env "$version")" '{composeId: $id, env: $env}')"
        ;;
      "create domain")
        api_ok POST domain.create "$(jq -nc --arg id "$compose_id" --arg host "$STAGING_DOMAIN" '{
          composeId: $id, host: $host, port: 8080, https: true, certificateType: "letsencrypt",
          serviceName: "server", domainType: "compose", path: "/"}')"
        ;;
      "create snapshot schedule") ensure_schedules ;;
      "run snapshot schedule")
        if run_schedule "$predeploy_schedule" "$(snapshot_command "$file")"; then
          log info deploy.snapshot_taken file "$file"
        else
          fail deploy.snapshot_failed file "$file"
        fi
        ;;
      "deploy")
        api_ok POST compose.deploy "$(jq -nc --arg id "$compose_id" '{composeId: $id}')"
        ;;
    esac
  done
  ensure_schedules
  wait_healthy --url "https://$STAGING_DOMAIN/healthz" --version "$version" --timeout 300
  ensure_webhook_url
  log info deploy.finished version "$version" previous_version "${previous_version:-}" snapshot_file "${file}"
}

# The test App's webhook URL points at staging. An App JWT (RS256, 9 minutes) authenticates the call.
ensure_webhook_url() {
  local url="https://$STAGING_DOMAIN/v1/github/webhooks" now header payload signature jwt key current
  now=$(date +%s)
  b64() { openssl base64 -A | tr '+/' '-_' | tr -d '='; }
  header=$(printf '{"alg":"RS256","typ":"JWT"}' | b64)
  payload=$(jq -nc --argjson now "$now" --arg id "$TEST_APP_ID" '{iat: ($now - 60), exp: ($now + 540), iss: $id}' | b64)
  key=$(mktemp)
  printf '%s\n' "$TEST_APP_PRIVATE_KEY" >"$key"
  signature=$(printf '%s.%s' "$header" "$payload" | openssl dgst -sha256 -sign "$key" | b64) || { rm -f "$key"; fail deploy.webhook_failed reason sign; }
  rm -f "$key"
  jwt="$header.$payload.$signature"
  local github="${GITHUB_API_URL:-https://api.github.com}"
  current=$(curl -sS --max-time 30 -H @<(printf 'authorization: Bearer %s\n' "$jwt") -H 'accept: application/vnd.github+json' "$github/app/hook/config" | jq -r '.url // empty')
  if [[ "$current" == "$url" ]]; then
    log info deploy.webhook_url_set url "$url" changed false
    return
  fi
  local code
  code=$(curl -sS -o /dev/null -w '%{http_code}' --max-time 30 -X PATCH -H @<(printf 'authorization: Bearer %s\n' "$jwt") \
    -H 'accept: application/vnd.github+json' --data "$(jq -nc --arg url "$url" '{url: $url}')" "$github/app/hook/config") || code=000
  [[ "$code" == 200 ]] || fail deploy.webhook_failed status "$code"
  log info deploy.webhook_url_set url "$url" changed true
}

# ---- restore ---------------------------------------------------------------------------------------------------------

restore_local() {
  local file="$1" compose="${LOCAL_COMPOSE:-docker compose -f $compose_file}"
  # shellcheck disable=SC2086
  $compose stop server >&2 || fail deploy.snapshot_restore_failed step stop-server
  # shellcheck disable=SC2086
  $compose exec -T postgres sh -c "$(restore_command "$file")" >&2 || fail deploy.snapshot_restore_failed step restore file "$file"
  # shellcheck disable=SC2086
  $compose start server >&2 || fail deploy.snapshot_restore_failed step start-server
  log info deploy.snapshot_restored file "$file" target local
}

restore_remote() {
  local file="$1" state env
  need_env DOKPLOY_URL DOKPLOY_API_TOKEN STAGING_DOMAIN
  state=$(record_state)
  [[ $(jq -r '.project_all.status' <<<"$state") == 200 ]] || fail deploy.dokploy_refused procedure project.all status "$(jq -r '.project_all.status' <<<"$state")"
  compose_id=$(jq -r '.compose_one.body.composeId // empty' <<<"$state")
  [[ -n "$compose_id" ]] || fail deploy.compose_missing name "$app_name"
  version=$(jq -r '.compose_one.body.env | split("\n")[] | select(startswith("CHUB_VERSION=")) | sub("^CHUB_VERSION="; "")' <<<"$state" | head -n1)
  api_ok GET compose.one "composeId=$compose_id"
  env=$(jq -r '.env' <<<"$api_body")
  set_env() {
    api_ok POST compose.update "$(jq -nc --arg id "$compose_id" --arg env "$1" '{composeId: $id, env: $env}')"
    api_ok POST compose.deploy "$(jq -nc --arg id "$compose_id" '{composeId: $id}')"
  }
  # The server stops (zero replicas) while Postgres stays up, then starts again.
  set_env "$(grep -v '^CHUB_SERVER_REPLICAS=' <<<"$env")"$'\n'"CHUB_SERVER_REPLICAS=0"
  ensure_schedules
  local ok=true
  run_schedule "$predeploy_schedule" "$(restore_command "$file")" || ok=false
  set_env "$(grep -v '^CHUB_SERVER_REPLICAS=' <<<"$env")"
  [[ "$ok" == true ]] || fail deploy.snapshot_restore_failed file "$file"
  wait_healthy --url "https://$STAGING_DOMAIN/healthz" --version "$version" --timeout 300
  log info deploy.snapshot_restored file "$file" target staging
}

usage() {
  sed -n '2,/^set -e/p' "$0" | sed '$d' | sed 's/^# \{0,1\}//' >&2
  exit 2
}

command="${1:-}"
case "$command" in
  plan)
    shift
    version="" from=""
    while (($# > 0)); do
      case "$1" in
        --version) version="${2:?}"; shift 2 ;;
        --from) from="${2:?}"; shift 2 ;;
        *) usage ;;
      esac
    done
    [[ -n "$version" ]] || usage
    if [[ -n "$from" ]]; then state=$(cat "$from"); else state=$(record_state); fi
    plan "$version" "$state"
    print_plan "$version"
    ;;
  record-state) record_state ;;
  wait) shift; wait_healthy "$@" ;;
  snapshot-command) snapshot_command "${2:?file name}" ;;
  restore-snapshot)
    shift
    if [[ "${1:-}" == --local ]]; then restore_local "$(basename "${2:?file}")"; else restore_remote "$(basename "${1:?file}")"; fi
    ;;
  "" | -*) usage ;;
  *) apply "$command" ;;
esac
