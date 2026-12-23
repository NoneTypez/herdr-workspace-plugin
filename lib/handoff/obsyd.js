// OBSYD: ~/OBSYD-Vault/Handoff.md, the first item under "## Следующий шаг"; its «OBSYD: задача …» launch line;
// plan progress from План/01-План-этапов.md ("### - [x]" of "### - [").
import { firstItem, plain, section } from "./common.js";

export const files = (vault) => ({ handoff: `${vault}/Handoff.md`, plan: `${vault}/План/01-План-этапов.md` });

export function parse({ handoff, plan }, vault) {
  if (!handoff) return null;
  const lines = section(handoff, "## Следующий шаг");
  const item = firstItem(lines);
  if (!item) return null;
  const title = item.match(/^\*\*(.+?)\*\*/)?.[1] ?? item;
  const launch = lines.join("\n").match(/«(OBSYD: задача[^»]*)»/)?.[1] ?? null;
  const out = { next: plain(title), launch: launch ?? plain(title), file: `${vault}/Handoff.md` };
  if (plan) {
    const all = plan.match(/^### - \[[ xX]\]/gm) ?? [];
    const done = plan.match(/^### - \[[xX]\]/gm) ?? [];
    if (all.length) out.plan = { done: done.length, total: all.length };
  }
  return out;
}
