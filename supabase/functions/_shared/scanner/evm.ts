// EVM chain adapter (Ethereum, BSC, Base, Arbitrum, Polygon, Optimism).
//
// Security facts come from two independent reads each: the contract itself
// (storage slots + bytecode selectors over free public RPC) and GoPlus; taxes
// and honeypot from GoPlus and honeypot.is's buy/sell simulation. GoPlus
// answers "" (blank) for fields it could not determine (seen on proxies:
// AAVE, USDC, PAXG) — blank becomes `unknown`, never `false`.
import { crossCheckBool, crossCheckNumber, type Field, lostReason, ok, type SourceRef, unknown, usable } from './field.ts';
import type { ScanContext } from './http.ts';
import { applyLabel, buildConcentration, fetchNansenLabels, type Holder, round } from './holders.ts';
import { quoteReason, sellImpact } from './solana.ts';
import { exchangeOf, issuerExchangeOf } from './exchange-wallets.ts';
import { sourcifyCapabilities } from './sourcify.ts';
import type { ChainAdapter, ChainFacts } from './types.ts';

interface EvmChain {
  name: string;
  goplus: string;
  cg: string;
  nansen: string;
  gecko: string;
  kyber: string;
  honeypot: boolean;
  ethplorer: boolean;
  usdc: string;
  usdcDecimals?: number; // 6 unless said: Binance-Peg USDC on BNB Chain has 18
  rpcs: Array<{ name: string; url: string }>;
}

