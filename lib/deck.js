// The P4 «Deck» look (canvas sketch P4-deck): pure helpers and the svg files sync writes.
//   - ring tone by level: green < 50 %, yellow 50–80 %, red above 80 % (Herdr's extra palette, neon);
//   - the agent activity ribbon: 3-min cells merged into soft segments;
//   - the MCP block as a 2-column grid of chips;
//   - the waiting frame: a wedge spun under an opaque plate draws the light running round the border.

export const TONE = { ok: "#a6bd91", warn: "#e5c07b", hot: "#f0705f" };
export const CORAL = "#f0705f";
export const CORAL_LIGHT = "#ffb4a9";
export const NET = "#8cbdc3";
export const LIMIT = "#96b2d7"; // the theme accent: Claude limits at an easy pace
export const MOTION = { run: 3200, halo: 3000, cursor: 2600, ignite: 1600, glow: 3600, led: 3200, ring: 1200 };

export function ringTone(pct) {
  const p = Number(pct) || 0;
  if (p > 80) return "hot";
  if (p >= 50) return "warn";
  return "ok";
}

// cells: [{ max, wait }] oldest first (lib/pulse.js activityCells). Consecutive cells with the same kind join into
// one segment: { from, to (cell indexes, inclusive), kind: "wait" | "work", alpha }.
export function ribbonSegments(cells, alphaOf) {
  const kindOf = (c) => (c.wait ? "wait" : c.max > 0 ? "work" : null);
  const out = [];
  cells.forEach((c, i) => {
    const kind = kindOf(c);
    if (!kind) return;
    const alpha = kind === "wait" ? 0.95 : alphaOf(c.max);
    const last = out.at(-1);
    if (last && last.to === i - 1 && last.kind === kind && last.alpha === alpha) last.to = i;
    else out.push({ from: i, to: i, kind, alpha });
  });
  return out;
}

// MCP block height: head row, then chips two to a row (at most 5 rows), bottom padding.
export const MCP_HEAD_PX = 16;
export const MCP_CHIP_PX = 20;
export const MCP_GAP_PX = 4;
export const MCP_PAD_PX = 10;
export function mcpGridPx(n) {
  const rows = Math.min(5, Math.max(1, Math.ceil(n / 2)));
  return MCP_PAD_PX + MCP_HEAD_PX + 6 + rows * MCP_CHIP_PX + (rows - 1) * MCP_GAP_PX + MCP_PAD_PX;
}

// ---------------------------------------------------------------- svg files (svg() is a mask: alpha counts, color is the tint)

const head = (w, h = w) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">`;

// A soft round glow: a radial gradient that fades to nothing.
export function poolSvg(size = 80) {
  const c = size / 2;
  return `${head(size)}<defs><radialGradient id="g"><stop offset="0" stop-color="#000" stop-opacity="1"/><stop offset=".45" stop-color="#000" stop-opacity=".45"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient></defs><circle cx="${c}" cy="${c}" r="${c}" fill="url(#g)"/></svg>\n`;
}

// The running light: a wedge from 12 o'clock, bright at its middle, fading to both sides (like the CSS conic gradient).
export function wedgeSvg(size = 400, spread = 100, turn = 0) {
  const c = size / 2;
  const r = c;
  const slices = 20;
  const parts = [];
  for (let i = 0; i < slices; i++) {
    const a0 = (-spread / 2 + (spread * i) / slices) * (Math.PI / 180);
    const a1 = (-spread / 2 + (spread * (i + 1)) / slices) * (Math.PI / 180);
    const mid = (i + 0.5) / slices; // 0..1 across the wedge
    const op = Math.pow(Math.sin(mid * Math.PI), 2).toFixed(3);
    const p = (a) => `${(c + r * Math.sin(a)).toFixed(2)} ${(c - r * Math.cos(a)).toFixed(2)}`;
    parts.push(`<path fill="#000" fill-opacity="${op}" d="M${c} ${c}L${p(a0)}A${r} ${r} 0 0 1 ${p(a1)}Z"/>`);
  }
  const body = parts.join("");
  return `${head(size)}${turn ? `<g transform="rotate(${turn} ${c} ${c})">${body}</g>` : body}</svg>\n`;
}

