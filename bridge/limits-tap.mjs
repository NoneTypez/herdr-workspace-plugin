#!/usr/bin/env node
// Called in the background by ~/.claude/statusline/statusline.sh with the statusLine payload on stdin.
// Writes ~/.cache/herdr-workspace/limits.json (rate_limits + ts only) and sessions/<sid>.json (which Herdr
// terminal the session runs in: HC_TERMINAL_ID), atomically. Silent; always exits 0.

import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { mergeLimits } from "../lib/limits-tap.js";
import { sessionRecord } from "../lib/session-tap.js";

const dir = join(homedir(), ".cache/herdr-workspace");
const file = join(dir, "limits.json");

function readJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

try {
  const payload = readJson(readFileSync(0, "utf8"));
  let prev = null;
  try {
    prev = readJson(readFileSync(file, "utf8"));
  } catch {}
  const now = Math.floor(Date.now() / 1000);
  const out = mergeLimits(prev, payload, now);
  if (out) writeAtomic(file, out);

  const rec = sessionRecord(payload, process.env.HC_TERMINAL_ID, now);
  if (rec && /^[\w-]+$/.test(rec.sid)) {
    const sfile = join(dir, "sessions", `${rec.sid}.json`);
    let old = null;
    try {
      old = readJson(readFileSync(sfile, "utf8"));
    } catch {}
    const same = old && old.terminal === rec.terminal && old.cwd === rec.cwd && now - old.ts < 30;
    if (!same) writeAtomic(sfile, rec);
  }
} catch {}

function writeAtomic(path, data) {
  mkdirSync(join(path, ".."), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(data)}\n`);
  renameSync(tmp, path);
}
