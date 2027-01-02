// pages/api/screen.js — cijfers voor het ochtendscherm (schermbeveiliging) en het dagbericht.
//
// GET  /api/screen?k=<geheime link-code>   → { success, today: {...}, yesterday: {...}, updatedAt }
//      (of met een ingelogde Finance/Admin-sessie, zonder k)
// POST /api/screen { action: "link" }      → maakt een nieuwe geheime link (Finance/Admin); de vorige vervalt
// POST /api/screen { action: "revoke" }    → trekt de link in
//
// Bronnen (alles in Miami-tijd, bedragen in dollar):
//   front end  = Shopify-orders van de dag (zonder refill-orders) + Meta-spend + COGS + fees, zoals het hoofddashboard
//   rebills    = /api/subscriptions (Stripe + PayPal): betaalde en mislukte rebills, cash, winst, nieuwe abonnees
// De link-code staat alleen in Redis (screen:token), niet in de code of in Vercel.
import crypto from "crypto";
import { getDashboardSession } from "../../lib/dashboard-session";
import { redis, storeConfigured } from "../../lib/portal-store";
import { toUSD } from "../../lib/fx";
import { fetchMetaData, fetchShopifyOrders, readCampaignLinks, buildDashboard, getDateRange, prepareFx, shiftDays } from "./dashboard";
import subscriptionsHandler from "./subscriptions";

const TOKEN_KEY = "screen:token";
const CACHE_KEY = "cache:screen:v1";
const r2 = (v) => Math.round((Number(v) || 0) * 100) / 100;

// /api/subscriptions in hetzelfde proces aanroepen (zonder HTTP en zonder cookie)
// stale: de laatste gedeelde cache, hoe oud ook (meteen klaar) · anders: hooguit maxAge oud, zo nodig alles opnieuw ophalen (traag)
function subs(range, { stale = false, maxAge = 5 * 60000 } = {}) {
  return new Promise((resolve) => {
    const req = { method: "GET", query: stale ? { range, stale: "1" } : { range }, headers: {}, __internal: true, __maxAge: maxAge };
    const res = { setHeader() {}, status() { return this; }, json(o) { resolve(o); } };
    Promise.resolve(subscriptionsHandler(req, res)).catch((e) => resolve({ success: false, error: e.message }));
  });
}

const safeEqual = (a, b) => { const x = Buffer.from(String(a || "")), y = Buffer.from(String(b || "")); return x.length === y.length && x.length > 0 && crypto.timingSafeEqual(x, y); };

function frontEnd(d) {
  const profit = d.netProfit; // omzet − COGS − fees − adspend
  return { revenue: r2(d.revenue), orders: d.totalOrders, adSpend: r2(d.adSpend), cogs: r2(d.cogs), fees: r2(d.fees), profit: r2(profit),
    roas: d.adSpend > 0 ? r2(d.revenue / d.adSpend) : null, margin: d.revenue > 0 ? r2(profit / d.revenue) : null };
}
function rebillPart(s, usd) {
  if (!s || !s.success) return { ok: false, paid: 0, failed: 0, open: 0, cash: 0, profit: 0, newSubscribers: 0 };
  const k = s.kpis || {};
  const due = Array.isArray(s.dueToday) ? s.dueToday : [];
  return { ok: true, paid: k.rebillRevenue?.count || 0, failed: k.failed?.count || 0,
    open: s.range === "today" ? due.filter((x) => x.type === "scheduled" || x.type === "processing").length : 0,
    cash: r2(usd(k.rebillRevenue?.period || 0)), profit: r2(usd(k.rebillNet || 0)), newSubscribers: k.newSubscribers?.period || 0 };
}
function day(fe, rb, label) {
  const revenue = r2(fe.revenue + rb.cash), netProfit = r2(fe.profit + rb.profit);
  return { label, frontEnd: fe, rebills: rb, revenue, netProfit, margin: revenue > 0 ? r2(netProfit / revenue) : null };
}

const within = (p, ms, fallback) => Promise.race([p, new Promise((r) => setTimeout(() => r(typeof fallback === "function" ? fallback() : fallback), ms))]);
const SUBS_MAX_AGE = 5 * 60000;

