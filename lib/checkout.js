// lib/checkout.js
// Shopify-IDs MicroNeedle Skin Patches (drafts, aangemaakt 16 dec 2026): product + 3 varianten + 3 cadeaus van $0.
// Just Jenny™ Advanced Glutathione Oral Dissolving Strips (Shopify, draft 17 dec 2026)
const GLU_IDS = {
  product: "10781095657738",
  v1: "gid://shopify/ProductVariant/54391361863946", // 1 Box
  v3: "gid://shopify/ProductVariant/54391361896714", // Buy 2 Get 1 Free (3 Boxes)
  v5: "gid://shopify/ProductVariant/54391361929482", // Buy 3 Get 2 Free (5 Boxes)
};
// Just Jenny™ Ear Care Drops (Shopify, 18 dec 2026): 1 / 2 / 3 / 5 flesjes
const EAR_IDS = {
  product: "10782690935050",
  v1: "gid://shopify/ProductVariant/54400869269770", v2: "gid://shopify/ProductVariant/54400869302538",
  v3: "gid://shopify/ProductVariant/54400869335306", v5: "gid://shopify/ProductVariant/54400869368074",
};
const SP_IDS = {
  product: "10779037794570",
  v1: "gid://shopify/ProductVariant/54377777365258", v2: "gid://shopify/ProductVariant/54377777398026", v3: "gid://shopify/ProductVariant/54377777430794",
  ebook: "gid://shopify/ProductVariant/54377777496330", secret: "gid://shopify/ProductVariant/54377777529098", xl: "gid://shopify/ProductVariant/54377777594634",
};
// Gedeelde catalogus + regels voor de eigen checkout (checkout.getjustjenny.com).
// Wordt gebruikt door de pagina (client) én de Stripe-routes (server) — geen secrets hier.

// Bundels zoals op de salespagina. Prijzen in centen. Shopify-variant-ID's van "Neurotone Drops"
// (product 10561889403146) zodat de fulfilment-order de juiste variant krijgt.
export const BUNDLES = {
  1: { qty: 1, price: 2995, compare: 6000, variantId: "gid://shopify/ProductVariant/53320505426186", label: "1x NeuroTone™" },
  2: { qty: 2, price: 3995, compare: 12000, variantId: "gid://shopify/ProductVariant/53320505458954", label: "2x NeuroTone™" },
  3: { qty: 3, price: 4995, compare: 18000, variantId: "gid://shopify/ProductVariant/53320505491722", label: "3x NeuroTone™", badge: "PIÙ VENDUTO" },
  5: { qty: 5, price: 5995, compare: 30000, variantId: "gid://shopify/ProductVariant/53320505524490", label: "5x NeuroTone™" },
};

export const PRODUCT_TITLE = "Neurotone Drops";

// Post-purchase upsell (pagina /checkout/offerta): 1+1 gratis → 2 flacons voor €29,95, zonder verzendkosten,
// met één klik toegevoegd aan dezelfde Shopify-order. Prijzen in centen; compare = 2 × listprijs €60.
export const UPSELL = {
  qty: 1, bottles: 2, price: 2995, compare: 12000, perBottle: 1498, // 1 regel van het upsell-product = 2 flacons
  variantId: "gid://shopify/ProductVariant/53842294735114", // eigen Shopify-product "NeuroTone Drops · Offerta 1+1 (2 flaconi)", €29,95, draft/portal-only
  sku: "JJ-NEUROTONE-UPSELL-2",
  label: "1+1 GRATIS (2 Flaconi)",
  title: "NeuroTone Drops · 1+1 GRATIS (2 Flaconi)",
  tag: "upsell-1plus1",
  windowMin: 120, // aanbod alleen binnen 2 uur na de aankoop
  image: "https://cdn.shopify.com/s/files/1/0901/0606/9258/files/Artboard3_1.png?v=1783404885", // Klaviyo-mail "Upsell Added"
  eventPrefix: "", // Klaviyo-event "Upsell Added"
};
// LubriSense: zelfde aanbod, eigen Shopify-upsellproduct (€34,95 = prijs van 1 flacon, de 2e gratis)
export const UPSELL_LUBRISENSE = {
  qty: 1, bottles: 2, price: 3495, compare: 6990, perBottle: 1748,
  variantId: "gid://shopify/ProductVariant/53863738704138", // "LubriSense · 1+1 GRATIS (2 Flaconi)", €34,95, draft/portal-only
  sku: "JJ-LUBRISENSE-UPSELL-2",
  label: "1+1 GRATIS (2 Flaconi)",
  title: "LubriSense · 1+1 GRATIS (2 Flaconi)",
  tag: "upsell-1plus1",
  windowMin: 120,
  image: "https://cdn.shopify.com/s/files/1/0901/0606/9258/files/4_681fd7dd-be4d-4f81-ad4b-c1295e55e3f6.png?v=1787285390",
  eventPrefix: "LubriSense ", // Klaviyo-event "LubriSense Upsell Added"
};
// UrinaPatches: 1+1 gratis → 2 confezioni voor €29,95 (= prijs van 1 confezione); eigen Shopify-upsellproduct
export const UPSELL_URINAPATCHES = {
  qty: 1, bottles: 2, price: 2995, compare: 12000, perBottle: 1498,
  variantId: "gid://shopify/ProductVariant/54009999884554", // "UrinaPatches 1+1 GRATIS", €29,95, SKU JJ-URINAPATCHES-UPSELL-2
  sku: "JJ-URINAPATCHES-UPSELL-2",
  label: "1+1 GRATIS (2 Confezioni)",
  title: "UrinaPatches 1+1 GRATIS (2 Confezioni)",
  tag: "upsell-1plus1",
  windowMin: 120,
  image: "https://cdn.shopify.com/s/files/1/0901/0606/9258/files/12.webp?v=1793144295",
  eventPrefix: "UrinaPatches ", // Klaviyo-event "UrinaPatches Upsell Added"
};
// Upsell-aanbod van een product (NeuroTone = UPSELL, LubriSense = UPSELL_LUBRISENSE, UrinaPatches = UPSELL_URINAPATCHES)
export const upsellFor = (key) => {
  const k = String(key || "").toLowerCase();
  return k === "lubrisense" ? UPSELL_LUBRISENSE : k === "urinapatches" ? UPSELL_URINAPATCHES : UPSELL;
};

// Verzendopties zoals in de Shopify-checkout
export const SHIPPING = {
  // title = zoals op de checkout; komt ook als verzendregel op de Shopify-order en op de bedankpagina
  insured: { code: "insured", title: "Express (3-5 giorni lavorativi)", sub: "Tracciamento del pacco incluso", price: 395 },
  free: { code: "free", title: "Standard (5-8 giorni lavorativi)", sub: "Spedizione gratuita", price: 0 },
  // Vaste verzendkost (Ear Care offer G, 1 flesje): niet kiesbaar, afgedwongen via bundle.shipCode
  flat495: { code: "flat495", title: "Spedizione standard", sub: "Tracciamento del pacco incluso", price: 495 },
};

