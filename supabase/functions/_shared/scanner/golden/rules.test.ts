// The daily test's own rules, offline (deno test this file alone; golden.test.ts runs the live set).
import { assertEquals } from 'jsr:@std/assert@1';
Deno.env.set('GOLDEN_ONLY', 'none');
const { checkExpectations } = await import('./golden.test.ts');
const ref = { source: 'x', fetched_at: '2026-12-26T00:00:00Z' };
const f = (value: unknown, o: Record<string, unknown> = {}) => ({ value, status: 'ok', sources: [ref], ...o });
const rec = (o: Record<string, any>) => ({ market: { circulating_supply: f(100, { corroborated: true }), ...o.market }, chain: { decimals: f(18), top10_pct: f(50), ...o.chain }, unlocks: { ...o.unlocks }, derived: {}, quality: { flags: [] } }) as any;
const run = (r: any, e: any) => { const lost: string[] = []; return [checkExpectations(r, e, lost).length, lost.length]; };

Deno.test('a fact must match; a moving number may move, not jump', () => {
  assertEquals(run(rec({}), { 'chain.decimals': { eq: 6 } }), [1, 0]);
  const e = { 'market.circulating_supply': { approx: 110, rel: 0.02, status: 'ok' } };
  assertEquals(run(rec({ market: { circulating_supply: f(105, { status: 'disputed', reason: 'sources_disagree' }) } }), e), [0, 0]);
  assertEquals(run(rec({ market: { circulating_supply: f(1100) } }), e), [1, 0]);   // a factor of ten
  assertEquals(run(rec({ market: { circulating_supply: f(null, { status: 'unknown', reason: 'no_data' }) } }), e), [1, 0]);   // gone for good
});
Deno.test('an answer lost for now is counted, not failed', () => {
  assertEquals(run(rec({ chain: { top10_pct: f(null, { status: 'unknown', reason: 'rate_limited' }) } }), { 'chain.top10_pct': { approx: 50, abs: 3 } }), [0, 1]);
  assertEquals(run(rec({ chain: { mint: f(false, { lost: 'timeout' }) } }), { 'chain.mint': { eq: false, corroborated: true } }), [0, 1]);
});
Deno.test('a dated unlock: exact before its day, ahead of today after it', () => {
  const e = (d: string) => ({ 'unlocks.next_unlock_date': { eq: d }, 'unlocks.next_unlock_amount': { approx: 5, rel: 0.01 } });
  assertEquals(run(rec({ unlocks: { next_unlock_date: f('2099-02-01'), next_unlock_amount: f(5) } }), e('2099-01-01')), [1, 0]);
  assertEquals(run(rec({ unlocks: { next_unlock_date: f('2099-02-01'), next_unlock_amount: f(9) } }), e('2020-01-01')), [0, 0]);
  assertEquals(run(rec({ unlocks: { next_unlock_date: f('2020-01-01'), next_unlock_amount: f(5) } }), e('2020-01-01')), [1, 0]);
});
