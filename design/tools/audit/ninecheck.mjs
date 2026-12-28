// Drives the nine findings of the second code review, on the production build.
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium } = require('/Users/gabrielmangabeira/Documents/Gabriel Mangabeira/marketing/node_modules/playwright/index.js');
const NA = require('/Users/gabrielmangabeira/Documents/Gabriel Mangabeira/manga-os-v4/ops/lib/no_analytics.cjs');
const B = 'http://localhost:5394'; fs.mkdirSync('nc', { recursive: true });
const b = await NA.launch(chromium, { headless: true });
const mk = async (w, h, theme = 'dark') => { const ctx = await b.newContext({ viewport: { width: w, height: h }, isMobile: w < 900, hasTouch: w < 900, colorScheme: theme, reducedMotion: 'reduce' });
  await ctx.addCookies([{ name: 'ths_consent', value: 'deny', url: B }]); await ctx.addInitScript(t => { try { if (!localStorage.getItem('theme')) localStorage.setItem('theme', t); } catch {} }, theme);
  await ctx.route(/\/functions\/v1\/run-token-scan/, () => new Promise(() => {}));
  await ctx.route(/\/rest\/v1\/(?!rpc\/)/, r => ['GET', 'HEAD', 'OPTIONS'].includes(r.request().method()) ? r.fallback() : r.abort());
  return ctx.newPage(); };
