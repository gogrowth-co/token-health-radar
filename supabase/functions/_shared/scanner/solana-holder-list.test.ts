// The site chat's holder answer for Solana tokens. Regression: until 2026-12-29 the chat read 50 accounts in no order and called them the
// supply, so BONK (a million holders, 40% in the top 10) was "50 holders, 98.9%, High". Offline, every provider is a stub.
// Run: deno test -A supabase/functions/_shared/scanner/solana-holder-list.test.ts
import { assert, assertEquals } from 'jsr:@std/assert@1';
import { resetBreakers, ScanContext } from './http.ts';
import { fetchSolanaHolderList, holderText, sourceNotice } from './holder-list.ts';

const MINT = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263', SYSTEM = '11111111111111111111111111111111';
const B58 = 'ABCDEFGHJKLMNPQRSTUVWXYZ', key = (p: string, i: number) => (p + B58[i]).padEnd(40, '2');
type Row = { pct: number; owner?: string; program?: string };
type World = { rows?: Row[]; info?: number | null; symbol?: string; down?: RegExp; notMint?: boolean; supply?: number; cg?: unknown };

/** Supply 1,000,000 tokens with 5 decimals: 1% = 10,000 tokens. */
async function ask(w: World, mint = MINT, id: string | null = 'bonk') {
  const rows: Row[] = w.rows ?? Array.from({ length: 20 }, () => ({ pct: 1 })), calls: string[] = [], real = globalThis.fetch, timer = globalThis.setTimeout;
  const acc = rows.map((r, i) => ({ ...r, address: key('Acct', i), owner: r.owner ?? key('Wa11et'.replace(/1/g, 'x'), i) }));
  const progs = new Map(acc.map((a) => [a.owner, a.program ?? SYSTEM]));
  resetBreakers();
  globalThis.setTimeout = ((f: () => void, ms?: number) => timer(f, ms && ms < 2000 ? 0 : ms)) as typeof setTimeout;
  globalThis.fetch = ((u: string | URL | Request, init?: RequestInit) => {
    const url = String(u instanceof Request ? u.url : u), b = init?.body ? JSON.parse(String(init.body)) : null, name = b?.method ?? url;
    calls.push(b ? `${b.method} ${typeof b.params[0] === 'string' ? b.params[0] : ''}` : url);
    const send = (j: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(j), { status }));
    if (w.down?.test(name)) return send({ error: 'down' }, 503);
    if (url.includes('coingecko.com')) return send(w.cg ?? {}, w.cg ? 200 : 404);
    if (url.includes('geckoterminal')) return send({ data: { attributes: { symbol: w.symbol ?? 'BONK', holders: w.info === null ? null : { count: w.info ?? 1012412 } } } });
    const ok = (value: unknown) => send({ jsonrpc: '2.0', id: 1, result: { value } });
    if (name === 'getTokenSupply') return w.notMint ? send({ jsonrpc: '2.0', id: 1, error: { code: -32602, message: 'Invalid param: not a Token mint' } }) : ok({ amount: String((w.supply ?? 1e6) * 1e5), decimals: 5 });
    if (name === 'getTokenLargestAccounts') return ok(acc.map((a) => ({ address: a.address, amount: String(Math.round(a.pct * 1e4 * 1e5)), decimals: 5 })));
    const asked: string[] = b.params[0];
    return ok(b.params[1].encoding === 'jsonParsed' ? asked.map((x) => ({ data: { parsed: { info: { owner: acc.find((a) => a.address === x)?.owner } } } })) : asked.map((o) => ({ owner: progs.get(o) })));
  }) as typeof fetch;
  try { return { a: await fetchSolanaHolderList(new ScanContext(), mint, id), calls }; } finally { globalThis.fetch = real; globalThis.setTimeout = timer; }
}
const list = (a: Awaited<ReturnType<typeof ask>>['a']) => { assert(a.status === 'ok', a.status); return a.list; };

Deno.test('shares are of the whole supply and the holder count is the real one', async () => {
  const { a } = await ask({}), l = list(a);
  assertEquals([l.network, l.totalHolders, l.top10Percentage, l.topHolders.length, l.topHolders[0].percentage, l.concentrationRisk], ['Solana', 1012412, 10, 10, 1, 'Low']);
  assertEquals(l.source, 'Solana network, holder count from GeckoTerminal');
  assertEquals(sourceNotice(a), null);
});

