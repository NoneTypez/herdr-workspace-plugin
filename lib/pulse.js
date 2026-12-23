// «Pulse» (mod/pulse-side): rings (CPU, memory, GPU), the network «cardiogram» (ping) and the
// agent activity tiles. Pure helpers here; the mod polls and draws.

export const PULSE_COLORS = {
  cpu: "#f59e0b", // orange
  mem: "#a78bfa", // violet
  gpu: "#f472b6", // pink
  net: "#2dd4bf", // teal
  netSlow: "#fb923c",
  netLost: "#ef4444",
  agents: "#34d399", // green
  waiting: "#facc15", // yellow
};

export const PING_HOST = "1.1.1.1";
export const PING_EVERY_MS = 2000;
export const PING_KEEP = 60; // samples kept (2 min)
export const SYS_EVERY_MS = 5000;
export const CPU_EVERY_MS = 2000; // top itself takes ~1 s
export const TILE_MS = 3 * 60000; // one activity tile = 3 minutes
export const TILES = 20; // the last hour
export const RING_STEP = 5; // arc files every 5 %

// ---------------------------------------------------------------- rings

// A ring arc from 12 o'clock clockwise, `pct` of the circle, round ends; a filled path (svg() is a mask).
export function arcSvg(pct, size = 40, thick = 4) {
  const c = size / 2;
  const ro = c - 1;
  const ri = ro - thick;
  const rc = thick / 2;
  const head = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">`;
  const p = Math.max(0, Math.min(100, pct));
  if (p === 0) return `${head}</svg>\n`;
  if (p >= 100) {
    return `${head}<path fill-rule="evenodd" fill="#000" d="M${c} ${c - ro}A${ro} ${ro} 0 1 1 ${c} ${c + ro}A${ro} ${ro} 0 1 1 ${c} ${c - ro}ZM${c} ${c - ri}A${ri} ${ri} 0 1 0 ${c} ${c + ri}A${ri} ${ri} 0 1 0 ${c} ${c - ri}Z"/></svg>\n`;
  }
  const a = (p / 100) * 2 * Math.PI;
  const pt = (r, t) => [c + r * Math.sin(t), c - r * Math.cos(t)].map((v) => +v.toFixed(3)).join(" ");
  const big = a > Math.PI ? 1 : 0;
  const d = [
    `M${pt(ro, 0)}`,
    `A${ro} ${ro} 0 ${big} 1 ${pt(ro, a)}`,
    `A${rc} ${rc} 0 0 1 ${pt(ri, a)}`,
    `A${ri} ${ri} 0 ${big} 0 ${pt(ri, 0)}`,
    `A${rc} ${rc} 0 0 1 ${pt(ro, 0)}Z`,
  ].join("");
  return `${head}<path fill="#000" d="${d}"/></svg>\n`;
}

export const arcFile = (pct) => `arcs/a${String(snap(pct)).padStart(3, "0")}.svg`;
export const snap = (pct) => Math.max(0, Math.min(100, Math.round((Number(pct) || 0) / RING_STEP) * RING_STEP));
export const ringPulse = (pct) => pct >= 85;

// ---------------------------------------------------------------- probes

// The network probe: TCP connect time to 1.1.1.1:80 (`curl -w %{time_connect}`, seconds) → ms, or null (no
// connection). Not ICMP ping: routers and ISPs often drop ping to the internet while the network works fine.
export const CONNECT_ARGS = ["-s", "-o", "/dev/null", "-m", "3", "-w", "%{time_connect}", `http://${"1.1.1.1"}`];
export function parseConnect(stdout, code) {
  if (code !== 0) return null;
  const s = Number.parseFloat(String(stdout ?? "").trim());
  return Number.isFinite(s) && s > 0 ? Math.round(s * 10000) / 10 : null;
}

// `ping -c 1 -t 2 1.1.1.1` → ms, or null (lost).
export function parsePing(stdout) {
  const m = /time[=<]([\d.]+)\s*ms/.exec(String(stdout ?? ""));
  return m ? Number(m[1]) : null;
}