// RPC endpoints verified 2026-09-24. bsc.drpc.org was ~150k blocks behind: last for BSC.
export const EVM_CHAINS: Record<string, EvmChain> = {
  '0x1': { name: 'Ethereum', goplus: '1', cg: 'ethereum', nansen: 'ethereum', gecko: 'eth', kyber: 'ethereum', honeypot: true, ethplorer: true, usdc: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48', rpcs: [{ name: 'publicnode', url: 'https://ethereum-rpc.publicnode.com' }, { name: 'drpc', url: 'https://eth.drpc.org' }, { name: '1rpc', url: 'https://1rpc.io/eth' }] },
  '0x38': { name: 'BSC', goplus: '56', cg: 'binance-smart-chain', nansen: 'bnb', gecko: 'bsc', kyber: 'bsc', honeypot: true, ethplorer: false, usdc: '0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d', usdcDecimals: 18, rpcs: [{ name: 'publicnode', url: 'https://bsc-rpc.publicnode.com' }, { name: '1rpc', url: 'https://1rpc.io/bnb' }, { name: 'drpc', url: 'https://bsc.drpc.org' }] },
  '0x2105': { name: 'Base', goplus: '8453', cg: 'base', nansen: 'base', gecko: 'base', kyber: 'base', honeypot: true, ethplorer: false, usdc: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913', rpcs: [{ name: 'publicnode', url: 'https://base-rpc.publicnode.com' }, { name: 'base', url: 'https://mainnet.base.org' }, { name: 'drpc', url: 'https://base.drpc.org' }] },
  '0xa4b1': { name: 'Arbitrum', goplus: '42161', cg: 'arbitrum-one', nansen: 'arbitrum', gecko: 'arbitrum', kyber: 'arbitrum', honeypot: false, ethplorer: false, usdc: '0xaf88d065e77c8cC2239327C5EDb3A432268e5831', rpcs: [{ name: 'publicnode', url: 'https://arbitrum-one-rpc.publicnode.com' }, { name: 'arbitrum', url: 'https://arb1.arbitrum.io/rpc' }, { name: 'drpc', url: 'https://arbitrum.drpc.org' }] },
  '0x89': { name: 'Polygon', goplus: '137', cg: 'polygon-pos', nansen: 'polygon', gecko: 'polygon_pos', kyber: 'polygon', honeypot: false, ethplorer: false, usdc: '0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359', rpcs: [{ name: 'publicnode', url: 'https://polygon-bor-rpc.publicnode.com' }, { name: 'drpc', url: 'https://polygon.drpc.org' }] },
  '0xa': { name: 'Optimism', goplus: '10', cg: 'optimistic-ethereum', nansen: 'optimism', gecko: 'optimism', kyber: 'optimism', honeypot: false, ethplorer: false, usdc: '0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85', rpcs: [{ name: 'publicnode', url: 'https://optimism-rpc.publicnode.com' }, { name: 'optimism', url: 'https://mainnet.optimism.io' }] },
};

const SLOTS = {
  eip1967_impl: '0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc',
  eip1967_beacon: '0xa3f0ad74e5423aebfd80d3ef4346578335a9a72aeaee59ff6cb3582b35133d50',
  eip1822_proxiable: '0xc5f16f0fcc639fa48a6947836d9850f504798523bf8c9a3a87d5876cf622bcf7',
  zos_impl: '0x7050c9e0f4ca769c69bd3a8ef740bc37934f8e2c036e5a723fd8ee048ed3f8c3',
};
// 4-byte selectors (keccak256, computed 2026-09-24). Matched as PUSH4 operands (0x63 + selector).
const SEL = {
  mint: ['40c10f19', 'a0712d68', 'cc872b66', '827f32c0'], // mint(address,uint256), mint(uint256), issue(uint256), generateTokens(address,uint256) (MiniMe / Aragon)
  pause: ['8456cb59', '5c975abb'], // pause(), paused()
  blacklist: ['f9f92be4', '404e5129', 'fe575a87', '44337ea1', 'dbac26e9', '0ecb93c0', 'e47d6060', '153b0d1e', '16c02129'],
};
// MiniMe tokens (Aragon DAOs: LDO, ANT...) mint through generateTokens, callable only by controller(). Function + live controller is
// direct on-chain proof the mint authority is active; a zero controller proves nobody can mint (2026-10-27: GoPlus read LDO as not mintable).
const MINIME = { generateTokens: '827f32c0', controller: 'f77c4791' };
// Voting locks, checked by hand on the explorer (never by the contract's own name: anybody can call a contract "vote-escrowed").
const VOTE_LOCKS: Record<string, string> = {
  '0x2105:0xebf418fe2512e7e6bd9b87a8f0f294acdc67e6b4': 'voting lock (Aerodrome veAERO)',
  '0x1:0x5f3b5dfeb7b28cdbd7faba78963ee202a494e2a2': 'voting lock (Curve veCRV)',
};
// Project treasuries with a public name tag on the explorer, checked by hand 2026-12-27. Only these can get the gentler treasury limit.
const TREASURIES: Record<string, string> = {
  '0x1:0x677fd4ed8ae623f2f625deb2d64f2070e46ca1a1': 'Ondo Finance treasury', // etherscan: "Ondo Finance: Multisig 2"
  '0x1:0x78605df79524164911c144801f41e9811b7db73d': 'Mantle treasury', // etherscan: "Mantle: Treasury"
};
// Bridges and shared pool contracts, checked by hand 2026-12-28 (verified source name on Sourcify, quoted after each). Tokens in a
// bridge live on another network, and one pool contract holds every pool's tokens: neither is a holder (MOG's "largest holder", 29.5%,
// was the Base bridge). Never by the contract's own name alone.
const SHARED_CONTRACTS: Record<string, { name: string; category: 'bridge' | 'dex_pool' }> = {
  '0x1:0x3154cf16ccdb4c6d922629664174b904d80f2c35': { name: 'Base bridge', category: 'bridge' }, // Base L1StandardBridge ("L1ChugSplashProxy")
  '0x1:0x3ee18b2214aff97000d974cf647e7c347e8fa585': { name: 'Wormhole bridge', category: 'bridge' }, // "TokenBridge" -> "BridgeImplementation"
  '0x1:0x000000000004444c5dc75cb358380d2e3de08a90': { name: 'Uniswap v4 pools', category: 'dex_pool' }, // "PoolManager"
  '0x2105:0x498581ff718922c3f8e6a244956af099b2652b2b': { name: 'Uniswap v4 pools', category: 'dex_pool' }, // "PoolManager"
};
// 0x…0001 is tagged "Burn" on Etherscan: SafeMoon's 71% there read as "one wallet we could not identify".
const DEAD = new Set(['0x0000000000000000000000000000000000000000', '0x000000000000000000000000000000000000dead', '0x0000000000000000000000000000000000000001']);

// Decode instruction boundaries so PUSH operands (constants, addresses, metadata) are not mistaken for opcodes.
export function hasDelegatecall(hex: string): boolean {
  const h = hex.startsWith('0x') ? hex.slice(2) : hex;
  for (let i = 0; i + 1 < h.length;) {
    const op = parseInt(h.slice(i, i + 2), 16);
    if (op === 0xf4) return true;
    if (op === 0xfe) return false; // INVALID: end of executable code, metadata follows
    i += 2 + (op >= 0x60 && op <= 0x7f ? (op - 0x5f) * 2 : 0);
  }
  return false;
}

// Whether "a function is NOT there" can corroborate. A missing selector plus a GoPlus "0" is two weak negatives:
// custom-named functions, role-gated mints and unresolved delegation all read as "absent" (GoPlus was wrong 4 of 11 times
// against verified source). Until a source that shows verified contract code is added, a negative is an observation only.
export const ABSENCE_CORROBORATES = false;
const capability = (f: Field<boolean>): Field<boolean> =>
  f.status === 'ok' && f.value === false && !ABSENCE_CORROBORATES
    ? { ...f, confidence: 'medium', corroborated: false, detail: `${f.detail ?? ''} No known function found is not proof of absence (custom names, role-gated mints, unresolved delegation), so this earns no score points and supports no supply-growth conclusion.`.trim() }
    : f;

/**
 * Combine the three readings of one capability (mint / pause / blacklist): our bytecode selectors, GoPlus, and Sourcify's
 * verified ABI. Verified source is the affirmative evidence: with it, "absent" is corroborated when at least one other
 * reading agrees; without it, the weak-negative rule applies.
 */
export function withSourcify(sel: Field<boolean>, gp: Field<boolean>, sf: Field<boolean>, label: string): Field<boolean> {
  if (!usable(sf)) {
    const c = capability(crossCheckBool(sel, gp, label));
    const lost = c.lost ?? lostReason(sf);   // verified source that did not answer could still have settled it
    return lost && c.corroborated !== true ? { ...c, lost } : c;
  }
  const votes = [sel, gp].filter((v) => usable(v));
  const sources = [...sel.sources, ...gp.sources, ...sf.sources].map((x) => x);
  const others = (v: boolean) => votes.filter((x) => x.value === v);
  if (sf.value === true) {
    const corroboratedBy = others(true).length > 0;
    const silent = [sel, gp].filter((v) => usable(v) && v.value === false).map((v) => v.sources[0]?.source);
    return { value: true, status: 'ok', confidence: corroboratedBy ? 'high' : 'medium', corroborated: corroboratedBy, unit: 'bool', detail: `${sf.detail}. A matching function name is not proof the authority is active${silent.length ? `; ${silent.join(' and ')} did not report it` : ''}`, sources };
  }
  // Sourcify says absent.
  if (usable(sel) && sel.value === true) {
    return { value: false, status: 'disputed', reason: 'sources_disagree', confidence: 'low', corroborated: false, unit: 'bool', detail: `${label}: the bytecode contains a ${label} selector but the verified ABI lists no such function`, sources };
  }
  if (others(false).length > 0) {
    const dissent = others(true).length ? ' (GoPlus reported it present; verified source and bytecode do not)' : '';
    return { value: false, status: 'ok', confidence: 'high', corroborated: true, unit: 'bool', detail: `${sf.detail}; agrees with ${others(false).map((v) => v.sources[0]?.source).join(' + ')}${dissent}`, sources };
  }
  if (usable(gp) && gp.value === true) {
    return { value: false, status: 'disputed', reason: 'sources_disagree', confidence: 'low', corroborated: false, unit: 'bool', detail: `${label}: verified source lists no such function but GoPlus reports it present`, sources };
  }
  const lost = lostReason(sel, gp);
  return { value: false, status: 'ok', confidence: 'medium', corroborated: false, unit: 'bool', detail: `${sf.detail}; no second reading available`, sources, ...(lost ? { lost } : {}) };
}

const zeroAddr = (hex: string | null | undefined) => !hex || /^0x0*$/.test(hex);
const addrFromWord = (hex: string) => '0x' + hex.slice(-40).toLowerCase();

let goplusToken: { token: string; exp: number } | null = null;
export async function goplusAuth(ctx: ScanContext): Promise<Record<string, string>> {
  const key = Deno.env.get('GOPLUS_APP_KEY');
  const secret = Deno.env.get('GOPLUS_APP_SECRET');
  if (!key || !secret) return {};
  if (goplusToken && goplusToken.exp > Date.now()) return { Authorization: goplusToken.token };
  const time = Math.floor(Date.now() / 1000);
  const h = new Uint8Array(await crypto.subtle.digest('SHA-1', new TextEncoder().encode(`${key}${time}${secret}`)));
  const sign = [...h].map((b) => b.toString(16).padStart(2, '0')).join('');
  const r = await ctx.fetchJson('goplus_auth', 'https://api.gopluslabs.io/api/v1/token', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ app_key: key, time, sign }), retries: 1 });
  const t = r.ok ? r.data?.result?.access_token : null;
  if (!t) return {}; // keyless endpoint still works, just rate-limited
  goplusToken = { token: t.startsWith('Bearer ') ? t : `Bearer ${t}`, exp: Date.now() + Math.max(60, (r.data.result.expires_in ?? 3600) - 60) * 1000 };
  return { Authorization: goplusToken.token };
}