// Verzendverzekering (checkout: "Assicurazione spedizione", standaard aangevinkt, 4,95 €). Eenmalig, bij de eerste
// betaling: extra Stripe-factuurregel / PayPal-plan met verzekering, en een eigen orderregel (zonder product) op de Shopify-order.
export const INSURANCE = { code: "insurance", title: "Assicurazione spedizione", price: 495 };
export const isInsuranceTitle = (t) => String(t || "").trim().toLowerCase() === INSURANCE.title.toLowerCase();
export function insuranceLineItem(currency = "eur", product = null) {
  const I = product ? insuranceOf(product) : insuranceFor(currency);
  return { title: I.title, quantity: 1, requiresShipping: false, taxable: true, priceSet: moneyBag(I.price, currency) };
}
// Verzekering per product: Sage Leaf heeft een eigen prijs/titel ($2.95 "Shipping Insurance"); de rest de standaard (4,95)
export function insuranceOf(product) {
  const base = insuranceFor(product?.currency || "eur");
  return product?.insurance ? { ...base, ...product.insurance } : base;
}

// Order bump op de UrinaPatches-checkout (A/B-test, checkout.js bumpVariant): "Spray Neutralizzante" 9,95 € met een
// "Aggiungi"-knop boven het totaal. Gaat mee in dezelfde eerste betaling (Stripe-factuurregel / PayPal-setup fee) en als
// eigen productregel op dezelfde Shopify-order (tag bump-spray). Variant: tag bump-ab-a (zonder bump) / bump-ab-b (met).
export const BUMP_SPRAY = {
  key: "spray", title: "Spray Neutralizzante", price: 995,
  variantId: "gid://shopify/ProductVariant/54010103300362", // Shopify-product "Spray Neutralizzante" (10691223978250), €9,95
  sku: "JJ-SPRAY-NEUTRALIZZANTE", tag: "bump-spray", products: ["urinapatches"],
};
export const bumpFor = (key) => (BUMP_SPRAY.products.includes(String(key || "").toLowerCase()) ? BUMP_SPRAY : null);
export function bumpLineItem(b = BUMP_SPRAY, currency = "eur") {
  return { variantId: b.variantId, quantity: 1, priceSet: moneyBag(b.price, currency) };
}

// Membership: 7 dagen proef, daarna €49 elke 28 dagen (Stripe-prijs via env STRIPE_PRICE_MEMBERSHIP)
export const MEMBERSHIP = { trialDays: 7, price: 4900, intervalDays: 28, name: "Just Jenny Health For Life Membership" };

export const CURRENCY = "eur";

// ---- Valuta per product (standaard EUR; Pumpkin Seed Oil Softgels = USD) ----
// De Shopify-winkel rekent in EUR. Een USD-order krijgt presentmentCurrency USD: elk bedrag gaat als USD (presentmentMoney)
// én omgerekend naar EUR (shopMoney) mee. Koers via env JJ_FX_USD_EUR (1 USD = x EUR), standaard 0.86.
export const currencyOf = (product) => String(product?.currency || CURRENCY).toLowerCase();
// Omrekening naar EUR voor shopMoney (Shopify-boekhouding). Overschrijfbaar via env JJ_FX_<MUNT>_EUR.
const FX_DEFAULT = { usd: 0.86, gbp: 1.15, cad: 0.62, aud: 0.56, nzd: 0.51 };
const fxToEur = (cur) => (cur === "eur" ? 1 : parseFloat(process.env[`JJ_FX_${cur.toUpperCase()}_EUR`] || "") || FX_DEFAULT[cur] || 1);
// Lokale munt per land (op basis van IP): zelfde cijfer, andere munt (bv. $29.95 → £29.95). Alleen voor producten met localCurrency: true.
export const COUNTRY_CURRENCY = { GB: "gbp", CA: "cad", AU: "aud", NZ: "nzd" };
export const LOCAL_CURRENCIES = ["usd", "gbp", "cad", "aud", "nzd"];
export function orderCurrency(product, cur) {
  const c = String(cur || "").toLowerCase();
  return product?.localCurrency && LOCAL_CURRENCIES.includes(c) ? c : currencyOf(product);
}
export function moneyBag(cents, currency = "eur") {
  const cur = String(currency || "eur").toLowerCase();
  const amt = (cents / 100).toFixed(2);
  if (cur === "eur") return { shopMoney: { amount: amt, currencyCode: "EUR" } };
  return {
    shopMoney: { amount: ((cents * fxToEur(cur)) / 100).toFixed(2), currencyCode: "EUR" },
    presentmentMoney: { amount: amt, currencyCode: cur.toUpperCase() },
  };
}
// Engelse titels (verzending + verzekering) voor de Engelstalige USD-checkout
export const SHIPPING_EN = {
  insured: { code: "insured", title: "Express (3-5 business days)", sub: "Package tracking included", price: 395 },
  free: { code: "free", title: "Standard (5-8 business days)", sub: "Free shipping", price: 0 },
  flat495: { code: "flat495", title: "Standard shipping", sub: "Package tracking included", price: 495 },
};
export const shippingFor = (currency) => (["usd", "gbp", "cad", "aud", "nzd"].includes(String(currency || "").toLowerCase()) ? SHIPPING_EN : SHIPPING);
export const insuranceFor = (currency) => (["usd", "gbp", "cad", "aud", "nzd"].includes(String(currency || "").toLowerCase()) ? { ...INSURANCE, title: "Shipping protection" } : INSURANCE);

