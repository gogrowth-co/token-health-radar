// The site chat's holder answer. Regression: from 2026-12-28 (or before) Moralis answered 401 and every EVM holder question got
// "Unable to fetch holder data". Offline, every provider is a stub. Run: deno test -A supabase/functions/_shared/scanner/holder-list.test.ts
import { assert, assertEquals } from 'jsr:@std/assert@1';
import { resetBreakers, ScanContext } from './http.ts';
import { fetchHolderList, holderText, sourceNotice } from './holder-list.ts';

const TOKEN = '0x1111111111111111111111111111111111111111';
const LOCK = '0xebf418fe2512e7e6bd9b87a8f0f294acdc67e6b4'; // veAERO on Base
const DEAD = '0x000000000000000000000000000000000000dead';
const wallet = (i: number) => '0x' + (0xa000 + i).toString(16).padStart(40, '0');
const units = (n: number) => (BigInt(n) * 10n ** 18n).toString(); // supply is 1,000,000 tokens: 10,000 tokens = 1%
const word = (n: bigint) => '0x' + n.toString(16).padStart(64, '0');
type Reply = { status?: number; json?: unknown };
const DOWN: Reply = { status: 401, json: { message: 'Token is invalid' } };

const thirty = Array.from({ length: 30 }, (_, i) => ({ wallet_address: wallet(i), original_amount: units(10_000) }));
const chainbase = (rows: unknown[], count = 500): Reply => ({ json: { code: 0, count, data: rows } });
const ethplorer = (n: number): Reply => ({ json: { holders: Array.from({ length: n }, (_, i) => ({ address: wallet(i), rawBalance: units(20_000) })) } });
const goplus = (o: Record<string, unknown> = {}): Reply => ({ json: { code: 1, result: { [TOKEN]: { holder_count: '480', holders: Array.from({ length: 10 }, (_, i) => ({ address: wallet(i), balance: '30000', is_contract: 0 })), ...o } } } });

async function ask(chain: string, s: { chainbase?: Reply; ethplorer?: Reply; goplus?: Reply; rpc?: Reply; key?: string | null }) {
  const real = globalThis.fetch, realTimer = globalThis.setTimeout, oldKey = Deno.env.get('CHAINBASE_API_KEY');
  const urls: string[] = [];
  resetBreakers();
  s.key === null ? Deno.env.delete('CHAINBASE_API_KEY') : Deno.env.set('CHAINBASE_API_KEY', 'test');
  globalThis.setTimeout = ((f: () => void, ms?: number) => realTimer(f, ms && ms < 2000 ? 0 : ms)) as typeof setTimeout; // retries without the wait
  globalThis.fetch = ((input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    urls.push(url);
    const data = init?.body ? JSON.parse(String(init.body)).params?.[0]?.data : null;
    const r: Reply = url.includes('chainbase') ? s.chainbase ?? DOWN
      : url.includes('ethplorer') ? s.ethplorer ?? DOWN
      : url.includes('gopluslabs') ? s.goplus ?? DOWN
      : s.rpc ?? { json: { jsonrpc: '2.0', id: 1, result: word(data === '0x313ce567' ? 18n : 10n ** 24n) } };
    return Promise.resolve(new Response(JSON.stringify(r.json ?? {}), { status: r.status ?? 200 }));
  }) as typeof fetch;
  try {
    return { a: await fetchHolderList(new ScanContext(), chain, TOKEN), urls };
  } finally {
    globalThis.fetch = real;
    globalThis.setTimeout = realTimer;
    oldKey === undefined ? Deno.env.delete('CHAINBASE_API_KEY') : Deno.env.set('CHAINBASE_API_KEY', oldKey);
  }
}
const list = (a: Awaited<ReturnType<typeof ask>>['a']) => { assert(a.status === 'ok', a.status); return a.list; };

for (const [chain, network, cbChain] of [['0x1', 'Ethereum', '1'], ['0x2105', 'Base', '8453'], ['eth', 'Ethereum', '1']]) {
  Deno.test(`holders on ${chain}: Chainbase list, share of the whole supply, real holder count, Moralis never called`, async () => {
    const { a, urls } = await ask(chain, { chainbase: chainbase(thirty, 70), goplus: goplus() });
    const l = list(a);
    assertEquals([l.network, l.source, l.totalHolders, l.top10Percentage, l.topHolders.length, l.concentrationRisk], [network, 'Chainbase', 70, 10, 10, 'Low']);
    assertEquals(l.topHolders[0].percentage, 1); // 1% of supply; the old code gave 3.3% (a share of the thirty fetched)
    assert(urls.some((u) => u.includes(`chain_id=${cbChain}&`)));
    assert(!urls.some((u) => u.includes('moralis')));
    assertEquals(sourceNotice(a), null);
  });
}

Deno.test('Chainbase down on Ethereum: Ethplorer answers and the visitor is told', async () => {
  const { a } = await ask('0x1', { ethplorer: ethplorer(20), goplus: goplus({ holder_count: '40' }) });
  assertEquals([list(a).source, list(a).totalHolders, list(a).top10Percentage], ['Ethplorer', 40, 20]);
  assertEquals(sourceNotice(a), 'Note: Chainbase did not answer just now, so this comes from Ethplorer.');
});

