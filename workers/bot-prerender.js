// tokenhealthscan-bot-prerender v2.3 (2026-12-28: two addresses that never had a page redirect), v2.2 2026-12-14, v2.0 2026-08-05
// Changes vs v1 (deployed as tokenhealthscan-bot-prerender):
// - Hard 404 propagation (mangabeira-snapshot-router v2.6 pattern):
//   when a bot hits a known dynamic route pattern (/token/:sym,
//   /publications/:slug, /agent-scan/:chain/:id) and seo-snapshot
//   returns 404, serve a real 404 page instead of falling through
//   to the SPA origin (which returns index.html at 200 = soft 404).
// - Bots on fully unknown routes get X-Robots-Tag: noindex on the
//   origin response so junk URLs can never be indexed.
// - Static-file proxy + og-image fix behavior unchanged.
// v2.1 (2026-12-14): the site outlives its backend. Every good sitemap, static file and bot snapshot is also kept
// in KV (binding LAST_GOOD, refreshed at most every 6 h, expires 14 days after the last refresh). When Supabase
// answers an error (the 2026-12-07 egress block: HTTP 402 for 7+ days, Googlebot got the empty app shell on every
// token page and the old 22-URL sitemap), the worker serves that copy with x-served-by: cf-worker-last-good.
// A real 404 (a removed page) is never answered from the copy. Drill: header x-ths-drill: <DRILL_KEY> makes the
// worker treat Supabase as failing for that request only.
// v2.2 (2026-12-14): people, not only bots, get the readable copy while the backend is down. A page view checks Supabase's API root
// (one keyed one-row read, cached 60 s at the edge; 402/5xx = down) and, when down, serves the saved snapshot with a short notice instead of the
// app shell that cannot load its data. When Supabase answers again, people get the app as before; no switch to flip back. Diagnosis: manga-os-v4 docs/diagnoses/2026-12-14-ths-backend-down.md

const FIXED_OG_IMAGE = "https://tokenhealthscan.com/lovable-uploads/tokenhealthscan-og.png";