/** Names a holder we know for certain (burn address, voting lock, bridge, shared pool, treasury, exchange wallet: lists checked by hand).
 *  True when it was named. Shared by the scan and by the site chat's holder answer (holder-list.ts). */
export function nameKnownHolder(h: Holder, chainId: string, sym: string | null, cgId: string | null): boolean {
  if (DEAD.has(h.address)) {
    h.category = 'burn';
    h.category_confidence = 'high';
    h.label = 'burn address';
    h.label_source = 'onchain';
    return true;
  }
  const lock = VOTE_LOCKS[`${chainId}:${h.address}`];
  if (lock) { // tokens locked by thousands of voters: not one holder (AERO scored 6 in Tokenomics for it)
    h.category = 'lock_or_vesting';
    h.category_confidence = 'high';
    h.label = lock;
    h.label_source = 'vote_lock_list';
    return true;
  }
  const shared = SHARED_CONTRACTS[`${chainId}:${h.address}`];
  if (shared) {
    h.category = shared.category;
    h.category_confidence = 'high';
    h.label = shared.name;
    h.label_source = 'shared_contract_list';
    return true;
  }
  const treasury = TREASURIES[`${chainId}:${h.address}`];
  if (treasury) {
    h.category = 'project_controlled';
    h.category_confidence = 'high';
    h.label = treasury;
    h.label_source = 'treasury_list';
    return true;
  }
  const own = issuerExchangeOf(h.address, sym, cgId);
  if (own) {
    h.category = 'project_controlled';
    h.category_confidence = 'high';
    h.label = `${own}, the exchange that issued this token`;
    h.label_source = 'issuer_exchange';
    return true;
  }
  const ex = exchangeOf(h.address, sym, cgId);
  if (ex) {
    h.category = 'cex';
    h.category_confidence = 'high';
    h.label = `${ex} (published wallet)`;
    h.label_source = 'exchange_list';
    return true;
  }
  return false;
}

