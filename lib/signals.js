// Signals outside the sidebar: ⌘] / ⌘[ order, the Dock badge and macOS notifications.

import { RANK } from "./agents.js";

export function agentOrder(overview) {
  const all = overview.groups.flatMap((g, gi) => g.rows.map((r) => ({ r, gi })));
  all.sort((a, b) => (RANK[a.r.status] ?? 4) - (RANK[b.r.status] ?? 4) || a.gi - b.gi);
  return all.map((x) => x.r.terminal);
}

export function badgeText(overview) {
  return overview.waiting.length ? String(overview.waiting.length) : null;
}

const KEEP = 64;
const WORD = { blocked: "ждёт вас", done: "закончил" };

// One note per agent turning blocked or done (key: terminal, status and since when).
// seen === null is the first look after a start: remember, do not notify.
export function notifications(overview, seen) {
  const rows = overview.groups.flatMap((g) => g.rows).filter((r) => WORD[r.status]);
  const keys = rows.map((r) => `${r.terminal}:${r.status}:${r.since}`);
  if (seen === null) return { notes: [], seen: keys.slice(-KEEP) };
  const known = new Set(seen);
  const notes = [];
  rows.forEach((r, i) => {
    if (known.has(keys[i])) return;
    known.add(keys[i]);
    notes.push({ title: `${r.projectName} · ${r.where} ${WORD[r.status]}`, body: r.action });
  });
  return { notes, seen: [...known].slice(-KEEP) };
}
