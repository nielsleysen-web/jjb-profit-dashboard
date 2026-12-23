// pages/api/checkout/survey.js — post-purchase survey Ear Care (components/checkout/EarCareSurvey.js op de bedankpagina).
//
// POST (klant, zonder login) { p:"earcare", sub, order, email, ev:"view"|"answer"|"done", qi, a }
//   Elk antwoord wordt meteen bewaard, dus ook wie halverwege stopt telt mee.
//   Redis: svr:{p}:{sub}  (hash) order, email, q1…q11, startedAt, updatedAt, doneAt
//          svr:{p}:idx    (zset) sub → tijdstip van de laatste wijziging
//          svy:{dag}      (hash) "{p}|view" / "{p}|q{n}" (eerste antwoord per vraag) / "{p}|done"
// GET (dashboard admin/finance) ?p=earcare → { stats, daily (tellers per Miami-dag), responses } (pagina /surveys)   &csv=1 → CSV-download (giveaway: kolom done)
// GET ?status=1&p=earcare&sub=… (publiek) → { done } voor de survey-pagina uit de mail
import { getDashboardSession } from "../../../lib/dashboard-session";
import { etDay } from "../checkout-visit";

const R_URL = process.env.UPSTASH_REDIS_REST_URL;
const R_TOK = process.env.UPSTASH_REDIS_REST_TOKEN;
const TTL = "34560000"; // 400 dagen
const NQ = 11;
const PRODUCTS = ["earcare"];

