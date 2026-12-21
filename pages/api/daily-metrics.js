// pages/api/daily-metrics.js — dagelijkse cijfers per product naar een Google Sheet
//
// Per Miami-dag en per product, bronnen zoals Niels ze wil:
//   CPC, CTR %, CPM  → Meta (linkkliks = "Link clicks" in Ads Manager, impressies, spend)
//   ROAS             → Meta (aankoopwaarde die Meta toeschrijft ÷ spend)
//   AOV, Revenue     → JJB-dashboard (Shopify: wat de klant betaalde, in USD; zonder $0-tests en portaalorders)
//   CVR              → JJB-orders ÷ Meta-linkkliks
//   - Campagnes → product via dezelfde koppeling als het dashboard (namen + campaign links)
//   - Meta geeft dagen in de tijdzone van het advertentieaccount; orders tellen per Miami-dag
//
// Cron (vercel.json, 05:30 UTC = 00:30 Miami): gisteren + eergisteren (late data) bijwerken.
// Admin/finance (ingelogd):
//   GET  ?info=1                    → service-account-adres + ingestelde sheet
//   POST { sheetId }                → sheet instellen (wordt in Shopify-metaobject bewaard)
//   GET  ?from=YYYY-MM-DD&to=…      → die dagen (opnieuw) wegschrijven (max 45 dagen); &dry=1 = alleen tonen
//   GET  ?setup=1                   → kopregel, kolombreedtes en kleuren (targets) opnieuw zetten

import crypto from "crypto";
import axios from "axios";
import { fetchMetaData, fetchShopifyOrders, readCampaignLinks, productKeywords, normalize, productBaseTitle, localDateStr, shiftDays, prepareFx, readStore, writeStore } from "./dashboard";
import { toUSD } from "../../lib/fx";
import { upsertRows, sheetsBatchUpdate, tabId, conditionalRuleCount, sheetLocale, clearRows } from "../../lib/gsheets";

const TAB = "Daily";
// Alleen deze producten in de sheet (Niels, 21/12): het Neurotone/Hearback-offer = Ear Care Drops in Shopify
const ONLY = /ear care|neurotone|hearback/i;
const HEADER = ["Key", "Date (Miami)", "Product", "CPC $", "CTR %", "CPM $", "AOV $", "CVR %", "ROAS", "Revenue $", "Ad spend $", "Orders", "Link clicks", "Impressions", "Meta purchase value $"];
// Kleuren (Niels, 21/12). Lager is beter: groen < eerste grens, oranje t/m tweede, rood erboven.
// Hoger is beter: groen vanaf eerste grens, oranje vanaf tweede, rood eronder.
// CPM en CTR samen bepalen de CPC (CPC = CPM ÷ (10 × CTR%)); grenzen op de eerste Ear Care-dagen (CTR ±9%, CPM ±$90)
const LOW_GOOD = { "CPC $": [1.0, 1.1], "CPM $": [90, 100] };
const HIGH_GOOD = { "AOV $": [40, 35], "CVR %": [4, 3], "ROAS": [1.2, 1.0, true] }; // CTR bewust zonder kleur; ROAS: groen pas BOVEN 1,2 (Niels, 21/12)

const SESSION_SECRET = process.env.SESSION_SECRET || process.env.SHOPIFY_CLIENT_SECRET || "";
function getSession(req) {
  const m = (req.headers.cookie || "").match(/(?:^|;\s*)jjb_session=([^;]+)/);
  if (!m) return null;
  const [body, sig] = m[1].split(".");
  if (!body || !sig) return null;
  if (crypto.createHmac("sha256", SESSION_SECRET).update(body).digest("base64url") !== sig) return null;
  try { const p = JSON.parse(Buffer.from(body, "base64url").toString()); return p.exp && p.exp > Date.now() ? p : null; } catch { return null; }
}

const r2 = (n) => (Number.isFinite(n) ? Math.round(n * 100) / 100 : "");
const short = (name) => String(name || "").replace(/^Just Jenny™?\s*/i, "");
const isIns = (t) => /^(assicurazione spedizione|shipping insurance)$/i.test(String(t || "").trim());

