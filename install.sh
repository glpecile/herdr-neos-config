#!/usr/bin/env bash
# Links this repo's files into ~/.config/herdr-app. Idempotent. Existing non-symlink targets are moved to *.bak.
set -euo pipefail
shopt -s nullglob
cd "$(dirname "$0")"
DEST="$HOME/.config/herdr-app"

for link in "$DEST"/*.json "$DEST"/{themes,layouts,icons,mods}/*; do
  [[ -L $link && ! -e $link && $(readlink "$link") == "$PWD"/* ]] && rm "$link" && echo "pruned: $link"
done

for src in settings.json keys.json themes/*.json layouts/*.json icons/*.svg mods/*/; do
  src=${src%/}
  dst="$DEST/$src"
  mkdir -p "$(dirname "$dst")"
  [[ -e $dst && ! -L $dst ]] && mv "$dst" "$dst.bak" && echo "backup: $dst.bak"
  ln -sfn "$PWD/$src" "$dst"
done
echo "linked into $DEST"
