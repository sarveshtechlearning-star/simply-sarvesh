// Sends the phone notifications. Called every minute by the database job (with
// its secret), and by the phone app for the public key and for a test.
import { createClient } from "npm:@supabase/supabase-js@2.45.4";
import webpush from "npm:web-push@3.6.7";
import { dueNow } from "./due.js";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" };
const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: CORS });
const must = ({ data, error }: any) => { if (error) throw error; return data; };

async function config() {
  const read = async () => must(await db.from("push_config").select("*").single());
  const c = await read();
  if (c.public_key) return c;
  const k = webpush.generateVAPIDKeys();
  must(await db.from("push_config").update({ public_key: k.publicKey, private_key: k.privateKey }).eq("only_row", true).is("public_key", null));
  return read();
}

// True once the phone's push service has taken it. A phone that is gone is forgotten.
async function send(c: any, sub: any, message: unknown) {
  try {
    const r = webpush.generateRequestDetails({ endpoint: sub.endpoint, keys: sub.keys }, JSON.stringify(message), {
      TTL: 600, urgency: "high",
      vapidDetails: { subject: "https://github.com/sarveshtechlearning-star/simply-sarvesh", publicKey: c.public_key, privateKey: c.private_key },
    });
    const res = await fetch(r.endpoint, { method: "POST", headers: r.headers, body: r.body, signal: AbortSignal.timeout(8000) });
    if (res.status === 404 || res.status === 410) await db.from("push_subscriptions").delete().eq("endpoint", sub.endpoint);
    if (!res.ok) console.error("push refused", res.status);
    return res.ok;
  } catch (e) {
    console.error("push failed", (e as Error).message);
    return false;
  }
}

async function sendDue(c: any) {
  const [people, subs] = await Promise.all([db.rpc("push_plans").then(must), db.from("push_subscriptions").select("*").then(must)]);
  const now = new Date();
  let sent = 0;
  for (const person of people) {
    const phones = subs.filter((s: any) => s.user_id === person.user_id);
    if (!phones.length) continue;
    for (const item of dueNow(person, now, phones[0].tz)) {
      // Claimed first, so two overlapping runs can't both send it.
      const { error } = await db.from("push_sent").insert({ user_id: person.user_id, tag: item.tag });
      if (error?.code === "23505") continue;
      if (error) throw error;
      const ok = await Promise.all(phones.map((s: any) => send(c, s, item)));
      if (ok.some(Boolean)) sent++;
      else await db.from("push_sent").delete().eq("user_id", person.user_id).eq("tag", item.tag); // try again next minute
    }
  }
  return sent;
}

Deno.serve(async req => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const { action } = await req.json().catch(() => ({}));
    const c = await config();
    if (action === "key") return reply({ key: c.public_key });
    if (action === "due") {
      if (req.headers.get("x-cron-secret") !== c.cron_secret) return reply({ error: "Not allowed" }, 401);
      return reply({ sent: await sendDue(c) });
    }
    if (action === "test") {
      const { data } = await db.auth.getUser((req.headers.get("Authorization") || "").replace("Bearer ", ""));
      if (!data?.user) return reply({ error: "Not signed in" }, 401);
      const subs = must(await db.from("push_subscriptions").select("*").eq("user_id", data.user.id));
      const ok = await Promise.all(subs.map((s: any) => send(c, s, { tag: "test", title: "Reminders are working", body: "You'll get one 5 minutes before each task.", url: "/m/" })));
      return reply({ sent: ok.filter(Boolean).length });
    }
    return reply({ error: "Unknown action" }, 400);
  } catch (e) {
    console.error((e as Error).message || e);
    return reply({ error: "Something went wrong" }, 500);
  }
});
