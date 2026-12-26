#!/usr/bin/env bash
# Prints the CHANGELOG.md section of the given version; fails if it is missing, empty or still unreleased.
set -euo pipefail

version="$1"
changelog="${2:-CHANGELOG.md}"

heading=$(grep -m1 -F "## [$version]" "$changelog" || true)
if [ -z "$heading" ]; then
  echo "CHANGELOG has no section for $version" >&2
  exit 1
fi
if [[ "$heading" == *Unreleased* ]]; then
  echo "CHANGELOG section for $version is still marked Unreleased" >&2
  exit 1
fi

notes=$(awk -v heading="$heading" '
  $0 == heading { found = 1; next }
  found && /^## / { exit }
  found { print }
' "$changelog" | sed -e '/./,$!d' | sed -e ':a' -e '/^\n*$/{$d;N;ba' -e '}')

if [ -z "$notes" ]; then
  echo "CHANGELOG section for $version is empty" >&2
  exit 1
fi
printf '%s\n' "$notes"
