// Plugin config: config/workspace.json, optionally overridden by config/workspace.local.json
// (top-level keys replace whole). Pure: no herdr imports, so `node --test` can load it.

export const CONFIG_PATH = "herdr-workspace-plugin/config/workspace.json";
export const LOCAL_CONFIG_PATH = "herdr-workspace-plugin/config/workspace.local.json";

function parse(text, name) {
  try {
    return JSON.parse(text);
  } catch (e) {
    throw new Error(`${name}: не JSON (${e.message})`);
  }
}

function expand(path, home) {
  if (typeof path !== "string" || path === "") return path;
  if (path === "~") return home;
  return path.startsWith("~/") ? `${home}/${path.slice(2)}` : path;
}

function checkArgv(value, where) {
  if (value === null || value === undefined) return;
  if (!Array.isArray(value) || value.length === 0 || !value.every((s) => typeof s === "string")) {
    throw new Error(`${where}: argv должен быть непустым списком строк или null`);
  }
}

export function loadConfig(text, localText, home) {
  const base = parse(text, "workspace.json");
  const local = localText ? parse(localText, "workspace.local.json") : {};
  const cfg = { ...base, ...local };

  checkArgv(cfg.defaultArgv, "defaultArgv");
  if (!cfg.projects || typeof cfg.projects !== "object") throw new Error("workspace.json: нет projects");
  const projects = {};
  for (const [key, p] of Object.entries(cfg.projects)) {
    if (!p?.name || !p?.folder) throw new Error(`projects.${key}: нужны name и folder`);
    checkArgv(p.argv, `projects.${key}`);
    projects[key] = {
      ...p,
      key,
      folder: expand(p.folder, home),
      vault: expand(p.vault, home),
      folders: (p.folders ?? []).map((f) => expand(f, home)),
      worktree: p.worktree?.root ? { ...p.worktree, root: expand(p.worktree.root, home) } : p.worktree,
    };
  }

  const m = cfg.morning;
  if (!m?.layout || !m?.space || !Array.isArray(m.tabs) || m.tabs.length === 0) {
    throw new Error("workspace.json: morning требует layout, space и хотя бы одну вкладку");
  }
  for (const t of m.tabs) {
    if (!t?.name || !Array.isArray(t.panes) || t.panes.length === 0) {
      throw new Error("morning.tabs: у вкладки нужны name и panes");
    }
    for (const key of t.panes) {
      if (!projects[key]) throw new Error(`morning.tabs «${t.name}»: неизвестный проект ${key}`);
    }
  }

  return { defaultArgv: cfg.defaultArgv ?? null, projects, morning: m };
}

// The command a project's pane starts with; null = the person's plain shell.
export function paneArgv(cfg, key) {
  const p = cfg.projects[key];
  if (p && Object.hasOwn(p, "argv")) return p.argv ?? null;
  return cfg.defaultArgv ?? null;
}
