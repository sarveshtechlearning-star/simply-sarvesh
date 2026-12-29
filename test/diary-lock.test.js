import test from "node:test";
import assert from "node:assert/strict";
import { changeLock, createLock, hintGivesAway, openDay, openLock, sealDay } from "../src/diaryLock.js";

const DAY = "2027-01-02", entry = { kept: true, intention: "Sample line", well: "பயணம் ☀", way: "", next: "" };

test("a locked day hides the text and opens again with the passphrase", async () => {
  const { record, key } = await createLock("four sample words here");
  const row = await sealDay(DAY, entry, key);
  assert.deepEqual(Object.keys(row).sort(), ["kept", "sealed"]);
  assert.ok(!JSON.stringify([row, record]).includes("Sample"));
  const again = await openLock(JSON.parse(JSON.stringify(record)), " four sample words here ");
  assert.deepEqual(await openDay(DAY, row, again), { kept: true, intention: "Sample line", well: "பயணம் ☀" });
});
test("a wrong passphrase is refused, and a changed one still opens old entries", async () => {
  const { record, key } = await createLock("first sample phrase");
  const row = await sealDay(DAY, entry, key);
  await assert.rejects(openLock(record, "wrong"), /not right/);
  await assert.rejects(changeLock(record, "wrong", "second sample phrase"), /not right/);
  const next = await changeLock(record, "first sample phrase", "second sample phrase");
  await assert.rejects(openLock(next, "first sample phrase"), /not right/);
  assert.equal((await openDay(DAY, row, await openLock(next, "second sample phrase"))).intention, "Sample line");
});
test("a day that cannot be opened is kept exactly as it was", async () => {
  const a = await createLock("first sample phrase"), b = await createLock("other sample phrase");
  const row = await sealDay(DAY, entry, a.key);
  assert.deepEqual(await openDay(DAY, row, b.key), row);
  assert.deepEqual(await openDay("2027-01-03", row, a.key), row);
  assert.deepEqual(await sealDay(DAY, row, b.key), row);
});
test("plain text from an old open page is added, not lost or doubled", async () => {
  const { key } = await createLock("first sample phrase");
  const row = await sealDay(DAY, entry, key);
  const opened = await openDay(DAY, { ...row, intention: "Sample line", well: "New words" }, key);
  assert.deepEqual([opened.intention, opened.well, opened.sealed], ["Sample line", "பயணம் ☀\nNew words", undefined]);
});
test("a hint may not contain words from the passphrase", () => {
  const pass = "Sample River two Clocks";
  for (const bad of ["the river one", "sampleriver", "two  clocks", "my CLOCKS"]) assert.equal(hintGivesAway(bad, pass), true, bad);
  for (const ok of ["", "that school trip"]) assert.equal(hintGivesAway(ok, pass), false, ok);
});
