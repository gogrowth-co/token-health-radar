// A pasted address finds its token on the right chain, spam stays out, and a source that does not
// answer is never told as "not found" (the bug of 2026-12-28: six HTTP 401 read as "no token").
// Offline: deno test -A supabase/functions/moralis-token-search/addressSearch.test.ts
// Live:    LIVE=1 deno test -A supabase/functions/moralis-token-search/addressSearch.test.ts
import { assertEquals, assertMatch } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { isEvmAddress, searchAddress } from './addressSearch.ts';
import { resetBreakers } from '../_shared/scanner/http.ts';

const LINK = '0x514910771af9ca656af840dff83e8264ecf986ca';
const PEPE = '0x6982508145454ce325ddbe47a25d4ec3d2311933';
const AERO = '0x940181a94a35a4569e4529a3cdfb74e38fd98631';
const RANDOM = '0x1234567890abcdef1234567890abcdef12345678';

type Reply = { status?: number; json?: unknown };
const realFetch = globalThis.fetch;
function stub(reply: (url: string) => Reply) {
  resetBreakers();
  const urls: string[] = [];
  globalThis.fetch = ((input: string | URL | Request) => {
    const url = String(input);
    urls.push(url);
    const r = reply(url);
    return Promise.resolve(new Response(JSON.stringify(r.json ?? {}), { status: r.status ?? 200 }));
  }) as typeof fetch;
  return urls;
}
const offline = (name: string, fn: () => Promise<void>) =>
  Deno.test(name, async () => { try { await fn(); } finally { globalThis.fetch = realFetch; resetBreakers(); } });

const pair = (chainId: string, address: string, symbol: string, usd: number, side: 'base' | 'quote' = 'base') => {
  const token = { address, name: `${symbol} token`, symbol }, other = { address: '0xother', name: 'Other', symbol: 'OTH' };
  return { chainId, liquidity: { usd }, info: { imageUrl: `https://img/${side}` }, baseToken: side === 'base' ? token : other, quoteToken: side === 'base' ? other : token };
};
const goplus = (address: string, fields: Record<string, unknown>) => ({ json: { code: 1, result: { [address]: fields } } });
const world = (pairs: unknown[] | null, gp: (url: string) => Reply, cg: Reply = { status: 404 }, hp: Reply = { status: 500 }) => (url: string): Reply =>
  url.includes('dexscreener') ? { json: { pairs } } : url.includes('gopluslabs') ? gp(url) : url.includes('honeypot.is') ? hp : url.includes('coingecko') ? cg : { status: 500 };

