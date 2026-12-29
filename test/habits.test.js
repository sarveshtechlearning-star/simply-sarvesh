import test from "node:test";
import assert from "node:assert/strict";
import { doneInWeek, goalOf, streakOf, toggleDay } from "../src/habits.js";

const today = "2026-12-29"; // a Tuesday
test("ticking a day twice clears it and never repeats a day", () => {
  const once = toggleDay({ name: "Sample" }, today);
  assert.deepEqual([once.done, toggleDay(once, today).done], [[today], []]);
});
test("an every-day habit counts days, and an unfinished today does not end it", () => {
  const h = { goal: "7", done: ["2026-12-26", "2026-12-27", "2026-12-28"] };
  assert.equal(streakOf(h, today).text, "3 days in a row");
  assert.equal(streakOf(toggleDay(h, today), today).count, 4);
  assert.equal(streakOf({ goal: "7", done: ["2026-12-27"] }, today).count, 0);
});
test("a weekly habit counts weeks that met the goal, across the year", () => {
  const h = { goal: "2", done: ["2026-12-15", "2026-12-20", "2026-12-21", "2026-12-27", "2026-12-28"] };
  assert.equal(streakOf(h, today).text, "2 weeks in a row");
  assert.equal(streakOf(toggleDay(h, today), today).count, 3);
  assert.equal(doneInWeek({ done: ["2026-12-28", "2027-01-03", "2027-01-04"] }, "2027-01-01"), 2);
});
test("a missing or odd goal is treated safely", () => {
  assert.deepEqual([goalOf({}), goalOf({ goal: "0" }), goalOf({ goal: "9" }), goalOf({ goal: "3" })], [7, 7, 7, 3]);
  assert.equal(streakOf({}, today).count, 0);
});
