// The largest holders of one EVM token, for the site chat (mcp-chat). Same sources and order as the scan (evm.ts): Chainbase (top 100),
// then Ethplorer (Ethereum only, 20), then GoPlus (10). Shares are of the token's on-chain supply on this network, computed from
// balances, never a share of the fetched list. A source that does not answer is reported by name so the chat can tell the visitor.
import type { FetchResult, ScanContext } from './http.ts';
import { EVM_CHAINS, goplusAuth, nameKnownHolder } from './evm.ts';
import { applyLabel, type Holder, type HolderCategory, holderListGap, round } from './holders.ts';

const CHAIN_ALIASES: Record<string, string> = {
  eth: '0x1', ethereum: '0x1', bsc: '0x38', bnb: '0x38', base: '0x2105', arbitrum: '0xa4b1', polygon: '0x89', matic: '0x89', optimism: '0xa',
};

export type HolderSource = 'Chainbase' | 'Ethplorer' | 'GoPlus';
export interface HolderList {
  network: string;
  source: HolderSource;
  totalHolders: number | null; // null: no source gave a count. Never the length of the list.
  topHolders: Array<{ address: string; percentage: number; balance: number; label?: string }>;
  top10Percentage: number; // of the on-chain supply on this network
  top10OutsidePercentage?: number; // of the supply that is not burned, leaving out locks, bridges, pools and exchanges we know for certain
  concentrationRisk: 'Low' | 'Medium' | 'High';
}
export type HolderAnswer =
  | { status: 'ok'; list: HolderList; down: string[] }
  | { status: 'unsupported_network'; network?: undefined; down: string[] }
  | { status: 'not_listed'; network: string; down: string[] }
  | { status: 'unavailable'; network: string; down: string[] };

/** Nobody in particular controls what sits here. A treasury or the issuer's own exchange is not in this list: that is one party's supply. */
const NOT_ONE_HOLDER: HolderCategory[] = ['burn', 'lock_or_vesting', 'bridge', 'dex_pool', 'cex'];

/** No answer at all (error, refusal, timeout). "Not found" is an answer. */
const isDown = (r: FetchResult) => !r.ok && r.reason !== 'not_found' && r.reason !== 'no_data';

