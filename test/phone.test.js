import test from "node:test";
import assert from "node:assert/strict";
import { applyEntry, dayFor, nextClassNumber, STUDY, studyRow, subjectOptions, usualMode } from "../src/phone/entries.js";

const at = (h, m = 0) => new Date(2027, 0, 5, h, m);
test("the check-in that is due, and its day", () => {
  assert.equal(usualMode(at(6)), "morning");
  assert.equal(usualMode(at(21)), "evening");
  assert.equal(usualMode(at(0, 20)), "evening");
  assert.equal(dayFor("evening", at(0, 20)), "2027-01-04");
  assert.equal(dayFor("evening", at(22)), "2027-01-05");
  assert.equal(dayFor("morning", at(0, 20)), "2027-01-05");
});

test("changing a task's time or length moves the later tasks along, once", () => {
  const day = "2027-01-05", task = (id, time) => ({ id, time, duration: 30, break: 0 });
  const plans = { [day]: { wakeTime: "06:00", blocks: [task("a", "06:00"), task("b", "06:30"), task("c", "09:00")] } };
  const times = v => v[day].blocks.map(b => b.time);
  const later = { kind: "task", day, id: "b", patch: { time: "07:00" } }, longer = { kind: "task", day, id: "a", patch: { duration: 60 } };
  assert.deepEqual(times(applyEntry(plans, later)), ["06:00", "07:00", "09:30"]);
  assert.deepEqual(times(applyEntry(plans, longer)), ["06:00", "07:00", "09:30"]);
  for (const e of [later, longer]) assert.deepEqual(applyEntry(applyEntry(plans, e), e), applyEntry(plans, e));
  // Ticking a task or saving its Google ids moves nothing.
  assert.deepEqual(times(applyEntry(plans, { kind: "task", day, id: "a", patch: { done: true, googleSync: { eventId: "x" } } })), times(plans));
});

test("applying an entry twice changes nothing more", () => {
  const init = { blocks: [] }, day = "2027-01-05";
  const cases = [
    [{}, { kind: "addTasks", day, init, blocks: [{ id: "a" }] }],
    [[{ id: "h", done: [] }], { kind: "habit", id: "h", day, on: true }],
    [[], { kind: "dayRow", day, blank: { id: "r", sleep: "" }, patch: { sleep: "7" } }],
    [[], { kind: "addRow", row: { id: "e" } }],
    [[{ id: "e" }], { kind: "removeRow", id: "e" }],
  ];
  for (const [value, entry] of cases) {
    const once = applyEntry(value, entry);
    assert.notDeepEqual(once, value);
    assert.deepEqual(applyEntry(once, entry), once);
  }
});

test("a usual day is only added to an empty plan", () => {
  const plans = { d: { blocks: [{ id: "mine" }] } };
  assert.equal(applyEntry(plans, { kind: "addTasks", day: "d", init: {}, blocks: [{ id: "x" }], onlyIfEmpty: true }), plans);
});

test("evening numbers join the morning's row", () => {
  const rows = [{ id: "1", date: "d", sleep: "7", energy: "" }];
  assert.deepEqual(applyEntry(rows, { kind: "dayRow", day: "d", blank: {}, patch: { energy: "Good" } }), [{ id: "1", date: "d", sleep: "7", energy: "Good" }]);
});

test("study entries", () => {
  const syllabus = [{ gsPaper: "GS Paper II", subject: "Polity" }, { gsPaper: "GS Paper II", subject: "Polity" }, { gsPaper: "CSAT", subject: "CSAT" }];
  assert.deepEqual(subjectOptions(syllabus), [{ paper: "GS2", subjects: ["Polity"] }]);
  assert.equal(nextClassNumber([{ subject: "Polity", classNumber: "9" }, { subject: "Polity", classNumber: "10" }], "Polity"), "11");
  for (const kind of Object.keys(STUDY)) {
    const row = studyRow(kind, { subject: "Polity", question: "q", title: "t", source: "s", topic: "t" }, "d", "id");
    assert.equal(row.date, "d");
    assert.notEqual(row.status, "Completed");
  }
});