const shot = (p, n) => p.screenshot({ path: `nc/${n}.jpg`, type: 'jpeg', quality: 72 });
const say = (n, ok, d) => console.log(ok ? 'ok  ' : 'BAD ', n, typeof d === 'string' ? d : JSON.stringify(d));
const jobs = {
  async link() { for (const t of ['dark', 'light']) { const p = await mk(1440, 900, t); await p.goto(B + '/auth', { waitUntil: 'networkidle' }); const c = await p.getByText('Forgot password?').evaluate(e => getComputedStyle(e).color); say('N1 link colour ' + t, c !== 'rgb(61, 103, 255)', c); await p.context().close(); } },
  async address() { const p = await mk(1440, 900); await p.goto(B + '/', { waitUntil: 'networkidle' }); const i = p.locator('input').first(); await i.fill('0x514910771af9ca656af840dff83e8264ecf986ca'); await p.waitForTimeout(300); await p.getByRole('button', { name: 'Scan Now' }).click(); await p.waitForTimeout(9000);
    const d = await p.evaluate(() => ({ url: location.pathname + location.search, input: document.querySelector('main input')?.value, hit: /chainlink/i.test(document.querySelector('main').innerText), text: document.querySelector('main').innerText.replace(/\s+/g, ' ').slice(0, 260) })); say('N2 pasted address', d.input?.startsWith('0x5149') && d.hit, d); await shot(p, 'address'); await p.context().close(); },
  async menu() { const p = await mk(844, 390); await p.goto(B + '/', { waitUntil: 'networkidle' }); const btn = p.getByRole('button', { name: 'Open menu' }); await btn.focus(); await p.keyboard.press('Enter'); await p.waitForTimeout(700);
    const inside = () => p.evaluate(() => !!document.activeElement.closest('[role=dialog]')); const first = await inside(); let all = true; for (let i = 0; i < 14; i++) { await p.keyboard.press('Tab'); all = all && await inside(); }
    await p.getByRole('dialog').getByRole('link', { name: 'Sign Up' }).scrollIntoViewIfNeeded(); await p.waitForTimeout(200);
    const s = await p.evaluate(() => { const d = document.querySelector('[role=dialog]'); const a = [...d.querySelectorAll('a')].pop().getBoundingClientRect(); return { scrolls: d.scrollHeight > d.clientHeight, signUpVisible: a.bottom <= innerHeight && a.top >= 0, bodyLocked: getComputedStyle(document.body).overflow }; }); await shot(p, 'menu-landscape');
    await p.keyboard.press('Escape'); await p.waitForTimeout(600); const back = await p.evaluate(() => [document.activeElement.getAttribute('aria-label'), document.activeElement.getAttribute('aria-expanded'), !!document.querySelector('[role=dialog]')]);
    say('N3 menu', first && all && s.scrolls && s.signUpVisible && back[0] === 'Open menu' && !back[2], { first, all, ...s, back });
    await btn.click(); await p.waitForTimeout(500); await p.getByRole('dialog').getByRole('link', { name: 'Pricing' }).click(); await p.waitForTimeout(1200); say('N3 link closes', await p.evaluate(() => location.pathname === '/pricing' && !document.querySelector('[role=dialog]')), p.url().replace(B, '')); await p.context().close(); },
  async tab() { for (const cat of ['Development', 'Security']) { const p = await mk(390, 844); await p.goto(B + '/scan-result?chain=0x1&address=0x514910771af9ca656af840dff83e8264ecf986ca', { waitUntil: 'networkidle' }).catch(() => {}); await p.waitForTimeout(4000);
    await p.locator('section button', { hasText: cat }).first().click(); await p.waitForTimeout(1200);
    const d = await p.evaluate(() => { const t = document.querySelector('[role=tab][data-state=active]'), l = t.closest('[role=tablist]').getBoundingClientRect(), r = t.getBoundingClientRect(); return { tab: t.textContent.trim(), inStrip: r.left >= l.left - 1 && r.right <= l.right + 1, onScreen: r.top >= 0 && r.bottom <= innerHeight, focus: document.activeElement.getAttribute('role'), tooltip: !!document.querySelector('[role=tooltip]') }; });
    say('N4+N5 ' + cat, d.tab === cat && d.inStrip && d.onScreen && d.focus === 'tabpanel' && !d.tooltip, d); await shot(p, 'tab-' + cat); await p.context().close(); } },
  async theme() { const p = await mk(390, 844); await p.goto(B + '/', { waitUntil: 'networkidle' }); await p.getByRole('button', { name: 'Open menu' }).click(); await p.waitForTimeout(500); await shot(p, 'menu-390'); await p.getByRole('dialog').getByRole('button', { name: 'Toggle theme' }).click(); await p.waitForTimeout(200); const light = await p.evaluate(() => document.documentElement.classList.contains('dark')); await p.keyboard.press('Escape'); await p.waitForTimeout(500);
    await p.setViewportSize({ width: 844, height: 390 }); await p.waitForTimeout(400); await p.getByRole('button', { name: 'Toggle theme' }).click(); await p.waitForTimeout(200); say('N7 switches agree', light === false && await p.evaluate(() => document.documentElement.classList.contains('dark') && localStorage.getItem('theme') === 'dark'), 'one tap in the menu, one in the header'); await p.context().close(); },
  async pill() { for (const t of ['dark', 'light']) { const p = await mk(1440, 900, t); await p.goto(B + '/token', { waitUntil: 'networkidle' }); await p.waitForTimeout(3000); const d = await p.evaluate(() => [...document.querySelectorAll('a[href^="/token/"] .rounded-full.min-h-8')].map(e => [e.textContent.trim(), e.className.includes('bg-tone')])); say('N9 label pills ' + t, d.length > 0, d); await p.context().close(); } },
  async search() { for (const t of ['dark', 'light']) { const p = await mk(1440, 900, t); await p.goto(B + '/', { waitUntil: 'networkidle' }); await p.locator('input').first().click(); await p.locator('input').first().type('pepe', { delay: 60 }); await p.waitForFunction(() => /PEPE/i.test(document.querySelector('.off-scene')?.innerText || ''), null, { timeout: 20000 }).catch(() => {});
    const d = await p.evaluate(() => { const o = document.querySelector('.off-scene'); if (!o) return null; return { bg: getComputedStyle(o).backgroundColor, rows: [...o.querySelectorAll('*')].filter(e => !e.children.length && e.textContent.trim()).slice(0, 5).map(e => [e.textContent.trim().slice(0, 18), getComputedStyle(e).color]) }; }); say('home search list ' + t, d && d.rows.length > 2, d); await shot(p, 'search-' + t); await p.context().close(); } },
};
await Promise.all(Object.entries(jobs).map(([n, f]) => f().catch(e => say(n, false, String(e.message).slice(0, 200)))));
await b.close();
