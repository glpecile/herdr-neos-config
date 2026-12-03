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
    // A pane's PR as its Agents row has it (its folder's, or the last one it worked on,
    // agent.pr), else the PR of the repo it last edited (agent.folder), else of its folder.
    const kit = globalThis[Symbol.for("neos.agentRow")], git = globalThis[Symbol.for("neos.folderGit")];
    const lines = globalThis[Symbol.for("neos.agentLines")];
    const prOf = (p) => {
      const term = p.terminal && terminals().find((x) => x.address === p.terminal);
      return lines?.get(p.terminal)?.pr ?? git?.get(term?.labels?.["agent.folder"])?.pr ?? git?.get(p.cwd)?.pr;
    };
    // Every pane of this tab, the focused one first; panes on the same PR show it once.
    const tabPanes = pane ? [pane, ...panes().filter((p) => p.tab === pane.tab && p !== pane)] : [];
    const prs = [...new Map(tabPanes.map(prOf).filter(Boolean).map((pr) => [pr.url, pr])).values()];
    const key = this.paletteKey();
    // Every item is an icon and a word, muted; the clickable ones brighten on hover.
    const label = (icon, text) => h_flex().gap(6).items_center().child(svg(icon.includes("/") ? icon : `mods/workspace-chrome/${icon}.svg`).size(13)).child(text);
    const action = (id, el, onClick) => el.id(id).cursor_pointer().hover((s) => s.text_color(t.foreground)).on_click(onClick);
    return h_flex().size_full().px(14).gap(16).items_center().bg(t.chrome).border_t(1).border_color(t.border).text_size(11.8).text_color(t.muted)
      .child(label(space?.machine ? "server" : "monitor", space?.machine ?? "This computer"))
      .when(Boolean(cwd), el => el.child(label("folder", cwd)))
      .when(Boolean(branch), el => el.child(label("branch", branch)))
      // The PR like the rest: its icon in the PR's color (checks, review, merged), then its number.
      .when(Boolean(kit), el => el.children(prs.map((pr) => action(`status-pr-${pr.number}`, h_flex().gap(6).items_center()
        .child(svg("icons/git-pull-request.svg").size(13).text_color(kit.prColor(t, pr)))
        .child(`#${pr.number}`), (_e, cx) => cx.open_url(pr.url)).tooltip(kit.prTip(pr)))))
      .child(div().flex_1())
      .child(action("palette", label("icons/command.svg", "Commands"), () => run("app.palette"))
        .when(Boolean(key), (el) => el.child(div().text_color(t.dim).child(key))));
  }
}
