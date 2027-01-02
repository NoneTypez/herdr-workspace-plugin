// The PRs tab of the rail (canvas sketch Q4): pick a repo (or All repos) in «repo ⌄» — the config's projects and the
// repos ever open in spaces (lib/known-repos.js), as in the Git tab — and see its open PRs grouped by whose move it is (lib/pr-board.js),
// its main's last runs and what merged today. Read only, `gh` every minute; a click opens the PR on GitHub.

import { div, svg } from "gpui-kit";
import { v_flex, h_flex, Popup } from "gpui-base";
import { checking, exec, focused, home, panes, readTextFile, setShared, writeTextFile } from "herdr";
import { githubRepo } from "../lib/avatars.js";
import { gateRows, ghArgs, mergedRows } from "../lib/gates.js";
import { configRepos, indexOfRepo, openRoots } from "../lib/open-repos.js";
import { OFF_FILE, menuRepos, parseStore, rememberOpen, removeRepo, updateStore } from "../lib/known-repos.js";
import { refreshGithub, storeIo } from "../lib/known-repos-io.js";
import { GROUPS, boardArgs, buildBoard, mergedTodayArgs, summary } from "../lib/pr-board.js";
import { NEON } from "../lib/deck.js";
import { neonEdge } from "../lib/neon-view.js";

const EVERY_MS = 60000;
const GITHUB_CHECK_MS = 5 * 60000; // is the 30-min GitHub refresh due? (lib/known-repos.js)
const DECK = "mods/rail/deck/";
export const ALL = -1;
export const CARD_H = 42;
const STACK_PAD = 6; // a stack block's padding and the gap between its cards
const RAIL_W = 16; // the rail beside a stack's cards: a line with one node per PR
const COPIED_MS = 1400; // how long a card or a stack says its links were copied
const SPIN = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"]; // as the rail's subagent spinner (main.js)
const SPIN_MS = 90;
export const OCTICONS = "mods/rail/octicons/"; // GitHub's Octicons (MIT, octicons/LICENSE), tinted by text_color
export const YOU = "#b48cff"; // review asked of you: violet, apart from red (changes asked), green (ready), blue (waiting)

export async function gh(args) {
  for (const bin of ["gh", "/opt/homebrew/bin/gh", "/usr/local/bin/gh"]) {
    try {
      const r = await exec(bin, args, { timeout: 20000 });
      return r.code === 0 ? r.stdout : null;
    } catch {}
  }
  return null;
}

export class PrsTab {
  constructor(view, allKey = "rail.prs.all") {
    this.view = view; // the Rail view: cfg, projectMark, still, gait, width
    this.repos = [];
    this.at = 0;
    this.menu = false;
    this.me = null;
    this.data = new Map(); // repo path → { slug, prs, merged, main, error }
    this.loadedAt = 0;
    this.off = new Set(); // repo folders left out of All repos
    this.offText = null; // the file as last read or written (writeTextFile's expected)
    this.allKey = allKey; // localStorage: "1" when All is chosen (the Issues tab keeps its own)
    this.mine = localStorage.getItem(allKey) !== "1"; // Mine by default: PRs of others are noise
    this.gen = 0; // + 1 on each Mine / All switch
    this.only = null; // { title, keys, fresh? }: the list shows only these groups (a belt column or a group's header)
  }

  // A click on a belt column or a group's header: only that; the same click again: everything.
  pickOnly(only, cx) {
    this.only = this.only?.title === only.title ? null : only;
    cx.notify();
  }

  // the groups the list shows, as the filter leaves them (fresh: only the new rows of each)
  shownGroups(groups) {
    const o = this.only;
    if (!o) return groups;
    return groups.filter((g) => o.keys.includes(g.key))
      .map((g) => (o.fresh ? { ...g, rows: g.rows.filter((r) => r.fresh) } : g)).filter((g) => g.rows.length);
  }

