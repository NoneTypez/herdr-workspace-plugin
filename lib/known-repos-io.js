// Herdr's side of lib/known-repos.js (kept apart so the tests load known-repos.js without Herdr): the file, and the
// GitHub refresh. `herdr-app check` runs the mod for real: it reads the file but never writes it or calls gh.

import { checking, exec, home, readTextFile, writeTextFile } from "herdr";
import { githubRepo } from "./avatars.js";
import { openRoots } from "./open-repos.js";
import {
  githubArgs, githubDue, homeScanArgs, matchLocal, neighborDirs, parseStore, recentSlugs, setGithub, STORE_FILE, updateStore,
} from "./known-repos.js";

export function storeIo() {
  const path = `${home()}/${STORE_FILE}`;
  return {
    read: () => readTextFile(path),
    write: (text, expected) => (checking() ? Promise.resolve(null) : writeTextFile(path, text, expected)),
  };
}

async function gh(args) {
  for (const bin of ["gh", "/opt/homebrew/bin/gh", "/usr/local/bin/gh"]) {
    try {
      const r = await exec(bin, args, { timeout: 30000 });
      return r.code === 0 ? r.stdout : null;
    } catch {}
  }
  return null;
}

// Local folders of the repos the owner pushed to lately: known folders (config + remembered), one level into their
// parents and every ~/<folder>/<repo>, each folded to its main repo (worktrees), matched by origin. null when gh fails.
async function githubPaths(store, cfgPaths) {
  const login = ((await gh(["api", "user", "-q", ".login"])) ?? "").trim();
  if (!login) return null;
  const tsv = await gh(githubArgs(login));
  if (tsv === null) return null;
  const slugs = recentSlugs(tsv, Date.now());
  const knownPaths = [...new Set([...cfgPaths, ...Object.keys(store.known)])];
  const dirs = [...knownPaths];
  const finds = [
    ...neighborDirs(knownPaths, home()).map((parent) => [parent, "-mindepth", "2", "-maxdepth", "2", "-name", ".git"]),
    homeScanArgs(home()),
  ];
  for (const args of finds) {
    const r = await exec("find", args, { timeout: 10000 }).catch(() => null);
    // find exits 1 on an unreadable folder but still prints what it found
    for (const line of (r?.stdout ?? "").split("\n")) if (line.endsWith("/.git")) dirs.push(line.slice(0, -5));
  }
  const cands = [];
  for (const path of await openRoots(dirs.map((cwd) => ({ cwd })), exec)) {
    const url = await exec("git", ["remote", "get-url", "origin"], { cwd: path, timeout: 5000 }).catch(() => null);
    cands.push({ path, slug: url?.code === 0 ? githubRepo(url.stdout) : null });
  }
  return matchLocal(slugs, cands, new Set(knownPaths));
}

// Once GITHUB_EVERY_MS has passed since the last refresh (by either tab: the time is in the file), ask GitHub again.
// Returns the store, or null when gh failed (the next timer tries again).
export async function refreshGithub(cfgPaths) {
  if (checking()) return null;
  const io = storeIo();
  const now = Date.now();
  const s = parseStore(await io.read().catch(() => null));
  if (!githubDue(s, now)) return s;
  const paths = await githubPaths(s, cfgPaths);
  if (paths === null) return null;
  return updateStore(io, (cur) => setGithub(cur, paths, now));
}
