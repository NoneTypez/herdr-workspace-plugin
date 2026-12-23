   команды на том же коммите на тихой машине и укажи это в PR. Реальная ошибка → developer.
5. `epic-check --quick` падает на «leftover aio-core test processes», если параллельно шли e2e — то же правило тишины.

## Задачи по порядку
1. Проверка: `bash .claude/hooks/test-hooks.sh`, `git worktree list`, `gh pr list`, `main...origin/main`, `uptime`.
2. TASK-046: worktree `../aio-wt/task-046-ui-integration` от `origin/main` (`3131320`), developer по плану + carry-overs
   (button `color: inherit` в `@layer base`, цвета→токены, полный скан локалей, e2e «новый лимит виден в поповере»
   после G5, устойчивый `office-bubble` (мерить внутри страницы), `fake-claude.mjs` выход при ppid 1, nit
   `bytes`→`characters` в `real-git.ts`) — сначала оформи в плане lease-расширение под carry-overs вне lease 046
