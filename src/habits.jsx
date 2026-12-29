import React, { useState } from "react";
import { Check, ChevronLeft, ChevronRight, Plus, Trash2 } from "lucide-react";
import { doneInWeek, goalOf, shiftDay, streakOf, toggleDay } from "./habits.js";
import { weekDates } from "./routine.js";

const GOALS = [7, 6, 5, 4, 3, 2, 1];
const goalText = n => (n === 7 ? "Every day" : `${n} day${n === 1 ? "" : "s"} a week`);
const format = (iso, options) => new Date(`${iso}T00:00`).toLocaleDateString("en-IN", options);

function GoalSelect({ value, onChange, label }) {
  return (
    <select className="ucc-select" style={{ width: "auto" }} aria-label={label} value={value} onChange={e => onChange(e.target.value)}>
      {GOALS.map(n => <option key={n} value={n}>{goalText(n)}</option>)}
    </select>
  );
}

// Only today can be ticked, and a habit's name and goal are fixed once added,
// both at Sarvesh's request. Deleting is the only way to change a habit.
export function HabitsTab({ db, updateSlice, todayISO, uid }) {
  const today = todayISO();
  const [day, setDay] = useState(today);
  const [name, setName] = useState("");
  const [goal, setGoal] = useState("7");
  const habits = db.habits, week = weekDates(day), thisWeek = week.includes(today);

  function tick(id, d) {
    const now = todayISO();
    if (d !== now) { setDay(now); return; } // the page was left open past midnight
    updateSlice("habits", prev => prev.map(h => (h.id === id ? toggleDay(h, d) : h)));
  }

  function add(e) {
    e.preventDefault();
    if (!name.trim()) return;
    if (!window.confirm(`Add "${name.trim()}", ${goalText(Number(goal)).toLowerCase()}? You can't change the name or goal after this.`)) return;
    updateSlice("habits", prev => [...prev, { id: uid(), name: name.trim(), goal, done: [] }]);
    setName(""); setGoal("7");
  }
  function remove(habit) {
    if (window.confirm(`Delete "${habit.name || "this habit"}" and all its ticks? This cannot be undone.`)) updateSlice("habits", prev => prev.filter(h => h.id !== habit.id));
  }

  return (
    <div>
      {habits.length > 0 && (
        <div className="ucc-statgrid" style={{ marginBottom: 16 }}>
          <div className="ucc-stat"><div className="n">{habits.filter(h => (h.done || []).includes(today)).length} of {habits.length}</div><div className="l">Done today</div></div>
          <div className="ucc-stat"><div className="n">{habits.filter(h => doneInWeek(h, today) >= goalOf(h)).length} of {habits.length}</div><div className="l">Goals met this week</div></div>
        </div>
      )}
      <div className="ucc-card">
        <h3>My habits</h3>
        {habits.length > 0 && (
          <div className="ucc-flex wrap" style={{ marginBottom: 8 }}>
            <button className="ucc-btn" aria-label="Previous week" onClick={() => setDay(d => shiftDay(d, -7))}><ChevronLeft size={16} /></button>
            <strong>{format(week[0], { day: "numeric", month: "short" })} to {format(week[6], { day: "numeric", month: "short", year: "numeric" })}</strong>
            <button className="ucc-btn" aria-label="Next week" disabled={thisWeek} onClick={() => setDay(d => shiftDay(d, 7))}><ChevronRight size={16} /></button>
            {!thisWeek && <button className="ucc-btn" onClick={() => setDay(today)}>This week</button>}
          </div>
        )}
        {habits.length === 0 && <p>Add your first habit below. Starting with one or two makes it easier to keep going.</p>}
        {habits.length > 0 && <p className="ucc-tiny" style={{ margin: 0 }}>You can only tick today. Past days are locked.</p>}
        <ul className="ucc-habits">
          {habits.map(h => {
            const count = week.filter(d => (h.done || []).includes(d)).length, target = goalOf(h), streak = streakOf(h, today).text;
            return (
              <li key={h.id}>
                <div className="who">
                  <strong>{h.name}</strong><span>{goalText(target)}</span>
                </div>
                <div className="days">
                  {week.map(d => {
                    const on = (h.done || []).includes(d);
                    return (
                      <button key={d} className={`${on ? "on" : ""}${d > today ? " later" : ""}`} disabled={d !== today} aria-pressed={on} aria-current={d === today ? "date" : undefined}
                        aria-label={`${h.name}, ${format(d, { weekday: "long", day: "numeric", month: "long" })}`} onClick={() => tick(h.id, d)}>
                        <span>{format(d, { weekday: "short" })}</span><i>{on ? <Check size={17} strokeWidth={3} /> : Number(d.slice(8))}</i>
                      </button>
                    );
                  })}
                </div>
                <div className="sum">
                  <strong>{count} of {target}{count >= target ? ", goal met" : ""}</strong>
                  {streak && <span>{streak}</span>}
                </div>
                <button className="ucc-btn ghost" aria-label={`Delete ${h.name}`} onClick={() => remove(h)}><Trash2 size={15} /></button>
              </li>
            );
          })}
        </ul>
        <form className="ucc-flex wrap" style={{ marginTop: 14 }} onSubmit={add}>
          <input className="ucc-input" style={{ flex: "1 1 200px", maxWidth: 340 }} aria-label="New habit" placeholder="New habit, like drink water" value={name} onChange={e => setName(e.target.value)} />
          <GoalSelect label="Goal for the new habit" value={goal} onChange={setGoal} />
          <button className="ucc-btn" disabled={!name.trim()}><Plus size={14} /> Add habit</button>
        </form>
      </div>
    </div>
  );
}
