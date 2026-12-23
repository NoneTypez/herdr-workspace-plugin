import { test } from "node:test";
import assert from "node:assert/strict";
import {
  githubArgs, githubDue, homeScanArgs, matchLocal, menuRepos, neighborDirs, parseStore, recentSlugs, rememberOpen, removeRepo, setGithub,
  updateStore,
} from "../lib/known-repos.js";
import { indexOfRepo } from "../lib/open-repos.js";

const cfgRepos = [
  { project: { key: "acme", name: "Acme" }, name: "acme-web", path: "/u/TS/acme/acme-web" },
  { project: { key: "aio", name: "AIO" }, name: "aio", path: "/u/TS/aio" },
];
const NOW = 1_700_000_000_000;

test("parseStore: a missing or broken file is an empty store", () => {
  for (const text of [null, "", "{", "[]", "42", '{"known":[1]}']) {
    assert.deepEqual(parseStore(text), { known: {}, removed: {}, github: { at: 0, paths: [] } });
  }
});

test("parseStore: keeps only what it knows", () => {
  const s = parseStore(JSON.stringify({
    known: { "/u/a": { since: 5 }, rel: {} }, removed: { "/u/b": { open: true } }, github: { at: 7, paths: ["/u/c", 3, "x"], token: "t" }, junk: 1,
  }));
  assert.deepEqual(s, { known: { "/u/a": { since: 5 } }, removed: { "/u/b": { open: true } }, github: { at: 7, paths: ["/u/c"] } });
});

test("rememberOpen: a repo seen open once stays known after its terminal closes", () => {
  let s = rememberOpen(parseStore(null), ["/u/projects/byte-claude", "/u/TS/nibbly"], NOW);
  assert.deepEqual(Object.keys(s.known).sort(), ["/u/TS/nibbly", "/u/projects/byte-claude"]);
  s = rememberOpen(s, [], NOW + 1); // every terminal closed
  assert.deepEqual(Object.keys(s.known).sort(), ["/u/TS/nibbly", "/u/projects/byte-claude"]);
  assert.equal(s.known["/u/TS/nibbly"].since, NOW); // first sighting kept
});

test("rememberOpen: nothing new leaves the store equal (no write needed)", () => {
  const s = rememberOpen(parseStore(null), ["/u/TS/nibbly"], NOW);
  assert.deepEqual(rememberOpen(s, ["/u/TS/nibbly"], NOW + 5), s);
});

test("menuRepos: config first, then known repos once each, by name; config repos not repeated", () => {
  const s = rememberOpen(parseStore(null), ["/u/TS/wishly", "/u/TS/aio", "/u/projects/byte-claude", "/u/TS/Nibbly"], NOW);
  const out = menuRepos(cfgRepos, s);
  assert.deepEqual(out.map((r) => r.name), ["acme-web", "aio", "byte-claude", "Nibbly", "wishly"]);
  assert.equal(out[2].open, true); // not from the config: the «Recent repos» group, removable
  assert.equal(out[0].open, undefined);
});

test("removeRepo: gone from the menu and does not come back while it stays closed", () => {
  let s = rememberOpen(parseStore(null), ["/u/TS/nibbly", "/u/TS/wishly"], NOW);
  s = rememberOpen(s, ["/u/TS/wishly"], NOW); // nibbly's terminal closed
  s = removeRepo(s, "/u/TS/nibbly", ["/u/TS/wishly"]);
  assert.deepEqual(menuRepos([], s).map((r) => r.name), ["wishly"]);
  s = rememberOpen(s, ["/u/TS/wishly"], NOW + 1);
  assert.deepEqual(menuRepos([], s).map((r) => r.name), ["wishly"]);
});

test("removeRepo: opening it in a space again brings it back", () => {
  let s = removeRepo(rememberOpen(parseStore(null), ["/u/TS/nibbly"], NOW), "/u/TS/nibbly", []);
  s = rememberOpen(s, ["/u/TS/nibbly"], NOW + 1);
  assert.deepEqual(menuRepos([], s).map((r) => r.name), ["nibbly"]);
  assert.deepEqual(s.removed, {});
});

