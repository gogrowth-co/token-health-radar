// refresh-token-page (2026-10-27): a token page is its latest complete scan. The free internal path that replaces the GitHub workflow
// (token-health-scan .github/workflows/fresh-token-page.yml): rescan when the latest scan is past the age limit or missing, rebuild the
// report, the score card (SVG, rasterised here, no browser) and the bot page from that scan, then read the live page back.
//
// Gabriel's rules: "if the token scan is older than 24h, scan it again, if the scan doesnt exist, scan it now and create the page";
// "we can not have this drop": a scan whose inputs fell out because a data provider failed (timeout, rate limit, provider error) is
// never published. It is rescanned (up to RESCANS times); if the gap stays, the current page stays and the answer names the gap.
//
// Auth: x-refresh-secret = TOKEN_PAGE_REFRESH_SECRET (the V4 server: it can only ask for page refreshes), x-internal-secret, or the
// service role key. Body: { tokens: [{ symbol } | { address, chain }], max_age_hours?: 24, no_rescan?: bool, force?: bool }
// or { hubs: true } (rebuild the two crawler link lists now) or { due: true, limit?: 2, max_age_hours?: 20 } (the cron: the tokens whose scan is oldest past the limit).
import { serviceKey } from '../_shared/keys.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { projectKeyRole } from '../_shared/authGuard.ts';
import { DIMS, movedReport, noticeOf, reportFromScan, scanTime } from '../_shared/tokenPage/report.ts';
import { renderTokenPage } from '../_shared/tokenPage/page.ts';
import { syncHubs } from '../_shared/tokenPage/hubs.ts';
import { BREAKER_WINDOW_H, PROBE_EVERY_H, RESCAN_TOKENS_PER_HOUR, breakerFrom, transientGaps } from './breaker.ts';
import { heroBgSvg, ogCardSvg, storySvg, svgToPng, type CardInput } from '../_shared/tokenPage/card.ts';

const URL_ = Deno.env.get('SUPABASE_URL')!;
const supabase = createClient(URL_, serviceKey()!);
const SITE = 'https://tokenhealthscan.com';
const RESCANS = 2;
const CARDS = ['og_1200x630.png', 'hero_1200x630.png', 'hero_1080x1920.png'];
const GAP_RETRY_HOURS = 1;
// Degrade, never halt (Gabriel 2026-12-14): a provider gap holds a page for at most DEGRADE_AFTER_H. After that the scan is published
// with the failed inputs shown as "not counted (data provider failed)", out of the score's denominator. LunarCrush's lapse held all 54
// pages from 21 Nov to 14 Dec under the old rule.
const DEGRADE_AFTER_H = 48;
const BUDGET_MS = 120_000;
const CHAIN_LABEL: Record<string, string> = { '0x1': 'Ethereum', '0x38': 'BNB Chain', '0x89': 'Polygon', '0xa4b1': 'Arbitrum', '0x2105': 'Base', solana: 'Solana' };
const CG_PLATFORM: Record<string, string> = { ethereum: '0x1', 'binance-smart-chain': '0x38', 'polygon-pos': '0x89', 'arbitrum-one': '0xa4b1', base: '0x2105', solana: 'solana' };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

async function authorized(req: Request): Promise<boolean> {
  const refresh = Deno.env.get('TOKEN_PAGE_REFRESH_SECRET');
  if (refresh && req.headers.get('x-refresh-secret') === refresh) return true;
  const internal = Deno.env.get('INTERNAL_API_SECRET');
  if (internal && req.headers.get('x-internal-secret') === internal) return true;
  const bearer = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  return (await projectKeyRole(bearer)) === 'service_role';
}

