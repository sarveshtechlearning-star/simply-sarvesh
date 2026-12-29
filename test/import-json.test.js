import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseExport, planDays, planImport } from "../src/importJson.js";

const keys = ["settings", "syllabus", "classes", "reading", "expenses", "dailyPlans", "financePlan"];
const db = () => ({
  settings: { sleepTime: "23:00", subjects: ["A"], totalClassesBySubject: { A: 5 }, driveFolders: { classes: "mine" } },
  syllabus: [{ id: "s1", subject: "A", topic: "T", subtopic: "", microtopic: "" }],
  classes: [{ id: "c1", subject: "A", status: "Completed", history: [] }],
  reading: [{ id: "r1", syllabusId: "s1", revision1: "Not Started" }],
  expenses: [], dailyPlans: { "2026-01-01": { blocks: [] } }, financePlan: { monthlyBudget: "" },
});
let n = 0;
const run = (data, opts, base = db()) => {
  const p = planImport(base, data, keys, { newId: () => `new${++n}`, ...opts });
  return { ...p, of: k => p.sections.find(s => s.key === k) };
};

test("importing an export into the same data changes nothing", () => {
  const p = run(JSON.parse(JSON.stringify(db())), { replace: true });
  p.sections.forEach(s => { assert.deepEqual([s.added, s.differs, s.invalid], [0, 0, 0], s.key); assert.deepEqual(s.value, db()[s.key]); });
});
test("key order does not count as a difference", () => {
  assert.equal(run({ classes: [{ history: [], status: "Completed", subject: "A", id: "c1" }] }).of("classes").same, 1);
});
test("rows are added, and a changed row is kept unless replacing", () => {
  const data = { classes: [{ id: "c1", subject: "A", status: "In Progress", history: [] }, { id: "c2", subject: "A" }] };
  const keep = run(data).of("classes"), swap = run(data, { replace: true }).of("classes");
  assert.deepEqual([keep.added, keep.differs, keep.value.map(r => r.status)], [1, 1, ["Completed", undefined]]);
  assert.equal(swap.value[0].status, "In Progress");
});
test("two alike rows with their own ids are both kept; id-less rows import once", () => {
  const alike = run({ expenses: [{ id: "e1", what: "x", amount: 1 }, { id: "e2", what: "x", amount: 1 }] }).of("expenses");
  assert.equal(alike.added, 2);
  const first = run({ expenses: [{ what: "x", amount: 1 }] }).of("expenses");
  assert.ok(first.value[0].id);
  assert.equal(run({ expenses: [{ what: "x", amount: 1 }] }, {}, { ...db(), expenses: first.value }).of("expenses").same, 1);
});
test("a syllabus row under another id is matched by path and records follow it", () => {
  const p = run({ syllabus: [{ ...db().syllabus[0], id: "old" }], classes: [{ id: "c9", microtopics: ["old"] }], reading: [{ id: "r9", syllabusId: "old", revision1: "Completed" }] }, { replace: true });
  assert.equal(p.relinked, true);
  assert.equal(p.of("syllabus").added, 0);
  assert.deepEqual(p.of("classes").value[1].microtopics, ["s1"]);
  assert.deepEqual(p.of("reading").value, [{ id: "r1", syllabusId: "s1", revision1: "Completed" }]);
});
test("empty plans are filled, and settings never bring in Drive folders or drop subjects", () => {
  const p = run({ dailyPlans: { "2026-01-01": { blocks: [{ id: "b" }] } }, settings: { subjects: ["B"], totalClassesBySubject: { A: 9, B: 2 }, driveFolders: { classes: "theirs" } }, financePlan: { monthlyBudget: "10" } });
  assert.equal(p.of("dailyPlans").value["2026-01-01"].blocks.length, 1);
  assert.deepEqual(p.of("settings").value, { ...db().settings, subjects: ["A", "B"], totalClassesBySubject: { A: 5, B: 2 } });
  assert.equal(p.of("financePlan").value.monthlyBudget, "10");
});
test("broken files and rows are refused", () => {
  assert.throws(() => parseExport("{", keys), /not valid JSON/);
  assert.throws(() => parseExport('{"other":1}', keys), /none of this app/);
  assert.throws(() => parseExport("[]", keys));
  const p = run({ classes: [null, { id: "x", subject: {} }, { id: "y", microtopics: "z" }], expenses: {}, dailyPlans: { "2026-01-02": {}, bad: { blocks: [] } } }, { replace: true });
  assert.deepEqual([p.of("classes").invalid, p.of("expenses").invalid, p.of("dailyPlans").invalid], [3, 1, 2]);
  assert.deepEqual([p.of("classes").value, p.of("expenses").value], [db().classes, []]);
});
test("diary words are never replaced, and wait for the diary to be unlocked", () => {
  const file = { "2026-01-01": { kept: true, well: "file" }, "2026-01-02": { well: "new" } };
  const mine = { "2026-01-01": { kept: false, well: "mine" } };
  assert.deepEqual(planDays(mine, file, { unlocked: true, replace: true }).patches, [["2026-01-01", { kept: true }], ["2026-01-02", { well: "new" }]]);
  const clash = planDays({ d: 1, "2026-01-01": { kept: true, well: "mine" } }, { "2026-01-01": file["2026-01-01"] }, { unlocked: true, replace: true });
  assert.deepEqual([clash.wordsKept, clash.differs, clash.same, clash.patches], [1, 0, 0, []]);
  const shut = planDays({}, file, { unlocked: false });
  assert.deepEqual([shut.locked, shut.patches], [2, [["2026-01-01", { kept: true }]]]);
});
test("every object section of the app has an import rule", () => {
  const app = readFileSync(new URL("../src/App.jsx", import.meta.url), "utf8");
  const src = readFileSync(new URL("../src/importJson.js", import.meta.url), "utf8");
  const clearable = app.match(/const CLEARABLE_DATA_KEYS = \{([\s\S]*?)\n\};/)[1];
  for (const [, key] of clearable.matchAll(/(\w+): \{\}/g)) assert.match(src, new RegExp(`\\n  ${key}: \\{ key`), key);
});
test("merging again on a newer value keeps what another device just saved", () => {
  const data = { classes: [{ id: "c2", subject: "A" }] };
  const newer = { ...db(), classes: [...db().classes, { id: "phone", subject: "A", history: [] }] };
  const again = planImport(newer, data, ["classes"], { newId: () => "x" }).sections[0].value;
  assert.deepEqual(again.map(r => r.id), ["c1", "phone", "c2"]);
});
