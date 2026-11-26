// A dimmed window behind an overlay. With no props it opens the command palette;
// `watch` names the overlay it sits under, `target` is the id a click on it closes.
// ponytail: polls `herdr-app status` every 150ms, an overlay-closed event if Herdr adds one.

import { View, div } from "gpui-kit";
import { run, exec, props, closeOverlay } from "herdr";

export default class Shade extends View {
  init(_props, cx) {
    const { watch = "frame-palette", target } = props() ?? {};
    if (!target) run("app.palette");
    cx.timer.every(150, async () => {
      const s = await exec("herdr-app", ["status"]).catch(() => null);
      if (!s || !JSON.parse(s.stdout).overlays.includes(watch)) { this.gone = true; closeOverlay(props().overlay); }
    });
  }
  // Closed first (the same key again), it takes its overlay with it.
  close() {
    const { target } = props() ?? {};
    if (!this.gone) target ? closeOverlay(target) : run("app.palette");
  }
  render() {
    const { target } = props() ?? {};
    return div().id("shade").size_full().bg("#00000080")
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click(() => (target ? closeOverlay(target) : run("app.palette")));
  }
}
