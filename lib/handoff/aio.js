// AIO: the newest 10_Journal/YYYY-MM-DD.md, the last "### Следующий шаг", first item; fallback:
// 07_Roadmap/Next-Session-Prompt.md "## Задачи по порядку", first item. Never .claude/ inside the vault.
import { firstItem, plain, section } from "./common.js";

export const JOURNAL = /^\d{4}-\d{2}-\d{2}\.md$/;
export const newestJournal = (names) => names.filter((n) => JOURNAL.test(n)).sort().at(-1) ?? null;

export const files = (vault, journal) => ({
  journal: journal ? `${vault}/10_Journal/${journal}` : null,
  fallback: `${vault}/07_Roadmap/Next-Session-Prompt.md`,
});

export function parse({ journal, fallback }, vault, journalName) {
  const fromJournal = journal ? firstItem(section(journal, "### Следующий шаг", { last: true })) : null;
  if (fromJournal) return { next: plain(fromJournal), launch: plain(fromJournal), file: `${vault}/10_Journal/${journalName}` };
  const fromPrompt = fallback ? firstItem(section(fallback, "## Задачи по порядку")) : null;
  if (fromPrompt) return { next: plain(fromPrompt), launch: plain(fromPrompt), file: `${vault}/07_Roadmap/Next-Session-Prompt.md` };
  return null;
}
