// Tokens whose issuer failed or was found to have committed fraud (scoring 3.0). A hand-kept list, only from court, regulator or
// bankruptcy records, never from press or opinion (Gabriel 2026-12-27). It limits the overall score; no other rule reads it.
export interface FailedIssuer { who: string; what: string; source: string }
// Keyed by CoinGecko id, or by chain:address. Check the NAME behind an id before adding it: "safemoon-2" is an unrelated Solana memecoin.
export const FAILED_ISSUERS: Record<string, FailedIssuer> = {
  'ftx-token': { who: 'FTX', what: 'Its issuer FTX collapsed and its founder was convicted of fraud', source: 'https://www.justice.gov/archives/opa/pr/samuel-bankman-fried-sentenced-25-years-his-orchestration-multiple-fraudulent-schemes' },
  'celsius-degree-token': { who: 'Celsius', what: 'Its issuer Celsius went bankrupt and its founder was convicted of fraud', source: 'https://www.justice.gov/usao-sdny/pr/founder-celsius-sentenced-12-years-fraud-and-market-manipulation' },
  'terra-luna': { who: 'Terraform Labs', what: 'A jury found its issuer Terraform Labs liable for fraud', source: 'https://www.sec.gov/newsroom/press-releases/2024-73' },
  'luna-wormhole': { who: 'Terraform Labs', what: 'A jury found its issuer Terraform Labs liable for fraud', source: 'https://www.sec.gov/newsroom/press-releases/2024-73' },
  'wrapped-terra': { who: 'Terraform Labs', what: 'A jury found its issuer Terraform Labs liable for fraud', source: 'https://www.sec.gov/newsroom/press-releases/2024-73' },
  'terrausd-wormhole': { who: 'Terraform Labs', what: 'A jury found its issuer Terraform Labs liable for fraud', source: 'https://www.sec.gov/newsroom/press-releases/2024-73' },
  'terrausd': { who: 'Terraform Labs', what: 'A jury found its issuer Terraform Labs liable for fraud', source: 'https://www.sec.gov/newsroom/press-releases/2024-73' },
  '0x38:0x42981d0bfbaf196529376ee702f2a9eb9092fcb5': { who: 'SafeMoon', what: 'The chief executive of its issuer SafeMoon was convicted of fraud', source: 'https://www.justice.gov/usao-edny/pr/ceo-digital-asset-company-safemoon-sentenced-100-months-prison-multi-million-dollar' },
  '0x38:0x8076c74c5e3f5852037f31ff0093eeb8c8add8d3': { who: 'SafeMoon', what: 'The chief executive of its issuer SafeMoon was convicted of fraud', source: 'https://www.justice.gov/usao-edny/pr/ceo-digital-asset-company-safemoon-sentenced-100-months-prison-multi-million-dollar' },
};

// Tokens their own project replaced with another one. The old token keeps trading for a while, thinly: its scores would describe a
// leftover. Hand-kept, from the project's own announcement.
export const REPLACED: Record<string, { by: string; source: string }> = {
  'maker': { by: 'SKY', source: 'https://sky.money' },
  'stargate-finance': { by: 'ZRO (LayerZero)', source: 'https://cryptobriefing.com/stargate-finance-deprecates-v1-stg-token/' },
  'ai16z': { by: 'ELIZAOS', source: 'https://elizaos.ai' },
};
export const replacedBy = (coingeckoId: string | null): string | null => (coingeckoId ? REPLACED[coingeckoId]?.by ?? null : null);

export function failedIssuer(coingeckoId: string | null, chainId: string, address: string): FailedIssuer | null {
  return (coingeckoId ? FAILED_ISSUERS[coingeckoId] : undefined) ?? FAILED_ISSUERS[`${chainId}:${address.toLowerCase()}`] ?? null;
}
