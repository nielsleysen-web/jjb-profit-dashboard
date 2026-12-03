// pages/api/stripe/dunning.js — Vercel-cron (dagelijks, zie vercel.json): payment recovery bij mislukte rebills,
// ongeacht de reden: 8 pogingen (2× vol → 2× −10% → 2× −30% → 1× −50% → €9,95; prepaid/debit op geld-dagen), daarna opzeggen.
// Logica in lib/stripe-dunning.js. De cron schrijft eerst elke open mislukte rebill die nog niet in de ladder zit
// automatisch in (ook oude, van vóór deze versie), zodat niets blijft liggen.
// Beveiligd met CRON_SECRET (Authorization: Bearer …) of een ingelogde dashboard-admin/finance.
//
// Handmatig (ingelogd in het dashboard, gewoon in de browser):
//   /api/stripe/dunning?dry=1             → wie is vandaag aan de beurt, wie wacht nog; doet niets
//   /api/stripe/dunning?run=1             → voert de pogingen van vandaag uit
//   /api/stripe/dunning?enroll=1&dry=1    → bestaande mislukte rebills (elke reden) die nog niet in de ladder zitten: lijst
//   /api/stripe/dunning?enroll=1          → die alsnog in de ladder zetten (poging 1 = vandaag), nog geen afschrijving
//   /api/stripe/dunning?enroll=1&run=1    → in de ladder zetten ÉN meteen poging 1 doen
//   /api/stripe/dunning?run=1&force=1     → negeert de wachtdagen (alleen om te testen)
//   /api/stripe/dunning?noretry=1&dry=1   → open mislukte rebills met een kansloze decline (3DS/fout nummer/pick-up/limiet) nog in Stripe's retry-rij: lijst
//   /api/stripe/dunning?noretry=1         → die meteen voiden + opzeggen (zoals de webhook vanaf nu doet)
//   /api/stripe/dunning?report=1&days=60  → wat de kortingsladder heeft opgeleverd (per trede, € binnengehaald, opgezegd)
import crypto from "crypto";
import { runDunning, enrollOpenFailures, cancelNoRetryFailures, ladderReport } from "../../../lib/stripe-dunning";

export const config = { maxDuration: 300 };
// Nieuwe pogingen starten tot zoveel ms na de start; daarna afronden binnen de 300 s (rest → volgende run)
const BUDGET_MS = 230000;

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

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  const secret = process.env.CRON_SECRET;
  const auth = req.headers.authorization || "";
  const fromCron = secret ? auth === `Bearer ${secret}` : /^vercel-cron\//i.test(req.headers["user-agent"] || "");
  const sess = dashboardSession(req);
  const fromDashboard = !!(sess && (sess.admin || sess.finance));
  if (!fromCron && !fromDashboard) return res.status(401).json({ ok: false });

  const q = req.query || {};
  const dry = q.dry === "1";
  const deadline = Date.now() + BUDGET_MS;
  try {
    // Vanuit het dashboard: alleen doen wat expliciet gevraagd wordt (zonder parameters = droge run)
    if (fromDashboard && !fromCron) {
      const out = {};
      if (q.enroll === "1") out.enroll = await enrollOpenFailures({ dry });
      if (q.noretry === "1") out.noretry = await cancelNoRetryFailures({ dry });
      if (q.report === "1") out.report = await ladderReport({ days: parseInt(q.days || "90", 10) || 90 });
      if (q.run === "1" && !dry) out.run = await runDunning({ force: q.force === "1", deadline });
      else out.status = await runDunning({ dry: true });
      return res.status(200).json(out);
    }
    // Cron: eerst alle open mislukte rebills die nog niet in de ladder zitten (oude, of gemiste webhook) alsnog inschrijven
    // (poging 1 = vandaag), daarna de pogingen van vandaag doen.
    const enroll = dry ? null : await enrollOpenFailures({}).catch((e) => ({ ok: false, error: e.message }));
    if (enroll?.enrolled?.length) console.log("dunning enroll:", JSON.stringify(enroll.enrolled));
    const out = await runDunning({ dry, force: q.force === "1", deadline });
    if (out.attempted?.length) console.log("dunning:", JSON.stringify(out.attempted));
    return res.status(200).json({ ...out, enroll });
  } catch (e) {
    console.error("dunning:", e.message);
    return res.status(500).json({ ok: false, error: e.message });
  }
}
