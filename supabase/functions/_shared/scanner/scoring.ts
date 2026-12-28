// Scoring 3.0 (approved by Gabriel step by step, 2026-12-27; docs/scoring-3.md has every rule, its reason and its test).
//
// What changed from 2.5.0, and why: LIBRA, a known rug pull, scored 66 with "Excellent" Security and Liquidity.
// - Security reads the contract only and says so. New checks: published source, hidden owner, ownership that can be taken back, a tax
//   that can be raised.
// - Tokenomics is scored when the supply sources disagree (the figure that scores lower), against the supply that can actually trade.
// - Liquidity is what selling costs, counts only pools that trade, and no longer scores the lock.
// - Development reads the whole team, Community reads people instead of member counts.
// - The overall is weighted, and a fatal finding sets a maximum instead of being averaged away.
//
// Rules kept: a failed provider call is never a fact about the token (its input is left out and named), and every excluded input has a
// reason. `partial` names what a score had to do without.
import { type Field, usable } from './field.ts';
import { isRenounced } from './evm.ts';
import { failedIssuer, noticeFor } from './issuers.ts';
import type { TokenClass } from './token-class.ts';
import type { ScanRecord } from './types.ts';

export const SCORING_VERSION = '3.0.1'; // 3.0.1 (2026-12-28): notices and the supply caution, which limit nothing; data fixes only otherwise

export interface DimensionScore {
  score: number | null;
  status: 'scored' | 'not_scored';
  reason?: string;
  inputs_used: Record<string, { value: unknown; points: number; max: number }>;
  inputs_excluded: Record<string, string>; // input -> reason
  partial?: Record<string, { why: string; max: number }>; // what the score had to do without, or settled the cautious way
  limit?: { code: string; max: number; text: string }; // a finding that holds this score down
}
export interface Limit { code: string; max: number; text: string; source?: string } // max 100: shown beside the score, limits nothing
export interface ScoreResult {
  scoring_version: string;
  overall: number | null;
  overall_reason?: string;
  average?: number | null; // the weighted average before any limit
  limits?: Limit[]; // what we found that holds the overall down, strictest first; listed also when there is no overall
  token_class?: { class: TokenClass; label: string; note: string };
  partial?: Array<{ dimension: string; input: string; why: string }>;
  excluded_dimensions: string[];
  dimensions: Record<DimensionName, DimensionScore>;
}
export type DimensionName = 'security' | 'tokenomics' | 'liquidity' | 'community' | 'development';
export const WEIGHTS: Record<DimensionName, number> = { security: 25, tokenomics: 30, liquidity: 30, community: 7.5, development: 7.5 };
const CORE: DimensionName[] = ['security', 'tokenomics', 'liquidity'];

type Bands = Array<[number, number]>;
/** Points for the first limit the value is UNDER. */
const under = (v: number, steps: Bands, otherwise: number) => { for (const [lim, pts] of steps) if (v < lim) return pts; return otherwise; };
/** Points for the first limit the value REACHES. */
const atLeast = (v: number, steps: Bands) => { for (const [lim, pts] of steps) if (v >= lim) return pts; return 0; };
const val = <T>(f: Field<T> | undefined | null): T | null => (f && usable(f) ? (f.value as T) : null);
const why = (f: Field<any> | undefined | null): string => (!f ? 'missing' : f.lost ? `${f.lost} (a source did not answer)` : f.status === 'disputed' ? `disputed (${f.reason ?? 'sources_disagree'})` : f.reason ?? 'unknown');

