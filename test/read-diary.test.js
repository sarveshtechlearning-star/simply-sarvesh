import test from "node:test";
import assert from "node:assert/strict";
import { GET, handle } from "../api/read-diary.js";
import { sealForServer } from "../src/photoSeal.js";
import { addToDiary } from "../src/routine.js";

process.env.ANTHROPIC_API_KEY = "test";
process.env.DIARY_OWNER_ID = "owner";
const serverPublic = new Uint8Array(await (await GET()).arrayBuffer());
const page = { is_diary_page: true, intention: "", well: "Went for a walk", way: "[?] calls", next: "" };
async function call({ token = "t", id = "owner", photos = ["/9j/AAAA"], out = page, stop = "end_turn", raw } = {}) {
  let reads = 0, seen;
  const { body, openReply } = raw ? { body: raw } : await sealForServer({ photos }, serverPublic);
  const res = await handle(new Request("http://x/api/read-diary", {
    method: "POST", headers: token ? { authorization: `Bearer ${token}` } : {}, body,
  }), { getUser: async () => (id ? { id } : null), read: async p => { reads++; seen = p; return { stop_reason: stop, parsed_output: out }; } });
  const bytes = new Uint8Array(await res.arrayBuffer());
  return { status: res.status, reads, seen, sent: body, bytes, body: res.ok ? await openReply(bytes) : JSON.parse(new TextDecoder().decode(bytes)) };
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

test("photos and text are unreadable on the way, both directions", async () => {
  const r = await call({ photos: ["/9j/SECRETPAGE"] }), text = b => Buffer.from(b).toString("latin1");
  assert.deepEqual(r.seen, ["/9j/SECRETPAGE"]);
  assert.ok(!text(r.sent).includes("SECRETPAGE") && !text(r.sent).includes("photos"));
  assert.ok(!text(r.bytes).includes("walk") && !text(r.bytes).includes("boxes"));
});
test("an unencrypted, altered or wrongly addressed photo is refused", async () => {
  const good = (await sealForServer({ photos: ["/9j/AAAA"] }, serverPublic)).body, altered = good.slice();
  altered[altered.length - 1] ^= 1;
  const plain = new TextEncoder().encode(JSON.stringify({ photos: ["/9j/AAAA"] }));
  for (const raw of [plain, altered, new Uint8Array(0)]) assert.deepEqual(await call({ raw }).then(r => [r.status, r.reads]), [400, 0]);
  process.env.ANTHROPIC_API_KEY = "another";
  assert.deepEqual(await call({ raw: good }).then(r => [r.status, r.reads]), [400, 0]);
  process.env.ANTHROPIC_API_KEY = "test";
});
test("a full-size upload can be encrypted", async () => {
  const big = "/9j/" + "A".repeat(3_000_000);
  assert.equal((await call({ photos: [big] })).seen[0].length, big.length);
});
