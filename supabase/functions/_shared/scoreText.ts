// The words for a scoring 3.x result (docs/scoring-3.md). One place, used by the scan page, the token pages, the PDF, the API and the MCP
// tool, so the same finding never reads two ways. Pure: no Deno, no network. Scans of 2.x never come through here.

export interface UsedInput { value: unknown; points: number; max: number }
export interface V3Dimension {
  score: number | null;
  status?: string;
  reason?: string;
  inputs_used?: Record<string, UsedInput>;
  inputs_excluded?: Record<string, string>;
  partial?: Record<string, { why: string; max: number }>;
  limit?: { code: string; max: number; text: string };
}
export interface V3Limit { code: string; max: number; text: string; source?: string }
export interface V3Score {
  scoring_version?: string;
  overall: number | null;
  overall_reason?: string;
  average?: number | null;
  limits?: V3Limit[];
  token_class?: { class: string; label: string; note: string };
  partial?: Array<{ dimension: string; input: string; why: string }>;
  dimensions: Record<string, V3Dimension>;
}

export const isV3Version = (v: unknown): boolean => Number(String(v ?? "").split(".")[0]) >= 3;
/** The stored result when it is a 3.x one, else null: every 3.x branch starts here. */
export const asV3 = (ds: unknown): V3Score | null => {
  const d = ds as V3Score | null | undefined;
  return d && typeof d === "object" && d.dimensions && isV3Version(d.scoring_version) ? d : null;
};

export const SCOPE_LINE = "The score measures whether a token can be traded and who holds it, not whether the project is worth anything.";
export const SECURITY_LINE = "Checks the contract code. Who holds the token and whether you can sell it are in Tokenomics and Liquidity.";
export const DEFILLAMA_LINE = "Unlock schedules and exchange wallets come partly from DefiLlama.";
export const DIMENSION_TITLE: Record<string, string> = { security: "Security", tokenomics: "Tokenomics", liquidity: "Liquidity", community: "Community", development: "Development" };
export const WEIGHT_LINES: Array<[string, string, string]> = [
  ["Tokenomics", "30%", "who holds the supply on this network, how much of it circulates, and what unlocks in the next 90 days"],
  ["Liquidity", "30%", "what selling $10,000 and $100,000 would cost, volume in 24 hours, and the pools that trade"],
  ["Security", "25%", "the contract code only: whether it can be sold, changed, paused or taxed, and whether more tokens can be created"],
  ["Community", "7.5%", "different people posting about it, wallets holding it, wallets buying it, and people online"],
  ["Development", "7.5%", "people writing code, weeks with work, and their commits in 90 days"],
];

// ---- numbers
const n = (v: unknown, d = 0) => Number(v).toLocaleString("en-US", { maximumFractionDigits: d });
const usd = (v: number) => (v >= 1e9 ? `$${(v / 1e9).toFixed(2)}B` : v >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : v >= 1e3 ? `$${(v / 1e3).toFixed(1)}K` : `$${n(v)}`);
const pct = (v: number) => (v > 0 && v < 0.1 ? "less than 0.1%" : v > 99.5 && v < 100 ? "over 99%" : `${v < 10 ? n(v, 1) : n(v)}%`);
const count = (v: number, one: string, many: string) => `${n(v)} ${v === 1 ? one : many}`;
/** "22:20 UTC" of an ISO time, or null. */
export const clock = (iso: unknown): string | null => {
  const t = Date.parse(String(iso ?? ""));
  return Number.isFinite(t) ? `${new Date(t).toISOString().slice(11, 16)} UTC` : null;
};

// ---- one input: a short name, a badge and a sentence
interface Words { title: string; badge: (v: any, points: number) => string; say: (v: any, points: number, at?: unknown) => string }
const flag = (title: string, no: string, yes: string, badges: [string, string] = ["No", "Yes"]): Words => ({ title, badge: (v) => badges[v ? 1 : 0], say: (v) => (v ? yes : no) });
/** A power of the owner. The engine gives more points when the ownership was given up: 15 for creating tokens, 8 for the others. */
const power = (title: string, no: string, yes: string): Words => ({ title, badge: (v) => (v ? "Yes" : "No"), say: (v, p) => (!v ? `${no}.` : `${yes}${p >= 8 ? ", but its ownership was given up" : ""}.`) });

