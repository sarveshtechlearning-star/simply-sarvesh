// Encrypts diary photos on the device for one reader: this app's own server
// function, the only place that can open them. The reply comes back encrypted
// for this one request. This is on top of HTTPS, so logs, network monitors and
// anything else that sees the traffic get only scrambled bytes.
//
// It cannot hide the page from the AI itself, which has to see it to read it.
const CURVE = { name: "ECDH", namedCurve: "P-256" };
const PUB = 65, IV = 12;
const join = (...parts) => new Uint8Array(parts.flatMap(p => [...p]));
const importPublic = raw => crypto.subtle.importKey("raw", raw, CURVE, false, []);

// Separate keys for each direction, tied to both public keys.
async function sharedKeys(privateKey, theirPublic, devicePublic, serverPublic) {
  const secret = await crypto.subtle.deriveBits({ name: "ECDH", public: await importPublic(theirPublic) }, privateKey, 256);
  const base = await crypto.subtle.importKey("raw", secret, "HKDF", false, ["deriveKey"]);
  const key = info => crypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: join(devicePublic, serverPublic), info: new TextEncoder().encode(info) },
    base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  return { photos: await key("diary photos v1"), reply: await key("diary reply v1") };
}
async function lock(key, value) {
  const iv = crypto.getRandomValues(new Uint8Array(IV));
  const text = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(JSON.stringify(value))));
  const out = new Uint8Array(IV + text.length);
  out.set(iv); out.set(text, IV);
  return out;
}
const unlock = async (key, bytes) =>
  JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes.slice(0, IV) }, key, bytes.slice(IV))));

// On the device. A fresh key pair every time, never saved.
export async function sealForServer(value, serverPublic) {
  const pair = await crypto.subtle.generateKey(CURVE, false, ["deriveBits"]);
  const mine = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  const keys = await sharedKeys(pair.privateKey, serverPublic, mine, serverPublic);
  const locked = await lock(keys.photos, value), body = new Uint8Array(PUB + locked.length);
  body.set(mine); body.set(locked, PUB);
  return { body, openReply: bytes => unlock(keys.reply, bytes) };
}

// On the server. `server` is { privateKey, publicKey (raw bytes) }.
export async function openFromDevice(body, server) {
  const device = body.slice(0, PUB);
  const keys = await sharedKeys(server.privateKey, device, device, server.publicKey);
  return { value: await unlock(keys.photos, body.slice(PUB)), sealReply: reply => lock(keys.reply, reply) };
}
