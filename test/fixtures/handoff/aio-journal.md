---
status: draft
tags: [journal]
created: 2026-12-05
updated: 2026-12-05
---

# Журнал 2026-12-05

> Связано: [[Home]], [[2026-12-04]], [[Next-Session-Prompt]]

## Часть 1 — TASK-046 влита (PR #46, `1631841`)
### Сделано
- `epic-check --quick` на `f219e0d` падал 2/2 на `latency-burst` (первый клик 537/520 мс > 200 мс). Причина (developer, трасса long tasks): вкладка «Офис» на каждое монтирование пересоздавала Pixi `Application` (GL-контекст, шейдеры) — ≈ 0,5 с под нагрузкой. CEO: чинить в TASK-046 (lease-расширение, vault `84c9875`).
- `c4a8396`: Application паркуется и переиспользуется; первый build уступает поток. Reviewer r5: approve + 2 should/1 nit (запаркованный EventSystem крутил rAF и `pointermove` на document; тест реального destroy потерян; DPR) → `2cae83e`, re-check approve.
- PR #46 squash → `main` = `1631841`; worktree и ветка удалены.
### Как проверено
- Оркестратор на `2cae83e` (load 8–11): 13/13 EXIT 0 — `latency-burst --repeat-each 5`, e2e плана, `pnpm -r test`, smoke-real, lint, format, diff. `test:coverage` и `epic-check --quick` сначала упали по таймаутам (задача runner obsyd, load 65–106), перезапуск на том же коммите при load 2–10 — EXIT 0 (protocol 555, ui 569, core 4244; epic-check 157 passed).
### Решения
- CEO 2026-12-04: не сливать с красным `epic-check`, порог 200 мс не менять. G4 PR #46 — «ок».
### Проблемы / риски
- `latency-burst` чувствителен к нагрузке (> 30 — падает). e2e работают с `packages/ui/dist`: перед e2e нужен `pnpm --filter @aio/ui build`.
- Ожидание тишины: учитывать `Runner.Worker` (job runner obsyd), не только `cargo`.
### Следующий шаг
- TASK-047: полный `epic-check.sh` на `main` (запущен в worktree `../aio-wt/task-047-ui-real-evidence`), затем REAL `ui-e2e,ui-stop,ui-latency --budget 500000` (сумма REAL эпика 4 до этого — 0), затем MANUAL-чек-лист CEO.

---

## Часть 2 — TASK-047: REAL-прогон UI
- Полный `bash scripts/epic-check.sh` на `main` `1631841` (worktree task-047, load 3–30): **EXIT 0** (1558 с; protocol 555, ui 569, core 4244 + 5 expected fail, e2e 157 passed / 5 skipped).
