import { test } from "node:test";
import assert from "node:assert/strict";
import { loadConfig } from "../lib/config.js";
import { PROJECT_COLORS, doubleOrder, doubleSpaces, spaceProjects } from "../lib/double.js";

const cfg = loadConfig(
  JSON.stringify({
    projects: {
      acme: { name: "Acme", folder: "/p/acme" },
      obsyd: { name: "OBSYD", folder: "/p/obsyd" },
      aio: { name: "AIO", folder: "/p/aio", folders: ["/p/aio-wt"] },
    },
    morning: { layout: "work", space: "Работа", tabs: [{ name: "T", panes: ["acme"] }] },
  }),
  null,
  "/home",
);

const spaces = [
  { id: "s1", name: "acme-web", tabs: [{ id: "t1" }] },
  { id: "s2", name: "obsyd/aio", tabs: [{ id: "t2" }, { id: "t3" }] },
  { id: "s3", name: "TypeScript", tabs: [{ id: "t4" }] },
];
const panes = [
  { tab: "t1", terminal: "a", cwd: "/p/acme/x", status: "idle", branch: "main" },
  { tab: "t2", terminal: "b", cwd: "/p/obsyd", status: "idle", branch: "main" },
  { tab: "t2", terminal: "c", cwd: "/p/aio-wt/task-1", status: "working", branch: "aio/task-1" },
  { tab: "t3", terminal: "d", cwd: "/p/aio", status: "blocked", branch: "main" },
  { tab: "t3", pane: "m", terminal: null, mod: "rail", cwd: null },
  { tab: "t4", terminal: "e", cwd: "/elsewhere", status: "working" },
];

test("a space with terminals in two projects is double; others are not", () => {
  const d = doubleSpaces({ spaces, panes }, cfg);
  assert.deepEqual(Object.keys(d), ["s2"]);
  assert.deepEqual(d.s2.map((p) => [p.key, p.letter, p.status, p.terminal]), [
    ["obsyd", "O", "idle", "b"],
    ["aio", "A", "blocked", "d"], // the most urgent terminal of the project wins
  ]);
  assert.equal(d.s2[0].color, PROJECT_COLORS[1]);
  assert.equal(d.s2[1].branch, "aio/task-1"); // the branch of the project's first terminal
});

test("no spaces, no panes → nothing", () => {
  assert.deepEqual(doubleSpaces({}, cfg), {});
});

test("group order puts a double's projects side by side", () => {
  const d = { s: [{ key: "acme" }, { key: "aio" }] };
  assert.deepEqual(doubleOrder(["acme", "obsyd", "aio", "other"], d), ["acme", "aio", "obsyd", "other"]);
  assert.deepEqual(doubleOrder(["acme", "obsyd", "aio"], {}), ["acme", "obsyd", "aio"]);
});

test("every space with a project gets its projects (one mark each); none for a space outside them", () => {
  const all = spaceProjects({ spaces, panes }, cfg);
  assert.deepEqual(Object.keys(all), ["s1", "s2"]);
  assert.deepEqual(all.s1.map((p) => [p.key, p.letter]), [["acme", "A"]]);
});

test("two agents outside our projects, merged into one space, are a double of their own", () => {
  const sp = [{ id: "s9", name: "TypeScript", tabs: [{ id: "t9" }] }];
  const agent = (terminal, title) => ({ tab: "t9", terminal, cwd: "/elsewhere", title, status: "idle", program: { agent: true, name: "Claude Code" } });
  const ps = [agent("x", "✳ Superpowers brainstorming"), agent("y", "Wish-лист"), { tab: "t9", terminal: "z", cwd: "/elsewhere", title: "zsh" }];
  const d = doubleSpaces({ spaces: sp, panes: ps }, cfg);
  assert.deepEqual(d.s9.map((p) => [p.key, p.name, p.letter, p.terminal]), [
    ["agent:x", "Superpowers brainstorming", "S", "x"],
    ["agent:y", "Wish-лист", "W", "y"],
  ]);
});

test("one agent outside our projects keeps its space plain", () => {
  const sp = [{ id: "s9", name: "TypeScript", tabs: [{ id: "t9" }] }];
  const ps = [{ tab: "t9", terminal: "x", cwd: "/elsewhere", title: "A", program: { agent: true } }];
  assert.deepEqual(spaceProjects({ spaces: sp, panes: ps }, cfg), {});
});

test("a project and an outside agent in one space make a double too", () => {
  const sp = [{ id: "s9", name: "mix", tabs: [{ id: "t9" }] }];
  const ps = [
    { tab: "t9", terminal: "a", cwd: "/p/obsyd", status: "idle" },
    { tab: "t9", terminal: "x", cwd: "/elsewhere", title: "~/elsewhere", program: { agent: true, name: "Claude Code" } },
  ];
  assert.deepEqual(doubleSpaces({ spaces: sp, panes: ps }, cfg).s9.map((p) => p.name), ["OBSYD", "Claude Code"]);
});
