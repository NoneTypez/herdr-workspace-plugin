// The PRs tab (canvas sketch Q4): one repo's open PRs — or every repo's — grouped by whose move it is.
// Read only, from `gh pr list`. `me` is the gh login (`gh api user`).

import { reviewOf } from "./deck.js";
import { checks } from "./gates.js";

const FIELDS = "number,title,url,isDraft,reviewDecision,mergeable,statusCheckRollup,author,reviewRequests,reviews,updatedAt,createdAt,headRefName,baseRefName,isCrossRepository,mergeStateStatus";

// Mine: what GitHub ties to you (author, assignee, mentioned, commented) or asks you (or your team) to review.
export const MINE = ["--search", "involves:@me OR review-requested:@me"];

export function boardArgs(slug, mine = false) {
  return ["pr", "list", "-R", slug, "--state", "open", "--json", FIELDS, "--limit", "50", ...(mine ? MINE : [])];
}

export function mergedTodayArgs(slug, mine = false) {
  return ["pr", "list", "-R", slug, "--state", "merged", "--json", "number,title,url,mergedAt", "--limit", "10", ...(mine ? MINE : [])];
}

// In display order (the owner's): green (ready to merge), then red (changes asked, conflicts, failed checks), then
// review asked of you; top: these come before the Stacks block, the rest after it.
// tone: the neon of the card (lib/deck.js NEON names; null: a plain card).
export const GROUPS = [
  { key: "ready", title: "Ready to merge", tone: "done", top: true },
  { key: "changes", title: "Changes asked on yours", tone: "blocked", top: true },
  { key: "failing", title: "Checks failing", tone: "failed", top: true },
  { key: "rev_me", title: "Review asked of you", tone: "you", top: true },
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
  return review === "APPROVED" || mergeableNow(pr) ? "ready" : "in_review";
}

// No review required (no branch protection asks for one), none asked, nobody else reviewed it (GitHub drops a request
// once the reviewer comments: that PR still waits on them), and GitHub says it merges cleanly: in repos where your own
// PR cannot be approved, this is what ready means.
const mergeableNow = (pr) => !pr.reviewDecision && !(pr.reviewRequests ?? []).length && pr.mergeStateStatus === "CLEAN"
  // shortcut: a bot's review (gh gives no bot flag) also keeps a PR out of Ready until approved; filter bots if one shows up.
  && !(pr.reviews ?? []).some((r) => r.state !== "DISMISSED" && r.author?.login !== pr.author?.login);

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
    case "ready": {
      const ok = reviewOf(pr) === "APPROVED" ? "approved" : "no review asked";
      return ck.total ? `${ok} · checks ✓` : ok;
    }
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

// A stack's name: the branches' common start cut back to a separator ("feat/auth-db", "feat/auth-ui" → "feat/auth"),
// or the bottom PR's branch when they share only a type ("feat/") or nothing.
export function stackName(heads) {
  const [first = ""] = heads;
  let p = first;
  for (const h of heads) while (!h.startsWith(p)) p = p.slice(0, -1);
  if (p === first) return first; // one branch, or every other one starts with it
  p = p.replace(/[^/_-]*$/, "").replace(/[/_-]+$/, ""); // back to a whole word
  const type = first.includes("/") ? first.slice(0, first.indexOf("/")) : "";
  return p.length < 3 || p === type ? first : p;
}

