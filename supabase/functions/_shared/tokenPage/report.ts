// @ts-nocheck: ported verbatim from token-health-scan scripts/fresh-token-page.mjs (2026-10-27) so a page built here is byte-for-byte
// the page the X QA already checks; keep the two in step until the script calls this function instead of building pages itself.
// The report for token_reports, built from the scan's own inputs (no model text).
// Scans of 3.x take their words from ../scoreText.ts; the tables below serve stored scans of 2.x.
import { DEFILLAMA_LINE, SCOPE_LINE, SECURITY_LINE, asV3, inputSentence, isLabelled, limitLine, lowerFirst, networkNote, missingText, noOverallText, noPublicCode, notScoredText, partialNotes } from "../scoreText.ts";
export const DIMS = ["security", "liquidity", "tokenomics", "community", "development"];
// The scan's own start time: the scores endpoint (token-health-mcp last_scanned_at) returns exactly this.
export const scanTime = (scan) => scan.field_data?.scanned_at || scan.scanned_at;

const n = (v, d = 0) => Number(v).toLocaleString("en-US", { maximumFractionDigits: d });
const usd = (v) => (v >= 1e9 ? `$${(v / 1e9).toFixed(2)}B` : v >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : v >= 1e3 ? `$${(v / 1e3).toFixed(1)}K` : `$${n(v, 2)}`);
const yes = (v, a, b) => (v ? a : b);
const SAY = {
  honeypot: (v) => yes(v, "Flagged as a honeypot: a test sell does not go through.", "Not a honeypot: a test sell goes through."),
  pausable: (v) => yes(v, "The contract can pause transfers.", "Transfers cannot be paused."),
  blacklist: (v) => yes(v, "The contract can blacklist addresses.", "No blacklist function."),
  max_tax_pct: (v) => `Highest buy or sell tax: ${n(v, 2)}%.`,
  transfer_tax_pct: (v) => `Transfer tax: ${n(v, 2)}%.`,
  mint_authority_active: (v) => yes(v, "A mint authority is active: new supply can still be created.", "No active mint authority: new supply cannot be created by a key."),
  freeze_authority_active: (v) => yes(v, "A freeze authority is active: holder accounts can be frozen.", "No active freeze authority: holder accounts cannot be frozen."),
  permanent_delegate: (v) => yes(v, "A permanent delegate is set: it can move tokens from any account.", "No permanent delegate."),
  transfer_hook: (v) => yes(v, "A transfer hook runs custom code on every transfer.", "No transfer hook."),
  upgradeable_proxy: (v) => yes(v, "Upgradeable proxy: the contract code can be changed.", "Not upgradeable: the contract code is fixed."),
  dex_liquidity_usd: (v) => `DEX liquidity: ${usd(v)}.`,
  volume_24h_usd: (v) => `24-hour trading volume: ${usd(v)}.`,
  slippage_100k_pct: (v) => `Selling $100K moves the price ${n(v, 2)}%.`,
  liquidity_locked_pct: (v) => `Liquidity locked: ${n(v, 1)}%.`,
  top10_pct: (v) => `The top 10 holders own ${n(v, 1)}% of supply.`,
  circulating_ratio: (v) => `${n(v * 100, 1)}% of supply is circulating.`,
  unlock_90d_pct_of_circ: (v) => `Unlocks in the next 90 days: ${n(v, 1)}% of circulating supply.`,
  sentiment: (v) => `CoinGecko community sentiment: ${n(v)}% of votes are positive.`,
  interactions_24h: (v) => `Social interactions in the last 24 hours: ${n(v)} (LunarCrush).`,
  watchlist_users: (v) => `CoinGecko users following it: ${n(v)}.`,
  social_dominance: (v) => `Share of crypto social volume: ${n(v, 3)}%.`,
  trend: (v) => `Social trend: ${v}.`,
  discord_members: (v) => `Discord members: ${n(v)}.`,
  telegram_members: (v) => `Telegram members: ${n(v)}.`,
  commits_30d: (v) => `Commits in the last 30 days: ${n(v)}.`,
  contributors_count: (v) => `Contributors: ${n(v)}.`,
  stars: (v) => `GitHub stars: ${n(v)}.`,
  forks: (v) => `GitHub forks: ${n(v)}.`,
  issue_close_ratio: (v) => `${n(v * 100)}% of GitHub issues are closed.`,
  last_push_age_days: (v) => `Last code push: ${n(v)} days ago.`,
  // The scanner stores is_archived under this key (true scores 0 of 10): read it as "archived".
  not_archived: (v) => yes(v, "The repository is archived.", "The repository is not archived."),
};
const NAMES = { top10_pct: "top-10 holder share", circulating_ratio: "circulating share", unlock_90d_pct_of_circ: "90-day unlocks", liquidity_locked_pct: "locked liquidity",
  dex_liquidity_usd: "DEX liquidity", volume_24h_usd: "trading volume", slippage_100k_pct: "price impact of a $100K sale", upgradeable_proxy: "upgradeability",
  max_tax_pct: "taxes", transfer_tax_pct: "transfer tax", mint_authority_active: "mint authority", freeze_authority_active: "freeze authority", social_dominance: "share of social volume",
  commits_30d: "recent commits", last_push_age_days: "time since the last code push", contributors_count: "contributors", issue_close_ratio: "closed issues", not_archived: "repository status",
  discord_members: "Discord members", telegram_members: "Telegram members", interactions_24h: "social interactions", watchlist_users: "CoinGecko followers" };