// ---------------------------------------------------------------- running lights, each its own way
// Each agent's light starts at its own angle and laps at its own pace, so lights of different windows never march in
// step (owner, 2026-12-14). Natively: GPUI spins every svg from the same 0°, so the start angle is baked into the file
// (RUN_TURNS copies of the wedge and the spark, 15° apart) and the pace is the spin's own period.
export const RUN_TURNS = 24;
const RUN_LAP = [2600, 4000]; // ms a lap, slowest and fastest

// address + created_ms (terminals()) → { turn, lap, wedge, spark }: the same agent always gets the same gait; one
// started later (another window) gets another.
export function runGait(address, created = null) {
  let h = 2166136261; // FNV-1a over the address and the start time
  for (const ch of `${address}|${created ?? ""}`) {
    h ^= ch.codePointAt(0);
    h = Math.imul(h, 16777619) >>> 0;
  }
  const turn = (created ? Math.floor(created / 1000) + h : h) % RUN_TURNS;
  const lap = RUN_LAP[0] + ((h >>> 8) % (RUN_LAP[1] - RUN_LAP[0] + 1));
  const n = String(turn).padStart(2, "0");
  return { turn, lap: Math.round(lap / 50) * 50, wedge: `run/wedge-${n}.svg`, spark: `run/spark-${n}.svg` };
}

// A corner cap: the square corner minus a quarter circle of radius r, top-left; the others are rotated copies.
export function capSvg(r = 7, corner = "tl") {
  const rot = { tl: 0, tr: 90, br: 180, bl: 270 }[corner];
  return `${head(r)}<path fill="#000" transform="rotate(${rot} ${r / 2} ${r / 2})" d="M0 0H${r}A${r} ${r} 0 0 0 0 ${r}Z"/></svg>\n`;
}

// Every file the look needs, by path inside a mod folder.
export function deckFiles(arcSvg, step) {
  const files = { "deck/pool.svg": poolSvg(), "deck/wedge.svg": wedgeSvg(400, 100), "deck/spark.svg": wedgeSvg(400, 26) };
  for (const c of ["tl", "tr", "br", "bl"]) files[`deck/cap-${c}.svg`] = capSvg(7, c);
  for (let i = 0; i < RUN_TURNS; i++) {
    const n = String(i).padStart(2, "0");
    files[`deck/run/wedge-${n}.svg`] = wedgeSvg(400, 100, i * (360 / RUN_TURNS));
    files[`deck/run/spark-${n}.svg`] = wedgeSvg(400, 26, i * (360 / RUN_TURNS));
  }
  for (let p = 0; p <= 100; p += step) {
    const n = String(p).padStart(3, "0");
    files[`deck/arc/a${n}.svg`] = arcSvg(p, 56, 3);
    files[`deck/glow/a${n}.svg`] = arcSvg(p, 60, 7); // 2 px larger each side: centred on the thin arc
  }
  return files;
}
export const deckArc = (pct, kind = "arc") => `deck/${kind}/a${String(pct).padStart(3, "0")}.svg`;

// The waiting frame's ignition, k = 0..1 over 1.6 s: 0 → .9 (35 %) → .45 (50 %) → 1, smoothstep between the keys.
export function ignite(k) {
  const keys = [[0, 0], [0.35, 0.9], [0.5, 0.45], [1, 1]];
  const x = Math.max(0, Math.min(1, Number(k) || 0));
  for (let i = 1; i < keys.length; i++) {
    const [x0, y0] = keys[i - 1];
    const [x1, y1] = keys[i];
    if (x <= x1) {
      const u = (x - x0) / (x1 - x0);
      return y0 + (y1 - y0) * u * u * (3 - 2 * u);
    }
  }
  return 1;
}

