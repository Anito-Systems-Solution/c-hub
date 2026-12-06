#!/usr/bin/env bash
# Re-records the GitHub cassettes of one acceptance suite from the real sandboxes, on both sandbox kinds
# (M0-14, verification.md §2). GitHub secrets can't be read back, so this runs in Actions (record-fixtures.yml)
# or with the secrets exported locally.
# Usage: scripts/record-fixtures.sh <suite> [scenario-id]    e.g. scripts/record-fixtures.sh harness M0-14-AC1
set -euo pipefail

suite="${1:-}"
scenario="${2:-}"
if [[ ! "$suite" =~ ^[a-z0-9][a-z0-9-]*$ ]]; then
  echo "usage: scripts/record-fixtures.sh <suite> [scenario-id]  (suite: lower-case letters, digits and dashes)" >&2
  exit 2
fi
if [[ -n "$scenario" && ! "$scenario" =~ ^M[0-9]+-[0-9]+[a-z]?[-/]AC[0-9]+$ ]]; then
  echo "record-fixtures: scenario-id looks like M0-14-AC1, got '$scenario'" >&2
  exit 2
fi

required=(TEST_APP_ID TEST_APP_PRIVATE_KEY READER_GITHUB_LOGIN READER_GITHUB_TOKEN SANDBOX_REPO SANDBOX_PERSONAL_REPO)
# The auth suite signs into github.com in Playwright as the machine user and runs the test App's OAuth web flow.
if [[ "$suite" == "auth" ]]; then
  required+=(BOT_GITHUB_LOGIN BOT_GITHUB_PASSWORD BOT_GITHUB_TOTP_SECRET TEST_APP_CLIENT_ID TEST_APP_CLIENT_SECRET)
fi
missing=()
for name in "${required[@]}"; do
  [[ -n "${!name:-}" ]] || missing+=("$name")
done
if ((${#missing[@]} > 0)); then
  echo "record-fixtures: missing environment: ${missing[*]}" >&2
  exit 2
fi

cd "$(dirname "$0")/.."
files=()
while IFS= read -r file; do files+=("$file"); done < <(
  grep -rlE "describeEachSandbox\(\s*[\"']${suite}[\"']" tests/acceptance --include='*.test.ts' | sort
)
if ((${#files[@]} == 0)); then
  echo "record-fixtures: no scenario file calls describeEachSandbox(\"${suite}\", …)" >&2
  exit 2
fi

filter=()
if [[ -n "$scenario" ]]; then
  # Cassette names use M0-14-AC1; test names start with M0-14/AC1.
  filter=(-t "${scenario%-AC*}/AC${scenario##*AC} ")
else
  rm -rf "tests/fixtures/recorded/github/${suite}/org" "tests/fixtures/recorded/github/${suite}/personal"
fi

echo "record-fixtures: recording ${suite} ${scenario:-(every scenario)} from ${files[*]}"
CHUB_GITHUB_MODE=record pnpm test:acceptance "${files[@]}" ${filter[@]+"${filter[@]}"}