// ---------- the token ----------
type Token = { symbol: string; address: string; chain: string; report: any | null };
async function findToken(ref: { symbol?: string; address?: string; chain?: string }): Promise<Token> {
  const s = String(ref.symbol ?? '').toLowerCase();
  if (s) {
    const { data } = await supabase.from('token_reports').select('token_symbol, token_name, token_address, chain_id, report_content, updated_at').ilike('token_symbol', s).order('updated_at', { ascending: false }).limit(1).maybeSingle();
    if (data) return { symbol: s, address: data.token_address, chain: data.chain_id, report: data };
  }
  if (ref.address && ref.chain) {
    const { data } = await supabase.from('token_reports').select('token_symbol, token_name, token_address, chain_id, report_content, updated_at').eq('token_address', ref.address.toLowerCase()).eq('chain_id', ref.chain).limit(1).maybeSingle();
    return { symbol: s || String(data?.token_symbol ?? ''), address: ref.address, chain: ref.chain, report: data ?? null };
  }
  if (!s) throw new Error('give a symbol, or an address and a chain');
  const { data: cache } = await supabase.from('token_data_cache').select('token_address, chain_id').ilike('symbol', s).order('market_cap_usd', { ascending: false, nullsFirst: false }).limit(1).maybeSingle();
  if (cache?.chain_id) return { symbol: s, address: cache.token_address, chain: cache.chain_id, report: null };
  const cg = Deno.env.get('COINGECKO_API_KEY');
  if (!cg) throw new Error(`${s.toUpperCase()} is new to us: pass address and chain`);
  const pro = !cg.startsWith('CG-');
  const base = pro ? 'https://pro-api.coingecko.com/api/v3' : 'https://api.coingecko.com/api/v3';
  const hdr: Record<string, string> = pro ? { 'x-cg-pro-api-key': cg } : { 'x-cg-demo-api-key': cg };
  const found = await (await fetch(`${base}/search?query=${encodeURIComponent(s)}`, { headers: hdr })).json();
  const coin = (found.coins ?? []).filter((c: any) => c.symbol?.toLowerCase() === s).sort((a: any, b: any) => (a.market_cap_rank ?? 1e9) - (b.market_cap_rank ?? 1e9))[0];
  if (!coin) throw new Error(`${s.toUpperCase()}: CoinGecko has no coin with that symbol; pass address and chain`);
  const detail = await (await fetch(`${base}/coins/${coin.id}?localization=false&tickers=false&market_data=false&community_data=false&developer_data=false`, { headers: hdr })).json();
  for (const [platform, chain] of Object.entries(CG_PLATFORM)) if (detail.platforms?.[platform]) return { symbol: s, address: detail.platforms[platform], chain, report: null };
  throw new Error(`${s.toUpperCase()}: CoinGecko ${coin.id} has no contract on a chain we scan`);
}

// ---------- the scan ----------
async function latestScan(t: Token) {
  const { data } = await supabase.from('token_scans').select('id, scanned_at, score_total, dimension_scores, field_data, scoring_version, canonical_address')
    .eq('token_address', t.address.toLowerCase()).eq('chain_id', t.chain).not('dimension_scores', 'is', null).order('scanned_at', { ascending: false }).limit(1).maybeSingle();
  return data ?? null;
}
const ageHours = (scan: any) => (Date.now() - Date.parse(scanTime(scan))) / 3600000;

async function breaker() {
  const { data } = await supabase.from('token_page_refresh_runs').select('started_at, results').gte('started_at', new Date(Date.now() - BREAKER_WINDOW_H * 3600000).toISOString())
    .not('results', 'is', null).order('started_at', { ascending: false }).limit(1000);
  return breakerFrom((data ?? []) as any);
}

async function runScan(t: Token, drillFail: string[] = []) {
  const r = await fetch(`${URL_}/functions/v1/run-token-scan`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'x-internal-secret': Deno.env.get('INTERNAL_API_SECRET') ?? '' },
    body: JSON.stringify({ token_address: t.address, chain_id: t.chain, force_refresh: true, ...(drillFail.length ? { drill_fail: drillFail } : {}) }), signal: AbortSignal.timeout(110_000),
  });
  const body = await r.json().catch(() => ({}));
  if (!r.ok || body.success === false) throw new Error(`run-token-scan answered ${r.status}: ${body.error ?? body.error_code ?? 'no detail'}`);
}

