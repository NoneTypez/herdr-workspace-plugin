// «Перенести панель во вкладку…» (⌘⇧M = mod.open:move-pane): moves the focused terminal,
// still running, to the right of another tab's panes. Steps come from lib/move.js.

import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { checking, closeOverlay, focused, panes, props, run, spaces, theme } from "herdr";
import { moveTargets, nextMoveStep } from "./lib/move.js";

const TICK_MS = 200;
const STUCK_MS = 3000;

export default class MovePane extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.handle.focus();
    const f = focused();
    this.terminal = f?.terminal ?? null;
    const p = panes().find((x) => x.terminal === this.terminal);
    this.title = p?.name || p?.title || p?.cwd?.split("/").pop() || this.terminal;
    this.targets = this.terminal ? moveTargets(spaces(), f.tab) : [];
    this.at = 0;
    this.target = null;
    this.error = null;
    this.last = null;
    this.lastAt = 0;
    if (checking()) return;
    cx.timer.every(TICK_MS, (cx) => this.tick(cx));
  }

  close() {
    closeOverlay(props()?.overlay);
  }

  choose(i, cx) {
    if (this.target || !this.targets[i]) return;
    this.target = this.targets[i];
    cx.notify();
  }

  tick(cx) {
    if (!this.target || this.error) return;
    const step = nextMoveStep({ panes: panes(), focused: focused() }, this.terminal, this.target);
    if (!step) return this.close();
    const key = JSON.stringify(step);
    const now = Date.now();
    if (key === this.last) {
      if (now - this.lastAt < STUCK_MS) return;
      this.error = `не выполнилось: ${step.command}`;
      cx.notify();
      return;
    }
    this.last = key;
    this.lastAt = now;
    run(step.command, step.args);
  }

  render() {
    const t = theme();
    const rows = this.targets.map((x, i) => {
      const on = i === this.at;
      return h_flex().id(`target-${i}`).h(26).px(8).rounded(6).items_center().cursor_pointer()
        .text_color(on ? t.foreground : t.muted).when(on, (el) => el.bg(t.selected))
        .hover((s) => s.bg(t.hover)).on_click((_e, cx) => this.choose(i, cx))
        .child(div().min_w(0).truncate().child(x.label));
    });
    const status = this.error ?? (this.target ? `переношу в ${this.target.label}…` : null);

    return v_flex().id("move-pane").size_full().min_h(0).p(16).gap(8).rounded(8).bg(t.popover).text_size(13)
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        const n = this.targets.length;
        if (e.key === "escape") this.close();
        else if (e.key === "down" && n) this.at = (this.at + 1) % n;
        else if (e.key === "up" && n) this.at = (this.at + n - 1) % n;
        else if (e.key === "enter") this.choose(this.at, cx);
        else return;
        cx.stop_propagation();
        cx.notify();
      })
      .child(h_flex().items_center().justify_between()
        .child(div().text_size(15).font_semibold().text_color(t.foreground).child("Перенести панель"))
        .child(div().text_size(11).text_color(t.dim).child("Esc")))
      .child(div().text_size(12).text_color(t.dim).truncate()
        .child(this.terminal ? `${this.title} → вправо во вкладку:` : "в фокусе нет терминала"))
      .child(v_flex().flex_1().min_h(0).gap(2).overflow_y_scrollbar().children(rows))
      .when(status !== null, (el) => el.child(div().text_color(this.error ? t.blocked : t.working).child(status)))
      .child(div().text_size(11).text_color(t.dim).child("↑↓ выбрать · Enter перенести · терминал не прерывается"));
  }
}
