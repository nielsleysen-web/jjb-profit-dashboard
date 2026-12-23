// lib/gsheets.js
// Rijen schrijven in een Google Sheet met hetzelfde service account als Google Drive
// (GOOGLE_SA_EMAIL + GOOGLE_SA_PRIVATE_KEY). De Sheet moet gedeeld zijn met dat
// e-mailadres als Editor, en de Google Sheets API moet aan staan in Google Cloud.

import axios from "axios";
import crypto from "crypto";
import { normalizePrivateKey } from "./gdrive";

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const SHEETS_API = "https://sheets.googleapis.com/v4/spreadsheets";
const SCOPE = "https://www.googleapis.com/auth/spreadsheets";

let tokenCache = { token: null, expiresAt: 0 };
const b64url = (input) => Buffer.from(input).toString("base64url");

async function getToken() {
  if (tokenCache.token && Date.now() < tokenCache.expiresAt - 60000) return tokenCache.token;
  const email = process.env.GOOGLE_SA_EMAIL;
  if (!email) throw new Error("GOOGLE_SA_EMAIL ontbreekt");
  const key = normalizePrivateKey(process.env.GOOGLE_SA_PRIVATE_KEY);
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = b64url(JSON.stringify({ iss: email, scope: SCOPE, aud: TOKEN_URL, iat: now, exp: now + 3600 }));
  const signature = crypto.createSign("RSA-SHA256").update(`${header}.${claim}`).sign(key, "base64url");
  const { data } = await axios.post(
    TOKEN_URL,
    new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${header}.${claim}.${signature}` }).toString(),
    { headers: { "Content-Type": "application/x-www-form-urlencoded" }, timeout: 15000 }
  );
  tokenCache = { token: data.access_token, expiresAt: Date.now() + (data.expires_in || 3600) * 1000 };
  return tokenCache.token;
}

// Kolomletter voor een 1-gebaseerd kolomnummer (1 → A, 17 → Q)
const col = (n) => { let s = ""; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };

/**
 * Zet een rij in het eerste tabblad: bestaat er al een rij met `key` in kolom A,
 * dan wordt die overschreven, anders komt er een nieuwe rij onderaan.
 */
// Tabblad aanmaken als het nog niet bestaat (optioneel met kopregel)
async function ensureTab(sheetId, tab, header, h) {
  const { data } = await axios.get(`${SHEETS_API}/${sheetId}?fields=sheets.properties.title`, { headers: h, timeout: 15000 });
  if ((data.sheets || []).some((x) => x.properties?.title === tab)) return false;
  await axios.post(`${SHEETS_API}/${sheetId}:batchUpdate`, { requests: [{ addSheet: { properties: { title: tab } } }] }, { headers: h, timeout: 15000 });
  if (header?.length) await axios.put(`${SHEETS_API}/${sheetId}/values/${encodeURIComponent(`'${tab}'!A1:${col(header.length)}1`)}?valueInputOption=RAW`, { values: [header] }, { headers: h, timeout: 15000 });
  return true;
}

// tab: naam van het tabblad (standaard het eerste); header: kopregel als het tabblad nog aangemaakt moet worden
export async function upsertRow(sheetId, key, values, { tab = "", header = null } = {}) {
  const token = await getToken();
  const h = { Authorization: `Bearer ${token}` };
  if (tab) await ensureTab(sheetId, tab, header, h);
  const rng = (a1) => encodeURIComponent(tab ? `'${tab}'!${a1}` : a1);
  const { data } = await axios.get(`${SHEETS_API}/${sheetId}/values/${rng("A:A")}`, { headers: h, timeout: 15000 });
  const rows = data.values || [];
  const idx = rows.findIndex((r) => r[0] === key);
  const last = col(values.length);
  if (idx >= 0) {
    const n = idx + 1;
    await axios.put(`${SHEETS_API}/${sheetId}/values/${rng(`A${n}:${last}${n}`)}?valueInputOption=RAW`, { values: [values] }, { headers: h, timeout: 15000 });
    return { row: n, updated: true };
  }
  await axios.post(`${SHEETS_API}/${sheetId}/values/${rng(`A:${last}`)}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`, { values: [values] }, { headers: h, timeout: 15000 });
  return { row: rows.length + 1, updated: false };
}


// Veel rijen in één keer: bestaande sleutels (kolom A) overschrijven, nieuwe onderaan toevoegen
export async function upsertRows(sheetId, rows, { tab = "", header = null } = {}) {
  if (!rows.length) return { updated: 0, appended: 0, createdTab: false };
  const token = await getToken();
  const h = { Authorization: `Bearer ${token}` };
  const createdTab = tab ? await ensureTab(sheetId, tab, header, h) : false;
  const a1 = (r) => (tab ? `'${tab}'!${r}` : r);
  // Kolom A = sleutel; A:C lezen om ook de laatste gebruikte rij te kennen (notitierijen hebben geen sleutel, wel B/C)
  const { data } = await axios.get(`${SHEETS_API}/${sheetId}/values/${encodeURIComponent(a1("A:C"))}`, { headers: h, timeout: 15000 });
  const vals = data.values || [];
  const keys = vals.map((r) => r[0]);
  const last = col(Math.max(...rows.map((r) => r.length)));
  const updates = [];
  let next = vals.length + 1; // eerste lege rij onder alles wat er staat
  let appended = 0;
  for (const r of rows) {
    const i = keys.indexOf(r[0]);
    if (i >= 0) updates.push({ range: a1(`A${i + 1}:${last}${i + 1}`), values: [r] });
    else { updates.push({ range: a1(`A${next}:${last}${next}`), values: [r] }); next++; appended++; }
  }
  // Nieuwe rijen op een vaste plek (kolom A) schrijven, niet met values:append: die zoekt zelf "de tabel"
  // en schoof door de samengevoegde notitierijen alles één kolom op (22 dec 2026).
  if (updates.length) {
    try {
      await axios.post(`${SHEETS_API}/${sheetId}/values:batchUpdate`, { valueInputOption: "RAW", data: updates }, { headers: h, timeout: 20000 });
    } catch (e) {
      if (!/exceeds grid limits/i.test(e.response?.data?.error?.message || "")) throw e;
      const id = tab ? await tabId(sheetId, tab) : 0; // blad te kort: 200 rijen bijmaken en opnieuw
      await axios.post(`${SHEETS_API}/${sheetId}:batchUpdate`, { requests: [{ appendDimension: { sheetId: id, dimension: "ROWS", length: 200 } }] }, { headers: h, timeout: 20000 });
      await axios.post(`${SHEETS_API}/${sheetId}/values:batchUpdate`, { valueInputOption: "RAW", data: updates }, { headers: h, timeout: 20000 });
    }
  }
  return { updated: updates.length - appended, appended, createdTab };
}

// Opmaak e.d.: spreadsheets.batchUpdate met de gegeven requests
export async function sheetsBatchUpdate(sheetId, requests) {
  const token = await getToken();
  const { data } = await axios.post(`${SHEETS_API}/${sheetId}:batchUpdate`, { requests }, { headers: { Authorization: `Bearer ${token}` }, timeout: 20000 });
  return data;
}

// Numerieke id van een tabblad (voor opmaakrequests)
export async function tabId(sheetId, tab) {
  const token = await getToken();
  const { data } = await axios.get(`${SHEETS_API}/${sheetId}?fields=sheets.properties`, { headers: { Authorization: `Bearer ${token}` }, timeout: 15000 });
  return (data.sheets || []).find((x) => x.properties?.title === tab)?.properties?.sheetId ?? null;
}

// Aantal voorwaardelijke opmaakregels op een tabblad (om ze opnieuw te kunnen zetten)
export async function conditionalRuleCount(sheetId, sheetTabId) {
  const token = await getToken();
  const { data } = await axios.get(`${SHEETS_API}/${sheetId}?fields=sheets(properties.sheetId,conditionalFormats)`, { headers: { Authorization: `Bearer ${token}` }, timeout: 15000 });
  const t = (data.sheets || []).find((x) => x.properties?.sheetId === sheetTabId);
  return (t?.conditionalFormats || []).length;
}

// Landinstelling van de spreadsheet (bv. nl_BE): bepaalt decimaalteken en scheidingsteken in formules
export async function sheetLocale(sheetId) {
  const token = await getToken();
  const { data } = await axios.get(`${SHEETS_API}/${sheetId}?fields=properties.locale`, { headers: { Authorization: `Bearer ${token}` }, timeout: 15000 });
  return data?.properties?.locale || "en_US";
}

// Alle rijen onder de kopregel van een tabblad leegmaken
export async function clearRows(sheetId, tab) {
  const token = await getToken();
  await axios.post(`${SHEETS_API}/${sheetId}/values/${encodeURIComponent(`'${tab}'!A2:Z`)}:clear`, {}, { headers: { Authorization: `Bearer ${token}` }, timeout: 15000 });
}
