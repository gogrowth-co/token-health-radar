#!/usr/bin/env node
// Rebuild supabase/functions/_shared/scanner/unlock-slugs.ts from DefiLlama's unlock index (one 24 MB download, no key).
// Usage: node scripts/build-unlock-slugs.mjs
import { readFileSync, writeFileSync } from 'node:fs';
const file = new URL('../supabase/functions/_shared/scanner/unlock-slugs.ts', import.meta.url);
const get = async (u) => { const r = await fetch(u); if (!r.ok) throw new Error(`${u}: ${r.status}`); return r.json(); };
const base = 'https://defillama-datasets.llama.fi';
const [index, list] = await Promise.all([get(`${base}/emissionsIndex`), get(`${base}/emissionsProtocolsList`)]);
const slugs = new Set(list);
const map = {};
for (const x of index.data) {
  const id = x.gecko_id ?? (String(x.token ?? '').startsWith('coingecko:') ? x.token.slice(10) : null);
  if (id && slugs.has(x.protocolSlug) && x.protocolSlug !== id) map[id] = x.protocolSlug;
}
if (Object.keys(map).length < 100) throw new Error(`only ${Object.keys(map).length} entries: the index changed shape, nothing written`);
const head = readFileSync(file, 'utf8').split('export const')[0];
writeFileSync(file, `${head}export const UNLOCK_SLUGS: Record<string, string> = {\n${Object.keys(map).sort().map((k) => `  ${JSON.stringify(k)}: ${JSON.stringify(map[k])}`).join(',\n')},\n};\n`);
console.log(`${Object.keys(map).length} entries`);
