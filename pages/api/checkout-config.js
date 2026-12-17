// pages/api/checkout-config.js
// Publieke instellingen voor de checkout-pagina (public/checkout). Zo staan er geen sleutels
// in de (publieke) repo: alles komt uit de Vercel-omgevingsvariabelen.
//   NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY  pk_test_… of pk_live_…
//   STRIPE_PAYPAL=1                     PayPal tonen (eerst aanzetten in Stripe → Betaalmethoden)
//   META_PIXEL_ID                       optioneel: Meta Pixel op de checkout
//   META_TRACKING=off                   alle Meta-events vanuit deze code uit (pixel + CAPI); zie lib/meta-capi.js
//   PAYPAL_CLIENT_ID (+ PAYPAL_ENV)     PayPal-knoppen (rechtstreeks, buiten Stripe)

import { pixelFor } from "../../lib/pixels";

export default function handler(req, res) {
  const px = pixelFor(req.query?.host); // pixel per landingsdomein (lib/pixels.js)
  res.setHeader("Cache-Control", "no-store");
  res.status(200).json({
    stripePk: process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY || "",
    paypal: process.env.STRIPE_PAYPAL === "1",
    // META_TRACKING=off → geen Meta Pixel en geen CAPI vanuit de checkout (externe tracking, bv. WeTracked)
    pixelId: String(process.env.META_TRACKING || "").toLowerCase() === "off" ? "" : px.id || "",
    paypalClientId: process.env.PAYPAL_CLIENT_SECRET ? process.env.PAYPAL_CLIENT_ID || "" : "",
    // A/B-test order bump UrinaPatches (Spray Neutralizzante): % bezoekers dat de bump ziet (JJ_BUMP_AB; "off" = 0, leeg = 50)
    bumpSplit: String(process.env.JJ_BUMP_AB || "50").toLowerCase() === "off" ? 0 : Math.max(0, Math.min(100, parseInt(process.env.JJ_BUMP_AB || "50", 10) || 0)),
  });
}
