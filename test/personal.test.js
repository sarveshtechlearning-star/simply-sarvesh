import test from "node:test";
import assert from "node:assert/strict";
import { addToDiary, averageOf, dayCounts, fromTemplate, toTemplate, weekDates } from "../src/routine.js";
import { createSaver } from "../src/saver.js";

test("weeks start on Monday and cross the year", () => {
  assert.deepEqual([weekDates("2027-01-03")[0], weekDates("2027-01-03")[6]], ["2026-12-28", "2027-01-03"]);
});
test("a saved day keeps the timetable, not that day's journal or ticks", () => {
  const saved = toTemplate([{ id: "a", label: "Gym", time: "08:00", duration: "60", area: "personal", done: true, journal: "legs" }, { label: " " }]);
  assert.deepEqual(saved, [{ label: "Gym", time: "08:00", duration: 60, area: "personal" }]);
});
test("a late start leaves out what came before it", () => {
  assert.deepEqual(fromTemplate([{ label: "A", time: "05:30" }, { label: "B", time: "08:00" }], "08:00").map(r => r.label), ["B"]);
  assert.deepEqual(fromTemplate(undefined, "05:30"), []);
});
test("a day counts once the reading or any planned task is done", () => {
  const plan = (...blocks) => ({ blocks });
  assert.equal(dayCounts(undefined, undefined), false);
  assert.equal(dayCounts({ kept: true }, undefined), true);
  assert.equal(dayCounts({}, plan({ done: false }, { done: true })), true);
  assert.equal(dayCounts({}, plan({ done: false }, { done: true, skipped: true })), false);
});
test("averages skip blank days instead of counting them as zero", () => {
  assert.equal(averageOf([{ sleep: "7" }, { sleep: "" }, {}, { sleep: 6.5 }], "sleep"), 6.8);
  assert.equal(averageOf([{ sleep: "" }], "sleep"), null);
});
test("a burst of edits lands on the latest value, one write at a time", async () => {
  let live = 0, max = 0, stored;
  const s = createSaver(async (_d, v) => { max = Math.max(max, ++live); await new Promise(r => setTimeout(r, 5)); stored = v; live--; }, () => {}, 1);
  for (let i = 1; i <= 20; i++) { s.push("d", i); await new Promise(r => setTimeout(r, 1)); }
  while (s.isDirty()) { await s.flushAll(); await new Promise(r => setTimeout(r, 2)); }
  assert.deepEqual([stored, max], [20, 1]);
});
test("a failed save is kept and can be retried", async () => {
  let ok = false, stored, status;
  const s = createSaver(async (_d, v) => { if (!ok) throw new Error("offline"); stored = v; }, x => (status = x), 1);
  s.push("d", "text");
  await s.flushAll();
  assert.deepEqual([status, s.isDirty()], ["error", true]);
  ok = true;
  await s.flushAll();
  assert.deepEqual([status, stored, s.isDirty()], ["saved", "text", false]);
});

test("text added to a journal day goes below what was typed, and empty boxes are left alone", () => {
  assert.deepEqual(addToDiary({ well: "Typed", next: "Keep" }, { well: " More ", way: "New", next: "" }), { well: "Typed\nMore", way: "New" });
});
