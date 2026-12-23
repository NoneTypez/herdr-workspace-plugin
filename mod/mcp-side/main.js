// «MCP»: a block right above «Лимиты Claude» — a column, one row per MCP server Claude Code knows:
// green connected · orange needs auth / pending · red failed. Data: `claude mcp list` (lib/mcp.js) in the
// home folder (servers for every folder), then in each folder with servers of its own (~/.claude.json, or a
// project folder with .mcp.json) — those are labelled with their project. Every 5 minutes while the window
// is shown; a click on the block asks again at once.

import { View, div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { checking, exec, home, layout, readTextFile, run, theme, window } from "herdr";
import * as fs from "fs/promises";
import { findNode } from "./lib/layout.js";
import { MCP_ARGS, MCP_EVERY_MS, PAD_PX, ROW_PX, mcpDirs, mergeMcp, parseMcpList } from "./lib/mcp.js";
import { CONFIG_PATH, LOCAL_CONFIG_PATH, loadConfig } from "./lib/config.js";
import { projectOf } from "./lib/projects.js";
import { CORAL, MOTION, TONE, mcpGridPx } from "./lib/deck.js";

const NARROW_PX = 160;

export default class McpSide extends View {
  init(_props, cx) {
    this.rows = null; // null: not asked yet
    this.error = null;
    this.busy = false;
    this.still = false;
    if (checking()) return;
    cx.spawn(async () => {
      try {
        const r = await exec("defaults", ["read", "com.apple.universalaccess", "reduceMotion"], { timeout: 3000 });
        this.still = r.stdout.trim() === "1";
      } catch {}
    });
    this.poll(cx);
    cx.timer.every(MCP_EVERY_MS, (cx) => {
      if (window()?.visible !== false) this.poll(cx);
    });
  }

  poll(cx) {
    if (this.busy) return;
    this.busy = true;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const r = await exec("claude", MCP_ARGS, { cwd: home(), timeout: 60000 });
        const global = parseMcpList(r.stdout);
        this.error = r.code === 0 ? null : (r.stderr || "").trim().split("\n")[0] || `claude mcp list: code ${r.code}`;
        const cfg = await this.config();
        const perDir = [];
        for (const dir of await this.dirs(cfg)) {
          try {
            const d = await exec("claude", MCP_ARGS, { cwd: dir, timeout: 60000 });
            const key = cfg ? projectOf(dir, cfg) : null;
            perDir.push({ where: key ? cfg.projects[key].name : dir.split("/").pop(), rows: parseMcpList(d.stdout) });
          } catch {}
        }
        this.rows = mergeMcp(global, perDir);
      } catch (e) {
        this.error = e.message;
      }
      this.busy = false;
      this.fit();
      cx.notify();
    });
  }

  async config() {
    try {
      const base = await readTextFile(`${home()}/${CONFIG_PATH}`);
      const local = await readTextFile(`${home()}/${LOCAL_CONFIG_PATH}`).catch(() => null);
      return loadConfig(base, local, home());
    } catch {
      return null;
    }
  }

  // Folders with servers of their own: ~/.claude.json, plus our project folders (and repos) with a .mcp.json.
  async dirs(cfg) {
    const out = new Set(mcpDirs(await readTextFile(`${home()}/.claude.json`).catch(() => "")));
    for (const p of Object.values(cfg?.projects ?? {})) {
      for (const dir of [p.folder, ...(p.repos ?? []).map((r) => `${p.folder}/${r}`)]) {
        try {
          await fs.access(`${dir}/.mcp.json`);
          out.add(dir);
        } catch {}
      }
    }
    return [...out].filter((d) => d !== home());
  }

  color(t, tone) {
    return { ok: t.ansi2, warn: t.ansi3, fail: t.ansi1 }[tone] ?? t.dim;
  }

  // The block grows and shrinks with the list: one row per server (lib/mcp.js mcpBlockPx).
  fit() {
    const want = mcpGridPx(this.rows?.length ?? 0) + 8; // P4 look: chips two a row, 8 px before the footer
    if (findNode(layout(), "mcp")?.size?.px === want) return;
    try {
      run("layout.resize", { id: "mcp", px: want });
    } catch {}
  }

  // Folded sidebar: «MCP» and one line per server — its dot and the start of its name (all in the tooltip).
  narrow(t, rows) {
    const bad = rows.filter((r) => r.tone !== "ok").length;
    return v_flex().id("mcp").size_full().px(6).py(PAD_PX).border_t(1).border_color(t.border).overflow_hidden()
      .cursor_pointer().hover((s) => s.bg(t.hover)).on_click((_e, cx) => this.poll(cx))
      .tooltip(this.busy ? "checking…" : "click to check again")
      .child(h_flex().h(ROW_PX).justify_center().items_center().text_size(10).font_medium()
        .text_color(bad ? t.ansi3 : t.dim).child(this.busy && !this.rows ? "MCP…" : "MCP"))
      .children(rows.map((r) => h_flex().id(`mcp-${r.name}-${r.where ?? ""}`).h(ROW_PX).gap(4).items_center()
        .tooltip(`${r.name}${r.where ? ` (${r.where})` : ""}: ${r.status}`)
        .child(div().w(8).flex_none().text_size(8).text_color(this.color(t, r.tone)).child("●"))
        .child(div().min_w(0).truncate().text_size(10).text_color(r.tone === "ok" ? t.dim : t.foreground).child(r.short))));
  }

  // P4 «Deck» look: the bottom of the shared Pulse card — head with a pip per server, chips two to a row.
  chip(t, r) {
    const tone = { ok: TONE.ok, warn: TONE.warn, fail: CORAL }[r.tone] ?? t.dim;
    const tip = `${r.name}${r.where ? ` (${r.where})` : ""}: ${r.status}`;
    const el = h_flex().id(`mcp-${r.name}-${r.where ?? ""}`).flex_1().min_w(0).h(20).px(8).gap(6).items_center().rounded(6)
      .text_size(11.5).text_color(t.muted).tooltip(tip);
    if (r.tone === "ok") {
      const dot = div().id(`led-${r.name}-${r.where ?? ""}`).size(5).flex_none().rounded_full().bg(tone);
      return el.bg(t.hover)
        .child(this.still ? dot : dot.loop("opacity", { from: 0.55, to: 1, period: MOTION.led, easing: "ease-in-out" }))
        .child(div().min_w(0).truncate().child(r.short));
    }
    return el.border_1().border_color(`${tone}55`)
      .child(div().size(5).flex_none().rounded_full().border_1().border_color(tone))
      .child(div().flex_1().min_w(0).truncate().child(r.short))
      .child(div().flex_none().text_size(11).text_color(tone).child(r.tone === "fail" ? "off" : "auth"));
  }

  deck(t, rows) {
    const ok = rows.filter((r) => r.tone === "ok").length;
    const pips = rows.slice(0, 10).map((r, i) => {
      const c = { ok: TONE.ok, warn: TONE.warn, fail: CORAL }[r.tone] ?? t.dim;
      return r.tone === "ok" ? div().w(12).h(3).rounded(2).bg(c) : div().w(12).h(3).rounded(2).border_1().border_color(`${c}aa`);
    });
    const head = h_flex().id("mcp-head").h(16).gap(8).items_center().text_size(11).cursor_pointer()
      .tooltip(this.busy ? "checking…" : "click to check again").on_click((_e, cx) => this.poll(cx))
      .child(div().text_color(t.muted).child("MCP"))
      .child(div().text_color(t.foreground).child(rows.length ? `${ok}/${rows.length}` : ""))
      .child(h_flex().ml_auto().gap(4).items_center()
        .when(this.busy, (el) => el.child(div().text_color(t.dim).child("checking…")))
        .when(!this.busy, (el) => el.children(pips)));
    const pairs = [];
    for (let i = 0; i < rows.length; i += 2) {
      pairs.push(h_flex().gap(4).child(this.chip(t, rows[i]))
        .child(rows[i + 1] ? this.chip(t, rows[i + 1]) : div().flex_1()));
    }
    const body = this.error && !rows.length
      ? [div().min_w(0).truncate().text_size(11.5).text_color(CORAL).child(this.error)]
      : this.rows && !rows.length ? [div().text_size(11.5).text_color(t.dim).child("no servers")] : pairs;
    return v_flex().id("mcp").size_full().px(8).pb(8)
      .child(v_flex().flex_1().bg(t.surface).rounded_b(12).px(12).pt(10).pb(10).gap(6).overflow_hidden()
        .child(head).child(v_flex().gap(4).children(body)));
  }

  render(cx) {
    const t = theme();
    const width = findNode(layout(), "sidebar")?.size?.px ?? 300;
    const rows = this.rows ?? [];
    if (width < NARROW_PX) return this.narrow(t, rows);
    return this.deck(t, rows);
  }
}
