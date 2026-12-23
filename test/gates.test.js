import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ciRow, gateRows, ghArgs, prRow, shortGates } from "../lib/gates.js";
import { loadHigh, parseLoad } from "../lib/load.js";

const fx = (n) => readFileSync(new URL(`./fixtures/gh/${n}`, import.meta.url), "utf8");
const acme = { pr: "acme-dev/acme-web", author: "@me", approved: "ждёт «зливай»" };

test("gh commands: PR list (author when set), last 3 CI runs of a branch", () => {
  assert.deepEqual(ghArgs(acme).slice(0, 4), ["pr", "list", "-R", "acme-dev/acme-web"]);
  assert.deepEqual(ghArgs(acme).slice(-2), ["--author", "@me"]);
  assert.ok(!ghArgs({ pr: "a/b" }).includes("--author"));
  const ci = ghArgs({ ci: "NoneTypez/obsyd", branch: "main" });
  assert.deepEqual(ci.slice(0, 8), ["run", "list", "-R", "NoneTypez/obsyd", "--branch", "main", "--limit", "3"]);
});

test("real output: Acme #1318 approved and green → ждёт «зливай»; AIO #49 → ждёт ревью; OBSYD CI → успех", () => {
  const [t] = gateRows(acme, fx("acme-prs.json"));
  assert.deepEqual([t.label, t.tone, t.word], ["#1318", "done", "ждёт «зливай»"]);
  const [a] = gateRows({ pr: "NoneTypez/aio" }, fx("aio-prs.json"));
  assert.deepEqual([a.label, a.tone, a.word, a.url], ["#49", "blocked", "needs review", "https://github.com/NoneTypez/aio/pull/49"]);
  const [o] = gateRows({ ci: "NoneTypez/obsyd", branch: "main" }, fx("obsyd-run.json"));
  assert.deepEqual([o.label, o.tone, o.word], ["CI main", "done", "success"]);
  assert.match(o.title, /^6ca9b91 /);
});

test("PR states: draft, failed checks, conflict, running checks, changes requested", () => {
  const pr = (x) => prRow({ number: 1, title: "t", url: "u", reviewDecision: "", mergeable: "MERGEABLE", statusCheckRollup: [], ...x }, {});
  assert.equal(pr({ isDraft: true }).word, "draft");
  assert.equal(pr({ statusCheckRollup: [{ status: "COMPLETED", conclusion: "FAILURE" }] }).tone, "failed");
  assert.equal(pr({ mergeable: "CONFLICTING" }).word, "conflict");
  assert.equal(pr({ statusCheckRollup: [{ status: "IN_PROGRESS", conclusion: "" }] }).tone, "working");
  assert.equal(pr({ statusCheckRollup: [{ state: "PENDING" }] }).tone, "working");
  assert.equal(pr({ reviewDecision: "CHANGES_REQUESTED" }).word, "changes");
  assert.equal(pr({ reviewDecision: "APPROVED" }).word, "approved");
  // no review required in the repo: an asked reviewer still blocks, their approval makes it done
  assert.equal(pr({ reviewRequests: [{ login: "bob" }] }).word, "needs review");
  assert.equal(pr({ reviews: [{ author: { login: "bob" }, state: "APPROVED" }] }).tone, "done");
  assert.equal(pr({ reviews: [{ author: { login: "bob" }, state: "CHANGES_REQUESTED" }] }).word, "changes");
});

test("CI states and bad gh output", () => {
  const g = { ci: "a/b" };
  assert.equal(ciRow({ status: "in_progress", headSha: "abc" }, g).tone, "working");
  assert.equal(ciRow({ status: "completed", conclusion: "failure", headSha: "abc" }, g).word, "failed");
  assert.equal(ciRow(undefined, g).title, "no runs");
  assert.deepEqual(gateRows(g, "gh: not logged in").map((r) => r.title), ["no data: gh"]);
});

test("short gates for the overview header", () => {
  assert.deepEqual(shortGates([{ label: "#1318", tone: "done" }, { label: "CI main", tone: "failed" }]), [
    { text: "#1318 ✓", tone: "done" },
    { text: "CI ✗", tone: "failed" },
  ]);
});

test("load: sysctl output, threshold 15", () => {
  assert.equal(parseLoad("{ 3.21 2.80 2.50 }\n"), 3.21);
  assert.equal(parseLoad("garbage"), null);
  assert.equal(loadHigh(15), true);
  assert.equal(loadHigh(14.9), false);
  assert.equal(loadHigh(null), false);
});

test("merged today: only PRs merged on the same day, newest first", async () => {
  const { mergedArgs, mergedRows } = await import("../lib/gates.js");
  assert.deepEqual(mergedArgs(acme).slice(0, 6), ["pr", "list", "-R", "acme-dev/acme-web", "--state", "merged"]);
  assert.equal(mergedArgs({ ci: "a/b" }), null);
  const now = Date.parse("2026-12-14T18:00:00");
  const out = mergedRows(JSON.stringify([
    { number: 1386, title: "sim DLLs", url: "u1", mergedAt: new Date("2026-12-14T14:03:00").toISOString() },
    { number: 1385, title: "Сценарії", url: "u2", mergedAt: new Date("2026-12-14T14:41:00").toISOString() },
    { number: 1377, title: "old", url: "u3", mergedAt: new Date("2026-12-11T14:45:00").toISOString() },
  ]), now);
  assert.deepEqual(out.map((r) => r.label), ["#1385", "#1386"]);
  assert.deepEqual(mergedRows("not json", now), []);
});

test("a PR row carries its stage track and a CI row its last runs", () => {
  const pr = prRow({ number: 58, title: "pm resume", url: "u", isDraft: false, reviewDecision: "", mergeable: "MERGEABLE", statusCheckRollup: [], headRefName: "aio/task-054b", additions: 804, deletions: 3 }, { pr: "NoneTypez/aio" });
  assert.deepEqual(pr.stages.map((s) => s.state), ["ok", "off", "wait", "off"]);
  assert.deepEqual([pr.kind, pr.branch, pr.plus, pr.minus], ["pr", "aio/task-054b", 804, 3]);
  const runs = JSON.stringify([
    { status: "completed", conclusion: "failure", headSha: "a" },
    { status: "completed", conclusion: "failure", headSha: "b" },
    { status: "completed", conclusion: "success", headSha: "c" },
  ]);
  const [ci] = gateRows({ ci: "NoneTypez/obsyd", branch: "main" }, runs);
  assert.deepEqual([ci.kind, ci.runs, ci.failedRuns], ["ci", ["failed", "failed", "done"], 2]);
});
