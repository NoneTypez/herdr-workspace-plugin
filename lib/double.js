// «Двойной» space: one Herdr space whose terminals work in two (or more) of our projects, e.g.
// obsyd/aio. side-tabs computes every space's projects every 2 s → setShared("rail.spaces"); Spaces
// (sheet-side-plus) marks every space with its project(s), and it and «Обзор» draw a double space apart.

import { projectOf } from "./projects.js";

// One strong color per project, in config order (the hues Herdr uses for space marks).
export const PROJECT_COLORS = ["#7461e0", "#1b8a7e", "#c8653a", "#3f74d9", "#2f8f55", "#c24f84"];
const URGENT = { blocked: 0, done: 1, working: 2, idle: 3 };
const urgency = (s) => URGENT[s] ?? 4;

// world = { spaces: spaces(), panes: panes() } →
//   { [spaceId]: [{ key, name, color, letter, status, branch, terminal }] } — every space with ≥ 1 of our
//   projects (its mark in Spaces), projects in the order of their first terminal in the space.
export function spaceProjects(world, cfg) {
  const keys = Object.keys(cfg.projects);
  const out = {};
  for (const s of world.spaces ?? []) {
    const tabs = new Set((s.tabs ?? []).map((t) => t.id));
    const byKey = new Map();
    for (const p of world.panes ?? []) {
      if (!tabs.has(p.tab) || !p.terminal) continue;
      const key = projectOf(p.cwd, cfg);
      if (!key) continue;
      const proj = cfg.projects[key];
      const cur = byKey.get(key);
      if (!cur) {
        byKey.set(key, {
          key,
          name: proj.name,
          color: proj.color ?? PROJECT_COLORS[keys.indexOf(key) % PROJECT_COLORS.length],
          letter: ([...proj.name][0] ?? "?").toUpperCase(),
          status: p.status ?? null,
          branch: p.branch ?? null,
          terminal: p.terminal,
        });
      } else if (p.status && urgency(p.status) < urgency(cur.status)) {
        cur.status = p.status;
        cur.terminal = p.terminal;
      }
    }
    // Agents outside our projects (merged in by drag, e.g. two sessions in ~/TypeScript) each get a
    // line of their own, but only when the space then holds two or more: a lone one keeps its letter mark.
    const extras = [];
    for (const p of world.panes ?? []) {
      if (!tabs.has(p.tab) || !p.terminal || !p.program?.agent || projectOf(p.cwd, cfg)) continue;
      const name = agentName(p);
      extras.push({
        key: `agent:${p.terminal}`,
        name,
        color: PROJECT_COLORS[hash(p.terminal) % PROJECT_COLORS.length],
        letter: ([...name][0] ?? "?").toUpperCase(),
        status: p.status ?? null,
        branch: p.branch ?? null,
        terminal: p.terminal,
      });
    }
    const items = byKey.size + extras.length >= 2 ? [...byKey.values(), ...extras] : [...byKey.values()];
    if (items.length >= 1) out[s.id] = items;
  }
  return out;
}

// What an agent's line says: its live title without the status glyph (as the tab strip does), else
// its program, else its folder.
export function agentName(p) {
  const live = (p.title ?? "").replace(/^[^\p{L}\p{N}\p{Ps}\p{Pi}]+/u, "").replace(/^\[ [!.] \] /, "").trim();
  const path = /^[~/]/.test((p.title ?? "").replace(/^[^\p{L}\p{N}~/]+/u, "")) || live.includes("@") || live === p.terminal;
  if (live && !path) return live;
  return p.program?.name ?? (p.cwd ?? "").split("/").pop() ?? p.terminal;
}

const hash = (s) => [...s].reduce((h, c) => (h * 31 + c.codePointAt(0)) >>> 0, 7);

// Only the «двойные» ones: ≥ 2 projects.
export function doublesOf(all) {
  return Object.fromEntries(Object.entries(all ?? {}).filter(([, ps]) => Array.isArray(ps) && ps.length >= 2));
}

export const doubleSpaces = (world, cfg) => doublesOf(spaceProjects(world, cfg));

// «Обзор»: the project keys of each double space, and the group order with every double's
// projects side by side (at the place of its first project).
export function doubleOrder(groupKeys, doubles) {
  const sets = Object.values(doubles ?? {}).map((ps) => ps.map((p) => p.key));
  const out = [];
  for (const k of groupKeys) {
    if (out.includes(k)) continue;
    const set = sets.find((s) => s.includes(k));
    if (set) out.push(...set.filter((x) => groupKeys.includes(x) && !out.includes(x)));
    else out.push(k);
  }
  return out;
}
