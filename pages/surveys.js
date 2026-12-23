// pages/surveys.js — Survey-dashboard: alle antwoorden van de post-purchase survey (Ear Care Drops).
// Bron: /api/checkout/survey (Redis: antwoorden per bestelling + tellers per Miami-dag).
// Bovenaan: kerncijfers en de funnel (gezien → vraag 1 … vraag 11 → afgewerkt) voor de gekozen periode.
// Daaronder: per vraag de terugkerende woorden en alle antwoorden (zoeken), en de tabel per klant (open = alle antwoorden).
// Giveaway: "Pick a winner" trekt willekeurig iemand die de survey afwerkte (in de gekozen periode).
import { useEffect, useMemo, useState } from "react";
import { SURVEY_QUESTIONS } from "../components/checkout/EarCareSurvey";

const ui = {
  page: { padding: "28px 36px", background: "#f7f8fa", minHeight: "100vh", fontFamily: "Inter, system-ui, -apple-system, sans-serif", color: "#0f172a" },
  card: { background: "#ffffff", borderRadius: "16px", border: "1px solid #eceef2", boxShadow: "0 1px 2px rgba(15,23,42,0.04)" },
  label: { fontSize: "11px", fontWeight: 600, color: "#8a92a3", textTransform: "uppercase", letterSpacing: "0.7px" },
};
const ACCENT = "#4f6df5";
const MUTED = "#64748b";
const SHORT = ["What's going on", "Struggling with", "Awake at night", "Social moments", "Doctor told", "Cause", "Tried before", "Why now", "Almost stopped", "Gave it a shot", "First change"];
const N = SURVEY_QUESTIONS.length;
const DAY = 86400000;
const etDay = (ms) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));
const fmtDate = (ms) => (ms ? new Date(Number(ms)).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "—");
const pctTxt = (a, b) => (b > 0 ? `${((a / b) * 100).toFixed(1)}%` : "—");
const PRESETS = [{ k: "7", l: "Last 7 days" }, { k: "30", l: "Last 30 days" }, { k: "90", l: "Last 90 days" }, { k: "all", l: "All time" }];

// Antwoorden die om aandacht vragen (vraag 3 e.a.): iemand die aan zelfbeschadiging denkt → persoonlijk opvolgen
const FLAG = /suicid|kill myself|end (it|my life)|take my (own )?life|don'?t want to (live|be here)|want to die|better off dead|self[- ]?harm|no reason to live/i;

const STOP = new Set("i me my myself we our you your he she it its they them their what which who whom this that these those am is are was were be been being have has had having do does did doing a an the and but if or because as until while of at by for with about against between into through during before after above below to from up down in out on off over under again further then once here there when where why how all any both each few more most other some such no nor not only own same so than too very s t can will just don should now i'm im it's its dont can't cant ive i've also get got really much even like one would could ever still back since every lot things thing feel felt make made going go know think told say said way time times day days".split(" "));

