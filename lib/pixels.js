// lib/pixels.js — welke Meta-pixel hoort bij welk landingsdomein (17 dec 2026).
// Bezoekers van justjennybeauty.com (o.a. try.justjennybeauty.com, het agency-domein) → pixel 595625809809184
// met eigen CAPI-token (Vercel: META_CAPI_TOKEN_JJB). Alle andere domeinen → de standaard (META_PIXEL_ID).
// Het landingsdomein komt mee als ?host=… (jjb-track.js) en staat als jjb_host op de betaling/order.
const DEFAULT_ID = () => process.env.META_PIXEL_ID || "";
const DEFAULT_TOKEN = () => process.env.META_CAPI_ACCESS_TOKEN || process.env.META_CAPI_TOKEN || "";

export const JJB_PIXEL_ID = "595625809809184";

export function isJjbHost(host) {
  const h = String(host || "").toLowerCase().split("/")[0].split(":")[0];
  return h === "justjennybeauty.com" || h.endsWith(".justjennybeauty.com");
}

/** { id, token } voor dit landingsdomein. token kan leeg zijn (dan geen CAPI, wel browser-pixel). */
export function pixelFor(host) {
  if (isJjbHost(host)) return { id: process.env.META_PIXEL_ID_JJB || JJB_PIXEL_ID, token: process.env.META_CAPI_TOKEN_JJB || "", jjb: true };
  return { id: DEFAULT_ID(), token: DEFAULT_TOKEN(), jjb: false };
}
