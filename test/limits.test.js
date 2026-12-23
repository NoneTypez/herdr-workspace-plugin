import { test } from "node:test";
import assert from "node:assert/strict";
import { parseLimits } from "../lib/limits.js";
import { limitAlerts } from "../lib/alerts.js";

const NOW = 1_800_000_000;
const file = (rate_limits) => JSON.stringify({ ts: NOW - 5, rate_limits });

test("no file or broken file → null (the block says limits come after the first answer)", () => {
  assert.equal(parseLimits(null, NOW), null);
  assert.equal(parseLimits("{", NOW), null);
});

test("both windows: used, elapsed share, pace and reset text", () => {
  const v = parseLimits(
    file({
      five_hour: { used_percentage: 38, resets_at: NOW + 10080 }, // 2:48 left of 5h → 44% gone
      seven_day: { used_percentage: 78, resets_at: NOW + 272160 }, // 55% of the week gone
    }),
    NOW,
  );
  const [five, week] = v.windows;
  assert.equal(five.label, "5h");
  assert.equal(five.used, 38);
  assert.equal(Math.round(five.elapsed * 100), 44);
  assert.equal(five.pace.word, "pace ok");
  assert.equal(five.reset, "2:48");
  assert.equal(week.label, "wk");
  assert.equal(week.pace.word, "pace ×1.4");
});

test("a missing window is marked missing, an expired one expired", () => {
  const v = parseLimits(file({ five_hour: { used_percentage: 99, resets_at: NOW - 1 } }), NOW);
  assert.equal(v.windows[0].expired, true);
  assert.equal(v.windows[1].missing, true);
});

test("≥ 85% alerts once per window, a new window alerts again", () => {
  const hot = (resets_at) => parseLimits(file({ five_hour: { used_percentage: 91, resets_at } }), NOW);
  const first = limitAlerts(hot(NOW + 4000), []);
  assert.equal(first.alerts.length, 1);
  assert.match(first.alerts[0].title, /5h/);
  assert.match(first.alerts[0].body, /91%/);
  const again = limitAlerts(hot(NOW + 4000), first.sent);
  assert.equal(again.alerts.length, 0);
  const next = limitAlerts(hot(NOW + 18000), again.sent);
  assert.equal(next.alerts.length, 1);
});

test("below 85% or expired: no alert", () => {
  const v = parseLimits(
    file({ five_hour: { used_percentage: 84, resets_at: NOW + 100 }, seven_day: { used_percentage: 95, resets_at: NOW - 1 } }),
    NOW,
  );
  assert.equal(limitAlerts(v, []).alerts.length, 0);
  assert.equal(limitAlerts(null, []).alerts.length, 0);
});
