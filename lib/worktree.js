// «Агент в новом worktree» (⌘⇧T). AIO's rule: ../aio-wt/task-<id>-<slug> from origin/main on branch
// aio/task-<id>-<slug>. Other projects use Herdr's own worktree dialog (rule "herdr").

export function slugify(text) {
  return String(text ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/, "");
}

// The next free task number after every task-NNN in branch names and folder names, three digits.
export function nextTaskId(names) {
  let max = 0;
  for (const n of names) for (const m of String(n).matchAll(/task-(\d+)/g)) max = Math.max(max, Number(m[1]));
  return String(max + 1).padStart(3, "0");
}

// → {branch, path, name, commands: git argument lists to run in the repo} | {error}
export function aioPlan({ repo, root, base = "origin/main", id, slug }) {
  const num = String(id ?? "").trim();
  if (!/^\d{1,4}$/.test(num)) return { error: "номер — цифры, например 050" };
  const s = slugify(slug);
  if (!s) return { error: "нужен slug: латиница, цифры, дефисы" };
  const name = `task-${num.padStart(3, "0")}-${s}`;
  const branch = `aio/${name}`;
  const path = `${root}/${name}`;
  const [remote, ...rest] = base.split("/");
  return {
    name,
    branch,
    path,
    commands: [
      ["fetch", remote, rest.join("/")],
      ["worktree", "add", "-b", branch, path, base],
    ],
  };
}
