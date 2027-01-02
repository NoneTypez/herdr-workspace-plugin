import { test } from "node:test";
import assert from "node:assert/strict";
import { buildIssueBoard, closedRows, groupOf, issueArgs, issueLine, keyOf, markRead, summary, unreadArgs, unreadOf } from "../lib/issue-board.js";

const NOW = Date.parse("2026-12-14T12:00:00Z");
const issue = (over = {}) => ({ number: 1, title: "t", url: "u", author: { login: "bob" }, assignees: [], milestone: null,
  updatedAt: "2026-12-14T10:00:00Z", projectItems: [], ...over });
const mine = { assignees: [{ login: "me" }] };

test("issueArgs: Mine asks GitHub for involves:@me, All for every open issue, newest change first", () => {
  assert.deepEqual(issueArgs("o/r", true).slice(-2), ["--search", "involves:@me sort:updated-desc"]);
  assert.deepEqual(issueArgs("o/r").slice(-2), ["--search", "sort:updated-desc"]);
  assert.deepEqual(unreadArgs(["o/a", "o/b"]).slice(-4), ["--repo", "o/a", "--repo", "o/b"]);
});

test("groupOf: assigned in progress, assigned, opened by you, the rest mentions you (Mine) or others (All)", () => {
  const doing = issue({ ...mine, projectItems: [{ status: { name: "" } }, { status: { name: "In Progress" } }] });
  assert.equal(groupOf(doing, "me"), "doing");
  assert.equal(groupOf(issue({ ...mine, projectItems: [{ status: { name: "To Do" } }] }), "me"), "assigned");
  assert.equal(groupOf(issue({ ...mine, author: { login: "me" } }), "me"), "assigned");
  assert.equal(groupOf(issue({ author: { login: "me" } }), "me"), "opened");
  assert.equal(groupOf(issue(), "me"), "mentioned");
  assert.equal(groupOf(issue(), "me", false), "others");
});

test("issueLine: status and milestone for yours, assignees for opened, author otherwise", () => {
  const m = { milestone: { title: "v2.0" }, projectItems: [{ status: { name: "To Do" } }] };
  assert.equal(issueLine(issue({ ...mine, ...m }), "assigned", NOW), "To Do · v2.0 · 2h");
  assert.equal(issueLine(issue({ ...mine, ...m }), "doing", NOW), "v2.0 · 2h");
  assert.equal(issueLine(issue(), "opened", NOW), "no assignee · 2h");
  assert.equal(issueLine(issue({ assignees: [{ login: "a" }, { login: "b" }, { login: "c" }] }), "opened", NOW), "@a @b · 2h");
  assert.equal(issueLine(issue(), "mentioned", NOW), "@bob · 2h");
});

test("buildIssueBoard: groups in order, newest first, new ones marked and counted", () => {
  const items = [
    { repo: "R", slug: "o/r", issue: issue({ number: 1 }) },
    { repo: "R", slug: "o/r", issue: issue({ number: 2, ...mine, updatedAt: "2026-12-14T09:00:00Z" }) },
    { repo: "R", slug: "o/r", issue: issue({ number: 3, ...mine, updatedAt: "2026-12-14T11:00:00Z" }) },
  ];
  const b = buildIssueBoard(items, "me", true, new Set(["o/r#1"]), NOW);
  assert.deepEqual(b.groups.map((g) => [g.key, g.rows.map((r) => r.number)]), [["assigned", [3, 2]], ["mentioned", [1]]]);
  assert.equal(b.groups[1].rows[0].fresh, true);
  assert.equal(b.belt.fresh, 1);
  assert.equal(summary(b), "3 open · 2 yours");
  assert.equal(summary(buildIssueBoard([], "me")), "no open issues");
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
