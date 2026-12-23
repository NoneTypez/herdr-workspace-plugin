// Idea 3, «свежесть handoff»: how far main moved on since the handoff was last written.
export const FRESH_WARN = 10;

export function ageText(sec) {
  const d = Math.floor(sec / 86400);
  if (d < 1) return `${Math.max(0, Math.floor(sec / 3600))} h`;
  if (d < 14) return `${d} d`;
  return `${Math.floor(d / 7)} w`;
}

export function freshness({ mtimeSec, commitsAfter, nowSec }) {
  if (!Number.isFinite(mtimeSec)) return null;
  const main = Number.isFinite(commitsAfter) ? ` · main +${commitsAfter}` : "";
  return { text: `handoff ${ageText(nowSec - mtimeSec)}${main}`, warn: (commitsAfter ?? 0) >= FRESH_WARN };
}