export const evmAdapter: ChainAdapter = {
  family: 'evm',
  cgPlatform: (c) => EVM_CHAINS[c]?.cg ?? null,
  nansenChain: (c) => EVM_CHAINS[c]?.nansen ?? null,

  async collect(ctx, address, market, chainId): Promise<ChainFacts> {
    const chain = EVM_CHAINS[chainId];
    const a = address.toLowerCase();
    const rpc = (method: string, params: unknown[]) => ctx.rpc<string>(`evm_rpc_${chain.goplus}`, chain.rpcs, method, params);
    const call = (data: string) => rpc('eth_call', [{ to: a, data }, 'latest']);

    // ---- on-chain reads
    const [dec, ts, own, getOwn, code, ...slots] = await Promise.all([
      call('0x313ce567'),
      call('0x18160ddd'),
      call('0x8da5cb5b'),
      call('0x893d20e8'),
      rpc('eth_getCode', [a, 'latest']),
      ...Object.values(SLOTS).map((s) => rpc('eth_getStorageAt', [a, s, 'latest'])),
    ]);
    const slotVals: Record<string, any> = Object.fromEntries(Object.keys(SLOTS).map((k, i) => [k, slots[i]]));
    const refOf = (r: any, excerpt: Record<string, unknown>): SourceRef => ({ ...r.ref, raw_excerpt: excerpt });

    // decimals feed every raw-to-token conversion (supply, holder balances): read from two operators, and a
    // disagreement leaves decimals unknown (Codex round 2, finding 2: a shared wrong decimals corroborated a wrong supply).
    const decFrom = (r: typeof dec): Field<number> => {
      const n = r.ok && r.data && r.data !== '0x' ? parseInt(r.data, 16) : null;
      return n !== null && Number.isInteger(n) && n <= 36 ? ok(n, refOf(r, { decimals: r.data }), { unit: 'decimals', confidence: 'high' }) : unknown(r.ok ? 'no_data' : r.reason, r.ok ? 'decimals() returned nothing' : r.detail, [r.ref]);
    };
    const dec2 = dec.ok ? await ctx.rpc<string>(`evm_rpc_${chain.goplus}`, chain.rpcs.filter((r) => `evm_rpc_${chain.goplus}:${r.name}` !== dec.ref.source), 'eth_call', [{ to: a, data: '0x313ce567' }, 'latest']) : dec;
    const decF: Field<number> = crossCheckNumber(decFrom(dec), decFrom(dec2), { absTolerance: 0, unit: 'decimals', label: 'decimals (two RPC operators)' });
    const decimals: number | null = usable(decF) ? decF.value : null;
    const totalFrom = (r: typeof ts): Field<number> =>
      r.ok && r.data && r.data !== '0x' && decimals !== null
        ? ok(Number(BigInt(r.data)) / 10 ** decimals, refOf(r, { totalSupply_raw: BigInt(r.data).toString(), decimals }), { unit: 'tokens', decimals, scope: 'chain', confidence: 'medium' })
        : unknown(r.ok ? (decimals === null ? 'missing_input' : 'no_data') : r.reason, r.ok ? 'totalSupply() or decimals unavailable' : r.detail, [r.ref], { unit: 'tokens', scope: 'chain' });
    // Second, independent read of totalSupply from a DIFFERENT RPC operator (Codex review finding 2).
    const ts2 = ts.ok
      ? await ctx.rpc<string>(`evm_rpc_${chain.goplus}`, chain.rpcs.filter((r) => `evm_rpc_${chain.goplus}:${r.name}` !== ts.ref.source), 'eth_call', [{ to: a, data: '0x18160ddd' }, 'latest'])
      : ts;
    const totalRaw: Field<number> = crossCheckNumber(totalFrom(ts), totalFrom(ts2), { tolerance: 0.001, unit: 'tokens', label: 'totalSupply (two RPC operators)' });
    // Supply is only corroborated when the decimals it was scaled by are too.
    const total: Field<number> = decF.corroborated === true ? totalRaw : { ...totalRaw, corroborated: false, detail: `${totalRaw.detail ?? ''} decimals not corroborated by a second operator`.trim() };

    // Proxy: any standard implementation/beacon slot set.
    const slotSet = Object.entries(slotVals).filter(([, r]) => r.ok && r.data && !zeroAddr(r.data));
    const slotsOk = Object.values(slotVals).every((r) => r.ok);
    const slotAddr = (k: string): string | null => (slotVals[k].ok && slotVals[k].data && !zeroAddr(slotVals[k].data) ? addrFromWord(slotVals[k].data) : null);
    const implAddr = slotAddr('eip1967_impl') ?? slotAddr('zos_impl') ?? slotAddr('eip1822_proxiable');
    const proxyOnchain: Field<boolean> = slotsOk || slotSet.length
      ? ok(slotSet.length > 0, refOf(slotVals.eip1967_impl, { slots_set: slotSet.map(([k]) => k), implementation: implAddr }), { unit: 'bool', detail: 'EIP-1967 / EIP-1822 / beacon / OpenZeppelin-legacy slots' })
      : unknown('provider_failed', 'storage reads failed', [slotVals.eip1967_impl.ref], { unit: 'bool' });

    // Bytecode (token + every implementation it delegates to) for selector checks. Absence of a selector only
    // means something when the WHOLE code path was read, so every step that fails is recorded (Codex review
    // 2026-09-25, finding 1): incomplete inspection can prove a capability present, never absent.
    const problems: string[] = [];
    const failedSlots = Object.keys(SLOTS).filter((k) => !slotVals[k].ok);
    if (failedSlots.length) problems.push(`proxy slot reads failed (${failedSlots.join(', ')}): a proxy cannot be ruled out`);
    if (!code.ok) problems.push(`token bytecode unavailable (${code.reason})`);
    let bytecode = code.ok ? String(code.data ?? '') : '';
    if (code.ok && bytecode.length <= 2) problems.push('token has no bytecode');
    const impls: Array<{ kind: string; addr: string }> = [];
    if (implAddr) impls.push({ kind: slotAddr('eip1967_impl') ? 'eip1967' : slotAddr('zos_impl') ? 'openzeppelin_legacy' : 'eip1822', addr: implAddr });
    const clone = /^0x363d3d373d3d3d363d73([0-9a-f]{40})5af43d82803e903d91602b57fd5bf3/i.exec(bytecode); // EIP-1167 minimal proxy
    if (clone) impls.push({ kind: 'eip1167_clone', addr: '0x' + clone[1].toLowerCase() });
    const beaconAddr = slotAddr('eip1967_beacon');
    if (beaconAddr) {
      const bi = await rpc('eth_call', [{ to: beaconAddr, data: '0x5c60da1b' }, 'latest']); // implementation()
      if (bi.ok && bi.data && bi.data !== '0x' && !zeroAddr(bi.data)) impls.push({ kind: 'beacon', addr: addrFromWord(bi.data) });
      else problems.push('beacon implementation() could not be resolved');
    }
    const implReads = await Promise.all(impls.map((i) => rpc('eth_getCode', [i.addr, 'latest'])));
    const codeRef: SourceRef = { ...code.ref, raw_excerpt: { implementations: impls.map((i, n) => ({ kind: i.kind, address: i.addr, code_read: implReads[n].ok })) } };
    impls.forEach((i, n) => {
      const r = implReads[n];
      if (r.ok && String(r.data ?? '').length > 2) bytecode += String(r.data);
      else problems.push(`${i.kind} implementation bytecode unavailable (${i.addr})`);
    });
    // A small contract that delegates (DELEGATECALL 0xf4) but matched no standard proxy pattern is an unrecognised proxy.
    if (code.ok && !impls.length && bytecode.length < 3000 && hasDelegatecall(bytecode)) problems.push('small contract with DELEGATECALL but no recognised proxy slot: possible unrecognised proxy');
    const inspectionComplete = problems.length === 0;
    const has = (sels: string[]) => sels.some((s) => bytecode.includes('63' + s));
    const selField = (sels: string[], label: string): Field<boolean> => {
      if (!code.ok) return unknown(code.reason, 'bytecode unavailable', [code.ref], { unit: 'bool' });
      const matched = sels.filter((s) => bytecode.includes('63' + s));
      const ref: SourceRef = { ...codeRef, raw_excerpt: { ...codeRef.raw_excerpt, matched, inspection_problems: problems } };
      if (matched.length) return ok(true, ref, { unit: 'bool', confidence: 'medium', detail: `${label}: function selector present in bytecode (a present function may still be role-gated or disabled)` });
      if (!inspectionComplete) return unknown('no_data', `${label}: not found in the bytecode that was read, but inspection was incomplete (${problems.join('; ')}), so absence is not established`, [ref], { unit: 'bool' });
      return ok(false, ref, { unit: 'bool', confidence: 'medium', detail: `${label}: none of the known function selectors is in the complete bytecode (token${impls.length ? ' + implementation' : ''}); a differently named function would not be caught, so this needs a second source` });
    };

    // MiniMe mint authority: the controller is read through a different RPC operator than the bytecode, so the verdict rests on two
    // operators' readings of the chain (the code and the key holder), not on one provider's interpretation.
    let miniMeMint: Field<boolean> | null = null;
    if (code.ok && has([MINIME.generateTokens]) && has([MINIME.controller])) {
      const others = chain.rpcs.filter((r) => `evm_rpc_${chain.goplus}:${r.name}` !== code.ref.source);
      const ctl = await ctx.rpc<string>(`evm_rpc_${chain.goplus}`, others.length ? others : chain.rpcs, 'eth_call', [{ to: a, data: '0x' + MINIME.controller }, 'latest']);
      if (ctl.ok && ctl.data && ctl.data !== '0x' && ctl.ref.source !== code.ref.source) {
        const controller = addrFromWord(ctl.data);
        const live = !DEAD.has(controller);
        const ctlRef: SourceRef = { ...ctl.ref, raw_excerpt: { controller } };
        const codeSel: SourceRef = { ...codeRef, raw_excerpt: { ...codeRef.raw_excerpt, matched: [MINIME.generateTokens, MINIME.controller] } };
        miniMeMint = {
          value: live, status: 'ok', confidence: 'high', corroborated: true, unit: 'bool',
          detail: live
            ? `MiniMe token: generateTokens(address,uint256) is in the bytecode and controller() is ${controller}: the controller can create new tokens (for an Aragon DAO, through a governance vote)`
            : 'MiniMe token: generateTokens(address,uint256) is in the bytecode but controller() is the zero address, so nobody can call it',
          sources: [{ ...codeSel, value: live }, { ...ctlRef, value: live }],
        };
      }
    }

    // Owner: owner() or getOwner(); zero/dead = renounced.
    const ownerHex = own.ok && own.data && own.data !== '0x' ? own.data : getOwn.ok && getOwn.data && getOwn.data !== '0x' ? getOwn.data : null;
    const ownerOnchain: Field<string> = ownerHex
      ? ok(addrFromWord(ownerHex), refOf(own.ok && own.data !== '0x' ? own : getOwn, { owner: addrFromWord(ownerHex) }), { unit: 'address', confidence: 'medium' })
      : own.ok || getOwn.ok
      ? unknown('no_data', 'contract exposes no owner()/getOwner() (may use role-based access)', [own.ref], { unit: 'address' })
      : unknown(own.reason, own.detail, [own.ref], { unit: 'address' });

    // ---- GoPlus
    const gp = await ctx.fetchJson('goplus', `https://api.gopluslabs.io/api/v1/token_security/${chain.goplus}?contract_addresses=${a}`, { headers: await goplusAuth(ctx), retries: 2 });
    const g = gp.ok && gp.data?.code === 1 ? gp.data.result?.[a] : null;
    const gpRef: SourceRef = { ...gp.ref, raw_excerpt: g ? { is_proxy: g.is_proxy, is_mintable: g.is_mintable, transfer_pausable: g.transfer_pausable, is_blacklisted: g.is_blacklisted, owner_address: g.owner_address, is_open_source: g.is_open_source, hidden_owner: g.hidden_owner, can_take_back_ownership: g.can_take_back_ownership, slippage_modifiable: g.slippage_modifiable, buy_tax: g.buy_tax, sell_tax: g.sell_tax, transfer_tax: g.transfer_tax, is_honeypot: g.is_honeypot, holder_count: g.holder_count } : { code: gp.ok ? gp.data?.code : undefined } };
    const gpMiss = (label: string, unit = 'bool') => unknown<any>(gp.ok ? (g ? 'no_data' : 'not_found') : gp.reason, `GoPlus: no ${label}`, [gpRef], { unit });
    const gpBool = (v: unknown, label: string): Field<boolean> => (v === '1' ? ok(true, gpRef, { unit: 'bool' }) : v === '0' ? ok(false, gpRef, { unit: 'bool' }) : gpMiss(label));
    const gpPct = (v: unknown, label: string): Field<number> => (typeof v === 'string' && v !== '' && Number.isFinite(Number(v)) ? ok(round(Number(v) * 100, 3), gpRef, { unit: 'pct' }) : gpMiss(label, 'pct'));

    // ---- Sourcify: verified source -> what the contract (and each implementation) can actually do
    const sfCaps = await sourcifyCapabilities(ctx, chain.goplus, a, impls.map((i) => i.addr), problems);

    // ---- honeypot.is (buy/sell simulation)
    let hpBuy: Field<number>, hpSell: Field<number>, hpTransfer: Field<number>, hpFlag: Field<boolean>;
    let hpSold: boolean | null = null;
    if (chain.honeypot) {
      const hp = await ctx.fetchJson('honeypot_is', `https://api.honeypot.is/v2/IsHoneypot?address=${a}&chainID=${chain.goplus}`, { retries: 1, timeoutMs: 15_000, excerpt: (d) => ({ simulationSuccess: d.simulationSuccess, isHoneypot: d.honeypotResult?.isHoneypot, honeypotReason: d.honeypotResult?.honeypotReason, simulationResult: d.simulationResult, flags: d.summary?.flags, holderAnalysis: d.holderAnalysis ? { holders: d.holderAnalysis.holders, failed: d.holderAnalysis.failed } : undefined }) });
      const sim = hp.ok && hp.data?.simulationSuccess ? hp.data.simulationResult : null;
      const hpN = (v: unknown, label: string): Field<number> => (sim && typeof v === 'number' ? ok(round(v, 3), hp.ref, { unit: 'pct' }) : unknown(hp.ok ? 'no_data' : hp.reason, `honeypot.is: ${label} not simulated`, [hp.ref], { unit: 'pct' }));
      hpBuy = hpN(sim?.buyTax, 'buy tax');
      hpSell = hpN(sim?.sellTax, 'sell tax');
      hpTransfer = hpN(sim?.transferTax, 'transfer tax');
      hpSold = hp.ok ? testSaleWorked(hp.data) : null;
      hpFlag = hp.ok ? honeypotIsVerdict(hp.data, hp.ref) : unknown(hp.reason, 'honeypot.is gave no verdict', [hp.ref], { unit: 'bool' });
    } else {
      hpBuy = hpSell = hpTransfer = unknown('not_supported_on_chain', `honeypot.is does not cover ${chain.name}`, [], { unit: 'pct' });
      hpFlag = unknown('not_supported_on_chain', `honeypot.is does not cover ${chain.name}`, [], { unit: 'bool' });
    }

    // ---- holders. Primary list: Chainbase (top 100, raw balances) > Ethplorer (Ethereum, 20) > GoPlus (10).
    // The second top-10 reading always comes from a different provider (Ethplorer, GoPlus, or Nansen raw amounts).
    const nl = await fetchNansenLabels(ctx, chain.nansen, a);
    const gpHolders: Holder[] | null = g?.holders?.length && usable(total)
      ? g.holders.map((h: any) => ({ address: String(h.address).toLowerCase(), amount: Number(h.balance), pct: round((Number(h.balance) / total.value) * 100), category: 'unknown' as const, label: h.tag || null, label_source: h.tag ? 'goplus' : undefined, _contract: h.is_contract === 1, _locked: h.is_locked === 1 }))
      : null;
    const fromRaw = (addr: string, raw: string): Holder => {
      const amount = Number(BigInt(raw)) / 10 ** (decimals as number);
      return { address: addr.toLowerCase(), amount, pct: round((amount / (total.value as number)) * 100), category: 'unknown' };
    };
    let cbHolders: Holder[] | null = null;
    let cbRef: SourceRef | null = null;
    let cbCount: Field<number> = unknown('provider_failed', 'CHAINBASE_API_KEY not configured', [], { unit: 'holders' });
    const cbKey = Deno.env.get('CHAINBASE_API_KEY');
    if (cbKey && usable(total) && decimals !== null) {
      const cb = await ctx.fetchJson('chainbase', `https://api.chainbase.online/v1/token/top-holders?chain_id=${chain.goplus}&contract_address=${a}&page=1&limit=100`, {
        headers: { 'x-api-key': cbKey, Accept: 'application/json' },
        retries: 2,
        excerpt: (d) => ({ code: d.code, count: d.count, holders: Array.isArray(d.data) ? d.data.length : null }),
      });
      if (cb.ok && cb.data?.code === 0 && Array.isArray(cb.data.data) && cb.data.data.length) {
        cbRef = cb.ref;
        cbHolders = cb.data.data.filter((h: any) => h.wallet_address && h.original_amount).map((h: any) => fromRaw(h.wallet_address, h.original_amount));
        if (typeof cb.data.count === 'number' && cb.data.count > 0) cbCount = ok(cb.data.count, cb.ref, { unit: 'holders' });
      } else {
        cbCount = unknown(cb.ok ? 'no_data' : cb.reason, cb.ok ? `Chainbase code ${cb.data?.code}: ${cb.data?.message ?? ''}` : cb.detail, [cb.ref], { unit: 'holders' });
      }
    }
    let epHolders: Holder[] | null = null;
    let epRef: SourceRef | null = null;
    if (chain.ethplorer && usable(total) && decimals !== null) {
      const ep = await ctx.fetchJson('ethplorer', `https://api.ethplorer.io/getTopTokenHolders/${a}?apiKey=freekey&limit=20`, { retries: 1 });
      if (ep.ok && Array.isArray(ep.data?.holders) && ep.data.holders.length) {
        epHolders = ep.data.holders.map((h: any) => fromRaw(h.address, h.rawBalance));
        epRef = { ...ep.ref, raw_excerpt: { holders: ep.data.holders.length } };
      }
    }
    const top10Of = (hs: Holder[] | null, ref: SourceRef | null): Field<number> | null =>
      hs && hs.length >= 10 && ref ? ok(round(hs.slice(0, 10).reduce((x, h) => x + h.pct, 0)), ref, { unit: 'pct' }) : null;
    const nansenTop10: Field<number> | null = nl.ref && nl.amounts.length >= 10 && usable(total)
      ? ok(round((nl.amounts.slice(0, 10).reduce((x, y) => x + y, 0) / total.value) * 100), nl.ref, { unit: 'pct' })
      : null;
    let primary: Holder[] | null;
    let primaryRef: SourceRef[];
    let maxListed: number;
    let secondTop10: Field<number> | null;
    if (cbHolders?.length) {
      primary = cbHolders;
      primaryRef = [cbRef!, total.sources[0]];
      maxListed = 100;
      secondTop10 = top10Of(epHolders, epRef) ?? top10Of(gpHolders, gpRef) ?? nansenTop10;
    } else if (epHolders?.length) {
      primary = epHolders;
      primaryRef = [epRef!, total.sources[0]];
      maxListed = 20;
      secondTop10 = top10Of(gpHolders, gpRef) ?? nansenTop10;
    } else {
      primary = gpHolders;
      primaryRef = [gpRef];
      maxListed = 10;
      secondTop10 = nansenTop10;
    }
    const secondTop10F: Field<number> = secondTop10 ?? unknown('no_data', 'no second holder source on this chain', [], { unit: 'pct' });
    if (primary) {
      const gpBy = new Map((gpHolders ?? []).map((h: any) => [h.address, h]));
      const sym = market?.symbol && usable(market.symbol) ? String(market.symbol.value) : null;
      const cgId = market?.coingecko_id && usable(market.coingecko_id) ? String(market.coingecko_id.value) : null;
      for (const h of primary) {
        if (nameKnownHolder(h, chainId, sym, cgId)) continue;
        const gh: any = gpBy.get(h.address);
        if (gh?._locked) {
          h.category = 'lock_or_vesting';
          h.category_confidence = 'medium';
          h.label = gh.label || 'locked (GoPlus)';
          h.label_source = 'goplus';
        } else if (gh?.label) applyLabel(h, gh.label, 'goplus');
        applyLabel(h, nl.labels.get(h.address), 'nansen');
        if (h.category === 'unknown' && gh?._contract) {
          h.category = 'contract';
          h.category_confidence = 'low';
        }
      }
      // Wallet or contract? GoPlus says so only for its own top ten. A Safe is a contract a few people sign for, so it stays a wallet:
      // otherwise parking the supply in a multisig would hide who controls it.
      const open = [...primary].sort((x, y) => y.pct - x.pct).slice(0, 20).filter((h) => h.pct >= 0.5 && (h.category === 'unknown' || (h.category === 'contract' && h.category_confidence === 'low')));
      await Promise.all(open.map(async (h) => {
        const code = await rpc('eth_getCode', [h.address, 'latest']);
        if (!code.ok || typeof code.data !== 'string') { if (h.category === 'unknown') h.unchecked = true; return; } // nobody said wallet or contract
        const hex = code.data.toLowerCase();
        if (hex === '0x' || hex.startsWith('0xef0100')) { h.category = 'unknown'; return; } // a plain wallet, or one with a delegate (EIP-7702)
        if (hex.length < 700) {
          const t = await rpc('eth_call', [{ to: h.address, data: '0xe75235b8' }, 'latest']); // Safe: getThreshold()
          const n = t.ok && typeof t.data === 'string' && t.data.length === 66 ? parseInt(t.data, 16) : 0;
          if (n >= 1 && n <= 100) {
            h.category = 'project_controlled';
            h.category_confidence = 'medium';
            h.label = `multisig wallet (${n} signature${n > 1 ? 's' : ''} needed)`;
            h.label_source = 'onchain';
            return;
          }
        }
        h.category = 'contract';
        h.category_confidence = 'medium';
      }));
      for (const h of primary as any[]) {
        delete h._contract;
        delete h._locked;
      }
    }
    // Holder counts differ by method (dust, contracts); 5% tolerance.
    const holderCount = crossCheckNumber(g?.holder_count ? ok(Number(g.holder_count), gpRef, { unit: 'holders' }) : gpMiss('holder count', 'holders'), cbCount, { tolerance: 0.05, unit: 'holders', label: 'holder count (GoPlus vs Chainbase)' });
    const conc = buildConcentration({
      holders: primary,
      holdersRef: primaryRef,
      labelRefs: nl.ref ? [nl.ref] : [],
      holdersReason: !usable(total) ? 'missing_input' : gp.ok ? 'no_data' : gp.reason,
      holdersDetail: !usable(total) ? 'on-chain total supply unavailable' : 'no holder list from Chainbase, Ethplorer or GoPlus',
      secondTop10: secondTop10F,
      holderCount,
      maxListed,
    });

    // Burned: balances held by the two standard burn addresses. Burns that call _burn() shrink totalSupply
    // instead and are not visible here, so this is a lower bound on everything ever burned.
    const BURN_ADDRS = ['0x0000000000000000000000000000000000000000', '0x000000000000000000000000000000000000dead', '0x0000000000000000000000000000000000000001'];
    const burnReads = await Promise.all(BURN_ADDRS.map((b) => call('0x70a08231' + b.slice(2).padStart(64, '0'))));
    const burnedSupply: Field<number> = decimals === null
      ? unknown('missing_input', 'needs corroborated decimals to scale balances', [], { unit: 'tokens' })
      : burnReads.every((r) => r.ok && r.data && r.data !== '0x')
      ? ok(burnReads.reduce((sum, r) => sum + Number(BigInt(r.data as string)) / 10 ** decimals, 0), burnReads.map((r, i) => refOf(r, { balanceOf: BURN_ADDRS[i], raw: BigInt(r.data as string).toString() })), {
        unit: 'tokens',
        scope: 'chain',
        confidence: 'medium',
        bound: 'lower',
        detail: 'tokens held by 0x0 and 0x…dEaD; burns that reduce totalSupply are not counted',
      })
      : unknown(burnReads.find((r) => !r.ok)?.reason ?? 'no_data', 'balanceOf() at the burn addresses failed or returned nothing', burnReads.map((r) => r.ref), { unit: 'tokens' });

    // LP lock: share of LP tokens GoPlus reports as locked.
    const lpLocked: Field<number> = g?.lp_holders?.length
      ? ok(round(g.lp_holders.filter((h: any) => h.is_locked === 1).reduce((s: number, h: any) => s + Number(h.percent || 0), 0) * 100, 2), gpRef, { unit: 'pct', confidence: 'low', detail: 'GoPlus LP-holder lock data, single source, covers V2-style LP tokens only' })
      : gpMiss('LP holder data', 'pct');

    return {
      decimals: decF,
      total_supply_onchain: total,
      token_standard: ok('erc20', code.ref),
      mint_authority_active: miniMeMint ?? withSourcify(selField(SEL.mint, 'mint'), gpBool(g?.is_mintable, 'is_mintable'), sfCaps.mint, 'mint'),
      freeze_authority_active: unknown('not_applicable', 'EVM tokens have no freeze authority; see blacklist and pausable', [], { unit: 'bool' }),
      permanent_delegate: unknown('not_applicable', 'Solana-only concept', [], { unit: 'bool' }),
      transfer_hook: unknown('not_applicable', 'Solana-only concept', [], { unit: 'bool' }),
      buy_tax_pct: crossCheckNumber(gpPct(g?.buy_tax, 'buy tax'), hpBuy, { absTolerance: 0.5, unit: 'pct', label: 'buy tax (GoPlus vs honeypot.is)' }),
      sell_tax_pct: crossCheckNumber(gpPct(g?.sell_tax, 'sell tax'), hpSell, { absTolerance: 0.5, unit: 'pct', label: 'sell tax (GoPlus vs honeypot.is)' }),
      transfer_tax_pct: crossCheckNumber(gpPct(g?.transfer_tax, 'transfer tax'), hpTransfer, { absTolerance: 0.5, unit: 'pct', label: 'transfer tax (GoPlus vs honeypot.is)' }),
      honeypot: honeypotAnswer(gpBool(g?.is_honeypot, 'is_honeypot'), hpFlag, hpSold),
      upgradeable_proxy: crossCheckBool(proxyOnchain, gpBool(g?.is_proxy, 'is_proxy'), 'upgradeable proxy'),
      owner_address: crossCheckOwner(ownerOnchain, g?.owner_address, gpRef),
      source_verified: sourceVerified(sfCaps.verified, gpBool(g?.is_open_source, 'is_open_source')),
      owner_functions: g?.hidden_owner === '1' || g?.can_take_back_ownership === '1'
        ? unknown('sources_disagree', 'GoPlus reports a hidden owner or a way to take ownership back', [gpRef, ...sfCaps.owner_functions.sources], { unit: 'bool' })
        : sfCaps.owner_functions,
      hidden_owner: gpBool(g?.hidden_owner, 'hidden_owner'),
      ownership_recoverable: gpBool(g?.can_take_back_ownership, 'can_take_back_ownership'),
      tax_modifiable: gpBool(g?.slippage_modifiable, 'slippage_modifiable'),
      pausable: withSourcify(selField(SEL.pause, 'pause'), gpBool(g?.transfer_pausable, 'transfer_pausable'), sfCaps.pause, 'pause'),
      blacklist: withSourcify(selField(SEL.blacklist, 'blacklist'), gpBool(g?.is_blacklisted, 'is_blacklisted'), sfCaps.blacklist, 'blacklist'),
      ...conc,
      liquidity_locked_pct: lpLocked,
      creator_holding_pct: gpPct(g?.creator_percent, 'creator holding'),
      burned_supply: burnedSupply,
      metadata_update_authority_active: unknown('not_applicable', 'EVM name and symbol are contract code; see upgradeable_proxy and owner', [], { unit: 'bool' }),
    };
  },

  async sellQuotes(ctx, address, decimals, priceUsd, chainId, side = false) {
    const chain = EVM_CHAINS[chainId];
    const quote = async (usd: number) => {
      const amount = BigInt(Math.floor((usd / priceUsd) * 10 ** Math.min(decimals, 18))) * 10n ** BigInt(Math.max(0, decimals - 18));
      const r = await ctx.fetchJson(side ? 'kyberswap_quote_side' : 'kyberswap_quote', `https://aggregator-api.kyberswap.com/${chain.kyber}/api/v1/routes?tokenIn=${address}&tokenOut=${chain.usdc}&amountIn=${amount}`, {
        headers: { 'x-client-id': 'token-health-scan' },
        excerpt: (d) => ({ amountIn: d.data?.routeSummary?.amountIn, amountOut: d.data?.routeSummary?.amountOut }),
      });
      const rs = r.ok ? r.data?.data?.routeSummary : null;
      return rs?.amountOut ? { ok: true as const, rate: Number(rs.amountOut) / 10 ** (chain.usdcDecimals ?? 6) / (Number(amount) / 10 ** decimals), ref: r.ref } : { ok: false as const, reason: quoteReason(r), ref: r.ref };
    };
    return sellImpact(quote, address.toLowerCase() === chain.usdc.toLowerCase(), side ? priceUsd : undefined);
  },
};

