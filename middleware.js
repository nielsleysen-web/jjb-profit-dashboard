// middleware.js
// De checkout is een statische pagina: public/checkout/index.html (+ assets).
//   /checkout                          → /checkout/index.html   (op elk domein, ook *.vercel.app om te testen)
//   checkout.getjustjenny.com/         → /checkout/index.html (A) of /checkout/b.html (B) — A/B-test, zie abVariant()
//   checkout.getjustjenny.com/grazie   → /checkout/grazie        (bedankpagina met quiz)
//   checkout.getjustjenny.com/lubrisense → /checkout/index.html  (LubriSense; ook /checkout?p=lubrisense)
//   checkout.getjustjenny.com/emorroidi → /checkout/index.html  (Emorroidi Cerotti; ook /checkout?p=emorroidi)
//   checkout.getjustjenny.com/urinapatches → /checkout/index.html  (UrinaPatches; ook /checkout?p=urinapatches)
//   checkout.getjustjenny.com/pumpkinseed → /checkout/index.html  (Pumpkin Seed Drops; ook /checkout?p=pumpkinseed)
//   checkout.getjustjenny.com/ceylon → /checkout/index.html  (Cannella di Ceylon; ook /checkout?p=ceylon)
//   checkout.getjustjenny.com/en/pumpkinoil → /checkout/en.html  (Engels, USD — Pumpkin Seed Oil Softgels; ook /pumpkinoil en /checkout/en?p=pumpkinoil)
//   checkout.getjustjenny.com/thanks, /terms → /checkout/thanks, /checkout/terms (Engelse bedank- en voorwaardenpagina)
//   checkout.getjustjenny.com/nl/<product> → /checkout/nl.html  (NL/BE: iDEAL + Bancontact + kaart, SEPA-rebills; ook /checkout/nl?p=…)
//   checkout.getjustjenny.com/3ds, /lubrisense/3ds, /magnesium/3ds, /emorroidi/3ds → idem, A/B-test 3D Secure voor debit/prepaid
// Het ledenportaal: members.getjustjenny.com/<pad> en intimate.getjustjenny.com/<pad> → /portal/<pad> (pages/portal/*).
//   API-routes (/api/portal/*) en Next-assets blijven op hun eigen pad.
// Het Operations Centre blijft gewoon op het dashboard-domein bereikbaar.

import { NextResponse } from "next/server";

// Bestanden met een extensie (foto's, pdf's, …) gaan altijd rechtstreeks naar public/
export const config = { matcher: ["/((?!_next/|api/|favicon.ico|checkout/|.*\\..*).*)"] };

/* A/B-test checkout NeuroTone (2026-10): env JJ_CHECKOUT_AB
     niet gezet / "50"  → 50% variant B, 50% A (een getal 0–100 = % naar B)
     "off"              → iedereen A (test uit, cookie wordt gewist, niet gemeten)
     "a"                → iedereen A, wél gemeten (cookie jj_ab=a → tag checkout-ab-a): controlegroep voor variant C
     "b"                → iedereen B
   ?ab=a / ?ab=b in de link dwingt een variant af (om te bekijken); ?ab=c = variant C (c.html, 3 offers op de checkout); de cookie jj_ab houdt een bezoeker 30 dagen in
   dezelfde variant. Alleen NeuroTone op de gewone link — /lubrisense, /magnesium, /emorroidi en de /3ds-links
   doen niet mee. */
const AB_COOKIE = "jj_ab";
/* A/B-test offers Ear Care Drops (21 dec 2026): A = 1x / 2x / 3x, B = offer F (1x / Buy 2 Get 1 FREE / Buy 3 Get 2 FREE).
   env JJ_EARCARE_AB: niet gezet / "off" → iedereen A, niet gemeten (cookie gewist) — test gestopt op 24 dec 2026; een getal 0–100 = % naar B;
   "a" / "b" → iedereen die variant, wél gemeten. ?o=f (of ?o=b) / ?o=a in de link toont B / A zonder cookie (bekijken).
   Cookie jj_ec_ab houdt een bezoeker 30 dagen in dezelfde variant; checkout.js leest de cookie (variant → Shopify-tag
   checkout-ab-ea / checkout-ab-eb, bezoeken → /api/checkout-visit) en de resultaten staan op de Funnels-pagina. */
