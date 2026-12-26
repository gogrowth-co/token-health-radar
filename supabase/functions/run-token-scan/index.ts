// Full token scan, rebuilt 2026-09-24 on the scanner reliability layer
// (_shared/scanner/). Data collection, provenance, cross-checks and
// plausibility live in collectToken(); scoring (v2, null-gated) in
// scoreRecord(); row mapping in buildRows(). This file only does auth, the
// social/GitHub fetches, and database writes (every write's error is checked).
//
// Behaviour changes vs the pre-2026-09-24 version:
// - Solana addresses are resolved to their exact case (a lowercased mint used
//   to read as "authorities revoked" and score security 100).
// - Circulating supply comes from CoinGecko + CoinMarketCap, never from total supply.
// - Unknown inputs are null with a reason; a dimension missing a required input
//   is not scored, and the overall score says which dimensions it excludes.
// - Cache rows get a real updated_at, and all rows of a scan are written in one transaction (persist_token_scan).
// - The SEO snapshot is only regenerated when the caller passes
//   `regenerate_snapshot: true` (bot-facing HTML is published content).
import { serviceKey } from '../_shared/keys.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { requireAuthOrInternal, getClientIp } from '../_shared/authGuard.ts';
import { AddressResolutionError, collectToken, normalizeChain, quality } from '../_shared/scanner/collect.ts';
import { scoreRecord } from '../_shared/scanner/scoring.ts';
import { buildRows } from '../_shared/scanner/persist.ts';
import { ok, usable } from '../_shared/scanner/field.ts';
import { ScanContext } from '../_shared/scanner/http.ts';
import { collectGithub, communityFields, EMPTY_REPO, MEMBER_REUSE_HOURS, reuseMemberCount, TRANSIENT_MEMBER_REASONS } from '../_shared/scanner/social.ts';
import { bestCommunity, gatherLinks, githubCandidates, type LinkSearch } from '../_shared/scanner/links.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-internal-secret',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

const supabase = createClient(Deno.env.get('SUPABASE_URL')!, serviceKey()!);

// The repository Development reads: the first candidate, in trust order, whose repository exists, is not empty and was pushed in the last year;
// if none was, the first one that exists (a stale repository is a reading too); none found names every place checked.
async function bestGithub(ctx: ScanContext, urls: string[], search: LinkSearch) {
  let first: { facts: Awaited<ReturnType<typeof collectGithub>>; url: string } | null = null;
  for (const url of urls.slice(0, 3)) {
    const facts = await collectGithub(ctx, url);
    if (!usable(facts.repo)) continue;
    first ??= { facts, url };
    if (usable(facts.last_push_age_days) && facts.last_push_age_days.value < 365 && facts.commits_30d.detail !== EMPTY_REPO) return { facts, url };
  }
  if (first) return first;
  const facts = await collectGithub(ctx, undefined);
  if (!urls.length) {
    const where = `checked: ${search.read.join(', ')}${search.unread.length ? `; could not read ${search.unread.map((u) => `${u.source} (${u.reason})`).join(', ')}` : ''}`;
    for (const k of Object.keys(facts) as Array<keyof typeof facts>) if (!usable(facts[k] as any)) (facts[k] as any) = { ...(facts[k] as any), detail: `no GitHub repository listed anywhere (${where})` };
  }
  return { facts, url: null as string | null };
}
const ANON_REUSE_MS = 60 * 60 * 1000;
const ANON_PER_IP_HOUR = Number(Deno.env.get('ANON_SCANS_PER_IP_HOUR') ?? 10);
const ANON_DAILY_CAP = Number(Deno.env.get('ANON_SCANS_DAILY_CAP') ?? 300);
const USER_PER_HOUR = Number(Deno.env.get('USER_SCANS_PER_HOUR') ?? 30);

