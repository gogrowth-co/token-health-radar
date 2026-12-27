// The bot page never shows an empty score as a number (2026-12-26), and keeps the sentence other tools parse.
import { assert, assertEquals, assertMatch } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { renderTokenPage } from './page.ts';
import { isScore, notScoredReason, scoreBand, scoreLabel } from '../../../../src/utils/scoreDisplay.ts';

const base = { symbol: 'gt', name: 'Gate', liquidity_score: 40, community_score: 74, development_score: 22 };
const scoresOf = (html: string) => JSON.parse(html.match(/data-scores="([^"]+)"/)![1].replace(/&quot;/g, '"'));

Deno.test('no overall: said in words, no "—/100", no rating', () => {
  const html = renderTokenPage({ ...base, overall_score: null, security_score: null, tokenomics_score: null });
  assert(!html.includes('—/100'));
  assertMatch(html, /Gate \(GT\) has no overall health score yet: Security not measured, Liquidity 40\/100, Tokenomics not measured/);
  assert(!html.includes('aggregateRating'));
  assertEquals(scoresOf(html), { overall: null, security: null, liquidity: 40, tokenomics: null, community: 74, development: 22 });
});
Deno.test('scored: the parsed sentence keeps its shape and names what is missing', () => {
  const html = renderTokenPage({ ...base, overall_score: 53, security_score: 75, tokenomics_score: null });
  assertMatch(html, /health score: 53\/100\. Security 75, Liquidity 40, Tokenomics —, Community 74, Development 22\. Not measured: Tokenomics\./);
  assertEquals(scoresOf(html).overall, 53);
});
Deno.test('a real 0 stays 0', () => {
  const html = renderTokenPage({ ...base, overall_score: 34, security_score: 0, tokenomics_score: 0 });
  assertEquals(scoresOf(html).security, 0);
  assertMatch(html, /Security 0, /);
});
Deno.test('screen helpers', () => {
  assertEquals([scoreLabel(null), scoreLabel(undefined), scoreLabel(0), scoreLabel(NaN as number), scoreLabel(84)], ['Not measured', 'Not measured', '0/100', 'Not measured', '84/100']);
  assertEquals([scoreBand(null), scoreBand(0), scoreBand(60), scoreBand(80)], ['none', 'bad', 'medium', 'good']);
  assert(!isScore('75'));
  assertEquals(notScoredReason({ summary: 'Security is not scored in this scan (mint authority: sources disagree). We do not score a dimension' }), 'mint authority: sources disagree');
  assertEquals(notScoredReason('Security scores 90/100 from 6 inputs'), null);
});

const reportMod = await import('./report.ts');
Deno.test('partial: said next to the score, no rating markup, the parsed sentence unchanged', () => {
  const html = renderTokenPage({ ...base, overall_score: 53, security_score: 75, tokenomics_score: null, partial: ['mint authority: sources disagree'] });
  assertMatch(html, /health score: 53\/100\. Security 75, Liquidity 40, Tokenomics —, Community 74, Development 22\. Partial score\. /);
  assertMatch(html, /Overall \(partial\)/); assert(!html.includes('aggregateRating'));
});
Deno.test('moved: the notice, the new token, no score anywhere', () => {
  const move = { status: 'moved', notice: 'This token has moved.', new_symbol: 'ACN', source_url: 'https://example.org/a' };
  const rc = reportMod.movedReport({ symbol: 'aitech', chain: '0x38', address: '0xAB' }, move, { token_name: 'AITECH', report_content: { whatIsToken: 'A project.' } });
  assertEquals([rc.metadata.overallScore, rc.metadata.notice?.newSymbol, rc.hero_image_url], [null, 'ACN', null]);
  const html = renderTokenPage({ symbol: 'aitech', name: 'AITECH', overall_score: null, notice: rc.metadata.notice, risk_overview: rc.riskOverview, faq: rc.faq });
  assertMatch(html, /<title>AITECH Token Has Moved/); assertMatch(html, /href="[^"]*\/token\/acn">See the ACN report/);
  assert(!/\d+\/100/.test(html)); assert(!html.includes('What is the AITECH health score'));
});

// ---- scoring 3.x
const D = (score: number | null, more = {}) => ({ score, status: score === null ? 'not_scored' : 'scored', inputs_used: {}, inputs_excluded: {}, ...more });
const scan3 = (ds: Record<string, unknown>) => ({ id: 's1', scanned_at: '2026-12-27T22:20:00Z', scoring_version: '3.0.0', field_data: { scanned_at: '2026-12-27T22:20:00Z', market: { name: { status: 'ok', value: 'Aware' } } },
  dimension_scores: { scoring_version: '3.0.0', token_class: { class: 'ordinary', label: 'Token', note: '' }, limits: [], partial: [], excluded_dimensions: [], ...ds } });
