// The diff: one virtual list, side by side ([old n | old text | new n | new text]) or unified
// ([old n | new n | text]), with tints per row kind, word-diff tints and syntax colours. Text cells
// share one horizontal offset (v.hscroll); line numbers stay. Rendered doc comments are one row
// as tall as their lines, drawn on both sides.
import { div, svg } from "gpui-kit";
import { h_flex, v_flex, Scrollbar, v_virtual_list, Input } from "gpui-base";
import { settings } from "herdr";
import { colors } from "./highlight.js";
import { paintLine, clampScroll } from "./viewmodel.js";
import { LARGE_DIFF } from "./diffmodel.js";
import { docContent, docIcon, docClickStrip, DOC_ICON } from "./javadoc.js";
import { inRange } from "./comments.js";
import { SHAPE, nested } from "./neos.js";

export const rowHeight = (size) => Math.ceil(size * 1.5);
const charWidth = (size) => size * 0.6; // until the probe reports the font's real advance

// Stable per row: line numbers are unique per side; a unified changed pair splits into two lines.
export function lineKey(line) {
  const row = line.row ?? line;
  if (row.kind === "comment") return `comment:${row.comment.id}`;
  if (row.kind === "draft") return "draft";
  if (row.kind === "fold") return `fold:${row.id}`;
  if (row.kind === "doc") return `doc:${row.docKey}`;
  return `${row.old?.n ?? ""}:${row.new?.n ?? ""}${line.side && line.side !== "both" ? `:${line.side}` : ""}`;
}

const tint = (t, kind) => kind === "changed" ? t.ansi4 + "22" : kind === "added" ? t.ansi2 + "22" : kind === "removed" ? t.ansi1 + "22" : null;

function text(spans, ranges, palette, t, hl) {
  return paintLine(spans ?? [], ranges ?? []).map((s) => div().flex_none().whitespace_nowrap()
    .text_color(palette[s.kind] ?? t.foreground)
    .when(s.kind === "docprose", (e) => e.italic())
    .when(s.hl, (e) => e.bg(hl))
    .child(s.text));
}

// A line number. `picked`: inside the range being commented on (accent).
function gutter(c, n, bg, picked = false) {
  return div().w(c.gw).flex_none().h_full().pr(6).flex().items_center().justify_end()
    .text_color(picked ? c.t.foreground : c.t.dim)
    .when(Boolean(bg) || picked, (e) => e.bg(picked ? c.t.accent + "66" : bg)).child(n === undefined || n === null ? "" : String(n));
}

const picked = (c, line, side) => Boolean(c.range) && c.range.side === side && inRange(line, c.range);

// The text, moved left by the shared offset inside a clipping cell.
function cell(c, spans, ranges, bg, hl = c.word) {
  return h_flex().flex_1().min_w(0).h_full().pl(8).items_center().overflow_hidden()
    .when(Boolean(bg), (e) => e.bg(bg))
    .child(h_flex().flex_none().h_full().items_center().when(c.hs > 0, (e) => e.relative().left(-c.hs))
      .children(text(spans, ranges, c.palette, c.t, hl)));
}

// The doc toggle's column (beside the old side, or after both numbers in unified); the new half
// gets an empty one of the same width, so both halves stay equal.
function iconCell(c, row, bg = null) {
  if (!c.icon) return [];
  return [(row?.docHead ? docIcon(row, c.t, "mods/grand-neos") : div().w(DOC_ICON).flex_none().h_full()).when(Boolean(bg), (e) => e.bg(bg))];
}

// A rendered comment: its lines, one row height each, moved by the shared offset like the code.
function docCell(c, row) {
  return v_flex().flex_1().min_w(0).h_full().pl(8).overflow_hidden()
    .child(v_flex().w_full().flex_none().when(c.hs > 0, (e) => e.relative().left(-c.hs))
      .children(row.lines.map((spans) => h_flex().w_full().h(c.rh).flex_none()
        .child(docContent({ indent: row.indent, spans }, c.t, c.palette, c.size, c.cw, c.mono)))));
}

