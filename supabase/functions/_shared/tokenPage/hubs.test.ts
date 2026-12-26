import { assert, assertEquals, assertThrows } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { articleItems, syncHubs, tokenItems, withList } from './hubs.ts';

const page = (heading: string, li: string) => `<main><h1>x</h1><ul><li>menu</li></ul><!-- ths-hub-links -->
    <h2>Directories &amp; tools</h2>
    <ul>
      <li>keep me</li>
    </ul>
    <h2>${heading}</h2>
    <ul>
      ${li}
    </ul>
<!-- /ths-hub-links --></main>`;
const rows = [{ token_symbol: 'jup', token_name: 'Jupiter' }, { token_symbol: 'ACN', token_name: "A <b> & 'Co'" }, { token_symbol: 'jup', token_name: 'again' }, { token_symbol: null, token_name: 'x' }];

Deno.test('token list: every symbol once, in order, escaped', () => {
  const li = tokenItems(rows);
  assertEquals(li.length, 2);
  assert(li[0].includes('/token/acn">A &lt;b&gt; &amp; &#39;Co&#39; (ACN) risk analysis'));
});
Deno.test('only that list changes, and a second pass changes nothing', () => {
  const before = page('All token reports', '<li>old</li>'), after = withList(before, 'All token reports', tokenItems(rows));
  assert(after.includes('keep me') && after.includes('<li>menu</li>') && !after.includes('<li>old</li>'));
  assertEquals(after.replace(/<h2>All token reports[\s\S]*?<\/ul>/, ''), before.replace(/<h2>All token reports[\s\S]*?<\/ul>/, ''));
  assertEquals(withList(after, 'All token reports', tokenItems(rows)), after);
});
Deno.test('no rows, no markers or no heading: refuse, never an empty page', () => {
  assertThrows(() => withList(page('All token reports', ''), 'All token reports', []), Error, 'no rows');
  assertThrows(() => withList('<main></main>', 'All token reports', ['<li>a</li>']), Error, 'not found');
  assertThrows(() => withList(page('Other', ''), 'All token reports', ['<li>a</li>']), Error, 'not found');
});
Deno.test('articles: newest first, with the date', () => {
  const li = articleItems([{ slug: 'a', title: 'A', updated_at: '2026-05-01T00:00:00Z' }, { slug: 'b', title: null, updated_at: '2026-11-01T00:00:00Z' }]);
  assert(li[0].includes('/publications/b">b</a> <small>(updated 2026-11-01)'));
});
Deno.test('sync: writes only what changed; one failing page neither throws nor stops the other', async () => {
  const files: Record<string, string> = { 'token/index.html': page('All token reports', '<li>old</li>') };
  const q = (data: unknown) => { const o: any = { data, error: null }; o.select = () => o; o.eq = () => o; return o; };
  const db = { from: (t: string) => q(t === 'token_reports' ? rows : [{ slug: 'a', title: 'A', pages: { updated_at: '2026-05-01' } }]),
    storage: { from: () => ({ download: async (k: string) => files[k] ? { data: new Blob([files[k]]), error: null } : { data: null, error: { message: 'missing' } } }) } };
  const writes: string[] = [];
  const up = async (k: string, h: string) => { writes.push(k); files[k] = h; };
  const first = await syncHubs(db, up);
  assertEquals(first, { 'token/index.html': 'written: 2 links', 'publications/index.html': 'FAILED: download failed: missing' });
  files['publications/index.html'] = page('All publications', '<li>old</li>');
  assertEquals(await syncHubs(db, up), { 'token/index.html': 'unchanged: 2 links', 'publications/index.html': 'written: 1 links' });
  assertEquals(writes, ['token/index.html', 'publications/index.html']);
});
