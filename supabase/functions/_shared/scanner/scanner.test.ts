// Offline unit tests (no network): field cross-checks, failure handling,
// plausibility, null-gated scoring, and a regression test for the 2026-09-24
// bug where a failed Solana lookup became "authorities revoked, security 100".
// Run: deno test -A supabase/functions/_shared/scanner/scanner.test.ts
import { assert, assertEquals } from 'jsr:@std/assert@1';
import { crossCheckBool, crossCheckNumber, ok, unknown, usable as usable_ } from './field.ts';
import { resetBreakers, ScanContext } from './http.ts';
import { solanaAdapter } from './solana.ts';
import { evmAdapter, honeypotAnswer, honeypotIsVerdict, testSaleWorked } from './evm.ts';
import { computeUnlocks, datasetMatches, fetchMarketData, unlockSlugCandidates } from './market.ts';
import { applyLabel, buildConcentration, classifyLabel, type Holder } from './holders.ts';
import { runPlausibility } from './plausibility.ts';
import { bestCommunity, checkDiscord, checkTelegram, extractLinks, gatherLinks } from './links.ts';
import { AddressResolutionError, collectLiquidity, collectToken, inferNoUnlocks } from './collect.ts';
import { fetchUnlocks, resetUnlockCache } from './market.ts';
import { buildRows, vestingText } from './persist.ts';
import { collectGithub, communityFields, EMPTY_REPO } from './social.ts';
import { scoreRecord } from './scoring.ts';
import type { ScanRecord } from './types.ts';
import { decodeAggregate, encodeAggregate, NO_PROJECT_SOURCE, projectSupply, settleCirculating, tiebreak } from './supply.ts';

const ref = { source: 'test', fetched_at: '2026-09-24T00:00:00Z' };
const refB = { source: 'test_b', fetched_at: '2026-09-24T00:00:00Z' }; // a second, independent source
const realFetch = globalThis.fetch;
function stubFetch(handler: (url: string, body: any) => { status?: number; json?: unknown; text?: string }) {
  globalThis.fetch = ((input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    const r = handler(url, body);
    return Promise.resolve(new Response(r.status === 204 ? null : r.text ?? JSON.stringify(r.json ?? {}), { status: r.status ?? 200 }));
  }) as typeof fetch;
}
const noCommunity = { sentimentVotes: unknown('no_data'), watchlist: unknown('no_data'), discord: unknown('not_found'), telegram: unknown('not_found') } as any;
const restore = () => {
  globalThis.fetch = realFetch;
  resetBreakers();
};

Deno.test('crossCheckNumber: agree -> high, disagree -> disputed, one missing -> medium', () => {
  const a = ok(100, ref);
  assertEquals(crossCheckNumber(a, ok(101, refB), { tolerance: 0.02, label: 'x' }).confidence, 'high');
  const d = crossCheckNumber(a, ok(110, refB), { tolerance: 0.02, label: 'x' });
  assertEquals(d.status, 'disputed');
  assertEquals(d.reason, 'sources_disagree');
  assertEquals(crossCheckNumber(a, unknown('timeout'), { label: 'x' }).confidence, 'medium');
  const none = crossCheckNumber(unknown('provider_failed'), unknown('timeout'), { label: 'x' });
  assertEquals(none.value, null);
  assertEquals(none.reason, 'provider_failed');
  assertEquals(crossCheckNumber(ok(60, ref), ok(66, refB), { absTolerance: 5, label: 'top10' }).status, 'disputed');
});

Deno.test('crossCheckBool: disagreement is disputed, never silently one side', () => {
  const r = crossCheckBool(ok(true, ref), ok(false, refB), 'mintable');
  assertEquals(r.status, 'disputed');
});

Deno.test('REGRESSION: Solana RPC value:null (lowercased mint) must not become "authority revoked"', async () => {
  stubFetch((url, body) => {
    if (body?.method === 'getAccountInfo') return { json: { jsonrpc: '2.0', id: 1, result: { context: { slot: 1 }, value: null } } };
    if (body?.method) return { json: { jsonrpc: '2.0', id: 1, result: { context: { slot: 1 }, value: null } } };
    if (url.includes('geckoterminal')) return { status: 404, text: '{"errors":[{"status":"404"}]}' };
    return { status: 404, text: '{}' };
  });
  try {
    const facts = await solanaAdapter.collect(new ScanContext(), 'jupyiwryjfskupiha7hker8vutaefosybkedznsdvcn', {} as any, 'solana');
    assertEquals(facts.mint_authority_active.value, null);
    assertEquals(facts.freeze_authority_active.value, null);
    assertEquals(facts.mint_authority_active.reason, 'not_found');
    assertEquals(facts.total_supply_onchain.value, null);
  } finally {
    restore();
  }
});

Deno.test('provider failure: retries, then a typed reason; circuit opens after repeated failures', async () => {
  let calls = 0;
  stubFetch(() => {
    calls++;
    return { status: 503, text: 'unavailable' };
  });
  try {
    const ctx = new ScanContext();
    const r1 = await ctx.fetchJson('flaky', 'https://x.test/a', { retries: 1 });
    assertEquals(r1.ok, false);
    assertEquals(calls, 2);
    await ctx.fetchJson('flaky', 'https://x.test/a', { retries: 0 });
    await ctx.fetchJson('flaky', 'https://x.test/a', { retries: 0 });
    const r4 = await ctx.fetchJson('flaky', 'https://x.test/a', { retries: 0 });
    assertEquals(r4.ok ? null : r4.reason, 'circuit_open');
    assertEquals(calls, 4);
  } finally {
    restore();
  }
});

Deno.test('HTML bot-challenge body is a provider failure, not data', async () => {
  stubFetch(() => ({ status: 200, text: '<!DOCTYPE html><title>Challenge</title>' }));
  try {
    const r = await new ScanContext().fetchJson('gt', 'https://x.test', { retries: 0 });
    assertEquals(r.ok ? null : r.reason, 'provider_failed');
  } finally {
    restore();
  }
});

Deno.test('budget: paid credits capped per scan', async () => {
  stubFetch(() => ({ json: { ok: 1 } }));
  try {
    const ctx = new ScanContext({ maxCalls: 100, maxPaidCredits: 6 });
    assert((await ctx.fetchJson('nansen', 'https://x.test', { credits: 5 })).ok);
    const r = await ctx.fetchJson('nansen', 'https://x.test', { credits: 5 });
    assertEquals(r.ok ? null : r.reason, 'budget_exhausted');
  } finally {
    restore();
  }
});

Deno.test('labels: conservative classification', () => {
  assertEquals(classifyLabel('jupiter_dao_wallet.sol', 'nansen').category, 'project_controlled');
  assertEquals(classifyLabel('jup_team_cold.sol', 'nansen').confidence, 'medium');
  assertEquals(classifyLabel('Token Millionaire', 'nansen').category, 'unknown');
  assertEquals(classifyLabel('Jupiter Exchange: Router', 'nansen').category === 'cex', false);
  assertEquals(classifyLabel('Binance 14', 'nansen').category, 'cex');
});

function fakeRecord(over: Partial<Record<string, any>> = {}): ScanRecord {
  const u = unknown<any>('no_data');
  const chainKeys = ['decimals', 'total_supply_onchain', 'token_standard', 'mint_authority_active', 'freeze_authority_active', 'permanent_delegate', 'transfer_hook', 'transfer_tax_pct', 'buy_tax_pct', 'sell_tax_pct', 'honeypot', 'upgradeable_proxy', 'owner_address', 'source_verified', 'owner_functions', 'pausable', 'blacklist', 'liquidity_locked_pct', 'creator_holding_pct', 'burned_supply', 'metadata_update_authority_active', 'holder_count', 'top1_pct', 'top5_pct', 'top10_pct', 'top20_pct', 'top10_excl_noncirculating_pct', 'noncirculating_labeled_pct', 'gini_coefficient', 'top_holders'];
  const marketKeys = ['coingecko_id', 'name', 'symbol', 'logo_url', 'links', 'categories', 'platform_count', 'canonical_address', 'price_usd', 'market_cap_usd', 'fdv_usd', 'volume_24h_usd', 'circulating_supply', 'total_supply_market', 'max_supply', 'watchlist_users', 'sentiment_votes_up_pct'];
  const rec: any = {
    schema_version: 1,
    scanned_at: '2026-09-24T00:00:00Z',
    chain_id: 'solana',
    address_input: 'x',
    address_canonical: ok('x', ref),
    address_key: 'x',
    market: Object.fromEntries(marketKeys.map((k) => [k, u])),
    chain: Object.fromEntries(chainKeys.map((k) => [k, u])),
    liquidity: { dex_liquidity_usd: u, pool_count: u, top_pools: u, dex_volume_24h_usd: u, slippage_10k_pct: u, slippage_100k_pct: u },
    unlocks: { emissions_source: u, next_unlock_date: u, next_unlock_amount: u, unlock_30d_amount: u, unlock_90d_amount: u, unlock_365d_amount: u, last_scheduled_event: u, unscheduled_supply: u },
    derived: { circulating_ratio: u, noncirculating_supply: u, max_supply_headroom: u, fdv_to_mcap: u, unlock_30d_pct_of_circ: u, unlock_90d_pct_of_circ: u, unlock_365d_pct_of_circ: u },
    quality: { flags: [] },
  };
  for (const [k, v] of Object.entries(over)) {
    const [g, f] = k.split('.');
    rec[g][f] = v;
  }
  return rec;
}

Deno.test('scoring: missing required inputs -> dimension not scored, overall null; no points for unknowns', () => {
  const s = scoreRecord(fakeRecord());
  assertEquals(s.dimensions.security.score, null);
  assertEquals(s.dimensions.tokenomics.score, null);
  assertEquals(s.dimensions.community.score, null);
  assertEquals(s.dimensions.development.score, null);
  assertEquals(s.overall, null);
  assertEquals(s.scoring_version, '3.0.1');
});

Deno.test('scoring: disputed input is excluded and blocks a required slot', () => {
  const disputed = { ...ok(false, ref), status: 'disputed' as const, reason: 'sources_disagree' as const };
  const s = scoreRecord(fakeRecord({ 'chain.mint_authority_active': disputed, 'chain.freeze_authority_active': ok(false, ref) }));
  assertEquals(s.dimensions.security.score, null);
  assert(s.dimensions.security.inputs_excluded.mint_authority_active.startsWith('disputed'));
});

Deno.test('scoring: known inputs only; optional missing inputs do not count', () => {
  const s = scoreRecord(fakeRecord({ 'chain.mint_authority_active': ok(false, ref, { corroborated: true }), 'chain.freeze_authority_active': ok(false, ref, { corroborated: true }) }));
  assertEquals(s.dimensions.security.score, 100);
});

Deno.test('plausibility: circulating > total is flagged and taken out of scoring', () => {
  const rec = fakeRecord({ 'market.circulating_supply': ok(200, ref, { confidence: 'high' }), 'market.total_supply_market': ok(100, ref) });
  const flags = runPlausibility(rec);
  assert(flags.some((f) => f.rule === 'circulating_le_total' && f.severity === 'error'));
  assertEquals(rec.market.circulating_supply.status, 'disputed');
});

Deno.test('plausibility: circulating == total confirmed by two sources is info only (WBTC case)', () => {
  const rec = fakeRecord({ 'market.circulating_supply': ok(100, ref, { confidence: 'high', corroborated: true }), 'market.total_supply_market': ok(100, ref) });
  const flags = runPlausibility(rec);
  assert(flags.every((f) => f.severity === 'info'));
});

Deno.test('plausibility: decimals misapplied (10^6 gap) is an error', () => {
  const rec = fakeRecord({ 'chain.total_supply_onchain': ok(6.86e15, ref), 'market.total_supply_market': ok(6.86e9, ref), 'market.platform_count': ok(1, ref) });
  const flags = runPlausibility(rec);
  assert(flags.some((f) => f.rule === 'decimals_order_of_magnitude'));
  assertEquals(rec.chain.total_supply_onchain.status, 'disputed');
});

Deno.test('plausibility: timestamps in the future are flagged', () => {
  const rec = fakeRecord({ 'market.price_usd': ok(1, { source: 't', fetched_at: '2030-01-01T00:00:00Z' }) });
  assert(runPlausibility(rec).some((f) => f.rule === 'no_future_timestamps'));
});

Deno.test('unlocks: dataset matched by contract address when it has no gecko_id (ARB), never by slug alone', () => {
  const arb = { gecko_id: null, metadata: { token: 'arbitrum:0x912ce59144191c1204e64559fe8253a0e49e6548' } };
  assertEquals(datasetMatches(arb, 'arbitrum', '0xa4b1', '0x912CE59144191C1204E64559FE8253a0e49E6548'), 'token_contract_address');
  assertEquals(datasetMatches(arb, 'arbitrum', '0x1', '0x912ce59144191c1204e64559fe8253a0e49e6548'), null);
  assertEquals(datasetMatches({ gecko_id: 'other', metadata: { token: 'ethereum:0xabc' } }, 'arbitrum', '0xa4b1', '0x912ce59144191c1204e64559fe8253a0e49e6548'), null);
  assertEquals(datasetMatches({ gecko_id: null, metadata: { token: 'coingecko:pyth-network' } }, 'pyth-network', 'solana', 'x'), 'token_coingecko_id');
  assert(unlockSlugCandidates('aerodrome-finance', 'Aerodrome Finance').includes('aerodrome'));
});

// ---- Finding 10 (Codex review 2026-09-25): exact-case Solana recovery
const EXACT_L_MINT = 'LmWq' + 'L'.repeat(20) + 'abc' + '9'.repeat(12); // contains capital L: lowercases to an invalid base58 char

