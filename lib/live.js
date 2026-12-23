// Live data for «Обзор» (mods only: uses the herdr module). Reads, never writes:
//   ~/.cache/herdr-workspace/sessions/<sid>.json  — terminal ↔ Claude session (from bridge/limits-tap.mjs)
//   ~/.claude/statusline/state/<sid>/              — action and subagents (from agent-track.sh hooks)
//   <transcript>/subagents/agent-<id>.jsonl tail   — "[progress K/N] step"

import { exec, home, readTextFile } from "herdr";
import * as fs from "fs/promises";
import { lastProgress } from "./transcript.js";

const SESSION_MAX_AGE_S = 3 * 86400;
const TAIL_BYTES = "16000";

async function text(path) {
  try {
    return ((await readTextFile(path)) ?? "").trim();
  } catch {
    return "";
  }
}

async function list(dir) {
  try {
    return await fs.readdir(dir);
  } catch {
    return [];
  }
}

// terminal → {sid, transcript}, the newest record per terminal.
export async function loadSessions() {
  const dir = `${home()}/.cache/herdr-workspace/sessions`;
  const now = Date.now() / 1000;
  const out = {};
  for (const f of await list(dir)) {
    if (!f.endsWith(".json")) continue;
    let rec;
    try {
      rec = JSON.parse(await text(`${dir}/${f}`));
    } catch {
      continue;
    }
    if (!rec?.terminal || now - rec.ts > SESSION_MAX_AGE_S) continue;
    if (!out[rec.terminal] || out[rec.terminal].ts < rec.ts) out[rec.terminal] = rec;
  }
  return out;
}

// sid → {action, subagents: [{id, type, task, action, progress}]}
export async function loadStates(sessions, terminals) {
  const states = {};
  for (const t of terminals) {
    const rec = sessions[t];
    if (!rec) continue;
    const dir = `${home()}/.claude/statusline/state/${rec.sid}`;
    const subagents = [];
    for (const id of await list(`${dir}/agents`)) {
      const a = `${dir}/agents/${id}`;
      let progress = null;
      if (rec.transcript) {
        const file = `${rec.transcript.replace(/\.jsonl$/, "")}/subagents/agent-${id}.jsonl`;
        try {
          const r = await exec("tail", ["-c", TAIL_BYTES, file], { timeout: 3000 });
          progress = lastProgress(r.stdout);
        } catch {}
      }
      const tools = Number(await text(`${a}/tools`));
      subagents.push({ id, type: await text(`${a}/type`), task: await text(`${a}/task`), action: await text(`${a}/action`), progress, tools: Number.isFinite(tools) && tools > 0 ? tools : null });
    }
    states[rec.sid] = { action: await text(`${dir}/action`), subagents };
  }
  return states;
}

// macOS notification; title and body go as arguments, never into the script text.
export function macNotify(title, body) {
  const script = 'on run argv\ndisplay notification (item 2 of argv) with title (item 1 of argv) sound name "Glass"\nend run';
  return exec("osascript", ["-e", script, title, body || " "], { timeout: 5000 }).catch(() => null);
}
