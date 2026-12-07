#!/usr/bin/env bash
# Builds, checks and publishes chub's release artifacts: the server image and the `c-hub` CLI tarball (M0-10).
# release-please.yml calls it to publish a release and release-dry-run.yml calls it on every PR, so a broken
# Dockerfile or package shows up long before a release. Prints JSON lines (scripts/log.mjs); tool output goes to stderr.
# Usage:
#   scripts/release-artifacts.sh dry-run [--image <ref>]           build (or reuse) the image, pack, check, publish --dry-run
#   scripts/release-artifacts.sh verify --version <v> --tarball <file> [--image <ref>]
#   scripts/release-artifacts.sh publish-image --image <ref> --version <v> [--digest <sha256:…>]
#   scripts/release-artifacts.sh publish-npm --version <v>          NPM_TOKEN set: token; unset: trusted publishing (OIDC)
set -euo pipefail
# Paths given as arguments are relative to where the script was run from.
caller_dir=$PWD
cd "$(dirname "$0")/.."

# The licence files that ship in both artifacts (ADR 0025).
licence_files=(LICENSE NOTICE)
# Files the npm dry run must list.
tarball_files=(dist/chub.js package.json "${licence_files[@]}")
# Trusted publishing needs npm 11.5.1 or newer.
npm_minimum=11.5.1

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

usage() {
  cat >&2 <<'USAGE'
usage: scripts/release-artifacts.sh dry-run [--image <ref>]
       scripts/release-artifacts.sh verify --version <v> --tarball <file> [--image <ref>]
       scripts/release-artifacts.sh publish-image --image <ref> --version <v> [--digest <sha256:…>]
       scripts/release-artifacts.sh publish-npm --version <v>
USAGE
  exit 2
}

# A bash array as a JSON array of strings.
json_array() {
  node -e 'console.log(JSON.stringify(process.argv.slice(1)))' -- "$@"
}

root_version() {
  node -p 'require("./package.json").version'
}

work_dir=$(mktemp -d)
cleanup() {
  rm -rf "$work_dir"
  for file in "${licence_files[@]}"; do rm -f "packages/cli/$file"; done
}
trap cleanup EXIT

# Packs `c-hub` into the work folder, with the licence files copied in for the pack only, and sets `tarball`.
# (Globals, not `$(…)`: a failure's log line must reach stdout, not a variable.)
pack_cli() {
  cp "${licence_files[@]}" packages/cli/
  pnpm --filter c-hub pack --pack-destination "$work_dir" >&2 || fail release.pack_failed directory "$work_dir"
  for file in "${licence_files[@]}"; do rm -f "packages/cli/$file"; done
  local tarballs=("$work_dir"/c-hub-*.tgz)
  [[ -f "${tarballs[0]}" ]] || fail release.pack_failed directory "$work_dir"
  tarball="${tarballs[0]}"
}

