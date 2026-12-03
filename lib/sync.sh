#!/bin/sh
# Copies neos.js into each mod whose main.js imports "./neos.js".
# --check: copy nothing, list stale copies, exit 1 if any.
cd "$(dirname "$0")/.." || exit 1
status=0
for main in mods/*/main.js; do
  grep -q '"./neos.js"' "$main" || continue
  copy="${main%main.js}neos.js"
  cmp -s lib/neos.js "$copy" && continue
  if [ "$1" = --check ]; then echo "stale: herdr/$copy"; status=1
  else cp lib/neos.js "$copy" && echo "copied: herdr/$copy"; fi
done
exit $status
