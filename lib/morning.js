// «Утро»: what to do next so the window matches config.morning.
// Herdr's run() returns nothing, so the morning mod calls nextStep() on fresh data
// after every command and stops when it returns null. That also makes a second
// ⌘⇧O harmless: everything already exists, so it only focuses and switches.
//
// world = { layout: shared("layout"), spaces: spaces() }

import { paneArgv } from "./config.js";

function withArgv(args, argv) {
  return argv ? { ...args, argv } : args;
}

export function nextStep(world, cfg) {
  const m = cfg.morning;
  const folderOf = (key) => cfg.projects[key].folder;
  const first = m.tabs[0];

  const space = world.spaces.find((s) => s.named && s.name === m.space);
  if (!space) {
    const key = first.panes[0];
    return {
      command: "space.new",
      args: withArgv({ name: m.space, folder: folderOf(key), tab: first.name }, paneArgv(cfg, key)),
    };
  }

  for (const want of m.tabs) {
    if (!space.tabs.some((t) => t.name === want.name)) {
      const key = want.panes[0];
      return {
        command: "tab.new",
        args: withArgv({ name: want.name, space: space.id, folder: folderOf(key) }, paneArgv(cfg, key)),
      };
    }
  }

  for (const want of m.tabs) {
    const tab = space.tabs.find((t) => t.name === want.name);
    if (tab.panes >= want.panes.length) continue;
    if (!space.active) return { command: "space.select", args: { id: space.id } };
    if (!tab.active) return { command: "tab.select", args: { id: tab.id } };
    const key = want.panes[tab.panes];
    return {
      command: "terminal.open",
      args: withArgv({ place: "right", folder: folderOf(key) }, paneArgv(cfg, key)),
    };
  }

  if (!space.active) return { command: "space.select", args: { id: space.id } };
  const firstTab = space.tabs.find((t) => t.name === first.name);
  if (!firstTab.active) return { command: "tab.select", args: { id: firstTab.id } };
  if (world.layout !== m.layout) return { command: "layout.switch", args: { name: m.layout } };
  return null;
}

export function describeStep(step) {
  const a = step.args;
  switch (step.command) {
    case "space.new": return `space «${a.name}», вкладка «${a.tab}»`;
    case "tab.new": return `вкладка «${a.name}»`;
    case "terminal.open": return `панель справа: ${a.folder.split("/").pop()}`;
    case "space.select": return "показать space";
    case "tab.select": return "показать вкладку";
    case "layout.switch": return `раскладка ${a.name}`;
    default: return step.command;
  }
}