const LOST = /^(provider_failed|timeout|rate_limited|circuit_open|budget_exhausted)|a source did not answer/;
class Sheet {
  used: DimensionScore['inputs_used'] = {};
  out: DimensionScore['inputs_excluded'] = {};
  part: NonNullable<DimensionScore['partial']> = {};
  add(name: string, value: unknown, points: number, max: number) { this.used[name] = { value, points, max }; }
  /** Left out of the sum, with the reason. `owes` = it still counts in the maximum: silence must not raise a score. */
  skip(name: string, reason: string, max = 0, owes = false) {
    if (reason === 'not_applicable') return;
    this.out[name] = reason;
    if (owes) this.part[name] = { why: reason, max };
    // a check lost because a source was down earns and costs nothing, but the score must say it is incomplete
    else if (LOST.test(reason)) this.part[name] = { why: 'a data source did not answer', max: 0 };
  }
  note(name: string, reason: string) { this.part[name] = { why: reason, max: 0 }; }
  read<T>(name: string, f: Field<T> | undefined, max: number, points: (v: T) => number, owes = false) {
    const v = val(f);
    if (v !== null) this.add(name, v, points(v), max);
    else this.skip(name, why(f), max, owes && f?.reason !== 'not_applicable');
  }
  get count() { return Object.keys(this.used).length; }
  none(reason: string): DimensionScore { return { score: null, status: 'not_scored', reason, inputs_used: this.used, inputs_excluded: this.out }; }
  done(limit?: DimensionScore['limit']): DimensionScore {
    const max = Object.values(this.used).reduce((s, u) => s + u.max, 0) + Object.values(this.part).reduce((s, p) => s + p.max, 0);
    if (!max) return this.none('no usable inputs');
    const raw = Math.round((100 * Object.values(this.used).reduce((s, u) => s + u.points, 0)) / max);
    return {
      score: limit ? Math.min(raw, limit.max) : raw, status: 'scored', inputs_used: this.used, inputs_excluded: this.out,
      ...(Object.keys(this.part).length ? { partial: this.part } : {}), ...(limit ? { limit } : {}),
    };
  }
}

// ---- Security: the contract, and only the contract
function security(rec: ScanRecord): DimensionScore {
  const c = rec.chain;
  const s = new Sheet();
  if (rec.chain_id === 'solana') {
    s.read('mint_authority_active', twoSources(c.mint_authority_active), 35, (v) => (v ? 0 : 35), true);
    s.read('freeze_authority_active', twoSources(c.freeze_authority_active), 30, (v) => (v ? 0 : 30), true);
    s.read('permanent_delegate', c.permanent_delegate, 15, (v) => (v ? 0 : 15));
    s.read('transfer_hook', c.transfer_hook, 10, (v) => (v ? 0 : 10));
    s.read('pausable', c.pausable, 10, (v) => (v ? 0 : 10));
    s.read('transfer_tax_pct', c.transfer_tax_pct, 10, (v) => (v === 0 ? 10 : v <= 1 ? 5 : 0));
    // At least two answers: one check is not a security reading.
    return s.count < 2 ? s.none('fewer than two contract checks answered') : s.done();
  }
  const renounced = isRenounced(c.owner_address) === true;
  const power = (active: boolean, full: number, ifRenounced: number, ifActive: number) => (!active ? full : renounced ? ifRenounced : ifActive);
  // "Not there" needs two sources; a single source reporting the power still counts against the token, or we would flatter it.
  const absent = (f: Field<boolean>): Field<boolean> => (val(f) === false ? twoSources(f) : f);
  s.read('honeypot', c.honeypot, 30, (v) => (v ? 0 : 30), true);
  s.read('mint_authority_active', twoSources(c.mint_authority_active), 20, (v) => power(v, 20, 15, 0), true);
  s.read('upgradeable_proxy', c.upgradeable_proxy, 15, (v) => (v ? 5 : 15));
  s.read('max_tax_pct', maxTax(c.buy_tax_pct, c.sell_tax_pct), 15, (v) => (v === 0 ? 15 : v <= 1 ? 12 : v <= 5 ? 6 : v <= 10 ? 2 : 0));
  s.read('pausable', absent(c.pausable), 10, (v) => power(v, 10, 8, 3));
  s.read('blacklist', absent(c.blacklist), 10, (v) => power(v, 10, 8, 3));
  s.read('source_verified', c.source_verified, 10, (v) => (v ? 10 : 0));
  s.read('hidden_owner', c.hidden_owner, 10, (v) => (v ? 0 : 10));
  s.read('tax_modifiable', c.tax_modifiable, 10, (v) => power(v, 10, 8, 2));
  s.read('ownership_recoverable', c.ownership_recoverable, 5, (v) => (v ? 0 : 5));
  if (s.count < 2) return s.none('fewer than two contract checks answered');
  if (val(c.honeypot) === true) return s.done({ code: 'cannot_sell', max: 0, text: 'The contract does not let you sell' });
  // A hidden owner limits the score only where nobody can read the code to see who that owner is (GoPlus also raises the flag for POL,
  // whose code is public). An unanswered code check is not "not public".
  if (val(c.source_verified) === false) return s.done(val(c.hidden_owner) === true ? { code: 'hidden_owner', max: 40, text: 'The contract code is not public and it has a hidden owner' } : { code: 'source_hidden', max: 40, text: 'The contract code is not public, so nobody can check it' });
  return s.done();
}
const twoSources = (f: Field<boolean>): Field<boolean> => (usable(f) && f.corroborated !== true ? { ...f, status: 'unknown', value: null, reason: 'not_corroborated' } as Field<boolean> : f);

