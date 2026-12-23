import { test } from "node:test";
import assert from "node:assert/strict";
import { dropZone, mergeJob, nextMergeStep, runMerge, shownTab } from "../lib/merge.js";

const spaces = [
  { id: "s1", name: "Работа", tabs: [{ id: "a", active: true }, { id: "b", active: false }] },
  { id: "s2", name: "aio", tabs: [{ id: "c", active: true }] },
];
const pane = (terminal, tab) => ({ pane: `p-${terminal}`, terminal, tab });

test("drop zone: a quarter at each end reorders, the middle merges", () => {
  assert.equal(dropZone(10, 100), "before");
  assert.equal(dropZone(25, 100), "merge");
  assert.equal(dropZone(50, 100), "merge");
  assert.equal(dropZone(75, 100), "merge");
  assert.equal(dropZone(90, 100), "after");
  assert.equal(dropZone(undefined, 100), "merge");
  assert.equal(dropZone(5, 0), "merge");
});

test("shown tab: the active one, else the first", () => {
  assert.equal(shownTab(spaces[0]).id, "a");
  assert.equal(shownTab({ tabs: [{ id: "x" }, { id: "y" }] }).id, "x");
  assert.equal(shownTab(null), null);
});

test("job: every terminal of the dragged tab, mod panes left alone", () => {
  const panes = [pane("t1", "a"), { pane: "pm", terminal: null, mod: "files", tab: "a" }, pane("t2", "a"), pane("t3", "c")];
  assert.deepEqual(mergeJob(spaces, panes, "a", "c"), {
    terminals: ["t1", "t2"],
    source: { space: "s1", tab: "a" },
    target: { space: "s2", tab: "c" },
  });
  assert.equal(mergeJob(spaces, panes, "a", "a"), null);
  assert.equal(mergeJob(spaces, panes, "b", "c"), null, "no terminals");
  assert.equal(mergeJob(spaces, panes, "a", "zz"), null, "unknown tab");
});

const job = { terminals: ["t1", "t2"], source: { space: "s1", tab: "a" }, target: { space: "s1", tab: "b" } };

test("steps: one terminal at a time, park → select → keep", () => {
  const world = (panes, tab) => ({ spaces, panes, focused: { space: "s1", tab } });
  assert.deepEqual(nextMergeStep(world([pane("t1", "a"), pane("t2", "a")], "a"), job), {
    command: "terminal.park", args: { terminal: "t1" },
  });
  assert.deepEqual(nextMergeStep(world([pane("t2", "a")], "a"), job), { command: "tab.select", args: { id: "b" } });
  assert.deepEqual(nextMergeStep(world([pane("t2", "a")], "b"), job), {
    command: "terminal.keep", args: { terminal: "t1", place: "right" },
  });
  assert.deepEqual(nextMergeStep(world([pane("t1", "b"), pane("t2", "a")], "b"), job), {
    command: "terminal.park", args: { terminal: "t2" },
  });
});

test("all moved: the emptied source tab closes, then done", () => {
  const moved = [pane("t1", "b"), pane("t2", "b")];
  assert.deepEqual(nextMergeStep({ spaces, panes: moved, focused: { space: "s1", tab: "b" } }, job), {
    command: "tab.close", args: { id: "a" }, last: true,
  });
  const gone = [{ ...spaces[0], tabs: [spaces[0].tabs[1]] }, spaces[1]];
  assert.equal(nextMergeStep({ spaces: gone, panes: moved, focused: { space: "s1", tab: "b" } }, job), null);
  const kept = [...moved, { pane: "pm", terminal: null, mod: "files", tab: "a" }];
  assert.equal(nextMergeStep({ spaces, panes: kept, focused: { space: "s1", tab: "b" } }, job), null, "a mod pane keeps its tab");
});

// A fake timer and a fake Herdr that applies each command to the world.
function fakeHerdr(world) {
  const ran = [];
  let tick = null;
  const timer = { every: (_ms, fn) => { tick = fn; return { cancel: () => { tick = null; } }; } };
  const run = (command, args) => {
    ran.push(command);
    if (command === "terminal.park") world.panes = world.panes.filter((p) => p.terminal !== args.terminal);
    if (command === "tab.select") world.focused = { ...world.focused, tab: args.id };
    if (command === "terminal.keep") world.panes.push(pane(args.terminal, world.focused.tab));
    if (command === "tab.close") world.spaces = world.spaces.map((s) => ({ ...s, tabs: s.tabs.filter((t) => t.id !== args.id) }));
  };
  return { ran, timer, run, read: () => world, step: () => tick?.(), running: () => tick !== null };
}

test("runner: carries the job through and reports done", () => {
  const h = fakeHerdr({ spaces, panes: [pane("t1", "a"), pane("t2", "a")], focused: { space: "s1", tab: "a" } });
  let result;
  runMerge(job, { timer: h.timer, run: h.run, read: h.read, done: (e) => { result = e; } });
  for (let i = 0; i < 20 && h.running(); i++) h.step();
  assert.deepEqual(h.ran, ["terminal.park", "tab.select", "terminal.keep", "terminal.park", "terminal.keep", "tab.close"]);
  assert.equal(result, null);
  assert.equal(h.running(), false);
});

test("runner: a command that does nothing stops it with an error", () => {
  const h = fakeHerdr({ spaces, panes: [pane("t1", "a")], focused: { space: "s1", tab: "a" } });
  let result;
  const realNow = Date.now;
  let now = 0;
  Date.now = () => now;
  try {
    runMerge(job, { timer: h.timer, run: () => {}, read: h.read, done: (e) => { result = e; } });
    h.step();
    now = 1000; h.step();
    now = 3500; h.step();
  } finally {
    Date.now = realNow;
  }
  assert.equal(result, "не выполнилось: terminal.park");
  assert.equal(h.running(), false);
});