// ---------------------------------------------------------------- N5 «Neon» (canvas sketch N5-neon): agent states on every tab
// working = a flickering orange neon, done = a calm green one, blocked (waits for you) = the coral of the frame.
export const ORANGE = "#ff9d4d";
export const NEON = { blocked: CORAL, working: ORANGE, done: TONE.ok, idle: "#696a6d" };
// flick: the slow swell; flicker: the fast stutter laid over it (two loops that never line up read as a neon tube).
export const NEON_MOTION = { flick: 3400, flicker: 530, calm: 4000, open: 260, slide: 280 };

// { blocked, working, done, idle } counts of statuses.
export function stateCounts(statuses) {
  const out = { blocked: 0, working: 0, done: 0, idle: 0 };
  for (const s of statuses) if (s in out) out[s]++;
  return out;
}

// The loudest state that is there: blocked > working > done, else null.
export function loudest(counts) {
  return ["blocked", "working", "done"].find((s) => counts[s] > 0) ?? null;
}

// One line for the title row: "1 waiting · 2 working +1 sub · 1 done", or "all quiet". Running subagents ride on
// «working» (short, so the line fits the 300 px sidebar beside the tab's name).
export function stateLine(counts, subs = 0) {
  const parts = [];
  const sub = subs ? `+${subs} sub` : "";
  if (counts.blocked) parts.push(`${counts.blocked} waiting`);
  if (counts.working) parts.push(`${counts.working} working${sub ? ` ${sub}` : ""}`);
  if (counts.done) parts.push(`${counts.done} done`);
  if (sub && !counts.working) parts.push(sub);
  return parts.join(" · ") || "all quiet";
}

// Smooth 0..1 (opening a card, sliding the underline).
export function ease(k) {
  const x = Math.min(1, Math.max(0, k));
  return x * x * (3 - 2 * x);
}

// Underline under tab i of tabs with flex weights, in a row `width` px wide with `gap` px between tabs:
// { left, width } of the tab, inset by `inset` px each side.
export function tabSpan(weights, i, width, gap = 2, inset = 10) {
  const total = weights.reduce((a, b) => a + b, 0);
  const free = width - gap * (weights.length - 1);
  let left = 0;
  for (let k = 0; k < i; k++) left += (free * weights[k]) / total + gap;
  const w = (free * weights[i]) / total;
  return { left: left + inset, width: Math.max(4, w - inset * 2) };
}

// The panes of the tab a space shows, for its card's split map: agents with their status, shells, mods.
// panes: herdr panes(); tab: the shown tab's id. → [{ pane, terminal, kind: "agent"|"shell"|"mod"|"program", status, label }]
// core: { terminal: the core's status } (lib/agents.js coreStatuses), so a finished agent you looked at stays done.
export function paneMap(panes, tab, core = {}) {
  return panes.filter((p) => p.tab === tab).map((p) => {
    if (!p.terminal) return { pane: p.pane, terminal: null, kind: "mod", status: null, label: p.name ?? p.title ?? p.mod ?? "mod" };
    if (p.status) return { pane: p.pane, terminal: p.terminal, kind: "agent", status: p.status === "idle" && core[p.terminal] === "done" ? "done" : p.status, label: p.name ?? p.title ?? p.program?.name ?? "agent" };
    const shell = p.program?.key === "shell";
    return { pane: p.pane, terminal: p.terminal, kind: shell ? "shell" : "program", status: null, label: p.name ?? (shell ? p.program?.name ?? "shell" : p.program?.name ?? p.title ?? "") };
  });
}