async function fixOgImage(response) {
  const ct = response.headers.get("content-type") || "";
  if (!ct.includes("text/html")) return response;
  const text = await response.text();
  if (!text.includes("storage.googleapis.com/gpt-engineer-file-uploads")) return new Response(text, response);
  const fixed = text.replace(/https:\/\/storage\.googleapis\.com\/gpt-engineer-file-uploads\/[^"]+/g, FIXED_OG_IMAGE);
  return new Response(fixed, { status: response.status, headers: response.headers });
}

const SUPABASE_PROJECT = "qaqebpcqespvzbfwawlp";
const SUPABASE_URL = `https://${SUPABASE_PROJECT}.supabase.co`;
const SITEMAP_BUCKET = "sitemaps";
const STATIC_FILE_BUCKET = "seo-snapshots";

const STORAGE_PROXY_PATHS = {
  "/sitemap.xml": {
    url: `${SUPABASE_URL}/storage/v1/object/public/${SITEMAP_BUCKET}/sitemap.xml`,
    contentType: "application/xml; charset=utf-8"
  },
  "/llms.txt": {
    url: `${SUPABASE_URL}/storage/v1/object/public/${STATIC_FILE_BUCKET}/llms.txt`,
    contentType: "text/plain; charset=utf-8"
  },
  "/llms-full.txt": {
    url: `${SUPABASE_URL}/storage/v1/object/public/${STATIC_FILE_BUCKET}/llms-full.txt`,
    contentType: "text/plain; charset=utf-8"
  },
  "/rss.xml": {
    url: `${SUPABASE_URL}/functions/v1/rss-feed`,
    contentType: "application/rss+xml; charset=utf-8"
  },
  "/f8a3d2e1b4c7059e6a8f3b2d1e4c7059.txt": {
    url: `${SUPABASE_URL}/storage/v1/object/public/${STATIC_FILE_BUCKET}/f8a3d2e1b4c7059e6a8f3b2d1e4c7059.txt`,
    contentType: "text/plain; charset=utf-8"
  }
};

// 301 map for renamed slugs. Renaming a published URL without a redirect
// strands whatever equity it earned and can leave a duplicate live. Kept
// as data so future renames are a one-line addition.
// 2026-08-06: best-token-scanners-2026 -> best-token-scanners (dropped the
// year so the URL is reusable when the article is refreshed annually; the
// year stays in the <title> for CTR/freshness).
const REDIRECTS = {
  "/publications/best-token-scanners-2026": "/publications/best-token-scanners",
  "/publications/state-of-token-health-q3-2026": "/publications/state-of-token-health",
  // 2026-12-28: crawlers got a stored copy here, visitors "page not found"
  "/token-directory": "/token",
  "/token-sniffer-comparison": "/token-sniffer-vs-tokenhealthscan"
};

const BOT_UA_REGEX = /bot|crawler|spider|crawling|googlebot|google-inspectiontool|googleother|bingbot|duckduckbot|duckassistbot|slurp|yandexbot|baiduspider|applebot|applebot-extended|gptbot|chatgpt-user|oai-searchbot|claudebot|anthropic-ai|claude-web|perplexitybot|perplexity-user|google-extended|gemini|ccbot|meta-externalagent|meta-externalfetcher|facebookbot|facebookexternalhit|twitterbot|linkedinbot|whatsapp|telegrambot|discordbot|slackbot|redditbot|pinterestbot|bytespider|amazonbot|cohere-ai|mistralai|xai|grok|diffbot|petalbot|youbot|kagibot|lighthouse|chrome-lighthouse|screaming frog|ahrefsbot|semrushbot|mj12bot|dotbot|sitebulb|mozcrawler/i;

const STATIC_ROUTES = new Set([
  "/",
  "/pricing",
  "/token",
  "/token-directory",
  "/token-scan-guide",
  "/token-sniffer-comparison",
  "/token-sniffer-vs-tokenhealthscan",
  "/solana-launchpads",
  "/ethereum-launchpads",
  "/ai-agents",
  "/agent-directory",
  "/agent-scan",
  "/copilot",
  "/publications",
  "/privacy",
  "/terms",
  "/ltd"
]);

const DYNAMIC_ROUTES = [
  /^\/token\/[^/]+$/,
  /^\/agent-scan\/[^/]+\/[^/]+$/,
  /^\/publications\/[^/]+$/
];

function normalizePath(pathname) {
  let path = pathname || "/";
  path = path.replace(/\/{2,}/g, "/");
  if (path.length > 1) path = path.replace(/\/+$/, "");
  return path || "/";
}

function isStaticRoute(pathname) {
  return STATIC_ROUTES.has(pathname);
}

function isDynamicRoute(pathname) {
  return DYNAMIC_ROUTES.some((pattern) => pattern.test(pathname));
}

function isKnownRoute(pathname) {
  return isStaticRoute(pathname) || isDynamicRoute(pathname);
}

function isBot(request) {
  return BOT_UA_REGEX.test(request.headers.get("user-agent") || "");
}

function wantsHtml(request) {
  const accept = request.headers.get("accept") || "";
  return !accept || accept.includes("text/html") || accept.includes("*/*");
}

function notFoundPage(pathname) {
  const body = `<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>404 Not Found | Token Health Scan</title>
<meta name="robots" content="noindex"/>
</head><body style="font-family:system-ui;max-width:600px;margin:10vh auto;padding:24px;background:#0a0a0f;color:#e5e7eb">
<h1>404 — Page not found</h1>
<p>The page <code>${pathname.replace(/[<>&"']/g, "")}</code> does not exist.</p>
<p><a href="https://tokenhealthscan.com/" style="color:#a78bfa">Token Health Scan home</a> · <a href="https://tokenhealthscan.com/token" style="color:#a78bfa">Token directory</a></p>
</body></html>`;
  return new Response(body, {
    status: 404,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "public, max-age=300",
      "x-served-by": "cf-worker-404"
    }
  });
}

const LAST_GOOD_TTL_S = 14 * 24 * 3600;
const LAST_GOOD_REFRESH_MS = 6 * 3600 * 1000;

function drill(request, env) {
  const key = env && env.DRILL_KEY;
  return !!key && request.headers.get("x-ths-drill") === key;
}

// Keep the copy fresh without spending KV writes on every hit (free tier: 1,000 writes a day).
async function keepLastGood(env, ctx, key, body, contentType) {
  if (!env || !env.LAST_GOOD || !body) return;
  const work = (async () => {
    const { metadata } = await env.LAST_GOOD.getWithMetadata(key);
    if (metadata && Date.now() - metadata.at < LAST_GOOD_REFRESH_MS) return;
    await env.LAST_GOOD.put(key, body, { expirationTtl: LAST_GOOD_TTL_S, metadata: { at: Date.now(), ct: contentType } });
  })().catch(() => {});
  if (ctx && ctx.waitUntil) ctx.waitUntil(work); else await work;
}

async function serveLastGood(env, key, servedFor) {
  if (!env || !env.LAST_GOOD) return null;
  const { value, metadata } = await env.LAST_GOOD.getWithMetadata(key);
  if (!value) return null;
  return new Response(value, {
    status: 200,
    headers: {
      "content-type": (metadata && metadata.ct) || "text/html; charset=utf-8",
      "cache-control": "public, max-age=60",
      "x-served-by": "cf-worker-last-good",
      "x-last-good-for": servedFor,
      "x-last-good-at": metadata && metadata.at ? new Date(metadata.at).toISOString() : "unknown"
    }
  });
}

async function proxyStaticFile(pathname, request, env, ctx) {
  const target = STORAGE_PROXY_PATHS[pathname];
  if (!target) return null;
  if (drill(request, env)) return serveLastGood(env, `file:${pathname}`, "drill");
  const upstream = await fetch(target.url, {
    headers: {
      "user-agent": request.headers.get("user-agent") || "tokenhealthscan-worker",
      accept: target.contentType
    },
    cf: { cacheTtl: 300, cacheEverything: true }
  });
  if (!upstream.ok) return serveLastGood(env, `file:${pathname}`, `upstream ${upstream.status}`);
  const text = await upstream.text();
  await keepLastGood(env, ctx, `file:${pathname}`, text, target.contentType);
  return new Response(text, {
    status: upstream.status,
    headers: {
      "content-type": target.contentType,
      "cache-control": "public, max-age=300, s-maxage=600",
      "x-served-by": pathname === "/sitemap.xml" ? "cf-worker-sitemap-storage" : "cf-worker-static-proxy"
    }
  });
}

// Returns a Response (snapshot 200 or propagated 404) or null on upstream error.
//
// 2026-08-07: s-maxage was 86400 with stale-while-revalidate=604800 (7 days).
// The publish pipeline updates the origin (Supabase storage) correctly but
// never purges Cloudflare's edge cache, and the CLOUDFLARE_API_TOKEN_CLAUDE
// token lacks Zone.Cache Purge scope, so there is no purge path today. That
// combination meant an edited article's cached response at the edge could
// keep serving pre-edit (or, worse, an early placeholder-era) content to
// bots/crawlers for up to a week after a real publish, with no visible
// signal that anything was wrong — found when best-token-scanners/
// token-sniffer-alternatives kept serving a stale non-matching title hours
// after a verified-correct republish. Until cache purge is wired into the
// publish pipeline (needs the token scope granted first), keep this TTL
// short so a stale edge entry self-heals in minutes, not days.
async function serveSnapshot(pathname, request, env, ctx) {
  if (drill(request, env)) return serveLastGood(env, `snap:${pathname}`, "drill");
  const snapshotUrl = `${SUPABASE_URL}/functions/v1/seo-snapshot?path=${encodeURIComponent(pathname)}`;
  const upstream = await fetch(snapshotUrl, {
    cf: { cacheTtl: 120, cacheEverything: true }
  });
  if (upstream.ok) {
    const html = await upstream.text();
    await keepLastGood(env, ctx, `snap:${pathname}`, html, "text/html; charset=utf-8");
    return new Response(html, {
      status: 200,
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "public, max-age=120, s-maxage=300, stale-while-revalidate=1800",
        "x-robots-tag": "index, follow",
        "x-served-by": "cf-worker-snapshot",
        "x-snapshot-source": upstream.headers.get("x-snapshot-source") || "unknown"
      }
    });
  }
  // v2.0: propagate hard 404 for dynamic routes whose slug doesn't exist
  // (seo-snapshot returns 404 only for unknown content; 5xx falls through).
  if (upstream.status === 404 && isDynamicRoute(pathname)) {
    return notFoundPage(pathname);
  }
  // v2.1: the backend is failing (402 quota, 5xx): serve the last good snapshot, else fall through to the SPA.
  if (upstream.status !== 404) return serveLastGood(env, `snap:${pathname}`, `upstream ${upstream.status}`);
  return null;
}