Deno.test('accounts of one owner are one holder, sorted by what they hold together', async () => {
  const l = list((await ask({ rows: [{ pct: 5 }, { pct: 4, owner: key('Same', 0) }, { pct: 3, owner: key('Same', 0) }, ...Array.from({ length: 12 }, () => ({ pct: 1 }))] })).a);
  assertEquals([l.topHolders[0].address, l.topHolders[0].percentage, l.topHolders[1].percentage, l.top10Percentage], [key('Same', 0), 7, 5, 20]);
});

Deno.test('pools and bonding curves are named and left out; an unknown program is a contract and still counts', async () => {
  const { a } = await ask({ rows: [{ pct: 40, program: '675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8' }, { pct: 20, program: '6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P' }, { pct: 9, program: key('Prog', 1) }, ...Array.from({ length: 12 }, () => ({ pct: 1 }))] }), l = list(a);
  assertEquals(l.topHolders.slice(0, 3).map((h) => h.label), ['Raydium pool', 'pump.fun bonding curve', 'contract']);
  assertEquals([l.top10Percentage, l.top10OutsidePercentage, l.concentrationRisk], [76, 18, 'Low']);
});

Deno.test('burned tokens are named and do not count as held', async () => {
  const l = list((await ask({ rows: [{ pct: 50, owner: '1nc1nerator11111111111111111111111111111111' }, ...Array.from({ length: 12 }, () => ({ pct: 2 }))] })).a);
  assertEquals([l.topHolders[0].label, l.top10OutsidePercentage], ['burn address', 40]);
});

Deno.test('one wallet with most of the supply is High', async () => {
  assertEquals(list((await ask({ rows: [{ pct: 85 }, ...Array.from({ length: 12 }, () => ({ pct: 0.5 }))] })).a).concentrationRisk, 'High');
});

Deno.test('GeckoTerminal down: no invented count, and the visitor is told', async () => {
  const { a } = await ask({ down: /geckoterminal/ });
  assertEquals([list(a).totalHolders, list(a).source], [null, 'Solana network']);
  assertEquals(sourceNotice(a), 'Note: GeckoTerminal did not answer just now, so the total number of holders is missing.');
  assert(!/ has [\d,]+ holders/.test(holderText('BONK', a)));
});

Deno.test('owners unreadable: the list stands, without names, and says so', async () => {
  const { a } = await ask({ down: /getMultipleAccounts/ });
  assertEquals(list(a).topHolders[0].label, undefined);
  assert(sourceNotice(a)!.includes('could not read who owns these accounts'));
});

Deno.test('the network does not answer: no numbers at all', async () => {
  const { a } = await ask({ down: /getTokenLargestAccounts/ });
  assertEquals(a.status, 'unavailable');
  assert(holderText('BONK', a).includes('This is a problem on our side'));
});

Deno.test('not a token, no supply, not an address', async () => {
  assertEquals((await ask({ notMint: true })).a.status, 'not_listed');
  const sol = (await ask({ supply: 0 })).a;
  assertEquals(sol.status, 'no_supply');
  assert(holderText('SOL', sol).includes("the network's own coin"));
  const bad = await ask({}, '0x514910771af9ca656af840dff83e8264ecf986ca', null);
  assertEquals([bad.a.status, bad.calls.length], ['not_listed', 0]);
});

Deno.test('a lower-case address (dashboard link) is read at its exact address, never at the wrong one', async () => {
  const good = await ask({ cg: { platforms: { solana: MINT } } }, MINT.toLowerCase());
  assertEquals(good.a.status, 'ok');
  assert(good.calls.includes(`getTokenSupply ${MINT}`));
  const other = await ask({ cg: { platforms: { solana: 'So11111111111111111111111111111111111111112' } }, notMint: true }, MINT.toLowerCase());
  assertEquals(other.a.status, 'not_listed');
  assertEquals((await ask({ down: /coingecko/ }, MINT.toLowerCase())).a.status, 'unavailable');
});