// Stacked PRs: a PR whose base branch is another open PR's head, in the same repo. Every bottom PR (based on a
// branch no open PR has, e.g. main) with a PR on it starts a stack, listed bottom first, each PR after its base.
// shortcut: two PRs on one base are listed one after the other, drawn as one line; a tree view if that gets common.
export function stacksOf(rows) {
  const repoKey = (r) => r.repo?.path ?? r.repo?.name ?? r.repo;
  const at = (r, branch) => `${repoKey(r)}\n${branch}`;
  // a fork's head is a branch of the fork, not of this repo: nothing here is based on it
  const byHead = new Map(rows.filter((r) => r.head && !r.fork).map((r) => [at(r, r.head), r]));
  const kids = new Map();
  for (const r of rows) {
    const base = r.base ? byHead.get(at(r, r.base)) : null;
    if (base && base !== r) kids.set(base, [...(kids.get(base) ?? []), r]);
  }
  const stacks = [];
  for (const root of rows) {
    if (!kids.has(root) || (root.base && byHead.has(at(root, root.base)))) continue;
    const list = [];
    const seen = new Set(); // a cycle (A on B, B on A) cannot happen on GitHub, but never loop
    const walk = (r) => {
      if (seen.has(r)) return;
      seen.add(r);
      list.push(r);
      for (const k of (kids.get(r) ?? []).sort((a, b) => a.number - b.number)) walk(k);
    };
    walk(root);
    stacks.push({ id: `${repoKey(root)}#${root.number}`, repo: root.repo, base: root.base, name: stackName(list.map((r) => r.head).filter(Boolean)), rows: list });
  }
  return stacks;
}

// The belt's columns: the groups each counts, and shows alone when clicked.
export const BELT = { you: ["rev_me", "changes"], ready: ["ready"], review: ["in_review"], checks: ["checks", "failing"] };

// items: [{ repo, pr }] (repo: whatever the view needs to draw its mark) →
// { stacks: [{ id, repo, base, name, rows }], groups: [{ key, title, tone, rows }], belt, open }.
// A stack with a PR of yours shows as a stack and its PRs leave the groups (others' stacks stay in the groups);
// the belt counts every PR. shortcut: a ready or red PR inside a stack stays in the Stacks block, below the top groups
// (merge order is the stack's); the owner decides whether it should also rise to the top.
export function buildBoard(items, me, now = Date.now()) {
  const rows = items.map(({ repo, pr }) => {
    const group = groupOf(pr, me);
    return { repo, group, icon: iconOf(pr, group), number: pr.number, title: pr.title, url: pr.url, line: prLine(pr, group, now),
      updated: pr.updatedAt ?? null, head: pr.headRefName ?? null, base: pr.baseRefName ?? null,
      fork: pr.isCrossRepository === true };
  });
  const stacks = stacksOf(rows).filter((st) => st.rows.some((r) => r.group !== "rev_me" && r.group !== "others"));
  const stacked = new Set(stacks.flatMap((st) => st.rows));
  const loose = rows.filter((r) => !stacked.has(r));
  const groups = GROUPS.map((g) => ({ ...g, rows: loose.filter((r) => r.group === g.key) })).filter((g) => g.rows.length);
  const n = (...keys) => rows.filter((r) => keys.includes(r.group)).length;
  return { stacks, groups, belt: Object.fromEntries(Object.entries(BELT).map(([k, keys]) => [k, n(...keys)])), open: rows.length };
}

// What the list shows when only = { keys, fresh? } is chosen (a belt column, a group's header, "stacks"); null: all.
// A stack shows whole (its merge order) when one of its PRs is in the chosen groups. Also for the Issues board.
export function onlyOf(board, only) {
  const stacks = board.stacks ?? [];
  if (!only) return { groups: board.groups, stacks };
  return {
    groups: board.groups.filter((g) => only.fresh || only.keys.includes(g.key)) // New: every group, even one added later
      .map((g) => (only.fresh ? { ...g, rows: g.rows.filter((r) => r.fresh) } : g)).filter((g) => g.rows.length),
    stacks: stacks.filter((st) => only.keys.includes("stacks") || st.rows.some((r) => only.keys.includes(r.group))),
  };
}

// The line beside «PRs» on the tab strip.
export function summary(board) {
  if (!board.open) return "no open PRs";
  const you = board.belt.you;
  return `${board.open} open${you ? ` · ${you} need${you === 1 ? "s" : ""} you` : ""}`;
}