  // a group's header; a click shows only it
  groupHead(t, g) {
    const on = this.only?.title === g.title;
    return h_flex().id(`group-${g.key}`).flex_none().h(16).px(4).rounded(4).justify_between().text_size(11.5).cursor_pointer()
      .text_color(g.tone === "dim" ? t.dim : this.toneColor(t, g.tone)).hover((s) => s.bg(t.hover))
      .tooltip(on ? "Show every group" : `Show only ${g.title}`)
      .on_click((_e, cx) => this.pickOnly({ title: g.title, keys: [g.key] }, cx))
      .child(g.title).child(String(g.rows.length));
  }

  // right of Mine · All while filtered: which group, × shows everything again
  onlyChip(t) {
    if (!this.only) return null;
    return h_flex().flex_1().justify_end().child(h_flex().id("only-chip").h(18).px(6).gap(5).rounded(9).items_center().bg(t.surface).cursor_pointer()
      .text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground))
      .tooltip("Show every group")
      .on_click((_e, cx) => {
        this.only = null;
        cx.notify();
      })
      .child(div().max_w(140).truncate().child(`only ${this.only.title}`)).child("×"));
  }

  // one belt column: its bar, label and count; a click shows only its groups (dims the others while on)
  beltSeg(t, label, n, color, keys, fresh = false) {
    const on = this.only?.title === label;
    const off = this.only && !on;
    return v_flex().id(`belt-${label}`).flex_1().gap(4).px(2).py(2).rounded(5).cursor_pointer()
      .when(on, (el) => el.bg("#ffffff0d")).hover((s) => s.bg(t.hover))
      .tooltip(on ? "Show every group" : `Show only ${label}`)
      .on_click((_e, cx) => this.pickOnly({ title: label, keys, fresh }, cx))
      .child(div().h(4).rounded(2).bg(n ? (off ? `${color}40` : color) : "#ffffff14"))
      .child(h_flex().gap(4).text_size(11).child(div().text_color(on ? t.foreground : n && !off ? t.muted : t.dim).child(label))
        .child(div().text_color(n && !off ? t.foreground : t.dim).child(String(n))));
  }

  // Mine / All: the lists are fetched again (gh filters Mine on GitHub's side)
  setMine(mine, cx) {
    if (mine === this.mine) return;
    this.mine = mine;
    this.gen += 1; // a load started before this switch drops what it fetched
    localStorage.setItem(this.allKey, mine ? "0" : "1");
    for (const d of this.data.values()) d.prs = d.merged = undefined;
    this.loadedAt = 0;
    this.load(cx);
    cx.notify();
  }

  // OFF_FILE as it is on disk now (the other tab, PRs or Issues, may have changed it), then the lists
  readOff(cx) {
    cx.spawn(async (cx) => {
      this.offText = await readTextFile(`${home()}/${OFF_FILE}`).catch(() => null);
      try {
        this.off = new Set(JSON.parse(this.offText ?? "[]"));
      } catch {}
      if (this.at === ALL) this.load(cx);
      cx.notify();
    });
  }

  start(cfg, cx) {
    this.readOff(cx);
    this.cfgRepos = configRepos(cfg);
    this.repos = this.cfgRepos;
    this.discover(cx, true);
    cx.timer.every(EVERY_MS, (cx) => (this.at === ALL ? this.readOff(cx) : this.load(cx)));
    this.github(cx);
    cx.timer.every(GITHUB_CHECK_MS, (cx) => this.github(cx));
  }

  // the repos All repos shows: the ticked ones
  ticked() {
    return this.repos.filter((r) => !this.off.has(r.path));
  }

  // the box before a repo in the menu: in or out of All repos, kept in OFF_FILE
  // (the PRs and Issues tabs share the file: each keeps its own copy of it)
  toggle(x, cx) {
    const out = !this.off.has(x.path);
    const flip = (set) => (out ? set.add(x.path) : set.delete(x.path), set);
    flip(this.off);
    if (!checking()) {
      const path = `${home()}/${OFF_FILE}`;
      const write = (set) => {
        const text = JSON.stringify([...set]);
        return writeTextFile(path, text, this.offText).then(() => { this.offText = text; });
      };
      write(this.off).catch(async () => { // the other tab wrote it since: flip this repo in what is there now
        this.offText = await readTextFile(path).catch(() => null);
        let set = new Set();
        try {
          set = new Set(JSON.parse(this.offText ?? "[]"));
        } catch {}
        this.off = flip(set);
        await write(this.off);
      }).catch(() => null);
    }
    if (this.at === ALL) this.load(cx);
    cx.notify();
  }

  repo() {
    return this.at === ALL ? null : this.repos[this.at] ?? null;
  }

  // The menu as in the Git tab: the config's repos, then every repo ever found open in a space (lib/known-repos.js,
  // shown at once from the file, then the repos open now are added). At start the page shows the focused terminal's repo.
  discover(cx, first = false) {
    if (this.discovering) return;
    this.discovering = true;
    cx.spawn(async (cx) => {
      try {
        const io = storeIo();
        if (!this.store) {
          this.store = parseStore(await io.read().catch(() => null));
          this.showRepos();
          cx.notify();
        }
        const roots = await openRoots(panes(), exec);
        this.roots = roots;
        const now = Date.now();
        this.store = await updateStore(io, (s) => rememberOpen(s, roots, now))
          .catch(() => rememberOpen(this.store, roots, now)); // not written: this session still has them
        if (this.showRepos() && !first) this.load(cx);
        if (first) {
          const cwd = panes().find((x) => x.terminal === focused()?.terminal)?.cwd ?? "";
          const here = this.repos.findIndex((r) => cwd === r.path || cwd.startsWith(`${r.path}/`) || cwd.includes(`/${r.name}-wt`));
          if (here >= 0) this.at = here;
          this.load(cx);
        }
      } finally {
        this.discovering = false;
      }
      cx.notify();
    });
  }

  // Repos pushed to on GitHub lately that have a local copy join the menu, in the background: the menu never waits
  // for gh. Every 30 min (the last refresh's time is in the file, shared with the other tab).
  github(cx) {
    if (this.githubbing) return;
    this.githubbing = true;
    cx.spawn(async (cx) => {
      try {
        const s = await refreshGithub(this.cfgRepos.map((r) => r.path)).catch(() => null);
        if (s) {
          this.store = s;
          if (this.showRepos()) this.load(cx);
        }
      } finally {
        this.githubbing = false;
      }
      cx.notify();
    });
  }

  // Rebuild the menu from the store; the chosen repo (or All) stays chosen (by its folder: indexOfRepo). True when it
  // is gone (removed, or out of the GitHub window): the page moved to the first repo and must load it.
  showRepos() {
    if (this.at === ALL) {
      this.repos = menuRepos(this.cfgRepos, this.store);
      return false;
    }
    const current = this.repo();
    this.repos = menuRepos(this.cfgRepos, this.store);
    const i = indexOfRepo(this.repos, current);
    this.at = Math.max(0, i);
    return Boolean(current) && i < 0;
  }

  // «×» in the menu: hide a remembered repo until it is opened in a space again. Showing it now → the first repo.
  remove(x, cx) {
    cx.spawn(async (cx) => {
      const roots = this.roots ?? [];
      this.store = await updateStore(storeIo(), (s) => removeRepo(s, x.path, roots))
        .catch(() => removeRepo(this.store, x.path, roots));
      if (this.showRepos()) this.load(cx);
      cx.notify();
    });
  }

  // The shown repo, or every repo for All: its slug (origin on GitHub), open PRs, today's merges, main's last runs.
  load(cx) {
    if (this.loading) return void (this.again = true); // asked while loading (a tick, a pick): load once more after
    this.loading = true;
    this.again = false;
    const mine = this.mine;
    const gen = this.gen;
    const want = this.at === ALL ? this.ticked() : [this.repo()].filter(Boolean);
    cx.spawn(async (cx) => {
      try {
        if (!this.me) this.me = ((await gh(["api", "user", "-q", ".login"])) ?? "").trim() || null;
        for (const r of want) {
          const d = { ...this.data.get(r.path) }; // a copy: a switch meanwhile must not get this filter's lists
          if (d.slug === undefined) {
            const url = await exec("git", ["remote", "get-url", "origin"], { cwd: r.path, timeout: 5000 }).catch(() => null);
            d.slug = url?.code === 0 ? githubRepo(url.stdout) : null;
          }
          if (d.slug) {
            const open = await gh(boardArgs(d.slug, mine));
            d.error = open === null ? "no data: gh" : null;
            try {
              d.prs = open === null ? d.prs ?? [] : JSON.parse(open);
            } catch {
              d.prs = [];
            }
            d.merged = mergedRows((await gh(mergedTodayArgs(d.slug, mine))) ?? "[]");
            const gate = { ci: d.slug, branch: "main" };
            d.main = gateRows(gate, (await gh(ghArgs(gate))) ?? "x")[0];
          }
          if (gen !== this.gen) break; // switched meanwhile: drop it, the next load fetches the other filter
          this.data.set(r.path, d);
          cx.notify();
        }
        if (gen !== this.gen) return;
        this.loadedAt = Date.now();
        setShared("rail.prboard", { ts: this.loadedAt, note: summary(this.board()) });
      } finally {
        this.loading = false;
        if (gen !== this.gen || this.again) this.load(cx); // switched while loading, or asked meanwhile: its repo list is old
      }
      cx.notify();
    });
  }

  board() {
    const shown = this.at === ALL ? this.ticked() : [this.repo()].filter(Boolean);
    const items = shown.flatMap((r) => (this.data.get(r.path)?.prs ?? []).map((pr) => ({ repo: r, pr })));
    return buildBoard(items, this.me);
  }

  pick(i, cx) {
    this.menu = false;
    if (i !== this.at) {
      this.at = i;
      this.load(cx);
    }
    cx.notify();
  }

  // ---------------------------------------------------------------- drawing
  mark(t, r, size = 16) {
    if (!r) return div().size(size).flex_none().rounded(4).bg("#2a2c30").flex().items_center().justify_center()
      .text_size(Math.round(size * 0.6)).text_color(t.muted).child("◇");
    return this.view.projectMark(t, r.project.key, r.name, size);
  }

  // main of the shown repo (✓ / ✗ / ●), or how many repos have a red main
  mainChip(t) {
    let text;
    let color;
    if (this.at === ALL) {
      const red = this.redMains().length;
      text = red ? `✗ ${red}` : "✓";
      color = red ? NEON.blocked : NEON.done;
    } else {
      const m = this.data.get(this.repo()?.path)?.main;
      const tone = m?.tone ?? "dim";
      text = { done: "✓", failed: `✗${m?.failedRuns > 1 ? ` ×${m.failedRuns}` : ""}`, working: "●" }[tone] ?? (m ? "no CI" : "…");
      color = { done: NEON.done, failed: NEON.blocked, working: NEON.working }[tone] ?? t.dim;
    }
    const m = this.data.get(this.repo()?.path)?.main;
    return h_flex().id("pr-main").flex_none().h(28).px(8).gap(6).rounded(7).items_center().bg(t.surface).text_size(11.5)
      .text_color(t.muted).cursor_pointer()
      .when(this.at === ALL && this.redMains().length > 0, (el) => el.tooltip(`main CI failed: ${this.redMains().map((r) => r.name).join(", ")}`))
      .when(Boolean(m?.url) && this.at !== ALL, (el) => el.tooltip(`main: ${m.word} · ${m.title ?? ""}\nclick: open the run`)
        .on_click(() => exec("open", [m.url], { timeout: 5000 }).catch(() => null)))
      .child("main").child(div().text_color(color).child(text));
  }

  // repos whose main's last CI run failed (not PRs)
  redMains() {
    return this.ticked().filter((r) => this.data.get(r.path)?.main?.tone === "failed");
  }

  allLabel() {
    const n = this.ticked().length;
    return n === this.repos.length ? "All repos" : `${n} of ${this.repos.length} repos`;
  }

  picker(t) {
    const r = this.repo();
    const trigger = h_flex().id("pr-pick").flex_1().min_w(0).h(28).px(8).gap(8).rounded(7).items_center().cursor_pointer()
      .when(this.menu, (el) => el.bg(t.hover)).hover((s) => s.bg(t.hover))
      .on_click((_e, cx) => {
        if (!this.menu && Date.now() - (this.menuClosedAt ?? 0) < 400) return; // the press that closed it
        this.menu = !this.menu;
        if (this.menu) {
          this.discover(cx);
          this.readOff(cx); // the other tab (PRs / Issues) may have ticked or unticked a repo meanwhile
        }
        cx.notify();
      })
      .child(this.mark(t, r))
      .child(div().min_w(0).truncate().font_semibold().text_color(t.foreground).child(r ? r.name : this.allLabel()))
      .child(div().flex_none().text_color(t.muted).child("⌄"));
    const item = (i, label, rr, b) => h_flex().id(`pr-repo-${i}`).h(26).px(8).gap(8).rounded(6).items_center().cursor_pointer()
      .when(i === this.at, (el) => el.bg(t.selected)).hover((s) => s.bg(t.hover))
      .on_click((_e, cx) => this.pick(i, cx))
      .child(div().w(12).flex_none().text_color(NEON.done).child(i === this.at ? "✓" : ""))
      .when(Boolean(rr), (el) => el.child(div().id(`pr-repo-box-${i}`).flex_none().w(14).h(14).rounded(3).border_1()
        .border_color(this.off.has(rr.path) ? t.border : NEON.done).text_size(10).text_color(NEON.done)
        .flex().items_center().justify_center().hover((s) => s.bg(t.hover))
        .tooltip(this.off.has(rr.path) ? "Show in All repos" : "Hide from All repos")
        .on_click((_e, cx) => {
          cx.stop_propagation(); // not a pick of the row
          this.toggle(rr, cx);
        })
        .child(this.off.has(rr.path) ? "" : "✓")))
      .child(this.mark(t, rr, 14))
      .child(div().flex_1().min_w(0).truncate().text_color(i === this.at ? t.foreground : t.muted).child(label))
      .when(Boolean(b?.you), (el) => el.child(div().flex_none().text_size(11).text_color(YOU).child(`◆${b.you}`)))
      .child(div().flex_none().text_size(11).text_color(t.dim).child(b?.open ? String(b.open) : ""))
      .when(Boolean(rr?.open), (el) => el.child(div().id(`pr-repo-x-${i}`).flex_none().px(4).rounded(3).text_color(t.dim)
        .hover((s) => s.text_color(t.foreground).bg(t.hover))
        .tooltip("Remove from this menu\nit comes back when you open it in a space")
        .on_click((_e, cx) => {
          cx.stop_propagation(); // not a pick of the row
          this.remove(rr, cx);
        })
        .child("×")));
    const rows = [item(ALL, this.allLabel(), null, this.menuCount(this.ticked())), div().h(1).my(3).mx(6).bg(t.border)];
    let last = null;
    this.repos.forEach((x, i) => {
      const group = x.open ? "open" : x.project.key;
      if (group !== last && (x.open || x.project.name !== x.name)) {
        rows.push(div().px(8).pt(4).pb(1).text_size(11).text_color(t.dim).child(x.open ? "Recent repos" : x.project.name));
      }
      last = group;
      rows.push(item(i, x.name, x, this.menuCount([x])));
    });
    const menu = v_flex().id("pr-menu").w(230).max_h(360).overflow_y_scrollbar().p(4)
      .bg(t.popover ?? t.background).border_1().border_color(t.border).rounded(8).shadow_md().text_size(12.5)
      .on_mouse_down_out((_e, cx) => {
        this.menu = false;
        this.menuClosedAt = Date.now();
        cx.notify();
      })
      .children(rows);
    return Popup.new("pr-popup", trigger).anchor("top_left").when(this.menu, (el) => el.content(menu));
  }

  // a menu row's counts: what needs you (◆) and how many are open
  menuCount(rs) {
    const items = rs.flatMap((x) => (this.data.get(x.path)?.prs ?? []).map((pr) => ({ repo: x, pr })));
    if (!items.length) return null;
    const b = buildBoard(items, this.me);
    return { you: b.belt.you, open: b.open };
  }

  // ↻ beside the repo picker: poll gh now; a spinner while any poll runs
  refresh(t) {
    return div().id("pr-refresh").flex_none().w(28).h(28).rounded(7).flex().items_center().justify_center().text_size(13)
      .when(this.loading, (el) => el.text_color(NEON.working).child(div().id("pr-refresh-spin").frames(SPIN, SPIN_MS).child(SPIN[0])))
      .when(!this.loading, (el) => el.text_color(t.muted).cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground))
        .tooltip("Refresh now")
        .on_click((_e, cx) => {
          this.load(cx);
          cx.notify();
        })
        .child("↻"));
  }

  belt(t, b) {
    return h_flex().flex_none().gap(2)
      .child(this.beltSeg(t, "You", b.belt.you, YOU, ["rev_me", "changes"]))
      .child(this.beltSeg(t, "Ready", b.belt.ready, NEON.done, ["ready"]))
      .child(this.beltSeg(t, "In review", b.belt.review, t.accent ?? "#96b2d7", ["in_review"]))
      .child(this.beltSeg(t, "Checks", b.belt.checks, NEON.working, ["checks", "failing"]));
  }

  toneColor(t, tone) {
    return { you: YOU, blocked: NEON.blocked, done: NEON.done, working: NEON.working, failed: NEON.blocked, review: t.accent ?? "#96b2d7" }[tone] ?? t.dim;
  }

  // Right-click: the PR's link (a stack: every link, bottom first, one per line) to the clipboard; it says so a moment.
  copy(id, links, cx) {
    if (!links.length) return;
    cx.write_to_clipboard(links.join("\n"));
    this.copied = id;
    cx.notify();
    cx.spawn(async (cx) => {
      await cx.sleep(COPIED_MS);
      if (this.copied !== id) return;
      this.copied = null;
      cx.notify();
    });
  }

  card(t, g, r, w) {
    const id = `pr-${r.repo.name}-${r.number}`;
    const color = this.toneColor(t, g.tone);
    const content = v_flex().w(w - 2).h(CARD_H - 2).px(9).justify_center().gap(2)
      .child(h_flex().h(17).gap(6).items_center().text_size(12).min_w(0)
        .child(svg(`${OCTICONS}${r.icon}.svg`).id(`${id}-icon`).size(14).flex_none().text_color(g.tone === "dim" ? t.muted : color))
        .when(this.at === ALL, (el) => el.child(div().flex_none().text_color(t.muted).child(r.repo.name)))
        .when(Boolean(r.fresh), (el) => el.child(div().size(6).flex_none().rounded_full().bg(NEON.blocked))) // new to you (Issues)
        .child(div().flex_none().font_semibold().text_color(t.foreground).child(`#${r.number}`))
        .child(div().flex_1().min_w(0).truncate().text_right().text_size(11.5).text_color(g.tone === "dim" ? t.muted : color).child(this.copied === id ? "link copied" : r.line)))
      .child(div().h(17).line_height("17px").min_w(0).truncate().text_size(12).text_color(t.foreground).child(r.title));
    const status = { blocked: "blocked", done: "done", working: "working" }[g.tone] ?? null;
    const edge = status ? neonEdge(status, id, w, CARD_H, 8, this.view.still, { deck: DECK, content, gait: this.view.gait(id) }) : null;
    return div().id(id).relative().w(w).h(CARD_H).flex_none().rounded(8)
      .bg(g.tone === "blocked" ? "#1a1517" : t.surface)
      .when(g.tone === "failed", (el) => el.border_1().border_color(`${NEON.blocked}88`))
      .when(g.tone === "you", (el) => el.border_1().border_color(`${YOU}aa`))
      .cursor_pointer().hover((s) => s.bg(t.raised ?? "#2c2e31"))
      .tooltip(`${g.title}\n${r.repo.name} #${r.number}: ${r.title}\nclick: open on GitHub · right-click: copy link`)
      .on_click(() => r.url && exec("open", [r.url], { timeout: 5000 }).catch(() => null))
      .on_mouse_down("right", (_e, cx) => {
        cx.stop_propagation(); // a card in a stack copies its own link, not the stack's
        this.copy(id, [r.url].filter(Boolean), cx);
      })
      .child(edge ?? div().absolute().left(1).top(1).child(content));
  }

  // Stacked PRs (lib/pr-board.js stacksOf): one framed block, its PRs bottom first along a rail; a node in each PR's tone.
  stack(t, st, w) {
    const cardW = w - 2 * STACK_PAD - 2 - RAIL_W;
    const you = st.rows.filter((r) => r.group === "rev_me" || r.group === "changes").length;
    const head = h_flex().id(`stack-head-${st.id}`).h(18).px(2).gap(6).items_center().text_size(12).min_w(0)
      .child(svg(`${OCTICONS}stack.svg`).size(13).flex_none().text_color(t.muted))
      .when(this.at === ALL, (el) => el.child(div().flex_none().text_color(t.muted).child(st.repo.name)))
      .child(div().flex_1().min_w(0).truncate().font_semibold().text_color(t.foreground).child(st.name))
      .when(you > 0, (el) => el.child(div().flex_none().text_size(11).text_color(YOU).child(`◆${you}`)))
      .child(div().flex_none().text_size(11).text_color(t.dim)
        .child(this.copied === `stack-${st.id}` ? `${st.rows.length} links copied` : `${st.rows.length} PRs`))
      .tooltip(`Stack ${st.name}: ${st.rows.length} PRs, each based on the one above it, the first on ${st.base}\nmerge them in this order\nright-click: copy all links`);
    const n = st.rows.length;
    const line = "#ffffff1c";
    const mid = CARD_H / 2;
    // The rail starts at the branch the stack sits on: a hollow node, then one filled node per PR.
    const trunk = h_flex().h(14).gap(2).items_center()
      .child(div().relative().w(RAIL_W).h(14).flex_none()
        .child(div().absolute().left(RAIL_W / 2 - 1).top(7).w(1.5).h(7 + STACK_PAD).bg(line))
        .child(div().absolute().left(RAIL_W / 2 - 4.5).top(2.5).size(9).rounded_full().border_1().border_color(t.dim).bg(t.surface)))
      .child(div().min_w(0).truncate().text_size(11).text_color(t.dim).child(st.base));
    const rows = st.rows.map((r, i) => {
      const g = GROUPS.find((x) => x.key === r.group);
      const color = g.tone === "dim" ? t.dim : this.toneColor(t, g.tone);
      const rail = div().relative().w(RAIL_W).h(CARD_H).flex_none()
        // the line runs on through the gap to the next card, so the rail reads as one stroke
        .child(div().absolute().left(RAIL_W / 2 - 1).top(-STACK_PAD / 2).w(1.5)
          .h(mid + STACK_PAD / 2 + (i === n - 1 ? 0 : mid + STACK_PAD / 2)).bg(line))
        .child(div().absolute().left(RAIL_W / 2 - 6).top(mid - 6).size(12).rounded_full().bg(`${color}2e`))
        .child(div().absolute().left(RAIL_W / 2 - 3.5).top(mid - 3.5).size(7).rounded_full().bg(color));
      return h_flex().flex_none().child(rail).child(this.card(t, g, r, cardW));
    });
    return v_flex().id(`stack-${st.id}`).flex_none().w(w).p(STACK_PAD).gap(STACK_PAD).rounded(10)
      .bg("#ffffff05").border_1().border_color("#ffffff12")
      .on_mouse_down("right", (_e, cx) => this.copy(`stack-${st.id}`, st.rows.map((r) => r.url).filter(Boolean), cx))
      .child(head).child(trunk).children(rows);
  }

  render(t, cx) {
    const W = this.view.width();
    const w = W - 16;
    const b = this.board();
    const shown = this.at === ALL ? this.ticked() : [this.repo()].filter(Boolean);
    const merged = shown.flatMap((r) => (this.data.get(r.path)?.merged ?? []).map((m) => (this.at === ALL ? `${r.name} ${m.label}` : m.label)));
    const noSlug = shown.length === 1 && this.data.get(shown[0].path)?.slug === null;
    const errors = shown.map((r) => this.data.get(r.path)?.error).filter(Boolean);
    const list = [];
    const group = (g) => {
      list.push(this.groupHead(t, g));
      for (const r of g.rows) list.push(this.card(t, g, r, w));
    };
    const groups = this.shownGroups(b.groups);
    // filtered: a stack shows (whole, for its order) when one of its PRs is in the chosen groups
    const stacks = this.only ? b.stacks.filter((st) => st.rows.some((r) => this.only.keys.includes(r.group))) : b.stacks;
    groups.filter((g) => g.top).forEach(group); // green, red, review asked of you: always first
    if (stacks.length) {
      list.push(h_flex().flex_none().h(16).px(4).justify_between().text_size(11.5).text_color(t.muted)
        .child("Stacks").child(String(stacks.length)));
      for (const st of stacks) list.push(this.stack(t, st, w));
    }
    groups.filter((g) => !g.top).forEach(group);
    if (!groups.length && !stacks.length) {
      const why = !this.loadedAt ? "loading…" : noSlug ? "not on GitHub" : errors.length ? errors[0]
        : this.only ? `Nothing in ${this.only.title}` : "No open PRs";
      list.push(div().flex_none().py(18).text_center().text_size(12).text_color(t.dim).child(why));
    }
    const red = this.at === ALL ? this.redMains().map((r) => r.name) : [];
    if (red.length) {
      list.push(h_flex().flex_none().h(20).px(6).gap(8).items_center().text_size(12).text_color(t.dim)
        .child(div().flex_none().text_color(NEON.blocked).child("✗"))
        .child(div().min_w(0).truncate().child(`main CI failed: ${red.join(", ")}`)));
    }
    if (merged.length) {
      list.push(h_flex().flex_none().h(20).px(6).gap(8).items_center().text_size(12).text_color(t.dim)
        .child(div().flex_none().text_color(NEON.done).child("✓"))
        .child(div().min_w(0).truncate().child(`Merged today: ${merged.join(", ")}`)));
    }
    const secs = this.loadedAt ? Math.max(0, Math.round((Date.now() - this.loadedAt) / 1000)) : null;
    list.push(div().flex_none().px(6).pt(6).text_size(11).text_color(t.dim)
      .when(errors.length > 0, (el) => el.text_color(NEON.blocked))
      .child(secs === null ? "gh: first poll…" : `gh every 60 s · updated ${secs} s ago${errors.length ? " · gh failed: list may be stale" : ""}`));
    return v_flex().size_full().min_h(0).px(8).pt(4).gap(8).text_size(12.5)
      .child(h_flex().flex_none().gap(6).items_center().child(this.picker(t)).child(this.refresh(t)).child(this.mainChip(t)))
      .child(h_flex().flex_none().px(6).gap(10).text_size(11.5).items_center()
        .children([[true, "Mine"], [false, "All PRs"]].map(([mine, label]) => div().id(`pr-filter-${label}`).cursor_pointer()
          .text_color(mine === this.mine ? t.foreground : t.dim).when(mine === this.mine, (el) => el.font_medium())
          .when(mine, (el) => el.tooltip("Yours, assigned, mentioned, commented on,\nor review asked of you or your team"))
          .on_click((_e, cx) => this.setMine(mine, cx))
          .child(label)))
        .children([this.onlyChip(t)].filter(Boolean)))
      .child(this.belt(t, b))
      .child(v_flex().id("pr-list").flex_1().min_h(0).gap(6).pb(8).overflow_y_scrollbar().children(list));
  }
}
