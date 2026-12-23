// sheet-tabs-plus = Herdr's shipped sheet-tabs mod + drag-to-merge (lib/merge.js), made at sync time
// from whatever Herdr ships now. A tab dropped on the middle of another tab moves its terminals to the
// right of that tab's panes; the left and right quarter reorder as before. Same rules as spaces-patch:
// every edit names the exact text it replaces, and a changed shipped file stops the sync.

import { applyEdits } from "./spaces-patch.js";

export const TABS_MOD = "sheet-tabs-plus";

const EDITS = [
  {
    why: "import merge",
    from: 'from "./sidebar.js";\n',
    to: 'from "./sidebar.js";\nimport { focused as focusedNow, notify } from "herdr";\nimport { dropZone, mergeJob, runMerge } from "./lib/merge.js";\n',
  },
  {
    why: "merge method",
    from: "  savePanel(space, value) {\n",
    to: `  // Drag-to-merge: the dragged tab's terminals go right of this one's panes.
  merge(from, into, cx) {
    if (this.merging) return;
    const job = mergeJob(spaces(), panes(), from, into);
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

  savePanel(space, value) {
`,
  },
  {
    why: "drop marks, zone under the pointer, merge or reorder on release",
    from: `        .text_color(ink)
        .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); this.pressed = c.id; if (e.click_count === 2) run("tab.rename", { id: c.id }); })
        .on_mouse_up("left", () => {
          const from = this.pressed; this.pressed = null;
          if (from && from !== c.id && shown.some(tab => tab.id === from)) run("tab.move", { id: from, index: i + 1 });
          else run("tab.select", { id: c.id });
        })
`,
    to: `        .text_color(ink)
        .when(this.pressed === c.id && Boolean(this.over), el => el.opacity(0.5))
        .when(this.over?.id === c.id && this.over.zone === "merge", el => el.bg(t.selected).border_1().border_color(t.accent))
        .when(this.over?.id === c.id && this.over.zone !== "merge", el => el.relative().child(div().absolute().top(6).bottom(0).w(2).bg(t.accent)
          .when(this.over.zone === "before", bar => bar.left(0)).when(this.over.zone === "after", bar => bar.right(0))))
        .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); this.pressed = c.id; this.over = null; if (e.click_count === 2) run("tab.rename", { id: c.id }); })
        .on_mouse_move((e, cx) => {
          if (!this.pressed || this.pressed === c.id || e.pressed_button !== "left") return;
          const zone = dropZone(e.local_position?.x, e.bounds?.width);
          if (this.over?.id === c.id && this.over.zone === zone) return;
          this.over = { id: c.id, zone };
          cx.notify();
        })
        .on_mouse_up("left", (e, cx) => {
          const from = this.pressed; this.pressed = null;
          const zone = this.over?.id === c.id ? this.over.zone : dropZone(e.local_position?.x, e.bounds?.width);
          this.over = null;
          const fromAt = shown.findIndex(tab => tab.id === from);
          if (from && from !== c.id && fromAt !== -1) {
            if (zone === "merge") this.merge(from, c.id, cx);
            else run("tab.move", { id: from, index: (fromAt < i ? i : i + 1) + (zone === "after" ? 1 : 0) });
          } else run("tab.select", { id: c.id });
          cx.notify();
        })
`,
  },
  {
    why: "a merged tab is named after its parts (shared rail.tabs from side-tabs), unless the person named it",
    from: "      const name = label(c, lead);\n",
    to: "      const parts = c.named ? null : (shared(\"rail.tabs\") ?? {})[c.id];\n      const name = parts?.length >= 2 ? parts.map(p => p.name).join(\" | \") : label(c, lead);\n",
  },
  {
    why: "a release or a let-go elsewhere ends the drag",
    from: `      .on_window_mouse_move(e => { if (e.pressed_button !== "left") this.pressed = null; })
      .on_mouse_up("left", () => { this.pressed = null; })
`,
    to: `      .on_window_mouse_move((e, cx) => { if (e.pressed_button !== "left" && (this.pressed || this.over)) { this.pressed = null; this.over = null; cx.notify(); } })
      .on_mouse_up("left", (_e, cx) => { if (this.over) cx.notify(); this.pressed = null; this.over = null; })
`,
  },
];

export function patchTabs(source) {
  return applyEdits(source, EDITS, "sheet-tabs/main.js");
}