function crossCheckOwner(onchain: Field<string>, gpOwner: unknown, gpRef: SourceRef): Field<string> {
  const gpVal = typeof gpOwner === 'string' && gpOwner !== '' ? gpOwner.toLowerCase() : null;
  const sources = [...onchain.sources.map((s) => ({ ...s, value: onchain.value })), { ...gpRef, value: gpVal }];
  if (usable(onchain) && gpVal) {
    return onchain.value === gpVal ? { ...onchain, confidence: 'high', corroborated: true, sources } : { ...onchain, status: 'disputed', reason: 'sources_disagree', confidence: 'low', detail: `owner: on-chain ${onchain.value} vs GoPlus ${gpVal}`, sources };
  }
  return { ...onchain, sources };
}

export function isRenounced(owner: Field<string>): boolean | null {
  if (!usable(owner)) return null;
  return DEAD.has(owner.value);
}

/**
 * Published anywhere = published, so one "yes" settles it. Sourcify not having a contract is not a "no" (it may be verified on
 * the chain's explorer); only GoPlus's explicit "0" says the source is not public.
 */
export function sourceVerified(sf: Field<boolean>, gp: Field<boolean>): Field<boolean> {
  const sources = [...sf.sources, ...gp.sources];
  const yes = [sf, gp].filter((f) => usable(f) && f.value === true);
  if (yes.length) return { ...yes[0], corroborated: yes.length > 1, sources };
  if (usable(gp)) return { ...gp, corroborated: false, sources };
  return { ...sf, sources };
}