function docRow(c, row, unified) {
  const h = row.lines.length * c.rh;
  const num = (n) => div().w(c.gw).flex_none().h(c.rh).pr(6).flex().items_center().justify_end().text_color(c.t.dim).child(String(n));
  // Numbers and the toggle sit on the first line, beside the comment's start.
  const top = (el) => v_flex().flex_none().h_full().child(div().h(c.rh).flex_none().flex().child(el));
  const icon = iconCell(c, row).map(top);
  if (unified) {
    return h_flex().w_full().h(h).flex_none()
      .child(top(num(row.old.n))).child(top(num(row.new.n))).children(icon).child(docCell(c, row));
  }
  return h_flex().w_full().h(h).flex_none()
    .child(top(num(row.old.n))).children(icon).child(docCell(c, row))
    .child(div().w(1).flex_none().h_full().bg(c.t.border))
    .child(top(num(row.new.n))).children(iconCell(c, null)).child(docCell(c, row));
}

// A saved comment: a card under the last line of its range, from the text column on. Rows in a
// virtual list hold no handlers: a click on it reaches clickDiff, which opens it for editing.
function commentRow(c, comment, unified) {
  const t = c.t;
  const lines = comment.n2 ? `lines ${comment.n}–${comment.n2}` : `line ${comment.n}`;
  return h_flex().w_full().h(2 * c.rh).flex_none().items_center().font_family(".SystemUIFont").text_size(c.size - 1)
    .child(div().w(unified ? 2 * c.gw : c.gw).flex_none())
    .child(h_flex().flex_1().min_w(0).h(2 * c.rh - 10).mx(8).px(10).gap(8).items_center().rounded(SHAPE.md)
      .border_1().border_color(t.accent + "88").bg(t.accent + "18")
      .child(svg("mods/workspace-chrome/square-pen.svg").size(12).flex_none().text_color(t.accent))
      .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).child(comment.text))
      .child(div().flex_none().text_size(c.size - 3).text_color(t.dim)
        .child(`${lines}${comment.side === "old" ? " · old version" : ""} · click to edit`)));
}

// Room for the comment box; the box itself is drawn over it, outside the list (draftBox).
function draftRow(c, unified) {
  return div().w_full().h(3 * c.rh).flex_none();
}

function foldRow(c, row) {
  return h_flex().w_full().h(c.rh).flex_none().items_center().justify_center().bg(c.t.raised).text_color(c.t.dim)
    .text_size(c.size - 1).child(`··· ${row.count} unchanged lines`);
}

function splitRow(c, row) {
  if (row.kind === "comment") return commentRow(c, row.comment, false);
  if (row.kind === "draft") return draftRow(c, false);
  if (row.kind === "fold") return foldRow(c, row);
  if (row.kind === "doc") return docRow(c, row, false);
  const t = c.t, bg = tint(t, row.kind);
  const filler = c.gw + (c.icon ? DOC_ICON : 0);
  const side = (part, spans, ranges, left) => part
    ? [gutter(c, part.n, bg, picked(c, row, left ? "old" : "new")), ...iconCell(c, left ? row : null, bg), cell(c, spans, ranges, bg)]
    : [div().w(filler).flex_none().h_full().bg(t.chrome), div().flex_1().min_w(0).h_full().pl(8).bg(t.chrome)]; // pl as the cell's, so both halves get equal width
  return h_flex().w_full().h(c.rh).flex_none()
    .children(side(row.old, row.oldSpans, row.words?.old, true))
    .child(div().w(1).flex_none().h_full().bg(t.border))
    .children(side(row.new, row.newSpans, row.words?.new, false));
}

function unifiedRow(c, line) {
  if (line.kind === "comment") return commentRow(c, line.comment, true);
  if (line.kind === "draft") return draftRow(c, true);
  const row = line.row;
  if (row.kind === "fold") return foldRow(c, row);
  if (row.kind === "doc") return docRow(c, row, true);
  // Unified, a changed pair is two lines one under the other: the old one reads as removed (red)
  // and the new one as added (green), with the changed words stronger in the same colour.
  // Blue (changed) stays for side by side, where the halves already tell old from new.
  const kind = row.kind === "changed" && line.side === "old" ? "removed" : row.kind === "changed" && line.side === "new" ? "added" : row.kind;
  const bg = tint(c.t, kind);
  const hl = line.side === "old" ? c.t.ansi1 + "66" : line.side === "new" ? c.t.ansi2 + "66" : c.word;
  const old = line.side !== "new", fresh = line.side !== "old";
  const spans = line.side === "old" ? row.oldSpans : row.newSpans;
  const ranges = line.side === "old" ? row.words?.old : line.side === "new" ? row.words?.new : null;
  return h_flex().w_full().h(c.rh).flex_none()
    .child(gutter(c, old ? row.old?.n : null, bg, old && picked(c, line, "old")))
    .child(gutter(c, fresh ? row.new?.n : null, bg, fresh && picked(c, line, "new")))
    .children(iconCell(c, row, bg))
    .child(cell(c, spans, ranges, bg, hl));
}

