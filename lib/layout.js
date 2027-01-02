// The `work` layout: Herdr's `main` with one 300 px sidebar holding everything.
//   sidebar-top (Herdr search) → side-tabs (our tab rail, 64 px: icons + title line) → side-stack (Herdr stack:
//   overview · git · gates · issues, and sidebar-lists — Herdr's Spaces/Agents, kept but never shown: no tab opens it, the
//   spaces live in «Обзор» since N5/O4) → pulse → limits → mcp → sidebar-footer.
// The terminal sheet keeps the whole width to the right (the right rail of v1–v2 is gone).
// Pure and idempotent; also upgrades a v2 tree (right rail inside the sheet-rail row).

import { ACTIVE_FOCUS } from "./look.js";
import { TABS_MOD } from "./tabs-patch.js";

export const STACK_ID = "side-stack";
export const SIDE_TABS = [
  { child: "overview", label: "Overview", icon: "mods/workspace-chrome/layers.svg" },
  { child: "git", label: "Git", icon: "mods/workspace-chrome/git-branch.svg" },
  { child: "gates", label: "PRs", icon: "mods/workspace-chrome/git-compare.svg" },
  { child: "issues", label: "Issues", icon: "mods/side-tabs/circle-dot.svg" },
];
const SIDEBAR_PX = 300;
export const SPACES_MOD = "sheet-side-plus";

const TABS_NODE = { id: "side-tabs", type: "block", size: { px: 64 }, content: { mod: "side-tabs" } };
const MCP_NODE = { id: "mcp", type: "block", size: { px: 94 }, content: { mod: "mcp-side" } }; // resized by mcp-side to its list
const PULSE_NODE = { id: "pulse", type: "block", size: { px: 150 }, content: { mod: "pulse-side" } };
const LIMITS_NODE = { id: "limits", type: "block", size: { px: 54 }, content: { mod: "limits-side" } };
const view = (id) => ({ id, type: "block", content: { mod: "rail", props: { view: id } } });

export function findNode(node, id) {
  if (!node || typeof node !== "object") return null;
  if (node.id === id) return node;
  for (const child of node.children ?? []) {
    const hit = findNode(child, id);
    if (hit) return hit;
  }
  return null;
}

function findParent(node, id) {
  for (const child of node.children ?? []) {
    if (child.id === id) return node;
    const hit = findParent(child, id);
    if (hit) return hit;
  }
  return null;
}

function removeId(node, id) {
  if (!node.children) return;
  node.children = node.children.filter((c) => c.id !== id);
  for (const c of node.children) removeId(c, id);
}

// Replace a container by some of its children (undo an earlier wrap).
function unwrap(tree, id, keep) {
  const parent = findParent(tree, id);
  if (!parent) return;
  const at = parent.children.findIndex((c) => c.id === id);
  parent.children.splice(at, 1, ...parent.children[at].children.filter((c) => keep.includes(c.id)));
}

function anchor(tree, id) {
  const parent = findParent(tree, id);
  if (!parent) throw new Error(`в раскладке нет узла ${id}`);
  return { parent, at: parent.children.findIndex((c) => c.id === id) };
}

export function toWorkLayout(mainTree) {
  const tree = structuredClone(mainTree);

  // Back to main's shape: drop everything of ours (v1–v2 and this version).
  unwrap(tree, "sheet-rail", ["sheet"]);
  unwrap(tree, STACK_ID, ["sidebar-lists"]);
  for (const id of ["rail", "side-tabs", "overview", "space-deck", "git", "gates", "issues", "mcp", "pulse", "limits"]) removeId(tree, id);

  const sidebar = findNode(tree, "sidebar");
  if (!sidebar) throw new Error("в раскладке нет узла sidebar");
  sidebar.size = { ...sidebar.size, px: SIDEBAR_PX };

  anchor(tree, "sidebar-footer");
  const lists = anchor(tree, "sidebar-lists");
  const stack = {
    id: STACK_ID,
    type: "stack",
    active: "overview",
    children: [view("overview"), view("git"), view("gates"), view("issues"), lists.parent.children[lists.at]],
  };
  lists.parent.children.splice(lists.at, 1, structuredClone(TABS_NODE), stack);

  // Spaces draws «двойные» spaces apart: our patched copy of sheet-side (lib/spaces-patch.js).
  const spacesNode = findNode(tree, "spaces");
  if (spacesNode?.content?.mod === "sheet-side") spacesNode.content = { ...spacesNode.content, mod: SPACES_MOD };

  // The tab strip merges a tab dropped on another tab's middle: our patched copy of sheet-tabs (lib/tabs-patch.js).
  const tabsNode = findNode(tree, "tabs");
  if (tabsNode?.content?.mod === "sheet-tabs") tabsNode.content = { ...tabsNode.content, mod: TABS_MOD };

  // The focused terminal's border: quieter than the theme's accent (lib/look.js).
  const pane = findNode(tree, "main")?.content?.pane;
  if (pane?.focus) pane.focus = { ...pane.focus, color: ACTIVE_FOCUS };

  const foot = anchor(tree, "sidebar-footer");
  // One card, top to bottom (the P4 «Deck» look): pulse → limits → mcp.
  foot.parent.children.splice(foot.at, 0, structuredClone(PULSE_NODE), structuredClone(LIMITS_NODE), structuredClone(MCP_NODE));
  return tree;
}
