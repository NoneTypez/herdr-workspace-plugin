// Which project a working folder belongs to: the project folder (or one of its extra
// `folders`, e.g. AIO's worktrees in ~/TypeScript/aio-wt) is a prefix of it. Longest prefix wins.

export function projectOf(cwd, cfg) {
  if (!cwd) return null;
  let best = null;
  let bestLen = -1;
  for (const p of Object.values(cfg.projects)) {
    for (const dir of [p.folder, ...(p.folders ?? [])]) {
      if (!dir) continue;
      const hit = cwd === dir || cwd.startsWith(dir.endsWith("/") ? dir : `${dir}/`);
      if (hit && dir.length > bestLen) {
        best = p.key;
        bestLen = dir.length;
      }
    }
  }
  return best;
}