const EC_AB_COOKIE = "jj_ec_ab";
function ecVariant(req, onCheckoutHost) {
  const o = String(req.nextUrl.searchParams.get("o") || "").toLowerCase();
  if (o === "f" || o === "b" || o === "a") return { v: o === "a" ? "a" : "b", cookie: null };
  const mode = String(process.env.JJ_EARCARE_AB || "50").trim().toLowerCase(); // 30 dec 2026: nieuwe test, B = offer G (1 flesje of 2 flesjes + cadeaus), 50/50
  if (mode === "off") return { v: "a", cookie: req.cookies.get(EC_AB_COOKIE) ? "clear" : null };
  if (!onCheckoutHost) return { v: "a", cookie: null };
  if (mode === "a" || mode === "b") return { v: mode, cookie: "set" };
  const c = req.cookies.get(EC_AB_COOKIE)?.value;
  if (c === "a" || c === "b") return { v: c, cookie: null };
  const pct = parseFloat(mode);
  return { v: Math.random() * 100 < (Number.isFinite(pct) ? pct : 50) ? "b" : "a", cookie: "set" };
}
function abVariant(req, onCheckoutHost) {
  const q = req.nextUrl.searchParams.get("ab");
  if (q === "a" || q === "b") return { v: q, cookie: "set" };
  if (q === "c") return { v: "c", cookie: null }; // variant C (offers op de checkout): enkel via de link ?ab=c van de nieuwe salespagina, geen cookie
  const mode = String(process.env.JJ_CHECKOUT_AB || "50").trim().toLowerCase();
  if (mode === "off") return { v: "a", cookie: req.cookies.get(AB_COOKIE) ? "clear" : null };
  if (!onCheckoutHost) return { v: "a", cookie: null }; // dashboard-domein (/checkout): standaard A, niet meetellen
  if (mode === "a" || mode === "b") return { v: mode, cookie: "set" }; // iedereen A (of B), wel gemeten (tag checkout-ab-a/-b) — bv. als controlegroep voor variant C
  const c = req.cookies.get(AB_COOKIE)?.value;
  if (c === "a" || c === "b") return { v: c, cookie: null };
  const pct = Math.max(0, Math.min(100, parseInt(mode, 10)));
  return { v: Math.random() * 100 < (Number.isFinite(pct) ? pct : 50) ? "b" : "a", cookie: "set" };
}

