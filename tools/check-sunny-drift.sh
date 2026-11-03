#!/usr/bin/env bash
# Compares the vendored Ask Sunny parsers with a read-only checkout of Ask Sunny. Reads files only; runs nothing from the checkout.
# Usage: tools/check-sunny-drift.sh /path/to/ask-sunny
set -euo pipefail
SRC="${1:?usage: $0 /path/to/ask-sunny}/src/lib/reporting"
HERE="$(cd "$(dirname "$0")/.." && pwd)"
VENDOR="$(ls -d "$HERE"/src/lib/reporting/vendor/sunny@* | tail -1)"
echo "vendored: $(basename "$VENDOR")"
git -C "${1}" rev-parse HEAD 2>/dev/null | sed 's/^/checkout:  /' || true
status=0
while read -r _ file; do
  if [ ! -f "$SRC/$file" ]; then echo "MISSING upstream: $file"; status=1
  elif ! cmp -s "$VENDOR/$file" "$SRC/$file"; then echo "DIFFERS: $file"; status=1; fi
done < "$VENDOR/VENDORED.sha256"
[ "$status" = 0 ] && echo "no drift: every vendored file matches the checkout"
exit "$status"
