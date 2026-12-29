// Works out what a JSON export would change, before anything is saved. Pure.
// Import only ever adds or, when asked, replaces: it never removes anything.
import { DIARY_FIELDS } from "./routine.js";

const isObj = v => !!v && typeof v === "object" && !Array.isArray(v);
const isBlank = v => v === undefined || v === null || v === "";
// Supabase reorders an object's keys, so compare without regard to order.
const canon = v => Array.isArray(v) ? v.map(canon)
  : isObj(v) ? Object.fromEntries(Object.keys(v).sort().map(k => [k, canon(v[k])])) : v;
const text = v => JSON.stringify(canon(v));
const same = (a, b) => text(a) === text(b);

// The only record fields that hold more than plain text or a number. Anything
// else nested would crash the table that shows it.
const LISTS = ["history", "microtopics", "subjects", "prepayments", "done"];
const validRow = r => isObj(r) && (isBlank(r.id) || typeof r.id === "string") && Object.entries(r).every(([k, v]) =>
  LISTS.includes(k) ? Array.isArray(v) : k === "driveFile" || v === null || typeof v !== "object");

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const KEYED = {
  dailyPlans: { key: DAY, valid: v => isObj(v) && Array.isArray(v.blocks) && v.blocks.every(isObj), empty: v => !v.blocks?.length },
  dailyReviews: { key: DAY, valid: isObj },
  weeklyReviews: { key: DAY, valid: isObj },
  weeklyPlanner: { key: DAY, valid: v => isObj(v) && Array.isArray(v.tasks) && v.tasks.every(isObj), empty: v => !v.tasks?.length },
  usualDays: { key: /^(?!__proto__$)/, valid: v => Array.isArray(v) && v.every(isObj), empty: v => !v.length },
  financePlan: { key: /^(?!__proto__$)/, valid: v => v === null || typeof v !== "object" },
};
// Drive folder ids stay out: a Reset clears them on purpose.
const SETTINGS = ["wakeTimeDefault", "sleepTime", "totalClassesBySubject"];

export function parseExport(json, keys) {
  let data;
  try { data = JSON.parse(json); } catch { throw new Error("This file is not valid JSON. Please choose the file from “Export all as JSON”."); }
  if (!isObj(data) || ![...keys, "personalDays"].some(k => Object.hasOwn(data, k))) {
    throw new Error("This file has none of this app's sections in it. Please choose the file from “Export all as JSON”.");
  }
  return data;
}

const pathOf = r => ["subject", "topic", "subtopic", "microtopic"].map(k => String(r[k] || "").trim().toLowerCase()).join("|");
const counts = () => ({ added: 0, differs: 0, same: 0, invalid: 0 });

function mergeRows(key, current, incoming, replace, newId) {
  const out = [...current], c = counts();
  const byId = new Map(current.map((r, i) => [r.id, i]));
  const other = new Map(); // the same syllabus path, or the same topic's revision marks, under another id
  const otherKey = r => (key === "syllabus" ? pathOf(r) : key === "reading" ? r.syllabusId : null);
  current.forEach((r, i) => { const k = otherKey(r); if (k && !other.has(k)) other.set(k, i); });
  const bare = ({ id, history, ...rest }) => text(rest);
  const contents = incoming.some(r => isObj(r) && isBlank(r.id)) ? new Set(current.map(bare)) : null;
  const seen = new Set();
  incoming.forEach(row => {
    if (!validRow(row)) { c.invalid++; return; }
    if (isBlank(row.id)) {
      if (contents.has(bare(row))) { c.same++; return; }
    } else if (seen.has(row.id)) { c.same++; return; }
    seen.add(row.id);
    const at = isBlank(row.id) ? undefined : byId.get(row.id) ?? other.get(otherKey(row));
    if (at === undefined) {
      out.push({ ...row, id: row.id || newId(), history: row.history || [] });
      c.added++;
      return;
    }
    const next = { ...row, id: current[at].id };
    if (same(next, current[at])) { c.same++; return; }
    c.differs++;
    if (replace) out[at] = next;
  });
  return { value: out, ...c };
}

function mergeKeyed(rule, current, incoming, replace) {
  const out = { ...current }, c = counts();
  Object.entries(incoming).forEach(([k, v]) => {
    if (!rule.key.test(k) || !rule.valid(v)) { c.invalid++; return; }
    if (isBlank(v)) return;
    const mine = Object.hasOwn(current, k) ? current[k] : undefined;
    if (same(mine, v)) c.same++;
    else if (isBlank(mine) || (rule.empty?.(mine) && !rule.empty(v))) { out[k] = v; c.added++; }
    else { c.differs++; if (replace) out[k] = v; }
  });
  return { value: out, ...c };
}

