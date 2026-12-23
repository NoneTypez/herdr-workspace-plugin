// Shared helpers for the handoff parsers: strip Markdown to plain text for one line of the rail.

export function plain(s) {
  return s
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, "$2")
    .replace(/\[\[([^\]]+)\]\]/g, "$1")
    .replace(/\*\*|__|`/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

// The lines of a "## Heading" / "### Heading" section, up to the next heading of the same or higher level.
export function section(text, heading, { last = false } = {}) {
  const lines = text.split("\n");
  const level = heading.match(/^#+/)[0].length;
  const starts = lines.flatMap((l, i) => (l.trim() === heading ? [i] : []));
  if (!starts.length) return null;
  const start = last ? starts.at(-1) : starts[0];
  const out = [];
  for (const l of lines.slice(start + 1)) {
    const h = l.match(/^(#+)\s/);
    if (h && h[1].length <= level) break;
    out.push(l);
  }
  return out;
}

// The first list item (numbered or "-") of some lines, with its wrapped continuation lines.
export function firstItem(lines) {
  if (!lines) return null;
  const i = lines.findIndex((l) => /^(\d+\.|-)\s/.test(l));
  if (i < 0) return null;
  const parts = [lines[i].replace(/^(\d+\.|-)\s+/, "")];
  for (const l of lines.slice(i + 1)) {
    if (!/^\s{2,}\S/.test(l) || /^\s+(-|\d+\.)\s/.test(l)) break;
    parts.push(l.trim());
  }
  return parts.join(" ");
}
