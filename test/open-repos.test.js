import { test } from "node:test";
import assert from "node:assert/strict";
import { addOpenRepos, indexOfRepo, repoRoot } from "../lib/open-repos.js";

const acme = { key: "acme", name: "Acme" };
const cfgRepos = [
  { project: acme, name: "acme-web", path: "/u/TS/acme/acme-web" },
  { project: { key: "aio", name: "AIO" }, name: "aio", path: "/u/TS/aio" },
];

test("repoRoot: the repo of a git common dir; a worktree points at its main repo", () => {
  assert.equal(repoRoot("/u/TS/nibbly/.git\n"), "/u/TS/nibbly");
  assert.equal(repoRoot("/u/TS/aio/.git"), "/u/TS/aio");
  assert.equal(repoRoot("/srv/bare.git"), null); // a bare repo has no work tree to show
  assert.equal(repoRoot(null), null);
  assert.equal(repoRoot(""), null);
});

test("addOpenRepos: repos open in spaces but not in the config come after it, once each", () => {
  const out = addOpenRepos(cfgRepos, ["/u/TS/nibbly", "/u/TS/aio", "/u/TS/wishly", "/u/TS/nibbly", "/u/TS/acme/acme-web/"]);
  assert.deepEqual(out.map((r) => r.name), ["acme-web", "aio", "nibbly", "wishly"]);
  const nibbly = out[2];
  assert.equal(nibbly.path, "/u/TS/nibbly");
  assert.equal(nibbly.open, true);
  assert.equal(nibbly.project.name, "nibbly");
  assert.equal(nibbly.project.key, "open:/u/TS/nibbly");
});

test("addOpenRepos: nothing open, the config as it is", () => {
  assert.deepEqual(addOpenRepos(cfgRepos, []), cfgRepos);
});

test("indexOfRepo: a repo found again after the list is rebuilt", () => {
  const before = addOpenRepos(cfgRepos, ["/u/TS/nibbly"]);
  const after = addOpenRepos(cfgRepos, ["/u/TS/nibbly", "/u/TS/wishly"]);
  assert.equal(after.indexOf(before[2]), -1); // a new object: the old lookup lost it
  assert.equal(indexOfRepo(after, before[2]), 2);
  assert.equal(indexOfRepo(after, null), -1);
});
