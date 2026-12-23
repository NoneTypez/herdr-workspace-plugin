// The «Обзор» model: Herdr's agents (status) + panes (cwd) + Claude sessions (terminal → sid)
// + the hook tracker's state (action, subagents) → «Ждут вас» and per-project rows.

import { projectOf } from "./projects.js";
import { agentName } from "./double.js";

export const RANK = { blocked: 0, working: 1, done: 2, idle: 3 };
const rank = (s) => RANK[s] ?? 4;
const base = (path) => (path ? path.replace(/\/+$/, "").split("/").pop() : "");

// world = { now, agents: agents(), panes: panes(), sessions: {terminal: {sid}}, states: {sid: {action, subagents}},
//           spaces?: spaces(), spaceProjects?: shared("rail.spaces") }
// An agent outside our projects goes to the card of its Herdr space (`space:<id>`, the space's name), or,
// when that space is a double (lib/double.js), to a group of its own (`agent:<terminal>`) so the double's
// card brings it together with its partners. «Other» is left only for agents with no space.
// Herdr's window shows «done» only until you look at the agent, then «idle»; the core (hc) keeps «done» until the
// agent starts its next turn. Finished stays green (owner, 2026-12-14): idle in the window + done in the core = done.
export function finished(status, core) {
  return status === "idle" && core === "done" ? "done" : status;
}

// terminals() (the core's records) → { address: status } for those that report one.
export function coreStatuses(terms) {
  const out = {};
  for (const t of terms ?? []) if (t?.address && t.status) out[t.address] = t.status;
  return out;
}

export function buildOverview(world, cfg) {
  const groups = Object.values(cfg.projects).map((p) => ({ key: p.key, name: p.name, rows: [], counts: {} }));
  const other = { key: "other", name: "Other", rows: [], counts: {} };
  const byKey = Object.fromEntries(groups.map((g) => [g.key, g]));
  const extra = [];
  const outside = (a, pane) => {
    const items = world.spaceProjects?.[a.space];
    const mine = items?.length >= 2 ? items.find((p) => p.key === `agent:${a.address}`) : null;
    if (mine) return { key: mine.key, name: mine.name, color: mine.color };
    const sp = world.spaces?.find((s) => s.id === a.space);
    if (sp) return { key: `space:${sp.id}`, name: sp.name, at: world.spaces.indexOf(sp) };
    return null;
  };

  const rows = world.agents.map((a) => {
    const pane = world.panes.find((p) => p.pane === a.pane || p.terminal === a.address);
    const cwd = pane?.cwd ?? null;
    const key = projectOf(cwd, cfg);
    const state = world.states[world.sessions[a.address]?.sid] ?? null;
    const out = key ? null : outside(a, pane);
    if (out && !byKey[out.key]) {
      const g = { key: out.key, name: out.name, color: out.color, rows: [], counts: {}, at: out.at ?? world.spaces?.findIndex((s) => s.id === a.space) ?? 0 };
      byKey[out.key] = g;
      extra.push(g);
    }
    return {
      terminal: a.address,
      space: a.space ?? null,
      status: finished(a.status, world.core?.[a.address]),
      project: key ?? out?.key ?? "other",
      projectName: key ? cfg.projects[key].name : out?.name ?? other.name,
      where: key ? base(cwd) || a.tab_name || a.address : (pane ? agentName(pane) : null) || a.tab_name || a.address,
      since: a.since,
      mins: a.since ? Math.max(0, Math.floor((world.now - a.since) / 60000)) : null,
      action: state?.action || "",
      subs: state?.subagents ?? [],
    };
  });

  rows.sort((x, y) => rank(x.status) - rank(y.status));
  for (const r of rows) {
    const g = byKey[r.project] ?? other;
    g.rows.push(r);
    g.counts[r.status] = (g.counts[r.status] ?? 0) + 1;
  }
  return {
    waiting: rows.filter((r) => r.status === "blocked"),
    groups: [...groups, ...extra.sort((x, y) => x.at - y.at), ...(other.rows.length ? [other] : [])],
  };
}