async function computeDays(from, to) {
  const { FX, RATES } = await prepareFx();
  // Orders van 30 dagen ervoor ook ophalen: zo kennen we de producten om campagnes aan te koppelen
  const [orders, meta, links] = await Promise.all([
    fetchShopifyOrders(shiftDays(from, -30), to),
    fetchMetaData(from, to),
    readCampaignLinks(),
  ]);
  const aliases = links.aliases || {};

  const mainProduct = (o) => {
    const li = (o.lineItems?.nodes || []).find((i) => !isIns(i.product?.title || i.title) && parseFloat(i.discountedTotalSet?.shopMoney?.amount || 0) > 0)
      || (o.lineItems?.nodes || [])[0];
    return productBaseTitle(li?.product?.title || li?.title || "Unknown");
  };
  const paidUSD = (o) => {
    const p = o.currentTotalPriceSet?.presentmentMoney, rf = o.totalRefundedSet?.presentmentMoney;
    if (p?.amount != null) return toUSD(parseFloat(p.amount) - parseFloat(rf?.amount || 0), p.currencyCode, RATES);
    return (parseFloat(o.currentTotalPriceSet?.shopMoney?.amount || 0) - parseFloat(o.totalRefundedSet?.shopMoney?.amount || 0)) * FX;
  };

  // Productnamen (hoofdletters negeren) + sleutels voor campagne-matching
  const names = {};
  for (const o of orders) { const n = mainProduct(o); names[n.toLowerCase()] = names[n.toLowerCase()] || n; }
  for (const n of Object.keys(aliases)) names[n.toLowerCase()] = names[n.toLowerCase()] || n;
  const cands = Object.values(names).map((n) => ({ name: n, keys: [...new Set([...productKeywords(n), ...(aliases[n] || []).map(normalize).filter(Boolean)])] }));
  const productFor = (campaign) => {
    const c = normalize(campaign); let best = null, len = 0;
    for (const p of cands) for (const k of p.keys) if (k.length > len && c.includes(k)) { best = p.name; len = k.length; }
    return best;
  };

  const days = [];
  for (let d = from; d <= to; d = shiftDays(d, 1)) days.push(d);
  const rows = [];
  for (const d of days) {
    const by = {};
    const slot = (n) => (by[n] = by[n] || { spend: 0, impressions: 0, clicks: 0, orders: 0, revenue: 0, metaValue: 0 });
    for (const o of orders) {
      if (localDateStr(new Date(o.createdAt)) !== d) continue;
      const v = paidUSD(o);
      if (!(v > 0)) continue; // $0-orders (tests, gratis) tellen niet mee
      const s = slot(mainProduct(o)); s.orders += 1; s.revenue += v;
    }
    for (const c of meta.campaignSpend || []) {
      if (c.date !== d || !(c.spend > 0 || c.impressions > 0)) continue;
      const s = slot(productFor(c.name) || "Unlinked campaigns");
      s.spend += c.spend; s.impressions += c.impressions || 0; s.metaValue += c.metaPurchaseValue || 0;
      s.clicks += c.inlineLinkClicks || c.linkClicks || c.outboundClicks || 0;
    }
    for (const n of Object.keys(by)) if (!ONLY.test(n)) delete by[n];
    const total = { spend: 0, impressions: 0, clicks: 0, orders: 0, revenue: 0, metaValue: 0 };
    const line = (label, s) => [
      `${d} | ${label}`, d, label,
      s.clicks ? r2(s.spend / s.clicks) : "",
      s.impressions ? r2((s.clicks / s.impressions) * 100) : "",
      s.impressions ? r2((s.spend / s.impressions) * 1000) : "",
      s.orders ? r2(s.revenue / s.orders) : "",
      s.clicks ? r2((s.orders / s.clicks) * 100) : "",
      s.spend ? r2(s.metaValue / s.spend) : "",
      r2(s.revenue), r2(s.spend), s.orders, Math.round(s.clicks), s.impressions, r2(s.metaValue),
    ];
    const list = Object.entries(by).sort((a, b) => b[1].spend + b[1].revenue - (a[1].spend + a[1].revenue));
    for (const [name, s] of list) {
      for (const k of Object.keys(total)) total[k] += s[k];
      rows.push(line(short(name), s));
    }
    if (list.length > 1) rows.push(line("TOTAL", total)); // dagen zonder activiteit krijgen geen rij
  }
  // Meta-fout (token verlopen, account onbereikbaar)? Dan zijn de Meta-cijfers onvolledig
  const metaErrors = Object.entries(meta.accountsData || {}).filter(([, a]) => a?.error).map(([id, a]) => `${a.name || id}: ${a.message || "error"}`);
  return { rows, fx: FX, metaErrors };
}

