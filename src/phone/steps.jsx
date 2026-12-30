import React, { useEffect, useState } from "react";
import { CalendarPlus, Check, Lock, Minus, Plus, X } from "lucide-react";
import { AREAS, DIARY_FIELDS, fromTemplate, weekDates } from "../routine.js";
import { computePlanTimes, DAY_TYPES, initDayPlan, minutesToTimeInput, nextTaskDefaultTime } from "../plan.js";
import { ENERGY_LEVELS, GS_PAPER_SHORT_TO_LONG, MENTAL_ACTIVITIES, MOODS, SKIP_REASONS } from "../options.js";
import { EXPENSE_CATEGORIES, num, rupees } from "../finance.js";
import { addBlocksToGoogleCalendar, loadGoogleIdentityScript } from "../google.js";
import { DiaryBox, DiaryGate } from "../personal.jsx";
import { goalOf, streakOf } from "../habits.js";
import { dayFor, nextClassNumber, STUDY, studyRow, subjectOptions } from "./entries.js";

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const planOf = (db, day) => db.dailyPlans[day] || initDayPlan(day, { wakeTimeDefault: db.settings.wakeTimeDefault || "05:30" });
const newTask = fields => ({ id: uid(), duration: 30, break: 0, status: "Not Started", skipped: false, skipReason: "", completedAt: null, journal: "", custom: true, ...fields });

function Chips({ label, options, value, onChange }) {
  return (
    <div className="chips" role="group" aria-label={label}>
      {options.map(o => <button type="button" key={o} aria-pressed={value === o} onClick={() => onChange(value === o ? "" : o)}>{o}</button>)}
    </div>
  );
}

// Tap to change a number; the first tap starts from a sensible value.
function Stepper({ label, unit, value, first, by, max, onChange }) {
  const set = value !== "" && value != null;
  const move = d => onChange(String(set ? Math.min(max, Math.max(0, Math.round((num(value) + d) * 100) / 100)) : first));
  return (
    <div className="stepper">
      <span>{label}</span>
      <button type="button" aria-label={`Less ${label.toLowerCase()}`} onClick={() => move(-by)}><Minus size={20} /></button>
      <output aria-live="polite">{set ? <><b>{value}</b> {unit}</> : "Not set"}</output>
      <button type="button" aria-label={`More ${label.toLowerCase()}`} onClick={() => move(by)}><Plus size={20} /></button>
    </div>
  );
}

const HEALTH_BLANK = { sleep: "", exercise: "", exerciseMinutes: "", screenTime: "", energy: "", notes: "", history: [] };
function useHealth(db, save, day) {
  const row = db.healthLog.findLast(r => r.date === day) || {};
  return [row, patch => save("healthLog", "dayRow", { day, patch, blank: { id: uid(), ...HEALTH_BLANK } })];
}

function Reading({ personal, day }) {
  if (!personal.days) return null;
  const kept = !!personal.days[day]?.kept;
  return <button className="bigtick" aria-pressed={kept} onClick={() => personal.change(day, { kept: !kept })}><i>{kept && <Check size={18} strokeWidth={3} />}</i><span><b>Read for 15 minutes</b>{kept ? "This day counts" : "This alone makes the day count"}</span></button>;
}

export function WakeStep({ db, save, day }) {
  const plan = planOf(db, day), [health, setHealth] = useHealth(db, save, day);
  const setPlan = patch => save("dailyPlans", "plan", { day, init: planOf(db, day), patch: { ...patch, dayConfirmed: true } });
  return (
    <section>
      <label className="row">Woke up at
        <input type="time" value={plan.wakeTime} onChange={e => e.target.value && setPlan({ wakeTime: e.target.value })} />
      </label>
      <Stepper label="Sleep" unit="hours" value={health.sleep} first={7} by={0.5} max={16} onChange={sleep => setHealth({ sleep })} />
      <h2>Kind of day</h2>
      <Chips label="Kind of day" options={DAY_TYPES} value={plan.dayType} onChange={v => v && setPlan({ dayType: v })} />
    </section>
  );
}