export const INPUT_WORDS: Record<string, Words> = {
  honeypot: flag("Can be sold", "A test sell goes through.", "The contract does not let you sell.", ["Yes", "No"]),
  mint_authority_active: power("More tokens can be created", "Nobody can create more tokens", "More tokens can be created"),
  upgradeable_proxy: flag("Code can be replaced", "The contract code cannot be replaced.", "The contract code can be replaced."),
  max_tax_pct: { title: "Buy and sell tax", badge: (v) => pct(v), say: (v) => (v === 0 ? "No tax on buying or selling." : `The highest buy or sell tax is ${pct(v)}.`) },
  pausable: power("Transfers can be paused", "Transfers cannot be paused", "The contract can pause transfers"),
  blacklist: power("Wallets can be blocked", "Wallets cannot be blocked", "The contract can block wallets"),
  source_verified: flag("Code is public", "The contract code is not public, so nobody can check it.", "The contract code is public. Anyone can read it."),
  hidden_owner: flag("Hidden owner", "No hidden owner found.", "GoPlus, a contract checker, flags a hidden owner."),
  tax_modifiable: power("Tax can be raised later", "The tax cannot be raised later", "The contract can raise the tax later"),
  ownership_recoverable: flag("Ownership can be taken back", "Given-up ownership cannot be taken back.", "Given-up ownership can be taken back."),
  freeze_authority_active: flag("Accounts can be frozen", "Nobody can freeze holder accounts.", "Holder accounts can be frozen."),
  permanent_delegate: flag("Permanent delegate", "No key can move tokens out of any account.", "One key can move tokens out of any account."),
  transfer_hook: flag("Code runs on transfers", "No extra code runs on transfers.", "Extra code runs on every transfer."),
  transfer_tax_pct: { title: "Transfer tax", badge: (v) => pct(v), say: (v) => (v === 0 ? "No tax on transfers." : `The transfer tax is ${pct(v)}.`) },

  top10_tradable_pct: { title: "Ten largest holders", badge: (v) => pct(v), say: (v) => `The ten largest holders have ${pct(v)} of the supply on this network. Burned tokens, known pools, locks and bridges are left out of the supply. Contracts we cannot name stay in.` },
  circulating_ratio: { title: "Circulating supply", badge: (v) => pct(v * 100), say: (v) => `${pct(v * 100)} of the total supply circulates.` },
  unlock_90d_pct_of_circ: {
    title: "Unlocks in 90 days",
    badge: (v) => (v === null || v === undefined ? "Not found" : pct(v)),
    say: (v) => (v === null || v === undefined ? "Unlock schedule not found." : v < 0.001 ? "Little or nothing unlocks in the next 90 days." : `Tokens equal to ${pct(v)} of the circulating supply unlock in the next 90 days.`),
  },

  unlock_90d_min_pct_of_circ: {
    title: "Unlocks in 90 days",
    badge: (v) => (v > 0 ? `At least ${pct(v)}` : "Incomplete"),
    say: (v) => (v > 0 ? `At least ${pct(v)} of the circulating supply unlocks in the next 90 days. The published schedule is incomplete, so it may be more.` : "The published unlock schedule is incomplete, so we could not measure the next 90 days."),
  },

  slippage_10k_pct: { title: "Selling $10,000", badge: (v) => `${pct(v).replace("less than ", "Under ")} lost`, say: (v) => `Selling $10,000 would lose about ${pct(v)}.`.replace("about less than", "less than") },
  slippage_100k_pct: { title: "Selling $100,000", badge: (v) => `${pct(v).replace("less than ", "Under ")} lost`, say: (v) => `Selling $100,000 would lose about ${pct(v)}.`.replace("about less than", "less than") },
  volume_24h_usd: { title: "Volume in 24 hours", badge: (v) => usd(v), say: (v) => `${usd(v)} traded in 24 hours, exchanges included.` },
  live_liquidity_usd: { title: "Pools that trade", badge: (v) => usd(v), say: (v) => (v > 0 ? `Pools that trade hold ${usd(v)}. A pool counts when 0.1% of its size or more trades in a day.` : "No pool trades enough to count. A pool counts when 0.1% of its size or more trades in a day.") },

  people_90d: { title: "People writing code", badge: (v) => n(v), say: (v) => `${count(v, "person", "people")} wrote code in the last 90 days.` },
  weeks_active_13: { title: "Weeks with work", badge: (v) => `${n(v)} of 13`, say: (v) => `${n(v)} of the last 13 weeks had work.` },
  commits_90d: { title: "Commits by people", badge: (v) => n(v), say: (v) => `${count(v, "commit", "commits")} by people in the last 90 days. Bots are left out.` },

  x_people_per_day: { title: "People posting on X", badge: (v) => (v < 1 ? "Under 1 a day" : `${n(v)} a day`), say: (v) => (v < 1 ? "Fewer than one person a day posts about it on X." : `About ${count(Math.round(v), "person", "different people")} a day ${Math.round(v) === 1 ? "posts" : "post"} about it on X.`) + " Only posts with 5 likes or more count. Spam lists are left out." },
  holder_count: { title: "Holders", badge: (v) => n(v), say: (v) => `${count(v, "wallet holds", "wallets hold")} it.` },
  buyers_24h: { title: "Buyers in 24 hours", badge: (v) => n(v), say: (v) => (v === 0 ? "No wallet bought it in 24 hours." : `${count(v, "wallet", "different wallets")} bought it in 24 hours.`) },
  online_now: { title: "People online", badge: (v) => n(v), say: (v, _p, at) => `${count(v, "person was", "people were")} online in its busiest Telegram or Discord group. One reading${clock(at) ? ` at ${clock(at)}` : ""}. This changes during the day.` },
};

