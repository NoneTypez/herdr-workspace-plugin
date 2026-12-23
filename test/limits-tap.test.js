import { test } from "node:test";
import assert from "node:assert/strict";
import { mergeLimits } from "../lib/limits-tap.js";

const NOW = 1_800_000_000;
const payload = (rate_limits) => ({
  session_id: "s1",
  model: { id: "claude-opus-5-5" },
  cwd: "/x",
  rate_limits,
});
const five = { used_percentage: 38, resets_at: NOW + 9000 };
const week = { used_percentage: 52, resets_at: NOW + 300000 };

test("keeps only rate_limits and a timestamp", () => {
  const out = mergeLimits(null, payload({ five_hour: five, seven_day: week }), NOW);
  assert.deepEqual(out, { ts: NOW, rate_limits: { five_hour: five, seven_day: week } });
});

test("no rate_limits yet (before the first answer) → do not write", () => {
  assert.equal(mergeLimits(null, payload(undefined), NOW), null);
  assert.equal(mergeLimits(null, { session_id: "s" }, NOW), null);
  assert.equal(mergeLimits(null, null, NOW), null);
});

test("a window missing from the payload is kept from the file while it is live", () => {
  const prev = { ts: NOW - 100, rate_limits: { five_hour: five, seven_day: week } };
  const fresh = { used_percentage: 40, resets_at: NOW + 9000 };
  const out = mergeLimits(prev, payload({ five_hour: fresh }), NOW);
  assert.deepEqual(out.rate_limits, { five_hour: fresh, seven_day: week });
});

test("an expired kept window is dropped", () => {
  const prev = { ts: NOW - 100, rate_limits: { seven_day: { used_percentage: 90, resets_at: NOW - 1 } } };
  const out = mergeLimits(prev, payload({ five_hour: five }), NOW);
  assert.deepEqual(out.rate_limits, { five_hour: five });
});

test("bad numbers are ignored, extra fields are dropped", () => {
  const out = mergeLimits(
    null,
    payload({ five_hour: { used_percentage: "38", resets_at: NOW + 1 }, seven_day: { ...week, secret: "x" } }),
    NOW,
  );
  assert.deepEqual(out.rate_limits, { seven_day: week });
});

test("an idle session's stale (lower) number does not overwrite a fresher one in the same window", () => {
  const prev = { ts: NOW - 10, rate_limits: { five_hour: { used_percentage: 30, resets_at: NOW + 4800 } } };
  const stale = { used_percentage: 16, resets_at: NOW + 4800 };
  assert.equal(mergeLimits(prev, payload({ five_hour: stale }), NOW), null);
  const jitter = { used_percentage: 31, resets_at: NOW + 4790 };
  assert.deepEqual(mergeLimits(prev, payload({ five_hour: jitter }), NOW).rate_limits.five_hour, {
    used_percentage: 31,
    resets_at: NOW + 4800,
  });
});

test("a session still on the previous window is ignored; a new window replaces the old one", () => {
  const prev = { ts: NOW - 10, rate_limits: { five_hour: { used_percentage: 5, resets_at: NOW + 17000 } } };
  const old = { used_percentage: 97, resets_at: NOW - 1000 };
  assert.equal(mergeLimits(prev, payload({ five_hour: old }), NOW), null);
  const older = { ts: NOW - 100, rate_limits: { five_hour: { used_percentage: 97, resets_at: NOW + 60 } } };
  const next = { used_percentage: 2, resets_at: NOW + 18000 };
  assert.deepEqual(mergeLimits(older, payload({ five_hour: next }), NOW).rate_limits.five_hour, next);
});

test("same numbers written less than a minute ago → skip the write", () => {
  const prev = { ts: NOW - 30, rate_limits: { five_hour: five, seven_day: week } };
  assert.equal(mergeLimits(prev, payload({ five_hour: five, seven_day: week }), NOW), null);
  const old = { ...prev, ts: NOW - 61 };
  assert.equal(mergeLimits(old, payload({ five_hour: five, seven_day: week }), NOW).ts, NOW);
});
