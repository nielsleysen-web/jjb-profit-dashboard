// pages/api/checkout-tests.js — A/B-tests op de checkout, voor de Funnels-pagina.
//
// Nu: offers Ear Care Drops (21 dec 2026, middleware.js → cookie jj_ec_ab):
//   A = huidige offers (1x $29.95 / 2x $39.95 / 3x $49.95)
//   B = offer F (1x $29.95 / Buy 2 Get 1 FREE $49.95 / Buy 3 Get 2 FREE $59.95)
// Noemer: checkout-bezoekers per variant (Redis cvab:/cvabu:{dag}, veld "earcare|ea" / "earcare|eb", zie /api/checkout-visit).
// Teller: Shopify-orders met tag checkout-ab-ea / checkout-ab-eb (Stripe én PayPal), op Miami-dag van aanmaak.
// Bedragen in USD (presentment-bedrag van de order × ECB-koers), zonder geannuleerde orders, min terugbetalingen.
// GET ?from=YYYY-MM-DD&to=YYYY-MM-DD (Miami-dagen) → { success, from, to, tests: [{ key, title, mode, variants: [a, b], probBBetter }] }
import { getDashboardSession } from "../../lib/dashboard-session";
import { shopifyGraphql } from "../../lib/shopify-admin";
import { getProduct } from "../../lib/checkout";
import { usdRates, toUSD } from "../../lib/fx";
import { etDay } from "./checkout-visit";

export const config = { maxDuration: 60 };
const R_URL = process.env.UPSTASH_REDIS_REST_URL;
const R_TOK = process.env.UPSTASH_REDIS_REST_TOKEN;
const r2 = (v) => Math.round((v || 0) * 100) / 100;
const r4 = (v) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 10000) / 10000);

// Kans dat B echt beter converteert dan A (2-proporties z-test, zoals /api/ab-checkout)
function probBetter(okA, nA, okB, nB) {
  if (!nA || !nB) return null;
  const pA = okA / nA, pB = okB / nB, p = (okA + okB) / (nA + nB);
  const se = Math.sqrt(p * (1 - p) * (1 / nA + 1 / nB));
  if (!se) return pB === pA ? 0.5 : pB > pA ? 1 : 0;
  const z = (pB - pA) / se;
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.3989423 * Math.exp((-z * z) / 2);
  const q = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return Math.round((z > 0 ? 1 - q : q) * 1000) / 1000;
}

const TESTS = [
  {
    key: "earcare",
    title: "Ear Care Drops · checkout offers",
    env: "JJ_EARCARE_AB",
    variants: [
      { id: "a", code: "ea", label: "A · current", sub: "1x $29.95 · 2x $39.95 · 3x $49.95" },
      { id: "b", code: "eb", label: "B · 2 options + gifts", sub: "1x $29 + $4.95 shipping · 2x $49 with Drop-Seal Ear Plugs + Secret Gift + free shipping" }, // tot 23 dec 2026 was B "offer F" (Buy 2 Get 1 FREE)
    ],
  },
];

async function ordersWithTag(tag, fromDay, toDay) {
  // Ruim zoeken (dag ervoor t/m dag erna, UTC) en daarna exact filteren op de Miami-dag
  const after = new Date(Date.parse(`${fromDay}T00:00:00Z`) - 86400e3).toISOString();
  const before = new Date(Date.parse(`${toDay}T00:00:00Z`) + 2 * 86400e3).toISOString();
  const out = [];
  let cursor = null;
  for (let i = 0; i < 20; i++) {
    const d = await shopifyGraphql(
      `query($q: String!, $after: String) { orders(first: 100, after: $after, query: $q, sortKey: CREATED_AT) {
        nodes { name createdAt cancelledAt
          totalPriceSet { presentmentMoney { amount currencyCode } }
          totalRefundedSet { presentmentMoney { amount currencyCode } }
          lineItems(first: 10) { nodes { quantity variant { id } } } }
        pageInfo { hasNextPage endCursor } } }`,
      { q: `tag:'${tag}' AND created_at:>='${after}' AND created_at:<='${before}'`, after: cursor }
    );
    out.push(...(d?.orders?.nodes || []));
    if (!d?.orders?.pageInfo?.hasNextPage) break;
    cursor = d.orders.pageInfo.endCursor;
  }
  return out.filter((o) => { const day = etDay(Date.parse(o.createdAt)); return day >= fromDay && day <= toDay; });
}