// ---- Tokenomics: who could sell, and what could still arrive
/** The market sources' total supply with burned tokens taken out. A total that equals the raw on-chain supply still counts the tokens
 *  sitting at burn addresses: Ocean read "17% circulates" when 81% was burned and 90% of the rest circulates. Never below `floor`. */
export function netTotals(rec: ScanRecord, floor = 0): number[] {
  const t = rec.market.total_supply_market;
  const raw = usable(t) ? [t.value as number] : positives(t);
  const burned = val(rec.chain.burned_supply) ?? 0, here = val(rec.chain.total_supply_onchain);
  return raw.map((x) => (burned > 0 && here !== null && x >= here * 0.99 && x - burned >= floor * 0.99 && x - burned > 0 ? x - burned : x));
}
export function cautiousSupply(rec: ScanRecord): { ratio: number; pct: number; low: number; disputed: boolean; single: boolean; totals: number[] } | null {
  const c = rec.market.circulating_supply;
  // sources that disagree on the total: the larger one gives the lower circulating share, the cautious reading
  const seen = usable(c) ? [c.value as number] : c?.status === 'disputed' ? positives(c) : [];
  const totals = netTotals(rec, seen.length ? Math.min(...seen) : 0);
  const total = totals.length ? Math.max(...totals) : null;
  if (!seen.length || !total) return null;
  const low = Math.min(...seen);
  if (low > total * 1.01) return null; // circulating above total is a broken reading, not a full float
  return { ratio: Math.min(1, low / total), pct: 100 * Math.min(1, low / total), low, disputed: !usable(c), single: usable(c) && c.corroborated !== true, totals };
}
const positives = (f: Field<number> | undefined): number[] => (f?.sources ?? []).map((x) => x.value as number).filter((v) => typeof v === 'number' && Number.isFinite(v) && v > 0);
const circBand = (r: number) => under(r, [[0.2, 0], [0.3, 6], [0.5, 12], [0.7, 18], [0.9, 24]], 35);
const NO_SCHEDULE = 6;

