// Where a project's code lives when no source lists it, or lists the wrong account (scoring 3.0, Development). Checked by hand on
// 2026-12-27: the GitHub account names the project itself. Keyed by CoinGecko id. A token's own verified override still comes first.
export const KNOWN_CODE: Record<string, string> = {
  'jito-governance-token': 'jito-foundation',
  arbitrum: 'OffchainLabs', // builds Arbitrum; the foundation's own account holds docs and governance
  okb: 'okx',
  binancecoin: 'bnb-chain', // the exchange's account holds API connectors
  'chainaware-ai': 'ChainAware',
  'leo-token': 'bitfinexcom',
};
