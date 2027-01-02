import { test } from "node:test";
import assert from "node:assert/strict";
import { BELT, buildIssueBoard, closedRows, colorsArgs, colorsOf, groupOf, issueArgs, issueLine, keyOf, markRead, statusKey, summary, unreadArgs, unreadOf } from "../lib/issue-board.js";
import { onlyOf } from "../lib/pr-board.js";

const NOW = Date.parse("2026-12-14T12:00:00Z");
const issue = (over = {}) => ({ number: 1, title: "t", url: "u", author: { login: "bob" }, assignees: [], milestone: null,
  updatedAt: "2026-12-14T10:00:00Z", projectItems: [], ...over });
const mine = { assignees: [{ login: "me" }] };

test("issueArgs: Mine asks GitHub for involves:@me, All for every open issue, newest change first", () => {
  assert.deepEqual(issueArgs("o/r", true).slice(-2), ["--search", "involves:@me sort:updated-desc"]);
  assert.deepEqual(issueArgs("o/r").slice(-2), ["--search", "sort:updated-desc"]);
  assert.deepEqual(unreadArgs(["o/a", "o/b"]).slice(-4), ["--repo", "o/a", "--repo", "o/b"]);
});

test("groupOf: your part: assigned, opened by you, the rest mentions you (Mine) or others (All)", () => {
  assert.equal(groupOf(issue({ ...mine, author: { login: "me" } }), "me"), "assigned");
  assert.equal(groupOf(issue({ author: { login: "me" } }), "me"), "opened");
  assert.equal(groupOf(issue(), "me"), "mentioned");
  assert.equal(groupOf(issue(), "me", false), "others");
});

test("issueLine: yours and the milestone, assignees for opened, author otherwise", () => {
  assert.equal(issueLine(issue({ ...mine, milestone: { title: "v2.0" } }), "assigned", NOW), "yours · v2.0 · 2h");
  assert.equal(issueLine(issue(), "opened", NOW), "no assignee · 2h");
  assert.equal(issueLine(issue({ assignees: [{ login: "a" }, { login: "b" }, { login: "c" }] }), "opened", NOW), "@a @b · 2h");
  assert.equal(issueLine(issue(), "mentioned", NOW), "@bob · 2h");
});

const st = (name) => ({ projectItems: [{ status: { name: "" } }, { status: { name } }] });

test("buildIssueBoard: groups by board status in the owner's order, the board's colours, newest first", () => {
  const items = [
    { repo: "R", slug: "o/r", issue: issue({ number: 1, ...st("Done") }) },
    { repo: "R", slug: "o/r", issue: issue({ number: 2, ...mine, ...st("To Do"), updatedAt: "2026-12-14T09:00:00Z" }) },
    { repo: "R", slug: "o/r", issue: issue({ number: 3, ...mine, ...st("To do"), updatedAt: "2026-12-14T11:00:00Z" }) },
    { repo: "R", slug: "o/r", issue: issue({ number: 4 }) },
    { repo: "R", slug: "o/r", issue: issue({ number: 5, ...st("Ready for Test") }) },
    { repo: "R", slug: "o/r", issue: issue({ number: 6, ...mine, ...st("In Progress") }) },
    { repo: "R", slug: "o/r", issue: issue({ number: 7, ...st("Backlog") }) },
  ];
  const b = buildIssueBoard(items, "me", true, new Set(["o/r#4"]), NOW, { "todo": "#3fb950" });
  assert.deepEqual(b.groups.map((g) => [g.key, g.rows.map((r) => r.number)]),
    [["inprogress", [6]], ["todo", [3, 2]], ["backlog", [7]], ["none", [4]], ["readyfortest", [5]], ["done", [1]]]);
  assert.deepEqual(b.groups.map((g) => g.title).slice(0, 4), ["In Progress", "To Do", "Backlog", "No status"]); // one spelling
  assert.equal(statusKey("Todo"), statusKey("To do")); // GitHub's own template says "Todo"
  assert.notEqual(statusKey("В работе"), statusKey("Готово")); // any alphabet keeps its own group
  assert.equal(statusKey("🚀"), "none");
  assert.equal(b.groups[1].tone, "#3fb950");
  assert.equal(b.groups[0].tone, "#9198a1"); // no colour known: grey
  assert.equal(b.groups[3].rows[0].fresh, true);
  assert.deepEqual(b.belt, { doing: 1, todo: 2, test: 1, yours: 3, fresh: 1 });
  assert.equal(summary(b), "7 open · 3 yours");
  assert.equal(summary(buildIssueBoard([], "me")), "no open issues");
});

