// pages/funnel-metrics.js — Funnel Metrics
// Overzicht: verticale tabel van alle funnels met traffic in de gekozen periode.
// Klik op een funnel → detailscherm in Funnelish-stijl: per KPI een eigen vloeiende
// lijngrafiek (Revenue groot, daaronder een raster met Orders, Conv. rate, AOV,
// Unique visitors, Page views, Checkout clicks) + de stappentabel met drop-offs.
// Periode: presets of vrije van-tot-selectie. Bron: jjb-track beacons + Shopify-orders.

import { useState, useEffect, useRef } from "react";

const ui = {
  page: { padding: "28px 36px", background: "#f7f8fa", minHeight: "100vh", fontFamily: "Inter, system-ui, -apple-system, sans-serif", color: "#0f172a" },
  card: { background: "#ffffff", borderRadius: "16px", border: "1px solid #eceef2", boxShadow: "0 1px 2px rgba(15,23,42,0.04)" },
  label: { fontSize: "11px", fontWeight: 600, color: "#8a92a3", textTransform: "uppercase", letterSpacing: "0.7px" },
};

const ACCENT = "#4f6df5"; // lijnkleur (één accent voor alle series, tekst blijft in inkt-kleuren)
const fmtEur = (v) => `€ ${Number(v || 0).toLocaleString("nl-BE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const fmtInt = (v) => Number(v || 0).toLocaleString();
const pct = (num, den) => (den > 0 ? `${((num / den) * 100).toFixed(1)}%` : "—");
const iso = (d) => d.toISOString().slice(0, 10);

/* Presets → {from, to} in Miami-dagen (zelfde kalender als de tellers) */
function presetRange(key) {
  // "nu" als de Miami-datum om 12:00 UTC: de UTC-rekenregels hieronder geven dan Miami-dagen
  const now = new Date(`${new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date())}T12:00:00Z`);
  const today = iso(now);
  const dayMs = 86400000;
  if (key === "today") return { from: today, to: today };
  if (key === "yesterday") { const y = iso(new Date(now.getTime() - dayMs)); return { from: y, to: y }; }
  if (key === "7d") return { from: iso(new Date(now.getTime() - 6 * dayMs)), to: today };
  if (key === "30d") return { from: iso(new Date(now.getTime() - 29 * dayMs)), to: today };
  if (key === "90d") return { from: iso(new Date(now.getTime() - 89 * dayMs)), to: today };
  if (key === "month") return { from: `${today.slice(0, 7)}-01`, to: today };
  if (key === "lastmonth") {
    const first = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
    const last = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 0));
    return { from: iso(first), to: iso(last) };
  }
  return { from: iso(new Date(now.getTime() - 6 * dayMs)), to: today };
}

const PRESETS = [
  { key: "today", label: "Today" },
  { key: "yesterday", label: "Yesterday" },
  { key: "7d", label: "Last 7 days" },
  { key: "30d", label: "Last 30 days" },
  { key: "month", label: "This month" },
  { key: "lastmonth", label: "Last month" },
  { key: "90d", label: "Last 90 days" },
  { key: "custom", label: "Custom period" },
];

/* Vloeiende curve (Catmull-Rom → bezier), met y-klem zodat de curve nooit onder
   de basislijn of boven het plotgebied "doorschiet" voorbij de echte data */
function smoothPath(pts, yTop, yBase) {
  if (!pts.length) return "";
  if (pts.length < 3) return pts.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" ");
  const cl = (y) => Math.max(yTop, Math.min(yBase, y));
  let d = `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
    d += ` C${(p1[0] + (p2[0] - p0[0]) / 6).toFixed(1)},${cl(p1[1] + (p2[1] - p0[1]) / 6).toFixed(1)} ${(p2[0] - (p3[0] - p1[0]) / 6).toFixed(1)},${cl(p2[1] - (p3[1] - p1[1]) / 6).toFixed(1)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)}`;
  }
  return d;
}

