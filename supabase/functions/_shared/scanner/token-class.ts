// What kind of token this is (scoring 3.0). The five scores ask an ordinary token's questions; a stablecoin, a wrapped or a bridged
// token gets a label instead (Gabriel 2026-12-27), until stablecoins have their own score.
import { type Field, usable } from './field.ts';

export type TokenClass = 'ordinary' | 'stablecoin' | 'yield_dollar' | 'wrapped' | 'bridged' | 'staked' | 'copy' | 'replaced';
export interface ClassFacts { class: TokenClass; label: string; note: string; categories: string[]; unchecked?: boolean }

const TEXT: Record<Exclude<TokenClass, 'ordinary'>, [string, string]> = {
  stablecoin: ['Stablecoin', 'Built to hold a fixed price. What matters is what backs it, so the five scores for ordinary tokens do not apply.'],
  yield_dollar: ['Yield-bearing dollar', 'Its price is meant to rise slowly as it earns yield. The five scores for ordinary tokens do not apply.'],
  wrapped: ['Wrapped token', 'A stand-in for another token. Its health is the health of the original, plus whoever holds it.'],
  bridged: ['Bridged token', 'A copy of a token that lives on another network. Its health is the health of the original, plus the bridge that holds it.'],
  copy: ['Copy on this network', 'Almost all of this token lives on another network. What we could read here is a small copy, so scores for the whole token would mislead.'],
  replaced: ['Replaced token', 'Its own project replaced this token with another one.'],
  staked: ['Staked token', 'A receipt for staked tokens. Its health is the health of the original, plus the risks of staking.'],
};
// First match wins: a yield-bearing dollar also carries the stablecoin category.
// CoinGecko's "Bridged-Tokens" alone is not enough: it lists SPX6900, an ordinary token. A stand-in must also say so in its name,
// or carry a specific category such as "Bridged WETH".
const RULES: Array<[RegExp, Exclude<TokenClass, 'ordinary'>, RegExp?]> = [
  [/yield-bearing stable/i, 'yield_dollar'],
  [/^bridged \S/i, 'bridged'],
  [/^bridged-tokens$/i, 'bridged', /\bbridged\b/i],
  [/^wrapped-tokens$/i, 'wrapped', /\bwrapped\b/i],
  [/^liquid (re)?staking tokens?$|^liquid (re)?staked /i, 'staked'],
  [/^stablecoins?$|\bstablecoin$/i, 'stablecoin'],
];
const PRICE_BAND: Record<string, [number, number]> = { stablecoin: [0.5, 1.6] };
const CURRENCY = /usd|dollar|eur|yen|jpy|gbp|pound|chf|franc|\btry\b|lira|idr|rupiah|sgd|cny|yuan|krw|\bwon\b|brl|\breal\b|mxn|peso|gold|silver|commodit/i;
export interface ClassExtra { networkShare?: number | null; replacedBy?: string | null }

export function classifyToken(categories: Field<string[]> | undefined, price: Field<number> | undefined, name: string | null = null, extra: ClassExtra = {}): ClassFacts {
  const cats = categories && usable(categories) ? categories.value : [];
  for (const [re, c, named] of RULES) {
    if (!cats.some((x) => re.test(x.trim())) || (named && !named.test(name ?? ''))) continue;
    // A US-dollar stablecoin far from $1 is either not a stablecoin or has failed: both are scored as ordinary tokens.
    const band = PRICE_BAND[c];
    if (band && cats.some((x) => /usd|dollar/i.test(x)) && price && usable(price) && (price.value < band[0] || price.value > band[1])) continue;
    // No currency named at all and worth cents: a dollar coin that died (Basis Cash at $0.0008), not a coin of another currency.
    if (band && !cats.some((x) => CURRENCY.test(x)) && price && usable(price) && price.value < band[0]) continue;
    return { class: c, label: TEXT[c][0], note: TEXT[c][1], categories: cats };
  }
  if (/^wrapped\b/i.test(name ?? '')) return { class: 'wrapped', label: TEXT.wrapped[0], note: TEXT.wrapped[1], categories: cats };
  if (/\bbridged\b/i.test(name ?? '')) return { class: 'bridged', label: TEXT.bridged[0], note: TEXT.bridged[1], categories: cats };
  if (extra.replacedBy) return { class: 'replaced', label: TEXT.replaced[0], note: `Its own project replaced this token with ${extra.replacedBy}. What still trades is a leftover.`, categories: cats };
  const share = extra.networkShare;
  if (typeof share === 'number' && share < 0.1) return { class: 'copy', label: TEXT.copy[0], note: `Only ${share < 0.001 ? 'under 0.1' : (share * 100).toFixed(share < 0.01 ? 2 : 1)}% of this token's supply is on this network. What we could read here is a small copy, so scores for the whole token would mislead.`, categories: cats };
  const partNote = typeof share === 'number' && share < 0.5 ? `About ${Math.round(share * 100)}% of this token's supply is on this network. The scores read this network only.` : '';
  // CoinGecko down and a price near $1: it may be a stablecoin, so nothing is claimed either way (scoring.ts gives no scores).
  const down = !!categories && !usable(categories) && /^(provider_failed|timeout|rate_limited|circuit_open|budget_exhausted)/.test(String(categories.reason));
  const nearDollar = !price || !usable(price) || (price.value >= 0.9 && price.value <= 1.1);
  return { class: 'ordinary', label: 'Token', note: partNote, categories: cats, ...(down && nearDollar ? { unchecked: true } : {}) };
}
