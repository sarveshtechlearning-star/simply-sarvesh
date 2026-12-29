import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Camera, Check, ChevronLeft, ChevronRight } from "lucide-react";
import { supabase } from "./supabaseClient.js";
import { createSaver } from "./saver.js";
import { addToDiary, DIARY_FIELDS, hasDiary, weekDates } from "./routine.js";
import { MAX_PHOTOS, readDiaryPhotos } from "./diaryPhoto.js";

/* Personal days: the daily minimum, "hard day" and the diary. Stored one row
   per day in `planner_days`, not in kv_store, so diary text never loads or
   saves along with the study trackers. No AI feature reads this data; the one
   AI step (readDiaryPhotos) only ever sees a photo you pick, never the diary. */
export function usePersonalDays(userId) {
  const [days, setDays] = useState(null);
  const [failed, setFailed] = useState(false);
  const [status, setStatus] = useState("saved");
  const ref = useRef(null);

  const saver = useMemo(() => createSaver(async (day, data) => {
    const { error } = await supabase.from("planner_days")
      .upsert({ user_id: userId, day, data, updated_at: new Date().toISOString() }, { onConflict: "user_id,day" });
    if (error) throw error;
  }, setStatus), [userId]);

  const load = useCallback(async () => {
    try {
      const rows = [];
      for (let from = 0; ; from += 1000) {
        const { data, error } = await supabase.from("planner_days").select("day,data").eq("user_id", userId).order("day").range(from, from + 999);
        if (error) throw error;
        rows.push(...data);
        if (data.length < 1000) break;
      }
      if (!saver.isDirty()) {
        ref.current = Object.fromEntries(rows.map(r => [r.day, r.data]));
        setDays(ref.current);
      }
      setFailed(false);
    } catch {
      if (!ref.current) setFailed(true);
    }
  }, [saver, userId]);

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
    if (!ref.current) return;
    const next = { ...ref.current[iso], ...patch };
    ref.current = { ...ref.current, [iso]: next };
    setDays(ref.current);
    saver.push(iso, next);
  }, [saver]);

  // Latest saved-or-typed value, for work that finishes after an await.
  const get = useCallback(iso => ref.current?.[iso] || {}, []);

  return { days, failed, status, change, get, load, flush: saver.flushAll, isDirty: saver.isDirty };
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

const longDate = iso => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
};

// The sun climbs as the day's tasks are ticked off.
export function DayHero({ dateISO, isToday, kept, hard, done, total, onPrev, onNext }) {
  const progress = hard ? +kept : total ? done / total : 0;
  return (
    <header className="ucc-hero">
      <svg className="scene" viewBox="0 0 1000 300" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
        <defs><linearGradient id="ucc-sun" x2="0" y2="1"><stop stopColor="#fff3c4" /><stop offset="1" stopColor="#ffc05c" /></linearGradient></defs>
        <g className="sun" style={{ transform: `translateY(${-90 * progress}px)` }}>
          <circle cx="600" cy="225" r="78" fill="#ffd9a0" opacity=".3" /><circle cx="600" cy="225" r="50" fill="url(#ucc-sun)" />
        </g>
        <path d="M0 230Q170 165 330 215T640 200T1000 190V300H0Z" fill="#a8466f" />
        <path d="M0 262Q220 200 450 250T1000 225V300H0Z" fill="#6d3268" />
        <path d="M0 285Q300 240 560 278T1000 262V300H0Z" fill="#33214f" />
      </svg>
      <div className="text">
        <div>
          <h1>{longDate(dateISO).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" })}</h1>
          <p aria-live="polite">{kept && `${isToday ? "Today" : "This day"} is kept. `}{hard ? "Hard day: only the reading counts." : total ? `${done} of ${total} tasks done` : "Nothing planned yet"}</p>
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
      <p>{kept ? "This day is kept, whatever else happens." : "This alone makes it a kept day."}</p>
      <button className="ucc-btn" onClick={() => personal.change(dateISO, { kept: !kept })}>
        {kept ? <><Check size={16} /> Done. Tap to undo</> : "I did it"}
      </button>
    </div>
  );
}

export function WeekKept({ personal, dateISO, onSelectDate }) {
  if (!personal.days) return null;
  const week = weekDates(dateISO);
  const kept = week.filter(d => personal.days[d]?.kept).length;
  return (
    <>
      <h3>This week</h3>
      <div className="ucc-week">
        {week.map(d => {
          const date = longDate(d), on = personal.days[d]?.kept;
          return (
            <button key={d} onClick={() => onSelectDate(d)} aria-current={d === dateISO ? "date" : undefined}
              aria-label={`${date.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })}${on ? ", kept" : ""}`}>
              <i className={on ? "kept" : ""}>{on ? "✓" : ""}</i>{date.toLocaleDateString(undefined, { weekday: "short" })}
            </button>
          );
        })}
      </div>
      <p className="ucc-tiny">{kept} of 7 kept. The aim is 5, and a missed day needs no catching up.</p>
    </>
  );
}

// The same text as the first box of that day's diary.
export function MorningIntention({ personal, dateISO }) {
  if (!personal.days) return null;
  return (
    <>
      <h3>Morning intention</h3>
      <label className="ucc-diary-field">What would make today feel good?
        <textarea className="ucc-textarea" rows={3} value={personal.days[dateISO]?.intention || ""} onChange={e => personal.change(dateISO, { intention: e.target.value })} />
      </label>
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
      personal.change(dateISO, after);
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
  if (!personal.days) return <div className="ucc-card"><LoadState personal={personal} what="your diary" /></div>;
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
        <DiaryPhoto key={dateISO} personal={personal} dateISO={dateISO} />
        {DIARY_FIELDS.map(([k, label]) => (
          <label key={k} className="ucc-diary-field">{label}
            <textarea className="ucc-textarea" rows={3} value={day[k] || ""} onChange={e => personal.change(dateISO, { [k]: e.target.value })} />
          </label>
        ))}
        <p className="ucc-tiny">Saves as you type. Only your login can read it. AI sees only the photos you upload, not your saved diary. Photos are not kept in this app.</p>
      </div>
      <div className="ucc-card">
        <h3>Other days</h3>
        <input className="ucc-input" type="search" aria-label="Search your diary" placeholder="Search your diary" value={query} onChange={e => setQuery(e.target.value)} />
        {others.slice(0, 60).map(d => (
          <article key={d}>
            <button className="ucc-btn ghost" onClick={() => setDateISO(d)}>{formatDate(d)}</button>
            {DIARY_FIELDS.map(([k, label]) => (personal.days[d][k] || "").trim() &&
              <p key={k}><span className="ucc-tiny">{label}</span><br />{personal.days[d][k]}</p>)}
          </article>
        ))}
        {others.length > 60 && <p className="ucc-tiny">Showing the latest 60. Search to find older ones.</p>}
        {!others.length && <p className="ucc-tiny">{words ? "No entry matches that." : "Your earlier entries will appear here."}</p>}
      </div>
    </div>
  );
}
