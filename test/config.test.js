import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadConfig, paneArgv } from "../lib/config.js";

const HOME = "/Users/someone";
const real = readFileSync(new URL("../config/workspace.json", import.meta.url), "utf8");

test("the shipped config is valid", () => {
  const cfg = loadConfig(real, null, HOME);
  assert.deepEqual(Object.keys(cfg.projects).sort(), ["acme", "aio", "obsyd"]);
  assert.equal(cfg.morning.space, "Работа");
  assert.deepEqual(cfg.morning.tabs.map((t) => t.name), ["Acme | AIO", "OBSYD"]);
});

test("~ is expanded, spaces in paths are kept", () => {
  const cfg = loadConfig(real, null, HOME);
  assert.equal(cfg.projects.acme.folder, `${HOME}/TypeScript/acme`);
});

test("pane command: project argv, else defaultArgv, null means plain shell", () => {
  const cfg = loadConfig(
    JSON.stringify({
      defaultArgv: ["claude"],
      projects: { a: { name: "A", folder: "/a" }, b: { name: "B", folder: "/b", argv: ["npm", "run", "dev"] } },
      morning: { layout: "work", space: "S", tabs: [{ name: "T", panes: ["a", "b"] }] },
    }),
    null,
    HOME,
  );
  assert.deepEqual(paneArgv(cfg, "a"), ["claude"]);
  assert.deepEqual(paneArgv(cfg, "b"), ["npm", "run", "dev"]);
  const shell = loadConfig(real, JSON.stringify({ defaultArgv: null }), HOME);
  assert.equal(paneArgv(shell, "acme"), null);
});

test("local override replaces top-level keys only", () => {
  const cfg = loadConfig(real, JSON.stringify({ defaultArgv: ["zsh"] }), HOME);
  assert.deepEqual(cfg.defaultArgv, ["zsh"]);
  assert.equal(cfg.morning.space, "Работа");
});

test("a tab naming an unknown project is an error", () => {
  const bad = JSON.stringify({
    projects: { a: { name: "A", folder: "/a" } },
    morning: { layout: "work", space: "S", tabs: [{ name: "T", panes: ["nope"] }] },
  });
  assert.throws(() => loadConfig(bad, null, HOME), /nope/);
});

test("broken JSON names the file", () => {
  assert.throws(() => loadConfig("{", null, HOME), /workspace\.json/);
});
