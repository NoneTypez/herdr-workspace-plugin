import { test } from "node:test";
import assert from "node:assert/strict";
import { loadConfig } from "../lib/config.js";
import { nextStep } from "../lib/morning.js";

const cfg = loadConfig(
  JSON.stringify({
    defaultArgv: ["claude"],
    projects: {
      acme: { name: "Acme", folder: "/p/acme" },
      obsyd: { name: "OBSYD", folder: "/p/obsyd" },
      aio: { name: "AIO", folder: "/p/aio", argv: null },
    },
    morning: {
      layout: "work",
      space: "Работа",
      tabs: [
        { name: "Acme", panes: ["acme"] },
        { name: "OBSYD | AIO", panes: ["obsyd", "aio"] },
      ],
    },
  }),
  null,
  "/home",
);

const tab = (id, name, panes, active = false) => ({ id, name, named: true, panes, active });
const space = (id, name, tabs, active = false, named = true) => ({ id, name, named, active, tabs });
const other = space("s0", "obsyd", [tab("x", "1", 1, true)], true, false);

test("empty window: make the space with the first tab", () => {
  const step = nextStep({ layout: "main", spaces: [other] }, cfg);
  assert.deepEqual(step, {
    command: "space.new",
    args: { name: "Работа", folder: "/p/acme", tab: "Acme", argv: ["claude"] },
  });
});

test("an unnamed space that happens to be called Работа is not ours", () => {
  const fake = space("s9", "Работа", [tab("y", "1", 1)], false, false);
  const step = nextStep({ layout: "main", spaces: [fake] }, cfg);
  assert.equal(step.command, "space.new");
});

test("space exists: add the missing tab into that space", () => {
  const s = space("s1", "Работа", [tab("t1", "Acme", 1, true)], true);
  const step = nextStep({ layout: "main", spaces: [other, s] }, cfg);
  assert.deepEqual(step, {
    command: "tab.new",
    args: { name: "OBSYD | AIO", space: "s1", folder: "/p/obsyd", argv: ["claude"] },
  });
});

test("tab short of panes: show it first", () => {
  const s = space("s1", "Работа", [tab("t1", "Acme", 1, true), tab("t2", "OBSYD | AIO", 1)], true);
  assert.deepEqual(nextStep({ layout: "main", spaces: [s] }, cfg), {
    command: "tab.select",
    args: { id: "t2" },
  });
});

test("space not shown: show it before splitting", () => {
  const s = space("s1", "Работа", [tab("t1", "Acme", 1), tab("t2", "OBSYD | AIO", 1, true)], false);
  assert.deepEqual(nextStep({ layout: "main", spaces: [other, s] }, cfg), {
    command: "space.select",
    args: { id: "s1" },
  });
});

test("tab shown and short of panes: open the next pane on the right, shell when argv is null", () => {
  const s = space("s1", "Работа", [tab("t1", "Acme", 1), tab("t2", "OBSYD | AIO", 1, true)], true);
  assert.deepEqual(nextStep({ layout: "main", spaces: [s] }, cfg), {
    command: "terminal.open",
    args: { place: "right", folder: "/p/aio" },
  });
});

test("built: go back to the first tab, then switch layout last", () => {
  const built = (activeTab) =>
    space("s1", "Работа", [tab("t1", "Acme", 1, activeTab === 1), tab("t2", "OBSYD | AIO", 2, activeTab === 2)], true);
  assert.deepEqual(nextStep({ layout: "main", spaces: [built(2)] }, cfg), {
    command: "tab.select",
    args: { id: "t1" },
  });
  assert.deepEqual(nextStep({ layout: "main", spaces: [built(1)] }, cfg), {
    command: "layout.switch",
    args: { name: "work" },
  });
  assert.equal(nextStep({ layout: "work", spaces: [built(1)] }, cfg), null);
});

test("extra panes or tabs the person added are left alone", () => {
  const s = space(
    "s1",
    "Работа",
    [tab("t1", "Acme", 3, true), tab("t2", "OBSYD | AIO", 4), tab("t3", "scratch", 1)],
    true,
  );
  assert.equal(nextStep({ layout: "work", spaces: [s] }, cfg), null);
});
