// The words of a 3.x result: a held score never reads well, and nothing missing reads as a fact.
import { assert, assertEquals, assertMatch } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { INPUT_WORDS, asV3, dimensionLevel, inputSentence, limitLine, limitSummary, missingText, noOverallText, partialNotes, verdictText, type V3Dimension, type V3Score } from './scoreText.ts';

const dim = (score: number | null, more: Partial<V3Dimension> = {}): V3Dimension => ({ score, status: score === null ? 'not_scored' : 'scored', inputs_used: {}, inputs_excluded: {}, ...more });
const BARELY = { code: 'barely_trades', max: 20, text: 'It barely trades' }, COSTLY = { code: 'costly_exit', max: 35, text: 'Selling $10,000 would lose about 62%' };
const score = (more: Partial<V3Score> = {}): V3Score => ({ scoring_version: '3.0.0', overall: 80, average: 80, limits: [], token_class: { class: 'ordinary', label: 'Token', note: '' },
  dimensions: { security: dim(100), tokenomics: dim(60), liquidity: dim(90), community: dim(70), development: dim(75) }, ...more });

Deno.test('only 3.x comes through; 2.x, a missing result and an old cache do not', () => {
  assert(asV3(score()));
  for (const old of [null, undefined, {}, { scoring_version: '3.0.0' }, { scoring_version: '2.5.0', dimensions: {} }, { dimensions: {} }]) assertEquals(asV3(old), null);
});
Deno.test('held: the strictest finding is the reason, the others are listed', () => {
  const s = score({ overall: 20, average: 32, limits: [BARELY, COSTLY] });
  assertEquals(limitSummary(s), { held: true, headline: 'Held at 20: it barely trades', others: ['Selling $10,000 would lose about 62%'] });
  assertEquals(limitLine(s), 'Held at 20: it barely trades. Also found: selling $10,000 would lose about 62%.');
});
Deno.test('an average below the limit is not "held", and the finding is still told', () => {
  assertEquals(limitLine(score({ overall: 15, average: 15, limits: [BARELY] })), 'Found: it barely trades.');
});
Deno.test('a finding always reads as high risk, also at 40 and without an overall', () => {
  assertMatch(verdictText(score({ overall: 20, average: 66, limits: [BARELY] })), /^High risk token \(20\/100\)\. Held at 20: it barely trades\./);
  assertMatch(verdictText(score({ overall: 40, average: 66, limits: [{ code: 'crashed', max: 40, text: 'The price fell 80% in 30 days' }] })), /^High risk token \(40\/100\)\. Held at 40: the price fell/);
  const none = score({ overall: null, average: null, limits: [BARELY], overall_reason: 'not enough data: tokenomics could not be scored' });
  none.dimensions.tokenomics = dim(null, { reason: 'no holder list to read' });
  assertMatch(verdictText(none), /^Not enough data\. Tokenomics could not be scored: we could not read a holder list\. .*High risk\. Found: it barely trades\.$/);
  assertMatch(verdictText(score()), /^Healthy token \(80\/100\)\. Weakest dimension: tokenomics at 60/);
});
Deno.test('a labelled token gets its label, no verdict on health, and still its dangers', () => {
  const s = score({ overall: null, average: null, token_class: { class: 'stablecoin', label: 'Stablecoin', note: 'Built to hold a fixed price.' }, limits: [BARELY] });
  assertEquals(noOverallText(s), 'Built to hold a fixed price.');
  assertEquals(verdictText(s), 'Not scored. Stablecoin: Built to hold a fixed price. High risk. Found: it barely trades.');
});
Deno.test('Security says "Clean contract", and a category held by a finding gets no good word', () => {
  assertEquals(dimensionLevel('security', dim(100)).word, 'Clean contract');
  assertEquals(dimensionLevel('liquidity', dim(90)).word, 'Excellent');
  assertEquals(dimensionLevel('security', dim(40, { limit: { code: 'source_hidden', max: 40, text: 'x' } })), { level: 'low', word: 'Needs Improvement' });
});
Deno.test('codes become words, the engine sentences stay', () => {
  assertEquals(missingText('holder_count', 'rate_limited'), 'Holders: a data source did not answer');
  assertEquals(missingText('mint_authority_active', 'provider_failed (a source did not answer)'), 'Creating more tokens: a data source did not answer');
  assertEquals(missingText('pausable', 'disputed (sources_disagree)'), 'Pausing transfers: sources disagree');
  assertEquals(partialNotes(dim(50, { partial: { unlock_90d_pct_of_circ: { why: 'unlock schedule not found', max: 0 } } })), ['Unlock schedule not found']);
});
Deno.test('input sentences: a missing schedule is not a number, small numbers read well, the online reading has its time', () => {
  const u = (value: unknown, points = 0) => ({ value, points, max: 25 });
  assertEquals(inputSentence('unlock_90d_pct_of_circ', u(null, 6)), 'Unlock schedule not found.');
  assertEquals(inputSentence('slippage_10k_pct', u(61.858)), 'Selling $10,000 would lose about 62%.');
  assertEquals(inputSentence('slippage_10k_pct', u(0.04)), 'Selling $10,000 would lose less than 0.1%.');
  assertMatch(inputSentence('x_people_per_day', u(0.01)), /^Fewer than one person a day/);
  assertMatch(inputSentence('x_people_per_day', u(6.96)), /^About 7 different people a day post/);
  assertMatch(inputSentence('online_now', u(1766), '2026-12-27T22:20:11Z'), /One reading at 22:20 UTC\. This changes during the day\./);
  assertEquals(inputSentence('mint_authority_active', u(true, 15)), 'More tokens can be created, but its ownership was given up.');
  assertEquals(inputSentence('people_90d', u(1)), '1 person wrote code in the last 90 days.');
});
Deno.test('house rules: no em dash and never the word safe', () => {
  for (const [k, w] of Object.entries(INPUT_WORDS)) for (const v of [true, false, 0, 1, 55]) assert(!/\u2014|\bsafe/i.test(`${w.title} ${inputSentence(k, { value: v, points: 0, max: 1 })}`), k);
});
Deno.test('every input the engine can use has words here', async () => {
  const src = await Deno.readTextFile(new URL('./scanner/scoring.ts', import.meta.url));
  const names = new Set([...src.matchAll(/s\.(?:read|add|skip|note)\('([a-z0-9_]+)'/g)].map((m) => m[1]));
  assert(names.size >= 20, `found ${names.size}`);
  for (const n of names) assert(INPUT_WORDS[n], `no words for ${n}`);
});