# verify_tarball <version> <tarball>: the tarball is at the release version, installs on its own (no `workspace:`
# dependencies) and ships the licence files.
verify_tarball() {
  local version="$1" tarball="$2"
  local manifest tarball_version workspace_dependencies
  manifest=$(tar -xzOf "$tarball" package/package.json) || fail release.tarball_unreadable tarball "$tarball"
  tarball_version=$(node -e 'console.log(JSON.parse(process.argv[1]).version)' "$manifest")
  if [[ "$tarball_version" != "$version" ]]; then
    fail release.version_mismatch artifact tarball tarball "$tarball" tarball_version "$tarball_version" release_version "$version"
  fi
  workspace_dependencies=$(node -e '
    const dependencies = Object.entries(JSON.parse(process.argv[1]).dependencies ?? {});
    console.log(JSON.stringify(dependencies.filter(([, range]) => range.startsWith("workspace:")).map(([name]) => name)));
  ' "$manifest")
  if [[ "$workspace_dependencies" != "[]" ]]; then
    fail release.not_self_contained tarball "$tarball" dependencies:json "$workspace_dependencies"
  fi
  local listing missing=()
  listing=$(tar -tzf "$tarball")
  for file in "${licence_files[@]}"; do
    grep -qx "package/$file" <<<"$listing" || missing+=("$file")
  done
  if ((${#missing[@]} > 0)); then
    fail release.notice_missing artifact tarball tarball "$tarball" missing:json "$(json_array "${missing[@]}")"
  fi
}

# verify_image <version> <image>: the image runs the release version and ships the licence files in /app.
verify_image() {
  local version="$1" image="$2"
  local report
  report=$(docker run --rm "$image" node -e '
    const { existsSync } = require("fs");
    const version = require("/app/package.json").version;
    const missing = process.argv.slice(1).filter((file) => !existsSync(`/app/${file}`));
    console.log(JSON.stringify({ version, missing }));
  ' "${licence_files[@]}") || fail release.image_run_failed image "$image"
  local image_version missing
  image_version=$(node -e 'console.log(JSON.parse(process.argv[1]).version)' "$report")
  missing=$(node -e 'console.log(JSON.stringify(JSON.parse(process.argv[1]).missing))' "$report")
  if [[ "$image_version" != "$version" ]]; then
    fail release.version_mismatch artifact image image "$image" image_version "$image_version" release_version "$version"
  fi
  if [[ "$missing" != "[]" ]]; then
    fail release.notice_missing artifact image image "$image" missing:json "$missing"
  fi
  log info release.image_checked image "$image" image_version "$image_version"
}

# Sets `files` to what `npm publish --dry-run` lists under "Tarball Contents", as a JSON array.
npm_dry_run() {
  local output
  output=$(npm publish "$tarball" --dry-run --access public 2>&1) || {
    echo "$output" >&2
    fail release.npm_dry_run_failed tarball "$tarball"
  }
  echo "$output" >&2
  files=$(node -e '
    const lines = process.argv[1].split("\n");
    const start = lines.findIndex((line) => line.includes("Tarball Contents"));
    if (start === -1) { console.log("[]"); process.exit(0); }
    const end = lines.findIndex((line, index) => index > start && line.includes("Tarball Details"));
    const files = lines.slice(start + 1, end).map((line) => line.trim().split(/\s+/).at(-1));
    console.log(JSON.stringify(files));
  ' "$output")
}

dry_run() {
  local image=""
  while (($# > 0)); do
    case "$1" in
      --image) image="${2:?--image needs a value}"; shift 2 ;;
      *) usage ;;
    esac
  done
  local version
  version=$(root_version)
  local tagged="chub:$version"
  if [[ -n "$image" ]]; then
    docker tag "$image" "$tagged"
  else
    DOCKER_BUILDKIT=1 docker build --platform linux/amd64 -t "$tagged" . >&2 || fail release.image_build_failed image "$tagged"
  fi
  verify_image "$version" "$tagged"

  local tarball files
  pack_cli
  verify_tarball "$version" "$tarball"
  npm_dry_run
  log info release.npm_dry_run tarball "$(basename "$tarball")" files:json "$files"
  for file in "${tarball_files[@]}"; do
    node -e 'process.exit(JSON.parse(process.argv[1]).includes(process.argv[2]) ? 0 : 1)' "$files" "$file" ||
      fail release.npm_dry_run_incomplete missing "$file" files:json "$files"
  done
  log info release.dry_run.completed version "$version" image "$tagged" tarball "$(basename "$tarball")"
}

verify() {
  local version="" tarball="" image=""
  while (($# > 0)); do
    case "$1" in
      --version) version="${2:?--version needs a value}"; shift 2 ;;
      --tarball) tarball=$(cd "$caller_dir" && realpath -- "${2:?--tarball needs a value}"); shift 2 ;;
      --image) image="${2:?--image needs a value}"; shift 2 ;;
      *) usage ;;
    esac
  done
  [[ -n "$version" && -f "$tarball" ]] || usage
  verify_tarball "$version" "$tarball"
  [[ -z "$image" ]] || verify_image "$version" "$image"
  log info release.verified version "$version" tarball "$(basename "$tarball")" image "$image"
}

# After docker/build-push-action pushed the image: smoke it, and put its digest on the job summary.
publish_image() {
  local image="" version="" digest=""
  while (($# > 0)); do
    case "$1" in
      --image) image="${2:?--image needs a value}"; shift 2 ;;
      --version) version="${2:?--version needs a value}"; shift 2 ;;
      --digest) digest="${2:?--digest needs a value}"; shift 2 ;;
      *) usage ;;
    esac
  done
  [[ -n "$image" && -n "$version" ]] || usage
  docker pull -q "$image" >&2
  verify_image "$version" "$image"
  if [[ -n "${GITHUB_STEP_SUMMARY:-}" ]]; then
    printf '### Image published\n\n`%s`\n\nDigest: `%s`\n' "$image" "$digest" >>"$GITHUB_STEP_SUMMARY"
  fi
  log info release.image_published image "$image" digest "$digest" version "$version"
}

# Waits up to 2 minutes for the registry to serve the published version.
await_npm_version() {
  local version="$1" deadline=$((SECONDS + 120))
  while ((SECONDS < deadline)); do
    if [[ "$(npm view "c-hub@$version" version 2>/dev/null)" == "$version" ]]; then return 0; fi
    sleep 10
  done
  fail release.npm_not_visible version "$version" waited_seconds 120
}

publish_npm() {
  local version=""
  while (($# > 0)); do
    case "$1" in
      --version) version="${2:?--version needs a value}"; shift 2 ;;
      *) usage ;;
    esac
  done
  [[ -n "$version" ]] || usage
  local npm_version
  npm_version=$(npm -v)
  node -e '
    const [have, need] = process.argv.slice(1).map((v) => v.split(".").map(Number));
    const firstDifference = have.findIndex((part, i) => part !== need[i]);
    process.exit(firstDifference === -1 || have[firstDifference] > need[firstDifference] ? 0 : 1);
  ' "$npm_version" "$npm_minimum" || fail release.npm_too_old npm_version "$npm_version" minimum "$npm_minimum"

  local tarball
  pack_cli
  verify_tarball "$version" "$tarball"

  # Our own npmrc, so a runner's or a person's config can't pick the auth mode. The token stays in the environment.
  local npmrc="$work_dir/npmrc"
  if [[ -n "${NPM_TOKEN:-}" ]]; then
    # shellcheck disable=SC2016 # npm expands ${NODE_AUTH_TOKEN} itself, so the token is never written to disk.
    printf '//registry.npmjs.org/:_authToken=${NODE_AUTH_TOKEN}\n' >"$npmrc"
    export NODE_AUTH_TOKEN="$NPM_TOKEN"
    log info release.npm_auth mode token
  else
    : >"$npmrc"
    unset NODE_AUTH_TOKEN
    log info release.npm_auth mode oidc
  fi
  NPM_CONFIG_USERCONFIG="$npmrc" npm publish "$tarball" --provenance --access public >&2
  await_npm_version "$version"
  log info release.npm_published package c-hub version "$version"
}

command="${1:-}"
(($# > 0)) && shift
case "$command" in
  dry-run) dry_run "$@" ;;
  verify) verify "$@" ;;
  publish-image) publish_image "$@" ;;
  publish-npm) publish_npm "$@" ;;
  *) usage ;;
esac