function topTerms(texts, n = 12) {
  const c = {};
  for (const t of texts) {
    const words = String(t).toLowerCase().replace(/[^a-z\s']/g, " ").split(/\s+/).filter((w) => w.length > 2 && !STOP.has(w));
    const seen = new Set();
    for (let i = 0; i < words.length; i++) {
      for (const term of [words[i], i + 1 < words.length ? words[i] + " " + words[i + 1] : null]) {
        if (term && !seen.has(term)) { seen.add(term); c[term] = (c[term] || 0) + 1; }
      }
    }
  }
  // tweewoordsgroepen alleen als ze vaker dan één keer voorkomen; dekking = aantal antwoorden met dit woord
  return Object.entries(c).filter(([k, v]) => v > 1 || !k.includes(" ")).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, n);
}

function Kpi({ label, value, sub }) {
  return (
    <div style={{ ...ui.card, padding: "16px 18px", flex: "1 1 160px", minWidth: 0 }}>
      <div style={ui.label}>{label}</div>
      <div style={{ fontSize: "26px", fontWeight: 700, marginTop: "6px" }}>{value}</div>
      {sub && <div style={{ fontSize: "12px", color: MUTED, marginTop: "2px" }}>{sub}</div>}
    </div>
  );
}

function Funnel({ steps }) {
  const [hover, setHover] = useState(null);
  const top = steps[0]?.n || 0;
  return (
    <div style={{ position: "relative" }}>
      <div style={{ display: "flex", alignItems: "flex-end", gap: "6px", height: "220px", paddingTop: "8px" }}>
        {steps.map((s, i) => {
          const h = top ? Math.max(2, (s.n / top) * 200) : 2;
          return (
            <div key={s.k} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} style={{ flex: 1, height: "100%", display: "flex", alignItems: "flex-end", cursor: "default" }}>
              <div style={{ width: "100%", height: h + "px", background: ACCENT, opacity: hover === null || hover === i ? 1 : 0.55, borderRadius: "4px 4px 0 0" }} />
            </div>
          );
        })}
      </div>
      <div style={{ display: "flex", gap: "6px", borderTop: "1px solid #e5e7eb", paddingTop: "8px" }}>
        {steps.map((s) => (
          <div key={s.k} style={{ flex: 1, textAlign: "center", minWidth: 0 }}>
            <div style={{ fontSize: "12px", fontWeight: 700 }}>{top ? `${Math.round((s.n / top) * 100)}%` : "—"}</div>
            <div style={{ fontSize: "10.5px", color: MUTED, marginTop: "2px", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }} title={s.title}>{s.label}</div>
          </div>
        ))}
      </div>
      {hover !== null && steps[hover] && (
        <div style={{ position: "absolute", top: 0, left: `min(calc(${(hover / steps.length) * 100}% + 10px), calc(100% - 240px))`, width: "230px", background: "#fff", border: "1px solid #e5e7eb", borderRadius: "10px", padding: "10px 12px", boxShadow: "0 8px 24px rgba(15,23,42,.12)", fontSize: "12.5px", lineHeight: 1.5, pointerEvents: "none" }}>
          <div style={{ fontWeight: 700 }}>{steps[hover].title}</div>
          <div>{steps[hover].n.toLocaleString()} people · {pctTxt(steps[hover].n, top)} of views</div>
          {hover > 0 && <div style={{ color: MUTED }}>{pctTxt(steps[hover].n, steps[hover - 1].n)} of the step before</div>}
        </div>
      )}
    </div>
  );
}

