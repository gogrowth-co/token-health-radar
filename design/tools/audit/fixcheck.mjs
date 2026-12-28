import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('/Users/gabrielmangabeira/Documents/Gabriel Mangabeira/marketing/node_modules/playwright/index.js');
const NA = require('/Users/gabrielmangabeira/Documents/Gabriel Mangabeira/manga-os-v4/ops/lib/no_analytics.cjs');
const B = 'http://localhost:5394';
const b = await NA.launch(chromium, { headless: true });
const mk = async (w, h, theme) => { const ctx = await b.newContext({ viewport: { width: w, height: h }, isMobile: w < 700, hasTouch: w < 700, colorScheme: theme, reducedMotion: 'reduce' });
  await ctx.addCookies([{ name: 'ths_consent', value: 'deny', url: B }]); await ctx.addInitScript(t => { try { localStorage.setItem('theme', t); } catch {} }, theme);
  await ctx.route(/\/functions\/v1\/run-token-scan/, () => new Promise(() => {}));
  await ctx.route(/\/rest\/v1\/(?!rpc\/)/, r => ['GET', 'HEAD', 'OPTIONS'].includes(r.request().method()) ? r.fallback() : r.abort());
  return ctx.newPage(); };
// 1. home search: results readable in both themes, list not clipped, Scan Now works
for (const theme of ['dark', 'light']) {
  const p = await mk(1440, 900, theme); await p.goto(B + '/', { waitUntil: 'networkidle' }); await p.waitForTimeout(1200);
  const input = p.locator('input').first(); await input.click(); await input.type('pepe', { delay: 60 }); await p.waitForTimeout(3500);
  const dd = await p.evaluate(() => { const d = document.querySelector('.off-scene'); if (!d) return null; const r = d.getBoundingClientRect(); const sec = d.closest('section').getBoundingClientRect(); const rows = [...d.querySelectorAll('*')].filter(e => e.children.length === 0 && e.textContent.trim()).slice(0, 6).map(e => [e.textContent.trim().slice(0, 18), getComputedStyle(e).color, e.tagName]); return { h: Math.round(r.height), bottom: Math.round(r.bottom), sectionBottom: Math.round(sec.bottom), bg: getComputedStyle(d).backgroundColor, rows, visibleAtBottom: document.elementFromPoint(r.left + 40, Math.min(innerHeight - 2, r.bottom - 6))?.closest('.off-scene') ? true : false }; });
  console.log('search', theme, JSON.stringify(dd));
  await p.screenshot({ path: `fx/search.${theme}.jpg`, type: 'jpeg', quality: 72 });
  await p.keyboard.press('Escape'); await p.locator('body').click({ position: { x: 5, y: 300 } });
  await p.getByRole('button', { name: 'Scan Now' }).click(); await p.waitForTimeout(1500);
  console.log('scan now ->', theme, p.url().replace(B, ''));
  await p.context().close();
}
// 2. phone menu open
{ const p = await mk(390, 844, 'dark'); await p.goto(B + '/pricing', { waitUntil: 'networkidle' }); await p.getByRole('button', { name: 'Toggle menu' }).click(); await p.waitForTimeout(500);
  console.log('menu', JSON.stringify(await p.evaluate(() => { const pnl = [...document.querySelectorAll('div.fixed')].find(e => /Menu/.test(e.textContent) && e.className.includes('w-64')); const r = pnl?.getBoundingClientRect(); return { h: r && Math.round(r.height), bg: pnl && getComputedStyle(pnl).backgroundColor, parent: pnl?.parentElement?.parentElement?.tagName }; })));
  await p.screenshot({ path: 'fx/menu.390.jpg', type: 'jpeg', quality: 72 }); await p.context().close(); }
// 3. the other fixed screens
for (const [name, path, w, h, theme] of [['comparison', '/token-sniffer-vs-tokenhealthscan', 1440, 900, 'light'], ['directory', '/token', 1440, 900, 'dark'], ['agents360', '/ai-agents', 360, 800, 'dark'], ['loading', '/scan-loading?chain=0x1&address=0x514910771af9ca656af840dff83e8264ecf986ca', 1440, 900, 'dark'], ['held390', '/scan-result?chain=0x1&address=0x3c3a81e81dc49a522a592e7622a7e711c06bf354', 390, 844, 'dark'], ['long768', '/scan-result?chain=0x89&address=0x7ceb23fd6bc0add59e62ac25578270cff1b9f619', 768, 1024, 'dark'], ['healthy1440light', '/scan-result?chain=0x1&address=0x7fc66500c84a76ad7e9c93437bfc5ac33e2ddae9', 1440, 900, 'light']]) {
  const p = await mk(w, h, theme); await p.goto(B + path, { waitUntil: name === 'loading' ? 'domcontentloaded' : 'networkidle' }).catch(() => {}); await p.waitForTimeout(name === 'loading' ? 3000 : 4500);
  if (name === 'comparison') console.log('comparison h1', JSON.stringify(await p.evaluate(() => { const h = document.querySelector('h1'); return [h.textContent.trim().slice(0, 40), getComputedStyle(h).fontSize, getComputedStyle(h).fontFamily.split(',')[0]]; })));
  if (name === 'healthy1440light') console.log('fonts', JSON.stringify(await p.evaluate(async () => { await document.fonts.ready; return [...document.fonts].filter(f => f.status === 'loaded').map(f => f.family + ' ' + f.weight).slice(0, 6); })), 'h1', await p.evaluate(() => document.querySelectorAll('h1').length));
  await p.screenshot({ path: `fx/${name}.jpg`, type: 'jpeg', quality: 72 }); await p.context().close();
}
// 4. token report: no empty How to Buy box, article table header readable
{ const p = await mk(1440, 900, 'light'); await p.goto(B + '/token/link', { waitUntil: 'networkidle' }); await p.waitForTimeout(4000);
  console.log('how to buy', JSON.stringify(await p.evaluate(() => { const h = [...document.querySelectorAll('h2')].find(e => /How to Buy/.test(e.textContent)); if (!h) return 'section absent'; const card = h.parentElement.querySelector('.rounded-lg'); return { textLen: card?.textContent.trim().length }; })));
  await p.goto(B + '/publications', { waitUntil: 'networkidle' }); await p.waitForTimeout(2000); const href = (await p.$$eval('a[href]', as => as.map(a => a.getAttribute('href')))).find(x => /^\/publications\/[^/]+$/.test(x || ''));
  await p.goto(B + href, { waitUntil: 'networkidle' }); await p.waitForTimeout(2500);
  console.log('article th', href, JSON.stringify(await p.evaluate(() => { const th = document.querySelector('thead th'); if (!th) return 'no table'; const cs = getComputedStyle(th); return [cs.color, cs.backgroundColor]; })));
  await p.context().close(); }
await b.close();
