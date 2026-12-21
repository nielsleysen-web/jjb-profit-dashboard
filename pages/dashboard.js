// pages/dashboard.js
// JJB Profit Dashboard — overzicht in de stijl van Funnelish:
// filterbalk (Range + Compare) · grote grafiek met tabs · KPI-kaarten met sparklines (huidige vs vorige periode)
// · snelkoppelingen · top producten · rechts: Needs attention, Live (vandaag) en Recent activity.
// Data: /api/dashboard (Shopify + Meta), /api/latest-orders, /api/funnel-metrics (bezoekers, checkout-kliks).

import { useState, useEffect, useRef } from "react";

const RANGES = [
  { label: "Today", value: "today" },
  { label: "Yesterday", value: "yesterday" },
  { label: "Last 7 days", value: "7d" },
  { label: "Last 14 days", value: "14d" },
  { label: "Last 30 days", value: "30d" },
  { label: "Custom", value: "custom" },
];

const C = {
  bg: "#f6f7f9",
  card: "#ffffff",
  line: "#e8eaef",
  line2: "#f1f2f5",
  ink: "#0f172a",
  ink2: "#475569",
  ink3: "#8a92a3",
  accent: "#4361ee",
  accentSoft: "#eef1fd",
  prev: "#b7bfcc",
  green: "#16a34a",
  red: "#dc2626",
};
const card = { background: C.card, border: `1px solid ${C.line}`, borderRadius: "14px" };
const STORE_TZ = "America/New_York"; // Miami-tijd: dagen, uren en "Today" volgen de Amerikaanse oostkust

function useIsMobile() {
  const [mobile, setMobile] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 900px)");
    const update = () => setMobile(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);
  return mobile;
}

const storeDay = (d = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: STORE_TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
const shiftDay = (day, n) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const daysBetween = (a, b) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86400000) + 1;
const fmtDay = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

// Landnaam (Shopify-verzendadres) → vlag
const COUNTRY_CODE = {
  "United States": "US", "United Kingdom": "GB", Canada: "CA", Australia: "AU", "New Zealand": "NZ", Italy: "IT", Italia: "IT",
  Netherlands: "NL", Belgium: "BE", France: "FR", Germany: "DE", Ireland: "IE", Sweden: "SE", Israel: "IL", Spain: "ES",
  Switzerland: "CH", Austria: "AT", Denmark: "DK", Norway: "NO", Portugal: "PT",
};
const flagOf = (country) => {
  const cc = COUNTRY_CODE[country] || (/^[A-Z]{2}$/.test(country || "") ? country : "");
  return cc ? String.fromCodePoint(...[...cc].map((ch) => 127397 + ch.charCodeAt(0))) : "🌐";
};