const build3 = (scan: any) => {
  const rc: any = reportMod.reportFromScan({ symbol: 'aware', chain: '0x38', address: '0xCF', report: null }, scan, null, null), m = rc.metadata;
  const html = renderTokenPage({ symbol: 'aware', name: m.tokenName, overall_score: m.overallScore, partial: m.partial, notice: m.notice ?? null, v3: m, scanned_at: m.scannedAt, risk_overview: rc.riskOverview, faq: rc.faq, hero_image_url: rc.hero_image_url,
    ...Object.fromEntries(reportMod.DIMS.map((k: string) => [`${k}_score`, m.scores[k]])), security_analysis: rc.securityAnalysis, liquidity_analysis: rc.liquidityAnalysis, tokenomics_analysis: rc.tokenomicsAnalysis,
    community_analysis: rc.communityAnalysis, development_analysis: rc.developmentAnalysis });
  return { rc, m, html };
};
const LIMITS = [{ code: 'barely_trades', max: 20, text: 'It barely trades' }, { code: 'costly_exit', max: 35, text: 'Selling $10,000 would lose about 62%' }];

Deno.test('3.x held: the reason is on the page, the parsed sentence keeps its shape, Security never answers for the token', () => {
  const { m, html } = build3(scan3({ overall: 20, average: 32, limits: LIMITS, dimensions: { security: D(100), tokenomics: D(22, { inputs_used: { unlock_90d_pct_of_circ: { value: null, points: 6, max: 25 } }, partial: { unlock_90d_pct_of_circ: { why: 'unlock schedule not found', max: 0 } } }),
    liquidity: D(0, { limit: { code: 'barely_trades', max: 10, text: 'It barely trades' } }), community: D(6), development: D(0, { reason: 'no public code found', inputs_used: { people_90d: { value: 0, points: 0, max: 40 } } }) }, partial: [{ dimension: 'tokenomics', input: 'unlock_90d_pct_of_circ', why: 'unlock schedule not found' }] }));
  assertMatch(html, /health score: 20\/100\. Security 100, Liquidity 0, Tokenomics 22, Community 6, Development 0\. Partial score\. Held at 20: it barely trades\. Also found: selling \$10,000 would lose about 62%\./);
  assertEquals(m.dimensionNotes.liquidity.limit, 'It barely trades');
  for (const t of ['Unlock schedule not found.', 'No public code found.', 'DefiLlama', 'not whether the project is worth anything']) assert(html.includes(t), t);
  assert(!/Is AWARE safe|null%|NaN|undefined|Excellent/.test(html));
});
Deno.test('3.x not enough data: no number, no rating, the danger is still told, the reason is readable', () => {
  const { rc, m, html } = build3(scan3({ overall: null, average: null, overall_reason: 'not enough data: tokenomics could not be scored', limits: [LIMITS[0]], excluded_dimensions: ['tokenomics'],
    dimensions: { security: D(100), tokenomics: D(null, { reason: 'no holder list to read', inputs_excluded: { top10_tradable_pct: 'no_data' } }), liquidity: D(0), community: D(59), development: D(0) } }));
  assertEquals([m.overallScore, m.notice ?? null], [null, null]);
  assertMatch(html, /Overall \(not enough data\)/); assertMatch(html, /Found: it barely trades\./); assert(!html.includes('aggregateRating'));
  assertEquals(notScoredReason(rc.tokenomicsAnalysis), 'we could not read a holder list');
});
Deno.test('3.x stablecoin: a label, no score anywhere, no card, the scan date stays for the read-back', () => {
  const none = D(null, { reason: 'stablecoin: the scores for ordinary tokens do not apply' });
  const { rc, m, html } = build3(scan3({ overall: null, average: null, token_class: { class: 'stablecoin', label: 'Stablecoin', note: 'Built to hold a fixed price.' }, dimensions: Object.fromEntries(reportMod.DIMS.map((k: string) => [k, none])) }));
  assertEquals([m.notice.status, m.notice.label, rc.hero_image_url, m.scanId], ['labelled', 'Stablecoin', null, 's1']);
  assertMatch(html, /<title>AWARE: Stablecoin, No Health Score/); assertMatch(html, /class="grid" hidden/); assertMatch(html, /<time datetime="2026-12-27T22:20:00Z"/);
  assertEquals(Object.values(scoresOf(html)).every((v) => v === null), true);
  assert(!/\d+\/100|not measured in|What is the AWARE health score/.test(html));
});
Deno.test('2.x report: no 3.x words, the shape other tools read is the same', () => {
  const rc: any = reportMod.reportFromScan({ symbol: 'gt', chain: '0x1', address: '0xAB', report: null }, { id: 'o', scanned_at: '2026-12-20T10:00:00Z', scoring_version: '2.5.0', dimension_scores: { scoring_version: '2.5.0', overall: 61, partial: [], excluded_dimensions: [],
    dimensions: { security: D(90, { inputs_used: { honeypot: { value: false, points: 40, max: 40 } } }), tokenomics: D(50, { inputs_used: { top10_pct: { value: 40.2, points: 20, max: 40 } } }), liquidity: D(50), community: D(50), development: D(65) } } }, null, null);
  assertEquals([rc.metadata.limits, rc.metadata.dimensionNotes, rc.metadata.notice], [undefined, undefined, undefined]);
  assertEquals(rc.tokenomicsAnalysis.keyPoints[0], 'The top 10 holders own 40.2% of supply. (20 of 40 points)');
});
