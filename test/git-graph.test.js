import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { layout, parseLog } from "../lib/git-graph.js";

const line = (sha, parents, refs = "") => [sha, parents, "A", "a@x", "1", refs, `msg ${sha}`].join("\x1f");
const graph = (lines) => layout(parseLog(lines.join("\n")));

// Replays the lanes and checks every commit is reached exactly by the edges from its children.
function assertLinks(rows) {
  const lanes = []; // lane index → set of children it carries
  const childrenOf = new Map();
  for (const r of rows) {
    const arrived = new Set(r.up.flatMap(({ j }) => [...(lanes[j] ?? [])]));
    assert.deepEqual([...arrived].sort(), [...(childrenOf.get(r.sha) ?? [])].sort(), `links into ${r.sha}`);
    for (const { j } of r.up) lanes[j] = undefined;
    for (const { i } of r.pass) assert.ok(lanes[i]?.size, `lane ${i} passes ${r.sha} carrying something`);
    for (const { parent: p, k } of r.down) {
      lanes[k] = new Set([...(lanes[k] ?? []), r.sha]);
      childrenOf.set(p, [...(childrenOf.get(p) ?? []), r.sha]);
    }
  }
}

test("linear history stays in lane 0", () => {
  const rows = graph([line("c", "b"), line("b", "a"), line("a", "")]);
  assert.deepEqual(rows.map((r) => r.col), [0, 0, 0]);
  assert.deepEqual(rows[0].up, []);
  assert.deepEqual(rows[2].down, []);
  assertLinks(rows);
});

test("branch and merge: the merged branch gets lane 1 and comes back", () => {
  // m merges f into main; f and b both come from a
  const rows = graph([line("m", "b f"), line("f", "a"), line("b", "a"), line("a", "")]);
  assert.deepEqual(rows.map((r) => r.col), [0, 1, 0, 0]); // a ends in lane 0, f's lane joins it
  assert.deepEqual(rows[0].down.map((d) => [d.parent, d.k]), [["b", 0], ["f", 1]]);
  assert.deepEqual(rows[3].up.map((u) => u.j).sort(), [0, 1]); // both lanes end in a
  assert.notEqual(rows[1].color, rows[0].color);
  assertLinks(rows);
});

test("two parallel branches merged one after the other", () => {
  const rows = graph([
    line("m2", "m1 y"), line("m1", "b x"), line("y", "a"), line("x", "a"), line("b", "a"), line("a", ""),
  ]);
  assert.equal(Math.max(...rows.map((r) => r.width)), 3);
  assertLinks(rows);
});

test("refs and subject are parsed", () => {
  const [r] = parseLog(line("c", "b", "HEAD -> main, origin/main, tag: v1.3.34"));
  assert.deepEqual(r.refs, ["main", "origin/main", "tag:v1.3.34"]);
  assert.equal(r.subject, "msg c");
});

test("real acme-web history (git log --date-order -n 60): every parent link holds", () => {
  const text = readFileSync(new URL("./fixtures/git/acme-web.log", import.meta.url), "utf8");
  const rows = layout(parseLog(text));
  assert.equal(rows.length, 60);
  assert.ok(rows.some((r) => r.parents.length > 1), "has merges");
  // no wider than git's own graph of the same 60 commits (fixture acme-web.graph: 12 lanes)
  assert.ok(Math.max(...rows.map((r) => r.width)) <= 12, "lanes no more than git --graph");
  assertLinks(rows);
});