/* ================= pagina ================= */
export default function Dashboard() {
  const [data, setData] = useState(null);
  const [dates, setDates] = useState(null); // { from, to }
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [dateRange, setDateRange] = useState("today");
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  const [storeTime, setStoreTime] = useState("");
  const [metric, setMetric] = useState("revenue");
  const [orders, setOrders] = useState([]);
  const [fm, setFm] = useState(null); // funnel metrics (geselecteerde periode)
  const [fmPrev, setFmPrev] = useState(null); // funnel metrics (vorige periode)
  const [fmToday, setFmToday] = useState(null); // funnel metrics (vandaag, voor Live)
  const [cv, setCv] = useState(null); // checkout-bezoekers (geselecteerde periode) — wie de checkout bereikte
  const [cvPrev, setCvPrev] = useState(null);
  const [cvToday, setCvToday] = useState(null);
  const [spin, setSpin] = useState(false);
  const inFlight = useRef(false);
  const isMobile = useIsMobile();

  useEffect(() => {
    if (dateRange === "custom" && (!customFrom || !customTo)) return;
    fetchData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dateRange, customFrom, customTo]);

  // silent = achtergrond-refresh: geen loading-flikkering, fouten stil houden
  const fetchData = async (silent = false) => {
    if (inFlight.current) return;
    inFlight.current = true;
    if (!silent) { setLoading(!data); setError(""); }
    try {
      const url = dateRange === "custom" ? `/api/dashboard?range=custom&from=${customFrom}&to=${customTo}` : `/api/dashboard?range=${dateRange}`;
      const result = await fetch(url).then((r) => r.json());
      if (!result.success) throw new Error(result.error);
      setData(result.data);
      setDates({ from: result.dateFrom, to: result.dateTo });
    } catch (err) {
      if (!silent) setError(err.message);
    } finally {
      if (!silent) setLoading(false);
      inFlight.current = false;
    }
  };

  // Auto-refresh: elke 3s op Today (live meekijken), elke 30s op andere periodes; pauzeert als het tabblad verborgen is
  useEffect(() => {
    const id = setInterval(() => { if (document.visibilityState === "visible") fetchData(true); }, dateRange === "today" ? 3000 : 30000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dateRange, customFrom, customTo]);

  // Laatste orders (Live orders + Recent activity), elke 30s
  useEffect(() => {
    const load = () => fetch("/api/latest-orders").then((r) => r.json()).then((res) => { if (res.success) setOrders(res.orders || []); }).catch(() => {});
    load();
    const iv = setInterval(load, 30000);
    return () => clearInterval(iv);
  }, []);

  // Funnelbezoekers: geselecteerde periode + vorige periode (elke 60s)
  useEffect(() => {
    if (!dates?.from) return;
    const n = daysBetween(dates.from, dates.to);
    const pFrom = shiftDay(dates.from, -n), pTo = shiftDay(dates.from, -1);
    const get = (f, t) => fetch(`/api/funnel-metrics?from=${f}&to=${t}`).then((r) => r.json()).then((r) => (r && r.success !== false ? r : null)).catch(() => null);
    const getCv = (f, t) => fetch(`/api/checkout-visits?from=${f}&to=${t}`).then((r) => r.json()).then((r) => (r && r.success ? r.rows || [] : null)).catch(() => null);
    const load = () => Promise.all([get(dates.from, dates.to), get(pFrom, pTo), getCv(dates.from, dates.to), getCv(pFrom, pTo)]).then(([a, b, c, d]) => { setFm(a); setFmPrev(b); setCv(c); setCvPrev(d); });
    load();
    const iv = setInterval(load, 60000);
    return () => clearInterval(iv);
  }, [dates?.from, dates?.to]);

  // Live: bezoekers en checkout-kliks van vandaag (elke 60s)
  useEffect(() => {
    const load = () => {
      const d = storeDay(); // zelfde dag als de KPI-kaarten (winkeldag), anders lopen Live en de kaarten uit elkaar
      fetch(`/api/funnel-metrics?from=${d}&to=${d}`).then((r) => r.json()).then((r) => setFmToday(r && r.success !== false ? r : null)).catch(() => {});
      fetch(`/api/checkout-visits?from=${d}&to=${d}`).then((r) => r.json()).then((r) => setCvToday(r && r.success ? r.rows || [] : null)).catch(() => {});
    };
    load();
    const iv = setInterval(load, 60000);
    return () => clearInterval(iv);
  }, []);

  // Live klok in de tijdzone van de winkel
  useEffect(() => {
    const tick = () => setStoreTime(new Date().toLocaleTimeString("en-GB", { timeZone: STORE_TZ, hour: "2-digit", minute: "2-digit" }));
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, []);

  const currency = (data && data.currency) || "USD";
  const money = (v) => new Intl.NumberFormat("en-US", { style: "currency", currency, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v || 0);
  const moneyShort = (v) => new Intl.NumberFormat("en-US", { style: "currency", currency, maximumFractionDigits: Math.abs(v) >= 1000 ? 0 : 2 }).format(v || 0);

  if (loading && !data)
    return <div style={{ background: C.bg, minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", color: C.ink3, fontFamily: "Inter, system-ui, sans-serif" }}>Loading…</div>;
  if (error && !data)
    return (
      <div style={{ background: C.bg, minHeight: "100vh", padding: "28px", fontFamily: "Inter, system-ui, sans-serif" }}>
        <div style={{ ...card, padding: "24px", color: C.red }}>Error: {error}</div>
      </div>
    );
  if (!data) return null;

  const prev = data.previous || {};
  const chart = data.revenueChart || { points: [], compare: [] };
  const hourly = chart.granularity === "hour";
  const isToday = !!data.sameTimeCompare;
  // Vandaag: de lijn stopt bij het huidige uur (wat erna komt is nog niet gebeurd)
  const nowHour = parseInt(new Date().toLocaleString("en-GB", { timeZone: STORE_TZ, hour: "2-digit", hourCycle: "h23" }), 10);
  const cutAt = hourly && isToday ? nowHour + 1 : Infinity;
  const pts = chart.points || [];
  const cmp = chart.compare || [];
  const series = (fn, list) => list.map((p, i) => (i < (list === pts ? cutAt : Infinity) ? fn(p) : null));
  const hasDaily = !hourly; // profit / ad spend per bucket bestaat alleen per dag

  // Funnel-totalen (unieke bezoekers op de eerste pagina, pageviews, checkout-kliks) + dagreeks voor conversie
  const fmTotals = (r) => {
    const t = { u: 0, pv: 0, cc: 0, days: {} };
    for (const f of r?.funnels || []) {
      if (/\.vercel\.app$/i.test(f.host || "")) continue;
      t.u += f.totalUniques || 0;
      t.cc += f.checkoutClicks || 0;
      t.pv += (f.steps || []).reduce((s, x) => s + (x.pv || 0), 0);
      for (const d of f.series || []) { const o = (t.days[d.d] = t.days[d.d] || { u: 0 }); o.u += d.u || 0; }
    }
    return t;
  };
  const fT = fm ? fmTotals(fm) : null, fP = fmPrev ? fmTotals(fmPrev) : null, fNow = fmToday ? fmTotals(fmToday) : null;
  const conv = fT && fT.u > 0 ? (data.totalOrders / fT.u) * 100 : null;
  const convPrev = fP && fP.u > 0 ? ((prev.totalOrders || 0) / fP.u) * 100 : null;
  const convSeries = fm && hasDaily ? pts.map((p) => { const u = fT.days[p.label]?.u || 0; return u > 0 ? (p.orders / u) * 100 : 0; }) : null;

  // Checkouts gestart = unieke bezoekers van de checkout-pagina (per dag opgeteld); add to cart = kliks naar de checkout
  const cvSum = (rows) => (rows || []).reduce((s, r) => s + (r.visitors || 0), 0);
  const cvByDay = {};
  (cv || []).forEach((r) => { cvByDay[r.day] = (cvByDay[r.day] || 0) + (r.visitors || 0); });
  const cvByDayPrev = {};
  (cvPrev || []).forEach((r) => { cvByDayPrev[r.day] = (cvByDayPrev[r.day] || 0) + (r.visitors || 0); });
  const checkouts = cv ? cvSum(cv) : null, checkoutsPrev = cvPrev ? cvSum(cvPrev) : null;
  const pct = (a, b) => (b ? ((a - b) / Math.abs(b)) * 100 : a > 0 ? 100 : 0);
  const rangeLabel = RANGES.find((r) => r.value === dateRange)?.label || "";
  const periodText = dates ? (dates.from === dates.to ? fmtDay(dates.from) : `${fmtDay(dates.from)} – ${fmtDay(dates.to)}`) : "";

  const KPIS = [
    { label: "Revenue", value: money(data.revenue), prev: money(prev.revenue), change: data.revenueChange, cur: series((p) => p.revenue, pts), cmp: cmp.map((p) => p.revenue), sub: data.shippingProfit > 0 ? `incl. ${money(data.shippingProfit)} shipping` : null },
    { label: "Net profit", value: money(data.netProfit), prev: money(prev.netProfit), change: data.profitChange, accent: data.netProfit >= 0 ? C.green : C.red, cur: hasDaily ? pts.map((p) => p.profit) : null, cmp: hasDaily ? cmp.map((p) => p.profit) : null, sub: `${(data.profitPercent || 0).toFixed(1)}% margin · after ${money(data.cogsAndFees)} COGS & fees` },
    { label: "Orders", value: String(data.totalOrders || 0), prev: String(prev.totalOrders || 0), change: data.ordersChange, cur: series((p) => p.orders, pts), cmp: cmp.map((p) => p.orders) },
    { label: "AOV", value: money(data.avgOrderValue), prev: money(prev.avgOrderValue), change: data.aovChange, cur: series((p) => (p.orders ? p.revenue / p.orders : 0), pts), cmp: cmp.map((p) => (p.orders ? p.revenue / p.orders : 0)) },
    { label: "Ad spend (Meta)", value: money(data.adSpend), prev: money(prev.adSpend), change: pct(data.adSpend, prev.adSpend), neutral: true, cur: hasDaily ? pts.map((p) => p.adSpend || 0) : null, cmp: hasDaily ? cmp.map((p) => p.adSpend || 0) : null, sub: `${(data.adSpendPercent || 0).toFixed(1)}% of revenue` },
    { label: "ROAS", value: data.adSpend > 0 ? (data.roas || 0).toFixed(2) : "—", prev: prev.roas ? prev.roas.toFixed(2) : "—", change: prev.roas && data.adSpend > 0 ? pct(data.roas, prev.roas) : null, cur: hasDaily ? pts.map((p) => (p.adSpend ? p.revenue / p.adSpend : 0)) : null, cmp: hasDaily ? cmp.map((p) => (p.adSpend ? p.revenue / p.adSpend : 0)) : null },
    { label: "CAC", value: data.totalOrders > 0 && data.adSpend > 0 ? money(data.cac) : "—", prev: prev.totalOrders > 0 && prev.adSpend > 0 ? money(prev.cac) : "—", change: data.totalOrders > 0 && data.adSpend > 0 && prev.cac ? data.cacChange : null, lowerIsBetter: true, sub: data.adSpend > 0 ? "ad spend ÷ orders" : "no Meta ad spend linked", cur: hasDaily ? pts.map((p) => (p.orders ? (p.adSpend || 0) / p.orders : 0)) : null, cmp: hasDaily ? cmp.map((p) => (p.orders ? (p.adSpend || 0) / p.orders : 0)) : null },
    { label: "Conv. rate", value: conv == null ? "—" : `${conv.toFixed(2)}%`, prev: convPrev == null ? "—" : `${convPrev.toFixed(2)}%`, change: conv != null && convPrev ? pct(conv, convPrev) : null, cur: convSeries, cmp: null, sub: fT ? `${fT.u.toLocaleString()} funnel visitors` : "loading visitors…" },
    { label: "Checkouts started", value: checkouts == null ? "–" : checkouts.toLocaleString(), prev: checkoutsPrev == null ? "–" : checkoutsPrev.toLocaleString(), change: checkouts != null && checkoutsPrev ? pct(checkouts, checkoutsPrev) : null, cur: cv && hasDaily ? pts.map((p) => cvByDay[p.label] || 0) : null, cmp: cvPrev && hasDaily ? cmp.map((p) => cvByDayPrev[p.label] || 0) : null, sub: fT ? `${fT.cc.toLocaleString()} add-to-cart clicks · ${checkouts && data.totalOrders ? ((data.totalOrders / checkouts) * 100).toFixed(1) + "% bought" : "—"}` : "add-to-cart clicks loading…" },
    { label: "COGS", value: money(data.cogs), prev: money(prev.cogs), change: prev.cogs ? pct(data.cogs, prev.cogs) : null, neutral: true, cur: hasDaily ? pts.map((p) => p.cogs || 0) : null, cmp: null,
      sub: (data.missingCogs || []).length ? `⚠ ${data.missingCogs.reduce((s, m) => s + m.units, 0)} item(s) without cost price` : `${data.revenue > 0 ? ((data.cogs / data.revenue) * 100).toFixed(1) : "0.0"}% of revenue` },
    { label: "Payment fees", value: money(data.fees), prev: money(prev.fees), change: prev.fees ? pct(data.fees, prev.fees) : null, neutral: true, cur: hasDaily ? pts.map((p) => p.fees || 0) : null, cmp: null, sub: `${(data.feesPercent || 0).toFixed(1)}% of revenue` },
    { label: "Gross profit", value: money((data.revenue || 0) - (data.cogs || 0) - (data.fees || 0)), prev: money((prev.revenue || 0) - (prev.cogs || 0) - (prev.fees || 0)), change: prev.revenue ? pct((data.revenue || 0) - (data.cogs || 0) - (data.fees || 0), (prev.revenue || 0) - (prev.cogs || 0) - (prev.fees || 0)) : null, cur: hasDaily ? pts.map((p) => (p.revenue || 0) - (p.cogs || 0) - (p.fees || 0)) : null, cmp: null, sub: "revenue − COGS − fees (before ads)" },
  ];

  // Needs attention
  const metaErrors = Object.entries(data.metaAccounts || {}).filter(([, a]) => a && a.error).map(([id, a]) => ({ id, message: a.message || "unknown error" }));
  const metaAccs = Object.values(data.metaAccounts || {});
  const noSpend = data.totalOrders > 0 && !(data.adSpend > 0) && !metaErrors.length;
  const attention = [
    ...metaErrors.map((e) => ({ tone: "red", title: "Meta ad account error", text: /^\d+$/.test(e.id) ? `act_${e.id}: ${e.message}` : e.message })),
    ...(noSpend ? [{ tone: "amber", title: "No Meta ad spend found", text: `None of the ${metaAccs.length} ad accounts the dashboard can see has spend in this period. Add the ad account you advertise from to the "jjbdashboard" system user in Business Manager — it is picked up automatically.` }] : []),
    ...((data.missingCogs || []).length ? [{ tone: "amber", title: `${data.missingCogs.length} product${data.missingCogs.length > 1 ? "s" : ""} sold without cost price`, text: `${data.missingCogs.slice(0, 3).map((m) => `${m.name} (${m.units}×)`).join(", ")}${data.missingCogs.length > 3 ? "…" : ""} — COGS counted as ${money(0)}`, href: "/product-economics" }] : []),
    ...(data.isAdmin && (data.unmatchedCampaigns || []).length
      ? [{ tone: "amber", title: `${data.unmatchedCampaigns.length} campaign${data.unmatchedCampaigns.length > 1 ? "s" : ""} not linked to a product`, text: `${money(data.unmatchedCampaigns.reduce((s, c) => s + c.spend, 0))} spend without a product`, href: "/product-economics" }]
      : []),
  ];

  const todayStr = storeDay();
  const purchasesToday = orders.filter((o) => storeDay(new Date(o.createdAt)) === todayStr).length;

  const metricMeta = {
    revenue: { title: "Total sales", value: money(data.revenue), prev: money(prev.revenue), cur: series((p) => p.revenue, pts), cmp: cmp.map((p) => p.revenue), fmt: moneyShort },
    orders: { title: "Orders", value: String(data.totalOrders || 0), prev: String(prev.totalOrders || 0), cur: series((p) => p.orders, pts), cmp: cmp.map((p) => p.orders), fmt: (v) => String(Math.round(v)) },
    profit: { title: "Net profit", value: money(data.netProfit), prev: money(prev.netProfit), cur: pts.map((p) => p.profit), cmp: cmp.map((p) => p.profit), fmt: moneyShort },
  };
  const tabs = hasDaily ? ["revenue", "orders", "profit"] : ["revenue", "orders"];
  const m = metricMeta[tabs.includes(metric) ? metric : "revenue"];
  const xLabels = pts.map((p) => (hourly ? p.label : fmtDay(p.label)));

  const QUICK = [
    { href: "/product-launching", title: "Product Pipeline", sub: "Launch a new product", icon: "rocket" },
    { href: "/product-economics", title: "Product Economics", sub: "Costs, prices & margins", icon: "box" },
    { href: "/subscriptions", title: "Membership", sub: "Rebills & retention", icon: "heart" },
    { href: "/attribution", title: "Ad Attribution", sub: "Which ads bring the sales", icon: "target" },
    { href: "/funnel-metrics", title: "Funnel Metrics", sub: "Visitors per funnel step", icon: "funnel" },
    { href: "/ab-test", title: "A/B Tests", sub: "Running experiments", icon: "flask" },
  ];

  const pill = { display: "inline-flex", alignItems: "center", gap: "6px", background: C.card, border: `1px solid ${C.line}`, borderRadius: "10px", padding: "6px 10px", fontSize: "13px", color: C.ink3 };

  return (
    <div style={{ background: C.bg, minHeight: "100vh", padding: isMobile ? "14px 12px 40px" : "18px 24px 48px", fontFamily: "Inter, system-ui, -apple-system, sans-serif", color: C.ink, boxSizing: "border-box" }}>
      <SaleNotifier />
      <style>{`@keyframes jjSpin{to{transform:rotate(360deg)}}@keyframes jjPulse{0%,100%{opacity:1}50%{opacity:.35}}.jj-q:hover{border-color:#cdd3de!important;background:#fbfbfd!important}.jj-tab{border:0;background:transparent;padding:6px 12px;border-radius:8px;font:inherit;font-size:13px;color:${C.ink3};cursor:pointer}.jj-tab.on{background:#fff;color:${C.ink};box-shadow:0 1px 2px rgba(15,23,42,.08);font-weight:600}`}</style>

      {/* ===== Filterbalk ===== */}
      <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap", marginBottom: "16px" }}>
        <label style={{ ...pill, position: "relative", cursor: "pointer" }}>
          Range
          <b style={{ color: C.ink, fontWeight: 600 }}>{rangeLabel}</b>
          <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M2 3.5l3 3 3-3" /></svg>
          <select value={dateRange} onChange={(e) => setDateRange(e.target.value)} style={{ position: "absolute", inset: 0, opacity: 0, cursor: "pointer" }} aria-label="Range">
            {RANGES.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
          </select>
        </label>
        <span style={pill}>Compare <b style={{ color: C.ink, fontWeight: 600 }}>{isToday ? "Yesterday, same time" : "Previous period"}</b></span>
        {dateRange === "custom" && (
          <span style={{ ...pill, padding: "4px 10px" }}>
            <input type="date" value={customFrom} onChange={(e) => setCustomFrom(e.target.value)} style={{ border: 0, outline: 0, font: "inherit", fontSize: "13px", color: C.ink, background: "transparent" }} />
            <span>→</span>
            <input type="date" value={customTo} onChange={(e) => setCustomTo(e.target.value)} style={{ border: 0, outline: 0, font: "inherit", fontSize: "13px", color: C.ink, background: "transparent" }} />
          </span>
        )}
        <span style={{ fontSize: "12.5px", color: C.ink3, marginLeft: "4px" }}>{periodText}</span>
        <span style={{ marginLeft: "auto", fontSize: "12.5px", color: C.ink3 }}>Store time {storeTime} · Miami</span>
        <button
          onClick={() => { setSpin(true); fetchData(true); setTimeout(() => setSpin(false), 700); }}
          title="Refresh (updates automatically)"
          style={{ width: "34px", height: "34px", border: `1px solid ${C.line}`, background: C.card, borderRadius: "10px", cursor: "pointer", display: "inline-flex", alignItems: "center", justifyContent: "center", color: C.ink2 }}
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" style={{ animation: spin ? "jjSpin .7s linear" : "none" }}><path d="M21 12a9 9 0 1 1-3-6.7L21 8" /><path d="M21 3v5h-5" /></svg>
        </button>
      </div>

      <div style={{ display: "flex", flexDirection: isMobile ? "column" : "row", gap: "16px", alignItems: "flex-start" }}>
        {/* ===== Hoofdkolom ===== */}
        <div style={{ flex: 1, minWidth: 0, width: "100%" }}>
          {/* Grote grafiek */}
          <div style={{ ...card, padding: isMobile ? "14px 12px 8px" : "18px 20px 10px", marginBottom: "14px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
              <span style={{ fontSize: "15px", fontWeight: 700 }}>{m.title}</span>
              <span style={{ fontSize: "13px", color: C.ink3 }}>{rangeLabel}</span>
              <span style={{ fontSize: "13px", color: C.ink3 }}>vs {isToday ? "yesterday" : "previous period"}</span>
              <div style={{ marginLeft: "auto", display: "flex", gap: "2px", background: "#f1f3f6", borderRadius: "10px", padding: "3px" }}>
                {tabs.map((t) => (
                  <button key={t} className={`jj-tab ${t === (tabs.includes(metric) ? metric : "revenue") ? "on" : ""}`} onClick={() => setMetric(t)}>
                    {metricMeta[t].title}
                  </button>
                ))}
              </div>
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", margin: "10px 0 6px" }}>
              <div>
                <div style={{ fontSize: isMobile ? "26px" : "30px", fontWeight: 700, letterSpacing: "-0.6px" }}>{m.value}</div>
                <div style={{ fontSize: "12px", color: C.ink3, display: "flex", alignItems: "center", gap: "6px" }}><Dot c={C.accent} /> This period · {periodText}</div>
              </div>
              <div style={{ textAlign: "right" }}>
                <div style={{ fontSize: isMobile ? "18px" : "22px", fontWeight: 600, color: C.ink3 }}>{m.prev}</div>
                <div style={{ fontSize: "12px", color: C.ink3, display: "flex", alignItems: "center", gap: "6px", justifyContent: "flex-end" }}>Previous <Dot c={C.prev} /></div>
              </div>
            </div>
            <LineChart cur={m.cur} cmp={m.cmp} labels={xLabels} fmt={m.fmt} height={isMobile ? 170 : 230} />
          </div>

          {/* KPI-kaarten */}
          <div style={{ display: "grid", gridTemplateColumns: isMobile ? "repeat(2, minmax(0,1fr))" : "repeat(3, minmax(0,1fr))", gap: isMobile ? "10px" : "14px", marginBottom: "14px" }}>
            {KPIS.map((k) => <Kpi key={k.label} k={k} isMobile={isMobile} labels={xLabels} />)}
          </div>

          {/* Snelkoppelingen */}
          <div style={{ display: "grid", gridTemplateColumns: isMobile ? "repeat(2, minmax(0,1fr))" : "repeat(3, minmax(0,1fr))", gap: isMobile ? "10px" : "14px", marginBottom: "14px" }}>
            {QUICK.map((q) => (
              <a key={q.href} href={q.href} className="jj-q" style={{ ...card, display: "flex", alignItems: "center", gap: isMobile ? "10px" : "12px", padding: isMobile ? "12px" : "14px 16px", textDecoration: "none", color: C.ink, minWidth: 0 }}>
                <span style={{ width: "34px", height: "34px", borderRadius: "9px", background: "#f1f3f6", display: "inline-flex", alignItems: "center", justifyContent: "center", color: C.ink2, flexShrink: 0 }}><Icon name={q.icon} /></span>
                <span style={{ minWidth: 0 }}>
                  <span style={{ display: "block", fontSize: "13.5px", fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{q.title}</span>
                  <span style={{ display: "block", fontSize: "12px", color: C.ink3, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{q.sub}</span>
                </span>
              </a>
            ))}
          </div>

          {/* Top producten */}
          <div style={{ ...card, padding: isMobile ? "14px 12px" : "16px 20px" }}>
            <div style={{ display: "flex", alignItems: "center", marginBottom: "6px" }}>
              <span style={{ fontSize: "15px", fontWeight: 700 }}>Top products</span>
              <span style={{ fontSize: "12.5px", color: C.ink3, marginLeft: "8px" }}>ranked by profit</span>
              <a href="/product-economics" style={{ marginLeft: "auto", fontSize: "13px", color: C.ink2, textDecoration: "none" }}>View all</a>
            </div>
            {(data.products || []).length === 0 && <div style={{ padding: "22px 0", textAlign: "center", color: C.ink3, fontSize: "13px" }}>No sales in this period.</div>}
            {(() => {
              const maxRev = Math.max(1, ...(data.products || []).map((p) => p.revenue || 0));
              return (data.products || []).map((p, i) => (
                <div key={p.name + i} style={{ display: "grid", gridTemplateColumns: isMobile ? "minmax(0,1fr) auto" : "minmax(0,1fr) 120px 70px 110px 110px", alignItems: "center", gap: isMobile ? "8px" : "16px", padding: "11px 0", borderTop: `1px solid ${C.line2}` }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "12px", minWidth: 0 }}>
                    {p.image ? <img src={p.image} alt="" style={{ width: "34px", height: "34px", borderRadius: "9px", objectFit: "cover", border: `1px solid ${C.line}`, flexShrink: 0 }} />
                      : <span style={{ width: "34px", height: "34px", borderRadius: "9px", background: "#f1f3f6", display: "inline-flex", alignItems: "center", justifyContent: "center", color: C.ink3, fontWeight: 600, flexShrink: 0 }}>{(p.name || "?").charAt(0)}</span>}
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: "13.5px", fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{p.name}</div>
                      <div style={{ fontSize: "12px", color: C.ink3, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                        {p.orders || 0} order{p.orders === 1 ? "" : "s"}
                        {p.roas != null ? ` · ROAS ${p.roas.toFixed(2)}` : ""}
                        {p.adSpend > 0 ? ` · ${money(p.adSpend)} ads` : ""}
                        {p.cvr != null ? ` · CVR ${p.cvr.toFixed(1)}%` : ""}
                      </div>
                    </div>
                  </div>
                  {!isMobile && <div style={{ height: "6px", background: "#eef0f4", borderRadius: "999px", overflow: "hidden" }}><div style={{ width: `${Math.max(2, ((p.revenue || 0) / maxRev) * 100)}%`, height: "100%", background: C.accent, borderRadius: "999px" }} /></div>}
                  {!isMobile && <div style={{ textAlign: "right", fontSize: "13px", fontWeight: 600, color: p.profitPercent == null ? C.ink3 : p.profitPercent >= 0 ? C.green : C.red }}>{p.profitPercent != null ? `${p.profitPercent.toFixed(1)}%` : "—"}</div>}
                  <div style={{ textAlign: "right", fontSize: "13.5px", fontWeight: 700, color: p.profit >= 0 ? C.green : C.red, fontVariantNumeric: "tabular-nums" }}>
                    {money(p.profit)}
                    {isMobile && <div style={{ fontSize: "11.5px", fontWeight: 500, color: C.ink3 }}>{money(p.revenue)} rev.</div>}
                  </div>
                  {!isMobile && <div style={{ textAlign: "right", fontSize: "13px", color: C.ink2, fontVariantNumeric: "tabular-nums" }}>{money(p.revenue)}</div>}
                </div>
              ));
            })()}
            {(data.products || []).length > 0 && !isMobile && (
              <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) 120px 70px 110px 110px", gap: "16px", paddingTop: "8px", borderTop: `1px solid ${C.line2}`, fontSize: "11px", color: C.ink3, textTransform: "uppercase", letterSpacing: ".5px" }}>
                <span>Product profit = revenue − COGS − fees − matched ad spend</span><span>Revenue share</span><span style={{ textAlign: "right" }}>Margin</span><span style={{ textAlign: "right" }}>Profit</span><span style={{ textAlign: "right" }}>Revenue</span>
              </div>
            )}
          </div>
        </div>

        {/* ===== Rechterkolom ===== */}
        <div style={{ width: isMobile ? "100%" : "320px", flexShrink: 0, display: "flex", flexDirection: "column", gap: "14px" }}>
          {/* Needs attention */}
          <div style={{ ...card, padding: "16px 18px" }}>
            <div style={{ fontSize: "14px", fontWeight: 700, paddingBottom: "10px", borderBottom: `1px solid ${C.line2}`, marginBottom: "10px" }}>Needs attention</div>
            {attention.length === 0 ? (
              <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                <span style={{ width: "30px", height: "30px", borderRadius: "999px", background: "#dcfce7", color: C.green, display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
                </span>
                <span><b style={{ display: "block", fontSize: "13.5px" }}>All synced</b><span style={{ fontSize: "12.5px", color: C.ink3 }}>Nothing needs attention.</span></span>
              </div>
            ) : (
              attention.map((a, i) => (
                <a key={i} href={a.href || undefined} style={{ display: "flex", gap: "10px", padding: "8px 0", textDecoration: "none", color: C.ink, borderTop: i ? `1px solid ${C.line2}` : "none" }}>
                  <span style={{ width: "8px", height: "8px", borderRadius: "999px", background: a.tone === "red" ? C.red : "#f59e0b", marginTop: "6px", flexShrink: 0 }} />
                  <span><b style={{ display: "block", fontSize: "13px" }}>{a.title}</b><span style={{ fontSize: "12px", color: C.ink3, wordBreak: "break-word" }}>{a.text}</span></span>
                </a>
              ))
            )}
          </div>

          {/* Live */}
          <div style={{ ...card, padding: "16px 18px", background: "linear-gradient(180deg,#f7f8ff,#ffffff 60%)" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <b style={{ fontSize: "14px" }}>Live</b>
              <span style={{ width: "8px", height: "8px", borderRadius: "999px", background: "#22c55e", animation: "jjPulse 1.6s ease-in-out infinite" }} />
              <span style={{ marginLeft: "auto", fontSize: "12.5px", color: C.ink3 }}>today</span>
            </div>
            <div style={{ display: "flex", alignItems: "baseline", gap: "8px", margin: "8px 0 12px" }}>
              <span style={{ fontSize: "34px", fontWeight: 700, letterSpacing: "-0.8px" }}>{fNow ? fNow.u.toLocaleString() : "–"}</span>
              <span style={{ fontSize: "13px", color: C.ink3 }}>funnel visitors today</span>
            </div>
            {[
              ["Page views", fNow ? fNow.pv : null, "#c7d2fe"],
              ["Add to cart", fNow ? fNow.cc : null, "#a5b4fc"],
              ["Checkouts started", cvToday ? cvSum(cvToday) : null, "#818cf8"],
              ["Purchases", purchasesToday, C.accent],
            ].map(([l, v, c]) => (
              <div key={l} style={{ display: "flex", alignItems: "center", gap: "8px", padding: "5px 0", fontSize: "13px" }}>
                <Dot c={c} /> <span style={{ color: C.ink2 }}>{l}</span>
                <span style={{ marginLeft: "auto", fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>{v == null ? "–" : v.toLocaleString()}</span>
              </div>
            ))}
            <div style={{ borderTop: `1px solid ${C.line2}`, margin: "10px 0 6px" }} />
            <div style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "11px", fontWeight: 700, letterSpacing: ".6px", color: C.ink3, textTransform: "uppercase", marginBottom: "4px" }}>
              <Dot c="#22c55e" /> Live orders
            </div>
            {orders.length === 0 && <div style={{ fontSize: "12.5px", color: C.ink3, padding: "6px 0" }}>No orders yet.</div>}
            {orders.slice(0, 4).map((o) => {
              const it = o.items?.[0];
              return (
                <div key={o.id} style={{ display: "flex", alignItems: "center", gap: "8px", padding: "6px 0", fontSize: "13px" }}>
                  <span title={o.country || ""}>{flagOf(o.country)}</span>
                  <span style={{ color: C.ink2, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", minWidth: 0 }}>{it ? `${it.quantity > 1 ? it.quantity + "x " : ""}${it.title}` : o.name}</span>
                  <span style={{ marginLeft: "auto", fontWeight: 600, color: C.green, fontVariantNumeric: "tabular-nums" }}>{money(o.total)}</span>
                </div>
              );
            })}
          </div>

          {/* Recent activity */}
          <div style={{ ...card, padding: "16px 8px 8px 18px" }}>
            <div style={{ fontSize: "14px", fontWeight: 700, marginBottom: "6px" }}>Recent activity</div>
            <div style={{ maxHeight: isMobile ? "none" : "560px", overflowY: "auto", paddingRight: "10px" }}>
              {orders.length === 0 && <div style={{ fontSize: "12.5px", color: C.ink3, padding: "10px 0" }}>No purchases yet.</div>}
              {orders.map((o) => {
                const it = o.items?.[0];
                const who = o.customerFull || o.customer || "Someone";
                return (
                  <div key={o.id} style={{ display: "flex", gap: "10px", padding: "10px 0", borderTop: `1px solid ${C.line2}`, alignItems: "flex-start" }}>
                    <span style={{ width: "30px", height: "30px", borderRadius: "999px", border: `1px solid ${C.line}`, background: o.membership ? "#ecfdf5" : "#fff", color: o.membership ? C.green : C.ink3, display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                      {o.membership
                        ? <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2l2.9 6.6 7.1.6-5.4 4.7 1.7 7-6.3-3.9-6.3 3.9 1.7-7L2 9.2l7.1-.6z" /></svg>
                        : <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 4h2l2.4 11.2a2 2 0 0 0 2 1.6h7.7a2 2 0 0 0 2-1.5L21 8H6" /><circle cx="10" cy="20.5" r="1" /><circle cx="17" cy="20.5" r="1" /></svg>}
                    </span>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontSize: "13px", fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{o.membership ? "New member" : "New order"} · {who}</div>
                      <div style={{ fontSize: "12px", color: C.ink3, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                        {flagOf(o.country)} {it ? `${it.quantity > 1 ? it.quantity + "× " : ""}${it.title}` : o.name}
                      </div>
                      {o.tracked
                        ? <div title={[o.campaign, o.ad, o.adId && `ad ${o.adId}`].filter(Boolean).join(" · ")} style={{ fontSize: "11px", color: "#4338ca", background: C.accentSoft, borderRadius: "6px", padding: "1px 6px", marginTop: "3px", display: "inline-block", maxWidth: "100%", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", boxSizing: "border-box" }}>{adLabel(o.ad, it?.title) || o.campaign || `ad ${o.adId}`}</div>
                        : null}
                      <div style={{ fontSize: "11.5px", color: C.ink3, marginTop: "2px" }}>{timeAgo(o.createdAt)}</div>
                    </div>
                    <span style={{ fontSize: "13px", fontWeight: 600, fontVariantNumeric: "tabular-nums", flexShrink: 0 }}>{money(o.total)}</span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ================= onderdelen ================= */

function Dot({ c }) {
  return <span style={{ width: "8px", height: "8px", borderRadius: "3px", background: c, display: "inline-block", flexShrink: 0 }} />;
}

function Kpi({ k, isMobile, labels }) {
  const ch = k.change;
  const good = ch == null ? null : k.lowerIsBetter ? ch <= 0 : ch >= 0;
  return (
    <div style={{ ...card, padding: isMobile ? "12px 12px 8px" : "14px 16px 10px", minWidth: 0 }}>
      <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
        <span style={{ fontSize: "13px", fontWeight: 600 }}>{k.label}</span>
        {ch != null && isFinite(ch) && Math.abs(ch) >= 0.1 && (
          <span style={{ fontSize: "11px", fontWeight: 600, padding: "1px 6px", borderRadius: "6px", color: k.neutral ? C.ink2 : good ? C.green : C.red, background: k.neutral ? "#f1f3f6" : good ? "#f0fdf4" : "#fef2f2" }}>
            {ch >= 0 ? "+" : "−"}{Math.abs(ch).toFixed(1)}%
          </span>
        )}
        {k.delta != null && Math.abs(k.delta) >= 0.1 && (
          <span style={{ fontSize: "11px", fontWeight: 600, padding: "1px 6px", borderRadius: "6px", color: k.delta >= 0 ? C.green : C.red, background: k.delta >= 0 ? "#f0fdf4" : "#fef2f2" }}>
            {k.delta >= 0 ? "+" : "−"}{Math.abs(k.delta).toFixed(1)} pt
          </span>
        )}
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", gap: "8px", marginTop: "6px" }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: isMobile ? "18px" : "21px", fontWeight: 700, letterSpacing: "-0.4px", color: k.accent || C.ink, whiteSpace: "nowrap" }}>{k.value}</div>
          <div style={{ fontSize: "11.5px", color: C.ink3, display: "flex", alignItems: "center", gap: "5px" }}><Dot c={C.accent} /> This period</div>
        </div>
        <div style={{ textAlign: "right", minWidth: 0 }}>
          <div style={{ fontSize: "13px", color: C.ink3, fontWeight: 600, whiteSpace: "nowrap" }}>{k.prev}</div>
          <div style={{ fontSize: "11.5px", color: C.ink3, display: "flex", alignItems: "center", gap: "5px", justifyContent: "flex-end" }}>Previous <Dot c={C.prev} /></div>
        </div>
      </div>
      <Sparkline cur={k.cur} cmp={k.cmp} labels={labels} />
      {k.sub && <div style={{ fontSize: "11.5px", color: C.ink3, marginTop: "2px", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{k.sub}</div>}
    </div>
  );
}

// Pad door de punten (null = niet tekenen, bv. uren die nog moeten komen)
function pathFor(vals, x, y) {
  let d = "", pen = false;
  vals.forEach((v, i) => {
    if (v == null || !isFinite(v)) { pen = false; return; }
    d += `${pen ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)} `;
    pen = true;
  });
  return d;
}

function Sparkline({ cur, cmp, labels }) {
  const W = 300, H = 46, P = 4;
  const n = Math.max(cur?.length || 0, cmp?.length || 0, 2);
  const vals = [...(cur || []), ...(cmp || [])].filter((v) => v != null && isFinite(v));
  const max = Math.max(...vals, 0), min = Math.min(...vals, 0);
  const span = max - min || 1;
  const x = (i) => P + (i * (W - 2 * P)) / (n - 1);
  const y = (v) => H - P - ((v - min) / span) * (H - 2 * P);
  const lastCur = cur ? cur.reduce((acc, v, i) => (v != null ? i : acc), -1) : -1;
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" style={{ width: "100%", height: "46px", display: "block", marginTop: "6px", overflow: "visible" }}>
        {!cur && !cmp && <line x1={P} x2={W - P} y1={H - P} y2={H - P} stroke={C.line} strokeWidth="2" strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />}
        {cmp && <path d={pathFor(cmp, x, y)} fill="none" stroke={C.prev} strokeWidth="1.5" strokeDasharray="4 3" vectorEffect="non-scaling-stroke" />}
        {cur && <path d={pathFor(cur, x, y)} fill="none" stroke={C.accent} strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />}
        {cur && lastCur >= 0 && <circle cx={x(lastCur)} cy={y(cur[lastCur])} r="3" fill={C.accent} vectorEffect="non-scaling-stroke" />}
      </svg>
      {labels?.length > 1 && (
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: "10.5px", color: C.ink3, marginTop: "4px" }}>
          <span>{labels[0]}</span><span>{labels[labels.length - 1]}</span>
        </div>
      )}
    </div>
  );
}

function LineChart({ cur, cmp, labels, fmt, height = 230 }) {
  const [hover, setHover] = useState(null);
  // Breedte meten zodat de SVG niet uitgerekt wordt (anders worden de aslabels vervormd op smalle schermen)
  const boxRef = useRef(null);
  const [W, setW] = useState(1000);
  useEffect(() => {
    const el = boxRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(280, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const H = height, PAD = { t: 10, r: 10, b: 26, l: 52 };
  const n = Math.max(cur?.length || 0, cmp?.length || 0);
  if (!n) return <div ref={boxRef} style={{ height: `${height}px`, display: "flex", alignItems: "center", justifyContent: "center", color: C.ink3, fontSize: "13px" }}>No data for this period</div>;
  const vals = [...(cur || []), ...(cmp || [])].filter((v) => v != null && isFinite(v));
  // As loopt ook onder €0 door als er negatieve waarden zijn (bv. refunds), met labels
  const lo = Math.min(0, ...vals), hi = Math.max(0, ...vals);
  const t0 = niceTicks(Math.max(hi - lo, 1));
  const tStep = t0.length > 1 ? t0[1] - t0[0] : 1;
  const ticks = [];
  for (let v = Math.floor(lo / tStep) * tStep; v <= Math.max(tStep, Math.ceil(hi / tStep) * tStep) + tStep * 0.001; v += tStep) ticks.push(Math.round(v * 100) / 100);
  const minV = ticks[0], maxV = ticks[ticks.length - 1];
  const iw = W - PAD.l - PAD.r, ih = H - PAD.t - PAD.b;
  const x = (i) => PAD.l + (n > 1 ? (i * iw) / (n - 1) : iw / 2);
  const y = (v) => PAD.t + ih - ((v - minV) / (maxV - minV || 1)) * ih;
  const step = Math.max(1, Math.ceil(n / Math.max(3, Math.floor(W / 140))));
  const lastCur = cur ? cur.reduce((acc, v, i) => (v != null ? i : acc), -1) : -1;
  const curArea = cur && lastCur > 0 ? pathFor(cur, x, y) + `L${x(lastCur)},${y(minV)} L${x(cur.findIndex((v) => v != null))},${y(minV)} Z` : "";
  const onMove = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    const rel = ((e.clientX - r.left) / r.width) * W;
    const i = Math.round(((rel - PAD.l) / iw) * (n - 1));
    setHover(Math.max(0, Math.min(n - 1, i)));
  };
  return (
    <div ref={boxRef} style={{ position: "relative" }}>
      <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", height: `${H}px`, display: "block" }} onMouseMove={onMove} onMouseLeave={() => setHover(null)}>
        <defs>
          <linearGradient id="jjArea" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={C.accent} stopOpacity="0.14" /><stop offset="100%" stopColor={C.accent} stopOpacity="0" /></linearGradient>
        </defs>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.l} x2={W - PAD.r} y1={y(t)} y2={y(t)} stroke={C.line2} strokeWidth="1" vectorEffect="non-scaling-stroke" />
            <text x={PAD.l - 8} y={y(t) + 4} textAnchor="end" fontSize="11" fill={C.ink3} style={{ fontFamily: "inherit" }}>{fmt(t)}</text>
          </g>
        ))}
        {cmp && <path d={pathFor(cmp, x, y)} fill="none" stroke={C.prev} strokeWidth="1.6" strokeDasharray="5 4" vectorEffect="non-scaling-stroke" />}
        {curArea && <path d={curArea} fill="url(#jjArea)" stroke="none" />}
        {cur && <path d={pathFor(cur, x, y)} fill="none" stroke={C.accent} strokeWidth="2.4" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />}
        {cur && lastCur >= 0 && <circle cx={x(lastCur)} cy={y(cur[lastCur])} r="5" fill={C.accent} stroke="#fff" strokeWidth="2" vectorEffect="non-scaling-stroke" />}
        {hover != null && <line x1={x(hover)} x2={x(hover)} y1={PAD.t} y2={PAD.t + ih} stroke="#cbd2dd" strokeWidth="1" vectorEffect="non-scaling-stroke" />}
        {labels.map((l, i) => (i % step === 0 || i === n - 1) && (i === n - 1 ? (n - 1) % step >= step / 2 || (n - 1) % step === 0 : true) ? (
          <text key={i} x={x(i)} y={H - 6} textAnchor={i === 0 ? "start" : i === n - 1 ? "end" : "middle"} fontSize="11" fill={C.ink3} style={{ fontFamily: "inherit" }}>{l}</text>
        ) : null)}
      </svg>
      {hover != null && (
        <div style={{ position: "absolute", top: "4px", left: `calc(${(x(hover) / W) * 100}% + ${x(hover) / W > 0.7 ? "-170px" : "10px"})`, background: "#0f172a", color: "#fff", borderRadius: "8px", padding: "7px 10px", fontSize: "12px", pointerEvents: "none", width: "150px", boxSizing: "border-box" }}>
          <div style={{ color: "#94a3b8", marginBottom: "3px" }}>{labels[hover]}</div>
          <div style={{ display: "flex", justifyContent: "space-between" }}><span>This period</span><b>{cur && cur[hover] != null ? fmt(cur[hover]) : "–"}</b></div>
          {cmp && <div style={{ display: "flex", justifyContent: "space-between", color: "#cbd5e1" }}><span>Previous</span><span>{cmp[hover] != null ? fmt(cmp[hover]) : "–"}</span></div>}
        </div>
      )}
    </div>
  );
}

function Icon({ name }) {
  const p = { width: 17, height: 17, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round" };
  if (name === "rocket") return <svg {...p}><path d="M5 15c-1.5 1.3-2 4-2 6 2 0 4.7-.5 6-2" /><path d="M9 18l-3-3c1-5 5-11 13-12-1 8-7 12-12 13z" /><circle cx="15" cy="9" r="1.6" /></svg>;
  if (name === "box") return <svg {...p}><path d="M21 8l-9-5-9 5 9 5 9-5z" /><path d="M3 8v8l9 5 9-5V8" /><path d="M12 13v8" /></svg>;
  if (name === "heart") return <svg {...p}><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" /></svg>;
  if (name === "target") return <svg {...p}><circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="4" /><circle cx="12" cy="12" r="0.8" fill="currentColor" /></svg>;
  if (name === "funnel") return <svg {...p}><path d="M4 5h16l-6 7v6l-4 2v-8z" /></svg>;
  return <svg {...p}><path d="M9 3h6M10 3v6l-5 9a2 2 0 0 0 1.7 3h10.6a2 2 0 0 0 1.7-3l-5-9V3" /><path d="M7.5 15h9" /></svg>;
}

function timeAgo(iso) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return "just now";
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  if (d < 30) return d === 1 ? "1 day ago" : `${d} days ago`;
  const mo = Math.floor(d / 30);
  return mo === 1 ? "1 month ago" : `${mo} months ago`;
}

/* De ad-naam volgt onze naming convention en is veel te lang voor de zijbalk.
   We tonen de angle — dat is wat je wil zien — en de volledige naam bij hover. */
const AD_NOISE = /^(net new|iteration|h\d+|v\d+|ad|ugc|insta|organic ad|podcast ad|person iteration|\d+)$/i;
const AD_DATE = /^\d{1,2}[-/]\d{1,2}([-/]\d{2,4})?$/;
function adLabel(name, productTitle) {
  if (!name) return "";
  const prod = (productTitle || "").toLowerCase();
  const parts = name.split(/\s*[|\u2013-]\s*/).map((x) => x.trim()).filter(Boolean);
  const keep = parts.filter((x) => {
    const l = x.toLowerCase();
    if (AD_DATE.test(x) || AD_NOISE.test(x)) return false;
    if (prod && (l === prod || prod.indexOf(l) > -1 || l.indexOf(prod) > -1)) return false;
    return true;
  });
  const phrases = keep.filter((x) => /\s/.test(x)); // angles bestaan meestal uit meerdere woorden
  const pick = phrases.length ? phrases.slice(0, 2) : keep.length ? [keep[keep.length - 1]] : parts.slice(0, 1);
  const out = pick.join(" \u00b7 ");
  return out.length > 44 ? out.slice(0, 43) + "\u2026" : out;
}


/* ---------- realtime sale-notificaties (confetti + toast) ---------- */

function fireConfetti() {
  if (typeof document === "undefined") return;
  const canvas = document.createElement("canvas");
  canvas.style.cssText =
    "position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;z-index:9998;";
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
  document.body.appendChild(canvas);
  const ctx = canvas.getContext("2d");

  const colors = ["#3b82f6", "#16a34a", "#f59e0b", "#ec4899", "#8b5cf6", "#ef4444", "#14b8a6"];
  const parts = [];
  for (let i = 0; i < 140; i++) {
    const fromLeft = i % 2 === 0;
    parts.push({
      x: fromLeft ? -10 : canvas.width + 10,
      y: canvas.height * (0.35 + Math.random() * 0.45),
      vx: (fromLeft ? 1 : -1) * (4 + Math.random() * 8),
      vy: -(6 + Math.random() * 8),
      w: 6 + Math.random() * 6,
      h: 3 + Math.random() * 4,
      color: colors[Math.floor(Math.random() * colors.length)],
      rot: Math.random() * Math.PI,
      vr: (Math.random() - 0.5) * 0.3,
    });
  }

  const start = Date.now();
  const tick = () => {
    const t = Date.now() - start;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    for (const p of parts) {
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.25; // zwaartekracht
      p.vx *= 0.99;
      p.rot += p.vr;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      ctx.globalAlpha = Math.max(0, 1 - t / 3000);
      ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      ctx.restore();
    }
    if (t < 3000) requestAnimationFrame(tick);
    else canvas.remove();
  };
  requestAnimationFrame(tick);
}

function SaleNotifier() {
  const [toasts, setToasts] = useState([]);
  const seenRef = useRef(null);

  useEffect(() => {
    const poll = async () => {
      try {
        const res = await fetch("/api/latest-orders").then((r) => r.json());
        if (!res.success || !Array.isArray(res.orders)) return;

        // Eerste keer: alleen onthouden wat er al is (geen notificaties)
        if (!seenRef.current) {
          seenRef.current = new Set(res.orders.map((o) => o.id));
          return;
        }

        const fresh = res.orders.filter((o) => !seenRef.current.has(o.id));
        if (fresh.length === 0) return;

        fireConfetti();
        // Oudste eerst tonen
        [...fresh].reverse().forEach((order, idx) => {
          seenRef.current.add(order.id);
          setTimeout(() => {
            setToasts((t) => [...t, order]);
            setTimeout(() => {
              setToasts((t) => t.filter((x) => x.id !== order.id));
            }, 9000);
          }, idx * 600);
        });
      } catch {
        /* stil falen, volgende poll probeert opnieuw */
      }
    };

    poll();
    const interval = setInterval(poll, 20000); // elke 20 sec
    return () => clearInterval(interval);
  }, []);

  if (toasts.length === 0) return null;

  return (
    <div
      style={{
        position: "fixed",
        bottom: "20px",
        right: "20px",
        display: "flex",
        flexDirection: "column",
        gap: "10px",
        zIndex: 9999,
      }}
    >
      {toasts.map((order) => {
        const item = order.items?.[0];
        const extra = (order.items?.length || 0) - 1;
        const who = [order.customer, order.city, order.country].filter(Boolean);
        return (
          <div
            key={order.id}
            style={{
              display: "flex",
              alignItems: "center",
              gap: "12px",
              background: "#ffffff",
              border: "1px solid #eceef2",
              borderRadius: "14px",
              padding: "12px 16px",
              boxShadow: "0 12px 32px rgba(15,23,42,0.16)",
              minWidth: "300px",
              maxWidth: "380px",
              animation: "jjbSlideIn 0.35s ease-out",
            }}
          >
            {item?.image ? (
              <img
                src={item.image}
                alt=""
                style={{ width: "44px", height: "44px", borderRadius: "10px", objectFit: "cover", border: "1px solid #eceef2", flexShrink: 0 }}
              />
            ) : (
              <div style={{ width: "44px", height: "44px", borderRadius: "10px", background: "#f1f5f9", flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center" }}>
                🛒
              </div>
            )}
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: "13px", fontWeight: 700, color: "#0f172a" }}>
                🎉 New sale — {item ? `${item.quantity}× ${item.title}` : order.name}
                {extra > 0 ? ` +${extra}` : ""}
              </div>
              <div style={{ fontSize: "12px", color: "#64748b", marginTop: "2px" }}>
                {who.length > 0 ? `${who[0]}${who.length > 1 ? ` from ${who.slice(1).join(", ")}` : ""}` : "New order"}
              </div>
            </div>
          </div>
        );
      })}
      <style>{`
        @keyframes jjbSlideIn {
          from { transform: translateX(120%); opacity: 0; }
          to { transform: translateX(0); opacity: 1; }
        }
      `}</style>
    </div>
  );
}


function niceTicks(maxValue) {
  const max = Math.max(maxValue, 10);
  const rough = max / 4;
  const pow = Math.pow(10, Math.floor(Math.log10(rough)));
  let step = pow;
  for (const m of [1, 2, 2.5, 5, 10]) {
    if (m * pow >= rough) {
      step = m * pow;
      break;
    }
  }
  const ticks = [];
  for (let v = 0; v <= max + step * 0.999; v += step) ticks.push(Math.round(v * 100) / 100);
  return ticks;
}

