import test from "node:test";
import assert from "node:assert/strict";
import { createKvSync } from "../src/kvSync.js";

// One shared "database" with version checks, like the real table.
function database(start = {}) {
  let tick = Date.parse("2027-01-01T00:00:00Z");
  const rows = Object.fromEntries(Object.entries(start).map(([k, value]) => [k, { value, at: new Date(tick).toISOString() }]));
  const db = { rows, fail: null, saves: 0 };
  const wait = () => new Promise(r => setTimeout(r, Math.random() * 4));
  db.store = {
    load: async key => { await wait(); return rows[key] ? { ...rows[key] } : null; },
    versions: async () => Object.entries(rows).map(([key, r]) => ({ key, at: r.at })),
    async save(key, value, basedOn) {
      await wait();
      if (db.fail === "before") throw new Error("offline");
      if ((rows[key]?.at ?? null) !== basedOn) return { conflict: true };
      const at = arguments[3] && db.useGivenTime ? arguments[3] : new Date(++tick).toISOString();
      rows[key] = { value, at };
      db.saves++;
      if (db.fail === "after") throw new Error("reply lost");
      return { at };
    },
  };
  return db;
}
function device(db, seen = {}) {
  const status = [];
  const sync = createKvSync(db.store, { initial: () => [], onValue: (k, v) => { seen[k] = v; }, onStatus: s => status.push(s.state) });
  sync.seed(Object.entries(db.rows).map(([key, r]) => ({ key, ...r })));
  return { sync, seen, status };
}
const add = x => list => [...list, x];

test("a page left open does not erase what the phone saved", async () => {
  const db = database({ list: ["old"] }), web = device(db), phone = device(db);
  phone.sync.change("list", add("phone"));
  await phone.sync.flushAll();
  await new Promise(r => setTimeout(r, 20));
  web.sync.change("list", add("web")); // the web page still thinks it is ["old"]
  await new Promise(r => setTimeout(r, 60));
  assert.deepEqual(db.rows.list.value, ["old", "phone", "web"]);
  assert.deepEqual(web.seen.list, ["old", "phone", "web"]);
});

test("two devices creating the same section keep both entries", async () => {
  const db = database(), a = device(db), b = device(db);
  a.sync.change("list", add("a")); b.sync.change("list", add("b"));
  await new Promise(r => setTimeout(r, 80));
  assert.deepEqual([...db.rows.list.value].sort(), ["a", "b"]);
});

test("a burst of edits ends on the last one, with few saves", async () => {
  const db = database({ n: 0 }), { sync, status } = device(db);
  for (let i = 1; i <= 50; i++) sync.change("n", () => i);
  await new Promise(r => setTimeout(r, 60));
  assert.equal(db.rows.n.value, 50);
  assert.ok(db.saves <= 3);
  assert.equal(status.at(-1), "saved");
});

test("a failed save is kept and sent later", async () => {
  const db = database({ list: [] }), { sync, status } = device(db);
  db.fail = "before";
  sync.change("list", add("x"), "note x");
  await new Promise(r => setTimeout(r, 30));
  assert.equal(status.at(-1), "error");
  assert.deepEqual(sync.pending(), ["note x"]);
  db.fail = null;
  await sync.flushAll();
  assert.deepEqual(db.rows.list.value, ["x"]);
  assert.deepEqual(sync.pending(), []);
});

test("a save whose reply was lost is not applied twice", async () => {
  const db = database({ list: [] }), { sync } = device(db);
  db.useGivenTime = true; db.fail = "after";
  sync.change("list", add("x"));
  await new Promise(r => setTimeout(r, 30));
  db.fail = null;
  sync.change("list", add("y"));
  await new Promise(r => setTimeout(r, 40));
  assert.deepEqual(db.rows.list.value, ["x", "y"]);
});

test("pull shows other devices' changes", async () => {
  const db = database({ list: [] }), web = device(db), phone = device(db);
  phone.sync.change("list", add("phone"));
  await new Promise(r => setTimeout(r, 30));
  await web.sync.pull();
  assert.deepEqual(web.seen.list, ["phone"]);
});
