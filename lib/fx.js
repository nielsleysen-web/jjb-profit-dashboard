// lib/fx.js — wisselkoersen om bedragen in dollar te tonen (ECB-koersen via frankfurter.app).
// 6 uur in het geheugen; lukt het ophalen niet, dan een vaste terugvalkoers.
import axios from "axios";

const FALLBACK = { USD: 1, EUR: 0.86, GBP: 0.75, CAD: 1.37, AUD: 1.52, NZD: 1.7 }; // eenheden per 1 USD
let cache = { at: 0, rates: null, live: false };

export async function usdRates() {
  if (cache.rates && Date.now() - cache.at < 6 * 3600e3) return cache;
  try {
    const r = await axios.get("https://api.frankfurter.app/latest", { params: { from: "USD" }, timeout: 8000 });
    if (!r.data?.rates?.EUR) throw new Error("no rates");
    cache = { at: Date.now(), rates: { ...FALLBACK, ...r.data.rates, USD: 1 }, live: true, date: r.data.date || null };
  } catch (e) {
    console.warn("FX-koersen niet opgehaald, terugvalkoers:", e.message);
    if (!cache.rates) cache = { at: Date.now() - 5 * 3600e3, rates: FALLBACK, live: false }; // over 1 uur opnieuw proberen
  }
  return cache;
}

// Bedrag in `currency` → USD
export function toUSD(amount, currency, rates) {
  const r = (rates || FALLBACK)[String(currency || "EUR").toUpperCase()];
  return r ? amount / r : amount;
}
