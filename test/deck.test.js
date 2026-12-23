import { test } from "node:test";
import assert from "node:assert/strict";
import { capSvg, deckArc, deckFiles, mcpGridPx, ribbonSegments, ringTone, spaceTitle, tabTitle, wedgeSvg } from "../lib/deck.js";
import { arcSvg, tileAlpha } from "../lib/pulse.js";

test("ring tone: green under 50, yellow 50–80, red above 80", () => {
  assert.equal(ringTone(0), "ok");
  assert.equal(ringTone(49), "ok");
  assert.equal(ringTone(50), "warn");
  assert.equal(ringTone(80), "warn");
  assert.equal(ringTone(81), "hot");
  assert.equal(ringTone(null), "ok");
});

test("ribbon: equal neighbours join, empty cells split, waiting stands apart", () => {
  const c = (max, wait = false) => ({ max, wait });
  const segs = ribbonSegments([c(0), c(1), c(1), c(0), c(1, true), c(2), c(2), c(1)], tileAlpha);
  assert.deepEqual(segs, [
    { from: 1, to: 2, kind: "work", alpha: tileAlpha(1) },
    { from: 4, to: 4, kind: "wait", alpha: 0.95 },
    { from: 5, to: 6, kind: "work", alpha: tileAlpha(2) },
    { from: 7, to: 7, kind: "work", alpha: tileAlpha(1) },
  ]);
  assert.deepEqual(ribbonSegments([c(0), c(0)], tileAlpha), []);
});

test("MCP grid height: two chips a row, at least one row, at most five", () => {
  assert.equal(mcpGridPx(0), mcpGridPx(2));
  assert.equal(mcpGridPx(4), 10 + 16 + 6 + 2 * 20 + 4 + 10);
  assert.equal(mcpGridPx(5), mcpGridPx(6));
  assert.equal(mcpGridPx(40), mcpGridPx(10));
});

test("svg files: wedge, caps and every 5 % of both arc kinds", () => {
  assert.match(wedgeSvg(), /^<svg[^>]*width="400"/);
  assert.equal((wedgeSvg().match(/<path/g) ?? []).length, 20);
  assert.match(capSvg(7, "br"), /rotate\(180 3.5 3.5\)/);
  const files = deckFiles(arcSvg, 5);
  assert.ok(files[deckArc(35)] && files[deckArc(35, "glow")]);
  assert.match(files[deckArc(35, "glow")], /width="60"/);
  assert.equal(Object.keys(files).filter((f) => f.startsWith("deck/arc/")).length, 21);
});

test("ignition: from dark, a first flare, a dip, then full — no jumps", async () => {
  const { ignite } = await import("../lib/deck.js");
  assert.equal(ignite(0), 0);
  assert.ok(Math.abs(ignite(0.35) - 0.9) < 1e-9);
  assert.ok(Math.abs(ignite(0.5) - 0.45) < 1e-9);
  assert.equal(ignite(1), 1);
  for (let i = 1; i <= 100; i++) assert.ok(Math.abs(ignite(i / 100) - ignite((i - 1) / 100)) < 0.06);
});

test("neon states: counts, the loudest, the title line", async () => {
  const { stateCounts, loudest, stateLine, NEON } = await import("../lib/deck.js");
  const c = stateCounts(["working", "done", "blocked", "working", "idle", null]);
  assert.deepEqual(c, { blocked: 1, working: 2, done: 1, idle: 1 });
  assert.equal(loudest(c), "blocked");
  assert.equal(loudest({ blocked: 0, working: 0, done: 2, idle: 1 }), "done");
  assert.equal(loudest({ blocked: 0, working: 0, done: 0, idle: 3 }), null);
  assert.equal(stateLine(c), "1 waiting · 2 working · 1 done");
  assert.equal(stateLine({ blocked: 0, working: 0, done: 0, idle: 2 }), "all quiet");
  // subagents ride on «working» (O4: the line must fit 300 px)
  assert.equal(stateLine({ blocked: 1, working: 1, done: 1, idle: 0 }, 1), "1 waiting · 1 working +1 sub · 1 done");
  assert.equal(stateLine({ blocked: 0, working: 0, done: 1, idle: 0 }, 2), "1 done · +2 sub");
  assert.equal(NEON.working, "#ff9d4d");
  assert.equal(NEON.done, "#a6bd91");
});

test("the tab underline spans its tab, inset", async () => {
  const { tabSpan } = await import("../lib/deck.js");
  const w = [1.6, 1, 1, 1];
  const a = tabSpan(w, 0, 280, 2, 10);
  const b = tabSpan(w, 1, 280, 2, 10);
  assert.equal(a.left, 10);
  assert.ok(Math.abs(a.width - (274 * 1.6 / 4.6 - 20)) < 1e-9);
  assert.ok(Math.abs(b.left - (274 * 1.6 / 4.6 + 2 + 10)) < 1e-9);
});

