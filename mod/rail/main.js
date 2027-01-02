// Рельс: the views behind the left sidebar's tabs, chosen by props.view:
//   "overview" — O4 «Lanes»: a lane per space (⌃N, its panes in neon; click opens, drop joins), the space on screen
//                with its agents and subagents as tiles, and the waiting frame pinned under them;
//   "git"      — branch graph with avatars (stage v7, tabs/git.js; props.full in a tab of its own, ⌘⇧G);
//   "gates"    — PR / CI per project (stage v5, N5 look), from shared("rail.gates") that side-tabs fills;
//   "issues"   — the chosen repos' open issues that concern you (tabs/issues.js, built on the PRs tab).

import { Background, PathBuilder, View, div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { agents, checking, closeOverlay, terminals, exec, focused as focusedNow, home, layout, notify, openOverlay, panes, props, readTextFile, run, setShared, shared, spaces, theme } from "herdr";
import { CONFIG_PATH, LOCAL_CONFIG_PATH, loadConfig } from "./lib/config.js";
import { buildOverview, coreStatuses } from "./lib/agents.js";
import { loadSessions, loadStates } from "./lib/live.js";
import { loadNext } from "./lib/vault.js";
import { GLYPH as GATE_GLYPH, shortGates } from "./lib/gates.js";
import { GitTab } from "./tabs/git.js";
import { PrsTab } from "./tabs/prs.js";
import { IssuesTab } from "./tabs/issues.js";
import { loadHigh } from "./lib/load.js";
import { freshness } from "./lib/freshness.js";
import { PROJECT_COLORS, doubleOrder, doublesOf } from "./lib/double.js";
import { findNode } from "./lib/layout.js";
import { ACTIVE, ACTIVE_SOFT } from "./lib/look.js";
import { CORAL, CORAL_LIGHT, MOTION, NEON, NEON_MOTION, TONE, ease, ignite, paneMap, runGait, spaceTitle, tabTitle } from "./lib/deck.js";
import { alive, core, neonEdge, neonGlyph, startFlicker } from "./lib/neon-view.js";
import { dropZone, mergeJob, runMerge, shownTab } from "./lib/merge.js";
import { STACK_ID } from "./lib/layout.js";

const REFRESH_MS = 2000;
const NARROW_PX = 160; // below this the sidebar is a folded rail (as in sheet-side)
const VAULT_MS = 60000;
const GLYPH = { blocked: "◆", working: "●", done: "✓", idle: "○" };
// Native animation (no timer redraws): Herdr cycles the text itself and stops when hidden.
const SPIN = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
const SPIN_MS = 90;
const DECK = "mods/rail/deck/";
const FRAME_H = 94;
const FRAME_PLATE = "#1a1517"; // coral 6 % over the sidebar, opaque: it hides the spinning wedge inside the border

export function ago(mins) {
  if (mins === null || mins === undefined) return "";
  if (mins < 60) return `${mins}m`;
  if (mins < 1440) return `${Math.floor(mins / 60)}h`;
  return `${Math.floor(mins / 1440)}d`;
}

export default class Rail extends View {
  init(_props, cx) {
    this.view = props()?.view ?? "overview";
    this.cfg = null;
    this.error = null;
    this.sessions = {};
    this.states = {};
    this.next = {};
    this.handle = cx.focus_handle();
    // Both survive the view being rebuilt (a layout change rebuilds every block): localStorage, keyed by the wait's `since`.
    this.later = new Map(this.stored("deck.later")); // terminal → `since` of the wait it was put off for
    this.seen = new Map(this.stored("deck.seen")); // terminal → `since` of the wait whose frame already lit up
    this.lit = new Map(); // terminal → ignition progress 0..1 in this view
    this.still = false; // macOS «Reduce motion»
    if (!checking()) {
      cx.spawn(async () => {
        try {
          const r = await exec("defaults", ["read", "com.apple.universalaccess", "reduceMotion"], { timeout: 3000 });
          this.still = r.stdout.trim() === "1";
        } catch {}
      });
    }
    if (this.view === "git") this.git = new GitTab(this);
    if (this.view === "gates") this.prs = new PrsTab(this);
    if (this.view === "issues") this.prs = new IssuesTab(this); // the same picker and cards: tabs/issues.js
    if (this.view === "menu") {
      this.at = 0;
      this.arm = null; // the item that asks for a second click (End terminal)
      this.handle.focus();
    }
    if (checking()) return;
    if (this.view === "overview") startFlicker(cx, { active: () => agents().some((a) => a.status === "working"), still: () => this.still });
    cx.spawn(async (cx) => {
      try {
        const base = await readTextFile(`${home()}/${CONFIG_PATH}`);
        const local = await readTextFile(`${home()}/${LOCAL_CONFIG_PATH}`);
        this.cfg = loadConfig(base, local, home());
      } catch (e) {
        this.error = e.message;
      }
      if (this.git && this.cfg) this.git.start(this.cfg, cx);
      if (this.prs && this.cfg) this.prs.start(this.cfg, cx);
      if (this.view !== "overview") return cx.notify(); // git, gates: their own data
      this.refresh(cx);
      this.reloadVault(cx);
    });
    if (this.view !== "overview") return;
    cx.timer.every(REFRESH_MS, (cx) => this.refresh(cx));
    cx.timer.every(VAULT_MS, (cx) => this.reloadVault(cx));
  }

  stored(key) {
    try {
      return Object.entries(JSON.parse(localStorage.getItem(key) ?? "{}"));
    } catch {
      return [];
    }
  }

  store(key, map) {
    localStorage.setItem(key, JSON.stringify(Object.fromEntries(map)));
  }

  reloadVault(cx) {
    if (!this.cfg) return;
    cx.spawn(async (cx) => {
      const next = await loadNext(this.cfg);
      for (const p of Object.values(this.cfg.projects)) {
        const n = next[p.key];
        if (!n?.file) continue;
        try {
          const repo = p.repos?.length ? `${p.folder}/${p.repos[0]}` : p.folder;
          const st = await exec("stat", ["-f", "%m", n.file], { timeout: 5000 });
          const mtimeSec = Number(st.stdout.trim());
          const rl = await exec("git", ["rev-list", "--count", `--since=@${mtimeSec}`, "origin/main"], { cwd: repo, timeout: 10000 });
          n.fresh = freshness({ mtimeSec, commitsAfter: rl.code === 0 ? Number(rl.stdout.trim()) : null, nowSec: Date.now() / 1000 });
        } catch {}
      }
      this.next = next;
      cx.notify();
    });
  }

  refresh(cx) {
    if (!this.cfg) return;
    cx.spawn(async (cx) => {
      this.sessions = await loadSessions();
      this.states = await loadStates(this.sessions, agents().map((a) => a.address));
      // running subagents per agent, for the tab rail's title line (side-tabs)
      const subs = {};
      for (const g of this.model().groups) for (const r of g.rows) if (r.subs.length) subs[r.terminal] = r.subs.length;
      const sj = JSON.stringify(subs);
      if (sj !== this.subsShared) {
        this.subsShared = sj;
        setShared("rail.subs", subs);
      }
      cx.notify();
    });
  }

  // Agent states in the N5 neon: working orange, done green, waiting coral (lib/deck.js NEON).
  color(t, status) {
    return { blocked: NEON.blocked, working: NEON.working, done: NEON.done, idle: t.dim }[status] ?? t.dim;
  }

  waitingRow(t, r) {
    return v_flex().id(`wait-${r.terminal}`).px(16).py(5).gap(1).cursor_pointer().hover((s) => s.bg(t.hover))
      .on_click(() => run("agent.focus", { terminal: r.terminal }))
      .child(h_flex().gap(6).text_color(t.blocked).font_medium()
        .child("◆").child(div().min_w(0).truncate().child(`${r.projectName} · ${r.where} · ${ago(r.mins)}`)))
      .when(Boolean(r.action), (el) => el.child(div().pl(16).min_w(0).truncate().text_color(t.muted).child(r.action)));
  }

  agentRow(t, r) {
    const lit = r.status === "working" || r.status === "done";
    return h_flex().id(`agent-${r.terminal}`).relative().h(22).px(12).gap(6).items_center()
      .when(lit, (el) => el.child(alive(div().id(`edge-${r.terminal}`).absolute().left(4).top(5).w(2).h(12).rounded(1)
        .bg(this.color(t, r.status)), r.status, `edge-${r.terminal}`, this.still, { w: 12, h: 22 })))
      .child(neonGlyph(r.status, `glyph-${r.terminal}`, { deck: DECK, still: this.still }))
      .child(div().w(110).flex_none().min_w(0).truncate().text_color(r.status === "idle" ? t.muted : t.foreground).child(r.where))
      .child(div().w(30).flex_none().text_right().text_color(t.dim).child(ago(r.mins)))
      .child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(r.action));
  }

  // A running subagent, indented under its agent (the hook removes it when it stops, so every row
  // here is at work and spins).
  subRow(t, r, s) {
    const p = s.progress;
    const boxes = p && p.n > 0 && p.n <= 12 ? "▪".repeat(Math.min(p.k, p.n)) + "▫".repeat(Math.max(0, p.n - p.k)) : "";
    return h_flex().id(`sub-${r.terminal}-${s.id}`).h(18).pl(30).pr(12).gap(6).items_center().text_size(11.5).text_color(t.dim)
      .child(div().flex_none().text_color(t.dim).child("↳"))
      .child(div().id(`sub-spin-${s.id}`).w(10).flex_none().text_color(NEON.working).frames(SPIN, SPIN_MS).child(SPIN[0]))
      .child(div().flex_none().max_w(90).truncate().text_color(t.muted).child(s.type || "agent"))
      .child(div().flex_1().min_w(0).truncate().child(p?.step || s.task || s.action))
      .when(Boolean(p), (el) => el.child(div().flex_none().text_color(NEON.working).child(`${boxes} ${p.k}/${p.n}`)));
  }

  // mark: the ring color of the project mark (a single-project card shows it in its head), or false.
  groupHeader(t, g, mark = false, key = null) {
    const counts = ["blocked", "working", "done", "idle"].filter((s) => g.counts[s])
      .map((s) => alive(div().id(`gc-${g.key}-${s}`).flex_none().text_color(this.color(t, s)).child(`${GLYPH[s]}${g.counts[s]}`), s, `gc-${g.key}-${s}`, this.still));
    const n = this.next[g.key];
    const head = h_flex().id(`ghead-${g.key}`).h(mark ? 30 : 24).mt(mark ? 2 : 4).px(12).items_center().justify_between()
      .child(h_flex().gap(7).items_center().min_w(0)
        .when(Boolean(mark), (el) => el.child(this.marks(t, [g], mark)))
        .child(div().min_w(0).truncate().font_medium()
          .text_size(mark ? 12.5 : 11.5).text_color(mark ? t.foreground : g.rows.length ? t.muted : t.dim).child(g.name)))
      .child(h_flex().gap(6).text_size(11.5)
        .when(Boolean(n?.plan), (el) => el.child(div().text_color(t.dim).child(`${n.plan.done}/${n.plan.total}`)))
        .children(shortGates(this.gates()?.projects?.[g.key] ?? []).map((x) => div().text_color(this.tone(t, x.tone)).child(x.text)))
        .children(counts)
        .when(Boolean(key), (el) => el.child(this.kbd(t, key))));
    const load = shared("rail.load");
    const busy = g.key === "aio" && loadHigh(load)
      ? div().mx(12).text_size(11.5).text_color(t.ansi3).child(`load ${Number(load).toFixed(0)} — AIO verify will wait`)
      : null;
    if (!n) return busy ? v_flex().child(head).child(busy) : head;
    // «дальше»: two lines at most, clipped (the text box wraps; the height cuts the third line)
    const nextText = n.missing ? "no data: handoff" : `→ ${n.next}`;
    return v_flex().child(head)
      .child(div().id(`next-${g.key}`).mx(12).mb(2).max_h(34).overflow_hidden().text_size(11.5)
        .text_color(t.dim).child(nextText))
      .when(Boolean(n.fresh), (el) => el.child(div().mx(12).mb(2).text_size(11).text_color(n.fresh.warn ? t.ansi3 : t.dim)
        .child(n.fresh.text)))
      .when(busy !== null, (el) => el.child(busy));
  }

  gates() {
    return shared("rail.gates") ?? null;
  }

  tone(t, tone) {
    return { done: t.done, working: t.working, blocked: t.blocked, failed: t.ansi1, dim: t.dim }[tone] ?? t.dim;
  }

  gatesView(t) {
    const g = this.gates();
    if (!g) return [div().px(16).py(12).text_color(t.dim).child("no data: gh (first poll)")];
    const out = [];
    for (const p of Object.values(this.cfg?.projects ?? {})) {
      const rows = g.projects[p.key] ?? [];
      out.push(div().h(26).mt(4).px(16).flex().items_center().text_size(11.5).font_medium().text_color(t.muted).child(p.name));
      if (!rows.length) out.push(div().px(16).h(20).text_color(t.dim).child("no open PRs"));
      rows.forEach((r, i) => {
        out.push(h_flex().id(`gate-${p.key}-${i}`).h(22).px(16).gap(6).items_center()
          .when(Boolean(r.url), (el) => el.cursor_pointer().hover((s) => s.bg(t.hover))
            .on_click(() => exec("open", [r.url], { timeout: 5000 }).catch(() => null)))
          .child(div().w(12).flex_none().text_color(this.tone(t, r.tone)).child(GATE_GLYPH[r.tone]))
          .child(div().flex_none().text_color(t.foreground).child(r.label))
          .child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(r.title))
          .child(div().flex_none().text_size(11.5).text_color(this.tone(t, r.tone)).child(r.word)));
      });
    }
    const wt = shared("rail.worktrees");
    if (wt?.rows?.length) {
      out.push(div().h(26).mt(10).px(16).flex().items_center().text_size(11.5).font_medium().text_color(t.muted).child("Worktree"));
      wt.rows.forEach((w, i) => {
        out.push(h_flex().id(`wt-${i}`).h(22).px(16).gap(6).items_center().cursor_pointer().hover((s) => s.bg(t.hover))
          .tooltip(`${w.path} — open a terminal here`)
          .on_click(() => run("tab.new", { name: w.name, folder: w.path }))
          .child(div().flex_none().text_size(11.5).text_color(t.dim).child(w.project))
          .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).child(w.name))
          .child(div().flex_none().text_size(11.5).text_color(w.warn ? t.ansi3 : t.dim).child(w.text)));
      });
    }
    const secs = Math.max(0, Math.round((Date.now() - g.ts) / 1000));
    out.push(div().px(16).pt(10).text_size(11).text_color(t.dim).child(`gh every 60 s · updated ${secs} s ago`));
    return out;
  }

  // O4 «Lanes» (canvas sketch O4-lanes; the Spaces tab is gone, its spaces live here): a lane per space in Spaces
  // order — ⌃N, marks, name, then the panes of the tab it shows as a strip, agents in their neon and a tick for a
  // running subagent; a click goes to the space, a lane dropped on the middle of another joins them (lib/merge.js),
  // on an edge reorders. Under the lanes, the space on screen in detail: a tile per agent and its subagents.
  overview(t, cx = null) {
    if (this.error) return [div().px(16).py(12).text_color(t.blocked).child(this.error)];
    if (!this.cfg) return [];
    const o = this.model();
    const rows = Object.fromEntries(o.groups.flatMap((g) => g.rows.map((r) => [r.terminal, r])));
    const all = spaces();
    const W = findNode(layout(), "sidebar")?.size?.px ?? 300;
    const lanes = v_flex().id("lanes").flex_none().px(8).gap(1)
      .on_window_mouse_up("left", (_e, cx) => {
        // let go outside every lane: the drag ends with nothing done. Deferred, so a lane's own mouse-up (click,
        // join, reorder) always runs first, whichever order the two arrive in.
        const drag = this.pressed;
        if (drag == null) return;
        cx.spawn(async (cx) => {
          await cx.sleep(60);
          if (this.pressed !== drag) return;
          this.pressed = null;
          this.over = null;
          this.zone = null;
          cx.notify();
        });
      })
      .children(all.map((s, i) => this.lane(t, s, i, rows, W)));
    const isOn = this.activeTest();
    const here = this.sections(o).filter(isOn);
    const space = all.find((s) => s.active) ?? null;
    return [lanes, this.detail(t, here, space, all.indexOf(space), W)];
  }

  // One space on one line. The strip is the tab it shows: a segment per pane (agents lit by state, shells quiet).
  lane(t, s, i, rows, W) {
    const key = i < 9 ? `⌃${i + 1}` : null;
    const projects = (shared("rail.spaces") ?? {})[s.id] ?? [];
    const named = projects.filter((p) => !String(p.key).startsWith("agent:"));
    const name = spaceTitle(s, named.map((p) => p.name));
    const mark = this.spaceMark(t, s, i, t.chrome ?? "#101114");
    const tab = shownTab(s);
    const map = tab ? paneMap(panes(), tab.id, coreStatuses(terminals())) : [];
    const stripW = W - 16 - 16 - 26 - 124 - 2 * 8; // lane: outer px, own px, ⌃N, mark + name, gaps
    const n = Math.max(1, map.length);
    const RING = 3; // neonEdge's outer ring: the strip keeps that much room so the glow is not clipped
    const segW = Math.max(6, (stripW - 2 * RING - 3 * (n - 1)) / n);
    const SEG = 10;
    const seg = (p) => {
      const st = p.kind === "agent" ? p.status : null;
      const id = `ln-${p.pane}`;
      const subs = p.terminal ? rows[p.terminal]?.subs?.length ?? 0 : 0;
      const fill = st === "blocked" ? "#1a1517" : st ? (t.popover ?? "#25272b") : "#2a2c30";
      const el = div().id(id).relative().w(segW).h(SEG).flex_none().rounded(3).bg(fill);
      // inside the plate (1 px in): the tick of a running subagent
      const tick = subs > 0 ? core(div().id(`${id}-sub`).absolute().left(segW - 7).top(1).w(3).h(SEG - 4).rounded(2)
        .bg(NEON.working), "working", this.still) : null;
      const content = div().relative().w(segW - 2).h(SEG - 2).when(tick !== null, (x) => x.child(tick));
      const edge = st ? neonEdge(st, id, segW, SEG, 3, this.still, { deck: DECK, content, gait: this.gait(p.terminal) }) : null;
      return el.child(edge ?? div().absolute().left(1).top(1).child(content));
    };
    const drag = this.pressed ?? null;
    const target = drag !== null && drag !== s.id && this.over === s.id;
    const accent = t.accent ?? "#96b2d7";
    return h_flex().id(`lane-${s.id}`).relative().h(30).flex_none().px(8).gap(8).items_center().rounded(7)
      .when(s.active, (el) => el.bg(t.surface).child(div().absolute().left(0).top(7).w(2).h(16).rounded(1).bg(ACTIVE)))
      .when(!s.active, (el) => el.hover((x) => x.bg(t.hover)))
      .when(drag === s.id && this.over !== s.id, (el) => el.opacity(0.5))
      .when(target && this.zone === "merge", (el) => el.border_1().border_color(accent))
      .when(target && this.zone !== "merge", (el) => el.child(div().absolute().left(0).right(0).h(2).bg(accent)
        .when(this.zone === "after", (l) => l.bottom(0)).when(this.zone === "before", (l) => l.top(0))))
      .cursor_pointer()
      .tooltip(`${name}${key ? ` · ${key}` : ""}\nclick: open · double-click: rename · drop on another space: join`)
      .on_mouse_down("right", (_e, cx) => {
        cx.stop_propagation();
        this.openMenu({ menu: "space", space: s.id });
      })
      .on_mouse_down("left", (e) => {
        if (e.click_count === 2) {
          // double-click: Herdr asks for the new name ("" gives its own name back)
          this.pressed = null;
          this.over = null;
          this.zone = null;
          run("space.rename", { id: s.id });
          return;
        }
        this.pressed = s.id;
        this.over = s.id;
        this.zone = null;
      })
      .on_mouse_move((e, cx) => {
        if (this.pressed == null) return;
        const source = spaces().find((x) => x.id === this.pressed);
        const over = source && (source.machine ?? null) === (s.machine ?? null) ? s.id : null;
        const zone = over === null ? null : dropZone(e.local_position?.y, e.bounds?.height);
        if (this.over !== over || this.zone !== zone) {
          this.over = over;
          this.zone = zone;
          cx.notify();
        }
      })
      .on_mouse_up("left", (_e, cx) => {
        const from = this.pressed;
        const over = this.over;
        const zone = this.zone;
        this.pressed = null;
        this.over = null;
        this.zone = null;
        if (from != null && over === s.id && from !== s.id) {
          const now = spaces();
          const index = now.findIndex((x) => x.id === s.id);
          const fromAt = now.findIndex((x) => x.id === from);
          if (zone === "merge") this.join(from, s.id, cx);
          else if (index !== -1) run("space.move", { id: from, index: (fromAt < index ? index : index + 1) + (zone === "after" ? 1 : 0) });
        } else if (from === s.id) run("space.select", { id: s.id });
        cx.notify();
      })
      .child(key ? this.kbd(t, key) : div().w(22).flex_none())
      .child(h_flex().w(124).flex_none().min_w(0).gap(6).items_center().overflow_hidden()
        .child(mark)
        .child(div().flex_1().min_w(0).truncate().text_size(12).font_semibold()
          .text_color(s.active || map.some((p) => p.kind === "agent") ? t.foreground : t.muted).child(name)))
      .child(h_flex().w(stripW).h(SEG + 2 * RING).px(RING).flex_none().gap(3).items_center().overflow_hidden().children(map.map(seg)));
  }

  // A space's marks, the same in its lane and in the detail head.
  spaceMark(t, s, i, ring) {
    const projects = (shared("rail.spaces") ?? {})[s.id] ?? [];
    return projects.length
      ? this.marks(t, projects.slice(0, 2).map((p) => ({ key: p.key, name: p.name, color: p.color })), ring).ml(-2)
      : this.projectMark(t, null, s.name, 14, PROJECT_COLORS[i % PROJECT_COLORS.length]);
  }

  // The space on screen: its head, a tile per agent, each running subagent under its agent.
  detail(t, secs, space, index, W) {
    const rows = secs.flatMap((sec) => sec.groups.flatMap((g) => g.rows.map((r) => ({ r, g }))));
    const groups = secs.flatMap((sec) => sec.groups);
    const named = groups.filter((g) => !String(g.key).startsWith("agent:") && !String(g.key).startsWith("space:"));
    const name = spaceTitle(space, named.map((g) => g.name));
    const red = groups.some((g) => (this.gates()?.projects?.[g.key] ?? []).some((x) => x.kind === "ci" && x.tone === "failed"));
    const subs = rows.reduce((n, { r }) => n + r.subs.length, 0);
    const tileW = W - 16 - 20;
    const head = h_flex().h(24).gap(8).items_center()
      .child(space ? this.spaceMark(t, space, index, t.surface) : this.marks(t, groups.slice(0, 2), t.surface))
      .child(div().flex_1().min_w(0).truncate().font_semibold().text_color(t.foreground).child(name))
      .when(red, (el) => el.child(div().flex_none().text_size(12).text_color(NEON.blocked).child("CI ✗")))
      .child(h_flex().flex_none().gap(2).items_center()
        .children(rows.slice(0, 5).map(({ r }) => neonGlyph(r.status, `dg-${r.terminal}`, { deck: DECK, still: this.still, size: 10, spin: false })))
        .when(subs > 0, (el) => el.child(core(div().id("dg-subs").text_size(11).text_color(NEON.working).child(`+${subs}`), "working", this.still))));
    const body = [];
    for (const { r, g } of rows) {
      body.push(this.tile(t, r, g, tileW));
      r.subs.forEach((sub, k) => body.push(this.subTile(t, r, sub, k, tileW - 18)));
    }
    if (!rows.length && space) {
      const tab = shownTab(space);
      const map = tab ? paneMap(panes(), tab.id, coreStatuses(terminals())) : [];
      const shells = map.filter((p) => p.kind === "shell").length;
      const views = map.filter((p) => p.kind === "mod").length;
      const what = [shells ? `${shells} shell${shells === 1 ? "" : "s"}` : null, views ? `${views} view${views === 1 ? "" : "s"}` : null].filter(Boolean).join(" · ");
      body.push(div().h(24).flex().items_center().text_size(12).text_color(t.dim).child(`No agents${what ? ` · ${what}` : ""}`));
    }
    return v_flex().id("here").mx(8).mt(8).p(10).gap(6).rounded(10).bg(t.surface).border_t_1().border_color("#ffffff12")
      .child(head).children(body);
  }

  // A running subagent under its agent: its kind and work so far, what it was asked; the line is working neon.
  subTile(t, r, sub, k, w) {
    const id = `subt-${r.terminal}-${sub.id ?? k}`;
    const H = 34;
    const p = sub.progress;
    const right = p?.n ? `${p.k}/${p.n}` : sub.tools ? `${sub.tools} tools` : "";
    const content = v_flex().w(w - 2).h(H - 2).px(9).justify_center().gap(1)
      .child(h_flex().h(16).line_height("16px").gap(6).items_center().text_size(11.5)
        .child(core(div().id(`${id}-k`).flex_none().text_color(NEON.working).child(`↳ ${sub.type || "agent"}`), "working", this.still))
        .child(div().flex_1())
        .when(Boolean(right), (el) => el.child(div().flex_none().text_color(t.dim).child(right))))
      .child(div().h(15).line_height("15px").min_w(0).truncate().text_size(11).text_color(t.muted).child(p?.step || sub.task || sub.action || ""));
    const edge = neonEdge("working", id, w, H, 7, this.still, { deck: DECK, content, gait: this.gait(`${r.terminal}/${sub.id ?? k}`, r.terminal) });
    return div().id(id).relative().ml(18).w(w).h(H).flex_none().rounded(7).bg("#1d1f23")
      .cursor_pointer().on_click(() => run("agent.focus", { terminal: r.terminal }))
      .tooltip(`${sub.type || "agent"}: ${sub.task || ""}${sub.action ? `\n${sub.action}` : ""}${p?.step ? `\n${p.step}` : ""}`)
      .child(edge ?? div().absolute().left(1).top(1).child(content));
  }

  // An agent's running light: its own start angle and lap (lib/deck.js runGait), from its address and when it started,
  // so a window opened later runs differently. `of`: whose start time (a subagent takes its agent's).
  gait(key, of = key) {
    const created = terminals().find((x) => x.address === of)?.created_ms ?? null;
    return runGait(key, created);
  }

  model() {
    return buildOverview({ now: Date.now(), agents: agents(), panes: panes(), sessions: this.sessions, states: this.states, spaces: spaces(), spaceProjects: shared("rail.spaces"), core: coreStatuses(terminals()) }, this.cfg);
  }

  // ---------------------------------------------------------------- P4 «Deck» (canvas sketch P4-deck)
  // ⌃N of a space: its place in the Spaces list (keys.json ctrl-N → space.select:N).
  keyOf(space) {
    const i = spaces().findIndex((s) => s.id === space);
    return i >= 0 && i < 9 ? `⌃${i + 1}` : null;
  }

  kbd(t, text) {
    return div().flex_none().px(4).h(16).rounded(4).border_1().border_color(t.border).bg(t.hover)
      .text_size(10.5).text_color(t.muted).flex().items_center().child(text);
  }

  breathe(el, from, to, period) {
    return this.still ? el.opacity(to) : el.loop("opacity", { from, to, period, easing: "ease-in-out" });
  }

  // The agents waiting for you, pinned under the deck: a frame each (light running round the border, a breathing
  // coral halo, a neon cursor), Answer = focus its terminal, Later = hide until it waits anew.
  waitArea(t, cx) {
    if (!this.cfg) return null;
    const waiting = this.model().waiting;
    // Made here as well as in init: a hot reload keeps a view made by older code.
    this.later ??= new Map(this.stored("deck.later"));
    this.seen ??= new Map(this.stored("deck.seen"));
    this.lit ??= new Map();
    for (const m of [this.later, this.seen]) {
      for (const [term, since] of m) {
        const r = waiting.find((x) => x.terminal === term);
        if (!r || r.since !== since) m.delete(term);
      }
    }
    const shown = waiting.filter((r) => !this.later.has(r.terminal));
    const snoozed = waiting.filter((r) => this.later.has(r.terminal));
    if (!shown.length && !snoozed.length) return null;
    const w = (findNode(layout(), "sidebar")?.size?.px ?? 300) - 20;
    return v_flex().id("wait-area").flex_none().pt(12).pb(4).gap(10)
      .children(shown.slice(0, 2).map((r) => this.frame(t, r, w, cx)))
      .when(shown.length > 2, (el) => el.child(div().mx(12).text_size(11.5).text_color(t.blocked)
        .child(`◆ ${shown.length - 2} more waiting`)))
      .children(snoozed.map((r) => h_flex().id(`later-${r.terminal}`).mx(10).h(30).px(10).gap(8).items_center().rounded(7)
        .bg(t.surface).text_size(12).text_color(t.muted)
        .child(div().text_color(t.blocked).child("◆"))
        .child(div().flex_none().text_color(t.foreground).child(r.projectName))
        .child(div().flex_1().min_w(0).truncate().child(`${r.where}, later`))
        .child(div().id(`show-${r.terminal}`).flex_none().px(8).py(3).rounded(5).cursor_pointer().text_color(t.accent ?? "#96b2d7")
          .hover((s) => s.bg(t.hover)).on_click((_e, cx) => {
            this.later.delete(r.terminal);
            this.seen.delete(r.terminal); // lights up again
            this.lit.delete(r.terminal);
            this.store("deck.later", this.later);
            cx.notify();
          }).child("Show"))));
  }

  frame(t, r, w, cx) {
    const H = FRAME_H;
    const S = Math.ceil(Math.hypot(w, H)) + 4;
    const term = r.terminal;
    if (!this.lit.has(term)) {
      // Soft ignition over 1.6 s: 0 → .9 → .45 → 1, eased, no hard steps (as the CSS sketch). Once per wait.
      const again = this.seen.get(term) === r.since;
      this.lit.set(term, this.still || again ? 1 : 0);
      this.seen.set(term, r.since);
      this.store("deck.seen", this.seen);
      if (!this.still && !again) {
        cx.spawn(async (cx) => {
          const steps = 40;
          for (let i = 1; i <= steps; i++) {
            await cx.sleep(MOTION.ignite / steps);
            this.lit.set(term, i / steps);
            cx.notify();
          }
        });
      }
    }
    const spinner = (file, color) => {
      const el = svg(`${DECK}${file}`).id(`wf-${term}-${file}`).absolute().left((w - S) / 2).top((H - S) / 2).size(S).text_color(color);
      return this.still ? el : el.spin(MOTION.run);
    };
    const cap = (c) => svg(`${DECK}cap-${c}.svg`).absolute().size(7).text_color(t.chrome ?? "#101114")
      .when(c[0] === "t", (el) => el.top(0)).when(c[0] === "b", (el) => el.top(H - 7))
      .when(c[1] === "l", (el) => el.left(0)).when(c[1] === "r", (el) => el.left(w - 7));
    const wash = PathBuilder.fill().move_to(0, 0).line_to(w - 2, 0).line_to(w - 2, H - 2).line_to(0, H - 2).close().build();
    const washBg = Background.linear_gradient(90, Background.stop(`${CORAL}14`, 0), Background.stop(`${CORAL}00`, 100));
    const halo = this.breathe(div().id(`halo-${term}`).absolute().left(0).top(0).w(w).h(H), 0.4, 1, MOTION.halo)
      .child(div().absolute().left(-9).top(-9).w(w + 18).h(H + 18).rounded(16).bg(`${CORAL}0a`))
      .child(div().absolute().left(-5).top(-5).w(w + 10).h(H + 10).rounded(12).bg(`${CORAL}12`))
      .child(div().absolute().left(-2).top(-2).w(w + 4).h(H + 4).rounded(9).bg(`${CORAL}26`));
    const plate = v_flex().absolute().left(1).top(1).w(w - 2).h(H - 2).rounded(6).bg(FRAME_PLATE).overflow_hidden()
      .child(div().absolute().left(0).top(0).w(w - 2).h(H - 2).child(globalThis.window.paint_path(wash, washBg)))
      .child(v_flex().relative().px(10).py(8).gap(6)
        .child(h_flex().h(18).line_height("18px").gap(6).items_center()
          .child(this.breathe(div().id(`cur-${term}`).flex_none().text_size(12).text_color(CORAL).child("▌"), 0.5, 1, MOTION.cursor))
          .child(this.projectMark(t, r.project, r.projectName ?? "?", 16))
          // A long name (an agent's title) shrinks with an ellipsis; it pushed «waiting 1m» off the frame.
          .child(div().flex_initial().min_w(0).truncate().font_semibold().text_color(t.foreground).child(r.projectName ?? ""))
          .child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(r.where ?? ""))
          .child(div().flex_none().text_size(12).text_color(CORAL).child(`waiting ${ago(r.mins) || "now"}`)))
        .child(div().h(16).line_height("16px").pl(12).min_w(0).truncate().text_color(r.action ? t.foreground : t.muted).child(r.action || "waits for your answer"))
        .child(h_flex().h(28).gap(6)
          .child(h_flex().id(`answer-${term}`).flex_1().h(28).rounded(6).items_center().justify_center().gap(6).cursor_pointer()
            .bg(t.foreground).text_color(t.chrome ?? "#101114").font_semibold()
            .hover((s) => s.opacity(0.9))
            .tooltip("Open its terminal")
            .on_click(() => run("agent.focus", { terminal: term }))
            .child("Answer").child(div().opacity(0.55).font_normal().child("⏎")))
          .child(h_flex().id(`later-btn-${term}`).flex_none().h(28).px(14).rounded(6).items_center().cursor_pointer()
            .bg(t.popover ?? "#25272b").text_color(t.foreground).hover((s) => s.bg(t.raised ?? "#2c2e31"))
            .tooltip("Hide until it waits again")
            .on_click((_e, cx) => {
              this.later.set(term, r.since);
              this.store("deck.later", this.later);
              cx.notify();
            })
            .child("Later"))));
    return div().id(`wf-${term}`).relative().mx(10).w(w).h(H).flex_none()
      .opacity(ignite(this.lit.get(term) ?? 1))
      .child(halo)
      .child(div().absolute().left(0).top(0).w(w).h(H).rounded(7).overflow_hidden().bg(`${CORAL}22`)
        .child(spinner("wedge.svg", CORAL))
        .child(spinner("spark.svg", CORAL_LIGHT))
        .child(plate)
        .children(["tl", "tr", "bl", "br"].map(cap)));
  }

  // The section of the space on screen: its projects (shared "rail.spaces") or an agent that lives in it.
  activeTest() {
    const sp = spaces().find((s) => s.active);
    if (!sp) return () => false;
    const keys = new Set(((shared("rail.spaces") ?? {})[sp.id] ?? []).map((p) => p.key));
    return (sec) => sec.groups.some((g) => keys.has(g.key) || g.rows.some((r) => r.space === sp.id));
  }

  // The space to open from a card's head: the double's own, else the space of its first agent.
  spaceOf(sec) {
    if (sec.d) {
      const keys = sec.groups.map((g) => g.key).join();
      const hit = Object.entries(shared("rail.spaces") ?? {}).find(([, ps]) => ps.length >= 2 && ps.map((p) => p.key).join() === keys);
      if (hit) return hit[0];
    }
    const fromAgent = sec.groups.flatMap((g) => g.rows).find((r) => r.space)?.space;
    if (fromAgent) return fromAgent;
    // No agent: a space working in this project (one of its own first, then a shared one).
    const key = sec.groups[0].key;
    const all = Object.entries(shared("rail.spaces") ?? {}).filter(([, ps]) => ps.some((p) => p.key === key));
    return (all.find(([, ps]) => ps.length === 1) ?? all[0])?.[0] ?? null;
  }

  // One agent as a tile: 46 px, its neon edge (working flickers orange, done breathes green, waiting coral).
  tile(t, r, g, w) {
    const id = `tile-${r.terminal}`;
    const H = 46;
    const name = String(g.key).startsWith("agent:") || String(g.key).startsWith("space:") ? g.name : r.where;
    const word = { working: "working", done: "done", blocked: "waits for you", idle: "idle" }[r.status] ?? r.status;
    const subs = r.subs.length ? ` · +${r.subs.length} sub` : "";
    const tip = `${r.where}${r.action ? `\n${r.action}` : ""}${r.subs.map((s) => `\n↳ ${s.type || "agent"}: ${s.progress?.step || s.task || s.action}`).join("")}`;
    const fill = r.status === "blocked" ? "#1a1517" : t.popover ?? "#25272b";
    const content = v_flex().w(w - 2).h(H - 2).px(9).justify_center().gap(3)
      .child(div().h(18).line_height("18px").min_w(0).truncate().text_color(t.foreground).child(name ?? ""))
      .child(h_flex().h(17).line_height("17px").gap(6).items_center().text_size(12).min_w(0)
        .child(alive(div().id(`${id}-w`).flex_none().text_color(this.color(t, r.status))
          .child(`${GLYPH[r.status] ?? "·"} ${word}`), r.status, `${id}-w`, this.still))
        .child(div().flex_none().text_color(t.dim).child(`${ago(r.mins)}${subs}`))
        .when(Boolean(r.action), (el) => el.child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(r.action))));
    const edge = neonEdge(r.status, id, w, H, 8, this.still, { deck: DECK, content, gait: this.gait(r.terminal) });
    return div().id(id).relative().w(w).h(H).flex_none().rounded(8)
      .bg(fill)
      .on_mouse_down("right", (_e, cx) => {
        cx.stop_propagation();
        this.openMenu({ menu: "agent", terminal: r.terminal, space: r.space ?? null });
      })
      .cursor_pointer().hover((s) => s.bg(t.raised ?? "#2c2e31"))
      .tooltip(tip)
      .on_click(() => run("agent.focus", { terminal: r.terminal }))
      .child(edge ?? div().absolute().left(1).top(1).child(content));
  }

  // Groups in display order: a «двойной» space (lib/double.js) brings its projects together → { d, groups }.
  sections(o) {
    const doubles = doublesOf(shared("rail.spaces"));
    const byKey = Object.fromEntries(o.groups.map((g) => [g.key, g]));
    const placed = new Set();
    const out = [];
    for (const k of doubleOrder(o.groups.map((g) => g.key), doubles)) {
      if (placed.has(k)) continue;
      const d = Object.values(doubles).find((ps) => ps.some((p) => p.key === k));
      const keys = d ? d.map((p) => p.key).filter((x) => byKey[x] && !placed.has(x)) : [k];
      keys.forEach((x) => placed.add(x));
      out.push(d && keys.length >= 2 ? { d, groups: keys.map((x) => byKey[x]) } : { d: null, groups: [byKey[k]] });
    }
    return out;
  }

  join(from, into, cx) {
    if (this.merging) return;
    const all = spaces();
    const job = mergeJob(all, panes(), shownTab(all.find((s) => s.id === from))?.id, shownTab(all.find((s) => s.id === into))?.id);
    if (!job) return;
    this.merging = runMerge(job, {
      timer: cx.timer,
      run,
      read: () => ({ spaces: spaces(), panes: panes(), focused: focusedNow() }),
      done: (error) => {
        this.merging = null;
        if (error) notify({ title: "Merge", body: error, level: "error" });
      },
    });
  }

  // ---------------------------------------------------------------- N5 PRs: open PRs as stage tracks, a red main, today's merges
  stageTrack(t, id, stages) {
    const tone = { ok: TONE.ok, run: NEON.working, bad: NEON.blocked, wait: TONE.warn, off: null };
    const out = [];
    stages.forEach((st, j) => {
      const c = tone[st.state];
      const dot = div().size(8).rounded(4).bg(c ?? "#ffffff14");
      const lit = c ? div().relative().size(8).flex_none()
        .child(div().absolute().left(-3).top(-3).size(14).rounded(7).bg(`${c}33`)).child(dot.absolute().left(0).top(0)) : dot;
      const live = st.state === "run" ? alive(lit.id(`${id}-st${j}`), "working", `${id}-st${j}`, this.still) : lit;
      out.push(v_flex().flex_none().gap(4).child(live)
        .child(div().text_size(11).text_color(c ? t.foreground : t.dim).child(st.name)));
      if (j < stages.length - 1) {
        out.push(div().flex_1().h(2).mt(3).mx(4).rounded(1).bg(c && tone[stages[j + 1].state] ? `${c}66` : "#ffffff10"));
      }
    });
    return h_flex().items_start().children(out);
  }

  gatesDeck(t) {
    const g = this.gates();
    if (!g) return [div().px(16).py(12).text_color(t.dim).child("no data: gh (first poll)")];
    const projects = Object.values(this.cfg?.projects ?? {});
    const rowsOf = (p) => g.projects[p.key] ?? [];
    const mark = (p) => this.projectMark(t, p.key, p.name, 18);
    const section = (label, n) => h_flex().h(22).mt(6).px(12).flex_none().justify_between().text_size(12).text_color(t.dim)
      .child(label).child(n === null ? "" : String(n));
    const out = [];
    const open = projects.flatMap((p) => rowsOf(p).filter((r) => r.kind === "pr").map((r) => ({ p, r })));
    out.push(section("Open", open.length));
    if (!open.length) out.push(div().px(12).h(22).text_size(12).text_color(t.dim).child("nothing open"));
    open.forEach(({ p, r }, i) => {
      const id = `pr-${p.key}-${i}`;
      const opened = this.prOpen === id;
      const mergeable = r.mergeable === "MERGEABLE" && r.word === "needs review";
      const wordColor = { done: TONE.ok, working: NEON.working, blocked: TONE.warn, failed: NEON.blocked, dim: t.dim }[r.tone] ?? t.dim;
      const ago_ = r.updated ? ago(Math.round((Date.now() - Date.parse(r.updated)) / 60000)) : "";
      out.push(v_flex().id(id).mx(8).mt(6).px(12).py(10).gap(8).rounded(10).bg(t.surface).border_t_1().border_color("#ffffff12")
        .cursor_pointer().hover((s) => s.bg(t.hover))
        .tooltip(r.url ? "click: details · double-click: open on GitHub" : "")
        .on_click((e, cx) => {
          if (e?.click_count === 2 && r.url) exec("open", [r.url], { timeout: 5000 }).catch(() => null);
          else this.prOpen = opened ? null : id;
          cx.notify();
        })
        .child(h_flex().gap(8).items_center().child(mark(p))
          .child(div().flex_none().font_semibold().text_color(t.foreground).child(p.name))
          .child(div().flex_none().text_color(t.muted).child(r.label))
          .child(div().flex_1())
          .child(div().flex_none().text_size(12).text_color(mergeable ? TONE.ok : wordColor).child(mergeable ? "mergeable" : r.word)))
        .child(div().text_size(12).text_color(t.foreground).child(r.title ?? ""))
        .when(Array.isArray(r.stages), (el) => el.child(this.stageTrack(t, id, r.stages)))
        .when(opened, (el) => el.child(v_flex().gap(3).text_size(12).text_color(t.muted)
          .when(Boolean(r.branch), (x) => x.child(div().truncate().child(`⎇ ${r.branch}`)))
          .child(div().child([r.plus !== null ? `+${r.plus} −${r.minus}` : null, r.checks ? `${r.checks} checks` : "no checks set up",
            r.review ? r.review.toLowerCase().replace("_", " ") : "no review yet", ago_ ? `${ago_} ago` : null].filter(Boolean).join(" · ")))
          .when(Boolean(r.url), (x) => x.child(h_flex().id(`${id}-gh`).mt(2).text_color("#96b2d7").cursor_pointer()
            .on_click(() => exec("open", [r.url], { timeout: 5000 }).catch(() => null)).child("Open on GitHub"))))));
    });
    const ci = projects.flatMap((p) => rowsOf(p).filter((r) => r.kind === "ci").map((r) => ({ p, r })));
    if (ci.length) out.push(section("Main", null));
    ci.forEach(({ p, r }, i) => {
      const bad = r.tone === "failed";
      const id = `ci-${p.key}-${i}`;
      const c = { done: TONE.ok, working: NEON.working, failed: NEON.blocked }[r.tone] ?? t.dim;
      const word = bad ? (r.failedRuns > 1 ? `CI ✗ ×${r.failedRuns}` : "CI ✗") : r.tone === "done" ? "CI ✓" : r.word || "CI";
      const card = v_flex().id(id).relative().mx(8).mt(6).px(12).py(10).gap(6).rounded(10).bg(t.surface)
        .when(Boolean(r.url), (el) => el.cursor_pointer().hover((s) => s.bg(t.hover))
          .on_click(() => exec("open", [r.url], { timeout: 5000 }).catch(() => null)))
        .when(bad, (el) => el.border_1().border_color(`${NEON.blocked}55`))
        .child(h_flex().gap(8).items_center().child(mark(p))
          .child(div().flex_none().font_semibold().text_color(t.foreground).child(p.name))
          .child(div().flex_none().text_color(t.muted).child(r.branch ?? "main"))
          .child(div().flex_1())
          .child(div().flex_none().text_size(12).text_color(c).child(word)))
        .child(div().truncate().text_size(12).text_color(t.muted).child(r.title ?? ""))
        .when(Array.isArray(r.runs) && r.runs.length > 0, (el) => el.child(h_flex().gap(3).items_center()
          .children([...r.runs].reverse().map((tone, j) => div().flex_1().h(4).rounded(2)
            .bg({ done: `${TONE.ok}88`, failed: NEON.blocked, working: NEON.working }[tone] ?? "#ffffff14")))
          .child(div().ml(6).text_size(11).text_color(t.dim).child(`last ${r.runs.length} runs`))));
      out.push(card);
    });
    const merged = projects.flatMap((p) => rowsOf(p).filter((r) => r.kind === "merged").map((r) => ({ p, r })));
    out.push(section("Merged today", merged.length));
    if (!merged.length) out.push(div().px(12).h(22).text_size(12).text_color(t.dim).child("nothing yet"));
    merged.forEach(({ p, r }, i) => {
      const at = r.at ? new Date(r.at) : null;
      const hhmm = at ? `${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}` : "";
      out.push(h_flex().id(`mg-${p.key}-${i}`).h(30).mx(8).px(6).gap(8).items_center().rounded(7).text_size(12)
        .cursor_pointer().hover((s) => s.bg(t.hover)).tooltip(r.title ?? "")
        .on_click(() => exec("open", [r.url], { timeout: 5000 }).catch(() => null))
        .child(div().opacity(0.7).child(this.projectMark(t, p.key, p.name, 14)))
        .child(div().flex_none().text_color(NEON.done).child("✓"))
        .child(div().flex_none().text_color(t.foreground).child(r.label))
        .child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(r.title ?? ""))
        .child(div().flex_none().text_color(t.dim).child(hhmm)));
    });
    const wt = shared("rail.worktrees");
    if (wt?.rows?.length) {
      out.push(section("Worktrees", wt.rows.length));
      wt.rows.forEach((w, i) => {
        out.push(h_flex().id(`wt-${i}`).h(22).mx(8).px(6).gap(6).items_center().rounded(6).cursor_pointer().hover((s) => s.bg(t.hover))
          .tooltip(`${w.path} — open a terminal here`)
          .on_click(() => run("tab.new", { name: w.name, folder: w.path }))
          .child(div().flex_none().text_size(11.5).text_color(t.dim).child(w.project))
          .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).child(w.name))
          .child(div().flex_none().text_size(11.5).text_color(w.warn ? t.ansi3 : t.dim).child(w.text)));
      });
    }
    const secs = Math.max(0, Math.round((Date.now() - g.ts) / 1000));
    out.push(div().px(12).pt(10).text_size(11).text_color(t.dim).child(`gh every 60 s · updated ${secs} s ago`));
    return out;
  }

  // ---------------------------------------------------------------- folded sidebar (76 px)
  narrow() {
    return (findNode(layout(), "sidebar")?.size?.px ?? 300) < NARROW_PX;
  }

  // A project's mark: its letter on its color (the same colors as in Spaces, lib/double.js).
  projectMark(t, key, name, size = 18, own = null) {
    const keys = Object.keys(this.cfg?.projects ?? {});
    const i = keys.indexOf(key);
    const color = own ?? this.cfg?.projects?.[key]?.color ?? (i >= 0 ? PROJECT_COLORS[i % PROJECT_COLORS.length] : "#6b7280");
    return h_flex().size(size).flex_none().rounded(5).bg(color).items_center().justify_center()
      .text_size(Math.round(size * 0.55)).font_bold().text_color("#ffffff").child(([...name][0] ?? "?").toUpperCase());
  }

  // ring: the card's own fill, so overlapping marks read as cut out of it.
  marks(t, groups, ring = t.chrome ?? t.background) {
    return h_flex().flex_none().items_center().children(groups.map((g, i) =>
      div().when(i > 0, (el) => el.ml(-7)).rounded(6).border_2().border_color(ring)
        .child(this.projectMark(t, g.key, g.name, 18, g.color))));
  }

  glyphEl(t, status, id = "g") {
    return neonGlyph(status, id, { deck: DECK, still: this.still });
  }

  // One agent: its status (spinning while it works) and +N running subagents; the rest in the tooltip.
  agentCell(t, r) {
    const subs = r.subs.length ? `\n${r.subs.map((s) => `↳ ${s.type || "agent"}: ${s.progress?.step || s.task || s.action}`).join("\n")}` : "";
    return h_flex().id(`cell-${r.terminal}`).h(20).w_full().gap(3).items_center().justify_center().rounded(4)
      .tooltip(`${r.where} · ${ago(r.mins)}${r.action ? ` · ${r.action}` : ""}${subs}`)
      .child(this.glyphEl(t, r.status, `ng-${r.terminal}`))
      .when(r.subs.length > 0, (el) => el.child(div().text_size(10).text_color(t.working).child(`+${r.subs.length}`)));
  }

  overviewNarrow(t) {
    if (this.error) return [div().id("err").py(12).text_center().text_color(t.blocked).tooltip(this.error).child("!")];
    if (!this.cfg) return [];
    const o = this.model();
    const out = [];
    if (o.waiting.length) {
      out.push(h_flex().id("wait-n").h(24).mx(6).mt(6).rounded(6).items_center().justify_center().cursor_pointer()
        .bg(t.hover).text_color(t.blocked).font_semibold()
        .tooltip(`Waiting for you:\n${o.waiting.map((r) => `${r.projectName} · ${r.where}${r.action ? ` — ${r.action}` : ""}`).join("\n")}`)
        .on_click(() => run("agent.focus", { terminal: o.waiting[0].terminal }))
        .child(`◆ ${o.waiting.length}`));
    }
    const isOn = this.activeTest();
    for (const sec of this.sections(o)) {
      const on = isOn(sec);
      const space = this.spaceOf(sec);
      const rows = sec.groups.flatMap((g) => g.rows);
      const names = sec.groups.map((g) => g.name).join(" ⇄ ");
      const n = sec.groups.length === 1 ? this.next[sec.groups[0].key] : null;
      const block = v_flex().id(`sec-${sec.groups.map((g) => g.key).join("-")}`).items_center().gap(1).pt(6).pb(4)
        .child(div().id(`mark-${sec.groups[0].key}`).when(!rows.length, (el) => el.opacity(0.45))
          .tooltip(`${names}${sec.d ? " · one space" : ""}${n?.next ? `\n→ ${n.next}` : ""}${space ? "\nclick to open the space" : ""}`)
          .child(this.marks(t, sec.groups, t.chrome ?? t.background)))
        .children(rows.map((r) => this.agentCell(t, r)));
      out.push(block.mx(6).mt(6).rounded(8).border_1().border_color(on ? ACTIVE_SOFT : t.border)
        .when(Boolean(space), (el) => el.cursor_pointer().hover((s) => s.bg(t.hover))
          .on_click(() => run("space.select", { id: space }))));
    }
    return out;
  }

  gatesNarrow(t) {
    const g = this.gates();
    if (!g) return [div().id("gates-wait").py(12).text_center().text_color(t.dim).tooltip("no data: gh (first poll)").child("…")];
    const out = [];
    for (const p of Object.values(this.cfg?.projects ?? {})) {
      const rows = g.projects[p.key] ?? [];
      out.push(div().id(`gmark-${p.key}`).mt(10).mb(2).flex().justify_center().when(!rows.length, (el) => el.opacity(0.45))
        .tooltip(rows.length ? p.name : `${p.name}: no open PRs`).child(this.projectMark(t, p.key, p.name)));
      rows.forEach((r, i) => {
        out.push(h_flex().id(`gcell-${p.key}-${i}`).h(20).mx(4).gap(3).items_center().justify_center().rounded(4)
          .tooltip(`${r.label} ${r.title} — ${r.word}`)
          .when(Boolean(r.url), (el) => el.cursor_pointer().hover((s) => s.bg(t.hover))
            .on_click(() => exec("open", [r.url], { timeout: 5000 }).catch(() => null)))
          .child(div().flex_none().text_color(this.tone(t, r.tone)).child(GATE_GLYPH[r.tone]))
          .child(div().min_w(0).truncate().text_size(10.5).text_color(t.muted).child(r.label)));
      });
    }
    const wt = shared("rail.worktrees")?.rows ?? [];
    if (wt.length) {
      const warn = wt.filter((w) => w.warn).length;
      out.push(div().id("wt-n").mt(12).text_center().text_size(10.5).text_color(warn ? t.ansi3 : t.dim)
        .tooltip(`Worktrees to clean: ${wt.length}${warn ? `, ${warn} need attention` : ""}`).child(`wt ${wt.length}`));
    }
    return out;
  }

  groupBlock(t, g, mark, key = null) {
    const out = [this.groupHeader(t, g, mark, key)];
    for (const r of g.rows) {
      out.push(this.agentRow(t, r));
      out.push(...r.subs.map((s) => this.subRow(t, r, s)));
    }
    return out;
  }

  // ---------------------------------------------------------------- context menus (right-click in «Обзор»)
  // A lane (menu "space"), an agent tile ("agent") or the empty deck ("blank"). The menu is this mod again, opened
  // as a popup at the pointer with props.view = "menu", drawn as Herdr's own space menu (sheet-side).
  openMenu(p) {
    const n = this.menuItems(p, true).length;
    openOverlay({ mod: "rail", kind: "popup", width: 232, height: 10 + n * 31 + 9, props: { view: "menu", ...p } });
  }

  agentArgv() {
    return this.cfg?.defaultArgv ?? ["claude"];
  }

  // count: only the number of rows is wanted (no props yet when opening).
  menuItems(p, count = false) {
    const close = () => closeOverlay(props().overlay);
    const act = (label, icon, fn, more = {}) => ({ label, icon, action: () => { close(); fn(); }, ...more });
    const newHere = (space) => [
      act("New terminal", "terminal", () => run("tab.new", { space })),
      act("New agent", "plus", () => run("tab.new", { space, argv: this.agentArgv() })),
    ];
    // Rename: Herdr asks for the name (a rename without one is asked for); "" gives Herdr's own name back.
    const renameTab = (tab) => tab ? [act(`Rename tab «${tabTitle(tab)}»`, "square-pen", () => run("tab.rename", { id: tab.id }))] : [];
    const tabOf = (space, tabId = null) => {
      const s = spaces().find((x) => x.id === space);
      return (tabId && s?.tabs.find((x) => x.id === tabId)) || shownTab(s);
    };
    if (p.menu === "space") {
      const id = p.space;
      return [
        ...newHere(id),
        act("Open", "monitor", () => run("space.select", { id })),
        act("Rename space", "square-pen", () => run("space.rename", { id })),
        ...renameTab(tabOf(id)),
        act("Close space", "x", () => run("space.close", { id }), { separated: true, danger: true }),
      ];
    }
    if (p.menu === "agent") {
      const term = p.terminal;
      const agent = agents().find((a) => a.address === term);
      const pinned = !count && Boolean(agent?.pinned);
      const armed = this.arm === "kill";
      return [
        act("Open", "monitor", () => run("agent.focus", { terminal: term })),
        ...(p.space ? newHere(p.space) : []),
        ...(p.space ? renameTab(tabOf(p.space, agent?.tab)) : []),
        act(pinned ? "Unpin" : "Pin to top", pinned ? "pin-off" : "pin", () => run("terminal.pin", { terminal: term, pinned: !pinned })),
        // ending a terminal can't be undone: the first click arms it, the second ends it
        { label: armed ? "Click again to end it" : "End terminal", icon: "x", separated: true, danger: true,
          action: () => {
            if (!armed) return void (this.arm = "kill");
            close();
            run("terminal.kill", { terminal: term });
          } },
      ];
    }
    return [
      act("New terminal in ~", "terminal", () => run("space.new", { folder: home() })),
      act("New agent in ~", "plus", () => run("space.new", { folder: home(), argv: this.agentArgv() })),
    ];
  }

  menuView(t) {
    const p = props() ?? {};
    const items = this.menuItems(p);
    const icon = (name) => svg(`mods/workspace-chrome/${name}.svg`).size(14).flex_none();
    return v_flex().id("rail-menu").track_focus(this.handle).size_full().p(5).bg(t.popover).text_size(12.8)
      .on_key_down((e, cx) => {
        if (e.key === "escape") closeOverlay(props().overlay);
        else if (e.key === "up" || e.key === "down") {
          this.at = (this.at + (e.key === "down" ? 1 : items.length - 1)) % items.length;
          this.arm = null;
        } else if (e.key === "enter") items[this.at]?.action();
        else return;
        cx.stop_propagation();
        cx.notify();
      })
      .children(items.flatMap((item, i) => {
        const row = h_flex().id(`menu-${i}`).h(31).px(8).gap(9).rounded(7).items_center().flex_none().cursor_pointer()
          .text_color(item.danger ? NEON.blocked : t.foreground)
          .when(i === this.at, (el) => el.bg(t.selected ?? t.hover)).hover((x) => x.bg(t.hover))
          .on_click((_e, cx) => {
            this.at = i;
            item.action();
            cx.notify();
          })
          .child(icon(item.icon).text_color(item.danger ? NEON.blocked : t.muted))
          .child(div().flex_1().min_w(0).truncate().child(item.label));
        return item.separated ? [div().flex_none().mx(7).my(4).h(1).bg(t.border), row] : [row];
      }));
  }

  focusSelf() {
    this.handle.focus();
  }

  // the sidebar's width (px at zoom 1)
  width() {
    return findNode(layout(), "sidebar")?.size?.px ?? 300;
  }

  render(cx) {
    const t = theme();
    if (this.view === "menu") return this.menuView(t);
    const narrow = !this.git?.full && this.narrow();
    if (this.view === "git") {
      return v_flex().id("rail").size_full().min_h(0).track_focus(this.handle)
        .on_key_down((e, cx) => {
          if (this.git.key(e, cx)) cx.stop_propagation();
        })
        .child(narrow ? this.git.renderNarrow(t, cx) : this.git.render(t, cx));
    }
    // PRs (canvas sketch Q4): its own picker on top, the list scrolls under it; folded, the old narrow column
    if (this.view === "gates" && !narrow && this.prs) {
      return v_flex().id("rail").size_full().min_h(0).child(this.prs.render(t, cx));
    }
    if (this.view === "issues" && this.prs) {
      return v_flex().id("rail").size_full().min_h(0).child(narrow ? this.prs.renderNarrow(t) : this.prs.render(t, cx));
    }
    if (this.view === "overview" && !narrow) {
      let wait = null;
      try {
        wait = this.waitArea(t, cx);
      } catch (e) {
        wait = div().px(12).py(6).text_size(11).text_color(t.blocked).child(`wait frame: ${e.message}`);
      }
      return v_flex().id("rail").size_full().min_h(0).text_size(12.5)
        .child(v_flex().id("deck").flex_1().min_h(0).pt(8).pb(8).overflow_y_scrollbar()
          .on_mouse_down("right", () => this.openMenu({ menu: "blank" }))
          .children(this.overview(t, cx)))
        .when(wait !== null, (el) => el.child(wait));
    }
    const body = this.view === "gates" ? (narrow ? this.gatesNarrow(t) : this.gatesDeck(t))
      : narrow ? this.overviewNarrow(t) : this.overview(t, cx);
    return v_flex().id("rail").size_full().min_h(0).pb(8).text_size(12.5).overflow_y_scrollbar().children(body);
  }
}
