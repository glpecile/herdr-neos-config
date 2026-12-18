// cmd-1…8 and ctrl-1…8 pick that tab or space, or do nothing. cmd-9 and ctrl-9 pick the last one.
// cmd-shift-g shows the space's Review tab (grand-neos), opens one, or goes back from it.
// Keys: "air-neos.tab:N", "air-neos.space:N", "air-neos.review". Shown as a 0 px block in the layout.

import { View, div } from "gpui-kit";
import { agents, focused, panes, run, nextCommand, setShared, shared, spaces, terminals } from "herdr";

const REVIEW = "grand-neos";

function pick(n, count) {
  if (n === 9) return count || null;
  return n <= count ? n : null;
}

/** The focused agent's folder goes to shared("review.target") for its space, then the Review tab
 *  is selected or opened. On the Review tab, it goes back to the tab it came from. */
function review(back) {
  const f = focused();
  if (!f?.space) return back;
  const ps = panes(), tabs = spaces().find(s => s.id === f.space)?.tabs ?? [];
  const isReview = id => ps.some(p => p.tab === id && p.mod === REVIEW);
  const folder = f.terminal ? terminals().find(t => t.address === f.terminal)?.labels?.["agent.folder"] || f.cwd : null;
  if (folder && agents().some(a => a.pane === f.pane)) setShared("review.target", { ...shared("review.target"), [f.space]: folder });
  const open = tabs.find(t => isReview(t.id));
  if (!open) { run("tab.new", { space: f.space, name: "Review", mod: REVIEW, props: { space: f.space } }); return f.tab; }
  if (open.id !== f.tab) { run("tab.select", { id: open.id }); return f.tab; }
  const to = tabs.find(t => t.id === back && !isReview(t.id)) ?? tabs.find(t => !isReview(t.id));
  if (to) run("tab.select", { id: to.id });
  return back;
}

export default class AirNeos extends View {
  init(_props, cx) {
    let back = null;
    cx.spawn(async () => {
      for (;;) {
        const [kind, arg] = (await nextCommand()).split(":");
        if (kind === "review") { back = review(back); continue; }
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
