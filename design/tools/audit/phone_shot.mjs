import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('/Users/gabrielmangabeira/Documents/Gabriel Mangabeira/marketing/node_modules/playwright/index.js');
const NA = require('/Users/gabrielmangabeira/Documents/Gabriel Mangabeira/manga-os-v4/ops/lib/no_analytics.cjs');
const b = await NA.launch(chromium, { headless: true });
const mk = async (w, h, mobile) => { const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, isMobile: mobile, hasTouch: mobile, colorScheme: 'dark', reducedMotion: 'reduce' });
  await ctx.addCookies([{ name: 'ths_consent', value: 'deny', url: 'http://localhost:5391' }]);
  await ctx.route(/\/functions\/v1\/run-token-scan/, () => new Promise(() => {}));
  await ctx.route(/\/rest\/v1\/(?!rpc\/)/, r => ['GET', 'HEAD', 'OPTIONS'].includes(r.request().method()) ? r.fallback() : r.abort());
  const p = await ctx.newPage(); await p.goto('http://localhost:5391/scan-result?chain=0x1&address=0x808507121b80c02388fad14726482e061b8da827', { waitUntil: 'networkidle' }); await p.waitForTimeout(5000); await p.evaluate(() => scrollTo(0, 0)); await p.waitForTimeout(600); return p; };
// 1. product pictures for the home page: desktop hero and phone hero
let p = await mk(1024, 800, false); let box = await p.locator('section[aria-label$="scan result"]').boundingBox();
await p.screenshot({ path: 'product.png', fullPage: true, clip: { x: 0, y: box.y, width: 1024, height: Math.round(box.height) } });
p = await mk(390, 844, true); box = await p.locator('section[aria-label$="scan result"]').boundingBox();
const card = await p.locator('section[aria-label$="scan result"] .glass.rounded-xl').first().boundingBox();
await p.screenshot({ path: 'product-phone.png', fullPage: true, clip: { x: 0, y: box.y, width: 390, height: Math.round(card.y + card.height + 24 - box.y) } });
// 2. proof of the signup bar: absent at the top, present after the hero has scrolled away, absent again at the top
const bar = () => p.evaluate(() => [...document.querySelectorAll('div.fixed.bottom-0')].filter(e => /Create Free Account|Upgrade to Pro/.test(e.textContent)).map(e => Math.round(e.getBoundingClientRect().height)));
const atTop = await bar(); await p.screenshot({ path: 'bar-top.jpg', type: 'jpeg', quality: 70 });
await p.evaluate(() => scrollTo(0, 1400)); await p.waitForTimeout(700); const scrolled = await bar(); await p.screenshot({ path: 'bar-scrolled.jpg', type: 'jpeg', quality: 70 });
await p.evaluate(() => scrollTo(0, 0)); await p.waitForTimeout(700); const back = await bar();
// 3. a row of the hero opens its category and brings the detail into view
await p.locator('button[aria-label^="Liquidity"]').click(); await p.waitForTimeout(1200);
const tab = await p.evaluate(() => ({ active: document.querySelector('[role=tab][data-state=active]')?.textContent?.trim(), y: Math.round(document.getElementById('category-detail').getBoundingClientRect().top) }));
console.log(JSON.stringify({ atTop, scrolled, back, tab }));
await b.close();
