import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SIDE_TABS, STACK_ID, toWorkLayout, findNode } from "../lib/layout.js";

const load = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8"));
const main = load("main-layout.json");
const workV2 = load("work-v2.json");

function ids(node, out = []) {
  if (node.id) out.push(node.id);
  for (const c of node.children ?? []) ids(c, out);
  return out;
}

test("sidebar: search, tabs, stack, pulse, limits, mcp, footer — 300 px", () => {
  const work = toWorkLayout(main);
  const sidebar = findNode(work, "sidebar");
  assert.deepEqual(sidebar.children.map((c) => c.id), ["sidebar-top", "side-tabs", STACK_ID, "pulse", "limits", "mcp", "sidebar-footer"]);
  assert.deepEqual(findNode(work, "mcp").content, { mod: "mcp-side" });
  assert.equal(findNode(work, "mcp").size.px, 94);
  assert.deepEqual(findNode(work, "pulse").content, { mod: "pulse-side" });
  assert.equal(findNode(work, "pulse").size.px, 150);
  assert.equal(sidebar.size.px, 300);
  assert.equal(findNode(work, "side-tabs").size.px, 64);
  assert.equal(findNode(work, "limits").size.px, 54);
});

test("the stack holds Обзор, Git, PRs, Issues and (hidden, no tab) Herdr's Spaces lists; Обзор first", () => {
  const work = toWorkLayout(main);
  const stack = findNode(work, STACK_ID);
  assert.equal(stack.type, "stack");
  assert.equal(stack.active, "overview");
  assert.deepEqual(stack.children.map((c) => c.id), ["overview", "git", "gates", "issues", "sidebar-lists"]);
  assert.deepEqual(SIDE_TABS.map((t) => t.child), ["overview", "git", "gates", "issues"]);
  assert.equal(findNode(work, "space-deck"), null);
  assert.deepEqual(SIDE_TABS.map((t) => t.label), ["Overview", "Git", "PRs", "Issues"]);
  assert.deepEqual(findNode(work, "overview").content, { mod: "rail", props: { view: "overview" } });
  assert.deepEqual(findNode(work, "git").content, { mod: "rail", props: { view: "git" } });
  assert.deepEqual(findNode(work, "gates").content, { mod: "rail", props: { view: "gates" } });
  assert.deepEqual(findNode(work, "issues").content, { mod: "rail", props: { view: "issues" } });
  // Herdr's lists stay as they are, except that Spaces is drawn by our patched copy of sheet-side.
  const lists = structuredClone(findNode(main, "sidebar-lists"));
  findNode(lists, "spaces").content.mod = "sheet-side-plus";
  assert.deepEqual(findNode(work, "sidebar-lists"), lists);
});

test("no right rail: the sheet is back directly in work-body", () => {
  const work = toWorkLayout(main);
  assert.equal(findNode(work, "rail"), null);
  assert.equal(findNode(work, "sheet-rail"), null);
  assert.ok(findNode(work, "work-body").children.some((c) => c.id === "sheet"));
});

test("an older work layout (v2, right rail) turns into the same thing", () => {
  // Structure, not floats: Herdr re-saves numbers with float noise (veil 0.15 → 0.1500000059…).
  const shape = (n) => ({ id: n.id, type: n.type, content: n.content?.mod ?? null, children: (n.children ?? []).map(shape) });
  assert.deepEqual(shape(toWorkLayout(workV2)), shape(toWorkLayout(main)));
  assert.equal(findNode(toWorkLayout(workV2), "sidebar").size.px, 300);
});

test("does not change the input tree", () => {
  const before = JSON.stringify(main);
  toWorkLayout(main);
  assert.equal(JSON.stringify(main), before);
});

test("is idempotent and keeps ids unique", () => {
  const once = toWorkLayout(main);
  assert.deepEqual(toWorkLayout(once), once);
  const all = ids(once);
  assert.equal(new Set(all).size, all.length);
});

test("keeps everything else of main, including options", () => {
  const work = toWorkLayout(main);
  assert.deepEqual(work.options, main.options);
  for (const id of ids(main)) assert.ok(findNode(work, id), `missing ${id}`);
});

test("fails loudly when an anchor is missing", () => {
  const broken = structuredClone(main);
  const sidebar = findNode(broken, "sidebar");
  sidebar.children = sidebar.children.filter((c) => c.id !== "sidebar-footer");
  assert.throws(() => toWorkLayout(broken), /sidebar-footer/);
});

test("the focused terminal's border is the quiet active color, not the theme accent", () => {
  const work = toWorkLayout(main);
  assert.equal(findNode(work, "main").content.pane.focus.color, "#7d8fb3b3");
});

test("the tab strip is our patched copy of sheet-tabs", () => {
  const work = toWorkLayout(main);
  if (findNode(main, "tabs")?.content?.mod !== "sheet-tabs") return;
  assert.equal(findNode(work, "tabs").content.mod, "sheet-tabs-plus");
});
