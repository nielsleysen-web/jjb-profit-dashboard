// components/checkout/EarCareSurvey.js — survey direct na een Ear Care-aankoop (bedankpagina, pages/checkout/thanks.js).
// Design: canvas "Ear Care post-purchase survey" (B2 + desktopversie, 23 dec 2026).
// 11 open vragen, 2 tussenschermen (na vraag 3 en 8), eindpagina. Elk antwoord wordt meteen bewaard (POST /api/checkout/survey),
// dus wie halverwege stopt, telt toch mee. Eén keer per bestelling (localStorage jj_svy_<sub>).
import { useEffect, useRef, useState } from "react";
import Head from "next/head";

export const SURVEY_QUESTIONS = [
  "In your own words, what's going on with your ears or tinnitus right now?",
  "What do you find yourself struggling with because of it, like sleeping, having normal conversations, being in a silent room?",
  "When you lie awake at night because of your tinnitus, what's the worst thing running through your mind?",
  "Has your tinnitus ever made you hold back to participate in social moments? Tell me when and why.",
  "What has your doctor told you about your tinnitus, and how did that make you feel?",
  "What do you believe actually caused this to happen to you?",
  "What had you already tried before this, and why did it let you down?",
  "What made you finally decide to do something about it now, instead of waiting longer?",
  "Be honest with me: what almost stopped you from ordering this?",
  "What made you decide to give it a shot anyway?",
  "If this works the way you're hoping, what's the first thing that would change for you?",
];
const N = SURVEY_QUESTIONS.length;
// stappen: vraag-index of tussenscherm; daarna de eindpagina
const FLOW = [0, 1, 2, "r1", 3, 4, 5, 6, 7, "r2", 8, 9, 10];
// voortgangsbalk loopt bewust iets voor op de echte stand (Niels, 23/12)
const barPct = (qi) => Math.min(100, Math.round(8 + 92 * (1 - Math.pow(1 - (qi + 1) / N, 1.5))));

