import test from "node:test";
import assert from "node:assert/strict";
import { dueNow } from "../supabase/functions/send-reminders/due.js";

const TZ = "Asia/Kolkata", ist = (d, t) => new Date(`2027-01-${d}T${t}:00+05:30`);
const block = (id, time, more) => ({ id, label: `Task ${id}`, time, duration: 30, ...more });
const tags = (person, now) => dueNow(person, now, TZ).map(x => x.tag);

test("check-in reminders at 10:00 and 20:30, India time", () => {
  assert.deepEqual(tags({ plans: {} }, ist("05", "09:59")), []);
  assert.deepEqual(tags({ plans: {} }, ist("05", "10:00")), ["2027-01-05:morning"]);
  assert.deepEqual(tags({ plans: {} }, ist("05", "20:31")), ["2027-01-05:evening"]);
  assert.deepEqual(tags({ plans: {} }, ist("05", "20:45")), []);
});

test("a task is due from 5 minutes before until it starts", () => {
  const p = { plans: { "2027-01-05": { wakeTime: "06:00", blocks: [block("a", "12:00")] } } };
  assert.deepEqual(tags(p, ist("05", "11:54")), []);
  assert.deepEqual(dueNow(p, ist("05", "11:55"), TZ), [{ tag: "2027-01-05:a:12:00", title: "Task a", body: "Starts at 12:00 PM, 30 min", url: "/m/" }]);
  assert.deepEqual(tags(p, ist("05", "12:00")), []);
});

test("done, skipped and hard-day tasks stay quiet", () => {
  const plans = { "2027-01-05": { wakeTime: "06:00", blocks: [block("a", "12:00", { done: true }), block("b", "12:00", { skipped: true }), block("c", "12:00")] } };
  assert.deepEqual(tags({ plans }, ist("05", "11:56")), ["2027-01-05:c:12:00"]);
  assert.deepEqual(tags({ plans, hard: ["2027-01-05"] }, ist("05", "11:56")), []);
});

test("tasks past midnight belong to the evening before", () => {
  const p = { plans: { "2027-01-05": { wakeTime: "06:00", blocks: [block("a", "00:10"), block("b", "00:02")] } } };
  assert.deepEqual(tags(p, ist("05", "00:06")), []);
  assert.deepEqual(tags(p, ist("06", "00:06")), ["2027-01-05:a:00:10"]);
  assert.deepEqual(tags(p, ist("05", "23:58")), ["2027-01-05:b:00:02"]);
});
