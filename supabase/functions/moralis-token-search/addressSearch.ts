// Finds the token behind a pasted EVM address.
// Until 2026-12-28 this asked Moralis once per chain. Moralis refused our key (HTTP 401 on all six chains)
// and every refusal was told to the visitor as "No verified token found". So two rules here:
// 1. the sources are the ones the scanner already runs on: DexScreener says which chains trade the address,
//    GoPlus says whether its code is published and whether it is a honeypot, a fake or an airdrop scam
//    (honeypot.is answers for it when GoPlus is rate limited, which it reports as HTTP 200 with code 4029);
// 2. a source that does not answer is 'unavailable', never 'not_found'.
import { goplusAuth, honeypotIsVerdict } from '../_shared/scanner/evm.ts';
import { ScanContext } from '../_shared/scanner/http.ts';

export interface AddressChain { id: string; name: string; dexscreener: string; goplus: string; coingecko: string; honeypotIs: boolean }

export const ADDRESS_CHAINS: AddressChain[] = [
  { id: 'eth', name: 'Ethereum', dexscreener: 'ethereum', goplus: '1', coingecko: 'ethereum', honeypotIs: true },
  { id: '0xa4b1', name: 'Arbitrum', dexscreener: 'arbitrum', goplus: '42161', coingecko: 'arbitrum-one', honeypotIs: false },
  { id: 'bsc', name: 'BSC', dexscreener: 'bsc', goplus: '56', coingecko: 'binance-smart-chain', honeypotIs: true },
  { id: '0x89', name: 'Polygon', dexscreener: 'polygon', goplus: '137', coingecko: 'polygon-pos', honeypotIs: false },
  { id: '0x2105', name: 'Base', dexscreener: 'base', goplus: '8453', coingecko: 'base', honeypotIs: true },
  { id: '0xa', name: 'Optimism', dexscreener: 'optimism', goplus: '10', coingecko: 'optimistic-ethereum', honeypotIs: false },
];

export interface FoundToken { chain: AddressChain; address: string; name: string; symbol: string; logo: string }
export type AddressSearch =
  | { status: 'found'; tokens: FoundToken[] }
  | { status: 'not_found' | 'flagged' | 'unverified' | 'unavailable'; tokens: []; message: string };

type Verdict = 'ok' | 'flagged' | 'unverified' | 'unavailable';

const CHAIN_NAMES = ADDRESS_CHAINS.map((c) => c.name).join(', ').replace(/, ([^,]*)$/, ' or $1');
const MESSAGES = {
  not_found: `We found no traded token at this address on ${CHAIN_NAMES}. Check the address, or search by name.`,
  flagged: 'This token is flagged as a honeypot, a fake or an airdrop scam, so we do not list it.',
  unverified: 'This token has not published its contract code and is not listed on CoinGecko, so we do not list it.',
  unavailable: 'We could not check this address right now. Please try again in a minute.',
};

/** Accepts the address with or without 0x, in any case. */
export const isEvmAddress = (text: string) => /^(0x)?[0-9a-f]{40}$/i.test(text.trim());

export async function searchAddress(input: string, ctx = new ScanContext()): Promise<AddressSearch> {
  const address = `0x${input.trim().replace(/^0x/i, '')}`.toLowerCase();
  const dex = await ctx.fetchJson('dexscreener', `https://api.dexscreener.com/latest/dex/tokens/${address}`, { retries: 1, timeoutMs: 8_000 });
  if (!dex.ok && dex.reason !== 'not_found') {
    console.error(`[ADDRESS-SEARCH] DexScreener gave no answer: ${dex.reason} ${dex.status ?? ''} ${dex.detail ?? ''}`);
    return none('unavailable');
  }
  const candidates = tokensFromPairs(dex.ok ? dex.data?.pairs ?? [] : [], address);
  if (candidates.length === 0) return none('not_found');

  const verdicts = await Promise.all(candidates.map((t) => check(ctx, t)));
  const tokens = candidates.filter((_, i) => verdicts[i] === 'ok');
  console.log(`[ADDRESS-SEARCH] ${address}: ${candidates.map((t, i) => `${t.chain.name}=${verdicts[i]}`).join(', ')}`);
  if (tokens.length > 0) return { status: 'found', tokens };
  // Nothing to show: an unanswered check outranks the others, because the answer may still be yes.
  return none(verdicts.includes('unavailable') ? 'unavailable' : verdicts.includes('flagged') ? 'flagged' : 'unverified');
}

