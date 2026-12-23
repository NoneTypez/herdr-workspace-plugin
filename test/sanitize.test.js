import { test } from "node:test";
import assert from "node:assert/strict";
import { ageText, freshness } from "../lib/freshness.js";
import { parsePorcelain, sanitize } from "../lib/worktrees.js";

const DAY = 86400;

test("handoff freshness: age and commits to main after it; 10+ warns", () => {
  assert.deepEqual(freshness({ mtimeSec: 0, commitsAfter: 12, nowSec: 3 * DAY }), { text: "handoff 3 d · main +12", warn: true });
  assert.deepEqual(freshness({ mtimeSec: 0, commitsAfter: 2, nowSec: 5 * 3600 }), { text: "handoff 5 h · main +2", warn: false });
  assert.equal(freshness({ mtimeSec: NaN, commitsAfter: 1, nowSec: 0 }), null);
  assert.equal(freshness({ mtimeSec: 0, commitsAfter: null, nowSec: DAY }).text, "handoff 1 d");
  assert.equal(ageText(35 * DAY), "5 w");
});

test("worktree list: linked ones only, branch or detached", () => {
  const text = [
    "worktree /r/aio", "HEAD aaa", "branch refs/heads/main", "",
    "worktree /r/aio-wt/epic4-app", "HEAD bbb", "detached", "",
    "worktree /r/aio-wt/task-049", "HEAD ccc", "branch refs/heads/aio/task-049", "",
  ].join("\n");
  assert.deepEqual(parsePorcelain(text).map((w) => [w.path, w.branch, w.detached]), [
    ["/r/aio-wt/epic4-app", null, true],
    ["/r/aio-wt/task-049", "aio/task-049", false],
  ]);
});

test("sanitizer: old, dirty, merged or gone are listed; fresh and clean are not", () => {
  assert.equal(sanitize({ path: "/x/a", ageSec: DAY, dirty: 0, merged: false, gone: false }), null);
  assert.deepEqual(sanitize({ path: "/x/acme-web-wt-rc", ageSec: 35 * DAY, dirty: 38, merged: true }), {
    name: "acme-web-wt-rc", path: "/x/acme-web-wt-rc", text: "5 w · 38 files · merged", warn: true,
  });
  assert.equal(sanitize({ path: "/x/b", ageSec: 0, dirty: 2, gone: true }).text, "2 files · branch gone on GitHub");
});
