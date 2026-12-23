import { test } from "node:test";
import assert from "node:assert/strict";
import { loadConfig } from "../lib/config.js";
import { projectOf } from "../lib/projects.js";
import { lastProgress } from "../lib/transcript.js";
import { sessionRecord } from "../lib/session-tap.js";
import { buildOverview } from "../lib/agents.js";
import { agentOrder, badgeText, notifications } from "../lib/signals.js";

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

// ---------------------------------------------------------------- projects
test("cwd → project: folder prefix on a path boundary, extra folders, longest wins", () => {
  assert.equal(projectOf("/p/acme/acme-web-wt-newux", cfg), "acme");
  assert.equal(projectOf("/p/aio-wt/task-52-x", cfg), "aio");
  assert.equal(projectOf("/p/aio", cfg), "aio");
  assert.equal(projectOf("/p/obsydian", cfg), null);
  assert.equal(projectOf(null, cfg), null);
});

// ---------------------------------------------------------------- transcript
test("last [progress K/N] step of a subagent transcript", () => {
  const text = [
    '{"text":"[progress 0/4] Read files"}',
    '{"text":"done [progress 2/4] Run EditMode tests\\nmore"}',
    '{"text":"no marker"}',
  ].join("\n");
  assert.deepEqual(lastProgress(text), { k: 2, n: 4, step: "Run EditMode tests" });
  assert.equal(lastProgress("nothing"), null);
  assert.equal(lastProgress(null), null);
});

// ---------------------------------------------------------------- session tap
test("session record: sid, Herdr terminal and cwd only; nothing without both", () => {
  const payload = { session_id: "s1", cwd: "/p/aio", transcript_path: "/t/s1.jsonl", model: { id: "x" } };
  assert.deepEqual(sessionRecord(payload, "t17", 100), {
    sid: "s1", terminal: "t17", cwd: "/p/aio", transcript: "/t/s1.jsonl", ts: 100,
  });
  assert.equal(sessionRecord(payload, undefined, 100), null);
  assert.equal(sessionRecord({ cwd: "/x" }, "t1", 100), null);
});

// ---------------------------------------------------------------- overview
const NOW = 10_000_000;
const agent = (address, status, minsAgo, extra = {}) => ({
  address, pane: `p-${address}`, status, since: NOW - minsAgo * 60_000, space_name: "Работа", tab_name: "T", ...extra,
});
const world = {
  now: NOW,
  agents: [
    agent("t1", "working", 24),
    agent("t2", "idle", 64),
    agent("t3", "blocked", 2),
    agent("t4", "done", 5),
    agent("t9", "working", 1),
  ],
  panes: [
    { pane: "p-t1", terminal: "t1", cwd: "/p/acme/acme-web-wt-newux" },
    { pane: "p-t2", terminal: "t2", cwd: "/p/acme/acme-engine" },
    { pane: "p-t3", terminal: "t3", cwd: "/p/aio-wt/task-52" },
    { pane: "p-t4", terminal: "t4", cwd: "/p/obsyd" },
    { pane: "p-t9", terminal: "t9", cwd: "/tmp/elsewhere" },
  ],
  sessions: { t1: { sid: "s1" }, t3: { sid: "s3" } },
  states: {
    s1: { action: "Edit HomeScreenController.cs", subagents: [{ id: "a1", type: "grill-review", task: "review", progress: { k: 3, n: 5, step: "x" } }] },
    s3: { action: "Bash pnpm check:merge", subagents: [] },
  },
};

test("waiting agents come first with their project and request", () => {
  const o = buildOverview(world, cfg);
  assert.deepEqual(o.waiting.map((r) => [r.terminal, r.projectName, r.where, r.action]), [
    ["t3", "AIO", "task-52", "Bash pnpm check:merge"],
  ]);
});

test("agents are grouped by project in config order, most urgent first; others last", () => {
  const o = buildOverview(world, cfg);
  assert.deepEqual(o.groups.map((g) => [g.key, g.rows.map((r) => r.terminal)]), [
    ["acme", ["t1", "t2"]],
    ["obsyd", ["t4"]],
    ["aio", ["t3"]],
    ["other", ["t9"]],
  ]);
  const t1 = o.groups[0].rows[0];
  assert.equal(t1.where, "acme-web-wt-newux");
  assert.equal(t1.mins, 24);
  assert.equal(t1.action, "Edit HomeScreenController.cs");
  assert.deepEqual(t1.subs, [{ id: "a1", type: "grill-review", task: "review", progress: { k: 3, n: 5, step: "x" } }]);
  assert.deepEqual(o.groups[0].counts, { working: 1, idle: 1 });
});

test("projects without agents are listed empty; no agents at all → empty groups", () => {
  const o = buildOverview({ ...world, agents: [world.agents[3]] }, cfg);
  assert.deepEqual(o.groups.map((g) => [g.key, g.rows.length]), [["acme", 0], ["obsyd", 1], ["aio", 0]]);
  assert.deepEqual(buildOverview({ ...world, agents: [] }, cfg).waiting, []);
});

