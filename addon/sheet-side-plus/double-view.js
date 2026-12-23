// sheet-side-plus: how Spaces draws a «двойной» space (one space, two or more of our projects).
// Every space shows its project mark(s); a double one also gets its project lines.
// The data comes from shared("rail.spaces"), filled by side-tabs (lib/double.js).
// Row: two overlapping project marks, «OBSYD ⇄ AIO», then one line per project:
//   ├ ● OBSYD   main
//   └ ⠋ AIO     aio/task-52
// A line's click focuses that project's terminal.

import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { run, shared } from "herdr";

export const SUB_H = 20;
const SPIN = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];

// The space's projects (≥ 1), or null when it is outside them all.
export function projectsOf(id) {
  const d = (shared("rail.spaces") ?? {})[id];
  return Array.isArray(d) && d.length >= 1 ? d : null;
}

export function doubleOf(id) {
  const d = projectsOf(id);
  return d && d.length >= 2 ? d : null;
}

export const doubleHeight = (dbl) => 30 + dbl.length * SUB_H + 6; // + bottom padding 4, border 2
export const doubleName = (dbl) => dbl.map((p) => p.name).join(" ⇄ ");

const mark = (p, size, ring) => h_flex().size(size).flex_none().rounded(5).bg(p.color)
  .border_2().border_color(ring).items_center().justify_center()
  .text_size(9.5).font_bold().text_color("#ffffff").child(p.letter);

// The project marks (one, two or three), each tucked under the next.
export function doubleMark(dbl, t, on) {
  const ring = on ? t.selected : t.chrome;
  return h_flex().flex_none().items_center()
    .children(dbl.slice(0, 3).map((p, i) => div().when(i > 0, (el) => el.ml(-7)).child(mark(p, 18, ring))));
}

function dot(t, status) {
  if (status === "working") return div().w(10).flex_none().text_size(11).text_color(t.working).frames(SPIN, 90).child(SPIN[0]);
  const glyph = status === "blocked" ? "◆" : status === "done" ? "✓" : status ? "○" : "·";
  return div().w(10).flex_none().text_size(10).text_color(t[status] ?? t.dim).child(glyph);
}

// `done()`: clears the row's own press state (the line stops the press from reaching the row) and
// returns true while another space is being dragged here: then the drop goes on to the row.
export function subRow(p, last, t, on, done) {
  const branch = p.branch && p.branch !== "main" && p.branch !== "master" ? p.branch : p.branch ?? "";
  return h_flex().id(`dbl-${p.key}-${p.terminal}`).h(SUB_H).pl(16).pr(4).gap(6).items_center().rounded(5)
    .text_size(12).cursor_pointer().hover((s) => s.bg(t.hover))
    .on_mouse_up("left", (_e, cx) => {
      if (done()) return;
      cx.stop_propagation();
      if (p.terminal) run("pane.focus", { terminal: p.terminal });
      cx.notify();
    })
    .child(div().w(10).flex_none().text_color(t.dim).child(last ? "└" : "├"))
    .child(div().w(3).h(12).flex_none().rounded(2).bg(p.color))
    .child(dot(t, p.status))
    .child(div().flex_1().min_w(0).truncate().text_color(on ? t.foreground : t.muted).child(p.name))
    .child(div().flex_none().max_w(110).truncate().text_size(11.5).text_color(t.dim).child(branch));
}
