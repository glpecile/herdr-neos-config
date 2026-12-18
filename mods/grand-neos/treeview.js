// The change tree: folders and files in a virtual list of 22 px rows, coloured by status.
import { div, svg } from "gpui-kit";
import { h_flex, Scrollbar, v_virtual_list } from "gpui-base";

export const TREE_ROW = 22;

export const statusColor = (t, status) =>
  status === "A" ? t.ansi2 : status === "D" ? t.ansi1 : status === "R" ? t.ansi5 : t.ansi4;

// Rows hold no handlers (a virtual list forbids them): the key names what a click is on.
const rowKey = (row) => `${row.kind === "dir" ? "d" : "f"}:${row.path}`;

function treeRow(v, row, t) {
  const selected = row.path === v.sel;
  const open = row.kind === "file" && row.path === v.open;
  const el = h_flex().h(TREE_ROW).w_full().flex_none().pl(8 + row.depth * 14).pr(8).gap(5).items_center()
    .when(selected, (e) => e.bg(t.selected)).when(!selected && open, (e) => e.bg(t.hover));
  if (row.kind === "dir") {
    const folded = v.collapsed.has(row.path);
    return el
      .child(svg(`mods/workspace-chrome/chevron-${folded ? "right" : "down"}.svg`).size(10).flex_none().text_color(t.dim))
      .child(svg("mods/workspace-chrome/folder.svg").size(12).flex_none().text_color(t.dim))
      .child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(row.label))
      .when(row.count !== undefined, (e) => e.child(div().flex_none().text_size(10.5).text_color(t.dim).child(String(row.count))));
  }
  const color = statusColor(t, row.status);
  return el
    .child(div().w(10).flex_none())
    .child(div().flex_1().min_w(0).truncate().text_color(color).when(open, (e) => e.font_semibold()).child(row.label))
    .child(div().flex_none().text_size(10.5).text_color(color).child(row.status));
}

export function treePane(v, t) {
  const rows = v.treeRows;
  const empty = v.loading ? "Loading…" : !v.root || v.error ? "" : "No changes";
  return div().id("review-tree-pane").w(v.treeWidth).flex_none().h_full().relative().bg(t.chrome).text_size(12.5)
    .when(rows.length > 0, (e) => e
      .child(v_virtual_list("review-tree", rows.length, TREE_ROW, (i) => rowKey(rows[i]),
        (range) => rows.slice(range.start, range.end).map((row) => treeRow(v, row, t)))
        .track_scroll(v.treeScroll).on_item_click((key, cx) => v.clickTree(key, cx)).size_full())
      .child(Scrollbar.vertical("review-tree").absolute().inset_0()))
    .when(!rows.length && Boolean(empty), (e) => e.child(div().p(10).text_color(t.dim).child(empty)));
}