// Whose move a PR's review is, as GitHub's PR page says, except that a reviewer asked again (the author fixed and
// re-requested) is waited for: GitHub keeps CHANGES_REQUESTED until they approve. Each reviewer's state is their
// latest approve / request-changes / dismissal; a later comment-only review does not clear it. reviewDecision is ""
// when the repo requires no review; then those states decide. Without reviews (not fetched) the decision stands.
export function reviewOf(pr) {
  const asked = new Set((pr.reviewRequests ?? []).map((r) => r.login ?? r.slug ?? r.name));
  const state = new Map();
  for (const r of pr.reviews ?? []) {
    const who = r.author?.login;
    if (r.state === "APPROVED" || r.state === "CHANGES_REQUESTED") state.set(who, r.state);
    else if (r.state === "DISMISSED") state.delete(who);
  }
  const states = [...state].filter(([who]) => !asked.has(who)).map(([, st]) => st);
  if (states.includes("CHANGES_REQUESTED")) return "CHANGES_REQUESTED";
  if (asked.size) return "REVIEW_REQUIRED";
  if (pr.reviewDecision) return pr.reviewDecision;
  return states.includes("APPROVED") ? "APPROVED" : "REVIEW_REQUIRED";
}

// A PR's way to merge as four stops: Opened → Checks → Review → Merge, each "ok" | "run" | "bad" | "wait" | "off".
// pr: the gh json (isDraft, mergeable, reviewDecision, reviewRequests, reviews, statusCheckRollup); checks: { failed, running, total }.
export function prStages(pr, checks) {
  const opened = pr.isDraft ? "wait" : "ok";
  const ck = checks.failed ? "bad" : checks.running ? "run" : checks.total ? "ok" : "off";
  const decision = reviewOf(pr);
  const review = decision === "APPROVED" ? "ok" : decision === "CHANGES_REQUESTED" ? "bad" : pr.isDraft ? "off" : "wait";
  const merge = pr.mergeable === "CONFLICTING" ? "bad" : !pr.isDraft && ck !== "bad" && ck !== "run" && review === "ok" ? "ok" : "off";
  return [
    { name: "Opened", state: opened },
    { name: "Checks", state: ck },
    { name: "Review", state: review },
    { name: "Merge", state: merge },
  ];
}

// The working neon of the sketch (CSS @keyframes flick, 3.4 s, linear): steady, two quick drop-outs near the start,
// a slow dim in the middle and back. Keys: [phase 0..1, opacity].
export const FLICK_KEYS = [[0, 1], [0.07, 1], [0.08, 0.35], [0.09, 1], [0.11, 0.6], [0.12, 1], [0.55, 0.8], [0.61, 1], [1, 1]];

export function flickAt(phase) {
  const p = ((phase % 1) + 1) % 1;
  for (let i = 1; i < FLICK_KEYS.length; i++) {
    const [p1, v1] = FLICK_KEYS[i];
    const [p0, v0] = FLICK_KEYS[i - 1];
    if (p <= p1) return v0 + ((v1 - v0) * (p - p0)) / (p1 - p0 || 1);
  }
  return 1;
}

// How long to wait before the next redraw at `phase` of a `period` ms cycle: fast through the drop-outs (30 ms),
// slower through the dim (120 ms), and straight to the next drop-out while it is steady (nothing moves then).
export function flickWait(phase, period = NEON_MOTION.flick) {
  const p = ((phase % 1) + 1) % 1;
  if (p >= 0.07 && p < 0.12) return 30;
  if (p >= 0.12 && p < 0.61) return 120;
  const to = p >= 0.61 ? 1.07 - p : 0.07 - p;
  return Math.max(30, Math.round(to * period));
}

// A space's title in the sidebar: the name the owner gave it (space.rename), else its projects joined
// («OBSYD ⇄ AIO»), else Herdr's own name (its repo or folder).
export function spaceTitle(space, projects = []) {
  if (space?.named) return space.name;
  if (projects.length) return projects.join(" ⇄ ");
  return space?.name ?? "";
}

// A tab's title in menus: its name, or «Tab N» when nobody named it (Herdr calls it by its place).
export function tabTitle(tab) {
  if (!tab) return "Tab";
  return tab.named ? tab.name : `Tab ${tab.name}`;
}
