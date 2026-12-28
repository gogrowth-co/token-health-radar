// where does a page open? no scrolling by the test
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('/Users/gabrielmangabeira/Documents/Gabriel Mangabeira/marketing/node_modules/playwright/index.js');
const NA = require('/Users/gabrielmangabeira/Documents/Gabriel Mangabeira/manga-os-v4/ops/lib/no_analytics.cjs');
const b = await NA.launch(chromium, { headless: true });
await Promise.all(process.argv.slice(2).flatMap(B => [[390, 844], [1440, 900]].map(async ([w, h]) => {
  const c = await b.newContext({ viewport: { width: w, height: h } }); await c.addCookies([{ name: 'ths_consent', value: 'deny', url: B }]);
  await c.route(/\/functions\/v1\/run-token-scan/, () => new Promise(() => {})); await c.route(/\/rest\/v1\/(?!rpc\/)/, r => ['GET', 'HEAD', 'OPTIONS'].includes(r.request().method()) ? r.fallback() : r.abort());
  const p = await c.newPage(); await p.goto(B + '/scan-result?chain=0x1&address=0x514910771af9ca656af840dff83e8264ecf986ca', { waitUntil: 'networkidle' }).catch(() => {}); await p.waitForTimeout(5000);
  console.log(B, w, JSON.stringify(await p.evaluate(() => ({ scrollY: Math.round(scrollY), page: document.documentElement.scrollHeight })))); await p.screenshot({ path: `openpos.${new URL(B).hostname}.${w}.jpg`, type: 'jpeg', quality: 70 }); })));
await b.close();
