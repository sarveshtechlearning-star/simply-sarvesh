import React, { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, Check, LogOut, Moon, Sun } from "lucide-react";
import { supabase } from "../supabaseClient.js";
import { APP_NAME } from "../appName.js";
import { BrandMark } from "../shell.jsx";
import { usePersonalDays } from "../personal.jsx";
import { dayFor, usualMode } from "./entries.js";
import { turnOff } from "./reminders.js";
import { Reminders } from "./Reminders.jsx";
import { useEntries } from "./useEntries.js";
import { BodyStep, DiaryStep, HabitsStep, MoneyStep, PlanStep, StudyStep, TasksStep, WakeStep } from "./steps.jsx";

// Every step can be passed with Next. The weekly review, and anything that
// needs a table or a PDF, stays in the full web app.
const STEPS = {
  morning: [
    ["wake", "When did you wake up?", WakeStep],
    ["plan", "What's on today?", PlanStep],
    ["habits", "Habits", HabitsStep],
    ["diary", "One line for the morning", DiaryStep],
  ],
  evening: [
    ["tasks", "What got done?", TasksStep],
    ["habits", "Habits", HabitsStep],
    ["study", "What did you study?", StudyStep],
    ["body", "Body and mind", BodyStep],
    ["money", "Spent anything?", MoneyStep],
    ["diary", "Close the day", DiaryStep],
  ],
};
const start = mode => ({ mode, day: dayFor(mode, new Date()), step: 0 });
const now = () => start(usualMode(new Date()));

function CheckIn({ session }) {
  const userId = session.user.id;
  const entries = useEntries(userId);
  const personal = usePersonalDays(userId);
  const [at, setAt] = useState(() => {
    const asked = new URLSearchParams(window.location.search).get("go");
    return STEPS[asked] ? start(asked) : now();
  });
  const [note, setNote] = useState("");

  // Opened again later: move on to the check-in that is due now.
  useEffect(() => {
    let due = now();
    const onReturn = () => {
      if (document.visibilityState !== "visible") return;
      const next = now();
      if (next.mode !== due.mode || next.day !== due.day) setAt(next);
      due = next;
    };
    document.addEventListener("visibilitychange", onReturn);
    return () => document.removeEventListener("visibilitychange", onReturn);
  }, []);
  useEffect(() => { window.scrollTo(0, 0); }, [at.mode, at.step]);

  const { db } = entries, { mode, day, step } = at;
  if (!db) {
    return (
      <main className="wait">
        <BrandMark size={56} />
        {entries.failed ? <><p role="alert">Could not load your day. Check your internet and try again.</p><button className="main" onClick={() => { entries.retry(); personal.load(); }}>Try again</button></> : <p>Loading your day…</p>}
      </main>
    );
  }

  const steps = STEPS[mode];
  const done = step >= steps.length, [, title, Step] = steps[Math.min(step, steps.length - 1)];
  const go = n => setAt(a => ({ ...a, step: n }));
  const states = [entries.status, personal.status];
  const saved = states.includes("error") ? "Not sent yet" : states.includes("saving") ? "Saving…" : "Saved";
  const date = new Date(`${day}T00:00`).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" });

  async function signOut() {
    await personal.flush();
    if (!(await entries.sendAll()) || personal.isDirty()) return setNote("Some entries are not sent yet. Connect to the internet, then sign out.");
    await turnOff().catch(() => {}); // a signed-out phone should not show tasks
    supabase.auth.signOut();
  }

  return (
    <div className={`phone ${mode}`}>
      <header>
        <svg viewBox="0 0 400 90" preserveAspectRatio="none" aria-hidden="true"><path d="M0 52Q80 18 160 46T400 30V90H0Z" opacity=".4" /><path d="M0 70Q110 34 220 64T400 52V90H0Z" opacity=".6" /></svg>
        <div className="top">
          <div className="modes" role="group" aria-label="Check-in">
            {[["morning", "Morning", Sun], ["evening", "Evening", Moon]].map(([id, label, Icon]) => (
              <button key={id} aria-pressed={mode === id} onClick={() => mode !== id && setAt(start(id))}><Icon size={17} /> {label}</button>
            ))}
          </div>
          <span className="saved" role="status">{saved}</span>
        </div>
        <p className="date">{date}</p>
        <h1>{done ? (mode === "morning" ? "You're set for the day" : "That's the day done") : title}</h1>
        <nav className="dots" aria-label="Steps">
          {steps.map(([id, label], i) => <button key={id} className={i < step ? "past" : ""} aria-label={label} aria-current={i === step ? "step" : undefined} onClick={() => go(i)}><i /></button>)}
        </nav>
      </header>
      <main>
        {done ? (
          <section>
            <p className="lead">{saved === "Saved" ? "Everything is saved. You can close the app." : saved === "Saving…" ? "Saving the last bits…" : "Your entries are waiting for a connection. Check that this says Saved before you rely on them."}</p>
            <p>Topics, PDFs and your weekly review are in the full app.</p>
            <a className="btn" href="/">Open the full app</a>
            <Reminders />
            <button className="quiet" onClick={signOut}><LogOut size={17} /> Sign out</button>
            {note && <p role="alert">{note}</p>}
          </section>
        ) : <Step key={`${mode}${day}`} db={db} save={entries.save} personal={personal} day={day} mode={mode} />}
        {step === 0 && <Reminders compact />}
      </main>
      <footer>
        <button aria-label="Back" disabled={step === 0} onClick={() => go(step - 1)}><ArrowLeft size={20} /></button>
        {!done && <button className="main" onClick={() => go(step + 1)}>{step === steps.length - 1 ? <>Finish <Check size={20} /></> : <>Next <ArrowRight size={20} /></>}</button>}
      </footer>
    </div>
  );
}

function SignIn() {
  const [email, setEmail] = useState(""), [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  async function submit(e) {
    e.preventDefault();
    setBusy(true); setError("");
    const { error: problem } = await supabase.auth.signInWithPassword({ email, password });
    if (problem) setError(problem.message);
    setBusy(false);
  }
  return (
    <main className="wait">
      <BrandMark size={56} />
      <h1>{APP_NAME}</h1>
      <p>Sign in with the same account as the web app. You only do this once on this phone.</p>
      <form onSubmit={submit}>
        <label>Email<input type="email" autoComplete="username" required value={email} onChange={e => setEmail(e.target.value)} /></label>
        <label>Password<input type="password" autoComplete="current-password" required value={password} onChange={e => setPassword(e.target.value)} /></label>
        {error && <p role="alert">{error}</p>}
        <button className="main" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
      </form>
    </main>
  );
}

export default function PhoneApp() {
  const [session, setSession] = useState(undefined);
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    // Keep the same object for the same person, so a token refresh reloads nothing.
    const { data } = supabase.auth.onAuthStateChange((_e, next) => setSession(prev => (prev && next && prev.user.id === next.user.id ? prev : next)));
    return () => data.subscription.unsubscribe();
  }, []);
  if (session === undefined) return <main className="wait"><BrandMark size={56} /></main>;
  return session ? <CheckIn key={session.user.id} session={session} /> : <SignIn />;
}
