// pages/checkout/survey.js — de Ear Care-survey als eigen pagina, voor de link in de mail vlak na de aankoop.
// Link in Klaviyo (flow "Ear Care Drops Membership Started"): /checkout/survey?id={{ event.subscription_id }}
//   id = Stripe-abonnement (sub_…) of PayPal-abonnement (I-…), dezelfde sleutel als de survey op de bedankpagina,
//   dus wie hem daar al invulde, krijgt hier "al ingevuld" te zien. Zonder id: ?preview=1 toont hem zonder te bewaren.
import { useEffect, useState } from "react";
import Head from "next/head";
import EarCareSurvey from "../../components/checkout/EarCareSurvey";

const shell = (children) => (
  <div style={{ minHeight: "100vh", background: "#FBF7EF", fontFamily: "Montserrat, Arial, Helvetica, sans-serif", color: "#2C3A40", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: "40px 24px", textAlign: "center", boxSizing: "border-box" }}>
    <p style={{ margin: "0 0 28px", fontSize: "16px", fontWeight: 800, letterSpacing: ".22em", color: "#E07A4B" }}>JUST · JENNY</p>
    <div style={{ maxWidth: "460px", display: "flex", flexDirection: "column", gap: "14px", alignItems: "center" }}>{children}</div>
  </div>
);
const H = ({ children }) => <h1 style={{ margin: 0, fontSize: "26px", lineHeight: 1.2, fontWeight: 800, color: "#1F4D36" }}>{children}</h1>;
const P = ({ children }) => <p style={{ margin: 0, fontSize: "16px", lineHeight: 1.55 }}>{children}</p>;
const Btn = ({ href, children }) => <a href={href} style={{ marginTop: "8px", display: "inline-block", minWidth: "240px", padding: "16px 24px", borderRadius: "12px", background: "#1F4D36", color: "#fff", fontWeight: 800, fontSize: "16px", textDecoration: "none" }}>{children}</a>;
const SHOP = "https://www.getjustjenny.com";

export default function SurveyPage() {
  const [st, setSt] = useState({ phase: "loading" });

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const id = (q.get("id") || q.get("sub") || q.get("pp") || "").trim();
    if (!id) { setSt(q.get("preview") === "1" ? { phase: "survey", sub: "" } : { phase: "nolink" }); return; }
    if (!/^[A-Za-z0-9_-]{6,80}$/.test(id)) { setSt({ phase: "nolink" }); return; }
    (async () => {
      try { if (localStorage.getItem(`jj_svy_${id}`) === "done") { setSt({ phase: "already" }); return; } } catch {}
      const status = await fetch(`/api/checkout/survey?status=1&p=earcare&sub=${encodeURIComponent(id)}`).then((r) => r.json()).catch(() => ({}));
      if (status?.done) { setSt({ phase: "already" }); return; }
      const paypal = /^I-/i.test(id);
      const o = await fetch(paypal ? `/api/paypal/order?id=${encodeURIComponent(id)}` : `/api/stripe/order?sub=${encodeURIComponent(id)}`).then((r) => r.json()).catch(() => ({}));
      if (!o?.email) { setSt({ phase: "nolink" }); return; } // geen echte bestelling achter deze link
      setSt({ phase: "survey", sub: id, email: o.email, order: o?.order?.name || "" });
    })();
  }, []);

  return (
    <>
      <Head>
        <title>Survey — Just Jenny</title>
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="robots" content="noindex" />
        <link href="https://fonts.googleapis.com/css2?family=Montserrat:wght@500;600;700;800&display=swap" rel="stylesheet" />
        <style>{"body{margin:0;background:#FBF7EF}"}</style>
      </Head>
      {st.phase === "loading" && shell(<P>Loading…</P>)}
      {st.phase === "survey" && <EarCareSurvey sub={st.sub} order={st.order} email={st.email} doneLabel="Close" onClose={() => setSt({ phase: "closed" })} />}
      {st.phase === "closed" && shell(<><H>Thank you!</H><P>You can close this page now. Questions? Just reply to our email.</P><Btn href={SHOP}>Visit Just Jenny</Btn></>)}
      {st.phase === "already" && shell(<><H>You've already taken part</H><P>Thank you! Your answers are in and you're entered in the giveaway. We'll let you know by email whether you've won.</P><Btn href={SHOP}>Visit Just Jenny</Btn></>)}
      {st.phase === "nolink" && shell(<><H>This link doesn't work</H><P>Please open the survey with the button in our email. Questions? Email us at <a href="mailto:Hello@justjennybeauty.com" style={{ color: "#1F4D36" }}>Hello@justjennybeauty.com</a></P></>)}
    </>
  );
}
