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
  assertEquals([rc.metadata.overallScore, rc.metadata.notice.newSymbol, rc.hero_image_url], [null, 'ACN', null]);
  const html = renderTokenPage({ symbol: 'aitech', name: 'AITECH', overall_score: null, notice: rc.metadata.notice, risk_overview: rc.riskOverview, faq: rc.faq });
  assertMatch(html, /<title>AITECH Token Has Moved/); assertMatch(html, /href="[^"]*\/token\/acn">See the ACN report/);
  assert(!/\d+\/100/.test(html)); assert(!html.includes('What is the AITECH health score'));
});