function tokenomics(rec: ScanRecord): DimensionScore {
  const s = new Sheet();
  const k = rec.control;
  const held = val(k?.top10_tradable_pct);
  if (held !== null) {
    s.add('top10_tradable_pct', held, under(held, [[20, 40], [35, 32], [50, 22], [70, 12], [90, 4]], 0), 40);
    if (rec.chain.top10_pct && !usable(rec.chain.top10_pct)) s.note('top10_tradable_pct', 'holder sources disagree; the list we could read in full was used');
    else if (rec.chain.top10_pct?.corroborated !== true) s.note('top10_tradable_pct', 'only one source lists the holders');
  } else s.skip('top10_tradable_pct', why(k?.top10_tradable_pct));
  const supply = cautiousSupply(rec);
  if (supply) {
    s.add('circulating_ratio', Math.round(supply.ratio * 1e4) / 1e4, circBand(supply.ratio), 35);
    const all = positives(rec.market.circulating_supply);
    const total = supply.low / supply.ratio;
    // The two figures can land in the same band: then nothing depends on which is right.
    const readings = (supply.disputed ? all : [supply.low]).flatMap((v) => supply.totals.map((t) => circBand(Math.min(1, v / t))));
    if (new Set(readings).size > 1) s.note('circulating_ratio', 'supply sources disagree; the figure that scores lower was used');
    else if (supply.single) s.note('circulating_ratio', 'only one source reports the circulating supply');
  } else s.skip('circulating_ratio', why(rec.market.circulating_supply));
  if (held === null) return s.none(rec.chain.top_holders?.reason === 'failed_plausibility' && /incomplete/.test(rec.chain.top_holders.detail ?? '') ? 'holder list incomplete' : 'no holder list to read');
  if (!supply) return s.none('no source reports the circulating supply');

  const un = unlock90(rec);
  const cap = Math.max(val(rec.market.max_supply) ?? 0, supply.low / supply.ratio);
  // An incomplete schedule gives a minimum: it can cost points, never earn more than a missing one.
  const least = () => { s.add('unlock_90d_min_pct_of_circ', un!.pct, Math.min(NO_SCHEDULE, unlockBand(un!.pct)), 25); s.note('unlock_90d_min_pct_of_circ', 'the unlock schedule is incomplete'); };
  if (un && !un.least) s.add('unlock_90d_pct_of_circ', un.pct, unlockBand(un.pct), 25);
  else if (un && un.pct > 0) least(); // a dated unlock outranks "nearly everything circulates"
  // One supply source did not answer: "nearly everything circulates" would rest on the other alone (Quant rose 9 points that way).
  else if (rec.market.circulating_supply.lost) s.skip('unlock_90d_pct_of_circ', `${rec.market.circulating_supply.lost} (a source did not answer)`);
  else if (supply.low >= cap * 0.95) s.add('unlock_90d_pct_of_circ', 0, 25, 25); // nearly everything circulates: little is left to unlock
  else if (un) least();
  else if (/^(provider_failed|timeout|rate_limited|circuit_open)/.test(why(rec.unlocks.emissions_source))) s.skip('unlock_90d_pct_of_circ', why(rec.unlocks.emissions_source));
  else { s.add('unlock_90d_pct_of_circ', null, NO_SCHEDULE, 25); s.note('unlock_90d_pct_of_circ', 'unlock schedule not found'); }
  const c = fewWallets(rec);
  return s.done(c ? { code: 'few_wallets', max: c.dimMax, text: c.text } : undefined);
}
const unlockBand = (pct: number) => under(pct, [[0.001, 25], [2, 20], [5, 12], [10, 6]], 0);
/** Tokens unlocking in 90 days as a share of circulating supply; `least` when the schedule is incomplete and the figure is a minimum. */
export function unlock90(rec: ScanRecord): { pct: number; least: boolean } | null {
  const f = rec.unlocks.unlock_90d_amount, amount = val(f), c = rec.market.circulating_supply;
  // The LARGEST circulating figure, and never less than what the schedule itself says is unlocked: a small base inflates the share
  // (ZRO read 11% on one source and 8.7% on the other; "at least" must be a minimum).
  const base = Math.max(0, ...(usable(c) ? [c.value as number] : positives(c)), val(rec.unlocks.unlocked_to_date) ?? 0);
  if (amount !== null && base > 0) return { pct: Math.round((10000 * amount) / base) / 100, least: f.bound === 'lower' };
  const u = val(rec.derived.unlock_90d_pct_of_circ);
  return u === null ? null : { pct: u, least: rec.derived.unlock_90d_pct_of_circ.bound === 'lower' };
}
/** A few ordinary wallets control the float. Contracts never count here: POL's biggest holders are staking and bridge contracts. */
export function fewWallets(rec: ScanRecord): { text: string; max: number; dimMax: number } | null {
  const k = rec.control;
  const one = val(k?.wallet_top1_tradable_pct), ten = val(k?.wallets_top10_tradable_pct);
  const single = one !== null && one >= 50;
  if (!single && !(ten !== null && ten >= 70)) return null;
  // A publicly named project treasury whose tokens the market sources count as not circulating is not a lone whale: held at 60, not 40
  // (Gabriel 2026-12-27; named treasuries only since the tokenomist's second look). Both must hold: most of the counted share is treasury, and those tokens fit inside what the market sources call not circulating
  // (the HIGHEST circulating figure, so a disputed supply never helps). The day they are released the unlock limit takes over.
  const ms = k?.treasury, c = rec.market.circulating_supply;
  const circ = usable(c) ? [c.value as number] : positives(c), total = netTotals(rec, circ.length ? Math.max(...circ) : 0);
  const idle = circ.length && total.length ? Math.max(...total) - Math.max(...circ) : null;
  const msPct = single ? (ms?.top1 ? (one as number) : 0) : ms?.top10_pct ?? 0, msAmount = single ? ms?.amount_top1 ?? 0 : ms?.amount_top10 ?? 0;
  if (msAmount > 0 && idle !== null && msAmount <= idle * 1.05 && msPct >= (single ? (one as number) : (ten as number)) / 2)
    return { text: `The project's named treasury holds ${Math.round(msPct)}% of the supply on this network. Market sites count these tokens as not circulating`, max: 60, dimMax: 40 };
  const text = fewText(rec, one, ten);
  return text ? { text, max: 40, dimMax: 20 } : null;
}
function fewText(rec: ScanRecord, one: number | null, ten: number | null): string | null {
  // IQ (2026-12-27): the wallet with 61% was an exchange no public list names. Say what is not known instead of implying an insider.
  const who = rec.control?.unidentified;
  if (one !== null && one >= 50 && rec.control?.issuer_exchange) return `The exchange that issued it holds ${Math.round(one)}% of the supply on this network`;
  if (one !== null && one >= 50) return `One wallet${who?.top1 ? ' we could not identify' : ''} holds ${Math.round(one)}% of the supply on this network`;
  // MX: five of the ten were MEXC's own published wallets with 81%. "Some we could not identify" hid the one thing we did know.
  const own = rec.control?.issuer_exchange_top10_pct ?? 0;
  if (ten !== null && ten >= 70 && own >= ten / 2) return `The exchange that issued it holds ${Math.round(own)}% of the supply on this network`;
  if (ten !== null && ten >= 70) return `Ten wallets${who?.top10 ? ', some we could not identify,' : ''} hold ${Math.round(ten)}% of the supply on this network`;
  return null;
}

