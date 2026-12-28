// Social, team and X inputs of one scan (moved out of run-token-scan 2026-12-27, scoring 3.0). Links are gathered from the verified
// overrides, CoinGecko, CoinMarketCap, DefiLlama and the project's website and checked live on every scan (links.ts).
import { type Field, ok, usable } from './field.ts';
import type { ScanContext } from './http.ts';
import { bestCommunity, gatherLinks, githubCandidates, type LinkSearch } from './links.ts';
import { collectGithub, communityFields, EMPTY_REPO, type GithubFacts, reuseMemberCount, TRANSIENT_MEMBER_REASONS } from './social.ts';
import { collectTeam } from './team.ts';
import { KNOWN_CODE } from './known-code.ts';
import { xPeoplePerDay } from './xposts.ts';
import type { ScanRecord } from './types.ts';

export type PriorReader = (kind: 'discord_members' | 'telegram_members' | 'x_people_per_day') => Promise<{ field: Field<number> | null; scanned_at: string } | null>;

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

/** Fills rec.social and the links the scan used. `prior` reads a field from this token's scans of the last 24 hours. */
export async function collectSocial(ctx: ScanContext, rec: ScanRecord, opts: { overrides?: Record<string, any>; prior?: PriorReader } = {}): Promise<{ github: GithubFacts }> {
  const links = usable(rec.market.links) ? rec.market.links.value : {};
  const symbol = usable(rec.market.symbol) ? rec.market.symbol.value : null;
  const search = await gatherLinks(ctx, {
    address: usable(rec.address_canonical) ? rec.address_canonical.value : rec.address_key,
    coingeckoId: usable(rec.market.coingecko_id) ? rec.market.coingecko_id.value : null, website: links.website ?? null,
    base: { github: links.github, discord: links.discord, telegram: links.telegram }, overrides: opts.overrides,
  });
  const code = githubCandidates(search);
  const known = usable(rec.market.coingecko_id) ? KNOWN_CODE[rec.market.coingecko_id.value] : undefined;
  const team_urls = known && !opts.overrides?.github ? [`https://github.com/${known}`, ...code] : code;
  const now = new Date(rec.scanned_at);
  const priorOf = async (kind: Parameters<PriorReader>[0]) => (opts.prior ? await opts.prior(kind).catch(() => null) : null);
  // A label (stablecoin, wrapped) gets no scores, so it does not spend an X reading.
  const ordinary = !rec.token_class || rec.token_class.class === 'ordinary';
  const [telegram, discord, picked, team, x] = await Promise.all([
    bestCommunity(ctx, search, 'telegram'),
    bestCommunity(ctx, search, 'discord'),
    bestGithub(ctx, code, search),
    collectTeam(ctx, team_urls, now, search.unread.find((u) => /^(provider_failed|timeout|rate_limited|circuit_open)$/.test(String(u.reason)))?.source ?? null,
      search.unread.find((u) => String(u.reason) === 'blocked')?.source ?? null),
    ordinary ? priorOf('x_people_per_day').then((p) => xPeoplePerDay(ctx, symbol, p, now)) : Promise.resolve(undefined),
  ]);
  // the links the scan actually used, with every source it read; only live links, dead ones are named in the community fields
  rec.market.links = ok({ ...links, telegram: telegram.url ?? undefined, discord: discord.url ?? undefined, github: picked.url ?? undefined },
    [...(usable(rec.market.links) ? rec.market.links.sources ?? [] : []), { source: 'link_search', fetched_at: rec.scanned_at, raw_excerpt: { read: search.read, unread: search.unread, candidates: search.candidates.length, override: opts.overrides?.source_url ?? null } }]);
  // a Discord or Telegram count that this scan could not read (rate limit, provider failure) is taken from a scan in the last 24 h
  const reuse = async (kind: 'discord_members' | 'telegram_members', f: Field<number>) => reuseMemberCount(f, TRANSIENT_MEMBER_REASONS.has(String(f?.reason)) ? await priorOf(kind) : null, rec.scanned_at);
  const [d, t] = await Promise.all([reuse('discord_members', discord.field), reuse('telegram_members', telegram.field)]);
  const busiest = [telegram.online, discord.online].filter((f) => usable(f)).sort((a, b) => (b.value as number) - (a.value as number))[0] ?? (telegram.url ? telegram.online : discord.online);
  rec.social = {
    github: picked.facts, team,
    community: { ...communityFields({ sentimentVotes: rec.market.sentiment_votes_up_pct, watchlist: rec.market.watchlist_users, discord: d, telegram: t }, rec.scanned_at), online_now: busiest, ...(x ? { x_people_per_day: x } : {}) },
  };
  return { github: picked.facts };
}
