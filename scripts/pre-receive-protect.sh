#!/bin/sh
# Reject direct updates to branches listed in gildline-protection.json.
# A merge started by Gildline sets GILDLINE_PROTECTED_WRITE=1.
set -eu
root=$(CDPATH= cd -- "$(dirname "$0")/.." && pwd)
rules="$root/gildline-protection.json"
if [ ! -f "$rules" ]; then
  exit 0
fi
if [ "${GILDLINE_PROTECTED_WRITE:-}" = "1" ]; then
  exit 0
fi
while read -r old new ref; do
  case "$ref" in
    refs/heads/*)
      branch=${ref#refs/heads/}
      if grep -F "\"$branch\"" "$rules" >/dev/null 2>&1; then
        echo "Gildline: $branch is protected. Open a review and merge it after the required approvals." >&2
        exit 1
      fi
      ;;
  esac
done
exit 0
