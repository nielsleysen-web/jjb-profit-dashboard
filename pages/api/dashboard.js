// pages/api/dashboard.js
// JJB Profit Dashboard — REAL data endpoint (Shopify + Meta)
//
// Env vars (Vercel → Settings → Environment Variables):
//   SHOPIFY_STORE_URL      = your-store.myshopify.com  (zonder https://)
//   SHOPIFY_CLIENT_ID      = uit Dev Dashboard → app → Settings
//   SHOPIFY_CLIENT_SECRET  = uit Dev Dashboard → app → Settings
//   META_ACCESS_TOKEN      = EAAW...
//   META_AD_ACCOUNT_IDS    = 1729,2349                 (volledige act_ nummers, komma-gescheiden)
//
// Auth: client credentials grant (Dev Dashboard app). De code haalt zelf een
// access token op en vernieuwt het automatisch voor het na 24u vervalt.

import axios from "axios";
import crypto from "crypto";
import { usdRates, toUSD } from "../../lib/fx";

// Alles in het dashboard in dollar: Shopify-bedragen (EUR) × FX, Meta-spend per accountvaluta
const DISPLAY_CURRENCY = "USD";
let FX = 1; // USD per EUR
let RATES = null;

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

const SHOPIFY_API_VERSION = "2025-01";
const STORE_TIMEZONE = "America/New_York"; // Miami-tijd (dagen, uren, "Today", vergelijking op zelfde tijdstip)

// Fallback payment fee voor orders zonder geregistreerde transaction fees
// (bv. PayPal). Shopify Payments fees worden EXACT uit de transacties gelezen.
const FALLBACK_FEE_PERCENT = 0.029;
const FALLBACK_FEE_FIXED = 0.3;

// Optionele COGS override per variant. Wordt gebruikt als er GEEN unitCost
// in Shopify staat. Key = "Product titel|Variant titel", value = kostprijs in EUR.
// Voorbeeld: "ArmLift|2": 10.43
const COGS_MAP = {
  // TODO: exacte COGS invullen (of unitCost in Shopify zetten — heeft voorrang niet nodig,
  // Shopify unitCost wordt altijd eerst geprobeerd)
};

