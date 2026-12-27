/**
 * regenerate-seo-snapshot — write per-route HTML into the `seo-snapshots`
 * Storage bucket so bots get first-byte HTML without a live build.
 *
 * Auth: requires either
 *   - Authorization: Bearer <project secret key> (new sb_secret_ key; legacy service_role only until the switch-off)
 *   - x-internal-secret: <INTERNAL_API_SECRET>
 *
 * Body:
 *   { kind: 'token',  symbol: 'aave' }
 *   { kind: 'agent',  chain: 'eip155:1', agentId: '0xabc' }
 *   { kind: 'static', path: '/pricing' }
 *   { kind: 'all-static' }
 *
 * Triggered by:
 *   - run-token-scan   (after a successful scan)
 *   - scan-agent       (after a successful agent scan)
 *   - regenerate-static-snapshots (cron)
 *   - admin one-off backfill
 */

import { projectKeyRole } from '../_shared/authGuard.ts';
import { serviceKey } from '../_shared/keys.ts';
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  pathToStorageKey,
  renderStaticPage,
  renderTokenPage,
  renderAgentPage,
  STATIC_ROUTES,
  type TokenSnapshotInput,
} from "../_shared/seoHtml.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-internal-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  serviceKey()!,
);

async function isAuthorized(req: Request): Promise<boolean> {
  const internal = req.headers.get("x-internal-secret");
  if (internal && internal === Deno.env.get("INTERNAL_API_SECRET")) return true;

  const auth = req.headers.get("Authorization") || "";
  const token = auth.replace(/^Bearer\s+/i, "");
  if (token && (await projectKeyRole(token)) === "service_role") return true;

  return false;
}

async function uploadHtml(path: string, html: string): Promise<void> {
  const key = pathToStorageKey(path);
  const { error } = await supabase.storage.from("seo-snapshots").upload(key, html, {
    upsert: true,
    contentType: "text/html; charset=utf-8",
    cacheControl: "300",
  });
  if (error) throw error;
}

// Enrichment blocks injected into bucket snapshots by ops tooling
// (SPA-content extraction, hub link lists). A template re-render must
// carry them forward, not wipe them — regenerating from STATIC_DEFS
// alone silently reverted enriched pages to thin stubs (2026-08-05).
const ENRICHMENT_MARKERS: Array<[string, string]> = [
  ["<!-- ths-spa-content -->", "<!-- /ths-spa-content -->"],
  ["<!-- ths-rich-content -->", "<!-- /ths-rich-content -->"],
  ["<!-- ths-hub-links -->", "<!-- /ths-hub-links -->"],
];

async function preserveEnrichment(path: string, freshHtml: string): Promise<string> {
  const key = pathToStorageKey(path);
  const { data } = await supabase.storage.from("seo-snapshots").download(key);
  if (!data) return freshHtml;
  const existing = await data.text();
  let html = freshHtml;
  for (const [open, close] of ENRICHMENT_MARKERS) {
    const start = existing.indexOf(open);
    const end = existing.indexOf(close);
    if (start === -1 || end === -1) continue;
    const block = existing.slice(start, end + close.length);
    if (!html.includes(open)) {
      html = html.replace("</main>", `${block}</main>`);
    }
  }
  return html;
}

async function regenStatic(path: string): Promise<string> {
  const html = renderStaticPage(path);
  if (!html) throw new Error(`Unknown static route: ${path}`);
  await uploadHtml(path, await preserveEnrichment(path, html));
  return path;
}

async function regenAllStatic(): Promise<string[]> {
  const out: string[] = [];
  for (const p of STATIC_ROUTES) {
    try {
      out.push(await regenStatic(p));
    } catch (e) {
      console.error(`[regen-static] ${p} failed:`, e);
    }
  }
  return out;
}

