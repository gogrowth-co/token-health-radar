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
  // Added 2026-12-28 after the fourth unseen test: the tokens in it with a court or regulator record against the issuer itself, on an official page.
  // CoinLoan (bankrupt, Estonia) is left out until an official record is found: the only page we read is a law firm's notice.
  'dohrnii-2': { who: 'Dohrnii Foundation', what: 'A Swiss court opened bankruptcy proceedings against its issuer, the Dohrnii Foundation, and the regulator found its platform never operated', source: 'https://www.finma.ch/en/news/2023/05/20230517-mm-dohrnii-stiftung/' },
  'digitex-futures-exchange': { who: 'Digitex', what: 'A US court ordered the founder of its issuer Digitex to pay $15.6 million and found that he tried to manipulate its price', source: 'https://www.cftc.gov/PressRoom/PressReleases/8748-23' },
};

// Public records that are NOT a failed issuer: a pending lawsuit, a regulator's charge or order, a published investigation, a bankruptcy
// of a company other than the issuer (Gabriel 2026-12-28, after the fourth unseen test: "build the data fixes, notice and caution").
// A notice is shown beside the score and limits NOTHING: an accusation is not a finding, and capping on one would punish anyone who
// gets sued. Rules for an entry: a source we opened and read, its date in the sentence, "accuses" or "alleged" for anything undecided,
// and nothing the source does not say. Keyed like FAILED_ISSUERS.
export interface Notice { text: string; source: string }
export const NOTICES: Record<string, Notice> = {
  'movement': { text: 'The company that first built it, Movement Labs, filed for Chapter 11 bankruptcy in July 2026', source: 'https://cointelegraph.com/news/movement-labs-files-chapter-11-bankruptcy-move-token-turmoil' },
  'mx-token': { text: 'The US Treasury named MEXC, the exchange that issued it, a money laundering concern in November 2026', source: 'https://home.treasury.gov/news/press-releases/sb0685' },
  'zerebro': { text: 'A class action filed in February 2026 accuses its founders of fraud. No court has ruled on it', source: 'https://www.abajournal.com/news/article/crypto-founder-who-allegedly-staged-own-death-at-center-of-class-action-lawsuit' },
  'ben-pasternak': { text: 'A class action filed in March 2026 accuses its founder of diluting token holders. No court has ruled on it', source: 'https://crypto.news/class-action-claims-believe-founder-collected-54m-while-diluting-token-holders/' },
  'unicoin-2': { text: 'The SEC charged Unicoin and three of its executives with fraud in May 2025. The case against the company is not decided', source: 'https://www.sec.gov/newsroom/press-releases/2025-75' },
  'mango-markets': { text: 'The SEC settled charges with its issuers in September 2024. They agreed to destroy their tokens and to ask exchanges to remove it', source: 'https://www.sec.gov/enforcement-litigation/litigation-releases/lr-26140' },
  'lab': { text: 'The investigator ZachXBT alleged in May 2026 that insiders control more than 95% of its supply', source: 'https://www.theblock.co/news/ecosystems/2026-05-14-zachxbt-alleges-95-insider-control-of-lab-token-in-investigation-into-ai-terminals-6-billion-fdv-project-401290' },
  'ravedao': { text: 'The price fell 90% in one day in April 2026, and the exchange Bitget said it was investigating the trading', source: 'https://www.coindesk.com/markets/2026/04/19/ravedao-s-rave-token-collapses-90-in-a-day-as-exchange-probes-widen' },
};
export function noticeFor(coingeckoId: string | null, chainId: string, address: string): Notice | null {
  return (coingeckoId ? NOTICES[coingeckoId] : undefined) ?? NOTICES[`${chainId}:${address.toLowerCase()}`] ?? null;
}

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
