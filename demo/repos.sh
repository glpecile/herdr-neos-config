#!/usr/bin/env bash
# Builds the fake repos under $HOME/duels: a bare origin each, a branch ahead of and behind its upstream, uncommitted work.
set -euo pipefail
R=$HOME/duels
rm -rf "$R" && mkdir -p "$R/.origins"
# Origins read as https://github.com/kaiba-corp/<name>.git and live in $R/.origins.
export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0="url.$R/.origins/.insteadOf" GIT_CONFIG_VALUE_0=https://github.com/kaiba-corp/
export GIT_AUTHOR_NAME=Yugi GIT_AUTHOR_EMAIL=yugi@kaiba.corp GIT_COMMITTER_NAME=Yugi GIT_COMMITTER_EMAIL=yugi@kaiba.corp

# code <file>: 12 to 31 lines that read like TypeScript
code() {
  local n; n=$(basename "${1%.*}" | tr -c 'a-zA-Z0-9\n' _)
  head -n $((RANDOM % 20 + 12)) <<TS
import { Duel, Field, Monster } from "./deck";

/** Plays ${n} on the field and returns the new field. */
export function ${n}(duel: Duel, field: Field, card: Monster): Field {
  if (field.graveyard.includes(card)) return field;
  const atk = card.atk + (field.boosts.get("${n}") ?? 0);
  const def = Math.max(card.def - duel.turn, 0);
  if (atk >= 3000) duel.log("${n}: summon blocked by Mirror Force");

  for (const trap of field.traps) {
    if (trap.armed && trap.target === card.id) return trap.fire(field);
  }

  return {
    ...field,
    monsters: [...field.monsters, { ...card, atk, def }],
    lifePoints: field.lifePoints - Math.floor(atk / 10),
  };
}

export const ${n}Cost = (field: Field) => (field.hand.length > 2 ? 1 : 2);

export function canPlay_${n}(duel: Duel) {
  return duel.phase === "main" && !duel.summoned;
}

export default ${n};
TS
}
commit() { for f in "$@"; do mkdir -p "$(dirname "$f")"; code "$f" >> "$f"; done; git add -A; git commit -qm "update $*"; }

# repo <name> <branch> <ahead> <behind> [uncommitted files...]
repo() {
  local name=$1 branch=$2 ahead=$3 behind=$4 i; shift 4
  git init -q --bare -b main "$R/.origins/$name.git"
  git clone -q "https://github.com/kaiba-corp/$name.git" "$R/$name" 2>/dev/null
  cd "$R/$name"
  commit README.md src/index.ts && git push -q origin main && git remote set-head origin main
  if [[ $branch != main ]]; then
    git checkout -qb "$branch"
    commit src/deck.ts
    for i in $(seq 1 "$behind"); do commit "src/rule-$i.ts"; done
    git push -q -u origin "$branch"
    [[ $behind -gt 0 ]] && git reset -q --hard "HEAD~$behind"
    for i in $(seq 1 "$ahead"); do commit "src/card-$i.ts"; done
  fi
  for f in "$@"; do commit "$f"; git reset -q --soft HEAD~1; done
}

repo blue-eyes     feat/polymerization 2 1 src/fusion.ts
repo dark-magician fix/mirror-force    1 0 src/trap.ts src/attack.ts
repo exodia        feat/forbidden-one  0 3
repo kuriboh       chore/multiply      0 0 bin/kuriboh
repo red-eyes      feat/black-flame    3 0 app/flame.tsx
repo millennium    main                0 0
echo "repos in $R"
