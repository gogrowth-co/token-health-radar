// The pages state what the billing code enforces: the price list the site reads (src/lib/plans.ts) and the limits the webhook
// writes must be the same numbers. Before 2026-12-28 the home page promised 1 scan a day, unlimited Pro and $100 a year.
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { FREE_SCAN_LIMIT, PRO_SCAN_LIMIT } from "./billing.ts";
import { FREE_SCANS, PLANS, PLAN_LINE, PRO_ANNUAL_USD, PRO_MONTHLY_USD, PRO_SCANS_PER_MONTH } from "../../../src/lib/plans.ts";

Deno.test("the site's price list equals the limits the billing code writes", () => {
  assertEquals(FREE_SCANS, FREE_SCAN_LIMIT);
  assertEquals(PRO_SCANS_PER_MONTH, PRO_SCAN_LIMIT);
});

Deno.test("the Stripe prices named in billing.ts are the ones the site states", async () => {
  const billing = await Deno.readTextFile(new URL("./billing.ts", import.meta.url));
  assertEquals(billing.includes(`// $${PRO_MONTHLY_USD} / month`), true);
  assertEquals(billing.includes(`// $${PRO_ANNUAL_USD} / year`), true);
});

Deno.test("every plan text carries the same numbers", () => {
  assertEquals(PLANS.free.features[0], "3 lifetime Pro Scans");
  assertEquals(PLANS.proMonthly.features[0], "10 Pro Scans per month");
  assertEquals(PLANS.proAnnual.discount, "Save $120 (50%)");
  assertEquals(PLAN_LINE, "Free: 3 lifetime Pro scans · Pro: $20/month or $120/year, 10 Pro scans a month");
});
