#!/usr/bin/env bash
set -euo pipefail
mode="${1:-site}"
tag=$(gh release list --limit 100 --json tagName,isDraft,isPrerelease --jq '[.[] | select(.isDraft == false and .isPrerelease == false and (.tagName | startswith("survey-data-")))][0].tagName // empty')
if [[ -z "$tag" ]]; then
  echo "No permanent data snapshot available" >&2
  exit 1
fi
echo "Restoring $tag ($mode)"
archive_dir=$(mktemp -d "$RUNNER_TEMP/survey-archive.XXXXXX")
trap 'rm -rf "$archive_dir"' EXIT
cd "$archive_dir"
gh release download "$tag" --repo "$GITHUB_REPOSITORY" --pattern SHA256SUMS --pattern "$mode-data.tar.gz"
grep "  $mode-data.tar.gz$" SHA256SUMS | sha256sum --check
cd "$GITHUB_WORKSPACE"
rm -rf "$([[ "$mode" == raw ]] && echo data || echo site-data)"
tar -xzf "$archive_dir/$mode-data.tar.gz"
