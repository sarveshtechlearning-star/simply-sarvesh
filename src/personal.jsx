import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Camera, Check, ChevronLeft, ChevronRight, Lock } from "lucide-react";
import { supabase } from "./supabaseClient.js";
import { createSaver } from "./saver.js";
import { addToDiary, dayCounts, DIARY_FIELDS, hasDiary, weekDates } from "./routine.js";
import { changeLock, cleanPassphrase, createLock, hintGivesAway, MIN_PASSPHRASE, openDay, openLock, sealDay } from "./diaryLock.js";
import { MAX_PHOTOS, readDiaryPhotos } from "./diaryPhoto.js";

/* Personal days: the daily minimum, "hard day" and the diary. Stored one row
   per day in `planner_days`, not in kv_store, so diary text never loads or
   saves along with the study trackers. No AI feature reads this data; the one
   AI step (readDiaryPhotos) only ever sees a photo you pick, never the diary.

   Diary text is encrypted here before it is saved (diaryLock.js). In `days` a
   locked day holds `sealed`; once unlocked it holds the four boxes. The
   passphrase-locked key is the kv_store row `diaryLock`, which is not one of
   the app's STORAGE_KEYS, so no reset or tracker save ever touches it: losing
   that row would lose the diary. */
const LOCK_KEY = "diaryLock";
const IDLE_LOCK_MS = 10 * 60 * 1000;
const mapDays = async (days, fn) => Object.fromEntries(await Promise.all(Object.entries(days).map(async ([d, row]) => [d, await fn(d, row)])));

