// Vercel Function: reads photos of a handwritten diary page and sorts the
// words into the four diary boxes. Nothing is stored or logged here; the
// browser saves the result. The key never reaches the browser.
import Anthropic from "@anthropic-ai/sdk";
import { betaJSONSchemaOutputFormat } from "@anthropic-ai/sdk/helpers/beta/json-schema";
import { createClient } from "@supabase/supabase-js";
import { DIARY_FIELDS } from "../src/routine.js";

export const MAX_PHOTOS = 4;
const KEYS = DIARY_FIELDS.map(([k]) => k);
const FORMAT = betaJSONSchemaOutputFormat({
  type: "object",
  additionalProperties: false,
  required: ["is_diary_page", ...KEYS],
  properties: {
    is_diary_page: { type: "boolean", description: "False if the photos hold no readable handwriting or text." },
    ...Object.fromEntries(DIARY_FIELDS.map(([k, label]) => [k, { type: "string", description: label }])),
  },
});
const PROMPT = `These photos show one day of the writer's own handwritten diary, in page order. Copy their words into the four boxes of their diary app:

${DIARY_FIELDS.map(([k, label]) => `- ${k}: ${label}`).join("\n")}

Use the writer's own words, in the language and script they wrote in. Don't translate, summarise, correct or add anything. If the page has headings, follow them. Otherwise put each sentence in the box it fits best, and put sentences that fit none in "well". Every sentence goes in exactly one box, so nothing is lost or repeated. Leave a box as an empty string when the page has nothing for it. Leave out crossed-out words and the date. Write [?] in place of a word you can't read rather than guessing.`;

const reply = (status, body) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

const signedInUser = async token => {
  const supabase = createClient(process.env.VITE_SUPABASE_URL, process.env.VITE_SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  return (await supabase.auth.getUser(token)).data.user;
};

const readPhotos = photos => new Anthropic({ timeout: 120_000, maxRetries: 1 }).beta.messages.parse({
  model: "claude-opus-5-6",
  max_tokens: 16000,
  output_config: { effort: "medium", format: FORMAT },
  betas: ["server-side-fallback-2026-07-01"],
  fallbacks: "default",
  messages: [{
    role: "user",
    content: [
      ...photos.map(data => ({ type: "image", source: { type: "base64", media_type: "image/jpeg", data } })),
      { type: "text", text: PROMPT },
    ],
  }],
});

export async function handle(request, { getUser = signedInUser, read = readPhotos } = {}) {
  // Sign-ups are open on this app, so being signed in is not enough: only the
  // owner may spend the owner's AI credit. Unset means nobody.
  const token = (request.headers.get("authorization") || "").replace(/^Bearer /, "");
  const user = token && await getUser(token).catch(() => null);
  if (!user) return reply(401, { error: "Please sign in again, then upload the photo." });
  if (!process.env.ANTHROPIC_API_KEY || !process.env.DIARY_OWNER_ID) return reply(503, { error: "Photo reading is not set up yet. Your diary has not changed." });
  if (user.id !== process.env.DIARY_OWNER_ID) return reply(403, { error: "Photo reading is only available to this app's owner." });

  const photos = (await request.json().catch(() => null))?.photos;
  if (!Array.isArray(photos) || !photos.length || photos.length > MAX_PHOTOS || !photos.every(p => typeof p === "string" && /^\/9j\/[\w+/]+=*$/.test(p))) {
    return reply(400, { error: `Please choose 1 to ${MAX_PHOTOS} photos.` });
  }
  let message;
  try {
    message = await read(photos);
  } catch (err) {
    console.error("read-diary failed", err?.status || "", err?.name || "Error"); // never the content
    if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) return reply(502, { error: "The AI key was refused. Check it in Vercel. Your diary has not changed." });
    if (err instanceof Anthropic.RateLimitError) return reply(503, { error: "The AI service is busy. Please try again in a minute." });
    if (err instanceof Anthropic.BadRequestError) return reply(502, { error: "The AI service refused the request. Check that your Anthropic account has credit. Your diary has not changed." });
    return reply(502, { error: "The photo could not be read. Your diary has not changed. Please try again." });
  }
  const out = message.parsed_output;
  if (message.stop_reason !== "end_turn" || !out) return reply(502, { error: "The photo could not be read. Your diary has not changed. Please try again." });
  const boxes = Object.fromEntries(KEYS.map(k => [k, String(out[k] || "").trim()]));
  if (!out.is_diary_page || !Object.values(boxes).some(Boolean)) return reply(422, { error: "No readable writing was found. Try a brighter, closer photo of the page." });
  return reply(200, { boxes, unsure: Object.values(boxes).some(v => v.includes("[?]")) });
}

export const POST = request => handle(request);
