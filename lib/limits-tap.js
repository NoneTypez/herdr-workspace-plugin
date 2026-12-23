// What bridge/limits-tap.mjs writes from one statusLine payload. Only rate_limits leave the
// payload (no session, cwd or model). null = write nothing.

import { WINDOWS } from "./pace.js";

const SAME_WRITE_GAP_S = 60;
const SAME_WINDOW_S = 300; // resets_at of one window may differ by a few seconds between answers

// Every open Claude session repeats the limits of its own last answer every 2 s, so an idle
// session reports old, lower numbers. Within a window usage only grows: keep the larger one.
// A later window wins over an earlier one (a session still showing the previous window is stale).
function pick(fresh, kept) {
  if (!fresh) return kept;
  if (!kept) return fresh;
  if (Math.abs(fresh.resets_at - kept.resets_at) < SAME_WINDOW_S) {
    return {
      used_percentage: Math.max(fresh.used_percentage, kept.used_percentage),
      resets_at: Math.max(fresh.resets_at, kept.resets_at),
    };
  }
  return fresh.resets_at > kept.resets_at ? fresh : kept;
}

function clean(w) {
  if (!w || typeof w.used_percentage !== "number" || typeof w.resets_at !== "number") return null;
  return { used_percentage: w.used_percentage, resets_at: w.resets_at };
}

export function mergeLimits(prev, payload, nowSec) {
  const rl = payload?.rate_limits;
  if (!rl || typeof rl !== "object") return null;

  const fresh = {};
  for (const key of Object.keys(WINDOWS)) {
    const w = clean(rl[key]);
    if (w) fresh[key] = w;
  }
  if (Object.keys(fresh).length === 0) return null;

  const out = {};
  for (const key of Object.keys(WINDOWS)) {
    const live = (w) => (w && w.resets_at > nowSec ? w : null);
    const w = pick(live(fresh[key]), live(clean(prev?.rate_limits?.[key])));
    if (w) out[key] = w;
  }

  const same = JSON.stringify(out) === JSON.stringify(prev?.rate_limits ?? null);
  if (same && typeof prev?.ts === "number" && nowSec - prev.ts < SAME_WRITE_GAP_S) return null;
  return { ts: nowSec, rate_limits: out };
}
