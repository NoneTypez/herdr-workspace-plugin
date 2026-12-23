// «Утро» (⌘⇧O = mod.open:morning): builds the space from config.morning, one command at a time.
// Herdr's run() returns nothing, so every tick re-reads spaces() and asks lib/morning.js what is
// still missing. Running it again only focuses what exists, then switches to the work layout.

import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { checking, closeOverlay, home, props, readTextFile, run, shared, spaces, theme } from "herdr";
import { CONFIG_PATH, LOCAL_CONFIG_PATH, loadConfig } from "./lib/config.js";
import { describeStep, nextStep } from "./lib/morning.js";

const TICK_MS = 250;
const STUCK_MS = 3000; // the same step still missing after this long: stop and say so
const MAX_STEPS = 12;
const CLOSE_AFTER_TICKS = 4;

export default class Morning extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.handle.focus();
    this.log = [];
    this.state = "loading"; // loading | running | done | error
    this.error = null;
    this.last = null;
    this.lastAt = 0;
    this.doneTicks = 0;
    if (checking()) return;

    cx.spawn(async (cx) => {
      try {
        const base = await readTextFile(`${home()}/${CONFIG_PATH}`);
        if (base === null) throw new Error(`нет файла ~/${CONFIG_PATH}`);
        const local = await readTextFile(`${home()}/${LOCAL_CONFIG_PATH}`);
        this.cfg = loadConfig(base, local, home());
        this.state = "running";
      } catch (e) {
        this.fail(e.message);
      }
      cx.notify();
    });
    cx.timer.every(TICK_MS, (cx) => this.tick(cx));
  }

  fail(message) {
    this.state = "error";
    this.error = message;
  }

  close() {
    closeOverlay(props()?.overlay);
  }

  tick(cx) {
    if (this.state === "done") {
      if (++this.doneTicks >= CLOSE_AFTER_TICKS) this.close();
      return;
    }
    if (this.state !== "running") return;

    const step = nextStep({ layout: shared("layout"), spaces: spaces() }, this.cfg);
    if (!step) {
      this.state = "done";
      cx.notify();
      return;
    }
    const key = JSON.stringify(step);
    const now = Date.now();
    if (key === this.last) {
      if (now - this.lastAt < STUCK_MS) return;
      this.fail(`не выполнилось: ${describeStep(step)} (${step.command})`);
      cx.notify();
      return;
    }
    if (this.log.length >= MAX_STEPS) {
      this.fail(`больше ${MAX_STEPS} шагов — остановлено`);
      cx.notify();
      return;
    }
    this.last = key;
    this.lastAt = now;
    this.log.push(describeStep(step));
    // layout.switch goes last: the dialog may close with the old layout.
    if (step.command === "layout.switch") this.state = "done";
    run(step.command, step.args);
    cx.notify();
  }

  render() {
    const t = theme();
    const status = {
      loading: ["читаю конфиг…", t.dim],
      running: ["собираю…", t.working],
      done: ["готово", t.done],
      error: ["ошибка", t.blocked],
    }[this.state];
    const rows = this.log.map((text, i) => {
      const last = i === this.log.length - 1;
      const pending = last && this.state === "running";
      return h_flex().gap(8).text_color(pending ? t.foreground : t.muted)
        .child(div().w(12).text_color(pending ? t.working : t.done).child(pending ? "·" : "✓"))
        .child(div().min_w(0).truncate().child(text));
    });
    if (this.state === "done" && this.log.length === 0) {
      rows.push(div().text_color(t.muted).child("всё уже на месте"));
    }

    return v_flex().id("morning").size_full().min_h(0).p(18).gap(10).rounded(8).bg(t.popover).text_size(13)
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.key !== "escape") return;
        this.close();
        cx.stop_propagation();
      })
      .child(h_flex().items_center().justify_between()
        .child(div().text_size(15).font_semibold().text_color(t.foreground).child("Утро"))
        .child(div().text_size(11).text_color(status[1]).child(status[0])))
      .child(v_flex().flex_1().min_h(0).gap(4).overflow_y_scrollbar().children(rows))
      .when(this.error !== null, (el) => el.child(div().text_color(t.blocked).child(this.error)))
      .child(div().text_size(11).text_color(t.dim).child("Esc — закрыть"));
  }
}
