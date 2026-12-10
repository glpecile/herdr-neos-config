# herdr-neos-config

My [Herdr](https://herdr.dev) config: settings, keys, Catppuccin themes, the `neos` layout and the mods it uses. Names come from Elemental HERO Neos and the Neo-Spacians.

![The neos layout with three spaces, eight agents and two PRs](shots/overview.png)

## Install

```sh
git clone git@github.com:glpecile/herdr-neos-config.git ~/Developer/herdr-neos-config
~/Developer/herdr-neos-config/install.sh
herdr-app do layout.switch --name neos   # once per machine
```

`install.sh` links each file you own into `~/.config/herdr-app/`: `settings.json`, `keys.json`, `themes/*.json`, `layouts/*.json`, `icons/*.svg` and `mods/*/`. Herdr updates its stock layouts, mods and themes and writes its own state there, so the folders stay real. Existing files become `*.bak`. Re-run it after you add a mod, an icon, a theme or a layout.

Some mods read terminal labels that Claude Code sets (`agent.folder`, `agent.session`, `agent.last`, `agent.context`, `agent.ask`, `agent.pr`). Those hooks live in my private dotfiles. Without them, the mods still work and show less.

## Layout

`neos` is a clone of `main` without the sidebar toggle button (`cmd-b` still toggles the sidebar). It has no pane header. Panes you are not in fade (`veil` 0.15).

## Mods

Each mod is a clone of a stock Herdr mod. Clones get no Herdr updates.

- `air-hummingbird` (clone of `workspace-chrome`): no sidebar toggle button. The top row is a search field (the Herdr icon, Search and the picker's key, as in Herdr 0.1.19's sidebar) in the card fill. A click opens `aqua-dolphin`.

  ![air-hummingbird](shots/air-hummingbird.png)

- `neo-space` (clone of `spaces`): shows spaces in order and where each tab lives, not agent state. A space groups work, not a folder, so it shows no folder, branch or color. Every space is a rounded surface in the card fill, with no border and 4 px between spaces. Folded, it shows its name and tab count (highlighted when you are in it). Open, its tabs hang under the name from a tree line (├ for each tab, a rounded └ for the last), each with its folder and `@branch`, and the active tab is highlighted. Opening a space only adds its tabs, so nothing above it moves. Tabs and spaces keep their ↑ahead ↓behind. Click a tab to show it. While an open space's tabs scroll by, its header sticks to the top of the list in the card's fill, with a quiet line under it, and the next space's header pushes it away, as in Slack.

  ![neo-space](shots/neo-space.png)

- `aqua-dolphin` (clone of `picker`, `cmd-p` and `cmd-k`): opens as a centered Herdr dialog, which dims the window. It lists agents first, in the Agents panel's priority sections, and opens on the most urgent agent you are not in. All spaces fold below. Its agent rows use the Agents panel's row parts from `lib/neos.js`, and each agent's line data, which `flare-scarab` puts on `globalThis`. The search also matches an agent's PR number (`12273` or `#12273`). `cmd-]` and `cmd-[` step through agents in that order. The space tile shows the first letter or digit of the name, so a name that starts with an emoji gets a letter.

  ![aqua-dolphin](shots/aqua-dolphin.png)

- `flare-scarab` (clone of `agents`): the agent count moves from the status bar to the Agents header. The Dock icon shows how many agents are `done` (finished while you were not looking). Under each agent, a second line shows the question it asks you (Needs you) or the last line of its last answer; while it works, and else, its branch or folder. Then come the diff of its folder's branch since `origin/HEAD` (uncommitted work too) and its PR, colored by checks and review (click to open), on one agent per folder (the one that edited there). An agent without one shows the last PR it worked on (`agent.pr`). Last is its context fill as a number (yellow from 60%, red from 80%). Under a Claude Code agent, it lists the shells and monitors that the agent runs, with tree lines and a fold chevron as for sub-agents. These rows start folded, and the chevron shows how many there are. A terminal icon is a shell, a screen icon is a monitor. Hover a row to see the full command. In the priority view, Idle shows 3 agents (and the focused one), with Show more (3 more) and Show all below, plus Show less (`icons/chevron-up.svg`) once more than 3 show. Times and counts use GeistMono NF.

  ![flare-scarab](shots/flare-scarab.png)

- `glow-moss` (clone of `workspace-status`): the status bar shows the computer's name (click it to read the name again), the focused pane's folder, its repo and branch as `owner/name@branch` after a GitHub icon (from the `origin` remote; a click opens the repo, and a folder with no web `origin` shows only the branch), then the PR of each pane in the focused tab, the focused one first and each PR once (a pull-request icon in the PR's color, then its number; a click opens it), and Commands (`icons/command.svg`). When a terminal with `agent.session` shows a shell (after a crash or reboot), it posts one Resume lost agents toast. The toast, or the palette entry of the same name, types `claude --resume <id>` into each such terminal.

  ![glow-moss](shots/glow-moss.png)

- `grand-mole` (clone of `toast`): an x button dismisses a notification without running its action. A sideways swipe (two fingers or a mouse drag) of 80 px dismisses it too.

  ![grand-mole](shots/grand-mole.png)

- `dark-panther` (clone of `menu`): a pane's menu has Rename, and shortcuts show as `⌘⇧D`.

  ![dark-panther](shots/dark-panther.png)

- `brave-neos` (clone of `tabs`): a space's menu has New tab (as `cmd-t` there). A tab's rename (double-click, its menu or `f2`) starts with the name the tab shows, selected. Herdr's own rename starts empty on a tab it named. The Changes button shows the Changes panel's `+N −N`, shared by `neos-knight` as `changes.lines`.

  ![brave-neos](shots/brave-neos.png)

- `neos-alius` (clone of `files`): a changed file shows a Changes → link in its header, which opens the Changes panel. `cmd-alt-b` toggles that panel.

  ![neos-alius](shots/neos-alius.png)

- `neos-knight` (clone of `changes`): when the focused terminal has an `agent.folder` label, it shows that repo, not the pane's folder, so the panel follows Claude into a worktree. Click a diff line while an agent's terminal is focused to write a comment: Enter sends `path:line comment` to that agent with `hc send`, Esc cancels. A plain shell gets no comment field.

  ![neos-knight](shots/neos-knight.png)

- `air-neos`: Safari's tab keys. `cmd-1` to `cmd-8` show that tab, and `ctrl-1` to `ctrl-8` that space. A number past the last one does nothing. `cmd-9` and `ctrl-9` show the last tab or space. Settled tabs do not count. It has nothing to show: it is a 0 px block in the `neos` layout, so it gets its keys.

- `dark-neos`: dims the window behind the command palette (`cmd-shift-p`) with a dark full-window layer. The layer closes when `herdr-app status` no longer lists the palette. A palette opened another way does not dim.

  ![dark-neos](shots/dark-neos.png)

## Icons

The clones load their icons from `mods/workspace-chrome/` (`neos-alius` from `mods/files/`), because Herdr does not load icons through a symlinked folder. A linked file in a real folder loads, so `icons/*.svg` are linked one by one. `icons/neos-clock.svg` is the working sign in `flare-scarab`, `aqua-dolphin` and `brave-neos`: a clock hand that turns.

## Demo

The shots come from a demo Herdr with Yu-Gi-Oh data: fake repos under `~/duels`, fake agents (`demo/agent.sh`), a fake `gh` (`demo/bin/gh`) and a fake computer name (`demo/bin/scutil`). It has its own home, core (`HC_SESSION=nd`) and app home, so it never touches your window or terminals.

```sh
demo/demo.sh up      # build it fresh and open the window
eval "$(demo/demo.sh env)"   # then herdr-app and hc talk to the demo
demo/demo.sh shoot   # up, save every shot to shots/, down
demo/demo.sh down    # close the window and stop its core
```

`demo/world.sh` makes the spaces, tabs and agents. `demo/repos.sh` makes the repos. `demo/neos-demo` is a demo-only mod that opens menus without a click (`herdr-app do neos-demo.pane`). The demo copies `flare-scarab` and `neos-alius` with one line changed each (`patch` in `demo/demo.sh`): the Agents panel reads git while the window is in the background, and Files opens `src/fusion.ts`. A `shoot` takes about two minutes, because PRs and the done toast need time.

## For agents

- Read `~/.config/herdr-app/AGENTS.md` first. Herdr writes it on each start: it is the guide to layouts, mods and the API. `herdr.d.ts` there and `gpui-kit.d.ts` in each mod hold the types.
- Files in this repo ARE the live config (symlinked). Edit here, not in `~/.config/herdr-app`.
- Mods share UI parts and helpers through `lib/neos.js`. Each mod that imports `./neos.js` keeps a committed copy, because Herdr refuses a symlinked module. Edit `lib/neos.js`, then run `lib/sync.sh` (`--check` lists stale copies and exits 1).
- Herdr does not hot-reload a mod or `keys.json` through its symlink. After an edit, re-create the link: `rm ~/.config/herdr-app/mods/<mod> && ./install.sh` (or `rm ~/.config/herdr-app/keys.json && ./install.sh`).
- `gpui-kit.d.ts` in each mod is generated by Herdr and ignored.
- Every mod has a shot in `shots/<mod>.png` under its item in the Mods list. After a change to how a mod looks, run `demo/demo.sh shoot` and commit the shots with the change. Shots show demo data only: never take one from your own window.
- New mod: put it in `mods/<name>/`, run `./install.sh`, add an item to the Mods list above, add a shot step to `shoot` in `demo/demo.sh` and the image under the item. `install.sh` also removes links into this repo whose target is gone, so a renamed or deleted mod leaves no broken link.
- Commit only files you own. Keep Herdr's state out of Git (`view.json`, `shared.json`, `seen.json`, `data/`, the stock mods). This repo is public: no tokens, no machine names.
- Paths use `$HOME`, not `/Users/<name>`.
- No comments that give a reason ("X because Y", "not Z since…"). A comment says what a line does or how to use it. Put reasons in the commit message.