async function visitsByVariant(days) {
  const res = {};
  if (!R_URL || !R_TOK || !days.length) return res;
  const cmds = days.flatMap((d) => [["HGETALL", `cvab:${d}`], ["HGETALL", `cvabu:${d}`]]);
  const r = await fetch(`${R_URL}/pipeline`, { method: "POST", headers: { Authorization: `Bearer ${R_TOK}`, "Content-Type": "application/json" }, body: JSON.stringify(cmds) });
  if (!r.ok) throw new Error(`Redis ${r.status}`);
  const out = await r.json();
  const toObj = (a) => {
    const o = {};
    if (Array.isArray(a)) for (let i = 0; i < a.length; i += 2) o[a[i]] = Number(a[i + 1]) || 0;
    else if (a && typeof a === "object") for (const k of Object.keys(a)) o[k] = Number(a[k]) || 0;
    return o;
  };
  days.forEach((d, i) => {
    const views = toObj(out[2 * i]?.result), uniq = toObj(out[2 * i + 1]?.result);
    for (const f of new Set([...Object.keys(views), ...Object.keys(uniq)])) {
      const slot = (res[f] = res[f] || { views: 0, visitors: 0, days: {} });
      slot.views += views[f] || 0;
      slot.visitors += uniq[f] || 0;
      slot.days[d] = { views: views[f] || 0, visitors: uniq[f] || 0 };
    }
  });
  return res;
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  const s = getDashboardSession(req);
  const roles = Array.isArray(s?.roles) ? s.roles : [];
  if (!s || !(s.finance || s.admin || roles.includes("Funnel Builder"))) return res.status(401).json({ success: false, error: "No access" });
  if (req.method !== "GET") return res.status(405).json({ success: false });
  try {
    const isDate = (x) => /^\d{4}-\d{2}-\d{2}$/.test(x || "");
    const today = etDay();
    let from = isDate(req.query.from) ? req.query.from : today;
    let to = isDate(req.query.to) ? req.query.to : today;
    if (from > to) { const t = from; from = to; to = t; }
    if (to > today) to = today;
    const days = [];
    for (let ms = Date.parse(`${to}T12:00:00Z`); ms >= Date.parse(`${from}T12:00:00Z`) && days.length < 120; ms -= 86400000) days.push(new Date(ms).toISOString().slice(0, 10));
    if (days.length) from = days[days.length - 1]; // max. 120 dagen terug

    const [visits, fx] = await Promise.all([visitsByVariant(days), usdRates()]);
    const tests = [];
    for (const t of TESTS) {
      const product = getProduct(t.key);
      const qtyByVariant = {};
      for (const b of Object.values(product.bundles || {})) qtyByVariant[b.variantId] = b.qty;
      const variants = [];
      for (const v of t.variants) {
        const list = await ordersWithTag(`checkout-ab-${v.code}`, from, to).catch((e) => { console.error("checkout-tests orders:", e.message); return null; });
        const all = list || [];
        const ok = all.filter((o) => !o.cancelledAt);
        let revenue = 0;
        const mix = {};
        for (const o of ok) {
          const tp = o.totalPriceSet?.presentmentMoney, rf = o.totalRefundedSet?.presentmentMoney;
          revenue += toUSD(parseFloat(tp?.amount || 0), tp?.currencyCode, fx.rates) - toUSD(parseFloat(rf?.amount || 0), rf?.currencyCode || tp?.currencyCode, fx.rates);
          const li = (o.lineItems?.nodes || []).find((x) => qtyByVariant[x.variant?.id]);
          const q = li ? qtyByVariant[li.variant.id] : 0;
          if (q) mix[q] = (mix[q] || 0) + 1;
        }
        const vis = visits[`${t.key}|${v.code}`] || { views: 0, visitors: 0, days: {} };
        const n = vis.visitors;
        variants.push({
          id: v.id, label: v.label, sub: v.sub,
          visitors: n, views: vis.views, orders: ok.length, cancelled: all.length - ok.length,
          revenue: r2(revenue), cvr: n ? r4(ok.length / n) : null,
          aov: ok.length ? r2(revenue / ok.length) : null, revenuePerVisitor: n ? r2(revenue / n) : null,
          mix, ordersError: list === null,
        });
      }
      const [A, B] = variants;
      tests.push({
        key: t.key, title: t.title, mode: process.env[t.env] || "off", currency: "USD",
        variants, probBBetter: probBetter(A.orders, A.visitors, B.orders, B.visitors),
      });
    }
    return res.status(200).json({ success: true, from, to, tests });
  } catch (e) {
    console.error("checkout-tests:", e.message);
    return res.status(500).json({ success: false, error: e.message });
  }
}
