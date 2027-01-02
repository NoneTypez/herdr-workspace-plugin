import { test } from "node:test";
import assert from "node:assert/strict";
import { BELT, GROUPS, boardArgs, buildBoard, groupOf, iconOf, onlyOf, prLine, stackName, summary } from "../lib/pr-board.js";

const ok = [{ status: "COMPLETED", conclusion: "SUCCESS" }];
const run = [{ status: "COMPLETED", conclusion: "SUCCESS" }, { status: "IN_PROGRESS", conclusion: null }];
const bad = [{ status: "COMPLETED", conclusion: "FAILURE" }];
const pr = (o) => ({ number: 1, title: "t", url: "u", isDraft: false, reviewDecision: "REVIEW_REQUIRED", mergeable: "MERGEABLE",
  statusCheckRollup: ok, author: { login: "me" }, reviewRequests: [], updatedAt: "2026-12-14T10:00:00Z", ...o });

test("groupOf: whose move each PR is", () => {
  assert.equal(groupOf(pr({ author: { login: "ann" }, reviewRequests: [{ login: "me" }] }), "me"), "rev_me");
  assert.equal(groupOf(pr({ author: { login: "ann" } }), "me"), "others");
  assert.equal(groupOf(pr({ author: { login: "ann" }, isDraft: true, reviewRequests: [{ login: "me" }] }), "me"), "others");
  assert.equal(groupOf(pr({ isDraft: true }), "me"), "draft");
  assert.equal(groupOf(pr({ statusCheckRollup: bad }), "me"), "failing");
  assert.equal(groupOf(pr({ mergeable: "CONFLICTING" }), "me"), "failing");
  assert.equal(groupOf(pr({ reviewDecision: "CHANGES_REQUESTED" }), "me"), "changes");
  assert.equal(groupOf(pr({ statusCheckRollup: run }), "me"), "checks");
  assert.equal(groupOf(pr({ reviewDecision: "APPROVED" }), "me"), "ready");
  // no review required in the repo (reviewDecision ""): requests and the latest reviews decide
  const free = (o) => pr({ reviewDecision: "", ...o });
  assert.equal(groupOf(free({ reviewRequests: [{ login: "bob" }] }), "me"), "in_review");
  assert.equal(groupOf(free({}), "me"), "in_review");
  assert.equal(groupOf(free({ reviews: [{ author: { login: "bob" }, state: "COMMENTED" }] }), "me"), "in_review");
  assert.equal(groupOf(free({ reviews: [{ author: { login: "bob" }, state: "APPROVED" }] }), "me"), "ready");
  assert.equal(groupOf(free({ reviews: [{ author: { login: "bob" }, state: "CHANGES_REQUESTED" }] }), "me"), "changes");
  // changes asked, then the reviewer asked again: waiting for them
  assert.equal(groupOf(free({ reviewRequests: [{ login: "bob" }], reviews: [{ author: { login: "bob" }, state: "CHANGES_REQUESTED" }] }), "me"), "in_review");
  // GitHub keeps CHANGES_REQUESTED after a fix: asked again, or the reviewer only commented since → waiting
  const fixed = (o) => pr({ reviewDecision: "CHANGES_REQUESTED", ...o });
  assert.equal(groupOf(fixed({ reviewRequests: [{ login: "bob" }] }), "me"), "in_review");
  assert.equal(groupOf(fixed({ reviews: [{ author: { login: "bob" }, state: "COMMENTED" }] }), "me"), "changes"); // GitHub's decision stands
  assert.equal(groupOf(fixed({ reviews: [{ author: { login: "bob" }, state: "CHANGES_REQUESTED" }] }), "me"), "changes");
  // required reviews: one approval GitHub does not count as enough is still waiting
  assert.equal(groupOf(pr({ reviews: [{ author: { login: "bob" }, state: "APPROVED" }] }), "me"), "in_review");
  // #1477: changes asked, then a comment-only review: changes still asked, as on GitHub
  const r = (state) => ({ author: { login: "bob" }, state });
  assert.equal(groupOf(fixed({ reviews: [r("CHANGES_REQUESTED"), r("COMMENTED")] }), "me"), "changes");
  assert.equal(groupOf(free({ reviews: [r("CHANGES_REQUESTED"), r("COMMENTED")] }), "me"), "changes");
  assert.equal(groupOf(free({ reviews: [r("CHANGES_REQUESTED"), r("APPROVED")] }), "me"), "ready");
  assert.equal(groupOf(free({ reviews: [r("CHANGES_REQUESTED"), r("DISMISSED")] }), "me"), "in_review");
  assert.equal(groupOf(pr({}), "me"), "in_review");
});

