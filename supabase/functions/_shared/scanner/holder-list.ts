// The largest holders of one token, for the site chat (mcp-chat). Solana: see fetchSolanaHolderList. EVM: same sources and order as the scan (evm.ts): Chainbase (top 100),
// then Ethplorer (Ethereum only, 20), then GoPlus (10). Shares are of the token's on-chain supply on this network, computed from
// balances, never a share of the fetched list. A source that does not answer is reported by name so the chat can tell the visitor.
import type { FetchResult, ScanContext } from './http.ts';
import { EVM_CHAINS, goplusAuth, nameKnownHolder } from './evm.ts';
import { applyLabel, type Holder, type HolderCategory, round } from './holders.ts';
import { isValidSolanaAddress, nameSolanaOwners, solanaRpc } from './solana.ts';

const CHAIN_ALIASES: Record<string, string> = {
  eth: '0x1', ethereum: '0x1', bsc: '0x38', bnb: '0x38', base: '0x2105', arbitrum: '0xa4b1', polygon: '0x89', matic: '0x89', optimism: '0xa',
};

export type HolderSource = 'Chainbase' | 'Ethplorer' | 'GoPlus' | 'Solana network' | 'Solana network, holder count from GeckoTerminal';
export interface HolderList {
  network: string;
  source: HolderSource;
  totalHolders: number | null; // null: no source gave a count. Never the length of the list.
  topHolders: Array<{ address: string; percentage: number; balance: number; label?: string }>;
  top10Percentage: number; // of the on-chain supply on this network
  top10OutsidePercentage?: number; // of the supply that is not burned, leaving out locks, bridges, pools and exchanges we know for certain
  concentrationRisk: 'Low' | 'Medium' | 'High';
}
type Refused = 'no_supply' | 'not_listed' | 'inconsistent' | 'unavailable';
export type HolderAnswer =
  | { status: 'ok'; list: HolderList; down: string[]; notes: string[] }
  | { status: 'unsupported_network'; network?: undefined; down: string[] }
  | { status: Refused; network: string; down: string[] };

/** Nobody in particular controls what sits here. A treasury or the issuer's own exchange is not in this list: that is one party's supply. */
const NOT_ONE_HOLDER: HolderCategory[] = ['burn', 'lock_or_vesting', 'bridge', 'dex_pool', 'bonding_curve', 'cex'];

/** No answer at all (error, refusal, timeout). "Not found" is an answer. */
const isDown = (r: FetchResult) => !r.ok && r.reason !== 'not_found' && r.reason !== 'no_data';

