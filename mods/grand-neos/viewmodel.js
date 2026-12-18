// Pure helpers for the Review view: syntax colours per diff side, word-diff painting, unified
// order, tree keyboard moves, change navigation, the shared horizontal scroll, rendered javadoc
// rows, and the small rules main.js would otherwise inline. No host calls.
import { tokenize } from "./highlight.js";
import { nextFile } from "./tree.js";
import { renderDocs } from "./javadoc.js";

export const TREE_WIDTH = 260;
export const TREE_MIN = 160;
export const TREE_MAX = 480;
export const MAX_COLS = 1000; // a cell clips long lines anyway; past this nothing would show

// Tokenizes each side once, over the full rows (hidden runs included), with separate open-comment
// state for old and new: removed and added lines interleave. Sets row.oldSpans / row.newSpans.
export function colorSides(rows, lang) {
  let oldState = null;
  let newState = null;
  for (const row of rows) {
    if (row.old) {
      if (lang) {
        const r = tokenize(row.old.text, lang, oldState);
        row.oldSpans = r.spans;
        oldState = r.state;
      } else row.oldSpans = [{ kind: "plain", text: row.old.text }];
    }
    if (row.new) {
      if (lang) {
        const r = tokenize(row.new.text, lang, newState);
        row.newSpans = r.spans;
        newState = r.state;
      } else row.newSpans = [{ kind: "plain", text: row.new.text }];
    }
  }
  return rows;
}

// Spans -> segments {kind, text, hl}: split at the word-diff ranges (offsets into the raw text),
// then tabs expanded to 4-column stops from the running column, capped at `max` columns.
export function paintLine(spans, ranges = [], max = MAX_COLS) {
  const cuts = [];
  let at = 0;
  for (const span of spans) {
    const end = at + span.text.length;
    let i = at;
    while (i < end) {
      const inside = ranges.find(([s, e]) => s <= i && i < e);
      const next = inside ? Math.min(end, inside[1])
        : Math.min(end, ...ranges.map(([s]) => s).filter((s) => s > i));
      cuts.push({ kind: span.kind, text: span.text.slice(i - at, next - at), hl: Boolean(inside) });
      i = next;
    }
    at = end;
  }
  const out = [];
  let col = 0;
  for (const cut of cuts) {
    if (col >= max) break;
    let text = "";
    for (const ch of cut.text) {
      if (ch === "\t") {
        const pad = 4 - (col % 4);
        text += " ".repeat(pad);
        col += pad;
      } else {
        text += ch;
        col++;
      }
    }
    if (col > max) text = text.slice(0, text.length - (col - max)) + "…";
    if (text) out.push({ kind: cut.kind, text, hl: cut.hl });
  }
  return out;
}

const CHANGE = new Set(["changed", "added", "removed"]);

// The display rows as one column: a change block's old sides first, then its new sides (as git
// shows it). Lines are {kind, side: "old" | "new" | "both", row}; folds stay {kind: "fold", row}.
/** True when every row has only an old side or only a new side: an added or a deleted file. */
export const oneSided = (rows) => rows.length > 0 && (rows.every((r) => !r.old) || rows.every((r) => !r.new));

export function unifiedLines(display) {
  const out = [];
  let i = 0;
  while (i < display.length) {
    const row = display[i];
    if (!CHANGE.has(row.kind)) {
      out.push({ kind: row.kind, side: row.kind === "fold" ? null : "both", row });
      i++;
      continue;
    }
    const block = [];
    while (i < display.length && CHANGE.has(display[i].kind)) block.push(display[i++]);
    for (const r of block) if (r.old) out.push({ kind: r.kind, side: "old", row: r });
    for (const r of block) if (r.new) out.push({ kind: r.kind, side: "new", row: r });
  }
  return out;
}

// The saved base is per repo and branch.
export const baseKey = (root, branch) => `${root}|${branch ?? "HEAD"}`;

