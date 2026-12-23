// The Git tab's repo menu: the repos of workspace.json's projects, then every other repo open in a space now
// (a terminal's folder is inside it), so a project nobody wrote into the config still shows (owner, 2026-12-14).

const trim = (p) => (p.length > 1 ? p.replace(/\/+$/, "") : p);

// `git rev-parse --path-format=absolute --git-common-dir` → the repo's folder. A worktree's common dir is its main
// repo's, so worktrees fold into their repo. A bare repo (no …/.git) has no work tree: null.
export function repoRoot(commonDir) {
  const dir = trim(String(commonDir ?? "").trim());
  if (!dir.endsWith("/.git")) return null;
  return dir.slice(0, -"/.git".length) || null;
}

// cfgRepos: [{ project, name, path }]; roots: repo folders open now. Each new root once, in the order given.
export function addOpenRepos(cfgRepos, roots) {
  const seen = new Set(cfgRepos.map((r) => trim(r.path)));
  const out = [...cfgRepos];
  for (const raw of roots) {
    const path = trim(raw);
    if (!path || seen.has(path)) continue;
    seen.add(path);
    const name = path.split("/").pop();
    out.push({ project: { key: `open:${path}`, name }, name, path, open: true });
  }
  return out;
}

// The config's repos: each project's `repos` (sub-folders) or its folder itself.
export function configRepos(cfg) {
  return Object.values(cfg.projects).flatMap((p) =>
    (p.repos ?? ["."]).map((r) => ({ project: p, name: r === "." ? p.folder.split("/").pop() : r, path: r === "." ? p.folder : `${p.folder}/${r}` })),
  );
}

// Repo folders with a terminal open in them now, by name. `exec` is herdr's; a folder on another machine fails
// git here and is skipped.
export async function openRoots(panes, exec) {
  const cwds = [...new Set(panes.map((p) => p.cwd).filter(Boolean))];
  const roots = [];
  for (const cwd of cwds) {
    const r = await exec("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd, timeout: 5000 }).catch(() => null);
    const root = r?.code === 0 ? repoRoot(r.stdout) : null;
    if (root && !roots.includes(root)) roots.push(root);
  }
  return roots.sort((a, b) => a.split("/").pop().localeCompare(b.split("/").pop()));
}

// Where `repo` is in a rebuilt list, by its folder: the menu rebuilds the open repos as new objects each time it
// opens, so looking the old object up found nothing and the page fell back to the first repo (Acme).
export function indexOfRepo(repos, repo) {
  return repo ? repos.findIndex((r) => r.path === repo.path) : -1;
}