offline('a real address returns its token on the chain that trades it, unsupported chains left out', async () => {
  const urls = stub(world([pair('pulsechain', AERO, 'FORK', 9e9), pair('base', AERO, 'OLD', 5), pair('base', AERO, 'AERO', 5e6)], () => goplus(AERO, { is_open_source: '1', is_honeypot: '0' })));
  const r = await searchAddress(` ${AERO.toUpperCase().replace('0X', '')} `);   // no 0x, upper case, spaces
  assertEquals(r.status, 'found');
  assertEquals(r.tokens.map((t) => [t.chain.id, t.symbol, t.address, t.logo]), [['0x2105', 'AERO', AERO, 'https://img/base']]);
  assertEquals(urls.length, 2);
});
offline('the same address on two chains returns both, and only the clean one when the other is a honeypot', async () => {
  const pairs = [pair('base', LINK, 'LINK', 1), pair('ethereum', LINK, 'LINK', 2, 'quote')];
  stub(world(pairs, () => goplus(LINK, { is_open_source: '1' })));
  const both = await searchAddress(LINK);
  assertEquals(both.tokens.map((t) => [t.chain.id, t.logo]), [['eth', ''], ['0x2105', 'https://img/base']]);   // a quote side never takes the other token's picture
  stub(world(pairs, (u) => goplus(LINK, { is_open_source: '1', is_honeypot: u.includes('/8453') ? '1' : '0' })));
  assertEquals((await searchAddress(LINK)).tokens.map((t) => t.chain.id), ['eth']);
});
offline('spam stays out, with the reason, even when CoinGecko lists it', async () => {
  for (const bad of [{ is_honeypot: '1' }, { is_airdrop_scam: '1' }, { fake_token: { value: 1, true_token_address: LINK } }]) {
    stub(world([pair('ethereum', PEPE, 'BAD', 1e6)], () => goplus(PEPE, { is_open_source: '1', ...bad }), { json: { id: 'bad' } }));
    const r = await searchAddress(PEPE);
    assertEquals([r.status, r.tokens.length], ['flagged', 0]);
  }
});
offline('unpublished code needs a CoinGecko listing', async () => {
  stub(world([pair('ethereum', PEPE, 'NEW', 1)], () => goplus(PEPE, { is_open_source: '0' })));
  assertEquals((await searchAddress(PEPE)).status, 'unverified');
  stub(world([pair('ethereum', PEPE, 'NEW', 1)], () => goplus(PEPE, { is_open_source: '0' }), { json: { id: 'new' } }));
  assertEquals((await searchAddress(PEPE)).status, 'found');
});
offline('no pool anywhere is "not found", with a message that says where we looked', async () => {
  for (const pairs of [null, [], [pair('pulsechain', RANDOM, 'X', 1)]]) {
    stub(world(pairs, () => ({ status: 500 })));
    const r = await searchAddress(RANDOM);
    assertEquals(r.status, 'not_found');
    assertMatch((r as { message: string }).message, /^We found no traded token at this address on Ethereum, .* or Optimism\./);
  }
});
offline('a source that refuses us is never "not found"', async () => {
  for (const status of [401, 403, 429, 500]) {
    stub(() => ({ status }));
    assertEquals((await searchAddress(LINK)).status, 'unavailable', `DexScreener ${status}`);
  }
  const limited = { json: { code: 4029, message: 'too many requests' } };   // how GoPlus reports its rate limit
  stub(world([pair('ethereum', LINK, 'LINK', 1)], () => limited, { json: { id: 'chainlink' } }));
  assertEquals((await searchAddress(LINK)).status, 'found');
  for (const cg of [{ status: 404 }, { status: 401 }]) {
    stub(world([pair('ethereum', LINK, 'LINK', 1)], () => limited, cg));
    assertEquals((await searchAddress(LINK)).status, 'unavailable');
  }
});
offline('GoPlus rate limited: honeypot.is answers for it', async () => {
  const limited = () => ({ json: { code: 4029, message: 'too many requests' } });
  const hp = (isHoneypot: boolean, openSource: boolean) => ({ json: { simulationSuccess: !isHoneypot, honeypotResult: { isHoneypot }, simulationResult: { buyTax: 0, sellTax: 0 }, summary: { flags: [] }, contractCode: { openSource } } });
  for (const [reply, want] of [[hp(false, true), 'found'], [hp(true, true), 'flagged'], [hp(false, false), 'unverified']] as [Reply, string][]) {
    stub(world([pair('ethereum', LINK, 'LINK', 1)], limited, { status: 404 }, reply));
    assertEquals((await searchAddress(LINK)).status, want);
  }
});
Deno.test('what counts as an address', () => {
  assertEquals([LINK, LINK.slice(2), ` ${LINK} `, LINK.toUpperCase()].map(isEvmAddress), [true, true, true, true]);
  assertEquals(['LINK', LINK.slice(0, -1), `${LINK}0`, 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263'].map(isEvmAddress), [false, false, false, false]);
});

Deno.test({ name: 'live: the three addresses of the report, and a random one', ignore: !Deno.env.get('LIVE'), fn: async () => {
  const got = await Promise.all([LINK, PEPE, AERO, RANDOM].map((a) => searchAddress(a)));
  assertEquals(got.map((r) => r.tokens.map((t) => `${t.chain.id}:${t.symbol}`).join() || r.status), ['eth:LINK', 'eth:PEPE', '0x2105:AERO', 'not_found']);
} });
