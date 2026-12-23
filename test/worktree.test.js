import { test } from "node:test";
import assert from "node:assert/strict";
import { aioPlan, nextTaskId, slugify } from "../lib/worktree.js";
import { loadConfig } from "../lib/config.js";

test("slug: latin, digits and dashes only", () => {
  assert.equal(slugify("UI real evidence!"), "ui-real-evidence");
  assert.equal(slugify("  --Fix  #49 --"), "fix-49");
  assert.equal(slugify("только кириллица"), "");
});

test("next task number after branches and folders", () => {
  assert.equal(nextTaskId(["aio/task-049-task-brief", "origin/aio/task-008-x", "epic4-app", "task-047-ui"]), "050");
  assert.equal(nextTaskId([]), "001");
});

test("AIO plan: folder in aio-wt, branch aio/task-…, from origin/main", () => {
  const p = aioPlan({ repo: "/r/aio", root: "/r/aio-wt", id: "50", slug: "UI evidence" });
  assert.equal(p.name, "task-050-ui-evidence");
  assert.equal(p.branch, "aio/task-050-ui-evidence");
  assert.equal(p.path, "/r/aio-wt/task-050-ui-evidence");
  assert.deepEqual(p.commands, [
    ["fetch", "origin", "main"],
    ["worktree", "add", "-b", "aio/task-050-ui-evidence", "/r/aio-wt/task-050-ui-evidence", "origin/main"],
  ]);
  assert.match(aioPlan({ root: "/x", id: "abc", slug: "a" }).error, /номер/);
  assert.match(aioPlan({ root: "/x", id: "1", slug: "ёж" }).error, /slug/);
});

test("config: worktree rule and root with ~ expanded", () => {
  const cfg = loadConfig(JSON.stringify({
    projects: { aio: { name: "AIO", folder: "~/aio", worktree: { rule: "aio", root: "~/aio-wt" } } },
    morning: { layout: "work", space: "S", tabs: [{ name: "T", panes: ["aio"] }] },
  }), null, "/h");
  assert.deepEqual(cfg.projects.aio.worktree, { rule: "aio", root: "/h/aio-wt" });
});