// `memory_pressure -Q` → used % (100 − free).
export function parseMemUsed(stdout) {
  const m = /free percentage:\s*(\d+)%/.exec(String(stdout ?? ""));
  return m ? 100 - Number(m[1]) : null;
}

// `ioreg -r -d 1 -c IOAccelerator` → the GPU's "Device Utilization %" (Apple silicon, no sudo).
export function parseGpu(stdout) {
  const m = /"Device Utilization %"\s*=\s*(\d+)/.exec(String(stdout ?? ""));
  return m ? Math.max(0, Math.min(100, Number(m[1]))) : null;
}

// `top -l 2 -n 0 -s 1`: the last "CPU usage: 50.86% user, 42.54% sys, 6.58% idle" line → 100 − idle.
// (The second sample: the first one top prints is the average since boot.) This is what Activity Monitor shows;
// `ps %cpu` is a slow decaying average and lags far behind.
export function parseTopCpu(stdout) {
  const lines = String(stdout ?? "").split("\n").filter((l) => l.includes("CPU usage"));
  const m = /([\d.]+)%\s*idle/.exec(lines.at(-1) ?? "");
  return m ? Math.max(0, Math.min(100, Math.round(100 - Number(m[1])))) : null;
}

// `ps -A -o %cpu` (sum of every process) and hw.ncpu → % of the whole machine.
export function cpuPercent(psOut, ncpu) {
  const n = Number(ncpu);
  if (!n) return null;
  let s = 0;
  for (const line of String(psOut ?? "").split("\n")) {
    const v = Number.parseFloat(line);
    if (Number.isFinite(v)) s += v;
  }
  return Math.max(0, Math.min(100, Math.round(s / n)));
}

// ---------------------------------------------------------------- cardiogram

// Height share of a sample, 0..1 on a log scale (1 ms → 0, 300 ms and more → 1); null = lost (drawn flat at 0).
export function pingLevel(ms) {
  if (ms === null || ms === undefined) return null;
  const v = Math.log(Math.max(1, ms)) / Math.log(300);
  return Math.max(0, Math.min(1, v));
}

// The tone of the line now: lost in the last 3 → lost; median of the last 5 over 150 ms → slow.
export function netTone(samples) {
  const last = samples.slice(-5);
  if (!last.length) return "net";
  if (last.slice(-3).some((s) => s === null)) return "netLost";
  const ok = last.filter((s) => s !== null).sort((a, b) => a - b);
  return ok.length && ok[Math.floor(ok.length / 2)] > 150 ? "netSlow" : "net";
}

export function pingText(samples) {
  const last = samples.at(-1);
  if (last === undefined) return "…";
  if (last === null) return "offline";
  return `${last < 10 ? last.toFixed(1) : Math.round(last)} ms`;
}

export function pushSample(list, v, keep = PING_KEEP) {
  const out = [...list, v];
  return out.length > keep ? out.slice(out.length - keep) : out;
}

// ---------------------------------------------------------------- activity tiles

// tiles: [{ b, max, wait }], b = bucket number (time / TILE_MS). Keeps the newest TILES buckets.
export function addActivity(tiles, nowMs, working, waiting) {
  const b = Math.floor(nowMs / TILE_MS);
  const out = (Array.isArray(tiles) ? tiles : []).filter((t) => t && t.b > b - TILES);
  const last = out.at(-1);
  if (last && last.b === b) {
    out[out.length - 1] = { b, max: Math.max(last.max, working), wait: last.wait || waiting };
  } else {
    out.push({ b, max: working, wait: waiting });
  }
  return out;
}

// The last hour as TILES cells, oldest first; missing buckets are empty (max 0).
export function activityCells(tiles, nowMs) {
  const b = Math.floor(nowMs / TILE_MS);
  const by = new Map((tiles ?? []).map((t) => [t.b, t]));
  return Array.from({ length: TILES }, (_, i) => {
    const k = b - TILES + 1 + i;
    const t = by.get(k);
    return { b: k, max: t?.max ?? 0, wait: Boolean(t?.wait), now: k === b };
  });
}

export const tileAlpha = (max) => (max <= 0 ? 0 : max === 1 ? 0.4 : max === 2 ? 0.65 : max === 3 ? 0.85 : 1);