// ---- Markten ----
// it (standaard): Italië, kaart + PayPal + wallets, Italiaanse checkout (index.html).
// nl: Nederland + België — checkout.getjustjenny.com/nl/<product> (nl.html), iDEAL + Bancontact + kaart + wallets, geen PayPal.
//     iDEAL/Bancontact zetten bij de eerste betaling een SEPA-incassomachtiging op; de rebills lopen als sepa_debit
//     (Stripe Billing, save_default_payment_method on_subscription). Onze kortingsladder (stripe-dunning.js) doet alleen
//     kaarten; SEPA-mislukkingen laat Stripe zelf opnieuw proberen.
export const MARKETS = {
  it: { key: "it", countries: ["IT"], locale: "it", paymentMethods: ["card", "link"], paypal: true, tag: null, zip: /^\d{5}$/, successPath: "/checkout/offerta", page: "/checkout/index.html" },
  // Voorlopig iDEAL + kaart + PayPal (rechtstreeks, zoals IT); Bancontact erbij zodra SEPA Direct Debit op het Stripe-account actief is
  nl: { key: "nl", countries: ["NL", "BE"], locale: "nl", paymentMethods: ["card", "ideal", "sepa_debit"], paypal: true, tag: "nl", zip: /^(\d{4}\s?[A-Za-z]{2}|\d{4})$/, successPath: "/checkout/grazie", page: "/checkout/nl.html" },
  // us: Engelstalige USD-checkout (checkout.getjustjenny.com/en/pumpkinoil → en.html) voor de Shopify-markt "Big 5"
  us: { key: "us", countries: ["US", "CA", "GB", "AU", "NZ"], locale: "en", paymentMethods: ["card", "link"], paypal: true, tag: "en-usd", zip: /^.{3,10}$/, successPath: "/checkout/thanks", page: "/checkout/en.html" },
};
export const getMarket = (key) => MARKETS[String(key || "").toLowerCase()] || MARKETS.it;
export const zipValidFor = (market, zip, country) => {
  const z = String(zip || "").trim();
  if (market.key === "us") {
    const re = { US: /^\d{5}(-\d{4})?$/, CA: /^[A-Za-z]\d[A-Za-z][ -]?\d[A-Za-z]\d$/, GB: /^[A-Za-z]{1,2}\d[A-Za-z\d]?\s?\d[A-Za-z]{2}$/, AU: /^\d{4}$/, NZ: /^\d{4}$/ }[country];
    return re ? re.test(z) : false;
  }
  if (market.key === "nl") return country === "BE" ? /^\d{4}$/.test(z) : /^\d{4}\s?[A-Za-z]{2}$/.test(z);
  return market.zip.test(z);
};