export function clampWidth(w) {
  if (typeof w !== "number" || !Number.isFinite(w)) return TREE_WIDTH;
  return Math.min(TREE_MAX, Math.max(TREE_MIN, Math.round(w)));
}

// Nested repos and submodules come back from ls-files --others as "dir/": no diff to show.
export const reviewFiles = (files) => files.filter((f) => !f.path.endsWith("/"));

// One arrow key over the flattened tree. Returns the new selection, and a folder to fold or unfold.
export function treeMove(rows, sel, key, collapsed) {
  if (!rows.length) return { sel: null };
  const i = rows.findIndex((r) => r.path === sel);
  if (i < 0) return { sel: rows[0].path };
  const row = rows[i];
  if (key === "up") return { sel: rows[Math.max(0, i - 1)].path };
  if (key === "down") return { sel: rows[Math.min(rows.length - 1, i + 1)].path };
  if (key === "left") {
    if (row.kind === "dir" && !collapsed.has(row.path)) return { sel: row.path, collapse: row.path };
    for (let j = i - 1; j >= 0; j--) if (rows[j].depth < row.depth) return { sel: rows[j].path };
    return { sel: row.path };
  }
  if (key === "right" && row.kind === "dir") {
    if (collapsed.has(row.path)) return { sel: row.path, expand: row.path };
    const child = rows[i + 1];
    if (child && child.depth > row.depth) return { sel: child.path };
  }
  return { sel: row.path };
}

export const firstFile = (rows) => rows.find((r) => r.kind === "file")?.path ?? null;

// Shown: the space is the shown one and the tab holding the Review pane is its selected tab.
export function reviewShown(spaces, panes, spaceId) {
  const space = spaces.find((s) => s.id === spaceId);
  if (!space?.active) return false;
  const tabs = new Set((space.tabs ?? []).filter((t) => t.active).map((t) => t.id));
  return panes.some((p) => p.mod === "grand-neos" && tabs.has(p.tab));
}

// review.base with `key` set to `ref`, or without it when ref is null.
export function withBase(saved, key, ref) {
  const { [key]: _old, ...rest } = saved && typeof saved === "object" ? saved : {};
  return ref ? { ...rest, [key]: ref } : rest;
}

export function filterBranches(list, query, limit = 200) {
  const q = query.trim().toLowerCase();
  const out = [];
  for (const name of list) {
    if (q && !name.toLowerCase().includes(q)) continue;
    out.push(name);
    if (out.length >= limit) break;
  }
  return out;
}

// Stacked branches share a long prefix: keep the start and the end, cut the middle.
export function middleTruncate(s, head = 16, tail = 20) {
  return s.length <= head + tail + 1 ? s : `${s.slice(0, head)}…${s.slice(s.length - tail)}`;
}

// ---- change navigation ----------------------------------------------------------------------------

// F7 (dir 1) / ⇧F7 (dir -1) from change `at` of `count`: {change} inside the file, else the next
// or previous file ({file, edge: "first" | "last"}), else null (stay put). `rows`: every file row.
export function jumpTarget(count, at, dir, rows, path) {
  const to = at + dir;
  if (count > 0 && to >= 0 && to < count) return { change: to };
  const file = nextFile(rows, path, dir);
  return file && file !== path ? { file, edge: dir > 0 ? "first" : "last" } : null;
}

export const changeLabel = (change, total) => `change ${total ? change + 1 : 0}/${total}`;

// The list only scrolls to an item ("top" or "center"). To put row `target` a third from the top
// of a `view`-px viewport, centre the row whose centre is nearest view/6 below the target's top.
// `sizes`: one height, or one per row (v_virtual_list's item_sizes).
export function anchorRow(sizes, count, target, view) {
  if (!view || count <= 0) return target;
  const size = (i) => (typeof sizes === "number" ? sizes : sizes[i]);
  const want = view / 6;
  let best = target, bestGap = Infinity, top = 0;
  for (let i = target; i < count; i++) {
    const mid = top + size(i) / 2;
    if (Math.abs(mid - want) < bestGap) { best = i; bestGap = Math.abs(mid - want); }
    if (mid >= want) break;
    top += size(i);
  }
  return best;
}