export default async function handler(req, res) {
  const session = getSession(req);
  if (!session || !(session.finance || session.admin)) {
    return res.status(401).json({ success: false, error: "No access — sign in with an account that has Finance permission" });
  }

  // POST: handmatige product ↔ campagne-koppelingen opslaan (alleen admin).
  // Voor als de Shopify-productnaam niet in de campagnenaam voorkomt (spelfout,
  // andere schrijfwijze) en de automatische matching de spend dus niet vindt.
  if (req.method === "POST") {
    if (!session.admin) return res.status(403).json({ success: false, error: "Only the administrator can link campaigns" });
    try {
      const { action, product, aliases } = req.body || {};
      if (action !== "saveCampaignLink" || !product) return res.status(400).json({ success: false, error: "Unknown action" });
      const store = await readCampaignLinks(true);
      const clean = (Array.isArray(aliases) ? aliases : [])
        .map((a) => String(a).trim().slice(0, 120))
        .filter(Boolean)
        .slice(0, 20);
      if (clean.length) store.aliases[String(product).slice(0, 160)] = clean;
      else delete store.aliases[String(product).slice(0, 160)];
      await writeCampaignLinks(store);
      return res.status(200).json({ success: true, aliases: store.aliases });
    } catch (error) {
      return res.status(500).json({ success: false, error: error.message });
    }
  }

  if (req.method !== "GET") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  try {
    const { range = "7d", from, to } = req.query;
    const { dateFrom, dateTo, prevFrom, prevTo } = getDateRange(range, from, to);

    // 1 window = huidige + vorige periode → in één keer ophalen, daarna splitsen
    const fx = await usdRates();
    RATES = fx.rates;
    FX = toUSD(1, "EUR", RATES);
    const [orders, meta, links] = await Promise.all([
      fetchShopifyOrders(prevFrom, dateTo),
      fetchMetaData(prevFrom, dateTo),
      readCampaignLinks(),
    ]);

    const dashboard = buildDashboard(orders, meta, { dateFrom, dateTo, prevFrom, prevTo, aliases: links.aliases });
    dashboard.isAdmin = !!session.admin;
    dashboard.campaignAliases = links.aliases;

    // Sourcing-automation: nieuwe winnaars (3+ sales) detecteren → sheet + Slack
    await kickSourcingScan(req.headers.host);
    // Attributie: orders koppelen aan ads (+ CAPI zodra ingeschakeld)
    await kickAttributionScan(req.headers.host);

    return res.status(200).json({
      success: true,
      data: dashboard,
      dateFrom,
      dateTo,
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error("Dashboard API Error:", error);
    return res.status(500).json({
      success: false,
      error: error.message || "Failed to fetch dashboard data",
    });
  }
}

/* ---------------- date helpers (store-tijdzone, niet UTC) ---------------- */

function localDateStr(date) {
  // YYYY-MM-DD in winkeltijd (Miami)
  return date.toLocaleDateString("sv-SE", { timeZone: STORE_TIMEZONE });
}

function shiftDays(dateStr, days) {
  const d = new Date(`${dateStr}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().split("T")[0];
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function getDateRange(range, from, to) {
  const today = localDateStr(new Date());
  let dateFrom, dateTo;

  if (range === "custom" && DATE_RE.test(from || "") && DATE_RE.test(to || "")) {
    // Custom periode of één specifieke dag (from === to)
    dateFrom = from <= to ? from : to;
    dateTo = from <= to ? to : from;
  } else if (range === "today") {
    dateFrom = today;
    dateTo = today;
  } else if (range === "yesterday") {
    dateFrom = shiftDays(today, -1);
    dateTo = dateFrom;
  } else {
    let days = 7;
    if (range === "1d") days = 1;
    else if (range === "14d") days = 14;
    else if (range === "30d") days = 30;
    dateTo = today;
    dateFrom = shiftDays(today, -(days - 1)); // inclusief vandaag
  }

  // Vorige periode van gelijke lengte, direct ervoor
  const periodLen =
    Math.round((new Date(dateTo) - new Date(dateFrom)) / 86400000) + 1;
  const prevTo = shiftDays(dateFrom, -1);
  const prevFrom = shiftDays(prevTo, -(periodLen - 1));

  return { dateFrom, dateTo, prevFrom, prevTo };
}

/* --------------------------- Shopify (GraphQL) --------------------------- */

const ORDERS_QUERY = `
  query DashboardOrders($first: Int!, $query: String, $after: String) {
    orders(first: $first, query: $query, after: $after) {
      pageInfo { hasNextPage endCursor }
      nodes {
        id
        name
        createdAt
        tags
        currentTotalPriceSet { shopMoney { amount } presentmentMoney { amount currencyCode } }
        currentSubtotalPriceSet { shopMoney { amount } }
        totalShippingPriceSet { shopMoney { amount } }
        totalRefundedSet { shopMoney { amount } presentmentMoney { amount currencyCode } }
        lineItems(first: 50) {
          nodes {
            title
            quantity
            discountedTotalSet { shopMoney { amount } }
            image { url(transform: {maxWidth: 120, maxHeight: 120}) }
            product { title }
            variant { title inventoryItem { unitCost { amount } } }
          }
        }
        transactions {
          kind
          status
          fees { amount { amount } }
        }
      }
    }
  }
`;

// Token cache (blijft geldig binnen een warme serverless instance)
let shopifyTokenCache = { token: null, expiresAt: 0 };

async function getShopifyToken(storeUrl) {
  // 5 min veiligheidsmarge voor de 24u-vervaltijd
  if (shopifyTokenCache.token && Date.now() < shopifyTokenCache.expiresAt - 300000) {
    return shopifyTokenCache.token;
  }

  const clientId = process.env.SHOPIFY_CLIENT_ID;
  const clientSecret = process.env.SHOPIFY_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    throw new Error(
      "SHOPIFY_CLIENT_ID of SHOPIFY_CLIENT_SECRET ontbreekt in environment variables"
    );
  }

  const params = new URLSearchParams({
    grant_type: "client_credentials",
    client_id: clientId,
    client_secret: clientSecret,
  });

  let response;
  try {
    response = await axios.post(
      `https://${storeUrl}/admin/oauth/access_token`,
      params.toString(),
      {
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        timeout: 15000,
      }
    );
  } catch (err) {
    const detail = err.response
      ? `HTTP ${err.response.status}: ${JSON.stringify(err.response.data)}`
      : err.message;
    throw new Error(`Shopify TOKEN request failed — ${detail}`);
  }

  const { access_token, expires_in } = response.data;
  if (!access_token) {
    throw new Error("Shopify token request gaf geen access_token terug");
  }

  shopifyTokenCache = {
    token: access_token,
    expiresAt: Date.now() + (expires_in || 86399) * 1000,
  };
  return access_token;
}

async function fetchShopifyOrders(dateFrom, dateTo) {
  const storeUrl = process.env.SHOPIFY_STORE_URL;
  if (!storeUrl) {
    throw new Error("SHOPIFY_STORE_URL ontbreekt in environment variables");
  }
  const token = await getShopifyToken(storeUrl);

  const endpoint = `https://${storeUrl}/admin/api/${SHOPIFY_API_VERSION}/graphql.json`;
  // Ruim venster in UTC (±12u); de orders worden daarna exact op winkeldag (Miami) gefilterd
  const searchQuery = `created_at:>='${shiftDays(dateFrom, -1)}T12:00:00Z' AND created_at:<='${shiftDays(dateTo, 1)}T12:00:00Z' AND -tag:membership-item`; // portaalbestellingen (break-even) niet meetellen

  const orders = [];
  let after = null;
  let hasNextPage = true;
  let pages = 0;

  while (hasNextPage && pages < 20) {
    let response;
    try {
      response = await axios.post(
        endpoint,
        {
          query: ORDERS_QUERY,
          variables: { first: 250, query: searchQuery, after },
        },
        {
          headers: {
            "X-Shopify-Access-Token": token,
            "Content-Type": "application/json",
          },
          timeout: 15000,
        }
      );
    } catch (err) {
      const detail = err.response
        ? `HTTP ${err.response.status}: ${JSON.stringify(err.response.data)}`
        : err.message;
      throw new Error(`Shopify ORDERS request failed — ${detail}`);
    }

    if (response.data.errors) {
      throw new Error(
        "Shopify API error: " + JSON.stringify(response.data.errors)
      );
    }

    const conn = response.data.data.orders;
    orders.push(...conn.nodes);
    hasNextPage = conn.pageInfo.hasNextPage;
    after = conn.pageInfo.endCursor;
    pages++;
  }

  return orders;
}

/* ---------------- handmatige campagne-koppelingen (metaobject) ---------------- */
// { aliases: { "<Shopify productnaam>": ["muloria", "MULORIA | IT | ..."] } }
// Een alias is een stukje tekst dat in de campagnenaam voorkomt (of de hele naam).
// 60s module-cache: het dashboard pollt elke 3s, de koppelingen wijzigen zelden.
let campaignLinksCache = { at: 0, data: null };

// Sourcing-scan aantrappen: het dashboard wordt de hele dag bekeken, dus dit is
// onze "klok". Max 1 kick per 15 min per warme instance; de scan zelf throttlet
// bovendien op 1x per uur (in /api/sourcing).
let lastSourcingKick = 0;
async function kickSourcingScan(host) {
  if (Date.now() - lastSourcingKick < 15 * 60 * 1000) return;
  lastSourcingKick = Date.now();
  const key = crypto.createHmac("sha256", SESSION_SECRET).update("sourcing:scan").digest("base64url");
  try {
    await axios.post(`https://${host}/api/sourcing`, { action: "scan", key }, { timeout: 2000 }).catch(() => {});
  } catch {}
}

// Attributie-scan: recente orders → ad-koppeling (+ Meta CAPI zodra ingeschakeld).
// Max 1 kick per 5 min per warme instance; de scan zelf throttlet op 4 min.
let lastAttributionKick = 0;
async function kickAttributionScan(host) {
  if (Date.now() - lastAttributionKick < 5 * 60 * 1000) return;
  lastAttributionKick = Date.now();
  const key = crypto.createHmac("sha256", SESSION_SECRET).update("attribution:scan").digest("base64url");
  try {
    await axios.post(`https://${host}/api/attribution`, { action: "scan", key }, { timeout: 2000 }).catch(() => {});
  } catch {}
}

async function metaobjectGraphql(query, variables) {
  const storeUrl = process.env.SHOPIFY_STORE_URL;
  const token = await getShopifyToken(storeUrl);
  const response = await axios.post(
    `https://${storeUrl}/admin/api/${SHOPIFY_API_VERSION}/graphql.json`,
    { query, variables },
    { headers: { "X-Shopify-Access-Token": token, "Content-Type": "application/json" }, timeout: 15000 }
  );
  if (response.data.errors) throw new Error(JSON.stringify(response.data.errors));
  return response.data.data;
}

async function readCampaignLinks(fresh = false) {
  if (!fresh && campaignLinksCache.data && Date.now() - campaignLinksCache.at < 60000) return campaignLinksCache.data;
  let store = { aliases: {} };
  try {
    const d = await metaobjectGraphql(
      `query Get($handle: String!) { metaobjectByHandle(handle: { type: "jjb_dashboard_data", handle: $handle }) { field(key: "data") { value } } }`,
      { handle: "campaign-links" }
    );
    const raw = d?.metaobjectByHandle?.field?.value;
    if (raw) store = JSON.parse(raw);
  } catch {}
  if (!store || typeof store !== "object") store = { aliases: {} };
  if (!store.aliases) store.aliases = {};
  campaignLinksCache = { at: Date.now(), data: store };
  return store;
}

async function writeCampaignLinks(store) {
  const d = await metaobjectGraphql(
    `mutation Save($handle: String!, $value: String!) {
      metaobjectUpsert(handle: { type: "jjb_dashboard_data", handle: $handle }, metaobject: { fields: [{ key: "data", value: $value }] }) {
        metaobject { id }
        userErrors { message }
      }
    }`,
    { handle: "campaign-links", value: JSON.stringify(store) }
  );
  const errs = d?.metaobjectUpsert?.userErrors || [];
  if (errs.length) throw new Error(errs.map((e) => e.message).join(", "));
  campaignLinksCache = { at: Date.now(), data: store };
}

/* ------------------------------ Meta (Ads) ------------------------------- */

// Meta-spend 2 minuten cachen: het dashboard pollt elke 3s, maar ad spend verandert
// niet per seconde en de Meta Insights API heeft strakke rate limits. Orders (Shopify)
// worden WEL bij elke refresh vers opgehaald — sales zie je dus meteen.
let metaDataCache = { key: "", at: 0, data: null };
let metaAccountsCache = { at: 0, list: null, errors: {} };

async function fetchMetaData(dateFrom, dateTo) {
  const cacheKey = `${dateFrom}:${dateTo}`;
  if (metaDataCache.data && metaDataCache.key === cacheKey && Date.now() - metaDataCache.at < 120000) {
    return metaDataCache.data;
  }
  // Twee mogelijke tokens: de system user (META_ACCESS_TOKEN) en een persoonlijke token van je eigen
  // Facebook-profiel (META_USER_TOKEN, 60 dagen geldig) voor advertentieaccounts die je niet zelf bezit.
  // Spaties, enters, aanhalingstekens of backticks rond een geplakte token weghalen
  const cleanTok = (t) => String(t || "").trim().replace(/^[`'"\s]+|[`'"\s]+$/g, "") || undefined;
  const mainToken = cleanTok(process.env.META_ACCESS_TOKEN);
  const userToken = cleanTok(process.env.META_USER_TOKEN);
  const accountIds = mainToken
    ? (process.env.META_AD_ACCOUNT_IDS || "1729,2349").split(",").map((s) => s.trim()).filter(Boolean)
    : [];

  const empty = { dailySpend: {}, campaignSpend: [], accountsData: {} };
  if (!mainToken && !userToken) {
    console.warn("META_ACCESS_TOKEN / META_USER_TOKEN not set — ad spend = 0");
    return empty;
  }
  const tokenFor = Object.fromEntries(accountIds.map((id) => [id, mainToken]));

  // Alle ACTIEVE adaccounts die elke token ziet automatisch meenemen (geen env-wijziging nodig)
  if (!metaAccountsCache.list || Date.now() - metaAccountsCache.at > 600000) {
    const list = [], errors = {};
    for (const [label, tk] of [["main", mainToken], ["user", userToken]]) {
      if (!tk) continue;
      try {
        const r = await axios.get("https://graph.facebook.com/v21.0/me/adaccounts", { params: { access_token: tk, fields: "account_id,name,account_status,currency", limit: 200 }, timeout: 15000 });
        for (const a of r.data?.data || []) list.push({ id: String(a.account_id), name: a.name || "", status: a.account_status, currency: a.currency || "EUR", token: label });
      } catch (err) {
        const fb = err.response?.data?.error || {};
        errors[label] = { code: fb.code, message: fb.message || err.message };
        console.warn(`Meta adaccounts-lijst (${label}):`, errors[label].message);
      }
    }
    metaAccountsCache = { at: Date.now(), list, errors };
  }
  // Accounts die niet van ons zijn (gedeelde/gehuurde accounts van anderen) nooit meetellen.
  // Op naam of ID; extra via META_EXCLUDE_ACCOUNTS (komma-gescheiden) in Vercel.
  const excluded = new Set(["TL-B-11-1058", ...String(process.env.META_EXCLUDE_ACCOUNTS || "").split(",").map((x) => x.trim()).filter(Boolean)]);
  for (const a of metaAccountsCache.list) {
    if (a.status !== 1 || tokenFor[a.id] || excluded.has(a.id) || excluded.has(a.name)) continue;
    tokenFor[a.id] = a.token === "user" ? userToken : mainToken;
    accountIds.push(a.id);
  }
  const accountCurrency = Object.fromEntries((metaAccountsCache.list || []).map((a) => [a.id, a.currency || "EUR"]));
  const accountNames = Object.fromEntries((metaAccountsCache.list || []).map((a) => [a.id, a.name]));

  const dailySpend = {}; // { 'YYYY-MM-DD': spend }
  const campaignSpend = []; // [{ name, spend, date }]
  const accountsData = {};

  await Promise.all(
    accountIds.map(async (accountId) => {
      try {
        // Daily spend per campagne — daarmee kunnen we zowel de chart
        // als de product-matching voeden.
        // Spend en outbound clicks in twee aparte aanroepen. Sinds 21/10/2026 geeft Meta voor deze token rijen met
        // spend "0" terug zodra clicks/unique_outbound_clicks in dezelfde aanroep staan (zie /api/meta-check);
        // de spend-aanroep bevat die velden daarom niet meer, en een probleem met de clicks raakt de spend niet.
        const base = {
          access_token: tokenFor[accountId],
          level: "campaign",
          time_range: JSON.stringify({ since: dateFrom, until: dateTo }),
          time_increment: 1,
          limit: 500,
        };
        const url = `https://graph.facebook.com/v21.0/act_${accountId}/insights`;
        const getAll = async (fields) => {
          const out = [];
          let next = url, params = { ...base, fields };
          for (let p = 0; p < 10 && next; p++) {
            const r = await axios.get(next, { params, timeout: 15000 });
            out.push(...(r.data?.data || []));
            next = r.data?.paging?.next || null; params = undefined; // de next-URL bevat alle parameters al
          }
          return out;
        };
        const rows = await getAll("campaign_id,campaign_name,spend,impressions");
        const clicksByKey = {}, allClicksByKey = {}, inlineByKey = {}, valueByKey = {};
        try {
          for (const row of await getAll("campaign_id,unique_outbound_clicks,outbound_clicks,inline_link_clicks,action_values")) {
            // unique_outbound_clicks komt als actie-array: [{ action_type: "outbound_click", value: "12" }]
            const k = `${row.campaign_id}:${row.date_start}`;
            clicksByKey[k] = (row.unique_outbound_clicks || []).reduce((sum, a) => sum + parseFloat(a.value || 0), 0);
            allClicksByKey[k] = (row.outbound_clicks || []).reduce((sum, a) => sum + parseFloat(a.value || 0), 0);
            inlineByKey[k] = parseFloat(row.inline_link_clicks || 0) || 0;
            // Aankoopwaarde zoals Meta die toeschrijft (voor Meta-ROAS): omni_purchase, anders pixel-purchase
            const av = row.action_values || [];
            const pv = av.find((a) => a.action_type === "omni_purchase") || av.find((a) => a.action_type === "offsite_conversion.fb_pixel_purchase") || av.find((a) => a.action_type === "purchase");
            valueByKey[k] = pv ? parseFloat(pv.value || 0) || 0 : 0;
          }
        } catch (err) {
          console.warn(`Meta outbound clicks voor account ${accountId}:`, err.response?.data?.error?.message || err.message);
        }
        let accountTotal = 0;

        for (const row of rows) {
          const spend = toUSD(parseFloat(row.spend || 0), accountCurrency[accountId] || "EUR", RATES);
          const day = row.date_start;
          const outboundClicks = clicksByKey[`${row.campaign_id}:${day}`] || 0;
          accountTotal += spend;
          dailySpend[day] = (dailySpend[day] || 0) + spend;
          campaignSpend.push({ name: row.campaign_name || "", spend, outboundClicks, linkClicks: allClicksByKey[`${row.campaign_id}:${day}`] || 0, inlineLinkClicks: inlineByKey[`${row.campaign_id}:${day}`] || 0, metaPurchaseValue: toUSD(valueByKey[`${row.campaign_id}:${day}`] || 0, accountCurrency[accountId] || "EUR", RATES), impressions: parseInt(row.impressions || 0, 10) || 0, date: day });
        }

        accountsData[accountId] = { spend: accountTotal, name: accountNames[accountId] || "" };
      } catch (err) {
        const fb = err.response?.data?.error || {};
        const message = fb.message || err.message;
        console.warn(`Meta API error voor account ${accountId}:`, message);
        // Foutmelding meegeven, zodat het dashboard laat zien waarom de ad spend €0 is (token verlopen, rate limit, …)
        accountsData[accountId] = { spend: 0, name: accountNames[accountId] || "", error: true, code: fb.code, message: String(message).slice(0, 200) };
      }
    })
  );

  // Persoonlijke token verlopen of ongeldig → zichtbaar onder "Needs attention"
  const ue = metaAccountsCache.errors?.user;
  if (ue) accountsData["personal-token"] = { spend: 0, error: true, code: ue.code, message: ue.code === 190 ? "Your personal Meta token (META_USER_TOKEN) has expired — create a new one in the Graph API Explorer and replace it in Vercel." : `Personal Meta token: ${String(ue.message).slice(0, 160)}` };
  const me = metaAccountsCache.errors?.main;
  // Diagnose (zonder tokens): welke token is ingesteld en hoeveel accounts ziet hij
  const seen = (label) => (metaAccountsCache.list || []).filter((a) => a.token === label).map((a) => `${a.name || a.id} (${a.status === 1 ? "active" : "status " + a.status})`);
  const tokenStatus = {
    main: { set: !!mainToken, accounts: seen("main"), error: metaAccountsCache.errors?.main?.message || null },
    user: { set: !!userToken, accounts: seen("user"), error: metaAccountsCache.errors?.user?.message || null },
  };
  const result = { dailySpend, campaignSpend, accountsData, tokenStatus };
  metaDataCache = { key: cacheKey, at: Date.now(), data: result };
  return result;
}

/* --------------------------- metrics opbouwen ---------------------------- */

function orderFees(order) {
  // Exacte fees uit Shopify transacties (Shopify Payments)
  let fees = 0;
  let hasRealFees = false;
  for (const t of order.transactions || []) {
    if (t.status !== "SUCCESS") continue;
    if (t.kind !== "SALE" && t.kind !== "CAPTURE") continue;
    for (const f of t.fees || []) {
      fees += parseFloat(f.amount.amount);
      hasRealFees = true;
    }
  }
  if (hasRealFees) return fees;

  // Fallback: geschat (bv. PayPal-orders zonder fees in Shopify)
  const subtotal = parseFloat(
    order.currentSubtotalPriceSet?.shopMoney?.amount || 0
  );
  return subtotal > 0 ? subtotal * FALLBACK_FEE_PERCENT + FALLBACK_FEE_FIXED : 0;
}

function hasKnownCOGS(item) {
  if (item.variant?.inventoryItem?.unitCost?.amount != null) return true;
  return COGS_MAP[`${item.product?.title || item.title}|${item.variant?.title || ""}`] != null;
}

function lineItemCOGS(item) {
  const unitCost = item.variant?.inventoryItem?.unitCost?.amount;
  if (unitCost != null) return parseFloat(unitCost) * item.quantity * FX;

  const key = `${item.product?.title || item.title}|${item.variant?.title || ""}`;
  if (COGS_MAP[key] != null) return COGS_MAP[key] * item.quantity * FX;

  return 0; // COGS onbekend → 0, wordt zichtbaar in dashboard
}

// Upsell-regels ("NeuroTone Drops · 1+1 GRATIS (2 Flaconi)") horen bij het hoofdproduct: zelfde rij, één blended ROAS.
// De naam vóór " · " is het hoofdproduct; hoofdletters kunnen verschillen (Neurotone/NeuroTone) → case-insensitief samenvoegen.
const isUpsellTitle = (t) => /\s·\s.*1\+1/i.test(String(t || ""));
const productBaseTitle = (t) => (isUpsellTitle(t) ? String(t).split(" · ")[0] : String(t || "")).trim();

function summarizeOrders(orders) {
  let totalOrders = 0;
  let revenue = 0;
  let cogs = 0;
  let fees = 0;
  let shipping = 0; // betaalde verzendopties (bv. "Spedizione assicurata") = pure extra winst
  const productMap = {};
  const daily = {}; // { day: { orders, revenue, cogs, fees, shipping } }
  const missingCogs = {}; // "product — variant" → verkochte stuks zonder kostprijs (unitCost leeg in Shopify)

  for (const order of orders) {
    totalOrders++;
    const gross = parseFloat(order.currentTotalPriceSet.shopMoney.amount) * FX;
    const refunded = parseFloat(
      order.totalRefundedSet?.shopMoney?.amount || 0
    ) * FX;
    // Shipping (betaalde verzendoptie) telt VOLLEDIG mee als omzet: de klant betaalt het,
    // en het kost ons niets extra (zit al in de COGS). Het loopt dus door in revenue,
    // ROAS, profit % en de productcijfers. Apart bijgehouden voor het bijschrift.
    const ship = parseFloat(order.totalShippingPriceSet?.shopMoney?.amount || 0) * FX;
    const net = gross - refunded;
    revenue += net;
    shipping += ship;

    const f = orderFees(order) * FX;
    fees += f;

    const day = localDateStr(new Date(order.createdAt));
    if (!daily[day]) daily[day] = { orders: 0, revenue: 0, cogs: 0, fees: 0, shipping: 0 };
    daily[day].orders++;
    daily[day].revenue += net;
    daily[day].fees += f;
    daily[day].shipping += ship;

    // Shipping van deze order naar rato van de itemomzet over de producten verdelen,
    // zodat productomzet optelt tot de totale omzet
    // Verzendverzekering ("Assicurazione spedizione", eigen orderregel zonder product) telt mee als omzet, maar is geen product:
    // net als de verzending naar rato over de echte producten verdelen
    const isIns = (it) => /^assicurazione spedizione$/i.test(String(it.product?.title || it.title || "").trim());
    const insTotal = order.lineItems.nodes.filter(isIns).reduce((t, it) => t + parseFloat(it.discountedTotalSet?.shopMoney?.amount || 0) * FX, 0);
    const itemsTotal = order.lineItems.nodes.filter((it) => !isIns(it)).reduce((t, it) => t + parseFloat(it.discountedTotalSet?.shopMoney?.amount || 0) * FX, 0);
    const spread = ship + insTotal;
    for (const item of order.lineItems.nodes) {
      if (isIns(item)) continue;
      const title = item.product?.title || item.title;
      const name = productBaseTitle(title).toLowerCase(); // sleutel; de getoonde naam is die van het hoofdproduct
      const itemCogs = lineItemCOGS(item);
      const itemBase = parseFloat(item.discountedTotalSet?.shopMoney?.amount || 0) * FX;
      const itemRevenue = itemBase + (itemsTotal > 0 ? spread * (itemBase / itemsTotal) : 0);

      cogs += itemCogs;
      daily[day].cogs += itemCogs;
      if (!hasKnownCOGS(item) && itemBase > 0) {
        const k = `${title}${item.variant?.title && item.variant.title !== "Default Title" ? ` — ${item.variant.title}` : ""}`;
        missingCogs[k] = (missingCogs[k] || 0) + item.quantity;
      }

      if (itemRevenue === 0 && itemCogs === 0) continue; // gratis geschenken overslaan

      if (!productMap[name]) {
        productMap[name] = { name: productBaseTitle(title), image: null, orders: 0, units: 0, revenue: 0, cogs: 0, fees: 0, adSpend: 0, outboundClicks: 0, _orders: new Set(), _fromUpsell: isUpsellTitle(title) };
      }
      // Naam en foto van het hoofdproduct, niet van de upsell-regel
      if (!isUpsellTitle(title)) {
        if (productMap[name]._fromUpsell) { productMap[name].name = title; productMap[name].image = null; productMap[name]._fromUpsell = false; }
        if (!productMap[name].image && item.image?.url) productMap[name].image = item.image.url;
      } else if (!productMap[name].image && item.image?.url) {
        productMap[name].image = item.image.url;
      }
      // Orders = aantal bestellingen met dit product (een upsell in dezelfde order telt niet als extra order)
      productMap[name]._orders.add(order.name || order.id);
      productMap[name].orders = productMap[name]._orders.size;
      productMap[name].units += item.quantity;
      productMap[name].revenue += itemRevenue;
      productMap[name].cogs += itemCogs;
      // Betaalkosten van de order naar rato meegeven, zodat productwinst optelt tot de netto winst
      productMap[name].fees += itemsTotal > 0 ? f * (itemBase / itemsTotal) : 0;
    }
  }

  return { totalOrders, revenue, cogs, fees, shipping, productMap, daily, missingCogs };
}

function pctChange(current, previous) {
  if (!previous) return current > 0 ? 100 : 0; // vanaf nul gegroeid telt als +100%
  return ((current - previous) / previous) * 100;
}

// --- campagne ↔ product matching ---
// Generieke woorden die in campagnenamen vaak voorkomen maar niets zeggen
// over WELK product het is ("Neurotone Drops" moet matchen op "neurotone").
const GENERIC_WORDS = new Set([
  "drops", "cream", "crema", "cerotto", "patch", "patches", "gel", "serum",
  "roller", "just", "jenny", "the", "and", "for", "con", "die", "het",
]);

const normalize = (s) => (s || "").toLowerCase().replace(/[^a-z0-9]+/g, "");

function productKeywords(name) {
  const words = name
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 4 && !GENERIC_WORDS.has(w));
  // Volledige naam zonder spaties + individuele kernwoorden
  return [...new Set([normalize(name), ...words])].filter(Boolean);
}

function matchAdSpendToProducts(productMap, campaignSpend, inPeriod, aliases = {}) {
  // "Neurotone Drops" matcht zo ook campagnes als "NT10 | Neurotone | IT"
  // en "ArmLift" matcht "Arm Lift scale". Bij meerdere kandidaten wint de
  // langste (meest specifieke) match, en spend wordt maar 1x toegewezen.
  // Handmatige aliases (campaign-links) tellen mee als extra sleutels — voor als
  // de Shopify-productnaam anders gespeld is dan de campagnenaam.
  const candidates = Object.values(productMap).map((p) => ({
    product: p,
    keys: [...new Set([...productKeywords(p.name), ...(aliases[p.name] || []).map(normalize).filter(Boolean)])],
  }));

  // Campagnes mét spend die aan geen enkel product gekoppeld raken — teruggeven
  // zodat de admin ze in de UI handmatig kan linken.
  const unmatched = {};
  for (const row of campaignSpend) {
    if (!inPeriod(row.date)) continue;
    const campaign = normalize(row.name);
    if (!campaign) continue;

    let best = null;
    let bestLen = 0;
    for (const { product, keys } of candidates) {
      for (const key of keys) {
        if (key.length > bestLen && campaign.includes(key)) {
          best = product;
          bestLen = key.length;
        }
      }
    }
    if (best) {
      best.adSpend += row.spend;
      best.outboundClicks += row.outboundClicks || 0;
    } else if (row.spend > 0) {
      if (!unmatched[row.name]) unmatched[row.name] = { name: row.name, spend: 0 };
      unmatched[row.name].spend += row.spend;
    }
  }
  return Object.values(unmatched)
    .map((u) => ({ name: u.name, spend: Math.round(u.spend * 100) / 100 }))
    .sort((a, b) => b.spend - a.spend);
}

function buildDashboard(orders, meta, { dateFrom, dateTo, prevFrom, prevTo, aliases = {} }) {
  const inCurrent = (d) => d >= dateFrom && d <= dateTo;
  const inPrev = (d) => d >= prevFrom && d <= prevTo;

  const currentOrders = orders.filter((o) =>
    inCurrent(localDateStr(new Date(o.createdAt)))
  );

  // Vergelijken we VANDAAG met gisteren? Dan telt gisteren alleen mee tot
  // HETZELFDE tijdstip als nu — anders vergelijk je een halve dag met een hele
  // en sta je elke ochtend onterecht op rood.
  const todayStr = localDateStr(new Date());
  const sameTimeCompare = dateFrom === dateTo && dateTo === todayStr;
  const nowTimeOfDay = new Date().toLocaleTimeString("en-GB", {
    timeZone: STORE_TIMEZONE,
    hour12: false,
  }); // "HH:MM:SS" in winkeltijd
  const orderTimeOfDay = (o) =>
    new Date(o.createdAt).toLocaleTimeString("en-GB", { timeZone: STORE_TIMEZONE, hour12: false });

  // Volledige vorige periode: voedt de gestippelde gisteren-lijn in de grafiek
  const prevOrdersAll = orders.filter((o) => inPrev(localDateStr(new Date(o.createdAt))));
  // Tot ditzelfde tijdstip: voedt alle vergelijkingspercentages (totaal vandaag vs totaal gisteren-tot-nu)
  const prevOrders = sameTimeCompare
    ? prevOrdersAll.filter((o) => orderTimeOfDay(o) <= nowTimeOfDay)
    : prevOrdersAll;

  const cur = summarizeOrders(currentOrders);
  const prev = summarizeOrders(prevOrders);

  // Meta spend splitsen in huidige/vorige periode
  let adSpend = 0;
  let prevAdSpend = 0;
  for (const [day, spend] of Object.entries(meta.dailySpend)) {
    if (inCurrent(day)) adSpend += spend;
    else if (inPrev(day)) prevAdSpend += spend;
  }
  if (sameTimeCompare) {
    // Meta geeft alleen dagtotalen — spend van gisteren naar rato van het
    // verstreken deel van de dag, zodat de profit-vergelijking ook eerlijk is
    const [hh, mm, ss] = nowTimeOfDay.split(":").map(Number);
    const dayFraction = Math.min(1, (hh * 3600 + mm * 60 + ss) / 86400);
    prevAdSpend *= dayFraction;
  }

  const unmatchedCampaigns = matchAdSpendToProducts(cur.productMap, meta.campaignSpend, inCurrent, aliases);

  // Shipping-opbrengst telt NIET mee als omzet, maar wel als pure extra winst
  // Shipping zit in revenue en heeft geen kosten → automatisch volledig winst
  const netProfit = cur.revenue - cur.cogs - cur.fees - adSpend;
  const prevNetProfit = prev.revenue - prev.cogs - prev.fees - prevAdSpend;
  // CAC = wat je per order aan advertenties betaalt
  const cac = cur.totalOrders > 0 ? adSpend / cur.totalOrders : 0;
  const prevCac = prev.totalOrders > 0 ? prevAdSpend / prev.totalOrders : 0;
  const avgOrderValue = cur.totalOrders > 0 ? cur.revenue / cur.totalOrders : 0;
  const prevAOV = prev.totalOrders > 0 ? prev.revenue / prev.totalOrders : 0;
  const profitPercent = cur.revenue > 0 ? (netProfit / cur.revenue) * 100 : 0;
  const prevProfitPercent =
    prev.revenue > 0 ? (prevNetProfit / prev.revenue) * 100 : 0;

  // Profit per day (chart)
  const profitPerDay = [];
  for (let d = dateFrom; d <= dateTo; d = shiftDays(d, 1)) {
    const day = cur.daily[d] || { orders: 0, revenue: 0, cogs: 0, fees: 0, shipping: 0 };
    const spend = inCurrent(d) ? meta.dailySpend[d] || 0 : 0;
    profitPerDay.push({
      date: d,
      orders: day.orders,
      revenue: round2(day.revenue),
      cogs: round2(day.cogs),
      fees: round2(day.fees),
      shippingProfit: round2(day.shipping || 0),
      adSpend: round2(spend),
      profit: round2(day.revenue - day.cogs - day.fees - spend),
    });
  }

  // Chart-data: per dag, of per uur bij een enkele dag
  const singleDay = dateFrom === dateTo;
  let revenueChart;
  if (singleDay) {
    const buildHourly = (orderList) => {
      const hourly = {};
      for (const order of orderList) {
        const h = new Date(order.createdAt).toLocaleString("en-GB", {
          timeZone: STORE_TIMEZONE,
          hour: "2-digit",
          hourCycle: "h23",
        });
        const gross = parseFloat(order.currentTotalPriceSet.shopMoney.amount) * FX;
        const refunded = parseFloat(order.totalRefundedSet?.shopMoney?.amount || 0) * FX;
        if (!hourly[h]) hourly[h] = { revenue: 0, orders: 0 };
        hourly[h].revenue += gross - refunded; // incl. shipping, consistent met de kaarten
        hourly[h].orders++;
      }
      const points = [];
      for (let h = 0; h < 24; h++) {
        const key = String(h).padStart(2, "0");
        points.push({
          label: `${key}:00`,
          revenue: round2(hourly[key]?.revenue || 0),
          orders: hourly[key]?.orders || 0,
        });
      }
      return points;
    };
    // Vergelijkingslijn: de dag ervoor (prevOrders = prevFrom..prevTo = 1 dag)
    revenueChart = {
      granularity: "hour",
      points: buildHourly(currentOrders),
      compare: buildHourly(prevOrdersAll), // hele dag van gisteren blijft zichtbaar als referentie
    };
  } else {
    // Vorige periode per dag (zelfde volgorde) → gestippelde vergelijkingslijn
    const comparePoints = [];
    for (let d = prevFrom; d <= prevTo; d = shiftDays(d, 1)) {
      const day = prev.daily[d] || { orders: 0, revenue: 0, cogs: 0, fees: 0, shipping: 0 };
      const spend = meta.dailySpend[d] || 0;
      comparePoints.push({ label: d, revenue: round2(day.revenue), orders: day.orders, profit: round2(day.revenue - day.cogs - day.fees - spend), adSpend: round2(spend) });
    }
    revenueChart = {
      granularity: "day",
      points: profitPerDay.map((d) => ({
        label: d.date,
        revenue: d.revenue,
        orders: d.orders,
        profit: d.profit,
        adSpend: d.adSpend,
      })),
      compare: comparePoints,
    };
  }

  // Producten gesorteerd op winst
  const products = Object.values(cur.productMap)
    .map(({ _orders, _fromUpsell, ...p }) => {
      const profit = p.revenue - p.cogs - (p.fees || 0) - p.adSpend;
      return {
        ...p,
        revenue: round2(p.revenue),
        cogs: round2(p.cogs),
        fees: round2(p.fees || 0),
        adSpend: round2(p.adSpend),
        profit: round2(profit),
        profitPercent: p.revenue > 0 ? round1((profit / p.revenue) * 100) : null,
        roas: p.adSpend > 0 ? round2(p.revenue / p.adSpend) : null,
        outboundClicks: Math.round(p.outboundClicks || 0),
        // CVR = orders / unieke outbound clicks van alle gematchte campagnes
        cvr: (p.outboundClicks || 0) > 0 ? round1((p.orders / p.outboundClicks) * 100) : null,
      };
    })
    .sort((a, b) => b.profit - a.profit);

  return {
    currency: DISPLAY_CURRENCY,
    fx: { eurUsd: Math.round(FX * 10000) / 10000 },
    sameTimeCompare,
    totalOrders: cur.totalOrders,
    ordersChange: round1(pctChange(cur.totalOrders, prev.totalOrders)),
    revenue: round2(cur.revenue),
    revenueChange: round1(pctChange(cur.revenue, prev.revenue)),
    cogs: round2(cur.cogs),
    fees: round2(cur.fees),
    cogsAndFees: round2(cur.cogs + cur.fees),
    cogsPercent: cur.revenue > 0 ? round1((cur.cogs / cur.revenue) * 100) : 0,
    feesPercent: cur.revenue > 0 ? round1((cur.fees / cur.revenue) * 100) : 0,
    avgOrderValue: round2(avgOrderValue),
    aovChange: round1(pctChange(avgOrderValue, prevAOV)),
    adSpend: round2(adSpend),
    cac: round2(cac),
    cacChange: round1(pctChange(cac, prevCac)),
    adSpendPercent:
      cur.revenue > 0 ? round1((adSpend / cur.revenue) * 100) : 0,
    roas: adSpend > 0 ? round2(cur.revenue / adSpend) : 0,
    netProfit: round2(netProfit),
    shippingProfit: round2(cur.shipping),
    prevShippingProfit: round2(prev.shipping),
    profitChange: round1(pctChange(netProfit, prevNetProfit)),
    profitPercent: round1(profitPercent),
    profitPercentChange: round1(profitPercent - prevProfitPercent),
    profitPerDay,
    revenueChart,
    products,
    unmatchedCampaigns,
    metaAccounts: meta.accountsData,
    metaTokens: meta.tokenStatus || null,
    missingCogs: Object.entries(cur.missingCogs || {}).map(([name, units]) => ({ name, units })).sort((a, b) => b.units - a.units),
    // Waarden van de vorige periode (zelfde tijdstip bij Today) — voor "Previous" op de kaarten
    previous: {
      revenue: round2(prev.revenue),
      totalOrders: prev.totalOrders,
      avgOrderValue: round2(prevAOV),
      netProfit: round2(prevNetProfit),
      adSpend: round2(prevAdSpend),
      cac: round2(prevCac),
      roas: prevAdSpend > 0 ? round2(prev.revenue / prevAdSpend) : 0,
      profitPercent: round1(prevProfitPercent),
      cogsAndFees: round2(prev.cogs + prev.fees),
      cogs: round2(prev.cogs),
      fees: round2(prev.fees),
    },
  };
}

const round2 = (n) => Math.round(n * 100) / 100;
const round1 = (n) => Math.round(n * 10) / 10;


/* ---- gedeeld met /api/daily-metrics (dagelijkse sheet) ---- */
export async function prepareFx() {
  const fx = await usdRates();
  RATES = fx.rates;
  FX = toUSD(1, "EUR", RATES);
  return { FX, RATES };
}
export async function readStore(handle) {
  const d = await metaobjectGraphql(
    `query Get($handle: String!) { metaobjectByHandle(handle: { type: "jjb_dashboard_data", handle: $handle }) { field(key: "data") { value } } }`,
    { handle }
  );
  const raw = d?.metaobjectByHandle?.field?.value;
  try { return raw ? JSON.parse(raw) : null; } catch { return null; }
}
export async function writeStore(handle, value) {
  const d = await metaobjectGraphql(
    `mutation Save($handle: String!, $value: String!) {
      metaobjectUpsert(handle: { type: "jjb_dashboard_data", handle: $handle }, metaobject: { fields: [{ key: "data", value: $value }] }) { metaobject { id } userErrors { message } }
    }`,
    { handle, value: JSON.stringify(value) }
  );
  const errs = d?.metaobjectUpsert?.userErrors || [];
  if (errs.length) throw new Error(errs.map((e) => e.message).join(", "));
}
export { fetchMetaData, fetchShopifyOrders, readCampaignLinks, productKeywords, normalize, productBaseTitle, localDateStr, shiftDays, buildDashboard, getDateRange };