/** symbol() as a string or as an old bytes32 (MKR). */
function decodeSymbol(hex: unknown): string | null {
  if (typeof hex !== 'string' || !/^0x([0-9a-f]{64})+$/i.test(hex)) return null;
  const bytes = Uint8Array.from(hex.slice(2).match(/../g)!, (x) => parseInt(x, 16));
  const text = new TextDecoder().decode(bytes.length === 32 ? bytes : bytes.slice(64, 64 + Math.min(bytes[63], 32))).replaceAll('\0', '').trim();
  return text || null;
}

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
  const [dec, ts, sy, gp, cb] = await Promise.all([
    call('0x313ce567'),
    call('0x18160ddd'),
    call('0x95d89b41'),
    goplusAuth(ctx).then((headers) => ctx.fetchJson('goplus', `https://api.gopluslabs.io/api/v1/token_security/${chain.goplus}?contract_addresses=${a}`, { headers, ...quick })),
    cbKey
      ? ctx.fetchJson('chainbase', `https://api.chainbase.online/v1/token/top-holders?chain_id=${chain.goplus}&contract_address=${a}&page=1&limit=100`, { headers: { 'x-api-key': cbKey, Accept: 'application/json' }, ...quick })
      : null,
  ]);

  const down: string[] = [];
  const g = gp.ok ? gp.data?.result?.[a] : null;
  if (!cb || isDown(cb) || (cb.ok && cb.data?.code !== 0)) down.push('Chainbase');
  if (isDown(gp) || (gp.ok && gp.data?.code !== 1 && !g)) down.push('GoPlus'); // its rate limit comes as HTTP 200 with code 4029
  const silent = (r: FetchResult) => !r.ok && r.reason !== 'no_data'; // a node always has an answer: a 404 is the node failing
  if (silent(dec) || silent(ts)) return { status: 'unavailable', network, down: [`the ${network} network's public nodes`, ...down] };
  const decimals = dec.ok && /^0x[0-9a-f]+$/i.test(dec.data ?? '') ? Number(BigInt(dec.data)) : NaN;
  const supply = ts.ok && /^0x[0-9a-f]+$/i.test(ts.data ?? '') && decimals <= 36 ? Number(BigInt(ts.data)) / 10 ** decimals : 0;
  if (!(supply > 0)) return { status: 'no_supply', network, down };

  const gpRows: any[] = (Array.isArray(g?.holders) ? g.holders : []).filter(Boolean);
  const positive = (x: unknown) => (Number(x) > 0 ? Number(x) : null);
  const cbCount = cb?.ok && cb.data?.code === 0 ? positive(cb.data.count) : null, gpCount = positive(g?.holder_count);
  const count = Math.max(cbCount ?? 0, gpCount ?? 0) || null;

  let rejected = 0;
  /** Sorted list, or null when it is empty or cannot be right: an entry we cannot read, more than the whole supply, or a large holder missing. */
  const sound = (rows: unknown, read: (r: any) => [unknown, unknown], unit: number): Holder[] | null => {
    if (!Array.isArray(rows) || !rows.length) return null;
    const hs: Holder[] = [];
    for (const r of rows) {
      const [addr, amount] = r ? read(r) : [];
      const n = unit === 1 ? Number(amount) : /^\d+$/.test(String(amount)) ? Number(amount) / unit : NaN;
      if (!/^0x[0-9a-f]{40}$/i.test(String(addr)) || !Number.isFinite(n)) return rejected++, null; // it may be the largest holder
      if (n > 0) hs.push({ address: String(addr).toLowerCase(), amount: n, pct: round((n / supply) * 100), category: 'unknown' });
    }
    if (!hs.length) return null;
    hs.sort((x, y) => y.pct - x.pct);
    const listed = hs.reduce((t, h) => t + h.pct, 0), others = (count ?? 0) - hs.length;
    // Everybody else must fit under the smallest entry (holderListGap, here for short lists too: POL's ten names on Polygon hold 0.01%).
    const missing = count !== null && (others > 0 ? (100 - listed) / others > hs[hs.length - 1].pct * 2 : listed < 90);
    return listed > 101 || missing ? (rejected++, null) : hs;
  };
  let source: HolderSource = 'Chainbase';
  let holders = sound(cb?.ok && cb.data?.code === 0 ? cb.data.data : null, (r) => [r.wallet_address, r.original_amount], 10 ** decimals);
  if (!holders && chain.ethplorer) {
    // It answers 400 for "not a token" (code 150) and for other refusals: the body tells them apart, and the first is no failure.
    const ep = await ctx.fetchJson('ethplorer', `https://api.ethplorer.io/getTopTokenHolders/${a}?apiKey=freekey&limit=20`, { ...quick, answers: [400] });
    if (isDown(ep) || (!ep.ok && ep.status === 400 && !/"code"\s*:\s*150\b/.test(ep.detail ?? ''))) down.push('Ethplorer');
    source = 'Ethplorer';
    holders = sound(ep.ok ? ep.data?.holders : null, (r) => [r.address, r.rawBalance], 10 ** decimals);
  }
  const gpHolders = sound(gpRows, (r) => [r.address, r.balance], 1);
  const notes: string[] = [];
  if (!holders) {
    source = 'GoPlus';
    holders = gpHolders;
  } else if (gpHolders && gpHolders.length >= 10 && Math.abs(share(gpHolders) - share(holders)) > 5) {
    // Same 5-point limit as the scan. The known failure is a list that lost its largest holder, so the higher reading is the one shown.
    const other = source, [high, low] = [share(gpHolders), share(holders)];
    if (high > low) { source = 'GoPlus'; holders = gpHolders; }
    notes.push(`our sources disagree on the top 10: ${other} reads ${low.toFixed(1)}% and GoPlus ${high.toFixed(1)}%. This shows the higher one`);
  }
  if (!holders) return { status: rejected ? 'inconsistent' : down.length ? 'unavailable' : 'not_listed', network, down };
  if (cbCount && gpCount && Math.abs(cbCount - gpCount) / Math.max(cbCount, gpCount) > 0.05) {
    notes.push(`our sources count holders differently: Chainbase ${cbCount.toLocaleString('en-US')}, GoPlus ${gpCount.toLocaleString('en-US')}`);
  }

  const tags = new Map(gpRows.map((h) => [String(h.address).toLowerCase(), h]));
  // The symbol tells an exchange's own token (LEO at Bitfinex): there the exchange IS the issuer. Without it an exchange is not left out.
  const symbol = (sy.ok ? decodeSymbol(sy.data) : null) ?? (typeof g?.token_symbol === 'string' && g.token_symbol ? g.token_symbol : null);
  for (const h of holders) {
    if (nameKnownHolder(h, id, symbol, coingeckoId)) continue;
    const t = tags.get(h.address);
    if (t?.tag) applyLabel(h, t.tag, 'goplus');
    else if (t?.is_locked === 1) h.label = 'locked';
    else if (t?.is_contract === 1) h.label = 'contract';
  }
  return { status: 'ok', down, notes, list: summarize(network, source, count, holders, symbol !== null) };
}

