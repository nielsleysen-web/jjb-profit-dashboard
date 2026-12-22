// pages/api/portal/klaviyo-list-backfill.js — bestaande kopers van een product op zijn Klaviyo-lijst zetten.
// Nieuwe kopers komen er vanzelf op (lib/klaviyo.js syncProductMember: KLAVIYO_LIST_ID_<PRODUCT> of product.klaviyoListId);
// dit haalt de kopers van vóór de lijst bestond bij, uit de Shopify-orders met de producttag.
// Alleen voor dashboard-admin/finance (ingelogd) of CRON_SECRET.
//
// GET /api/portal/klaviyo-list-backfill?product=earcare&dry=1 → toont wie erop zou komen (niets verstuurd)
// GET /api/portal/klaviyo-list-backfill?product=earcare        → zet ze op de lijst
// Overgeslagen: geannuleerde orders en orders die volledig terugbetaald zijn (bv. testorders).
import crypto from "crypto";
import { PRODUCTS } from "../../../lib/checkout";
import { klaviyoConfigured, subscribeToList } from "../../../lib/klaviyo";
import { shopifyGraphql } from "../../../lib/shopify-admin";

export const config = { maxDuration: 60 };
const SESSION_SECRET = process.env.SESSION_SECRET || process.env.SHOPIFY_CLIENT_SECRET || "";
function dashboardSession(req) {
  const match = (req.headers.cookie || "").match(/(?:^|;\s*)jjb_session=([^;]+)/);
  const tok = match ? match[1] : null;
  if (!tok) return null;
  const [body, sig] = tok.split(".");
  if (!body || !sig) return null;
  if (crypto.createHmac("sha256", SESSION_SECRET).update(body).digest("base64url") !== sig) return null;
  try { const p = JSON.parse(Buffer.from(body, "base64url").toString()); return p.exp && p.exp > Date.now() ? p : null; } catch { return null; }
}
function authorized(req) {
  const secret = process.env.CRON_SECRET;
  if (secret && (req.headers.authorization || "") === `Bearer ${secret}`) return true;
  const s = dashboardSession(req);
  return !!(s && (s.finance || s.admin));
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (!authorized(req)) return res.status(401).json({ ok: false, error: "unauthorized: log eerst in op het dashboard" });
  const product = PRODUCTS[String(req.query.product || "").toLowerCase()];
  if (!product || !product.tag) return res.status(400).json({ ok: false, error: "product onbekend (?product=earcare)" });
  const listId = process.env[`KLAVIYO_LIST_ID_${product.key.toUpperCase()}`] || product.klaviyoListId;
  if (!listId) return res.status(400).json({ ok: false, error: "geen Klaviyo-lijst voor dit product" });
  const dry = req.query.dry === "1";
  if (!dry && !klaviyoConfigured()) return res.status(500).json({ ok: false, error: "klaviyo_not_configured" });
  try {
    const buyers = new Map(); // email → eerste order
    const skipped = [];
    let after = null;
    for (let i = 0; i < 20; i++) {
      const d = await shopifyGraphql(
        `query($q: String!, $after: String) { orders(first: 100, after: $after, query: $q, sortKey: CREATED_AT) {
          nodes { name email createdAt cancelledAt currentTotalPriceSet { shopMoney { amount } } }
          pageInfo { hasNextPage endCursor } } }`,
        { q: `tag:'${product.tag}'`, after }
      );
      for (const o of d?.orders?.nodes || []) {
        const email = String(o.email || "").trim().toLowerCase();
        if (!email) { skipped.push({ order: o.name, why: "geen e-mail" }); continue; }
        if (o.cancelledAt) { skipped.push({ order: o.name, why: "geannuleerd" }); continue; }
        if (!(parseFloat(o.currentTotalPriceSet?.shopMoney?.amount || 0) > 0)) { skipped.push({ order: o.name, why: "volledig terugbetaald / $0" }); continue; }
        if (!buyers.has(email)) buyers.set(email, o.name);
      }
      if (!d?.orders?.pageInfo?.hasNextPage) break;
      after = d.orders.pageInfo.endCursor;
    }
    const mask = (e) => e.replace(/^(.)[^@]*(@.*)$/, "$1***$2");
    if (dry) return res.status(200).json({ ok: true, dry: true, product: product.key, listId, count: buyers.size, buyers: [...buyers].map(([e, o]) => ({ email: mask(e), order: o })), skipped });
    const done = [], failed = [];
    for (const [email, order] of buyers) {
      try { await subscribeToList(email, listId); done.push(order); }
      catch (e) { failed.push({ order, error: String(e.response?.data?.errors?.[0]?.detail || e.message).slice(0, 160) }); }
    }
    return res.status(200).json({ ok: failed.length === 0, product: product.key, listId, added: done.length, orders: done, failed, skipped });
  } catch (e) {
    return res.status(500).json({ ok: false, error: e.message });
  }
}
