// Drag-to-merge: dropping a tab on the middle of another tab (or a space on the middle of another
// space) moves every terminal of the dragged tab, still running, to the right of the target tab's
// panes; a drop near an edge keeps Herdr's reorder. Herdr has no pane move between tabs, so each
// terminal goes through park → select target → keep (lib/move.js), one command per tick.

import { nextMoveStep } from "./move.js";

// Share of an item's length, at each end, that reorders instead of merging.
export const EDGE = 0.25;

// "before" | "merge" | "after" for a pointer `at` px into an item `size` px long.
export function dropZone(at, size) {
  if (!(size > 0) || !Number.isFinite(at)) return "merge";
  const r = at / size;
  if (r < EDGE) return "before";
  if (r > 1 - EDGE) return "after";
  return "merge";
}

// The tab a space shows.
export function shownTab(space) {
  return space?.tabs?.find((t) => t.active) ?? space?.tabs?.[0] ?? null;
}

// What a merge of tab `from` into tab `into` moves, or null when there is nothing to do.
export function mergeJob(spaces, panes, from, into) {
  if (!from || !into || from === into) return null;
  const where = (tab) => spaces.find((s) => s.tabs.some((t) => t.id === tab));
  const source = where(from);
  const target = where(into);
  if (!source || !target) return null;
  const terminals = panes.filter((p) => p.tab === from && p.terminal).map((p) => p.terminal);
  if (!terminals.length) return null;
  return { terminals, source: { space: source.id, tab: from }, target: { space: target.id, tab: into } };
}

// world = { spaces: spaces(), panes: panes(), focused: focused() }. null: finished.
// The emptied source tab is closed last (`last`: the runner stops after it; closing a space's
// last tab makes Herdr ask, and the person decides).
export function nextMergeStep(world, job) {
  for (const terminal of job.terminals) {
    const step = nextMoveStep(world, terminal, job.target);
    if (step) return step;
  }
  const tab = world.spaces.flatMap((s) => s.tabs).find((t) => t.id === job.source.tab);
  if (tab && !world.panes.some((p) => p.tab === job.source.tab)) {
    return { command: "tab.close", args: { id: job.source.tab }, last: true };
  }
  return null;
}

const TICK_MS = 200;
const STUCK_MS = 3000;

// Runs a job on a timer. deps = { timer: cx.timer, run, read: () => world, done: (error|null) => void }.
export function runMerge(job, { timer, run, read, done }) {
  let last = null;
  let lastAt = 0;
  let task = null;
  const stop = (error) => {
    task?.cancel();
    task = null;
    done?.(error);
  };
  task = timer.every(TICK_MS, () => {
    if (!task) return;
    const step = nextMergeStep(read(), job);
    if (!step) return stop(null);
    const key = JSON.stringify(step);
    const now = Date.now();
    if (key === last) {
      if (now - lastAt >= STUCK_MS) stop(`не выполнилось: ${step.command}`);
      return;
    }
    last = key;
    lastAt = now;
    run(step.command, step.args);
    if (step.last) stop(null);
  });
  return { cancel: () => stop(null) };
}
