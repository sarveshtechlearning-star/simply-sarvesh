// Everything the phone app can save. Pure. Each entry is plain data, so it can
// wait on the phone while there is no signal, and applying one twice changes
// nothing the second time.
import { GS_PAPER_SHORT_TO_LONG } from "../options.js";

export const PHONE_DEFAULTS = {
  settings: {}, syllabus: [], usualDays: {}, // read only on the phone
  dailyPlans: {}, weeklyPlanner: {}, habits: [], healthLog: [], mentalLog: [], expenses: [],
  classes: [], ncert: [], standardBooks: [], answerWriting: [], tamilReading: [], tamilWriting: [], currentAffairs: [], aiLearning: [],
};

const editPlan = (plans, { day, init }, edit) => {
  const plan = plans[day] || init, next = edit(plan);
  return next === plan && plans[day] ? plans : { ...plans, [day]: next };
};
const KINDS = {
  plan: (v, e) => editPlan(v, e, p => ({ ...p, ...e.patch })),
  addTasks: (v, e) => editPlan(v, e, p => {
    const have = p.blocks || [], fresh = e.blocks.filter(b => !have.some(h => h.id === b.id));
    return !fresh.length || (e.onlyIfEmpty && have.length) ? p : { ...p, blocks: [...have, ...fresh] };
  }),
  task: (v, e) => editPlan(v, e, p => ({ ...p, blocks: p.blocks.map(b => (b.id === e.id ? { ...b, ...e.patch } : b)) })),
  removeTask: (v, e) => editPlan(v, e, p => ({ ...p, blocks: p.blocks.filter(b => b.id !== e.id) })),
  weekTask: (v, e) => (v[e.week] ? { ...v, [e.week]: { ...v[e.week], tasks: v[e.week].tasks.map(t => (t.id === e.id ? { ...t, status: e.status } : t)) } } : v),
  habit: (v, e) => v.map(h => {
    const done = h.done || [];
    if (h.id !== e.id || done.includes(e.day) === e.on) return h;
    return { ...h, done: e.on ? [...done, e.day].sort() : done.filter(d => d !== e.day) };
  }),
  // One row a day: fills in that day's row, or starts it.
  dayRow: (v, e) => {
    const row = v.findLast(r => r.date === e.day);
    return row ? v.map(r => (r === row ? { ...r, ...e.patch } : r)) : [...v, { ...e.blank, ...e.patch, date: e.day }];
  },
  addRow: (v, e) => (v.some(r => r.id === e.row.id) ? v : [...v, e.row]),
  removeRow: (v, e) => (v.some(r => r.id === e.id) ? v.filter(r => r.id !== e.id) : v),
};
export const applyEntry = (value, entry) => KINDS[entry.kind](value, entry);

// Evening entries made just after midnight belong to the day that just ended.
const LATE = 4, EVENING = 15;
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const usualMode = now => (now.getHours() >= LATE && now.getHours() < EVENING ? "morning" : "evening");
export const dayFor = (mode, now) => iso(mode === "evening" && now.getHours() < LATE ? new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1) : now);

// Subjects on the Syllabus with their GS paper, as the web app's rows store them.
export function subjectOptions(syllabus) {
  const papers = Object.entries(GS_PAPER_SHORT_TO_LONG).map(([short, long]) => ({
    paper: short, subjects: [...new Set(syllabus.filter(s => s.gsPaper === long && s.subject).map(s => s.subject))].sort(),
  }));
  return papers.filter(p => p.subjects.length);
}
export function nextClassNumber(classes, subject) {
  const last = Math.max(0, ...classes.filter(c => c.subject === subject).map(c => Number(c.classNumber) || 0));
  return last ? String(last + 1) : "";
}

// What the evening "What did you study?" step can add. `row` gives the same
// shape as the web app's own new row; topics, PDFs and marks are left for the
// weekly review there. Nothing is marked Completed, as that needs a PDF.
const subjectOf = f => ({ gsPaper: f.gsPaper || "", subject: f.subject || "" });
export const STUDY = {
  class: { label: "Class", key: "classes", fields: ["subject", ["classNumber", "Class number", "numeric"]], needs: "subject",
    row: f => ({ ...subjectOf(f), classNumber: f.classNumber || "", microtopics: [], eta: "", status: "In Progress", driveFile: null }), show: r => `${r.subject}${r.classNumber ? `, class ${r.classNumber}` : ""}` },
  ncert: { label: "NCERT", key: "ncert", fields: ["subject", ["book", "Book"], ["chapter", "Chapter"]], needs: "subject",
    row: f => ({ ...subjectOf(f), microtopics: [], book: f.book || "", chapter: f.chapter || "", driveFile: null }), show: r => [r.book || r.subject, r.chapter].filter(Boolean).join(", ") },
  book: { label: "Standard book", key: "standardBooks", fields: ["subject", ["bookName", "Book"], ["chapter", "Chapter"]], needs: "subject",
    row: f => ({ bookName: f.bookName || "", ...subjectOf(f), chapter: f.chapter || "", microtopics: [], pages: "", driveFile: null }), show: r => [r.bookName || r.subject, r.chapter].filter(Boolean).join(", ") },
  answer: { label: "GS answer", key: "answerWriting", fields: ["paper", ["question", "Question"]], needs: "question",
    row: f => ({ gsPaper: f.gsPaper || "GS1", subjects: [], microtopics: [], question: f.question, wordLimit: 150, answer: "", status: "In Progress", selfScore: "", improvementNotes: "", driveFile: null }), show: r => `${r.gsPaper}: ${r.question}` },
  tamilRead: { label: "Tamil reading", key: "tamilReading", fields: [["source", "What you read"], ["notes", "What you learned (optional)"]], needs: "source",
    row: f => ({ topic: "", source: f.source, notes: f.notes || "", driveFile: null }), show: r => r.source },
  tamilWrite: { label: "Tamil answer", key: "tamilWriting", fields: [["question", "Question"]], needs: "question",
    row: f => ({ topic: "", question: f.question, wordLimit: 150, answerWritten: "", selfEvaluation: "", marksScored: "", marksMax: "", status: "In Progress", driveFile: null }), show: r => r.question },
  news: { label: "Current affairs", key: "currentAffairs", fields: [["title", "Headline or topic"]], needs: "title",
    row: f => ({ title: f.title, source: "The Hindu", subject: "", subtopic: "", microtopic: "", relevantSyllabusTopic: "", notes: "", driveFile: null, syllabusId: null }), show: r => r.title },
  tech: { label: "Tech learning", key: "aiLearning", fields: [["topic", "Topic"], ["duration", "Minutes", "numeric"]], needs: "topic",
    row: f => ({ topic: f.topic, duration: f.duration || "", status: "In Progress", notes: "", driveFile: null }), show: r => r.topic },
};
export const studyRow = (kind, fields, day, id) => ({ id, history: [], date: day, ...STUDY[kind].row(fields) });