const LABEL = (k) => NAMES[k] || k.replace(/_/g, " ");
const WHY = { missing_input: "no data", no_data: "no data", not_found: "not found", provider_failed: "data provider failed", rate_limited: "data provider busy", timeout: "data provider timed out", not_supported_on_chain: "not available on this chain", sources_disagree: "sources disagree", failed_plausibility: "failed our plausibility check", link_dead: "the listed link is dead", not_listed: "not tracked by the source", not_published: "not published by the project", blocked: "the site blocks automated reads", no_source: "not available" };
const why = (r) => WHY[r] || (/^not_corroborated/.test(r) ? "only one source, we need two" : /^disputed/.test(r) ? "sources disagree" : String(r).replace(/_/g, " "));
const TITLE = { security: "Security", liquidity: "Liquidity", tokenomics: "Tokenomics", community: "Community", development: "Development" };

function notScoredWhy(d) {
  const m = String(d?.reason || "").match(/required input not usable: (.*)/);
  if (!m) return "too little data";
  return m[1].replace(/\s*\([^)]*\)/g, "").split("; ").map((p) => { const [k, r] = p.split(": "); return `${LABEL(k)}: ${why(r)}`; }).join(", ");
}
function dimensionSection(dim, d) {
  if (!d || d.status !== "scored") {
    const missing = Object.entries(d?.inputs_excluded || {}).map(([k, r]) => `${LABEL(k)} (${why(r)})`).join(", ");
    return { summary: `${TITLE[dim]} is not scored in this scan (${notScoredWhy(d)}). We do not score a dimension without its required data, and missing data is not a weakness of the token.`, keyPoints: Object.entries(d?.inputs_used || {}).map(([k, x]) => (SAY[k] || ((v) => `${LABEL(k)}: ${v}.`))(x.value)) };
  }
  const used = Object.entries(d.inputs_used || {});
  const points = used.map(([k, x]) => `${(SAY[k] || ((v) => `${LABEL(k)}: ${v}.`))(x.value)} (${x.points} of ${x.max} points)`);
  for (const [k, r] of Object.entries(d.inputs_excluded || {})) points.push(`Not counted: ${LABEL(k)} (${why(r)}).`);
  const missed = Object.entries(d.partial || {}).map(([k, p]) => `${LABEL(k)}: ${why(p.why)}`);
  const weakest = [...used].sort((a, b) => (b[1].max - b[1].points) - (a[1].max - a[1].points))[0];
  const lead = weakest && weakest[1].points < weakest[1].max ? ` The most points were lost on ${LABEL(weakest[0])}.` : " Every input scored full points.";
  return { summary: `${TITLE[dim]} scores ${d.score}/100 from ${used.length} input${used.length === 1 ? "" : "s"} read in this scan.${missed.length ? ` It is a partial score: ${missed.join("; ")}, so ${missed.length > 1 ? "those checks earned" : "that check earned"} no points.` : ""}${lead}`, keyPoints: points };
}

/** 3.x: the sentences of one category. The first sentence keeps the shape notScoredReason (src/utils/scoreDisplay.ts) reads. */
function dimensionSectionV3(dim, d, at) {
  const points = noPublicCode(d) ? ["No public code found. We checked every source we have for this project."]
    : Object.entries(d?.inputs_used || {}).map(([k, u]) => `${inputSentence(k, u, at)}${d.status === "scored" ? ` (${u.points} of ${u.max} points)` : ""}`);
  for (const [k, r] of Object.entries(d?.inputs_excluded || {})) points.push(`Not counted: ${missingText(k, r)}.`);
  if (dim === "tokenomics") points.push(DEFILLAMA_LINE);
  const about = dim === "security" ? ` ${SECURITY_LINE}` : "";
  if (!d || d.score == null) return { summary: `${TITLE[dim]} is not scored in this scan (${lowerFirst(notScoredText(d))}). Missing data is not a finding about the token.${about}`, keyPoints: points };
  const notes = partialNotes(d);
  return { summary: `${TITLE[dim]} scores ${d.score}/100.${d.limit ? ` What holds it down: ${d.limit.text}.` : ""}${notes.length ? ` It is a partial score. ${notes.map((x) => `${x}.`).join(" ")}` : ""}${about}`, keyPoints: points };
}
/** 3.x: what the page needs beyond the numbers. Null for 2.x, so an old report keeps its shape. */
function v3Metadata(ds) {
  if (!ds) return {};
  return {
    limits: ds.limits || [], average: ds.average ?? null, tokenClass: isLabelled(ds) ? ds.token_class : null, limitLine: [limitLine(ds), networkNote(ds)].filter(Boolean).join(' ') || null,
    dimensionNotes: Object.fromEntries(DIMS.map((k) => [k, { limit: ds.dimensions[k]?.limit?.text ?? null, partial: partialNotes(ds.dimensions[k]) }])),
  };
}

