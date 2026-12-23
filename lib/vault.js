// Reads each project's vault (read only) and runs its handoff parser (config: projects.<key>.handoff).
// Mods only: uses the herdr module.

import { readTextFile } from "herdr";
import * as fs from "fs/promises";
import * as acme from "./handoff/acme.js";
import * as obsyd from "./handoff/obsyd.js";
import * as aio from "./handoff/aio.js";

const PARSERS = { acme, obsyd, aio };

async function read(path) {
  if (!path) return null;
  try {
    return await readTextFile(path);
  } catch {
    return null;
  }
}

// key → {next, launch, file, plan?} | {missing: true}
export async function loadNext(cfg) {
  const out = {};
  for (const p of Object.values(cfg.projects)) {
    const parser = PARSERS[p.handoff];
    if (!parser || !p.vault) continue;
    let journal = null;
    if (parser === aio) {
      try {
        journal = aio.newestJournal(await fs.readdir(`${p.vault}/10_Journal`));
      } catch {}
    }
    const paths = parser.files(p.vault, journal);
    const texts = {};
    for (const [k, path] of Object.entries(paths)) texts[k] = await read(path);
    let r = null;
    try {
      r = parser.parse(texts, p.vault, journal);
    } catch {}
    out[p.key] = r ?? { missing: true };
  }
  return out;
}

export const obsidianUrl = (file) => `obsidian://open?path=${encodeURIComponent(file)}`;