async function redis(cmds) {
  const r = await fetch(`${R_URL}/pipeline`, { method: "POST", headers: { Authorization: `Bearer ${R_TOK}`, "Content-Type": "application/json" }, body: JSON.stringify(cmds) });
  if (!r.ok) throw new Error("redis " + r.status);
  return (await r.json()).map((x) => x.result);
}
const clean = (v, n) => String(v ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").trim().slice(0, n);
const csvCell = (v) => { let s = String(v ?? ""); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (!R_URL || !R_TOK) return res.status(200).json({ ok: false, error: "no store" });

  // Publiek: is deze survey al ingevuld? (survey-pagina uit de mail, pages/checkout/survey.js) → alleen { done }
  if (req.method === "GET" && req.query.status) {
    const p = String(req.query.p || ""), sub = String(req.query.sub || "");
    if (!PRODUCTS.includes(p) || !/^[A-Za-z0-9_-]{6,80}$/.test(sub)) return res.status(400).json({ ok: false });
    try { const [d] = await redis([["HEXISTS", `svr:${p}:${sub}`, "doneAt"]]); return res.status(200).json({ ok: true, done: d === 1 }); }
    catch { return res.status(200).json({ ok: false }); }
  }

  if (req.method === "GET") {
    const s = getDashboardSession(req);
    if (!(s && (s.admin || s.finance))) return res.status(401).json({ ok: false, error: "No access" });
    const p = PRODUCTS.includes(String(req.query.p || "earcare")) ? String(req.query.p || "earcare") : "earcare";
    try {
      const [subs] = await redis([["ZREVRANGE", `svr:${p}:idx`, 0, 1999]]);
      const rows = subs?.length ? await redis(subs.map((x) => ["HGETALL", `svr:${p}:${x}`])) : [];
      const responses = rows.map((flat, i) => {
        const o = { sub: subs[i] };
        for (let j = 0; j + 1 < (flat || []).length; j += 2) o[flat[j]] = flat[j + 1];
        o.answered = Array.from({ length: NQ }, (_, k) => o[`q${k + 1}`]).filter(Boolean).length;
        return o;
      });
      // weergaven: laatste 120 dagen
      const days = Array.from({ length: 120 }, (_, k) => etDay(Date.now() - k * 86400000));
      const counts = await redis(days.map((d) => ["HGETALL", `svy:${d}`]));
      const sum = {}, daily = {};
      counts.forEach((flat, i) => {
        for (let j = 0; j + 1 < (flat || []).length; j += 2) {
          if (!flat[j].startsWith(p + "|")) continue;
          const k = flat[j].slice(p.length + 1), v = Number(flat[j + 1] || 0);
          sum[k] = (sum[k] || 0) + v;
          (daily[days[i]] = daily[days[i]] || {})[k] = v;
        }
      });
      const stats = { views: sum.view || 0, perQuestion: Array.from({ length: NQ }, (_, k) => sum[`q${k + 1}`] || 0), completed: sum.done || 0 };
      stats.completionRate = stats.views ? Math.round((stats.completed / stats.views) * 1000) / 10 : null;

      if (req.query.csv) {
        const head = ["date", "order", "email", "completed", "answered", ...Array.from({ length: NQ }, (_, k) => `q${k + 1}`)];
        const lines = [head.join(",")].concat(responses.map((o) => [o.updatedAt ? new Date(Number(o.updatedAt)).toISOString() : "", o.order, o.email, o.doneAt ? "yes" : "no", o.answered, ...Array.from({ length: NQ }, (_, k) => o[`q${k + 1}`] || "")].map(csvCell).join(",")));
        res.setHeader("Content-Type", "text/csv; charset=utf-8");
        res.setHeader("Content-Disposition", `attachment; filename="survey-${p}-${etDay()}.csv"`);
        return res.status(200).send("\uFEFF" + lines.join("\n"));
      }
      return res.status(200).json({ ok: true, product: p, stats, daily, questions: NQ, responses });
    } catch (e) {
      return res.status(500).json({ ok: false, error: e.message });
    }
  }

  if (req.method !== "POST") return res.status(405).json({ ok: false });
  try {
    let b = req.body;
    if (typeof b === "string") { try { b = JSON.parse(b); } catch { b = {}; } }
    const p = String(b?.p || "");
    const sub = String(b?.sub || "");
    if (!PRODUCTS.includes(p) || !/^[A-Za-z0-9_-]{6,80}$/.test(sub)) return res.status(400).json({ ok: false });
    const ua = String(req.headers["user-agent"] || "");
    if (!ua || /bot|crawl|spider|headless|curl|python/i.test(ua)) return res.status(200).json({ ok: false });
    const key = `svr:${p}:${sub}`, d = etDay(), now = String(Date.now());
    const base = [];
    const order = clean(b.order, 20), email = clean(b.email, 120).toLowerCase();
    if (/^#?\d{1,10}$/.test(order)) base.push(["HSET", key, "order", order]);
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) base.push(["HSET", key, "email", email]);
    const ev = String(b.ev || "");

    if (ev === "view") {
      const [first] = await redis([["HSETNX", key, "viewedAt", now]]);
      const cmds = [...base, ["EXPIRE", key, TTL]];
      if (first === 1) cmds.push(["HINCRBY", `svy:${d}`, `${p}|view`, 1], ["EXPIRE", `svy:${d}`, TTL]);
      await redis(cmds);
      return res.status(200).json({ ok: true });
    }
    if (ev === "answer") {
      const qi = Number(b.qi);
      const a = clean(b.a, 2000);
      if (!Number.isInteger(qi) || qi < 0 || qi >= NQ || !a) return res.status(400).json({ ok: false });
      const [isNew] = await redis([["HSET", key, `q${qi + 1}`, a]]);
      const cmds = [...base, ["HSETNX", key, "startedAt", now], ["HSET", key, "updatedAt", now], ["ZADD", `svr:${p}:idx`, now, sub], ["EXPIRE", key, TTL], ["EXPIRE", `svr:${p}:idx`, TTL]];
      if (isNew === 1) cmds.push(["HINCRBY", `svy:${d}`, `${p}|q${qi + 1}`, 1], ["EXPIRE", `svy:${d}`, TTL]);
      await redis(cmds);
      return res.status(200).json({ ok: true });
    }
    if (ev === "done") {
      const [last] = await redis([["HEXISTS", key, `q${NQ}`]]);
      if (last !== 1) return res.status(400).json({ ok: false });
      const [first] = await redis([["HSETNX", key, "doneAt", now]]);
      const cmds = [...base, ["HSET", key, "updatedAt", now], ["ZADD", `svr:${p}:idx`, now, sub], ["EXPIRE", key, TTL]];
      if (first === 1) cmds.push(["HINCRBY", `svy:${d}`, `${p}|done`, 1], ["EXPIRE", `svy:${d}`, TTL]);
      await redis(cmds);
      return res.status(200).json({ ok: true });
    }
    return res.status(400).json({ ok: false });
  } catch {
    return res.status(200).json({ ok: false });
  }
}
