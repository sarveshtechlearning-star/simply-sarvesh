// Google sign-in script and the Calendar + Tasks sync, shared by the web app
// and the phone app. Drive stays in App.jsx.
let gisLoadPromise = null;
// A failed load is forgotten, so the next try starts again.
export function loadGoogleIdentityScript() {
  if (gisLoadPromise) return gisLoadPromise;
  gisLoadPromise = new Promise((resolve, reject) => {
    if (window.google?.accounts?.oauth2) { resolve(); return; }
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => { gisLoadPromise = null; reject(new Error("Could not load Google Identity Services — check your connection.")); };
    document.head.appendChild(script);
  });
  return gisLoadPromise;
}


/* ============================================================
   GOOGLE CALENDAR + TASKS INTEGRATION (Today's Planner -> Google)
   Mirrors the Drive integration above: same Google Cloud project/
   VITE_GOOGLE_CLIENT_ID. Each active task gets BOTH a Calendar Event (for
   the timed slot — Events have no completion checkbox, that's not a thing
   Google Calendar supports) AND a linked Google Task (for the checkbox —
   Tasks only carry a due *date*, no time-of-day, so neither product alone
   covers both needs). One combined scope (calendar.events + tasks) rather
   than two separate token clients, since these two calls always happen
   together for this one feature — a Drive-only grant from before this
   feature existed still doesn't silently cover either of these. First use
   opens Google's consent popup for both scopes at once; later calls in the
   same session are silent until the token expires. See README section 6
   for the one-time Google Cloud Console setup (enabling the Calendar API
   and the Tasks API) this requires.
   ============================================================ */
const CALENDAR_SCOPE = "https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/tasks";
let gisCalendarTokenClient = null;
let windowFailed = () => {};
let cachedCalendarToken = null; // { token, expiresAt }

async function getCalendarAccessToken() {
  const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID;
  if (!clientId) throw new Error("Google Calendar isn't configured yet — add VITE_GOOGLE_CLIENT_ID to your .env (see README).");
  if (cachedCalendarToken && cachedCalendarToken.expiresAt > Date.now() + 30000) return cachedCalendarToken.token;
  await loadGoogleIdentityScript();
  if (!gisCalendarTokenClient) {
    gisCalendarTokenClient = window.google.accounts.oauth2.initTokenClient({ client_id: clientId, scope: CALENDAR_SCOPE, callback: () => {}, error_callback: e => windowFailed(e) });
  }
  function requestToken(prompt) {
    return new Promise((resolve, reject) => {
      // Google's window was blocked or closed: without this the wait never ends.
      windowFailed = e => reject(Object.assign(new Error(e?.type === "popup_failed_to_open" ? "Google's sign-in window was blocked. Allow pop-ups for this site, then try again." : "Google's window was closed before access was given. Try again."), { noWindow: true }));
      gisCalendarTokenClient.callback = (resp) => {
        if (resp.error) { reject(new Error(resp.error_description || resp.error)); return; }
        cachedCalendarToken = { token: resp.access_token, expiresAt: Date.now() + (resp.expires_in || 3600) * 1000 };
        resolve(resp.access_token);
      };
      gisCalendarTokenClient.requestAccessToken({ prompt });
    });
  }
  try {
    return await requestToken("");
  } catch (e) {
    if (e.noWindow) throw e;
    return requestToken("consent");
  }
}