test("colorsOf: each status's colour from the repo's boards, the first board wins; bad output: none", () => {
  const out = JSON.stringify({ data: { repository: { projectsV2: { nodes: [
    { field: { options: [{ name: "To Do", color: "GREEN" }, { name: "In progress", color: "YELLOW" }] } },
    { field: { options: [{ name: "To do", color: "BLUE" }, { name: "Odd", color: "NEW" }] } }, { field: null },
  ] } } } });
  assert.deepEqual(colorsOf(out), { "todo": "#3fb950", "inprogress": "#d29922", odd: "#9198a1" });
  assert.deepEqual(colorsOf("x"), {});
  assert.deepEqual(colorsArgs("o/r").slice(0, 6), ["api", "graphql", "-F", "owner=o", "-F", "name=r"]);
});

test("closedRows: only today's", () => {
  const out = JSON.stringify([{ number: 4, url: "a", closedAt: "2026-12-14T08:00:00Z" }, { number: 5, url: "b", closedAt: "2026-12-10T08:00:00Z" }]);
  assert.deepEqual(closedRows(out, NOW), [{ label: "#4", url: "a" }]);
  assert.deepEqual(closedRows("x", NOW), []);
});

test("unreadOf: nothing is news on the first run or in a repo seen for the first time; then new keys are unread", () => {
  const first = unreadOf(null, ["o/a#1"], ["o/a"]);
  assert.deepEqual(first, { unread: [], seen: { repos: ["o/a"], keys: ["o/a#1"] } });
  const next = unreadOf(first.seen, ["o/a#1", "o/a#2", "o/b#7"], ["o/a", "o/b"]);
  assert.deepEqual(next.unread, ["o/a#2"]);
  assert.deepEqual(next.seen.repos, ["o/a", "o/b"]);
  assert.deepEqual(unreadOf(next.seen, ["o/a#2", "o/b#7"], ["o/a", "o/b"]).unread, ["o/a#2"]);
  const read = markRead(next.seen, ["o/a#2"]);
  assert.deepEqual(unreadOf(read, ["o/a#2", "o/b#7"], ["o/a", "o/b"]).unread, []);
});

test("keys are lower case, so a clone's origin in another case still matches gh search; old mixed-case files still read", () => {
  assert.equal(keyOf("Org/Repo", 5), "org/repo#5");
  const seen = { repos: ["Org/Repo"], keys: ["Org/Repo#1"] };
  assert.deepEqual(unreadOf(seen, [keyOf("Org/Repo", 1), keyOf("org/repo", 2)], ["org/REPO"]).unread, ["org/repo#2"]);
});

test("onlyOf on the Issues board: each belt column shows the issues it counts; New only the new ones", () => {
  const items = [1, 2, 3, 4].map((n, k) => ({ repo: "A", slug: "o/a",
    issue: issue({ number: n, ...st(["In Progress", "To Do", "Ready for Test", ""][k]) }) }));
  const b = buildIssueBoard(items, "me", true, new Set([keyOf("o/a", 2), keyOf("o/a", 4)]));
  for (const [col, keys] of Object.entries(BELT)) assert.equal(onlyOf(b, { keys }).groups.flatMap((g) => g.rows).length, b.belt[col], col);
  const fresh = onlyOf(b, { keys: b.groups.map((g) => g.key), fresh: true }).groups.flatMap((g) => g.rows.map((r) => r.number));
  assert.deepEqual(fresh.sort(), [2, 4]);
  // New clicked before a group existed still shows that group's new ones
  assert.deepEqual(onlyOf(b, { keys: [], fresh: true }).groups.flatMap((g) => g.rows.map((r) => r.number)).sort(), [2, 4]);
});