Deno.test('address: a lowercased mint containing L is recovered from CoinGecko and every provider gets the exact case', async () => {
  const rpcAddresses: string[] = [];
  stubFetch((url, body) => {
    if (url.includes('api.coingecko.com')) return { json: { id: 'l-token', name: 'L Token', symbol: 'ltk', detail_platforms: { solana: { contract_address: EXACT_L_MINT } }, platforms: { solana: EXACT_L_MINT }, market_data: {} } };
    if (body?.method) {
      if (['getAccountInfo', 'getTokenSupply', 'getTokenLargestAccounts'].includes(body.method)) rpcAddresses.push(String(body.params?.[0]));
      if (body.method === 'getAccountInfo' && body.params?.[0] === EXACT_L_MINT) return { json: { jsonrpc: '2.0', id: 1, result: { context: { slot: 1 }, value: { owner: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', data: { parsed: { type: 'mint', info: { decimals: 6, supply: '1000', mintAuthority: null, freezeAuthority: null } } } } } } };
      return { json: { jsonrpc: '2.0', id: 1, result: { context: { slot: 1 }, value: null } } };
    }
    return { status: 404, text: '{}' };
  });
  try {
    const rec = await collectToken(EXACT_L_MINT.toLowerCase(), 'solana');
    assertEquals(rec.address_canonical.value, EXACT_L_MINT);
    assert(rpcAddresses.length >= 2, 'expected mint-level RPC calls');
    // The Metaplex metadata account is derived FROM the exact-case mint; it is the only other address allowed.
    const pda = await metadataPda(EXACT_L_MINT);
    assert(rpcAddresses.every((a) => a === EXACT_L_MINT || a === pda), `RPC must only see the exact-case mint (or its metadata PDA), saw ${rpcAddresses.join(', ')}`);
    assert(!rpcAddresses.includes(await metadataPda(EXACT_L_MINT.toLowerCase()).catch(() => 'n/a')), 'metadata PDA must be derived from the exact-case mint');
  } finally {
    restore();
  }
});

Deno.test('address: an unresolvable lowercase mint stops the scan before any chain provider is called', async () => {
  const urls: string[] = [];
  stubFetch((url, body) => {
    urls.push(body?.method ? `rpc:${body.method}` : url);
    return { status: 404, text: '{}' };
  });
  try {
    let err: unknown = null;
    try {
      await collectToken(EXACT_L_MINT.toLowerCase(), 'solana');
    } catch (e) {
      err = e;
    }
    assert(err instanceof AddressResolutionError);
    assert(urls.every((u) => u.includes('coingecko')), `only CoinGecko may be queried, saw: ${urls.join(', ')}`);
  } finally {
    restore();
  }
});

Deno.test('address: a stored exact-case address is used without any lookup guess', async () => {
  const seen: string[] = [];
  stubFetch((url, body) => {
    seen.push(body?.method ? `rpc:${body.params?.[0]}` : url);
    if (body?.method === 'getAccountInfo') return { json: { jsonrpc: '2.0', id: 1, result: { context: { slot: 1 }, value: { owner: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', data: { parsed: { type: 'mint', info: { decimals: 6, supply: '1000', mintAuthority: null, freezeAuthority: null } } } } } } };
    return { status: 404, text: '{}' };
  });
  try {
    const rec = await collectToken(EXACT_L_MINT.toLowerCase(), 'solana', { canonicalHint: EXACT_L_MINT });
    assertEquals(rec.address_canonical.value, EXACT_L_MINT);
    assertEquals(rec.address_canonical.sources[0].source, 'stored_canonical_address');
  } finally {
    restore();
  }
});

// ---- Finding 5: Solana authorities read from a missing field, and pausable ignored in security
const TOKEN_2022_PROGRAM = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';
function stubSolanaMint(info: Record<string, unknown>, program = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA') {
  stubFetch((url, body) => {
    if (body?.method === 'getAccountInfo') return { json: { jsonrpc: '2.0', id: 1, result: { context: { slot: 1 }, value: { owner: program, data: { parsed: { type: 'mint', info } } } } } };
    if (body?.method === 'getTokenSupply') return { json: { jsonrpc: '2.0', id: 1, result: { context: { slot: 1 }, value: { amount: '1000000000', decimals: 6 } } } };
    if (body?.method) return { json: { jsonrpc: '2.0', id: 1, result: { context: { slot: 1 }, value: null } } };
    return { status: 404, text: '{}' };
  });
}

Deno.test('solana: authority property ABSENT from the parsed mint is unknown, explicit null is revoked, a string is active', async () => {
  stubSolanaMint({ decimals: 6, supply: '1000000000', freezeAuthority: null }); // mintAuthority missing entirely
  try {
    const f = await solanaAdapter.collect(new ScanContext(), EXACT_L_MINT, {} as any, 'solana');
    assertEquals(f.mint_authority_active.value, null);
    assertEquals(f.mint_authority_active.status, 'unknown');
    assertEquals(f.freeze_authority_active.value, false); // explicit null = revoked
  } finally {
    restore();
  }
  stubSolanaMint({ decimals: 6, supply: '1000000000', mintAuthority: 'Auth1111111111111111111111111111111111111', freezeAuthority: null });
  try {
    const f = await solanaAdapter.collect(new ScanContext(), EXACT_L_MINT, {} as any, 'solana');
    assertEquals(f.mint_authority_active.value, true);
  } finally {
    restore();
  }
});

Deno.test('solana: an undecodable Token-2022 extension makes extension-derived fields unknown, not "none"', async () => {
  stubSolanaMint({ decimals: 6, supply: '1000000000', mintAuthority: null, freezeAuthority: null, extensions: [{ extension: 'unparseableExtension' }] }, TOKEN_2022_PROGRAM);
  try {
    const f = await solanaAdapter.collect(new ScanContext(), EXACT_L_MINT, {} as any, 'solana');
    for (const k of ['permanent_delegate', 'transfer_hook', 'pausable', 'transfer_tax_pct'] as const) assertEquals(f[k].status, 'unknown', k);
    assertEquals(f.mint_authority_active.value, false);
  } finally {
    restore();
  }
});

Deno.test('scoring: a pausable Token-2022 mint with revoked authorities no longer scores 100', async () => {
  stubSolanaMint({ decimals: 6, supply: '1000000000', mintAuthority: null, freezeAuthority: null, extensions: [{ extension: 'pausableConfig', state: { authority: 'PauseAuth', paused: false } }] }, TOKEN_2022_PROGRAM);
  try {
    const f = await solanaAdapter.collect(new ScanContext(), EXACT_L_MINT, {} as any, 'solana');
    assertEquals(f.pausable.value, true);
    const rec = fakeRecord(Object.fromEntries(Object.entries(f).map(([k, v]) => [`chain.${k}`, v])));
    const s = scoreRecord(rec);
    assert((s.dimensions.security.score ?? 100) < 100, `security ${s.dimensions.security.score}`);
    assertEquals(s.dimensions.security.inputs_used.pausable.points, 0);
  } finally {
    restore();
  }
});

// ---- Finding 1: EVM bytecode inspection must be complete before "not present" counts
const EVM_TOKEN = '0x1111111111111111111111111111111111111111';
const EVM_IMPL = '0x2222222222222222222222222222222222222222';
const IMPL_SLOT = '0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc';
const ZERO_WORD = '0x' + '0'.repeat(64);
function stubEvm(opts: { proxy: boolean; implCodeOk: boolean; tokenCode: string; implCode?: string }) {
  stubFetch((_url, body) => {
    const rpc = (result: unknown) => ({ json: { jsonrpc: '2.0', id: 1, result } });
    if (!body?.method) return { status: 404, text: '{}' };
    if (body.method === 'eth_call') return body.params[0].data === '0x313ce567' ? rpc('0x' + (18).toString(16).padStart(64, '0')) : body.params[0].data === '0x18160ddd' ? rpc('0x' + (10n ** 24n).toString(16).padStart(64, '0')) : rpc('0x');
    if (body.method === 'eth_getStorageAt') return rpc(opts.proxy && body.params[1] === IMPL_SLOT ? '0x' + '0'.repeat(24) + EVM_IMPL.slice(2) : ZERO_WORD);
    if (body.method === 'eth_getCode') {
      if (body.params[0] === EVM_TOKEN) return rpc(opts.tokenCode);
      return opts.implCodeOk ? rpc(opts.implCode ?? '0x6080') : { json: { jsonrpc: '2.0', id: 1, error: { code: -32000, message: 'boom' } } };
    }
    return rpc('0x');
  });
}

Deno.test('evm: proxy whose implementation bytecode cannot be read is unknown, never "not mintable"', async () => {
  stubEvm({ proxy: true, implCodeOk: false, tokenCode: '0x60806040' });
  try {
    const f = await evmAdapter.collect(new ScanContext(), EVM_TOKEN, {} as any, '0x1');
    for (const k of ['mint_authority_active', 'pausable', 'blacklist'] as const) {
      assertEquals(f[k].value, null, k);
      assertEquals(f[k].status, 'unknown', k);
    }
  } finally {
    restore();
  }
});

Deno.test('evm: a selector found in the token bytecode proves the capability even when the implementation read failed', async () => {
  stubEvm({ proxy: true, implCodeOk: false, tokenCode: '0x608060406340c10f19' });
  try {
    const f = await evmAdapter.collect(new ScanContext(), EVM_TOKEN, {} as any, '0x1');
    assertEquals(f.mint_authority_active.value, true);
  } finally {
    restore();
  }
});

Deno.test('evm: complete inspection with no known selector reads as absent, but on one source only (medium confidence)', async () => {
  stubEvm({ proxy: false, implCodeOk: true, tokenCode: '0x60806040' });
  try {
    const f = await evmAdapter.collect(new ScanContext(), EVM_TOKEN, {} as any, '0x1');
    assertEquals(f.mint_authority_active.value, false);
    assertEquals(f.mint_authority_active.confidence, 'medium');
  } finally {
    restore();
  }
});

Deno.test('evm: proxy with a readable implementation finds selectors in the implementation', async () => {
  stubEvm({ proxy: true, implCodeOk: true, tokenCode: '0x60806040', implCode: '0x6080604063a0712d68' });
  try {
    const f = await evmAdapter.collect(new ScanContext(), EVM_TOKEN, {} as any, '0x1');
    assertEquals(f.mint_authority_active.value, true);
  } finally {
    restore();
  }
});

// ---- Finding 2: two independent sources are required for the score-driving fields
Deno.test('cross-checks: one source is ok but NOT corroborated; two agreeing sources are; a dispute is not', () => {
  const single = crossCheckNumber(ok(100, ref), unknown('timeout'), { label: 'x' });
  assertEquals([single.status, single.corroborated], ['ok', false]);
  assertEquals(crossCheckNumber(ok(100, ref), ok(100.5, refB), { label: 'x' }).corroborated, true);
  assertEquals(crossCheckNumber(ok(100, ref), ok(100, ref), { label: 'x' }).corroborated, false); // same source twice is one observation
  assertEquals(crossCheckBool(ok(false, ref), ok(false, ref), 'm').corroborated, false);
  assertEquals(crossCheckNumber(ok(100, ref), ok(150, refB), { label: 'x' }).corroborated, false);
  assertEquals(crossCheckBool(ok(false, ref), unknown('rate_limited'), 'm').corroborated, false);
  assertEquals(crossCheckBool(ok(false, ref), ok(false, refB), 'm').corroborated, true);
});

Deno.test('scoring: a single-source mint/freeze authority earns no points and blocks the security score', () => {
  const single = crossCheckBool(ok(false, ref), unknown('rate_limited'), 'mint');
  const s = scoreRecord(fakeRecord({ 'chain.mint_authority_active': single, 'chain.freeze_authority_active': ok(false, ref, { corroborated: true }) }));
  assertEquals(s.dimensions.security.score, null);
  assert(s.dimensions.security.inputs_excluded.mint_authority_active.startsWith('rate_limited'));   // the second source was busy: a gap to retry (2026-12-26)
  const settled = scoreRecord(fakeRecord({ 'chain.mint_authority_active': crossCheckBool(ok(false, ref), unknown('no_data'), 'mint'), 'chain.freeze_authority_active': ok(false, ref, { corroborated: true }) }));
  assert(settled.dimensions.security.inputs_excluded.mint_authority_active.startsWith('not_corroborated'));   // it answered: a fact
});


Deno.test('solana: authorities and supply are read from a different RPC operator when GeckoTerminal is down', async () => {
  const served: Record<string, string[]> = {};
  stubFetch((url, body) => {
    if (body?.method) (served[body.method] ??= []).push(url);
    if (body?.method === 'getAccountInfo') return { json: { jsonrpc: '2.0', id: 1, result: { context: { slot: 1 }, value: { owner: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', data: { parsed: { type: 'mint', info: { decimals: 6, supply: '1000000000', mintAuthority: null, freezeAuthority: null } } } } } } };
    if (body?.method === 'getTokenSupply') return { json: { jsonrpc: '2.0', id: 1, result: { context: { slot: 1 }, value: { amount: '1000000000', decimals: 6 } } } };
    if (body?.method) return { json: { jsonrpc: '2.0', id: 1, result: { context: { slot: 1 }, value: null } } };
    return { status: 503, text: 'down' }; // GeckoTerminal unavailable
  });
  try {
    const f = await solanaAdapter.collect(new ScanContext(), EXACT_L_MINT, {} as any, 'solana');
    assertEquals(f.mint_authority_active.corroborated, true);
    assertEquals(f.freeze_authority_active.corroborated, true);
    assertEquals(f.total_supply_onchain.corroborated, true);
    assert(served.getAccountInfo.length >= 2 && new Set(served.getAccountInfo).size >= 2, 'the two mint-account reads must hit different endpoints');
    assert(served.getTokenSupply[0] !== served.getAccountInfo[0], 'supply read must use a different endpoint than the first mint-account read');
  } finally {
    restore();
  }
});

// ---- Findings 3 and 4: holder denominators and unverified labels
const holderList = (n: number, pct: number): Holder[] => Array.from({ length: n }, (_, i) => ({ address: `h${i}`, amount: pct, pct, category: 'unknown' as const }));
const conc = (holders: Holder[]) => buildConcentration({ holders, holdersRef: [ref], secondTop10: unknown('no_data'), holderCount: unknown('no_data'), maxListed: 20 });

Deno.test('holders: a self-registered .sol label does not remove a whale from the external top-10', () => {
  const hs = holderList(20, 2); // 20 holders at 2%
  hs[0].pct = 30;
  applyLabel(hs[0], 'team_cold.sol', 'nansen'); // medium confidence (self-named)
  const c = conc(hs);
  assert(usable_(c.top10_excl_noncirculating_pct));
  assert((c.top10_excl_noncirculating_pct.value as number) >= 30 + 9 * 2 - 0.01, 'whale must still count');
});

Deno.test('holders: a curated Nansen exchange label is excluded, when ten external holders remain', () => {
  const hs = holderList(20, 2);
  hs[0].pct = 30;
  applyLabel(hs[0], 'Binance 14', 'nansen'); // named exchange from a curated label: high confidence
  const c = conc(hs);
  assert(usable_(c.top10_excl_noncirculating_pct));
  assertEquals(c.top10_excl_noncirculating_pct.value, 20); // 10 x 2%
});

Deno.test('holders: if fewer than ten holders remain after exclusions the external share is unknown, not 0%', () => {
  const hs = holderList(20, 5);
  for (const h of hs.slice(0, 12)) applyLabel(h, 'Binance 14', 'nansen');
  const c = conc(hs);
  assertEquals(c.top10_excl_noncirculating_pct.status, 'unknown');
  const all = holderList(20, 5);
  for (const h of all) applyLabel(h, 'Binance 14', 'nansen');
  assertEquals(conc(all).top10_excl_noncirculating_pct.value, null);
});

Deno.test('plausibility: a disputed on-chain total invalidates every holder share derived from it', () => {
  const twoSrc = { corroborated: true, confidence: 'high' as const };
  const rec = fakeRecord({
    'chain.total_supply_onchain': ok(2e9, ref), // twice the real supply
    'market.total_supply_market': ok(1e9, ref),
    'market.platform_count': ok(1, ref),
    'chain.top1_pct': ok(10, ref), 'chain.top5_pct': ok(20, ref), 'chain.top10_pct': ok(30, ref, twoSrc), 'chain.top20_pct': ok(40, ref),
    'chain.top10_excl_noncirculating_pct': ok(25, ref),
  });
  const flags = runPlausibility(rec);
  assertEquals(rec.chain.total_supply_onchain.status, 'disputed');
  for (const k of ['top1_pct', 'top5_pct', 'top10_pct', 'top20_pct', 'top10_excl_noncirculating_pct'] as const) assertEquals(rec.chain[k].status, 'unknown', k);
  assert(flags.some((f) => f.rule === 'holder_shares_need_valid_supply'));
  assertEquals(scoreRecord(rec).dimensions.tokenomics.score, null);
});

// ---- Findings 6 and 7: unlock schedules
const NOW = new Date('2026-09-24T00:00:00Z');
const NOW_S = NOW.getTime() / 1000;
const DAY = 86400;
const series = (pts: Array<[number, number]>) => ({ documentedData: { data: [{ label: 'a', data: pts.map(([t, u]) => ({ timestamp: NOW_S + t * DAY, unlocked: u })) }] } });

Deno.test('unlocks: a finished schedule reported complete (nothing unscheduled) is 0 / none_scheduled', () => {
  const data = { metadata: { events: [{ timestamp: NOW_S - 211 * DAY, noOfTokens: [1000], unlockType: 'cliff' }] }, supplyMetrics: { maxSupply: 1000, tbdAmount: 0 }, ...series([[-300, 0], [-211, 1000], [-210, 1000]]) };
  const u = computeUnlocks(data, 'x', ref, NOW);
  assertEquals(u.unlock_90d_amount.value, 0);
  assertEquals(u.next_unlock_date.value, 'none_scheduled');
  assertEquals(u.unscheduled_supply.value, 0);
});

Deno.test('unlocks: JUP case - no future events but ~50% of supply is unscheduled ("tbd") is UNKNOWN, not "none"', () => {
  const data = { metadata: { events: [{ timestamp: NOW_S - 211 * DAY, noOfTokens: [500], unlockType: 'cliff' }] }, supplyMetrics: { maxSupply: 7e9, tbdAmount: 3.54e9 }, ...series([[-300, 0], [-211, 500], [-210, 500]]) };
  const u = computeUnlocks(data, 'jup', ref, NOW);
  for (const k of ['next_unlock_date', 'next_unlock_amount'] as const) assertEquals(u[k].status, 'unknown', k);
  // the windows are a minimum now (3.0): never an exact zero
  for (const k of ['unlock_30d_amount', 'unlock_90d_amount'] as const) assertEquals([u[k].value, u[k].bound], [0, 'lower'], k);
  assertEquals(u.unscheduled_supply.value, 3.54e9);
});

Deno.test('unlocks: a dataset that does not report unscheduled supply, or lacks events/series, is never "none"', () => {
  const noTbd = computeUnlocks({ metadata: { events: [] }, ...series([[-10, 0], [-9, 0]]) }, 'x', ref, NOW);
  assertEquals(noTbd.next_unlock_date.status, 'unknown');
  const noEvents = computeUnlocks({ metadata: {}, supplyMetrics: { maxSupply: 1, tbdAmount: 0 }, ...series([[-10, 0]]) }, 'x', ref, NOW);
  assertEquals(noEvents.next_unlock_date.status, 'unknown');
  const emptySeries = computeUnlocks({ metadata: { events: [] }, supplyMetrics: { maxSupply: 1, tbdAmount: 0 }, documentedData: { data: [] } }, 'x', ref, NOW);
  assertEquals(emptySeries.unlock_90d_amount.status, 'unknown');
});

Deno.test('unlocks: future dated event is a fact; windows only when the schedule is complete', () => {
  const complete = computeUnlocks({ metadata: { events: [{ timestamp: NOW_S + 10 * DAY, noOfTokens: [100], unlockType: 'cliff' }] }, supplyMetrics: { maxSupply: 100, tbdAmount: 0 }, ...series([[-1, 0], [10, 100], [200, 100]]) }, 'x', ref, NOW);
  assertEquals(complete.next_unlock_amount.value, 100);
  assertEquals(complete.unlock_30d_amount.value, 100);
  const partial = computeUnlocks({ metadata: { events: [{ timestamp: NOW_S + 10 * DAY, noOfTokens: [100], unlockType: 'cliff' }] }, supplyMetrics: { maxSupply: 1000, tbdAmount: 300 }, ...series([[-1, 0], [10, 100], [200, 100]]) }, 'x', ref, NOW);
  assertEquals(partial.next_unlock_amount.value, 100);
  assertEquals([partial.unlock_30d_amount.value, partial.unlock_30d_amount.bound], [100, 'lower']); // the dated event counts, as a minimum
});

Deno.test('unlocks: a series that stops while still emitting is unknown even when tbd is 0 (AERO case)', () => {
  const drip = Array.from({ length: 40 }, (_, i) => [-(39 - i), i * 1000] as [number, number]);
  const u = computeUnlocks({ metadata: { events: [] }, supplyMetrics: { maxSupply: 1e6, tbdAmount: 0 }, ...series(drip) }, 'aero', ref, NOW);
  assertEquals(u.unlock_90d_amount.bound, 'lower');
  assertEquals(u.next_unlock_date.status, 'unknown');
});

Deno.test('unlocks: linear vesting still running has no "none_scheduled" date but its windows are measured', () => {
  const u = computeUnlocks({ metadata: { events: [] }, supplyMetrics: { maxSupply: 365, tbdAmount: 0 }, ...series(Array.from({ length: 411 }, (_, i) => [i - 10, Math.max(0, Math.min(365, i - 10))] as [number, number])) }, 'x', ref, NOW);
  assertEquals(u.next_unlock_date.status, 'unknown');
  assert((u.unlock_90d_amount.value as number) > 0);
});

Deno.test('unlocks: "no unlocks" inferred from full circulation is an UPPER BOUND, never zero, never a scheduled amount', () => {
  const nf = unknown<any>('not_found');
  const unl = { emissions_source: nf, next_unlock_date: nf, next_unlock_amount: nf, unlock_30d_amount: nf, unlock_90d_amount: nf, unlock_365d_amount: nf, last_scheduled_event: nf, unscheduled_supply: nf };
  const two = { corroborated: true, confidence: 'high' as const };
  const base = { 'market.circulating_supply': ok(996, ref, two), 'market.total_supply_market': ok(1000, ref), 'chain.mint_authority_active': ok(false, ref, two) };
  const rec = fakeRecord(base);
  rec.unlocks = unl;
  const inferred = inferNoUnlocks(rec);
  assertEquals(inferred.unlock_90d_amount.value, 4); // 0.4% locked stays visible
  assertEquals(inferred.unlock_90d_amount.bound, 'upper');
  assertEquals(inferred.next_unlock_date.status, 'unknown');
  const mintable = fakeRecord({ ...base, 'chain.mint_authority_active': ok(true, ref, two) });
  mintable.unlocks = unl;
  assertEquals(inferNoUnlocks(mintable).unlock_90d_amount.status, 'unknown');
  const oneSource = fakeRecord({ ...base, 'market.circulating_supply': ok(996, ref, { confidence: 'medium', corroborated: false }) });
  oneSource.unlocks = unl;
  assertEquals(inferNoUnlocks(oneSource).unlock_90d_amount.status, 'unknown');
  const singleMint = fakeRecord({ ...base, 'chain.mint_authority_active': ok(false, ref, { corroborated: false }) });
  singleMint.unlocks = unl;
  assertEquals(inferNoUnlocks(singleMint).unlock_90d_amount.status, 'unknown');
  const locked = fakeRecord({ ...base, 'market.circulating_supply': ok(800, ref, two) });
  locked.unlocks = unl;
  assertEquals(inferNoUnlocks(locked).unlock_90d_amount.status, 'unknown');
});

Deno.test('cache: the RAW dataset is cached 24h from its ORIGINAL fetch and time-dependent values are recomputed each scan', async () => {
  resetUnlockCache();
  let fetches = 0;
  const dataset = { gecko_id: 'tok', metadata: { events: [{ timestamp: NOW_S + 10 * DAY, noOfTokens: [100], unlockType: 'cliff' }], token: 'coingecko:tok' }, supplyMetrics: { maxSupply: 100, tbdAmount: 0 }, ...series([[-1, 0], [10, 100], [200, 100]]) };
  stubFetch(() => {
    fetches++;
    return { json: dataset };
  });
  try {
    const first = await fetchUnlocks(new ScanContext(), 'tok', 'Tok', '0x1', '0xabc', NOW);
    assertEquals(first.next_unlock_date.value, new Date((NOW_S + 10 * DAY) * 1000).toISOString().slice(0, 10));
    assertEquals(fetches, 1);
    // 12h later: served from cache (no fetch), values recomputed for the new "now", original fetched_at kept
    const later = new Date(NOW.getTime() + 12 * 3600_000);
    const second = await fetchUnlocks(new ScanContext(), 'tok', 'Tok', '0x1', '0xabc', later);
    assertEquals(fetches, 1);
    assertEquals(second.emissions_source.sources[0].fetched_at, first.emissions_source.sources[0].fetched_at);
    // after the cliff has passed the "next" date must not linger: 20 days later, but still inside...
    // ...the 24h TTL is measured from the ORIGINAL fetch, so a scan 25h later refetches instead of renewing forever
    const stale = new Date(NOW.getTime() + 25 * 3600_000);
    await fetchUnlocks(new ScanContext(), 'tok', 'Tok', '0x1', '0xabc', stale);
    assertEquals(fetches, 2);
    // recomputation: a scan after the cliff (cache entry from the refetch at +25h, so within TTL) shows no future event
    const afterCliff = new Date(NOW.getTime() + 25 * 3600_000 + 11 * DAY * 1000);
    const third = await fetchUnlocks(new ScanContext(), 'tok', 'Tok', '0x1', '0xabc', afterCliff);
    assertEquals(fetches, 3); // >24h since the +25h fetch, so refetched; values are for the new date
    assertEquals(third.next_unlock_date.value, 'none_scheduled');
  } finally {
    restore();
    resetUnlockCache();
  }
});

Deno.test('vesting text: each date/amount renders only when usable; unknown never prints as "null" or "0"', () => {
  const two = { corroborated: true, confidence: 'high' as const };
  void two;
  const rec = fakeRecord();
  rec.unlocks = { ...rec.unlocks, emissions_source: ok('jupiter', ref), next_unlock_date: unknown('no_data'), next_unlock_amount: unknown('no_data'), unscheduled_supply: ok(3.54e9, ref) };
  const t = vestingText(rec)!;
  assert(!/null|: 0 tokens|Next unlock/.test(t), t);
  assert(t.includes('3,540,000,000'));
  rec.unlocks = { ...rec.unlocks, next_unlock_date: ok('2026-10-01', ref), next_unlock_amount: unknown('no_data') };
  assert(!/null|: 0 tokens/.test(vestingText(rec)!));
  rec.unlocks = { ...rec.unlocks, emissions_source: unknown('not_found') };
  assertEquals(vestingText(rec), null);
});

// ---- Finding 9: legacy storage must not resurrect rejected supply or mix scopes
Deno.test('persist: multichain token stores the GLOBAL total next to global circulating (USDC would otherwise read ~150%)', () => {
  const rec = fakeRecord({
    'market.platform_count': ok(5, ref),
    'market.circulating_supply': ok(75.2e9, ref, { corroborated: true }),
    'market.total_supply_market': ok(75.2e9, ref),
    'chain.total_supply_onchain': ok(50.2e9, ref, { scope: 'chain' }),
  });
  rec.chain_id = '0x1';
  const t = buildRows(rec, scoreRecord(rec), null).token_tokenomics_cache as any;
  assertEquals(t.total_supply, 75.2e9);
  assertEquals(t.circulating_supply / t.total_supply, 1);
});

Deno.test('persist: single-chain token keeps the on-chain total; a rejected circulating value is written as null everywhere, including the legacy fallback column', () => {
  const rec = fakeRecord({
    'market.platform_count': ok(1, ref),
    'market.circulating_supply': { ...ok(5, ref), status: 'disputed' as const, reason: 'sources_disagree' as const },
    'chain.total_supply_onchain': ok(1e9, ref),
  });
  const t = buildRows(rec, scoreRecord(rec), null).token_tokenomics_cache as any;
  assertEquals(t.total_supply, 1e9);
  assertEquals(t.circulating_supply, null);
  assert('actual_circulating_supply' in t && t.actual_circulating_supply === null, 'stale fallback column must be explicitly nulled');
});

Deno.test('persist: multichain token with no usable global total stores null, never the chain-local total', () => {
  const rec = fakeRecord({ 'market.platform_count': ok(4, ref), 'chain.total_supply_onchain': ok(50.2e9, ref) });
  assertEquals((buildRows(rec, scoreRecord(rec), null).token_tokenomics_cache as any).total_supply, null);
});

// ---- Finding 8: community and development go through the reliability layer
function stubGithub(over: { commits?: number; issues?: number; contributors?: number; pushedAt?: string } = {}) {
  Deno.env.set('GITHUB_API_KEY', 'test-key-not-real');
  stubFetch((url) => {
    const fail = { status: 503, text: 'unavailable' };
    if (/\/commits\?/.test(url)) return over.commits === 0 ? fail : { json: Array.from({ length: over.commits ?? 12 }, () => ({ sha: 'x' })) };
    if (/\/issues\?/.test(url)) return over.issues === 0 ? fail : { json: [{ state: 'closed' }, { state: 'closed' }, { state: 'open' }, { state: 'open', pull_request: {} }] };
    if (/\/contributors\?/.test(url)) return over.contributors === 0 ? fail : { json: Array.from({ length: over.contributors ?? 8 }, () => ({ login: 'a' })) };
    return { json: { stargazers_count: 500, forks_count: 40, pushed_at: over.pushedAt ?? '2026-09-20T00:00:00Z', archived: false, fork: false, language: 'Rust', created_at: '2022-01-01T00:00:00Z' } };
  });
}

Deno.test('github: sub-request failures are unknown with a reason, never zero counts', async () => {
  stubGithub({ commits: 0, issues: 0, contributors: 0 });
  try {
    const gh = await collectGithub(new ScanContext(), 'https://github.com/acme/tok', NOW);
    for (const k of ['commits_30d', 'issue_close_ratio', 'open_issues', 'contributors_count'] as const) {
      assertEquals(gh[k].value, null, k);
      assertEquals(gh[k].status, 'unknown', k);
    }
    assertEquals(gh.stars.value, 500); // metadata call succeeded
  } finally {
    restore();
    Deno.env.delete('GITHUB_API_KEY');
  }
});

Deno.test('github: healthy repo scores from real values; a future pushed_at earns nothing', async () => {
  stubGithub();
  try {
    const gh = await collectGithub(new ScanContext(), 'https://github.com/acme/tok', NOW);
    assertEquals(gh.commits_30d.value, 12);
    assertEquals(gh.issue_close_ratio.value, 2 / 3); // the pull request is not an issue
  } finally {
    restore();
  }
  stubGithub({ pushedAt: '2030-01-01T00:00:00Z' });
  try {
    const gh = await collectGithub(new ScanContext(), 'https://github.com/acme/tok', NOW);
    assertEquals(gh.last_push_age_days.status, 'unknown');
  } finally {
    restore();
    Deno.env.delete('GITHUB_API_KEY');
  }
});

Deno.test('github: an empty repository reads as zero commits and contributors, not a provider failure', async () => {
  Deno.env.set('GITHUB_API_KEY', 'test-key-not-real');
  stubFetch((url) => {
    if (/\/commits\?/.test(url)) return { status: 409, json: { message: 'Git Repository is empty.', status: '409' } };
    if (/\/contributors\?/.test(url)) return { status: 204 };
    if (/\/issues\?/.test(url)) return { json: [] };
    return { json: { stargazers_count: 3, forks_count: 0, pushed_at: '2026-10-20T00:00:00Z', archived: false, fork: false, created_at: '2025-01-01T00:00:00Z' } };
  });
  try {
    const gh = await collectGithub(new ScanContext(), 'https://github.com/acme/empty', NOW);
    assertEquals(gh.commits_30d.value, 0);
    assertEquals(gh.commits_30d.status, 'ok');
    assertEquals(gh.commits_30d.detail, EMPTY_REPO);
    assertEquals(gh.contributors_count.value, 0);
  } finally {
    restore();
    Deno.env.delete('GITHUB_API_KEY');
  }
  // a 409 for any other reason is still a failure
  Deno.env.set('GITHUB_API_KEY', 'test-key-not-real');
  stubFetch((url) => (/\/commits\?/.test(url) ? { status: 409, json: { message: 'Conflict' } } : /\/contributors\?|\/issues\?/.test(url) ? { json: [] } : { json: { stargazers_count: 3, pushed_at: '2026-10-20T00:00:00Z' } }));
  try {
    assertEquals((await collectGithub(new ScanContext(), 'https://github.com/acme/x', NOW)).commits_30d.reason, 'provider_failed');
  } finally {
    restore();
    Deno.env.delete('GITHUB_API_KEY');
  }
});

Deno.test('links: CoinMarketCap 400 for an unlisted contract counts as read; a 500 stays unread', async () => {
  Deno.env.set('COINMARKETCAP_API_KEY', 'test-key-not-real');
  const run = async (cmc: { status: number; json: unknown }) => {
    stubFetch((url) => (url.includes('coinmarketcap') ? cmc : url.includes('llama.fi') ? { json: [] } : { status: 404, text: 'nope' }));
    try { return await gatherLinks(new ScanContext(), { address: '0xabc', coingeckoId: null, base: {} }); } finally { restore(); }
  };
  try {
    const unlisted = await run({ status: 400, json: { status: { error_code: 400, error_message: "Invalid value for 'slug': 'null'" } } });
    assert(unlisted.read.includes('coinmarketcap'));
    assert(!unlisted.unread.some((u) => u.source === 'coinmarketcap'));
    const down = await run({ status: 500, json: {} });
    assert(down.unread.some((u) => u.source === 'coinmarketcap'));
  } finally {
    Deno.env.delete('COINMARKETCAP_API_KEY');
  }
});

Deno.test('github: no link and no key are unknown with a reason', async () => {
  assertEquals((await collectGithub(new ScanContext(), undefined, NOW)).commits_30d.reason, 'not_found');
  Deno.env.delete('GITHUB_API_KEY');
  assertEquals((await collectGithub(new ScanContext(), 'https://github.com/a/b', NOW)).commits_30d.reason, 'provider_failed');
});


// 2026-10-27: CoinGecko's links are often dead (PENDLE/IQ/FRAX expired invites; WLD a person, BGB a bot). A dead link is 'link_dead',
// never a provider failure; a live community anywhere wins; only a source that did not answer is a provider failure.
Deno.test('links: extraction skips bots and non-repo paths; Discord and Telegram checks tell dead from failed', async () => {
  const c = extractLinks('<a href="https://discord.gg/abc123">d</a> t.me/pendlefinance t.me/Bitget_NewMarket_Bot github.com/orgs/x github.com/pendle-finance/core t.me/s/x', 'website');
  assertEquals(c.map((x) => `${x.kind}:${x.url}`), ['github:https://github.com/pendle-finance/core', 'discord:https://discord.gg/abc123', 'telegram:https://t.me/pendlefinance']);
  stubFetch((url) => {
    if (url.includes('/invites/dead')) return { status: 404, json: { message: 'Unknown Invite' } };
    if (url.includes('/invites/live')) return { json: { approximate_member_count: 32795, guild: { name: 'Pendle' } } };
    if (url.includes('/invites/busy')) return { status: 503, text: 'busy' };
    if (url.endsWith('/group')) return { text: '<div class="tgme_page_extra">7 015 subscribers</div>' };
    if (url.endsWith('/person')) return { text: '<a class="tgme_action_button_new shine">Send Message</a><div class="tgme_page_extra"></div>' };
    return { status: 500, text: 'x' };
  });
  try {
    const ctx = new ScanContext();
    assertEquals((await checkDiscord(ctx, 'https://discord.gg/dead')).status, 'dead');
    const live = await checkDiscord(ctx, 'https://discord.com/invite/live');
    assertEquals(live.status === 'ok' ? live.members : null, 32795);
    assertEquals((await checkDiscord(ctx, 'https://discord.gg/busy')).status, 'failed');
    const g = await checkTelegram(ctx, 'https://t.me/group');
    assertEquals(g.status === 'ok' ? g.members : null, 7015);
    assertEquals((await checkTelegram(ctx, 'https://t.me/person')).status, 'dead');
    // the best community: a live one wins over a dead one; all dead = link_dead; none listed = not_found naming what was checked
    const search = (urls: string[]) => ({ candidates: urls.map((url, i) => ({ kind: 'discord' as const, url, source: i ? 'website_redirect' : 'coingecko' })), read: ['coingecko', 'coinmarketcap', 'defillama', 'website'], unread: [] });
    const best = await bestCommunity(ctx, search(['https://discord.gg/dead', 'https://discord.gg/live']), 'discord');
    assertEquals([best.field.value, best.url], [32795, 'https://discord.gg/live']);
    assertEquals((await bestCommunity(ctx, search(['https://discord.gg/dead']), 'discord')).field.reason, 'link_dead');
    const none = await bestCommunity(ctx, search([]), 'discord');
    assertEquals(none.field.reason, 'not_found');
    assert(none.field.detail!.includes('coingecko, coinmarketcap, defillama, website'));
    assertEquals((await bestCommunity(ctx, search(['https://discord.gg/busy']), 'discord')).field.reason, 'provider_failed');
    // nothing found while a source could not be read this run: retried, not concluded
    const unreadSearch = { candidates: [], read: ['coingecko'], unread: [{ source: 'coinmarketcap', reason: 'timeout' }] };
    assertEquals((await bestCommunity(ctx, unreadSearch, 'discord')).field.reason, 'timeout');
  } finally {
    restore();
  }
});

Deno.test('rpc: a JSON-RPC error under HTTP 200 is counted as a provider failure and opens the breaker', async () => {
  stubFetch(() => ({ json: { jsonrpc: '2.0', id: 1, error: { code: -32602, message: 'Request blocked' } } }));
  try {
    const ctx = new ScanContext();
    const eps = [{ name: 'a', url: 'https://rpc-a.test' }];
    for (let i = 0; i < 3; i++) await ctx.rpc('fam', eps, 'getX', []);
    assertEquals(ctx.failures()['fam:a'], 'provider_failed');
    const r = await ctx.rpc('fam', eps, 'getX', []);
    assertEquals(r.ok ? null : r.reason, 'circuit_open');
  } finally {
    restore();
  }
});


Deno.test('labels: substring matches do not classify investors as locks (BlockTower / Blockchain Capital); only named exchanges and burns are high confidence', () => {
  assertEquals(classifyLabel('BlockTower Capital', 'nansen').category, 'unknown');
  assertEquals(classifyLabel('Blockchain Capital', 'nansen').category, 'unknown');
  assertEquals(classifyLabel('Token Locker', 'nansen').category, 'lock_or_vesting');
  assertEquals(classifyLabel('Token Locker', 'nansen').confidence, 'medium'); // a name does not verify a lock
  assertEquals(classifyLabel('Binance 14', 'nansen').confidence, 'high');
  const h: Holder = { address: 'x', amount: 1, pct: 50, category: 'unknown' };
  applyLabel(h, 'Foundation Treasury', 'nansen');
  assertEquals(h.category_confidence, 'medium');
});

// ---- Finding 11: missing liquidity fields are not measured zeros
Deno.test('liquidity: pools without reserve data are not $0 liquidity; DexScreener is tried, and if it has none the result is unknown', async () => {
  stubFetch((url) => {
    if (url.includes('geckoterminal')) return { json: { data: [{ attributes: { name: 'A / B', address: 'p1' } }] } }; // no reserve_in_usd
    if (url.includes('dexscreener')) return { json: [{ dexId: 'x', pairAddress: 'p2', baseToken: { symbol: 'A' }, quoteToken: { symbol: 'B' }, liquidity: { usd: 250000 }, volume: { h24: 1000 } }] };
    return { status: 404, text: '{}' };
  });
  try {
    const noDec = unknown<number>('missing_input');
    const l = await collectLiquidity(new ScanContext(), '0x1', '0xabc', {} as any, noDec, noDec);
    assertEquals(l.dex_liquidity_usd.value, 250000);
    assert(String(l.dex_liquidity_usd.sources[0].source).includes('dexscreener'));
  } finally {
    restore();
  }
  stubFetch((url) => (url.includes('geckoterminal') ? { json: { data: [{ attributes: { name: 'A / B' } }] } } : { json: [{ dexId: 'x', pairAddress: 'p2' }] }));
  try {
    const noDec = unknown<number>('missing_input');
    const l = await collectLiquidity(new ScanContext(), '0x1', '0xabc', {} as any, noDec, noDec);
    assertEquals(l.dex_liquidity_usd.status, 'unknown');
    assertEquals(l.dex_liquidity_usd.value, null);
  } finally {
    restore();
  }
  stubFetch((url) => (url.includes('geckoterminal') ? { json: { data: [] } } : { status: 404, text: '{}' })); // a real, empty answer
  try {
    const noDec = unknown<number>('missing_input');
    const l = await collectLiquidity(new ScanContext(), '0x1', '0xabc', {} as any, noDec, noDec);
    assertEquals(l.dex_liquidity_usd.value, 0); // measured: no pools
  } finally {
    restore();
  }
});

// ---- Codex round 2: finding 6 (identity verification) and finding 5 (malformed extension states)
Deno.test('address: a mint with no account at that exact case stops the scan (typo / bad stored hint), nothing is written', async () => {
  stubFetch((_url, body) => (body?.method ? { json: { jsonrpc: '2.0', id: 1, result: { context: { slot: 1 }, value: null } } } : { status: 404, text: '{}' }));
  try {
    let err: unknown = null;
    try {
      await collectToken(EXACT_L_MINT, 'solana');
    } catch (e) {
      err = e;
    }
    assert(err instanceof AddressResolutionError, 'a mixed-case address with no mint account must not produce a record');
  } finally {
    restore();
  }
});

Deno.test('address: a wrong stored hint is dropped and the exact case is recovered from CoinGecko instead', async () => {
  const wrong = EXACT_L_MINT.replace('LmWq', 'Lmwq'); // typo'd hint: same lowercase, different case
  const seen: string[] = [];
  stubFetch((url, body) => {
    if (url.includes('api.coingecko.com')) return { json: { id: 'l-token', name: 'L Token', symbol: 'ltk', detail_platforms: { solana: { contract_address: EXACT_L_MINT } }, platforms: { solana: EXACT_L_MINT }, market_data: {} } };
    if (body?.method === 'getAccountInfo') {
      seen.push(String(body.params[0]));
      return { json: { jsonrpc: '2.0', id: 1, result: { context: { slot: 1 }, value: body.params[0] === EXACT_L_MINT ? { owner: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', data: { parsed: { type: 'mint', info: { decimals: 6, supply: '1000', mintAuthority: null, freezeAuthority: null } } } } : null } } };
    }
    if (body?.method) return { json: { jsonrpc: '2.0', id: 1, result: { context: { slot: 1 }, value: null } } };
    return { status: 404, text: '{}' };
  });
  try {
    const rec = await collectToken(EXACT_L_MINT.toLowerCase(), 'solana', { canonicalHint: wrong });
    assertEquals(rec.address_canonical.value, EXACT_L_MINT);
    assert(seen.includes(wrong), 'the hint was tried first');
  } finally {
    restore();
  }
});

Deno.test('solana: recognised Token-2022 extensions with missing/malformed state are unknown, never "no delegate / no hook / no fee / not pausable"', async () => {
  stubSolanaMint({ decimals: 6, supply: '1000000000', mintAuthority: null, freezeAuthority: null, extensions: [{ extension: 'permanentDelegate', state: {} }, { extension: 'transferHook', state: {} }, { extension: 'transferFeeConfig' }, { extension: 'pausableConfig' }] }, TOKEN_2022_PROGRAM);
  try {
    const f = await solanaAdapter.collect(new ScanContext(), EXACT_L_MINT, {} as any, 'solana');
    for (const k of ['permanent_delegate', 'transfer_hook', 'transfer_tax_pct', 'pausable'] as const) assertEquals(f[k].status, 'unknown', k);
    const rec = fakeRecord(Object.fromEntries(Object.entries(f).map(([k, v]) => [`chain.${k}`, v])));
    assertEquals(scoreRecord(rec).dimensions.security.inputs_used.permanent_delegate, undefined);
  } finally {
    restore();
  }
  stubSolanaMint({ decimals: 6, supply: '1000000000', mintAuthority: null, freezeAuthority: null, extensions: [{ extension: 'permanentDelegate', state: { delegate: null } }, { extension: 'transferHook', state: { programId: null, authority: null } }, { extension: 'pausableConfig', state: { authority: null, paused: false } }] }, TOKEN_2022_PROGRAM);
  try {
    const f = await solanaAdapter.collect(new ScanContext(), EXACT_L_MINT, {} as any, 'solana');
    assertEquals(f.permanent_delegate.value, false);
    assertEquals(f.transfer_hook.value, false);
  } finally {
    restore();
  }
});

// ---- Codex round 2: finding 1 (slot reads) and finding 2 (shared decimals)
Deno.test('evm: failed proxy-slot reads make inspection incomplete, so "no selector" is unknown, not false', async () => {
  stubFetch((_url, body) => {
    const rpc = (result: unknown) => ({ json: { jsonrpc: '2.0', id: 1, result } });
    if (body?.method === 'eth_getStorageAt') return { json: { jsonrpc: '2.0', id: 1, error: { code: -32000, message: 'boom' } } };
    if (body?.method === 'eth_getCode') return rpc('0x60806040');
    if (body?.method === 'eth_call') return rpc('0x' + (18).toString(16).padStart(64, '0'));
    return { status: 404, text: '{}' };
  });
  try {
    const f = await evmAdapter.collect(new ScanContext(), EVM_TOKEN, {} as any, '0x1');
    for (const k of ['mint_authority_active', 'pausable', 'blacklist'] as const) assertEquals(f[k].status, 'unknown', k);
  } finally {
    restore();
  }
});

Deno.test('evm: decimals disagreeing between two RPC operators leave decimals and supply unknown', async () => {
  let n = 0;
  stubFetch((_url, body) => {
    const rpc = (result: unknown) => ({ json: { jsonrpc: '2.0', id: 1, result } });
    if (body?.method === 'eth_call' && body.params[0].data === '0x313ce567') return rpc('0x' + (n++ % 2 === 0 ? 18 : 6).toString(16).padStart(64, '0'));
    if (body?.method === 'eth_call' && body.params[0].data === '0x18160ddd') return rpc('0x' + (10n ** 24n).toString(16).padStart(64, '0'));
    if (body?.method === 'eth_getStorageAt') return rpc(ZERO_WORD);
    if (body?.method === 'eth_getCode') return rpc('0x60806040');
    return rpc('0x');
  });
  try {
    const f = await evmAdapter.collect(new ScanContext(), EVM_TOKEN, {} as any, '0x1');
    assertEquals(f.decimals.status, 'disputed');
    assertEquals(f.total_supply_onchain.value, null);
  } finally {
    restore();
  }
});

Deno.test('evm: two agreeing operators corroborate decimals and supply', async () => {
  stubEvm({ proxy: false, implCodeOk: true, tokenCode: '0x60806040' });
  try {
    const f = await evmAdapter.collect(new ScanContext(), EVM_TOKEN, {} as any, '0x1');
    assertEquals(f.decimals.corroborated, true);
    assertEquals(f.total_supply_onchain.corroborated, true);
  } finally {
    restore();
  }
});

// ---- Codex round 2: finding 4 (completeness cannot fabricate zero exposure)
Deno.test('unlocks: more than 1% unscheduled means "not complete" (0.4% is accepted: WLD was rejected over 0.001%), a truncated series is not complete, an empty component is not a schedule', () => {
  const ev = { metadata: { events: [{ timestamp: NOW_S - 30 * DAY, noOfTokens: [996], unlockType: 'cliff' }] } };
  const tiny = computeUnlocks({ ...ev, supplyMetrics: { maxSupply: 1000, tbdAmount: 4 }, ...series([[-60, 0], [-30, 996], [-29, 996]]) }, 'x', ref, NOW);
  assertEquals([tiny.next_unlock_date.value, tiny.unlock_90d_amount.value, tiny.unlock_90d_amount.bound, tiny.unscheduled_supply.value], ['none_scheduled', 0, undefined, 4] as any);
  const five = computeUnlocks({ ...ev, supplyMetrics: { maxSupply: 1000, tbdAmount: 50 }, ...series([[-60, 0], [-30, 950], [-29, 950]]) }, 'x', ref, NOW);
  assertEquals([five.next_unlock_date.status, five.unlock_90d_amount.bound], ['unknown', 'lower']);
  const truncated = computeUnlocks({ ...ev, supplyMetrics: { maxSupply: 1000, tbdAmount: 0 }, ...series([[-60, 0], [-45, 100], [-30, 200]]) }, 'x', ref, NOW); // monthly unlocks stop early
  assertEquals(truncated.next_unlock_date.status, 'unknown');
  const emptyComponent = computeUnlocks({ ...ev, supplyMetrics: { maxSupply: 1000, tbdAmount: 0 }, documentedData: { data: [{ label: 'a', data: [] }] } }, 'x', ref, NOW);
  assertEquals(emptyComponent.next_unlock_date.status, 'unknown');
  const unordered = computeUnlocks({ ...ev, supplyMetrics: { maxSupply: 1000, tbdAmount: 0 }, ...series([[-30, 1000], [-60, 0]]) }, 'x', ref, NOW);
  assertEquals(unordered.next_unlock_date.status, 'unknown');
});

// ---- Codex round 2: finding 9 (partial pool data)
Deno.test('liquidity: a pool without reserves makes the total a LOWER BOUND; pool 11 with data is not lost; missing volume stays null', async () => {
  const pool = (i: number, reserve?: string, vol?: string) => ({ attributes: { name: `P${i}`, address: `a${i}`, ...(reserve ? { reserve_in_usd: reserve } : {}), ...(vol ? { volume_usd: { h24: vol } } : {}) } });
  stubFetch(() => ({ json: { data: [pool(1, '1000', '10'), pool(2)] } }));
  try {
    const noDec = unknown<number>('missing_input');
    const l = await collectLiquidity(new ScanContext(), '0x1', '0xabc', {} as any, noDec, noDec);
    assertEquals(l.dex_liquidity_usd.value, 1000);
    assertEquals(l.dex_liquidity_usd.bound, 'lower');
    assertEquals(l.top_pools.value!.length, 1);
  } finally {
    restore();
  }
  const rows = [...Array.from({ length: 10 }, (_, i) => pool(i)), pool(11, '5000', '7')];
  stubFetch(() => ({ json: { data: rows } }));
  try {
    const noDec = unknown<number>('missing_input');
    const l = await collectLiquidity(new ScanContext(), '0x1', '0xabc', {} as any, noDec, noDec);
    assertEquals(l.dex_liquidity_usd.value, 5000); // not $0 with 0 pools
    assertEquals(l.top_pools.value![0].volume_24h_usd, 7);
  } finally {
    restore();
  }
  stubFetch(() => ({ json: { data: [pool(1, '1000')] } }));
  try {
    const noDec = unknown<number>('missing_input');
    const l = await collectLiquidity(new ScanContext(), '0x1', '0xabc', {} as any, noDec, noDec);
    assertEquals(l.top_pools.value![0].volume_24h_usd, null);
    assertEquals(l.dex_volume_24h_usd.bound, 'lower');
  } finally {
    restore();
  }
});

// ---- Codex round 2: finding 12
Deno.test('plausibility: a future source timestamp quarantines the field (unknown, not corroborated), not just a flag', () => {
  const rec = fakeRecord({ 'market.circulating_supply': ok(100, { source: 't', fetched_at: '2030-01-01T00:00:00Z' }, { corroborated: true, confidence: 'high' }) });
  runPlausibility(rec);
  assertEquals(rec.market.circulating_supply.status, 'unknown');
  assertEquals(rec.market.circulating_supply.corroborated, false);
});

Deno.test('plausibility: a chain holding ~1% of a multichain supply is legitimate; a clean 10^k gap is still a decimals error', () => {
  const legit = fakeRecord({ 'chain.total_supply_onchain': ok(1e7, ref), 'market.total_supply_market': ok(1e9, ref), 'market.platform_count': ok(6, ref) });
  runPlausibility(legit);
  assertEquals(legit.chain.total_supply_onchain.status, 'ok');
  const decimals = fakeRecord({ 'chain.total_supply_onchain': ok(1e15, ref), 'market.total_supply_market': ok(1e9, ref), 'market.platform_count': ok(6, ref) });
  runPlausibility(decimals);
  assertEquals(decimals.chain.total_supply_onchain.status, 'disputed');
});

// ---- Codex round 2: findings 14 and 18 (budget across retries, redaction)
Deno.test('budget: a paid call that fails does not retry past the credit budget', async () => {
  let calls = 0;
  stubFetch(() => {
    calls++;
    return { status: 503, text: 'unavailable' };
  });
  try {
    const ctx = new ScanContext({ maxCalls: 100, maxPaidCredits: 6 });
    const r = await ctx.fetchJson('nansen', 'https://x.test', { credits: 5, retries: 2 });
    assertEquals(calls, 1);
    assert(ctx.credits <= 6, `spent ${ctx.credits}`);
    assertEquals(r.ok ? null : r.reason, 'provider_failed'); // the real failure, not budget_exhausted
  } finally {
    restore();
  }
});

Deno.test('redaction: keys echoed in provider text or URLs are stripped before they are stored', async () => {
  stubFetch(() => ({ status: 500, text: 'error calling https://rpc.test/?api-key=SECRETVALUE123&x=1 with Bearer abc.def-ghi and {"apikey":"ZZZ999"}' }));
  try {
    const r = await new ScanContext().fetchJson('p', 'https://x.test', { retries: 0 });
    const d = r.ok ? '' : r.detail ?? '';
    assert(!/SECRETVALUE123|abc\.def-ghi|ZZZ999/.test(d), d);
    assert(d.includes('[redacted]'));
  } finally {
    restore();
  }
});

// ---- Codex round 3
import { ABSENCE_CORROBORATES, hasDelegatecall } from './evm.ts';

Deno.test('evm: DELEGATECALL is found by decoding instructions, not by an "f4" substring inside PUSH data', () => {
  assertEquals(hasDelegatecall('0x60f45000'), false); // PUSH1 0xf4; POP; STOP
  assertEquals(hasDelegatecall('0x6080f4'), true); // PUSH1 0x80; DELEGATECALL
  assertEquals(hasDelegatecall('0x7f' + 'f4'.repeat(32) + '00'), false); // PUSH32 of f4 bytes
  assertEquals(hasDelegatecall('0x00fe' + 'f4f4'), false); // after INVALID = metadata
});

Deno.test('evm: "no known function found" + GoPlus "0" is NOT corroborated, earns no security points, and supports no supply inference', async () => {
  assertEquals(ABSENCE_CORROBORATES, false);
  const two = (v: boolean) => ok(v, ref, { corroborated: true, confidence: 'high' as const });
  stubEvm({ proxy: false, implCodeOk: true, tokenCode: '0x60806040' });
  const realGp = globalThis.fetch;
  const wrapped = ((input: any, init?: any) => (String(input).includes('gopluslabs') ? Promise.resolve(new Response(JSON.stringify({ code: 1, result: { [EVM_TOKEN]: { is_mintable: '0', transfer_pausable: '0', is_blacklisted: '0' } } }), { status: 200 })) : realGp(input, init))) as typeof fetch;
  globalThis.fetch = wrapped;
  try {
    const f = await evmAdapter.collect(new ScanContext(), EVM_TOKEN, {} as any, '0x1');
    for (const k of ['mint_authority_active', 'pausable', 'blacklist'] as const) {
      assertEquals(f[k].value, false, k);
      assertEquals(f[k].corroborated, false, k);
    }
    const rec = fakeRecord({ 'chain.mint_authority_active': f.mint_authority_active, 'chain.honeypot': two(false), 'chain.pausable': f.pausable, 'chain.blacklist': f.blacklist });
    rec.chain_id = '0x1';
    const sec = scoreRecord(rec).dimensions.security;
    assertEquals(sec.score, null); // mint is required and cannot be established
    assert(!('pausable' in sec.inputs_used) && !('blacklist' in sec.inputs_used));
  } finally {
    restore();
  }
});

Deno.test('evm: a positive finding still counts even from one source (a warning is not flattering)', () => {
  const rec = fakeRecord({ 'chain.mint_authority_active': ok(true, ref, { corroborated: true }), 'chain.honeypot': ok(false, ref, { corroborated: false }), 'chain.pausable': ok(true, ref, { corroborated: false }) });
  rec.chain_id = '0x1';
  const sec = scoreRecord(rec).dimensions.security;
  assert('pausable' in sec.inputs_used);
  assertEquals(sec.inputs_used.pausable.points, 3);
});

Deno.test('solana: empty-string addresses and null/non-integer fee bps in Token-2022 extensions are malformed, not "none"', async () => {
  stubSolanaMint({ decimals: 6, supply: '1000000000', mintAuthority: null, freezeAuthority: null, extensions: [{ extension: 'permanentDelegate', state: { delegate: '' } }, { extension: 'transferHook', state: { programId: '' } }, { extension: 'transferFeeConfig', state: { newerTransferFee: { transferFeeBasisPoints: null } } }] }, TOKEN_2022_PROGRAM);
  try {
    const f = await solanaAdapter.collect(new ScanContext(), EXACT_L_MINT, {} as any, 'solana');
    for (const k of ['permanent_delegate', 'transfer_hook', 'transfer_tax_pct'] as const) assertEquals(f[k].status, 'unknown', k);
  } finally {
    restore();
  }
});

Deno.test('address: an RPC failure or a non-mint account never confirms Solana identity', async () => {
  stubFetch((_u, body) => (body?.method ? { status: 503, text: 'down' } : { status: 404, text: '{}' }));
  try {
    let err: unknown = null;
    try {
      await collectToken(EXACT_L_MINT, 'solana');
    } catch (e) {
      err = e;
    }
    assert(err instanceof AddressResolutionError);
  } finally {
    restore();
  }
  stubFetch((_u, body) => (body?.method === 'getAccountInfo' ? { json: { jsonrpc: '2.0', id: 1, result: { context: { slot: 1 }, value: { owner: '11111111111111111111111111111111', data: ['', 'base64'] } } } } : { status: 404, text: '{}' }));
  try {
    let err: unknown = null;
    try {
      await collectToken(EXACT_L_MINT, 'solana');
    } catch (e) {
      err = e;
    }
    assert(err instanceof AddressResolutionError, 'a non-mint account must not be accepted');
  } finally {
    restore();
  }
});

Deno.test('unlocks: coverage must reach 99% (980 of 1000 is not complete); a bad series does not hide a valid dated event or the unscheduled supply', () => {
  const nearly = computeUnlocks({ metadata: { events: [{ timestamp: NOW_S - 30 * DAY, noOfTokens: [980], unlockType: 'cliff' }] }, supplyMetrics: { maxSupply: 1000, tbdAmount: 0 }, ...series([[-60, 0], [-30, 980], [-29, 980]]) }, 'x', ref, NOW);
  assertEquals(nearly.next_unlock_date.status, 'unknown');
  const decreasing = computeUnlocks({ metadata: { events: [] }, supplyMetrics: { maxSupply: 1000, tbdAmount: 0 }, ...series([[-60, 500], [-30, 100], [-29, 1000]]) }, 'x', ref, NOW);
  assertEquals(decreasing.unlock_90d_amount.status, 'unknown');
  const badSeries = computeUnlocks({ metadata: { events: [{ timestamp: NOW_S + 10 * DAY, noOfTokens: [100], unlockType: 'cliff' }] }, supplyMetrics: { maxSupply: 1000, tbdAmount: 300 }, documentedData: { data: [{ label: 'a', data: [] }] } }, 'x', ref, NOW);
  assertEquals(badSeries.next_unlock_amount.value, 100);
  assertEquals(badSeries.unscheduled_supply.value, 300);
  assertEquals([badSeries.unlock_30d_amount.value, badSeries.unlock_30d_amount.bound], [100, 'lower']);
});

Deno.test('labels: "Coinbase Ventures" and "Burn Capital" are not exchange/burn wallets', () => {
  assertEquals(classifyLabel('Coinbase Ventures', 'nansen').confidence, 'medium');
  assertEquals(classifyLabel('Burn Capital', 'nansen').confidence, 'medium');
  assertEquals(classifyLabel('Coinbase 12', 'nansen').confidence, 'high');
  assertEquals(classifyLabel('Binance Hot Wallet', 'nansen').confidence, 'high');
  assertEquals(classifyLabel('Burn Address', 'nansen').confidence, 'high');
});

Deno.test('budget: concurrent retries share one budget (no spending past it while another attempt is in backoff)', async () => {
  stubFetch(() => ({ status: 503, text: 'down' }));
  try {
    const ctx = new ScanContext({ maxCalls: 3, maxPaidCredits: 15 });
    await Promise.all([1, 2, 3, 4].map(() => ctx.fetchJson('paid', 'https://x.test', { credits: 5, retries: 2 })));
    assert(ctx.calls <= 3, `calls ${ctx.calls}`);
    assert(ctx.credits <= 15, `credits ${ctx.credits}`);
  } finally {
    restore();
  }
});

Deno.test('redaction: header-style and JSON key/token fields are stripped too', async () => {
  stubFetch(() => ({ status: 500, text: 'x-api-key: HDRSECRET99 and {"auth_token":"JSONSECRET77"}' }));
  try {
    const r = await new ScanContext().fetchJson('p', 'https://x.test', { retries: 0 });
    const d = r.ok ? '' : r.detail ?? '';
    assert(!/HDRSECRET99|JSONSECRET77/.test(d), d);
  } finally {
    restore();
  }
});

Deno.test('plausibility: future-dated supply invalidates dependents in the same pass; a 1% multichain share is not a decimals error', () => {
  const two = { corroborated: true, confidence: 'high' as const };
  const rec = fakeRecord({
    'chain.total_supply_onchain': ok(1e9, { source: 't', fetched_at: '2030-01-01T00:00:00Z' }, two),
    'chain.top10_pct': ok(30, ref, two),
    'market.platform_count': ok(5, ref),
  });
  runPlausibility(rec);
  assertEquals(rec.chain.total_supply_onchain.status, 'unknown');
  assertEquals(rec.chain.top10_pct.status, 'unknown');
  const legit = fakeRecord({ 'chain.total_supply_onchain': ok(1e6, ref), 'market.total_supply_market': ok(1e9, ref), 'market.platform_count': ok(6, ref) });
  runPlausibility(legit);
  assertEquals(legit.chain.total_supply_onchain.status, 'ok'); // exactly 10^-3 of the global supply
});

// ---- Sourcify: verified source as the affirmative second source for EVM capabilities
import { sourcifyCapabilities, matchingFunctions } from './sourcify.ts';
import { withSourcify } from './evm.ts';

const fn = (name: string, stateMutability = 'nonpayable') => ({ type: 'function', name, stateMutability });
const sfReply = (url: string, abi: unknown[], proxy?: { impls: string[] }) => ({ json: { chainId: '1', address: url.split('/contract/1/')[1].split('?')[0], runtimeMatch: 'match', creationMatch: 'match', abi, proxyResolution: { isProxy: !!proxy, proxyType: proxy ? 'EIP1967Proxy' : null, implementations: (proxy?.impls ?? []).map((address) => ({ address })) } } });

Deno.test('sourcify: function-name matching counts only state-changing functions', () => {
  assertEquals(matchingFunctions([fn('mint'), fn('paused', 'view'), fn('pause'), fn('blacklist'), fn('transfer')], /mint/i), ['mint']);
  assertEquals(matchingFunctions([fn('paused', 'view'), fn('isBlacklisted', 'view')], /pause|blacklist/i), []);
});

Deno.test('sourcify: verified plain token with no mint/pause/blacklist function = absent (affirmative)', async () => {
  stubFetch((url) => sfReply(url, [fn('transfer'), fn('approve'), fn('balanceOf', 'view')]));
  try {
    const c = await sourcifyCapabilities(new ScanContext(), '1', EVM_TOKEN, []);
    for (const k of ['mint', 'pause', 'blacklist'] as const) {
      assertEquals(c[k].value, false, k);
      assertEquals(c[k].status, 'ok', k);
    }
  } finally {
    restore();
  }
});

Deno.test('sourcify: a proxy is judged by its IMPLEMENTATION abi; an unverified implementation leaves it unknown', async () => {
  const proxyReply = (url: string) => sfReply(url, [fn('upgradeTo'), fn('admin')], { impls: [EVM_IMPL] });
  stubFetch((url) => (url.includes(`/${EVM_IMPL}`) ? { status: 404, text: '{}' } : proxyReply(url)));
  try {
    const c = await sourcifyCapabilities(new ScanContext(), '1', EVM_TOKEN, [EVM_IMPL]);
    assertEquals(c.mint.status, 'unknown');
  } finally {
    restore();
  }
  stubFetch((url) => (url.includes(`/${EVM_IMPL}`) ? sfReply(url, [fn('mint'), fn('pause'), fn('transfer')]) : proxyReply(url)));
  try {
    const c = await sourcifyCapabilities(new ScanContext(), '1', EVM_TOKEN, [EVM_IMPL]);
    assertEquals(c.mint.value, true);
    assertEquals(c.pause.value, true);
    assertEquals(c.blacklist.value, false);
  } finally {
    restore();
  }
});

Deno.test('sourcify: a delegation our chain reads found that Sourcify did not resolve, or a fallback(), leaves the answer unknown', async () => {
  stubFetch((url) => sfReply(url, [fn('transfer')])); // Sourcify says: not a proxy
  try {
    const c = await sourcifyCapabilities(new ScanContext(), '1', EVM_TOKEN, [EVM_IMPL]); // but the chain has an implementation slot
    assertEquals(c.mint.status, 'unknown');
  } finally {
    restore();
  }
  stubFetch((url) => sfReply(url, [fn('transfer'), { type: 'fallback', stateMutability: 'payable' }]));
  try {
    assertEquals((await sourcifyCapabilities(new ScanContext(), '1', EVM_TOKEN, [])).mint.status, 'unknown');
  } finally {
    restore();
  }
});

Deno.test('sourcify: unverified contract or provider failure = unknown, never absent', async () => {
  stubFetch(() => ({ status: 404, text: '{"customCode":"contract_not_found"}' }));
  try {
    assertEquals((await sourcifyCapabilities(new ScanContext(), '1', EVM_TOKEN, [])).mint.reason, 'not_found');
  } finally {
    restore();
  }
  stubFetch(() => ({ status: 503, text: 'down' }));
  try {
    assertEquals((await sourcifyCapabilities(new ScanContext(), '1', EVM_TOKEN, [])).mint.status, 'unknown');
  } finally {
    restore();
  }
});

Deno.test('withSourcify: verified absence + one agreeing reading is corroborated; GoPlus dissent loses; bytecode selector vs ABI is disputed', () => {
  const sfFalse = ok(false, { source: 'sourcify', fetched_at: NOW.toISOString() }, { confidence: 'high' });
  const sfTrue = ok(true, { source: 'sourcify', fetched_at: NOW.toISOString() }, { confidence: 'high' });
  const sel = (v: boolean) => ok(v, { source: 'evm_rpc_1:x', fetched_at: NOW.toISOString() });
  const gp = (v: boolean) => ok(v, { source: 'goplus', fetched_at: NOW.toISOString() });
  const gpBlank = unknown<boolean>('no_data');
  const a = withSourcify(sel(false), gp(false), sfFalse, 'mint');
  assertEquals([a.value, a.status, a.corroborated], [false, 'ok', true]);
  const dissent = withSourcify(sel(false), gp(true), sfFalse, 'pause'); // PEPE case
  assertEquals([dissent.value, dissent.status, dissent.corroborated], [false, 'ok', true]);
  const blankGp = withSourcify(sel(false), gpBlank, sfFalse, 'mint'); // AAVE/USDC-style proxy with blank GoPlus
  assertEquals(blankGp.corroborated, true);
  const onlySf = withSourcify(unknown<boolean>('no_data'), gpBlank, sfFalse, 'mint');
  assertEquals([onlySf.status, onlySf.corroborated], ['ok', false]);
  const conflict = withSourcify(sel(true), gp(false), sfFalse, 'mint');
  assertEquals(conflict.status, 'disputed');
  const present = withSourcify(sel(false), gp(false), sfTrue, 'mint'); // UNI case: GoPlus 0 was wrong
  assertEquals([present.value, present.status, present.corroborated], [true, 'ok', false]);
  const presentAgreed = withSourcify(sel(true), gp(false), sfTrue, 'mint');
  assertEquals([presentAgreed.value, presentAgreed.corroborated], [true, true]);
  const noSf = withSourcify(sel(false), gp(false), unknown<boolean>('not_found'), 'mint'); // no verified code: weak negative stays uncorroborated
  assertEquals([noSf.value, noSf.corroborated], [false, false]);
});

// ---- Codex round 4 fixes on the Sourcify path
Deno.test('sourcify: the PROXY\'s own functions are inspected too (a pause on the proxy itself)', async () => {
  stubFetch((url) => (url.includes(`/${EVM_IMPL}`) ? sfReply(url, [fn('transfer')]) : sfReply(url, [fn('pauseTransfers'), fn('upgradeTo')], { impls: [EVM_IMPL] })));
  try {
    const c = await sourcifyCapabilities(new ScanContext(), '1', EVM_TOKEN, [EVM_IMPL]);
    assertEquals(c.pause.value, true);
    assertEquals(c.mint.value, false);
  } finally {
    restore();
  }
});

Deno.test('sourcify: incomplete LOCAL inspection (unresolved delegation) means Sourcify cannot establish absence', async () => {
  stubFetch((url) => sfReply(url, [fn('transfer')]));
  try {
    const c = await sourcifyCapabilities(new ScanContext(), '1', EVM_TOKEN, [], ['proxy slot reads failed (eip1967_impl)']);
    assertEquals(c.mint.status, 'unknown');
  } finally {
    restore();
  }
});

Deno.test('sourcify: only a RUNTIME match for this exact chain/address counts (creation-only or another address is not verification)', async () => {
  stubFetch((url) => ({ json: { chainId: '1', address: EVM_TOKEN, runtimeMatch: null, creationMatch: 'match', abi: [fn('transfer')], proxyResolution: { isProxy: false, implementations: [] } } }));
  try {
    assertEquals((await sourcifyCapabilities(new ScanContext(), '1', EVM_TOKEN, [])).mint.status, 'unknown');
  } finally {
    restore();
  }
  stubFetch(() => ({ json: { chainId: '1', address: '0x9999999999999999999999999999999999999999', runtimeMatch: 'match', abi: [fn('transfer')], proxyResolution: { isProxy: false, implementations: [] } } }));
  try {
    assertEquals((await sourcifyCapabilities(new ScanContext(), '1', EVM_TOKEN, [])).mint.status, 'unknown');
  } finally {
    restore();
  }
});

Deno.test('sourcify: functions that switch a capability OFF are not the capability (disableMinting, unpause)', () => {
  assertEquals(matchingFunctions([fn('disableMinting'), fn('unpause'), fn('renounceOwnership')], /mint|pause/i), []);
  assertEquals(matchingFunctions([fn('mint'), fn('pause')], /mint|pause/i), ['mint', 'pause']);
});

import { b58decode, metadataPda, parseMetadata } from './metaplex.ts';

Deno.test('metaplex: metadata PDA matches the live account for JUP (read on-chain 2026-09-25)', async () => {
  assertEquals(await metadataPda('JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'), '5pddDLA4taryBwRYGdtKmS9qkwssXD8vHECeNbCZnwUy');
});

Deno.test('metaplex: is_mutable is read after variable-length strings and creators; wrong mint or key is rejected', () => {
  const mint = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN';
  const ua = '61aq585V8cR2sZBeawJFt2NPqmN7zDi1sws4KLs5xHXV';
  const str = (s: string, pad: number) => {
    const b = new Uint8Array(4 + pad);
    new DataView(b.buffer).setUint32(0, pad, true);
    b.set(new TextEncoder().encode(s), 4);
    return b;
  };
  const build = (mutable: number, creators: number, key = 4, m = mint) => {
    const parts = [new Uint8Array([key]), b58decode(ua), b58decode(m), str('Jupiter', 32), str('JUP', 10), str('https://x', 200), new Uint8Array(2)];
    if (creators) {
      const c = new Uint8Array(1 + 4 + creators * 34);
      c[0] = 1;
      new DataView(c.buffer).setUint32(1, creators, true);
      parts.push(c);
    } else parts.push(new Uint8Array([0]));
    parts.push(new Uint8Array([1, mutable]));
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let o = 0;
    for (const p of parts) (out.set(p, o), (o += p.length));
    return out;
  };
  assertEquals(parseMetadata(build(1, 0), mint), { updateAuthority: ua, isMutable: true, name: 'Jupiter' });
  assertEquals(parseMetadata(build(0, 2), mint)?.isMutable, false);
  assertEquals(parseMetadata(build(1, 0, 5), mint), null); // not Key::MetadataV1
  assertEquals(parseMetadata(build(1, 0, 4, ua), mint), null); // metadata of a different mint
  assertEquals(parseMetadata(build(7, 0), mint), null); // is_mutable must be a bool byte
});

Deno.test('unlocks: a schedule still emitting that ends inside 12 months gives a LOWER BOUND for the 12-month figure', () => {
  const now = new Date('2026-09-25T00:00:00Z');
  const t0 = now.getTime() / 1000;
  const day = 86400;
  // Emits 10 tokens/day from 60 days ago until 200 days from now; max supply fully covered, nothing "tbd".
  const pts = Array.from({ length: 261 }, (_, i) => ({ timestamp: t0 - 60 * day + i * day, unlocked: i * 10 }));
  const data = { metadata: { events: [] }, documentedData: { data: [{ label: 'emissions', data: pts }] }, supplyMetrics: { maxSupply: 2600, tbdAmount: 0 } };
  const u = computeUnlocks(data, 'x', { source: 'defillama_emissions', fetched_at: now.toISOString() }, now);
  assertEquals(u.unlock_90d_amount.status, 'ok');
  assertEquals(u.unlock_90d_amount.bound, undefined);
  assertEquals(u.unlock_365d_amount.status, 'ok');
  assertEquals(u.unlock_365d_amount.bound, 'lower');
  assertEquals(u.unlock_365d_amount.value, 2000);
});

// 2026-10-27: an org-only GitHub link resolves to the org's most-starred live repository, not a keyword match (JUP read a 0-star side repo).
Deno.test('findMainRepository picks the most-starred live repository of an org', async () => {
  const { findMainRepository } = await import('../githubAPI.ts');
  const recent = new Date(Date.now() - 5 * 86400_000).toISOString();
  const repos = [
    { name: 'zk-elgamal-proof-v4-compat', fork: false, archived: false, stargazers_count: 0, pushed_at: recent, owner: { login: 'jup-ag' } },
    { name: 'jupiter-swap-api-client', fork: false, archived: false, stargazers_count: 203, pushed_at: recent, owner: { login: 'jup-ag' } },
    { name: 'metis-binary', fork: false, archived: false, stargazers_count: 264, pushed_at: recent, owner: { login: 'jup-ag' } },
    { name: 'old-core', fork: false, archived: true, stargazers_count: 900, pushed_at: recent, owner: { login: 'jup-ag' } },
    { name: 'forked-core', fork: true, archived: false, stargazers_count: 5000, pushed_at: recent, owner: { login: 'jup-ag' } },
  ];
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response(JSON.stringify(repos), { status: 200 })) as typeof fetch;
  try {
    assertEquals(await findMainRepository('jup-ag', {}), { owner: 'jup-ag', repo: 'metis-binary' });
  } finally {
    globalThis.fetch = realFetch;
  }
});

Deno.test('honeypot.is: a simulated sell that went through outranks its holder-history flag; a failed sell or a severe flag stays a honeypot', () => {
  const ref = { source: 'honeypot_is', fetched_at: NOW.toISOString() };
  // FXS on 2026-10-28, as honeypot.is answered it
  const fxs = { simulationSuccess: true, honeypotResult: { isHoneypot: true, honeypotReason: 'HONEYPOT DETECTED' }, simulationResult: { buyTax: 0, sellTax: 0, transferTax: 0, buyGas: '420588', sellGas: '166150' }, summary: { flags: [{ flag: 'low_fail_rate', severity: 'medium' }] }, holderAnalysis: { holders: '444', failed: '8' } };
  const v = honeypotIsVerdict(fxs, ref);
  assertEquals(v.value, false);
  assert(v.detail!.includes('low_fail_rate; 8 of 444 recent sellers failed'));
  // the sell did not simulate, or sold at 100% tax, or a high-severity flag: honeypot.is's own answer stands
  assertEquals(honeypotIsVerdict({ ...fxs, simulationSuccess: false }, ref).value, true);
  assertEquals(honeypotIsVerdict({ ...fxs, simulationResult: { buyTax: 0, sellTax: 100, buyGas: '1', sellGas: '1' } }, ref).value, true);
  assertEquals(honeypotIsVerdict({ ...fxs, simulationResult: { buyTax: 0, buyGas: '1' } }, ref).value, true);
  assertEquals(honeypotIsVerdict({ ...fxs, summary: { flags: [{ flag: 'high_fail_rate', severity: 'high' }] } }, ref).value, true);
  assertEquals(honeypotIsVerdict({ ...fxs, summary: { flags: [{ flag: 'x', severity: 'critical' }, { flag: 'low_fail_rate', severity: 'low' }] } }, ref).value, true);
  // a plain "not a honeypot" and no verdict at all
  assertEquals(honeypotIsVerdict({ honeypotResult: { isHoneypot: false } }, ref).value, false);
  assertEquals(honeypotIsVerdict({}, ref).status, 'unknown');
});

// ---- third reader for circulating supply (2026-10-28, LINK: CoinMarketCap one quarterly release behind for 18 days)
const disputedCirc = (cg: number, cmc: number): any => ({
  value: cg, status: 'disputed', reason: 'sources_disagree', confidence: 'low', corroborated: false, unit: 'tokens', detail: 'circulating supply (CoinGecko vs CoinMarketCap): differ',
  sources: [{ source: 'coingecko', fetched_at: '', value: cg }, { source: 'coinmarketcap', fetched_at: '', value: cmc }],
});
const projectRef = { source: 'project_supply:supply.example', fetched_at: '' };

Deno.test('supply tiebreak: the project figure confirms one aggregator, which wins and is corroborated', () => {
  const t = tiebreak(disputedCirc(766.85e6, 748.1e6), ok(766.85e6, projectRef), 'Chainlink');
  assertEquals(t.status, 'ok');
  assertEquals(t.value, 766.85e6);
  assertEquals(t.corroborated, true);
  assert(t.detail!.includes('CoinMarketCap 748.10M is out of date'));
  const u = tiebreak(disputedCirc(766.85e6, 748.1e6), ok(748.2e6, projectRef), 'Chainlink');
  assertEquals(u.value, 748.1e6); // it can side with CoinMarketCap too
});

Deno.test('supply tiebreak: never overrides both aggregators, and a token without an entry stays disputed and says so', () => {
  const neither = tiebreak(disputedCirc(1e9, 6.46e8), ok(8e8, projectRef), 'Nexo');
  assertEquals(neither.status, 'disputed');
  assert(neither.detail!.includes('agrees with neither'));
  const none = tiebreak(disputedCirc(1e9, 6.46e8), null, '');
  assertEquals(none.status, 'disputed');
  assert(none.detail!.includes(NO_PROJECT_SOURCE));
  const failed = tiebreak(disputedCirc(766.85e6, 748.1e6), unknown('timeout', 'slow', [projectRef]), 'Chainlink');
  assertEquals(failed.status, 'disputed');
  const agreed = ok(5, ref, { corroborated: true });
  assertEquals(tiebreak(agreed, ok(9, projectRef), 'x'), agreed); // only a dispute is touched
});

Deno.test('supply: multicall encode/decode round trip, and settleCirculating makes no call when the aggregators agree', async () => {
  const enc = encodeAggregate([{ target: '0xabc', data: '0x18160ddd' }, { target: '0xabc', data: '0x70a08231' + '0'.repeat(64) }]);
  assert(enc.startsWith('0x252dba42'));
  assertEquals((enc.length - 10) / 64, 2 + 2 + 2 * 5); // head(offset,len) + 2 offsets + 2 tuples of 5 words
  const w = (n: bigint | number) => BigInt(n).toString(16).padStart(64, '0');
  const ret = '0x' + w(123) + w(0x40) + w(2) + w(0x40) + w(0x80) + w(32) + w(1000n * 10n ** 18n) + w(32) + w(250n * 10n ** 18n);
  assertEquals(decodeAggregate(ret), [1000n * 10n ** 18n, 250n * 10n ** 18n]);
  let calls = 0;
  stubFetch(() => { calls++; return { json: {} }; });
  try {
    const f = ok(1, ref);
    assertEquals(await settleCirculating(new ScanContext(), '0x1', '0x514910771af9ca656af840dff83e8264ecf986ca', f, ok(18, ref)), f);
    assertEquals(calls, 0);
  } finally { restore(); }
});

Deno.test('supply: the project API and its wallet sum must agree, or nothing is settled (stale wallet list)', async () => {
  const w = (n: bigint) => n.toString(16).padStart(64, '0');
  const src = { name: 'Demo', api: { url: 'https://supply.example/s', field: 'circulatingSupply', decimals: 18 }, wallets: ['0x' + '1'.repeat(40)], evidence: '', verified_at: '2026-10-28' };
  const mc = (held: bigint) => '0x' + w(1n) + w(0x40n) + w(2n) + w(0x40n) + w(0x80n) + w(32n) + w(1000n * 10n ** 18n) + w(32n) + w(held * 10n ** 18n);
  for (const [held, status] of [[250n, 'ok'], [200n, 'unknown']] as const) {
    stubFetch((url, body) => url.startsWith('https://supply.example') ? { json: { circulatingSupply: (750n * 10n ** 18n).toString() } } : { json: { jsonrpc: '2.0', id: body?.id ?? 1, result: mc(held) } });
    try {
      const p = await projectSupply(new ScanContext(), '0x1', '0x' + '2'.repeat(40), 18, src);
      assertEquals(p.status, status);
      if (status === 'ok') assertEquals(p.value, 750);
      else assert(p.detail!.includes('wallet list may be out of date'));
    } finally { restore(); }
  }
});

// Member-count reuse (Gabriel 2026-11-18): a rate-limited Discord/Telegram count takes the count of a scan in the last 24 h.
Deno.test('member count: a rate-limited read reuses a count from the last 24 h, dated', async () => {
  const { reuseMemberCount } = await import('./social.ts');
  const nowIso = '2026-11-18T18:00:00Z';
  const limited = unknown<number>('rate_limited', 'discord.gg/x: 429', [{ source: 'discord', fetched_at: nowIso }]);
  const prior = { field: ok(12345, { source: 'discord', fetched_at: '2026-11-18T06:00:00Z' }), scanned_at: '2026-11-18T06:00:00Z' };
  const r = reuseMemberCount(limited, prior, nowIso);
  assertEquals(r.status, 'ok'); assertEquals(r.value, 12345); assert(String(r.detail).includes('reused from the scan of 2026-11-18T06:00:00Z'));
  assertEquals(reuseMemberCount(limited, { ...prior, scanned_at: '2026-11-17T17:00:00Z' }, nowIso).status, 'unknown', 'older than 24 h: the gap stays');
  assertEquals(reuseMemberCount(limited, null, nowIso).status, 'unknown', 'no prior count: the gap stays');
  const dead = unknown<number>('link_dead', 'expired');
  assertEquals(reuseMemberCount(dead, prior, nowIso).reason, 'link_dead', 'a dead link is an answer, never replaced');
  const fresh = ok(99, { source: 'discord', fetched_at: nowIso });
  assertEquals(reuseMemberCount(fresh, prior, nowIso).value, 99, 'a fresh count always wins');
});

// ---- 2026-12-26: a source that is down for now is a gap to retry, never "no data" ----
const down = (reason: any = 'provider_failed') => unknown<any>(reason, 'down', [{ source: 'second', fetched_at: NOW.toISOString() }]);
const silent = () => unknown<any>('no_data', 'nothing', [{ source: 'first', fetched_at: NOW.toISOString() }]);

Deno.test('lost answer: "no data" from one source never hides that the other is down (SYRUP and COAI, 2026-12-26)', () => {
  for (const r of ['provider_failed', 'timeout', 'rate_limited']) {
    assertEquals([crossCheckBool(silent(), down(r), 'honeypot').reason, crossCheckBool(silent(), down(r), 'honeypot').lost], [r, r] as any);
    assertEquals(crossCheckNumber(down(r), silent(), { label: 'x' }).reason, r as any);
  }
  assertEquals(crossCheckBool(silent(), down('circuit_open'), 'honeypot').reason, 'provider_failed');   // paused after failures: also temporary
  assertEquals([crossCheckBool(silent(), silent(), 'honeypot').reason, crossCheckBool(silent(), silent(), 'honeypot').lost], ['no_data', undefined] as any);   // both answered: a fact
});

Deno.test('lost answer: the score names it as a provider gap, so the page refresh retries', () => {
  const gap = /^(provider_failed|timeout|rate_limited)/;   // TRANSIENT in refresh-token-page and scan_has_transient_gaps() in the database
  const evm = fakeRecord({ 'chain.honeypot': crossCheckBool(silent(), down(), 'honeypot') }); evm.chain_id = '0x1';
  const hp = scoreRecord(evm).dimensions.security;
  assert(gap.test(hp.inputs_excluded.honeypot));
  const liq = fakeRecord({ 'liquidity.live_liquidity_usd': ok(2e6, ref), 'liquidity.slippage_10k_pct': unknown('timeout') });
  assert(gap.test(scoreRecord(liq).dimensions.liquidity.inputs_excluded.slippage_10k_pct));
});

Deno.test('coinmarketcap: 400 by address falls back to the symbol, only with this exact contract', async () => {
  Deno.env.set('COINMARKETCAP_API_KEY', 'test-key-not-real');
  const A = '0x912ce59144191c1204e64559fe8253a0e49e6548';
  const cg = { id: 'x', symbol: 'arb', name: 'X', market_data: { circulating_supply: 100, total_supply: 200 } };
  const run = async (list: unknown[], mapStatus = 200, address = A, chain = '0xa4b1') => {
    const ctx = new ScanContext();
    stubFetch((url) => url.includes('coingecko') ? { json: cg } : url.includes('/info') ? { status: 400, json: {} } : url.includes('/map') ? { status: mapStatus, json: { data: list } }
      : { json: { data: { [url.match(/id=(\d+)/)![1]]: { circulating_supply: 100, total_supply: 200 } } } });
    try { return { m: await fetchMarketData(ctx, 'arbitrum-one', address, address, chain), ctx }; } finally { restore(); }
  };
  try {
    const hit = await run([{ id: 1, platform: { token_address: '0xdead' } }, { id: 11841, platform: { token_address: A.toUpperCase().replace('0X', '0x') } }]);
    assertEquals([hit.m.circulating_supply.corroborated, hit.ctx.cmcIds.get(A), hit.ctx.failures().coinmarketcap], [true, 11841, undefined] as any);
    const other = await run([{ id: 29270, platform: { token_address: '0x3f5b' } }]);   // AERO: same symbol, another coin
    assertEquals([other.m.circulating_supply.corroborated, other.m.circulating_supply.lost, other.ctx.cmcIds.size], [false, undefined, 0] as any);
    assertEquals((await run([], 500)).m.circulating_supply.lost, 'provider_failed');
    assertEquals((await run([], 200, '0x75231f58b43240c9718dd58b4967c5114342a86c', '0x1')).ctx.cmcIds.size, 1);   // OKB: fixed id
  } finally { Deno.env.delete('COINMARKETCAP_API_KEY'); }
});

Deno.test('drill: a switched-off provider answers nothing and is never called', async () => {
  let called = 0; stubFetch(() => { called++; return { json: {} }; });
  try {
    const ctx = new ScanContext(); ctx.failProviders = ['honeypot_is'];
    const r = await ctx.fetchJson('honeypot_is', 'https://api.honeypot.is/x');
    assertEquals([r.ok, (r as any).reason, called, ctx.failures().honeypot_is], [false, 'provider_failed', 0, 'provider_failed'] as any);
  } finally { restore(); }
});

// ---- 2.5.0 (2026-12-26): partial Security ----
const evmRec = (over: Record<string, any>) => { const r = fakeRecord(over); r.chain_id = '0x1'; return r; };
const both = (v: boolean) => ok(v, ref, { corroborated: true });
const solid = { 'chain.honeypot': both(false), 'chain.mint_authority_active': both(false), 'chain.upgradeable_proxy': both(true), 'chain.pausable': both(false), 'chain.blacklist': both(false) };
const A1 = (v: boolean) => ok(v, { source: 'goplus', fetched_at: NOW.toISOString() }), B1 = (v: boolean) => ok(v, { source: 'honeypot_is', fetched_at: NOW.toISOString() });

Deno.test('partial: a missing or disputed required check earns nothing, still counts, and is named', () => {
  const full = scoreRecord(evmRec(solid)).dimensions.security;
  assertEquals([full.score, full.partial], [Math.round((75 / 85) * 100), undefined] as any);
  const s = scoreRecord(evmRec({ ...solid, 'chain.mint_authority_active': unknown('no_data') })).dimensions.security;
  assertEquals([s.score, s.status, s.partial], [Math.round((55 / 85) * 100), 'scored', { mint_authority_active: { why: 'no_data', max: 20 } }] as any);
  assertEquals(scoreRecord(evmRec({ 'chain.honeypot': unknown('no_data'), 'chain.pausable': both(false) })).dimensions.security.score, null);   // one answer is not a score
});
Deno.test('honeypot: a claim zeroes Security only with two sources, or one and a failed test sale', () => {
  const sec = (f: any) => scoreRecord(evmRec({ ...solid, 'chain.honeypot': f })).dimensions.security;
  assertEquals(sec(honeypotAnswer(A1(true), B1(true), true)).score, 0);
  assertEquals(sec(honeypotAnswer(A1(false), B1(true), false)).score, 0);
  const soft = sec(honeypotAnswer(A1(false), B1(true), true));   // AITECH: flagged by one source, its own sale worked
  assertEquals([soft.score, soft.partial?.honeypot.why], [Math.round((45 / 85) * 100), 'disputed (sources_disagree)'] as any);
  const alone = sec(honeypotAnswer(unknown('no_data'), B1(true), true));   // COAI
  assert(alone.score! > 0 && !!alone.partial?.honeypot);
  assertEquals(sec(honeypotAnswer(A1(false), B1(false), true)).partial, undefined);
  assertEquals([testSaleWorked({ simulationSuccess: true, simulationResult: { sellTax: 0, sellGas: '1' } }), testSaleWorked({ simulationSuccess: true, simulationResult: { sellTax: 100, sellGas: '1' } }), testSaleWorked({ simulationSuccess: false })], [true, false, null]);
});

// ---- labels the page shows from the scan (2026-12-27): AWARE read 100 for Security with "Unknown" on three checks
import { hasNoOwner, sourceVerified } from './evm.ts';
import { holderWarning } from '../../../../src/utils/holderWarning.ts';

const secRow = (over: Record<string, any>) => {
  const rec = fakeRecord(over);
  rec.chain_id = '0x38';
  return buildRows(rec, scoreRecord(rec), null).token_security_cache as any;
};

Deno.test('labels: verified code with only standard functions and no owner() = no owner; anything less stays unknown', async () => {
  stubFetch((url) => sfReply(url, [fn('transfer'), fn('approve'), fn('transferFrom'), fn('balanceOf', 'view')]));
  let c;
  try { c = await sourcifyCapabilities(new ScanContext(), '1', EVM_TOKEN, []); } finally { restore(); }
  assertEquals([c.verified.value, c.owner_functions.value], [true, false]);
  const noOwner = unknown<string>('no_data', 'contract exposes no owner()');
  const base = { owner_address: noOwner, owner_functions: c.owner_functions, upgradeable_proxy: ok(false, ref) };
  assertEquals(hasNoOwner(base), true);
  assertEquals(hasNoOwner({ ...base, upgradeable_proxy: ok(true, ref) }), null);
  assertEquals(hasNoOwner({ ...base, upgradeable_proxy: unknown<boolean>('no_data') }), null);
  assertEquals(hasNoOwner({ ...base, owner_address: { ...ok('0x1111111111111111111111111111111111111111', ref), status: 'disputed' } as any }), null);
  assertEquals(hasNoOwner({ ...base, owner_address: ok('0x1111111111111111111111111111111111111111', ref) }), false);
  assertEquals(hasNoOwner({ ...base, owner_address: ok('0x000000000000000000000000000000000000dead', ref) }), true);
  stubFetch((url) => sfReply(url, [fn('transfer'), fn('grantRole')]));
  try { c = await sourcifyCapabilities(new ScanContext(), '1', EVM_TOKEN, []); } finally { restore(); }
  assertEquals([c.owner_functions.status, hasNoOwner({ ...base, owner_functions: c.owner_functions })], ['unknown', null]);
});

Deno.test('labels: contract verified comes from either source; missing on Sourcify is not "unverified"; an unverified implementation is not verified', async () => {
  const t = ok(true, ref), f = ok(false, ref), u = unknown<boolean>('not_found');
  assertEquals(sourceVerified(t, f).value, true);
  assertEquals([sourceVerified(u, t).value, sourceVerified(t, t).corroborated], [true, true]);
  assertEquals(sourceVerified(u, f).value, false);
  assertEquals(sourceVerified(u, unknown<boolean>('provider_failed')).status, 'unknown');
  stubFetch((url) => (url.includes(`/${EVM_IMPL}`) ? { status: 404, text: '{}' } : sfReply(url, [fn('upgradeTo')], { impls: [EVM_IMPL] })));
  try { assertEquals((await sourcifyCapabilities(new ScanContext(), '1', EVM_TOKEN, [EVM_IMPL])).verified.status, 'unknown'); } finally { restore(); }
});

Deno.test('labels: the stored row carries verification, pause and ownership, and writes null over an old value when nothing answered', () => {
  const row = secRow({ 'chain.source_verified': ok(true, ref), 'chain.pausable': ok(false, ref), 'chain.owner_functions': ok(false, ref), 'chain.upgradeable_proxy': ok(false, ref) });
  assertEquals([row.contract_verified, row.freeze_authority, row.ownership_renounced], [true, false, true]);
  const empty = secRow({});
  assertEquals([empty.contract_verified, empty.freeze_authority, empty.ownership_renounced], [null, null, null]);
});


Deno.test('holder warning: fires from 70%, softer when no wallet could be identified, silent for CAKE (97% raw, 57% without exchanges)', () => {
  assertEquals(holderWarning(71.41, 71.41)?.tone, 'warning');
  assertEquals(holderWarning(71.41, 71.41)?.title, '10 wallets hold 71% of this token');
  assertEquals(holderWarning(97.4, 56.6), null);
  assertEquals(holderWarning(99.8, null)?.tone, 'notice');
  assertEquals(holderWarning(99.9, null)?.title, 'The 10 largest wallets hold over 99% of this token');
  assertEquals([holderWarning(69.9, null), holderWarning(null, null), holderWarning(undefined, undefined)], [null, null, null]);
});


// ---- scoring 3.0 (approved by Gabriel 2026-12-27, docs/scoring-3.md)
import { buildControl } from './control.ts';
import { classifyToken } from './token-class.ts';
import { cautiousSupply, fewWallets, unlock90, WEIGHTS } from './scoring.ts';
import { quoteReason } from './solana.ts';
import { exchangeOf } from './exchange-wallets.ts';
import { FAILED_ISSUERS, failedIssuer, replacedBy } from './issuers.ts';
import { classInputs } from './collect.ts';
import { holderListGap } from './holders.ts';
import { issuerExchangeOf } from './exchange-wallets.ts';
import { collectTeam, githubOwner } from './team.ts';
import { xPace, xPeoplePerDay } from './xposts.ts';
import { UNLOCK_SLUGS } from './unlock-slugs.ts';

const hold = (pct: number, category = 'unknown', conf = 'low', label: string | null = null) => ({ address: `0x${Math.random().toString(16).slice(2).padEnd(40, '0')}`, amount: pct, pct, category, category_confidence: conf, label }) as any;
const many = (n: number, pct: number) => Array.from({ length: n }, () => hold(pct));
const control = (hs: any[]) => buildControl(ok(hs, ref) as any);
const src = (source: string, value: number) => ({ source, fetched_at: NOW.toISOString(), value });
const two3 = { corroborated: true, confidence: 'high' as const };
/** A healthy, fully read ordinary token on Ethereum; `over` breaks one thing at a time. */
const good3 = (over: Record<string, any> = {}, holders: any[] = many(20, 1)) => {
  const rec = fakeRecord({
    'chain.honeypot': ok(false, ref), 'chain.mint_authority_active': ok(false, ref, two3), 'chain.upgradeable_proxy': ok(false, ref), 'chain.pausable': ok(false, ref, two3), 'chain.blacklist': ok(false, ref, two3),
    'chain.buy_tax_pct': ok(0, ref), 'chain.sell_tax_pct': ok(0, ref), 'chain.source_verified': ok(true, ref), 'chain.hidden_owner': ok(false, ref), 'chain.tax_modifiable': ok(false, ref), 'chain.ownership_recoverable': ok(false, ref),
    'chain.top10_pct': ok(10, ref, two3), 'chain.holder_count': ok(150_000, ref),
    'market.circulating_supply': ok(1e9, [src('coingecko', 1e9), src('coinmarketcap', 1e9)], two3), 'market.total_supply_market': ok(1e9, ref, two3), 'market.max_supply': ok(1e9, ref), 'market.volume_24h_usd': ok(50e6, ref), 'market.price_change_30d_pct': ok(-10, ref),
    'liquidity.live_liquidity_usd': ok(20e6, ref), 'liquidity.dex_volume_24h_usd': ok(5e6, ref), 'liquidity.slippage_10k_pct': ok(0.1, ref), 'liquidity.slippage_100k_pct': ok(0.5, ref), 'liquidity.buyers_24h': ok(2000, ref),
    'unlocks.emissions_source': unknown('not_found'), ...over,
  });
  rec.chain_id = '0x1';
  rec.control = control(holders);
  rec.token_class = classifyToken(undefined, undefined);
  rec.social = { github: undefined as any, team: { owner: ok('acme', ref), people_90d: ok(25, ref), weeks_active_13: ok(13, ref), commits_90d: ok(300, ref), bot_commits_90d: ok(5, ref), active_repos_90d: ok(8, ref) }, community: { ...communityFields(noCommunity, NOW.toISOString()), online_now: ok(2500, ref), x_people_per_day: ok(40, ref) } };
  return rec;
};

Deno.test('3.0 overall: a healthy token gets 100 everywhere, weights add up to 100, no limit', () => {
  const s = scoreRecord(good3());
  assertEquals(Object.values(s.dimensions).map((d) => d.score), [100, 100, 100, 100, 100]);
  assertEquals([s.overall, s.average, s.limits, s.partial], [100, 100, [], undefined] as any);
  assertEquals(Object.values(WEIGHTS).reduce((a, b) => a + b, 0), 100);
});

Deno.test('3.0 overall: a fatal finding sets a maximum instead of being averaged away', () => {
  const at = (over: Record<string, any>, h?: any[]) => { const s = scoreRecord(good3(over, h)); return [s.overall, s.limits![0]?.code]; };
  assertEquals(at({ 'chain.honeypot': ok(true, ref) }), [5, 'cannot_sell']);
  assertEquals(at({ 'market.coingecko_id': ok('ftx-token', ref) }), [20, 'issuer_failed']);
  assertEquals(at({ 'market.volume_24h_usd': ok(4, ref), 'liquidity.dex_volume_24h_usd': ok(4, ref), 'liquidity.live_liquidity_usd': ok(0, ref) }), [20, 'barely_trades']); // LIBRA
  const quiet = { 'market.volume_24h_usd': ok(400_000, ref), 'liquidity.dex_volume_24h_usd': ok(400_000, ref) };
  assertEquals(at({ ...quiet, 'liquidity.slippage_10k_pct': ok(34, ref) }), [35, 'costly_exit']);
  { const s = scoreRecord(good3({ 'liquidity.slippage_10k_pct': ok(34, ref) })); assertEquals([s.overall === s.average, s.limits], [true, [{ code: 'costly_exit_here', max: 100, text: 'Selling $10,000 on this network would lose about 34%' }]] as any); } // MAGIC: $1.8M a day elsewhere
  assertEquals(at({ 'market.price_change_30d_pct': ok(-82, ref) }), [40, 'crashed']); // WLFI
  assertEquals(at({}, [hold(60), ...many(12, 1)]), [40, 'few_wallets']);
  const s = scoreRecord(good3({ 'chain.honeypot': ok(true, ref), 'market.price_change_30d_pct': ok(-82, ref) }));
  assertEquals(s.limits!.map((l) => l.max), [5, 40]); // strictest first, all listed
  assertEquals(scoreRecord(good3({ 'chain.honeypot': ok(true, ref) })).dimensions.security.score, 0);
});

Deno.test('3.0 overall: without security, tokenomics and liquidity there is no total, and the danger is still listed', () => {
  const s = scoreRecord(good3({ 'liquidity.slippage_10k_pct': ok(60, ref), 'market.volume_24h_usd': ok(400_000, ref), 'liquidity.dex_volume_24h_usd': ok(400_000, ref), 'market.circulating_supply': unknown('not_listed') }));
  assertEquals([s.overall, s.average, s.limits!.map((l) => l.code)], [null, null, ['costly_exit', 'supply_unknown']] as any); // the caution is listed and limits nothing
  assert(s.overall_reason!.startsWith('not enough data: tokenomics'));
  const noSide = good3(); noSide.social = undefined; // community and development may be missing
  const t = scoreRecord(noSide);
  assert(t.overall !== null); assertEquals(t.excluded_dimensions, ['development']);
});

Deno.test('3.0 security: hidden code and a hidden owner nobody can read hold it at 40; the flag alone on public code costs its points (POL)', () => {
  const sec = (over: Record<string, any>) => scoreRecord(good3(over)).dimensions.security;
  assertEquals([sec({ 'chain.source_verified': ok(false, ref) }).score, sec({ 'chain.source_verified': ok(false, ref) }).limit?.code], [40, 'source_hidden']);
  assertEquals(sec({ 'chain.hidden_owner': ok(true, ref), 'chain.source_verified': ok(false, ref) }).limit?.code, 'hidden_owner');
  assertEquals(sec({ 'chain.hidden_owner': ok(true, ref), 'chain.source_verified': unknown('provider_failed') }).limit, undefined); // an unanswered check is not "not public"
  const pol = sec({ 'chain.hidden_owner': ok(true, ref) });
  assertEquals([pol.limit, pol.score], [undefined, Math.round((100 * 125) / 135)]);
  // a check nobody answered still counts in the maximum when it is one we cannot do without
  assertEquals(sec({ 'chain.mint_authority_active': unknown('no_data') }).partial, { mint_authority_active: { why: 'no_data', max: 20 } });
});

Deno.test('3.0 tokenomics: disputed supply uses the figure that scores lower, and says so only when the choice matters', () => {
  const circ = (a: number, b: number) => ({ value: a, status: 'disputed', reason: 'sources_disagree', sources: [src('coingecko', a), src('coinmarketcap', b)] });
  const far = good3({ 'market.circulating_supply': circ(1e9, 0.6e9) });
  assertEquals(cautiousSupply(far)!.ratio, 0.6);
  const t = scoreRecord(far).dimensions.tokenomics;
  assertEquals([t.inputs_used.circulating_ratio.points, !!t.partial?.circulating_ratio], [18, true]);
  const near = scoreRecord(good3({ 'market.circulating_supply': circ(0.423e9, 0.368e9) })).dimensions.tokenomics; // AWARE: 12 points either way
  assertEquals([near.inputs_used.circulating_ratio.points, near.partial?.circulating_ratio], [12, undefined] as any);
  assertEquals(scoreRecord(good3({ 'market.circulating_supply': unknown('not_listed') })).dimensions.tokenomics.score, null); // silence is not rewarded
  assertEquals(cautiousSupply(good3({ 'market.circulating_supply': ok(5e9, [src('coingecko', 5e9)]) })), null); // above total: a broken reading
});

Deno.test('3.0 tokenomics: no unlock schedule costs points and is named; a fully circulating token has nothing left to unlock', () => {
  const half = { 'market.circulating_supply': ok(0.5e9, [src('coingecko', 0.5e9)], two3) };
  const t = scoreRecord(good3(half)).dimensions.tokenomics;
  assertEquals([t.inputs_used.unlock_90d_pct_of_circ.points, t.partial!.unlock_90d_pct_of_circ.why], [6, 'unlock schedule not found']);
  assertEquals(scoreRecord(good3()).dimensions.tokenomics.inputs_used.unlock_90d_pct_of_circ.points, 25);
  assertEquals(scoreRecord(good3({ ...half, 'unlocks.unlock_90d_amount': ok(0.03e9, ref) })).dimensions.tokenomics.inputs_used.unlock_90d_pct_of_circ.points, 6); // 6% in 90 days
  assert(!('unlock_90d_pct_of_circ' in scoreRecord(good3({ ...half, 'unlocks.emissions_source': unknown('timeout') })).dimensions.tokenomics.inputs_used)); // the provider failed: not a fact
  assertEquals([UNLOCK_SLUGS['pump-fun'], UNLOCK_SLUGS['starknet']], ['pump', 'starknet-bridge']);
});

Deno.test('3.0 control: locks and pools leave the tradable supply (LIBRA), contracts are not people (POL), a multisig is (parking supply in a Safe hides nothing)', () => {
  const libra = control([hold(50, 'lock_or_vesting', 'high'), hold(20, 'dex_pool', 'high'), hold(20), hold(5), hold(2), ...many(8, 0.1)]);
  assertEquals(libra.excluded_pct.value, 70);
  assert((libra.wallets_top10_tradable_pct.value as number) > 90 && (libra.wallet_top1_tradable_pct.value as number) > 60);
  const pol = control([hold(36, 'contract', 'medium'), hold(28, 'contract', 'medium'), ...many(12, 1)]);
  const rec = good3(); rec.control = pol; assertEquals(fewWallets(rec), null);
  const safe = control([hold(60, 'project_controlled', 'medium', 'multisig wallet (3 signatures needed)'), ...many(12, 1)]);
  rec.control = safe; assert(fewWallets(rec)!.text.startsWith('One wallet holds 60%'));
  rec.control = control([hold(60), ...many(12, 1)]); assert(fewWallets(rec)!.text.startsWith('One wallet we could not identify holds 60%'));
  rec.control = control([hold(40), hold(35), ...many(12, 1)]); assert(fewWallets(rec)!.text.startsWith('Ten wallets, some we could not identify, hold 83%'));
  const gno = control([hold(38, 'contract', 'medium'), hold(31, 'burn', 'high'), hold(14, 'contract', 'medium'), hold(4), hold(2), ...many(12, 0.3)]);
  assertEquals([gno.wallets_top10_tradable_pct.value, gno.wallet_top1_tradable_pct.value], [12.2, 5.8]); // same base as the sentence shown: supply that can trade
  assertEquals(control(many(5, 1)).top10_tradable_pct.status, 'unknown'); // too short a list understates
  assertEquals(control([hold(80), hold(60), ...many(10, 1)]).top10_tradable_pct.reason, 'failed_plausibility');
  assertEquals(buildControl(unknown('timeout') as any).top10_tradable_pct.reason, 'timeout');
});

Deno.test('3.0 exchange wallets: published ones are recognised, never on the exchange\'s own token', async () => {
  const text = await Deno.readTextFile(new URL('./exchange-wallets.ts', import.meta.url));
  const okx = text.match(/"okx": \{ own: \["OKB"\], wallets: `\s*(0x[0-9a-f]{40})/)![1];
  assertEquals([exchangeOf(okx.toUpperCase().replace('0X', '0x'), 'LINK'), exchangeOf(okx, 'OKB'), exchangeOf('0x1111111111111111111111111111111111111111', 'LINK'), exchangeOf('0x1d48963dd8fada6ab5c2c7b92eba81ecc5030270', 'LINK')], ['okx', null, null, 'robinhood']);
});

Deno.test('3.0 liquidity: no sell quote for an unlisted token still counts against it; a quote service that is down does not', () => {
  const liq = (over: Record<string, any>) => scoreRecord(good3(over)).dimensions.liquidity;
  const both = (reason: any) => ({ 'liquidity.slippage_10k_pct': unknown(reason), 'liquidity.slippage_100k_pct': unknown(reason) });
  assertEquals(liq(both('missing_input')).score, 50);
  assertEquals(liq(both('provider_failed')).score, 100);
  const quiet = { 'market.volume_24h_usd': ok(400_000, ref), 'liquidity.dex_volume_24h_usd': ok(400_000, ref) };
  assertEquals([liq({ ...quiet, 'liquidity.slippage_10k_pct': ok(20, ref) }).score, liq({ ...quiet, 'liquidity.slippage_10k_pct': ok(19.9, ref) }).limit, liq({ 'liquidity.slippage_10k_pct': ok(20, ref) }).limit], [20, undefined, undefined]);
  assertEquals(liq({ 'liquidity.live_liquidity_usd': unknown('provider_failed') }).score, null);
});

Deno.test('3.0 quotes: "not tradable" is an answer, a broken or malformed request is a failure', () => {
  const r = (status: number, detail: string) => quoteReason({ ok: false, reason: 'provider_failed', status, detail });
  assertEquals(r(400, '{"error":"The token Bo9j is not tradable","errorCode":"TOKEN_NOT_TRADABLE"}'), 'no_data'); // LIBRA, live 2026-12-27
  assertEquals(r(400, '{"code":4011,"message":"token not found"}'), 'no_data');
  assertEquals([r(400, 'invalid amount'), r(500, 'token not found'), quoteReason({ ok: false, reason: 'rate_limited', status: 429 })], ['provider_failed', 'provider_failed', 'rate_limited']);
});

Deno.test('3.0 token class: CoinGecko down and a price near $1 gives no scores; far from $1 it is an ordinary token', () => {
  const at = (cats: any, price: any) => { const rec = good3({ 'market.price_change_30d_pct': unknown('provider_failed') }); rec.token_class = classifyToken(cats, price); return scoreRecord(rec); };
  const s = at(unknown('provider_failed'), ok(1.0002, ref));
  assertEquals([s.overall, s.dimensions.security.score, s.overall_reason], [null, null, 'not enough data: could not check whether this is a stablecoin']);
  assertEquals(at(unknown('timeout'), unknown('timeout')).overall, null);
  assertEquals([at(unknown('provider_failed'), ok(12, ref)).overall, at(unknown('not_listed'), ok(1, ref)).overall], [100, 100]);
});

Deno.test('3.0 development and community: no public code is 0, GitHub down is not scored; X down is named and never a provider gap', () => {
  const rec = good3();
  const none = unknown<any>('not_found', 'no public code found');
  rec.social!.team = { owner: none, people_90d: none, weeks_active_13: none, commits_90d: none, bot_commits_90d: none, active_repos_90d: none };
  assertEquals([scoreRecord(rec).dimensions.development.score, scoreRecord(rec).dimensions.development.reason], [0, 'no public code found']);
  const down = unknown<any>('rate_limited');
  rec.social!.team = { owner: down, people_90d: down, weeks_active_13: down, commits_90d: down, bot_commits_90d: down, active_repos_90d: down };
  assertEquals(scoreRecord(rec).dimensions.development.score, null);
  const wall = unknown<any>('blocked', "no code link found, and the project's website blocks automated reads");
  rec.social!.team = { owner: wall, people_90d: wall, weeks_active_13: wall, commits_90d: wall, bot_commits_90d: wall, active_repos_90d: wall };
  const dev = scoreRecord(rec).dimensions.development; // KAITO: not a zero, and not a failure to retry every hour
  assertEquals([dev.score, dev.reason, dev.inputs_excluded.people_90d, scoreRecord(rec).overall !== null], [null, 'website blocks automated reads', 'blocked', true]);
  rec.social!.team = { owner: down, people_90d: down, weeks_active_13: down, commits_90d: down, bot_commits_90d: down, active_repos_90d: down };
  rec.social!.community.x_people_per_day = unknown('x_unavailable' as any);
  const c = scoreRecord(rec).dimensions.community;
  assertEquals([c.score, c.inputs_excluded.x_people_per_day, c.partial?.x_people_per_day.why], [100, 'x_unavailable', 'X was not read']);
});

Deno.test('3.0 token class: stablecoins, wrapped and bridged tokens get a label and no scores; the name must agree with the category (SPX6900)', () => {
  const c = (cats: string[], name: string, price = 1) => classifyToken(ok(cats, ref), ok(price, ref), name).class;
  assertEquals(c(['Stablecoins', 'USD Stablecoin'], 'Tether'), 'stablecoin');
  assertEquals(c(['Yield-Bearing Stablecoin'], 'Ondo US Dollar Yield', 1.15), 'yield_dollar');
  assertEquals(c(['Bridged-Tokens'], 'SPX6900', 0.45), 'ordinary');
  assertEquals(c(['Bridged-Tokens'], 'LayerZero Bridged Sei', 0.03), 'bridged');
  assertEquals(c(['Wrapped-Tokens'], 'Wrapped Bitcoin', 50_000), 'wrapped');
  for (const x of ['Stablecoin Issuer', 'Liquid Staking Governance Tokens', 'Liquid Staking']) assertEquals(c([x], 'Protocol token', 3), 'ordinary', x);
  assertEquals(c(['Stablecoins', 'USD Stablecoin'], 'TerraClassicUSD', 0.01), 'ordinary'); // a dollar coin that failed is scored like any token
  const rec = good3(); rec.token_class = classifyToken(ok(['Stablecoins'], ref), ok(1, ref), 'USDC');
  const s = scoreRecord(rec);
  assertEquals([s.overall, s.token_class?.label, Object.values(s.dimensions).every((d) => d.score === null && !Object.keys(d.inputs_excluded).length)], [null, 'Stablecoin', true]);
});

Deno.test('3.0 failed issuers: every entry names a court, regulator or bankruptcy source', () => {
  for (const [id, f] of Object.entries(FAILED_ISSUERS)) assert(/^https:\/\/(www\.)?(justice\.gov|sec\.gov|cftc\.gov|finma\.ch|cases\.stretto\.com|restructuring\.ra\.kroll\.com)\//.test(f.source) && f.who && f.what, id);
});

Deno.test('3.0 team: people and weeks across the whole account; bots, forks and archived repositories left out; mostly silent GitHub is unknown', async () => {
  Deno.env.set('GITHUB_API_KEY', 'x');
  const day = (n: number) => new Date(NOW.getTime() - n * 86_400_000).toISOString();
  const commit = (login: string, n: number, type = 'User') => ({ author: { login, type }, commit: { author: { name: login, email: `${login}@x`, date: day(900) }, committer: { date: day(n) } } });
  const repo = (name: string, over = {}) => ({ name, fork: false, archived: false, pushed_at: day(2), ...over });
  let fail = false;
  stubFetch((url) => {
    if (url.includes('/users/acme/repos')) return { json: [repo('a'), repo('b'), repo('f', { fork: true }), repo('old', { archived: true }), repo('stale', { pushed_at: day(200) })] };
    if (fail) return { status: 503, text: 'down' };
    if (url.endsWith('/repos/oldname/repo')) return { json: { owner: { login: 'acme' } } };
    if (url.includes('/repos/acme/a/')) return { json: [commit('ann', 1), commit('bob', 9), commit('renovate[bot]', 1, 'Bot'), commit('acme-bot', 2)] };
    if (url.includes('/repos/acme/b/')) return { json: [commit('ann', 30)] };
    return { status: 404, text: '{}' };
  });
  try {
    const t = await collectTeam(new ScanContext(), ['https://github.com/acme/a', 'https://github.com/Acme'], NOW);
    assertEquals([t.people_90d.value, t.weeks_active_13.value, t.commits_90d.value, t.bot_commits_90d.value, t.active_repos_90d.value], [2, 3, 3, 2, 2]); // the author date (900 days) is ignored
    assertEquals((await collectTeam(new ScanContext(), [], NOW)).people_90d.reason, 'not_found');
    assertEquals(githubOwner('https://github.com/Uniswap/v3-core'), 'Uniswap');
    assertEquals((await collectTeam(new ScanContext(), [], NOW, 'website')).people_90d.reason, 'provider_failed'); // could not check is not "none" (LEO)
    assertEquals((await collectTeam(new ScanContext(), ['https://github.com/oldname/repo'], NOW)).owner.value, 'acme'); // renamed account (IQ)
    fail = true;
    assertEquals((await collectTeam(new ScanContext(), ['https://github.com/acme'], NOW)).people_90d.status, 'unknown');
  } finally {
    restore();
    Deno.env.delete('GITHUB_API_KEY');
  }
});

Deno.test('3.0 X: different people a day, spam lists out, a paid reading is reused for 24 h and never renews itself', async () => {
  const post = (who: string, h: number, tickers = 1) => ({ type: 'tweet', screen_name: who, created_at: new Date(NOW.getTime() - h * 3_600_000).toString(), entities: { symbols: Array(tickers).fill({}) } });
  assertEquals(xPace([post('a', 1), post('a', 5), post('b', 48), post('spam', 1, 9)], NOW), { people: 2, posts: 3, dropped: 1, days: 2, perDay: 1 });
  assertEquals(xPace([], NOW), null); // silence is not a measured zero
  const prior = { field: ok(7, { source: 'x_apify_1', fetched_at: new Date(NOW.getTime() - 20 * 3_600_000).toISOString() }), scanned_at: NOW.toISOString() };
  stubFetch(() => { throw new Error('must not pay again'); });
  try {
    assertEquals((await xPeoplePerDay(new ScanContext(), 'LINK', prior, NOW)).value, 7);
    prior.field.sources[0].fetched_at = new Date(NOW.getTime() - 30 * 3_600_000).toISOString(); // read 30 h ago, carried by a scan of today
    assertEquals((await xPeoplePerDay(new ScanContext(), 'LINK', prior, NOW)).reason as string, 'x_unavailable');
    assertEquals((await xPeoplePerDay(new ScanContext(), 'a b OR c', null, NOW)).reason as string, 'x_unavailable'); // never an injected search
  } finally {
    restore();
  }
});

Deno.test('3.0 plausibility: two chain readings outrank the market total on a single-chain token (AERO, ASTER); one reading does not, and a decimals gap still fails', () => {
  const at = (onchain: number, corroborated: boolean) => {
    const rec = fakeRecord({ 'chain.total_supply_onchain': ok(onchain, ref, { corroborated }), 'market.total_supply_market': ok(7.7e9, ref), 'market.platform_count': ok(1, ref), 'chain.top_holders': ok(many(20, 1), ref), 'chain.top10_pct': ok(10, ref) });
    runPlausibility(rec);
    return [rec.chain.total_supply_onchain.status, rec.chain.top_holders.status];
  };
  assertEquals(at(8e9, true), ['ok', 'ok']);
  assertEquals(at(8e9, false), ['disputed', 'unknown']);
  assertEquals(at(8e15, true)[1], 'unknown');
});

Deno.test('3.0 review fixes: a price fall is read, a disputed total is cautious, lost volume is not "barely trades", a lost check is named, one post is not a crowd', async () => {
  stubFetch((url) => url.includes('coingecko') ? { json: { id: 'x', symbol: 'x', name: 'X', market_data: { circulating_supply: 100, total_supply: 200, price_change_percentage_30d: -82.5 } } } : { status: 500, json: {} });
  try { assertEquals((await fetchMarketData(new ScanContext(), 'ethereum', '0x1', '0x1', '0x1')).price_change_30d_pct.value, -82.5); } finally { restore(); }
  const disputed = { status: 'disputed', value: null, reason: 'sources_disagree', sources: [src('coingecko', 1e9), src('coinmarketcap', 5e9)] } as any;
  const t = scoreRecord(good3({ 'market.total_supply_market': disputed, 'market.max_supply': unknown('no_data') })).dimensions.tokenomics;
  assertEquals([t.inputs_used.circulating_ratio.value, t.partial?.circulating_ratio.why], [0.2, 'supply sources disagree; the figure that scores lower was used']);
  const thin = { 'liquidity.dex_volume_24h_usd': ok(5_000, ref), 'liquidity.live_liquidity_usd': ok(8_000, ref) };
  const lost = scoreRecord(good3({ ...thin, 'market.volume_24h_usd': unknown('provider_failed') }));
  assertEquals([lost.limits!.some((l) => l.code === 'barely_trades'), lost.dimensions.liquidity.inputs_excluded.volume_24h_usd], [false, 'provider_failed']);
  assertEquals(scoreRecord(good3({ ...thin, 'market.volume_24h_usd': ok(4_000, ref) })).limits![0].code, 'barely_trades');
  const sec = scoreRecord(good3({ 'chain.hidden_owner': unknown('provider_failed'), 'chain.tax_modifiable': unknown('timeout') })).dimensions.security;
  assertEquals([sec.score, Object.keys(sec.partial ?? {})], [100, ['hidden_owner', 'tax_modifiable']]);
  const post = (who: string, h: number) => ({ type: 'tweet', screen_name: who, created_at: new Date(NOW.getTime() - h * 3_600_000).toString(), entities: { symbols: [{}] } });
  assertEquals(xPace([post('a', 0.5)], NOW)!.perDay, 1);
  assert(xPace(Array.from({ length: 20 }, (_, i) => post(`u${i}`, 0.5)), NOW)!.perDay > 100); // a full page in half an hour is a crowd
  const rec = good3(); rec.control = buildControl(ok([{ ...hold(60), unchecked: true }, ...many(12, 1)], ref) as any);
  assertEquals([fewWallets(rec), rec.control.top10_tradable_pct.reason], [null, 'provider_failed']);
});

// ---- After the triple check (tokenomist + code review, 2026-12-27)
const safe = (pct: number, amount = pct) => ({ ...hold(pct, 'project_controlled', 'high', 'Ondo Finance treasury'), amount, label_source: 'treasury_list' });
const lim = (rec: any) => scoreRecord(rec).limits!.map((l) => [l.code, l.max]);

Deno.test('3.0 copies: under 10% of the supply on the scanned contract is a label, not a score (ICP on Ethereum); 10 to 50% is scored with a note', () => {
  const cls = (share: number | null, replaced: string | null = null) => classifyToken(ok(['Smart Contract Platform'], ref), ok(5, ref), 'Internet Computer', { networkShare: share, replacedBy: replaced });
  assertEquals([cls(0.0016).class, cls(0.0016).label, cls(0.3).class, cls(null).note, cls(0.9).note], ['copy', 'Copy on this network', 'ordinary', '', '']);
  assert(cls(0.0016).note.startsWith("Only 0.16% of this token's supply is on this network") && cls(0.3).note.startsWith('About 30%'));
  assertEquals([cls(0.9, 'SKY').class, replacedBy('maker'), replacedBy('aave')], ['replaced', 'SKY', null]);
  const rec = good3({ 'market.volume_24h_usd': ok(900, ref), 'liquidity.dex_volume_24h_usd': ok(900, ref) }); rec.token_class = cls(0.0016);
  const s = scoreRecord(rec);
  assertEquals([s.overall, s.dimensions.security.score, s.limits!.map((l) => l.code)], [null, null, ['barely_trades']]); // the danger is still told
  // every source must agree: the SMALLEST reported total decides, and burned supply is not subtracted (STG burned 94% on its own contract)
  const two = fakeRecord({ 'market.platform_count': ok(3, ref), 'chain.total_supply_onchain': ok(1.5e8, ref), 'market.total_supply_market': { status: 'disputed', value: null, reason: 'sources_disagree', sources: [src('coingecko', 1e9), src('coinmarketcap', 20e9)] } as any });
  assertEquals([classInputs(two).networkShare, classInputs(fakeRecord({ 'chain.total_supply_onchain': ok(5e7, ref), 'market.total_supply_market': ok(1e9, ref), 'market.platform_count': ok(1, ref) })).networkShare], [0.15, null]); // one network: a stale total, not a copy
});

Deno.test('3.0 unlocks: an incomplete schedule gives a minimum that can only cost points; 25% of circulating in 90 days holds the total at 40 (ONDO)', () => {
  const tok = (over: Record<string, any>) => scoreRecord(good3({ 'market.circulating_supply': ok(5e8, [src('coingecko', 5e8), src('coinmarketcap', 5e8)], two3), ...over }));
  const exact = tok({ 'unlocks.unlock_90d_amount': ok(1.75e8, ref) });
  assertEquals([exact.limits, exact.overall, exact.dimensions.tokenomics.inputs_used.unlock_90d_pct_of_circ], [[{ code: 'big_unlock', max: 40, text: '35% of the circulating supply unlocks within 90 days' }], 40, { value: 35, points: 0, max: 25 }] as any);
  const least = tok({ 'unlocks.unlock_90d_amount': ok(1.75e8, ref, { bound: 'lower' }) });
  assertEquals([least.limits![0].text, least.dimensions.tokenomics.inputs_used.unlock_90d_min_pct_of_circ, least.dimensions.tokenomics.partial?.unlock_90d_min_pct_of_circ.why], ['At least 35% of the circulating supply unlocks within 90 days', { value: 35, points: 0, max: 25 }, 'the unlock schedule is incomplete'] as any);
  const nothingSeen = tok({ 'unlocks.unlock_90d_amount': ok(0, ref, { bound: 'lower' }) }).dimensions.tokenomics;
  const full = scoreRecord(good3({ 'unlocks.unlock_90d_amount': ok(3e8, ref, { bound: 'lower' }) })).dimensions.tokenomics; // all of it "circulates", yet 30% is dated to unlock
  assertEquals([full.inputs_used.unlock_90d_pct_of_circ, full.inputs_used.unlock_90d_min_pct_of_circ.points], [undefined, 0] as any);
  assertEquals([nothingSeen.inputs_used.unlock_90d_min_pct_of_circ.points, tok({ 'unlocks.unlock_90d_amount': ok(1.2e8, ref) }).limits], [6, []] as any); // never more than a missing schedule; 24% is under the line
});

Deno.test('3.0 wallets: a publicly named treasury that fits inside the non-circulating supply is held at 60, anything else at 40; exchanges stay in the base', () => {
  const half = { 'market.circulating_supply': ok(3e8, [src('coingecko', 3e8), src('coinmarketcap', 3e8)], two3) }; // 70% of 1e9 does not circulate
  assertEquals(lim(good3(half, [safe(60, 6e8), ...many(12, 1)])), [['few_wallets', 60]]);
  assertEquals(scoreRecord(good3(half, [safe(60, 6e8), ...many(12, 1)])).dimensions.tokenomics.limit?.max, 40);
  assertEquals(lim(good3(half, [safe(60, 9e8), ...many(12, 1)])), [['few_wallets', 40]]); // more than what does not circulate
  assertEquals(lim(good3({}, [safe(60, 6e8), ...many(12, 1)])), [['few_wallets', 40]]); // everything circulates: these tokens can be sold today
  assertEquals(lim(good3(half, [hold(60), ...many(12, 1)])), [['few_wallets', 40]]); // one key, nobody named
  assertEquals(lim(good3(half, [safe(30, 3e8), safe(25, 2.5e8), hold(10), hold(8), ...many(12, 1)])), [['few_wallets', 60]]); // ten wallets, mostly treasury
  const disputed = { 'market.circulating_supply': { status: 'disputed', value: null, reason: 'sources_disagree', sources: [src('coingecko', 9e8), src('coinmarketcap', 3e8)] } as any };
  assertEquals(lim(good3(disputed, [safe(60, 6e8), ...many(12, 1)])), [['few_wallets', 40]]); // SNX: one source counts the Safe as circulating
  const withCex = control([hold(30, 'cex', 'high'), hold(40), ...many(12, 1)]);
  assertEquals([withCex.wallet_top1_tradable_pct.value, withCex.excluded_pct.value], [40, 0]); // was 57% of "what can trade" when exchanges left the base
  const rec = good3({}, [{ ...hold(98, 'project_controlled', 'high', 'bitfinex, the exchange that issued this token'), label_source: 'issuer_exchange' }, ...many(12, 0.1)]);
  assertEquals(fewWallets(rec)!.text, 'The exchange that issued it holds 98% of the supply on this network');
  assert(issuerExchangeOf('0x1d48963dd8fada6ab5c2c7b92eba81ecc5030270', 'LINK') === null);
  // a multisig nobody names is not a treasury: one person can hold both keys (COAI, UPC)
  assertEquals(lim(good3(half, [{ ...hold(60, 'project_controlled', 'medium', 'multisig wallet (3 signatures needed)'), amount: 6e8 }, ...many(12, 1)])), [['few_wallets', 40]]);
  assertEquals(fewWallets(good3(half, [safe(60, 6e8), ...many(12, 1)]))!.text, "The project's named treasury holds 60% of the supply on this network. Market sites count these tokens as not circulating");
  // burned tokens are not "idle supply" a whale can hide in: 1e9 total, 6e8 burned, 3e8 circulating leaves 1e8, not 7e8
  assertEquals(lim(good3({ ...half, 'chain.burned_supply': ok(6e8, ref), 'chain.total_supply_onchain': ok(1e9, ref) }, [safe(60, 3e8), ...many(12, 1)])), [['few_wallets', 40]]);
  // an exchange wallet is thousands of people: in the base, not among the ten largest holders (PEPE lost 5 points to it)
  assertEquals(control([hold(30, 'cex', 'high'), ...many(19, 1)]).top10_tradable_pct.value, 10);
});

Deno.test('3.0 dead tokens and broken lists: volume alone decides "barely trades"; ten holders with 4% from one source is not a reading (MAGIC)', () => {
  assertEquals(lim(good3({ 'market.volume_24h_usd': ok(374, ref), 'liquidity.dex_volume_24h_usd': ok(374, ref), 'liquidity.live_liquidity_usd': ok(59_000, ref) })), [['barely_trades', 20]]); // Salt
  const magic = good3({ 'chain.top_holders': unknown('failed_plausibility', 'the holder list is incomplete: it accounts for 4.0% of supply') }); magic.control = buildControl(magic.chain.top_holders);
  assertEquals([scoreRecord(magic).dimensions.tokenomics.score, scoreRecord(magic).dimensions.tokenomics.reason, scoreRecord(magic).overall], [null, 'holder list incomplete', null]);
  assertEquals(scoreRecord(good3({ 'chain.top10_pct': ok(4, ref) }, many(20, 0.4))).dimensions.tokenomics.score, 100); // widely held on one reading is still a reading
  // 100 listed holders with 4% between them and 5,685 holders in all: the other 5,585 would hold 0.017% each, three times the smallest listed
  assert(holderListGap(Array.from({ length: 100 }, (_, i) => ({ pct: i < 10 ? 0.17 : 0.006 })), 5685)!.includes('incomplete'));
  assertEquals([holderListGap(Array.from({ length: 100 }, (_, i) => ({ pct: i < 10 ? 2.4 : 0.3 })), 400_000), holderListGap(many(20, 1), null)], [null, null]); // PEPE-like: fine
});

Deno.test('3.0 labels: a dollar coin worth cents with no currency named is not a stablecoin (Basis Cash); a yen coin is; Terra copies carry the finding', () => {
  const c = (cats: string[], name: string, price: number) => classifyToken(ok(cats, ref), ok(price, ref), name).class;
  assertEquals([c(['Stablecoins', 'Algorithmic Stablecoin'], 'Basis Cash', 0.0008), c(['Stablecoins', 'JPY Stablecoin'], 'GYEN', 0.0065), c(['Stablecoins'], 'Some Dollar', 1)], ['ordinary', 'stablecoin', 'stablecoin']);
  assert(failedIssuer('luna-wormhole', '0x1', '0x0') && failedIssuer('wrapped-terra', '0x1', '0x0'));
});

Deno.test('3.0 second look: burned supply is not "not circulating" (Ocean), the unlock share uses the largest base (ZRO, KAITO), a lost supply source earns nothing, zero volume is a zero (Neutrino)', async () => {
  // Ocean: 1.41B on chain, 1.142B at burn addresses, 242M circulating. One source reports the raw total, one the net total.
  const ocean = good3({ 'chain.total_supply_onchain': ok(1.41e9, ref), 'chain.burned_supply': ok(1.142e9, ref), 'market.max_supply': unknown('no_data'),
    'market.total_supply_market': { status: 'disputed', value: null, reason: 'sources_disagree', sources: [src('coingecko', 2.68e8), src('coinmarketcap', 1.41e9)] } as any,
    'market.circulating_supply': ok(2.42e8, [src('coingecko', 2.42e8), src('coinmarketcap', 2.42e8)], two3) });
  assertEquals(scoreRecord(ocean).dimensions.tokenomics.inputs_used.circulating_ratio.value, 0.903);
  ocean.market.platform_count = ok(3, ref) as any;
  assertEquals(classInputs(ocean).networkShare, 1); // and its main contract is not a "copy" for having burned 81%
  const un = (over: Record<string, any>) => unlock90(good3({ 'unlocks.unlock_90d_amount': ok(1e8, ref, { bound: 'lower' }), ...over }) as any)!.pct;
  const split = { status: 'disputed', value: null, reason: 'sources_disagree', sources: [src('coingecko', 9e8), src('coinmarketcap', 1.15e9)] } as any;
  assertEquals([un({}), un({ 'market.circulating_supply': split }), un({ 'market.circulating_supply': ok(2.4e8, ref), 'unlocks.unlocked_to_date': ok(5.3e8, ref) })], [10, 8.7, 18.87]);
  const lost = scoreRecord(good3({ 'market.circulating_supply': ok(1e9, ref, { lost: 'rate_limited' } as any) })).dimensions.tokenomics;
  assertEquals([lost.inputs_used.unlock_90d_pct_of_circ, /rate_limited/.test(lost.inputs_excluded.unlock_90d_pct_of_circ)], [undefined, true] as any);
  stubFetch((url) => url.includes('coingecko') ? { json: { id: 'x', symbol: 'x', name: 'X', market_data: { current_price: { usd: 0.0155 }, total_volume: { usd: 0 }, circulating_supply: 100, total_supply: 200 } } } : { status: 500, json: {} });
  try { const m = await fetchMarketData(new ScanContext(), 'ethereum', '0x1', '0x1', '0x1'); assertEquals([m.volume_24h_usd.status, m.volume_24h_usd.value], ['ok', 0]); } finally { restore(); }
  assert(failedIssuer('terrausd-wormhole', '0x1', '0x0'));
});

Deno.test('http: a website that blocks bots keeps answering "blocked", it never opens the breaker (KAITO)', async () => {
  stubFetch(() => ({ status: 403, text: 'forbidden' } as any));
  try {
    const ctx = new ScanContext(); const seen: string[] = [];
    for (let i = 0; i < 5; i++) seen.push((await ctx.fetchJson('website:wall.example', 'https://wall.example/', { asText: true, retries: 0 }) as any).reason as string);
    assertEquals(seen, ['blocked', 'blocked', 'blocked', 'blocked', 'blocked']);
  } finally { restore(); }
});

// ---- fourth unseen test (2026-12-28): data fixes, the notice and the caution
import { solanaExchangeOf, solanaIssuerExchangeOf } from './exchange-wallets.ts';
import { NOTICES, noticeFor } from './issuers.ts';
import { otherNetworks, pickBestQuotes } from './collect.ts';
import { hasDanger, limitSources, verdictText } from '../scoreText.ts';

Deno.test('test 4: a Solana wallet an exchange publishes is that exchange, by the exact-case owner', () => {
  const bybit = '42brAgAVNzMBP7aaktPvAmBSPEkehnFQejiZc53EpJFd', gate = 'CLNEVwuSAiGsvPtE74yLhda4beNfd8qfZXVKkUcAJZDL', mexc = '5PAhQiYdLBd6SVdjzBQDxUAEFyDdF5ExNPQfcscnPRj5';
  assertEquals([solanaExchangeOf(bybit, 'ZEREBRO'), solanaExchangeOf(gate, 'BELIEVE'), solanaExchangeOf(bybit.toLowerCase(), 'ZEREBRO'), solanaExchangeOf(undefined, 'X')], ['bybit', 'gate', null, null]);
  // an exchange is never excluded from its OWN token: there the wallet can be the issuer's
  assertEquals([solanaExchangeOf(mexc, 'MX'), solanaIssuerExchangeOf(mexc, 'MX'), solanaIssuerExchangeOf(mexc, 'SOL')], [null, 'mexc', null]);
  assertEquals(exchangeOf('0x0639556f03714a74a5feeaf5736a4a64ff70d206', 'APR'), 'bitget');
});

Deno.test('test 4: an exchange wallet with 46% is not one of the ten wallets (ZEREBRO read 76%, the true figure was 22%)', () => {
  const ex = { ...hold(46, 'cex', 'high', 'bybit (published wallet)'), label_source: 'exchange_list' };
  const before = good3({}, [hold(46), ...many(6, 5), ...many(14, 0.5)]), after = good3({}, [ex, ...many(6, 5), ...many(14, 0.5)]);
  assertEquals([lim(before), lim(after)], [[['few_wallets', 40]], []] as any);
});

Deno.test('test 4: a notice is shown with its source and limits nothing', () => {
  const plain = scoreRecord(good3()), s = scoreRecord(good3({ 'market.coingecko_id': ok('movement', ref) }));
  assertEquals([s.overall, s.limits!.map((l) => [l.code, l.max])], [plain.overall, [['notice', 100]]] as any);
  assert(s.limits![0].text.includes('Chapter 11') && s.limits![0].source!.startsWith('https://'));
  assertEquals(limitSources(s as any), [{ site: 'cointelegraph.com', url: NOTICES.movement.source }]);
  const f0 = scoreRecord(good3({ 'market.coingecko_id': ok('dohrnii-2', ref) }));
  assertEquals([f0.overall, f0.limits![0].code, f0.limits![0].source], [20, 'issuer_failed', FAILED_ISSUERS['dohrnii-2'].source]);
  assert(!verdictText(s as any).includes('High risk')); // an accusation or a related bankruptcy is not a verdict
  assertEquals(noticeFor(null, '0x1', '0xabc'), null);
  // undecided cases must say so, every entry carries a date and a link we read
  for (const [id, n] of Object.entries(NOTICES)) assert(/^https:\/\//.test(n.source) && /20\d\d/.test(n.text) && !/\bfraudster|scam\b/i.test(n.text), id);
  // whatever is only charged or alleged must say that nothing is decided, or name who alleges it: for EVERY entry, also future ones
  for (const [id, n] of Object.entries(NOTICES)) if (/accuses|charged|lawsuit|class action/i.test(n.text)) assert(/No court has ruled|is not decided/.test(n.text), id);
  for (const [id, n] of Object.entries(NOTICES)) assert(!/\b(fraudsters?|scam(mer)?s?|ponzi|rug ?pull|stole|criminal)\b/i.test(n.text) || /alleged/.test(n.text), id);
  for (const [id, f] of Object.entries(FAILED_ISSUERS)) assert(!/\b(scam|ponzi|rug ?pull)\b/i.test(f.what), id);
  assert(hasDanger(f0 as any) && !hasDanger(s as any)); // red is for findings that limit
  // a failed issuer still limits, and now carries its source

});

Deno.test('test 4: no circulating figure anywhere is listed as a caution, a source that did not answer is not', () => {
  const none = scoreRecord(good3({ 'market.circulating_supply': unknown('no_data') }));
  assertEquals(none.limits!.map((l) => [l.code, l.max]), [['supply_unknown', 100]] as any);
  const lost = scoreRecord(good3({ 'market.circulating_supply': unknown('rate_limited') }));
  assertEquals(lost.limits!.map((l) => l.code), []);
  assertEquals(scoreRecord(good3()).limits, []);
});

Deno.test('test 4: the issuing exchange holding most of the ten wallets is named as that, not as wallets we could not identify (MX)', () => {
  const own = (pct: number) => ({ ...hold(pct, 'project_controlled', 'high', 'mexc, the exchange that issued this token'), label_source: 'issuer_exchange' });
  const rec = good3({}, [own(30), own(25), own(26), hold(16), ...many(16, 0.1)]);
  assertEquals(fewWallets(rec)!.text, 'The exchange that issued it holds 81% of the supply on this network');
});

Deno.test('test 4: the sell cost is the best quote on any of the token\'s networks (APR: 24% on Ethereum, 8% on BNB Chain)', () => {
  const q = (a: number | null, b: number | null) => ({ slippage_10k_pct: a === null ? unknown<number>('no_data') : ok(a, ref, { detail: 'quote' }), slippage_100k_pct: b === null ? unknown<number>('no_data') : ok(b, ref) });
  const best = pickBestQuotes(q(24, 84), [{ chainId: '0x38', quotes: q(8, null) }, { chainId: '0x89', quotes: q(30, 60) }]);
  assertEquals([best.slippage_10k_pct.value, best.slippage_100k_pct.value], [8, 60]);
  assert(/BNB Chain \(24% on the scanned network\)/.test(best.slippage_10k_pct.detail!));
  const same = pickBestQuotes(q(2, 5), [{ chainId: '0x38', quotes: q(9, 9) }]);
  assertEquals([same.slippage_10k_pct.value, same.slippage_10k_pct.detail], [2, 'quote']);
  assertEquals(pickBestQuotes(q(null, null), [{ chainId: 'solana', quotes: q(3, null) }]).slippage_10k_pct.value, 3);
  const nets = otherNetworks('0x1', ok({ ethereum: { address: '0xa', decimals: 18 }, 'binance-smart-chain': { address: '0xb', decimals: 18 }, monad: { address: '0xc', decimals: 18 }, solana: { address: 'So', decimals: null } }, ref) as any);
  assertEquals(nets, [{ chainId: '0x38', address: '0xb', decimals: 18 }]); // not the scanned one, not a network we do not scan, not one without decimals
  assertEquals(otherNetworks('0x1', undefined), []);
});

Deno.test('test 4 review: a quote service that is down here is never replaced by another network; "on this network" carries this network\'s number', () => {
  const q = (a: any, b: any) => ({ slippage_10k_pct: typeof a === 'number' ? ok(a, ref) : unknown<number>(a), slippage_100k_pct: typeof b === 'number' ? ok(b, ref) : unknown<number>(b) });
  for (const down of ['rate_limited', 'timeout', 'provider_failed', 'circuit_open']) {
    const kept = pickBestQuotes(q(down, down), [{ chainId: '0x1', quotes: q(62, 90) }]);
    assertEquals([kept.slippage_10k_pct.reason, kept.slippage_100k_pct.reason, kept.slippage_10k_here_pct], [down, down, undefined] as any);
  }
  // the best quote limits; this network's own figure is what "on this network" says
  const liq = (best: number, here: number | null, volume: number) => {
    const rec = good3({ 'liquidity.slippage_10k_pct': ok(best, ref), 'market.volume_24h_usd': ok(volume, ref), 'liquidity.dex_volume_24h_usd': ok(volume, ref) });
    if (here !== null) (rec.liquidity as any).slippage_10k_here_pct = ok(here, ref);
    return scoreRecord(rec).limits!.map((l) => [l.code, l.max, l.text.match(/\d+%/)?.[0]]);
  };
  assertEquals(liq(25, 34, 5_000_000), [['costly_exit_here', 100, '34%']]); // busy elsewhere: this network's 34, never the other network's 25
  assertEquals(liq(8, 24, 400_000), [['costly_exit_here', 100, '24%']]); // APR: no limit from the best quote, the local cost is still told
  assertEquals(liq(24, null, 400_000), [['costly_exit', 35, '24%']]);
  assertEquals(liq(3, null, 400_000), []);
  // a symbol is not an identity: a token that calls itself GT is not Gate's own
  const gate = 'CLNEVwuSAiGsvPtE74yLhda4beNfd8qfZXVKkUcAJZDL';
  assertEquals([solanaIssuerExchangeOf(gate, 'GT', 'some-memecoin'), solanaExchangeOf(gate, 'GT', 'some-memecoin'), solanaIssuerExchangeOf(gate, 'GT', 'gatechain-token'), solanaIssuerExchangeOf(gate, 'GT', null)], [null, 'gate', 'gate', 'gate']);
});