// A yes/no title must not stand alone when there is no answer: "More tokens can be created: only one source" reads as a fact.
const TOPIC: Record<string, string> = {
  honeypot: "Selling test", mint_authority_active: "Creating more tokens", upgradeable_proxy: "Replacing the code", pausable: "Pausing transfers", blacklist: "Blocking wallets", source_verified: "Public code",
  tax_modifiable: "Raising the tax", ownership_recoverable: "Taking back ownership", freeze_authority_active: "Freezing accounts", transfer_hook: "Code on transfers",
};
/** What an input is about, for a check without an answer. */
export const inputTopic = (k: string): string => TOPIC[k] ?? inputTitle(k);
export const inputTitle = (k: string): string => INPUT_WORDS[k]?.title ?? k.replace(/_/g, " ");
export const inputBadge = (k: string, u: UsedInput): string => INPUT_WORDS[k]?.badge(u.value, u.points) ?? String(u.value ?? "n/a");
export const inputSentence = (k: string, u: UsedInput, at?: unknown): string => INPUT_WORDS[k]?.say(u.value, u.points, at) ?? `${inputTitle(k)}: ${u.value ?? "no data"}.`;

// ---- why something is missing
const WHY: Record<string, string> = {
  provider_failed: "a data source did not answer", timeout: "a data source did not answer", rate_limited: "a data source did not answer", circuit_open: "a data source did not answer",
  budget_exhausted: "not read in this scan", not_found: "not found", not_listed: "not listed by our source", not_supported_on_chain: "not available on this network", no_data: "no data",
  sources_disagree: "sources disagree", failed_plausibility: "the reading did not make sense", not_corroborated: "only one source, we need two", missing_input: "no data", missing: "no data",
  unknown: "no data", link_dead: "the listed link is dead", blocked: "the site blocks automated reads", not_published: "not published by the project", x_unavailable: "X could not be read", no_source: "no source for it",
};
/** The engine's reason code in words, or null when it is already a sentence. */
export function whyWords(reason: unknown): string | null {
  const code = String(reason ?? "missing").replace(/\s*\(.*\)$/, "");
  if (code === "disputed") return WHY[String(reason).match(/\((.+)\)/)?.[1] ?? ""] ?? WHY.sources_disagree;
  return WHY[code] ?? (/^[a-z]+(_[a-z0-9]+)+$/.test(code) ? code.replace(/_/g, " ") : null);
}
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const dot = (s: string) => (/[.!?]$/.test(s) ? s : `${s}.`);
/** One missing thing: "Unlock schedule not found" or "Creating more tokens: a data source did not answer". */
export const missingText = (input: string, why: unknown): string => {
  const w = whyWords(why);
  return w ? `${inputTopic(input)}: ${w}` : cap(String(why));
};
export const partialNotes = (d: V3Dimension | undefined): string[] => Object.entries(d?.partial ?? {}).map(([k, p]) => missingText(k, p.why));

const NOT_SCORED: Record<string, string> = {
  "not read": "Not checked in this scan", "no usable inputs": "No data to score", "no holder list to read": "We could not read a holder list", "holder list incomplete": "The holder list we could read is incomplete",
  "no source reports the circulating supply": "No source reports the circulating supply", "no pool data": "No pool data found", "GitHub could not be checked": "GitHub did not answer", "website blocks automated reads": "The project's website blocks automated reads, so we could not look for its code",
  "fewer than two contract checks answered": "Too few contract checks answered", "fewer than two community checks answered": "Too few community checks answered",
};
/** Why a category has no score, as a plain sentence without a full stop. */
export const notScoredText = (d: V3Dimension | undefined): string => NOT_SCORED[d?.reason ?? ""] ?? (d?.reason ? cap(d.reason) : "Not enough data");
export const noPublicCode = (d: V3Dimension | undefined): boolean => d?.reason === "no public code found";

// ---- the overall
// Our own openings only: a company name keeps its capital.
const lower = (s: string) => s.replace(/^(It|Its|A|At|The|Selling|One|Ten|No) /, (m) => m.toLowerCase());
export const isLabelled = (s: V3Score): boolean => !!s.token_class && s.token_class.class !== "ordinary";
/** A scored token of which only part lives on the scanned network: "About 30% of this token's supply is on this network...". */
export const networkNote = (s: V3Score): string | null => (!isLabelled(s) && s.token_class?.note ? s.token_class.note : null);

