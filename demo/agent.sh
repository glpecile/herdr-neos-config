#!/usr/bin/env bash
# Fake Claude Code agent for the demo: draws a screen, reports a status over OSC 7501, then waits.
# agent.sh <state> <screen text> [shells...]; a shell named "monitor:<cmd>" writes to a pipe.
# A done agent works for 20 s first, so it finishes while you look elsewhere.
state=$1 text=$2; shift 2
for cmd in "$@"; do
  if [[ $cmd == monitor:* ]]; then (exec -a "${cmd#monitor:}" sleep 86400) < /dev/null | cat > /dev/null &
  else (exec -a "$cmd" sleep 86400) < /dev/null > /dev/null & fi
done
report() { printf '\e]7501;state=%s:app=claude-code\a' "$1"; }
clear
printf '\e[38;5;173m✻\e[0m Welcome to \e[1mClaude Code\e[0m\n'
printf '\e[2m  /help for help · cwd: ~%s\e[0m\n\n' "${PWD#"$HOME"}"
printf '\e[2m> \e[0m%s\n\n' "Let's duel."
printf '%b\n' "$text"
[[ $state == done ]] && report working && sleep 20
report "$state"
exec sleep 86400