// Is Supabase refusing service? One tiny keyed read (one row, one column), cached 60 s per edge location. The key is the site's public
// publishable key (it ships in the frontend bundle). Without a key the gateway answers 401 even while restricted, so a keyless probe
// cannot tell (found on the first v2.2 deploy, 2026-12-14).
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_sHhD_OIzuMzNfDqCVbkrDg_TcF_yaGP";
async function backendDown() {
  try {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/token_reports?select=token_symbol&limit=1`, {
      headers: { apikey: SUPABASE_PUBLISHABLE_KEY },
      cf: { cacheEverything: true, cacheTtlByStatus: { "200-599": 60 } },
    });
    return r.status === 402 || r.status >= 500;
  } catch { return true; }
}

const OUTAGE_NOTICE = `<div role="status" style="background:#1f2937;color:#f9fafb;padding:10px 16px;font:15px/1.5 system-ui,sans-serif;text-align:center">`
  + `Live scans are paused for maintenance. You are reading the last published version of this page.</div>`;

async function withNotice(response) {
  const html = await response.text();
  const body = /<body[^>]*>/i.test(html) ? html.replace(/<body[^>]*>/i, (m) => m + OUTAGE_NOTICE) : OUTAGE_NOTICE + html;
  const h = new Headers(response.headers);
  h.set("cache-control", "no-store");
  h.set("x-served-by", "cf-worker-last-good-human");
  return new Response(body, { status: 200, headers: h });
}

async function addNoindex(response) {
  const r = new Response(response.body, response);
  r.headers.set("x-robots-tag", "noindex");
  return r;
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const pathname = normalizePath(url.pathname);

    const redirectTo = REDIRECTS[pathname];
    if (redirectTo) {
      return Response.redirect(`https://tokenhealthscan.com${redirectTo}`, 301);
    }

    if (STORAGE_PROXY_PATHS[pathname]) {
      const fileResponse = await proxyStaticFile(pathname, request, env, ctx);
      if (fileResponse) return fileResponse;
      return fetch(request);
    }

    const botHtml = request.method === "GET" && wantsHtml(request) && isBot(request);

    if (botHtml && isKnownRoute(pathname)) {
      const snapshot = await serveSnapshot(pathname, request, env, ctx);
      if (snapshot) return snapshot;
    }

    // v2.2: a person on a known page while Supabase is down gets the readable copy, not an app that cannot load its data.
    const humanHtml = request.method === "GET" && !botHtml && isKnownRoute(pathname) && (request.headers.get("accept") || "").includes("text/html");
    if (humanHtml && (drill(request, env) || await backendDown())) {
      const copy = await serveLastGood(env, `snap:${pathname}`, "backend down");
      if (copy) return withNotice(copy);
    }

    const originResp = await fetch(request);

    // v2.0: bots on unknown routes must never index the SPA shell.
    if (botHtml && !isKnownRoute(pathname)) {
      return addNoindex(await fixOgImage(originResp));
    }

    return fixOgImage(originResp);
  }
};
