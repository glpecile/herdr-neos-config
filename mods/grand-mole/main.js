// Clone of the stock `toast` with an x button that dismisses the
// notification without running its action, and a sideways swipe (two
// fingers on the trackpad, or a mouse drag) that dismisses it too. Click
// anywhere else to run the action (e.g. go to the agent) and dismiss it.

import { View, div, image, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { props, closeOverlay, run, theme } from "herdr";
import { chip } from "./neos.js";

const DOT = { error: "blocked", warning: "working", success: "done", info: "accent" };
const SWIPE = 80; // px of sideways travel that dismisses

export default class Toast extends View {
  // Snap back, or dismiss when the swipe went far enough.
  release(p, cx) {
    if (Math.abs(this.dx) >= SWIPE) return closeOverlay(p.overlay);
    this.dx = 0;
    cx.notify();
  }

  render(cx) {
    this.dx ??= 0;
    const t = theme();
    const p = props() ?? {};
    const login = /^([a-z0-9][a-z0-9_.-]{0,31}) needs login; run hc machine login \1$/.exec(p.body ?? "");
    const command = login ? `hc machine login ${login[1]}` : null;
    return div()
      .id("toast-swipe")
      .size_full()
      .overflow_hidden()
      // Trackpad: follow the fingers between `started` and `ended`; skip the momentum events after it.
      .on_scroll_wheel((e, cx) => {
        if (e.touch_phase === "started") this.swiping = true;
        if (!this.swiping) return;
        this.dx += e.delta.x;
        if (e.touch_phase === "ended" || e.touch_phase === "cancelled") { this.swiping = false; this.release(p, cx); }
        else cx.notify();
      })
      // Mouse: drag sideways. A drag of more than 4 px is not a click.
      .on_mouse_down("left", (e) => { this.start = e.position.x; this.dragged = false; })
      .on_mouse_move((e, cx) => {
        if (this.start == null) return;
        this.dx = e.position.x - this.start;
        if (Math.abs(this.dx) > 4) this.dragged = true;
        cx.notify();
      })
      .on_mouse_up("left", (_e, cx) => { if (this.start == null) return; this.start = null; this.release(p, cx); })
      .on_hover((hovered, cx) => { if (!hovered && this.start != null) { this.start = null; this.release(p, cx); } })
      .child(h_flex()
      .id("toast")
      .size_full()
      .ml(this.dx)
      .opacity(Math.max(0.2, 1 - Math.abs(this.dx) / (SWIPE * 2)))
      .px(18)
      .gap(12)
      .items_center()
      .bg(t.popover)
      .cursor_pointer()
      .hover((s) => s.bg(t.hover))
      .on_click(() => {
        if (this.dragged) return;
        if (p.action?.name) run(p.action.name, p.action.args ?? {});
        closeOverlay(p.overlay);
      })
      .child(p.icon ? image(p.icon).w(18).h(18).flex_none() : div().size(8).rounded_full().flex_none().bg(t[DOT[p.level] ?? "accent"]))
      .child(
        v_flex()
          .flex_1()
          .overflow_hidden()
          .child(div().truncate().font_semibold().text_size(13).text_color(t.foreground).child(login ? `${login[1]} needs a login: run` : p.title ?? ""))
          .when(!login && Boolean(p.body), (el) => el.child(div().truncate().text_size(12).text_color(t.muted).child(p.body ?? "")))
          .when(Boolean(login), (el) => el.child(h_flex().gap(8).items_center()
            .child(div().flex_1().min_w(0).truncate().tooltip(command).text_size(12).text_color(t.muted).child(command))
            .child(chip(22).id("toast-login-copy").bg(t.raised)
              .text_size(12).text_color(t.foreground).cursor_pointer().hover(s => s.bg(t.hover))
              .on_click((_e, cx) => { cx.stop_propagation(); cx.write_to_clipboard(command); this.copied = true; cx.notify(); })
              .child(this.copied ? "Copied" : "Copy")))),
      )
      .child(div().id("toast-close").flex_none().p(4).rounded_full().text_color(t.muted).cursor_pointer()
        .hover((s) => s.bg(t.raised).text_color(t.foreground))
        .on_click((_e, cx) => { cx.stop_propagation(); closeOverlay(p.overlay); })
        .child(svg("mods/workspace-chrome/x.svg").size(14))));
  }
}
