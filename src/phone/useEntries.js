import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "../supabaseClient.js";
import { createKvSync, kvStore } from "../kvSync.js";
import { applyEntry, PHONE_DEFAULTS } from "./entries.js";

const KEYS = Object.keys(PHONE_DEFAULTS);
const RETRY_MS = 20000;

// Entries are kept on the phone until they are saved, so a dropped signal or a
// closed app loses nothing: they are sent the next time the app opens.
export function useEntries(userId) {
  const [db, setDb] = useState(null);
  const [failed, setFailed] = useState(false);
  const [status, setStatus] = useState("saved");
  const [attempt, setAttempt] = useState(0);
  const syncRef = useRef(null);

  useEffect(() => {
    let live = true, ready = false;
    const box = `simply-sarvesh-unsent-${userId}`;
    const readBox = () => { try { return JSON.parse(localStorage.getItem(box)) || []; } catch { return []; } };
    const store = kvStore(supabase, userId, KEYS);
    const sync = createKvSync(store, {
      initial: key => PHONE_DEFAULTS[key],
      onValue: (key, value) => { if (live) setDb(prev => prev && { ...prev, [key]: value }); },
      onStatus: ({ state }) => {
        try { localStorage.setItem(box, JSON.stringify(sync.pending())); } catch { /* storage full or off: still saved online */ }
        if (live) setStatus(state);
      },
    });
    syncRef.current = null;
    setFailed(false);
    store.loadAll().then(rows => {
      if (!live) return;
      sync.seed(rows);
      readBox().forEach(e => sync.change(e.key, v => applyEntry(v, e), e));
      ready = true;
      syncRef.current = sync;
      setDb(Object.fromEntries(KEYS.map(k => [k, sync.get(k)])));
    }).catch(() => { if (live) setFailed(true); });

    const refresh = () => { if (ready && document.visibilityState === "visible") sync.flushAll().then(sync.pull).catch(() => {}); };
    const retry = setInterval(() => { if (ready && sync.pending().length) sync.flushAll(); }, RETRY_MS);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("online", refresh);
    return () => {
      live = false;
      clearInterval(retry);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("online", refresh);
    };
  }, [userId, attempt]);

  const save = useCallback((key, kind, details) => {
    const entry = { key, kind, ...details };
    syncRef.current?.change(key, v => applyEntry(v, entry), entry);
  }, []);
  const sendAll = useCallback(async () => {
    await syncRef.current?.flushAll();
    return !syncRef.current?.pending().length;
  }, []);
  return { db, failed, status, save, sendAll, retry: () => setAttempt(n => n + 1) };
}
