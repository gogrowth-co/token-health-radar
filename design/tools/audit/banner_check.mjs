import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium } = require('/Users/gabrielmangabeira/Documents/Gabriel Mangabeira/marketing/node_modules/playwright/index.js');
const NA = require('/Users/gabrielmangabeira/Documents/Gabriel Mangabeira/manga-os-v4/ops/lib/no_analytics.cjs');
const out = process.argv[2]; fs.mkdirSync(out, { recursive: true });
const B = 'http://localhost:5391';
const b = await NA.launch(chromium, { headless: true });
let agent = null;
for (const [w, h] of [[360, 800], [390, 844], [768, 1024], [1024, 768], [1440, 900]]) {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, isMobile: w < 700, hasTouch: w < 700, colorScheme: 'dark', reducedMotion: 'reduce' });
  await ctx.addCookies([{ name: 'ths_consent', value: 'deny', url: B }]);
  await ctx.addInitScript(() => { try { localStorage.setItem('theme', 'dark'); } catch {} });
  await ctx.route(/\/rest\/v1\/(?!rpc\/)/, r => ['GET', 'HEAD', 'OPTIONS'].includes(r.request().method()) ? r.fallback() : r.abort());
  const p = await ctx.newPage();
  if (!agent) { await p.goto(B + '/agent-directory', { waitUntil: 'networkidle' }); await p.waitForTimeout(2500); agent = (await p.$$eval('a[href]', as => as.map(a => a.getAttribute('href')))).find(x => /^\/agent-scan\/[^/]+\/[^/]+$/.test(x || '')); }
  for (const [k, path] of [['report-pendle', '/token/pendle'], ['report-link', '/token/link'], ['report-mnt', '/token/mnt'], ['agent', agent]]) {
    await p.goto(B + path, { waitUntil: 'networkidle' }).catch(() => {}); await p.waitForTimeout(3500); await p.evaluate(() => scrollTo(0, 0)); await p.waitForTimeout(400);
    const m = await p.evaluate(() => { const scene = document.querySelector('.scene'); if (!scene) return null; const sec = scene.parentElement; const hz = getComputedStyle(scene).getPropertyValue('--horizon'); const hy = sec.getBoundingClientRect().top + parseFloat(hz); const hit = [...sec.querySelectorAll('p, h1, h2, span, a, button')].filter(e => { const r = e.getBoundingClientRect(); return r.width && e.children.length === 0 && r.top < hy && r.bottom > hy && !e.closest('.glass.rounded-xl'); }).map(e => e.textContent.trim().slice(0, 30)); const verdict = [...sec.querySelectorAll('.text-xl.font-medium, .text-3xl')].map(e => e.textContent.trim().slice(0, 40)); return { hz, crosses: hit, verdict }; });
    console.log(k, `${w}x${h}`, JSON.stringify(m));
    await p.screenshot({ path: `${out}/${k}.${w}.jpg`, type: 'jpeg', quality: 72 });
  }
  await ctx.close();
}
await b.close();
