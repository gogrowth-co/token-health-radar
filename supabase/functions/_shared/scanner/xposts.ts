// How many different people talk about the token on X each day (scoring 3.0, Community; Gabriel 2026-12-27).
//
// The latest 20 posts naming $TICKER with at least 5 likes, no replies or reposts, through Apify (at most $0.02 a run, about $0.006).
// Posts naming more than five tokens are dropped: they are mostly paid-signal lists. The pace of the rest gives people per day.
// A reading from the last 24 hours is reused instead of paid for again. The source can be swapped (Elfa's free key, the official X
// API) behind this one function: only `x_people_per_day` is scored. An X failure never holds a page: its reason is `x_unavailable`.
import { type Field, ok, type SourceRef, unknown, usable } from './field.ts';
import type { ScanContext } from './http.ts';

export const X_REUSE_HOURS = 24;
const MAX_TICKERS = 5;
const WANT = 20;

export interface XReading { people: number; posts: number; dropped: number; days: number; perDay: number }

/** Pure: posts in, pace out. `now` fixes the clock for tests. */
export function xPace(rows: any[], now: Date): XReading | null {
  const posts = rows.filter((r) => r?.type === 'tweet' && Number.isFinite(Date.parse(r.created_at ?? '')) && Date.parse(r.created_at) <= now.getTime() + 300_000);
  const kept = posts.filter((r) => (r.entities?.symbols ?? []).length <= MAX_TICKERS);
  if (!kept.length) return posts.length ? { people: 0, posts: 0, dropped: posts.length, days: 0, perDay: 0 } : null;
  const people = new Set(kept.map((r) => String(r.screen_name ?? r.user_info?.screen_name ?? '').toLowerCase()).filter(Boolean));
  const oldest = Math.min(...kept.map((r) => Date.parse(r.created_at)));
  // A full page (20 posts) measures a pace. Fewer means the search returned every post there is: one post from half an hour ago is
  // not twenty people a day, so the window is at least a day.
  const days = Math.max(posts.length >= WANT ? 0.05 : 1, (now.getTime() - oldest) / 86_400_000);
  return { people: people.size, posts: kept.length, dropped: posts.length - kept.length, days, perDay: Math.round((people.size / days) * 100) / 100 };
}

export async function xPeoplePerDay(ctx: ScanContext, symbol: string | null, prior: { field: Field<number> | null | undefined; scanned_at: string } | null, now: Date = new Date()): Promise<Field<number>> {
  const no = (detail: string, refs: SourceRef[] = []) => unknown<number>('x_unavailable' as any, detail, refs, { unit: 'people/day' });
  if (!symbol || !/^[A-Za-z][A-Za-z0-9]{1,14}$/.test(symbol)) return no(symbol ? `$${symbol} cannot be searched on X` : 'no ticker to search on X');
  if (prior?.field && usable(prior.field)) {
    // the date the posts were read, not the date of the scan that reused them, or a reading would renew itself forever
    const at = Date.parse(prior.field.sources?.[0]?.fetched_at ?? prior.scanned_at);
    const age = now.getTime() - at;
    if (age >= 0 && age <= X_REUSE_HOURS * 3_600_000) return prior.field;
  }
  // Several Apify accounts, used in turn: one out of credit must not stop the reading.
  const keys = [...new Set(`${Deno.env.get('APIFY_API_KEYS') ?? ''},${Deno.env.get('APIFY_API_KEY') ?? ''}`.split(',').map((k) => k.trim()).filter(Boolean))];
  if (!keys.length) return no('no Apify key configured');
  const start = Math.floor(now.getTime() / 1000) % keys.length;
  let r: any = null;
  for (let i = 0; i < Math.min(5, keys.length); i++) {
    const n = (start + i) % keys.length;
    r = await ctx.fetchJson(`x_apify_${n + 1}`, 'https://api.apify.com/v2/acts/danek~twitter-scraper/run-sync-get-dataset-items?timeout=40&maxTotalChargeUsd=0.02', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${keys[n]}` }, retries: 0, timeoutMs: 45_000,
      body: JSON.stringify({ query: `$${symbol.toUpperCase()} -filter:retweets -filter:replies min_faves:5`, search_type: 'Latest', max_posts: WANT }),
      excerpt: (d) => ({ symbol, posts: Array.isArray(d) ? d.length : null }),
    });
    if (r.ok || r.reason === 'timeout') break; // a run that timed out was still paid for: do not buy it again
  }
  if (!r?.ok) return no(`X was not read: ${r?.detail ?? r?.reason ?? 'no answer'}`, r ? [r.ref] : []);
  if (!Array.isArray(r.data)) return no('X was not read: unexpected answer', [r.ref]);
  const p = xPace(r.data, now);
  // The tool answers an empty list both for "nobody posts" and when X blocks it, so silence is not a measured zero.
  if (!p) return no(`no post naming $${symbol} came back`, [r.ref]);
  return ok(p.perDay, r.ref, { unit: 'people/day', confidence: 'medium', detail: `${p.people} people in ${p.posts} posts with 5+ likes over ${p.days.toFixed(1)} days; ${p.dropped} posts naming more than ${MAX_TICKERS} tokens left out` });
}