export function middleware(req) {
  const host = (req.headers.get("host") || "").toLowerCase();
  const url = req.nextUrl;
  const onCheckoutHost = host.startsWith("checkout.");
  // Ledenportaal: members.… (NeuroTone) en intimate.… (LubriSense) — zelfde pagina's, brand volgt de host (lib/portal-brand.js)
  const onMembersHost = host.startsWith("members.") || host.startsWith("intimate.");

  if (onMembersHost) {
    // Nette URL's: members.getjustjenny.com/login i.p.v. /portal/login
    if (url.pathname === "/portal" || url.pathname.startsWith("/portal/")) {
      const to = url.clone();
      to.pathname = url.pathname.slice("/portal".length) || "/";
      return NextResponse.redirect(to, 308);
    }
    const to = url.clone();
    to.pathname = url.pathname === "/" ? "/portal" : `/portal${url.pathname}`;
    return NextResponse.rewrite(to);
  }

  // LubriSense: checkout.getjustjenny.com/lubrisense → zelfde checkoutpagina; checkout.js leest het product uit het pad
  // Magnesium Freeze (zonder membership): checkout.getjustjenny.com/magnesium → zelfde pagina
  // A/B-test 3DS: /3ds, /lubrisense/3ds, /magnesium/3ds en /emorroidi/3ds → zelfde checkoutpagina (checkout.js leest "/3ds" uit het pad)
  const lubri = onCheckoutHost && /^\/(?:(lubrisense|magnesium|emorroidi|urinapatches|pumpkinseed|ceylon)(?:\/3ds)?|3ds)\/?$/.test(url.pathname);
  // Engels/USD: checkout.getjustjenny.com/en/pumpkinoil (of /pumpkinoil, /checkout/en) → en.html; checkout.js leest product + markt uit het pad
  // Sage Leaf Extract (refill): checkout.getjustjenny.com/en/sageleaf (of /sageleaf)
  // MicroNeedle Skin Patches (refill): checkout.getjustjenny.com/en/smoothpatches (of /smoothpatches)
  if (/^\/(?:checkout\/)?en\/smoothpatches\/?$/i.test(url.pathname) || (onCheckoutHost && /^\/smoothpatches\/?$/i.test(url.pathname))) {
    const to = url.clone();
    to.pathname = "/checkout/en.html";
    to.searchParams.set("p", "smoothpatches");
    return NextResponse.rewrite(to);
  }
  // Hemorrhoids offer B (A/B-test): checkout.getjustjenny.com/en/hemorrhoids-b
  if (/^\/(?:checkout\/)?en\/hemorrhoids-b\/?$/.test(url.pathname) || (onCheckoutHost && /^\/hemorrhoids-b\/?$/.test(url.pathname))) {
    const to = url.clone();
    to.pathname = "/checkout/en.html";
    to.searchParams.set("p", "hemorrhoidsb");
    return NextResponse.rewrite(to);
  }
  // Diosmin + Hesperidin Hemorrhoids Capsules (refill): checkout.getjustjenny.com/en/hemorrhoids (of /hemorrhoids)
  if (/^\/(?:checkout\/)?en\/hemorrhoids\/?$/.test(url.pathname) || (onCheckoutHost && /^\/hemorrhoids\/?$/.test(url.pathname))) {
    const to = url.clone();
    to.pathname = "/checkout/en.html";
    to.searchParams.set("p", "hemorrhoids");
    return NextResponse.rewrite(to);
  }
  // Ear Care Drops (eenmalig, 2 stappen, USD of GBP): checkout.getjustjenny.com/en/earcare (of /earcare)
  if (/^\/(?:checkout\/)?en\/earcare\/?$/i.test(url.pathname) || (onCheckoutHost && /^\/earcare\/?$/i.test(url.pathname))) {
    const to = url.clone();
    to.pathname = "/checkout/ec.html";
    to.searchParams.set("p", "earcare");
    const cc = String(req.headers.get("x-vercel-ip-country") || "").toUpperCase();
    if (cc === "GB" && !to.searchParams.get("cur")) to.searchParams.set("cur", "gbp");
    const res = NextResponse.rewrite(to);
    if (/^[A-Z]{2}$/.test(cc)) res.cookies.set("jj_cc", cc, { path: "/", maxAge: 86400, sameSite: "lax" }); // IP-land → client leest dit voor valuta + adresvelden
    const ecab = ecVariant(req, onCheckoutHost); // A/B-test offers (A = 1x/2x/3x, B = offer F)
    if (ecab.cookie === "set") res.cookies.set(EC_AB_COOKIE, ecab.v, { path: "/", maxAge: 30 * 86400, sameSite: "lax", secure: true });
    if (ecab.cookie === "clear") res.cookies.set(EC_AB_COOKIE, "", { path: "/", maxAge: 0 });
    return res;
  }
  // Glutathione Strips (refill, lokale munt): checkout.getjustjenny.com/en/glutathione (of /glutathione)
  if (/^\/(?:checkout\/)?en\/glutathione\/?$/i.test(url.pathname) || (onCheckoutHost && /^\/glutathione\/?$/i.test(url.pathname))) {
    const to = url.clone();
    to.pathname = "/checkout/en.html";
    to.searchParams.set("p", "glutathione");
    const cc = String(req.headers.get("x-vercel-ip-country") || "").toUpperCase();
    const cur = { GB: "gbp", CA: "cad", AU: "aud", NZ: "nzd" }[cc];
    if (cur && !to.searchParams.get("cur")) to.searchParams.set("cur", cur);
    return NextResponse.rewrite(to);
  }
  // Cayenne Pepper Softgels (refill): checkout.getjustjenny.com/en/cayenne (of /cayenne)
  if (/^\/(?:checkout\/)?en\/cayenne\/?$/.test(url.pathname) || (onCheckoutHost && /^\/cayenne\/?$/.test(url.pathname))) {
    const to = url.clone();
    to.pathname = "/checkout/en.html";
    to.searchParams.set("p", "cayenne");
    // Lokale munt op basis van het land van het IP-adres (Vercel): GB → £, CA/AU/NZ → eigen dollar, rest USD
    const cc = String(req.headers.get("x-vercel-ip-country") || "").toUpperCase();
    const cur = { GB: "gbp", CA: "cad", AU: "aud", NZ: "nzd" }[cc];
    if (cur && !to.searchParams.get("cur")) to.searchParams.set("cur", cur);
    return NextResponse.rewrite(to);
  }
  if (/^\/(?:checkout\/)?en\/sageleaf\/?$/.test(url.pathname) || (onCheckoutHost && /^\/sageleaf\/?$/.test(url.pathname))) {
    const to = url.clone();
    to.pathname = "/checkout/en.html";
    to.searchParams.set("p", "sageleaf");
    return NextResponse.rewrite(to);
  }
  if (/^\/(?:checkout\/)?en(?:\/pumpkinoil)?\/?$/.test(url.pathname) || (onCheckoutHost && /^\/pumpkinoil\/?$/.test(url.pathname))) {
    const to = url.clone();
    to.pathname = "/checkout/en.html";
    if (!/pumpkinoil/.test(url.pathname) && !to.searchParams.get("p")) to.searchParams.set("p", "pumpkinoil");
    return NextResponse.rewrite(to);
  }
  if (onCheckoutHost && (url.pathname === "/thanks" || url.pathname === "/terms")) {
    const to = url.clone();
    to.pathname = "/checkout" + url.pathname;
    return NextResponse.rewrite(to);
  }
  // NL/BE: checkout.getjustjenny.com/nl/<product> (of /checkout/nl?p=…) → nl.html (iDEAL + Bancontact + kaart; checkout.js leest markt + product uit het pad)
  if (/^\/(?:checkout\/)?nl(?:\/(lubrisense|magnesium|emorroidi|urinapatches|pumpkinseed|ceylon|neurotone))?\/?$/.test(url.pathname)) {
    const to = url.clone();
    to.pathname = "/checkout/nl.html";
    return NextResponse.rewrite(to);
  }
  // A/B-test checkout NeuroTone: checkout.getjustjenny.com/ → variant A (index.html) of B (b.html), vast per bezoeker (cookie)
  const pq = (url.searchParams.get("p") || "").toLowerCase();
  const neuroRoot = ((onCheckoutHost && url.pathname === "/") || url.pathname === "/checkout" || url.pathname === "/checkout/")
    && (!pq || pq === "neurotone") && url.searchParams.get("ab") !== "3ds"; // ander product of 3DS-test → gewoon A, geen cookie
  if (neuroRoot) {
    const ab = abVariant(req, onCheckoutHost);
    const to = url.clone();
    to.pathname = ab.v === "b" ? "/checkout/b.html" : ab.v === "c" ? "/checkout/c.html" : "/checkout/index.html";
    const res = NextResponse.rewrite(to);
    if (ab.cookie === "set") res.cookies.set(AB_COOKIE, ab.v, { path: "/", maxAge: 30 * 86400, sameSite: "lax", secure: true });
    if (ab.cookie === "clear") res.cookies.set(AB_COOKIE, "", { path: "/", maxAge: 0 });
    return res;
  }
  if (lubri || url.pathname === "/checkout" || url.pathname === "/checkout/" || (onCheckoutHost && url.pathname === "/")) {
    const to = url.clone();
    to.pathname = "/checkout/index.html";
    return NextResponse.rewrite(to);
  }
  if (onCheckoutHost && url.pathname === "/grazie") {
    const to = url.clone();
    to.pathname = "/checkout/grazie";
    return NextResponse.rewrite(to);
  }
  return NextResponse.next();
}