// ---------- the live page ----------
async function livePage(sym: string) {
  const r = await fetch(`${SITE}/token/${sym}?fresh=${Date.now()}`, { headers: { 'user-agent': 'Twitterbot/1.0' }, signal: AbortSignal.timeout(20000) });
  const html = r.ok ? await r.text() : '';
  // the page carries its scores as data (2026-12-26); the sentence is for readers and may change
  let scores: Record<string, number | null> | null = null;
  const raw = html.match(/data-scores="([^"]+)"/)?.[1];
  if (raw) try { scores = JSON.parse(raw.replace(/&quot;/g, '"').replace(/&#34;/g, '"').replace(/&amp;/g, '&')); } catch { /* reported as a mismatch */ }
  return { status: r.status, scores,
    scannedAt: html.match(/<time datetime="([^"]+)"/)?.[1] ?? null };
}

const fmtPrice = (p: number | null) => (p == null ? null : p >= 1 ? '$' + p.toLocaleString('en-US', { maximumFractionDigits: 2 }) : p >= 0.01 ? '$' + p.toFixed(4) : '$' + p.toPrecision(3));
const fmtCap = (c: number | null) => (c == null ? null : c >= 1e9 ? '$' + (c / 1e9).toFixed(1) + 'B' : c >= 1e6 ? '$' + (c / 1e6).toFixed(0) + 'M' : '$' + Math.round(c).toLocaleString('en-US'));
async function logoData(url: string | null): Promise<string | null> {
  if (!url) return null;
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(8000) });
    const type = r.headers.get('content-type') ?? '';
    if (!r.ok || !/image\/(png|jpe?g)/.test(type)) return null;   // resvg draws png and jpeg; anything else keeps the card without a logo
    const bytes = new Uint8Array(await r.arrayBuffer());
    let bin = ''; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return `data:${type.split(';')[0]};base64,${btoa(bin)}`;
  } catch { return null; }
}
async function upload(bucket: string, key: string, body: Uint8Array | string, contentType: string) {
  const { error } = await supabase.storage.from(bucket).upload(key, body, { upsert: true, contentType, cacheControl: '300' });
  if (error) throw new Error(`${bucket}/${key} upload failed: ${error.message}`);
}

// ---------- a token that moved ----------
/** The notice page: no scan, no score, and the old score cards go (they would keep showing a number for a retired contract). */
async function writeMoved(t: Token, move: any) {
  if (!t.report) throw new Error(`${t.symbol.toUpperCase()} moved and has no page`);
  const rc: any = movedReport(t, move, t.report);
  const { error } = await supabase.from('token_reports').update({ report_content: rc }).eq('token_symbol', t.report.token_symbol);
  if (error) throw new Error(`token_reports update failed: ${error.message}`);
  const base = `${t.chain === '0x1' ? 'ethereum' : t.chain}/${t.address.toLowerCase()}`;
  await supabase.storage.from('reports').remove(CARDS.map((f) => `${base}/${f}`));
  const html = renderTokenPage({ symbol: t.symbol, name: rc.metadata.tokenName, address: t.address.toLowerCase(), chain: t.chain, overall_score: null, notice: rc.metadata.notice, updated_at: new Date().toISOString(), what_is: rc.whatIsToken, risk_overview: rc.riskOverview, faq: rc.faq });
  await upload('seo-snapshots', `token/${t.symbol}/index.html`, html, 'text/html; charset=utf-8');
  const live = await livePage(t.symbol);
  const ok = !!live.scores && Object.values(live.scores).every((v) => v === null);
  return { ok, moved: true, live, live_matches_scan: ok, ...(ok ? {} : { error: `the live page still shows ${JSON.stringify(live.scores)}` }) };
}

