import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium } = require('/Users/gabrielmangabeira/Documents/Gabriel Mangabeira/marketing/node_modules/playwright/index.js');
const NA = require('/Users/gabrielmangabeira/Documents/Gabriel Mangabeira/manga-os-v4/ops/lib/no_analytics.cjs');
const B = 'http://localhost:5394'; fs.mkdirSync('lc', { recursive: true });
const b = await NA.launch(chromium, { headless: true });
let agent;
const W = Number(process.argv[2]) || 0; // optional: one width, so the parts run side by side
for (const [w, h] of [[360, 800], [390, 844], [1440, 900]].filter(x => !W || x[0] === W)) {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, isMobile: w < 700, hasTouch: w < 700, colorScheme: 'dark', reducedMotion: 'reduce' });
  await ctx.addCookies([{ name: 'ths_consent', value: 'deny', url: B }]);
  await ctx.route(/\/functions\/v1\/run-token-scan/, () => new Promise(() => {}));
  await ctx.route(/\/rest\/v1\/(?!rpc\/)/, r => ['GET', 'HEAD', 'OPTIONS'].includes(r.request().method()) ? r.fallback() : r.abort());
  const p = await ctx.newPage();
  if (!agent) { await p.goto(B + '/agent-directory', { waitUntil: 'networkidle' }); await p.waitForTimeout(2500); agent = (await p.$$eval('a[href]', a => a.map(x => x.getAttribute('href')))).find(x => /^\/agent-scan\/[^/]+\/[^/]+$/.test(x || '')); }
  for (const [n, path] of [['home', '/'], ['auth', '/auth'], ['reset', '/reset-password'], ['dashboard', '/dashboard'], ['copilot', '/copilot'], ['confirm', '/confirm'], ['agent-scan', '/agent-scan'], ['agent-directory', '/agent-directory'], ['directory', '/token'], ['agent', agent], ['report', '/token/link'], ['eth', '/ethereum-launchpads'], ['comparison', '/token-sniffer-vs-tokenhealthscan'], ['result', '/scan-result?chain=0x1&address=0x7fc66500c84a76ad7e9c93437bfc5ac33e2ddae9']]) {
    await p.goto(B + path, { waitUntil: 'networkidle' }).catch(() => {}); await p.waitForTimeout(2800);
    const m = await p.evaluate(() => { const c = document.createElement('canvas').getContext('2d');
      const cut = [...document.querySelectorAll('input[placeholder],textarea[placeholder]')].filter(i => i.offsetWidth && i.tagName === 'INPUT').map(i => { const s = getComputedStyle(i); c.font = `${s.fontWeight} ${s.fontSize} ${s.fontFamily}`; const room = i.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight); return [i.placeholder, Math.round(c.measureText(i.placeholder).width), Math.round(room)]; }).filter(x => x[1] > x[2]);
      const head = document.querySelector('header'); const over = head ? [...head.querySelectorAll('a,button,span')].filter(e => e.offsetWidth && e.getBoundingClientRect().right > innerWidth + 1).length : 0;
      return { h1: [...document.querySelectorAll('h1')].filter(e => e.offsetWidth).length, cut, over, hscroll: document.documentElement.scrollWidth > innerWidth + 1, brand: head?.querySelector('a')?.textContent.trim(), brandH: head?.querySelector('a span')?.offsetHeight }; });
    const bad = m.h1 !== 1 || m.cut.length || m.over || m.hscroll;
    console.log(bad ? 'BAD ' : 'ok  ', n, w, JSON.stringify(m)); await p.screenshot({ path: `lc/${n}.${w}.jpg`, type: 'jpeg', quality: 70 });
    if (n === 'agent') console.log('   action plan', await p.evaluate(() => { const t = [...document.querySelectorAll('h3')].find(e => /Action Plan/.test(e.textContent)); return t && [t.textContent.trim(), t.closest('.rounded-xl').querySelectorAll('ol > li').length]; }));
    if (n === 'home' && w === 390) { await p.getByRole('button', { name: 'Open menu' }).click(); await p.waitForTimeout(400); await p.screenshot({ path: 'lc/menu.jpg', type: 'jpeg', quality: 70 }); await p.getByRole('button', { name: 'Toggle theme' }).last().click(); console.log('   theme after toggle in menu:', await p.evaluate(() => document.documentElement.classList.contains('dark') ? 'dark' : 'light')); await p.evaluate(() => localStorage.setItem('theme', 'dark')); }
  }
  await ctx.close();
}
await b.close();