// Later tasks move along with a changed time or length, as in the web app.
function PlanRow({ block, change, remove }) {
  const [open, setOpen] = useState(false);
  const minutes = Number(block.duration || 0);
  return (
    <li className="plan">
      <div>
        <input type="time" aria-label={`Start time: ${block.label}`} value={block.time ?? minutesToTimeInput(block.start)} onChange={e => e.target.value && change({ time: e.target.value })} />
        <button className="name" aria-expanded={open} onClick={() => setOpen(o => !o)}>{block.label}<small>{minutes} min</small></button>
        <button className="icon" aria-label={`Remove ${block.label}`} onClick={remove}><X size={18} /></button>
      </div>
      {open && <Stepper label="Length" unit="min" value={minutes} first={30} by={15} max={720} onChange={v => num(v) > 0 && change({ duration: num(v) })} />}
    </li>
  );
}

function CalendarButton({ day, blocks, save, init }) {
  const [busy, setBusy] = useState(false), [said, setSaid] = useState(null);
  // Loaded early, so Google's window opens straight from the tap and isn't blocked.
  useEffect(() => { loadGoogleIdentityScript().catch(() => {}); }, []);
  const synced = b => b.googleSync?.eventId || b.googleSync?.taskId;
  const send = async () => {
    setBusy(true); setSaid(null);
    try {
      const { succeeded, removed, failed } = await addBlocksToGoogleCalendar(day, blocks, r => save("dailyPlans", "task", { day, init, id: r.id, patch: { googleSync: r.googleSync } }));
      const done = `${succeeded} ${succeeded === 1 ? "task is" : "tasks are"} in Google Calendar${removed ? `, ${removed} skipped removed` : ""}.`;
      setSaid({ bad: failed.length > 0, text: failed.length ? `${done} Could not finish: ${failed.map(f => f.label).join(", ")}. Try again.` : done });
    } catch (e) {
      setSaid({ bad: true, text: e.message || "Could not connect to Google Calendar." });
    }
    setBusy(false);
  };
  return (
    <>
      <button className="btn wide" disabled={busy || !blocks.some(b => !b.skipped || synced(b))} onClick={send}><CalendarPlus size={18} /> {busy ? "Adding…" : blocks.some(synced) ? "Update Google Calendar" : "Add to Google Calendar"}</button>
      {said && <p role={said.bad ? "alert" : "status"}>{said.text}</p>}
    </>
  );
}

export function PlanStep({ db, save, personal, day }) {
  const [text, setText] = useState(""), [area, setArea] = useState("personal");
  const plan = planOf(db, day), blocks = plan.blocks || [];
  const tasks = computePlanTimes(plan).blocks.filter(b => b.type !== "break");
  const usual = fromTemplate(db.usualDays[plan.dayType], plan.wakeTime);
  const week = (db.weeklyPlanner[weekDates(day)[0]]?.tasks || []).filter(t => t.status === "pending" && !blocks.some(b => b.fromWeeklyTaskId === t.id));
  const hard = !!personal.days?.[day]?.hard;
  // Adding tasks also confirms the day, so the web app opens on the plan itself.
  const add = (tasks, onlyIfEmpty) => {
    const init = { ...plan, dayConfirmed: true };
    save("dailyPlans", "addTasks", { day, init, blocks: tasks, onlyIfEmpty });
    if (!plan.dayConfirmed) save("dailyPlans", "plan", { day, init, patch: { dayConfirmed: true } });
  };
  const addOne = fields => add([newTask({ time: nextTaskDefaultTime(plan), ...fields })]);
  if (hard) {
    return (
      <section>
        <p className="lead">Hard day. Only the 15 minutes of reading counts. Your plan is hidden, not deleted.</p>
        <button className="btn" onClick={() => personal.change(day, { hard: false })}>Show the full plan</button>
      </section>
    );
  }
  return (
    <section>
      {!blocks.length && usual.length > 0 && <button className="main wide" onClick={() => add(usual.map(b => newTask({ ...b })), true)}>Add my usual {plan.dayType} day ({usual.length} tasks)</button>}
      {!blocks.length && !usual.length && <p>No usual {plan.dayType} day saved yet. Save one from Today in the full app and it becomes one tap here.</p>}
      <ul className="list">
        {tasks.map(b => (
          <PlanRow key={b.id} block={b} change={patch => save("dailyPlans", "task", { day, init: plan, id: b.id, patch })} remove={() => save("dailyPlans", "removeTask", { day, init: plan, id: b.id })} />
        ))}
      </ul>
      {plan.finalized ? <p>Today's list is finalized, so nothing more can be added. Times can still be changed.</p> : (
        <>
          {week.length > 0 && (
            <>
              <h2>From this week's tasks</h2>
              <div className="chips">{week.map(t => <button key={t.id} onClick={() => addOne({ label: t.text, fromWeeklyTaskId: t.id })}><Plus size={15} /> {t.text}</button>)}</div>
            </>
          )}
          <h2>Add a task</h2>
          <form onSubmit={e => { e.preventDefault(); if (text.trim()) { addOne({ label: text.trim(), area }); setText(""); } }}>
            <Chips label="Area" options={Object.values(AREAS)} value={AREAS[area]} onChange={v => v && setArea(Object.keys(AREAS).find(k => AREAS[k] === v))} />
            <div className="addrow"><input aria-label="Task name" placeholder="Task" value={text} onChange={e => setText(e.target.value)} /><button className="btn" disabled={!text.trim()}>Add</button></div>
          </form>
        </>
      )}
      {tasks.length > 0 && (
        <div className="after">
          {!plan.finalized && <button className="btn ghost wide" onClick={() => save("dailyPlans", "plan", { day, init: plan, patch: { finalized: true, dayConfirmed: true } })}><Lock size={18} /> Finalize today</button>}
          {!plan.finalized && <small>No more tasks can be added after this. Times can still be changed.</small>}
          <CalendarButton day={day} blocks={tasks} save={save} init={plan} />
        </div>
      )}
      {personal.days && <button className="quiet" onClick={() => personal.change(day, { hard: true })}>Make it a hard day</button>}
    </section>
  );
}

