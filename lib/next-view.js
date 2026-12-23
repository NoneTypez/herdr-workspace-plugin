// The window behind ⌘⇧N («Следующая задача») and ⌘⇧H («Handoff»): the three projects with their «дальше».
//   Enter — a new tab in the project folder with its agent; once it is ready the launch line is pasted,
//           not sent (via the clipboard; the clipboard's text is put back). H — the handoff in Obsidian.
// mode "handoff": the focused pane's project opens at once; elsewhere the list is shown.

import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { agents, checking, closeOverlay, exec, focused, home, panes, props, readTextFile, run, theme } from "herdr";
import { CONFIG_PATH, LOCAL_CONFIG_PATH, loadConfig, paneArgv } from "./config.js";
import { projectOf } from "./projects.js";
import { loadNext, obsidianUrl } from "./vault.js";

const TICK_MS = 250;
const READY_TIMEOUT_MS = 30000;
const SETTLE_MS = 800; // the agent says idle a moment before its input box takes keys

export function makeNextView(mode) {
  return class NextView extends View {
    init(_props, cx) {
      this.handle = cx.focus_handle();
      this.handle.focus();
      this.items = [];
      this.at = 0;
      this.status = null;
      this.error = null;
      this.launching = null;
      this.restore = null;
      if (checking()) return;
      cx.spawn(async (cx) => {
        try {
          const cfg = loadConfig(
            await readTextFile(`${home()}/${CONFIG_PATH}`),
            await readTextFile(`${home()}/${LOCAL_CONFIG_PATH}`),
            home(),
          );
          const next = await loadNext(cfg);
          this.cfg = cfg;
          this.items = Object.values(cfg.projects).map((p) => ({ p, n: next[p.key] }));
          const f = focused();
          const cwd = panes().find((x) => x.terminal === f?.terminal)?.cwd;
          const here = projectOf(cwd, cfg);
          const i = this.items.findIndex((x) => x.p.key === here);
          if (i >= 0) this.at = i;
          if (mode === "handoff" && i >= 0) return this.openHandoff(i);
        } catch (e) {
          this.error = e.message;
        }
        cx.notify();
      });
      cx.timer.every(TICK_MS, (cx) => this.tick(cx));
    }

    close() {
      closeOverlay(props()?.overlay);
    }

    openHandoff(i) {
      const n = this.items[i]?.n;
      if (!n?.file) {
        this.error = "нет данных: handoff";
        return;
      }
      exec("open", [obsidianUrl(n.file)], { timeout: 5000 }).catch(() => null);
      this.close();
    }

    launch(i) {
      const it = this.items[i];
      if (!it || this.launching) return;
      if (!it.n?.launch) {
        this.error = "нет строки запуска";
        return;
      }
      this.launching = { before: new Set(panes().map((x) => x.terminal)), text: it.n.launch, started: Date.now(), terminal: null, readyAt: 0 };
      this.status = `открываю ${it.p.name}…`;
      run("tab.new", { name: it.p.name, folder: it.p.folder, argv: paneArgv(this.cfg, it.p.key) ?? undefined });
    }

    tick(cx) {
      if (this.restore && Date.now() >= this.restore.at) {
        if (this.restore.old !== undefined) cx.write_to_clipboard(this.restore.old);
        this.restore = null;
        return this.close();
      }
      const l = this.launching;
      if (!l || this.error) return;
      if (Date.now() - l.started > READY_TIMEOUT_MS) {
        this.error = "агент не ответил за 30 с; строка не вставлена";
        cx.notify();
        return;
      }
      if (!l.terminal) l.terminal = panes().find((x) => x.terminal && !l.before.has(x.terminal))?.terminal ?? null;
      if (!l.terminal) return;
      const a = agents().find((x) => x.address === l.terminal);
      if (!a || a.status === "working") return;
      if (!l.readyAt) {
        l.readyAt = Date.now();
        return;
      }
      if (Date.now() - l.readyAt < SETTLE_MS) return;
      const old = cx.read_from_clipboard();
      cx.write_to_clipboard(l.text);
      run("terminal.paste", { terminal: l.terminal });
      this.launching = null;
      this.restore = { old, at: Date.now() + 400 };
    }

    render() {
      const t = theme();
      const rows = this.items.map(({ p, n }, i) => {
        const on = i === this.at;
        const next = n?.missing || !n ? "нет данных: handoff" : n.next;
        return v_flex().id(`p-${p.key}`).px(10).py(6).gap(2).rounded(6).cursor_pointer()
          .when(on, (el) => el.bg(t.selected)).hover((s) => s.bg(t.hover))
          .on_click((_e, cx) => {
            this.at = i;
            mode === "handoff" ? this.openHandoff(i) : this.launch(i);
            cx.notify();
          })
          .child(h_flex().justify_between()
            .child(div().font_medium().text_color(on ? t.foreground : t.muted).child(p.name))
            .when(Boolean(n?.plan), (el) => el.child(div().text_size(11.5).text_color(t.dim).child(`${n.plan.done}/${n.plan.total}`))))
          .child(div().max_h(34).overflow_hidden().text_size(12).text_color(t.dim).child(`→ ${next}`))
          .when(on && mode !== "handoff" && Boolean(n?.launch), (el) =>
            el.child(div().max_h(34).overflow_hidden().text_size(11.5).text_color(t.muted).child(`⏎ ${n.launch}`)));
      });
      const line = this.error ?? this.status;
      const help = mode === "handoff" ? "↑↓ выбрать · Enter открыть в Obsidian · Esc" : "↑↓ выбрать · Enter вставить строку запуска (без отправки) · H handoff · Esc";

      return v_flex().id("next-view").size_full().min_h(0).p(16).gap(8).rounded(8).bg(t.popover).text_size(13)
        .track_focus(this.handle)
        .on_key_down((e, cx) => {
          const n = this.items.length;
          if (e.key === "escape") this.close();
          else if (e.key === "down" && n) this.at = (this.at + 1) % n;
          else if (e.key === "up" && n) this.at = (this.at + n - 1) % n;
          else if (e.key === "enter") mode === "handoff" ? this.openHandoff(this.at) : this.launch(this.at);
          else if (e.key === "h" && mode !== "handoff") this.openHandoff(this.at);
          else return;
          cx.stop_propagation();
          cx.notify();
        })
        .child(div().text_size(15).font_semibold().text_color(t.foreground).child(mode === "handoff" ? "Handoff" : "Следующая задача"))
        .child(v_flex().flex_1().min_h(0).gap(2).overflow_y_scrollbar().children(rows))
        .when(line !== null, (el) => el.child(div().text_color(this.error ? t.blocked : t.working).child(line)))
        .child(div().text_size(11).text_color(t.dim).child(help));
    }
  };
}