const TRANSIENT = /^(provider_failed|timeout|rate_limited|circuit_open|budget_exhausted)/;
// ---- Liquidity: can you sell, and what does it cost
export function dayVolume(rec: ScanRecord): number | null {
  const a = val(rec.market.volume_24h_usd), b = val(rec.liquidity.dex_volume_24h_usd);
  // The market figure includes exchanges. When it was lost to a failed source, or the pool figure is only a lower bound, the day's
  // volume is not known: a small pool figure must not read as "it barely trades".
  if (a === null && (TRANSIENT.test(why(rec.market.volume_24h_usd)) || rec.liquidity.dex_volume_24h_usd?.bound === 'lower')) return null;
  return a === null && b === null ? null : Math.max(a ?? 0, b ?? 0);
}
// Volume alone, when it is really known: a dead token with $11,000 left in a pool nobody trades escaped the two-part test (Salt, Mirror).
export const barelyTrades = (rec: ScanRecord): boolean => { const v = dayVolume(rec); return v !== null && v < 10_000; };
/** Trades over $1 million a day on all venues: a costly sale on this network's pools is shown, but it is not the token's exit. */
const busyElsewhere = (rec: ScanRecord): boolean => (dayVolume(rec) ?? 0) >= 1_000_000;

function liquidity(rec: ScanRecord): DimensionScore {
  const s = new Sheet();
  const l = rec.liquidity;
  s.read('live_liquidity_usd', l.live_liquidity_usd, 25, (v) => under(v, [[10e3, 0], [50e3, 4], [250e3, 9], [1e6, 15], [10e6, 20]], 25));
  const vol = dayVolume(rec);
  if (vol !== null) s.add('volume_24h_usd', vol, under(vol, [[10e3, 0], [100e3, 4], [1e6, 10], [10e6, 18]], 25), 25);
  else s.skip('volume_24h_usd', TRANSIENT.test(why(rec.market.volume_24h_usd)) ? why(rec.market.volume_24h_usd) : rec.liquidity.dex_volume_24h_usd?.bound === 'lower' ? 'no_data' : why(rec.market.volume_24h_usd));
  // No quote because nothing prices the token is a fact about it and still counts; a quote service that is down is not.
  const owes = (f: Field<number>) => !TRANSIENT.test(why(f));
  s.read('slippage_10k_pct', l.slippage_10k_pct, 35, (v) => under(v, [[0.5, 35], [1, 28], [3, 20], [10, 8]], 0), owes(l.slippage_10k_pct));
  s.read('slippage_100k_pct', l.slippage_100k_pct, 15, (v) => under(v, [[1, 15], [3, 11], [10, 6], [30, 2]], 0), owes(l.slippage_100k_pct));
  if (!s.used.live_liquidity_usd) return s.none('no pool data');
  if (barelyTrades(rec)) return s.done({ code: 'barely_trades', max: 10, text: 'It barely trades' });
  const cost = val(l.slippage_10k_pct);
  if (cost !== null && cost >= 20 && !busyElsewhere(rec)) return s.done({ code: 'costly_exit', max: 20, text: `Selling $10,000 would lose about ${Math.round(cost)}%` });
  return s.done();
}

