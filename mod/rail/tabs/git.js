// The Git tab of the rail (stage v7): coloured branch graph with curved links (paint_path), GitHub
// avatars, branch/tag pills, the selected commit's details; Enter opens it on GitHub.
// props.full (⌘⇧G): the same graph in a tab of its own, every lane and more commits.

import { div, PathBuilder } from "gpui-kit";
import { v_flex, h_flex, Avatar, AvatarImage, AvatarFallback, Popup } from "gpui-base";
import { appHome, exec, focused, panes, props, run } from "herdr";
import * as fs from "fs/promises";
import { LOG_FORMAT, layout, parseLog, shortRef } from "../lib/git-graph.js";
import { AVATAR_DIR, ago, commitUrl, githubRepo, initials, loginOf, loginsByEmail } from "../lib/avatars.js";
import { projectOf } from "../lib/projects.js";
import { configRepos, indexOfRepo, openRoots } from "../lib/open-repos.js";
import { menuRepos, parseStore, rememberOpen, removeRepo, updateStore } from "../lib/known-repos.js";
import { refreshGithub, storeIo } from "../lib/known-repos-io.js";

const ROW_H = 24;
const REFRESH_MS = 120000; // git fetch + log
const GITHUB_CHECK_MS = 5 * 60000; // is the 30-min GitHub refresh due? (lib/known-repos.js)
const FETCH_TIMEOUT_MS = 30000;
const LOGINS_MS = 30 * 60000;
const FILTERS = [
  { key: "main", label: "main" },
  { key: "all", label: "All branches" },
  { key: "mine", label: "Mine" },
];

async function git(cwd, args) {
  const r = await exec("git", args, { cwd, timeout: 20000 });
  return r.code === 0 ? r.stdout : null;
}

export class GitTab {
  constructor(view) {
    this.view = view; // the Rail view: cfg, notify
    this.full = Boolean(props()?.full);
    this.limit = this.full ? 200 : 60;
    this.maxLanes = this.full ? 40 : 7;
    this.laneW = this.full ? 14 : 10;
    this.filter = "main";
    this.rows = [];
    this.sel = 0;
    this.repos = [];
    this.at = 0;
    this.menu = false; // the repo picker under «repo ⌄»
    this.logins = JSON.parse(localStorage.getItem("rail.logins") ?? "{}");
    this.loginsAt = {};
    this.have = new Set();
    this.fetching = new Set();
    this.loadedAt = 0;
    this.lanes = 1;
    this.error = null;
  }

  start(cfg, cx) {
    this.cfgRepos = configRepos(cfg);
    this.repos = this.cfgRepos;
    const cwd = panes().find((x) => x.terminal === focused()?.terminal)?.cwd ?? "";
    const key = projectOf(cwd, cfg);
    const i = this.repos.findIndex((r) => r.project.key === key && (cwd.startsWith(`${r.path}`) || cwd.includes(`/${r.name}-wt`)));
    const j = this.repos.findIndex((r) => r.project.key === key);
    this.at = i >= 0 ? i : Math.max(0, j);
    this.reload(cx);
    // the focused terminal is in no project of the config: once the open repos are known, show its repo
    this.discover(cx, key === null ? cwd : null);
    cx.timer.every(REFRESH_MS, (cx) => this.reload(cx));
    this.github(cx);
    cx.timer.every(GITHUB_CHECK_MS, (cx) => this.github(cx));
  }

