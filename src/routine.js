// Pure helpers for the personal planner. Days are local "YYYY-MM-DD" strings.
export const AREAS = { personal: "Personal", work: "Work", upsc: "UPSC" };
export const DIARY_FIELDS = [
  ["intention", "Morning: what would make today feel good?"],
  ["well", "What went well?"],
  ["way", "What got in the way?"],
  ["next", "Tomorrow, the one thing that matters"],
];

const dateOf = iso => { const [y, m, d] = iso.split("-").map(Number); return new Date(y, m - 1, d); };
export function weekDates(iso) {
  const start = dateOf(iso);
  start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  });
}

// "My usual day": a saved copy of one day's tasks per day type, kept in the
// owner's own data. This repo is public, so no real timetable belongs in code.
export const toTemplate = blocks => blocks
  .filter(b => b.type !== "break" && (b.label || "").trim())
  .map(({ label, time, duration, area }) => ({ label, time, duration: Number(duration) || 0, area: area || "" }));

// Tasks that start before the day's own wake time are left out.
export const fromTemplate = (rows, wakeTime) => (rows || []).filter(r => !r.time || r.time >= wakeTime);

// A day counts toward the week once one thing is finished: the 15 minutes of
// reading, or any task ticked off in that day's plan.
export const dayCounts = (personalDay, plan) =>
  !!personalDay?.kept || (plan?.blocks || []).some(b => b.done && !b.skipped);

// Average of one number over some rows, to one decimal. Blank rows are left
// out rather than counted as zero; null when nothing was logged.
export function averageOf(rows, key) {
  const nums = rows.map(r => r[key]).filter(v => v !== "" && v != null && !Number.isNaN(Number(v))).map(Number);
  return nums.length ? Math.round(nums.reduce((a, b) => a + b, 0) / nums.length * 10) / 10 : null;
}

export const hasDiary = d => DIARY_FIELDS.some(([k]) => (d?.[k] || "").trim());

// Adds text read from a photo below whatever is already in each box, so
// nothing typed is ever replaced. Returns only the boxes that change.
export const addToDiary = (day, boxes) => Object.fromEntries(DIARY_FIELDS
  .map(([k]) => [k, (day?.[k] || "").trimEnd(), (boxes?.[k] || "").trim()])
  .filter(([, , added]) => added)
  .map(([k, old, added]) => [k, old ? `${old}\n${added}` : added]));
