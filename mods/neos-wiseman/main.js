// The Claude Code session of the focused agent as a timeline: each prompt, its tool calls
// folded into one row, and the final reply. "Sessions" lists the project's past sessions.

import { View, div } from "gpui-kit";
import { v_flex, h_flex, ScrollHandle, Scrollbar, TextView } from "gpui-base";
import { agents, terminals, focused, exec, readTextFile, watchFolder, theme, home, run } from "herdr";
import { MONO, chevron, treeLine, tilde, button, duration, SHAPE, chip } from "./neos.js";

// ponytail: keeps the last 200 turns and reads at most the last 4 MB of a transcript; older turns drop off.
const KEEP = 200, LIMIT = 4000000;

// Claude Code's project folder for a cwd: each character that is not a letter or digit becomes "-".
const projectDir = (cwd) => `${home()}/.claude/projects/${cwd.replace(/[^A-Za-z0-9]/g, "-")}`;

// Prints "<size> <start>", then the file's bytes from start to size. start: the offset,
// 0 when the file shrank, or size - limit when more than limit bytes are new.
// sh -c READ sh <file> <offset> <limit>
const READ = String.raw`[ -f "$1" ] || exit 3
n=$(wc -c < "$1" | tr -d ' ') s=$2
[ "$s" -gt "$n" ] && s=0
[ $((n - s)) -gt "$3" ] && s=$((n - $3))
echo "$n $s"
tail -c +$((s + 1)) "$1" | head -c $((n - s))`;

// For each transcript in a folder, newest first: a \036 record of name, last timestamp,
// last custom title and the first 32 KB, split by \037.
// sh -c LIST sh <folder>
const LIST = String.raw`cd "$1" || exit 1
ls -t | grep '\.jsonl$' | head -n 40 | while IFS= read -r f; do
  printf '\036%s\037' "$f"
  tail -c 65536 "$f" | grep -Eo '"timestamp": *"[^"]*"' | tail -n 1
  printf '\037'
  grep -Eo '"customTitle": *"([^"\\]|\\.)*"' "$f" | tail -n 1
  printf '\037'
  head -c 32768 "$f"
done`;

// UTF-8 length of a string.
const bytes = (s) => {
  let n = 0;
  for (const ch of s) { const c = ch.codePointAt(0); n += c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4; }
  return n;
};

