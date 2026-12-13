#!/usr/bin/env bash
# Prints the CHANGELOG.md section for one version (such as 0.2.0 or v0.2.0), without its
# heading and without the link references at the end of the file. Exits with status 1 and
# prints nothing when the changelog has no section for that version.
set -euo pipefail

if [ "$#" -lt 1 ] || [ "$#" -gt 2 ]; then
  echo "Usage: $0 <version> [changelog]" >&2
  exit 2
fi

version="${1#v}"
changelog="${2:-CHANGELOG.md}"

awk -v heading="## [${version}]" '
  index($0, heading) == 1 { found = 1; next }
  found && /^## / { exit }
  found && /^\[[^]]+\]: / { next }
  found { lines[++count] = $0 }
  END {
    first = 1
    while (first <= count && lines[first] ~ /^[[:space:]]*$/) first++
    last = count
    while (last >= first && lines[last] ~ /^[[:space:]]*$/) last--
    for (i = first; i <= last; i++) print lines[i]
    exit (found && last >= first) ? 0 : 1
  }
' "$changelog"