/* Eén KPI-kaart met vloeiende lijngrafiek, gradient-vulling, crosshair + tooltip */
function MetricChart({ label, total, series, getV, format = fmtInt, big = false }) {
  const [hi, setHi] = useState(null);
  const boxRef = useRef(null);
  const gid = useRef(`g${Math.random().toString(36).slice(2, 9)}`).current;
  const W = 680, H = big ? 216 : 150, P = { l: 10, r: 10, t: 14, b: 20 };
  const vals = series.map(getV);
  const maxV = Math.max(1, ...vals);
  const n = series.length;
  const x = (i) => (n === 1 ? W / 2 : P.l + (i * (W - P.l - P.r)) / (n - 1));
  const y = (v) => H - P.b - (v / maxV) * (H - P.t - P.b);
  const pts = vals.map((v, i) => [x(i), y(v)]);
  const line = smoothPath(pts, P.t, H - P.b);
  const area = line ? `${line} L${x(n - 1).toFixed(1)},${(H - P.b).toFixed(1)} L${x(0).toFixed(1)},${(H - P.b).toFixed(1)} Z` : "";
  const short = (d) => d.slice(5);
  const mid = Math.floor(n / 2);

  const onMove = (e) => {
    const box = boxRef.current?.getBoundingClientRect();
    if (!box || n === 0) return;
    const px = ((e.clientX - box.left) / box.width) * W;
    const i = Math.round(((px - P.l) / (W - P.l - P.r)) * (n - 1));
    setHi(Math.max(0, Math.min(n - 1, isNaN(i) ? 0 : i)));
  };

  return (
    <div style={{ ...ui.card, padding: "16px 18px", position: "relative" }}>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", marginBottom: "8px" }}>
        <span style={ui.label}>{label}</span>
        <span style={{ fontSize: big ? "20px" : "16px", fontWeight: 800, fontVariantNumeric: "tabular-nums" }}>{total}</span>
      </div>
      <div ref={boxRef} style={{ position: "relative" }} onMouseMove={onMove} onMouseLeave={() => setHi(null)}>
        <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", height: "auto", display: "block" }}>
          <defs>
            <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={ACCENT} stopOpacity="0.16" />
              <stop offset="100%" stopColor={ACCENT} stopOpacity="0" />
            </linearGradient>
          </defs>
          {[1 / 3, 2 / 3, 1].map((f) => (
            <line key={f} x1={P.l} x2={W - P.r} y1={H - P.b - f * (H - P.t - P.b)} y2={H - P.b - f * (H - P.t - P.b)} stroke="#f1f3f7" strokeWidth="1" />
          ))}
          <line x1={P.l} x2={W - P.r} y1={H - P.b} y2={H - P.b} stroke="#e8eaf0" strokeWidth="1" />
          {area && <path d={area} fill={`url(#${gid})`} />}
          {line && <path d={line} fill="none" stroke={ACCENT} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />}
          {n > 0 && <circle cx={x(n - 1)} cy={y(vals[n - 1])} r="3.4" fill="#fff" stroke={ACCENT} strokeWidth="2" />}
          {hi != null && (
            <>
              <line x1={x(hi)} x2={x(hi)} y1={P.t} y2={H - P.b} stroke="#c6ccda" strokeWidth="1" strokeDasharray="3 3" />
              <circle cx={x(hi)} cy={y(vals[hi])} r="3.6" fill="#fff" stroke={ACCENT} strokeWidth="2" />
            </>
          )}
          <text x={W - P.r} y={P.t - 3} textAnchor="end" fontSize="9.5" fill="#a4adbd" fontVariantNumeric="tabular-nums">{format(maxV)}</text>
          <text x={x(0)} y={H - 6} textAnchor="start" fontSize="9.5" fill="#a4adbd">{short(series[0]?.d || "")}</text>
          {n > 2 && <text x={x(mid)} y={H - 6} textAnchor="middle" fontSize="9.5" fill="#a4adbd">{short(series[mid].d)}</text>}
          {n > 1 && <text x={x(n - 1)} y={H - 6} textAnchor="end" fontSize="9.5" fill="#a4adbd">{short(series[n - 1].d)}</text>}
        </svg>
        {hi != null && (
          <div style={{ position: "absolute", left: `${(x(hi) / W) * 100}%`, top: 0, transform: `translateX(${hi > n / 2 ? "-105%" : "8px"})`, background: "#0f172a", color: "#fff", borderRadius: "8px", padding: "6px 10px", fontSize: "11.5px", whiteSpace: "nowrap", pointerEvents: "none", fontVariantNumeric: "tabular-nums" }}>
            <div style={{ color: "#94a3b8", fontSize: "10px" }}>{series[hi].d}</div>
            <b>{format(vals[hi])}</b>
          </div>
        )}
      </div>
    </div>
  );
}

/* Overzichtskaart per funnel: bezoekers per pagina + CTR % vanaf pagina 1,
   daarna add to cart → checkout bereikt → aankopen (alles t.o.v. pagina 1). */