const none = (status: Exclude<AddressSearch['status'], 'found'>): AddressSearch => ({ status, tokens: [], message: MESSAGES[status] });

/** One token per supported chain, named by its deepest pool. The address can be either side of a pool. */
function tokensFromPairs(pairs: any[], address: string): FoundToken[] {
  const deepest = new Map<string, { usd: number; token: FoundToken }>();
  for (const p of pairs) {
    const chain = ADDRESS_CHAINS.find((c) => c.dexscreener === p?.chainId);
    const isBase = p?.baseToken?.address?.toLowerCase() === address;
    const side = isBase ? p.baseToken : p?.quoteToken?.address?.toLowerCase() === address ? p.quoteToken : null;
    if (!chain || !side?.name || !side?.symbol) continue;
    const usd = Number(p.liquidity?.usd) || 0;
    const seen = deepest.get(chain.id);
    // info.imageUrl is the picture of the base token only
    const logo = (isBase && p.info?.imageUrl) || seen?.token.logo || '';
    if (!seen || usd > seen.usd) deepest.set(chain.id, { usd, token: { chain, address, name: side.name, symbol: side.symbol, logo } });
    else if (logo) seen.token.logo ||= logo;
  }
  return ADDRESS_CHAINS.flatMap((c) => deepest.get(c.id)?.token ?? []);
}

async function check(ctx: ScanContext, t: FoundToken): Promise<Verdict> {
  const gp = await ctx.fetchJson('goplus', `https://api.gopluslabs.io/api/v1/token_security/${t.chain.goplus}?contract_addresses=${t.address}`, { headers: await goplusAuth(ctx), retries: 1, timeoutMs: 8_000 });
  // GoPlus reports its rate limit and its errors as HTTP 200 with a code other than 1
  let answered = gp.ok && gp.data?.code === 1;
  const g = answered ? gp.data.result?.[t.address] : null;
  if (g?.is_honeypot === '1' || g?.is_airdrop_scam === '1' || Number(g?.fake_token?.value) === 1) return 'flagged';
  if (g?.is_open_source === '1') return 'ok';
  if (!answered) console.error(`[ADDRESS-SEARCH] GoPlus gave no answer on ${t.chain.name}: ${gp.ok ? `code ${gp.data?.code} ${gp.data?.message}` : `${gp.reason} ${gp.status ?? ''}`}`);

  if (!answered && t.chain.honeypotIs) {
    const hp = await ctx.fetchJson('honeypot_is', `https://api.honeypot.is/v2/IsHoneypot?address=${t.address}&chainID=${t.chain.goplus}`, { retries: 1, timeoutMs: 8_000 });
    const verdict = hp.ok ? honeypotIsVerdict(hp.data, hp.ref).value : null;
    const published = hp.ok ? hp.data?.contractCode?.openSource : null;
    if (verdict === true) return 'flagged';
    if (verdict === false && published === true) return 'ok';
    answered = published === false;
  }

  // No scanner vouches for it. A CoinGecko listing does, the same bar the search by name uses.
  const key = Deno.env.get('COINGECKO_API_KEY');
  const cg = await ctx.fetchJson('coingecko', `https://api.coingecko.com/api/v3/coins/${t.chain.coingecko}/contract/${t.address}?localization=false&tickers=false&market_data=false&community_data=false&developer_data=false`, {
    retries: 1, timeoutMs: 8_000, headers: key ? { 'x-cg-demo-api-key': key, Accept: 'application/json' } : { Accept: 'application/json' },
  });
  if (cg.ok) return 'ok';
  return answered && cg.reason === 'not_found' ? 'unverified' : 'unavailable';
}