export function usePersonalDays(userId) {
  const [days, setDays] = useState(null);
  const [failed, setFailed] = useState(false);
  const [status, setStatus] = useState("saved");
  const [lock, setLock] = useState(null); // the saved lock, or null when none is set
  const [unlocked, setUnlocked] = useState(false);
  const ref = useRef(null);
  const keyRef = useRef(null);

  const saver = useMemo(() => createSaver(async (day, value) => {
    const data = keyRef.current ? await sealDay(day, value, keyRef.current) : value;
    const { error } = await supabase.from("planner_days")
      .upsert({ user_id: userId, day, data, updated_at: new Date().toISOString() }, { onConflict: "user_id,day" });
    if (error) throw error;
  }, setStatus), [userId]);

  const fetchLock = useCallback(async () => {
    const { data, error } = await supabase.from("kv_store").select("value").eq("user_id", userId).eq("key", LOCK_KEY);
    if (error) throw error;
    return data[0]?.value || null;
  }, [userId]);

  const load = useCallback(async () => {
    try {
      const savedLock = await fetchLock();
      const rows = [];
      for (let from = 0; ; from += 1000) {
        const { data, error } = await supabase.from("planner_days").select("day,data").eq("user_id", userId).order("day").range(from, from + 999);
        if (error) throw error;
        rows.push(...data);
        if (data.length < 1000) break;
      }
      const raw = Object.fromEntries(rows.map(r => [r.day, r.data]));
      let key, next;
      do { // again if it was locked or unlocked meanwhile
        key = keyRef.current;
        next = key ? await mapDays(raw, (d, row) => openDay(d, row, key)) : raw;
      } while (key !== keyRef.current);
      setLock(now => savedLock || now);
      if (!saver.isDirty()) {
        ref.current = next;
        setDays(next);
      }
      setFailed(false);
    } catch {
      if (!ref.current) setFailed(true);
    }
  }, [fetchLock, saver, userId]);

  useEffect(() => {
    load();
    // Phones suspend a hidden page, so save first; refresh when it returns.
    const onVisible = () => { document.visibilityState === "hidden" || saver.isDirty() ? saver.flushAll() : load(); };
    const onLeave = e => { if (saver.isDirty()) { saver.flushAll(); e.preventDefault(); } };
    const onOnline = () => saver.flushAll();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("beforeunload", onLeave);
    window.addEventListener("online", onOnline);
    return () => {
      saver.flushAll();
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("beforeunload", onLeave);
      window.removeEventListener("online", onOnline);
    };
  }, [load, saver]);

  // Ignored until loading has succeeded: saving over an unread day would erase it.
  const change = useCallback((iso, patch) => {
    if (!ref.current) return false;
    const writes = DIARY_FIELDS.some(([k]) => k in patch);
    if (writes && (!keyRef.current || ref.current[iso]?.sealed)) return false; // never save diary text unlocked
    const next = { ...ref.current[iso], ...patch };
    ref.current = { ...ref.current, [iso]: next };
    setDays(ref.current);
    saver.push(iso, next);
    return true;
  }, [saver]);

  // Opens every day with the key, and locks any text saved before the lock.
  const applyKey = useCallback(async key => {
    let before, next;
    do {
      before = ref.current;
      next = await mapDays(before, (d, row) => openDay(d, row, key));
    } while (before !== ref.current);
    keyRef.current = key;
    ref.current = next;
    setDays(next);
    setUnlocked(true);
    Object.keys(before).filter(d => hasDiary(before[d]) && !next[d].sealed).forEach(d => saver.push(d, next[d]));
    await saver.flushAll();
  }, [saver]);

  const setUpLock = useCallback(async (passphrase, hint) => {
    const { record: locked, key } = await createLock(passphrase);
    const record = { ...locked, hint };
    // insert, not upsert: replacing an existing lock would lose the diary.
    const { error } = await supabase.from("kv_store").insert({ user_id: userId, key: LOCK_KEY, value: record });
    if (error) {
      const existing = await fetchLock().catch(() => null);
      if (!existing) throw new Error("Could not save the lock. Nothing has changed. Please try again.");
      setLock(existing);
      return;
    }
    setLock(record);
    await applyKey(key);
  }, [fetchLock, applyKey, userId]);

  const unlock = useCallback(async passphrase => applyKey(await openLock(lock, passphrase)), [lock, applyKey]);

  // `to` is empty when only the hint changes; the passphrase is checked anyway.
  const changePassphrase = useCallback(async (from, to, hint) => {
    const current = await fetchLock().catch(() => null);
    if (!current) throw new Error("Could not reach your diary lock. Nothing has changed.");
    if (!to) await openLock(current, from);
    const record = { ...(to ? await changeLock(current, from, to) : current), hint };
    const { data, error } = await supabase.from("kv_store").update({ value: record, updated_at: new Date().toISOString() })
      .eq("user_id", userId).eq("key", LOCK_KEY).eq("value->>key", current.key).select("key");
    if (error || !data.length) throw new Error("Could not confirm the change. Lock the diary, then check which passphrase opens it.");
    setLock(record);
  }, [fetchLock, userId]);

  // False when typed text is still unsaved: locking then would lose it.
  const lockNow = useCallback(async () => {
    const key = keyRef.current;
    if (!key) return true;
    let before, next;
    do {
      await saver.flushAll();
      if (saver.isDirty()) return false;
      before = ref.current;
      next = await mapDays(before, (d, row) => sealDay(d, row, key));
    } while (before !== ref.current);
    keyRef.current = null;
    ref.current = next;
    setDays(next);
    setUnlocked(false);
    return true;
  }, [saver]);

  useEffect(() => {
    if (!unlocked) return;
    let last = Date.now();
    const check = () => { if (Date.now() - last > IDLE_LOCK_MS) lockNow(); };
    // Checks before counting the touch, for a phone waking after a long sleep.
    const active = () => { check(); last = Date.now(); };
    const timer = setInterval(check, 30000), events = ["pointerdown", "keydown"];
    events.forEach(e => document.addEventListener(e, active, true));
    document.addEventListener("visibilitychange", check);
    return () => {
      clearInterval(timer);
      events.forEach(e => document.removeEventListener(e, active, true));
      document.removeEventListener("visibilitychange", check);
    };
  }, [unlocked, lockNow]);

  // Latest saved-or-typed value, for work that finishes after an await.
  const get = useCallback(iso => ref.current?.[iso] || {}, []);

  return { days, failed, status, lock, unlocked, setUpLock, unlock, changePassphrase, lockNow, change, get, load, flush: saver.flushAll, isDirty: saver.isDirty };
}