test("removeRepo: removed while a terminal is open in it — back only after it is closed and opened again", () => {
  let s = rememberOpen(parseStore(null), ["/u/TS/nibbly"], NOW);
  s = removeRepo(s, "/u/TS/nibbly", ["/u/TS/nibbly"]);
  s = rememberOpen(s, ["/u/TS/nibbly"], NOW + 1); // the same terminal, still open
  assert.deepEqual(menuRepos([], s), []);
  s = rememberOpen(s, [], NOW + 2); // closed
  assert.deepEqual(menuRepos([], s), []);
  s = rememberOpen(s, ["/u/TS/nibbly"], NOW + 3); // opened again
  assert.deepEqual(menuRepos([], s).map((r) => r.name), ["nibbly"]);
});

test("removeRepo: a config repo is never hidden", () => {
  const s = removeRepo(parseStore(null), "/u/TS/aio", []);
  assert.deepEqual(menuRepos(cfgRepos, s).map((r) => r.name), ["acme-web", "aio"]);
});

test("indexOfRepo: the chosen repo is found again in a list rebuilt from the store", () => {
  const s = rememberOpen(parseStore(null), ["/u/TS/nibbly"], NOW);
  const before = menuRepos(cfgRepos, s);
  const after = menuRepos(cfgRepos, rememberOpen(s, ["/u/TS/wishly"], NOW));
  assert.equal(indexOfRepo(after, before[2]), 2);
  assert.equal(after[indexOfRepo(after, before[2])].name, "nibbly");
});

// A file that a second copy (the PRs tab) may write between our read and our write.
function fakeFile(text = null) {
  const f = { text, writes: 0, race: null };
  f.io = {
    read: async () => f.text,
    write: async (next, expected) => {
      if (f.race) {
        f.text = f.race;
        f.race = null;
      }
      if (f.text !== expected) throw new Error("stale");
      f.text = next;
      f.writes++;
      return null;
    },
  };
  return f;
}

test("updateStore: creates the file, then writes only when something changed", async () => {
  const f = fakeFile();
  await updateStore(f.io, (s) => rememberOpen(s, ["/u/TS/nibbly"], NOW));
  assert.equal(f.writes, 1);
  assert.deepEqual(Object.keys(JSON.parse(f.text).known), ["/u/TS/nibbly"]);
  await updateStore(f.io, (s) => rememberOpen(s, ["/u/TS/nibbly"], NOW + 1));
  assert.equal(f.writes, 1);
});

test("updateStore: another copy wrote first — read again and keep both changes", async () => {
  const f = fakeFile(JSON.stringify({ known: { "/u/TS/a": { since: 1 } }, removed: {} }));
  f.race = JSON.stringify({ known: { "/u/TS/a": { since: 1 }, "/u/TS/b": { since: 2 } }, removed: {} });
  const s = await updateStore(f.io, (s) => rememberOpen(s, ["/u/TS/c"], NOW));
  assert.deepEqual(Object.keys(s.known).sort(), ["/u/TS/a", "/u/TS/b", "/u/TS/c"]);
  assert.deepEqual(Object.keys(JSON.parse(f.text).known).sort(), ["/u/TS/a", "/u/TS/b", "/u/TS/c"]);
});

test("updateStore: the file holds only paths, times and flags", async () => {
  const f = fakeFile();
  await updateStore(f.io, (s) => removeRepo(rememberOpen(s, ["/u/TS/a", "/u/TS/b"], NOW), "/u/TS/b", []));
  assert.deepEqual(JSON.parse(f.text), {
    known: { "/u/TS/a": { since: NOW } }, removed: { "/u/TS/b": { open: false } }, github: { at: 0, paths: [] },
  });
});

// ---------------------------------------------------------------- GitHub: repos I pushed to lately

const DAY = 86400000;
const iso = (ms) => new Date(ms).toISOString();

test("githubArgs: my own events, paged, only repo and time out of gh", () => {
  const a = githubArgs("NoneTypez");
  assert.equal(a[0], "api");
  assert.equal(a[1], "users/NoneTypez/events?per_page=100");
  assert.ok(a.includes("--paginate"));
  assert.match(a[a.indexOf("-q") + 1], /PushEvent/);
});