const share = (hs: Holder[]) => round(hs.slice(0, 10).reduce((t, h) => t + h.pct, 0), 2);

/** The list a visitor sees, from holders sorted by share. `exchangesSure`: we know the token's symbol, so an exchange's own token is told apart. */
function summarize(network: string, source: HolderSource, count: number | null, holders: Holder[], exchangesSure: boolean): HolderList {
  const known = (h: Holder) => h.category_confidence === 'high' && NOT_ONE_HOLDER.includes(h.category) && (h.category !== 'cex' || exchangesSure);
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
    network,
    source,
    totalHolders: count,
    topHolders: holders.slice(0, 10).map((h) => ({ address: h.address, percentage: h.pct, balance: h.amount, ...(h.label ? { label: h.label } : {}) })),
    top10Percentage: top10,
    ...(top10Outside !== undefined ? { top10OutsidePercentage: top10Outside } : {}),
    concentrationRisk: judged > 80 ? 'High' : judged > 50 ? 'Medium' : 'Low',
  };
}

const INCINERATOR = '1nc1nerator11111111111111111111111111111111'; // docs.solanalabs.com: what is sent here is destroyed
/** The largest holders of a Solana token, read the way the scan reads them (solana.ts): the network itself lists the 20 largest accounts,
 *  shares are of the on-chain supply, accounts of the same owner count as one holder. The number of holders is GeckoTerminal's. Until
 *  2026-12-29 the chat asked Helius for 50 accounts in no order and called them the supply: every token had "50 holders". */
export async function fetchSolanaHolderList(ctx: ScanContext, input: string, coingeckoId: string | null = null): Promise<HolderAnswer> {
  const network = 'Solana', rpc = solanaRpc(ctx);
  let mint = input.trim();
  // Solana addresses are case-sensitive and our database keeps them in lower case (a link from the dashboard): CoinGecko knows the exact one.
  if (mint === mint.toLowerCase() && coingeckoId) {
    const cg = await ctx.fetchJson('coingecko', `https://api.coingecko.com/api/v3/coins/${encodeURIComponent(coingeckoId)}?localization=false&tickers=false&market_data=false&community_data=false&developer_data=false`, { retries: 1, timeoutMs: 6_000 });
    const exact = cg.ok ? cg.data?.platforms?.solana : null;
    if (typeof exact === 'string' && exact.toLowerCase() === mint) mint = exact;
    else if (isDown(cg)) return { status: 'unavailable', network, down: ['CoinGecko'] };
  }
  if (!isValidSolanaAddress(mint)) return { status: 'not_listed', network, down: [] };
  const [sup, largest, gt] = await Promise.all([
    rpc('getTokenSupply', [mint]),
    rpc('getTokenLargestAccounts', [mint], 'largest'),
    ctx.fetchJson('geckoterminal', `https://api.geckoterminal.com/api/v2/networks/solana/tokens/${mint}/info`, { headers: { Accept: 'application/json' }, retries: 1, timeoutMs: 8_000 }),
  ]);
  const down = isDown(gt) ? ['GeckoTerminal'] : [];
  // "not a Token mint" is the network's answer about this address, not a failure
  if (!sup.ok && /could not find (account|mint)|not a token mint|invalid param/i.test(sup.detail ?? '')) return { status: 'not_listed', network, down };
  if (!sup.ok || !largest.ok || !Array.isArray(largest.data?.value)) return { status: 'unavailable', network, down: ["the Solana network's servers", ...down] };
  const decimals = Number(sup.data?.value?.decimals), supply = Number(sup.data?.value?.amount) / 10 ** decimals;
  if (!(supply > 0)) return { status: 'no_supply', network, down };

  const accounts: Holder[] = largest.data.value
    .map((a: any) => ({ address: String(a?.address), amount: Number(a?.amount) / 10 ** decimals, category: 'unknown' as const, pct: 0 }))
    .filter((h: Holder) => h.amount > 0);
  if (!accounts.length) return { status: 'not_listed', network, down };
  for (const h of accounts) h.pct = round((h.amount / supply) * 100);
  if (accounts.reduce((t, h) => t + h.pct, 0) > 101) return { status: 'inconsistent', network, down };

  const g = gt.ok ? gt.data?.data?.attributes : null;
  const symbol = typeof g?.symbol === 'string' && g.symbol ? g.symbol : null;
  const named = await nameSolanaOwners(rpc, accounts, symbol, coingeckoId);
  const notes = named ? [] : ['we could not read who owns these accounts, so pools and exchanges are not named'];
  const byOwner = new Map<string, Holder>();
  for (const h of accounts) {
    const key = h.owner ?? h.address, seen = byOwner.get(key);
    if (seen) Object.assign(seen, { amount: seen.amount + h.amount, pct: round(seen.pct + h.pct) });
    else byOwner.set(key, { ...h, address: key, ...(key === INCINERATOR ? { category: 'burn', category_confidence: 'high', label: 'burn address' } : h.category === 'contract' ? { label: 'contract' } : {}) } as Holder);
  }
  const holders = [...byOwner.values()].sort((x, y) => y.pct - x.pct);
  const count = Number(g?.holders?.count) > 0 ? Number(g.holders.count) : null;
  return { status: 'ok', down, notes, list: summarize(network, count === null ? 'Solana network' : 'Solana network, holder count from GeckoTerminal', count, holders, symbol !== null) };
}

