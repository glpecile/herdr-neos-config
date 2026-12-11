import { View, div, svg, PathBuilder } from "gpui-kit";
import { v_flex, h_flex, Scrollbar, v_virtual_list } from "gpui-base";
import { spaces, panes, focused, terminals, exec, watchFolder, theme, window } from "herdr";
import { MONO, duration } from "./neos.js";
import { parseLog, layout } from "./lanes.js";

// The focused terminal's `agent.folder` label first, then the pane's cwd, then the space folder.
function location() {
  const space = spaces().find((s) => s.active), f = focused();
  const pane = f?.pane ? panes().find(p => p.pane === f.pane) : null;
  const on = f?.pane === null ? (f.terminal?.includes("/") ? f.terminal.split("/")[0] : null) : space?.machine ?? null;
  const folder = f?.terminal ? terminals().find(t => t.address === f.terminal)?.labels?.["agent.folder"] : null;
  return { cwd: folder || pane?.cwd || f?.cwd || space?.folder, on };
}
const key = () => JSON.stringify(location());

// Git reads that write nothing under .git.
const READ = ["--no-optional-locks", "-c", "core.fsmonitor=false", "-c", "log.showSignature=false"];
const FORMAT = "--format=%H%x1f%P%x1f%D%x1f%s%x1f%ct%x1f%an%x1e";
const LIMIT = 300, ROW = 24, LANE = 12, FILE = 18, FILES = 40, POLL = 15000;
// Lane colors, by lane index, as theme() keys.
const LANES = ["ansi4", "ansi2", "ansi5", "ansi3", "ansi6", "ansi1"];
const PILL = { head: "accent", local: "ansi2", remote: "ansi4", tag: "ansi3" };
// A ref change: HEAD, a worktree's HEAD, packed-refs, anything under refs/.
const REF_PATH = /\/(HEAD|packed-refs)$|\/refs\//;

const stamp = (ms) => {
  const d = new Date(ms), p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
};

// `git show --numstat` lines as { path, add, del }; add and del are null for a binary file.
const parseNumstat = (text) => text.split("\n").filter(Boolean).map((line) => {
  const [a, d, ...rest] = line.split("\t");
  return { path: rest.join("\t"), add: a === "-" ? null : Number(a), del: d === "-" ? null : Number(d) };
});

export default class Graph extends View {
  init(_props, cx) {
    this.scope = localStorage.getItem("scope") === "current" ? "current" : "all";
    this.remotes = localStorage.getItem("remotes") !== "false";
    this.commits = []; this.width = 1; this.open = new Map(); this.run = 0;
    this.reload(cx);
    cx.timer.every(1000, (cx) => this.tick(cx));
  }

  // Re-reads on a new location, and polls a remote repo or one without a watch while the window is active.
  tick(cx) {
    if (key() !== this.ctx?.key) return this.reload(cx);
    if (this.ctx.watching || !window()?.active || Date.now() < this.ctx.pollAt) return;
    this.reload(cx);
  }

  setScope(scope, cx) {
    this.scope = scope; localStorage.setItem("scope", scope);
    this.reload(cx);
  }

  toggleRemotes(cx) {
    this.remotes = !this.remotes; localStorage.setItem("remotes", String(this.remotes));
    this.reload(cx);
  }

  logArgs() {
    const remotes = this.remotes ? ["--remotes"] : [];
    const revs = this.scope === "all" ? ["HEAD", "--branches", "--tags", ...remotes] : ["HEAD"];
    return ["log", "--topo-order", "-n", String(LIMIT), "--no-color", "--decorate=full",
      ...(this.remotes ? [] : ["--decorate-refs-exclude=refs/remotes"]), FORMAT, ...revs, "--"];
  }

  reload(cx) {
    const { cwd, on } = location(), k = key();
    if (k !== this.ctx?.key) {
      this.ctx?.watch?.cancel();
      this.ctx = { key: k, cwd, on };
      this.commits = []; this.width = 1; this.open = new Map(); this.branch = null; this.error = null; this.loading = true;
    }
    const ctx = this.ctx, run = ++this.run;
    ctx.pollAt = Date.now() + POLL;
    if (!cwd) { this.loading = false; this.error = "No folder"; return; }
    const current = () => this.ctx === ctx && this.run === run;
    cx.spawn(async (cx) => {
      try {
        const git = (args) => exec("git", [...READ, ...args], { cwd, on });
        const dir = await git(["rev-parse", "--path-format=absolute", "--git-common-dir"]);
        if (!current()) return;
        if (dir.code !== 0) { this.commits = []; this.branch = null; this.error = "Not a git repository"; return; }
        if (!on) this.watch(dir.stdout.trim(), ctx, cx);
        const [branch, log] = await Promise.all([git(["branch", "--show-current"]), git(this.logArgs())]);
        if (!current()) return;
        if (log.code !== 0) {
          this.commits = []; this.branch = branch.stdout.trim() || null;
          this.error = /unknown revision|does not have any commits/.test(log.stderr) ? "No commits yet" : log.stderr.trim();
          return;
        }
        const commits = parseLog(log.stdout);
        this.width = layout(commits);
        this.commits = commits;
        const detached = commits.find((c) => c.refs.some((r) => r.kind === "head"));
        this.branch = branch.stdout.trim() || (detached ? detached.hash.slice(0, 7) : "detached");
        this.error = commits.length ? null : "No commits";
        for (const hash of this.open.keys()) if (!commits.some((c) => c.hash === hash)) this.open.delete(hash);
      } catch (e) {
        if (current()) this.error = String(e);
      } finally {
        if (current()) { this.loading = false; cx.notify(); }
      }
    });
  }

