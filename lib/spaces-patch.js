// sheet-side-plus = Herdr's shipped sheet-side mod + a few edits to its spaces.js, made at sync time
// from whatever Herdr ships now (so Herdr's own fixes come along). Every edit names the exact text it
// replaces; when Herdr changes that text, patchSpaces throws and sync stops (nothing half-patched).

const EDITS = [
  {
    why: "import the double view",
    from: 'import { v_flex, h_flex } from "gpui-base";\n',
    to: 'import { v_flex, h_flex } from "gpui-base";\nimport { doubleOf, doubleHeight, doubleMark, doubleName, projectsOf, subRow } from "./double-view.js";\n',
  },
  {
    why: "find the row's double",
    from: "    const letters = lettersOn();\n    return v_flex()\n",
    to: "    const letters = lettersOn();\n    const dbl = tree ? null : doubleOf(w.id);\n    const marks = tree ? null : projectsOf(w.id);\n    return v_flex()\n",
  },
  {
    why: "taller row for its project lines",
    from: "      .h(tree ? 28 : 30)\n      .flex_none()\n      .justify_center()\n      .rounded(7)\n",
    to: "      .h(dbl ? doubleHeight(dbl) : tree ? 28 : 30)\n      .flex_none()\n      .justify_center()\n      .rounded(7)\n      .when(Boolean(dbl), (el) => el.pb(4).border_1().border_color(t.border))\n",
  },
  {
    why: "head line keeps its height; two marks instead of one",
    from: "        h_flex()\n          .gap(9)\n          .items_center()\n          .when(Boolean(tree), el =>",
    to: "        h_flex()\n          .when(Boolean(dbl), el => el.h(30).flex_none())\n          .gap(9)\n          .items_center()\n          .when(Boolean(marks), el => el.child(doubleMark(marks, t, on)))\n          .when(Boolean(tree), el =>",
  },
  // Every space has a mark: its project(s), else a letter of its name in its color (never the bare dot).
  { why: "letter mark when outside projects", from: ".when(!tree && letters, el =>", to: ".when(!tree && !marks, el =>" },
  { why: "no bare dot", from: ".when(!tree && !letters, el =>", to: ".when(false, el =>" },
  {
    why: "folded rail: the same mark",
    from: ".child(lettersOn() ? letterMark(w.name, fill, 18, 10.5)",
    to: ".child(projectsOf(w.id) ? doubleMark(projectsOf(w.id).slice(0, 1), t, w.active) : true ? letterMark(w.name, fill, 18, 10.5)",
  },
  {
    why: "name: OBSYD ⇄ AIO",
    from: ".child(emoji && !tree ? w.name.slice(emoji.length).trimStart() : w.name))",
    to: ".child(dbl ? doubleName(dbl) : emoji && !tree ? w.name.slice(emoji.length).trimStart() : w.name))",
  },
  {
    why: "git tail moves to the project lines",
    from: "          .child(g ? this.gitTail(g, tree, w.name, t) : div().flex_1()),\n      );\n  }\n",
    to: "          .child(g && !dbl ? this.gitTail(g, tree, w.name, t) : div().flex_1()),\n      )\n      .when(Boolean(dbl), (el) => el.children(dbl.map((p, k) => subRow(p, k === dbl.length - 1, t, on, () => {\n        const dragging = this.pressed !== null && this.pressed !== w.id;\n        if (!dragging) {\n          this.pressed = null;\n          this.over = null;\n        }\n        return dragging;\n      }))));\n  }\n",
  },
  // Drag-to-merge (lib/merge.js): a space dropped on the middle of another space moves the terminals of
  // the tab it shows to the right of the other space's shown tab; the top and bottom quarter reorder.
  {
    why: "import merge",
    from: 'import { v_flex, h_flex } from "gpui-base";\n',
    to: 'import { v_flex, h_flex } from "gpui-base";\nimport { focused as focusedNow, notify } from "herdr";\nimport { dropZone, mergeJob, runMerge, shownTab } from "./lib/merge.js";\n',
  },
  {
    why: "merge method",
    from: "  row({ w, i, g, tree }, t, fill, fromIndex, sp) {\n",
    to: `  merge(from, into, cx) {
    if (this.merging) return;
    const all = spaces();
    const job = mergeJob(all, panes(), shownTab(all.find(s => s.id === from))?.id, shownTab(all.find(s => s.id === into))?.id);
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

  row({ w, i, g, tree }, t, fill, fromIndex, sp) {
`,
  },
  {
    why: "drop marks: outline to merge, line to reorder",
    from: "      .when(this.pressed !== null && this.over === w.id && this.pressed !== w.id, (el) => el.child(\n        div().absolute().left(0).right(0).h(2).bg(t.accent)\n          .when(fromIndex < i, line => line.bottom(0))\n          .when(fromIndex > i, line => line.top(0)),\n      ))\n",
    to: "      .when(this.pressed !== null && this.over === w.id && this.pressed !== w.id && this.zone === \"merge\", (el) => el.border_1().border_color(t.accent).bg(t.selected))\n      .when(this.pressed !== null && this.over === w.id && this.pressed !== w.id && this.zone !== \"merge\", (el) => el.child(\n        div().absolute().left(0).right(0).h(2).bg(t.accent)\n          .when(this.zone === \"after\", line => line.bottom(0))\n          .when(this.zone === \"before\", line => line.top(0)),\n      ))\n",
  },
  {
    why: "press starts with no zone",
    from: "      .on_mouse_down(\"left\", () => {\n        this.pressed = w.id;\n        this.over = w.id;\n      })\n",
    to: "      .on_mouse_down(\"left\", () => {\n        this.pressed = w.id;\n        this.over = w.id;\n        this.zone = null;\n      })\n",
  },
  {
    why: "the zone under the pointer",
    from: "      .on_mouse_move((_e, cx) => {\n        if (this.pressed === null) return;\n        const source = sp.find(s => s.id === this.pressed);\n        const over = source && (source.machine ?? null) === (w.machine ?? null) ? w.id : null;\n        if (this.over !== over) {\n          this.over = over;\n          cx.notify();\n        }\n      })\n",
    to: "      .on_mouse_move((e, cx) => {\n        if (this.pressed === null) return;\n        const source = sp.find(s => s.id === this.pressed);\n        const over = source && (source.machine ?? null) === (w.machine ?? null) ? w.id : null;\n        const zone = over === null ? null : dropZone(e.local_position?.y, e.bounds?.height);\n        if (this.over !== over || this.zone !== zone) {\n          this.over = over;\n          this.zone = zone;\n          cx.notify();\n        }\n      })\n",
  },
  {
    why: "drop: merge in the middle, reorder at the edges",
    from: "        if (from !== null && over === w.id && from !== w.id) {\n          const index = spaces().findIndex(s => s.id === w.id);\n          if (index !== -1) run(\"space.move\", { id: from, index: index + 1 });\n        } else if (from === w.id) run(\"space.select\", { id: w.id });\n",
    to: "        const zone = this.zone;\n        this.zone = null;\n        if (from !== null && over === w.id && from !== w.id) {\n          const all = spaces();\n          const index = all.findIndex(s => s.id === w.id);\n          const fromAt = all.findIndex(s => s.id === from);\n          if (zone === \"merge\") this.merge(from, w.id, cx);\n          else if (index !== -1) run(\"space.move\", { id: from, index: (fromAt < index ? index : index + 1) + (zone === \"after\" ? 1 : 0) });\n        } else if (from === w.id) run(\"space.select\", { id: w.id });\n",
  },
];

// Applies `edits` in order; every `from` must occur exactly once. `file` names it in the error.
export function applyEdits(source, edits, file) {
  let out = source;
  for (const e of edits) {
    const n = out.split(e.from).length - 1;
    if (n !== 1) throw new Error(`${file}: правка «${e.why}» — образец найден ${n} раз (нужен ровно 1); Herdr изменил файл`);
    out = out.replace(e.from, () => e.to);
  }
  return out;
}

export function patchSpaces(source) {
  return applyEdits(source, EDITS, "sheet-side/spaces.js");
}
