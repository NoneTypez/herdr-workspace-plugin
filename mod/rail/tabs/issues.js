// The Issues tab of the rail, built like the PRs tab (tabs/prs.js: the same repo picker, ticked repos, Mine / All,
// cards): the chosen repos' open issues grouped by board status in its colours (lib/issue-board.js), new ones red-dotted,
// and what closed today. Read only, `gh` every minute; a click opens the issue on GitHub, a right-click copies its link.
// What is new comes from side-tabs (shared "rail.issues.unread"): it keeps what you have seen, and counts on the tab.

import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { exec, setShared, shared } from "herdr";
import { githubRepo } from "../lib/avatars.js";
import { BELT, buildIssueBoard, closedRows, closedTodayArgs, colorsArgs, colorsOf, issueArgs, summary } from "../lib/issue-board.js";
import { NEON } from "../lib/deck.js";
import { onlyOf } from "../lib/pr-board.js";
import { ALL, PrsTab, gh } from "./prs.js";

export class IssuesTab extends PrsTab {
  constructor(view) {
    super(view, "rail.issues.all");
  }

  start(cfg, cx) {
    setShared("rail.issueboard", null); // shared values outlive a restart: last session's keys are not on screen now
    super.start(cfg, cx);
  }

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
            const open = await gh(issueArgs(d.slug, mine));
            d.error = open === null ? "no data: gh" : null;
            try {
              d.issues = open === null ? d.issues ?? [] : JSON.parse(open);
            } catch {
              d.issues = [];
            }
            d.closed = closedRows((await gh(closedTodayArgs(d.slug, mine))) ?? "[]");
            if (!d.colors) { // the board's status colours, once a session (gh failed: asked again on the next load)
              const c = await gh(colorsArgs(d.slug));
              if (c !== null) d.colors = colorsOf(c);
            }
          }
          if (gen !== this.gen) break; // switched meanwhile: drop it, the next load fetches the other filter
          this.data.set(r.path, d);
          cx.notify();
        }
        if (gen !== this.gen) return;
        this.loadedAt = Date.now();
        const board = this.board(); // keys: what the tab shows, the only issues leaving it marks read (side-tabs)
        setShared("rail.issueboard", { ts: this.loadedAt, note: summary(board), keys: board.groups.flatMap((g) => g.rows.map((r) => r.key)) });
      } finally {
        this.loading = false;
        if (gen !== this.gen || this.again) this.load(cx); // switched while loading, or asked meanwhile: its repo list is old
      }
      cx.notify();
    });
  }

  setMine(mine, cx) {
    for (const d of this.data.values()) d.issues = d.closed = undefined;
    super.setMine(mine, cx);
  }

  boardOf(rs) {
    const unread = new Set(shared("rail.issues.unread")?.keys ?? []);
    const items = rs.flatMap((r) => {
      const d = this.data.get(r.path);
      return (d?.issues ?? []).map((issue) => ({ repo: r, slug: d.slug, issue }));
    });
    const colors = Object.assign({}, ...rs.map((r) => this.data.get(r.path)?.colors ?? {}).reverse()); // the first repo wins
    return buildIssueBoard(items, this.me, this.mine, unread, Date.now(), colors);
  }

  board() {
    return this.boardOf(this.at === ALL ? this.ticked() : [this.repo()].filter(Boolean));
  }

  menuCount(rs) {
    const b = this.boardOf(rs);
    return b.open ? { you: b.belt.yours, open: b.open } : null;
  }

  belt(t, b) {
    const tone = (keys) => b.groups.find((g) => keys.includes(g.key))?.tone ?? t.dim; // the board's colour
    return h_flex().flex_none().gap(2)
      .child(this.beltSeg(t, "New", b.belt.fresh, NEON.blocked, b.groups.map((g) => g.key), true))
      .child(this.beltSeg(t, "Doing", b.belt.doing, tone(BELT.doing), BELT.doing))
      .child(this.beltSeg(t, "To do", b.belt.todo, tone(BELT.todo), BELT.todo))
      .child(this.beltSeg(t, "Testing", b.belt.test, tone(BELT.test), BELT.test));
  }

  // folded sidebar: the numbers only, in their group's colour, a dot on the new ones
  renderNarrow(t) {
    const b = this.board();
    return v_flex().id("issues-narrow").size_full().min_h(0).pt(6).gap(4).items_center().text_size(11).overflow_y_scrollbar()
      .children(b.groups.flatMap((g) => g.rows.map((r) => h_flex().id(`issue-n-${r.key}`).gap(3).items_center().cursor_pointer()
        .tooltip(`${r.repo.name} #${r.number}: ${r.title}`)
        .on_click(() => r.url && exec("open", [r.url], { timeout: 5000 }).catch(() => null))
        .when(r.fresh, (el) => el.child(div().size(4).rounded_full().bg(NEON.blocked)))
        .child(div().text_color(g.tone === "dim" ? t.dim : this.toneColor(t, g.tone)).child(`#${r.number}`)))));
  }

  render(t, cx) {
    const w = this.view.width() - 16;
    const b = this.board();
    const shown = this.at === ALL ? this.ticked() : [this.repo()].filter(Boolean);
    const closed = shown.flatMap((r) => (this.data.get(r.path)?.closed ?? []).map((c) => (this.at === ALL ? `${r.name} ${c.label}` : c.label)));
    const noSlug = shown.length === 1 && this.data.get(shown[0].path)?.slug === null;
    const errors = shown.map((r) => this.data.get(r.path)?.error).filter(Boolean);
    const list = [];
    const { groups } = onlyOf(b, this.only);
    for (const g of groups) {
      list.push(this.groupHead(t, g));
      for (const r of g.rows) list.push(this.card(t, g, r, w));
    }
    if (!groups.length) {
      const why = !this.loadedAt ? "loading…" : noSlug ? "not on GitHub" : errors.length ? errors[0]
        : this.only ? `Nothing in ${this.only.title}` : "No open issues";
      list.push(div().flex_none().py(18).text_center().text_size(12).text_color(t.dim).child(why));
    }
    if (closed.length) {
      list.push(h_flex().flex_none().h(20).px(6).gap(8).items_center().text_size(12).text_color(t.dim)
        .child(div().flex_none().text_color(NEON.done).child("✓"))
        .child(div().min_w(0).truncate().child(`Closed today: ${closed.join(", ")}`)));
    }
    const secs = this.loadedAt ? Math.max(0, Math.round((Date.now() - this.loadedAt) / 1000)) : null;
    list.push(div().flex_none().px(6).pt(6).text_size(11).text_color(t.dim)
      .when(errors.length > 0, (el) => el.text_color(NEON.blocked))
      .child(secs === null ? "gh: first poll…" : `gh every 60 s · updated ${secs} s ago${errors.length ? " · gh failed: list may be stale" : ""}`));
    return v_flex().size_full().min_h(0).px(8).pt(4).gap(8).text_size(12.5)
      .child(h_flex().flex_none().gap(6).items_center().child(this.picker(t)).child(this.refresh(t)))
      .child(h_flex().flex_none().px(6).gap(10).text_size(11.5).items_center()
        .children([[true, "Mine"], [false, "All issues"]].map(([mine, label]) => div().id(`issue-filter-${label}`).cursor_pointer()
          .text_color(mine === this.mine ? t.foreground : t.dim).when(mine === this.mine, (el) => el.font_medium())
          .when(mine, (el) => el.tooltip("Opened by you, assigned to you,\nmentioning you or commented on"))
          .on_click((_e, cx) => this.setMine(mine, cx))
          .child(label)))
        .children([this.onlyChip(t)].filter(Boolean)))
      .child(this.belt(t, b))
      .child(v_flex().id("issue-list").flex_1().min_h(0).gap(6).pb(8).overflow_y_scrollbar().children(list));
  }
}
