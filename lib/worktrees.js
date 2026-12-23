// Idea 6, «санитар worktree» (read only): linked worktrees that are old, dirty, or whose work is
// already in main (an ancestor of origin/main) or whose branch is gone on GitHub (squash-merged).
import { ageText } from "./freshness.js";

export const OLD_DAYS = 14;

export function parsePorcelain(text) {
  const out = [];
  let cur = null;
  for (const line of String(text ?? "").split("\n")) {
    if (line.startsWith("worktree ")) out.push((cur = { path: line.slice(9), branch: null, detached: false }));
    else if (!cur) continue;
    else if (line.startsWith("HEAD ")) cur.head = line.slice(5);
    else if (line.startsWith("branch ")) cur.branch = line.slice(7).replace(/^refs\/heads\//, "");
    else if (line === "detached") cur.detached = true;
    else if (line === "bare") cur.bare = true;
  }
  return out.slice(1).filter((w) => !w.bare); // the first is the main checkout
}

// w = {path, branch, ageSec, dirty, merged, gone} → null (fine) or a row for the list
export function sanitize(w) {
  const reasons = [];
  if (w.ageSec >= OLD_DAYS * 86400) reasons.push(ageText(w.ageSec));
  if (w.dirty > 0) reasons.push(`${w.dirty} ${w.dirty === 1 ? "file" : "files"}`);
  if (w.merged) reasons.push("merged");
  else if (w.gone) reasons.push("branch gone on GitHub");
  if (!reasons.length) return null;
  return { name: w.path.split("/").pop(), path: w.path, text: reasons.join(" · "), warn: w.dirty > 0 && (w.merged || w.gone) };
}
