import { View, div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { tilde, keyLabel, prColor, prTip, agentLine } from "./neos.js";
import { spaces, theme, run, panes, terminals, notify, nextCommand, hc, exec } from "herdr";

// Terminals whose Claude session (agent.session, set by claude/hooks/herdr-folder.sh) now shows a shell.
// An origin URL as a web page: git@host:o/r.git and ssh://git@host/o/r.git become https://host/o/r.
const webUrl = (u) => {
  const url = u.replace(/\.git$/, "").replace(/^git@([^:]+):/, "https://$1/").replace(/^ssh:\/\/(?:[^@]+@)?([^/:]+)(?::\d+)?\//, "https://$1/");
  return /^https?:\/\//.test(url) ? url : null;
};

const lost = () => terminals().filter((x) => x.state === "live" && x.program?.shell && x.labels?.["agent.session"]);

export default class WorkspaceStatus extends View {
  init(_props, cx) {
    // The PR comes from the Agents panel's poll (flare-scarab), which doesn't redraw this bar.
    cx.timer.every(5000, (cx) => { this.offerResume(); cx.notify(); });
    this.computer = "This computer";
    this.readName(cx);
    cx.spawn(async () => {
      for (;;) if (await nextCommand() === "resume")
        for (const x of lost()) await hc(["send", x.address, `claude --resume ${x.labels["agent.session"]}`]);
    });
  }

  // The computer's name, read at start and on a click on it.
  readName(cx) {
    cx.spawn(async (cx) => {
      const r = await exec("scutil", ["--get", "ComputerName"]).catch(() => null) ?? await exec("hostname", ["-s"]).catch(() => null);
      if (r?.code === 0 && r.stdout.trim()) { this.computer = r.stdout.trim(); cx.notify(); }
    });
  }

  // One toast each time a new lost session shows up.
  offerResume() {
    const now = lost().map((x) => `${x.address} ${x.labels["agent.session"]}`);
    if (now.some((k) => !this.told?.has(k)))
      notify({ title: "Resume lost agents", body: `${now.length} Claude ${now.length === 1 ? "session" : "sessions"} stopped. Click to resume.`, level: "warning", timeout: 60000, action: { name: "glow-moss.resume" } });
    this.told = new Set(now);
  }

  // The origin of each folder, read once: a web URL or null.
  repoOf(dir, cx) {
    this.repos ??= new Map();
    if (dir && !this.repos.has(dir)) {
      this.repos.set(dir, null);
      cx.spawn(async (cx) => {
        const r = await exec("git", ["config", "--get", "remote.origin.url"], { cwd: dir }).catch(() => null);
        if (r?.code === 0 && webUrl(r.stdout.trim())) { this.repos.set(dir, webUrl(r.stdout.trim())); cx.notify(); }
      });
    }
    return this.repos.get(dir);
  }

  render(cx) {
    const t = theme();
    const space = spaces().find(s => s.active);
    const pane = panes().find((p) => p.focused);
    const cwd = tilde(pane?.cwd);
    const repo = space?.machine ? null : this.repoOf(pane?.cwd, cx);
    const branch = pane?.branch ?? space?.branch;
    // A pane's PR as its Agents row has it (its folder's, or the last one it worked on,
    // agent.pr), else the PR of the repo it last edited (agent.folder), else of its folder.
    const git = globalThis[Symbol.for("neos.folderGit")];
    const prOf = (p) => {
      const term = p.terminal && terminals().find((x) => x.address === p.terminal);
      return agentLine(p.terminal)?.pr ?? git?.get(term?.labels?.["agent.folder"])?.pr ?? git?.get(p.cwd)?.pr;
    };
    // Every pane of this tab, the focused one first; panes on the same PR show it once.
    const tabPanes = pane ? [pane, ...panes().filter((p) => p.tab === pane.tab && p !== pane)] : [];
    const prs = [...new Map(tabPanes.map(prOf).filter(Boolean).map((pr) => [pr.url, pr])).values()];
    const key = keyLabel("app.palette");
    // Every item is an icon and a word, muted; the clickable ones brighten on hover.
    const label = (icon, text) => h_flex().gap(6).items_center().child(svg(icon.includes("/") ? icon : `mods/workspace-chrome/${icon}.svg`).size(13)).child(text);
    const action = (id, el, onClick) => el.id(id).cursor_pointer().hover((s) => s.text_color(t.foreground)).on_click(onClick);
    return h_flex().size_full().px(14).gap(16).items_center().bg(t.chrome).border_t(1).pb(1).border_color(t.border).text_size(11.8).text_color(t.muted)
      .child(space?.machine ? label("server", space.machine) : action("computer", label("monitor", this.computer), (_e, cx) => this.readName(cx)))
      .when(Boolean(cwd), el => el.child(label("folder", cwd)))
      // In a repo with a web page: owner/name@branch, and a click opens the repo. Else the branch.
      .when(Boolean(repo), el => el.child(action("status-repo", label("icons/github.svg", repo.replace(/^https?:\/\/[^/]+\//, "") + (branch ? `@${branch}` : "")), (_e, cx) => cx.open_url(repo)).tooltip(repo)))
      .when(!repo && Boolean(branch), el => el.child(label("branch", branch)))
      // The PR like the rest: its icon in the PR's color (checks, review, merged), then its number.
      .children(prs.map((pr) => action(`status-pr-${pr.number}`, h_flex().gap(6).items_center()
        .child(svg("icons/git-pull-request.svg").size(13).text_color(prColor(t, pr)))
        .child(`#${pr.number}`), (_e, cx) => cx.open_url(pr.url)).tooltip(prTip(pr))))
      .child(div().flex_1())
      .child(action("palette", label("icons/command.svg", "Commands"), () => run("app.palette"))
        .when(Boolean(key), (el) => el.child(div().text_color(t.dim).child(key))));
  }
}