const names = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

/** What the visitor must be told about the list: a source that did not answer, or sources that disagree. Null when there is nothing. */
export function sourceNotice(answer: HolderAnswer): string | null {
  if (answer.status !== 'ok') return null;
  const { down, list } = answer, parts: string[] = [];
  if (list.network === 'Solana') {
    if (down.length) parts.push('GeckoTerminal did not answer just now, so the total number of holders is missing');
    parts.push(...answer.notes);
    return parts.length ? `Note: ${parts.join('. Also, ')}.` : null;
  }
  const lists = down.filter((d) => d !== 'GoPlus');
  if (lists.length) parts.push(`${names(down)} did not answer just now, so this comes from ${list.source}${list.totalHolders === null ? ' and the total number of holders is missing' : ''}`);
  else if (down.length) parts.push('GoPlus did not answer just now, so some contracts may be missing their label');
  parts.push(...answer.notes);
  return parts.length ? `Note: ${parts.join('. Also, ')}.` : null;
}

/** The answer in plain words, without the AI: used when it is unavailable, and always when there is no list to show. */
export function holderText(symbol: string, answer: HolderAnswer): string {
  if (answer.status === 'unsupported_network') return `I can't read holders for ${symbol} on this network. I cover Ethereum, BNB Chain, Base, Arbitrum, Polygon, Optimism and Solana.`;
  if (answer.status === 'not_listed') return `None of our holder sources lists ${symbol} on ${answer.network}. The token may be too new or too small to be indexed.`;
  if (answer.status === 'no_supply' && answer.network === 'Solana') return `${symbol} has no token supply on Solana that can be split into holder shares. That is normal for SOL itself, the network's own coin.`;
  if (answer.status === 'no_supply') return `The contract of ${symbol} reports no supply on ${answer.network}, so there are no holder shares to show.`;
  if (answer.status === 'inconsistent') return `I won't show holders for ${symbol}: the lists we got do not add up against its supply on ${answer.network}. This happens with a network's own coin and with tokens that keep balances in an unusual way.${answer.down.length ? ` ${names(answer.down)} did not answer, so it is worth asking again in a few minutes.` : ''}`;
  if (answer.status !== 'ok') return `I can't show the holders of ${symbol} right now: ${names(answer.down)} did not answer. This is a problem on our side, not a finding about the token. Please try again in a few minutes.`;
  const l = answer.list;
  const rows = l.topHolders.slice(0, 5).map((h, i) => `${i + 1}. ${h.address.slice(0, 6)}...${h.address.slice(-4)}${h.label ? ` (${h.label})` : ''}: ${h.percentage.toFixed(2)}%`);
  const outside = l.top10OutsidePercentage !== undefined ? ` Leaving out known exchanges, pools, bridges, locks and burned tokens, the top 10 hold ${l.top10OutsidePercentage.toFixed(1)}%.` : '';
  return `${l.totalHolders !== null ? `${symbol} has ${l.totalHolders.toLocaleString('en-US')} holders on ${l.network}. ` : ''}The top ${l.topHolders.length} hold ${l.top10Percentage.toFixed(1)}% of the supply on ${l.network}.${outside}\n\n${rows.join('\n')}\n\nSource: ${l.source}.`;
}