function LoadState({ personal, what }) {
  if (!personal.failed) return <p className="ucc-tiny">Loading {what}…</p>;
  return (
    <div role="alert">
      <p style={{ marginTop: 0 }}>Could not load {what}. Nothing has been changed.</p>
      <button className="ucc-btn" onClick={personal.load}>Try again</button>
    </div>
  );
}

function SaveState({ personal }) {
  if (personal.status === "error") {
    return <span role="alert" style={{ color: "var(--red)" }}>Not saved. <button className="ucc-btn" onClick={personal.flush}>Try again</button></span>;
  }
  return <span className="ucc-tiny" role="status">{personal.status === "saving" ? "Saving…" : "Saved"}</span>;
}

function Passphrase({ label, value, onChange, show }) {
  return (
    <label className="ucc-diary-field">{label}
      <input className="ucc-input" type={show ? "text" : "password"} autoComplete="off" autoCapitalize="none" spellCheck={false} value={value} onChange={e => onChange(e.target.value)} />
    </label>
  );
}

// mode: "setup" (no lock yet), "open" (locked), "change" (a new passphrase) or
// "hint" (same passphrase, new hint).
function LockForm({ personal, mode, onDone }) {
  const [old, setOld] = useState(""), [pass, setPass] = useState(""), [again, setAgain] = useState("");
  const [hint, setHint] = useState(personal.lock?.hint || "");
  const [show, setShow] = useState(false), [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const fresh = mode === "setup" || mode === "change";
  async function submit(e) {
    e.preventDefault();
    if (fresh && cleanPassphrase(pass).length < MIN_PASSPHRASE) return setError(`Please use at least ${MIN_PASSPHRASE} characters. Four or five unrelated words work well.`);
    if (fresh && cleanPassphrase(pass) !== cleanPassphrase(again)) return setError("The two passphrases are different. Please type them again.");
    if (fresh && !sure) return setError("Please tick the box first.");
    if (mode !== "open" && hintGivesAway(hint, pass)) return setError("The hint contains part of your passphrase. Please write something only you would understand.");
    setBusy(true); setError("");
    try {
      await (mode === "setup" ? personal.setUpLock(pass, hint.trim()) : mode === "open" ? personal.unlock(pass) : mode === "hint" ? personal.changePassphrase(pass, "", hint.trim()) : personal.changePassphrase(old, pass, hint.trim()));
      onDone?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="ucc-lock" onSubmit={submit}>
      {mode === "change" && <Passphrase label="Current passphrase" value={old} onChange={setOld} show={show} />}
      <Passphrase label={mode === "change" ? "New passphrase" : "Diary passphrase"} value={pass} onChange={setPass} show={show} />
      {fresh && <Passphrase label="Type it again" value={again} onChange={setAgain} show={show} />}
      {mode === "open" && personal.lock.hint && <p className="hint">Hint: {personal.lock.hint}</p>}
      {mode !== "open" && (
        <label className="ucc-diary-field">Hint (optional)
          <input className="ucc-input" maxLength={120} autoComplete="off" value={hint} onChange={e => setHint(e.target.value)} />
          <span className="ucc-tiny">Shown on the lock screen and saved as readable text, so don't write the passphrase itself.</span>
        </label>
      )}
      <label className="tick"><input type="checkbox" checked={show} onChange={e => setShow(e.target.checked)} /> Show what I type</label>
      {fresh && <label className="tick"><input type="checkbox" checked={sure} onChange={e => setSure(e.target.checked)} /> I have written it down somewhere safe. If I forget it, nobody can open my diary again.</label>}
      {error && <p role="alert" style={{ color: "var(--red)" }}>{error}</p>}
      <button className="ucc-btn primary" disabled={busy || !pass}><Lock size={16} /> {busy ? "One moment…" : mode === "setup" ? "Lock my diary" : mode === "open" ? "Unlock" : mode === "hint" ? "Save hint" : "Change passphrase"}</button>
    </form>
  );
}

// Diary text stays off the screen until it is tapped, and hides again when you
// leave the box or the page. Hidden text is not on the page at all, not blurred.
function useReveal() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const hide = () => { if (document.visibilityState === "hidden") setOpen(false); };
    document.addEventListener("visibilitychange", hide);
    return () => document.removeEventListener("visibilitychange", hide);
  }, []);
  return [open, setOpen];
}

