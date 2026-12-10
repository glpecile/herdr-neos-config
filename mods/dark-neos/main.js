// A dimmed window behind the command palette: it opens the palette and closes with it.
// ponytail: polls `herdr-app status` every 150ms, an overlay-closed event if Herdr adds one.

import { View, div } from "gpui-kit";
import { run, exec, props, closeOverlay } from "herdr";

export default class Shade extends View {
  init(_props, cx) {
    run("app.palette");
    cx.timer.every(150, async () => {
      const s = await exec("herdr-app", ["status"]).catch(() => null);
      if (!s || !JSON.parse(s.stdout).overlays.includes("frame-palette")) { this.gone = true; closeOverlay(props().overlay); }
    });
  }
  // Closed first (the same key again), it takes its overlay with it.
  close() {
    if (!this.gone) run("app.palette");
  }
  render() {
    return div().id("shade").size_full().bg("#00000080")
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click(() => run("app.palette"));
  }
}