// ---------------------------------------------------------------- signals
test("navigation order: waiting, then working, then the rest, by project", () => {
  const o = buildOverview(world, cfg);
  assert.deepEqual(agentOrder(o), ["t3", "t1", "t9", "t4", "t2"]);
});

test("badge = number waiting, none → null", () => {
  assert.equal(badgeText(buildOverview(world, cfg)), "1");
  assert.equal(badgeText(buildOverview({ ...world, agents: [world.agents[0]] }, cfg)), null);
});

test("one notification per transition to blocked or done; the first look only remembers", () => {
  const o = buildOverview(world, cfg);
  const first = notifications(o, null);
  assert.equal(first.notes.length, 0);
  const again = notifications(o, first.seen);
  assert.equal(again.notes.length, 0);

  const later = buildOverview({ ...world, agents: [...world.agents.slice(0, 2), agent("t3", "blocked", 0.5), agent("t4", "done", 5)] }, cfg);
  const n = notifications(later, first.seen);
  assert.deepEqual(n.notes, [{ title: "AIO · task-52 ждёт вас", body: "Bash pnpm check:merge" }]);
  assert.equal(notifications(later, n.seen).notes.length, 0);
});

test("a minute later the same waiting agent is not notified again", () => {
  const first = notifications(buildOverview(world, cfg), []);
  const minuteLater = buildOverview({ ...world, now: NOW + 60_000 }, cfg);
  assert.equal(notifications(minuteLater, first.seen).notes.length, 0);
});

// ---------------------------------------------------------------- agents outside our projects
test("outside agents: a card per Herdr space; a double space's agents get groups of their own", () => {
  const ag = (address, space, pane) => ({ address, space, pane, status: "idle", since: null });
  const pn = (pane, terminal, title) => ({ pane, terminal, tab: "x", cwd: "/home/TypeScript", title, program: { agent: true, name: "Claude Code" } });
  const w = {
    now: 0,
    agents: [ag("a", "sMerged", "pa"), ag("b", "sMerged", "pb"), ag("c", "sTs", "pc"), ag("d", null, "pd")],
    panes: [pn("pa", "a", "✳ Superpowers"), pn("pb", "b", "Wish-лист"), pn("pc", "c", "Объединение"), pn("pd", "d", "x")],
    sessions: {},
    states: {},
    spaces: [{ id: "sTs", name: "TypeScript" }, { id: "sMerged", name: "TypeScript" }],
    spaceProjects: { sMerged: [{ key: "agent:a", name: "Superpowers", color: "#111111" }, { key: "agent:b", name: "Wish-лист", color: "#222222" }] },
  };
  const o = buildOverview(w, cfg);
  const extra = o.groups.filter((g) => g.rows.length);
  assert.deepEqual(extra.map((g) => [g.key, g.name, g.rows.map((r) => r.terminal)]), [
    ["space:sTs", "TypeScript", ["c"]],
    ["agent:a", "Superpowers", ["a"]],
    ["agent:b", "Wish-лист", ["b"]],
    ["other", "Other", ["d"]],
  ]);
  assert.equal(extra[1].color, "#111111");
  assert.equal(extra[0].rows[0].where, "Объединение");
  assert.equal(extra[1].rows[0].projectName, "Superpowers");
});

test("finished: Herdr's idle after a look stays green while the core still says done", async () => {
  const { finished, coreStatuses, buildOverview } = await import("../lib/agents.js");
  assert.equal(finished("idle", "done"), "done");
  assert.equal(finished("idle", "idle"), "idle");
  assert.equal(finished("idle", undefined), "idle");
  assert.equal(finished("working", "done"), "working");
  assert.equal(finished("blocked", "done"), "blocked");
  assert.deepEqual(coreStatuses([{ address: "t5", status: "done" }, { address: "t6", status: null }, { address: "t7" }]), { t5: "done" });
  const cfg = { projects: {}, defaultArgv: null };
  const world = { now: 0, agents: [{ address: "t5", status: "idle", pane: "p1", space: "s1", tab_name: "x", since: null }], panes: [], sessions: {}, states: {}, spaces: [] };
  const plain = buildOverview(world, cfg);
  assert.equal(plain.groups.flatMap((g) => g.rows)[0].status, "idle");
  const lit = buildOverview({ ...world, core: { t5: "done" } }, cfg);
  assert.equal(lit.groups.flatMap((g) => g.rows)[0].status, "done");
});

test("paneMap: a looked-at finished agent stays done in its lane", async () => {
  const { paneMap } = await import("../lib/deck.js");
  const panes = [{ pane: "p1", tab: "T", terminal: "t5", status: "idle", program: { key: "claude" } }];
  assert.equal(paneMap(panes, "T")[0].status, "idle");
  assert.equal(paneMap(panes, "T", { t5: "done" })[0].status, "done");
});