test("prLine: the right-hand words of a card", () => {
  const now = Date.parse("2026-12-14T12:00:00Z");
  assert.equal(prLine(pr({ author: { login: "ann" } }), "rev_me", now), "@ann · 2h");
  assert.equal(prLine(pr({ statusCheckRollup: run }), "checks", now), "1 of 2 checks");
  assert.equal(prLine(pr({ mergeable: "CONFLICTING" }), "failing", now), "conflict");
  assert.equal(prLine(pr({ statusCheckRollup: bad }), "failing", now), "1 check failed");
  assert.equal(prLine(pr({ reviewDecision: "APPROVED" }), "ready", now), "approved · checks ✓");
  assert.equal(prLine(pr({ reviewDecision: "APPROVED", statusCheckRollup: [] }), "ready", now), "approved");
  assert.equal(prLine(pr({}), "in_review", now), "no reviewer asked · 2h");
  assert.equal(prLine(pr({ reviewRequests: [{ login: "bob" }] }), "in_review", now), "@bob · 2h");
});

test("buildBoard: groups in order, empty ones left out, belt counts", () => {
  const prs = [
    { repo: "T", pr: pr({ number: 5, author: { login: "ann" }, reviewRequests: [{ login: "me" }] }) },
    { repo: "A", pr: pr({ number: 6, reviewDecision: "APPROVED" }) },
    { repo: "A", pr: pr({ number: 7, statusCheckRollup: run }) },
  ];
  const b = buildBoard(prs, "me", Date.parse("2026-12-14T12:00:00Z"));
  assert.deepEqual(b.groups.map((g) => [g.key, g.rows.map((r) => r.number)]), [["ready", [6]], ["rev_me", [5]], ["checks", [7]]]);
  assert.deepEqual(b.belt, { you: 1, ready: 1, review: 0, checks: 1 });
  assert.equal(b.groups[1].rows[0].repo, "T");
  assert.equal(summary(b), "3 open · 1 needs you");
  assert.equal(summary(buildBoard([], "me")), "no open PRs");
});

test("boardArgs: open PRs of one repo with who asked whom", () => {
  const a = boardArgs("NoneTypez/aio");
  assert.deepEqual(a.slice(0, 5), ["pr", "list", "-R", "NoneTypez/aio", "--state"]);
  assert.ok(a.join(" ").includes("reviewRequests") && a.join(" ").includes("author"));
  assert.ok(!a.includes("--search"));
  assert.deepEqual(boardArgs("NoneTypez/aio", true).slice(-2), ["--search", "involves:@me OR review-requested:@me"]);
});

test("iconOf: the Octicon of each group; a conflict shows alert, failed checks x-circle", () => {
  assert.equal(iconOf(pr({}), "changes"), "file-diff");
  assert.equal(iconOf(pr({}), "rev_me"), "eye");
  assert.equal(iconOf(pr({}), "ready"), "git-merge");
  assert.equal(iconOf(pr({ mergeable: "CONFLICTING" }), "failing"), "alert");
  assert.equal(iconOf(pr({ statusCheckRollup: bad }), "failing"), "x-circle");
  for (const g of ["in_review", "checks", "draft", "others"]) assert.ok(iconOf(pr({}), g));
});

test("stacks: a PR based on another open PR's branch joins its stack, bottom first; the belt still counts it", () => {
  const on = (number, head, base, o = {}) => pr({ number, headRefName: head, baseRefName: base, ...o });
  const items = [
    { repo: "A", pr: on(14, "feat/auth-ui", "feat/auth-api", { statusCheckRollup: run }) },
    { repo: "A", pr: on(12, "feat/auth-db", "main", { reviewDecision: "APPROVED" }) },
    { repo: "A", pr: on(13, "feat/auth-api", "feat/auth-db") },
    { repo: "A", pr: on(20, "fix/typo", "main") },
    { repo: "B", pr: on(3, "feat/auth-db", "main") }, // same branch name in another repo: not part of A's stack
  ];
  const b = buildBoard(items, "me");
  assert.equal(b.stacks.length, 1);
  const [st] = b.stacks;
  assert.deepEqual([st.id, st.name, st.base, st.repo], ["A#12", "feat/auth", "main", "A"]);
  assert.deepEqual(st.rows.map((r) => [r.number, r.group]), [[12, "ready"], [13, "in_review"], [14, "checks"]]);
  assert.deepEqual(b.groups.map((g) => [g.key, g.rows.map((r) => `${r.repo}${r.number}`)]), [["in_review", ["A20", "B3"]]]);
  assert.deepEqual(b.belt, { you: 0, ready: 1, review: 3, checks: 1 });
  assert.equal(b.open, 5);
});

test("stacks: two PRs on one base branch both follow it; no stack without a PR on top", () => {
  const on = (number, head, base) => ({ repo: "A", pr: pr({ number, headRefName: head, baseRefName: base }) });
  const b = buildBoard([on(1, "base", "main"), on(3, "b", "base"), on(2, "a", "base"), on(9, "solo", "main")], "me");
  assert.deepEqual(b.stacks.map((st) => st.rows.map((r) => r.number)), [[1, 2, 3]]);
  assert.deepEqual(buildBoard([on(9, "solo", "main")], "me").stacks, []);
});

