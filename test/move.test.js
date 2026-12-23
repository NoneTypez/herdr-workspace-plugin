import { test } from "node:test";
import assert from "node:assert/strict";
import { moveTargets, nextMoveStep } from "../lib/move.js";

const spaces = [
  { id: "s1", name: "Работа", tabs: [{ id: "a", name: "Acme" }, { id: "b", name: "OBSYD" }] },
  { id: "s2", name: "aio", tabs: [{ id: "c", name: "1" }] },
];

test("targets: every tab except the one the pane is in, labelled space · tab", () => {
  assert.deepEqual(moveTargets(spaces, "a"), [
    { space: "s1", tab: "b", label: "Работа · OBSYD" },
    { space: "s2", tab: "c", label: "aio · 1" },
  ]);
});

const target = { space: "s1", tab: "b" };
const pane = (terminal, tab) => ({ pane: `p-${terminal}`, terminal, tab });

test("still in its old tab → park it", () => {
  const world = { panes: [pane("t7", "a")], focused: { space: "s1", tab: "a" } };
  assert.deepEqual(nextMoveStep(world, "t7", target), { command: "terminal.park", args: { terminal: "t7" } });
});

test("parked: show the target space, then the target tab", () => {
  assert.deepEqual(nextMoveStep({ panes: [], focused: { space: "s2", tab: "c" } }, "t7", target), {
    command: "space.select",
    args: { id: "s1" },
  });
  assert.deepEqual(nextMoveStep({ panes: [], focused: { space: "s1", tab: "a" } }, "t7", target), {
    command: "tab.select",
    args: { id: "b" },
  });
});

test("target shown → keep it on the right; already there → done", () => {
  assert.deepEqual(nextMoveStep({ panes: [], focused: { space: "s1", tab: "b" } }, "t7", target), {
    command: "terminal.keep",
    args: { terminal: "t7", place: "right" },
  });
  assert.equal(nextMoveStep({ panes: [pane("t7", "b")], focused: { space: "s1", tab: "b" } }, "t7", target), null);
});
