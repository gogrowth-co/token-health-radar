# Scoring 3.0

Approved by Gabriel one score at a time on 2026-12-27. Code: `supabase/functions/_shared/scanner/scoring.ts`. Change the code and this
file together.

**Why it exists.** On the live site LIBRA, a known rug pull, scored 66 with "Excellent" Security and "Excellent" Liquidity, above WLD
(62) and CRV (58). A plain average let good areas hide a fatal one, Security promised more than a code check can say, and Liquidity
counted pools nobody trades in.

## Rules that hold for every score

- A data provider that fails is never a fact about the token. Its input is left out and named (`inputs_excluded`).
- `partial` names what a score had to do without, or settled the cautious way. The page shows it.
- A limit always carries its reason in plain words. The page shows it next to the score.
- Scores for ordinary tokens do not apply to stablecoins, yield-bearing dollars, wrapped, bridged and staked tokens. They get a label
  and no scores (`token_class`). Stablecoins get their own score after this one.

## Security: the contract, and only the contract

The page says "Clean contract", not "Excellent", and adds: "Checks the contract code. Who holds the token and whether you can sell it are
in Tokenomics and Liquidity."

| Check (EVM) | Points |
|---|---|
| Can be sold (honeypot) | 30 |
| Nobody can create more tokens | 20 |
| Code cannot be replaced | 15 |
| Buy and sell tax | 15 |
| Transfers cannot be paused | 10 |
| Wallets cannot be blocked | 10 |
| Source code is public | 10 |
| No hidden owner | 10 |
| Tax cannot be raised later | 10 |
| Given-up ownership cannot be taken back | 5 |

Solana keeps its own list (mint and freeze authority, permanent delegate, transfer hook, pause, transfer tax).

Limits: cannot be sold 0; source not public 40; hidden owner 40, only when the source is not public either (GoPlus also raises the flag
for POL, whose code anyone can read; there it costs its 10 points and no more).

## Tokenomics: who could sell, and what could still arrive

| Check | Points | Bands |
|---|---|---|
| Ten largest holders, share of the supply on this network | 40 | under 20%: 40; 35: 32; 50: 22; 70: 12; 90: 4; above: 0 |
| Circulating share of total supply | 35 | under 20%: 0; 30: 6; 50: 12; 70: 18; 90: 24; above: 35 |
| Tokens unlocking in 90 days, share of circulating | 25 | none: 25; under 2%: 20; 5: 12; 10: 6; above: 0; no schedule found: 6; incomplete schedule: the lower of 6 and the band of the minimum |

