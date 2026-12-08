#!/usr/bin/env bash
set -euo pipefail
# Versioned releases, never overwrite a previous snapshot.
tag="survey-data-${GITHUB_RUN_ID}-${GITHUB_RUN_ATTEMPT}"
tar -czf raw-data.tar.gz data
tar -czf site-data.tar.gz site-data
sha256sum raw-data.tar.gz site-data.tar.gz > SHA256SUMS
gh release create "$tag" raw-data.tar.gz site-data.tar.gz SHA256SUMS --target "$GITHUB_SHA" --title "$tag" --notes "Validated survey snapshot; commit $GITHUB_SHA" --latest=false
