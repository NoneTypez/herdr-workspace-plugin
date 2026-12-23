// The Git tab's graph: `git log` → rows with lanes (GitKraken-like). Pure; the mod draws it.
//   row = { sha, parents, author, email, time, refs, subject, col, color, width,
//           up:   [{j, color}]  lanes that end in this commit (its children above),
//           down: [{parent, k, color}]  lanes leaving it to its parents (k = lane under the row),
//           stubs: number of merged parents older than the list (no lane: a short tail is drawn),
//           pass: [{i, color}]  lanes going straight through }

export const LOG_FORMAT = "%H%x1f%P%x1f%an%x1f%ae%x1f%ct%x1f%D%x1f%s";

export function parseLog(text) {
  return String(text ?? "")
    .split("\n")
    .filter((l) => l.includes("\x1f"))
    .map((l) => {
      const [sha, parents, author, email, time, refs, ...subject] = l.split("\x1f");
      return {
        sha,
        parents: parents ? parents.split(" ").filter(Boolean) : [],
        author,
        email: (email ?? "").toLowerCase(),
        time: Number(time),
        refs: refs ? refs.split(", ").map((r) => r.replace(/^HEAD -> /, "").replace(/^tag: /, "tag:")).filter((r) => r && r !== "HEAD") : [],
        subject: subject.join("\x1f"),
      };
    });
}

export function layout(commits) {
  let lanes = []; // {sha awaited, color}
  let nextColor = 0;
  const rows = [];
  const known = new Set(commits.map((c) => c.sha));
  const firstFree = (from) => {
    for (let i = from; i < lanes.length; i++) if (!lanes[i]) return i;
    for (let i = 0; i < from && i < lanes.length; i++) if (!lanes[i]) return i;
    return lanes.length;
  };
  for (const c of commits) {
    const before = lanes.slice();
    const mine = before.flatMap((l, i) => (l?.sha === c.sha ? [i] : []));
    const col = mine.length ? mine[0] : firstFree(0);
    const color = mine.length ? before[col].color : nextColor++;
    for (const j of mine) lanes[j] = null;

    const down = [];
    let stubs = 0;
    c.parents.forEach((p, n) => {
      // The first parent keeps this lane (like git: main stays left; another lane waiting for the
      // same parent joins it there). Other parents join a lane already waiting for them, or open one.
      if (n === 0) {
        lanes[col] = { sha: p, color };
        return down.push({ parent: p, k: col, color });
      }
      const k = lanes.findIndex((l) => l?.sha === p);
      if (k >= 0) return down.push({ parent: p, k, color: lanes[k].color });
      if (!known.has(p)) return void stubs++; // merged from before the list: no lane for it
      const slot = firstFree(col + 1);
      lanes[slot] = { sha: p, color: nextColor++ };
      down.push({ parent: p, k: slot, color: lanes[slot].color });
    });
    while (lanes.length && !lanes.at(-1)) lanes.pop();

    const pass = before.flatMap((l, i) => (l && l.sha !== c.sha ? [{ i, color: l.color }] : []));
    rows.push({
      ...c,
      col,
      color,
      up: mine.map((j) => ({ j, color: before[j].color })),
      down,
      stubs,
      pass,
      width: Math.max(before.length, lanes.length, col + 1),
    });
  }
  return rows;
}

export const shortRef = (r) => r.replace(/^origin\//, "").replace(/^tag:/, "");