function TaskRow({ block, change }) {
  const [open, setOpen] = useState("");
  const toggle = part => setOpen(o => (o === part ? "" : part));
  return (
    <li className="task">
      <div>
        <button className="tick" aria-pressed={!!block.done} disabled={block.skipped} aria-label={`Done: ${block.label}`} onClick={() => change({ done: !block.done })}><i>{block.done && <Check size={18} strokeWidth={3} />}</i></button>
        <button className="name" aria-expanded={open === "note"} onClick={() => toggle("note")}>{block.label}{block.skipped ? <small>Skipped: {block.skipReason}</small> : block.journal ? <small>{block.journal}</small> : <small>{block.time}, tap to add a note</small>}</button>
        {block.skipped ? <button className="text" onClick={() => change({ skipped: false, skipReason: "" })}>Undo</button>
          : !block.done && <button className="text" aria-expanded={open === "skip"} onClick={() => toggle("skip")}>Skip</button>}
      </div>
      {open === "skip" && !block.skipped && <div className="chips" role="group" aria-label="Reason for skipping">{SKIP_REASONS.map(r => <button key={r} onClick={() => { change({ skipped: true, skipReason: r }); setOpen(""); }}>{r}</button>)}</div>}
      {open === "note" && <input autoFocus aria-label={`Note for ${block.label}`} placeholder="What did you actually do?" value={block.journal || ""} onChange={e => change({ journal: e.target.value })} />}
    </li>
  );
}

export function TasksStep({ db, save, personal, day }) {
  const plan = planOf(db, day), blocks = (plan.blocks || []).filter(b => b.type !== "break");
  const week = weekDates(day)[0], weekly = db.weeklyPlanner[week]?.tasks || [];
  const hard = !!personal.days?.[day]?.hard;
  return (
    <section>
      <Reading personal={personal} day={day} />
      {hard ? <p>Hard day: only the reading counts.</p> : blocks.length ? (
        <ul className="list">{blocks.map(b => <TaskRow key={b.id} block={b} change={patch => save("dailyPlans", "task", { day, init: plan, id: b.id, patch })} />)}</ul>
      ) : <p>Nothing was planned for this day.</p>}
      {weekly.some(t => t.status !== "skipped") && (
        <>
          <h2>This week's tasks</h2>
          <ul className="list">
            {weekly.filter(t => t.status !== "skipped").map(t => {
              const on = t.status === "completed";
              return <li key={t.id} className="task"><div><button className="tick" aria-pressed={on} aria-label={`Done this week: ${t.text}`} onClick={() => save("weeklyPlanner", "weekTask", { week, id: t.id, status: on ? "pending" : "completed" })}><i>{on && <Check size={18} strokeWidth={3} />}</i></button><span className="name">{t.text}</span></div></li>;
            })}
          </ul>
        </>
      )}
    </section>
  );
}

