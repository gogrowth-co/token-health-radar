import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('/Users/gabrielmangabeira/Documents/Gabriel Mangabeira/marketing/node_modules/playwright/index.js');
const NA = require('/Users/gabrielmangabeira/Documents/Gabriel Mangabeira/manga-os-v4/ops/lib/no_analytics.cjs');
const b = await NA.launch(chromium, { headless: true });
for (const [w, h] of [[390, 844], [1440, 900]]) {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, colorScheme: 'dark', reducedMotion: 'reduce' });
  await ctx.addCookies([{ name: 'ths_consent', value: 'deny', url: 'http://localhost:5391' }]);
  await ctx.route(/\/functions\/v1\/run-token-scan/, () => new Promise(() => {}));
  await ctx.route(/\/rest\/v1\/(?!rpc\/)/, r => ['GET', 'HEAD', 'OPTIONS'].includes(r.request().method()) ? r.fallback() : r.abort());
  const p = await ctx.newPage(); await p.goto('http://localhost:5391/scan-result?chain=0x1&address=0x514910771af9ca656af840dff83e8264ecf986ca', { waitUntil: 'networkidle' }); await p.waitForTimeout(4000);
  await p.evaluate(() => scrollTo(0, document.documentElement.scrollHeight)); await p.waitForTimeout(900);
  await p.evaluate(() => scrollTo(0, document.documentElement.scrollHeight)); await p.waitForTimeout(600);
  console.log(w, JSON.stringify(await p.evaluate(() => { const bar = [...document.querySelectorAll('div.fixed.bottom-0')].find(e => /Create Free Account/.test(e.textContent)); const ft = document.querySelector('footer'); const last = ft.querySelector('p:last-of-type') || ft; return { barTop: bar ? Math.round(bar.getBoundingClientRect().top) : null, footerTextBottom: Math.round([...ft.querySelectorAll('p')].pop().getBoundingClientRect().bottom) }; })));
  if (w === 390) await p.screenshot({ path: 'footer-end.jpg', type: 'jpeg', quality: 70 });
  await ctx.close();
}
await b.close();