const css = `
.svy{position:fixed;inset:0;z-index:1000;background:#FBF7EF;overflow-y:auto;-webkit-overflow-scrolling:touch;font-family:Montserrat,Arial,Helvetica,sans-serif;color:#2C3A40}
.svy *{box-sizing:border-box}
.svy-in{min-height:100%;display:flex;flex-direction:column}
.svy-side{display:none;background:#153C2C;padding:30px 22px 26px;flex-direction:column;gap:12px}
.svy.is-start .svy-side{display:flex}
.svy-logo{display:none;margin:0;font-size:16px;font-weight:800;letter-spacing:.22em;color:#E07A4B}
.svy-head{display:flex;flex-direction:column;gap:12px}
.svy-h1{margin:0;font-size:26px;line-height:1.2;font-weight:800;color:#fff}
.svy-sub{margin:0;font-size:15px;line-height:1.5;color:#DCE7DE}
.svy-time{display:flex;gap:8px;align-items:center;font-size:12px;font-weight:600;color:#F1DFC0}
.svy-sprog{display:none}
.svy-main{flex:1;display:flex;flex-direction:column}
.svy-top{display:flex;justify-content:space-between;align-items:center;padding:18px 20px 0}
.svy-link{border:0;background:none;font:600 14px Montserrat,Arial,sans-serif;color:#5E676D;min-height:44px;display:flex;align-items:center;gap:6px;cursor:pointer;padding:0}
.svy-count{font-size:13px;font-weight:700;color:#5E676D}
.svy-bar{margin:6px 20px 0;height:6px;border-radius:3px;background:#E5DAC4;overflow:hidden}
.svy.is-start .svy-bar{margin-top:22px}
.svy-bar i{display:block;height:6px;border-radius:3px;background:#1F4D36;transition:width .4s ease}
.svy-body{padding:24px 20px 28px;display:flex;flex-direction:column;gap:12px;width:100%;max-width:560px}
.svy-q{font-size:21px;line-height:1.3;font-weight:800;color:#1F4D36}
.svy-ta{display:block;width:100%;min-height:132px;margin-top:6px;padding:14px 16px;border:2px solid #E5DAC4;border-radius:14px;background:#fff;font:500 16px/1.5 Montserrat,Arial,sans-serif;color:#2C3A40;resize:vertical;outline:none}
.svy-ta:focus{border-color:#1F4D36}
.svy-row{display:flex;align-items:center;gap:18px}
.svy-row .svy-link{display:none}
.svy-btn{width:100%;min-height:54px;border:0;border-radius:12px;background:#1F4D36;color:#fff;font:800 16px Montserrat,Arial,sans-serif;cursor:pointer}
.svy-btn:disabled{background:#9FB3A8;cursor:default}
.svy-note{margin:0;font-size:12px;color:#5E676D;text-align:center}
.svy-mid{flex:1;display:flex;flex-direction:column;justify-content:center;gap:18px;padding:28px 24px;width:100%;max-width:520px}
.svy-ico{width:64px;height:64px;border-radius:32px;display:grid;place-items:center}
.svy-kick{margin:0;font-size:12px;font-weight:800;letter-spacing:.1em;color:#9A6B3C}
.svy-h2{margin:0;font-size:26px;line-height:1.2;font-weight:800;color:#1F4D36}
.svy-p{margin:0;font-size:16px;line-height:1.55}
.svy-card{background:#fff;border:1.5px solid #E5DAC4;border-radius:16px;padding:18px 18px 18px 20px;display:flex;gap:14px;align-items:flex-start}
.svy-done{align-items:center;text-align:center}
.svy-pill{background:#F1DFC0;color:#153C2C;font-size:11px;font-weight:800;letter-spacing:.1em;padding:6px 12px;border-radius:999px}
.svy-x{position:fixed;top:10px;right:10px;z-index:1001;width:40px;height:40px;border:0;border-radius:20px;background:rgba(255,255,255,.85);display:grid;place-items:center;cursor:pointer}
@media (min-width:900px){
  .svy-in{flex-direction:row;min-height:100vh}
  .svy-side,.svy.is-start .svy-side{display:flex;width:440px;flex:none;padding:48px;gap:18px;position:sticky;top:0;height:100vh}
  .svy-logo{display:block}
  .svy-head{margin-top:70px;display:flex;flex-direction:column;gap:16px}
  .svy-h1{font-size:40px;line-height:1.12}
  .svy-sub{font-size:17px;line-height:1.55}
  .svy-time{font-size:13px}
  .svy-sprog{display:flex;flex-direction:column;gap:10px;margin-top:auto}
  .svy-sprog div:first-child{display:flex;justify-content:space-between;font-size:13px;font-weight:700;color:#DCE7DE}
  .svy-sprog .t{height:8px;border-radius:4px;background:rgba(245,238,223,.2);overflow:hidden}
  .svy-sprog .t i{display:block;height:8px;border-radius:4px;background:#F1DFC0;transition:width .4s ease}
  .svy-main{align-items:center;justify-content:center;padding:40px}
  .svy-top,.svy-bar{display:none}
  .svy-q{font-size:30px;line-height:1.25}
  .svy-ta{min-height:170px;font-size:17px}
  .svy-row .svy-link{display:flex}
  .svy-btn.go{width:auto;min-width:200px;padding:0 28px;margin-left:auto}
  .svy-note{text-align:left;font-size:13px}
  .svy-mid{flex:none;padding:0}
}
`;

const Check = ({ size = 30 }) => (<svg width={size} height={size * 0.8} viewBox="0 0 18 14" aria-hidden="true"><path d="M1.5 7.5L6.5 12L16.5 2" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>);
const Clock = ({ c = "#F1DFC0", s = 14 }) => (<svg width={s} height={s} viewBox="0 0 14 14" aria-hidden="true"><circle cx="7" cy="7" r="6" fill="none" stroke={c} strokeWidth="1.6" /><path d="M7 3.8V7L9.2 8.4" fill="none" stroke={c} strokeWidth="1.6" strokeLinecap="round" /></svg>);

