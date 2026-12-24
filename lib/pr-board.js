// The PRs tab (canvas sketch Q4): one repo's open PRs — or every repo's — grouped by whose move it is.
// Read only, from `gh pr list`. `me` is the gh login (`gh api user`).

import { reviewOf } from "./deck.js";
import { checks } from "./gates.js";

const FIELDS = "number,title,url,isDraft,reviewDecision,mergeable,statusCheckRollup,author,reviewRequests,reviews,updatedAt,createdAt,headRefName";

export function boardArgs(slug) {
  return ["pr", "list", "-R", slug, "--state", "open", "--json", FIELDS, "--limit", "50"];
}

export function mergedTodayArgs(slug) {
  return ["pr", "list", "-R", slug, "--state", "merged", "--json", "number,title,url,mergedAt", "--limit", "10"];
}

// In display order: what needs you first, then yours on their way, then the rest.
// tone: the neon of the card (lib/deck.js NEON names; null: a plain card).
export const GROUPS = [
  { key: "rev_me", title: "Review asked of you", tone: "you" },
  { key: "changes", title: "Changes asked on yours", tone: "blocked" },
  { key: "ready", title: "Ready to merge", tone: "done" },
  { key: "failing", title: "Checks failing", tone: "failed" },
  { key: "in_review", title: "Yours, waiting for review", tone: "review" },
  { key: "checks", title: "Checks running", tone: "working" },
  { key: "draft", title: "Drafts", tone: "dim" },
  { key: "others", title: "Others' PRs", tone: "dim" },
];

export function groupOf(pr, me) {
  const mine = pr.author?.login === me;
  if (!mine) {
    const asked = (pr.reviewRequests ?? []).some((r) => r.login === me);
    return asked && !pr.isDraft ? "rev_me" : "others";
  }
  if (pr.isDraft) return "draft";
  const ck = checks(pr.statusCheckRollup);
  if (ck.failed || pr.mergeable === "CONFLICTING") return "failing";
  const review = reviewOf(pr);
  if (review === "CHANGES_REQUESTED") return "changes";
  if (ck.running) return "checks";
  return review === "APPROVED" ? "ready" : "in_review";
}

// The GitHub Octicon a card shows for its group (mod/rail/octicons/<name>.svg).
const ICONS = { rev_me: "eye", changes: "file-diff", ready: "git-merge", in_review: "git-pull-request", checks: "dot-fill",
  draft: "git-pull-request-draft", others: "git-pull-request" };

export function iconOf(pr, group) {
  if (group === "failing") return pr.mergeable === "CONFLICTING" ? "alert" : "x-circle";
  return ICONS[group];
}

function ago(iso, now) {
  const mins = Math.max(0, Math.floor((now - Date.parse(iso)) / 60000));
  if (!Number.isFinite(mins)) return "";
  if (mins < 60) return `${mins}m`;
  if (mins < 1440) return `${Math.floor(mins / 60)}h`;
  return `${Math.floor(mins / 1440)}d`;
}

export function prLine(pr, group, now = Date.now()) {
  const ck = checks(pr.statusCheckRollup);
  const when = ago(pr.updatedAt ?? pr.createdAt, now);
  switch (group) {
    case "rev_me": return `@${pr.author?.login ?? "?"} · ${when}`;
    case "changes": return `changes asked · ${when}`;
    case "ready": return ck.total ? "approved · checks ✓" : "approved";
    case "failing": return pr.mergeable === "CONFLICTING" ? "conflict" : `${ck.failed} check${ck.failed === 1 ? "" : "s"} failed`;
    case "checks": return `${ck.total - ck.running} of ${ck.total} checks`;
    case "in_review": {
      const who = (pr.reviewRequests ?? []).map((r) => `@${r.login ?? r.slug ?? r.name}`).join(" ");
      return `${who || (pr.reviews?.length ? "no approval" : "no reviewer asked")} · ${when}`;
    }
    case "draft": return `draft · ${when}`;
    default: return `@${pr.author?.login ?? "?"}`;
  }
}

// items: [{ repo, pr }] (repo: whatever the view needs to draw its mark) → { groups: [{ key, title, tone, rows }], belt, open }
export function buildBoard(items, me, now = Date.now()) {
  const rows = items.map(({ repo, pr }) => {
    const group = groupOf(pr, me);
    return { repo, group, icon: iconOf(pr, group), number: pr.number, title: pr.title, url: pr.url, line: prLine(pr, group, now), updated: pr.updatedAt ?? null };
  });
  const groups = GROUPS.map((g) => ({ ...g, rows: rows.filter((r) => r.group === g.key) })).filter((g) => g.rows.length);
  const n = (...keys) => rows.filter((r) => keys.includes(r.group)).length;
  return { groups, belt: { you: n("rev_me", "changes"), ready: n("ready"), review: n("in_review"), checks: n("checks", "failing") }, open: rows.length };
}

// The line beside «PRs» on the tab strip.
export function summary(board) {
  if (!board.open) return "no open PRs";
  const you = board.belt.you;
  return `${board.open} open${you ? ` · ${you} need${you === 1 ? "s" : ""} you` : ""}`;
}
