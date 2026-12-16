#!/usr/bin/env bash
# Shared by both Pages deployment workflows. Fail before publishing incomplete assets.
set -euo pipefail
mkdir -p public
cp *.html shared-ui.css shared-ui.js national-pattern.js public/
cp -r site-data public/
touch public/.nojekyll
for page in gender income age locality time; do
  test -s "public/$page.html"
  grep -q 'national-pattern.js' "public/$page.html"
done
test -s public/national-pattern.js
test -s public/site-data/catalog.json