function message(t, lines, action = null) {
  return v_flex().size_full().items_center().justify_center().gap(8).text_color(t.dim).font_family(".SystemUIFont").text_size(13)
    .children(lines.map((l) => div().child(l)))
    .when(Boolean(action), (e) => e.child(action));
}

function body(v, t, size) {
  if (!v.root) return message(t, [v.loading ? "Loading…" : v.error ?? ""]);
  if (v.diffError) return message(t, [v.diffError]);
  if (!v.open || !v.diff) return message(t, [v.loading ? "Loading…" : v.error ? "" : v.files.length ? "" : "No changes"]);
  const d = v.diff;
  if (d.binary) return message(t, ["Binary file changed"]);
  if (d.rows.length > LARGE_DIFF && !v.showLarge) {
    return message(t, [`Large diff (${d.rows.length} lines)`], div().id("review-show-anyway").px(10).py(4).rounded_full()
      .border_1().border_color(t.border).text_color(t.foreground).cursor_pointer().hover((s) => s.bg(t.hover))
      .on_click((_e, cx) => { v.showAnyway(); cx.notify(); }).child("Show anyway"));
  }
  if (!d.rows.length) return message(t, [d.status === "A" ? "Empty file" : "No text changes"]);
  const cw = v.cw?.size === size ? v.cw.width : charWidth(size);
  const unified = v.view === "unified";
  const c = {
    t, size, cw, rh: rowHeight(size), palette: colors(t), word: t.ansi4 + "55",
    gw: Math.ceil(Math.max(3, String(v.maxLine).length) * cw) + 14,
    icon: v.docGutter, mono: settings().font_family ?? "JetBrains Mono", range: v.pickedRange(),
  };
  // The text column's width (each half's, side by side) against the widest line: the offset's range.
  const fixed = (unified ? 2 * c.gw : c.gw) + (c.icon ? DOC_ICON : 0) + 8;
  const columnPx = (unified ? v.paneW : (v.paneW - 1) / 2) - fixed;
  v.metrics = { longestPx: (v.longest + 2) * cw, columnPx }; // two columns of room past the end
  c.hs = v.hscroll = clampScroll(v.hscroll, v.metrics.longestPx, columnPx);
  const lines = v.lines;
  const draw = unified ? (line) => unifiedRow(c, line) : (row) => splitRow(c, row);
  const zoom = settings().zoom || 1;
  // The list's own container takes the wheel: rows keep their clicks and the list its vertical scroll.
  const list = div().id("review-diff-list").size_full().relative().on_scroll_wheel((e, cx) => v.wheel(e, cx))
    .child(v_virtual_list("review-diff", lines.length, v.sizes(c.rh), (i) => lineKey(lines[i]),
      (range) => lines.slice(range.start, range.end).map(draw))
      .track_scroll(v.diffScroll).on_item_click((key, cx) => { v.clickDiff(key); cx.notify(); }).size_full())
    // Event y is window px and the list's offset script px: both scaled to window px.
    .when(Boolean(v.strip), (e) => e.child(docClickStrip("review", v.strip, {
      rh: c.rh * zoom, x: unified ? 2 * c.gw : c.gw, offset: () => (v.diffScroll.offset?.()?.y ?? 0) * zoom,
      onToggle: (key, cx) => { v.toggleDoc(key); cx.notify(); },
    })))
    .child(Scrollbar.vertical("review-diff").absolute().inset_0());
  // Strips over the line numbers pick lines to comment on: one per side, or both unified columns.
  const half = (v.paneW - 1) / 2;
  const strips = unified ? [["unified", 0, 2 * c.gw]] : [["old", 0, c.gw], ["new", half + 1, c.gw]];
  for (const [side, x, w] of strips) list.child(gutterStrip(v, c, side, x, w, zoom));
  const box = draftBox(v, c, unified);
  return box ? list.child(box) : list;
}