// ---- shared horizontal scroll ---------------------------------------------------------------------

// Which way a wheel or trackpad event scrolls: sideways only when the gesture is mostly sideways
// (vertical trackpad scrolls carry small x noise) or shift is held; otherwise the list's vertical scroll.
export const wheelAxis = (dx, dy, shift) => (shift || Math.abs(dx) > Math.abs(dy) ? "x" : "y");

export const clampScroll = (value, longestPx, columnPx) => Math.max(0, Math.min(value, longestPx - columnPx));

// A line's drawn width in columns: tabs to 4-column stops, capped as paintLine caps it (+1 for "…").
export function lineColumns(text) {
  let col = 0;
  for (const ch of text) {
    col += ch === "\t" ? 4 - (col % 4) : 1;
    if (col > MAX_COLS) return MAX_COLS + 1;
  }
  return col;
}

// The widest source line among the list's rows (both sides). Folds and rendered docs do not scroll.
export function longestColumns(lines) {
  let max = 0;
  const seen = new Set();
  for (const line of lines) {
    const row = line.row ?? line;
    if (row.kind === "fold" || row.kind === "doc" || seen.has(row)) continue;
    seen.add(row);
    if (row.old) max = Math.max(max, lineColumns(row.old.text));
    if (row.new) max = Math.max(max, lineColumns(row.new.text));
  }
  return max;
}

// ---- rendered javadoc -----------------------------------------------------------------------------

// Renders the doc comments inside each run of same rows (both sides identical, so the columns stay
// aligned). A rendered comment becomes one row {kind: "doc", docKey, docHead, lines, old, new}; a
// comment cut by a change or a fold is not inside one run, so it stays source. A source comment's
// rows come back as copies tagged with docKey/docHead (the gutter toggle); other rows are the same objects.
export function insertDocs(display, rendered = () => true) {
  const out = [];
  let i = 0;
  while (i < display.length) {
    if (display[i].kind !== "same") { out.push(display[i++]); continue; }
    const s = i;
    while (i < display.length && display[i].kind === "same") i++;
    const run = display.slice(s, i);
    const docs = renderDocs(run.map((row) => ({ kind: "same", text: row.new.text, number: row.new.n, row })), rendered);
    for (let k = 0; k < docs.length; k++) {
      const d = docs[k];
      if (!d.doc) { out.push(d.docKey ? { ...d.row, docKey: d.docKey, docHead: d.docHead } : d.row); continue; }
      const first = run[d.number - run[0].new.n];
      const lines = [];
      while (k < docs.length && docs[k].doc && docs[k].docKey === d.docKey) lines.push(docs[k++].spans);
      k--;
      out.push({ kind: "doc", doc: true, docKey: d.docKey, docHead: true, indent: d.indent, lines, old: { n: first.old.n }, new: { n: first.new.n } });
    }
  }
  return out;
}

// Row heights in rows: a rendered doc comment its lines, a review comment card 2, the box 3.
const units = (line) => {
  const r = line.row ?? line;
  return r.kind === "doc" ? r.lines.length : r.kind === "comment" ? 2 : r.kind === "draft" ? 3 : 1;
};

// The line index under each row height, so y / rh finds the line; and each line's first row.
export function unitLines(lines) {
  const out = [];
  lines.forEach((line, i) => { for (let u = units(line); u > 0; u--) out.push(i); });
  return out;
}

// v_virtual_list's item_sizes: one number while every row is one line high.
export function rowSizes(lines, rh) {
  return lines.some((l) => units(l) !== 1) ? lines.map((l) => units(l) * rh) : rh;
}

// One entry per rh of height, so docClickStrip's y / rh lookup lands on the right row.
export function stripRows(lines) {
  const out = [];
  for (const line of lines) for (let u = units(line); u > 0; u--) out.push(line.row ?? line);
  return out;
}
