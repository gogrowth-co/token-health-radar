// Every request has a time limit (2026-12-29). Without one, an answer that never came left the page on "Loading" until a reload.
// The limits are longer than the slowest normal answer of each kind; the page then says it could not load and offers "Try again".
const QUICK_FUNCTIONS = /\/functions\/v1\/(check-scan-access|moralis-token-search|fetch-agent-directory|create-checkout|customer-portal|x402-ledger)\b/;

export function limitFor(url: string, method = "GET"): number {
  if (QUICK_FUNCTIONS.test(url)) return 30_000;
  if (/\/functions\/v1\/mcp-chat\b/.test(url)) return 75_000;
  if (/\/functions\/v1\/scan-agent\b/.test(url)) return 45_000; // its own steps stop after 5 seconds each
  if (/\/rest\/v1\/(?!rpc\/)/.test(url) && /^(GET|HEAD)$/i.test(method)) return 12_000;
  if (/\/(rest|auth)\/v1\//.test(url)) return 30_000;
  return 150_000; // scans, reports and images: the server's own limit
}

export function fetchWithLimit(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  const ms = limitFor(url, init.method ?? (input instanceof Request ? input.method : "GET"));
  const stop = new AbortController();
  // Not cleared when the headers arrive: a body that never ends is cut off too. Aborting a finished request does nothing.
  setTimeout(() => stop.abort(new DOMException(`No answer in ${ms / 1000} seconds`, "TimeoutError")), ms);
  const outer = init.signal;
  if (outer?.aborted) stop.abort(outer.reason);
  else outer?.addEventListener("abort", () => stop.abort(outer.reason), { once: true });
  return fetch(input, { ...init, signal: stop.signal });
}

/** The answer never came: a time limit, a dropped connection, or a function that could not be reached. Not an answer such as "not found". */
export function isConnectionError(error: unknown): boolean {
  const e = error as { name?: string; message?: string } | null;
  return /FunctionsFetchError|TimeoutError|AbortError/.test(e?.name ?? "")
    || /TimeoutError|AbortError|No answer in \d|failed to (fetch|send)|load failed|networkerror|network connection|aborted/i.test(e?.message ?? "");
}
