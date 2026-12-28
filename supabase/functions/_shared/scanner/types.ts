// Shared types for the scanner reliability layer.
import type { Field } from './field.ts';
import type { ScanContext } from './http.ts';
import type { ConcentrationFields } from './holders.ts';
import type { MarketData, UnlockData } from './market.ts';
import type { SocialFacts } from './social.ts';
import type { ControlFacts } from './control.ts';
import type { ClassFacts } from './token-class.ts';

/** Everything a chain adapter measures on-chain (or via chain-specific providers). */
export interface ChainFacts extends ConcentrationFields {
  decimals: Field<number>;
  total_supply_onchain: Field<number>;
  token_standard: Field<string>;
  mint_authority_active: Field<boolean>; // Solana mint authority / EVM mintable
  freeze_authority_active: Field<boolean>; // Solana freeze authority (EVM: n/a, see blacklist)
  permanent_delegate: Field<boolean>;
  transfer_hook: Field<boolean>;
  transfer_tax_pct: Field<number>;
  buy_tax_pct: Field<number>;
  sell_tax_pct: Field<number>;
  honeypot: Field<boolean>;
  upgradeable_proxy: Field<boolean>;
  owner_address: Field<string>;
  source_verified: Field<boolean>; // EVM: contract source published (Sourcify or GoPlus). Shown on the page, not scored
  owner_functions: Field<boolean>; // EVM: false = verified code with only standard token functions (no owner to renounce). Shown, not scored
  hidden_owner: Field<boolean>; // EVM (GoPlus): an owner the contract does not show
  ownership_recoverable: Field<boolean>; // EVM (GoPlus): a given-up ownership can be taken back
  tax_modifiable: Field<boolean>; // EVM (GoPlus): the owner can raise the tax later
  pausable: Field<boolean>;
  blacklist: Field<boolean>;
  liquidity_locked_pct: Field<number>;
  creator_holding_pct: Field<number>;
  // Tokens sitting at standard burn addresses (EVM: 0x0 and 0x…dEaD). Solana burns destroy supply: not measurable here.
  burned_supply: Field<number>;
  // Solana: can the token's name, symbol, logo and URI still be changed (Metaplex is_mutable / Token-2022 metadata authority).
  metadata_update_authority_active: Field<boolean>;
}

export interface LiquidityFacts {
  dex_liquidity_usd: Field<number>;
  pool_count: Field<number>;
  live_liquidity_usd: Field<number>; // only pools that traded at least 0.1% of their size in 24h
  buyers_24h: Field<number>; // different wallets that bought, added up over the pools on the page
  top_pools: Field<Array<{ dex: string; name: string; address: string; liquidity_usd: number; volume_24h_usd: number | null }>>;
  dex_volume_24h_usd: Field<number>;
  slippage_10k_pct: Field<number>;
  slippage_100k_pct: Field<number>;
  slippage_10k_here_pct?: Field<number>; // set only when slippage_10k_pct is the best quote from ANOTHER network: this network's own figure
}

export interface ChainAdapter {
  family: 'solana' | 'evm';
  cgPlatform(chainId: string): string | null;
  nansenChain(chainId: string): string | null;
  collect(ctx: ScanContext, address: string, market: MarketData, chainId: string): Promise<ChainFacts>;
  // `side`: a quote on a network other than the scanned one. It gets its own provider name (so its failures never open the breaker of the
  // scanned network's quotes) and its $100 reference rate is checked against the market price.
  sellQuotes(ctx: ScanContext, address: string, decimals: number, priceUsd: number, chainId: string, side?: boolean): Promise<{ slippage_10k_pct: Field<number>; slippage_100k_pct: Field<number> }>;
}

export interface Flag {
  rule: string;
  severity: 'error' | 'warning' | 'info';
  field?: string;
  detail: string;
}

export interface DataQuality {
  fields_total: number;
  fields_ok: number;
  fields_disputed: number;
  fields_unknown: number;
  fields_not_applicable: number;
  completeness_pct: number; // ok / (total - not_applicable)
  required_missing: string[]; // required fields that are not usable
  provider_failures: Record<string, string>;
  provider_calls: Record<string, { calls: number; failures: number; credits: number; ms: number }>;
  paid_credits: number;
  flags: Flag[];
}

export interface ScanRecord {
  token_class?: ClassFacts; // absent on records before scoring 3.0
  control?: ControlFacts;
  schema_version: 1;
  scanned_at: string;
  chain_id: string; // 'solana' | '0x1' | ...
  address_input: string;
  address_canonical: Field<string>; // exact-case address used for every provider call
  address_key: string; // lowercased DB lookup key only
  market: MarketData;
  chain: ChainFacts;
  liquidity: LiquidityFacts;
  unlocks: UnlockData;
  social?: SocialFacts; // community + GitHub inputs, attached by the caller after collectToken (needs the DB-backed LunarCrush cache)
  derived: {
    circulating_ratio: Field<number>; // circulating / total (market, same-definition pair)
    noncirculating_supply: Field<number>;
    max_supply_headroom: Field<number>;
    fdv_to_mcap: Field<number>;
    unlock_30d_pct_of_circ: Field<number>;
    unlock_90d_pct_of_circ: Field<number>;
    // Scheduled supply inflation: tokens unlocking in the next 12 months as % of circulating (DeFiLlama schedule).
    unlock_365d_pct_of_circ: Field<number>;
  };
  quality: DataQuality;
}

export type { ConcentrationFields, MarketData, UnlockData };
