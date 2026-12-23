import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { patchSpaces } from "../lib/spaces-patch.js";

// A copy of Herdr's shipped mods/sheet-side/spaces.js (refresh it when Herdr updates).
const shipped = readFileSync(new URL("./fixtures/sheet-side-spaces.js", import.meta.url), "utf8");

test("every edit lands once on the shipped spaces.js", () => {
  const out = patchSpaces(shipped);
  assert.match(out, /from "\.\/double-view\.js"/);
  assert.match(out, /const dbl = tree \? null : doubleOf\(w\.id\);/);
  assert.match(out, /\.h\(dbl \? doubleHeight\(dbl\) : tree \? 28 : 30\)/);
  assert.match(out, /\.when\(!tree && !marks, el =>/);
  assert.match(out, /doubleMark\(marks, t, on\)/);
  assert.match(out, /subRow\(p, k === dbl\.length - 1/);
});

test("a changed shipped file stops the patch, naming the edit", () => {
  assert.throws(() => patchSpaces(shipped.replace(".h(tree ? 28 : 30)", ".h(32)")), /taller row/);
});

test("drag-to-merge edits land on the shipped spaces.js", () => {
  const out = patchSpaces(shipped);
  assert.match(out, /from "\.\/lib\/merge\.js"/);
  assert.match(out, /  merge\(from, into, cx\) \{/);
  assert.match(out, /dropZone\(e\.local_position\?\.y, e\.bounds\?\.height\)/);
  assert.match(out, /if \(zone === "merge"\) this\.merge\(from, w\.id, cx\);/);
  assert.match(out, /return dragging;/);
});
