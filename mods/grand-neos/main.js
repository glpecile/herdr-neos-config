// The Review tab: the change tree on the left, the file's diff on the right, IntelliJ style.
// Opened by air-neos.review as a tab with props {space}. State and loading live here; header.js,
// treeview.js and diffview.js draw the three parts.
import { View, div } from "gpui-kit";
import { v_flex, h_flex, VirtualListScrollHandle, InputState } from "gpui-base";
import { spaces, panes, agents, terminals, props, shared, setShared, watchFolder, theme, settings, nextCommand, checking, hc, run } from "herdr";
import { commentsFor, withComment, withoutComment, clearComments, insertComments, commentsMessage, agentFor, selectRange, lineSide, sideNumber } from "./comments.js";
import { repoRoot, currentBranch, defaultBase, branches, changedFiles, fileDiff, findCommit } from "./git.js";
import { parseDiff, foldRows, changeStarts, LARGE_DIFF } from "./diffmodel.js";
import { buildTree, flattenTree, nextFile } from "./tree.js";
import { languageFor } from "./highlight.js";
import {
  colorSides, unifiedLines, oneSided, baseKey, clampWidth, reviewFiles, treeMove, firstFile, reviewShown, filterBranches,
  jumpTarget, anchorRow, clampScroll, wheelAxis, longestColumns, insertDocs, rowSizes, stripRows, withBase, unitLines,
} from "./viewmodel.js";
import { header, baseMenu } from "./header.js";
import { treePane } from "./treeview.js";
import { diffPane, rowHeight } from "./diffview.js";

const NO_BASE = "No base branch (no origin/HEAD, develop or main)";
const DEBOUNCE = 300;

// Where a space is now: its first terminal's live folder, else where it was made.
function place(s, ps) {
  const tabs = new Set((s.tabs ?? []).map((c) => c.id));
  return ps.find((p) => tabs.has(p.tab) && p.cwd)?.cwd || s.folder;
}

export default class Review extends View {
  init(initial, cx) {
    this.space = (initial ?? props())?.space ?? null;
    this.mode = shared("review.mode") === "uncommitted" ? "uncommitted" : "branch";
    this.view = shared("review.view") === "unified" ? "unified" : "split";
    this.treeWidth = clampWidth(shared("review.tree_width"));
    this.root = null; this.branch = null; this.against = null;
    this.base = null; this.forced = false; this.note = null; this.error = null;
    this.files = []; this.treeRows = []; this.collapsed = new Set(); this.sel = null;
    this.open = null; this.diff = null; this.diffError = null; this.showLarge = false;
    this.display = []; this.lines = []; this.starts = []; this.expanded = new Set();
    this.hscroll = 0; this.longest = 0; this.metrics = null; this.paneW = 0; // shared horizontal scroll
    this.docGutter = false; this.docsOn = true; this.flipped = new Set(); this.strip = null; this.sized = null;
    this.change = 0; this.maxLine = 0;
    this.loading = false; this.gen = 0; this.fileGen = 0;
    this.shown = false; this.watching = null; this.dirtyAt = 0; this.debouncing = false;
    this.menu = null; this.drag = null; this.cw = null;
    this.handle = cx.focus_handle();
    this.treeScroll = VirtualListScrollHandle.new();
    this.diffScroll = VirtualListScrollHandle.new();
    this.filter = InputState.new({ placeholder: "Filter branches or type a hash" });
    this.filter.on("change", (_e, cx) => { if (this.menu) { this.menu.query = this.filter.value(); this.lookCommit(cx); cx.notify(); } });
    this.filter.on("submit", (_e, cx) => {
      const pick = this.menu?.commit?.hash ?? this.menuItems()[0];
      if (pick) this.pickBase(pick, cx);
    });
    // Review comments: the line being commented on, and its text box.
    this.draft = null;
    this.commentInput = InputState.new({ placeholder: "Comment for the agent" });
    this.commentInput.on("submit", (_e, cx) => { this.saveDraft(); cx.notify(); });
    if (checking()) return;
    cx.spawn(async (cx) => {
      for (;;) {
        let name;
        try { name = await nextCommand(); } catch { return; }
        try {
          this.command(String(name).replace(/^grand-neos\./, ""), cx);
          cx.notify();
        } catch (e) { console.log(e); }
      }
    });
    this.trackShown(cx, true); // the first load: init runs when the tab first shows
  }