test("recentSlugs: pushes, PRs and creations within 30 days, once each, newest first", () => {
  const tsv = [
    `NoneTypez/byte-claude\t${iso(NOW - 1 * DAY)}`,
    `NoneTypez/nibbly\t${iso(NOW - 3 * DAY)}`,
    `NoneTypez/byte-claude\t${iso(NOW - 5 * DAY)}`,
    `acme-dev/acme-engine\t${iso(NOW - 29 * DAY)}`,
    `NoneTypez/old\t${iso(NOW - 31 * DAY)}`,
    "garbage",
    "",
  ].join("\n");
  assert.deepEqual(recentSlugs(tsv, NOW), ["nonetypez/byte-claude", "nonetypez/nibbly", "acme-dev/acme-engine"]);
  assert.deepEqual(recentSlugs(null, NOW), []);
});

test("neighborDirs: the folders that hold known repos, once each, never above home", () => {
  assert.deepEqual(
    neighborDirs(["/u/TS/aio", "/u/TS/nibbly", "/u/projects/byte-claude", "/u/TS/acme/acme-web", "/u/vaults"], "/u"),
    ["/u/TS", "/u/TS/acme", "/u/projects"],
  );
});

test("matchLocal: a slug → its folder by origin; a known folder wins over a neighbor; no folder → skipped", () => {
  const cands = [
    { path: "/u/Documents/GitHub/acme-web", slug: "acme-dev/acme-web" },
    { path: "/u/TS/acme/acme-web", slug: "acme-dev/acme-web" },
    { path: "/u/projects/byte-claude", slug: "NoneTypez/byte-claude" },
    { path: "/u/TS/employeeParser", slug: null },
  ];
  const known = new Set(["/u/TS/acme/acme-web"]);
  assert.deepEqual(
    matchLocal(["acme-dev/acme-web", "nonetypez/byte-claude", "nonetypez/obsyd-releases"], cands, known),
    ["/u/TS/acme/acme-web", "/u/projects/byte-claude"],
  );
  // no known one: the first candidate, in the order the scan found them
  assert.deepEqual(matchLocal(["acme-dev/acme-web"], cands, new Set()), ["/u/Documents/GitHub/acme-web"]);
});

test("setGithub + menuRepos: GitHub repos join «Recent repos» by name; removed ones stay hidden", () => {
  let s = rememberOpen(parseStore(null), ["/u/TS/nibbly"], NOW);
  s = removeRepo(s, "/u/TS/wishly", []);
  s = setGithub(s, ["/u/projects/byte-claude", "/u/TS/wishly", "/u/TS/aio"], NOW);
  assert.deepEqual(menuRepos(cfgRepos, s).map((r) => r.name), ["acme-web", "aio", "byte-claude", "nibbly"]);
  assert.equal(s.github.at, NOW);
});

test("setGithub: a repo out of the GitHub window leaves the menu unless it was opened in a space", () => {
  let s = setGithub(rememberOpen(parseStore(null), ["/u/TS/nibbly"], NOW), ["/u/TS/nibbly", "/u/projects/byte-claude"], NOW);
  s = setGithub(s, [], NOW + DAY);
  assert.deepEqual(menuRepos([], s).map((r) => r.name), ["nibbly"]);
});

test("githubDue: at start and every 30 min, not when the menu opens in between", () => {
  const s = parseStore(null);
  assert.equal(githubDue(s, NOW), true);
  const t = setGithub(s, [], NOW);
  assert.equal(githubDue(t, NOW + 29 * 60000), false);
  assert.equal(githubDue(t, NOW + 30 * 60000), true);
});

test("homeScanArgs: ~/<folder>/<repo> only, not ~/Library nor hidden folders", () => {
  const a = homeScanArgs("/u");
  assert.equal(a[0], "/u");
  assert.deepEqual(a.slice(1, 5), ["-mindepth", "3", "-maxdepth", "3"]);
  assert.ok(a.includes("/u/Library/*") && a.includes("/u/.*"));
});
