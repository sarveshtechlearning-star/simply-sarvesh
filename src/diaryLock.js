// Encrypts journal text in the browser, so the database only ever holds
// scrambled text. A random key locks the entries; the passphrase locks that
// key. Neither the passphrase nor the open key is ever sent or stored, so a
// forgotten passphrase cannot be recovered by anyone.
import { addToDiary, DIARY_FIELDS, hasDiary } from "./routine.js";

const ITERATIONS = 600000;
export const MIN_PASSPHRASE = 12;
const KEYS = DIARY_FIELDS.map(([k]) => k);
const enc = new TextEncoder();
const random = n => crypto.getRandomValues(new Uint8Array(n));
const toText = bytes => btoa(Array.from(new Uint8Array(bytes), b => String.fromCharCode(b)).join(""));
const toBytes = text => Uint8Array.from(atob(text), c => c.charCodeAt(0));
export const cleanPassphrase = p => p.normalize("NFKC").trim();

const importKey = raw => crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
async function passphraseKey(passphrase, salt, iterations) {
  const base = await crypto.subtle.importKey("raw", enc.encode(cleanPassphrase(passphrase)), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, base,
    { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}
async function wrap(raw, passphrase) {
  const salt = random(16), iv = random(12);
  const key = await passphraseKey(passphrase, salt, ITERATIONS);
  return { v: 1, iterations: ITERATIONS, salt: toText(salt), iv: toText(iv), key: toText(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, raw)) };
}
async function unwrap(record, passphrase) {
  const key = await passphraseKey(passphrase, toBytes(record.salt), record.iterations);
  try {
    return await crypto.subtle.decrypt({ name: "AES-GCM", iv: toBytes(record.iv) }, key, toBytes(record.key));
  } catch {
    throw new Error("That passphrase is not right. Please try again.");
  }
}

// The hint is saved readable, so it must not give any of the words away.
const words = t => cleanPassphrase(t).toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).filter(w => w.length > 2);
export const hintGivesAway = (hint, passphrase) => {
  const squash = t => cleanPassphrase(t).toLowerCase().replace(/\s+/g, "");
  const flat = squash(hint);
  return flat.includes(squash(passphrase)) || words(passphrase).some(w => flat.includes(w));
};

export async function createLock(passphrase) {
  const raw = random(32);
  return { record: await wrap(raw, passphrase), key: await importKey(raw) };
}
export const openLock = async (record, passphrase) => importKey(await unwrap(record, passphrase));
// Same key under a new passphrase, so saved entries need no rewriting.
export const changeLock = async (record, from, to) => wrap(await unwrap(record, from), to);

// The four boxes become one `sealed` value, tied to its own day. A day that is
// already sealed (it could not be opened) passes through untouched.
export async function sealDay(day, data, key) {
  if (data.sealed) return data;
  const rest = Object.fromEntries(Object.entries(data).filter(([k]) => !KEYS.includes(k)));
  if (!hasDiary(data)) return rest;
  const text = Object.fromEntries(KEYS.filter(k => data[k]).map(k => [k, data[k]]));
  const iv = random(12);
  const locked = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: enc.encode(day) }, key, enc.encode(JSON.stringify(text)));
  return { ...rest, sealed: `${toText(iv)}.${toText(locked)}` };
}

// A day that cannot be opened is returned still sealed, never dropped. Plain
// text beside sealed text comes from a page left open since before the lock,
// so it is added below rather than replacing anything.
export async function openDay(day, row, key) {
  if (!row.sealed) return row;
  let text;
  try {
    const [iv, locked] = row.sealed.split(".").map(toBytes);
    text = JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv, additionalData: enc.encode(day) }, key, locked)));
  } catch {
    return row;
  }
  const { sealed, ...rest } = row;
  const extra = Object.fromEntries(KEYS.filter(k => !(text[k] || "").includes((rest[k] || "").trim())).map(k => [k, rest[k]]));
  return { ...rest, ...text, ...addToDiary(text, extra) };
}
