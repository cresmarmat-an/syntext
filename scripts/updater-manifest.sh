#!/usr/bin/env bash
# Prints the latest.json that Syntext's updater reads from the newest GitHub Release.
#
# Usage: updater-manifest.sh TAG FOLDER REPOSITORY
#   TAG         the release tag, such as v0.2.0
#   FOLDER      the folder holding the installers and their .sig files
#   REPOSITORY  owner/name on GitHub
#
# Each installer that has a .sig file from the Tauri signer gets an entry. The updater looks
# for "{os}-{arch}-{installer}" first, then "{os}-{arch}", so the AppImage also fills the plain
# Linux entry and the NSIS installer the plain Windows one.
set -euo pipefail

if [ $# -ne 3 ]; then
  echo "Usage: $0 TAG FOLDER REPOSITORY" >&2
  exit 2
fi
tag=$1
folder=$2
repository=$3
version=${tag#v}
download_base="https://github.com/${repository}/releases/download/${tag}"

# One installer of the given pattern with its signature, or nothing when the release has none.
platform_entry() {
  local pattern=$1
  shopt -s nullglob
  local matches=("$folder"/$pattern)
  shopt -u nullglob
  if [ ${#matches[@]} -eq 0 ]; then
    return 0
  fi
  if [ ${#matches[@]} -gt 1 ]; then
    echo "More than one file matches $pattern: ${matches[*]}" >&2
    return 1
  fi
  local file=${matches[0]}
  if [ ! -f "$file.sig" ]; then
    echo "$file has no .sig file, so the updater could not check it." >&2
    return 1
  fi
  jq -n --arg url "${download_base}/$(basename "$file")" --rawfile signature "$file.sig" \
    '{url: $url, signature: ($signature | rtrimstr("\n"))}'
}

windows=$(platform_entry '*-setup.exe')
appimage=$(platform_entry '*.AppImage')
deb=$(platform_entry '*.deb')

if [ -z "$windows$appimage$deb" ]; then
  echo "No signed installers were found in $folder." >&2
  exit 1
fi

jq -n \
  --arg version "$version" \
  --arg notes "See the release page for what changed: https://github.com/${repository}/releases/tag/${tag}" \
  --arg date "$(date -u +%Y-%m-%dT%H:%M:%SZ)" \
  --argjson windows "${windows:-null}" \
  --argjson appimage "${appimage:-null}" \
  --argjson deb "${deb:-null}" \
  '{
    version: $version,
    notes: $notes,
    pub_date: $date,
    platforms: (
      {}
      + (if $windows then {"windows-x86_64": $windows, "windows-x86_64-nsis": $windows} else {} end)
      + (if $appimage then {"linux-x86_64": $appimage, "linux-x86_64-appimage": $appimage} else {} end)
      + (if $deb then {"linux-x86_64-deb": $deb} else {} end)
    )
  }'