test("a space's split map: agents, shells, mods of its shown tab", async () => {
  const { paneMap } = await import("../lib/deck.js");
  const panes = [
    { pane: "p1", terminal: "t1", tab: "A", status: "working", title: "lookdev", name: null, program: { key: "claude", name: "Claude Code" } },
    { pane: "p2", terminal: "t2", tab: "A", status: null, title: "zsh", name: null, program: { key: "shell", name: "zsh" } },
    { pane: "p3", terminal: null, tab: "A", mod: "rail", title: "Git", name: null },
    { pane: "p4", terminal: "t4", tab: "B", status: "done", title: "x", name: null, program: { key: "claude", name: "Claude Code" } },
  ];
  assert.deepEqual(paneMap(panes, "A").map((p) => [p.kind, p.status, p.label]),
    [["agent", "working", "lookdev"], ["shell", null, "zsh"], ["mod", null, "Git"]]);
});

test("PR stages: draft, failing checks, approved and green, conflict", async () => {
  const { prStages } = await import("../lib/deck.js");
  const st = (pr, ck) => prStages(pr, ck).map((s) => s.state).join(" ");
  assert.equal(st({ isDraft: true }, { failed: 0, running: 0, total: 0 }), "wait off off off");
  assert.equal(st({ isDraft: false }, { failed: 1, running: 0, total: 2 }), "ok bad wait off");
  assert.equal(st({ isDraft: false, reviewDecision: "", reviewRequests: [{ login: "bob" }], mergeable: "MERGEABLE" }, { failed: 0, running: 0, total: 2 }), "ok ok wait off");
  assert.equal(st({ isDraft: false, reviewDecision: "APPROVED", mergeable: "MERGEABLE" }, { failed: 0, running: 0, total: 2 }), "ok ok ok ok");
  assert.equal(st({ isDraft: false, reviewDecision: "APPROVED", mergeable: "CONFLICTING" }, { failed: 0, running: 1, total: 2 }), "ok run ok bad");
});

test("the working neon follows the sketch's keyframes and sleeps while steady", async () => {
  const { flickAt, flickWait } = await import("../lib/deck.js");
  assert.equal(flickAt(0), 1);
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≠ ${b}`);
  near(flickAt(0.08), 0.35);
  assert.ok(Math.abs(flickAt(0.085) - 0.675) < 1e-9);
  near(flickAt(0.11), 0.6);
  near(flickAt(0.55), 0.8);
  assert.equal(flickAt(0.8), 1);
  assert.equal(flickWait(0.08), 30);
  assert.equal(flickWait(0.3), 120);
  assert.equal(flickWait(0.9, 3400), Math.round(0.17 * 3400));
  assert.equal(flickWait(0.02, 3400), Math.round(0.05 * 3400));
});

test("running lights differ per agent: a start angle and a lap of their own", async () => {
  const { runGait, deckFiles, RUN_TURNS } = await import("../lib/deck.js");
  const { arcSvg } = await import("../lib/pulse.js");
  const files = deckFiles(arcSvg, 5);
  assert.equal(RUN_TURNS, 24);
  for (let i = 0; i < RUN_TURNS; i++) {
    assert.ok(files[`deck/run/wedge-${String(i).padStart(2, "0")}.svg`], `wedge ${i}`);
    assert.ok(files[`deck/run/spark-${String(i).padStart(2, "0")}.svg`], `spark ${i}`);
  }
  assert.match(files["deck/run/wedge-06.svg"], /rotate\(90 200 200\)/);
  // the same agent always runs the same way
  assert.deepEqual(runGait("t5", 1797274932956), runGait("t5", 1797274932956));
  const g = runGait("t5", 1797274932956);
  assert.ok(g.turn >= 0 && g.turn < RUN_TURNS && Number.isInteger(g.turn));
  assert.ok(g.lap >= 2600 && g.lap <= 4000 && Number.isInteger(g.lap));
  assert.match(g.wedge, /^run\/wedge-\d\d\.svg$/);
  // agents started at other times / other terminals: not all in step
  const gaits = ["t1", "t2", "t3", "t4", "t5", "t6"].map((a, i) => runGait(a, 1797274900000 + i * 61000));
  assert.ok(new Set(gaits.map((x) => x.turn)).size >= 4);
  assert.ok(new Set(gaits.map((x) => x.lap)).size >= 4);
  // no start time: still a gait from the address
  assert.ok(runGait("t9", null).lap >= 2600);
});

test("spaceTitle: a name the owner gave wins over the projects; an unnamed space keeps them", () => {
  assert.equal(spaceTitle({ name: "auth work", named: true }, ["OBSYD", "AIO"]), "auth work");
  assert.equal(spaceTitle({ name: "obsyd", named: false }, ["OBSYD", "AIO"]), "OBSYD ⇄ AIO");
  assert.equal(spaceTitle({ name: "obsyd", named: false }, []), "obsyd");
  assert.equal(spaceTitle(null, []), "");
});

test("tabTitle: a named tab by its name, an unnamed one by its place", () => {
  assert.equal(tabTitle({ name: "fix login", named: true }), "fix login");
  assert.equal(tabTitle({ name: "2", named: false }), "Tab 2");
  assert.equal(tabTitle(null), "Tab");
});