- The supply on this network leaves out burn addresses, known pools, known locks (voting locks checked by hand included) and bridges.
  Contracts we cannot name stay in. Exchange balances stay in the supply too (customers' tokens are the easiest to sell), but an exchange
  is never one of the ten largest holders nor one of the "few wallets".
- Exchange wallets are named on Solana too (since 2026-12-28, by the wallet that owns the token account): Binance's and Bybit's own
  reserve files and DefiLlama's open adapters. Raydium's pool authority is a pool. Until then ZEREBRO read "ten wallets hold 76%" with
  Bybit's 46% among them. Bridges and shared pool contracts checked by hand (evm.ts `SHARED_CONTRACTS`: Base bridge, Wormhole, Uniswap v4)
  leave the supply on this network like any other bridge or pool.
- When the issuing exchange's own wallets hold most of the ten wallets' share, the sentence says so (MX: "The exchange that issued it
  holds 81%"), instead of "wallets we could not identify".
- Total supply is taken with burned tokens out (a market total equal to the raw on-chain supply still counts them: Ocean).
- The unlock share divides by the largest circulating figure, and never by less than what the schedule itself says is unlocked.
- When one supply source did not answer, "nearly everything circulates" earns nothing and the score is partial.
- A holder list that cannot be complete by its own numbers (holders.ts holderListGap: MAGIC) gives no score.
- A schedule with up to 1% of supply unscheduled counts as complete. A less complete one gives a minimum, shown as "At least X%".
- When the supply sources disagree, the figure that scores lower is used and the score is `partial`, unless both land in the same band.
- No supply figure, or no holder list: no score.
- Limit 20: ten ordinary wallets hold 70% or more, or one holds 50% or more, of the supply on this network. A Safe multisig counts as a
  wallet. Other contracts never count: POL's two largest holders are contracts with 64%.
- Treasury (Gabriel 2026-12-27): the limit is 40 here and 60 on the overall when most of that share sits in the project's publicly named
  treasury (evm.ts TREASURIES, checked by hand: an unnamed multisig does not count) AND those tokens fit inside the supply that does not
  circulate (total without burns, minus the highest circulating figure). Released tokens meet the unlock limit.

## Liquidity: can you sell, and what does it cost

| Check | Points | Bands |
|---|---|---|
| Cost of selling $10,000 | 35 | under 0.5%: 35; 1: 28; 3: 20; 10: 8; above: 0 |
| Cost of selling $100,000 | 15 | under 1%: 15; 3: 11; 10: 6; 30: 2; above: 0 |
| Volume in 24 hours, exchanges included | 25 | under $10K: 0; 100K: 4; 1M: 10; 10M: 18; above: 25 |
| Pools that trade (0.1% of their size a day or more) | 25 | under $10K: 0; 50K: 4; 250K: 9; 1M: 15; 10M: 20; above: 25 |

The cost of selling is the best quote on any network the token lives on that we scan (CoinGecko's contract list): APR read 24% from its
Ethereum pools while the same sale on BNB Chain lost 8%. The other networks are asked only when this network's quote does not already earn
full points, and their failures are not counted as gaps in the scan.

Limits: 20 when selling $10,000 loses 20% or more, unless the token trades $1 million a day or more on all venues (then the loss is shown
for this network and caps nothing: MAGIC); 10 when it barely trades (known volume under $10K a day; pools are not asked, a dead token can
leave $11K in one). Locked liquidity is a
fact on the page, not points: 57 of 59 tokens got 0, and SQUID, a rug, passed it with 90%.

## Development: a team at work

The project's whole public GitHub, 90 days, people only.

| Check | Points | Bands |
|---|---|---|
| People who wrote code | 40 | 20+: 40; 10+: 32; 5+: 22; 2+: 12; 1: 5 |
| Weeks with work, of the last 13 | 35 | 12+: 35; 9+: 26; 5+: 15; 1+: 6 |
| Commits by people | 25 | 200+: 25; 75+: 18; 20+: 10; 1+: 4 |

No public code found after checking every source: 0, with the words "No public code found". GitHub did not answer: not scored.

## Community: people, not member counts

| Check | Points | Bands |
|---|---|---|
| Different people a day posting about it on X, 5+ likes, spam lists left out | 40 | 30+: 40; 10+: 32; 3+: 24; 1+: 14; 0.3+: 6 |
| Wallets holding it | 25 | 100K+: 25; 30K+: 20; 10K+: 13; 3K+: 6; 1K+: 3 |
| Different wallets buying in 24 hours | 25 | 1000+: 25; 300+: 20; 100+: 15; 30+: 8; 10+: 3 |
| People online in Telegram or Discord, one reading | 10 | 2000+: 10; 800+: 8; 300+: 6; 100+: 3 |

The page shows the time of the online reading and says it changes through the day.

## Overall

Security 25%, Tokenomics 30%, Liquidity 30%, Community 7.5%, Development 7.5%. Without the first three there is no total: "Not enough
data", and the dangers we did find are still listed.

| Finding | Overall at most |
|---|---|
| It cannot be sold | 5 |
| Its issuer failed (issuers.ts: court, regulator or bankruptcy records only) | 20 |
| It barely trades | 20 |
| Selling $10,000 loses 20% or more | 35 |
| A few ordinary wallets control it | 40 (60 for a treasury in multisigs, see Tokenomics) |
| 25% or more of the circulating supply unlocks within 90 days | 40 |
| The price fell 70% or more in 30 days | 40 |

Findings that are shown beside the score and limit nothing (since 3.0.1, Gabriel 2026-12-28, after the fourth unseen test):

| Finding | Why it limits nothing |
|---|---|
| A notice (issuers.ts `NOTICES`): a pending lawsuit, a regulator's charge or order, a published investigation, a bankruptcy of a company that is not the issuer. Always with its date and its source, "accuses" or "alleged" for anything undecided | An accusation is not a finding. A limit on one would punish anyone who gets sued. So a token with a pending fraud lawsuit can show a high score with the notice next to it |
| No market site reports how many of these tokens circulate (`supply_unknown`) | There is no total in that case anyway; the caution replaces silence (LGNS had no total and no warning). Not shown when a source merely failed to answer |
| Selling $10,000 on this network would lose about X% (`costly_exit_here`) | The token trades $1 million a day or more elsewhere |

The failed-issuer list takes official pages only (court, regulator, bankruptcy administrator). MOVE is a notice, not a failed issuer: the
bankrupt company is its former developer.

Distance from the all-time high is not used: CRV, GRT and ICP are 96% or more below theirs, so it does not tell a bad token from a good one.

## Tokens that get a label and no scores

Stablecoins, yield-bearing dollars, wrapped, bridged and staked tokens (CoinGecko categories, checked against the name), plus:
- **Copy on this network**: the scanned contract holds under 10% of the token's total supply by every supply source, burns taken out of
  both sides, and CoinGecko lists the token on two networks or more (ICP, OKB on Ethereum; BNB on Ethereum is listed on one and is not labelled). Between 10% and 50% the token is scored, with the note that the scores read this network only.
- **Replaced token**: its project replaced it with another (issuers.ts `REPLACED`: MKR, STG, AI16Z).
"Cannot be sold", "issuer failed" and "barely trades" are still listed for a labelled token.

## What the score is not

It measures whether a token can be traded and who holds it, not whether the project is worth anything, and it does not predict prices.
It cannot see fraud by an issuer before a court or regulator does. The page says so.

## Result shape (`ScoreResult`)

- `overall`: number or null. `overall_reason`: why it is null.
- `average`: the weighted average before limits.
- `limits`: `[{ code, max, text, source? }]`, strictest first. Present even when `overall` is null. `max` 100 = shown, limits nothing.
- `token_class`: `{ class, label, note }`; `class` is `ordinary` for scored tokens.
- `partial`: `[{ dimension, input, why }]`.
- `dimensions.<name>`: `score`, `status`, `reason`, `inputs_used` (`{ value, points, max }`), `inputs_excluded`, `partial`, `limit`.
- Input names. Security: `honeypot`, `mint_authority_active`, `upgradeable_proxy`, `max_tax_pct`, `pausable`, `blacklist`,
  `source_verified`, `hidden_owner`, `tax_modifiable`, `ownership_recoverable` (Solana: `freeze_authority_active`, `permanent_delegate`,
  `transfer_hook`, `transfer_tax_pct`). Tokenomics: `top10_tradable_pct`, `circulating_ratio`, `unlock_90d_pct_of_circ`. Liquidity:
  `live_liquidity_usd`, `volume_24h_usd`, `slippage_10k_pct`, `slippage_100k_pct`. Development: `people_90d`, `weeks_active_13`,
  `commits_90d`. Community: `x_people_per_day`, `holder_count`, `buyers_24h`, `online_now`.

## Sources and limits

X is read through Apify (secret `APIFY_API_KEYS`, a comma-separated list used in turn; `APIFY_API_KEY` is the fallback), about $0.006 a
token, reused for 24 hours. Unlock schedules and exchange wallets come partly from DefiLlama: credit it where its data is shown. Swallow a
missing source as "not available"; never let it stop a scan.
