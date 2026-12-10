// cmd-1…8 and ctrl-1…8 pick that tab or space, or do nothing. cmd-9 and ctrl-9 pick the last one.
// Keys: "air-neos.tab:N", "air-neos.space:N". Shown as a 0 px block in the layout.

import { View, div } from "gpui-kit";
import { spaces, run, nextCommand } from "herdr";

function pick(n, count) {
  if (n === 9) return count || null;
  return n <= count ? n : null;
}

export default class AirNeos extends View {
  init(_props, cx) {
    cx.spawn(async () => {
      for (;;) {
        const [kind, arg] = (await nextCommand()).split(":");
        const all = spaces();
        const count = kind === "tab"
          ? (all.find(s => s.active)?.tabs ?? []).filter(t => !t.settled).length
          : all.length;
        const index = pick(Number(arg), count);
        if (index) run(`${kind}.select`, { index });
      }
    });
  }
  render() {
    return div();
  }
}