// ---- Meerdere producten op dezelfde checkout ----
// checkout.getjustjenny.com/            → NeuroTone (alles hierboven, ongewijzigd)
// checkout.getjustjenny.com/lubrisense  → LubriSense met een eigen membership (eigen Stripe-prijs + PayPal-plannen)
// Shopify-variant-ID's van "LubriSense" (product 10597036163338). Geen doorstreepprijs in Shopify → compare = 0.
export const PRODUCTS = {
  neurotone: {
    key: "neurotone", title: PRODUCT_TITLE, bundles: BUNDLES, membership: MEMBERSHIP,
    shopifyProductId: "10561889403146", funnel: "main", priceEnv: "STRIPE_PRICE_MEMBERSHIP",
    lookupPrefix: "jj", paypalProductId: "JJ-NEUROTONE-MEMBERSHIP", paypalPlanPrefix: "JJ NeuroTone",
    portal: true, upsell: true, abandoned: true, tag: null,
  },
  lubrisense: {
    key: "lubrisense", title: "LubriSense",
    bundles: {
      1: { qty: 1, price: 3495, compare: 0, variantId: "gid://shopify/ProductVariant/53543831994634", label: "1x LubriSense™" },
      2: { qty: 2, price: 4495, compare: 0, variantId: "gid://shopify/ProductVariant/53543832027402", label: "2x LubriSense™" },
      3: { qty: 3, price: 5495, compare: 0, variantId: "gid://shopify/ProductVariant/53543832060170", label: "3x LubriSense™", badge: "PIÙ VENDUTO" },
      5: { qty: 5, price: 6495, compare: 0, variantId: "gid://shopify/ProductVariant/53543832092938", label: "5x LubriSense™", gift: true },
    },
    membership: { trialDays: 7, price: 4900, intervalDays: 28, name: "Just Jenny Intimate Care Membership" },
    shopifyProductId: "10597036163338", funnel: "lubrisense", priceEnv: "STRIPE_PRICE_MEMBERSHIP_LUBRISENSE",
    lookupPrefix: "jj_lubrisense", paypalProductId: "JJ-LUBRISENSE-MEMBERSHIP", paypalPlanPrefix: "JJ LubriSense",
    // Geen NeuroTone-portaal (eigen portaal via portalBrand); upsell 1+1 via /checkout/offerta?p=lubrisense; eigen abandoned-flow
    portal: false, upsell: true, abandoned: true, tag: "lubrisense", // abandoned: Klaviyo-event "LubriSense Started Checkout"
    portalBrand: "lubrisense", // eigen ledenportaal intimate.getjustjenny.com (lib/portal-brand.js)
  },
  // Magnesium Freeze — checkout.getjustjenny.com/magnesium (of /checkout?p=magnesium).
  // VOORLOPIG met de NeuroTone-membership (Health For Life, zelfde Stripe-prijs, leden in het NeuroTone-portaal
  // members.getjustjenny.com). Geen upsellpagina. PayPal: eigen PayPal-product + plannen (automatisch aangemaakt
  // bij de eerste PayPal-bestelling, zoals bij LubriSense).
  // Zonder membership verkopen? Zet `membership: null` → eenmalige aankoop (create-subscription maakt dan een
  // €0-abonnement dat meteen afloopt; webhook/bedankpagina/dashboards houden daar al rekening mee).
  // Shopify: het ACTIEVE product 10589604675850 (varianten 1/2/3/5, zelfde prijzen als de Funnelish-salespagina; 5x = + regalo).
  magnesium: {
    key: "magnesium", title: "Magnesium Freeze",
    bundles: {
      1: { qty: 1, price: 3495, compare: 0, variantId: "gid://shopify/ProductVariant/53503939608842", label: "1x Magnesium Freeze™" },
      2: { qty: 2, price: 4495, compare: 0, variantId: "gid://shopify/ProductVariant/53503939641610", label: "2x Magnesium Freeze™" },
      3: { qty: 3, price: 5495, compare: 0, variantId: "gid://shopify/ProductVariant/53503939674378", label: "3x Magnesium Freeze™", badge: "PIÙ VENDUTO" },
      5: { qty: 5, price: 6495, compare: 0, variantId: "gid://shopify/ProductVariant/53503939707146", label: "5x Magnesium Freeze™", gift: true },
    },
    membership: MEMBERSHIP, // = NeuroTone Health For Life (7 dagen proef, daarna €49 / 28 dagen)
    shopifyProductId: "10589604675850", funnel: "magnesium", priceEnv: "STRIPE_PRICE_MEMBERSHIP",
    lookupPrefix: "jj_magnesium", paypalProductId: "JJ-MAGNESIUM-MEMBERSHIP", paypalPlanPrefix: "JJ Magnesium",
    portal: true, // NeuroTone-ledenportaal + NeuroTone-Klaviyo-flows
    upsell: false, abandoned: false, tag: "magnesium-freeze",
  },
  // Emorroidi Cerotti™ — checkout.getjustjenny.com/emorroidi (+ /emorroidi/3ds). Eigen membership (zelfde voorwaarden als
  // NeuroTone: 7 dagen proef, daarna €49 / 28 dagen) met een eigen Stripe-prijs (env STRIPE_PRICE_MEMBERSHIP_EMORROIDI) en
  // eigen PayPal-plannen (automatisch bij de eerste PayPal-bestelling). TESTFASE: nog geen portaal, upsell of abandoned-flow;
  // leden krijgen eigen Klaviyo-events ("Emorroidi Cerotti Membership Started/Renewed/Cancelled") + lijst
  // KLAVIYO_LIST_ID_EMORROIDI, zodat de NeuroTone-flows er niet op afgaan. Shopify: product 10602127065354 (varianten 1/2/3/5).
  emorroidi: {
    key: "emorroidi", title: "Emorroidi Cerotti",
    bundles: {
      1: { qty: 1, price: 2995, compare: 6000, variantId: "gid://shopify/ProductVariant/53580910067978", label: "1x Emorroidi Cerotti™" },
      2: { qty: 2, price: 3995, compare: 12000, variantId: "gid://shopify/ProductVariant/53580910100746", label: "2x Emorroidi Cerotti™" },
      3: { qty: 3, price: 4995, compare: 18000, variantId: "gid://shopify/ProductVariant/53580910133514", label: "3x Emorroidi Cerotti™", badge: "PIÙ VENDUTO" },
      5: { qty: 5, price: 5995, compare: 30000, variantId: "gid://shopify/ProductVariant/53580910166282", label: "5x Emorroidi Cerotti™", gift: true },
    },
    membership: { trialDays: 7, price: 4900, intervalDays: 28, name: "Just Jenny Comfort Care Membership" },
    shopifyProductId: "10602127065354", funnel: "emorroidi", priceEnv: "STRIPE_PRICE_MEMBERSHIP_EMORROIDI",
    lookupPrefix: "jj_emorroidi", paypalProductId: "JJ-EMORROIDI-MEMBERSHIP", paypalPlanPrefix: "JJ Emorroidi",
    portal: false, upsell: false, abandoned: false, tag: "emorroidi-cerotti",
  },
  // UrinaPatches™ — checkout.getjustjenny.com/urinapatches (+ /urinapatches/3ds). Eigen membership zoals Emorroidi
  // (7 dagen proef, daarna €49 / 28 dagen; Stripe-prijs via env STRIPE_PRICE_MEMBERSHIP_URINAPATCHES of automatisch via
  // lookup-key, PayPal-plannen automatisch bij de eerste PayPal-bestelling). Eigen Klaviyo-events ("UrinaPatches Membership
  // Started/Renewed/Cancelled") + optioneel lijst KLAVIYO_LIST_ID_URINAPATCHES. Geen portaal, upsell of abandoned-flow.
  // Shopify: product 10685715448074 "UrinaPatches" (enkel varianten 1/3/5; doorstreepprijs 60/180/300 zoals NeuroTone).
  urinapatches: {
    key: "urinapatches", title: "UrinaPatches",
    bundles: {
      1: { qty: 1, price: 2995, compare: 6000, variantId: "gid://shopify/ProductVariant/53994545676554", label: "1x UrinaPatches™" },
      3: { qty: 3, price: 3995, compare: 18000, variantId: "gid://shopify/ProductVariant/53994545709322", label: "3x UrinaPatches™", badge: "PIÙ VENDUTO" },
      5: { qty: 5, price: 4495, compare: 30000, variantId: "gid://shopify/ProductVariant/53994545742090", label: "5x UrinaPatches™" },
    },
    membership: { trialDays: 7, price: 4900, intervalDays: 28, name: "Just Jenny Daily Comfort Membership" },
    shopifyProductId: "10685715448074", funnel: "urinapatches", priceEnv: "STRIPE_PRICE_MEMBERSHIP_URINAPATCHES",
    lookupPrefix: "jj_urinapatches", paypalProductId: "JJ-URINAPATCHES-MEMBERSHIP", paypalPlanPrefix: "JJ UrinaPatches",
    portal: false, upsell: true, abandoned: false, tag: "urinapatches", // upsell: /checkout/offerta?p=urinapatches (1+1 gratis)
  },
  // Pumpkin Seed Drops™ — checkout.getjustjenny.com/pumpkinseed (+ /pumpkinseed/3ds). Eigen membership zoals UrinaPatches
  // (7 dagen proef, daarna €49 / 28 dagen; Stripe-prijs via env STRIPE_PRICE_MEMBERSHIP_PUMPKINSEED of automatisch via lookup-key,
  // PayPal-plannen automatisch bij de eerste PayPal-bestelling). Eigen Klaviyo-events ("Pumpkin Seed Drops Membership
  // Started/Renewed/Cancelled") + optioneel lijst KLAVIYO_LIST_ID_PUMPKINSEED. Geen portaal, upsell of abandoned-flow.
  // Shopify: product 10689121911050 "Pumpkin Seed Drops" (varianten 1/3/5; doorstreepprijs 60/180/300).
  pumpkinseed: {
    key: "pumpkinseed", title: "Pumpkin Seed Drops",
    bundles: {
      1: { qty: 1, price: 2995, compare: 6000, variantId: "gid://shopify/ProductVariant/54004689928458", label: "1x Pumpkin Seed Drops™" },
      3: { qty: 3, price: 3995, compare: 18000, variantId: "gid://shopify/ProductVariant/54004689961226", label: "3x Pumpkin Seed Drops™", badge: "PIÙ VENDUTO" },
      5: { qty: 5, price: 4495, compare: 30000, variantId: "gid://shopify/ProductVariant/54004689993994", label: "5x Pumpkin Seed Drops™" },
    },
    membership: { trialDays: 7, price: 4900, intervalDays: 28, name: "Just Jenny Daily Wellness Membership" },
    shopifyProductId: "10689121911050", funnel: "pumpkinseed", priceEnv: "STRIPE_PRICE_MEMBERSHIP_PUMPKINSEED",
    lookupPrefix: "jj_pumpkinseed", paypalProductId: "JJ-PUMPKINSEED-MEMBERSHIP", paypalPlanPrefix: "JJ PumpkinSeed",
    portal: false, upsell: false, abandoned: false, tag: "pumpkin-seed-drops",
  },
  // Cannella di Ceylon — checkout.getjustjenny.com/ceylon (+ /ceylon/3ds). Eigen membership zoals Pumpkin Seed
  // (7 dagen proef, daarna €49 / 28 dagen; Stripe-prijs via env STRIPE_PRICE_MEMBERSHIP_CEYLON of automatisch via lookup-key,
  // PayPal-plannen automatisch bij de eerste PayPal-bestelling). Eigen Klaviyo-events ("Cannella di Ceylon Membership
  // Started/Renewed/Cancelled") + optioneel lijst KLAVIYO_LIST_ID_CEYLON. Geen portaal, upsell of abandoned-flow.
  // Shopify: product 10700016156938 "Cannella di Ceylon" (varianten 1/3/5; prijzen = landingspagina cannella.getjustjenny.com).
  // Elke bundel: gratis e-book (gift: true → €0-regel "Regalo a sorpresa" + tag gift-ebook op de Shopify-order; wordt per mail verstuurd).
  ceylon: {
    key: "ceylon", title: "Cannella di Ceylon",
    bundles: {
      1: { qty: 1, price: 2999, compare: 5999, variantId: "gid://shopify/ProductVariant/54049465172234", label: "1x Cannella di Ceylon", gift: true },
      3: { qty: 3, price: 5495, compare: 17997, variantId: "gid://shopify/ProductVariant/54049465205002", label: "3x Cannella di Ceylon", badge: "PIÙ VENDUTO", gift: true },
      5: { qty: 5, price: 7995, compare: 29995, variantId: "gid://shopify/ProductVariant/54049465237770", label: "5x Cannella di Ceylon", gift: true },
    },
    membership: { trialDays: 7, price: 4900, intervalDays: 28, name: "Just Jenny Metabolic Balance Membership" },
    shopifyProductId: "10700016156938", funnel: "ceylon", priceEnv: "STRIPE_PRICE_MEMBERSHIP_CEYLON",
    lookupPrefix: "jj_ceylon", paypalProductId: "JJ-CEYLON-MEMBERSHIP", paypalPlanPrefix: "JJ Ceylon",
    portal: false, upsell: false, abandoned: false, tag: "cannella-di-ceylon",
  },
  // Just Jenny™ Pumpkin Seed Oil Softgels — Engelstalig, in USD: checkout.getjustjenny.com/en/pumpkinoil (en.html, markt "us").
  // Zelfde model als Ceylon, maar 14 dagen proef, daarna $49.95 elke 28 dagen. Stripe-prijzen in USD (lookup keys met _usd),
  // eigen PayPal-plannen in USD. Shopify: product 10704578609418 (varianten 1/3/5; prijzen = salespagina cannella.getjustjenny.com).
  pumpkinoil: {
    key: "pumpkinoil", title: "Just Jenny™ Pumpkin Seed Oil Softgels", currency: "usd", market: "us",
    bundles: {
      1: { qty: 1, price: 2995, compare: 5995, variantId: "gid://shopify/ProductVariant/54069266481418", label: "1x Pumpkin Seed Oil Softgels" },
      3: { qty: 3, price: 5995, compare: 11995, variantId: "gid://shopify/ProductVariant/54069266514186", label: "3x Pumpkin Seed Oil Softgels", badge: "MOST POPULAR" },
      5: { qty: 5, price: 8995, compare: 17995, variantId: "gid://shopify/ProductVariant/54069266546954", label: "5x Pumpkin Seed Oil Softgels" },
    },
    membership: { trialDays: 14, price: 4995, intervalDays: 28, name: "Just Jenny Daily Vitality Membership" },
    shopifyProductId: "10704578609418", funnel: "pumpkinoil", priceEnv: "STRIPE_PRICE_MEMBERSHIP_PUMPKINOIL",
    lookupPrefix: "jj_pumpkinoil_usd", paypalProductId: "JJ-PUMPKINOIL-MEMBERSHIP", paypalPlanPrefix: "JJ PumpkinOil USD",
    portal: false, upsell: false, abandoned: false, tag: "pumpkin-seed-oil-softgels",
  },
  // Just Jenny™ Sage Leaf Extract — Engelstalig, in USD: checkout.getjustjenny.com/en/sageleaf (en.html, markt "us").
  // REFILL-model (refill: true): geen aparte membership. De gekozen bundel wordt elke 28 dagen opnieuw aangerekend
  // (zelfde prijs) én opnieuw verzonden → membershipOf(product, bundle). Rebill = nieuwe Shopify-order (tag "refill").
  // Shopify: product 10710604906762 (varianten 1/3/5; prijzen = salespagina cannella.getjustjenny.com/sage).
  sageleaf: {
    key: "sageleaf", title: "Just Jenny™ Sage Leaf Extract", currency: "usd", market: "us", refill: true,
    insurance: { title: "Shipping Insurance", price: 295 }, // order bump onder de verzendmethode (Shopify-product "Shipping Insurance")
    bundles: {
      1: { qty: 1, price: 2995, compare: 5995, variantId: "gid://shopify/ProductVariant/54098610585866", label: "1x Sage Leaf Extract" },
      3: { qty: 3, price: 5995, compare: 17997, variantId: "gid://shopify/ProductVariant/54098610618634", label: "3x Sage Leaf Extract", badge: "MOST POPULAR" },
      5: { qty: 5, price: 8995, compare: 29995, variantId: "gid://shopify/ProductVariant/54098610651402", label: "5x Sage Leaf Extract" },
    },
    // Standaardwaarde voor code die geen bundel kent (Klaviyo, dashboards); de echte waarde komt uit membershipOf()
    membership: { trialDays: 28, price: 5995, intervalDays: 28, name: "Just Jenny Sage Leaf Refill Plan" },
    shopifyProductId: "10710604906762", funnel: "sageleaf",
    lookupPrefix: "jj_sageleaf_usd", paypalProductId: "JJ-SAGELEAF-REFILL", paypalPlanPrefix: "JJ SageLeaf USD",
    portal: false, upsell: false, abandoned: false, tag: "sage-leaf",
  },
  // Just Jenny™ Glutathione Strips — Engels, refill elke 28 dagen, prijs in de munt van het land (US $, UK £, AU A$, NZ NZ$, CA C$)
  // Salespagina shop.getjustjenny.com/gluthathione-1 (?b=1/3/5 = 1 / Buy 2 Get 1 / Buy 3 Get 2). Rebill = zelfde bundel, zelfde prijs.
  glutathione: {
    key: "glutathione", title: "Just Jenny™ Advanced Glutathione Oral Dissolving Strips", currency: "usd", market: "us", refill: true,
    insurance: { title: "Shipping Insurance", price: 295 }, noInsurance: true,
    localCurrency: true,
    bundles: {
      1: { qty: 1, price: 2995, compare: 5995, variantId: GLU_IDS.v1, label: "1x Glutathione Strips" },
      3: { qty: 3, price: 4995, compare: 11995, variantId: GLU_IDS.v3, label: "Buy 2 Get 1 FREE (3x Glutathione Strips)", badge: "MOST POPULAR" },
      5: { qty: 5, price: 7995, compare: 15995, variantId: GLU_IDS.v5, label: "Buy 3 Get 2 FREE (5x Glutathione Strips)", badge: "BEST DEAL" },
    },
    membership: { trialDays: 28, price: 4995, intervalDays: 28, name: "Just Jenny Glutathione Refill Plan" },
    shopifyProductId: GLU_IDS.product, funnel: "glutathione",
    lookupPrefix: "jj_glutathione_usd", paypalProductId: "JJ-GLUTATHIONE-REFILL", paypalPlanPrefix: "JJ Glutathione USD",
    portal: false, upsell: false, abandoned: false, tag: "glutathione-strips",
  },
  // Just Jenny™ Ear Care Drops — Engels, REFILL elke 28 dagen (zelfde bundel, zelfde prijs), USD of GBP (UK): checkout.getjustjenny.com/en/earcare
  // Salespagina shop.getjustjenny.com/Hearback. Checkout in 2 stappen (public/checkout/ec.html), de klant kiest de bundel op de checkout (?b=1/2/3).
  earcare: {
    key: "earcare", title: "Just Jenny™ Ear Care Drops", currency: "usd", market: "us", refill: true,
    insurance: { title: "Shipping Insurance", price: 295 }, noInsurance: true,
    localCurrency: true,
    bundles: {
      1: { qty: 1, price: 2995, compare: 6000, variantId: EAR_IDS.v1, label: "1x Ear Care Drops" },
      2: { qty: 2, price: 3995, compare: 12000, variantId: EAR_IDS.v2, label: "2x Ear Care Drops", badge: "MOST POPULAR" },
      3: { qty: 3, price: 4995, compare: 18000, variantId: EAR_IDS.v3, label: "3x Ear Care Drops", badge: "BEST OFFER" },
      // Offer F (preview: /en/earcare?o=f): 1x / Buy 2 Get 1 FREE (= bundel 3) / Buy 3 Get 2 FREE (= bundel 5)
      5: { qty: 5, price: 5995, compare: 30000, variantId: EAR_IDS.v5, label: "5x Ear Care Drops" },
    },
    membership: { trialDays: 28, price: 4995, intervalDays: 28, name: "Just Jenny Ear Care Refill Plan" },
    shopifyProductId: EAR_IDS.product, funnel: "earcare",
    klaviyoListId: "WFFPpn", // Klaviyo-lijst "Just Jenny Ear Care Drops Subscribers" (22 dec 2026): nieuwe kopers komen er automatisch op
    lookupPrefix: "jj_earcare_usd", paypalProductId: "JJ-EARCARE-REFILL", paypalPlanPrefix: "JJ EarCare USD",
    portal: false, upsell: false, tag: "ear-care-drops",
    // Abandoned cart (31 dec 2026): Klaviyo-event "Ear Care Started Checkout" zodra het e-mailadres is ingevuld; de terugkeerlink
    // houdt de klant in dezelfde versie van de A/B-test (?o=a hier, ?o=g bij earcareb). Geen kortingscode of cadeau-links.
    abandoned: true, abandonedEvent: "Ear Care Started Checkout", abandonedUrl: "https://checkout.getjustjenny.com/en/earcare?o=a",
    abandonedImages: { 1: "https://checkout.getjustjenny.com/checkout/assets/email-earcare-pack-1.jpg", 2: "https://checkout.getjustjenny.com/checkout/assets/email-earcare-pack-2.jpg", 3: "https://checkout.getjustjenny.com/checkout/assets/email-earcare-pack-3.jpg", 5: "https://checkout.getjustjenny.com/checkout/assets/email-earcare-pack-3.jpg" },
  },
  // Ear Care Drops — variant B van de A/B-test offers sinds 30 dec 2026 ("offer G", checkout.js stuurt product "earcareb"):
  //   1 flesje  = $29 + $4.95 verzending, bij elke refill opnieuw ($33.95 per 28 dagen)
  //   2 flesjes = $49, gratis verzending, cadeaus alleen op de eerste order (Drop-Seal Ear Plugs + Secret Gift); refill $49 per 28 dagen
  // Zelfde Shopify-product, funnel, tag en Klaviyo-lijst als earcare; aliasOf = de sleutel voor bedankpagina/survey.
  earcareb: {
    key: "earcareb", aliasOf: "earcare", title: "Just Jenny™ Ear Care Drops", currency: "usd", market: "us", refill: true,
    insurance: { title: "Shipping Insurance", price: 295 }, noInsurance: true,
    localCurrency: true,
    bundles: {
      1: { qty: 1, price: 2900, compare: 6000, variantId: EAR_IDS.v1, label: "1x Ear Care Drops", shipCode: "flat495", refillPrice: 3395, refillShipCode: "flat495" },
      2: { qty: 2, price: 4900, compare: 17800, variantId: EAR_IDS.v2, label: "2x Ear Care Drops", shipCode: "free",
        gifts: [{ variantId: "gid://shopify/ProductVariant/54501954715914", title: "FREE Drop-Seal Ear Plugs" }, { variantId: "gid://shopify/ProductVariant/54501954814218", title: "FREE Secret Gift" }] },
    },
    membership: { trialDays: 28, price: 4900, intervalDays: 28, name: "Just Jenny Ear Care Refill Plan" },
    shopifyProductId: EAR_IDS.product, funnel: "earcare",
    klaviyoListId: "WFFPpn",
    lookupPrefix: "jj_earcare_usd", paypalProductId: "JJ-EARCARE-REFILL", paypalPlanPrefix: "JJ EarCare B USD",
    portal: false, upsell: false, tag: "ear-care-drops",
    abandoned: true, abandonedEvent: "Ear Care Started Checkout", abandonedUrl: "https://checkout.getjustjenny.com/en/earcare?o=g",
    abandonedImages: { 1: "https://checkout.getjustjenny.com/checkout/assets/email-earcare-pack-1.jpg", 2: "https://checkout.getjustjenny.com/checkout/assets/email-earcare-pack-2.jpg" },
  },
  // Just Jenny™ MicroNeedle Skin Patches — Engels, USD, REFILL elke 28 dagen: checkout.getjustjenny.com/en/smoothpatches
  // Salespagina shop.getjustjenny.com/SmoothPatches (?b=1/3/5 = 1/2/3 dozen). Rebill = zelfde bundel, zelfde prijs; cadeaus alleen op de eerste order.
  // Cadeaus: 1 doos = E-Guide, 2 dozen = + Secret Gift, 3 dozen = + XL MicroNeedle Skin Patches.
  smoothpatches: {
    key: "smoothpatches", title: "Just Jenny™ MicroNeedle Skin Patches", currency: "usd", market: "us", refill: true,
    insurance: { title: "Shipping Insurance", price: 295 }, noInsurance: true,
    bundles: {
      1: { qty: 1, price: 2995, compare: 5800, variantId: SP_IDS.v1, label: "1x MicroNeedle Skin Patches",
        gifts: [{ variantId: SP_IDS.ebook, title: "FREE Principles of Skin Health E-Guide" }] },
      3: { qty: 2, price: 3995, compare: 11600, variantId: SP_IDS.v2, label: "2x MicroNeedle Skin Patches", badge: "MOST POPULAR",
        gifts: [{ variantId: SP_IDS.ebook, title: "FREE Principles of Skin Health E-Guide" }, { variantId: SP_IDS.secret, title: "FREE Secret Gift" }] },
      5: { qty: 3, price: 5995, compare: 17400, variantId: SP_IDS.v3, label: "3x MicroNeedle Skin Patches", badge: "BEST VALUE",
        gifts: [{ variantId: SP_IDS.ebook, title: "FREE Principles of Skin Health E-Guide" }, { variantId: SP_IDS.secret, title: "FREE Secret Gift" }, { variantId: SP_IDS.xl, title: "FREE XL MicroNeedle Skin Patches" }] },
    },
    membership: { trialDays: 28, price: 3995, intervalDays: 28, name: "Just Jenny Skin Patches Refill Plan" },
    shopifyProductId: SP_IDS.product, funnel: "smoothpatches",
    lookupPrefix: "jj_smoothpatches_usd", paypalProductId: "JJ-SMOOTHPATCHES-REFILL", paypalPlanPrefix: "JJ SmoothPatches USD",
    portal: false, upsell: false, abandoned: false, tag: "microneedle-skin-patches",
  },
  // Just Jenny™ Diosmin + Hesperidin Hemorrhoids Capsules — Engels, USD, REFILL elke 28 dagen (zoals Cayenne): checkout.getjustjenny.com/en/hemorrhoids
  // Salespagina /dailytwo (?b=1/3/5 = 1/2/3 potjes). Shopify: product 10759731052810. Cadeaus: 2 potjes = Habit Tracker, 3 = + Discreet Travel Box.
  // Hemorrhoids offer B (A/B-test, 8 dec 2026): checkout.getjustjenny.com/en/hemorrhoids-b — 1 / Buy 1 Get 1 / Buy 2 Get 2, refill elke 28 dagen
  hemorrhoidsb: {
    key: "hemorrhoidsb", title: "Just Jenny™ Diosmin + Hesperidin Hemorrhoids Capsules", currency: "usd", market: "us", refill: true,
    insurance: { title: "Shipping Insurance", price: 295 }, noInsurance: true,
    bundles: {
      1: { qty: 1, price: 3995, compare: 4995, variantId: "gid://shopify/ProductVariant/54306965651722", label: "1x Hemorrhoids Capsules" },
      3: { qty: 2, price: 3995, compare: 9990, variantId: "gid://shopify/ProductVariant/54306965684490", label: "Buy 1 Get 1 FREE (2x Hemorrhoids Capsules)", badge: "MOST POPULAR" },
      5: { qty: 4, price: 7995, compare: 19980, variantId: "gid://shopify/ProductVariant/54308432576778", label: "Buy 2 Get 2 FREE (4x Hemorrhoids Capsules)" },
    },
    membership: { trialDays: 28, price: 3995, intervalDays: 28, name: "Just Jenny Hemorrhoids Refill Plan" },
    shopifyProductId: "10759731052810", funnel: "hemorrhoids",
    lookupPrefix: "jj_hemorrhoidsb_usd", paypalProductId: "JJ-HEMORRHOIDS-B-REFILL", paypalPlanPrefix: "JJ Hemorrhoids B USD",
    portal: false, upsell: false, abandoned: false, tag: "hemorrhoids-capsules", extraTags: ["offer-b"],
  },
  hemorrhoids: {
    key: "hemorrhoids", title: "Just Jenny™ Diosmin + Hesperidin Hemorrhoids Capsules", currency: "usd", market: "us", refill: true,
    insurance: { title: "Shipping Insurance", price: 295 }, noInsurance: true,
    bundles: {
      1: { qty: 1, price: 2995, compare: 6000, variantId: "gid://shopify/ProductVariant/54306965651722", label: "1x Hemorrhoids Capsules" },
      3: { qty: 2, price: 5495, compare: 12000, variantId: "gid://shopify/ProductVariant/54306965684490", label: "2x Hemorrhoids Capsules", badge: "MOST POPULAR",
        gifts: [{ variantId: "gid://shopify/ProductVariant/54306966012170", title: "FREE Habit Tracker" }] },
      5: { qty: 3, price: 7495, compare: 18000, variantId: "gid://shopify/ProductVariant/54306965717258", label: "3x Hemorrhoids Capsules",
        gifts: [{ variantId: "gid://shopify/ProductVariant/54306966012170", title: "FREE Habit Tracker" }, { variantId: "gid://shopify/ProductVariant/54306966044938", title: "FREE Discreet Travel Box" }] },
    },
    membership: { trialDays: 28, price: 5495, intervalDays: 28, name: "Just Jenny Hemorrhoids Refill Plan" },
    shopifyProductId: "10759731052810", funnel: "hemorrhoids",
    lookupPrefix: "jj_hemorrhoids_usd", paypalProductId: "JJ-HEMORRHOIDS-REFILL", paypalPlanPrefix: "JJ Hemorrhoids USD",
    portal: false, upsell: false, abandoned: false, tag: "hemorrhoids-capsules",
  },
  // Just Jenny™ Cayenne Pepper Softgels — Engels, USD, REFILL elke 28 dagen (zoals Sage Leaf): checkout.getjustjenny.com/en/cayenne
  // Salespagina cayenne.getjustjenny.com (?b=1/3/5 = 1/2/3 zakken). Shopify: product 10722937110794.
  // gifts: gratis cadeaus op de eerste order (€0-regels): 2 zakken = Bamboo Lid Glass Jar, 3 zakken = jar + On-the-Go Softgel Case.
  cayenne: {
    key: "cayenne", title: "Just Jenny™ Cayenne Pepper Softgels", currency: "usd", market: "us", refill: true,
    insurance: { title: "Shipping Insurance", price: 295 }, noInsurance: true, // verzekering voorlopig uit (18 nov 2026)
    localCurrency: true, // prijs in de munt van het land (IP): GBP/CAD/AUD/NZD, zelfde cijfer
    bundles: {
      1: { qty: 1, price: 2995, compare: 5995, variantId: "gid://shopify/ProductVariant/54151256277258", label: "1x Cayenne Pepper Softgels" },
      3: { qty: 2, price: 4995, compare: 17985, variantId: "gid://shopify/ProductVariant/54151256310026", label: "2x Cayenne Pepper Softgels", badge: "MOST POPULAR",
        gifts: [{ variantId: "gid://shopify/ProductVariant/53006475067658", title: "FREE Bamboo Lid Glass Jar" }] },
      5: { qty: 3, price: 8995, compare: 29975, variantId: "gid://shopify/ProductVariant/54151256342794", label: "3x Cayenne Pepper Softgels",
        gifts: [{ variantId: "gid://shopify/ProductVariant/53006475067658", title: "FREE Bamboo Lid Glass Jar" }, { variantId: "gid://shopify/ProductVariant/53006500364554", title: "FREE On-the-Go Softgel Case" }] },
    },
    membership: { trialDays: 28, price: 4995, intervalDays: 28, name: "Just Jenny Cayenne Refill Plan" },
    shopifyProductId: "10722937110794", funnel: "cayenne",
    lookupPrefix: "jj_cayenne_usd", paypalProductId: "JJ-CAYENNE-REFILL", paypalPlanPrefix: "JJ Cayenne USD",
    portal: false, upsell: false, tag: "cayenne-pepper",
    // Abandoned cart (30 nov 2026): Klaviyo-event "Cayenne Started Checkout"; terugkeerlink naar /en/cayenne, geen kortingscode/cadeau-links
    abandoned: true, abandonedEvent: "Cayenne Started Checkout", abandonedUrl: "https://checkout.getjustjenny.com/en/cayenne",
    abandonedImages: { 1: "https://cayenne.getjustjenny.com/cayenne/email/pouch-thumb.jpg", 3: "https://cayenne.getjustjenny.com/cayenne/email/bundle-2.jpg", 5: "https://cayenne.getjustjenny.com/cayenne/email/bundle-3.jpg" },
  },
};
// Membership van een bestelling. Refill-product (Sage Leaf): de bundel zelf, elke 28 dagen opnieuw (eerste rebill na 28 dagen).
export function membershipOf(product, bundle) {
  if (product?.refill && bundle) return { ...product.membership, price: bundle.refillPrice || bundle.price, name: `${product.membership.name} — ${bundle.label}`, refill: true };
  return product?.membership;
}
// Gratis cadeau bij sommige bundels (zoals de Shopify-cartlink deed): Shopify-product "Regalo gratuito" (€0).
// Inhoud = het e-book dat de klant op het platform krijgt; de €0-regel komt mee op de Shopify-order.
export const BUNDLE_GIFT = { variantId: "gid://shopify/ProductVariant/53313269072138", title: "Regalo a sorpresa", variant: "Incluso nel tuo ordine", note: "e-book", tag: "gift-ebook" };
export function giftLineItem(currency = "eur") {
  return { variantId: BUNDLE_GIFT.variantId, quantity: 1, priceSet: moneyBag(0, currency) };
}

