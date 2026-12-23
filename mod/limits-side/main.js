// «Лимиты Claude»: a block at the bottom of the left sidebar, right above «This computer».
// Data: ~/.cache/herdr-workspace/limits.json, written by bridge/limits-tap.mjs from Claude Code's
// statusLine. Bars as in the A2 reference: fill = used %, the tick = how much of the window is gone.

import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { checking, exec, home, layout, notify, readTextFile, setShared, theme, watchFolder, window } from "herdr";
import { macNotify } from "./lib/live.js";
import { LOAD_HIGH, parseLoad } from "./lib/load.js";
import { findNode } from "./lib/layout.js";
import { LIMITS_FILE, parseLimits } from "./lib/limits.js";
import { limitAlerts } from "./lib/alerts.js";
import { CORAL, LIMIT, MOTION, TONE } from "./lib/deck.js";

const NARROW_PX = 160;
const RELOAD_MS = 30_000; // reset times and the pace tick move with the clock
const LOAD_MS = 15_000;
const SENT_KEY = "limits.sent";

export default class LimitsSide extends View {
  init(_props, cx) {
    this.view = null;
    this.load = null;
    if (checking()) return;
    this.reload(cx);
    this.readLoad(cx);
    this.watching = false;
    this.watch(cx);
    cx.timer.every(RELOAD_MS, (cx) => {
      this.reload(cx);
      this.watch(cx);
    });
    cx.timer.every(LOAD_MS, (cx) => this.readLoad(cx));
  }

  // The folder appears with the first answer from Claude; until then every reload tick tries again.
  watch(cx) {
    if (this.watching) return;
    this.watching = true;
    const dir = `${home()}/${LIMITS_FILE.split("/").slice(0, -1).join("/")}`;
    cx.spawn(async (cx) => {
      for (;;) {
        try {
          await watchFolder(dir);
        } catch {
          this.watching = false;
          return;
        }
        this.reload(cx);
      }
    });
  }

  reload(cx) {
    cx.spawn(async (cx) => {
      const text = await readTextFile(`${home()}/${LIMITS_FILE}`).catch(() => null);
      this.view = parseLimits(text, Math.floor(Date.now() / 1000));
      this.alert();
      cx.notify();
    });
  }

  alert() {
    let sent = [];
    try {
      sent = JSON.parse(localStorage.getItem(SENT_KEY) ?? "[]");
    } catch {}
    const { alerts, sent: next } = limitAlerts(this.view, sent);
    if (alerts.length === 0) return;
    localStorage.setItem(SENT_KEY, JSON.stringify(next));
    for (const a of alerts) {
      notify({ title: a.title, body: a.body, level: "warning" });
      if (!window()?.active) macNotify(a.title, a.body);
    }
  }

  readLoad(cx) {
    cx.spawn(async (cx) => {
      try {
        const r = await exec("sysctl", ["-n", "vm.loadavg"], { timeout: 5000 });
        this.load = parseLoad(r.stdout);
      } catch {
        this.load = null;
      }
      setShared("rail.load", this.load);
      cx.notify();
    });
  }

  // One row per window: label · bar · used % · reset · (load on the first row).
  // Folded sidebar: per window its label, the percentage coloured by pace and a thin bar (details in the tooltip).
  narrow(t) {
    const live = (this.view?.windows ?? []).filter((w) => !w.missing && !w.expired);
    if (!live.length) {
      return v_flex().id("limits").size_full().items_center().justify_center().border_t(1).border_color(t.border)
        .text_size(10).text_color(t.dim).tooltip("limits: after Claude's first reply").child("limits —");
    }
    return v_flex().id("limits").size_full().px(8).justify_center().gap(3).border_t(1).border_color(t.border)
      .children(live.map((w) => {
        const color = { hot: t.ansi1, ahead: t.ansi3, ok: t.muted }[w.pace.tone];
        return v_flex().id(`pct-${w.key}`).gap(1).tooltip(`${w.label}: ${w.used}%, ${w.pace.word}, resets ${w.reset}`)
          .child(h_flex().justify_between().items_center()
            .child(div().text_size(10).text_color(t.dim).child(w.label))
            .child(div().text_size(11).text_color(color).when(w.pace.tone === "hot", (el) => el.font_semibold()).child(`${w.used}%`)))
          .child(div().w_full().h(2).rounded(1).bg(t.border)
            .child(div().h(2).rounded(1).w(`${Math.min(100, Math.max(0, w.used))}%`).bg(color)));
      }));
  }

  // P4 «Deck» look: two columns under a hairline, inside the shared Pulse card (pulse → limits → mcp).
  column(t, w) {
    const name = { "5h": "Claude 5h", wk: "Week" }[w.label] ?? `Claude ${w.label}`;
    if (w.missing || w.expired) {
      return v_flex().id(`lim-${w.key}`).flex_1().min_w(0).gap(5)
        .child(div().h(16).text_size(11).text_color(t.muted).child(name))
        .child(div().h(2).rounded(1).bg("#ffffff10"))
        .child(div().h(14).text_size(11).text_color(t.dim).child(w.missing ? "no data" : "window reset"));
    }
    const color = { hot: CORAL, ahead: TONE.warn, ok: LIMIT }[w.pace.tone];
    const pct = Math.min(100, Math.max(0, w.used));
    const fill = (h, top, op) => div().id(`limfill-${w.key}-${h}`).absolute().left(0).top(top).h(h).rounded(h / 2)
      .w(`${pct}%`).min_w(4).bg(color).opacity(op);
    return v_flex().id(`lim-${w.key}`).flex_1().min_w(0).gap(5).tooltip(`${name}: ${w.used}%, ${w.pace.word}, resets ${w.reset}`)
      .child(h_flex().h(16).items_end().justify_between()
        .child(div().text_size(11).text_color(t.muted).child(name))
        .child(h_flex().items_end()
          .child(div().text_size(13).font_light().text_color(w.pace.tone === "hot" ? CORAL : t.foreground).child(`${w.used}`))
          .child(div().text_size(9).text_color(t.muted).child("%"))))
      .child(div().relative().h(2).child(div().absolute().left(0).top(0).w_full().h(2).rounded(1).bg("#ffffff10"))
        .child(fill(6, -2, 0.18)).child(fill(2, 0, 1)))
      .child(div().h(14).text_size(11).text_color(t.dim).min_w(0).truncate().child(`resets ${w.reset}`));
  }

  deck(t) {
    const hot = this.load !== null && this.load >= LOAD_HIGH;
    const cols = this.view ? this.view.windows.map((w) => this.column(t, w))
      : [div().flex_1().text_size(11).text_color(t.dim).child("limits: after Claude's first reply")];
    return v_flex().id("limits").size_full().px(8)
      .child(v_flex().flex_1().bg(t.surface).px(12)
        .child(div().h(1).bg("#ffffff12"))
        .child(h_flex().id("limits-cols").pt(10).gap(18)
          .tooltip(this.load === null ? "load average —" : `load average ${this.load.toFixed(2)}${hot ? " — AIO verify will wait" : ""}`)
          .children(cols)));
  }

  render() {
    const t = theme();
    const width = findNode(layout(), "sidebar")?.size?.px ?? 300;
    if (width < NARROW_PX) return this.narrow(t);

    return this.deck(t);
  }
}