export async function fetchHolderList(ctx: ScanContext, chainInput: string, address: string, coingeckoId: string | null = null): Promise<HolderAnswer> {
  const id = CHAIN_ALIASES[chainInput.toLowerCase()] ?? chainInput.toLowerCase();
  const chain = EVM_CHAINS[id];
  // Never fall back to Ethereum: the same address there is another token, or none.
  if (!chain || !/^0x[0-9a-f]{40}$/i.test(address)) return { status: 'unsupported_network', down: [] };
  const a = address.toLowerCase();
  const network = chain.name;
  const quick = { retries: 1, timeoutMs: 8_000 }; // a visitor is waiting
  const call = (data: string) => ctx.rpc<string>(`evm_rpc_${chain.goplus}`, chain.rpcs, 'eth_call', [{ to: a, data }, 'latest'], 5_000);
  const cbKey = Deno.env.get('CHAINBASE_API_KEY');
  const [dec, ts, gp, cb] = await Promise.all([
    call('0x313ce567'),
    call('0x18160ddd'),
    goplusAuth(ctx).then((headers) => ctx.fetchJson('goplus', `https://api.gopluslabs.io/api/v1/token_security/${chain.goplus}?contract_addresses=${a}`, { headers, ...quick })),
    cbKey
      ? ctx.fetchJson('chainbase', `https://api.chainbase.online/v1/token/top-holders?chain_id=${chain.goplus}&contract_address=${a}&page=1&limit=100`, { headers: { 'x-api-key': cbKey, Accept: 'application/json' }, ...quick })
      : null,
  ]);

  const down: string[] = [];
  if (!cb || isDown(cb) || (cb.ok && cb.data?.code !== 0)) down.push('Chainbase');
  if (isDown(gp)) down.push('GoPlus');
  if (isDown(dec) || isDown(ts)) return { status: 'unavailable', network, down: [`the ${network} network's public nodes`, ...down] };
  const decimals = dec.ok && /^0x[0-9a-f]+$/i.test(dec.data ?? '') ? Number(BigInt(dec.data)) : NaN;
  const supply = ts.ok && /^0x[0-9a-f]+$/i.test(ts.data ?? '') && decimals <= 36 ? Number(BigInt(ts.data)) / 10 ** decimals : 0;
  if (!(supply > 0)) return { status: 'not_listed', network, down };

  const holder = (addr: string, amount: number): Holder => ({ address: String(addr).toLowerCase(), amount, pct: round((amount / supply) * 100), category: 'unknown' });
  const raw = (addr: string, units: string) => holder(addr, Number(BigInt(units)) / 10 ** decimals);
  const g = gp.ok ? gp.data?.result?.[a] : null;
  const gpRows: any[] = Array.isArray(g?.holders) ? g.holders : [];
  const count = [cb?.ok ? cb.data?.count : null, g?.holder_count].map(Number).find((n) => n > 0) ?? null;

  /** Sorted, or null when the list cannot be right: more than the whole supply, or a large holder missing from it (holderListGap). */
  const sound = (hs: Holder[]): Holder[] | null => {
    const s = hs.filter((h) => h.amount > 0).sort((x, y) => y.pct - x.pct);
    return s.length && s.reduce((t, h) => t + h.pct, 0) <= 101 && !holderListGap(s, count) ? s : null;
  };
  let source: HolderSource = 'Chainbase';
  let holders = sound((cb?.ok && Array.isArray(cb.data?.data) ? cb.data.data : []).filter((h: any) => h.wallet_address && h.original_amount).map((h: any) => raw(h.wallet_address, h.original_amount)));
  if (!holders && chain.ethplorer) {
    const ep = await ctx.fetchJson('ethplorer', `https://api.ethplorer.io/getTopTokenHolders/${a}?apiKey=freekey&limit=20`, quick);
    if (isDown(ep)) down.push('Ethplorer');
    source = 'Ethplorer';
    holders = sound((ep.ok && Array.isArray(ep.data?.holders) ? ep.data.holders : []).filter((h: any) => h.address && h.rawBalance).map((h: any) => raw(h.address, h.rawBalance)));
  }
  if (!holders) {
    source = 'GoPlus';
    holders = sound(gpRows.map((h) => holder(h.address, Number(h.balance))));
  }
  if (!holders) return { status: down.length ? 'unavailable' : 'not_listed', network, down };

  const tags = new Map(gpRows.map((h) => [String(h.address).toLowerCase(), h]));
  for (const h of holders) {
    if (nameKnownHolder(h, id, null, coingeckoId)) continue;
    const t = tags.get(h.address);
    if (t?.tag) applyLabel(h, t.tag, 'goplus');
    else if (t?.is_locked === 1) h.label = 'locked';
    else if (t?.is_contract === 1) h.label = 'contract';
  }
  const share = (hs: Holder[]) => round(hs.slice(0, 10).reduce((t, h) => t + h.pct, 0), 2);
  const known = (h: Holder) => h.category_confidence === 'high' && NOT_ONE_HOLDER.includes(h.category);
  const outside = holders.filter((h) => !known(h));
  const burned = holders.filter((h) => known(h) && h.category === 'burn').reduce((t, h) => t + h.pct, 0);
  const top10 = share(holders);
  // Needs ten holders left, or the share of a shorter list would read as low concentration.
  const top10Outside = outside.length >= 10 && outside.length < holders.length && burned < 99.9 ? round(share(outside) / (1 - burned / 100), 2) : undefined;
  // A ten-name list that loses some to the exclusions: the missing ones hold at most what its smallest entry holds. Judging on the plain
  // top 10 instead called AERO "High" for its voting lock whenever only GoPlus answered.
  const missing = Math.max(0, 10 - outside.length) * holders[holders.length - 1].pct;
  const judged = holders.length >= 10 && burned < 99.9 ? (share(outside) + missing) / (1 - burned / 100) : top10;
  return {
    status: 'ok',
    down,
    list: {
      network,
      source,
      totalHolders: count,
      topHolders: holders.slice(0, 10).map((h) => ({ address: h.address, percentage: h.pct, balance: h.amount, ...(h.label ? { label: h.label } : {}) })),
      top10Percentage: top10,
      ...(top10Outside !== undefined ? { top10OutsidePercentage: top10Outside } : {}),
      concentrationRisk: judged > 80 ? 'High' : judged > 50 ? 'Medium' : 'Low',
    },
  };
}

const names = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

/** What the visitor must be told about a source that did not answer; null when nothing is missing. */
export function sourceNotice(answer: HolderAnswer): string | null {
  if (answer.status !== 'ok' || !answer.down.length) return null;
  return `Note: ${names(answer.down)} did not answer just now, so this comes from ${answer.list.source}${answer.list.totalHolders === null ? ' and the total number of holders is missing' : ''}.`;
}

/** The answer in plain words, without the AI: used when it is unavailable, and always when there is no list to show. */
export function holderText(symbol: string, answer: HolderAnswer): string {
  if (answer.status === 'unsupported_network') return `I can't read holders for ${symbol} on this network. I cover Ethereum, BNB Chain, Base, Arbitrum, Polygon, Optimism and Solana.`;
  if (answer.status === 'not_listed') return `None of our holder sources lists ${symbol} on ${answer.network}. The token may be too new or too small to be indexed.`;
  if (answer.status === 'unavailable') return `I can't show the holders of ${symbol} right now: ${names(answer.down)} did not answer. This is a problem on our side, not a finding about the token. Please try again in a few minutes.`;
  const l = answer.list;
  const rows = l.topHolders.slice(0, 5).map((h, i) => `${i + 1}. ${h.address.slice(0, 6)}...${h.address.slice(-4)}${h.label ? ` (${h.label})` : ''}: ${h.percentage.toFixed(2)}%`);
  const outside = l.top10OutsidePercentage !== undefined ? ` Leaving out known exchanges, pools, bridges, locks and burned tokens, the top 10 hold ${l.top10OutsidePercentage.toFixed(1)}%.` : '';
  return `${l.totalHolders !== null ? `${symbol} has ${l.totalHolders.toLocaleString('en-US')} holders on ${l.network}. ` : ''}The top ${l.topHolders.length} hold ${l.top10Percentage.toFixed(1)}% of the supply on ${l.network}.${outside}\n\n${rows.join('\n')}\n\nSource: ${l.source}.`;
}