export function getProduct(key) {
  return PRODUCTS[String(key || "").toLowerCase()] || PRODUCTS.neurotone;
}
export function pickBundleFor(product, b) {
  const n = parseInt(b, 10);
  return product.bundles[n] || product.bundles[3] || product.bundles[2] || Object.values(product.bundles)[0];
}

// Italiaanse provincies (sigla → naam) voor de Provincia-dropdown
export const PROVINCES = [
  ["AG","Agrigento"],["AL","Alessandria"],["AN","Ancona"],["AO","Aosta"],["AR","Arezzo"],["AP","Ascoli Piceno"],["AT","Asti"],["AV","Avellino"],["BA","Bari"],["BT","Barletta-Andria-Trani"],["BL","Belluno"],["BN","Benevento"],["BG","Bergamo"],["BI","Biella"],["BO","Bologna"],["BZ","Bolzano"],["BS","Brescia"],["BR","Brindisi"],["CA","Cagliari"],["CL","Caltanissetta"],["CB","Campobasso"],["CE","Caserta"],["CT","Catania"],["CZ","Catanzaro"],["CH","Chieti"],["CO","Como"],["CS","Cosenza"],["CR","Cremona"],["KR","Crotone"],["CN","Cuneo"],["EN","Enna"],["FM","Fermo"],["FE","Ferrara"],["FI","Firenze"],["FG","Foggia"],["FC","Forlì-Cesena"],["FR","Frosinone"],["GE","Genova"],["GO","Gorizia"],["GR","Grosseto"],["IM","Imperia"],["IS","Isernia"],["SP","La Spezia"],["AQ","L'Aquila"],["LT","Latina"],["LE","Lecce"],["LC","Lecco"],["LI","Livorno"],["LO","Lodi"],["LU","Lucca"],["MC","Macerata"],["MN","Mantova"],["MS","Massa-Carrara"],["MT","Matera"],["ME","Messina"],["MI","Milano"],["MO","Modena"],["MB","Monza e Brianza"],["NA","Napoli"],["NO","Novara"],["NU","Nuoro"],["OR","Oristano"],["PD","Padova"],["PA","Palermo"],["PR","Parma"],["PV","Pavia"],["PG","Perugia"],["PU","Pesaro e Urbino"],["PE","Pescara"],["PC","Piacenza"],["PI","Pisa"],["PT","Pistoia"],["PN","Pordenone"],["PZ","Potenza"],["PO","Prato"],["RG","Ragusa"],["RA","Ravenna"],["RC","Reggio Calabria"],["RE","Reggio Emilia"],["RI","Rieti"],["RN","Rimini"],["RM","Roma"],["RO","Rovigo"],["SA","Salerno"],["SS","Sassari"],["SV","Savona"],["SI","Siena"],["SR","Siracusa"],["SO","Sondrio"],["SU","Sud Sardegna"],["TA","Taranto"],["TE","Teramo"],["TR","Terni"],["TO","Torino"],["TP","Trapani"],["TN","Trento"],["TV","Treviso"],["TS","Trieste"],["UD","Udine"],["VA","Varese"],["VE","Venezia"],["VB","Verbano-Cusio-Ossola"],["VC","Vercelli"],["VR","Verona"],["VV","Vibo Valentia"],["VI","Vicenza"],["VT","Viterbo"],
];

export function pickBundle(b) {
  const n = parseInt(b, 10);
  return BUNDLES[n] ? BUNDLES[n] : BUNDLES[3]; // standaard: de bestseller
}

export function pickShipping(code) {
  return SHIPPING[code] ? SHIPPING[code] : SHIPPING.insured;
}

export function totals(bundle, shipping) {
  const subtotal = bundle.price;
  const ship = shipping.price;
  return { subtotal, shipping: ship, total: subtotal + ship };
}

export const fmtEur = (cents) => (cents / 100).toLocaleString("it-IT", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " €";

// Tracking-parameters die van de salespagina meekomen (jjb-track.js) → Stripe-metadata
export const TRACK_KEYS = ["ad_id", "adset_id", "campaign_id", "fbclid", "fbc", "fbp", "vid", "utm_source", "utm_campaign", "utm_content", "first_touch", "host", "path", "pgs"];