export function DiaryBox({ label, value, rows, onChange }) {
  const [open, setOpen] = useReveal();
  return (
    <label className="ucc-diary-field">{label}
      {value && !open ? (
        <button type="button" className="ucc-hidden" onClick={() => setOpen(true)}><span aria-hidden="true">••••••••••••</span> Tap to read or write</button>
      ) : (
        <textarea className="ucc-textarea" rows={rows} autoFocus={open} value={value || ""} onFocus={() => setOpen(true)} onBlur={() => setOpen(false)} onChange={e => onChange(e.target.value)} />
      )}
    </label>
  );
}

function PastEntry({ day }) {
  const [open, setOpen] = useReveal();
  return (
    <>
      <button type="button" className="ucc-hidden" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Hide" : <><span aria-hidden="true">••••••••••••</span> Tap to read</>}</button>
      {open && DIARY_FIELDS.map(([k, label]) => (day[k] || "").trim() &&
        <p key={k}><span className="ucc-tiny">{label}</span><br />{day[k]}</p>)}
    </>
  );
}

export function DiaryGate({ personal }) {
  return personal.lock ? (
    <>
      <h3>Your diary is locked</h3>
      <LockForm key="open" personal={personal} mode="open" />
    </>
  ) : (
    <>
      <h3>Set a passphrase for your diary</h3>
      <p>Your entries are scrambled on this device before they are saved, so the database holds nothing readable. Use a passphrase you use nowhere else, and never share it in a chat.</p>
      <LockForm key="setup" personal={personal} mode="setup" />
    </>
  );
}

const longDate = iso => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
};

