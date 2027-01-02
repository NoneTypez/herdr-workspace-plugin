// Repos the Git and PRs tabs remember (owner, 2026-12-17): every repo `openRoots` once found open in a space stays in
// the repo menu after its terminal closes and after Herdr restarts; so do repos the owner pushed to on GitHub in the
// last 30 days that have a local copy (owner's choice: origin of known folders, their neighbors and ~/*/*; no local
// copy → not shown). «Remove» hides one until it is opened in a space again. Kept in ~/.cache/herdr-workspace/known-repos.json,
// outside the repo: folder paths, times and flags only — no slugs, no gh output.
// Pure functions here; the tabs pass Herdr's readTextFile/writeTextFile in as `io`.

import { addOpenRepos } from "./open-repos.js";

export const STORE_FILE = ".cache/herdr-workspace/known-repos.json";
// folders unticked for All repos in the PRs / Issues menu (a new repo comes ticked); side-tabs counts new issues in the rest
export const OFF_FILE = ".cache/herdr-workspace/prs-unchecked.json";
export const GITHUB_DAYS = 30;
export const GITHUB_EVERY_MS = 30 * 60000;

const isObj = (x) => x !== null && typeof x === "object" && !Array.isArray(x);

// The file's text (or null) → { known: { path: { since } }, removed: { path: { open } }, github: { at, paths } }.
// Anything else is dropped.
export function parseStore(text) {
  let raw;
  try {
    raw = JSON.parse(text ?? "");
  } catch {
    raw = null;
  }
  const out = { known: {}, removed: {}, github: { at: 0, paths: [] } };
  if (!isObj(raw)) return out;
  if (isObj(raw.known)) {
    for (const [path, v] of Object.entries(raw.known)) {
      if (path.startsWith("/") && isObj(v)) out.known[path] = { since: Number(v.since) || 0 };
    }
  }
  if (isObj(raw.removed)) {
    for (const [path, v] of Object.entries(raw.removed)) {
      if (path.startsWith("/") && isObj(v)) out.removed[path] = { open: v.open === true };
    }
  }
  if (isObj(raw.github)) {
    out.github = {
      at: Number(raw.github.at) || 0,
      paths: Array.isArray(raw.github.paths) ? raw.github.paths.filter((p) => typeof p === "string" && p.startsWith("/")) : [],
    };
  }
  return out;
}

const copy = (s) => ({ known: { ...s.known }, removed: { ...s.removed }, github: { at: s.github.at, paths: [...s.github.paths] } });

// roots: repo folders open in spaces now (openRoots). New ones become known. A removed repo comes back when it is
// opened again: seen open after a check where it was closed (`open: false`). Removed while open (`open: true`), it
// stays hidden until that terminal is gone.
export function rememberOpen(store, roots, now) {
  const s = copy(store);
  const here = new Set(roots);
  for (const [path, r] of Object.entries(s.removed)) {
    if (here.has(path) && !r.open) delete s.removed[path];
    else if (!here.has(path) && r.open) s.removed[path] = { open: false };
  }
  for (const path of roots) {
    if (s.removed[path]) continue;
    if (!s.known[path]) s.known[path] = { since: now };
  }
  return s;
}

// «Remove» in the menu. roots: the folders open now, so a repo removed while its terminal is open does not come back
// at the next check. Config repos are never offered this; menuRepos shows them regardless.
export function removeRepo(store, path, roots) {
  const s = copy(store);
  delete s.known[path];
  s.removed[path] = { open: roots.includes(path) };
  return s;
}

const base = (p) => p.split("/").pop();

// The menu: the config's projects, then every known or GitHub repo not in the config, by name (a stable order: a row
// does not move under the pointer when another repo appears). Those carry `open: true` (addOpenRepos): removable.
export function menuRepos(cfgRepos, store) {
  const paths = [...new Set([...Object.keys(store.known), ...store.github.paths])]
    .filter((p) => !store.removed[p])
    .sort((a, b) => base(a).localeCompare(base(b), undefined, { sensitivity: "base" }) || a.localeCompare(b));
  return addOpenRepos(cfgRepos, paths);
}

