// The one price list. Every page that states a plan reads it here: the pricing page, the home page, the Terms, the upgrade
// prompts. The numbers are what the product enforces and charges (supabase/functions/stripe-webhook/billing.ts: FREE_SCAN_LIMIT 3,
// PRO_SCAN_LIMIT 10, the $20 a month and $120 a year Stripe prices). Change them there and here together.
// Before 2026-12-28 the home page said 1 scan a day, unlimited Pro and $100 a year while the pricing page and the code said otherwise.
export const FREE_SCANS = 3;
export const PRO_SCANS_PER_MONTH = 10;
export const PRO_MONTHLY_USD = 20;
export const PRO_ANNUAL_USD = 120;
const annualSaving = PRO_MONTHLY_USD * 12 - PRO_ANNUAL_USD;

export const PLANS = {
  free: {
    name: "Free",
    price: "0",
    interval: "forever",
    features: [`${FREE_SCANS} lifetime Pro Scans`, "Basic token security checks", "Token metadata analysis", "Shareable scan results"],
    limitation: `Limited to ${FREE_SCANS} total Pro Scans`,
  },
  proMonthly: {
    name: "Pro Monthly",
    price: String(PRO_MONTHLY_USD),
    interval: "per month",
    features: [
      `${PRO_SCANS_PER_MONTH} Pro Scans per month`,
      "Advanced security analysis",
      "Tokenomics deep dive",
      "Community signal tracking",
      "Developer activity checks",
      "Liquidity analysis",
      "Download reports as PDF",
    ],
  },
  proAnnual: {
    name: "Pro Annual",
    price: String(PRO_ANNUAL_USD),
    interval: "per year",
    discount: `Save $${annualSaving} (${Math.round((annualSaving / (PRO_MONTHLY_USD * 12)) * 100)}%)`,
    features: [
      `${PRO_SCANS_PER_MONTH} Pro Scans per month`,
      "Advanced security analysis",
      "Tokenomics deep dive",
      "Community signal tracking",
      "Developer activity checks",
      "Liquidity analysis",
      "Download reports as PDF",
      "Priority support",
    ],
  },
} as const;

/** One line for small print: "Free: 3 lifetime Pro scans · Pro: $20/month or $120/year, 10 Pro scans a month". */
export const PLAN_LINE = `Free: ${FREE_SCANS} lifetime Pro scans · Pro: $${PRO_MONTHLY_USD}/month or $${PRO_ANNUAL_USD}/year, ${PRO_SCANS_PER_MONTH} Pro scans a month`;
