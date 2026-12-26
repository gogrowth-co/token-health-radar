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
