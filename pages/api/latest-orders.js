// pages/api/latest-orders.js
// Laatste orders voor realtime sale-notificaties (confetti + toast).
// Vereist scopes: read_orders, read_products, read_customers

import axios from "axios";
import crypto from "crypto";
import { usdRates, toUSD } from "../../lib/fx";

// --- sessie check (Operations Centre accounts) ---
const SESSION_SECRET = process.env.SESSION_SECRET || process.env.SHOPIFY_CLIENT_SECRET || "";
function getSession(req) {
  const match = (req.headers.cookie || "").match(/(?:^|;\s*)jjb_session=([^;]+)/);
  const sessionToken = match ? match[1] : null;
  if (!sessionToken) return null;
  const [body, sig] = sessionToken.split(".");
  if (!body || !sig) return null;
  const expected = crypto.createHmac("sha256", SESSION_SECRET).update(body).digest("base64url");
  if (sig !== expected) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString());
    if (!payload.exp || payload.exp < Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}

let tokenCache = { token: null, expiresAt: 0 };

async function getShopifyToken(storeUrl) {
  if (tokenCache.token && Date.now() < tokenCache.expiresAt - 300000) {
    return tokenCache.token;
  }
  const params = new URLSearchParams({
    grant_type: "client_credentials",
    client_id: process.env.SHOPIFY_CLIENT_ID,
    client_secret: process.env.SHOPIFY_CLIENT_SECRET,
  });
  const response = await axios.post(
    `https://${storeUrl}/admin/oauth/access_token`,
    params.toString(),
    { headers: { "Content-Type": "application/x-www-form-urlencoded" }, timeout: 15000 }
  );
  tokenCache = {
    token: response.data.access_token,
    expiresAt: Date.now() + (response.data.expires_in || 86399) * 1000,
  };
  return tokenCache.token;
}

// Volledige query (met klantgegevens — vereist read_customers scope)
const QUERY_FULL = `
  query LatestOrders($first: Int!) {
    orders(first: $first, sortKey: CREATED_AT, reverse: true, query: "-tag:membership-item") {
      nodes {
        id
        name
        createdAt
        currentTotalPriceSet { shopMoney { amount } }
        customAttributes { key value }
        tags
        customer { firstName lastName }
        shippingAddress { city country }
        lineItems(first: 5) {
          nodes {
            title
            quantity
            image { url(transform: {maxWidth: 120, maxHeight: 120}) }
            product { title }
          }
        }
      }
    }
  }
`;

// Fallback zonder klantgegevens (werkt met alleen read_orders + read_products)
const QUERY_BASIC = `
  query LatestOrdersBasic($first: Int!) {
    orders(first: $first, sortKey: CREATED_AT, reverse: true, query: "-tag:membership-item") {
      nodes {
        id
        name
        createdAt
        currentTotalPriceSet { shopMoney { amount } }
        customAttributes { key value }
        tags
        lineItems(first: 5) {
          nodes {
            title
            quantity
            image { url(transform: {maxWidth: 120, maxHeight: 120}) }
            product { title }
          }
        }
      }
    }
  }
`;

const isFreeGift = (title) => /regalo|gratuito|free gift/i.test(title || "");

export default async function handler(req, res) {
  if (req.method !== "GET") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const session = getSession(req);
  if (!session || !(session.finance || session.admin)) {
    return res.status(401).json({ success: false, error: "No access" });
  }

  try {
    const storeUrl = process.env.SHOPIFY_STORE_URL;
    const token = await getShopifyToken(storeUrl);
    const endpoint = `https://${storeUrl}/admin/api/2025-01/graphql.json`;
    const headers = { "X-Shopify-Access-Token": token, "Content-Type": "application/json" };

    // Probeer eerst mét klantgegevens; als de scope ontbreekt, val terug
    // op de basisversie zodat de sales sowieso getoond worden.
    let response = await axios.post(
      endpoint,
      { query: QUERY_FULL, variables: { first: 20 } },
      { headers, timeout: 15000 }
    );

    if (response.data.errors && !response.data.data?.orders) {
      console.warn("Latest orders: klantgegevens niet beschikbaar, fallback zonder customer. Errors:", JSON.stringify(response.data.errors));
      response = await axios.post(
        endpoint,
        { query: QUERY_BASIC, variables: { first: 20 } },
        { headers, timeout: 15000 }
      );
      if (response.data.errors && !response.data.data?.orders) {
        throw new Error(JSON.stringify(response.data.errors));
      }
    }

    const fxUsd = toUSD(1, "EUR", (await usdRates()).rates); // bedragen in dollar, zoals het dashboard
    const orders = response.data.data.orders.nodes.map((o) => {
      const items = o.lineItems.nodes
        .filter((i) => !isFreeGift(i.product?.title || i.title))
        .map((i) => ({
          title: i.product?.title || i.title,
          quantity: i.quantity,
          image: i.image?.url || null,
        }));
      const fullName = [o.customer?.firstName, o.customer?.lastName].filter(Boolean).join(" ");
      // jjb_-attributes die jjb-track.js op de cart-permalink zet → welke ad deze sale bracht
      const attrs = {};
      for (const a of o.customAttributes || []) {
        if (a?.key && a.key.indexOf("jjb_") === 0) attrs[a.key.slice(4)] = a.value || "";
      }
      const ad = attrs.utm_content || "";        // {{ad.name}} uit de URL-parameters
      const campaign = attrs.utm_campaign || ""; // {{campaign.name}}
      return {
        id: o.id,
        name: o.name,
        createdAt: o.createdAt,
        total: Math.round(parseFloat(o.currentTotalPriceSet?.shopMoney?.amount || 0) * fxUsd * 100) / 100,
        customer: o.customer?.firstName || null,
        customerFull: fullName || null,
        city: o.shippingAddress?.city || null,
        country: o.shippingAddress?.country || null,
        items,
        ad,
        adId: attrs.ad_id || "",
        campaign,
        funnel: attrs.path || "",
        // alleen echt advertentieverkeer telt als herkend
        tracked: !!(attrs.ad_id || ad || attrs.fbclid),
        // Membership-checkout (Stripe/PayPal) → groene kaart in Recent activity
        membership: (o.tags || []).includes("subscription-frontend"),
        gateway: (o.tags || []).includes("paypal") ? "paypal" : (o.tags || []).includes("stripe") ? "stripe" : "",
      };
    });

    // Geen browser-caching: we willen verse data bij elke poll
    res.setHeader("Cache-Control", "no-store");
    return res.status(200).json({ success: true, orders });
  } catch (error) {
    console.error("Latest orders error:", error.message);
    return res.status(500).json({ success: false, error: error.message });
  }
}
