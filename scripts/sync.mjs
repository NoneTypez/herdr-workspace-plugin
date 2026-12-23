#!/usr/bin/env node
// Installs the plugin into Herdr.app:
//  1. copies mod/<name>/ + lib/ to ~/.config/herdr-app/mods/<name>/ (lib/ is shared, so copies, not symlinks);
//  2. with --clone: makes the `work` layout as a clone of `main` (herdr-app do layout.clone), once;
//  2b. builds sheet-side-plus: Herdr's shipped sheet-side + lib/spaces-patch.js + addon/sheet-side-plus/ + lib/;
//      and sheet-tabs-plus: Herdr's shipped sheet-tabs + lib/tabs-patch.js + lib/;
//  3. patches ~/.config/herdr-app/layouts/work.json with lib/layout.js and keeps a copy in layout/work.json.
// Never writes layouts/main.json. Only replaces mod folders it created itself (marker file).

import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync, renameSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { homedir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { SPACES_MOD, toWorkLayout } from "../lib/layout.js";
import { patchSpaces } from "../lib/spaces-patch.js";
import { TABS_MOD, patchTabs } from "../lib/tabs-patch.js";
import { RING_STEP, arcFile, arcSvg } from "../lib/pulse.js";
import { deckFiles } from "../lib/deck.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const APP = join(homedir(), ".config/herdr-app");
const MARKER = ".herdr-rail";
const LAYOUT = "work";

function syncMods() {
  for (const name of readdirSync(join(ROOT, "mod"))) {
    const src = join(ROOT, "mod", name);
    const dst = join(APP, "mods", name);
    if (existsSync(dst) && !existsSync(join(dst, MARKER))) {
      throw new Error(`${dst} уже есть и не наш (нет ${MARKER}) — не трогаю`);
    }
    // Copy into a fresh folder, then swap: Herdr reloads once and never sees half a mod.
    const tmp = `${dst}.tmp-sync`;
    rmSync(tmp, { recursive: true, force: true });
    cpSync(src, tmp, { recursive: true });
    cpSync(join(ROOT, "lib"), join(tmp, "lib"), { recursive: true });
    writeFileSync(join(tmp, MARKER), "managed by ~/herdr-workspace-plugin/scripts/sync.mjs\n");
    // pulse-side's ring arcs (lib/pulse.js): one svg every RING_STEP %.
    if (name === "pulse-side") {
      mkdirSync(join(tmp, "arcs"), { recursive: true });
      for (let p = 0; p <= 100; p += RING_STEP) writeFileSync(join(tmp, arcFile(p)), arcSvg(p));
    }
    // The P4 «Deck» look (lib/deck.js): thin ring arcs and their glow, the glow pool, the waiting frame's wedge and caps.
    if (name === "pulse-side" || name === "rail" || name === "side-tabs") {
      for (const [file, text] of Object.entries(deckFiles(arcSvg, RING_STEP))) {
        mkdirSync(dirname(join(tmp, file)), { recursive: true });
        writeFileSync(join(tmp, file), text);
      }
    }
    // Downloaded avatars (rail's Git tab) live in the mod folder: keep them across syncs.
    if (existsSync(join(dst, "avatars"))) cpSync(join(dst, "avatars"), join(tmp, "avatars"), { recursive: true });
    rmSync(dst, { recursive: true, force: true });
    renameSync(tmp, dst);
    console.log(`mod ${name} → ${dst}`);
  }
}

// A patched copy of a mod Herdr ships, built from what it ships now: patched first, swapped in only
// when every edit landed. lib/ goes along (the patches import ./lib/merge.js).
function syncPatched(from, to, file, patch) {
  const src = join(APP, "mods", from);
  const dst = join(APP, "mods", to);
  if (existsSync(dst) && !existsSync(join(dst, MARKER))) throw new Error(`${dst} уже есть и не наш (нет ${MARKER}) — не трогаю`);
  if (existsSync(join(src, MARKER))) throw new Error(`${src} — наш, а должен быть штатный Herdr`);
  const patched = patch(readFileSync(join(src, file), "utf8"));
  const tmp = `${dst}.tmp-sync`;
  rmSync(tmp, { recursive: true, force: true });
  cpSync(src, tmp, { recursive: true });
  writeFileSync(join(tmp, file), patched);
  if (existsSync(join(ROOT, "addon", to))) cpSync(join(ROOT, "addon", to), tmp, { recursive: true });
  cpSync(join(ROOT, "lib"), join(tmp, "lib"), { recursive: true });
  writeFileSync(join(tmp, MARKER), `built by ~/herdr-workspace-plugin/scripts/sync.mjs from Herdr's ${from}\n`);
  rmSync(dst, { recursive: true, force: true });
  renameSync(tmp, dst);
  console.log(`mod ${to} → ${dst} (${from} + правки)`);
}

function cloneLayout() {
  const file = join(APP, "layouts", `${LAYOUT}.json`);
  if (existsSync(file)) {
    console.log(`layout ${LAYOUT} уже есть — клон не нужен`);
    return;
  }
  const out = execFileSync("herdr-app", ["do", "layout.clone", JSON.stringify({ name: "main", as: LAYOUT })], { encoding: "utf8" });
  console.log(`layout.clone → ${out.trim()}`);
}

function patchLayout() {
  const file = join(APP, "layouts", `${LAYOUT}.json`);
  if (!file.endsWith(`/${LAYOUT}.json`) || file.endsWith("/main.json")) throw new Error("не та раскладка");
  if (!existsSync(file)) {
    console.log(`нет ${file}: запустите с --clone`);
    return;
  }
  const before = readFileSync(file, "utf8");
  const after = `${JSON.stringify(toWorkLayout(JSON.parse(before)), null, 2)}\n`;
  if (after !== before) {
    writeFileSync(file, after);
    console.log(`layout ${LAYOUT}: блоки limits и rail на месте`);
  } else {
    console.log(`layout ${LAYOUT}: без изменений`);
  }
  mkdirSync(join(ROOT, "layout"), { recursive: true });
  writeFileSync(join(ROOT, "layout", `${LAYOUT}.json`), after);
  for (const dir of [APP, join(APP, "layouts")]) {
    for (const f of readdirSync(dir).filter((f) => f.endsWith(".error"))) {
      console.log(`ВНИМАНИЕ: ${join(dir, f)}\n${readFileSync(join(dir, f), "utf8")}`);
    }
  }
}

syncMods();
syncPatched("sheet-side", SPACES_MOD, "spaces.js", patchSpaces);
syncPatched("sheet-tabs", TABS_MOD, "main.js", patchTabs);
if (process.argv.includes("--clone")) cloneLayout();
patchLayout();