const noDigits = (s) => typeof s === "string" && s.trim() && !/\d/.test(s);
export function reportFromScan(t, scan, old, cache) {
  const ds = scan.dimension_scores || {};
  const dims = ds.dimensions || {};
  const fd = scan.field_data || {};
  const v = (f) => (f && f.status === "ok" ? f.value : f?.value ?? null);
  const name = v(fd.market?.name) || t.report?.token_name || cache?.name || t.symbol.toUpperCase();
  const sym = t.symbol.toUpperCase();
  const scores = Object.fromEntries(DIMS.map((k) => [k, dims[k]?.score ?? null]));
  const scored = DIMS.filter((k) => scores[k] != null);
  const excluded = ds.excluded_dimensions || [];
  const at = scanTime(scan);
  const date = at.slice(0, 10);
  const overall = ds.overall ?? scan.score_total ?? null;
  const v3 = asV3(ds);
  const partial = (ds.partial || []).map((p) => (v3 ? missingText(p.input, p.why) : `${LABEL(p.input)}: ${why(p.why)}`));
  const lowest = scored.sort((a, b) => scores[a] - scores[b])[0];
  const highest = [...scored].sort((a, b) => scores[b] - scores[a])[0];
  const orc = old?.report_content || {};
  const whatIs = noDigits(orc.whatIsToken) ? orc.whatIsToken : (cache?.description || "").split(/(?<=\.)\s/).slice(0, 2).join(" ") || null;
  if (v3 && isLabelled(v3)) return labelledReport({ v3, scores, t, name, sym, fd, at, scan, whatIs, date, v });
  const section = (k) => (v3 ? dimensionSectionV3(k, dims[k], at) : dimensionSection(k, dims[k]));
  return {
    metadata: {
      scores, overallScore: overall, chainId: t.chain, tokenAddress: t.address.toLowerCase(),
      tokenName: name, tokenSymbol: sym, currentPrice: v(fd.market?.price_usd), marketCap: v(fd.market?.market_cap_usd),
      scannedAt: at, scanId: scan.id, scoringVersion: scan.scoring_version, excludedDimensions: excluded, partial: partial.length ? partial : null, ...v3Metadata(v3),
      generatedBy: "scan", generatedAt: new Date().toISOString(),
    },
    whatIsToken: whatIs,
    riskOverview: v3 ? overviewV3(v3, name, sym, date) : (overall != null ? `${name} (${sym}) scores ${overall}/100 in our scan of ${date}. ${partial.length ? `This is a partial score: a security check has no agreed answer (${partial.join("; ")}), so it earned no points. ` : ""}` : `${name} (${sym}) has no overall score in our scan of ${date}: we do not average around a dimension we could not score. `) +
      (highest && lowest && highest !== lowest ? `${TITLE[highest]} is its strongest scored dimension at ${scores[highest]}; ${TITLE[lowest]} is its weakest at ${scores[lowest]}. ` : "") +
      (excluded.length ? `Not scored: ${excluded.map((k) => `${TITLE[k]} (${notScoredWhy(dims[k])})`).join("; ")}. That is missing data, not a finding about the token. ` : "") +
      `Every number on this page comes from that scan.`,
    securityAnalysis: section("security"),
    liquidityAnalysis: section("liquidity"),
    tokenomicsAnalysis: section("tokenomics"),
    communityAnalysis: section("community"),
    developmentAnalysis: section("development"),
    howToBuy: Array.isArray(orc.howToBuy) && orc.howToBuy.every((s) => noDigits(`${s.title || ""} ${s.description || ""}`.replace(/^\s*\d+\.?/, ""))) ? orc.howToBuy : null,
    faq: v3 ? faqV3(v3, sym, date, scores) : [
      { question: `What is the ${sym} health score?`, answer: `${overall != null ? `${overall}/100${partial.length ? " (partial)" : ""}` : "No overall score"} in our scan of ${date}: ${DIMS.map((k) => `${TITLE[k]} ${scores[k] ?? "not scored"}`).join(", ")}.` },
      { question: `How often is ${sym} scanned?`, answer: `We scan it again whenever its latest scan is more than a day old and someone needs it, and this page always shows the latest scan with its date.` },
      { question: `Where does the ${sym} security score come from?`, answer: `From on-chain contract checks read in the scan (GoPlus and chain data): honeypot, pause and blacklist functions, taxes, mint and freeze authorities, and upgradeability. It is not a code audit.` },
    ],
    hero_image_url: orc.hero_image_url || null,
  };
}