/**
 * Nobody controls the contract: ownership was given up, or there never was an owner (no owner() to read, verified code with
 * only standard token functions, not upgradeable). AWARE, 2026-12-27: read as "Unknown" although its code has no owner at all.
 * A role-based or unverified contract stays null.
 */
export function hasNoOwner(c: Pick<ChainFacts, 'owner_address' | 'owner_functions' | 'upgradeable_proxy'>): boolean | null {
  const renounced = isRenounced(c.owner_address);
  if (renounced !== null) return renounced;
  const ownerless = c.owner_address.status === 'unknown' && usable(c.owner_functions) && c.owner_functions.value === false && usable(c.upgradeable_proxy) && c.upgradeable_proxy.value === false;
  return ownerless ? true : null;
}/** Did honeypot.is's simulated sell go through? null: it could not simulate one. */
export function testSaleWorked(d: any): boolean | null {
  const sim = d?.simulationSuccess ? d.simulationResult : null;
  if (!sim) return null;
  return typeof sim.sellTax === 'number' && sim.sellTax < 100 && sim.sellGas != null;
}

/**
 * Is it a honeypot? (Gabriel 2026-12-26) "Yes" needs two sources, or one source plus a test sale that fails. One source alone, while
 * its own test sale worked (AITECH, COAI: a "medium_fail_rate" flag on holder history), stays disputed: the check earns no points and
 * the score is partial, but we do not call the token a scam.
 */
