# Архитектура «Рельса»

## Как плагин попадает в Herdr.app
`node scripts/sync.mjs [--clone]`:
1. Копирует `mod/<name>/` + общий `lib/` в `~/.config/herdr-app/mods/<name>/` (папка с маркером `.herdr-rail`;
   чужую папку без маркера скрипт не трогает). Копия, а не symlink: `lib/` общий для всех модов.
2. `--clone` — один раз: `herdr-app do layout.clone {"name":"main","as":"work"}`.
3. Патчит `~/.config/herdr-app/layouts/work.json` функцией `lib/layout.js` (`toWorkLayout`) и кладёт копию в
   `layout/work.json`. `layouts/main.json` не пишется никогда.

После правки любого файла в `mod/` или `lib/` — снова `node scripts/sync.mjs`, Herdr перезагрузит моды сам.

## Раскладка `work` (с 2026-12-05 — всё в левом сайдбаре)
Копия `main`, колонка `sidebar` 300 px: `sidebar-top` (поиск Herdr) → `side-tabs` (мод `side-tabs`, 30 px) →
`side-stack` (штатный stack Herdr, `active: overview`): `overview` (мод `rail`, `{view:"overview"}`) ·
`sidebar-lists` (Herdr `sheet-side`, без изменений) · `git` (мод `rail`, `{view:"git"}`) → `limits` (52 px) → `sidebar-footer`.
Вкладки переключаются `layout.select {stack:"side-stack", child}`; активная читается из `layout()`. Правый рельс убран;
`toWorkLayout` перестраивает и раскладку версии v2.

У всех наших модов `mod.json` → `"place": "none"`: иначе Herdr при первом появлении мода сам встроил бы его
в показанную раскладку (`main`).

## «Утро» (⌘⇧O)
`keys.json` → `"cmd-shift-o": "mod.open:morning"`; то же из палитры («Утро: собрать окно») и из shell:
`herdr-app do mod.open '{"name":"morning"}'`. Через `mod.open`, а не `<mod>.<command>`: команды мода доходят
только до показанной копии, а в `main` рельса нет.

`run()` в моде ничего не возвращает (id созданного не узнать), поэтому мод `morning` работает как сверка:
каждые 250 мс `lib/morning.js` → `nextStep({layout, spaces}, config)` даёт первый недостающий шаг
(space → вкладки → панели справа → показать space/первую вкладку → `layout.switch work` последним) или `null`.
Тот же шаг дольше 3 с или больше 12 шагов — остановка с ошибкой в диалоге. Повторный запуск ничего не создаёт.

## Конфиг
`config/workspace.json` (в git) + необязательный `config/workspace.local.json` (не в git; ключи верхнего уровня
заменяют целиком, например `{ "defaultArgv": null }` — пустой shell вместо claude). Команда панели:
`projects.<key>.argv`, иначе `defaultArgv`; `null` — shell.

## Проверки
- `node --test test/` — чистая логика (`lib/`), фикстура `test/fixtures/main-layout.json` — снимок `main.json` (Herdr.app 0.1.20).
- `herdr-app check ~/.config/herdr-app/mods/<name>` — каждый мод после sync.
- `herdr-app status` → `errors: []`; `herdr-app ls`; `herdr-app shot`.
