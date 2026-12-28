// Who can move the market (scoring 3.0, Gabriel 2026-12-27).
// Both shares use the same base. Until 2026-12-27 the wallets' share was taken of what no contract holds: Gnosis read "ten wallets hold
// 78% of the supply that can trade" when they held 13%.
//
// The base is the supply on this network minus what is verifiably out of reach: burn addresses, known pools, known lock and vesting
// programs, bridges. Exchange balances stay IN the base (customers' tokens are the easiest to sell) but an exchange is never one of
// the "few wallets" (tokenomist review, 2026-12-27). Contracts we cannot identify are NOT removed (unknown is never treated as safe), but they are not
// "ordinary wallets" either: POL's two largest holders are contracts with 64% of supply, and calling them "a few wallets" was wrong.
import { type Field, ok, type SourceRef, unknown, usable } from './field.ts';
import type { Holder } from './holders.ts';

export interface ControlFacts {
  excluded_pct: Field<number>; // share of on-chain supply verifiably out of reach
  top10_tradable_pct: Field<number>; // ten largest remaining holders, share of the base
  wallets_top10_tradable_pct: Field<number>; // ordinary wallets among them, share of the same base
  wallet_top1_tradable_pct: Field<number>;
  unidentified?: { top1: boolean; top10: boolean }; // nobody says whose wallet it is: it may be an exchange missing from our lists
  // Publicly named project treasuries among the counted wallets (evm.ts TREASURIES, checked by hand). An unnamed multisig is NOT one:
  // one person can hold both keys of a 2-signer Safe (tokenomist, second look).
  treasury?: { top1: boolean; top10_pct: number; amount_top1: number; amount_top10: number };
  issuer_exchange?: string | null; // the largest wallet belongs to the exchange that issued this token (LEO, NEXO)
  issuer_exchange_top10_pct?: number; // share of the base that the issuing exchange's own wallets hold among the ten counted wallets (MX: 81%)
}

const OUT = new Set(['burn', 'dex_pool', 'lock_or_vesting', 'bridge', 'bonding_curve']);
export const isExcluded = (h: Holder): boolean => OUT.has(h.category) && h.category_confidence === 'high';
// An ordinary wallet: not a contract, and nothing (not even a weak label) says it is an exchange, a pool, a lock or a burn address.
export const isWallet = (h: Holder): boolean => (h.category === 'unknown' || h.category === 'project_controlled') && !isExcluded(h);
const isTreasury = (h: Holder): boolean => h.label_source === 'treasury_list';
const isExchange = (h: Holder): boolean => h.category === 'cex' && h.category_confidence === 'high';

const r1 = (n: number) => Math.round(n * 10) / 10;

// A holder with more tokens than the market sources say exist (GT's old contract) is NOT taken out: a stale market total next to a
// freshly minted 60% looks exactly the same, and that is the rug this limit exists for (second code review, 2026-12-27).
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
  const out = isExcluded;
  const excluded = sum(list.filter(out));
  const listed = sum(list);
  if (listed > 100.5) return none('failed_plausibility', `listed balances add up to ${r1(listed)}% of supply`, holders.sources);
  const src = holders.sources;
  const opt = (detail: string) => ({ unit: 'pct', confidence: 'medium' as const, detail });
  const base = 100 - excluded;
  // exchanges stay in the base (customers can sell) but are not among "the ten largest holders": an exchange wallet is thousands of people
  const rest = list.filter((h) => !out(h) && !isExchange(h));
  const wallets = list.slice(0, 20).filter((h) => isWallet(h) && !out(h)).slice(0, 10); // below rank 20 nobody checked whether a holder is a contract
  const none1 = unknown<number>('no_data', 'almost all supply is burned, locked or in pools', src, { unit: 'pct' });
  // Under 1% left there is no market to measure a share of.
  if (base < 1) return { excluded_pct: ok(r1(excluded), src, opt('burn addresses, known pools, locks and bridges among the listed holders')), top10_tradable_pct: none1, wallets_top10_tradable_pct: none1, wallet_top1_tradable_pct: none1 };
  const share = (hs: Holder[]) => Math.min(100, r1((100 * sum(hs)) / base));
  const of = `of the ${r1(base)}% of supply on this network not burned or in known pools, locks and bridges`;
  const ms = wallets.filter(isTreasury);
  return {
    excluded_pct: ok(r1(excluded), src, opt('burn addresses, known pools, locks and bridges among the listed holders')),
    top10_tradable_pct: ok(share(rest.slice(0, 10)), src, opt(of)),
    wallets_top10_tradable_pct: ok(share(wallets), src, opt(`${wallets.length} ordinary wallets, ${of}`)),
    wallet_top1_tradable_pct: ok(share(wallets.slice(0, 1)), src, opt('the largest ordinary wallet')),
    unidentified: { top1: wallets[0]?.category === 'unknown', top10: wallets.some((h) => h.category === 'unknown') },
    treasury: { top1: !!wallets[0] && isTreasury(wallets[0]), top10_pct: share(ms), amount_top1: wallets[0] && isTreasury(wallets[0]) ? wallets[0].amount : 0, amount_top10: ms.reduce((a, h) => a + h.amount, 0) },
    issuer_exchange: wallets[0]?.label_source === 'issuer_exchange' ? String(wallets[0].label ?? '').split(',')[0] : null,
    issuer_exchange_top10_pct: share(wallets.filter((h) => h.label_source === 'issuer_exchange')),
  };
}
