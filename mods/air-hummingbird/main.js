import { View, div, image, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { narrow, keyLabel, button, SHAPE } from "./neos.js";
import { theme, run, props, window, updates } from "herdr";

export default class WorkspaceChrome extends View {
  render() {
    const t = theme();
    const collapsed = narrow();
    if (props()?.footer) {
      const icon = (name) => svg(`mods/workspace-chrome/${name}.svg`).size(14);
      return h_flex().size_full().bg(t.chrome).border_t(1).pb(1).border_color(t.border).px(8).items_center().justify_between()
        .child(button(t, "settings", () => run("app.settings"), icon("settings")).relative().tooltip("Settings")
          .when(Boolean(updates().app.ready), el => el.child(div().absolute().top(4).right(4).size(6).rounded_full().bg(t.accent))))
        .child(button(t, "machine", () => run("mod.open", { name: "machine-add" }), icon("plus")).tooltip("Add machine"));
    }
    if (collapsed) return div().size_full().bg(t.chrome);
    const key = keyLabel("mod.open:aqua-dolphin");
    // The search field, a card on the chrome like the spaces below; it opens the picker.
    return h_flex().size_full().bg(t.chrome).pl(10).pr(10).items_center()
      .when(window()?.platform === "macos" && !window()?.fullscreen, el => el.pl(76))
      .child(h_flex().id("search").h(28).flex_1().min_w(0).px(8).gap(8).items_center().rounded_full()
        .bg(t.background).text_size(12.5).text_color(t.dim).hover(s => s.bg(t.hover).text_color(t.foreground))
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click(() => run("mod.open", { name: "aqua-dolphin" }))
        .child(image("frame/welcome/herdr.png").size(16).rounded(SHAPE.xs).flex_none())
        .child(div().flex_1().min_w(0).truncate().child("Search"))
        .when(Boolean(key), el => el.child(div().flex_none().text_size(11).child(key))));
  }
}