  close() {
    this.hide();
  }

  // Not shown (hidden or closed): a load in flight goes stale, so it cannot start the watch again.
  hide() {
    this.shown = false;
    this.gen++;
    this.loading = false;
    this.stopWatch();
  }

  command(name, cx) {
    if (name === "focus") this.handle.focus();
    else if (name === "mode-branch") this.setMode("branch", cx);
    else if (name === "mode-uncommitted") this.setMode("uncommitted", cx);
    else if (name === "view-split") this.setView("split");
    else if (name === "view-unified") this.setView("unified");
    else if (name === "expand-all") this.expandAll();
    else if (name === "refresh") this.reload(cx);
    else if (name === "base-menu") this.menu ? this.closeMenu() : this.openMenu(cx);
    // F7 / ⇧F7, ⌥⇧↓ / ⌥⇧↑ and a sideways scroll step, for keys.json and scripts.
    else if (name === "next-change") this.jump(1, cx);
    else if (name === "prev-change") this.jump(-1, cx);
    else if (name === "next-file") this.stepFile(1, cx);
    else if (name === "prev-file") this.stepFile(-1, cx);
    else if (name === "scroll-right" || name === "scroll-left") this.scrollBy((name === "scroll-right" ? 8 : -8) * (this.cw?.width ?? 8));
    else if (name === "docs") this.toggleDocs();
    else if (name === "send-comments") this.sendComments(cx);
    else if (name === "comment") this.commentChange();
    // "key-<up|down|left|right>" replays a tree key, so keys.json or a script can drive the tree.
    else if (/^key-(up|down|left|right)$/.test(name)) this.treeKey(name.slice(4), cx);
  }

  effectiveMode() { return this.forced ? "uncommitted" : this.mode; }

  // ---- watching -------------------------------------------------------------------------------

  // The watch runs only while this tab is the shown space's selected tab; showing it again reloads.
  trackShown(cx, shown = !checking() && reviewShown(spaces(), panes(), this.space)) {
    // A hidden tab may not render, so a new terminal folder (review.target) also reloads.
    const target = shared("review.target")?.[this.space] ?? null;
    if (shown === this.shown) {
      if (shown && target !== this.target) { this.target = target; this.reload(cx); }
      return;
    }
    this.target = target;
    this.shown = shown;
    if (shown) {
      this.mode = shared("review.mode") === "uncommitted" ? "uncommitted" : "branch";
      // On the transition only, so F7 works right after the tab opens. focus() cannot run during
      // render, so it waits one tick on the foreground executor.
      cx.spawn(async (cx) => { await cx.sleep(0); if (this.shown) this.handle.focus(); });
      // Read back, not written: render must not setShared (it re-renders every mod).
      const view = shared("review.view") === "unified" ? "unified" : "split";
      if (view !== this.view || this.docsOn !== (shared("review.docs") !== "off")) { this.view = view; this.relayout(); }
      this.reload(cx);
    } else this.hide();
  }

  startWatch(root, cx) {
    if (this.watching?.root === root) return;
    this.stopWatch();
    const w = { root, pending: null };
    this.watching = w;
    cx.spawn(async (cx) => {
      try {
        while (this.watching === w) {
          w.pending = watchFolder(root);
          const paths = await w.pending;
          if (this.watching !== w) return;
          // Object writes alone (gc, a fetch's packs) change no diff; a commit also moves refs and index.
          if (!paths.length || paths.every((p) => p.includes("/.git/objects/"))) continue;
          // Hidden without a render to notice: stop here; showing the tab again reloads.
          if (!reviewShown(spaces(), panes(), this.space)) { this.hide(); return; }
          this.schedule(cx);
        }
      } catch {
        if (this.watching === w) this.watching = null;
      }
    });
  }

