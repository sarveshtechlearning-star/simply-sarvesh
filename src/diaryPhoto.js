import { supabase } from "./supabaseClient.js";

export const MAX_PHOTOS = 4;
const MAX_SIDE = 2000;

// Phone photos are far bigger than handwriting needs, and Vercel refuses
// requests over 4.5 MB, so each one is redrawn smaller as a JPEG first.
async function shrink(file) {
  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error("This browser can't open that photo. Please save it as JPG or PNG and try again.");
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL("image/jpeg", 0.8).split(",")[1];
}

export async function readDiaryPhotos(files) {
  if (files.length > MAX_PHOTOS) throw new Error(`Please choose up to ${MAX_PHOTOS} photos at a time.`);
  const photos = [];
  for (const f of files) photos.push(await shrink(f));
  const { data } = await supabase.auth.getSession();
  let res;
  try {
    res = await fetch("/api/read-diary", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session?.access_token}` },
      body: JSON.stringify({ photos }),
    });
  } catch {
    throw new Error("Could not reach the server. Your diary has not changed. Please try again.");
  }
  const body = await res.json().catch(() => null);
  if (!res.ok || !body?.boxes) throw new Error(body?.error || "The photo could not be read. Your diary has not changed. Please try again.");
  return body;
}
