import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BookOpen, Check, ChevronLeft, ChevronRight } from "lucide-react";
import { supabase } from "./supabaseClient.js";
import { createSaver } from "./saver.js";
import { DIARY_FIELDS, hasDiary, weekDates } from "./routine.js";

/* Personal days: the daily minimum, "hard day" and the diary. Stored one row
   per day in `planner_days`, not in kv_store, so diary text never loads or
   saves along with the study trackers. No AI feature reads this data. */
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

  return { days, failed, status, change, load, flush: saver.flushAll, isDirty: saver.isDirty };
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

export function DailyMinimum({ personal, dateISO, onSelectDate, onOpenDiary }) {
  if (!personal.days) return <div className="ucc-card"><LoadState personal={personal} what="your daily minimum" /></div>;
  const day = personal.days[dateISO] || {};
  const week = weekDates(dateISO);
  const kept = week.filter(d => personal.days[d]?.kept).length;
  return (
    <div className="ucc-card ucc-minimum">
      <div style={{ flex: "1 1 260px" }}>
        <div className="ucc-display" style={{ fontSize: 19, fontWeight: 700 }}><BookOpen size={18} /> Read for 15 minutes</div>
        <p style={{ margin: "4px 0 12px" }}>{day.kept ? "This day is kept, whatever else happens." : "This alone makes it a kept day."}</p>
        <div className="ucc-flex wrap">
          <button className="ucc-btn primary" aria-pressed={!!day.kept} onClick={() => personal.change(dateISO, { kept: !day.kept })}>
            {day.kept ? <><Check size={14} /> Done. Tap to undo</> : "I did it"}
          </button>
          <button className="ucc-btn" aria-pressed={!!day.hard} onClick={() => personal.change(dateISO, { hard: !day.hard })}>
            {day.hard ? "Show the full plan" : "Hard day"}
          </button>
          <button className="ucc-btn" onClick={onOpenDiary}>Open diary</button>
          <SaveState personal={personal} />
        </div>
      </div>
      <div style={{ flex: "0 1 300px" }}>
        <div className="ucc-week">
          {week.map(d => {
            const [y, m, n] = d.split("-").map(Number), date = new Date(y, m - 1, n), on = personal.days[d]?.kept;
            return (
              <button key={d} onClick={() => onSelectDate(d)} aria-current={d === dateISO ? "date" : undefined}
                aria-label={`${date.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })}${on ? ", kept" : ""}`}>
                <i className={on ? "kept" : ""}>{on ? "✓" : ""}</i>{date.toLocaleDateString(undefined, { weekday: "short" })}
              </button>
            );
          })}
        </div>
        <div className="ucc-tiny" style={{ marginTop: 6 }}>{kept} of 7 kept. The aim is 5, and a missed day needs no catching up.</div>
      </div>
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
        {DIARY_FIELDS.map(([k, label]) => (
          <label key={k} className="ucc-diary-field">{label}
            <textarea className="ucc-textarea" rows={3} value={day[k] || ""} onChange={e => personal.change(dateISO, { [k]: e.target.value })} />
          </label>
        ))}
        <p className="ucc-tiny">Saves as you type. Only your login can read it, and no AI does.</p>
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
