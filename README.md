# herdr-workspace-plugin

A set of mods for the [Herdr](https://herdr.dev) desktop app that turns its left sidebar into a control room for running many
Claude Code agents across several projects at once: who is working, who is waiting for you, what your pull
requests need, how CI is doing and how much of your Claude limit is left, without leaving the terminal window.

> Personal tooling, shared as is. It is built for one developer's daily setup (macOS, Herdr 0.1.x, Claude Code,
> GitHub via `gh`). The interface text is mostly in Russian. Expect to read the code and adapt the config.

## Why

Running several agents in parallel moves the hard part from writing code to keeping track: which pane has
finished, which one has stopped to ask a question, which PR is blocked on you and which on a reviewer. Herdr
already hosts the terminals; this plugin adds the overview around them, so the next thing that needs you is
always one glance away.

## What it adds

**The rail** (`mod/rail`, tabs in the left sidebar)

- **Overview**: one lane per Herdr space with its panes, agents and subagents as live tiles. An agent that is
  waiting for you is pinned at the top; a click focuses it.
- **Git**: a coloured branch graph of the current repo with GitHub avatars, branch and tag pills, and the
  selected commit's details. ⌘⇧G opens it full size in its own tab.
- **PRs**: the open pull requests of one repo, or of every repo you tick, grouped by whose move it is:
  - review asked of you (violet);
  - yours, waiting for a reviewer, including ones you fixed and re-requested (blue);
  - changes asked on yours (red);
  - ready to merge: approved, checks green (green);
  - checks failing or merge conflict, checks running, drafts, other people's PRs.

  Also the last CI runs on `main`, what merged today, and a ↻ button to refresh now. It polls `gh` once a
  minute; a click opens the PR on GitHub.
- **Issues**: the open issues of the same ticked repos that concern you (Mine) or all of them (All issues):
  grouped by their board status (In progress, To do, No status, Ready for test, Done), each in the board's own
  colour; a card says your part in it (yours, the assignees of one you opened, or its author); what closed today.
  A red number on the tab's icon counts the issues new to you; leaving the tab marks them read.
  Right-click copies an issue's link (a PR's too, in the PRs tab).
- In both tabs a click on a column of the bar above the list, or on a group's title, shows only that group;
  the same click again, or × on the "only …" chip, shows them all.

**Sidebar blocks**

- **Claude limits** (`mod/limits-side`): the 5-hour and weekly rate-limit windows as bars, with a tick for how
  much of the window has passed, so you see whether you are ahead of or behind the pace. The data comes from
  Claude Code's status line through `bridge/limits-tap.mjs`.
- **MCP** (`mod/mcp-side`): every MCP server Claude Code knows, green / orange / red by connection state.
- **Pulse** (`mod/pulse-side`): CPU, memory and GPU rings, a network "cardiogram", and an hour of agent
  activity. A click on a ring opens the top 5 processes for it, live.

**Commands**

| Shortcut | Mod | What it does |
| --- | --- | --- |
| ⌘⇧O | `morning` | Builds your working space from the config: tabs, panes, an agent in each project folder. Safe to run again: it only adds what is missing. |
| ⌘⇧T | `new-worktree` | Starts an agent in a fresh git worktree of the focused pane's project. |
| ⌘⇧M | `move-pane` | Moves the focused terminal, still running, into another tab. |
| ⌘⇧N | `next` | Shows each project's next task, read from its notes vault. |
| ⌘⇧H | `handoff` | Shows the handoff note of the focused project and can paste its launch line into the agent. |

It also keeps a Dock badge with the number of agents waiting for you, orders ⌘] / ⌘[ so waiting agents come
first, and sends a macOS notification when an agent starts waiting or finishes while Herdr is in the background.

## Requirements

- macOS and the [Herdr](https://herdr.dev) desktop app 0.1.x with mods enabled (`herdr-app` on your `PATH`).
- Node.js 20 or newer (tests and the install script).
- [GitHub CLI](https://cli.github.com) `gh`, logged in, for the PRs and CI views.
- [Claude Code](https://claude.com/claude-code) for the agent, limits and MCP views.

## Install

The mods read their config from `~/herdr-workspace-plugin`, so clone it there:

```sh
git clone https://github.com/NoneTypez/herdr-workspace-plugin.git ~/herdr-workspace-plugin
cd ~/herdr-workspace-plugin
npm test                        # optional: the unit tests, no Herdr needed
node scripts/sync.mjs --clone   # first install: copies the mods and makes the `work` layout
```

`scripts/sync.mjs` copies each `mod/<name>/` together with the shared `lib/` into `~/.config/herdr-app/mods/`.
It only touches folders it created itself (they carry a `.herdr-rail` marker). After any change, run
`node scripts/sync.mjs` again; Herdr reloads the mods by itself. Check a mod with
`herdr-app check ~/.config/herdr-app/mods/<name>`.

For the Claude limits block, call the bridge from your Claude Code status line script in the background:

```sh
node ~/herdr-workspace-plugin/bridge/limits-tap.mjs <<< "$input" &
```

## Configure

`config/workspace.json` is an example. Put your own setup in `config/workspace.local.json` (git-ignored); its
top-level keys replace the example's.

```jsonc
{
  "defaultArgv": ["claude"],              // what a new pane runs
  "projects": {
    "acme": {
      "name": "Acme",
      "folder": "~/code/acme",            // a repo, or a folder of repos listed in "repos"
      "repos": ["acme-web", "acme-engine"],
      "worktree": { "rule": "herdr" },    // how ⌘⇧T makes a worktree
      "gates": [{ "pr": "acme-dev/acme-web", "author": "@me" }, { "ci": "acme-dev/acme-web", "branch": "main" }],
      "vault": "~/Acme-Vault",            // notes read by ⌘⇧N / ⌘⇧H
      "handoff": "acme"                   // which parser in lib/handoff/ reads that vault
    }
  },
  "morning": {                            // what ⌘⇧O builds
    "layout": "work",
    "space": "Work",
    "tabs": [{ "name": "Acme", "panes": ["acme"] }]
  }
}
```

The handoff parsers in `lib/handoff/` read one particular note format each; write your own for your notes.

## How it is built

- `mod/` holds one folder per Herdr mod (`main.js` + `mod.json`), drawn with Herdr's `gpui-kit` UI kit.
- `lib/` holds the logic, as plain functions with no Herdr imports where possible, so `node --test` covers it:
  PR grouping (`pr-board.js`), review state (`deck.js`), git graph layout (`git-graph.js`), config, layouts and
  more.
- `bridge/` is the small script Claude Code calls; `addon/` patches Herdr's built-in Spaces list.
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) explains how the pieces connect (in Russian).

Everything reads; nothing writes to GitHub. The only things the plugin changes are Herdr's layout and panes,
when you run one of the commands above.

## License

[MIT](LICENSE). Two test fixtures are copies of Herdr's own shipped mods and stay under Apache-2.0; see
[test/fixtures/NOTICE](test/fixtures/NOTICE).
