import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as acme from "../lib/handoff/acme.js";
import * as obsyd from "../lib/handoff/obsyd.js";
import * as aio from "../lib/handoff/aio.js";

const fx = (name) => readFileSync(new URL(`./fixtures/handoff/${name}`, import.meta.url), "utf8");

test("acme: first «Наступна сесія», not «(старе)»; launch reads the START-PROMPT", () => {
  const r = acme.parse({ handoff: fx("acme-Handoff.md") }, "/V");
  assert.match(r.next, /^довести PR #1312 і #1318, потім замерзання на екрані входу/);
  assert.equal(r.launch, "Прочитай /V/Задачі/START-PROMPT-Bugs-Continue-2026-12-04.md і дій за ним");
  assert.equal(r.file, "/V/Handoff.md");
  assert.equal(acme.parse({ handoff: "- (старе) **Наступна сесія:** x" }, "/V"), null);
  assert.equal(acme.parse({ handoff: null }, "/V"), null);
});

test("obsyd: first item under «Следующий шаг», its «OBSYD: задача» line, plan progress", () => {
  const r = obsyd.parse({ handoff: fx("obsyd-Handoff.md"), plan: fx("obsyd-plan.md") }, "/V");
  assert.equal(r.next, "Z04 — установщики macOS и Windows без подписи, v0.1.0");
  assert.match(r.launch, /^OBSYD: задача Z04 — блок „Z04“ в Промпты\/P3b-Этап-13\.md .*действуй по нему$/);
  assert.deepEqual(r.plan, { done: 6, total: 7 });
  assert.equal(obsyd.parse({ handoff: "# no step", plan: null }, "/V"), null);
});

test("aio: newest journal's last «Следующий шаг»; fallback to Next-Session-Prompt", () => {
  assert.equal(aio.newestJournal(["2026-12-04.md", "2026-12-05.md", "README.md", "2026-12-05-x.md"]), "2026-12-05.md");
  const r = aio.parse({ journal: fx("aio-journal.md"), fallback: fx("aio-next-session.md") }, "/V", "2026-12-05.md");
  assert.match(r.next, /^TASK-047: полный epic-check\.sh на main/);
  assert.equal(r.file, "/V/10_Journal/2026-12-05.md");
  const f = aio.parse({ journal: "# empty", fallback: fx("aio-next-session.md") }, "/V", "2026-12-05.md");
  assert.match(f.next, /^Проверка: bash \.claude\/hooks\/test-hooks\.sh/);
  assert.equal(f.file, "/V/07_Roadmap/Next-Session-Prompt.md");
  assert.equal(aio.parse({ journal: null, fallback: null }, "/V", null), null);
});