  stopWatch() {
    this.watching?.pending?.cancel();
    this.watching = null;
    this.dirtyAt = 0;
  }

  // Trailing debounce: one reload once the folder has been quiet for DEBOUNCE ms.
  schedule(cx) {
    this.dirtyAt = Date.now();
    if (this.debouncing) return;
    this.debouncing = true;
    cx.spawn(async (cx) => {
      try {
        for (;;) {
          const wait = this.dirtyAt + DEBOUNCE - Date.now();
          if (wait <= 0) break;
          await cx.sleep(wait);
        }
      } finally {
        this.debouncing = false;
      }
      if (this.watching && this.shown) this.reload(cx);
    });
  }

  // ---- loading --------------------------------------------------------------------------------

  reload(cx) {
    const gen = ++this.gen;
    this.loading = true;
    cx.spawn(async (cx) => {
      try {
        await this.load(gen, cx);
      } catch (e) {
        if (gen === this.gen) this.error = String(e?.message ?? e);
      } finally {
        if (gen === this.gen) this.loading = false;
        cx.notify();
      }
    });
  }

  async load(gen, cx) {
    const stale = () => gen !== this.gen;
    const space = spaces().find((s) => s.id === this.space);
    // watchFolder and git.js work on this computer only.
    // First the folder of the agent that opened this tab (air-neos.review writes review.target),
    // so the diff follows the agent's worktree; then where the space is.
    const cwds = space && !space.machine ? [this.target, place(space, panes())] : [];
    let root = null;
    for (const cwd of cwds) if (cwd && !root) root = await repoRoot(cwd);
    if (stale()) return;
    if (!root) {
      this.clearRepo();
      this.root = null;
      this.error = space?.machine ? "Review: local spaces only" : "Not a git repository";
      this.stopWatch();
      return;
    }
    if (root !== this.root) { this.clearRepo(); this.root = root; }
    if (this.shown) this.startWatch(root, cx);
    const branch = await currentBranch(root);
    const saved = shared("review.base")?.[baseKey(root, branch)];
    const def = typeof saved === "string" && saved ? null : await defaultBase(root, branch);
    if (stale()) return;
    this.branch = branch;
    // A chosen commit is kept as its full hash, and shows as its short hash and subject.
    const commit = typeof saved === "string" && /^[0-9a-f]{40,64}$/.test(saved) ? await findCommit(root, saved) : null;
    if (stale()) return;
    this.base = !(typeof saved === "string" && saved) ? def
      : commit ? { ref: saved, source: "commit", label: `${commit.short} · ${commit.subject}`, chosen: true }
      : { ref: saved, source: "chosen", chosen: true };
    this.forced = !this.base;
    this.note = this.forced ? NO_BASE : null;
    let result;
    try {
      result = await changedFiles(root, this.effectiveMode(), this.base?.ref ?? null);
    } catch (e) {
      if (stale()) return;
      this.error = String(e?.message ?? e);
      this.against = null;
      this.lineStats = null;
      this.setFiles([]);
      this.closeFile();
      return;
    }
    if (stale()) return;
    this.error = null;
    this.against = result.mergeBase;
    this.lineStats = { added: result.added, removed: result.removed };
    this.setFiles(reviewFiles(result.files));
    const keep = this.open && this.files.some((f) => f.path === this.open);
    const path = keep ? this.open : firstFile(this.treeRows);
    if (!path) { this.closeFile(); return; }
    if (!this.sel) this.sel = path;
    await this.loadFile(path);
  }

  clearRepo() {
    this.files = []; this.treeRows = []; this.collapsed = new Set(); this.sel = null;
    this.base = null; this.forced = false; this.note = null; this.against = null; this.lineStats = null; this.sendNote = null;
    this.closeFile();
  }