export function honeypotAnswer(gp: Field<boolean>, hp: Field<boolean>, sold: boolean | null): Field<boolean> {
  const merged = crossCheckBool(gp, hp, 'honeypot');
  const yes = [gp, hp].filter((f) => usable(f) && f.value === true).length;
  if (yes !== 1) return merged;
  if (sold === false) return { ...merged, value: true, status: 'ok', reason: undefined, confidence: 'medium', corroborated: false, unit: 'bool', detail: 'one source says honeypot and the test sale fails' };
  return { value: true, status: 'disputed', reason: 'sources_disagree', confidence: 'low', corroborated: false, unit: 'bool', sources: merged.sources, ...(merged.lost ? { lost: merged.lost } : {}),
    detail: sold ? 'one source flags it as a honeypot, but a simulated sale went through' : 'one source flags it as a honeypot; no test sale confirms or denies it' };
}

/**
 * honeypot.is's verdict, read from its own buy/sell simulation (2026-10-28). Its isHoneypot is also raised by a holder-history heuristic:
 * FXS, USDe, SKL, ASTER and AITECH came back isHoneypot=true with a successful simulation that sold at 0% tax, flagged only
 * "low_fail_rate" (FXS: 8 of 444 recent sellers failed, on a $15k Uniswap pool). That disagreed with GoPlus and left Security unscored.
 * A simulated sell that went through, with every flag at most medium severity, is "not a honeypot" (the flag stays in the detail);
 * a sell that did not simulate, a sell tax of 100%, or a high-severity flag keeps honeypot.is's own answer.
 */
export function honeypotIsVerdict(d: any, ref: SourceRef): Field<boolean> {
  const verdict = d?.honeypotResult?.isHoneypot;
  if (typeof verdict !== 'boolean') return unknown('no_data', 'honeypot.is gave no verdict', [ref], { unit: 'bool' });
  if (!verdict) return ok(false, ref, { unit: 'bool' });
  const sim = d?.simulationSuccess ? d.simulationResult : null;
  const sold = testSaleWorked(d) === true;
  const flags: any[] = Array.isArray(d?.summary?.flags) ? d.summary.flags : [];
  const severe = flags.some((f) => !/^(low|medium)$/i.test(String(f?.severity ?? '')));
  if (!sold || severe) return ok(true, ref, { unit: 'bool', detail: String(d?.honeypotResult?.honeypotReason ?? 'honeypot.is: honeypot') });
  const h = d?.holderAnalysis;
  const history = h ? `; ${h.failed} of ${h.holders} recent sellers failed` : '';
  return ok(false, ref, { unit: 'bool', detail: `honeypot.is simulated a sell at ${sim.sellTax}% tax; its holder-history flag (${flags.map((f) => f.flag).join(', ') || 'none'}${history}) is not a block` });
}