// The top of line i in the list's viewport, script px.
const lineTop = (v, c, i) => v.unitIdx.indexOf(i) * c.rh - (v.diffScroll.offset?.()?.y ?? 0);

// Over one gutter: a "+" on the hovered line, press to start, drag for more lines, release to
// write. Window moves keep the drag going outside the strip.
function gutterStrip(v, c, side, x, w, zoom) {
  const unit = (e) => Math.floor(((e.local_position?.y ?? 0) / zoom + (v.diffScroll.offset?.()?.y ?? 0)) / c.rh);
  const hover = v.hover?.side === side && !v.selecting && !v.draft ? v.hover.i : -1;
  return div().id(`review-gutter-${side}`).absolute().top(0).bottom(0).left(x).w(w).cursor_pointer()
    .on_mouse_move((e, cx) => { if (!v.selecting && v.hoverAt(side, unit(e))) cx.notify(); })
    .on_hover((over, cx) => { if (!over && v.hover?.side === side) { v.hover = null; cx.notify(); } })
    .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); v.pressGutter(side, unit(e)); cx.notify(); })
    .on_window_mouse_move((e, cx) => {
      if (!v.selecting || v.selecting.strip !== undefined && v.selecting.strip !== side) return;
      if (e.pressed_button !== "left") { v.releaseGutter(); cx.notify(); return; }
      if (v.dragGutter(unit(e))) cx.notify();
    })
    .on_window_mouse_up("left", (_e, cx) => { if (v.selecting) { v.releaseGutter(); cx.notify(); } })
    .when(hover >= 0, (e) => e.child(div().absolute().top(lineTop(v, c, hover) + (c.rh - 16) / 2).left(2).size(16)
      .rounded(SHAPE.xs).bg(c.t.accent).text_color(c.t.accent_foreground).flex().items_center().justify_center()
      .text_size(13).font_family(".SystemUIFont").child("+")));
}

// The comment box, over its row (draftRow): which lines, the text box, the keys.
function draftBox(v, c, unified) {
  const d = v.draft, i = d ? v.lines.findIndex((l) => l.kind === "draft") : -1;
  if (i < 0) return null;
  const t = c.t, top = lineTop(v, c, i);
  const lines = d.n2 ? `Lines ${d.n}–${d.n2}` : `Line ${d.n}`;
  return v_flex().absolute().top(top + 3).h(3 * c.rh - 6).left(unified ? 2 * c.gw + 8 : c.gw + 8).right(16)
    .px(10).py(6).gap(4).rounded(SHAPE.md).border_1().border_color(t.accent).bg(t.popover).shadow_md()
    .font_family(".SystemUIFont").text_size(12)
    .child(h_flex().gap(8).items_center().text_color(t.dim)
      .child(div().text_color(t.foreground).child(`${lines}${d.side === "old" ? " (old version)" : ""}`))
      .child(div().flex_1())
      .child(div().child(d.editId ? "Enter saves · empty deletes · Esc cancels" : "Enter saves · Esc cancels")))
    .child(Input.new(v.commentInput).w_full().flex_1().px(8).rounded(nested(SHAPE.md, 6)).border_1().border_color(t.border).bg(t.background).text_color(t.foreground));
}

export function diffPane(v, t, size) {
  const zoom = settings().zoom || 1;
  return div().id("review-diff-pane").flex_1().min_w(0).h_full().relative().overflow_hidden()
    .font_family(settings().font_family ?? "JetBrains Mono").text_size(size)
    .on_size_change((box, cx) => {
      const width = box.width / zoom;
      if (Math.abs(width - v.paneW) > 0.5) { v.paneW = width; cx.notify(); }
    })
    // The font's real advance, from a hidden 100-character probe.
    .child(div().id("review-cw-probe").absolute().top(0).left(0).flex_none().whitespace_nowrap().opacity(0)
      .on_size_change((box, cx) => {
        const width = box.width / zoom / 100;
        if (width > 0 && (v.cw?.size !== size || Math.abs(v.cw.width - width) > 0.001)) { v.cw = { size, width }; cx.notify(); }
      })
      .child("0".repeat(100)))
    .child(body(v, t, size));
}
