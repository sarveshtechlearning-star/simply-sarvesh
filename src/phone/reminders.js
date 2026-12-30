// Turning this phone's notifications on and off. What is sent, and when, is
// decided by supabase/functions/send-reminders.
import { supabase } from "../supabaseClient.js";

const ON = "simply-sarvesh-reminders";
const remember = on => { try { on ? localStorage.setItem(ON, "1") : localStorage.removeItem(ON); } catch { /* storage off */ } };
const wanted = () => { try { return localStorage.getItem(ON) === "1"; } catch { return false; } };
export const supported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

const call = async action => {
  const { data, error } = await supabase.functions.invoke("send-reminders", { body: { action } });
  if (error) throw new Error("Could not reach the reminder service. Check your internet and try again.");
  return data;
};
const bytes = key => Uint8Array.from(atob(key.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
const current = async () => (await navigator.serviceWorker.getRegistration("/m/"))?.pushManager.getSubscription();

async function subscribe() {
  await navigator.serviceWorker.register("/m/sw.js", { scope: "/m/" });
  const reg = await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription()) || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes((await call("key")).key) }));
  const { endpoint, keys } = sub.toJSON();
  const { error } = await supabase.from("push_subscriptions").upsert({ endpoint, keys, tz: Intl.DateTimeFormat().resolvedOptions().timeZone });
  if (error) throw new Error("Could not save this phone for reminders. Try again.");
  remember(true);
}

// On opening the app. Signs the phone up again if its subscription had lapsed.
export async function reminderState() {
  if (!supported()) return "unsupported";
  if (Notification.permission === "denied") return "blocked";
  if (Notification.permission !== "granted" || !wanted()) return "off";
  await subscribe().catch(() => {}); // offline: still on, refreshed next time
  return "on";
}
export async function turnOn() {
  const answer = await Notification.requestPermission();
  if (answer === "denied") return "blocked";
  if (answer !== "granted") return "off";
  await subscribe();
  return "on";
}
export async function turnOff() {
  if (!supported()) return "off";
  const sub = await current();
  if (sub) {
    const { error } = await supabase.from("push_subscriptions").delete().eq("endpoint", sub.endpoint);
    if (error) throw new Error("Could not turn reminders off. Check your internet and try again.");
    await sub.unsubscribe();
  }
  remember(false);
  return "off";
}
export async function sendTest() {
  if (!(await call("test")).sent) throw new Error("The test could not be sent. Turn reminders off and on, then try again.");
}