export default function Surveys() {
  const [data, setData] = useState(null);
  const [err, setErr] = useState("");
  const [range, setRange] = useState("30");
  const [qi, setQi] = useState(0);
  const [search, setSearch] = useState("");
  const [onlyDone, setOnlyDone] = useState(false);
  const [open, setOpen] = useState(null);
  const [winner, setWinner] = useState(null);

  const load = () => {
    setErr("");
    fetch("/api/checkout/survey?p=earcare").then((r) => r.json()).then((r) => { if (!r.ok) throw new Error(r.error || "Could not load"); setData(r); }).catch((e) => setErr(e.message));
  };
  useEffect(load, []);

  const fromDay = range === "all" ? "0000-00-00" : etDay(Date.now() - (Number(range) - 1) * DAY);

  const responses = useMemo(() => (data?.responses || []).filter((r) => etDay(Number(r.viewedAt || r.startedAt || r.updatedAt || 0)) >= fromDay), [data, fromDay]);

  const funnel = useMemo(() => {
    const sum = {};
    for (const [d, o] of Object.entries(data?.daily || {})) if (d >= fromDay) for (const [k, v] of Object.entries(o)) sum[k] = (sum[k] || 0) + v;
    return [
      { k: "view", label: "Viewed", title: "Saw the survey", n: sum.view || 0 },
      ...SURVEY_QUESTIONS.map((q, i) => ({ k: `q${i + 1}`, label: `Q${i + 1}`, title: `Q${i + 1} · ${q}`, n: sum[`q${i + 1}`] || 0 })),
      { k: "done", label: "Finished", title: "Finished the survey", n: sum.done || 0 },
    ];
  }, [data, fromDay]);

  const views = funnel[0].n, started = funnel[1].n, finished = funnel[funnel.length - 1].n;
  const answeredCounts = SURVEY_QUESTIONS.map((_, i) => responses.filter((r) => r[`q${i + 1}`]).length);
  const avgAnswers = responses.length ? (responses.reduce((a, r) => a + Number(r.answered || 0), 0) / responses.length).toFixed(1) : "—";
  const worst = funnel.slice(1).reduce((w, s, i) => { const prev = funnel[i].n; const drop = prev ? 1 - s.n / prev : 0; return drop > w.drop ? { drop, step: s, prev: funnel[i] } : w; }, { drop: 0 });

  const qAnswers = useMemo(() => responses.filter((r) => r[`q${qi + 1}`]).map((r) => ({ r, a: r[`q${qi + 1}`] })), [responses, qi]);
  const terms = useMemo(() => topTerms(qAnswers.map((x) => x.a)), [qAnswers]);
  const shown = qAnswers.filter((x) => !search || x.a.toLowerCase().includes(search.toLowerCase()));
  const flagged = responses.filter((r) => SURVEY_QUESTIONS.some((_, i) => FLAG.test(r[`q${i + 1}`] || "")));
  const tableRows = responses.filter((r) => !onlyDone || r.doneAt);
  const finishers = responses.filter((r) => r.doneAt && r.email);

  const drawWinner = () => { if (!finishers.length) return; setWinner(finishers[Math.floor(Math.random() * finishers.length)]); };
  const btn = (active) => ({ padding: "8px 12px", borderRadius: "9px", border: `1px solid ${active ? ACCENT : "#e2e6ec"}`, background: active ? "#eef1fe" : "#fff", color: active ? ACCENT : "#334155", fontSize: "13px", fontWeight: 600, cursor: "pointer", fontFamily: "inherit" });
  const hl = (text) => {
    if (!search) return text;
    const i = text.toLowerCase().indexOf(search.toLowerCase());
    if (i < 0) return text;
    return <>{text.slice(0, i)}<mark style={{ background: "#fde68a", padding: 0 }}>{text.slice(i, i + search.length)}</mark>{text.slice(i + search.length)}</>;
  };

  return (
    <div style={ui.page}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", gap: "16px", flexWrap: "wrap" }}>
        <div>
          <div style={{ ...ui.label, color: "#b45309" }}>Post-purchase survey · Ear Care Drops</div>
          <h1 style={{ margin: "6px 0 0", fontSize: "26px", fontWeight: 700 }}>What our buyers tell us</h1>
        </div>
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          {PRESETS.map((p) => <button key={p.k} type="button" style={btn(range === p.k)} onClick={() => setRange(p.k)}>{p.l}</button>)}
          <button type="button" style={btn(false)} onClick={load}>Refresh</button>
          <a href="/api/checkout/survey?p=earcare&csv=1" style={{ ...btn(false), textDecoration: "none" }}>Download CSV</a>
        </div>
      </div>

      {err && <div style={{ ...ui.card, padding: "16px", marginTop: "20px", color: "#b91c1c" }}>{err}</div>}
      {!data && !err && <div style={{ ...ui.card, padding: "16px", marginTop: "20px", color: MUTED }}>Loading answers…</div>}

      {data && (
        <>
          <p style={{ fontSize: "15px", lineHeight: 1.6, color: "#334155", maxWidth: "900px", margin: "14px 0 0" }}>
            {views ? <><b>{views.toLocaleString()}</b> buyers saw the survey, <b>{pctTxt(started, views)}</b> gave a first answer and <b>{pctTxt(finished, views)}</b> finished all {N} questions.{worst.step && worst.drop > 0 ? <> The biggest drop is at <b>{worst.step.label}</b> ({Math.round(worst.drop * 100)}% stop there).</> : null}</> : "No survey views in this period yet. The first answers come in with the next Ear Care order."}
          </p>

          <div style={{ display: "flex", gap: "12px", flexWrap: "wrap", marginTop: "18px" }}>
            <Kpi label="Saw the survey" value={views.toLocaleString()} />
            <Kpi label="Started" value={started.toLocaleString()} sub={`${pctTxt(started, views)} of views`} />
            <Kpi label="Finished" value={finished.toLocaleString()} sub={`${pctTxt(finished, views)} completion`} />
            <Kpi label="Avg. answers" value={avgAnswers} sub={`of ${N} per person`} />
            <Kpi label="Giveaway entries" value={finishers.length.toLocaleString()} sub="finished, with email" />
          </div>

          {flagged.length > 0 && (
            <div style={{ ...ui.card, padding: "14px 18px", marginTop: "14px", borderColor: "#fecaca", background: "#fef2f2", fontSize: "14px", lineHeight: 1.5 }}>
              <b style={{ color: "#b91c1c" }}>{flagged.length} answer{flagged.length > 1 ? "s" : ""} need a personal follow-up.</b> Someone mentions thoughts of not wanting to live. Please contact them personally: {flagged.map((r) => r.email || r.order || r.sub).join(", ")}
            </div>
          )}

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(420px, 1fr))", gap: "16px", marginTop: "16px" }}>
            <div style={{ ...ui.card, padding: "20px 22px" }}>
              <div style={{ fontSize: "16px", fontWeight: 700 }}>Survey funnel</div>
              <div style={{ fontSize: "13px", color: MUTED, margin: "4px 0 14px" }}>People still in at each question, as a share of everyone who saw it. Hover a bar.</div>
              <Funnel steps={funnel} />
            </div>
            <div style={{ ...ui.card, padding: "20px 22px" }}>
              <div style={{ fontSize: "16px", fontWeight: 700 }}>Answers per question</div>
              <div style={{ fontSize: "13px", color: MUTED, margin: "4px 0 12px" }}>How many people answered each question in this period. Click one to read the answers.</div>
              {SURVEY_QUESTIONS.map((q, i) => {
                const max = Math.max(1, ...answeredCounts);
                return (
                  <button key={i} type="button" onClick={() => { setQi(i); setSearch(""); }} style={{ display: "grid", gridTemplateColumns: "150px 1fr 40px", alignItems: "center", gap: "10px", width: "100%", border: 0, background: qi === i ? "#f1f4ff" : "transparent", borderRadius: "8px", padding: "5px 8px", cursor: "pointer", fontFamily: "inherit", textAlign: "left" }}>
                    <span style={{ fontSize: "13px", fontWeight: qi === i ? 700 : 500, color: "#1e293b", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }} title={q}>Q{i + 1} · {SHORT[i]}</span>
                    <span style={{ height: "8px", borderRadius: "4px", background: "#eef0f4", overflow: "hidden" }}><span style={{ display: "block", height: "8px", width: `${(answeredCounts[i] / max) * 100}%`, background: ACCENT, borderRadius: "4px" }} /></span>
                    <span style={{ fontSize: "13px", fontWeight: 700, textAlign: "right" }}>{answeredCounts[i]}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div style={{ ...ui.card, padding: "20px 22px", marginTop: "16px" }}>
            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
              {SURVEY_QUESTIONS.map((_, i) => <button key={i} type="button" style={btn(qi === i)} onClick={() => { setQi(i); setSearch(""); }}>Q{i + 1}</button>)}
            </div>
            <h2 style={{ margin: "16px 0 4px", fontSize: "19px", fontWeight: 700, lineHeight: 1.35 }}>{SURVEY_QUESTIONS[qi]}</h2>
            <div style={{ fontSize: "13px", color: MUTED }}>{qAnswers.length} answer{qAnswers.length === 1 ? "" : "s"} in this period</div>

            {terms.length > 0 && (
              <div style={{ marginTop: "14px" }}>
                <div style={ui.label}>Words that come back</div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", marginTop: "8px" }}>
                  {terms.map(([t, n]) => (
                    <button key={t} type="button" onClick={() => setSearch(t)} style={{ border: "1px solid #e2e6ec", background: search === t ? "#eef1fe" : "#fff", borderRadius: "999px", padding: "5px 11px", fontSize: "12.5px", cursor: "pointer", fontFamily: "inherit", color: "#1e293b" }}>
                      {t} <b style={{ color: MUTED, fontWeight: 600 }}>{n} · {Math.round((n / Math.max(1, qAnswers.length)) * 100)}%</b>
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div style={{ display: "flex", gap: "10px", alignItems: "center", marginTop: "16px" }}>
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search in the answers…" aria-label="Search in the answers" style={{ flex: 1, maxWidth: "420px", padding: "9px 12px", border: "1px solid #e2e6ec", borderRadius: "9px", fontSize: "14px", fontFamily: "inherit" }} />
              {search && <button type="button" style={btn(false)} onClick={() => setSearch("")}>Clear</button>}
              <span style={{ fontSize: "13px", color: MUTED }}>{shown.length} shown</span>
            </div>

            <div style={{ marginTop: "12px", display: "flex", flexDirection: "column", gap: "8px", maxHeight: "520px", overflowY: "auto" }}>
              {shown.length === 0 && <div style={{ color: MUTED, fontSize: "14px", padding: "12px 0" }}>No answers yet.</div>}
              {shown.map(({ r, a }) => (
                <div key={r.sub} style={{ border: `1px solid ${FLAG.test(a) ? "#fecaca" : "#eef0f4"}`, background: FLAG.test(a) ? "#fef2f2" : "#fbfbfc", borderRadius: "12px", padding: "12px 14px" }}>
                  <div style={{ fontSize: "14.5px", lineHeight: 1.55, whiteSpace: "pre-wrap" }}>{hl(a)}</div>
                  <div style={{ fontSize: "12px", color: MUTED, marginTop: "6px" }}>{r.order || "—"} · {r.email || "no email"} · {fmtDate(r.updatedAt)}</div>
                </div>
              ))}
            </div>
          </div>

          <div style={{ ...ui.card, padding: "20px 22px", marginTop: "16px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "12px", flexWrap: "wrap" }}>
              <div>
                <div style={{ fontSize: "16px", fontWeight: 700 }}>All respondents</div>
                <div style={{ fontSize: "13px", color: MUTED, marginTop: "2px" }}>Click a row to read all of their answers.</div>
              </div>
              <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
                <label style={{ fontSize: "13px", display: "flex", gap: "6px", alignItems: "center", cursor: "pointer" }}><input type="checkbox" checked={onlyDone} onChange={(e) => setOnlyDone(e.target.checked)} />Finished only</label>
                <button type="button" style={{ ...btn(true), opacity: finishers.length ? 1 : 0.5 }} disabled={!finishers.length} onClick={drawWinner}>Pick a giveaway winner</button>
              </div>
            </div>
            {winner && (
              <div style={{ marginTop: "12px", padding: "12px 14px", borderRadius: "12px", background: "#ecfdf3", border: "1px solid #bbf7d0", fontSize: "14px" }}>
                Random winner from {finishers.length} entr{finishers.length === 1 ? "y" : "ies"} in this period: <b>{winner.email}</b> ({winner.order || "no order no."}). Draw again to pick someone else.
              </div>
            )}
            <div style={{ overflowX: "auto", marginTop: "12px" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "13.5px" }}>
                <thead>
                  <tr style={{ textAlign: "left", color: MUTED }}>
                    {["Date", "Order", "Email", "Answered", "Status"].map((h) => <th key={h} style={{ ...ui.label, padding: "8px 10px", borderBottom: "1px solid #eceef2" }}>{h}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {tableRows.length === 0 && <tr><td colSpan={5} style={{ padding: "14px 10px", color: MUTED }}>No respondents in this period yet.</td></tr>}
                  {tableRows.map((r) => (
                    <FragmentRow key={r.sub} r={r} open={open === r.sub} onToggle={() => setOpen(open === r.sub ? null : r.sub)} />
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function FragmentRow({ r, open, onToggle }) {
  const td = { padding: "10px", borderBottom: "1px solid #f1f2f5", verticalAlign: "top" };
  return (
    <>
      <tr onClick={onToggle} style={{ cursor: "pointer", background: open ? "#f8faff" : "transparent" }}>
        <td style={td}>{fmtDate(r.startedAt || r.viewedAt)}</td>
        <td style={td}>{r.order || "—"}</td>
        <td style={{ ...td, wordBreak: "break-all" }}>{r.email || "—"}</td>
        <td style={td}>{r.answered || 0} / {N}</td>
        <td style={td}><span style={{ padding: "3px 9px", borderRadius: "999px", fontSize: "12px", fontWeight: 600, background: r.doneAt ? "#ecfdf3" : "#f1f5f9", color: r.doneAt ? "#15803d" : MUTED }}>{r.doneAt ? "Finished" : r.answered ? "Stopped" : "Only viewed"}</span></td>
      </tr>
      {open && (
        <tr>
          <td colSpan={5} style={{ padding: "4px 10px 16px", background: "#f8faff", borderBottom: "1px solid #eceef2" }}>
            {SURVEY_QUESTIONS.map((q, i) => (
              <div key={i} style={{ padding: "8px 0", borderTop: i ? "1px solid #eef0f4" : 0 }}>
                <div style={{ fontSize: "12.5px", fontWeight: 700, color: "#334155" }}>Q{i + 1} · {q}</div>
                <div style={{ fontSize: "14px", lineHeight: 1.55, marginTop: "3px", whiteSpace: "pre-wrap", color: r[`q${i + 1}`] ? (FLAG.test(r[`q${i + 1}`]) ? "#b91c1c" : "#0f172a") : "#94a3b8" }}>{r[`q${i + 1}`] || "No answer"}</div>
              </div>
            ))}
          </td>
        </tr>
      )}
    </>
  );
}
