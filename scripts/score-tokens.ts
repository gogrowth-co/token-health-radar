// Score tokens with the live collectors, no database: `deno run -A scripts/score-tokens.ts list.json out.json [parallel]`.
// list.json = [{ "name", "address", "chain", "group"? }]. Needs the scanner's provider keys in the environment.
import { collectToken, quality } from '../supabase/functions/_shared/scanner/collect.ts';
import { collectSocial } from '../supabase/functions/_shared/scanner/collect-social.ts';
import { ScanContext } from '../supabase/functions/_shared/scanner/http.ts';
import { scoreRecord } from '../supabase/functions/_shared/scanner/scoring.ts';

const [listFile, outFile, parallel = '4'] = Deno.args;
const list = JSON.parse(await Deno.readTextFile(listFile));
let done: Record<string, any> = {};
try { done = JSON.parse(await Deno.readTextFile(outFile)); } catch { /* first run */ }
const queue = list.filter((t: any) => !done[t.name]?.score);
await Promise.all(Array.from({ length: Number(parallel) }, async () => {
  for (let t = queue.shift(); t; t = queue.shift()) {
    const t0 = Date.now();
    try {
      const ctx = new ScanContext();
      const rec = await collectToken(t.address, t.chain, { ctx });
      await collectSocial(ctx, rec);
      rec.quality = quality(rec, ctx, rec.quality.flags);
      const score = scoreRecord(rec);
      done[t.name] = { ...t, score, record: rec };
      const d = score.dimensions;
      console.log(`${t.name.padEnd(12)} ${String(score.overall ?? '-').padStart(4)} avg ${score.average ?? '-'} | S ${d.security.score} T ${d.tokenomics.score} L ${d.liquidity.score} C ${d.community.score} D ${d.development.score} | ${score.token_class?.class} | ${(score.limits ?? []).map((l) => l.text).join('; ')}${score.overall_reason ? ` | ${score.overall_reason}` : ''} (${Math.round((Date.now() - t0) / 1000)}s)`);
    } catch (e) { done[t.name] = { ...t, error: String((e as Error)?.message ?? e) }; console.log(`${t.name.padEnd(12)} ERROR ${done[t.name].error.slice(0, 160)}`); }
    await Deno.writeTextFile(outFile, JSON.stringify(done));
  }
}));
