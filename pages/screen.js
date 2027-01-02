// pages/screen.js — Ochtendscherm: de cijfers van vandaag (Miami-tijd) in één oogopslag, live bijgewerkt.
// Bedoeld als schermbeveiliging: open /screen?k=<geheime link-code> (zonder login, zonder menu).
// Bron: /api/screen. Ververst elke minuut; valt een verversing uit, dan blijven de laatste cijfers staan.
import React, { useEffect, useRef, useState } from "react";
import Head from "next/head";

const TZ = "America/New_York";
const money = (v) => { const n = Math.round(Number(v) || 0); return (n < 0 ? "−$" : "$") + Math.abs(n).toLocaleString("en-US"); };
const signed = (v) => { const n = Math.round(Number(v) || 0); return (n < 0 ? "−$" : "+$") + Math.abs(n).toLocaleString("en-US"); };
const pct = (v) => (v == null ? "—" : `${Math.round(v * 100)}%`);
const dayLabel = (ymd) => (ymd ? new Date(`${ymd}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }) : "");
const GREEN = "#4ade80", RED = "#f87171", AMBER = "#fbbf24", MUTED = "#8fa0b5";

const css = `
html,body,#__next{height:100%;margin:0;background:#070a0e}
*{box-sizing:border-box}
.scr{height:100vh;width:100vw;overflow:hidden;background:radial-gradient(120% 90% at 20% 0%,#16202c 0%,#0b1016 55%,#070a0e 100%);color:#e9eef5;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Inter,Roboto,Helvetica,Arial,sans-serif;font-variant-numeric:tabular-nums;display:flex;align-items:center;justify-content:center;cursor:default}
.stage{container-type:inline-size;width:min(100vw,160vh);aspect-ratio:16/10;position:relative}
.in{position:absolute;inset:0;padding:3.6cqw 4.4cqw 3cqw;display:flex;flex-direction:column}
.top{display:flex;justify-content:space-between;align-items:flex-start}
.brand{font-size:1.15cqw;letter-spacing:.32cqw;font-weight:700;color:${MUTED}}
.period{font-size:1.75cqw;font-weight:600;margin-top:.7cqw}
.period span{color:${MUTED};font-weight:500}
.live{display:inline-block;width:.75cqw;height:.75cqw;border-radius:50%;background:${GREEN};margin-left:.9cqw;vertical-align:middle;animation:pulse 2.4s ease-in-out infinite}
.live.off{background:${AMBER};animation:none}
@keyframes pulse{0%,100%{opacity:1}50%{opacity:.25}}
.clock{text-align:right}
.clock b{display:block;font-size:3.5cqw;font-weight:300;line-height:1;letter-spacing:-.05cqw}
.clock i{font-style:normal;font-size:1.1cqw;color:${MUTED};display:block;margin-top:.55cqw}
.hero{margin-top:3.4cqw;display:flex;align-items:flex-end;gap:3cqw}
.hero .lab{font-size:1.15cqw;letter-spacing:.22cqw;font-weight:700;color:${MUTED};text-transform:uppercase}
.hero .num{font-size:10.5cqw;line-height:.95;font-weight:700;letter-spacing:-.35cqw;margin-top:.9cqw}
.hero .sub{font-size:1.5cqw;color:#b9c5d4;margin-bottom:1.1cqw;line-height:1.5}
.rows{margin-top:auto;display:grid;gap:1.5cqw}
.row{background:rgba(255,255,255,.045);border:1px solid rgba(255,255,255,.07);border-radius:1.3cqw;padding:1.7cqw 2.1cqw 1.8cqw}
.rl{font-size:1cqw;letter-spacing:.22cqw;font-weight:700;color:${MUTED};text-transform:uppercase;margin-bottom:1.1cqw}
.cells{display:flex;align-items:flex-end}
.cell{flex:1;min-width:0}
.k{font-size:1.1cqw;color:#9aa9bc;margin-bottom:.35cqw}
.v{font-size:3.05cqw;font-weight:600;letter-spacing:-.06cqw;line-height:1.05;white-space:nowrap}
.v small{font-size:1.5cqw;color:${MUTED};font-weight:500}
.s{font-size:1cqw;color:#7f8ea3;margin-top:.35cqw;white-space:nowrap}
.op{flex:0 0 2.6cqw;font-size:2.2cqw;color:#55657a;text-align:center;padding-bottom:1.6cqw;font-weight:300}
.foot{margin-top:1.6cqw;display:flex;justify-content:space-between;align-items:center;font-size:1.12cqw;color:${MUTED}}
.foot b{color:#d6deea;font-weight:600}
.foot .t{letter-spacing:.18cqw;font-weight:700;text-transform:uppercase;font-size:.95cqw;margin-right:1.2cqw}
.foot .i{margin-right:1.6cqw}
.msg{font-size:1.6cqw;color:#b9c5d4;margin:auto;text-align:center;line-height:1.6;max-width:60cqw}
.setup{position:fixed;right:18px;bottom:16px;display:flex;gap:8px;align-items:center;font:13px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:#c9d3e0;opacity:.0;transition:opacity .2s}
.scr:hover .setup{opacity:1}
.setup button{background:#1d2a3a;color:#e9eef5;border:1px solid #2f4056;border-radius:8px;padding:8px 12px;font:inherit;cursor:pointer}
.setup input{width:340px;background:#0f1620;color:#e9eef5;border:1px solid #2f4056;border-radius:8px;padding:8px 10px;font:inherit}
`;

export default function Screen() {
  const [d, setD] = useState(null);
  const [err, setErr] = useState("");
  const [ok, setOk] = useState(true); // laatste verversing gelukt?
  const [now, setNow] = useState(null);
  const [link, setLink] = useState("");
  const timer = useRef(null);

  useEffect(() => { const t = () => setNow(new Date()); t(); const i = setInterval(t, 1000); return () => clearInterval(i); }, []);
  useEffect(() => {
    const k = new URLSearchParams(window.location.search).get("k") || "";
    let stop = false, have = false, refreshing = false;
    const url = (extra) => `/api/screen?${[k ? `k=${encodeURIComponent(k)}` : "", extra].filter(Boolean).join("&")}`;
    const get = (extra) => fetch(url(extra)).then((r) => r.text().then((txt) => { let j = null; try { j = JSON.parse(txt); } catch {} return { status: r.status, j }; }));
    // Abonnementen (Stripe/PayPal) opnieuw ophalen duurt lang → apart, op de achtergrond; het scherm toont intussen de vorige stand
    const refreshSubs = () => {
      if (refreshing || stop) return;
      refreshing = true;
      get("refresh=1").then(({ j }) => { if (!stop && j && j.success) { have = true; setD(j); setErr(""); setOk(true); } }).catch(() => {}).finally(() => { refreshing = false; });
    };
    const load = () => get("")
      .then(({ status, j }) => {
        if (stop) return;
        if (j && j.success) { have = true; setD(j); setErr(""); setOk(!j.stale); if (j.subscriptionsStale) refreshSubs(); }
        else { setOk(false); if (status === 401) setErr("noaccess"); else if (!have) setErr((j && j.error) || `server answered ${status}`); }
      })
      .catch((e) => { if (!stop) { setOk(false); if (!have) setErr(e.message || "no connection"); } })
      .finally(() => { if (!stop) timer.current = setTimeout(load, have ? 60000 : 15000); });
    load();
    return () => { stop = true; clearTimeout(timer.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const makeLink = () => fetch("/api/screen", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "link" }) }).then((r) => r.json()).then((j) => { if (j.success) setLink(j.url); });

  const t = d?.today, y = d?.yesterday;
  const fe = t?.frontEnd, rb = t?.rebills;
  const clock = now ? now.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }) : "";
  const miami = now ? now.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: TZ }) : "";
  const today = now ? now.toLocaleDateString("en-US", { weekday: "short", day: "numeric", month: "short" }) : "";
  const col = (v) => (v < 0 ? RED : GREEN);
  const upd = d?.updatedAt ? new Date(d.updatedAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }) : "";
  const vs = t?.vsYesterdaySameTime;

  return (
    <div className="scr">
      <Head><title>Just Jenny · Today</title><meta name="robots" content="noindex" /><meta name="viewport" content="width=device-width,initial-scale=1" /></Head>
      <style dangerouslySetInnerHTML={{ __html: css }} />
      <div className="stage"><div className="in">
        <div className="top">
          <div>
            <div className="brand">JUST JENNY</div>
            <div className="period">Today <span>· {t ? dayLabel(t.label) : ""} · Miami time {miami}</span><i className={`live${ok ? "" : " off"}`} /></div>
          </div>
          <div className="clock"><b>{clock}</b><i>{today}</i></div>
        </div>

        {!t ? (
          <div className="msg">{err === "noaccess" ? "This link is not valid (anymore). Open the screen from the dashboard to create a new link." : err ? `Could not load the numbers: ${err}` : "Loading today's numbers…"}</div>
        ) : (
          <>
            <div className="hero">
              <div>
                <div className="lab">Net profit · front end + rebills</div>
                <div className="num" style={{ color: col(t.netProfit) }}>{money(t.netProfit)}</div>
              </div>
              <div className="sub">
                {pct(t.margin)} of {money(t.revenue)} revenue<br />
                {vs ? <><b style={{ color: col(vs.diff), fontWeight: 600 }}>{signed(vs.diff)}</b> revenue vs yesterday at this time</> : null}
              </div>
            </div>

            <div className="rows">
              <div className="row">
                <div className="rl">Front end</div>
                <div className="cells">
                  <div className="cell"><div className="k">Revenue</div><div className="v">{money(fe.revenue)}</div><div className="s">{fe.orders} order{fe.orders === 1 ? "" : "s"}</div></div>
                  <div className="op">−</div>
                  <div className="cell"><div className="k">Ad spend</div><div className="v">{money(fe.adSpend)}</div><div className="s">{fe.roas == null ? "no spend yet" : `ROAS ${fe.roas.toFixed(2)}`}</div></div>
                  <div className="op">−</div>
                  <div className="cell"><div className="k">COGS</div><div className="v">{money(fe.cogs)}</div><div className="s">+ {money(fe.fees)} payment fees</div></div>
                  <div className="op">=</div>
                  <div className="cell"><div className="k">Front-end profit</div><div className="v" style={{ color: col(fe.profit) }}>{money(fe.profit)}</div><div className="s">{pct(fe.margin)} margin</div></div>
                </div>
              </div>
              <div className="row">
                <div className="rl">Subscriptions{rb.ok ? "" : " · not available right now"}</div>
                <div className="cells">
                  <div className="cell"><div className="k">Rebills paid</div><div className="v">{rb.paid}{rb.open ? <small> · {rb.open} to go</small> : null}</div><div className="s" style={rb.failed ? { color: AMBER } : null}>{rb.failed} failed</div></div>
                  <div className="op" />
                  <div className="cell"><div className="k">Rebill cash</div><div className="v">{money(rb.cash)}</div><div className="s">collected</div></div>
                  <div className="op" />
                  <div className="cell"><div className="k">Rebill profit</div><div className="v" style={{ color: col(rb.profit) }}>{money(rb.profit)}</div><div className="s">after product + fees</div></div>
                  <div className="op" />
                  <div className="cell"><div className="k">New subscribers</div><div className="v">{rb.newSubscribers}</div><div className="s">today</div></div>
                </div>
              </div>
            </div>

            <div className="foot">
              <div>
                <span className="t">Yesterday</span>
                <span className="i">Revenue <b>{money(y.revenue)}</b></span>
                <span className="i">Ad spend <b>{money(y.frontEnd.adSpend)}</b></span>
                <span className="i">Net profit <b style={{ color: col(y.netProfit) }}>{money(y.netProfit)}</b></span>
                <span className="i">Rebills <b>{y.rebills.paid}</b></span>
                <span className="i">New subscribers <b>{y.rebills.newSubscribers}</b></span>
              </div>
              <div>{ok ? `Updated ${upd}` : `Last update ${upd} · retrying`}</div>
            </div>
          </>
        )}
      </div></div>

      {d?.staff && typeof window !== "undefined" && !new URLSearchParams(window.location.search).get("k") ? (
        <div className="setup">
          {link ? <input readOnly value={link} onFocus={(e) => e.target.select()} /> : null}
          <button onClick={makeLink}>{link ? "New link" : "Create screensaver link"}</button>
        </div>
      ) : null}
    </div>
  );
}