  setFiles(files) {
    this.files = files;
    this.tree = buildTree(files);
    this.treeRows = flattenTree(this.tree, this.collapsed);
    if (this.sel && !this.treeRows.some((r) => r.path === this.sel)) this.sel = null;
  }

  closeFile() {
    this.fileGen++;
    this.open = null; this.diff = null; this.diffError = null; this.draft = null;
    this.display = []; this.lines = []; this.starts = [];
  }

  // Loads one file's diff. When it is the open file and its text has not changed, nothing moves:
  // the list keeps its scroll position and the unfolded runs stay unfolded.
  // A file opened anew lands on its first change, or its last (land "last": ⇧F7 from the next file).
  async loadFile(path, land = "first") {
    const fgen = ++this.fileGen;
    const file = this.files.find((f) => f.path === path);
    if (!file) return;
    let text = null;
    let error = null;
    try { text = await fileDiff(this.root, this.against, file); } catch (e) { error = String(e?.message ?? e); }
    if (fgen !== this.fileGen) return;
    const same = path === this.open;
    if (error !== null) {
      this.open = path; this.diff = null; this.diffError = error;
      this.display = []; this.lines = []; this.starts = [];
      return;
    }
    if (same && this.diff && this.diff.text === text) return;
    const { binary, rows } = parseDiff(text);
    if (!same) {
      this.expanded = new Set(); this.flipped = new Set(); this.showLarge = false; this.hscroll = 0; this.change = 0;
      this.draft = null; // a draft belongs to the file it was opened on
    } else if (this.expanded !== "all") {
      this.expanded = new Set(); // fold ids are row indexes of the old text
    }
    this.open = path;
    this.diffError = null;
    this.diff = { text, binary, rows, colored: false, status: file.status };
    this.prepare();
    if (!same) this.land(land);
  }

  // Colours once per loaded text, then the display rows.
  prepare() {
    const d = this.diff;
    if (!d || d.binary || (d.rows.length > LARGE_DIFF && !this.showLarge)) {
      this.display = []; this.lines = []; this.starts = [];
      return;
    }
    if (!d.colored) {
      colorSides(d.rows, languageFor(this.open));
      d.colored = true;
      let max = 0;
      for (const r of d.rows) max = Math.max(max, r.old?.n ?? 0, r.new?.n ?? 0);
      this.maxLine = max;
    }
    this.relayout();
  }

  // Folds, then rendered doc comments inside the unchanged runs, then the unified order if chosen.
  // Change starts, row heights and the doc strip all come from that final list.
  relayout() {
    if (!this.diff?.colored) return;
    const folded = foldRows(this.diff.rows, this.expanded);
    this.docsOn = shared("review.docs") !== "off";
    this.docGutter = Boolean(languageFor(this.open)?.block);
    this.display = this.docGutter ? insertDocs(folded, (key) => this.docsOn !== this.flipped.has(key)) : folded;
    this.lines = this.unifiedLayout() ? unifiedLines(this.display) : this.display;
    this.lines = insertComments(this.lines, this.comments(), this.draft, this.open);
    this.starts = changeStarts(this.lines);
    this.longest = longestColumns(this.lines);
    this.strip = this.docGutter ? stripRows(this.lines) : null;
    this.unitIdx = unitLines(this.lines);
    this.sized = null;
    this.change = Math.min(this.change, Math.max(0, this.starts.length - 1));
  }

  // One column: the unified view, or a file with only one side.
  unifiedLayout() { return this.view === "unified" || Boolean(this.diff && oneSided(this.diff.rows)); }

  // item_sizes for the list, kept until the rows or the row height change.
  sizes(rh) {
    if (this.sized?.rh !== rh) this.sized = { rh, sizes: rowSizes(this.lines, rh) };
    return this.sized.sizes;
  }

  // ---- actions --------------------------------------------------------------------------------

  pick(path, cx, land = "first") {
    this.sel = path;
    cx.spawn(async (cx) => {
      await this.loadFile(path, land);
      cx.notify();
    });
  }