// refresh = false: snel (abonnementen uit de laatste cache) · refresh = true: abonnementen opnieuw ophalen bij Stripe/PayPal (kan lang duren)
async function build(refresh) {
  const { RATES } = await prepareFx();
  const usd = (eur) => toUSD(eur, "EUR", RATES);
  const t = getDateRange("today");
  const yDay = t.prevFrom, y2 = shiftDays(yDay, -1);
  const TIMEOUT = { success: false, error: "timeout" };
  const feP = within(Promise.all([fetchShopifyOrders(y2, t.dateTo), fetchMetaData(y2, t.dateTo), readCampaignLinks()]), 40000, null);
  // Eén zware ophaalronde tegelijk: eerst vandaag, daarna leest gisteren dezelfde (dan verse) cache
  const sToday = await within(refresh ? subs("today") : subs("today", { stale: true }), refresh ? 50000 : 15000, TIMEOUT);
  const sYest = await within(subs("yesterday", { stale: true }), 8000, TIMEOUT);
  const fe = await feP;
  if (!fe) throw new Error("Shopify/Meta took too long");
  const [ordersAll, meta, links] = fe;
  // Refill-orders zijn rebills (cash staat bij de abonnementen) → niet dubbel tellen in de front end
  const orders = ordersAll.filter((o) => !(o.tags || []).includes("refill"));
  const dToday = buildDashboard(orders, meta, { dateFrom: t.dateFrom, dateTo: t.dateTo, prevFrom: t.prevFrom, prevTo: t.prevTo, aliases: links.aliases });
  const dYest = buildDashboard(orders, meta, { dateFrom: yDay, dateTo: yDay, prevFrom: y2, prevTo: y2, aliases: links.aliases });
  const today = day(frontEnd(dToday), rebillPart(sToday, usd), t.dateFrom);
  const yesterday = day(frontEnd(dYest), rebillPart(sYest, usd), yDay);
  // Vergelijking met gisteren tot hetzelfde tijdstip (omzet: front end + rebill-cash)
  const prevRevenue = r2((dToday.previous?.revenue || 0) + usd(sToday?.compare?.rebillRevenue || 0));
  today.vsYesterdaySameTime = { revenue: prevRevenue, diff: r2(today.revenue - prevRevenue), frontEndProfit: r2(dToday.previous?.netProfit || 0) };
  const subsAt = sToday?.success ? sToday.cachedAt || sToday.generatedAt || null : null;
  const subsAge = subsAt ? Date.now() - Date.parse(subsAt) : null;
  // subscriptionsStale → het scherm vraagt daarna zelf een verversing aan (?refresh=1)
  return { success: true, currency: "USD", today, yesterday, subscriptionsOk: !!sToday?.success, subscriptionsAt: subsAt,
    subscriptionsStale: !sToday?.success || !!sToday.stale && (subsAge == null || subsAge > SUBS_MAX_AGE) || subsAge > SUBS_MAX_AGE, updatedAt: new Date().toISOString() };
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  const session = getDashboardSession(req);
  const staff = !!session && (session.finance || session.admin);

  if (req.method === "POST") {
    if (!staff) return res.status(401).json({ success: false, error: "No access" });
    if (!storeConfigured()) return res.status(500).json({ success: false, error: "Store not configured" });
    const action = String(req.body?.action || "");
    if (action === "revoke") { await redis(["DEL", TOKEN_KEY]); return res.status(200).json({ success: true }); }
    if (action !== "link") return res.status(400).json({ success: false, error: "Unknown action" });
    const token = crypto.randomBytes(24).toString("base64url");
    await redis(["SET", TOKEN_KEY, token]);
    const proto = req.headers["x-forwarded-proto"] || "https";
    return res.status(200).json({ success: true, url: `${proto}://${req.headers.host}/screen?k=${token}` });
  }
  if (req.method !== "GET") return res.status(405).json({ success: false });

  try {
    let allowed = staff;
    if (!allowed && req.query.k && storeConfigured()) allowed = safeEqual(req.query.k, await redis(["GET", TOKEN_KEY]).catch(() => null));
    if (!allowed) return res.status(401).json({ success: false, error: "No access" });

    const refresh = req.query.refresh === "1";
    // 50 s gedeelde cache: het scherm ververst elke minuut, meerdere schermen delen één berekening
    if (!refresh && storeConfigured()) {
      try { const v = await redis(["GET", CACHE_KEY]); const c = v ? JSON.parse(v) : null; if (c && Date.now() - Date.parse(c.updatedAt) < 50000) return res.status(200).json({ ...c, staff }); } catch {}
    }
    const out = await build(refresh);
    if (storeConfigured()) { try { await redis(["SET", CACHE_KEY, JSON.stringify(out), "EX", "600"]); } catch {} }
    return res.status(200).json({ ...out, staff });
  } catch (e) {
    console.error("screen:", e.message);
    // Lukt het ophalen niet, dan de laatste cijfers (hooguit 10 min oud) in plaats van een leeg scherm
    try { const v = await redis(["GET", CACHE_KEY]); if (v) return res.status(200).json({ ...JSON.parse(v), staff, stale: true }); } catch {}
    return res.status(500).json({ success: false, error: e.message });
  }
}