  // Re-reads when HEAD or a ref changes under the repo's common git dir (it holds every worktree's HEAD too).
  watch(dir, ctx, cx) {
    if (ctx.watching === dir) return;
    ctx.watching = dir;
    cx.spawn(async (cx) => {
      try {
        while (this.ctx === ctx) {
          ctx.watch = watchFolder(dir);
          const paths = await ctx.watch;
          if (this.ctx !== ctx) return;
          if (paths.some((p) => p === dir || REF_PATH.test(p))) {
            await cx.sleep(150);
            if (this.ctx === ctx) this.reload(cx);
          }
        }
      } catch {
        if (this.ctx === ctx) ctx.watching = null;
      }
    });
  }

  toggle(hash, cx) {
    if (this.open.has(hash)) { this.open.delete(hash); cx.notify(); return; }
    const ctx = this.ctx;
    this.open.set(hash, null);
    cx.spawn(async (cx) => {
      const r = await exec("git", [...READ, "show", "--numstat", "--format=", "--diff-merges=first-parent", hash, "--"], { cwd: ctx.cwd, on: ctx.on })
        .catch((e) => ({ code: 1, stderr: String(e) }));
      if (this.ctx !== ctx || !this.open.has(hash)) return;
      this.open.set(hash, r.code === 0 ? parseNumstat(r.stdout) : [{ path: "Cannot read this commit", add: null, del: null }]);
      cx.notify();
    });
    cx.notify();
  }

  graphWidth() { return Math.max(44, Math.min(8 + this.width * LANE, 132)); }

  height(c) {
    const files = this.open.get(c.hash);
    if (files === undefined) return ROW;
    return ROW + Math.max(1, Math.min(files?.length ?? 1, FILES + 1)) * FILE + 6;
  }

  // The lanes through one row: a line per crossing lane, curves into and out of the commit, its dot.
  // Coordinates are percentages of the cell, so the path scales with it.
  lanes(c, t, w, h) {
    const color = (i) => t[LANES[i % LANES.length]], x = (i) => 8 + i * LANE, mid = ROW / 2;
    const px = (v) => `${(v / w) * 100}%`, py = (v) => `${(v / h) * 100}%`;
    const paths = new Map();
    const line = (i, x1, y1, x2, y2) => {
      let b = paths.get(i) ?? PathBuilder.stroke(1.5);
      b = b.move_to(px(x1), py(y1));
      b = x1 === x2 ? b.line_to(px(x2), py(y2)) : b.cubic_bezier_to(px(x2), py(y2), px(x1), py((y1 + y2) / 2), px(x2), py((y1 + y2) / 2));
      paths.set(i, b);
    };
    for (const i of c.pass) line(i, x(i), 0, x(i), h);
    for (const i of c.ins) line(i, x(i), 0, x(c.col), mid);
    for (const j of c.outs) {
      line(j, x(c.col), mid, x(j), ROW);
      if (h > ROW) line(j, x(j), ROW, x(j), h);
    }
    const head = c.refs.some((r) => r.head), dot = color(c.col);
    return [
      ...[...paths].map(([i, b]) => globalThis.window.paint_path(b.build(), color(i)).absolute().top(0).left(0).size_full()),
      div().absolute().left(x(c.col) - 4).top(mid - 4).size(8).rounded(4)
        .when(head, (el) => el.bg(t.background).border(2).border_color(dot))
        .when(!head, (el) => el.bg(dot)),
    ];
  }

  pill(t, r) {
    const c = t[PILL[r.kind]];
    return h_flex().flex_none().max_w(140).h(16).px(4).items_center().rounded(4).border(1)
      .border_color(r.head ? c : c + "4d").bg(c + (r.head ? "33" : "1a"))
      .font_family(MONO).text_size(10.5).text_color(c).when(Boolean(r.head), (el) => el.font_semibold())
      .child(div().min_w(0).truncate().child(r.kind === "tag" ? `◆ ${r.name}` : r.name));
  }