// The sun climbs as the day's tasks are ticked off.
export function DayHero({ dateISO, isToday, kept, counts, hard, done, total, onPrev, onNext }) {
  const progress = hard ? +kept : total ? done / total : 0;
  return (
    <header className="ucc-hero">
      <svg className="scene" viewBox="0 0 1000 300" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
        <defs><linearGradient id="ucc-sun" x2="0" y2="1"><stop stopColor="#fff3c4" /><stop offset="1" stopColor="#ffc05c" /></linearGradient></defs>
        <g className="sun" style={{ transform: `translateY(${-60 * progress}px)` }}>
          <circle cx="600" cy="225" r="78" fill="#ffd9a0" opacity=".3" /><circle cx="600" cy="225" r="50" fill="url(#ucc-sun)" />
        </g>
        <path d="M0 230Q170 165 330 215T640 200T1000 190V300H0Z" fill="#a8466f" />
        <path d="M0 262Q220 200 450 250T1000 225V300H0Z" fill="#6d3268" />
        <path d="M0 285Q300 240 560 278T1000 262V300H0Z" fill="#33214f" />
      </svg>
      <div className="text">
        <div>
          <h1>{longDate(dateISO).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" })}</h1>
          <p aria-live="polite">{counts && `${isToday ? "Today" : "This day"} counts. `}{hard ? "Hard day: only the reading counts." : total ? `${done} of ${total} tasks done` : "Nothing planned yet"}</p>
        </div>
        <div className="ucc-flex">
          <button onClick={onPrev} aria-label="Previous day"><ChevronLeft size={20} /></button>
          <button onClick={onNext} aria-label="Next day"><ChevronRight size={20} /></button>
        </div>
      </div>
    </header>
  );
}

export function DailyMinimum({ personal, dateISO }) {
  if (!personal.days) return <div style={{ marginBottom: 20 }}><LoadState personal={personal} what="your daily minimum" /></div>;
  const kept = !!personal.days[dateISO]?.kept;
  return (
    <div className="ucc-minimum">
      <h3>Read for 15 minutes</h3>
      <p>{kept ? "This day counts, whatever else happens." : "This alone makes the day count."}</p>
      <button className="ucc-btn" onClick={() => personal.change(dateISO, { kept: !kept })}>
        {kept ? <><Check size={16} /> Done. Tap to undo</> : "I did it"}
      </button>
    </div>
  );
}

export function WeekKept({ personal, plans, dateISO, onSelectDate }) {
  if (!personal.days) return null;
  const week = weekDates(dateISO);
  const counted = week.filter(d => dayCounts(personal.days[d], plans[d])).length;
  return (
    <>
      <h3>This week</h3>
      <div className="ucc-week">
        {week.map(d => {
          const date = longDate(d), on = dayCounts(personal.days[d], plans[d]);
          return (
            <button key={d} onClick={() => onSelectDate(d)} aria-current={d === dateISO ? "date" : undefined}
              aria-label={`${date.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })}${on ? ", counted" : ""}`}>
              <i className={on ? "kept" : ""}>{on ? "✓" : ""}</i>{date.toLocaleDateString(undefined, { weekday: "short" })}
            </button>
          );
        })}
      </div>
      <p className="ucc-tiny">You finished at least one task on {counted} of 7 days this week. Aim for 5. If you miss a day, just carry on.</p>
    </>
  );
}

// The same text as the first box of that day's diary.
export function MorningIntention({ personal, dateISO, onOpenDiary }) {
  if (!personal.days) return null;
  if (!personal.unlocked || personal.days[dateISO]?.sealed) {
    return (
      <>
        <h3>Morning intention</h3>
        <p>{personal.unlocked ? "This day's entry could not be opened." : personal.lock ? "Locked with your diary." : "Set a diary passphrase to start writing."}</p>
        {!personal.unlocked && <button className="ucc-btn" onClick={onOpenDiary}><Lock size={16} /> {personal.lock ? "Unlock diary" : "Set passphrase"}</button>}
      </>
    );
  }
  return (
    <>
      <h3>Morning intention</h3>
      <DiaryBox key={dateISO} label="What would make today feel good?" rows={3} value={personal.days[dateISO]?.intention} onChange={intention => personal.change(dateISO, { intention })} />
      <SaveState personal={personal} />
    </>
  );
}

function DiaryPhoto({ personal, dateISO }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(null); // { day, before, after, unsure }
  async function pick(e) {
    const files = [...e.target.files];
    e.target.value = "";
    if (!files.length) return;
    setBusy(true); setError(""); setDone(null);
    try {
      const { boxes, unsure } = await readDiaryPhotos(files);
      // Boxes may have been typed in while the photo was being read.
      const now = personal.get(dateISO);
      const after = addToDiary(now, boxes);
      if (!personal.change(dateISO, after)) throw new Error("The diary was locked while the page was being read, so nothing was added. Please unlock it and upload again.");
      setDone({ day: dateISO, before: Object.fromEntries(Object.keys(after).map(k => [k, now[k] || ""])), after, unsure });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  const mine = done?.day === dateISO ? done : null;
  // Undo only while the boxes still hold exactly what the photo added.
  const canUndo = mine && Object.entries(mine.after).every(([k, v]) => personal.days[dateISO]?.[k] === v);
  return (
    <div className="ucc-photo">
      <p><strong>Wrote it on paper?</strong> Upload up to {MAX_PHOTOS} photos of this day's page and the four boxes fill in for you.</p>
      <input id="diary-photo" type="file" accept="image/*" multiple disabled={busy} onChange={pick} />
      <label htmlFor="diary-photo" className="ucc-btn"><Camera size={16} /> {busy ? "Reading your page…" : "Upload diary photo"}</label>
      {error && <p role="alert" style={{ color: "var(--red)" }}>{error}</p>}
      {mine && (
        <div role="status">
          Added to your boxes. Please check them against your page{mine.unsure ? ", especially words marked [?]" : ""}.{" "}
          {canUndo && <button className="ucc-btn" onClick={() => { personal.change(dateISO, mine.before); setDone(null); }}>Undo</button>}
        </div>
      )}
    </div>
  );
}

export function DiaryTab({ personal, dateISO, setDateISO, addDays, formatDate, today }) {
  const [query, setQuery] = useState("");
  const [changing, setChanging] = useState(""); // "", "change" or "hint"
  const [note, setNote] = useState("");
  if (!personal.days) return <div className="ucc-card"><LoadState personal={personal} what="your diary" /></div>;
  if (!personal.unlocked) return <div className="ucc-card"><DiaryGate personal={personal} /></div>;
  const day = personal.days[dateISO] || {}, words = query.trim().toLowerCase();
  const others = Object.keys(personal.days)
    .filter(d => d !== dateISO && hasDiary(personal.days[d]))
    .filter(d => !words || DIARY_FIELDS.some(([k]) => (personal.days[d][k] || "").toLowerCase().includes(words)))
    .sort().reverse();
  return (
    <div className="ucc-diary">
      <div className="ucc-card">
        <div className="ucc-flex between wrap" style={{ marginBottom: 14 }}>
          <div className="ucc-flex">
            <button className="ucc-btn" aria-label="Previous day" onClick={() => setDateISO(addDays(dateISO, -1))}><ChevronLeft size={16} /></button>
            <strong>{formatDate(dateISO)}</strong>
            <button className="ucc-btn" aria-label="Next day" onClick={() => setDateISO(addDays(dateISO, 1))}><ChevronRight size={16} /></button>
            {dateISO !== today && <button className="ucc-btn" onClick={() => setDateISO(today)}>Today</button>}
          </div>
          <SaveState personal={personal} />
        </div>
        {day.sealed && <p role="alert">This entry could not be opened with your passphrase. It is still saved and has not been changed.</p>}
        {!day.sealed && <DiaryPhoto key={dateISO} personal={personal} dateISO={dateISO} />}
        {!day.sealed && DIARY_FIELDS.map(([k, label]) => (
          <DiaryBox key={`${dateISO}${k}`} label={label} rows={3} value={day[k]} onChange={v => personal.change(dateISO, { [k]: v })} />
        ))}
        <p className="ucc-tiny">Saves as you type, scrambled with your passphrase. It locks after 10 minutes without use, and whenever this page is reloaded. AI sees only the photos you upload, not your saved diary. Photos are encrypted on this device before they are sent, and are not kept in this app.</p>
        <div className="ucc-flex wrap">
          <button className="ucc-btn" onClick={async () => { setNote(await personal.lockNow() ? "" : "Not locked yet, because your last words are not saved. Please try again."); }}><Lock size={16} /> Lock now</button>
          <button className="ucc-btn ghost" aria-expanded={changing === "hint"} onClick={() => { setChanging(changing === "hint" ? "" : "hint"); setNote(""); }}>{personal.lock.hint ? "Change hint" : "Add a hint"}</button>
          <button className="ucc-btn ghost" aria-expanded={changing === "change"} onClick={() => { setChanging(changing === "change" ? "" : "change"); setNote(""); }}>Change passphrase</button>
        </div>
        {note && <p role="status">{note}</p>}
        {changing && <LockForm key={changing} personal={personal} mode={changing} onDone={() => { setNote(changing === "hint" ? "Your hint is saved." : "Your passphrase is changed."); setChanging(""); }} />}
      </div>
      <div className="ucc-card">
        <h3>Other days</h3>
        <input className="ucc-input" type="search" aria-label="Search your diary" placeholder="Search your diary" value={query} onChange={e => setQuery(e.target.value)} />
        {others.slice(0, 60).map(d => (
          <article key={d}>
            <button className="ucc-btn ghost" onClick={() => setDateISO(d)}>{formatDate(d)}</button>
            <PastEntry day={personal.days[d]} />
          </article>
        ))}
        {others.length > 60 && <p className="ucc-tiny">Showing the latest 60. Search to find older ones.</p>}
        {!others.length && <p className="ucc-tiny">{words ? "No entry matches that." : "Your earlier entries will appear here."}</p>}
      </div>
    </div>
  );
}
