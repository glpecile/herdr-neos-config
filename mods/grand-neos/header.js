// The Review tab's header row (32 px) and its base-branch menu.
import { div, svg } from "gpui-kit";
import { v_flex, h_flex, Input } from "gpui-base";
import { middleTruncate, changeLabel } from "./viewmodel.js";
import { SHAPE, button, chip, nested, popover } from "./neos.js";

const stop = (_e, cx) => cx.stop_propagation();

// Two or more choices side by side; the current one is filled.
function segmented(t, id, choices, current, onPick, disabled = () => false) {
  return h_flex().flex_none().h(22).p(2).gap(2).rounded_full().bg(t.hover).items_center()
    .children(choices.map(([value, label]) => {
      const on = value === current, off = disabled(value);
      return chip(18).id(`${id}-${value}`)
        .text_color(on ? t.foreground : off ? t.dim : t.muted)
        .when(on, (e) => e.bg(t.selected))
        .when(!on && !off, (e) => e.cursor_pointer().hover((s) => s.text_color(t.foreground)))
        .when(off, (e) => e.tooltip("No base branch"))
        .on_mouse_down("left", stop)
        .on_click((_e, cx) => { if (!on && !off) { onPick(value, cx); cx.notify(); } })
        .child(label);
    }));
}

// A pill button from neos.js: `label` a glyph (22 px square) or text; `active` fills it.
function pill(t, id, label, onClick, { active = false, tip, text = false } = {}) {
  return button(t, id, (_e, cx) => { onClick(cx); cx.notify(); }, label, { variant: text ? "text" : "small", tone: active ? t.foreground : t.muted })
    .when(active, (e) => e.bg(t.selected)).tooltip(tip);
}

export function header(v, t) {
  const mode = v.effectiveMode();
  const showBase = Boolean(v.root) && (mode === "branch" || v.forced);
  const total = v.starts.length;
  const message = v.note ?? (v.root ? v.error : null);
  return h_flex().id("review-header").h(32).flex_none().px(8).gap(6).items_center().overflow_x_scroll()
    .border_b(1).border_color(t.border).bg(t.chrome).text_size(12)
    .child(segmented(t, "review-mode", [["branch", "Whole branch"], ["uncommitted", "Uncommitted"]], mode,
      (value, cx) => v.setMode(value, cx), (value) => value === "branch" && v.forced))
    // What is being reviewed: the checked-out branch (the tooltip has the worktree folder), then the base.
    .when(Boolean(v.root), (e) => e.child(h_flex().id("review-repo").min_w(0).max_w(260).gap(5).items_center().overflow_hidden()
      .tooltip(v.root)
      .child(svg("mods/workspace-chrome/folder.svg").size(12).flex_none().text_color(t.dim))
      .child(div().min_w(0).truncate().child(middleTruncate(v.branch ?? v.root.split("/").pop())))
      .when(showBase, (e) => e.child(div().flex_none().text_color(t.dim).child("vs")))))
    .when(showBase, (e) => e.child(chip(22).id("review-base").flex_shrink(1).min_w(52).max_w(340).gap(5).overflow_hidden()
      .border_1().border_color(v.menu ? t.accent : t.border).cursor_pointer().hover((s) => s.bg(t.hover))
      .tooltip(v.base ? (v.base.source === "commit" ? `Commit base: ${v.base.ref}` : `Base branch: ${v.base.ref}`) : "Base branch")
      .on_mouse_down("left", stop)
      .on_click((_e, cx) => { v.menu ? v.closeMenu() : v.openMenu(cx); cx.notify(); })
      .child(svg("mods/workspace-chrome/git-branch.svg").size(12).flex_none().text_color(t.dim))
      .child(div().min_w(0).truncate().child(v.base ? v.base.label ?? middleTruncate(v.base.ref) : "pick a base"))
      .when(Boolean(v.base), (e) => e.child(div().flex_none().text_size(10.5).text_color(t.dim).child(v.base.source)))
      .child(svg("mods/workspace-chrome/chevron-down.svg").size(10).flex_none().text_color(t.dim))))
    .when(Boolean(message), (e) => e.child(div().min_w(0).max_w(360).truncate().text_color(t.ansi1).tooltip(message).child(message)))
    .when(Boolean(v.root), (e) => e.child(div().flex_none().text_color(t.dim).child(`${v.files.length} file${v.files.length === 1 ? "" : "s"}`)))
    .when(Boolean(v.root) && Number.isFinite(v.lineStats?.added), (e) => e.child(h_flex().id("review-lines").flex_none().gap(4).tooltip("Lines added and removed")
      .child(div().text_color(t.ansi2).child(`+${v.lineStats.added}`))
      .child(div().text_color(t.ansi1).child(`−${v.lineStats.removed}`))))
    .child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(v.open ?? ""))
    .when(Boolean(v.sendNote), (e) => e.child(div().id("review-send-note").min_w(0).max_w(320).truncate().text_color(t.dim).tooltip(v.sendNote).child(v.sendNote)))
    .when(v.comments().length > 0, (e) => e.child(pill(t, "review-send", `Send to agent (${v.comments().length})`,
      (cx) => v.sendComments(cx), { tip: "Pastes the comments into the terminal of this worktree's agent", active: true, text: true })))
    .child(h_flex().flex_none().gap(2).items_center()
      .child(div().flex_none().text_color(t.dim).mr(2).child(changeLabel(v.change, total)))
      .child(pill(t, "review-prev", "↑", (cx) => v.jump(-1, cx), { tip: "Previous change" }))
      .child(pill(t, "review-next", "↓", (cx) => v.jump(1, cx), { tip: "Next change" })))
    .child(segmented(t, "review-view", [["split", "Side by side"], ["unified", "Unified"]], v.view, (value) => v.setView(value)))
    .child(pill(t, "review-expand", "↕", () => v.expandAll(), { active: v.expanded === "all", tip: "Expand all" }))
    .child(pill(t, "review-refresh", "↻", (cx) => v.reload(cx), { tip: "Refresh" }));
}