const text = (s) => `${JSON.stringify(s, null, 2)}\n`;

// Read, change, write back only if something changed. io.write(text, expected) rejects when the file is no longer
// what was read (the other tab wrote it): read again and redo the change, a few times. Returns the new store.
export async function updateStore(io, change, tries = 3) {
  let last;
  for (let i = 0; i < tries; i++) {
    const was = await io.read();
    const before = parseStore(was);
    const after = change(before);
    if (was !== null && text(before) === text(after)) return after;
    try {
      await io.write(text(after), was);
      return after;
    } catch (e) {
      last = e;
    }
  }
  throw last;
}

// ---------------------------------------------------------------- GitHub

// The owner's own events (push, PR, a new branch or repo), up to 300 (GitHub keeps 90 days): one "slug<TAB>time" line
// each. Only these two fields leave gh.
const EVENTS_JQ = '.[] | select(.type == "PushEvent" or .type == "PullRequestEvent" or .type == "CreateEvent") | [.repo.name, .created_at] | @tsv';
export const githubArgs = (login) => ["api", `users/${login}/events?per_page=100`, "--paginate", "-q", EVENTS_JQ];

// gh's lines → the slugs (lower case) with an event in the last `days`, newest first, once each.
export function recentSlugs(tsv, now, days = GITHUB_DAYS) {
  const since = now - days * 86400000;
  const seen = [];
  const rows = String(tsv ?? "").split("\n").map((l) => l.split("\t"))
    .filter(([slug, at]) => slug?.includes("/") && Date.parse(at) >= since)
    .sort((a, b) => Date.parse(b[1]) - Date.parse(a[1]));
  for (const [slug] of rows) if (!seen.includes(slug.toLowerCase())) seen.push(slug.toLowerCase());
  return seen;
}

// Folders to look one level into for clones: the parents of known repos. Not home itself (dotfiles, other people's
// clones) nor anything above it.
export function neighborDirs(paths, home) {
  const out = [];
  for (const p of paths) {
    const dir = p.slice(0, p.lastIndexOf("/"));
    if (dir.length > home.length && dir.startsWith(`${home}/`) && !out.includes(dir)) out.push(dir);
  }
  return out.sort();
}

// One more look for clones, after the neighbors: every ~/<folder>/<repo> (owner, 2026-12-17: ~/projects/byte-claude
// held no known repo yet). Skips ~/Library and hidden folders; only clones whose origin is a recent push get through
// matchLocal, so other people's clones (~/Downloads/…) never reach the menu.
export const homeScanArgs = (home) =>
  [home, "-mindepth", "3", "-maxdepth", "3", "-name", ".git", "-not", "-path", `${home}/Library/*`, "-not", "-path", `${home}/.*`];

// slugs (recentSlugs) → local folders. cands: [{ path, slug }] — known folders first, then neighbors, as scanned;
// slug from origin, null if none. A folder already known wins over another clone of the same repo. Slugs with no
// folder are skipped (owner: no local copy → not shown).
export function matchLocal(slugs, cands, known) {
  const out = [];
  for (const slug of slugs) {
    const same = cands.filter((c) => c.slug?.toLowerCase() === slug);
    const hit = same.find((c) => known.has(c.path)) ?? same[0];
    if (hit && !out.includes(hit.path)) out.push(hit.path);
  }
  return out;
}

// GitHub's list replaces the last one (a repo out of the window leaves, unless it was opened in a space: known).
export function setGithub(store, paths, now) {
  const s = copy(store);
  s.github = { at: now, paths: [...paths] };
  return s;
}

export const githubDue = (store, now) => now - store.github.at >= GITHUB_EVERY_MS;
