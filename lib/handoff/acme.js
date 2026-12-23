// Acme: ~/Acme-Vault/Handoff.md, the first "**Наступна сесія…**" line that is not "(старе)".
import { plain } from "./common.js";

export const files = (vault) => ({ handoff: `${vault}/Handoff.md` });

export function parse({ handoff }, vault) {
  if (!handoff) return null;
  const line = handoff.split("\n").find((l) => l.includes("**Наступна сесія") && !l.includes("(старе)"));
  if (!line) return null;
  const prompt = line.match(/Задачі\/START-PROMPT-[^`\s)]+\.md/)?.[0] ?? null;
  const after = line.replace(/^.*?\*\*Наступна сесія[^*]*\*\*\s*/, "");
  const next = plain(after.includes(" — ") ? after.slice(after.indexOf(" — ") + 3) : after);
  return {
    next,
    launch: prompt ? `Прочитай ${vault}/${prompt} і дій за ним` : next,
    file: `${vault}/Handoff.md`,
  };
}
