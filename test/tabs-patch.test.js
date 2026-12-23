import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { patchTabs } from "../lib/tabs-patch.js";
import { patchSpaces } from "../lib/spaces-patch.js";

// A copy of Herdr's shipped mods/sheet-tabs/main.js (refresh it when Herdr updates).
const shipped = readFileSync(new URL("./fixtures/sheet-tabs-main.js", import.meta.url), "utf8");
const spacesShipped = readFileSync(new URL("./fixtures/sheet-side-spaces.js", import.meta.url), "utf8");

test("every edit lands once on the shipped sheet-tabs", () => {
  const out = patchTabs(shipped);
  assert.match(out, /from "\.\/lib\/merge\.js"/);
  assert.match(out, /  merge\(from, into, cx\) \{/);
  assert.match(out, /dropZone\(e\.local_position\?\.x, e\.bounds\?\.width\)/);
  assert.match(out, /if \(zone === "merge"\) this\.merge\(from, c\.id, cx\);/);
  assert.doesNotMatch(out, /run\("tab\.move", \{ id: from, index: i \+ 1 \}\)/);
});

test("both patched files still parse (node --check)", () => {
  const dir = mkdtempSync(join(tmpdir(), "herdr-patch-"));
  for (const [name, text] of [["tabs.mjs", patchTabs(shipped)], ["spaces.mjs", patchSpaces(spacesShipped)]]) {
    writeFileSync(join(dir, name), text);
    execFileSync(process.execPath, ["--check", join(dir, name)]);
  }
});

test("a changed shipped file stops the patch, naming the edit", () => {
  assert.throws(() => patchTabs(shipped.replace("  savePanel(space, value) {\n", "  savePanel(s, v) {\n")), /merge method/);
});

test("a merged, unnamed tab is named after its parts", () => {
  assert.match(patchTabs(shipped), /parts\.map\(p => p\.name\)\.join\(" \| "\)/);
});