// The menu's rows and filter, 6 px inside its SHAPE.lg corners.
const ROW = nested(SHAPE.lg, 6);

// A filterable list of local and origin/* branches, under the header. A click outside closes it.
export function baseMenu(v, t) {
  const items = v.menuItems();
  const all = v.menu.all;
  return div().id("review-menu-backdrop").absolute().inset_0()
    .on_mouse_down("left", (_e, cx) => { v.closeMenu(); cx.stop_propagation(); cx.notify(); })
    .child(popover(t).id("review-base-menu").absolute().top(34).left(8).w(360).p(6).gap(4).shadow_lg().text_size(12)
      .on_mouse_down("left", stop)
      .child(Input.new(v.filter).h(28).px(8).rounded(ROW).border_1().border_color(t.accent).bg(t.background).text_color(t.foreground))
      .child(v_flex().id("review-base-list").max_h(320).overflow_y_scroll()
        .when(all === null, (e) => e.child(div().p(6).text_color(t.dim).child("Loading branches…")))
        .when(all !== null && !items.length && !v.menu.commit, (e) => e.child(div().p(6).text_color(t.dim).child("No branches")))
        // A commit the filter names (a hash or a rev like HEAD~3): the diff starts there.
        .when(Boolean(v.menu.commit), (e) => e.child(h_flex().id("review-base-commit").h(24).flex_none().px(8).gap(6).items_center().rounded(ROW)
          .cursor_pointer().when(v.menu.commit.hash === v.base?.ref, (e) => e.bg(t.selected)).hover((s) => s.bg(t.hover))
          .tooltip(v.menu.commit.hash)
          .on_click((_e, cx) => v.pickBase(v.menu.commit.hash, cx))
          .child(div().flex_none().text_color(t.dim).child("Commit"))
          .child(div().flex_none().child(v.menu.commit.short))
          .child(div().min_w(0).truncate().text_color(t.muted).child(v.menu.commit.subject))))
        .child(h_flex().id("review-base-auto").h(24).flex_none().px(8).items_center().rounded(ROW)
          .cursor_pointer().when(!v.base?.chosen, (e) => e.bg(t.selected)).hover((s) => s.bg(t.hover))
          .on_click((_e, cx) => v.pickBase(null, cx))
          .child(div().min_w(0).truncate().child("Automatic")))
        .children(items.map((name) => h_flex().id(`review-base-${name}`).h(24).flex_none().px(8).items_center().rounded(ROW)
          .cursor_pointer().when(name === v.base?.ref, (e) => e.bg(t.selected)).hover((s) => s.bg(t.hover))
          .on_click((_e, cx) => v.pickBase(name, cx))
          .child(div().min_w(0).truncate().child(name))))));
}