// ---- Development: a team at work, on all of the project's public code
function development(rec: ScanRecord): DimensionScore {
  const s = new Sheet();
  const t = rec.social?.team;
  if (!t) return s.none('not read');
  if (!usable(t.people_90d)) {
    const r = why(t.people_90d);
    if (r === 'not_found') { // looked everywhere and there is none: a blank would hide a weak area
      s.add('people_90d', 0, 0, 40); s.add('weeks_active_13', 0, 0, 35); s.add('commits_90d', 0, 0, 25);
      return { ...s.done(), reason: 'no public code found' };
    }
    s.skip('people_90d', r);
    // a bot wall is permanent: not scored, and not a gap that holds the page for a retry
    return s.none(r === 'blocked' ? 'website blocks automated reads' : 'GitHub could not be checked');
  }
  s.read('people_90d', t.people_90d, 40, (v) => atLeast(v, [[20, 40], [10, 32], [5, 22], [2, 12], [1, 5]]));
  s.read('weeks_active_13', t.weeks_active_13, 35, (v) => atLeast(v, [[12, 35], [9, 26], [5, 15], [1, 6]]));
  s.read('commits_90d', t.commits_90d, 25, (v) => atLeast(v, [[200, 25], [75, 18], [20, 10], [1, 4]]));
  return s.done();
}

// ---- Community: people, not member counts
function community(rec: ScanRecord): DimensionScore {
  const s = new Sheet();
  const c = rec.social?.community;
  s.read('x_people_per_day', c?.x_people_per_day, 40, (v) => atLeast(v, [[30, 40], [10, 32], [3, 24], [1, 14], [0.3, 6]]));
  s.read('holder_count', rec.chain.holder_count, 25, (v) => atLeast(v, [[100_000, 25], [30_000, 20], [10_000, 13], [3_000, 6], [1_000, 3]]));
  s.read('buyers_24h', rec.liquidity.buyers_24h, 25, (v) => atLeast(v, [[1_000, 25], [300, 20], [100, 15], [30, 8], [10, 3]]));
  s.read('online_now', c?.online_now, 10, (v) => atLeast(v, [[2_000, 10], [800, 8], [300, 6], [100, 3]]));
  if (s.count < 2) return s.none('fewer than two community checks answered');
  if (!s.used.x_people_per_day) s.note('x_people_per_day', 'X was not read');
  return s.done();
}

// ---- The overall
export function overallLimits(rec: ScanRecord): Limit[] {
  const out: Limit[] = [];
  if (val(rec.chain.honeypot) === true) out.push({ code: 'cannot_sell', max: 5, text: 'The contract does not let you sell' });
  const failed = failedIssuer(val(rec.market.coingecko_id), rec.chain_id, rec.address_key ?? '');
  if (failed) out.push({ code: 'issuer_failed', max: 20, text: failed.what });
  if (barelyTrades(rec)) out.push({ code: 'barely_trades', max: 20, text: 'It barely trades' });
  const cost = val(rec.liquidity.slippage_10k_pct);
  // `cost` is the best quote on any network the token lives on; `here` is the scanned network's own, when that is a different figure.
  // "On this network" always carries this network's number, never another one's (hostile review, 2026-12-28).
  const here = val(rec.liquidity.slippage_10k_here_pct) ?? cost;
  if (cost !== null && cost >= 20 && !busyElsewhere(rec)) out.push({ code: 'costly_exit', max: 35, text: `Selling $10,000 would lose about ${Math.round(cost)}%` });
  else if (here !== null && here >= 20) out.push({ code: 'costly_exit_here', max: 100, text: `Selling $10,000 on this network would lose about ${Math.round(here)}%` });
  const few = fewWallets(rec);
  if (few) out.push({ code: 'few_wallets', max: few.max, text: few.text });
  const un = unlock90(rec);
  if (un && un.pct >= 25) out.push({ code: 'big_unlock', max: 40, text: `${un.least ? 'At least ' : ''}${Math.round(un.pct)}% of the circulating supply unlocks within 90 days` });
  const month = val(rec.market.price_change_30d_pct);
  if (month !== null && month <= -70) out.push({ code: 'crashed', max: 40, text: `The price fell ${Math.round(-month)}% in 30 days` });
  // Shown, never a limit (max 100). No market site reports a circulating supply: nobody can say how much of it could be sold (LGNS had
  // no total and no warning at all). Not when a source merely failed to answer: that is our gap, not a fact about the token.
  const circ = rec.market.circulating_supply;
  if (!usable(circ) && !positives(circ).length && !circ?.lost && !TRANSIENT.test(why(circ))) out.push({ code: 'supply_unknown', max: 100, text: 'No market site reports how many of these tokens circulate' });
  const notice = noticeFor(val(rec.market.coingecko_id), rec.chain_id, rec.address_key ?? '');
  if (notice) out.push({ code: 'notice', max: 100, text: notice.text, source: notice.source });
  if (failed) out[out.findIndex((l) => l.code === 'issuer_failed')].source = failed.source;
  return out.sort((a, b) => a.max - b.max);
}

