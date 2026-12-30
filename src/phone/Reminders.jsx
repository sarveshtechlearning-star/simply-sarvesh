import React, { useEffect, useState } from "react";
import { Bell } from "lucide-react";
import { reminderState, sendTest, turnOff, turnOn } from "./reminders.js";

// `compact` is the first step of a check-in: it shows only while reminders can
// still be turned on, or have just been. The last screen always shows them, with test and off.
export function Reminders({ compact }) {
  const [state, setState] = useState(""), [busy, setBusy] = useState(false), [said, setSaid] = useState(null), [used, setUsed] = useState(false);
  useEffect(() => {
    let live = true;
    reminderState().then(s => { if (live) setState(s); });
    return () => { live = false; };
  }, []);
  const run = (work, text) => async () => {
    setBusy(true); setSaid(null); setUsed(true);
    try { const next = await work(); if (next) setState(next); if (text) setSaid({ text }); }
    catch (e) { setSaid({ bad: true, text: e.message || "That did not work. Try again." }); }
    setBusy(false);
  };
  if (!state || (compact && state !== "off" && !used)) return null;
  return (
    <section className="remind">
      <h2><Bell size={18} /> Reminders</h2>
      {state === "unsupported" && <p>This browser can't show notifications. Install the app from Chrome to use them.</p>}
      {state === "blocked" && <p>Notifications are blocked. In your phone's settings, open Apps, then Simply Sarvesh or Chrome, and allow notifications. Then open this app again.</p>}
      {state === "off" && <><p>Get a notification 5 minutes before each task, and at 10:00 AM and 8:30 PM to check in.</p><button className="btn wide" disabled={busy} onClick={run(turnOn)}>{busy ? "Turning on…" : "Turn on reminders"}</button></>}
      {state === "on" && <><p>On: 5 minutes before each task, and at 10:00 AM and 8:30 PM.</p>
        <button className="btn ghost wide" disabled={busy} onClick={run(sendTest, "Test sent. It should arrive in a few seconds.")}>Send a test</button>
        {!compact && <button className="quiet" disabled={busy} onClick={run(turnOff)}>Turn off reminders</button>}</>}
      {said && <p role={said.bad ? "alert" : "status"}>{said.text}</p>}
    </section>
  );
}
