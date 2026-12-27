// GA4 product events (2026-11-18). They go through the gtag queue that index.html starts (window.dataLayer + window.gtag,
// configured for G-X9EQHXBVCS before the deferred gtag.js loads), so an event fired before the library arrives is sent once it does.
// A gtag command is an Arguments object, not an {event} object, so the GTM container's custom-event triggers (Reddit, Clarity)
// do not fire on these. Never send a wallet, an email or a token address: chain, score bucket and plan only.
type Params = Record<string, string | number | boolean | null | undefined>;

export function track(event: string, params: Params = {}): void {
  try {
    const w = window as unknown as { dataLayer?: unknown[]; gtag?: (...args: unknown[]) => void };
    if (typeof w.gtag === "function") { w.gtag("event", event, params); return; }
    w.dataLayer = w.dataLayer || [];
    // the same shape gtag() pushes, for a page that runs before index.html's queue exists
    (function gtagPush(..._args: unknown[]) { w.dataLayer!.push(arguments); })("event", event, params);
  } catch {
    // analytics never breaks the product
  }
}

/** A score as a coarse bucket: enough to read funnels, never the token itself. */
export function scoreBucket(score: number | null | undefined): string {
  if (score == null || !Number.isFinite(score)) return "unscored";
  if (score >= 80) return "80-100";
  if (score >= 60) return "60-79";
  if (score >= 40) return "40-59";
  return "0-39";
}

// Crawlers that run JavaScript open /scan-loading directly and leave at once: the 200 scan_started of 8 to 27 Dec 2026 had about
// 1 second of engagement in all, and 191 came from an 800x600 screen (headless Chrome's default; no real desktop or phone has it). They are counted under
// their own name, never dropped, so "scans started" means people.
const BOT_UA = /headless|bot\b|crawler|spider|externalagent|externalhit|googleother|inspectiontool|lighthouse/i;

export function isAutomatedVisit(): boolean {
  try {
    if (navigator.webdriver) return true;
    if (BOT_UA.test(navigator.userAgent)) return true;
    return window.screen.width === 800 && window.screen.height === 600;
  } catch {
    return false;
  }
}

/** scan_started, scan_completed or scan_failed; the same with _auto for a crawler. Every started scan ends as completed, failed or left. */
export function trackScan(stage: "started" | "completed" | "failed", params: Params = {}): void {
  track(`scan_${stage}${isAutomatedVisit() ? "_auto" : ""}`, params);
}

/** Why a scan failed, as a short code: http_402, http_429, network, rejected. Never the message (it can name the token). */
export function scanFailReason(error: unknown): string {
  const e = error as { context?: { status?: unknown }; name?: string; message?: string } | null;
  if (typeof e?.context?.status === "number") return `http_${e.context.status}`;
  if (e?.name === "FunctionsFetchError" || /failed to (fetch|send)|network|timeout/i.test(e?.message ?? "")) return "network";
  return "rejected";
}

const PENDING_CHECKOUT = "ths_pending_checkout";

/** begin_checkout, and remember the plan so the return page can send purchase once. */
export function trackBeginCheckout(plan: string, priceId: string): void {
  track("begin_checkout", { plan, price_id: priceId, currency: "USD" });
  try { sessionStorage.setItem(PENDING_CHECKOUT, JSON.stringify({ plan, priceId })); } catch { /* storage blocked */ }
}

/** purchase on the checkout return page; at most once per checkout that this browser started. */
export function trackPurchaseOnce(): void {
  let pending: { plan?: string; priceId?: string } | null = null;
  try {
    pending = JSON.parse(sessionStorage.getItem(PENDING_CHECKOUT) || "null");
    sessionStorage.removeItem(PENDING_CHECKOUT);
  } catch { /* storage blocked */ }
  if (!pending) return;
  track("purchase", { plan: pending.plan, price_id: pending.priceId, currency: "USD", transaction_id: `${pending.priceId}-${Date.now()}` });
}