const firstLine = (s) => s.split("\n").find((l) => l.trim())?.trim() ?? "";
const pad = (n) => String(n).padStart(2, "0");
const clock = (ms) => { const d = new Date(ms); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
// 42s, 4m 13s, 1h 05m.
function secs(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m ${pad(s % 60)}s`;
  return `${Math.floor(s / 3600)}h ${pad(Math.floor(s / 60) % 60)}m`;
}

// A tool call's input in a few words: Bash's description or command, a path, a pattern.
const brief = (i) => tilde(firstLine(String(i.description ?? i.command ?? i.file_path ?? i.notebook_path ?? i.path ?? i.pattern ?? i.url ?? i.query ?? i.skill ?? i.prompt ?? "")));

// A transcript read so far. offset: the byte after the last whole line read.
const fresh = () => ({ offset: 0, turns: [], title: null, first: null, tools: new Map(), seq: 0 });

// A person's prompt: a string, or text items beside images. Commands, reminders and summaries are not.
function promptOf(d) {
  if (d.isMeta || d.isCompactSummary) return null;
  const c = d.message?.content;
  const text = (typeof c === "string" ? c : Array.isArray(c) ? c.filter((i) => i.type === "text").map((i) => i.text).join("\n") : "").trim();
  return text && !text.startsWith("<") && !text.startsWith("[Request interrupted") ? text : null;
}

// Adds one transcript line to the doc.
function take(doc, line) {
  if (line.startsWith('{"type":"api-request')) return;
  let d;
  try { d = JSON.parse(line); } catch { return; }
  if (d.type === "custom-title") { doc.title = d.customTitle || doc.title; return; }
  if (d.isSidechain || (d.type !== "user" && d.type !== "assistant")) return;
  const at = Date.parse(d.timestamp) || 0, content = d.message?.content;
  if (d.type === "user") {
    if (Array.isArray(content) && content.some((c) => c.type === "tool_result")) {
      for (const c of content) {
        const tool = c.type === "tool_result" && doc.tools.get(c.tool_use_id);
        if (!tool) continue;
        tool.done = at;
        tool.failed = Boolean(c.is_error);
        doc.tools.delete(c.tool_use_id);
      }
      return;
    }
    const text = promptOf(d);
    if (!text) return;
    doc.first ??= text;
    doc.turns.push({ n: doc.seq++, prompt: text, at, tools: [], reply: null, replyAt: 0 });
    return;
  }
  const turn = doc.turns.at(-1);
  if (!turn || !Array.isArray(content)) return;
  for (const c of content) {
    if (c.type === "tool_use") {
      const tool = { name: c.name, input: c.input ?? {}, at, done: 0, failed: false };
      turn.tools.push(tool);
      doc.tools.set(c.id, tool);
    } else if (c.type === "text" && c.text?.trim()) {
      turn.reply = c.text.trim();
      turn.replyAt = at;
    }
  }
}

// Reads the lines added to `file` since the doc's offset. False when the file is missing.
async function readMore(doc, file) {
  const r = await exec("sh", ["-c", READ, "sh", file, String(doc.offset), String(LIMIT)]);
  if (r.code !== 0) return false;
  const nl = r.stdout.indexOf("\n");
  const [n, s] = r.stdout.slice(0, nl).split(" ").map(Number);
  let text = r.stdout.slice(nl + 1);
  if (s !== doc.offset) {
    Object.assign(doc, fresh());
    if (s > 0) { const i = text.indexOf("\n"); text = i < 0 ? "" : text.slice(i + 1); }
  }
  const last = text.lastIndexOf("\n");
  for (const line of text.slice(0, last + 1).split("\n")) if (line) take(doc, line);
  doc.offset = n - bytes(text.slice(last + 1));
  if (doc.turns.length > KEEP) doc.turns.splice(0, doc.turns.length - KEEP);
  return true;
}

// The session a terminal's Claude Code runs: its session file, else the agent.session label.
// ponytail: this computer only; an agent on another machine shows no timeline.
async function sessionOf(term) {
  if (term.address.includes("/")) return null;
  const pid = term.foreground?.pid;
  let s = null;
  if (pid) {
    try { s = JSON.parse((await readTextFile(`${home()}/.claude/sessions/${pid}.json`)) ?? "null"); } catch {}
  }
  const id = s?.sessionId ?? term.labels?.["agent.session"], cwd = s?.cwd ?? term.foreground?.cwd ?? term.cwd;
  return id && cwd ? { id, cwd, dir: projectDir(cwd) } : null;
}

function parseList(out) {
  const list = [];
  for (const rec of out.split("\x1e").slice(1)) {
    const [file, stamp = "", title = "", head = ""] = rec.split("\x1f");
    const doc = fresh();
    for (const line of head.split("\n").slice(0, -1)) take(doc, line);
    let name = null;
    try { name = JSON.parse(`{${title.trim()}}`).customTitle; } catch {}
    name ||= doc.first && firstLine(doc.first);
    if (!name) continue;
    list.push({ id: file.replace(/\.jsonl$/, ""), title: name, at: Date.parse(stamp.match(/"timestamp": *"([^"]*)"/)?.[1] ?? "") || 0 });
  }
  return list;
}

export default class Timeline extends View {
  init(_props, cx) {
    this.scroll = ScrollHandle.new();
    // Unfolded rows, as "<session>:<p|t|r><turn>".
    this.open = new Set();
    // live: { address, id, cwd, dir, file, doc }; past: { id, title, doc, loading }.
    this.live = null; this.past = null; this.sessions = null;
    this.mode = "live";
    this.work(cx);
    if (this.target()) this.sync();
  }

  // The focused Claude Code agent, else the last one focused.
  target() {
    const f = focused()?.terminal;
    if (f && agents().some((a) => a.address === f && a.app === "claude-code")) this.address = f;
    return this.address ? agents().find((a) => a.address === this.address) ?? null : null;
  }

  // Runs each queued job, and loads the live transcript each time sync() asks, on one task started in init.
  work(cx) {
    this.jobs = [];
    cx.spawn(async (cx) => {
      for (;;) {
        while (!this.again && !this.jobs.length) await cx.sleep(100);
        const job = this.jobs.shift();
        if (job) await job().catch(() => {});
        else {
          this.again = false;
          try { await this.load(cx); this.error = null; } catch (e) { this.error = String(e); }
          this.syncing = this.again;
        }
        cx.notify();
      }
    });
  }

  sync() {
    this.syncing = this.again = true;
  }

  queue(job) {
    this.jobs.push(job);
  }

  async load(cx) {
    const address = this.address, term = terminals().find((t) => t.address === address);
    if (!term) return;
    const where = await sessionOf(term);
    if (address !== this.address) { this.again = true; return; }
    if (!where) { if (this.live?.address !== address) this.live = { address, doc: null }; return; }
    const file = `${where.dir}/${where.id}.jsonl`;
    if (this.live?.file !== file) { this.live = { address, ...where, file, doc: fresh() }; this.follow = true; }
    const live = this.live, bottom = this.atBottom();
    const before = live.doc.offset;
    await readMore(live.doc, file);
    if (this.live !== live) return;
    if (bottom && live.doc.offset !== before) this.follow = true;
    this.watch(where.dir, cx);
  }

  // Syncs again each time something in the project folder changes.
  watch(dir, cx) {
    if (this.watched === dir) return;
    this.pending?.cancel();
    this.watched = dir;
    cx.spawn(async (cx) => {
      try {
        while (this.watched === dir) {
          this.pending = watchFolder(dir);
          const paths = await this.pending;
          if (this.watched === dir && paths.length) this.sync();
        }
      } catch { if (this.watched === dir) this.watched = null; }
    });
  }

  atBottom() {
    const s = this.scroll;
    return this.mode === "live" && s.offset().y + s.viewport_size().height >= s.content_size().height - 1;
  }

  toggle(k, cx) {
    if (!this.open.delete(k)) this.open.add(k);
    cx.notify();
  }

  showSessions(cx) {
    const live = this.live;
    this.mode = "sessions"; this.sessions = null;
    cx.notify();
    if (!live?.dir) { this.sessions = []; return; }
    this.queue(async () => {
      const r = await exec("sh", ["-c", LIST, "sh", live.dir]).catch(() => null);
      if (this.live !== live || this.mode !== "sessions") return;
      this.sessions = r?.code === 0 ? parseList(r.stdout).map((s) => ({ ...s, dir: live.dir, cwd: live.cwd, address: live.address })) : [];
    });
  }

  showPast(s, cx) {
    if (s.id === this.live?.id) return this.showLive(cx);
    const past = { ...s, doc: fresh(), loading: true }, file = `${s.dir}/${s.id}.jsonl`;
    this.mode = "past"; this.past = past; this.follow = true;
    cx.notify();
    this.queue(async () => {
      await readMore(past.doc, file).catch(() => false);
      past.loading = false;
      if (this.past === past) this.follow = true;
    });
  }

  showLive(cx) {
    this.mode = "live"; this.past = null; this.follow = true;
    cx.notify();
  }

  // A new tab in the session's folder, in the agent's space, that resumes the session.
  resume(s) {
    const space = agents().find((a) => a.address === s.address)?.space;
    run("tab.new", { folder: s.cwd, argv: ["claude", "--resume", s.id], ...(space ? { space } : {}) });
  }

  promptRow(t, turn, sid) {
    const k = `${sid}:p${turn.n}`, open = this.open.has(k);
    return h_flex().id(k).flex_none().mx(8).mt(6).px(10).py(7).gap(7).items_start().rounded(SHAPE.md).bg(t.raised).cursor_pointer()
      .hover((s) => s.bg(t.hover)).on_click((_e, cx) => this.toggle(k, cx))
      .child(div().flex_none().pt(3).text_color(t.muted).child(chevron(open)))
      .child(open
        ? v_flex().flex_1().min_w(0).children(turn.prompt.split("\n").map((l) => div().child(l || " ")))
        : div().flex_1().min_w(0).truncate().child(firstLine(turn.prompt)))
      .child(div().flex_none().pt(1).font_family(MONO).text_size(11).text_color(t.dim).child(turn.at ? clock(turn.at) : ""));
  }

  toolsRow(t, turn, sid) {
    const k = `${sid}:t${turn.n}`, open = this.open.has(k), tools = turn.tools;
    const failed = tools.filter((x) => x.failed).length;
    const counts = {};
    for (const x of tools) counts[x.name] = (counts[x.name] ?? 0) + 1;
    const summary = Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([name, n]) => `${name} ${n}`).join(" · ");
    const took = tools.reduce((sum, x) => sum + (x.done > x.at ? x.done - x.at : 0), 0);
    return h_flex().id(k).flex_none().h(26).mx(8).px(10).gap(7).items_center().rounded(SHAPE.md).cursor_pointer()
      .hover((s) => s.bg(t.hover)).on_click((_e, cx) => this.toggle(k, cx))
      .child(div().flex_none().text_color(failed ? t.ansi1 : t.dim).child(chevron(open)))
      .child(div().flex_none().font_family(MONO).text_size(11.5).text_color(t.muted).child(`${tools.length} tool call${tools.length === 1 ? "" : "s"}`))
      .child(h_flex().flex_1().min_w(0).gap(4).text_color(t.dim)
        .child(div().min_w(0).truncate().child(summary))
        .when(failed > 0, (el) => el.child(div().flex_none().text_color(t.ansi1).child(`· ${failed} failed`))))
      .child(div().flex_none().font_family(MONO).text_size(11).text_color(t.dim).child(took ? secs(took) : ""));
  }

  callRow(t, tool, i, last) {
    return h_flex().flex_none().h(24).mx(8).pl(15).pr(10).gap(6).items_center().text_size(12)
      .child(treeLine(t, last ? "└" : "├", { width: 14, mid: 12, rise: i === 0 ? 2 : 0 }))
      .child(div().flex_none().text_color(tool.failed ? t.ansi1 : t.muted).child(tool.name))
      .child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(brief(tool.input)))
      .when(tool.done > tool.at, (el) => el.child(div().flex_none().font_family(MONO).text_size(11).text_color(t.dim).child(secs(tool.done - tool.at))));
  }

  replyRow(t, turn, sid) {
    const k = `${sid}:r${turn.n}`, open = this.open.has(k);
    return h_flex().id(k).flex_none().mx(8).px(10).py(5).gap(7).items_start().rounded(SHAPE.md).cursor_pointer()
      .hover((s) => s.bg(t.hover)).on_click((_e, cx) => this.toggle(k, cx))
      .child(div().flex_none().w(11).text_color(t.accent).child("✓"))
      .child(open
        ? div().flex_1().min_w(0).text_color(t.foreground).child(TextView.markdown(`md-${k}`, turn.reply))
        : div().flex_1().min_w(0).truncate().text_color(t.muted).child(firstLine(turn.reply)))
      .child(div().flex_none().pt(1).font_family(MONO).text_size(11).text_color(t.dim).child(turn.replyAt > turn.at ? secs(turn.replyAt - turn.at) : ""));
  }

  rows(t, doc, sid) {
    const out = [];
    for (const turn of doc.turns) {
      out.push(this.promptRow(t, turn, sid));
      if (turn.tools.length) {
        out.push(this.toolsRow(t, turn, sid));
        if (this.open.has(`${sid}:t${turn.n}`)) turn.tools.forEach((tool, i) => out.push(this.callRow(t, tool, i, i === turn.tools.length - 1)));
      }
      if (turn.reply) out.push(this.replyRow(t, turn, sid));
    }
    return out;
  }

  sessionRow(t, s) {
    const live = s.id === this.live?.id;
    return h_flex().id(`s-${s.id}`).flex_none().h(44).mx(8).px(10).gap(8).items_center().rounded(SHAPE.md).cursor_pointer()
      .when(this.past?.id === s.id, (el) => el.bg(t.selected))
      .hover((st) => st.bg(t.hover)).on_click((_e, cx) => this.showPast(s, cx))
      .child(v_flex().flex_1().min_w(0).gap(2)
        .child(div().truncate().child(s.title))
        .child(div().font_family(MONO).text_size(11).text_color(t.dim).child(s.at ? `${duration(Date.now() - s.at)} ago` : "")))
      .child(live
        ? div().flex_none().px(6).text_size(11).text_color(t.dim).child("Live")
        : button(t, `resume-${s.id}`, () => this.resume(s), "Resume", { variant: "text" }));
  }

  note(t, text) {
    return div().p(14).text_color(t.dim).child(text);
  }

  render(cx) {
    const t = theme(), agent = this.target();
    const term = agent && terminals().find((x) => x.address === agent.address);
    const seen = agent ? [agent.address, agent.since, term?.foreground?.pid, term?.labels?.["agent.session"]].join(" ") : this.address ?? null;
    if (this.address && seen !== this.seen) { this.seen = seen; this.sync(); }

    const live = this.live?.address === this.address ? this.live : null;
    const past = this.mode === "past" ? this.past : null;
    const doc = past ? past.doc : live?.doc;
    const title = doc ? (past?.title ?? doc.title ?? (doc.first && firstLine(doc.first))) : null;
    const pill = (id, label, onClick) => chip(24).id(id).border_1().border_color(t.border)
      .text_size(12).text_color(t.muted).cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click(onClick).child(label);

    let body;
    if (this.mode === "sessions") {
      body = !this.sessions ? [this.note(t, "Loading sessions…")]
        : this.sessions.length ? this.sessions.map((s) => this.sessionRow(t, s))
        : [this.note(t, "No sessions in this folder")];
    } else if (!this.address) body = [this.note(t, "Focus a Claude Code agent")];
    else if (!doc?.turns.length) body = [this.note(t, past ? (past.loading ? "Loading…" : "No prompts in this session")
      : this.error ?? (this.syncing || !live ? "Loading…" : doc ? "No prompts yet" : "No Claude Code session for this agent"))];
    else body = this.rows(t, doc, past ? past.id : live.id);
    if (this.follow && this.mode !== "sessions") { this.follow = false; this.scroll.scroll_to_item(body.length - 1); }

    return v_flex().id("timeline").size_full().min_h(0).rounded(SHAPE.lg).overflow_hidden().bg(t.background).border_1().border_color(t.border)
      .text_color(t.foreground).text_size(12.5)
      .child(h_flex().h(42).flex_none().px(14).gap(8).items_center().border_b(1).pt(1).border_color(t.border)
        .child(div().flex_none().text_size(13).font_semibold().child(this.mode === "sessions" ? "Sessions" : "Timeline"))
        .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.dim).child(this.mode === "sessions" ? "" : title ?? ""))
        .when(Boolean(agent) && this.mode === "live", (el) => el.child(div().flex_none().size(7).rounded_full().bg(t[agent.status] ?? t.dim)))
        .when(this.mode === "past", (el) => el.child(pill("to-sessions", "Sessions", (_e, cx) => this.showSessions(cx))))
        .child(this.mode === "live"
          ? pill("sessions", "Sessions", (_e, cx) => this.showSessions(cx))
          : pill("to-live", "Live", (_e, cx) => this.showLive(cx))))
      .child(div().flex_1().min_h(0).relative()
        .when(this.mode === "sessions", (el) => el
          .child(v_flex().id("timeline-sessions").absolute().inset_0().overflow_y_scroll().py(6).gap(2).children(body))
          .child(Scrollbar.vertical("timeline-sessions").absolute().inset_0()))
        .when(this.mode !== "sessions", (el) => el
          .child(v_flex().id("timeline-rows").absolute().inset_0().overflow_y_scroll().track_scroll(this.scroll).pb(8).children(body))
          .child(Scrollbar.vertical("timeline-rows").absolute().inset_0())));
  }
}
