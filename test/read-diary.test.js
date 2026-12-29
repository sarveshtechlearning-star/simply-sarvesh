import test from "node:test";
import assert from "node:assert/strict";
import { handle } from "../api/read-diary.js";
import { addToDiary } from "../src/routine.js";

process.env.ANTHROPIC_API_KEY = "test";
process.env.DIARY_OWNER_ID = "owner";
const page = { is_diary_page: true, intention: "", well: "Went for a walk", way: "[?] calls", next: "" };
async function call({ token = "t", id = "owner", photos = ["/9j/AAAA"], out = page, stop = "end_turn" } = {}) {
  let reads = 0;
  const res = await handle(new Request("http://x/api/read-diary", {
    method: "POST", headers: token ? { authorization: `Bearer ${token}` } : {}, body: JSON.stringify({ photos }),
  }), { getUser: async () => (id ? { id } : null), read: async () => { reads++; return { stop_reason: stop, parsed_output: out }; } });
  return { status: res.status, body: await res.json(), reads };
}

test("the owner's page is sorted into boxes and unclear words are flagged", async () => {
  const r = await call();
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { boxes: { intention: "", well: "Went for a walk", way: "[?] calls", next: "" }, unsure: true });
});
test("nobody else can spend the owner's credit", async () => {
  for (const [opts, status] of [[{ token: "" }, 401], [{ id: null }, 401], [{ id: "stranger" }, 403]]) {
    const r = await call(opts);
    assert.deepEqual([r.status, r.reads], [status, 0]);
  }
  delete process.env.DIARY_OWNER_ID;
  assert.deepEqual(await call().then(r => [r.status, r.reads]), [503, 0]);
  process.env.DIARY_OWNER_ID = "owner";
});
test("bad input never reaches the AI", async () => {
  for (const photos of [[], "x", ["https://example.com/a.jpg"], Array(5).fill("/9j/AAAA")]) {
    assert.deepEqual(await call({ photos }).then(r => [r.status, r.reads]), [400, 0]);
  }
});
test("cut-off, refused and blank pages change nothing", async () => {
  for (const stop of ["max_tokens", "refusal", "schema_enforcement_failed"]) assert.equal((await call({ stop })).status, 502);
  assert.equal((await call({ out: { ...page, is_diary_page: false } })).status, 422);
  assert.equal((await call({ out: { is_diary_page: true, intention: "", well: " ", way: "", next: "" } })).status, 422);
});
test("photo text goes below what was typed, and empty boxes are left alone", () => {
  assert.deepEqual(addToDiary({ well: "Typed", next: "Keep" }, { well: " From page ", way: "New", next: "" }), { well: "Typed\nFrom page", way: "New" });
});
