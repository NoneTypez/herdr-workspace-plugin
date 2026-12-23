import { test } from "node:test";
import assert from "node:assert/strict";
import { ago, commitUrl, githubRepo, initials, loginOf, loginsByEmail } from "../lib/avatars.js";

test("logins by commit email and name from gh api commits", () => {
  const logins = loginsByEmail([
    { commit: { author: { email: "V@x.io", name: "Jane Doe" } }, author: { login: "NoneTypez" } },
    { commit: { author: { email: "bot@x", name: "bot" } }, author: null },
  ]);
  assert.equal(loginOf(logins, "v@x.io", "?"), "NoneTypez");
  assert.equal(loginOf(logins, "other@x", "Jane Doe"), "NoneTypez");
  assert.equal(loginOf(logins, "bot@x", "bot"), null);
  assert.deepEqual(loginsByEmail("not json"), {});
});

test("initials, repo from remote, commit url, age", () => {
  assert.equal(initials("Jane Doe"), "JD");
  assert.equal(initials("carol-dev"), "CD");
  assert.equal(githubRepo("https://github.com/acme-dev/acme-web.git"), "acme-dev/acme-web");
  assert.equal(githubRepo("git@github.com:NoneTypez/aio.git"), "NoneTypez/aio");
  assert.equal(githubRepo("/local/path"), null);
  assert.equal(commitUrl("a/b", "123"), "https://github.com/a/b/commit/123");
  assert.equal(ago(0, 30 * 3600), "30h");
});
