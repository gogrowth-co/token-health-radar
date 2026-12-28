import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium } = require('/Users/gabrielmangabeira/Documents/Gabriel Mangabeira/marketing/node_modules/playwright/index.js');
const NA = require('/Users/gabrielmangabeira/Documents/Gabriel Mangabeira/manga-os-v4/ops/lib/no_analytics.cjs');
const out = process.argv[2]; fs.mkdirSync(out, { recursive: true });
const T = { held: '0x1&address=0x3c3a81e81dc49a522a592e7622a7e711c06bf354', heldagent: '0x1&address=0x579cea1889991f68acc35ff5c3dd0621ff29b0c9', healthy: '0x1&address=0x7fc66500c84a76ad7e9c93437bfc5ac33e2ddae9', partial: '0x1&address=0x808507121b80c02388fad14726482e061b8da827', labelled: '0x1&address=0x4c9edd5852cd905f086c759e8383e09bff1e68b3', nodata: '0x1&address=0x054b8f99d15cc5b35a42a926635977d62692f0b3' };
const b = await NA.launch(chromium, { headless: true });
for (const [w, h] of [[375, 667], [360, 800], [390, 844], [1440, 900]]) {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, isMobile: w < 700, hasTouch: w < 700, colorScheme: 'dark', reducedMotion: 'reduce' });
  await ctx.addCookies([{ name: 'ths_consent', value: 'deny', url: 'http://localhost:5391' }]);
  await ctx.addInitScript(() => { try { localStorage.setItem('theme', 'dark'); } catch {} });
  await ctx.route(/\/functions\/v1\/run-token-scan/, () => new Promise(() => {}));
  await ctx.route(/\/rest\/v1\/(?!rpc\/)/, r => ['GET', 'HEAD', 'OPTIONS'].includes(r.request().method()) ? r.fallback() : r.abort());
  const p = await ctx.newPage();
  for (const [k, q] of Object.entries(T)) {
    await p.goto('http://localhost:5391/scan-result?chain=' + q, { waitUntil: 'networkidle' }).catch(() => {}); await p.waitForTimeout(4500);
    await p.evaluate(() => scrollTo(0, 0)); await p.waitForTimeout(500);
    await p.screenshot({ path: `${out}/${k}.${w}x${h}.jpg`, type: 'jpeg', quality: 72 });
    // does the lit line cross any text of the left column? horizon y vs the text rows' boxes
    const m = await p.evaluate(() => { const sec = document.querySelector('section[aria-label$="scan result"]'); const scene = sec.querySelector('.scene'); const hz = parseFloat(getComputedStyle(scene).getPropertyValue('--horizon')); const top = sec.getBoundingClientRect().top; const hy = top + hz; const hit = [...sec.querySelectorAll('p, h2, span.display-number, button, a')].filter(e => { const r = e.getBoundingClientRect(); return r.width && r.top < hy && r.bottom > hy && !e.closest('.glass.rounded-xl'); }).map(e => e.textContent.trim().slice(0, 40)); const card = sec.querySelector('.glass.rounded-xl').getBoundingClientRect(); return { hy: Math.round(hy), cardTop: Math.round(card.top), crosses: hit }; });
    console.log(k, `${w}x${h}`, JSON.stringify(m));
  }
  await ctx.close();
}
await b.close();