// Only today can be ticked, as in the web app.
export function HabitsStep({ db, save, day }) {
  const today = () => dayFor("morning", new Date());
  const [late, setLate] = useState(day !== today());
  return (
    <section>
      {!db.habits.length && <p>No habits yet. Add them from Habits in the full app, and they will show here to tick.</p>}
      {late && db.habits.length > 0 && <p>It's past midnight. Habits can only be ticked on the day itself, so these are locked.</p>}
      <ul className="list">
        {db.habits.map(h => {
          const on = (h.done || []).includes(day), streak = streakOf(h, day).text;
          return (
            <li key={h.id}>
              <button className="bigtick" aria-pressed={on} disabled={late} onClick={() => (day === today() ? save("habits", "habit", { id: h.id, day, on: !on }) : setLate(true))}>
                <i>{on && <Check size={18} strokeWidth={3} />}</i><span><b>{h.name}</b>{streak || (goalOf(h) === 7 ? "Every day" : `${goalOf(h)} days a week`)}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function StudyForm({ db, kind, onAdd }) {
  const def = STUDY[kind], rows = db[def.key], last = rows.at(-1) || {};
  const hasSubject = def.fields.includes("subject");
  // Starts from the last entry, as the next class or chapter is usually the same subject.
  const [f, setF] = useState(() => ({
    ...(hasSubject && last.gsPaper && last.subject ? { gsPaper: last.gsPaper, subject: last.subject } : def.fields.includes("paper") ? { gsPaper: "GS1" } : {}),
    ...(kind === "class" ? { classNumber: nextClassNumber(rows, last.subject) } : {}),
    ...(kind === "ncert" ? { book: last.book || "" } : kind === "book" ? { bookName: last.bookName || "" } : {}),
  }));
  const set = patch => setF(prev => ({ ...prev, ...patch }));
  return (
    <form onSubmit={e => { e.preventDefault(); onAdd(f); }}>
      {def.fields.map(field => {
        if (field === "paper") return <Chips key="paper" label="GS paper" options={Object.keys(GS_PAPER_SHORT_TO_LONG)} value={f.gsPaper} onChange={gsPaper => gsPaper && set({ gsPaper })} />;
        if (field === "subject") {
          return (
            <label key="subject">Subject
              <select value={f.subject ? `${f.gsPaper}|${f.subject}` : ""} onChange={e => {
                const [gsPaper, ...rest] = e.target.value.split("|"), subject = rest.join("|");
                set({ gsPaper, subject, ...(kind === "class" ? { classNumber: nextClassNumber(rows, subject) } : {}) });
              }}>
                <option value="">Choose a subject</option>
                {subjectOptions(db.syllabus).map(p => <optgroup key={p.paper} label={p.paper}>{p.subjects.map(s => <option key={s} value={`${p.paper}|${s}`}>{s}</option>)}</optgroup>)}
              </select>
            </label>
          );
        }
        const [key, label, mode] = field;
        return <label key={key}>{label}<input inputMode={mode} value={f[key] || ""} onChange={e => set({ [key]: e.target.value })} /></label>;
      })}
      <button className="btn" disabled={!(f[def.needs] || "").trim()}>Add {def.label.toLowerCase().replace("gs ", "GS ").replace("ncert", "NCERT").replace("tamil", "Tamil")}</button>
    </form>
  );
}

export function StudyStep({ db, save, day }) {
  const [kind, setKind] = useState("");
  const added = Object.values(STUDY).flatMap(def => db[def.key].filter(r => r.date === day).map(r => ({ def, r })));
  return (
    <section>
      <div className="chips" role="group" aria-label="What to add">{Object.entries(STUDY).map(([id, def]) => <button key={id} aria-pressed={kind === id} onClick={() => setKind(kind === id ? "" : id)}>{def.label}</button>)}</div>
      {kind && <StudyForm key={kind} db={db} kind={kind} onAdd={f => { save(STUDY[kind].key, "addRow", { row: studyRow(kind, f, day, uid()) }); setKind(""); }} />}
      {added.length > 0 && <><h2>Logged for this day</h2><ul className="list">{added.map(({ def, r }) => <li key={r.id}><span><small>{def.label}</small>{def.show(r) || "No details"}</span></li>)}</ul></>}
      <p className="hint">Just the basics here. Add topics and PDFs in your weekly review.</p>
    </section>
  );
}

export function BodyStep({ db, save, day }) {
  const [h, setHealth] = useHealth(db, save, day);
  const [activity, setActivity] = useState(""), [minutes, setMinutes] = useState(""), [mood, setMood] = useState("");
  const logged = db.mentalLog.filter(r => r.date === day);
  function add() {
    save("mentalLog", "addRow", { row: { id: uid(), history: [], date: day, activity, minutes, mood, notes: "" } });
    setActivity(""); setMinutes(""); setMood("");
  }
  return (
    <section>
      <Stepper label="Exercise" unit="min" value={h.exerciseMinutes} first={30} by={10} max={300} onChange={exerciseMinutes => setHealth({ exerciseMinutes })} />
      {num(h.exerciseMinutes) > 0 && <Chips label="Exercise" options={["Walk", "Gym", "Yoga", "Run", "Sport"]} value={h.exercise} onChange={exercise => setHealth({ exercise })} />}
      <Stepper label="Screen time" unit="hours" value={h.screenTime} first={3} by={0.5} max={24} onChange={screenTime => setHealth({ screenTime })} />
      <h2>Energy today</h2>
      <Chips label="Energy" options={ENERGY_LEVELS} value={h.energy} onChange={energy => setHealth({ energy })} />
      <h2>Did something for your mind?</h2>
      <Chips label="Activity" options={MENTAL_ACTIVITIES} value={activity} onChange={setActivity} />
      {activity && (
        <div className="panel">
          <Stepper label="Time" unit="min" value={minutes} first={10} by={5} max={300} onChange={setMinutes} />
          <h2>How you felt after</h2>
          <Chips label="How you felt after" options={MOODS} value={mood} onChange={setMood} />
          <button className="btn" onClick={add}>Add {activity.toLowerCase()}</button>
        </div>
      )}
      {logged.length > 0 && <ul className="list">{logged.map(r => <li key={r.id}><span>{r.activity}{r.minutes && `, ${r.minutes} min`}{r.mood && <small>Felt {r.mood.toLowerCase()} after</small>}</span></li>)}</ul>}
    </section>
  );
}

export function MoneyStep({ db, save, day }) {
  const [amount, setAmount] = useState(""), [what, setWhat] = useState(""), [category, setCategory] = useState("");
  const rows = db.expenses.filter(e => e.date === day);
  const ok = /^\d+(\.\d{1,2})?$/.test(amount.trim()) && num(amount) > 0 && category;
  function add(e) {
    e.preventDefault();
    if (!ok) return;
    save("expenses", "addRow", { row: { id: uid(), history: [], date: day, what: what.trim(), category, amount: amount.trim(), notes: "" } });
    setAmount(""); setWhat(""); setCategory("");
  }
  return (
    <section>
      <form onSubmit={add}>
        <label className="money">Amount<span>₹<input inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} placeholder="0" /></span></label>
        <Chips label="Category" options={EXPENSE_CATEGORIES} value={category} onChange={setCategory} />
        <div className="addrow"><input aria-label="Spent on" placeholder="Spent on (optional)" value={what} onChange={e => setWhat(e.target.value)} /><button className="btn" disabled={!ok}>Add</button></div>
      </form>
      {rows.length > 0 && (
        <>
          <h2>{rupees(rows.reduce((t, r) => t + num(r.amount), 0))} this day</h2>
          <ul className="list">{rows.map(r => <li key={r.id}><span>{r.what || r.category}{r.what && <small>{r.category}</small>}</span><b>{rupees(num(r.amount))}</b><button className="icon" aria-label={`Remove ${r.what || r.category}`} onClick={() => save("expenses", "removeRow", { id: r.id })}><X size={18} /></button></li>)}</ul>
        </>
      )}
      <p className="hint">Leave out loan EMIs and wedding costs. They have their own tabs in the full app.</p>
    </section>
  );
}

export function DiaryStep({ personal, day, mode }) {
  if (!personal.days) return <section><p>{personal.failed ? "Could not load your journal." : "Loading your journal…"}</p>{personal.failed && <button className="btn" onClick={personal.load}>Try again</button>}</section>;
  if (!personal.unlocked) return <section><p>Optional. Press Finish to leave it for today.</p><DiaryGate personal={personal} /></section>;
  const row = personal.days[day] || {};
  if (row.sealed) return <section><p role="alert">This entry could not be opened. It is still saved.</p></section>;
  return (
    <section>
      {DIARY_FIELDS.filter(([k]) => (k === "intention") === (mode === "morning")).map(([k, label]) => (
        <DiaryBox key={k} label={label} rows={mode === "morning" ? 4 : 2} value={row[k]} onChange={v => personal.change(day, { [k]: v })} />
      ))}
    </section>
  );
}