export interface LimitSummary { held: boolean; headline: string; others: string[] }
/** What holds the overall down, or was found although there is no overall. Null when nothing was. */
export function limitSummary(s: V3Score): LimitSummary | null {
  const all = s.limits ?? [];
  if (!all.length) return null;
  // A low average can sit under every limit: then nothing "holds" it, but the finding is still told.
  const held = typeof s.overall === "number" && typeof s.average === "number" && s.average > s.overall;
  return { held, headline: held ? `Held at ${s.overall}: ${lower(all[0].text)}` : all[0].text, others: all.slice(1).map((l) => l.text) };
}
/** The same in one line: "Held at 20: it barely trades. Also found: selling $10,000 would lose about 62%." */
export function limitLine(s: V3Score): string | null {
  const l = limitSummary(s);
  if (!l) return null;
  return `${l.held ? "" : "Found: "}${l.held ? l.headline : lower(l.headline)}.${l.others.length ? ` Also found: ${l.others.map(lower).join("; ")}.` : ""}`;
}
/** A finding that holds the score down. A notice or a caution (max 100) is shown, in plain colours: it is not a danger. */
export const hasDanger = (s: V3Score): boolean => (s.limits ?? []).some((l) => l.max < 100);
/** The public records behind the findings that have one (a failed issuer, a notice): the site's name and its link. */
export function limitSources(s: V3Score): Array<{ site: string; url: string }> {
  const out: Array<{ site: string; url: string }> = [];
  for (const l of s.limits ?? []) {
    if (!l.source || out.some((o) => o.url === l.source)) continue;
    try { out.push({ site: new URL(l.source).hostname.replace(/^www\./, ""), url: l.source }); } catch { /* not a link: leave it out */ }
  }
  return out;
}
/** Why there is no overall: the label's note, or which of the three core scores is missing and why. */
export function noOverallText(s: V3Score): string {
  if (isLabelled(s)) return s.token_class!.note;
  const missing = ["security", "tokenomics", "liquidity"].filter((k) => s.dimensions[k] && s.dimensions[k].score === null);
  if (!missing.length) return dot(cap(s.overall_reason ?? "not enough data"));
  return missing.map((k) => `${DIMENSION_TITLE[k]} could not be scored: ${lowerFirst(notScoredText(s.dimensions[k]))}.`).join(" ") + " Without Security, Tokenomics and Liquidity we give no overall score.";
}
export const lowerFirst = (s: string): string => (/^(GitHub|X )/.test(s) ? s : s.charAt(0).toLowerCase() + s.slice(1));

/** Is a category held down by a finding, or in the band where it must not get a good word? */
export const dimensionLevel = (key: string, d: V3Dimension | undefined): { level: "high" | "medium" | "low" | "none"; word: string } => {
  if (!d || d.score === null || d.score === undefined) return { level: "none", word: "Not scored" };
  if (d.limit || d.score < 40) return { level: "low", word: "Needs Improvement" };
  if (d.score < 70) return { level: "medium", word: "Good" };
  // "Clean contract" only when every check answered
  const whole = !Object.keys(d.partial ?? {}).length && !Object.keys(d.inputs_excluded ?? {}).length;
  return { level: "high", word: key === "security" ? (whole ? "Clean contract" : "No problem in the checks that answered") : "Excellent" };
};

/** One verdict for the API and the MCP tool. A finding that sets a limit always reads as high risk. */
export function verdictText(s: V3Score): string {
  const found = limitLine(s);
  const risky = s.limits?.some((l) => l.max < 100) ? " High risk." : ""; // a finding shown for this network only (max 100) is not a verdict
  if (isLabelled(s)) return `Not scored. ${s.token_class!.label}: ${s.token_class!.note}${found ? `${risky} ${found}` : ""}`;
  if (typeof s.overall !== "number") return `Not enough data. ${noOverallText(s)}${found ? `${risky} ${found}` : ""}`;
  const word = s.limits?.some((l) => l.max < 100) || s.overall < 40 ? "High risk token" : s.overall >= 80 ? "Healthy token" : s.overall >= 60 ? "Moderate risk token" : "Elevated risk token";
  const weakest = Object.entries(s.dimensions).filter(([, d]) => typeof d?.score === "number").sort(([, a], [, b]) => (a.score as number) - (b.score as number))[0];
  return `${s.partial?.length ? "Partial score. " : ""}${word} (${s.overall}/100).${found ? ` ${found}` : ""}${weakest ? ` Weakest dimension: ${weakest[0]} at ${weakest[1].score}/100.` : ""}${networkNote(s) ? ` ${networkNote(s)}` : ""}`;
}
