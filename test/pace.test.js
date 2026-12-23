import { test } from "node:test";
import assert from "node:assert/strict";
import { WINDOWS, elapsedShare, formatReset, pace } from "../lib/pace.js";

test("38% used, 44% of the window gone → темп ок", () => {
  assert.deepEqual(pace(38, 0.44), { tone: "ok", word: "pace ok" });
});

test("91% used → red «почти всё», whatever the time", () => {
  assert.deepEqual(pace(91, 0.76), { tone: "hot", word: "almost out" });
  assert.equal(pace(85, 0.99).tone, "hot");
});

test("78% used at 55% of the window → pace ×1.4", () => {
  assert.deepEqual(pace(78, 0.55), { tone: "ahead", word: "pace ×1.4" });
});

test("ahead only past 8 points of slack", () => {
  assert.equal(pace(50, 0.43).tone, "ok");
  assert.equal(pace(52, 0.43).tone, "ahead");
});

test("very early in the window does not divide by zero", () => {
  assert.equal(pace(20, 0).word, "pace ×20.0");
});

test("elapsed share = 1 − left / window, clamped", () => {
  const now = 1_000_000;
  assert.equal(elapsedShare(now + 18000, WINDOWS.five_hour, now), 0);
  assert.equal(elapsedShare(now + 9000, WINDOWS.five_hour, now), 0.5);
  assert.equal(elapsedShare(now - 5, WINDOWS.five_hour, now), 1);
  assert.equal(elapsedShare(now + 99999, WINDOWS.five_hour, now), 0);
});

test("5h reset is the time left, H:MM", () => {
  const now = 1_000_000;
  assert.equal(formatReset("five_hour", now + 2 * 3600 + 47 * 60 + 30, now), "2:47");
  assert.equal(formatReset("five_hour", now + 59, now), "0:00");
  assert.equal(formatReset("five_hour", now - 10, now), "now");
});

test("week reset is a local weekday and clock time", () => {
  // Thursday 2026-12-10 09:00 local time.
  const at = new Date(2026, 11, 10, 9, 0, 0).getTime() / 1000;
  assert.equal(formatReset("seven_day", at, at - 3 * 86400), "Thu 09:00");
});