Deno.test('Chainbase down on Base: GoPlus answers (Ethplorer does not cover Base and is not asked)', async () => {
  const { a, urls } = await ask('0x2105', { goplus: goplus() });
  assertEquals([list(a).source, a.down.join()], ['GoPlus', 'Chainbase']);
  assert(!urls.some((u) => u.includes('ethplorer')));
});

Deno.test('Chainbase says no under HTTP 200, or has no key: it counts as down', async () => {
  assertEquals((await ask('0x2105', { chainbase: { json: { code: 429, message: 'quota' } }, goplus: goplus() })).a.down, ['Chainbase']);
  assertEquals((await ask('0x2105', { key: null, goplus: goplus() })).a.down, ['Chainbase']);
});

Deno.test('every source down: says which and that it is on our side, never a finding about the token', async () => {
  const { a } = await ask('0x1', {});
  assertEquals([a.status, a.down.join()], ['unavailable', 'Chainbase,GoPlus,Ethplorer']);
  const t = holderText('LINK', a);
  assert(t.includes('Chainbase, GoPlus and Ethplorer did not answer') && t.includes('problem on our side'), t);
});

Deno.test('public nodes down: no supply, so no share is made up', async () => {
  const { a } = await ask('0x1', { rpc: { status: 500 }, chainbase: chainbase(thirty), goplus: goplus() });
  assertEquals(a.status, 'unavailable');
  assert(holderText('LINK', a).includes("the Ethereum network's public nodes did not answer"));
});

Deno.test('all sources answer and none lists the token: that is what the visitor reads', async () => {
  const { a } = await ask('0x2105', { chainbase: chainbase([], 0), goplus: { json: { code: 1, result: {} } } });
  assertEquals([a.status, a.down.length], ['not_listed', 0]);
  assert(holderText('NEW', a).startsWith('None of our holder sources lists NEW on Base'));
});

Deno.test('an unknown network is said, never answered with the Ethereum token at that address', async () => {
  const { a, urls } = await ask('0xa86a', { chainbase: chainbase(thirty), goplus: goplus() });
  assertEquals([a.status, urls.length], ['unsupported_network', 0]);
});

Deno.test('a list with a large holder missing is not shown: the next source is used', async () => {
  // 30 wallets hold 30%; the other 5 holders would have to hold 14% each, so they belong at the top of the list
  const { a } = await ask('0x2105', { chainbase: chainbase(thirty, 35), goplus: goplus() });
  assertEquals(list(a).source, 'GoPlus');
});

Deno.test('a voting lock is named and does not make the token look concentrated; burned tokens leave the total', async () => {
  const lock = await ask('0x2105', { chainbase: chainbase([{ wallet_address: LOCK, original_amount: units(600_000) }, ...thirty], 5000), goplus: goplus() });
  const l = list(lock.a);
  assertEquals([l.topHolders[0].label, l.top10Percentage, l.top10OutsidePercentage, l.concentrationRisk], ['voting lock (Aerodrome veAERO)', 69, 10, 'Low']);
  const burn = await ask('0x1', { chainbase: chainbase([{ wallet_address: DEAD, original_amount: units(500_000) }, ...thirty], 5000), goplus: goplus() });
  assertEquals([list(burn.a).topHolders[0].label, list(burn.a).top10OutsidePercentage], ['burn address', 20]);
});

Deno.test('only GoPlus answers (ten names, one a voting lock): the lock still does not read as concentration', async () => {
  const rows = [{ address: LOCK, balance: '900000' }, ...Array.from({ length: 9 }, (_, i) => ({ address: wallet(i), balance: '4000' }))];
  const l = list((await ask('0x2105', { goplus: goplus({ holders: rows }) })).a);
  assertEquals([l.top10Percentage, l.top10OutsidePercentage, l.concentrationRisk], [93.6, undefined, 'Low']);
});

Deno.test('a wallet that names itself a lock or an exchange still counts as a holder', async () => {
  const rows = [{ address: wallet(0), balance: '900000', tag: 'vesting lock', is_locked: 1 }, ...Array.from({ length: 9 }, (_, i) => ({ address: wallet(i + 1), balance: '1000' }))];
  const l = list((await ask('0x2105', { goplus: goplus({ holders: rows }) })).a);
  assertEquals([l.top10OutsidePercentage, l.concentrationRisk], [undefined, 'High']);
});

Deno.test('no holder count: the text shows the list and never the length of the list as the count', async () => {
  const { a } = await ask('0x1', { ethplorer: ethplorer(20) });
  assertEquals(list(a).totalHolders, null);
  const t = holderText('LINK', a);
  assert(!/has \d+ holders/.test(t) && t.includes('The top 10 hold 20.0% of the supply on Ethereum'), t);
  assert(sourceNotice(a)!.includes('Chainbase and GoPlus did not answer') && sourceNotice(a)!.includes('total number of holders is missing'));
});