function FunnelCard({ f, checkoutReached, onOpen, products, onLink }) {
  const base = f.steps[0]?.pvu || 0;
  const [editing, setEditing] = useState(false);
  const rows = [
    ...f.steps.map((s, i) => ({ key: s.path, label: s.path || "/", n: s.pvu, sub: `${fmtInt(s.pv)} views`, page: true, first: i === 0, ab: (s.variants || []).length > 0 })),
    { key: "_cc", label: "Add to cart", sub: "clicked the checkout button", n: f.checkoutClicks },
    ...(checkoutReached != null ? [{ key: "_co", label: "Checkout reached", sub: "checkout page loaded", n: checkoutReached }] : []),
    { key: "_or", label: "Purchases", sub: f.revenue > 0 ? fmtEur(f.revenue) : "Shopify orders", n: f.orders },
  ];
  const cell = { padding: "9px 12px", borderBottom: "1px solid #f4f5f7", fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" };
  return (
    <div style={{ ...ui.card, overflow: "hidden", marginBottom: "14px" }}>
      <style>{"@media (max-width: 640px) { .jjfc-bar, .jjfc-step { display: none; } .jjfc-t th { white-space: normal !important; } .jjfc-t td, .jjfc-t th { padding: 8px 8px !important; } .jjfc-t td:first-child { max-width: 170px !important; } }"}</style>
      <div style={{ display: "flex", alignItems: "center", gap: "12px", padding: "14px 18px", borderBottom: "1px solid #eceef2", flexWrap: "wrap" }}>
        {f.product?.image ? (
          <img src={f.product.image} alt="" style={{ width: "40px", height: "40px", borderRadius: "10px", objectFit: "cover", border: "1px solid #eceef2", flexShrink: 0 }} />
        ) : (
          <div style={{ width: "40px", height: "40px", borderRadius: "10px", background: "#f1f5f9", flexShrink: 0 }} />
        )}
        <div style={{ minWidth: 0, flex: "1 1 220px" }}>
          <a href={`https://${f.key}`} target="_blank" rel="noreferrer" style={{ display: "block", fontWeight: 800, fontSize: "14.5px", color: "#0f172a", textDecoration: "none", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{f.key} <span style={{ color: "#94a3b8", fontWeight: 400 }}>↗</span></a>
          <div style={{ fontSize: "11.5px", color: "#64748b", display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap", marginTop: "2px" }}>
            {editing ? (
              <select autoFocus defaultValue={f.productLink || ""}
                onChange={(e) => { onLink(f.key, e.target.value); setEditing(false); }} onBlur={() => setEditing(false)}
                style={{ fontSize: "12px", padding: "4px 6px", border: "1px solid #cfd6e1", borderRadius: "7px", fontFamily: "inherit", maxWidth: "280px" }}>
                <option value="">Automatic</option>
                <option value="none">— Not linked —</option>
                {(products || []).map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
              </select>
            ) : (
              <>
                <span>Product: <b style={{ color: f.product ? "#334155" : "#b45309" }}>{f.product?.title || "not linked"}</b></span>
                {f.product && f.product.source !== "manual" && <span style={{ color: "#a4adbd" }}>(auto)</span>}
                <button onClick={() => setEditing(true)} style={{ border: "none", background: "none", padding: 0, color: "#3b4fd8", fontSize: "11.5px", fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>
                  {f.product ? "change" : "link product"}
                </button>
              </>
            )}
          </div>
        </div>
        <div style={{ display: "flex", gap: "22px", flexWrap: "wrap" }}>
          {[["Visitors", fmtInt(base)], ["Orders", fmtInt(f.orders)], ["Revenue", fmtEur(f.revenue)], ["CVR", pct(f.orders, base)]].map(([l, v]) => (
            <div key={l} style={{ textAlign: "right" }}>
              <div style={{ ...ui.label, fontSize: "10px" }}>{l}</div>
              <div style={{ fontWeight: 800, fontSize: "15px", fontVariantNumeric: "tabular-nums" }}>{v}</div>
            </div>
          ))}
        </div>
        <button onClick={onOpen} style={{ border: "1px solid #e2e6ec", background: "#fff", borderRadius: "9px", padding: "7px 12px", fontSize: "12px", fontWeight: 700, cursor: "pointer", fontFamily: "inherit", color: "#334155" }}>Details ›</button>
      </div>
      <div style={{ overflowX: "auto" }}>
        <table className="jjfc-t" style={{ width: "100%", borderCollapse: "collapse", fontSize: "12.5px" }}>
          <thead>
            <tr style={{ background: "#f8fafc" }}>
              {["Page / step", "", "Visitors", "CTR from page 1", "vs. step above"].map((h, i) => (
                <th key={i} className={i === 1 ? "jjfc-bar" : i === 4 ? "jjfc-step" : undefined} style={{ ...cell, textAlign: i < 2 ? "left" : "right", ...ui.label, fontSize: "10px" }}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => {
              const share = base > 0 ? Math.min(100, (r.n / base) * 100) : 0;
              const prevN = i > 0 ? rows[i - 1].n : null;
              const step = prevN > 0 ? (r.n / prevN) * 100 : null;
              const funnelStep = !r.page;
              return (
                <tr key={r.key} style={funnelStep && i > 0 && rows[i - 1].page ? { borderTop: "2px solid #eceef2" } : undefined}>
                  <td style={{ ...cell, maxWidth: "300px", overflow: "hidden", textOverflow: "ellipsis" }}>
                    <span style={{ fontFamily: r.page ? "ui-monospace, monospace" : "inherit", fontWeight: r.page ? 500 : 700, fontSize: r.page ? "12px" : "12.5px" }}>{r.label}</span>
                    {r.first && <span style={{ marginLeft: "8px", fontSize: "10px", fontWeight: 700, color: "#3b4fd8", background: "#eef1ff", padding: "2px 7px", borderRadius: "999px" }}>page 1</span>}
                    {r.ab && <span style={{ marginLeft: "6px", fontSize: "10px", fontWeight: 700, color: "#7c3aed", background: "#f3e8ff", padding: "2px 7px", borderRadius: "999px" }}>A/B</span>}
                    <div style={{ fontSize: "11px", color: "#94a3b8", marginTop: "1px" }}>{r.sub}</div>
                  </td>
                  <td className="jjfc-bar" style={{ ...cell, width: "34%", minWidth: "120px" }}>
                    <div style={{ height: "8px", borderRadius: "4px", background: "#f1f3f7", overflow: "hidden" }}>
                      <div style={{ width: `${share}%`, height: "100%", borderRadius: "4px", background: ACCENT, opacity: funnelStep ? 0.55 : 1 }} />
                    </div>
                  </td>
                  <td style={{ ...cell, textAlign: "right", fontWeight: 700 }}>{fmtInt(r.n)}</td>
                  <td style={{ ...cell, textAlign: "right", fontWeight: r.first ? 400 : 700, color: r.first ? "#94a3b8" : "#0f172a" }}>{r.first ? "100%" : base > 0 ? `${((r.n / base) * 100).toFixed(1)}%` : "—"}</td>
                  <td className="jjfc-step" style={{ ...cell, textAlign: "right", color: "#64748b" }}>{step == null || i === 0 ? "—" : `${step.toFixed(1)}%`}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function StepTable({ funnel }) {
  const steps = funnel.steps;
  const first = steps[0];
  return (
    <div style={{ overflowX: "auto" }}>
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "12.5px", fontVariantNumeric: "tabular-nums" }}>
        <thead>
          <tr>
            {["Step (path)", "Uniques", "Views", "From top", "Drop-off vs prev.", "Checkout clicks", "→ Checkout rate"].map((h, i) => (
              <th key={h} style={{ textAlign: i === 0 ? "left" : "right", padding: "8px 10px", borderBottom: "1px solid #eceef2", ...ui.label }}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {steps.map((s, i) => {
            const prev = i > 0 ? steps[i - 1] : null;
            const drop = prev && prev.pvu > 0 ? 100 - (s.pvu / prev.pvu) * 100 : null;
            // Winnaar van een A/B-test: hoogste order-conversie zodra er orders zijn,
            // anders (nog) op checkout rate
            const hasOrders = (s.variants || []).some((v) => v.orders > 0);
            const score = (v) => (v.pvu > 0 ? (hasOrders ? v.orders / v.pvu : v.ccu / v.pvu) : 0);
            const rates = (s.variants || []).map(score);
            const best = rates.length ? Math.max(...rates) : 0;
            return [
              <tr key={s.path}>
                <td style={{ padding: "9px 10px", borderBottom: "1px solid #f4f5f7", fontFamily: "ui-monospace, monospace", fontSize: "12px", maxWidth: "320px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {s.path}
                  {(s.variants || []).length > 0 && (
                    <span style={{ marginLeft: "8px", fontSize: "10px", fontWeight: 700, color: "#7c3aed", background: "#f3e8ff", padding: "2px 7px", borderRadius: "999px", fontFamily: "Inter, sans-serif" }}>A/B</span>
                  )}
                </td>
                <td style={{ padding: "9px 10px", borderBottom: "1px solid #f4f5f7", textAlign: "right", fontWeight: 700 }}>{s.pvu.toLocaleString()}</td>
                <td style={{ padding: "9px 10px", borderBottom: "1px solid #f4f5f7", textAlign: "right", color: "#64748b" }}>{s.pv.toLocaleString()}</td>
                <td style={{ padding: "9px 10px", borderBottom: "1px solid #f4f5f7", textAlign: "right" }}>{first ? pct(s.pvu, first.pvu) : "—"}</td>
                <td style={{ padding: "9px 10px", borderBottom: "1px solid #f4f5f7", textAlign: "right", color: drop != null && drop > 60 ? "#dc2626" : "#334155", fontWeight: drop != null && drop > 60 ? 700 : 400 }}>
                  {drop == null ? "—" : `-${drop.toFixed(1)}%`}
                </td>
                <td style={{ padding: "9px 10px", borderBottom: "1px solid #f4f5f7", textAlign: "right" }}>{s.ccu > 0 ? s.ccu.toLocaleString() : "—"}</td>
                <td style={{ padding: "9px 10px", borderBottom: "1px solid #f4f5f7", textAlign: "right" }}>{s.ccu > 0 ? pct(s.ccu, s.pvu) : "—"}</td>
              </tr>,
              ...(s.variants || []).map((v, vi) => {
                const rate = score(v);
                const isBest = best > 0 && rate === best;
                return (
                  <tr key={`${s.path}::${v.id}`} style={{ background: "#fbfcfe" }}>
                    <td style={{ padding: "7px 10px 7px 26px", borderBottom: "1px solid #f4f5f7", fontSize: "11.5px", color: "#64748b" }}>
                      └ Variant {String.fromCharCode(65 + vi)} <span style={{ color: "#b6bdc9" }}>({v.id})</span>
                      {isBest && <span style={{ marginLeft: "8px", fontSize: "10px", fontWeight: 700, color: "#166534", background: "#dcfce7", padding: "2px 7px", borderRadius: "999px" }}>▲ winning</span>}
                    </td>
                    <td style={{ padding: "7px 10px", borderBottom: "1px solid #f4f5f7", textAlign: "right", fontSize: "11.5px", color: "#334155", fontWeight: 600 }}>{v.pvu.toLocaleString()}</td>
                    <td style={{ padding: "7px 10px", borderBottom: "1px solid #f4f5f7", textAlign: "right", fontSize: "11.5px", color: "#8a92a3" }}>{v.pv.toLocaleString()}</td>
                    <td style={{ padding: "7px 10px", borderBottom: "1px solid #f4f5f7", textAlign: "right", fontSize: "11.5px", color: "#8a92a3" }}>{s.pvu > 0 ? pct(v.pvu, s.pvu) : "—"}</td>
                    <td style={{ padding: "7px 10px", borderBottom: "1px solid #f4f5f7", textAlign: "right", fontSize: "11.5px", color: "#334155", fontVariantNumeric: "tabular-nums" }}>
                      {v.orders > 0 ? <>{v.orders.toLocaleString()} <span style={{ color: "#8a92a3" }}>ord</span> · <b style={{ color: "#166534" }}>{fmtEur(v.revenue)}</b></> : "—"}
                    </td>
                    <td style={{ padding: "7px 10px", borderBottom: "1px solid #f4f5f7", textAlign: "right", fontSize: "11.5px", color: "#334155" }}>{v.ccu > 0 ? v.ccu.toLocaleString() : "—"}</td>
                    <td style={{ padding: "7px 10px", borderBottom: "1px solid #f4f5f7", textAlign: "right", fontSize: "11.5px", fontWeight: isBest ? 700 : 400, color: isBest ? "#166534" : "#334155" }}>
                      {v.pvu > 0 ? (v.orders > 0 ? `${((v.orders / v.pvu) * 100).toFixed(1)}% CVR` : pct(v.ccu, v.pvu)) : "—"}
                    </td>
                  </tr>
                );
              }),
            ];
          })}
        </tbody>
      </table>
    </div>
  );
}


/* A/B-tests op de checkout (nu: offers Ear Care, A = 1x/2x/3x, B = offer F). Bron: /api/checkout-tests (USD). */
const fmtUsd = (v) => `$${Number(v || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
function CheckoutTests({ tests }) {
  if (!tests || !tests.length) return null;
  const th = { textAlign: "right", padding: "8px 10px", fontSize: "10.5px", fontWeight: 700, color: "#8a92a3", textTransform: "uppercase", letterSpacing: "0.5px", whiteSpace: "nowrap", borderBottom: "1px solid #eceef2" };
  const td = { textAlign: "right", padding: "10px", fontSize: "13px", fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap", borderBottom: "1px solid #f1f3f6" };
  const lift = (b, a) => (a > 0 && b != null ? (b / a - 1) * 100 : null);
  const liftCell = (v) => v == null ? "—" : <span style={{ fontWeight: 700, color: v >= 0 ? "#15803d" : "#b91c1c" }}>{v >= 0 ? "+" : ""}{v.toFixed(1)}%</span>;
  return tests.map((t) => {
    const [A, B] = t.variants;
    const mode = String(t.mode || "50").toLowerCase();
    const status = mode === "off" ? "Stopped · everyone sees A" : mode === "a" || mode === "b" ? `Everyone sees ${mode.toUpperCase()}` : `Running · ${Number.isFinite(parseFloat(mode)) ? parseFloat(mode) : 50}% to B`;
    const both = A.orders > 0 && B.orders > 0;
    const best = (k) => (both ? (B[k] > A[k] ? "b" : A[k] > B[k] ? "a" : null) : null);
    const rpvBest = best("revenuePerVisitor");
    const mixText = (m) => { const ks = Object.keys(m || {}).sort((x, y) => x - y); return ks.length ? ks.map((k) => `${k}×: ${m[k]}`).join(" · ") : "—"; };
    const prob = t.probBBetter;
    return (
      <div key={t.key} style={{ ...ui.card, padding: "18px 22px", marginBottom: "14px" }}>
        <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "12px", flexWrap: "wrap", marginBottom: "10px" }}>
          <div>
            <div style={{ ...ui.label, marginBottom: "4px" }}>Checkout A/B test</div>
            <div style={{ fontWeight: 800, fontSize: "16px" }}>{t.title}</div>
          </div>
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
            <span style={{ fontSize: "11.5px", fontWeight: 700, color: mode === "off" ? "#64748b" : "#7c3aed", background: mode === "off" ? "#f1f5f9" : "#f3e8ff", padding: "4px 10px", borderRadius: "999px" }}>{status}</span>
            <span style={{ fontSize: "11.5px", fontWeight: 700, color: "#334155", background: "#f1f5f9", padding: "4px 10px", borderRadius: "999px" }}>
              Chance B converts better: {prob == null ? "—" : `${Math.round(prob * 100)}%`}
            </span>
          </div>
        </div>
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", minWidth: "760px" }}>
            <thead>
              <tr>
                <th style={{ ...th, textAlign: "left" }}>Variant</th>
                {["Checkout visitors", "Orders", "CVR", "Revenue", "AOV", "Revenue / visitor", "Bundles sold"].map((h) => <th key={h} style={th}>{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {[A, B].map((v) => (
                <tr key={v.id}>
                  <td style={{ ...td, textAlign: "left", whiteSpace: "normal" }}>
                    <div style={{ fontWeight: 800 }}>{v.label}</div>
                    <div style={{ fontSize: "11.5px", color: "#8a92a3" }}>{v.sub}</div>
                  </td>
                  <td style={td}>{fmtInt(v.visitors)}</td>
                  <td style={td}>{fmtInt(v.orders)}{v.ordersError ? " ⚠" : ""}</td>
                  <td style={td}>{v.cvr == null ? "—" : `${(v.cvr * 100).toFixed(2)}%`}</td>
                  <td style={td}>{fmtUsd(v.revenue)}</td>
                  <td style={td}>{v.aov == null ? "—" : fmtUsd(v.aov)}</td>
                  <td style={{ ...td, fontWeight: rpvBest === v.id ? 800 : 400, color: rpvBest === v.id ? "#15803d" : "inherit" }}>{v.revenuePerVisitor == null ? "—" : fmtUsd(v.revenuePerVisitor)}</td>
                  <td style={{ ...td, fontSize: "12px", color: "#475569" }}>{mixText(v.mix)}</td>
                </tr>
              ))}
              <tr>
                <td style={{ ...td, textAlign: "left", color: "#64748b", fontWeight: 700, borderBottom: 0 }}>B vs A</td>
                <td style={{ ...td, borderBottom: 0 }}></td>
                <td style={{ ...td, borderBottom: 0 }}></td>
                <td style={{ ...td, borderBottom: 0 }}>{liftCell(lift(B.cvr, A.cvr))}</td>
                <td style={{ ...td, borderBottom: 0 }}></td>
                <td style={{ ...td, borderBottom: 0 }}>{liftCell(lift(B.aov, A.aov))}</td>
                <td style={{ ...td, borderBottom: 0 }}>{liftCell(lift(B.revenuePerVisitor, A.revenuePerVisitor))}</td>
                <td style={{ ...td, borderBottom: 0 }}></td>
              </tr>
            </tbody>
          </table>
        </div>
        <p style={{ fontSize: "11.5px", color: "#94a3b8", margin: "10px 2px 0" }}>
          Visitors = unique checkout visitors per US (Miami) day in each variant. Orders = Shopify orders tagged checkout-ab-e{"{a|b}"}, cancelled orders excluded, refunds subtracted. Amounts in USD.
          Revenue / visitor decides the winner: it combines conversion and order value.
        </p>
      </div>
    );
  });
}

export default function FunnelMetrics() {
  const [preset, setPreset] = useState("7d");
  const [range, setRange] = useState(presetRange("7d"));
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState(null); // key van de open funnel (host/segment)
  const [cvRows, setCvRows] = useState(null); // checkout bereikt, per funnelbron (host/pad)
  const [abTests, setAbTests] = useState(null); // A/B-tests op de checkout (/api/checkout-tests)
  const [productSel, setProductSel] = useState(null); // gekozen product in de kiezer (null = alle)
  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get("product");
    if (q) setProductSel(q);
  }, []);
  const pickProduct = (k) => {
    setProductSel(k);
    setSelected(null);
    const u = new URL(window.location.href);
    if (k) u.searchParams.set("product", k); else u.searchParams.delete("product");
    window.history.replaceState(null, "", u.toString());
  };
  // Funnel aan een product koppelen (of terug naar automatisch / bewust niet gekoppeld)
  const linkProduct = async (key, productId) => {
    try {
      const r = await fetch("/api/funnel-metrics", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key, productId }) });
      const j = await r.json();
      if (!j.success) throw new Error(j.error || "save failed");
      const res = await fetch(`/api/funnel-metrics?from=${range.from}&to=${range.to}`).then((x) => x.json());
      if (res && res.success) setData(res);
    } catch (e) {
      alert(`Could not save: ${e.message}`);
    }
  };

  useEffect(() => {
    if (preset !== "custom") setRange(presetRange(preset));
  }, [preset]);

  useEffect(() => {
    if (!range.from || !range.to) return;
    let on = true;
    setLoading(true);
    fetch(`/api/checkout-visits?from=${range.from}&to=${range.to}`)
      .then((r) => r.json())
      .then((d) => { if (on) setCvRows(d && d.success ? d.rows || [] : null); })
      .catch(() => { if (on) setCvRows(null); });
    fetch(`/api/checkout-tests?from=${range.from}&to=${range.to}`)
      .then((r) => r.json())
      .then((d) => { if (on) setAbTests(d && d.success ? d.tests || [] : null); })
      .catch(() => { if (on) setAbTests(null); });
    fetch(`/api/funnel-metrics?from=${range.from}&to=${range.to}`)
      .then((r) => r.json())
      .then((d) => { if (on) { setData(d); setLoading(false); } })
      .catch(() => { if (on) setLoading(false); });
    return () => { on = false; };
  }, [range.from, range.to]);

  // Testverkeer (vercel previews, localhost) niet in het overzicht
  const funnels = (data?.funnels || []).filter((f) => !/(\.vercel\.app|localhost)/i.test(f.host || ""));
  // Checkout bereikt per funnel: bron "host/pad" → zelfde sleutel als de funnel (host + 1e segment)
  const checkoutByKey = {};
  for (const r of cvRows || []) {
    const [h, seg] = String(r.source || "").split("/");
    if (!h || h === "direct") continue;
    const k = seg ? `${h}/${seg.toLowerCase()}` : h;
    checkoutByKey[k] = (checkoutByKey[k] || 0) + (r.visitors || 0);
  }
  const current = selected ? funnels.find((f) => f.key === selected) : null;
  // Productkiezer: funnels gegroepeerd per product
  const pKey = (f) => (f.product?.id ? String(f.product.id) : f.product?.title ? `t:${f.product.title}` : "none");
  const groups = {};
  for (const f of funnels) {
    const k = pKey(f);
    const g = (groups[k] = groups[k] || { key: k, title: f.product?.title || "Not linked", image: f.product?.image || "", n: 0, u: 0 });
    g.n += 1;
    g.u += f.steps[0]?.pvu || 0;
  }
  const groupList = Object.values(groups).sort((a, b) => (a.key === "none") - (b.key === "none") || b.u - a.u);
  const shown = productSel ? funnels.filter((f) => pKey(f) === productSel) : funnels;
  const selGroup = productSel ? groups[productSel] || (data?.products || []).map((p) => ({ key: String(p.id), title: p.title, image: p.image })).find((g) => g.key === productSel) : null;
  const sum = (fn) => shown.reduce((s, f) => s + (fn(f) || 0), 0);
  const dateInput = { padding: "7px 10px", border: "1px solid #e2e6ec", borderRadius: "9px", fontSize: "12.5px", fontFamily: "inherit", color: "#334155", background: "#fff" };

  return (
    <div style={ui.page}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "12px", marginBottom: "18px" }}>
        <div>
          <h1 style={{ margin: 0, fontSize: "22px", fontWeight: 800 }}>📈 Funnels</h1>
          <p style={{ margin: "4px 0 0 0", fontSize: "13px", color: "#64748b" }}>
            Visitors per page and CTR % from page 1, per funnel — through to add to cart, checkout and purchase.
          </p>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
          <select value={preset} onChange={(e) => setPreset(e.target.value)} style={{ ...dateInput, fontWeight: 700, cursor: "pointer" }}>
            {PRESETS.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
          </select>
          {preset === "custom" ? (
            <>
              <input type="date" value={range.from} max={range.to} onChange={(e) => setRange((r) => ({ ...r, from: e.target.value }))} style={dateInput} />
              <span style={{ color: "#8a92a3", fontSize: "12px" }}>→</span>
              <input type="date" value={range.to} min={range.from} onChange={(e) => setRange((r) => ({ ...r, to: e.target.value }))} style={dateInput} />
            </>
          ) : (
            <span style={{ fontSize: "12.5px", color: "#64748b", fontVariantNumeric: "tabular-nums", background: "#fff", border: "1px solid #e2e6ec", borderRadius: "9px", padding: "7px 12px" }}>
              {range.from === range.to ? range.from : `${range.from} → ${range.to}`}
            </span>
          )}
        </div>
      </div>

      {loading ? (
        <div style={{ ...ui.card, padding: "40px", textAlign: "center", color: "#8a92a3", fontSize: "13px" }}>Loading…</div>
      ) : !data?.success ? (
        <div style={{ ...ui.card, padding: "40px", textAlign: "center", color: "#dc2626", fontSize: "13px" }}>Could not load funnel metrics{data?.error ? ` — ${data.error}` : ""}.</div>
      ) : data.configured === false ? (
        <div style={{ ...ui.card, padding: "28px" }}>
          <h2 style={{ margin: "0 0 8px 0", fontSize: "16px", fontWeight: 700 }}>One-time setup needed</h2>
          <p style={{ margin: 0, fontSize: "13.5px", color: "#334155", lineHeight: 1.7, maxWidth: "640px" }}>
            Funnel Metrics stores its counters in a free Upstash Redis database. Create one at <b>upstash.com</b>, copy the REST URL and
            REST Token, add them in Vercel as <code>UPSTASH_REDIS_REST_URL</code> and <code>UPSTASH_REDIS_REST_TOKEN</code>, then redeploy.
          </p>
        </div>
      ) : current ? (
        /* ===== Detail: één funnel, Funnelish-stijl ===== */
        <>
          <div style={{ display: "flex", alignItems: "center", gap: "12px", marginBottom: "14px", flexWrap: "wrap" }}>
            <button onClick={() => setSelected(null)} style={{ border: "1px solid #e2e6ec", background: "#fff", borderRadius: "9px", padding: "7px 14px", fontSize: "12.5px", fontWeight: 700, cursor: "pointer", fontFamily: "inherit", color: "#334155" }}>
              ← All funnels
            </button>
            <div style={{ display: "flex", alignItems: "center", gap: "12px", minWidth: 0 }}>
              {current.product?.image && (
                <img src={current.product.image} alt="" style={{ width: "42px", height: "42px", borderRadius: "10px", objectFit: "cover", border: "1px solid #eceef2" }} />
              )}
              <div style={{ minWidth: 0 }}>
                <h2 style={{ margin: 0, fontSize: "17px", fontWeight: 800 }}>{current.product?.title || current.key}</h2>
                {current.product?.title && <div style={{ fontSize: "11.5px", color: "#94a3b8" }}>{current.key}</div>}
              </div>
            </div>
          </div>

          <div style={{ marginBottom: "14px" }}>
            <MetricChart big label="Revenue" total={fmtEur(current.revenue)} series={current.series} getV={(s) => s.r} format={(v) => fmtEur(v)} />
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: "14px", marginBottom: "14px" }}>
            <MetricChart label="Orders" total={fmtInt(current.orders)} series={current.series} getV={(s) => s.o} />
            <MetricChart label="Conv. rate" total={pct(current.orders, current.totalUniques)} series={current.series} getV={(s) => (s.u > 0 ? (s.o / s.u) * 100 : 0)} format={(v) => `${v.toFixed(1)}%`} />
            <MetricChart label="AOV" total={current.orders > 0 ? fmtEur(current.revenue / current.orders) : "—"} series={current.series} getV={(s) => (s.o > 0 ? s.r / s.o : 0)} format={(v) => fmtEur(v)} />
            <MetricChart label="Unique visitors" total={fmtInt(current.totalUniques)} series={current.series} getV={(s) => s.u} />
            <MetricChart label="Page views" total={fmtInt(current.steps.reduce((s, x) => s + x.pv, 0))} series={current.series} getV={(s) => s.pv} />
            <MetricChart label="Checkout clicks" total={fmtInt(current.checkoutClicks)} series={current.series} getV={(s) => s.cc} />
          </div>

          <div style={{ ...ui.card, padding: "18px 22px" }}>
            <div style={{ ...ui.label, marginBottom: "10px" }}>Performance breakdown</div>
            {current.steps.length > 0 ? (
              <StepTable funnel={current} />
            ) : (
              <p style={{ margin: 0, fontSize: "12.5px", color: "#8a92a3" }}>Orders attributed to this funnel, but no pageview data in this period.</p>
            )}
          </div>
        </>
      ) : funnels.length === 0 ? (
        <div style={{ ...ui.card, padding: "40px", textAlign: "center", color: "#8a92a3", fontSize: "13px" }}>
          No funnel traffic recorded in this period.
        </div>
      ) : (
        /* ===== Overzicht: productkiezer + per funnel een kaart met bezoekers per pagina en CTR vanaf pagina 1 ===== */
        <>
          <CheckoutTests tests={abTests} />
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", marginBottom: "14px" }}>
            {[{ key: null, title: "All products", n: funnels.length }, ...groupList].map((g) => {
              const on = (productSel || null) === g.key;
              return (
                <button key={g.key || "all"} onClick={() => pickProduct(g.key)}
                  style={{ display: "flex", alignItems: "center", gap: "8px", padding: g.image ? "5px 12px 5px 5px" : "7px 12px", borderRadius: "999px", cursor: "pointer", fontFamily: "inherit", fontSize: "12.5px", fontWeight: 600,
                    border: `1px solid ${on ? ACCENT : "#e2e6ec"}`, background: on ? "#eef1ff" : "#fff", color: on ? "#2d3fc4" : g.key === "none" ? "#b45309" : "#334155", maxWidth: "320px" }}>
                  {g.image && <img src={g.image} alt="" style={{ width: "26px", height: "26px", borderRadius: "50%", objectFit: "cover", flexShrink: 0 }} />}
                  <span style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{String(g.title).replace(/^Just Jenny™?\s*/i, "")}</span>
                  <span style={{ fontSize: "11px", fontWeight: 700, color: on ? "#2d3fc4" : "#94a3b8" }}>{g.n}</span>
                </button>
              );
            })}
          </div>

          {productSel && (
            <div style={{ ...ui.card, padding: "16px 18px", marginBottom: "14px", display: "flex", alignItems: "center", gap: "14px", flexWrap: "wrap" }}>
              {selGroup?.image ? <img src={selGroup.image} alt="" style={{ width: "48px", height: "48px", borderRadius: "12px", objectFit: "cover", border: "1px solid #eceef2" }} /> : null}
              <div style={{ flex: "1 1 220px", minWidth: 0 }}>
                <div style={{ fontWeight: 800, fontSize: "16px" }}>{selGroup?.title || "Product"}</div>
                <div style={{ fontSize: "12px", color: "#64748b" }}>{shown.length} funnel{shown.length === 1 ? "" : "s"} with traffic in this period</div>
              </div>
              <div style={{ display: "flex", gap: "22px", flexWrap: "wrap" }}>
                {(() => {
                  const u = sum((f) => f.steps[0]?.pvu), o = sum((f) => f.orders);
                  const co = cvRows ? sum((f) => checkoutByKey[f.key]) : null;
                  return [["Visitors", fmtInt(u)], ["Add to cart", fmtInt(sum((f) => f.checkoutClicks))], ...(co != null ? [["Checkouts", fmtInt(co)]] : []), ["Orders", fmtInt(o)], ["Revenue", fmtEur(sum((f) => f.revenue))], ["CVR", pct(o, u)]];
                })().map(([l, v]) => (
                  <div key={l} style={{ textAlign: "right" }}>
                    <div style={{ ...ui.label, fontSize: "10px" }}>{l}</div>
                    <div style={{ fontWeight: 800, fontSize: "15px", fontVariantNumeric: "tabular-nums" }}>{v}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {shown.length === 0 && (
            <div style={{ ...ui.card, padding: "32px", textAlign: "center", color: "#8a92a3", fontSize: "13px", marginBottom: "14px" }}>
              {productSel === "none" ? "All funnels are linked to a product." : 'No funnels with traffic for this product in this period. Pick a longer period, or link a funnel to it via "link product".'}
            </div>
          )}
          {shown.map((f) => (
            <FunnelCard key={f.key} f={f} checkoutReached={cvRows ? checkoutByKey[f.key] || 0 : null} onOpen={() => setSelected(f.key)} products={data.products} onLink={linkProduct} />
          ))}
          <p style={{ fontSize: "11.5px", color: "#94a3b8", margin: "4px 2px 0" }}>
            Page 1 = the page with the most unique visitors in the funnel. CTR from page 1 = unique visitors of that step ÷ unique visitors of page 1.
            {cvRows ? " Checkout reached counts per US (Miami) day." : ""}
            {data.noHostOrders > 0 ? ` +${data.noHostOrders} order${data.noHostOrders === 1 ? "" : "s"} (${fmtEur(data.noHostRevenue)}) without funnel attribution.` : ""}
          </p>
        </>
      )}
    </div>
  );
}