// Shared by both the Calendar API and the Tasks API calls below — same
// Bearer-token REST pattern, just different hosts/paths.
async function googleApiFetch(url, accessToken, options = {}) {
  const res = await fetch(url, {
    ...options,
    headers: { ...(options.headers || {}), Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Google request failed (${res.status}). ${body.slice(0, 200)}`);
  }
  return res;
}

// Wall-clock date+time (no Z suffix) plus an explicit IANA timeZone field —
// the Calendar API places the event at that local time in that zone, which
// is simpler and less error-prone here than converting to UTC ourselves.
// `mins` can exceed 1440 for a block that runs past midnight; rolls the
// event onto the correct calendar date, same overflow handling as
// minutesToTime()/the earlier link-based version of this feature.
function calendarDateTime(dateISO, mins) {
  const days = Math.floor(mins / 1440);
  const [y, m, d] = dateISO.split("-").map(Number), date = new Date(y, m - 1, d + days);
  const wrapped = ((mins % 1440) + 1440) % 1440;
  const hh = Math.floor(wrapped / 60), mm = wrapped % 60;
  const pad = n => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(hh)}:${pad(mm)}:00`;
}

// Returns the created event's { id, htmlLink } (not just fire-and-forget)
// so the caller can link a Task's notes back to it, and so the event
// itself can be patched afterward with a description pointing at that
// Task once it exists (see addBlocksToGoogleCalendar below) — Calendar's
// own `htmlLink` is an absolute, Google-hosted URL to view this exact
// event, no guessing at a URL format ourselves.
async function createCalendarEvent(accessToken, { summary, dateISO, startMin, endMin }) {
  const end = endMin > startMin ? endMin : startMin + 30; // guard a zero/negative-length slot
  let timeZone;
  try { timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { timeZone = undefined; }
  const event = {
    summary,
    start: { dateTime: calendarDateTime(dateISO, startMin), ...(timeZone ? { timeZone } : {}) },
    end: { dateTime: calendarDateTime(dateISO, end), ...(timeZone ? { timeZone } : {}) },
    // Overrides the calendar's own default reminder (commonly 30 min
    // before) with a single 5-min-before popup, per Sarvesh's request —
    // useDefault: false is required for `overrides` to take effect at all.
    reminders: { useDefault: false, overrides: [{ method: "popup", minutes: 5 }] },
  };
  const res = await googleApiFetch("https://www.googleapis.com/calendar/v3/calendars/primary/events", accessToken, {
    method: "POST",
    body: JSON.stringify(event),
  });
  return res.json(); // { id, htmlLink, ... }
}

// Partial update (PATCH semantics — only touches the fields given) used
// here purely to add the cross-reference to the linked Task once it
// exists, i.e. after createCalendarEvent has already run.
async function setCalendarEventDescription(accessToken, eventId, description) {
  await googleApiFetch(`https://www.googleapis.com/calendar/v3/calendars/primary/events/${eventId}`, accessToken, {
    method: "PATCH",
    body: JSON.stringify({ description }),
  });
}

// Re-syncs an already-created event's title/time in place, used on repeat
// "Add to Google Calendar" clicks so an edited duration/label updates the
// existing event instead of leaving a stale one behind alongside a new
// duplicate. Same shape as createCalendarEvent's body, PATCHed instead of
// POSTed. Throws (with a "(404)" in the message) if the event no longer
// exists on Google's side — callers use that to fall back to recreating it.
async function updateCalendarEvent(accessToken, eventId, { summary, dateISO, startMin, endMin }) {
  const end = endMin > startMin ? endMin : startMin + 30;
  let timeZone;
  try { timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { timeZone = undefined; }
  const res = await googleApiFetch(`https://www.googleapis.com/calendar/v3/calendars/primary/events/${eventId}`, accessToken, {
    method: "PATCH",
    body: JSON.stringify({
      summary,
      start: { dateTime: calendarDateTime(dateISO, startMin), ...(timeZone ? { timeZone } : {}) },
      end: { dateTime: calendarDateTime(dateISO, end), ...(timeZone ? { timeZone } : {}) },
    }),
  });
  return res.json();
}

// Used when a synced block gets skipped — the session isn't happening, so
// its Calendar event shouldn't keep sitting on the calendar. Calendar
// returns 410 Gone (not 404) for an event already deleted/cancelled;
// callers treat either as "already clean" rather than a real failure.
async function deleteCalendarEvent(accessToken, eventId) {
  await googleApiFetch(`https://www.googleapis.com/calendar/v3/calendars/primary/events/${eventId}`, accessToken, {
    method: "DELETE",
  });
}

// Google Tasks' `due` field is date-only — the API accepts a full RFC3339
// timestamp but only the date portion is honored/shown, so this always
// uses midnight UTC on the task's date rather than trying to carry the
// block's actual start time (Tasks has no concept of a time-of-day at
// all). "@default" is the built-in alias for the signed-in user's default
// task list — same idea as Calendar's "primary", no separate lookup call
// needed to find/create a list first. Returns the created task's
// { id, webViewLink } — Tasks' own absolute, Google-hosted URL to view
// this exact task — for the same cross-referencing reason as the event's
// htmlLink above.
async function createTask(accessToken, { title, dateISO, notes }) {
  const task = { title, due: `${dateISO}T00:00:00.000Z`, ...(notes ? { notes } : {}) };
  const res = await googleApiFetch("https://tasks.googleapis.com/tasks/v1/lists/@default/tasks", accessToken, {
    method: "POST",
    body: JSON.stringify(task),
  });
  return res.json(); // { id, webViewLink, ... }
}

// Re-syncs an already-created task's title/notes in place — counterpart to
// updateCalendarEvent above, same reasoning and same 404-means-recreate
// contract for callers.
async function updateTask(accessToken, taskId, { title, notes }) {
  const res = await googleApiFetch(`https://tasks.googleapis.com/tasks/v1/lists/@default/tasks/${taskId}`, accessToken, {
    method: "PATCH",
    body: JSON.stringify({ title, ...(notes ? { notes } : {}) }),
  });
  return res.json();
}

// Counterpart to deleteCalendarEvent above, for the linked Task.
async function deleteTask(accessToken, taskId) {
  await googleApiFetch(`https://tasks.googleapis.com/tasks/v1/lists/@default/tasks/${taskId}`, accessToken, {
    method: "DELETE",
  });
}

// Creates or updates one Calendar event (the timed slot) AND one linked
// Task (the completion checkbox) per block, sequentially — so one failure
// is attributable to one task rather than an ambiguous batch error, and to
// stay well clear of any per-second rate limit. True merging of the two
// into a single item isn't possible on Google's side (Events and Tasks
// are separate object types with no shared UI representation), so
// instead each cross-references the other: the event's description gets
// a link to the task, and the task's notes get a link back to the event.
//
// Idempotent on repeat clicks: each block carries its own
// `googleSync: { eventId, taskId }` once synced (persisted by the caller
// via updateBlock), so a later click PATCHes the existing event/task in
// place — picking up an edited duration/label — instead of creating a
// second copy. If Google 404s on a PATCH (the item was deleted on
// Google's side), that half self-heals by recreating it, same pattern as
// the Drive-folder self-heal elsewhere in this file. Whichever id ends up
// current (new, updated, or unchanged-on-failure) is returned per block in
// `results` so the caller can persist it; a block that fails outright
// keeps whatever id it already had, so a retry only re-attempts the part
// that actually failed rather than duplicating the part that already
// worked.
//
// IMPORTANT — Calendar doesn't actually delete events, it soft-deletes
// them (status flips to "cancelled", the resource sticks around). So a
// stale eventId from a manually- or previously-deleted event does NOT
// 404 on PATCH — it returns 200 with the event still cancelled/invisible,
// which looks like a clean success. The 404 self-heal above only catches
// a truly-gone id; there's a second check right after the PATCH for
// `event.status === "cancelled"` that catches this soft-deleted case and
// discards it in favor of a fresh event. Same defensive check on the
// Tasks side (`task.deleted`), though that's unconfirmed to actually
// occur there — cheap insurance either way.
//
// A block the user has since skipped is handled separately: it's no
// longer synced going forward, so if it already has a googleSync id from
// an earlier sync, that event/task is deleted rather than left stale on
// the calendar. A skipped block with no prior sync is a pure no-op — it's
// simply excluded from results. Deleting an already-gone event/task
// (404/410) counts as clean, not a failure, so a second cleanup click
// doesn't report an error.
//
// Returns a summary rather than throwing on a partial failure, so the
// rest of the day's tasks still sync/clean up even if one fails.
//
// `onResult` gets each block's ids as soon as Google returns them, so the phone
// can save them one by one: ids lost to a closed app would mean duplicates.
let syncing = false;
export async function addBlocksToGoogleCalendar(dateISO, blocks, onResult) {
  if (syncing) throw new Error("Still adding your tasks. Wait a moment, then try again.");
  syncing = true;
  try {
    return await syncBlocks(dateISO, blocks, onResult);
  } finally {
    syncing = false;
  }
}

async function syncBlocks(dateISO, blocks, onResult) {
  const accessToken = await getCalendarAccessToken();
  let succeeded = 0;
  let removed = 0;
  const failed = [];
  const results = [];
  const keep = r => { results.push(r); onResult?.(r); };
  for (const b of blocks) {
    const existingEventId = b.googleSync?.eventId;
    const existingTaskId = b.googleSync?.taskId;

    if (b.skipped) {
      if (!existingEventId && !existingTaskId) continue; // never synced — nothing to clean up
      const problems = [];
      if (existingEventId) {
        try {
          await deleteCalendarEvent(accessToken, existingEventId);
        } catch (err) {
          if (!/\(404\)|\(410\)/.test(err.message)) problems.push(`event: ${err.message}`);
        }
      }
      if (existingTaskId) {
        try {
          await deleteTask(accessToken, existingTaskId);
        } catch (err) {
          if (!/\(404\)/.test(err.message)) problems.push(`task: ${err.message}`);
        }
      }
      if (problems.length === 0) {
        removed++;
        keep({ id: b.id, googleSync: { eventId: undefined, taskId: undefined } });
      } else {
        failed.push({ label: b.label, message: problems.join("; ") });
        keep({ id: b.id, googleSync: { eventId: existingEventId, taskId: existingTaskId } });
      }
      continue;
    }

    const problems = [];
    let event = null;
    let task = null;

    try {
      if (existingEventId) {
        try {
          event = await updateCalendarEvent(accessToken, existingEventId, { summary: b.label, dateISO, startMin: b.start, endMin: b.end });
          // Google soft-deletes events (status flips to "cancelled") rather
          // than actually removing them — a stale id from a manually- or
          // previously-deleted event PATCHes successfully (200, no error)
          // but stays cancelled/invisible. Treat that the same as a
          // genuinely missing event: discard it and create a fresh one.
          if (event?.status === "cancelled") {
            event = await createCalendarEvent(accessToken, { summary: b.label, dateISO, startMin: b.start, endMin: b.end });
          }
        } catch (err) {
          if (/\(404\)/.test(err.message)) {
            event = await createCalendarEvent(accessToken, { summary: b.label, dateISO, startMin: b.start, endMin: b.end });
          } else {
            throw err;
          }
        }
      } else {
        event = await createCalendarEvent(accessToken, { summary: b.label, dateISO, startMin: b.start, endMin: b.end });
      }
    } catch (err) {
      problems.push(`event: ${err.message}`);
    }

    try {
      const notes = event?.htmlLink ? `Calendar event: ${event.htmlLink}` : undefined;
      if (existingTaskId) {
        try {
          task = await updateTask(accessToken, existingTaskId, { title: b.label, notes });
          // Same defensive check on the Tasks side, in case a deleted task
          // is similarly kept around with a deleted flag rather than a
          // real 404 — cheap to check, costs nothing if Tasks never
          // actually does this.
          if (task?.deleted) {
            task = await createTask(accessToken, { title: b.label, dateISO, notes });
          }
        } catch (err) {
          if (/\(404\)/.test(err.message)) {
            task = await createTask(accessToken, { title: b.label, dateISO, notes });
          } else {
            throw err;
          }
        }
      } else {
        task = await createTask(accessToken, { title: b.label, dateISO, notes });
      }
    } catch (err) {
      problems.push(`task: ${err.message}`);
    }

    if (event && task?.webViewLink) {
      try {
        await setCalendarEventDescription(accessToken, event.id, `Linked task: ${task.webViewLink}`);
      } catch (err) {
        problems.push(`linking event to task: ${err.message}`);
      }
    }

    if (problems.length === 0) succeeded++;
    else failed.push({ label: b.label, message: problems.join("; ") });

    keep({
      id: b.id,
      googleSync: {
        eventId: event?.id ?? existingEventId,
        taskId: task?.id ?? existingTaskId,
      },
    });
  }
  return { succeeded, removed, failed, results };
}
