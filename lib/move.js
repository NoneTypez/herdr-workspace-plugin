// «Перенести панель во вкладку…»: Herdr has no drag between tabs, but a running terminal can
// lose its pane (terminal.park, it keeps running) and get a new one right of the focused pane
// (terminal.keep). Like «Утро», the mod asks nextMoveStep() on fresh data after every command.

export function moveTargets(spaces, fromTab) {
  return spaces.flatMap((s) =>
    s.tabs.filter((t) => t.id !== fromTab).map((t) => ({ space: s.id, tab: t.id, label: `${s.name} · ${t.name}` })),
  );
}

// world = { panes: panes(), focused: focused() }
export function nextMoveStep(world, terminal, target) {
  const pane = world.panes.find((p) => p.terminal === terminal);
  if (pane?.tab === target.tab) return null;
  if (pane) return { command: "terminal.park", args: { terminal } };
  if (world.focused?.space !== target.space) return { command: "space.select", args: { id: target.space } };
  if (world.focused?.tab !== target.tab) return { command: "tab.select", args: { id: target.tab } };
  return { command: "terminal.keep", args: { terminal, place: "right" } };
}
