// Which notifications are due right now. Pure; tested in test/reminders.test.js.
export const BEFORE = 5; // minutes before a task, same as the Google Calendar alert
const LATE = 10; // a check-in reminder missed by this much is dropped
export const CHECK_INS = [
  { mode: "morning", at: 10 * 60, title: "Morning check-in", body: "Set up your day. It takes 5 minutes." },
  { mode: "evening", at: 20 * 60 + 30, title: "Evening check-in", body: "Close your day. It takes 5 minutes." },
];

const minutes = t => { const [h, m] = t.split(":").map(Number); return h * 60 + (m || 0); };
const clock = t => { const m = minutes(t), h = Math.floor(m / 60); return `${h % 12 || 12}:${String(m % 60).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`; };
export function localTime(now, tz) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now).map(x => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, min: Number(p.hour) * 60 + Number(p.minute) };
}
const dayBefore = iso => new Date(Date.parse(`${iso}T00:00:00Z`) - 86400000).toISOString().slice(0, 10);

export function dueNow({ plans, hard = [] }, now, tz) {
  const { day, min } = localTime(now, tz), out = [];
  for (const c of CHECK_INS) {
    if (min >= c.at && min < c.at + LATE) out.push({ tag: `${day}:${c.mode}`, title: c.title, body: c.body, url: `/m/?go=${c.mode}` });
  }
  // Yesterday's plan too: its last tasks can run past midnight.
  for (const [planDay, at] of [[day, min], [dayBefore(day), min + 1440]]) {
    const plan = plans[planDay];
    if (!plan || hard.includes(planDay)) continue;
    const wake = plan.wakeTime ? minutes(plan.wakeTime) : 0;
    for (const b of plan.blocks || []) {
      if (!b.time || b.done || b.skipped || b.type === "break") continue;
      let start = minutes(b.time);
      if (start < wake && start < 240) start += 1440;
      // The time is in the tag, so a task that is moved is announced again.
      if (at >= start - BEFORE && at < start) out.push({ tag: `${planDay}:${b.id}:${b.time}`, title: b.label, body: `Starts at ${clock(b.time)}${b.duration ? `, ${b.duration} min` : ""}`, url: "/m/" });
    }
  }
  return out;
}