  clickTree(key, cx) {
    const path = key.slice(2);
    this.handle.focus();
    if (key.startsWith("d:")) {
      this.sel = path;
      this.toggleDir(path);
    } else this.pick(path, cx);
    cx.notify();
  }

  toggleDir(path) {
    if (this.collapsed.has(path)) this.collapsed.delete(path);
    else this.collapsed.add(path);
    this.treeRows = flattenTree(this.tree, this.collapsed);
  }

  treeKey(key, cx) {
    const r = treeMove(this.treeRows, this.sel, key, this.collapsed);
    if (r.collapse || r.expand) this.toggleDir(r.collapse ?? r.expand);
    this.sel = r.sel;
    const at = this.treeRows.findIndex((row) => row.path === this.sel);
    if (at >= 0) this.treeScroll.scroll_to_item(at);
    const row = this.treeRows[at];
    if (row?.kind === "file" && row.path !== this.open) this.pick(row.path, cx);
  }

  clickDiff(key) {
    if (!this.draft) this.handle.focus();
    if (key.startsWith("comment:")) { this.editComment(key.slice(8)); return; }
    if (!key.startsWith("fold:") || this.expanded === "all") return;
    this.expanded.add(Number(key.slice(5)));
    this.relayout();
  }

  // ---- comments -------------------------------------------------------------------------------

  comments() { return this.root ? commentsFor(shared("review.comments"), this.root) : []; }

  // A click on a line number: a text box under that line. `code` is the line's text.
  // ---- picking lines in the gutter (the strip over the line numbers: rows hold no handlers) ----

  // The line under row-height unit u, or -1.
  lineAt(u) { return u >= 0 && u < (this.unitIdx?.length ?? 0) ? this.unitIdx[u] : -1; }

  // The pointer over the gutter: which line gets the "+". True when it changed.
  hoverAt(side, u) {
    const i = this.lineAt(u);
    const ok = i >= 0 && sideNumber(this.lines[i], side === "unified" ? lineSide(this.lines[i]) : side) !== null;
    const next = ok ? { side, i } : null;
    if (next?.i === this.hover?.i && next?.side === this.hover?.side) return false;
    this.hover = next;
    return true;
  }

  // Press on a line number: starts a range there (side null: the line's own side, in unified).
  pressGutter(side, u) {
    const i = this.lineAt(u);
    if (i < 0) return;
    const range = selectRange(this.lines, i, i, side === "unified" ? null : side);
    if (!range) return;
    this.selecting = { side: range.side, from: i, to: i, range };
  }

  // Drag: the range grows to the line under the pointer. True when it changed.
  dragGutter(u) {
    const sel = this.selecting, i = this.lineAt(Math.max(0, u));
    if (!sel || i < 0 || i === sel.to) return false;
    sel.to = i;
    sel.range = selectRange(this.lines, sel.from, i, sel.side) ?? sel.range;
    return true;
  }

  releaseGutter() {
    const r = this.selecting?.range;
    this.selecting = null;
    if (r) this.startDraft(r.side, r.n, r.code, null, r.n2);
  }

  // What the gutter highlights: the range being dragged, else the open box's lines.
  pickedRange() { return this.selecting?.range ?? (this.draft && this.draft.path === this.open ? this.draft : null); }

  startDraft(side, n, code, editing = null, n2 = null) {
    if (!this.open || !this.root) return;
    this.draft = { path: editing?.path ?? this.open, side, n, n2: editing?.n2 ?? n2 ?? null, code: String(code ?? "").trim().slice(0, 120), editId: editing?.id ?? null };
    this.commentInput.set_value(editing?.text ?? "");
    this.relayout();
    this.commentInput.focus();
  }

  // The current change's first line: for a key or a script.
  commentChange() { this.commentLine(this.lines[this.starts[this.change]]); }

  // A diff line's new side, else its old (a unified line: its own side).
  commentLine(line) {
    const row = line?.row ?? line;
    if (!row || !["same", "changed", "added", "removed"].includes(row.kind)) return;
    const side = line.row && line.side === "old" ? "old" : row.new ? "new" : "old";
    if (row[side]) this.startDraft(side, row[side].n, row[side].text);
  }

