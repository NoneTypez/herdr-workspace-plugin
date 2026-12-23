// Pace of a Claude rate-limit window:
// spending faster than the window's time goes is "ahead"; 85% and over is "hot".

export const WINDOWS = { five_hour: 18000, seven_day: 604800 };
const SLACK = 0.08;
const HOT = 85;
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function pace(used, elapsed) {
  if (used >= HOT) return { tone: "hot", word: "almost out" };
  if (used / 100 > elapsed + SLACK) {
    return { tone: "ahead", word: `pace ×${(used / 100 / Math.max(elapsed, 0.01)).toFixed(1)}` };
  }
  return { tone: "ok", word: "pace ok" };
}

// Share of the window already gone, 0..1.
export function elapsedShare(resetsAt, window, nowSec) {
  const share = 1 - (resetsAt - nowSec) / window;
  return Math.min(1, Math.max(0, share));
}

const pad = (n) => String(n).padStart(2, "0");

// 5h: time left as H:MM; week: local weekday and clock time of the reset.
export function formatReset(key, resetsAt, nowSec) {
  const left = resetsAt - nowSec;
  if (left <= 0) return "now";
  if (key === "five_hour") {
    const mins = Math.floor(left / 60);
    return `${Math.floor(mins / 60)}:${pad(mins % 60)}`;
  }
  const d = new Date(resetsAt * 1000);
  return `${DAYS[d.getDay()]} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