async function countRules(sheetId, id) {
  try { return await conditionalRuleCount(sheetId, id); } catch { return 0; }
}

/* ---- dagelijkse mail (Resend) ---- */
const REPORT_TO = process.env.DAILY_METRICS_EMAIL || "nielsleysen@gmail.com";
const esc = (x) => String(x ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
// Zelfde kleuren als in de sheet
function tone(h, v) {
  if (typeof v !== "number") return null;
  if (LOW_GOOD[h]) { const [t, m] = LOW_GOOD[h]; return v < t ? "g" : v <= m ? "o" : "r"; }
  if (HIGH_GOOD[h]) { const [t, m, strict] = HIGH_GOOD[h]; return (strict ? v > t : v >= t) ? "g" : v >= m ? "o" : "r"; }
  return null;
}
async function sendReport(day, rows, sheetId) {
  const key = process.env.RESEND_API_KEY;
  if (!key) return { sent: false, reason: "RESEND_API_KEY not set" };
  const from = process.env.INVITE_FROM_EMAIL || "Just Jenny Operations <onboarding@resend.dev>";
  const show = ["CPC $", "CTR %", "CPM $", "AOV $", "CVR %", "ROAS", "Revenue $", "Ad spend $", "Orders"];
  const bg = { g: "#c9ebd1", o: "#ffe5bf", r: "#facccc" };
  const fmt = (h, v) => (v === "" || v == null ? "—" : h.endsWith("%") ? `${String(v).replace(".", ",")}%` : h.endsWith("$") ? `$${Number(v).toFixed(2).replace(".", ",")}` : String(v).replace(".", ","));
  const body = rows.map((r) => `<tr><td style="padding:8px 10px;border-bottom:1px solid #eceef2;font-weight:700">${esc(r[2])}</td>${show.map((h) => {
    const v = r[HEADER.indexOf(h)], t = tone(h, v);
    return `<td style="padding:8px 10px;border-bottom:1px solid #eceef2;text-align:right;white-space:nowrap;${t ? `background:${bg[t]};` : ""}">${esc(fmt(h, v))}</td>`;
  }).join("")}</tr>`).join("");
  const url = `https://docs.google.com/spreadsheets/d/${sheetId}/edit`;
  const html = `<!DOCTYPE html><html><body style="margin:0;background:#f7f8fa;font-family:Inter,-apple-system,'Segoe UI',Helvetica,Arial,sans-serif;color:#14161a">
  <div style="max-width:760px;margin:0 auto;padding:24px 12px">
    <div style="background:#fff;border:1px solid #eceef2;border-radius:14px;padding:24px">
      <div style="font-size:13px;color:#5a6068">Daily ad metrics · Miami day</div>
      <div style="font-size:22px;font-weight:700;margin:2px 0 16px">${esc(day)}: Neurotone / Ear Care</div>
      <div style="overflow-x:auto"><table cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:13px;width:100%">
        <tr>${["Product", ...show].map((h) => `<th style="padding:8px 10px;border-bottom:2px solid #14161a;text-align:${h === "Product" ? "left" : "right"};white-space:nowrap">${esc(h)}</th>`).join("")}</tr>
        ${body}
      </table></div>
      <p style="font-size:12px;color:#5a6068;margin:16px 0 0">Green / orange / red use the targets: CPC &lt; $1.00 / ≤ $1.10, AOV ≥ $40 / ≥ $35, CVR ≥ 4% / ≥ 3%, ROAS &gt; 1.2 / ≥ 1.0, CPM &lt; $90 / ≤ $100.</p>
      <p style="margin:18px 0 0"><a href="${url}" style="display:inline-block;background:#14161a;color:#fff;text-decoration:none;font-weight:700;font-size:14px;padding:11px 18px;border-radius:9px">Open the sheet</a></p>
    </div>
  </div></body></html>`;
  try {
    await axios.post("https://api.resend.com/emails", { from, to: [REPORT_TO], subject: `Daily ad metrics ${day}: Neurotone / Ear Care`, html }, { headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" }, timeout: 15000 });
    return { sent: true, to: REPORT_TO };
  } catch (e) {
    const msg = e.response?.data?.message || e.response?.data?.error?.message || e.message;
    console.error("daily-metrics mail:", msg);
    return { sent: false, reason: String(msg).slice(0, 200) };
  }
}

async function setupSheet(sheetId) {
  const id = await tabId(sheetId, TAB);
  if (id == null) return { ok: false, error: "tab not found" };
  const colIdx = (h) => HEADER.indexOf(h);
  const rule = (h, formula, color, i) => ({
    addConditionalFormatRule: {
      index: i,
      rule: {
        ranges: [{ sheetId: id, startRowIndex: 1, startColumnIndex: colIdx(h), endColumnIndex: colIdx(h) + 1 }],
        booleanRule: { condition: { type: "CUSTOM_FORMULA", values: [{ userEnteredValue: formula }] }, format: { backgroundColor: color } },
      },
    },
  });
  const G = { red: 0.79, green: 0.92, blue: 0.82 }, O = { red: 1, green: 0.9, blue: 0.75 }, R = { red: 0.98, green: 0.8, blue: 0.8 };
  const L = (h) => String.fromCharCode(65 + colIdx(h)); // kolomletter (A–O)
  // Formules in de taal van de sheet: bij een decimale komma (nl_BE) is het scheidingsteken ";"
  const locale = await sheetLocale(sheetId).catch(() => "en_US");
  const comma = new Intl.NumberFormat(String(locale).replace("_", "-")).format(1.5).includes(",");
  const S = comma ? ";" : ",", num = (x) => (comma ? String(x).replace(".", ",") : String(x));
  const f = (h, cond) => `=AND(ISNUMBER(${L(h)}2)${S}${cond.map((c) => `${L(h)}2${c[0]}${num(c[1])}`).join(S)})`;
  const lowGood = (h, [t, m]) => [
    [h, f(h, [["<", t]]), G],
    [h, f(h, [[">=", t], ["<=", m]]), O],
    [h, f(h, [[">", m]]), R],
  ];
  // strict: groen pas boven de grens (de grens zelf is nog oranje)
  const highGood = (h, [t, m, strict]) => [
    [h, f(h, [[strict ? ">" : ">=", t]]), G],
    [h, f(h, [[strict ? "<=" : "<", t], [">=", m]]), O],
    [h, f(h, [["<", m]]), R],
  ];
  const rules = [...Object.entries(LOW_GOOD).flatMap(([h, v]) => lowGood(h, v)), ...Object.entries(HIGH_GOOD).flatMap(([h, v]) => highGood(h, v))];
  const fmt = (h, pattern) => ({ repeatCell: { range: { sheetId: id, startRowIndex: 1, startColumnIndex: colIdx(h), endColumnIndex: colIdx(h) + 1 }, cell: { userEnteredFormat: { numberFormat: { type: "NUMBER", pattern } } }, fields: "userEnteredFormat.numberFormat" } });
  const existing = await countRules(sheetId, id);
  const requests = [
    ...Array.from({ length: existing }, () => ({ deleteConditionalFormatRule: { sheetId: id, index: 0 } })),
    { updateSheetProperties: { properties: { sheetId: id, gridProperties: { frozenRowCount: 1, frozenColumnCount: 3 } }, fields: "gridProperties.frozenRowCount,gridProperties.frozenColumnCount" } },
    { repeatCell: { range: { sheetId: id, startRowIndex: 0, endRowIndex: 1 }, cell: { userEnteredFormat: { textFormat: { bold: true }, backgroundColor: { red: 0.93, green: 0.94, blue: 0.95 } } }, fields: "userEnteredFormat(textFormat,backgroundColor)" } },
    { updateDimensionProperties: { range: { sheetId: id, dimension: "COLUMNS", startIndex: 0, endIndex: 1 }, properties: { hiddenByUser: true }, fields: "hiddenByUser" } },
    { updateDimensionProperties: { range: { sheetId: id, dimension: "COLUMNS", startIndex: 2, endIndex: 3 }, properties: { pixelSize: 260 }, fields: "pixelSize" } },
    ...["CPC $", "CPM $", "AOV $", "Revenue $", "Ad spend $", "Meta purchase value $"].map((h) => fmt(h, "$#,##0.00")),
    ...["CTR %", "CVR %"].map((h) => fmt(h, "0.00\"%\"")),
    fmt("ROAS", "0.00"),
    ...["Orders", "Link clicks", "Impressions"].map((h) => fmt(h, "#,##0")),
    ...rules.map(([h, f, c], i) => rule(h, f, c, i)),
  ];
  await sheetsBatchUpdate(sheetId, requests);
  return { ok: true };
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  const secret = process.env.CRON_SECRET;
  const auth = req.headers.authorization || "";
  const fromCron = secret ? auth === `Bearer ${secret}` : /^vercel-cron\//i.test(req.headers["user-agent"] || "");
  const s = getSession(req);
  const admin = !!(s && (s.admin || s.finance));
  if (!fromCron && !admin) return res.status(401).json({ ok: false, error: "No access" });

  try {
    const cfg = (await readStore("daily-metrics")) || {};
    if (req.method === "POST") {
      if (!admin) return res.status(403).json({ ok: false });
      const sheetId = String(req.body?.sheetId || "").replace(/[^\w-]/g, "");
      if (!sheetId) return res.status(400).json({ ok: false, error: "sheetId missing" });
      await writeStore("daily-metrics", { ...cfg, sheetId });
      return res.status(200).json({ ok: true, sheetId });
    }
    const q = req.query || {};
    if (q.info) return res.status(200).json({ ok: true, serviceAccount: process.env.GOOGLE_SA_EMAIL || null, sheetId: cfg.sheetId || null });

    const sheetId = process.env.DAILY_METRICS_SHEET_ID || cfg.sheetId;
    const isDate = (x) => /^\d{4}-\d{2}-\d{2}$/.test(String(x || ""));
    const today = localDateStr(new Date());
    let from = isDate(q.from) ? q.from : shiftDays(today, -2);
    let to = isDate(q.to) ? q.to : shiftDays(today, -1);
    if (to >= today) to = shiftDays(today, -1); // een dag is pas af na middernacht Miami
    if (from > to) from = to;
    if (shiftDays(from, 45) < to) from = shiftDays(to, -45);

    if (q.reset && admin && sheetId) await clearRows(sheetId, TAB).catch(() => {}); // daarna alles opnieuw wegschrijven
    if (q.setup) {
      if (!sheetId) return res.status(400).json({ ok: false, error: "no sheet set" });
      return res.status(200).json(await setupSheet(sheetId));
    }

    const { rows, fx, metaErrors } = await computeDays(from, to);
    // Nooit goede cijfers overschrijven met nullen: bij een Meta-fout niets wegschrijven (tenzij ?force=1)
    if (metaErrors.length && !q.dry && !q.force) {
      console.error("daily-metrics: Meta error, nothing written:", metaErrors.join(" | "));
      return res.status(200).json({ ok: false, written: false, error: "Meta data incomplete — nothing written", metaErrors, from, to });
    }
    if (q.dry || !sheetId) return res.status(200).json({ ok: true, dry: true, from, to, fx, header: HEADER, rows, sheetId: sheetId || null });
    const out = await upsertRows(sheetId, rows, { tab: TAB, header: HEADER });
    if (out.createdTab || q.reset) out.setup = await setupSheet(sheetId).catch((e) => ({ ok: false, error: e.response?.data?.error?.message || e.message }));
    // Mail na de nachtelijke run (1x per dag) of op vraag van de admin (?mail=1): cijfers van de laatste dag
    if ((fromCron && cfg.lastMailed !== to) || (admin && q.mail)) {
      const dayRows = rows.filter((r) => r[1] === to);
      out.mail = dayRows.length ? await sendReport(to, dayRows, sheetId) : { sent: false, reason: "no data for " + to };
      if (out.mail.sent && fromCron) await writeStore("daily-metrics", { ...cfg, lastMailed: to }).catch(() => {});
    }
    return res.status(200).json({ ok: true, from, to, rows: rows.length, ...out });
  } catch (e) {
    console.error("daily-metrics:", e.response?.data?.error?.message || e.message);
    return res.status(500).json({ ok: false, error: e.response?.data?.error?.message || e.message });
  }
}
