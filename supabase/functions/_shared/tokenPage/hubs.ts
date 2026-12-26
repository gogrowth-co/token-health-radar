// The link lists on the /token and /publications pages crawlers read (seo-snapshots bucket). A script wrote them once in August 2026
// and nothing added later pages: on 2026-12-26 the ACN token page and 10 of 25 articles were missing. The page refresh now rebuilds both
// lists from the database (hourly, and as soon as a token page is created) and writes a file only when its list changed.
const SITE = 'https://tokenhealthscan.com';
const OPEN = '<!-- ths-hub-links -->', CLOSE = '<!-- /ths-hub-links -->';
const esc = (s: unknown) => String(s ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');

export type TokenRow = { token_symbol: string | null; token_name: string | null };
export type ArticleRow = { slug: string; title: string | null; updated_at: string | null };

export function tokenItems(rows: TokenRow[]): string[] {
  const bySymbol = new Map<string, string>();
  for (const r of rows) {
    const s = (r.token_symbol ?? '').trim().toLowerCase();
    if (s && !bySymbol.has(s)) bySymbol.set(s, `<li><a href="${SITE}/token/${encodeURIComponent(s)}">${esc(r.token_name || s.toUpperCase())} (${esc(s.toUpperCase())}) risk analysis</a></li>`);
  }
  return [...bySymbol].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, li]) => li);
}

export function articleItems(rows: ArticleRow[]): string[] {
  return [...rows].sort((a, b) => (b.updated_at ?? '').localeCompare(a.updated_at ?? '') || a.slug.localeCompare(b.slug)).map((r) =>
    `<li><a href="${SITE}/publications/${encodeURIComponent(r.slug)}">${esc(r.title || r.slug)}</a>${r.updated_at ? ` <small>(updated ${r.updated_at.slice(0, 10)})</small>` : ''}</li>`);
}

/** The page with the <ul> under `heading` replaced, everything else byte for byte. Throws when the list is not where it belongs. */
export function withList(html: string, heading: string, items: string[]): string {
  if (!items.length) throw new Error(`no rows for "${heading}": the current list stays`);
  const from = html.indexOf(OPEN), to = html.indexOf(CLOSE);
  const h = from < 0 || to < from ? -1 : html.indexOf(`<h2>${heading}</h2>`, from);
  const start = h < 0 ? -1 : html.indexOf('<ul>', h), end = start < 0 ? -1 : html.indexOf('</ul>', start);
  if (end < 0 || end > to) throw new Error(`"${heading}" list not found: the current page stays`);
  return `${html.slice(0, start)}<ul>\n${items.map((li) => `      ${li}`).join('\n')}\n    ${html.slice(end)}`;
}

/** Never throws: a list that cannot be rebuilt must not fail a token page. Returns what happened per page. */
// deno-lint-ignore no-explicit-any
export async function syncHubs(supabase: any, upload: (key: string, html: string) => Promise<void>): Promise<Record<string, string>> {
  const rowsOf = (r: { data: unknown; error: { message: string } | null }) => { if (r.error) throw new Error(r.error.message); return r.data as any[]; };
  const hubs: Array<[string, string, () => Promise<string[]>]> = [
    ['token/index.html', 'All token reports', async () => tokenItems(rowsOf(await supabase.from('token_reports').select('token_symbol, token_name')))],
    ['publications/index.html', 'All publications', async () => articleItems(rowsOf(await supabase.from('page_translations')
      .select('slug, title, pages!inner(status, updated_at)').eq('language', 'en').eq('pages.status', 'published'))
      .map((r) => ({ slug: r.slug, title: r.title, updated_at: r.pages?.updated_at ?? null })))],
  ];
  const out: Record<string, string> = {};
  for (const [key, heading, items] of hubs) {
    try {
      const { data, error } = await supabase.storage.from('seo-snapshots').download(key);
      if (error || !data) throw new Error(`download failed: ${error?.message ?? 'empty'}`);
      const html = await data.text(), li = await items(), next = withList(html, heading, li);
      if (next !== html) await upload(key, next);
      out[key] = `${next === html ? 'unchanged' : 'written'}: ${li.length} links`;
    } catch (e) {
      out[key] = `FAILED: ${(e as Error).message}`;
      console.error(`[hubs] ${key}: ${(e as Error).message}`);
    }
  }
  return out;
}
