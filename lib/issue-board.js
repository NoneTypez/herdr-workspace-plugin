// The Issues tab: the chosen repos' open issues grouped by your part in them (in progress and assigned to you, opened
// by you, mentioning you), and which are new to you: the red count on the tab (side-tabs keeps what you have seen).
// Read only, from `gh issue list`. `me` is the gh login (`gh api user`).

export const SEEN_FILE = ".cache/herdr-workspace/issues-seen.json"; // side-tabs: what you have seen (unreadOf)

const FIELDS = "number,title,url,author,assignees,milestone,updatedAt,createdAt,projectItems";

// Mine: what GitHub ties to you: author, assignee, mentioned, commented.
const search = (mine) => ["--search", `${mine ? "involves:@me " : ""}sort:updated-desc`];

export function issueArgs(slug, mine = false) {
  return ["issue", "list", "-R", slug, "--state", "open", "--json", FIELDS, "--limit", "50", ...search(mine)];
}

export function closedTodayArgs(slug, mine = false) {
  return ["issue", "list", "-R", slug, "--state", "closed", "--json", "number,title,url,closedAt", "--limit", "10", ...search(mine)];
}

// Every open issue that concerns you in these repos, in one call: what side-tabs counts as new.
export function unreadArgs(slugs) {
  // shortcut: past 200 found, those left out when seen was filled count as new later; raise the limit if that happens
  return ["search", "issues", "--involves=@me", "--state=open", "--limit", "200", "--json", "repository,number",
    ...slugs.flatMap((s) => ["--repo", s])];
}

// In display order. tone: the card's colour (the PRs tab's names: you, working, review, dim).
export const GROUPS = [
  { key: "doing", title: "In progress", tone: "working" },
  { key: "assigned", title: "Assigned to you", tone: "you" },
  { key: "opened", title: "You opened", tone: "review" },
  { key: "mentioned", title: "Mentions you", tone: "dim" },
  { key: "others", title: "Others", tone: "dim" },
];

// The board status (Projects), the first one set: "To Do", "In Progress"…
export function statusOf(issue) {
  return (issue.projectItems ?? []).map((p) => p.status?.name).find(Boolean) ?? "";
}

export function groupOf(issue, me, mine = true) {
  if ((issue.assignees ?? []).some((a) => a.login === me)) return /progress/i.test(statusOf(issue)) ? "doing" : "assigned";
  if (issue.author?.login === me) return "opened";
  return mine ? "mentioned" : "others"; // Mine lists only what involves you; All cannot tell a mention from nothing
}

function ago(iso, now) {
  const mins = Math.max(0, Math.floor((now - Date.parse(iso)) / 60000));
  if (!Number.isFinite(mins)) return "";
  if (mins < 60) return `${mins}m`;
  if (mins < 1440) return `${Math.floor(mins / 60)}h`;
  return `${Math.floor(mins / 1440)}d`;
}

// The card's right-hand line: what tells it apart in its group, then how long since it changed.
export function issueLine(issue, group, now = Date.now()) {
  const who = (issue.assignees ?? []).map((a) => `@${a.login}`);
  const parts = {
    doing: [issue.milestone?.title],
    assigned: [statusOf(issue), issue.milestone?.title],
    opened: [who.length ? who.slice(0, 2).join(" ") : "no assignee"],
  }[group] ?? [`@${issue.author?.login ?? "?"}`];
  return [...parts, ago(issue.updatedAt ?? issue.createdAt, now)].filter(Boolean).join(" · ");
}

// lower case: gh search gives the canonical owner/name, a clone's origin URL may differ in case
export const keyOf = (slug, number) => `${slug.toLowerCase()}#${number}`;

// items: [{ repo, slug, issue }]; unread: keys (keyOf) new to you.
export function buildIssueBoard(items, me, mine = true, unread = new Set(), now = Date.now()) {
  const rows = items.map(({ repo, slug, issue }) => {
    const group = groupOf(issue, me, mine);
    const key = keyOf(slug, issue.number);
    return { repo, key, group, icon: "issue-opened", fresh: unread.has(key), number: issue.number, title: issue.title, url: issue.url,
      at: Date.parse(issue.updatedAt ?? issue.createdAt) || 0, line: issueLine(issue, group, now) };
  });
  const groups = GROUPS.map((g) => ({ ...g, rows: rows.filter((r) => r.group === g.key).sort((a, b) => b.at - a.at) }))
    .filter((g) => g.rows.length);
  const n = (...keys) => rows.filter((r) => keys.includes(r.group)).length;
  return { groups, open: rows.length, belt: { doing: n("doing"), assigned: n("assigned"), opened: n("opened"),
    mentioned: n("mentioned"), fresh: rows.filter((r) => r.fresh).length } };
}

// The line beside «Issues» on the tab strip (side-tabs adds "N new": it knows when they are read).
export function summary(board) {
  if (!board.open) return "no open issues";
  const yours = board.belt.doing + board.belt.assigned;
  return `${board.open} open${yours ? ` · ${yours} yours` : ""}`;
}

export function closedRows(stdout, now = Date.now()) {
  let data;
  try {
    data = JSON.parse(stdout);
  } catch {
    return [];
  }
  const day = new Date(now).toDateString();
  return (Array.isArray(data) ? data : []).filter((i) => i.closedAt && new Date(i.closedAt).toDateString() === day)
    .map((i) => ({ label: `#${i.number}`, url: i.url }));
}

// What is new to you. seen: { repos: [slug], keys: [key] } as last saved, or null on the first run ever; found: the
// keys open now in `slugs`. On the first run, and for a repo seen for the first time, what is there is not news.
// shortcut: an issue is new once; a later comment on it does not make it new again (GitHub's notifications would).
export function unreadOf(seen, found, slugs) {
  slugs = slugs.map((s) => s.toLowerCase());
  if (!seen) return { unread: [], seen: { repos: [...slugs], keys: [...found] } };
  const repos = seen.repos.map((s) => s.toLowerCase()); // files saved before keys were lower case
  const was = seen.keys.map((k) => k.toLowerCase());
  const known = new Set(repos);
  const keys = new Set(was);
  const quiet = found.filter((k) => !known.has(k.slice(0, k.lastIndexOf("#"))));
  const next = { repos: [...new Set([...repos, ...slugs])], keys: [...new Set([...was, ...quiet])] };
  return { unread: found.filter((k) => !keys.has(k) && !quiet.includes(k)), seen: next };
}

const KEEP = 3000; // the newest keys kept: a key of a long-closed issue is never asked again

export function markRead(seen, keys) {
  const all = [...new Set([...(seen?.keys ?? []), ...keys])];
  return { repos: seen?.repos ?? [], keys: all.slice(-KEEP) };
}
