// Вкладка «PRs» (gates): PR and CI state per project, from `gh` (read only). Config: projects.<key>.gates =
//   [{pr: "owner/repo", author?: "@me", approved?: "ждёт «зливай»"}, {ci: "owner/repo", branch: "main"}]

import { prStages, reviewOf } from "./deck.js";

export const GH_EVERY_MS = 60000;
const PR_FIELDS = "number,title,url,isDraft,reviewDecision,mergeable,statusCheckRollup,reviewRequests,reviews,headRefName,additions,deletions,updatedAt";

// The gh command for one gate.
export function ghArgs(gate) {
  if (gate.pr) {
    const a = ["pr", "list", "-R", gate.pr, "--state", "open", "--json", PR_FIELDS, "--limit", "20"];
    return gate.author ? [...a, "--author", gate.author] : a;
  }
  if (gate.ci) {
    return ["run", "list", "-R", gate.ci, "--branch", gate.branch ?? "main", "--limit", "3", "--json",
      "status,conclusion,headSha,createdAt,url,displayTitle"];
  }
  return null;
}

// PRs of a pr gate merged lately (the PRs tab shows today's).
export function mergedArgs(gate) {
  if (!gate.pr) return null;
  const a = ["pr", "list", "-R", gate.pr, "--state", "merged", "--json", "number,title,url,mergedAt", "--limit", "5"];
  return gate.author ? [...a, "--author", gate.author] : a;
}

// stdout of mergedArgs → rows merged on the same local day as `now` (ms), newest first.
export function mergedRows(stdout, now = Date.now()) {
  let data;
  try {
    data = JSON.parse(stdout);
  } catch {
    return [];
  }
  const day = new Date(now).toDateString();
  return (Array.isArray(data) ? data : [])
    .filter((pr) => pr.mergedAt && new Date(pr.mergedAt).toDateString() === day)
    .sort((a, b) => Date.parse(b.mergedAt) - Date.parse(a.mergedAt))
    .map((pr) => ({ kind: "merged", label: `#${pr.number}`, title: pr.title, url: pr.url, at: pr.mergedAt, tone: "done", word: "merged" }));
}

const FAIL = new Set(["FAILURE", "ERROR", "CANCELLED", "TIMED_OUT", "ACTION_REQUIRED", "STARTUP_FAILURE"]);

export function checks(rollup) {
  let failed = 0;
  let running = 0;
  let total = 0;
  for (const c of rollup ?? []) {
    total++;
    const result = c.conclusion ?? c.state ?? null; // CheckRun: conclusion; StatusContext: state
    if (FAIL.has(result)) failed++;
    else if (!result || result === "PENDING" || (c.status && c.status !== "COMPLETED")) running++;
  }
  return { failed, running, total };
}

// tone: done ✓ | working ● | blocked ◆ (waits for a person) | failed ✗ | dim (draft)
export function prRow(pr, gate) {
  const ck = checks(pr.statusCheckRollup);
  const { failed, running } = ck;
  const review = reviewOf(pr);
  const base = {
    kind: "pr", label: `#${pr.number}`, title: pr.title, url: pr.url, stages: prStages(pr, ck),
    branch: pr.headRefName ?? null, plus: pr.additions ?? null, minus: pr.deletions ?? null, updated: pr.updatedAt ?? null,
    checks: ck.total, review, mergeable: pr.mergeable ?? null,
  };
  if (pr.isDraft) return { ...base, tone: "dim", word: "draft" };
  if (failed) return { ...base, tone: "failed", word: "checks failed" };
  if (pr.mergeable === "CONFLICTING") return { ...base, tone: "failed", word: "conflict" };
  if (running) return { ...base, tone: "working", word: "checks running" };
  if (review === "APPROVED") return { ...base, tone: "done", word: gate.approved ?? "approved" };
  if (review === "CHANGES_REQUESTED") return { ...base, tone: "blocked", word: "changes" };
  return { ...base, tone: "blocked", word: "needs review" };
}

export function ciRow(run, gate) {
  const label = `CI ${gate.branch ?? "main"}`;
  const branch = gate.branch ?? "main";
  if (!run) return { label, title: "no runs", tone: "dim", word: "" };
  const sha = (run.headSha ?? "").slice(0, 7);
  const base = { kind: "ci", branch, label, title: `${sha} ${run.displayTitle ?? ""}`.trim(), url: run.url, at: run.createdAt };
  if (run.status !== "completed") return { ...base, tone: "working", word: "running" };
  if (run.conclusion === "success") return { ...base, tone: "done", word: "success" };
  if (run.conclusion === "skipped" || run.conclusion === "neutral") return { ...base, tone: "dim", word: run.conclusion };
  return { ...base, tone: "failed", word: "failed" };
}

// stdout of ghArgs(gate) → rows; bad output → one «нет данных: gh» row
export function gateRows(gate, stdout) {
  let data;
  try {
    data = JSON.parse(stdout);
  } catch {
    return [{ label: gate.pr ? "PR" : "CI", title: "no data: gh", tone: "dim", word: "" }];
  }
  if (gate.pr) return data.map((pr) => prRow(pr, gate));
  const row = ciRow(data[0], gate);
  // the last runs, newest first, as tones (a red main shows how long it has been red)
  row.runs = (Array.isArray(data) ? data : []).slice(0, 3).map((r) => ciRow(r, gate).tone);
  row.failedRuns = row.runs.findIndex((x) => x !== "failed");
  if (row.failedRuns === -1) row.failedRuns = row.runs.length;
  return [row];
}

export const GLYPH = { done: "✓", working: "●", blocked: "◆", failed: "✗", dim: "·" };

// Short form for the project header in «Обзор»: "#1318 ✓", "CI ✓"; at most 3.
export function shortGates(rows) {
  return rows.filter((r) => r.kind !== "merged").slice(0, 3).map((r) => ({ text: `${r.label.replace(/^CI .*/, "CI")} ${GLYPH[r.tone]}`, tone: r.tone }));
}
