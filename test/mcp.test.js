import { test } from "node:test";
import assert from "node:assert/strict";
import { mcpBlockPx, parseMcpList, shortName, toneOf } from "../lib/mcp.js";

const SAMPLE = `Checking MCP server health…

plugin:context-mode:context-mode: node /x/server.mjs --agent claude-code - ✔ Connected
engram: /opt/homebrew/bin/engram mcp --tools=agent - ✔ Connected
github: https://api.example.com/mcp (HTTP) - ! Needs authentication
broken: node a.js - b - ✗ Failed to connect
`;

test("parses every server line, skips the header", () => {
  const rows = parseMcpList(SAMPLE);
  assert.deepEqual(rows.map((r) => [r.short, r.tone, r.status]), [
    ["context-mode", "ok", "Connected"],
    ["engram", "ok", "Connected"],
    ["github", "warn", "Needs authentication"],
    ["broken", "fail", "Failed to connect"],
  ]);
});

test("tones", () => {
  assert.equal(toneOf("✔ Connected"), "ok");
  assert.equal(toneOf("✗ Failed to connect"), "fail");
  assert.equal(toneOf("! Needs authentication"), "warn");
  assert.equal(toneOf("Pending"), "warn");
});

test("short names", () => {
  assert.equal(shortName("plugin:context-mode:context-mode"), "context-mode");
  assert.equal(shortName("plugin:foo:bar"), "foo:bar");
  assert.equal(shortName("serena"), "serena");
});

test("empty or garbage → no rows", () => {
  assert.deepEqual(parseMcpList(""), []);
  assert.deepEqual(parseMcpList(null), []);
});

test("block height: header + a row per server, capped", () => {
  assert.equal(mcpBlockPx(3), 83);
  assert.equal(mcpBlockPx(0), mcpBlockPx(1));
  assert.equal(mcpBlockPx(50), mcpBlockPx(10));
});

import { mcpDirs, mergeMcp } from "../lib/mcp.js";

test("folders with their own MCP servers, from ~/.claude.json", () => {
  const j = JSON.stringify({
    mcpServers: { engram: {} },
    projects: { "/p/team": { mcpServers: { UnityMCP: {} } }, "/p/viz": { mcpServers: { UnityMCP: {} } }, "/p/none": { mcpServers: {} }, "/p/x": {} },
  });
  assert.deepEqual(mcpDirs(j), ["/p/team", "/p/viz"]);
  assert.deepEqual(mcpDirs("not json"), []);
});

test("merge: global servers once; a folder's own ones labelled with its project, worst status wins", () => {
  const g = [{ name: "engram", tone: "ok", status: "Connected" }];
  const merged = mergeMcp(g, [
    { where: "Acme", rows: [{ name: "engram", tone: "ok", status: "Connected" }, { name: "UnityMCP", tone: "ok", status: "Connected" }] },
    { where: "Acme", rows: [{ name: "UnityMCP", tone: "fail", status: "Failed to connect" }] },
  ]);
  assert.deepEqual(merged.map((r) => [r.name, r.where, r.tone]), [["engram", null, "ok"], ["UnityMCP", "Acme", "fail"]]);
});
