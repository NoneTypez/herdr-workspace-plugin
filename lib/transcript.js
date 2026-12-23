// The last "[progress K/N] step" a subagent wrote in (the tail of) its transcript. The marker is
// what the global instructions ask every subagent to write (see ~/.claude/CLAUDE.md).

const MARK = /\[progress (\d+)\/(\d+)\]\s*([^"\\\n]*)/g;

export function lastProgress(text) {
  if (!text) return null;
  let last = null;
  for (const m of text.matchAll(MARK)) last = m;
  if (!last) return null;
  return { k: Number(last[1]), n: Number(last[2]), step: last[3].trim() };
}