  row(c, t, w, now) {
    const h = this.height(c), files = this.open.get(c.hash), tip = `${c.subject}\n${c.author} · ${c.hash.slice(0, 7)} · ${stamp(c.time)}`;
    const shown = c.refs.slice(0, 2), more = c.refs.length - shown.length;
    return h_flex().w_full().h(h).flex_none().items_start().cursor_pointer().hover((s) => s.bg(t.hover)).when(files !== undefined, (el) => el.bg(t.raised))
      .child(div().relative().w(w).h(h).flex_none().overflow_hidden().children(this.lanes(c, t, w, h)))
      .child(v_flex().flex_1().min_w(0).pr(12)
        .child(h_flex().id(`tip-${c.hash}`).h(ROW).gap(6).items_center().tooltip(tip)
          .children(shown.map((r) => this.pill(t, r)))
          .when(more > 0, (el) => el.child(div().flex_none().font_family(MONO).text_size(10.5).text_color(t.dim).child(`+${more}`)))
          .child(div().flex_1().min_w(0).truncate().child(c.subject))
          .child(div().flex_none().font_family(MONO).text_size(11).text_color(t.dim).child(duration(now - c.time))))
        .when(files !== undefined, (el) => el.pb(6).children(this.fileLines(files, t))));
  }

  fileLines(files, t) {
    const line = (path, add, del, tone = t.muted) => h_flex().h(FILE).gap(8).items_center().text_size(11)
      .child(div().flex_1().min_w(0).truncate().text_color(tone).child(path))
      .when(add != null, (el) => el.child(div().flex_none().font_family(MONO).text_color(t.ansi2).child(`+${add}`)))
      .when(del != null, (el) => el.child(div().flex_none().font_family(MONO).text_color(t.ansi1).child(`−${del}`)));
    if (files === null) return [line("Loading…", null, null, t.dim)];
    if (!files.length) return [line("No file changes", null, null, t.dim)];
    const list = files.slice(0, FILES).map((f) => line(f.path, f.add ?? (f.del == null ? "bin" : null), f.del));
    if (files.length > FILES) list.push(line(`${files.length - FILES} more files`, null, null, t.dim));
    return list;
  }

  render(cx) {
    if (key() !== this.ctx?.key) this.reload(cx);
    const t = theme(), w = this.graphWidth(), now = Date.now(), commits = this.commits;
    const segment = (value, label) => div().id(`scope-${value}`).h(22).px(8).flex().items_center().rounded(5).cursor_pointer()
      .when(this.scope === value, (el) => el.bg(t.background).text_color(t.foreground).border_1().border_color(t.border))
      .when(this.scope !== value, (el) => el.text_color(t.muted).hover((s) => s.text_color(t.foreground)))
      .on_click((_e, cx) => this.setScope(value, cx)).child(label);
    const box = div().size(14).flex_none().rounded(4).flex().items_center().justify_center()
      .when(this.remotes, (el) => el.bg(t.solid).text_color(t.solid_foreground).child(svg("mods/workspace-chrome/check.svg").size(10)))
      .when(!this.remotes, (el) => el.border(1.5).border_color(t.input));
    const empty = this.error || (this.loading ? "Loading history…" : null);
    return v_flex().id("graph").size_full().min_h(0).rounded(10).overflow_hidden().bg(t.background).border_1().border_color(t.border).text_color(t.foreground).text_size(12)
      .child(h_flex().h(42).flex_none().px(14).gap(8).items_center().border_b(1).border_color(t.border)
        .child(div().text_size(13).font_semibold().child("Graph"))
        .when(Boolean(this.branch), (el) => el.child(h_flex().min_w(0).h(20).px(6).gap(4).items_center().rounded(5).bg(t.ansi2 + "1f").text_color(t.ansi2).text_size(11)
          .child(svg("mods/workspace-chrome/git-branch.svg").size(11).flex_none())
          .child(div().min_w(0).truncate().child(this.branch)))))
      .child(h_flex().h(40).flex_none().px(10).gap(12).items_center().border_b(1).border_color(t.border)
        .child(h_flex().p(2).gap(2).rounded(7).bg(t.raised).child(segment("all", "All branches")).child(segment("current", "Current")))
        .child(h_flex().id("remotes").gap(6).items_center().cursor_pointer().on_click((_e, cx) => this.toggleRemotes(cx))
          .child(box).child(div().text_color(t.muted).child("Remotes"))))
      .child(h_flex().h(26).flex_none().pr(12).items_center().border_b(1).border_color(t.border).text_size(11).text_color(t.dim)
        .child(div().w(w).flex_none().pl(8).child("Graph"))
        .child(div().flex_1().child("Description"))
        .child(div().flex_none().child("Date")))
      .child(div().flex_1().min_h(0).relative()
        .when(Boolean(empty) && !commits.length, (el) => el.child(div().p(12).text_color(t.dim).child(empty)))
        .when(commits.length > 0, (el) => el
          .child(div().size_full().child(v_virtual_list("graph-list", commits.length, commits.map((c) => this.height(c)), (i) => commits[i].hash,
            (range) => commits.slice(range.start, range.end).map((c) => this.row(c, t, w, now))).size_full()
            .on_item_click((hash, cx) => this.toggle(hash, cx))))
          .child(Scrollbar.vertical("graph-list").viewport_from_layout().absolute().inset_0())));
  }
}
