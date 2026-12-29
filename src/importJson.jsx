import React, { useMemo, useState } from "react";
import { Upload } from "lucide-react";
import { parseExport, planDays, planImport } from "./importJson.js";

// `blocked` is true while an earlier change has not been saved yet.
export function JsonImport({ db, updateSlice, personal, keys, labels, newId, onBackup, blocked }) {
  const [data, setData] = useState(null);
  const [replace, setReplace] = useState(false);
  const [off, setOff] = useState({}); // sections he unticked
  const [note, setNote] = useState("");
  const [error, setError] = useState("");

  async function pick(e) {
    const file = e.target.files[0];
    setData(null); setOff({}); setReplace(false); setNote(""); setError("");
    if (!file) return;
    try { setData(parseExport(await file.text(), keys)); } catch (err) { setError(err.message || "This file could not be read."); }
  }

  const plan = useMemo(() => data && planImport(db, data, keys, { replace, newId }), [db, data, keys, replace, newId]);
  const days = useMemo(() => data?.personalDays && personal.days && planDays(personal.days, data.personalDays, { unlocked: personal.unlocked, replace }),
    [data, personal.days, personal.unlocked, replace]);
  const rows = plan ? [...plan.sections.map(s => ({ ...s, label: labels[s.key] || s.key })), ...(days ? [{ key: "personalDays", label: "Journal and daily reading", ...days }] : [])] : [];
  const on = rows.filter(r => !off[r.key]);
  const total = k => on.reduce((n, r) => n + r[k], 0);
  const changes = total("added") + (replace ? total("differs") : 0);
  const syllabusLeftOut = off.syllabus && rows.some(r => r.key === "syllabus" && r.added);

  function run() {
    if (replace && total("differs")) onBackup();
    const chosen = plan.sections.filter(s => !off[s.key]);
    // Merged again on whatever is newest: another device may have saved since.
    const merge = key => prev => planImport({ ...db, [key]: prev }, data, [key], { replace, newId }).sections[0].value;
    chosen.filter(s => s.added || (replace && s.differs)).forEach(s => updateSlice(s.key, merge(s.key)));
    // Starter syllabus rows get new ids on every load until they are saved, so
    // save them once other records point at them.
    if (plan.relinked && !chosen.some(s => s.key === "syllabus" && (s.added || (replace && s.differs)))) updateSlice("syllabus", prev => [...prev]);
    const missed = days && !off.personalDays ? days.patches.filter(([day, patch]) => !personal.change(day, patch)).length : 0;
    setNote(`Import done: ${total("added")} added${replace ? `, ${total("differs")} replaced with the file's version` : ""}.${missed ? ` ${missed} journal day${missed === 1 ? " was" : "s were"} left out because the journal locked. Unlock it and import again.` : ""}`);
    setData(null);
  }

  return (
    <div className="ucc-card">
      <h3>Import from JSON</h3>
      <p className="ucc-tiny">Bring back a file saved with “Export all as JSON”. You see what will change before anything is saved, and importing never deletes anything.</p>
      {blocked ? <p role="alert">Your last change hasn't been saved yet. You can import once it has.</p> : (
        <input type="file" accept=".json,application/json" aria-label="JSON file" onClick={e => { e.target.value = ""; }} onChange={pick} />
      )}
      {error && <p role="alert" style={{ color: "var(--red)" }}>{error}</p>}
      {note && <p role="status">{note}</p>}
      {plan && !blocked && (
        <>
          <table className="ucc-table" style={{ margin: "12px 0" }}>
            <thead><tr><th>Section</th><th>New</th><th>Different here</th><th>Already here</th><th>Can't be read</th></tr></thead>
            <tbody>
              {rows.map(r => (
                <tr key={r.key}>
                  <td><label><input type="checkbox" checked={!off[r.key]} onChange={e => setOff(o => ({ ...o, [r.key]: !e.target.checked }))} /> {r.label}</label></td>
                  <td>{r.added || "–"}</td><td>{r.differs || "–"}</td><td>{r.same || "–"}</td><td>{r.invalid || "–"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {total("differs") > 0 && (
            <fieldset style={{ border: 0, padding: 0, margin: "0 0 12px" }}>
              <legend>For the {total("differs")} that are different here:</legend>
              <label style={{ display: "block", padding: "6px 0" }}><input type="radio" name="json-differs" checked={!replace} onChange={() => setReplace(false)} /> Keep what is in the app</label>
              <label style={{ display: "block", padding: "6px 0" }}><input type="radio" name="json-differs" checked={replace} onChange={() => setReplace(true)} /> Use the file's version (a backup of the app downloads first)</label>
            </fieldset>
          )}
          {data.personalDays && !personal.days && <p className="ucc-tiny">Your journal has not loaded, so its days are left out.</p>}
          {days && !off.personalDays && days.wordsKept > 0 && <p className="ucc-tiny">{days.wordsKept} day{days.wordsKept === 1 ? " has" : "s have"} different journal words in the file. The words already in your journal are always kept.</p>}
          {days?.locked > 0 && <p className="ucc-tiny">{days.locked} day{days.locked === 1 ? " has" : "s have"} journal text that can't be added while your journal is locked. Unlock it on the Journal tab first to include it.</p>}
          {syllabusLeftOut && <p className="ucc-tiny">Without the new Syllabus rows, some topics on imported records may not show their names.</p>}
          <button className="ucc-btn primary" disabled={!changes} onClick={run}><Upload size={14} /> {changes ? `Import ${changes}` : "Nothing new to import"}</button>
        </>
      )}
    </div>
  );
}
