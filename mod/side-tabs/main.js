// The tab strip of the left sidebar: «Обзор ◆N · Git · PRs · Issues N». Herdr's stack (side-stack)
// shows one child; a click selects another. ◆N = agents waiting for the person (status blocked); the red N on
// Issues = open issues that concern you and are new to you (pollIssues: it runs here, so it counts before that tab opens).
// It also keeps the signals outside the sidebar (one copy of this mod is shown): the Dock badge,
// the ⌘] / ⌘[ order (waiting first) and a macOS notification when an agent starts waiting or
// finishes while the Herdr window is not active. And it is the one that asks `gh` for the gates, once a
// minute, for everyone: setShared("rail.gates").

import { View, div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { agents, checking, terminals, home, layout, nextCommand, panes, readTextFile, run, setAgentOrder, setBadge, setShared, shared, spaces, exec, theme, window, writeTextFile } from "herdr";
import { SIDE_TABS, STACK_ID, findNode } from "./lib/layout.js";
import { CONFIG_PATH, LOCAL_CONFIG_PATH, loadConfig } from "./lib/config.js";
import { buildOverview, coreStatuses, finished } from "./lib/agents.js";
import { agentOrder, badgeText, notifications } from "./lib/signals.js";
import { loadSessions, loadStates, macNotify } from "./lib/live.js";
import { GH_EVERY_MS, gateRows, ghArgs, mergedArgs, mergedRows } from "./lib/gates.js";
import { parsePorcelain, sanitize } from "./lib/worktrees.js";
import { spaceProjects } from "./lib/double.js";
import { NEON, NEON_MOTION, ease, loudest, stateCounts, stateLine, tabSpan } from "./lib/deck.js";
import { alive, startFlicker } from "./lib/neon-view.js";
import { SEEN_FILE, keyOf, markRead, unreadArgs, unreadOf } from "./lib/issue-board.js";
import { OFF_FILE, menuRepos, parseStore } from "./lib/known-repos.js";
import { storeIo } from "./lib/known-repos-io.js";
import { configRepos } from "./lib/open-repos.js";
import { githubRepo } from "./lib/avatars.js";

const NARROW_PX = 160;
const SIGNAL_MS = 2000;
const SEEN_KEY = "signals.seen";
const WORKTREES_MS = 10 * 60000;
const ACCENT = "#96b2d7"; // the theme accent: the underline of a tab that is not «Обзор»
const WEIGHTS = [1.6, 1, 1, 1]; // «Обзор» carries its counts, so it is wider
const RAIL_H = 38;

export default class SideTabs extends View {
  init(_props, cx) {
    this.cfg = null;
    this.seen = null; // null until the first look: what is already waiting at start is not news
    this.badge = undefined;
    this.order = "";
    this.ul = null; // the underline as drawn: { left, width }, slid toward the shown tab
    this.still = false; // macOS «Reduce motion»
    this.issues = { open: 0, unread: [] }; // pollIssues
    if (checking()) return;
    cx.spawn(async () => {
      try {
        const r = await exec("defaults", ["read", "com.apple.universalaccess", "reduceMotion"], { timeout: 3000 });
        this.still = r.stdout.trim() === "1";
      } catch {}
    });
    cx.spawn(async (cx) => {
      try {
        const base = await readTextFile(`${home()}/${CONFIG_PATH}`);
        const local = await readTextFile(`${home()}/${LOCAL_CONFIG_PATH}`);
        this.cfg = loadConfig(base, local, home());
      } catch {}
      this.pollGates(cx);
      this.pollWorktrees(cx);
      this.pollIssues(cx);
    });
    startFlicker(cx, { active: () => agents().some((a) => a.status === "working"), still: () => this.still });
    cx.timer.every(WORKTREES_MS, (cx) => this.pollWorktrees(cx));
    cx.timer.every(SIGNAL_MS, (cx) => this.signal(cx));
    cx.timer.every(GH_EVERY_MS, (cx) => this.pollGates(cx));
    cx.timer.every(GH_EVERY_MS, (cx) => this.pollIssues(cx));
    // ⌘⇧G (keys.json "side-tabs.git-tab"): the Git graph in a tab of its own.
    cx.spawn(async () => {
      for (;;) {
        const c = await nextCommand();
        if (c === "git-tab") run("tab.new", { name: "Git", mod: "rail", props: { view: "git", full: true } });
      }
    });
  }

  // Idea 6: old, dirty or merged worktrees of every project repo, read only → shared("rail.worktrees").
  pollWorktrees(cx) {
    if (!this.cfg || this.scanning) return;
    this.scanning = true;
    cx.spawn(async () => {
      const git = async (cwd, args) => {
        try {
          return await exec("git", args, { cwd, timeout: 20000 });
        } catch {
          return { code: 1, stdout: "" };
        }
      };
      const rows = [];
      const now = Date.now() / 1000;
      for (const p of Object.values(this.cfg.projects)) {
        for (const r of p.repos ?? ["."]) {
          const repo = r === "." ? p.folder : `${p.folder}/${r}`;
          const list = await git(repo, ["worktree", "list", "--porcelain"]);
          if (list.code !== 0) continue;
          for (const w of parsePorcelain(list.stdout)) {
            const time = Number((await git(w.path, ["log", "-1", "--format=%ct"])).stdout.trim());
            const status = await git(w.path, ["status", "--porcelain"]);
            const merged = w.head ? (await git(repo, ["merge-base", "--is-ancestor", w.head, "origin/main"])).code === 0 : false;
            const track = w.branch ? (await git(repo, ["for-each-ref", "--format=%(upstream:track)", `refs/heads/${w.branch}`])).stdout : "";
            const row = sanitize({
              path: w.path,
              branch: w.branch,
              ageSec: Number.isFinite(time) && time > 0 ? now - time : 0,
              dirty: status.code === 0 ? status.stdout.split("\n").filter(Boolean).length : 0,
              merged,
              gone: track.includes("[gone]"),
            });
            if (row) rows.push({ ...row, project: p.name });
          }
        }
      }
      setShared("rail.worktrees", { ts: Date.now(), rows });
      this.scanning = false;
    });
  }

  // The red count on «Issues»: open issues that concern you (gh involves:@me) in the repos ticked for All in the
  // PRs / Issues menu, new to you (lib/issue-board.js unreadOf). What you have seen is kept in SEEN_FILE; leaving the
  // Issues tab marks what it showed as read (signal).
  pollIssues(cx) {
    if (!this.cfg || this.issuing) return;
    this.issuing = true;
    cx.spawn(async (cx) => {
      try {
        if (this.seenIssues === undefined) {
          this.seenText = await readTextFile(`${home()}/${SEEN_FILE}`).catch(() => null);
          try {
            this.seenIssues = JSON.parse(this.seenText ?? "null");
          } catch {
            this.seenIssues = null;
          }
        }
        let off = [];
        try {
          off = JSON.parse((await readTextFile(`${home()}/${OFF_FILE}`).catch(() => null)) ?? "[]");
        } catch {}
        const store = parseStore(await storeIo().read().catch(() => null));
        const repos = menuRepos(configRepos(this.cfg), store).filter((r) => !off.includes(r.path));
        this.slugs ??= new Map(); // repo folder → its GitHub slug (origin), or null
        for (const r of repos) {
          if (this.slugs.has(r.path)) continue;
          const url = await exec("git", ["remote", "get-url", "origin"], { cwd: r.path, timeout: 5000 }).catch(() => null);
          this.slugs.set(r.path, url?.code === 0 ? githubRepo(url.stdout) : null);
        }
        const slugs = [...new Set(repos.map((r) => this.slugs.get(r.path)).filter(Boolean))];
        if (!slugs.length) return;
        let out = null;
        for (const bin of ["gh", "/opt/homebrew/bin/gh", "/usr/local/bin/gh"]) {
          try {
            const r = await exec(bin, unreadArgs(slugs), { timeout: 20000 });
            if (r.code === 0) out = r.stdout;
            break;
          } catch {}
        }
        if (out === null) return; // gh failed: keep the last count
        const found = JSON.parse(out).map((i) => keyOf(i.repository.nameWithOwner, i.number));
        const { unread, seen } = unreadOf(this.seenIssues, found, slugs);
        this.saveSeen(seen);
        this.issues = { open: found.length, unread };
        setShared("rail.issues.unread", { keys: unread });
      } catch {
      } finally {
        this.issuing = false;
      }
      cx.notify();
    });
  }

  saveSeen(seen) {
    this.seenIssues = seen;
    const text = JSON.stringify(seen);
    if (text === this.seenText) return;
    const path = `${home()}/${SEEN_FILE}`;
    writeTextFile(path, text, this.seenText).then(() => { this.seenText = text; })
      .catch(async () => { this.seenText = await readTextFile(path).catch(() => null); }); // changed on disk: the next save wins
  }

  pollGates(cx) {
    if (!this.cfg || this.polling) return;
    this.polling = true;
    this.calls = (this.calls ?? 0) + 1;
    cx.spawn(async () => {
      const projects = {};
      for (const p of Object.values(this.cfg.projects)) {
        const rows = [];
        const gh = async (args) => {
          for (const bin of ["gh", "/opt/homebrew/bin/gh", "/usr/local/bin/gh"]) {
            try {
              return (await exec(bin, args, { timeout: 20000 })).stdout;
            } catch {}
          }
          return "";
        };
        for (const gate of p.gates ?? []) {
          const args = ghArgs(gate);
          if (!args) continue;
          rows.push(...gateRows(gate, await gh(args)));
          const merged = mergedArgs(gate);
          if (merged) rows.push(...mergedRows(await gh(merged)));
        }
        projects[p.key] = rows;
      }
      setShared("rail.gates", { ts: Date.now(), calls: this.calls, projects });
      this.polling = false;
    });
  }

  signal(cx) {
    if (!this.cfg) return;
    // left the Issues tab: what it showed as new is read now (only those: other repos' new ones stay new)
    const tab = findNode(layout(), STACK_ID)?.active;
    const shown = new Set(shared("rail.issueboard")?.keys ?? []);
    const read = this.issues.unread.filter((k) => shown.has(k));
    if (this.lastTab === "issues" && tab !== "issues" && read.length && this.seenIssues !== undefined) {
      this.saveSeen(markRead(this.seenIssues, read));
      const unread = this.issues.unread.filter((k) => !shown.has(k));
      this.issues = { ...this.issues, unread };
      setShared("rail.issues.unread", { keys: unread });
      cx.notify();
    }
    this.lastTab = tab;
    // Every space's projects (lib/double.js) for Spaces (sheet-side-plus) and «Обзор»; shared only on change.
    const all = spaceProjects({ spaces: spaces(), panes: panes() }, this.cfg);
    const aj = JSON.stringify(all);
    if (aj !== this.spaceProjects) {
      this.spaceProjects = aj;
      setShared("rail.spaces", all);
    }
    // The same per tab, for the tab strip (sheet-tabs-plus): a merged tab is named after its parts.
    const allPanes = panes();
    const perTab = spaceProjects({ spaces: spaces().flatMap((s) => s.tabs.map((t) => ({ id: t.id, tabs: [t] }))), panes: allPanes }, this.cfg);
    const tj = JSON.stringify(perTab);
    if (tj !== this.tabProjects) {
      this.tabProjects = tj;
      setShared("rail.tabs", perTab);
    }
    cx.spawn(async () => {
      const sessions = await loadSessions();
      const states = await loadStates(sessions, agents().map((a) => a.address));
      const o = buildOverview({ now: Date.now(), agents: agents(), panes: panes(), sessions, states }, this.cfg);

      const badge = badgeText(o);
      if (badge !== this.badge) setBadge((this.badge = badge));
      const order = agentOrder(o);
      if (order.join() !== this.order) {
        this.order = order.join();
        setAgentOrder(order);
      }

      if (this.seen === null) {
        try {
          this.seen = JSON.parse(localStorage.getItem(SEEN_KEY) ?? "null");
        } catch {}
      }
      const { notes, seen } = notifications(o, this.seen);
      this.seen = seen;
      localStorage.setItem(SEEN_KEY, JSON.stringify(seen));
      if (window()?.active) return;
      for (const n of notes) macNotify(n.title, n.body);
    });
  }

  render(cx) {
    const t = theme();
    const root = layout();
    const width = findNode(root, "sidebar")?.size?.px ?? 300;
    const active = findNode(root, STACK_ID)?.active ?? SIDE_TABS[0].child;
    const waiting = agents().filter((a) => a.status === "blocked").length;
    const badge = (el) => el.child(div().text_color(t.blocked).font_semibold().child(`◆${waiting}`));

    // Folded sidebar: the same four tabs as icons (name in the tooltip); ◆N rides on Обзор.
    if (width < NARROW_PX) {
      return h_flex().id("side-tabs").size_full().px(4).gap(2).items_center().justify_center().border_b(1).border_color(t.border)
        .children(SIDE_TABS.map((tab) => {
          const on = tab.child === active;
          const wait = tab.child === "overview" && waiting > 0;
          const fresh = tab.child === "issues" ? this.issues.unread.length : 0;
          return h_flex().id(`side-tab-${tab.child}`).relative().w(16).h(22).flex_none().items_center().justify_center()
            .rounded(4).cursor_pointer().when(on, (el) => el.bg(t.selected))
            .hover((s) => s.bg(t.hover))
            .tooltip(wait ? `${tab.label}: ${waiting} waiting for you` : fresh ? `${tab.label}: ${fresh} new` : tab.label)
            .on_click(() => run("layout.select", { stack: STACK_ID, child: tab.child }))
            .child(svg(tab.icon).size(13).text_color(wait ? t.blocked : on ? t.foreground : t.dim))
            .when(wait || fresh > 0, (el) => el.child(div().absolute().top(0).right(0).size(5).rounded(3).bg(wait ? t.blocked : NEON.blocked)));
        }));
    }

    return this.rail(t, width, active, cx);
  }

  // N5 «Neon» (canvas sketch N5-neon, top from N3): icons with counts, a glowing underline that slides to the
  // shown tab (on «Обзор» it takes the loudest agent state), and a title line with what the tab holds.
  rail(t, width, active, cx) {
    this.ul ??= null; // a hot reload keeps a view made by older code
    const ids = SIDE_TABS.map((tab) => tab.child);
    let at = ids.indexOf(active);
    if (at < 0) at = 0;
    // as «Обзор» shows them: a finished agent you looked at still counts as done (lib/agents.js finished)
    const core = coreStatuses(terminals());
    const counts = stateCounts(agents().map((a) => finished(a.status, core[a.address])));
    const loud = loudest(counts);
    const color = at === 0 && loud ? NEON[loud] : ACCENT;
    const inner = width - 20;
    this.slide(tabSpan(WEIGHTS, at, inner, 2, 10), cx);
    const ul = this.ul;

    const gates = shared("rail.gates");
    const rows = Object.values(gates?.projects ?? {}).flat();
    const open = rows.filter((r) => r.kind === "pr").length;
    const red = rows.some((r) => r.tone === "failed");
    const n = (status, sign) => counts[status] > 0
      ? alive(div().id(`n-${status}`).flex_none().text_size(11).text_color(NEON[status]).child(`${sign}${counts[status]}`), status, `n-${status}`, this.still)
      : null;
    const extras = {
      overview: [n("blocked", "◆"), n("working", "●"), n("done", "✓")].filter(Boolean),
      git: [],
      gates: [open ? div().text_size(11).text_color(t.dim).child(String(open)) : null,
        red ? div().text_size(11).text_color(NEON.blocked).child("✗") : null].filter(Boolean),
      issues: this.issues.unread.length ? [this.unreadBadge(this.issues.unread.length)] : [],
    };
    const tabs = SIDE_TABS.map((tab, i) => {
      const on = i === at;
      return h_flex().id(`side-tab-${tab.child}`).h(34).rounded(7).gap(5)
        .items_center().justify_center().cursor_pointer()
        .hover((s) => s.bg(t.hover))
        .tooltip(tab.child === "issues" && this.issues.unread.length ? `${tab.label}: ${this.issues.unread.length} new to you` : tab.label)
        .on_click(() => run("layout.select", { stack: STACK_ID, child: tab.child }))
        .child(svg(tab.icon).size(15).flex_none().text_color(on ? t.foreground : t.dim))
        .children(extras[tab.child] ?? []);
    });
    // flex weights: «Обзор» 1.6, the rest 1 (GPUI has flex_grow but no weight, so the widths are set)
    const free = inner - 2 * (SIDE_TABS.length - 1);
    const sized = tabs.map((el, i) => el.w((free * WEIGHTS[i]) / WEIGHTS.reduce((a, b) => a + b, 0)).flex_none());
    const glow = div().id("ul").absolute().left(ul.left).top(RAIL_H - 2).w(ul.width).h(2)
      .child(div().absolute().left(-3).top(-4).w(ul.width + 6).h(10).rounded(5).bg(`${color}1c`))
      .child(div().absolute().left(-1).top(-2).w(ul.width + 2).h(6).rounded(3).bg(`${color}40`))
      .child(div().absolute().left(0).top(0).w(ul.width).h(2).rounded(1).bg(color));
    const line = at === 0 && loud ? alive(glow, loud, "ul-life", this.still, { w: ul.width, h: 2 }) : glow;
    return v_flex().id("side-tabs").size_full().px(10)
      .child(h_flex().relative().h(RAIL_H).flex_none().gap(2).items_center().children(sized).child(line))
      .child(h_flex().h(26).flex_none().px(4).gap(8).items_center().border_t(1).border_color("#ffffff10").text_size(12)
        .child(div().flex_none().font_semibold().text_size(13).text_color(t.foreground).child(SIDE_TABS[at].label))
        .child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(this.note(at, counts, rows, open)))
        .when(SIDE_TABS[at].child === "overview", (el) => el.child(this.plus(t))));
  }

  // the red count of new issues beside the Issues icon: a small pill, as an app's unread badge
  unreadBadge(n) {
    return div().flex_none().h(15).min_w(15).px(4).rounded(8).bg(NEON.blocked).flex().items_center().justify_center()
      .text_size(10).font_semibold().text_color("#ffffff").child(n > 99 ? "99+" : String(n));
  }

  // «+» beside «Overview»: a new space with a terminal in the home folder (~); it shows up as a lane.
  plus(t) {
    return h_flex().id("new-terminal").size(22).flex_none().rounded(6).items_center().justify_center().cursor_pointer()
      .text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground))
      .tooltip("New terminal in ~")
      .on_click(() => run("space.new", { folder: home() }))
      .child(svg("mods/workspace-chrome/plus.svg").size(14));
  }

  note(at, counts, rows, open) {
    const id = SIDE_TABS[at].child;
    if (id === "overview") {
      const subs = Object.values(shared("rail.subs") ?? {}).reduce((n, k) => n + k, 0);
      return stateLine(counts, subs);
    }
    if (id === "git") {
      const b = spaces().find((s) => s.active)?.branch;
      return b ? `⎇ ${b}` : "";
    }
    if (id === "issues") {
      const { open, unread } = this.issues;
      const board = shared("rail.issueboard"); // the Issues tab's own line and keys, once it has loaded
      const fresh = board ? unread.filter((k) => board.keys?.includes(k)).length : unread.length; // new in what the tab shows
      return [board?.note ?? (open ? `${open} open` : ""), fresh ? `${fresh} new` : null].filter(Boolean).join(" · ");
    }
    // the PRs tab's own line (its repo picker, lib/pr-board.js summary), once it has loaded
    const board = shared("rail.prboard");
    if (board?.note) return board.note;
    const red = Object.entries(shared("rail.gates")?.projects ?? {})
      .filter(([, rs]) => rs.some((r) => r.kind === "ci" && r.tone === "failed")).map(([k]) => this.cfg?.projects?.[k]?.name ?? k);
    const merged = rows.filter((r) => r.kind === "merged").length;
    // short, so it fits beside «PRs» in 300 px (O4)
    const redText = red.length === 1 ? `${red[0]} main red` : red.length ? `main red ×${red.length}` : null;
    return [open ? `${open} open` : "nothing open", redText, merged ? `${merged} merged` : null]
      .filter(Boolean).join(" · ");
  }

  // The underline slides to its new tab in NEON_MOTION.slide ms (eased); the first draw puts it in place.
  slide(target, cx) {
    if (!this.ul || this.still) {
      this.ul = target;
      return;
    }
    const same = (a, b) => Math.abs(a.left - b.left) < 0.5 && Math.abs(a.width - b.width) < 0.5;
    if (same(this.ul, target) || (this.sliding && same(this.sliding, target))) return;
    const from = { ...this.ul };
    this.sliding = target;
    const token = (this.slideToken = (this.slideToken ?? 0) + 1);
    cx.spawn(async (cx) => {
      const steps = 14;
      for (let i = 1; i <= steps; i++) {
        await cx.sleep(NEON_MOTION.slide / steps);
        if (token !== this.slideToken) return;
        const k = ease(i / steps);
        this.ul = { left: from.left + (target.left - from.left) * k, width: from.width + (target.width - from.width) * k };
        cx.notify();
      }
      this.sliding = null;
    });
  }
}
