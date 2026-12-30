// Habit sums. Pure. A habit is { id, name, goal, done }: `goal` is days a week
// (1-7) and `done` is a list of "YYYY-MM-DD" days. Nothing here is stored.
import { weekDates } from "./routine.js";

export function shiftDay(iso, n) {
  const [y, m, d] = iso.split("-").map(Number), t = new Date(y, m - 1, d + n);
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`;
}
export const GOALS = [7, 6, 5, 4, 3, 2, 1];
export const goalText = n => (n === 7 ? "Every day" : `${n} day${n === 1 ? "" : "s"} a week`);
export const addHabitQuestion = (name, goal) => `Add "${name}", ${goalText(Number(goal)).toLowerCase()}? You can't change the name or goal after this.`;
export const goalOf = habit => Math.min(7, Math.max(1, Math.round(Number(habit.goal)) || 7));
export const toggleDay = (habit, day) => {
  const done = habit.done || [];
  return { ...habit, done: done.includes(day) ? done.filter(d => d !== day) : [...done, day].sort() };
};
export const doneInWeek = (habit, day) => weekDates(day).filter(d => (habit.done || []).includes(d)).length;

// Every-day habits count days in a row; others count weeks that met the goal.
// Today, or this week, is not over yet, so it can add to a run but never end it.
export function streakOf(habit, today) {
  const done = new Set(habit.done || []), goal = goalOf(habit);
  const daily = goal === 7, step = daily ? 1 : 7;
  const met = day => (daily ? done.has(day) : weekDates(day).filter(d => done.has(d)).length >= goal);
  let day = met(today) ? today : shiftDay(today, -step), count = 0;
  while (met(day)) { count++; day = shiftDay(day, -step); }
  const unit = daily ? "day" : "week";
  return { count, text: count ? `${count} ${unit}${count === 1 ? "" : "s"} in a row` : "" };
}
