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
# Writes ~/.claude/sessions/$$.json and a short transcript for the Timeline panel (neos-wiseman),
# plus two older sessions in the same project for its Sessions list.
python3 - "$$" "$PWD" "$state" "$text" <<'PY'
import datetime as dt, json, os, re, sys, uuid
pid, cwd, state, text = sys.argv[1:]
home = os.environ["HOME"]
proj = os.path.join(home, ".claude", "projects", re.sub(r"[^A-Za-z0-9]", "-", cwd))
os.makedirs(proj, exist_ok=True)
os.makedirs(os.path.join(home, ".claude", "sessions"), exist_ok=True)
repo = os.path.basename(cwd)
last = re.sub(r"\\e\[[0-9;]*m", "", text).lstrip("●⏺? ").strip()
now = dt.datetime.now(dt.timezone.utc)
stamp = lambda ago: (now - dt.timedelta(seconds=ago)).isoformat(timespec="milliseconds").replace("+00:00", "Z")

# turns: [(prompt, [(tool, input, seconds, failed)], reply or None, seconds to the reply)], start: seconds ago.
def write(sid, title, start, turns):
    lines = [{"type": "custom-title", "customTitle": title, "sessionId": sid}] if title else []
    ago = start
    for prompt, tools, reply, took in turns:
        lines.append({"type": "user", "isSidechain": False, "timestamp": stamp(ago), "message": {"role": "user", "content": prompt}})
        at = ago - 4
        for i, (name, inp, secs, failed) in enumerate(tools):
            tid = f"toolu_{uuid.uuid4().hex[:20]}"
            lines.append({"type": "assistant", "isSidechain": False, "timestamp": stamp(at), "message": {"role": "assistant", "content": [{"type": "tool_use", "id": tid, "name": name, "input": inp}]}})
            lines.append({"type": "user", "isSidechain": False, "timestamp": stamp(at - secs), "message": {"role": "user", "content": [{"type": "tool_result", "tool_use_id": tid, "content": "Exit code 1" if failed else "ok", "is_error": failed}]}})
            at -= secs + 3
        if reply:
            lines.append({"type": "assistant", "isSidechain": False, "timestamp": stamp(ago - took), "message": {"role": "assistant", "content": [{"type": "text", "text": reply}]}})
        ago -= took + 60
    path = os.path.join(proj, f"{sid}.jsonl")
    with open(path, "w") as f:
        f.write("".join(json.dumps(l, separators=(",", ":")) + "\n" for l in lines))
    os.utime(path, (now.timestamp() - max(ago, 0),) * 2)

bash = lambda command, description: ("Bash", {"command": command, "description": description}, 3, False)
sid = str(uuid.uuid4())
turns = [
    (f"Read how {repo} summons monsters and list what breaks.", [
        bash("git log --oneline -20", "Show the last 20 commits"),
        ("Read", {"file_path": f"{cwd}/src/summon.ts"}, 1, False),
        ("Grep", {"pattern": "tribute", "path": f"{cwd}/src"}, 1, False),
    ], "Summons go through three paths.\n\n- **Normal**: checks the field.\n- **Tribute**: skips the field check, so a full field throws.\n- **Special**: checks the graveyard only.", 48),
    ("Fix the tribute check and add a test for a full field.", [
        ("Read", {"file_path": f"{cwd}/src/field.ts"}, 1, False),
        ("Edit", {"file_path": f"{cwd}/src/field.ts"}, 1, False),
        ("Bash", {"command": "pnpm vitest run src/field.test.ts", "description": "Run the field tests"}, 9, True),
        ("Edit", {"file_path": f"{cwd}/src/field.test.ts"}, 1, False),
        ("Bash", {"command": "pnpm vitest run src/field.test.ts", "description": "Run the field tests"}, 8, False),
    ], "Fixed. The field check now runs before the tributes leave the field.\n\nThe first test run failed on a stale fixture; `pnpm vitest` passes now: **42 tests**.", 131),
    ("Replay last night's duel log through the new check.", [
        bash("tail -n 200 logs/duel.log > /tmp/duel.log", "Copy the last 200 log lines"),
        bash("node scripts/replay.js /tmp/duel.log", "Replay the duel log"),
    ] + ([] if state == "working" else [bash("git diff --stat", "Show the diff summary")]), None if state == "working" else last, 74),
]
write(sid, None, 900, turns)
with open(os.path.join(home, ".claude", "sessions", f"{pid}.json"), "w") as f:
    json.dump({"pid": int(pid), "sessionId": sid, "cwd": cwd, "startedAt": int(now.timestamp() * 1000) - 900000, "kind": "interactive"}, f)

old = [("0b5e55ed-0000-4000-8000-000000000001", f"[{repo}] Shuffle the deck before each duel", 172800, "Shuffle the deck before each duel."),
       ("0b5e55ed-0000-4000-8000-000000000002", None, 18000, "Draw five cards when a duel starts.")]
for oid, title, start, prompt in old:
    if os.path.exists(os.path.join(proj, f"{oid}.jsonl")):
        continue
    write(oid, title, start, [
        (prompt, [("Read", {"file_path": f"{cwd}/src/deck.ts"}, 1, False), ("Edit", {"file_path": f"{cwd}/src/deck.ts"}, 1, False), bash("pnpm vitest run", "Run the tests")], "Done. `pnpm vitest` passes.", 52),
    ])
PY
clear
printf '\e[38;5;173m✻\e[0m Welcome to \e[1mClaude Code\e[0m\n'
printf '\e[2m  /help for help · cwd: ~%s\e[0m\n\n' "${PWD#"$HOME"}"
printf '\e[2m> \e[0m%s\n\n' "Let's duel."
printf '%b\n' "$text"
[[ $state == done ]] && report working && sleep 20
report "$state"
exec sleep 86400