// A labelled token (stablecoin, wrapped...) has no scores, but these are true of any token and must be shown.
const LABEL_LIMITS = new Set(['cannot_sell', 'issuer_failed', 'barely_trades', 'notice']);

export function scoreRecord(rec: ScanRecord): ScoreResult {
  const cls = rec.token_class;
  const token_class = cls ? { class: cls.class, label: cls.label, note: cls.note } : undefined;
  if (cls && cls.class !== 'ordinary') {
    const none = (): DimensionScore => ({ score: null, status: 'not_scored', reason: `${cls.label.toLowerCase()}: the scores for ordinary tokens do not apply`, inputs_used: {}, inputs_excluded: {} });
    return { scoring_version: SCORING_VERSION, overall: null, overall_reason: `${cls.label}: ${cls.note}`, average: null, limits: overallLimits(rec).filter((l) => LABEL_LIMITS.has(l.code)), token_class, excluded_dimensions: Object.keys(WEIGHTS), dimensions: { security: none(), tokenomics: none(), liquidity: none(), community: none(), development: none() } };
  }
  let dimensions: ScoreResult['dimensions'] = { security: security(rec), tokenomics: tokenomics(rec), liquidity: liquidity(rec), community: community(rec), development: development(rec) };
  const names = Object.keys(WEIGHTS) as DimensionName[];
  const scored = names.filter((d) => dimensions[d].score !== null);
  const missing = CORE.filter((d) => dimensions[d].score === null);
  const limits = overallLimits(rec);
  let average: number | null = null, overall: number | null = null, overall_reason: string | undefined;
  if (cls?.unchecked) {
    // Five scores on what may be a stablecoin would be wrong. What could not be read stays listed, so a page refresh still waits.
    const reason = 'could not check whether this is a stablecoin';
    dimensions = Object.fromEntries(names.map((d) => [d, { score: null, status: 'not_scored', reason, inputs_used: {}, inputs_excluded: dimensions[d].inputs_excluded }])) as ScoreResult['dimensions'];
    return { scoring_version: SCORING_VERSION, overall: null, overall_reason: `not enough data: ${reason}`, average: null, limits, ...(token_class ? { token_class } : {}), excluded_dimensions: names, dimensions };
  }
  if (missing.length) overall_reason = `not enough data: ${missing.join(' and ')} could not be scored`;
  else {
    average = Math.round(scored.reduce((a, d) => a + WEIGHTS[d] * (dimensions[d].score as number), 0) / scored.reduce((a, d) => a + WEIGHTS[d], 0));
    overall = Math.min(average, ...limits.map((l) => l.max));
  }
  const partial = scored.flatMap((d) => Object.entries(dimensions[d].partial ?? {}).map(([input, p]) => ({ dimension: d as string, input, why: p.why })));
  return { scoring_version: SCORING_VERSION, overall, ...(overall_reason ? { overall_reason } : {}), average, limits, ...(token_class ? { token_class } : {}), ...(partial.length ? { partial } : {}), excluded_dimensions: names.filter((d) => dimensions[d].score === null), dimensions };
}

function maxTax(buy: Field<number>, sell: Field<number>): Field<number> {
  if (usable(buy) && usable(sell)) return { ...buy, value: Math.max(buy.value, sell.value), sources: [...buy.sources, ...sell.sources] };
  return !usable(buy) ? buy : sell;
}
