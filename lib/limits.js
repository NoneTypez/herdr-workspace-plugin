// Reads ~/.cache/herdr-workspace/limits.json (written by bridge/limits-tap.mjs) into what the
// «Лимиты Claude» block draws. Pure: the mod passes the text and the time.

import { WINDOWS, elapsedShare, formatReset, pace } from "./pace.js";

export const LIMITS_FILE = ".cache/herdr-workspace/limits.json";
const LABELS = { five_hour: "5h", seven_day: "wk" };

export function parseLimits(text, nowSec) {
  if (!text) return null;
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  const rl = data?.rate_limits;
  if (!rl || typeof rl !== "object") return null;

  const windows = Object.keys(WINDOWS).map((key) => {
    const w = rl[key];
    const label = LABELS[key];
    if (!w || typeof w.used_percentage !== "number" || typeof w.resets_at !== "number") {
      return { key, label, missing: true };
    }
    if (w.resets_at <= nowSec) return { key, label, expired: true, resetsAt: w.resets_at };
    const used = Math.round(w.used_percentage);
    const elapsed = elapsedShare(w.resets_at, WINDOWS[key], nowSec);
    return {
      key,
      label,
      used,
      elapsed,
      resetsAt: w.resets_at,
      pace: pace(used, elapsed),
      reset: formatReset(key, w.resets_at, nowSec),
    };
  });
  return { ts: data.ts ?? null, windows };
}
