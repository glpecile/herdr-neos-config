import { View, div, image, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { theme, run, props, window, updates, layout, keys } from "herdr";

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// The sidebar's rail goes by its width, not a flag: dragging its edge narrows it too.
// "cmd-p" as "⌘P"; null without a binding.
function keyLabel(action) {
  const mac = window()?.platform === "macos";
  const mod = { cmd: mac ? "⌘" : "Ctrl+", ctrl: mac ? "⌃" : "Ctrl+", shift: mac ? "⇧" : "Shift+", alt: mac ? "⌥" : "Alt+", option: mac ? "⌥" : "Alt+" };
  const b = keys().find((k) => k.section === "global" && k.action === action);
  const parts = b && b.keys.endsWith("--") ? [...b.keys.slice(0, -2).split("-"), "-"] : b?.keys.split("-");
  return parts ? parts.map((p) => mod[p.toLowerCase()] ?? p.toUpperCase()).join("") : null;
}

const narrow = () => (find(layout(), "sidebar")?.size?.px ?? Infinity) < 160;

export default class WorkspaceChrome extends View {
  button(id, label, action) {
    const t = theme();
    return div().id(id).size(26).flex_none().flex().items_center().justify_center().rounded(6).text_color(t.muted).hover(s => s.bg(t.hover).text_color(t.foreground))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click(action).child(label);
  }
  render() {
    const t = theme();
    const collapsed = narrow();
    if (props()?.footer) {
      const icon = (name) => svg(`mods/workspace-chrome/${name}.svg`).size(14);
      return h_flex().size_full().bg(t.chrome).border_t(1).border_color(t.border).px(8).items_center().justify_between()
        .child(this.button("settings", icon("settings"), () => run("app.settings")).relative().tooltip("Settings")
          .when(Boolean(updates().app.ready), el => el.child(div().absolute().top(4).right(4).size(6).rounded_full().bg(t.accent))))
        .child(this.button("machine", icon("plus"), () => run("mod.open", { name: "machine-add" })).tooltip("Add machine"));
    }
    if (collapsed) return div().size_full().bg(t.chrome);
    const key = keyLabel("mod.open:aqua-dolphin");
    // The search field, a card on the chrome like the spaces below; it opens the picker.
    return h_flex().size_full().bg(t.chrome).pl(10).pr(10).items_center()
      .when(window()?.platform === "macos" && !window()?.fullscreen, el => el.pl(76))
      .child(h_flex().id("search").h(28).flex_1().min_w(0).px(8).gap(8).items_center().rounded(8)
        .bg(t.background).text_size(12.5).text_color(t.dim).hover(s => s.bg(t.hover).text_color(t.foreground))
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click(() => run("mod.open", { name: "aqua-dolphin" }))
        .child(image("frame/welcome/herdr.png").size(16).rounded(4).flex_none())
        .child(div().flex_1().min_w(0).truncate().child("Search"))
        .when(Boolean(key), el => el.child(div().flex_none().text_size(11).child(key))));
  }
}
