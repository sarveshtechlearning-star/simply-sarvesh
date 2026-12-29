// Keeps saved sections (kv_store rows) in step between devices. The web app and
// the phone app both save through this, so neither can overwrite the other.
//
// A section is one JSON value, always saved whole. Every save says which
// version it was based on. If another device saved in between, the save is
// refused; the newer value is then fetched and this device's unsaved changes
// are applied on top of it. So a change must be a function of the old value.
//
// Per section only one save is ever in flight, and everything changed
// meanwhile goes into the next one, so a slow network can't reorder them.
const sameTime = (a, b) => !!a && !!b && Date.parse(a) === Date.parse(b);

// store: { load(key) -> {value, at} | null, save(key, value, basedOn) ->
//   {at} | {conflict, tried}, versions() -> [{key, at}] }
export function createKvSync(store, { initial, onValue, onStatus = () => {} }) {
  const sections = new Map();
  const section = key => {
    if (!sections.has(key)) sections.set(key, { at: null, value: initial(key), changes: [], busy: false, tried: null, error: null });
    return sections.get(key);
  };
  const report = () => {
    const all = [...sections.values()];
    const failed = [...sections].find(([, s]) => s.error);
    onStatus({ state: failed ? "error" : all.some(s => s.changes.length || s.busy) ? "saving" : "saved", key: failed?.[0], error: failed?.[1].error });
  };

  // Takes in what another device saved, keeping this device's unsaved changes.
  async function rebase(key, s) {
    const row = await store.load(key);
    // Our own save did arrive, only its reply was lost: nothing to redo.
    if (row && sameTime(row.at, s.tried?.at)) {
      s.at = row.at;
      s.changes.splice(0, s.tried.count);
      s.tried = null;
      return;
    }
    s.tried = null;
    s.at = row?.at ?? null;
    s.value = s.changes.reduce((v, c) => c.apply(v), row ? row.value : initial(key));
    onValue(key, s.value);
  }

  async function flush(key) {
    const s = section(key);
    if (s.busy) return;
    s.busy = true;
    s.error = null;
    report();
    try {
      while (s.changes.length) {
        if (s.tried) { await rebase(key, s); continue; } // unsure if the last save arrived
        const count = s.changes.length, at = new Date().toISOString();
        s.tried = { at, count };
        const result = await store.save(key, s.value, s.at, at);
        if (result.conflict) { s.tried = null; await rebase(key, s); continue; }
        s.at = result.at;
        s.changes.splice(0, count);
        s.tried = null;
        report();
      }
    } catch (e) {
      s.error = e?.message || String(e);
    }
    s.busy = false;
    report();
  }

  return {
    seed(rows) { rows.forEach(r => Object.assign(section(r.key), { value: r.value, at: r.at })); },
    get: key => section(key).value,
    // `note` travels with the change until it is saved; see pending().
    change(key, apply, note) {
      const s = section(key), next = apply(s.value);
      if (next === s.value) return;
      s.value = next;
      s.changes.push({ apply, note });
      onValue(key, next);
      flush(key);
    },
    pending: () => [...sections.values()].flatMap(s => s.changes.map(c => c.note)),
    flushAll: () => Promise.all([...sections].filter(([, s]) => s.changes.length).map(([k]) => flush(k))),
    // Shows what other devices saved. Sections still being saved here are left alone.
    async pull() {
      for (const { key, at } of await store.versions()) {
        const s = section(key);
        const idle = () => !s.busy && !s.changes.length;
        if (!idle() || sameTime(at, s.at)) continue;
        const row = await store.load(key);
        if (!row || !idle()) continue;
        s.at = row.at;
        s.value = row.value;
        onValue(key, row.value);
      }
    },
  };
}

// The Supabase side. `keys` limits which sections are read.
export function kvStore(supabase, userId, keys) {
  const table = () => supabase.from("kv_store");
  const must = ({ data, error }) => { if (error) throw error; return data; };
  return {
    loadAll: async () => must(await table().select("key,value,at:updated_at").eq("user_id", userId).in("key", keys)),
    versions: async () => must(await table().select("key,at:updated_at").eq("user_id", userId).in("key", keys)),
    load: async key => must(await table().select("value,at:updated_at").eq("user_id", userId).eq("key", key))[0] || null,
    async save(key, value, basedOn, at) {
      if (!basedOn) {
        const { data, error } = await table().insert({ user_id: userId, key, value, updated_at: at }).select("at:updated_at");
        if (error?.code === "23505") return { conflict: true }; // another device made it first
        return must({ data, error })[0];
      }
      const rows = must(await table().update({ value, updated_at: at })
        .eq("user_id", userId).eq("key", key).eq("updated_at", basedOn).select("at:updated_at"));
      return rows[0] || { conflict: true };
    },
  };
}