test("stackName: the branches' common start, cut back to a whole word", () => {
  assert.equal(stackName(["feat/auth-db", "feat/auth-api"]), "feat/auth");
  assert.equal(stackName(["chore/874-drop-legacy", "chore/874-move-panel"]), "chore/874");
  assert.equal(stackName(["wave-6", "wave-7", "wave-8"]), "wave");
  assert.equal(stackName(["feat/a", "feat/b"]), "feat/a"); // only the type in common
  assert.equal(stackName(["x", "y"]), "x");
  assert.equal(stackName(["base", "base-ui"]), "base");
});

test("stacks: only a stack with a PR of yours; others' stacks stay in their groups", () => {
  const on = (number, head, base, login) => ({ repo: "A", pr: pr({ number, headRefName: head, baseRefName: base, author: { login } }) });
  const b = buildBoard([on(1, "x-1", "main", "ann"), on(2, "x-2", "x-1", "ann"), on(5, "y-1", "main", "ann"), on(6, "y-2", "y-1", "me")], "me");
  assert.deepEqual(b.stacks.map((st) => st.rows.map((r) => r.number)), [[5, 6]]);
  assert.deepEqual(b.groups.map((g) => [g.key, g.rows.map((r) => r.number)]), [["others", [1, 2]]]);
});

test("stacks: a fork's branch named like one here is not a base", () => {
  const on = (number, head, base, fork = false) => ({ repo: "A", pr: pr({ number, headRefName: head, baseRefName: base, isCrossRepository: fork }) });
  const b = buildBoard([on(10, "x-1", "main"), on(11, "x-2", "x-1"), on(7, "main", "main", true)], "me");
  assert.deepEqual(b.stacks.map((st) => st.rows.map((r) => r.number)), [[10, 11]]);
});

test("GROUPS: green, then red, then review asked of you, before the Stacks block; the rest after it", () => {
  assert.deepEqual(GROUPS.filter((g) => g.top).map((g) => g.key), ["ready", "changes", "failing", "rev_me"]);
  assert.ok(GROUPS.slice(0, 4).every((g) => g.top) && GROUPS.slice(4).every((g) => !g.top));
});

test("groupOf: ready without an approval when no review is required or asked and GitHub merges it cleanly", () => {
  const clean = { mergeStateStatus: "CLEAN", reviewDecision: "" }; // gh gives "" when nothing is required
  assert.equal(groupOf(pr(clean), "me"), "ready");
  assert.equal(prLine(pr(clean), "ready"), "no review asked · checks ✓");
  assert.equal(groupOf(pr({ ...clean, reviewRequests: [{ login: "bob" }] }), "me"), "in_review");
  assert.equal(groupOf(pr({ ...clean, reviews: [{ author: { login: "bob" }, state: "COMMENTED" }] }), "me"), "in_review");
  assert.equal(groupOf(pr({ ...clean, reviews: [{ author: { login: "me" }, state: "COMMENTED" }] }), "me"), "ready");
  assert.equal(groupOf(pr({ ...clean, reviews: [{ author: { login: "bob" }, state: "DISMISSED" }] }), "me"), "ready");
  assert.equal(groupOf(pr({ ...clean, reviewDecision: "REVIEW_REQUIRED" }), "me"), "in_review");
  assert.equal(groupOf(pr({ ...clean, mergeStateStatus: "BLOCKED" }), "me"), "in_review");
  assert.equal(groupOf(pr({ ...clean, mergeStateStatus: "UNKNOWN" }), "me"), "in_review");
});

test("onlyOf: each belt column shows the PRs it counts (stacked ones inside their stack); Stacks shows every stack", () => {
  const on = (number, head, base, o = {}) => pr({ number, headRefName: head, baseRefName: base, ...o });
  const b = buildBoard([
    { repo: "A", pr: on(12, "feat/db", "main", { reviewDecision: "APPROVED" }) },
    { repo: "A", pr: on(13, "feat/api", "feat/db", { statusCheckRollup: run }) },
    { repo: "A", pr: on(20, "fix/typo", "main", { statusCheckRollup: bad }) },
    { repo: "A", pr: on(5, "x", "main", { author: { login: "ann" }, reviewRequests: [{ login: "me" }] }) },
    { repo: "A", pr: on(6, "y", "main", { reviewDecision: "CHANGES_REQUESTED" }) },
  ], "me");
  const shown = (keys) => {
    const v = onlyOf(b, { keys });
    return v.groups.flatMap((g) => g.rows).length + v.stacks.flatMap((st) => st.rows).filter((r) => keys.includes(r.group)).length;
  };
  for (const [col, keys] of Object.entries(BELT)) assert.equal(shown(keys), b.belt[col], col);
  assert.equal(onlyOf(b, { keys: ["stacks"] }).stacks.length, 1);
  assert.deepEqual(onlyOf(b, { keys: ["stacks"] }).groups, []);
  assert.equal(onlyOf(b, null).groups, b.groups);
});