Deno.serve(async (req) => {
  const startTime = Date.now();
  const requestId = `scan_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`;
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders });
  if (req.method === 'GET') return json({ success: true, message: 'Full token scan edge function running' });

  const auth = await requireAuthOrInternal(req, corsHeaders);
  if (auth.blocked) return auth.blocked;

  try {
    const bodyText = await req.text();
    if (!bodyText.trim()) return json({ success: false, error: 'Empty body' }, 400);
    const { token_address: rawAddress, chain_id, force_refresh, regenerate_snapshot, dry_run, drill_fail } = JSON.parse(bodyText);
    const chainId = normalizeChain(chain_id || '0x1');
    if (!chainId) return json({ success: false, error: 'Unsupported chain' }, 400);
    if (!rawAddress || typeof rawAddress !== 'string') return json({ success: false, error: 'Invalid token address' }, 400);
    // Never trust a caller-supplied account ID: take ownership strictly from the verified session.
    const verifiedUserId = auth.via === 'jwt' && auth.userId ? auth.userId : null;
    const allowInternalOptions = auth.via === 'internal';
    const scopeScanRead = <T extends { eq: (col: string, val: unknown) => T; is: (col: string, val: unknown) => T; or: (filter: string) => T }>(q: T): T =>
      verifiedUserId
        ? q.or(`user_id.eq.${verifiedUserId},and(user_id.is.null,is_anonymous.eq.true)`)
        : q.is('user_id', null).eq('is_anonymous', true);

    // Who pays for a fresh scan (2026-10-27): every scan spends paid provider credits, and the old limiter never ran (no Upstash).
    // Anonymous visitors: a scan of the same token from the last hour is returned as is; otherwise one slot per IP per hour and
    // one shared daily cap. Signed-in users: one slot per user per hour. Internal callers (service role, internal secret): no limit.
    if (auth.via === 'anon') {
      const recent = await scopeScanRead(
        supabase.from('token_scans').select('id, scanned_at, score_total, dimension_scores').eq('token_address', rawAddress.trim().toLowerCase()).eq('chain_id', chainId)
      )
        .not('dimension_scores', 'is', null).gte('scanned_at', new Date(Date.now() - ANON_REUSE_MS).toISOString()).order('scanned_at', { ascending: false }).limit(1).maybeSingle();
      if (recent.data) {
        const dims = (recent.data.dimension_scores as any)?.dimensions ?? {};
        return json({ success: true, cached: true, scan_id: recent.data.id, scanned_at: recent.data.scanned_at, token_address: rawAddress.trim().toLowerCase(), chain_id: chainId,
          overall_score: (recent.data.dimension_scores as any)?.overall ?? recent.data.score_total ?? null, partial: (recent.data.dimension_scores as any)?.partial ?? null,
          scores: Object.fromEntries(['security', 'liquidity', 'tokenomics', 'community', 'development'].map((k) => [k, dims[k]?.score ?? null])), request_id: requestId });
      }
    }
    const quotas: Array<[string, number, number]> = auth.via === 'anon'
      ? [[`anon-ip:${getClientIp(req)}`, 3600, ANON_PER_IP_HOUR], ['anon-day', 86400, ANON_DAILY_CAP]]
      : auth.via === 'jwt' ? [[`user:${auth.userId ?? getClientIp(req)}`, 3600, USER_PER_HOUR]] : [];
    for (const [bucket, windowSeconds, limit] of quotas) {
      const { data: q, error: qErr } = await supabase.rpc('scan_quota_take', { p_bucket: bucket, p_window_seconds: windowSeconds, p_limit: limit });
      if (qErr) { console.error(`[${requestId}] quota check failed`, qErr.message); return json({ success: false, error: 'Scan limit check failed, try again shortly', request_id: requestId }, 503); }
      const row = Array.isArray(q) ? q[0] : q;
      if (!row?.allowed) {
        if (bucket === 'anon-day') console.error(`[${requestId}] ANON_DAILY_CAP reached (${limit})`);
        return json({ success: false, error: bucket === 'anon-day' ? 'Free scans are paused for today. Sign in to keep scanning.' : 'Too many scans in the last hour. Try again later or sign in.', error_code: 'rate_limited', request_id: requestId }, 429);
      }
    }

    // Previous scan (for the supply-jump plausibility rule). Tolerates the v2 columns not existing yet.
    const prev = await scopeScanRead(
      supabase.from('token_scans').select('field_data, scanned_at').eq('token_address', rawAddress.trim().toLowerCase()).eq('chain_id', chainId)
    ).not('field_data', 'is', null).order('scanned_at', { ascending: false }).limit(1).maybeSingle();
    const previous = prev.data?.field_data ? { total_supply_onchain: prev.data.field_data?.chain?.total_supply_onchain?.value ?? null, scanned_at: prev.data.scanned_at, record: prev.data.field_data } : null;

    // Exact-case Solana mint stored by an earlier scan (the DB lowercases addresses). Ignored if the column doesn't exist yet.
    const canon = chainId === 'solana'
      ? await scopeScanRead(
          supabase.from('token_scans').select('canonical_address').eq('token_address', rawAddress.trim().toLowerCase()).eq('chain_id', chainId)
        ).not('canonical_address', 'is', null).order('scanned_at', { ascending: false }).limit(1).maybeSingle()
      : null;
    const canonicalHint: string | null = canon?.data?.canonical_address ?? null;

    const ctx = new ScanContext();
    // drill (internal callers only): these providers answer nothing, to replay an outage on one token
    if (allowInternalOptions && Array.isArray(drill_fail)) ctx.failProviders = drill_fail.filter((p: unknown) => typeof p === 'string').slice(0, 5);
    let rec;
    try {
      rec = await collectToken(rawAddress, chainId, { ctx, previous, canonicalHint });
    } catch (e) {
      // Nothing is written when the address cannot be resolved: a failed scan must not replace cached data.
      const unresolved = e instanceof AddressResolutionError;
      console.warn(`[${requestId}] collectToken rejected:`, (e as Error)?.message ?? e);
      return json({
        success: false,
        error: unresolved ? 'Could not resolve the exact token address for this chain' : 'Invalid scan request',
        error_code: unresolved ? 'address_not_resolved' : 'invalid_request',
        request_id: requestId,
      }, unresolved ? 422 : 400);
    }

    // Social + GitHub inputs (2026-10-27): links are gathered from the verified overrides, CoinGecko, CoinMarketCap, DefiLlama and the
    // project's website and checked live on every scan (links.ts). LunarCrush is no longer called (2026-12-14: its API needs a paid plan).
    const links = usable(rec.market.links) ? rec.market.links.value : {};
    // Verified corrections for tokens whose listed links point at the wrong channels: the first candidate of their kind.
    const { data: ov } = await supabase.from('token_social_overrides').select('telegram, discord, twitter, github, website, source_url').eq('token_address', rec.address_key).eq('chain_id', chainId).maybeSingle();
    const symbol = usable(rec.market.symbol) ? rec.market.symbol.value : null;
    const addressForLookup = usable(rec.address_canonical) ? rec.address_canonical.value : rec.address_key;
    const search = await gatherLinks(ctx, {
      address: addressForLookup, coingeckoId: usable(rec.market.coingecko_id) ? rec.market.coingecko_id.value : null, website: links.website ?? null,
      base: { github: links.github, discord: links.discord, telegram: links.telegram }, overrides: ov ?? undefined,
    });
    const [telegram, discord, githubPick] = await Promise.all([
      bestCommunity(ctx, search, 'telegram'),
      bestCommunity(ctx, search, 'discord'),
      bestGithub(ctx, githubCandidates(search), search),
    ]);
    const github = githubPick.facts;
    // the links the scan actually used, with every source it read
    rec.market.links = ok({ ...links, telegram: telegram.url ?? undefined, discord: discord.url ?? undefined, github: githubPick.url ?? undefined },   // only live links; dead ones are named in the community fields
      [...(usable(rec.market.links) ? rec.market.links.sources ?? [] : []), { source: 'link_search', fetched_at: rec.scanned_at, raw_excerpt: { read: search.read, unread: search.unread, candidates: search.candidates.length, override: ov?.source_url ?? null } }]);
    // Community and development are Fields like everything else: a failed call is unknown with a reason, not 0 (Codex finding 8).
    // a Discord or Telegram count that this scan could not read (rate limit, provider failure) is taken from a scan in the last 24 h
    const priorCount = async (kind: 'discord_members' | 'telegram_members') => {
      if (!TRANSIENT_MEMBER_REASONS.has(String((kind === 'discord_members' ? discord.field : telegram.field)?.reason))) return null;
      const { data } = await scopeScanRead(
        supabase.from('token_scans').select(`scanned_at, field_data->social->community->${kind}`).eq('token_address', rec.address_key).eq('chain_id', chainId)
      )
        .eq(`field_data->social->community->${kind}->>status`, 'ok').gte('scanned_at', new Date(Date.parse(rec.scanned_at) - MEMBER_REUSE_HOURS * 3600000).toISOString())
        .order('scanned_at', { ascending: false }).limit(1).maybeSingle();
      return data ? { field: (data as any)[kind] ?? null, scanned_at: (data as any).scanned_at } : null;
    };
    const [priorDiscord, priorTelegram] = await Promise.all([priorCount('discord_members'), priorCount('telegram_members')]).catch(() => [null, null]);
    rec.social = {
      github,
      community: communityFields({ sentimentVotes: rec.market.sentiment_votes_up_pct, watchlist: rec.market.watchlist_users,
        discord: reuseMemberCount(discord.field, priorDiscord, rec.scanned_at), telegram: reuseMemberCount(telegram.field, priorTelegram, rec.scanned_at) }, rec.scanned_at),
    };
    rec.quality = quality(rec, ctx, rec.quality.flags);
    const score = scoreRecord(rec);
    const rows = buildRows(rec, score, verifiedUserId);

    const writeErrors: Array<{ table: string; error: string }> = [];
    let scanId: string | null = null;
    const isDryRun = allowInternalOptions && dry_run === true;
    if (!isDryRun) {
      const key = { token_address: rec.address_key, chain_id: chainId };
      const caches = {
        token_data_cache: rows.token_data_cache,
        token_security_cache: rows.token_security_cache,
        token_tokenomics_cache: rows.token_tokenomics_cache,
        token_liquidity_cache: rows.token_liquidity_cache,
        token_community_cache: {
          ...key,
          discord_members: usable(rec.social.community.discord_members) ? rec.social.community.discord_members.value : null,
          telegram_members: usable(rec.social.community.telegram_members) ? rec.social.community.telegram_members.value : null,
          // LunarCrush columns stay null since 2026-12-14; sentiment is CoinGecko's up-vote share now
          galaxy_score: null,
          alt_rank: null,
          sentiment: usable(rec.social.community.sentiment) ? rec.social.community.sentiment.value : null,
          interactions_24h: null,
          posts_active: null,
          contributors_active: null,
          social_dominance: null,
          trend: null,
          lunarcrush_fetched_at: null,
          active_channels: [usable(rec.social.community.sentiment) ? 'coingecko_votes' : null, usable(rec.social.community.telegram_members) ? 'telegram' : null, usable(rec.social.community.discord_members) ? 'discord' : null].filter(Boolean),
          score: score.dimensions.community.score,
          updated_at: rec.scanned_at,
        },
        token_development_cache: {
          ...key,
          github_repo: usable(github.repo) ? github.repo.value : null,
          is_open_source: usable(github.repo) ? true : null,
          stars: usable(github.stars) ? github.stars.value : null,
          forks: usable(github.forks) ? github.forks.value : null,
          commits_30d: usable(github.commits_30d) ? github.commits_30d.value : null,
          contributors_count: usable(github.contributors_count) ? github.contributors_count.value : null,
          open_issues: usable(github.open_issues) ? github.open_issues.value : null,
          last_commit: usable(github.last_push) ? github.last_push.value : null,
          language: usable(github.language) ? github.language.value : null,
          is_archived: usable(github.is_archived) ? github.is_archived.value : null,
          repo_created_at: usable(github.repo_created_at) ? github.repo_created_at.value : null,
          score: score.dimensions.development.score,
          updated_at: rec.scanned_at,
        },
      };
      // ONE transaction (migration 20260925120000): every cache row and the history row land together, or none do.
      const { data: id, error } = await supabase.rpc('persist_token_scan', { p_caches: caches, p_scan: { ...rows.token_scans, ...rows.token_scans_v2 } });
      if (error) {
        console.error(`[${requestId}] persist_token_scan failed:`, error.message);
        writeErrors.push({ table: 'persist_token_scan', error: 'Failed to store scan' });
      }
      else scanId = id as string;

      // Bot-facing snapshot only after a scan was actually stored.
      if (!error && allowInternalOptions && regenerate_snapshot === true && symbol) {
        fetch(`${Deno.env.get('SUPABASE_URL')}/functions/v1/regenerate-seo-snapshot`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', apikey: serviceKey(), Authorization: `Bearer ${serviceKey()}` },
          body: JSON.stringify({ kind: 'token', symbol }),
        }).catch((e) => console.warn(`[${requestId}] snapshot regen failed:`, e?.message));
      }
    }
    if (writeErrors.length) console.error(`[${requestId}] write errors`, JSON.stringify(writeErrors));

    const d = score.dimensions;
    const writeFailed = writeErrors.length > 0;
    return json({
      success: !writeFailed,
      token_address: rec.address_key,
      canonical_address: rec.address_canonical.value,
      chain_id: chainId,
      overall_score: score.overall,
      overall_reason: score.overall_reason,
      partial: score.partial ?? null,
      excluded_dimensions: score.excluded_dimensions,
      scoring_version: score.scoring_version,
      token_name: usable(rec.market.name) ? rec.market.name.value : null,
      token_symbol: symbol,
      scores: { security: d.security.score, liquidity: d.liquidity.score, tokenomics: d.tokenomics.score, community: d.community.score, development: d.development.score },
      data_quality: { completeness_pct: rec.quality.completeness_pct, required_missing: rec.quality.required_missing, provider_failures: rec.quality.provider_failures, flags: rec.quality.flags, paid_credits: rec.quality.paid_credits },
      write_errors: writeErrors,
      scan_id: scanId,
      dry_run: isDryRun,
      ...(isDryRun ? { record: rec, rows } : {}),
      processing_time_ms: Date.now() - startTime,
    }, writeFailed ? 500 : 200); // callers (weekly refresh) key off the HTTP status
  } catch (error) {
    console.error(`[${requestId}] Error:`, error);
    return json({ success: false, error: 'Scan failed', request_id: requestId, processing_time_ms: Date.now() - startTime }, 500);
  }
});
