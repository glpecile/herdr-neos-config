#!/usr/bin/env bash
# Fills a running demo window (see shoot.sh) with Yu-Gi-Oh spaces, tabs and fake agents.
set -euo pipefail
A="$(cd "$(dirname "$0")" && pwd)/agent.sh"
R=$HOME/duels

get() { python3 -c "import json,sys;print(json.load(sys.stdin)['$1'])"; }
argv() { python3 -c 'import json,sys;print(json.dumps(sys.argv[1:]))' "$@"; }
# space <name> <tab> <repo> <state> <text> [shells...]: sets $sp and $t
space() {
  local out; out=$(herdr-app do space.new --name "$1" --tab "$2" --folder "$R/$3" --argv "$(argv "$A" "${@:4}")" --focus false)
  sp=$(get space <<<"$out"); t=$(get terminal <<<"$out")
}
# tab <tab> <repo> [<state> <text> [shells...]]: a tab in $sp, a shell without a state; sets $t
tab() {
  local name=$1 repo=$2; shift 2
  t=$(herdr-app do tab.new --space "$sp" --name "$name" --folder "$R/$repo" ${1:+--argv "$(argv "$A" "$@")"} --focus false | get terminal)
}
label() { hc label "$t" "$@" >/dev/null; }

space "Kaiba Corp" "polymerization" blue-eyes working '● Fusing the summon flow into one \e[1mfuse()\e[0m call…' "pnpm dev --port 1996" "monitor:tail -f logs/duel.log" "pnpm vitest --watch"
kaiba=$sp poly=$t
label agent.last="Fusing the summon flow" agent.context=42
hc run --bg --parent "$t" --name judge --cwd "$R/blue-eyes" -- "$A" working '● Reviewing src/fusion.ts' >/dev/null
tab "mirror force" dark-magician blocked '\e[33m?\e[0m Push fix/mirror-force and answer the review?'
label agent.ask="Push fix/mirror-force and answer the review?" agent.context=71
tab "black flame" red-eyes done '⏺ Black flame renders on iOS and Android. PR #2005 is up.'
label agent.last="Black flame renders on iOS and Android. PR #2005 is up." agent.context=88

space "Duelist Kingdom" "forbidden one" exodia idle '⏺ Four of five pieces are in. The left leg waits on #1999.'
label agent.last="Four of five pieces are in. The left leg waits on #1999." agent.context=23
tab "multiply" kuriboh idle '⏺ Kuriboh now splits into 8 on each hit.'
label agent.last="Kuriboh now splits into 8 on each hit." agent.context=12
tab "graveyard" kuriboh

space "Battle City" "puzzle" millennium idle '⏺ Merged. The puzzle is solved.'
label agent.last="Merged. The puzzle is solved." agent.pr="#1986" agent.context=64
tab "shadow realm" millennium idle '⏺ Sent the old deck to the shadow realm.'
label agent.last="Sent the old deck to the shadow realm." agent.context=35
tab "monster reborn" millennium idle '⏺ Revived the archived duel logs.'
label agent.last="Revived the archived duel logs." agent.context=51

herdr-app do space.select --id "$kaiba" >/dev/null
herdr-app do tab.select --index 1 >/dev/null
herdr-app do terminal.open --folder "$R/dark-magician" --place right >/dev/null
herdr-app do pane.focus --terminal "$poly" >/dev/null
