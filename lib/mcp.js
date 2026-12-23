// «MCP»: the servers Claude Code knows and whether they answer, from `claude mcp list`:
//   "engram: /opt/homebrew/bin/engram mcp - ✔ Connected"
//   "github: https://… (HTTP) - ! Needs authentication"
//   "broken: node x.js - ✗ Failed to connect"
// tone: ok (green) · warn (orange: needs auth, pending, anything unknown) · fail (red).

export const MCP_EVERY_MS = 5 * 60000; // the list starts every server once: not more often than this
export const MCP_ARGS = ["mcp", "list"];

// The block's height: header + one row per server, at most MAX_ROWS (then it scrolls).
export const ROW_PX = 18;
export const PAD_PX = 5;
const MAX_ROWS = 10;
export const mcpBlockPx = (n) => 2 * PAD_PX + ROW_PX * (1 + Math.min(Math.max(n, 1), MAX_ROWS)) + 1;

const LINE = /^(.+?): (.*) - (.+)$/;

export function toneOf(status) {
  const s = status.toLowerCase();
  if (/connected/.test(s) && !/not connected|disconnected/.test(s)) return "ok";
  if (/fail|error|✗|✘/.test(s)) return "fail";
  return "warn";
}

// "plugin:context-mode:context-mode" → "context-mode"; "plugin:foo:bar" → "foo:bar"
export function shortName(name) {
  const parts = name.replace(/^plugin:/, "").split(":");
  return parts.length === 2 && parts[0] === parts[1] ? parts[0] : parts.join(":");
}

export function parseMcpList(stdout) {
  const out = [];
  for (const line of String(stdout ?? "").split("\n")) {
    const m = LINE.exec(line.trim());
    if (!m) continue;
    const status = m[3].replace(/^[✔✓✗✘!⚠•·\s]+/u, "").trim();
    out.push({ name: m[1], short: shortName(m[1]), status, tone: toneOf(m[3]) });
  }
  return out;
}

// Folders whose own MCP servers Claude Code keeps (`claude mcp add` without -s user: ~/.claude.json
// projects.<folder>.mcpServers), plus project folders with a .mcp.json (found by the caller).
export function mcpDirs(claudeJsonText) {
  let j;
  try {
    j = JSON.parse(claudeJsonText ?? "");
  } catch {
    return [];
  }
  return Object.entries(j?.projects ?? {})
    .filter(([, v]) => v && typeof v === "object" && Object.keys(v.mcpServers ?? {}).length > 0)
    .map(([dir]) => dir)
    .sort();
}

const WORST = { fail: 0, warn: 1, ok: 2 };

// globalRows: `claude mcp list` in the home folder (servers for every folder).
// perDir: [{ where, rows }] — the same list run in each folder; what it adds over the global list belongs
// to that folder (`where`: its project's name). One row per server and place; the worst status wins.
export function mergeMcp(globalRows, perDir) {
  const out = globalRows.map((r) => ({ ...r, where: null }));
  const global = new Set(globalRows.map((r) => r.name));
  const seen = new Map();
  for (const { where, rows } of perDir) {
    for (const r of rows) {
      if (global.has(r.name)) continue;
      const id = `${r.name}\u0000${where}`;
      const cur = seen.get(id);
      if (!cur) {
        const row = { ...r, where };
        seen.set(id, row);
        out.push(row);
      } else if (WORST[r.tone] < WORST[cur.tone]) Object.assign(cur, { status: r.status, tone: r.tone });
    }
  }
  return out;
}
