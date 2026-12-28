// Who can move the market (scoring 3.0, Gabriel 2026-12-27).
// Both shares use the same base. Until 2026-12-27 the wallets' share was taken of what no contract holds: Gnosis read "ten wallets hold
// 78% of the supply that can trade" when they held 13%.
//
// Tradable supply = on-chain supply minus what is verifiably out of reach: burn addresses, known pools, known lock and vesting
// programs, named exchanges. Contracts we cannot identify are NOT removed (unknown is never treated as safe), but they are not
// "ordinary wallets" either: POL's two largest holders are contracts with 64% of supply, and calling them "a few wallets" was wrong.
import { type Field, ok, type SourceRef, unknown, usable } from './field.ts';
import type { Holder } from './holders.ts';

export interface ControlFacts {
  excluded_pct: Field<number>; // share of on-chain supply verifiably not tradable
  top10_tradable_pct: Field<number>; // ten largest remaining holders, share of tradable supply
  wallets_top10_tradable_pct: Field<number>; // ordinary wallets among them, share of the same tradable supply
  wallet_top1_tradable_pct: Field<number>;
  unidentified?: { top1: boolean; top10: boolean }; // nobody says whose wallet it is: it may be an exchange missing from our lists
}

const OUT = new Set(['burn', 'dex_pool', 'lock_or_vesting', 'cex', 'bridge', 'bonding_curve']);
export const isExcluded = (h: Holder): boolean => OUT.has(h.category) && h.category_confidence === 'high';
// An ordinary wallet: not a contract, and nothing (not even a weak label) says it is an exchange, a pool, a lock or a burn address.
export const isWallet = (h: Holder): boolean => (h.category === 'unknown' || h.category === 'project_controlled') && !isExcluded(h);

const r1 = (n: number) => Math.round(n * 10) / 10;

export function buildControl(holders: Field<Holder[]> | undefined): ControlFacts {
  const none = (reason: any, detail: string, refs: SourceRef[] = []): ControlFacts => {
    const f = unknown<number>(reason, detail, refs, { unit: 'pct' });
    return { excluded_pct: f, top10_tradable_pct: f, wallets_top10_tradable_pct: f, wallet_top1_tradable_pct: f };
  };
  if (!holders || !usable(holders)) return none(holders?.reason ?? 'missing_input', 'no holder list', holders?.sources ?? []);
  const list = [...holders.value].sort((a, b) => b.pct - a.pct);
  if (list.some((h) => h.unchecked)) return none('provider_failed', 'could not check which of the largest holders are contracts', holders.sources);
  if (list.length < 10) return none('no_data', `the source lists only ${list.length} holders`, holders.sources);
  const sum = (hs: Holder[]) => hs.reduce((a, h) => a + h.pct, 0);
  const excluded = sum(list.filter(isExcluded));
  const listed = sum(list);
  if (listed > 100.5) return none('failed_plausibility', `listed balances add up to ${r1(listed)}% of supply`, holders.sources);
  const src = holders.sources;
  const opt = (detail: string) => ({ unit: 'pct', confidence: 'medium' as const, detail });
  const tradable = 100 - excluded;
  const rest = list.filter((h) => !isExcluded(h));
  const wallets = list.slice(0, 20).filter(isWallet); // below rank 20 nobody checked whether a holder is a contract
  // Under 1% left there is no market to measure a share of.
  const top10 = tradable >= 1 ? ok(Math.min(100, r1((100 * sum(rest.slice(0, 10))) / tradable)), src, opt(`of the ${r1(tradable)}% of supply not in burn addresses, known pools, locks or exchanges`)) : unknown<number>('no_data', 'almost all supply is burned, locked or in pools', src, { unit: 'pct' });
  const w10 = tradable >= 1 ? ok(Math.min(100, r1((100 * sum(wallets.slice(0, 10))) / tradable)), src, opt(`${wallets.slice(0, 10).length} ordinary wallets, of the ${r1(tradable)}% of supply that can trade`)) : unknown<number>('no_data', 'almost all supply is burned, locked or in pools', src, { unit: 'pct' });
  const w1 = tradable >= 1 ? ok(Math.min(100, r1((100 * (wallets[0]?.pct ?? 0)) / tradable)), src, opt('the largest ordinary wallet')) : w10;
  return { excluded_pct: ok(r1(excluded), src, opt('burn addresses, known pools, locks, bridges and named exchanges among the listed holders')), top10_tradable_pct: top10, wallets_top10_tradable_pct: w10, wallet_top1_tradable_pct: w1, unidentified: { top1: wallets[0]?.category === 'unknown', top10: wallets.slice(0, 10).some((h) => h.category === 'unknown') } };
}