function overviewV3(ds, name, sym, date) {
  // What holds the score down and what the score means stand next to the score itself (page.ts, TokenReport.tsx): not repeated here.
  const head = ds.overall != null ? `${name} (${sym}) scores ${ds.overall}/100 in our scan of ${date}.` : `Not enough data for an overall score of ${name} (${sym}) in our scan of ${date}. ${noOverallText(ds)}`;
  const partial = ds.overall != null && ds.partial?.length ? ` This is a partial score. ${ds.partial.map((p) => `${missingText(p.input, p.why)}.`).join(" ")}` : "";
  return `${head}${partial} Every number on this page comes from that scan.`;
}
function faqV3(ds, sym, date, scores) {
  const line = limitLine(ds);
  return [
    { question: `What is the ${sym} health score?`, answer: `${ds.overall != null ? `${ds.overall}/100${ds.partial?.length ? " (partial)" : ""}` : "Not enough data for an overall score"} in our scan of ${date}: ${DIMS.map((k) => `${TITLE[k]} ${scores[k] ?? "not scored"}`).join(", ")}.${line ? ` ${line}` : ""}` },
    { question: `What does the ${sym} health score measure?`, answer: `${SCOPE_LINE} It does not predict prices, and it cannot see fraud by an issuer before a court or regulator does.` },
    { question: `How often is ${sym} scanned?`, answer: `We scan it again whenever its latest scan is more than a day old and someone needs it, and this page always shows the latest scan with its date.` },
    { question: `Where does the ${sym} security score come from?`, answer: `From the contract itself, read in the scan. It is not a code audit. ${SECURITY_LINE}` },
  ];
}
/** A stablecoin, wrapped, bridged or staked token: its label and why, no scores (scoring 3.0). Still a normal scan with a date. */
function labelledReport({ v3, scores, t, name, sym, fd, at, scan, whatIs, date, v }) {
  const { label, note } = v3.token_class, line = limitLine(v3);
  const text = `${label}. ${note}${line ? ` ${line}` : ""}`;
  return {
    metadata: {
      scores, overallScore: null, chainId: t.chain, tokenAddress: t.address.toLowerCase(), tokenName: name, tokenSymbol: sym, currentPrice: v(fd.market?.price_usd), marketCap: v(fd.market?.market_cap_usd),
      scannedAt: at, scanId: scan.id, scoringVersion: scan.scoring_version, excludedDimensions: DIMS, partial: null, ...v3Metadata(v3),
      notice: { status: "labelled", label, text, newSymbol: null, sourceUrl: null }, generatedBy: "scan", generatedAt: new Date().toISOString(),
    },
    whatIsToken: whatIs,
    riskOverview: `${name} (${sym}) has no health score. ${text} We last read it on ${date}.`,
    securityAnalysis: null, liquidityAnalysis: null, tokenomicsAnalysis: null, communityAnalysis: null, developmentAnalysis: null, howToBuy: null,
    faq: [{ question: `Why does ${sym} have no health score?`, answer: text }],
    hero_image_url: null,   // the score card would show a number, or five dashes
  };
}

/** The report of a token that moved to another contract: a notice, no scan, no score (Gabriel 2026-12-26). */
export function movedReport(t, move, old) {
  const orc = old?.report_content || {};
  const sym = t.symbol.toUpperCase();
  const none = Object.fromEntries(DIMS.map((k) => [k, null]));
  return {
    metadata: {
      scores: none, overallScore: null, chainId: t.chain, tokenAddress: t.address.toLowerCase(), tokenName: old?.token_name || sym, tokenSymbol: sym,
      currentPrice: null, marketCap: null, scannedAt: null, scanId: null, scoringVersion: null, excludedDimensions: DIMS, partial: null,
      notice: noticeOf(move), generatedBy: "moved", generatedAt: new Date().toISOString(),
    },
    whatIsToken: noDigits(orc.whatIsToken) ? orc.whatIsToken : null,
    riskOverview: move.notice, securityAnalysis: null, liquidityAnalysis: null, tokenomicsAnalysis: null, communityAnalysis: null, developmentAnalysis: null, howToBuy: null,
    faq: [{ question: `Why does ${sym} have no health score?`, answer: move.notice }],
    hero_image_url: null,
  };
}
export const noticeOf = (m) => (m ? { status: m.status, text: m.notice, newSymbol: m.new_symbol || null, sourceUrl: m.source_url || null } : null);
