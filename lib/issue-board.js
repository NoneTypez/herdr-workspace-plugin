// The Issues tab: the chosen repos' open issues grouped by their board status (Projects), in the board's colours,
// your part in each on its card, and which are new to you: the red count on the tab (side-tabs keeps what you have seen).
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

// The status groups in display order (the owner's); a status not named here goes before No status.
const ORDER = ["inprogress", "todo", "none", "readyfortest", "done"];

// GitHub's project option colours (Primer, dark), by the option's colour name.
const COLORS = { GRAY: "#9198a1", BLUE: "#4493f8", GREEN: "#3fb950", YELLOW: "#d29922", ORANGE: "#db6d28", RED: "#f85149",
  PINK: "#db61a2", PURPLE: "#ab7df8" };

// The board status (Projects), the first one set: "To Do", "In Progress"…
export function statusOf(issue) {
  return (issue.projectItems ?? []).map((p) => p.status?.name).find(Boolean) ?? "";
}

// a status name as a group key: "In Progress", "In progress", "Todo" and "To do" are one group each
export const statusKey = (name) => name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "") || "none";

// The Status options of a repo's boards, with their colours.
export function colorsArgs(slug) {
  const [owner, name] = slug.split("/");
  return ["api", "graphql", "-F", `owner=${owner}`, "-F", `name=${name}`, "-f", "query=query($owner: String!, $name: String!) { " +
    "repository(owner: $owner, name: $name) { projectsV2(first: 10) { nodes { field(name: \"Status\") { " +
    "... on ProjectV2SingleSelectField { options { name color } } } } } } }"];
}

// → { statusKey: "#hex" }. shortcut: two boards of one repo with one status name in two colours: the first board wins.
export function colorsOf(stdout) {
  const out = {};
  try {
    for (const p of JSON.parse(stdout).data.repository.projectsV2.nodes) {
      for (const o of p?.field?.options ?? []) out[statusKey(o.name)] ??= COLORS[o.color] ?? COLORS.GRAY;
    }
  } catch {}
  return out;
}

// The belt's columns beside New (the new rows of every group): the groups each counts, and shows alone when clicked.
export const BELT = { doing: ["inprogress"], todo: ["todo"], test: ["readyfortest"] };

// Your part in an issue: assigned to you, opened by you, the rest mentions you (Mine) or others (All).
export function groupOf(issue, me, mine = true) {
  if ((issue.assignees ?? []).some((a) => a.login === me)) return "assigned";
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

// The card's right-hand line: your part in it, then how long since it changed.
export function issueLine(issue, role, now = Date.now()) {
  const who = (issue.assignees ?? []).map((a) => `@${a.login}`);
  const parts = {
    assigned: ["yours", issue.milestone?.title],
    opened: [who.length ? who.slice(0, 2).join(" ") : "no assignee"],
  }[role] ?? [`@${issue.author?.login ?? "?"}`];
  return [...parts, ago(issue.updatedAt ?? issue.createdAt, now)].filter(Boolean).join(" · ");
}

// lower case: gh search gives the canonical owner/name, a clone's origin URL may differ in case
export const keyOf = (slug, number) => `${slug.toLowerCase()}#${number}`;

// items: [{ repo, slug, issue }]; unread: keys (keyOf) new to you; colors: colorsOf of the repos shown.
export function buildIssueBoard(items, me, mine = true, unread = new Set(), now = Date.now(), colors = {}) {
  const rows = items.map(({ repo, slug, issue }) => {
    const role = groupOf(issue, me, mine);
    const status = statusOf(issue);
    const key = keyOf(slug, issue.number);
    return { repo, key, group: statusKey(status), status: status || "No status", role, icon: "issue-opened",
      fresh: unread.has(key), number: issue.number, title: issue.title, url: issue.url,
      at: Date.parse(issue.updatedAt ?? issue.createdAt) || 0, line: issueLine(issue, role, now) };
  });
  const rank = (k) => (ORDER.includes(k) ? ORDER.indexOf(k) : ORDER.indexOf("none") - 0.5);
  const keys = [...new Set(rows.map((r) => r.group))].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
  const groups = keys.map((k) => {
    const own = rows.filter((r) => r.group === k).sort((a, b) => b.at - a.at);
    const title = own.map((r) => r.status).sort()[0]; // the same spelling on every render ("To Do" / "To do")
    return { key: k, title, tone: colors[k] ?? COLORS.GRAY, rows: own };
  });
  const n = (ks) => rows.filter((r) => ks.includes(r.group)).length;
  return { groups, open: rows.length, belt: { ...Object.fromEntries(Object.entries(BELT).map(([k, ks]) => [k, n(ks)])),
    yours: rows.filter((r) => r.role === "assigned").length, fresh: rows.filter((r) => r.fresh).length } };
}

// The line beside «Issues» on the tab strip (side-tabs adds "N new": it knows when they are read).
export function summary(board) {
  if (!board.open) return "no open issues";
  const yours = board.belt.yours;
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
