// Demo only: opens the dark-panther menus without a click. `herdr-app do neos-demo.<pane|tab|space>`.
import { View, div } from "gpui-kit";
import { focused, openOverlay, nextCommand } from "herdr";

const menu = {
  pane: (f) => ({ at: { x: 760, y: 260 }, height: 230, props: { tab: "pane", target: { pane: f.pane, terminal: f.terminal } } }),
  tab: (f) => ({ at: { x: 300, y: 40 }, height: 200, props: { tab: "tab", target: { id: f.tab, space: f.space } } }),
  space: (f) => ({ at: { x: 200, y: 100 }, height: 260, props: { tab: "space", target: { id: f.space } } }),
};

export default class Demo extends View {
  init(_props, cx) {
    cx.spawn(async () => {
      for (;;) {
        const c = await nextCommand(), f = focused();
        if (menu[c] && f) openOverlay({ mod: "dark-panther", kind: "popup", frame: "none", width: 200, ...menu[c](f) });
      }
    });
  }
  render() { return div(); }
}