// ---------- one token ----------
async function refresh(ref: any, opts: { maxAge: number; noRescan: boolean; force: boolean; rescans?: number; drillFail?: string[] }) {
  const rescans = opts.rescans ?? RESCANS;
  const out: Record<string, any> = { token: String(ref.symbol ?? ref.address ?? '').toUpperCase(), ok: false };
  try {
    const t = await findToken(ref);
    out.token = (t.symbol || out.token).toUpperCase();
    Object.assign(out, { chain: t.chain, address: t.address, page: `${SITE}/token/${t.symbol}`, new_page: !t.report });
    let scan = await latestScan(t);
    const { data: move } = await supabase.from('token_moves').select('*').eq('token_symbol', t.symbol.toLowerCase()).maybeSingle();
    if (move?.status === 'moved') return Object.assign(out, await writeMoved(t, move));
    out.previous_scan = scan ? scanTime(scan) : null;
    // rescan when there is no scan, it is past the age limit, or it lost inputs to a provider failure; a gap that survives RESCANS
    // fresh scans is reported and nothing is published
    for (let attempt = 0; !opts.noRescan && (!scan || ageHours(scan) > opts.maxAge || transientGaps(scan).length) && attempt < rescans; attempt++) {
      out.scan_attempts = (out.scan_attempts ?? 0) + 1;
      await runScan(t, opts.drillFail);
      scan = await latestScan(t);
      if (!scan || ageHours(scan) > 1) throw new Error('the scan ran but no new scan was stored');
      out.rescanned = (out.rescanned ?? 0) + 1;
    }
    if (!scan) throw new Error('no scan on record');
    const gaps = transientGaps(scan);
    if (gaps.length) {
      // held at most DEGRADE_AFTER_H since the page was last written; a new page (no report yet) publishes at once
      const heldH = t.report?.updated_at ? (Date.now() - Date.parse(t.report.updated_at)) / 3600000 : Infinity;
      if (heldH < DEGRADE_AFTER_H) { out.gaps = gaps; throw new Error(`scan incomplete after ${out.rescanned ?? 0} fresh scan(s) (data provider failed: ${gaps.join('; ')}): the current page stays (published anyway after ${DEGRADE_AFTER_H} h)`); }
      out.degraded = gaps;   // published with these inputs not counted; never reported as gaps, so the breaker does not stay open on them
    }
    const at = scanTime(scan);
    out.scan = { id: scan.id, scanned_at: at, overall: scan.dimension_scores?.overall ?? scan.score_total ?? null, scores: Object.fromEntries(DIMS.map((k) => [k, scan.dimension_scores?.dimensions?.[k]?.score ?? null])) };

    if (!opts.force && t.report?.report_content?.metadata?.scanId === scan.id) {
      const live = await livePage(t.symbol).catch(() => null);
      if (live?.scannedAt && Date.parse(live.scannedAt) === Date.parse(at)) return Object.assign(out, { live, live_matches_scan: true, unchanged: true, ok: true });
    }

    const { data: cache } = await supabase.from('token_data_cache').select('name, description, logo_url, current_price_usd, market_cap_usd').eq('token_address', t.address.toLowerCase()).limit(1).maybeSingle();
    const rc: any = reportFromScan(t, scan, t.report, cache);
    const labelled = rc.metadata.notice?.status === 'labelled';   // 3.x: a stablecoin or wrapped token, a label and no scores
    // a bridged copy: scored, and the page says which copy it is; one with a label keeps the label and says both
    if (move) rc.metadata.notice = labelled ? { ...noticeOf(move), status: 'labelled', label: rc.metadata.notice.label, text: `${rc.metadata.notice.text} ${move.notice}` } : noticeOf(move);
    const addr = t.address.toLowerCase();
    const base = `${t.chain === '0x1' ? 'ethereum' : t.chain}/${addr}`;
    if (!labelled) rc.hero_image_url = `${URL_}/storage/v1/object/public/reports/${base}/og_1200x630.png`;

    // the card first: a page never points at a card that failed to upload
    const card: CardInput = {
      name: rc.metadata.tokenName, symbol: t.symbol, chainLabel: CHAIN_LABEL[t.chain] ?? t.chain, logo: await logoData(cache?.logo_url ?? null),
      overall: rc.metadata.overallScore ?? null, scores: rc.metadata.scores, partial: !!rc.metadata.partial, price: fmtPrice(cache?.current_price_usd ?? rc.metadata.currentPrice ?? null),
      mcap: fmtCap(cache?.market_cap_usd ?? rc.metadata.marketCap ?? null), date: at.slice(0, 10),
      ...(rc.metadata.limits ? { finding: rc.metadata.limits.find((l) => l.max < 100)?.text ?? null, /* a notice or a caution (max 100) is not the card's red finding: it is too long for one line and it is not a danger */ notEnoughData: rc.metadata.overallScore == null } : {}),
    };
    // one image per request: an edge worker's CPU budget covers one rasterisation, not three (WORKER_RESOURCE_LIMIT, 2026-10-27)
    // one after the other, with one retry: three rasterising workers at once answered HTTP 546 (WORKER_LIMIT) for every image of
    // about 120 refreshes on 9 to 12 Nov
    const renderOne = async (kind: string) => {
      const r = await fetch(`${URL_}/functions/v1/refresh-token-page`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-internal-secret': Deno.env.get('INTERNAL_API_SECRET') ?? '' },
        body: JSON.stringify({ render: { kind, base, card } }), signal: AbortSignal.timeout(60_000) }).catch((e) => ({ ok: false, status: 0, json: async () => ({ error: e.message }) }) as any);
      const b = await r.json().catch(() => ({}));
      return { ok: r.ok && b.ok, status: r.status as number, why: `${kind}: ${b.error ?? `HTTP ${r.status}`}` };
    };
    const renders: Array<string | null> = [];
    for (const kind of labelled ? [] : ['og', 'hero', 'story'] as const) {
      let res = await renderOne(kind);
      if (!res.ok && (res.status === 546 || res.status === 0 || res.status >= 502)) { await new Promise((ok) => setTimeout(ok, 3000)); res = await renderOne(kind); }
      renders.push(res.ok ? null : res.why);
    }
    const failed = renders.filter(Boolean);
    if (failed.length) throw new Error(`score card render failed (${failed.join('; ')}): the current page stays`);
    out.card = rc.hero_image_url ?? null;

    if (t.report) {
      const { error } = await supabase.from('token_reports').update({ report_content: rc, token_name: rc.metadata.tokenName }).eq('token_symbol', t.report.token_symbol);
      if (error) throw new Error(`token_reports update failed: ${error.message}`);
    } else {
      const { error } = await supabase.from('token_reports').insert({ token_symbol: t.symbol, token_name: rc.metadata.tokenName, token_address: addr, chain_id: t.chain, report_content: rc });
      if (error) throw new Error(`token_reports insert failed: ${error.message}`);
    }
    // no score card for a labelled token, and the old cards go: they would keep showing a number
    if (labelled) await supabase.storage.from('reports').remove(CARDS.map((f) => `${base}/${f}`));
    const { data: row } = await supabase.from('token_reports').select('updated_at').eq('token_symbol', t.report?.token_symbol ?? t.symbol).limit(1).maybeSingle();
    const html = renderTokenPage({
      symbol: t.symbol, name: rc.metadata.tokenName, address: addr, chain: t.chain, overall_score: rc.metadata.overallScore, partial: rc.metadata.partial, notice: rc.metadata.notice ?? null, v3: rc.metadata,
      ...Object.fromEntries(DIMS.map((k) => [`${k}_score`, rc.metadata.scores[k]])), price_usd: rc.metadata.currentPrice, updated_at: row?.updated_at ?? null,
      scanned_at: at, hero_image_url: rc.hero_image_url, what_is: rc.whatIsToken, risk_overview: rc.riskOverview, security_analysis: rc.securityAnalysis,
      liquidity_analysis: rc.liquidityAnalysis, tokenomics_analysis: rc.tokenomicsAnalysis, community_analysis: rc.communityAnalysis,
      development_analysis: rc.developmentAnalysis, how_to_buy: rc.howToBuy, faq: rc.faq,
    });
    await upload('seo-snapshots', `token/${t.symbol}/index.html`, html, 'text/html; charset=utf-8');
    if (!t.report) out.sitemap = (await fetch(`${URL_}/functions/v1/generate-sitemap`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: serviceKey(),
        Authorization: `Bearer ${serviceKey()}`,
        ...(Deno.env.get('INTERNAL_API_SECRET') ? { 'x-internal-secret': Deno.env.get('INTERNAL_API_SECRET')! } : {}),
      },
      body: JSON.stringify({ trigger_source: 'refresh_token_page' }),
    }).catch(() => null))?.ok ? 'regenerated' : 'FAILED';

    const live = await livePage(t.symbol);
    const match = !!live.scores && live.scores.overall === out.scan.overall && DIMS.every((k) => live.scores![k] === out.scan.scores[k]) && live.scannedAt != null && Date.parse(live.scannedAt) === Date.parse(at);
    Object.assign(out, { live, live_matches_scan: match, ok: match });
    if (!match) out.error = `the live page ${live.status === 200 ? `shows ${JSON.stringify(live.scores)} from ${live.scannedAt}` : `answered ${live.status}`}; the page was written, the site cache may still hold the old one`;
  } catch (e) {
    out.error = (e as Error).message;
  }
  return out;
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ ok: false, error: 'POST only' }, 405);
  if (!(await authorized(req))) return json({ ok: false, error: 'Unauthorized' }, 401);
  const body = await req.json().catch(() => ({}));
  if (body.render) {   // one card image, called by refresh() for each of the three
    const { kind, base, card } = body.render;
    const IMAGES: Record<string, [string, (c: CardInput) => string, number]> = { og: ['og_1200x630.png', ogCardSvg, 2], hero: ['hero_1200x630.png', heroBgSvg, 2], story: ['hero_1080x1920.png', storySvg, 1] };
    const spec = IMAGES[kind];
    if (!spec || typeof base !== 'string' || !/^[a-z0-9x]+\/[a-z0-9]+$/i.test(base)) return json({ ok: false, error: 'bad render request' }, 400);
    try { await upload('reports', `${base}/${spec[0]}`, await svgToPng(spec[1](card), spec[2]), 'image/png'); return json({ ok: true }); }
    catch (e) { return json({ ok: false, error: (e as Error).message }, 500); }
  }
  const started = Date.now();
  // every call leaves a row (token_page_refresh_runs): monitoring matches each cron run to its own result
  const { data: run } = await supabase.from('token_page_refresh_runs').insert({ trigger: body.due ? 'due' : 'tokens' }).select('id').single();
  // the /token and /publications link lists crawlers read: once an hour from the cron, when a page was created, or on { hubs: true }
  let hubsDue = body.hubs === true || (!!body.due && new Date(started).getUTCMinutes() < 10);
  let hubs: Record<string, string> | null = null;
  const finish = async (ok: boolean, results: any[]) => {
    if (run?.id) await supabase.from('token_page_refresh_runs').update({ finished_at: new Date().toISOString(), ok, results }).eq('id', run.id);
    if (hubsDue) hubs = await syncHubs(supabase, (key, html) => upload('seo-snapshots', key, html, 'text/html; charset=utf-8'));   // after the row: never delays or fails it
  };
  const maxAge = Number(body.max_age_hours ?? (body.due ? 20 : 24));
  // drill_fail: replay a provider outage on ONE named token (never the cron): its page must keep the last complete scan and name the gap
  const drillFail = !body.due && Array.isArray(body.tokens) && body.tokens.length === 1 && Array.isArray(body.drill_fail) ? body.drill_fail.map(String).slice(0, 5) : [];
  const opts = { maxAge, noRescan: !!body.no_rescan, force: !!body.force, ...(drillFail.length ? { drillFail, rescans: 1 } : {}) };
  let refs: any[] = Array.isArray(body.tokens) ? body.tokens.map((t: any) => ({ ...t, probe: false })) : [];
  let breakerNote: any = null;
  if (body.due) {
    // the cron: tokens whose latest scan is oldest and past the limit (or lost inputs to a provider failure), a few per call
    // one database call returning a few bytes per token (2026-12-14): reading every token's latest scan here (54 REST calls, about
    // 2.7 MB) on every cron run used up the free organization's 5 GB egress and got the project restricted
    const { data: rows, error: dueError } = await supabase.rpc('token_refresh_due');
    if (dueError) {   // the run still leaves its row, so monitoring sees the failure
      const failed = [{ token: 'DUE', ok: false, rescanned: 0, error: `token_refresh_due failed: ${dueError.message}` }];
      await finish(false, failed);
      return json({ ok: false, results: failed }, 500);
    }
    const due: Array<{ symbol: string; age: number; rank: number }> = [];
    for (const r of (rows ?? []) as Array<{ token_symbol: string; scan_id: string | null; age_hours: number | null; has_gaps: boolean | null; page_scan_id: string | null }>) {
      const scan = r.scan_id ? { id: r.scan_id } : null;
      const age = scan && r.age_hours != null ? Number(r.age_hours) : Infinity;
      // rank 0: the page does not show the latest scan and that scan is complete (a visitor's scan on the site): a rebuild, no rescan
      // rank 1: past the age limit, missing, or the latest scan lost inputs to a provider failure: a rescan
      // a provider gap is retried once the incomplete scan is an hour old (each refresh already tries RESCANS times): a provider that
      // keeps failing must not trigger a paid rescan every 2 minutes
      const gaps = scan && r.has_gaps ? 1 : 0;
      // a gap already published degraded (the page shows this scan) waits for the age limit, not the hourly retry
      if (age > maxAge || (gaps && age > GAP_RETRY_HOURS && r.page_scan_id !== scan!.id)) due.push({ symbol: r.token_symbol, age, rank: 1 });
      // only a COMPLETE newer scan makes a page due for a rebuild: an incomplete one waits for its hourly retry above (2026-10-27: PENDLE
      // and WLD were rescanned every 2 minutes through this branch, two paid scans each time)
      else if (scan && !gaps && r.page_scan_id !== scan.id) due.push({ symbol: r.token_symbol, age, rank: 0 });
    }
    due.sort((a, b) => a.rank - b.rank || b.age - a.age);
    const limit = Math.max(1, Math.min(5, Number(body.limit ?? 2)));
    const rebuilds = due.filter((d) => d.rank === 0), rescans = due.filter((d) => d.rank === 1);
    const b = await breaker();
    breakerNote = { open: b.open, inputs: b.inputs, tokens: b.tokens, rescanned_last_hour: b.rescannedLastHour, rescans_due: rescans.length };
    // breaker open: no rescan can complete, so only the hourly probe (one token, one scan); closed: the ramp cap per rolling hour
    const allowed = b.open ? (b.probeDue ? 1 : 0) : Math.max(0, RESCAN_TOKENS_PER_HOUR - b.rescannedLastHour);
    const picked = [...rebuilds, ...rescans.slice(0, allowed).map((d) => ({ ...d, probe: b.open }))].slice(0, limit);
    refs = picked.map((d: any) => ({ symbol: d.symbol, probe: !!d.probe }));
    if (!refs.length && rescans.length && b.open) {
      // held by the breaker: the run still fails (monitoring keeps seeing the outage), with one line instead of a paid rescan
      const held = [{ token: 'BREAKER', ok: false, rescanned: 0, unchanged: false, gaps: b.inputs.map((i) => `${i}: provider_failed`),
        error: `breaker open: ${b.inputs.join(', ')} failed on the latest refreshes of ${b.tokens.join(', ')}; ${rescans.length} token(s) wait, next probe within ${PROBE_EVERY_H} h; pages keep their last complete scan` }];
      await finish(false, held);
      return json({ ok: false, results: held, breaker: breakerNote });
    }
  }
  if (!refs.length) {
    await finish(true, []);
    return json({ ok: true, results: [], note: !body.due ? 'no tokens given' : breakerNote?.rescans_due ? `ramp: ${breakerNote.rescans_due} token(s) due, ${RESCAN_TOKENS_PER_HOUR} rescans per hour` : 'nothing due', breaker: breakerNote, hubs });
  }
  const results: any[] = [];
  for (const ref of refs) {
    if (Date.now() - started > BUDGET_MS) { results.push({ token: String(ref.symbol ?? ref.address).toUpperCase(), ok: false, error: 'skipped: time budget used, call again' }); continue; }
    results.push(ref.probe ? { ...(await refresh(ref, { ...opts, rescans: 1 })), probe: true } : await refresh(ref, opts));
  }
  const ok = results.every((r) => r.ok);
  if (results.some((r) => r.new_page && r.ok)) hubsDue = true;
  await finish(ok, results.map((r) => ({ token: r.token, ok: r.ok, rescanned: r.rescanned ?? 0, scan_attempts: r.scan_attempts ?? 0, probe: !!r.probe,
    unchanged: !!r.unchanged, error: r.error ?? null, gaps: r.gaps ?? null, degraded: r.degraded ?? null })));
  return json({ ok, results, ms: Date.now() - started, breaker: breakerNote, hubs });
});