  // The menu: the config's repos, then every repo ever found open in a space (lib/known-repos.js; shown at once from
  // the file, then the repos open now are added — each terminal's folder → its repo, worktrees fold into theirs).
  // Again each time the menu opens. A folder on another machine is not here: git fails there, it is skipped.
  discover(cx, follow = null) {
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
        const lost = this.showRepos();
        const here = follow && !this.picked ? this.repos.findIndex((x) => x.open && (follow === x.path || follow.startsWith(`${x.path}/`))) : -1;
        const moved = here >= 0 && here !== this.at;
        if (moved) this.at = here;
        if (lost || moved) {
          this.sel = 0;
          this.rows = [];
          this.reload(cx);
        }
      } finally {
        this.discovering = false;
      }
      cx.notify();
    });
  }

  repo() {
    return this.repos[this.at];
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
          if (this.showRepos()) {
            this.sel = 0;
            this.rows = [];
            this.reload(cx);
          }
        }
      } finally {
        this.githubbing = false;
      }
      cx.notify();
    });
  }

  // Rebuild the menu from the store; the chosen repo stays chosen (by its folder: indexOfRepo). True when it is gone
  // (removed, or out of the GitHub window): the page moved to the first repo and must load it.
  showRepos() {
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
      if (this.showRepos()) {
        this.sel = 0;
        this.rows = [];
        this.reload(cx);
      }
      cx.notify();
    });
  }

  // git fetch first (origin/main is only as fresh as the last fetch: a PR merged on GitHub is not in it
  // until then), then the log. Fetch touches remote-tracking refs only, never the working tree.
  reload(cx) {
    const r = this.repo();
    if (!r) return;
    if (r.syncing) return;
    r.syncing = true;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const f = await exec("git", ["fetch", "origin", "--prune", "--quiet"], { cwd: r.path, timeout: FETCH_TIMEOUT_MS });
        if (f.code === 0) {
          r.fetchedAt = Date.now();
          r.fetchError = null;
        } else r.fetchError = (f.stderr || "").trim().split("\n").pop() || `git fetch: code ${f.code}`;
      } catch (e) {
        r.fetchError = e.message;
      }
      r.syncing = false;
      if (r !== this.repo()) return; // switched away while fetching
      if (!r.github) r.github = githubRepo(await git(r.path, ["remote", "get-url", "origin"]));
      if (!r.email) r.email = ((await git(r.path, ["config", "user.email"])) ?? "").trim();
      const revs = { main: ["origin/main"], all: ["--branches", "--remotes"], mine: ["--branches", "--remotes", `--author=${r.email}`] }[this.filter];
      let out = await git(r.path, ["log", ...revs, "--date-order", "-n", String(this.limit), `--format=${LOG_FORMAT}`]);
      if (out === null && this.filter === "main") out = await git(r.path, ["log", "HEAD", "--date-order", "-n", String(this.limit), `--format=${LOG_FORMAT}`]);
      this.error = out === null ? `no data: git (${r.name})` : null;
      this.rows = out === null ? [] : layout(parseLog(out));
      this.lanes = Math.min(Math.max(1, ...this.rows.map((x) => x.width)), this.maxLanes);
      this.sel = Math.min(this.sel, Math.max(0, this.rows.length - 1));
      this.loadedAt = Date.now();
      cx.notify();
      await this.avatars(r, cx);
    });
  }

  async avatars(r, cx) {
    if (r.github && Date.now() - (this.loginsAt[r.github] ?? 0) > LOGINS_MS) {
      this.loginsAt[r.github] = Date.now();
      for (const bin of ["gh", "/opt/homebrew/bin/gh", "/usr/local/bin/gh"]) {
        try {
          const res = await exec(bin, ["api", `repos/${r.github}/commits?per_page=100`], { timeout: 20000 });
          if (res.code !== 0) break;
          Object.assign(this.logins, loginsByEmail(JSON.parse(res.stdout)));
          localStorage.setItem("rail.logins", JSON.stringify(this.logins));
          break;
        } catch {}
      }
    }
    const dir = `${appHome()}/${AVATAR_DIR}`;
    try {
      await exec("mkdir", ["-p", dir]);
      for (const f of await fs.readdir(dir)) this.have.add(f.replace(/\.png$/, ""));
    } catch {}
    const want = new Set(this.rows.map((c) => loginOf(this.logins, c.email, c.author)).filter(Boolean));
    for (const login of want) {
      if (this.have.has(login) || this.fetching.has(login) || !/^[\w-]+$/.test(login)) continue;
      this.fetching.add(login);
      try {
        // GitHub answers JPEG or PNG; sips (macOS) stores a real PNG, which is what the image loader expects.
        const tmp = `${dir}/.${login}.download`;
        const res = await exec("curl", ["-sfL", "--max-time", "10", "-o", tmp, `https://github.com/${login}.png?size=64`], { timeout: 15000 });
        if (res.code === 0) {
          const conv = await exec("sips", ["-s", "format", "png", tmp, "--out", `${dir}/${login}.png`], { timeout: 15000 });
          if (conv.code === 0) this.have.add(login);
        }
        await exec("rm", ["-f", tmp]);
      } catch {}
    }
    cx.notify();
  }

  open() {
    const c = this.rows[this.sel];
    const url = c && commitUrl(this.repo()?.github, c.sha);
    if (url) exec("open", [url], { timeout: 5000 }).catch(() => null);
  }

  pick(i, cx) {
    this.menu = false;
    this.picked = true;
    if (i !== this.at) {
      this.at = i;
      this.sel = 0;
      this.rows = [];
      this.reload(cx);
    }
    cx.notify();
  }

  key(e, cx) {
    if (this.menu && e.key === "escape") {
      this.menu = false;
      cx.notify();
      return true;
    }
    const n = this.rows.length;
    if (e.key === "down" && n) this.sel = Math.min(n - 1, this.sel + 1);
    else if (e.key === "up" && n) this.sel = Math.max(0, this.sel - 1);
    else if (e.key === "enter") this.open();
    else return false;
    cx.notify();
    return true;
  }

  // ---------------------------------------------------------------- drawing
  palette(t) {
    return [t.ansi4, t.ansi5, t.ansi2, t.ansi3, t.ansi6, t.ansi1].map((c) => c ?? t.working);
  }

  graphCell(t, cx, r) {
    const W = this.laneW;
    const lanes = this.lanes; // one width for every row, so avatars and text line up
    const x = (i) => i * W + W / 2;
    const mid = ROW_H / 2;
    const pal = this.palette(t);
    const byColor = new Map();
    const seg = (color, draw) => {
      if (!byColor.has(color)) byColor.set(color, []);
      byColor.get(color).push(draw);
    };
    for (const { i, color } of r.pass) if (i < lanes) seg(color, (b) => b.move_to(x(i), 0).line_to(x(i), ROW_H));
    for (const { j, color } of r.up) {
      if (j >= lanes && r.col >= lanes) continue;
      seg(color, (b) => (j === r.col
        ? b.move_to(x(j), 0).line_to(x(j), mid)
        : b.move_to(x(Math.min(j, lanes - 1)), 0).cubic_bezier_to(x(r.col), mid, x(Math.min(j, lanes - 1)), mid * 0.8, x(r.col), mid * 0.2)));
    }
    for (const { k, color } of r.down) {
      if (k >= lanes && r.col >= lanes) continue;
      seg(color, (b) => (k === r.col
        ? b.move_to(x(k), mid).line_to(x(k), ROW_H)
        : b.move_to(x(r.col), mid).cubic_bezier_to(x(Math.min(k, lanes - 1)), ROW_H, x(r.col), ROW_H * 0.8, x(Math.min(k, lanes - 1)), mid * 1.2)));
    }
    if (r.stubs) seg(r.color, (b) => b.move_to(x(r.col), mid).line_to(x(r.col) + W * 0.7, ROW_H - 2));

    const cell = div().relative().flex_none().w(lanes * W).h(ROW_H);
    for (const [color, draws] of byColor) {
      let b = PathBuilder.stroke(1.5);
      for (const d of draws) b = d(b);
      cell.child(div().absolute().top(0).left(0).w(lanes * W).h(ROW_H).child(globalThis.window.paint_path(b.build(), pal[color % pal.length])));
    }
    if (r.col < lanes) {
      const c = pal[r.color % pal.length];
      const merge = r.parents.length > 1;
      cell.child(div().absolute().top(mid - 4).left(x(r.col) - 4).w(8).h(8).rounded_full()
        .when(merge, (el) => el.border(2).border_color(c).bg(t.background))
        .when(!merge, (el) => el.bg(c)));
    }
    return cell;
  }

  avatar(t, c, size) {
    const login = loginOf(this.logins, c.email, c.author);
    const a = Avatar.new().w(size).h(size).flex_none().rounded_full().overflow_hidden().bg(t.border);
    if (login && this.have.has(login)) a.image(AvatarImage.new(`${AVATAR_DIR}/${login}.png`).size_full());
    return a.fallback(AvatarFallback.new().size_full().items_center().justify_center().text_size(size * 0.45).text_color(t.dim)
      .child(initials(c.author)));
  }

  pill(t, ref) {
    const tag = ref.startsWith("tag:");
    const main = /(^|\/)main$/.test(ref);
    return div().flex_none().px(4).rounded(3).bg(t.border).text_size(10.5)
      .text_color(tag ? t.ansi3 : main ? t.ansi4 : t.ansi5).child(ref.replace(/^tag:/, ""));
  }

  row(t, cx, r, i) {
    const on = i === this.sel;
    const merge = r.parents.length > 1;
    const seen = new Set();
    const refs = r.refs.filter((x) => !x.endsWith("/HEAD") && !seen.has(shortRef(x)) && seen.add(shortRef(x))).slice(0, this.full ? 6 : 2);
    return h_flex().id(`commit-${i}`).h(ROW_H).pl(12).pr(12).gap(6).items_center().cursor_pointer()
      .when(on, (el) => el.bg(t.selected)).hover((s) => s.bg(t.hover))
      .on_click((_e, cx) => {
        this.sel === i ? this.open() : (this.sel = i);
        this.view.focusSelf();
        cx.notify();
      })
      .child(this.graphCell(t, cx, r))
      .child(this.avatar(t, r, 16))
      .children(refs.map((x) => this.pill(t, x)))
      .child(div().flex_1().min_w(0).truncate().text_color(on ? t.foreground : merge ? t.dim : t.muted).child(r.subject))
      .child(div().flex_none().text_size(11).text_color(t.dim).child(ago(r.time, Date.now() / 1000)));
  }

  details(t) {
    const c = this.rows[this.sel];
    if (!c) return div();
    const refs = [...new Set(c.refs.filter((x) => !x.endsWith("HEAD")).map(shortRef))].join(", ");
    return v_flex().px(16).pt(8).pb(6).gap(3).border_t(1).border_color(t.border).text_size(12)
      .child(h_flex().gap(6).child(div().flex_none().text_color(t.dim).child(c.sha.slice(0, 7)))
        .child(div().min_w(0).truncate().text_color(t.foreground).font_medium().child(c.subject)))
      .child(h_flex().gap(6).items_center().child(this.avatar(t, c, 18))
        .child(div().min_w(0).truncate().text_color(t.dim).child(`${c.author} · ${ago(c.time, Date.now() / 1000)} ago${refs ? ` · ${refs}` : ""}`)))
      .child(div().text_size(11).text_color(t.dim).child(this.full ? "⏎ open on GitHub" : "⏎ open on GitHub   ⌘⇧G full graph in a tab"));
  }

  // «repo ⌄» opens a menu of every repo of every project; the current one is ticked.
  repoPicker(t, r, face) {
    const trigger = div().id("repo-pick").cursor_pointer().px(4).rounded(4)
      .text_color(this.menu ? t.foreground : t.muted).when(this.menu, (el) => el.bg(t.hover))
      .hover((s) => s.text_color(t.foreground))
      .on_click((_e, cx) => {
        // A press on the trigger while open has just closed the menu (press outside it): keep it closed.
        if (!this.menu && Date.now() - (this.menuClosedAt ?? 0) < 400) return;
        this.menu = !this.menu;
        if (this.menu) this.discover(cx);
        cx.notify();
      })
      .child(face ?? `${r.name} ⌄`);
    const items = [];
    let last = null;
    this.repos.forEach((x, i) => {
      const group = x.open ? "open" : x.project.key; // remembered repos (not in the config) share one heading
      if (group !== last) {
        last = group;
        items.push(div().px(10).pt(items.length ? 6 : 2).pb(2).text_size(11).text_color(t.dim).child(x.open ? "Recent repos" : x.project.name));
      }
      const on = i === this.at;
      items.push(h_flex().id(`repo-${i}`).h(24).px(10).gap(6).items_center().rounded(4).cursor_pointer()
        .hover((s) => s.bg(t.hover)).when(on, (el) => el.bg(t.selected))
        .on_click((_e, cx) => this.pick(i, cx))
        .child(div().w(12).flex_none().text_color(t.working).child(on ? "✓" : ""))
        .child(div().flex_1().min_w(0).truncate().text_color(on ? t.foreground : t.muted).child(x.name))
        .when(Boolean(x.open), (el) => el.child(this.removeButton(t, x, `repo-x-${i}`))));
    });
    const menu = v_flex().id("repo-menu").min_w(180).max_h(360).overflow_y_scrollbar().p(4)
      .bg(t.popover ?? t.background).border_1().border_color(t.border).rounded(6).shadow_md().text_size(12.5)
      .on_mouse_down_out((_e, cx) => {
        this.menu = false;
        this.menuClosedAt = Date.now();
        cx.notify();
      })
      .children(items);
    return Popup.new("repo-popup", trigger).anchor("top_left").when(this.menu, (el) => el.content(menu));
  }

  removeButton(t, x, id) {
    return div().id(id).flex_none().px(4).rounded(3).text_color(t.dim).hover((s) => s.text_color(t.foreground).bg(t.hover))
      .tooltip("Remove from this menu\nit comes back when you open it in a space")
      .on_click((_e, cx) => {
        cx.stop_propagation(); // not a pick of the row
        this.remove(x, cx);
      })
      .child("×");
  }

  // How fresh origin is:«обновляю…», «GitHub: только что / N мин назад», or why the fetch failed.
  syncLabel(t, r) {
    const mins = r.fetchedAt ? Math.floor((Date.now() - r.fetchedAt) / 60000) : null;
    const text = r.syncing ? "⟳ updating…"
      : r.fetchError ? "⟳ GitHub unreachable"
      : mins === null ? "⟳ refresh"
      : `⟳ GitHub: ${mins < 1 ? "just now" : `${mins} min ago`}`;
    return div().id("refresh").flex_none().cursor_pointer().text_color(r.fetchError ? t.ansi3 : t.dim)
      .hover((s) => s.text_color(t.foreground))
      .tooltip(r.fetchError ? `git fetch: ${r.fetchError}\nclick to retry` : "git fetch every 2 min; click to fetch now")
      .on_click((_e, cx) => this.reload(cx))
      .child(text);
  }

  // Folded sidebar: the project's mark opens the repo menu, ⟳ shows how fresh origin is, one avatar per commit.
  renderNarrow(t, cx) {
    const r = this.repo();
    if (!r) return v_flex();
    const face = div().flex().justify_center().tooltip(`${r.project.name} · ${r.name} — choose a repo`)
      .child(this.view.projectMark(t, r.project.key, r.project.name));
    const mins = r.fetchedAt ? Math.floor((Date.now() - r.fetchedAt) / 60000) : null;
    const sync = div().id("refresh-n").text_size(11).cursor_pointer().text_color(r.fetchError ? t.ansi3 : t.dim)
      .hover((s) => s.text_color(t.foreground)).on_click((_e, cx) => this.reload(cx))
      .tooltip(r.syncing ? "updating…" : r.fetchError ? `GitHub unreachable: ${r.fetchError}` : mins === null ? "refresh" : `GitHub: ${mins < 1 ? "just now" : `${mins} min ago`}; click to fetch now`)
      .when(Boolean(r.syncing), (el) => el.loop("opacity", { from: 0.3, to: 1, period: 900 }))
      .child(mins === null || r.syncing || r.fetchError ? "⟳" : mins < 1 ? "⟳ now" : `⟳ ${mins}m`);
    const list = v_flex().id("commits-n").flex_1().min_h(0).overflow_y_scrollbar()
      .children(this.rows.map((c, i) => h_flex().id(`commit-n-${i}`).h(ROW_H).mx(6).rounded(4).items_center().justify_center()
        .cursor_pointer().when(i === this.sel, (el) => el.bg(t.selected)).hover((s) => s.bg(t.hover))
        .tooltip(`${c.subject}\n${c.author} · ${ago(c.time, Date.now() / 1000)} ago`)
        .on_click((_e, cx) => {
          this.sel === i ? this.open() : (this.sel = i);
          this.view.focusSelf();
          cx.notify();
        })
        .child(this.avatar(t, c, 18))));
    return v_flex().size_full().min_h(0).items_center()
      .child(v_flex().pt(8).pb(4).gap(4).items_center().child(this.repoPicker(t, r, face)).child(sync))
      .child(list);
  }

  render(t, cx) {
    const r = this.repo();
    if (!r) return v_flex().px(16).py(12).text_color(t.dim).child("no repos in the config");
    const header = h_flex().px(16).pt(10).pb(4).gap(6).items_center()
      // a repo found open in a space has no project above it: its name in the picker says it all
      .when(!r.open, (el) => el.child(div().font_medium().text_color(t.foreground).child(r.project.name)))
      .child(this.repoPicker(t, r));
    const filters = h_flex().px(16).pb(6).gap(10).text_size(11.5).items_center()
      .children(FILTERS.map((f) => div().id(`filter-${f.key}`).cursor_pointer()
        .text_color(f.key === this.filter ? t.foreground : t.dim).when(f.key === this.filter, (el) => el.font_medium())
        .on_click((_e, cx) => {
          this.filter = f.key;
          this.sel = 0;
          this.reload(cx);
        })
        .child(f.label)))
      .child(div().flex_1())
      .child(this.syncLabel(t, r));
    const list = v_flex().id("commits").flex_1().min_h(0).overflow_y_scrollbar()
      .when(Boolean(this.error), (el) => el.child(div().px(16).py(8).text_color(t.dim).child(this.error)))
      .children(this.rows.map((c, i) => this.row(t, cx, c, i)));
    return v_flex().size_full().min_h(0).text_size(12.5).child(header).child(filters).child(list).child(this.details(t));
  }
}