function mergeSettings(current, incoming, replace) {
  const simple = { key: KEYED.financePlan.key, valid: KEYED.financePlan.valid };
  const picked = Object.fromEntries(SETTINGS.filter(k => k !== "totalClassesBySubject" && k in incoming).map(k => [k, incoming[k]]));
  const base = mergeKeyed(simple, current, picked, replace);
  const totals = mergeKeyed(simple, current.totalClassesBySubject || {}, isObj(incoming.totalClassesBySubject) ? incoming.totalClassesBySubject : {}, replace);
  // Subjects are only ever added: one missing here hides its classes on the Dashboard.
  const subjects = current.subjects || [];
  const extra = [...new Set(Array.isArray(incoming.subjects) ? incoming.subjects : [])].filter(s => typeof s === "string" && s && !subjects.includes(s));
  const sum = k => base[k] + totals[k];
  return {
    value: { ...base.value, totalClassesBySubject: totals.value, subjects: [...subjects, ...extra] },
    added: sum("added") + extra.length, differs: sum("differs"), same: sum("same"), invalid: sum("invalid"),
  };
}

// One entry per section found in the file: { key, value, added, differs, same, invalid }.
// `relinked` means records now point at syllabus rows that were already here.
export function planImport(db, data, keys, { replace = false, newId }) {
  // A new account has the same starter syllabus under other ids. Point the
  // file's records at the rows already here instead of adding every topic twice.
  const ids = new Map();
  if (Array.isArray(data.syllabus)) {
    const have = new Set(db.syllabus.map(r => r.id)), byPath = new Map();
    db.syllabus.forEach(r => { if (!byPath.has(pathOf(r))) byPath.set(pathOf(r), r.id); });
    data.syllabus.filter(validRow).forEach(r => {
      if (r.id && !have.has(r.id) && byPath.has(pathOf(r))) ids.set(r.id, byPath.get(pathOf(r)));
    });
  }
  const relink = r => (!ids.size || !validRow(r) ? r : {
    ...r,
    ...(ids.has(r.syllabusId) && { syllabusId: ids.get(r.syllabusId) }),
    ...(r.microtopics && { microtopics: r.microtopics.map(m => ids.get(m) ?? m) }),
  });
  const sections = keys.filter(k => Object.hasOwn(data, k)).map(key => {
    const mine = db[key], theirs = data[key];
    if (Array.isArray(mine) !== Array.isArray(theirs) || !theirs || typeof theirs !== "object") return { key, value: mine, ...counts(), invalid: 1 };
    if (Array.isArray(mine)) return { key, ...mergeRows(key, mine, key === "syllabus" ? theirs : theirs.map(relink), replace, newId) };
    return { key, ...(key === "settings" ? mergeSettings(mine, theirs, replace) : mergeKeyed(KEYED[key], mine, theirs, replace)) };
  });
  return { sections, relinked: ids.size > 0 };
}

// Personal days, as patches for `personal.change`. Diary words already written
// are never replaced, whatever `replace` says.
export function planDays(days, incoming, { unlocked, replace = false }) {
  const c = counts(), flags = [], diary = [];
  let locked = 0, wordsKept = 0;
  Object.entries(isObj(incoming) ? incoming : {}).forEach(([day, row]) => {
    if (!DAY.test(day) || !isObj(row)) { c.invalid++; return; }
    const mine = days[day] || {}, set = {}, words = {};
    let differs = false, clash = false;
    ["kept", "hard"].forEach(k => {
      if (typeof row[k] !== "boolean" || row[k] === mine[k]) return;
      if (mine[k] === undefined) { if (row[k]) set[k] = true; return; }
      differs = true;
      if (replace) set[k] = row[k];
    });
    const written = DIARY_FIELDS.map(([k]) => k).filter(k => typeof row[k] === "string" && row[k].trim());
    if (written.length && (!unlocked || mine.sealed)) locked++;
    else written.forEach(k => { if (!(mine[k] || "").trim()) words[k] = row[k]; else if (mine[k] !== row[k]) clash = true; });
    if (clash) wordsKept++;
    if (Object.keys(set).length) flags.push([day, set]);
    if (Object.keys(words).length) diary.push([day, words]);
    if (differs) c.differs++;
    else if (Object.keys(set).length || Object.keys(words).length) c.added++;
    else if (!clash && !(written.length && (!unlocked || mine.sealed))) c.same++;
  });
  return { ...c, locked, wordsKept, patches: [...flags, ...diary] };
}