export default function EarCareSurvey({ sub, order, email, onClose, doneLabel = "Back to my order" }) {
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState([]);
  const taRef = useRef(null);
  const key = `jj_svy_${sub || "preview"}`;

  const send = (body) => {
    if (!sub) return; // voorbeeld zonder echte bestelling: niets bewaren
    try {
      fetch("/api/checkout/survey", { method: "POST", headers: { "Content-Type": "application/json" }, keepalive: true, body: JSON.stringify({ p: "earcare", sub, order, email, ...body }) }).catch(() => {});
    } catch {}
  };

  useEffect(() => { send({ ev: "view" }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { try { taRef.current?.focus({ preventScroll: true }); } catch {} }, [step]);

  const f = FLOW[step];
  const done = step >= FLOW.length;
  const isQ = typeof f === "number";
  const qi = done ? N - 1 : isQ ? f : f === "r1" ? 2 : 7;
  const answer = (isQ && answers[qi]) || "";
  const pct = done ? 100 : barPct(qi);

  const next = () => {
    if (isQ) {
      if (!answer.trim()) return;
      send({ ev: "answer", qi, a: answer.trim() });
      if (step === FLOW.length - 1) { send({ ev: "done" }); try { localStorage.setItem(key, "done"); } catch {} }
    }
    setStep(step + 1);
    try { document.querySelector(".svy")?.scrollTo(0, 0); } catch {}
  };
  const back = () => setStep(Math.max(0, step - 1));
  const close = () => { try { if (!done) localStorage.setItem(key, "closed"); } catch {} onClose && onClose(); };

  return (
    <div className={"svy" + (step === 0 ? " is-start" : "")} role="dialog" aria-modal="true" aria-label="Survey">
      <Head><link href="https://fonts.googleapis.com/css2?family=Montserrat:wght@500;600;700;800&display=swap" rel="stylesheet" /></Head>
      <style dangerouslySetInnerHTML={{ __html: css }} />
      <button type="button" className="svy-x" aria-label="Close survey" onClick={close}><svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M1 1L11 11M11 1L1 11" stroke="#2C3A40" strokeWidth="2" strokeLinecap="round" /></svg></button>
      <div className="svy-in">
        <aside className="svy-side">
          <p className="svy-logo">JUST · JENNY</p>
          <div className="svy-head">
            <h1 className="svy-h1">Take this 2-minute survey</h1>
            <p className="svy-sub">And get a chance to win a year supply of ear-care drops for free!</p>
            <div className="svy-time"><Clock />Takes about 2 minutes</div>
          </div>
          <div className="svy-sprog">
            <div><span>Your progress</span><span>{done ? "Done" : `${qi + 1} of ${N}`}</span></div>
            <div className="t"><i style={{ width: pct + "%" }} /></div>
          </div>
        </aside>

        <main className="svy-main">
          {!done && step > 0 && isQ && (
            <div className="svy-top">
              <button type="button" className="svy-link" onClick={back}><svg width="8" height="14" viewBox="0 0 8 14" aria-hidden="true"><path d="M7 1L1 7L7 13" fill="none" stroke="#5E676D" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>Back</button>
              <span className="svy-count">{qi + 1} of {N}</span>
              <span style={{ width: "52px" }} aria-hidden="true" />
            </div>
          )}
          {!done && <div className="svy-bar"><i style={{ width: pct + "%" }} /></div>}

          {isQ && !done && (
            <div className="svy-body">
              <label htmlFor="svy-answer" className="svy-q">{SURVEY_QUESTIONS[qi]}</label>
              <textarea ref={taRef} id="svy-answer" className="svy-ta" rows={4} maxLength={2000} placeholder="Type your answer here…" value={answer}
                onChange={(e) => { const a = answers.slice(); a[qi] = e.target.value; setAnswers(a); }} />
              <div className="svy-row">
                {step > 0 && <button type="button" className="svy-link" onClick={back}>← Back</button>}
                <button type="button" className="svy-btn go" disabled={!answer.trim()} onClick={next}>{qi === N - 1 ? "Send my answers" : "Next"}</button>
              </div>
              <p className="svy-note">A few words is enough</p>
            </div>
          )}

          {f === "r1" && (
            <div className="svy-mid">
              <div className="svy-ico" style={{ background: "#F1DFC0" }}><svg width="30" height="27" viewBox="0 0 24 22" aria-hidden="true"><path d="M12 20.5S2 14.6 2 7.6A5 5 0 0 1 12 5a5 5 0 0 1 10 2.6c0 7-10 12.9-10 12.9z" fill="#1F4D36" /></svg></div>
              <p className="svy-kick">THANK YOU FOR SHARING</p>
              <h2 className="svy-h2">You're almost done.</h2>
              <div className="svy-card">
                <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true" style={{ flex: "none", marginTop: "2px" }}><circle cx="8" cy="7" r="3.5" fill="none" stroke="#1F4D36" strokeWidth="1.8" /><circle cx="15.5" cy="8" r="2.8" fill="none" stroke="#1F4D36" strokeWidth="1.8" /><path d="M1.5 19c.6-3.6 3.2-5.5 6.5-5.5s5.9 1.9 6.5 5.5M14 13.6c3.3-.4 5.9 1.3 6.5 4.9" fill="none" stroke="#1F4D36" strokeWidth="1.8" strokeLinecap="round" /></svg>
                <p className="svy-p">Many people with tinnitus lie awake at night, afraid that it never goes away. <strong style={{ color: "#1F4D36" }}>You are not the only one.</strong></p>
              </div>
              <button type="button" className="svy-btn" onClick={next}>Continue</button>
            </div>
          )}

          {f === "r2" && (
            <div className="svy-mid">
              <div className="svy-ico" style={{ background: "#1F4D36" }}><svg width="28" height="28" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="9" width="18" height="12" rx="2" fill="none" stroke="#F1DFC0" strokeWidth="1.8" /><path d="M2.5 9h19M12 9v12M12 9c-1.5-3.5-6-4.5-6-2s3 2 6 2c3 0 6 .5 6-2s-4.5-1.5-6 2" fill="none" stroke="#F1DFC0" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg></div>
              <p className="svy-kick">GIVEAWAY ENTRY</p>
              <h2 className="svy-h2">You're almost there!</h2>
              <p className="svy-p">Just <strong>3 more short questions</strong> until your entry in our giveaway is complete.</p>
              <div style={{ display: "flex", gap: "8px" }} aria-hidden="true">{[1, 1, 0, 0, 0].map((x, i) => <span key={i} style={{ flex: 1, height: "8px", borderRadius: "4px", background: x ? "#1F4D36" : "#E5DAC4" }} />)}</div>
              <button type="button" className="svy-btn" onClick={next}>Let's finish</button>
            </div>
          )}

          {done && (
            <div className="svy-mid svy-done">
              <div className="svy-ico" style={{ background: "#1F4D36", width: "76px", height: "76px", borderRadius: "38px" }}><Check size={32} /></div>
              <span className="svy-pill">ENTRY COMPLETE</span>
              <h2 className="svy-h2" style={{ fontSize: "27px" }}>Thank you for taking part!</h2>
              <p className="svy-p">Your answers help us make Ear Care Drops even better.</p>
              <p className="svy-p">You'll hear from us soon by email, to let you know whether you've won the year supply.</p>
              <button type="button" className="svy-btn" style={{ marginTop: "10px" }} onClick={close}>{doneLabel}</button>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
