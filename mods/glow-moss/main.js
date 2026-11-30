import { View, div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { spaces, theme, run, window, keys, panes, home, terminals } from "herdr";

export default class WorkspaceStatus extends View {
  init(_props, cx) {
    // The PR comes from the Agents panel's poll (flare-scarab), which doesn't redraw this bar.
    cx.timer.every(5000, (cx) => cx.notify());
  }

  // The palette key as actually bound, not a hardcoded one; null without a binding.
  paletteKey() {
    const mac = window()?.platform === "macos";
    const mod = { cmd: mac ? "⌘" : "Ctrl+", ctrl: mac ? "⌃" : "Ctrl+", shift: mac ? "⇧" : "Shift+", alt: mac ? "⌥" : "Alt+", option: mac ? "⌥" : "Alt+" };
    const b = keys().find((k) => k.section === "global" && k.action === "app.palette");
    const parts = b && b.keys.endsWith("--") ? [...b.keys.slice(0, -2).split("-"), "-"] : b?.keys.split("-");
    return parts ? parts.map((p) => mod[p.toLowerCase()] ?? p.toUpperCase()).join("") : null;
  }

  render() {
    const t = theme();
    const space = spaces().find(s => s.active);
    const pane = panes().find((p) => p.focused);
    const h = home(), dir = pane?.cwd;
    const cwd = dir && (dir === h ? "~" : dir.startsWith(h + "/") ? "~" + dir.slice(h.length) : dir);
    const branch = pane?.branch ?? space?.branch;
    // The focused agent's PR as its Agents row has it (its folder's, or the last one it worked
    // on, agent.pr), else the PR of the repo it last edited (agent.folder), else of this folder.
    const kit = globalThis[Symbol.for("neos.agentRow")], git = globalThis[Symbol.for("neos.folderGit")];
    const lines = globalThis[Symbol.for("neos.agentLines")];
    const term = pane?.terminal && terminals().find((x) => x.address === pane.terminal);
    const pr = lines?.get(pane?.terminal)?.pr ?? git?.get(term?.labels?.["agent.folder"])?.pr ?? git?.get(dir)?.pr;
    const key = this.paletteKey();
    const label = (icon, text) => h_flex().gap(6).items_center().child(svg(`mods/workspace-chrome/${icon}.svg`).size(13)).child(text);
    return h_flex().size_full().px(14).gap(16).items_center().bg(t.chrome).border_t(1).border_color(t.border).text_size(11.8).text_color(t.muted)
      .child(label(space?.machine ? "server" : "monitor", space?.machine ?? "This computer"))
      .when(Boolean(cwd), el => el.child(label("folder", cwd)))
      .when(Boolean(branch), el => el.child(label("branch", branch)))
      .when(Boolean(pr && kit), el => el.child(kit.prPill(t, "status", pr, 11)))
      .child(div().flex_1())
      .child(h_flex().id("palette").h(22).px(8).gap(6).items_center().rounded(6).border_1().border_color(t.border)
        .text_color(t.muted).cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_click(() => run("app.palette"))
        .child("Commands")
        .when(Boolean(key), (el) => el.child(div().h(16).px(4).flex().items_center().rounded(4).bg(t.border).text_size(10.5).text_color(t.dim).child(key))));
  }
}