async function regenToken(symbol: string): Promise<string> {
  const sym = symbol.toLowerCase();
  const { data: report, error } = await supabase
    .from("token_reports")
    .select("*")
    .ilike("token_symbol", sym)
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  if (!report) throw new Error(`No token_reports row for ${sym}`);

  const { data: cache } = await supabase
    .from("token_data_cache")
    .select("*")
    .eq("token_address", (report.token_address || "").toLowerCase())
    .maybeSingle();

  const rc: any = report.report_content || {};
  // Scores live under report_content.metadata (metadata.scores /
  // metadata.overallScore) — the top-level rc.scores path was never
  // populated, so every regenerated snapshot served "—/100" to bots
  // whenever this function fired (e.g. on every run-token-scan
  // completion). Same fix as seo-snapshot/index.ts, 2026-08-05.
  const meta: any = rc?.metadata || {};
  const scores = rc?.scores || meta?.scores || {};
  const input: TokenSnapshotInput = {
    symbol: sym,
    name: report.token_name || cache?.name || meta?.tokenName || sym,
    address: report.token_address || meta?.tokenAddress || null,
    chain: report.chain_id || meta?.chainId || null,
    overall_score: rc?.overall_score ?? meta?.overallScore ?? null,
    partial: Array.isArray(meta?.partial) ? meta.partial : null,
    scanned_at: meta?.scannedAt ?? null,
    notice: meta?.notice ?? null,
    v3: Array.isArray(meta?.limits) ? meta : null,
    security_score: scores?.security ?? null,
    liquidity_score: scores?.liquidity ?? null,
    tokenomics_score: scores?.tokenomics ?? null,
    community_score: scores?.community ?? null,
    development_score: scores?.development ?? null,
    ai_analysis: rc?.ai_analysis || rc?.summary || rc?.riskOverview || null,
    description: cache?.description || rc?.whatIsToken || null,
    price_usd: cache?.current_price_usd ?? meta?.currentPrice ?? null,
    market_cap_usd: cache?.market_cap_usd ?? meta?.marketCap ?? null,
    hero_image_url: rc?.hero_image_url || null,
    updated_at: report.updated_at,
    what_is: rc?.whatIsToken || null,
    risk_overview: rc?.riskOverview || null,
    security_analysis: rc?.securityAnalysis || null,
    liquidity_analysis: rc?.liquidityAnalysis || null,
    tokenomics_analysis: rc?.tokenomicsAnalysis || null,
    community_analysis: rc?.communityAnalysis || null,
    development_analysis: rc?.developmentAnalysis || null,
    how_to_buy: rc?.howToBuy || null,
    faq: rc?.faq || null,
  };

  const html = renderTokenPage(input);
  const path = `/token/${encodeURIComponent(sym)}`;
  await uploadHtml(path, html);
  return path;
}

async function regenAgent(chain: string, agentId: string): Promise<string> {
  const { data } = await supabase
    .from("agent_scans")
    .select("*")
    .eq("chain", chain)
    .eq("agent_id", agentId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!data) throw new Error(`No agent_scans row for ${chain}/${agentId}`);
  const raw: any = data.raw_data || {};
  const scores: any = data.scores || {};
  const html = renderAgentPage({
    chain,
    agentId,
    name: data.agent_name || raw?.agent?.name,
    description: raw?.agent?.description,
    trustScore: scores?.trust ?? scores?.overall ?? null,
  });
  const path = `/agent-scan/${encodeURIComponent(chain)}/${encodeURIComponent(agentId)}`;
  await uploadHtml(path, html);
  return path;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders, status: 204 });
  }
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
  if (!(await isAuthorized(req))) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  try {
    const body = await req.json().catch(() => ({}));
    const kind = body?.kind;

    let written: string | string[];
    if (kind === "token") {
      if (!body.symbol) throw new Error("symbol required");
      written = await regenToken(String(body.symbol));
    } else if (kind === "agent") {
      if (!body.chain || !body.agentId) throw new Error("chain and agentId required");
      written = await regenAgent(String(body.chain), String(body.agentId));
    } else if (kind === "static") {
      if (!body.path) throw new Error("path required");
      written = await regenStatic(String(body.path));
    } else if (kind === "all-static") {
      written = await regenAllStatic();
    } else {
      throw new Error(`Unknown kind: ${kind}`);
    }

    return new Response(JSON.stringify({ ok: true, written }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    console.error("[regenerate-seo-snapshot] error:", err);
    return new Response(JSON.stringify({ ok: false, error: "Failed to regenerate SEO snapshot" }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
