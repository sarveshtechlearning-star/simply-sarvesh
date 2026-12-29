// Day-plan rules shared by the web app and the phone app. Pure.
export const DAY_TYPES = ["WFH", "WFO", "Weekend"];

// Default Day Type per weekday, mirroring the real weekly WFH/WFO/Weekend
// schedule — index 0 = Sunday..6 = Saturday to match Date#getDay() directly.
// Sun=Weekend, Mon/Tue/Wed=WFO, Thu/Fri=WFH, Sat=Weekend. Edit this array
// directly if the weekly schedule ever changes; every call site reads it
// live via defaultDayType(), nothing else needs to change.
export const DEFAULT_DAY_TYPE_BY_WEEKDAY = ["Weekend", "WFO", "WFO", "WFO", "WFH", "WFH", "Weekend"];

export function defaultDayType(dateISO) {
  const [y, m, d] = dateISO.split("-").map(Number);
  return DEFAULT_DAY_TYPE_BY_WEEKDAY[new Date(y, m - 1, d).getDay()];
}

export function parseTimeToMinutes(t) {
  if (!t) return 0;
  const [h, m] = t.split(":").map(Number);
  return h * 60 + (m || 0);
}

// Same wraparound as minutesToTime, but without the "+1d " prefix — that
// prefix is fine for a read-only display string (DayArc tooltips, Weekly
// Review's block list) but is NOT a valid <input type="time"> value, and
// would corrupt right back through parseTimeToMinutes if it were ever
// stored in block.time and re-parsed. Use this, not minutesToTime, for
// anything that feeds a time input or gets written into block.time.
export function minutesToTimeInput(mins) {
  const m = ((Math.round(mins) % 1440) + 1440) % 1440;
  const h = Math.floor(m / 60), mm = m % 60;
  return `${String(h).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
}

// No auto-generated slots: a fresh day plan starts with an empty task list.
// `dayConfirmed` gates wake time/day type editing (set once, via the Confirm
// button); `finalized` gates adding further tasks (set once, via Finalize
// Today) but never gates editing a task's own time/duration.
export function initDayPlan(dateISO, settings, dayType) {
  return {
    date: dateISO,
    wakeTime: settings.wakeTimeDefault,
    dayType: dayType || defaultDayType(dateISO),
    dayConfirmed: false,
    finalized: false,
    blocks: [],
  };
}

// Each block carries its own explicit `time` (HH:MM), set when the task is
// added (defaulting to right after the previous task) and freely editable
// afterward — tasks no longer have to be contiguous. Plans saved before this
// change have no `.time` on their blocks; for those we fall back to the old
// cascading-cursor calculation so historical Daily/Weekly Review data still
// renders exactly as it used to.
export function computePlanTimes(plan) {
  const wakeMinutes = parseTimeToMinutes(plan.wakeTime);
  let cursor = wakeMinutes;
  const timed = (plan.blocks || []).map(b => {
    const start = b.time != null ? parseTimeToMinutes(b.time) : cursor;
    const dur = b.skipped ? 0 : Number(b.duration || 0);
    const end = start + dur;
    cursor = end;
    return { ...b, start, end };
  });
  return { wakeMinutes, endMinutes: cursor, blocks: timed };
}

// Default time for a newly added task: right after whatever the last
// task in the list ends, including its own break, or wake time if the
// list is still empty. Just a starting point — the time input stays
// freely editable afterward.
export function nextTaskDefaultTime(p) {
  const { blocks } = computePlanTimes(p);
  if (blocks.length === 0) return p.wakeTime;
  const last = blocks[blocks.length - 1];
  // start + duration (not `end`, which computePlanTimes zeroes for a
  // skipped task) — otherwise a task added after a skipped last task
  // would default to overlapping it.
  return minutesToTimeInput(last.start + Number(last.duration || 0) + Number(last.break || 0));
}