  editComment(id) {
    const c = this.comments().find((k) => k.id === id);
    if (c) this.startDraft(c.side, c.n, c.code, c);
  }

  saveDraft() {
    const d = this.draft, text = this.commentInput.value().trim();
    this.draft = null;
    if (d && this.root) {
      let map = shared("review.comments");
      if (d.editId) map = withoutComment(map, this.root, d.editId); // edited in place; emptied: deleted
      if (text) map = withComment(map, this.root, { id: d.editId ?? `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, path: d.path, side: d.side, n: d.n, ...(d.n2 ? { n2: d.n2 } : {}), text, code: d.code });
      if (text || d.editId) setShared("review.comments", map);
    }
    this.relayout();
    this.handle.focus();
  }

  cancelDraft() {
    this.draft = null;
    this.relayout();
    this.handle.focus();
  }

  // Pastes every comment of this worktree into its agent's terminal as one message (hc send
  // presses Enter), then clears them. Refuses while the agent is blocked on a question.
  sendComments(cx) {
    const root = this.root, list = this.comments();
    if (!root || !list.length || this.sending) return;
    const folder = new Map(terminals().map((t) => [t.address, t.labels?.["agent.folder"]]));
    const ps = panes().map((p) => ({ ...p, cwd: folder.get(p.terminal) || p.cwd }));
    const agent = agentFor(ps, agents(), this.space, root, this.target);
    if (!agent) { this.sendNote = "No agent has its terminal in this worktree"; return; }
    // hc send presses Enter: on a permission prompt that could answer it. Not while blocked.
    if (agent.status === "blocked") { this.sendNote = "The agent waits for your answer: answer it, then send again"; return; }
    const address = agent.address;
    this.sending = true;
    this.sendNote = `Sending to ${address}…`;
    cx.spawn(async (cx) => {
      let r;
      try {
        // A send that hangs must not keep the button busy: give up after 15 s.
        const late = cx.sleep(15000).then(() => ({ code: 1, stdout: "", stderr: "no answer from hc in 15 s" }));
        r = await Promise.race([hc(["send", address, commentsMessage(this.branch, list)]), late]);
      } catch (e) { r = { code: 1, stdout: "", stderr: String(e?.message ?? e) }; }
      this.sending = false;
      if (r.code === 0) {
        const sent = new Set(list.map((c) => c.id));
        const left = commentsFor(shared("review.comments"), root).filter((c) => !sent.has(c.id));
        let map = clearComments(shared("review.comments"), root);
        for (const c of left) map = withComment(map, root, c); // written while sending: kept
        setShared("review.comments", map);
        this.sendNote = `${list.length} comment${list.length === 1 ? "" : "s"} sent to ${address}`;
        if (root === this.root) this.relayout();
        this.goToAgent(agent);
      } else {
        this.sendNote = `Cannot send to ${address}: ${(r.stderr || r.stdout || `code ${r.code}`).trim().slice(0, 160)}`;
      }
      cx.notify();
    });
  }

  // After a send: the agent's tab and terminal, so its answer is in front of you.
  goToAgent(agent) {
    const pane = panes().find((p) => p.pane === agent.pane);
    if (!pane) return;
    if (agent.space && agent.space !== this.space) run("space.select", { id: agent.space });
    run("tab.select", { id: pane.tab });
    run("pane.focus", { pane: pane.pane });
  }

  expandAll() {
    this.expanded = "all";
    this.relayout();
  }

  showAnyway() {
    this.showLarge = true;
    this.prepare();
  }

  setMode(mode, cx) {
    if (this.forced && mode === "branch") return;
    if (mode === this.mode) return;
    this.mode = mode;
    setShared("review.mode", mode);
    this.reload(cx);
  }

  setView(view) {
    if (view === this.view) return;
    this.view = view;
    setShared("review.view", view);
    this.relayout();
  }

  // ---- navigation -----------------------------------------------------------------------------

  // F7 / ⇧F7 and the header ↑/↓: the next or previous change, crossing files at the ends.
  jump(dir, cx) {
    const to = jumpTarget(this.starts.length, this.change, dir, this.allFiles(), this.open);
    if (!to) return;
    if (to.file) this.openFile(to.file, to.edge, cx);
    else { this.change = to.change; this.reveal(this.starts[to.change]); }
  }

  // ⌥⇧↓ / ⌥⇧↑: the next or previous file; none past either end.
  stepFile(dir, cx) {
    const path = nextFile(this.allFiles(), this.open, dir);
    if (path && path !== this.open) this.openFile(path, "first", cx);
  }

  // Every file in tree order, folded folders included.
  allFiles() { return this.tree ? flattenTree(this.tree, new Set()) : []; }

  // Opens a file from navigation: its folders unfold, and the tree selects and shows it.
  openFile(path, land, cx) {
    let unfolded = false;
    for (const dir of [...this.collapsed]) if (path.startsWith(`${dir}/`)) { this.collapsed.delete(dir); unfolded = true; }
    if (unfolded) this.treeRows = flattenTree(this.tree, this.collapsed);
    const at = this.treeRows.findIndex((r) => r.path === path);
    if (at >= 0) this.treeScroll.scroll_to_item(at);
    this.pick(path, cx, land);
  }

  land(edge) {
    this.change = edge === "last" ? Math.max(0, this.starts.length - 1) : 0;
    if (this.starts.length) this.reveal(this.starts[this.change]);
    else this.diffScroll.scroll_to_item(0);
  }

  // Scrolls so row `index` sits a third from the top: the list scrolls only to an item, so centre
  // the row below it that puts it there.
  reveal(index) {
    const view = this.diffScroll.viewport_size?.()?.height ?? 0;
    const rh = rowHeight(settings().font_size || 13);
    this.diffScroll.scroll_to_item(anchorRow(this.sizes(rh), this.lines.length, index, view), "center");
  }

  // ---- horizontal scroll and doc comments -----------------------------------------------------

  // Both sides' text moves by one offset; the range comes from the last drawn layout.
  scrollBy(dx) {
    const m = this.metrics;
    if (!m) return false;
    const next = clampScroll(this.hscroll + dx, m.longestPx, m.columnPx);
    if (next === this.hscroll) return false;
    this.hscroll = next;
    return true;
  }

  // A wheel or trackpad move over the diff: a sideways one moves the text, a vertical one is the
  // list's (with x noise ignored). Shift turns a plain wheel sideways.
  wheel(e, cx) {
    // The comment box and the gutter's "+" are placed from the scroll offset: follow it.
    if (this.draft || this.hover) cx.spawn(async (cx) => { await cx.sleep(16); cx.notify(); });
    const dx = e.delta?.x ?? 0, dy = e.delta?.y ?? 0;
    if (wheelAxis(dx, dy, Boolean(e.modifiers?.shift)) !== "x") return;
    const move = dx || dy;
    if (move && this.scrollBy(-move / (settings().zoom || 1))) cx.notify();
  }

  // One comment between rendered and source (the gutter icon).
  toggleDoc(key) {
    if (this.flipped.has(key)) this.flipped.delete(key);
    else this.flipped.add(key);
    this.relayout();
  }

  // Every comment's default, kept in review.docs.
  toggleDocs() {
    setShared("review.docs", this.docsOn ? "off" : "on");
    this.flipped = new Set();
    this.relayout();
  }

  openMenu(cx) {
    if (!this.root) return;
    const menu = { all: null, query: "", commit: null };
    this.menu = menu;
    this.filter.set_value("");
    this.filter.focus();
    const root = this.root;
    cx.spawn(async (cx) => {
      const all = await branches(root);
      if (this.menu === menu) { menu.all = all; cx.notify(); }
    });
  }

  closeMenu() {
    this.menu = null;
    this.filter.blur();
    this.handle.focus();
  }

  // The commit the filter names, if any: looked up as you type, kept only while the text is the same.
  lookCommit(cx) {
    const menu = this.menu, root = this.root, query = menu?.query ?? "";
    if (!menu || !root) return;
    menu.commit = null;
    if (!query.trim()) return;
    cx.spawn(async (cx) => {
      const found = await findCommit(root, query);
      if (this.menu === menu && menu.query === query) { menu.commit = found; cx.notify(); }
    });
  }

  menuItems() {
    return this.menu ? filterBranches(this.menu.all ?? [], this.menu.query ?? "") : [];
  }

  pickBase(ref, cx) {
    if (!this.root) return;
    const key = baseKey(this.root, this.branch);
    // ref null: "Automatic", the saved choice goes and the stack/default base applies again.
    setShared("review.base", withBase(shared("review.base"), key, ref));
    if (ref && this.forced && this.mode !== "branch") { this.mode = "branch"; setShared("review.mode", "branch"); }
    this.closeMenu();
    this.reload(cx);
    cx.notify();
  }

  startDrag(e) {
    this.drag = { x: e.position.x, width: this.treeWidth };
  }

  moveDrag(e, cx) {
    if (!this.drag) return;
    if (e.pressed_button !== "left") { this.endDrag(); cx.notify(); return; }
    const zoom = settings().zoom || 1;
    const width = clampWidth(this.drag.width + (e.position.x - this.drag.x) / zoom);
    if (width !== this.treeWidth) { this.treeWidth = width; cx.notify(); }
  }

  endDrag() {
    if (!this.drag) return;
    this.drag = null;
    setShared("review.tree_width", this.treeWidth);
  }

  onKey(e, cx) {
    if (this.menu) {
      if (e.key === "escape") { this.closeMenu(); cx.stop_propagation(); cx.notify(); }
      return;
    }
    if (this.draft) {
      if (e.key === "escape") { this.cancelDraft(); cx.stop_propagation(); cx.notify(); }
      return;
    }
    const m = e.modifiers ?? {};
    if (m.control || m.platform) return;
    if (e.key === "f7" && !m.alt) this.jump(m.shift ? -1 : 1, cx);
    else if ((e.key === "down" || e.key === "up") && m.alt && m.shift) this.stepFile(e.key === "down" ? 1 : -1, cx);
    else if (m.alt || m.shift) return;
    else if (e.key === "up" || e.key === "down" || e.key === "left" || e.key === "right") this.treeKey(e.key, cx);
    else if (e.key === "enter") {
      const row = this.treeRows.find((r) => r.path === this.sel);
      if (row?.kind === "dir") this.toggleDir(row.path);
      else if (row) this.pick(row.path, cx);
    } else return;
    cx.stop_propagation();
    cx.notify();
  }

  render(cx) {
    this.trackShown(cx);
    const t = theme();
    const size = settings().font_size || 13;
    return v_flex().id("review").size_full().min_h(0).relative().overflow_hidden()
      .bg(t.background).text_color(t.foreground).text_size(13)
      .track_focus(this.handle)
      .on_key_down((e, cx) => this.onKey(e, cx))
      .on_mouse_down("left", (_e, cx) => { if (!this.menu && !this.draft && !this.handle.is_focused()) { this.handle.focus(); cx.notify(); } })
      .on_window_mouse_move((e, cx) => this.moveDrag(e, cx))
      .on_window_mouse_up("left", (_e, cx) => { if (this.drag) { this.endDrag(); cx.notify(); } })
      .child(header(this, t))
      .child(h_flex().flex_1().min_h(0)
        .child(treePane(this, t))
        .child(div().id("review-edge").w(5).h_full().flex_none().cursor_col_resize()
          .border_l(1).border_color(this.drag ? t.accent : t.border).hover((s) => s.border_color(t.accent))
          .on_mouse_down("left", (e, cx) => { this.startDrag(e); cx.stop_propagation(); cx.notify(); }))
        .child(diffPane(this, t, size)))
      .when(Boolean(this.menu), (el) => el.child(baseMenu(this, t)));
  }
}
