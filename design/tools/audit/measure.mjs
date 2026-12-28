// Third check, measured in the PRODUCTION build: console errors, failed requests, text contrast from real pixels,
// keyboard focus. Usage: node measure.mjs <outJson>
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium } = require('/Users/gabrielmangabeira/Documents/Gabriel Mangabeira/marketing/node_modules/playwright/index.js');
const { PNG } = require('/Users/gabrielmangabeira/Documents/Gabriel Mangabeira/marketing/node_modules/pngjs');
const NA = require('/Users/gabrielmangabeira/Documents/Gabriel Mangabeira/manga-os-v4/ops/lib/no_analytics.cjs');
const B = 'http://localhost:5394';
const Q = 'chain=0x1&address=';
const SCREENS = {
  home: '/', pricing: '/pricing', auth: '/auth', 'reset-password': '/reset-password', confirm: '/confirm', dashboard: '/dashboard', copilot: '/copilot',
  'result-link': '/scan-result?' + Q + '0x514910771af9ca656af840dff83e8264ecf986ca', 'result-healthy': '/scan-result?' + Q + '0x7fc66500c84a76ad7e9c93437bfc5ac33e2ddae9',
  'result-partial': '/scan-result?' + Q + '0x808507121b80c02388fad14726482e061b8da827', 'result-held': '/scan-result?' + Q + '0x3c3a81e81dc49a522a592e7622a7e711c06bf354',
  'result-heldagent': '/scan-result?' + Q + '0x579cea1889991f68acc35ff5c3dd0621ff29b0c9', 'result-labelled': '/scan-result?' + Q + '0x4c9edd5852cd905f086c759e8383e09bff1e68b3',
  'result-nodata': '/scan-result?' + Q + '0x054b8f99d15cc5b35a42a926635977d62692f0b3', 'result-long': '/scan-result?chain=0x89&address=0x7ceb23fd6bc0add59e62ac25578270cff1b9f619',
  'result-unknown': '/scan-result?' + Q + '0x000000000000000000000000000000000000dead',
  'token-directory': '/token', 'report-link': '/token/link', 'report-pendle': '/token/pendle', 'report-mnt': '/token/mnt', 'report-usde': '/token/usde',
  'ai-agents': '/ai-agents', 'agent-payments': '/agent-payments', 'agent-scan': '/agent-scan', 'agent-directory': '/agent-directory', publications: '/publications',
  'token-scan-guide': '/token-scan-guide', comparison: '/token-sniffer-vs-tokenhealthscan', 'solana-launchpads': '/solana-launchpads', 'ethereum-launchpads': '/ethereum-launchpads',
  privacy: '/privacy', terms: '/terms', unsubscribe: '/unsubscribe', 'not-found': '/nope',
};
const lum = ([r, g, b]) => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const out = [];
const b = await NA.launch(chromium, { headless: true });
const [TH, WI] = [process.argv[3], Number(process.argv[4]) || 0]; // optional: one theme and one width, so the four parts run side by side
for (const theme of ['dark', 'light'].filter(t => !TH || t === TH)) for (const [w, h] of [[390, 844], [1440, 900]].filter(x => !WI || x[0] === WI)) {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, isMobile: w < 700, hasTouch: w < 700, colorScheme: theme, reducedMotion: 'reduce' });
  await ctx.addCookies([{ name: 'ths_consent', value: 'deny', url: B }]);
  await ctx.addInitScript(t => { try { localStorage.setItem('theme', t); } catch {} }, theme);
  await ctx.route(/\/functions\/v1\/run-token-scan/, () => new Promise(() => {}));
  await ctx.route(/\/rest\/v1\/(?!rpc\/)/, r => ['GET', 'HEAD', 'OPTIONS'].includes(r.request().method()) ? r.fallback() : r.abort());
  const p = await ctx.newPage();
  let errs = [], fails = [];
  p.on('console', m => { if (m.type() === 'error') errs.push(m.text().slice(0, 160)); });
  p.on('pageerror', e => errs.push('PAGEERROR ' + String(e.message).slice(0, 160)));
  p.on('requestfailed', r => { const u = r.url(); if (!NA.isAnalyticsUrl || !NA.isAnalyticsUrl(u)) fails.push(u.slice(0, 110) + ' ' + (r.failure()?.errorText || '')); });
  p.on('response', r => { if (r.status() >= 400 && r.url().startsWith(B)) fails.push(r.status() + ' ' + r.url().slice(0, 110)); });
  for (const [slug, path] of Object.entries(SCREENS)) {
    errs = []; fails = [];
    await p.goto(B + path, { waitUntil: 'networkidle', timeout: 45000 }).catch(() => {}); await p.waitForTimeout(slug.startsWith('result') || slug.startsWith('report') ? 4500 : 2000);
    await p.evaluate(() => scrollTo(0, 0)); await p.waitForTimeout(300);
    // text boxes in the first viewport, with their computed colour
    const texts = await p.evaluate(() => { const res = []; const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let n = tw.nextNode(); n; n = tw.nextNode()) { const t = n.textContent.trim(); if (t.length < 2) continue; const el = n.parentElement; if (!el) continue; const cs = getComputedStyle(el); if (cs.visibility === 'hidden' || +cs.opacity < 0.9) continue;
        if (el.closest('.blur-sm, [aria-hidden=true], svg')) continue; let hidden = false; for (let a = el; a; a = a.parentElement) { if (+getComputedStyle(a).opacity < 0.9) { hidden = true; break; } } if (hidden) continue;
        const rg = document.createRange(); rg.selectNodeContents(n); const r = rg.getBoundingClientRect(); if (!r.width || el.offsetWidth === 1 || (el.closest('.sr-only')) || r.bottom < 0 || r.top > innerHeight - 4 || r.left < 0 || r.right > innerWidth) continue;
        let m = cs.color.match(/[\d.]+/g).map(Number); if (/^color\(srgb/.test(cs.color)) m = m.map((v, i) => i < 3 ? v * 255 : v); if (m[3] !== undefined && m[3] < 0.5) continue;
        res.push({ t: t.slice(0, 40), x: r.left, y: r.top, w: r.width, h: r.height, c: m.slice(0, 3), fs: parseFloat(cs.fontSize), fw: +cs.fontWeight || 400 }); }
      return res; });
    const png = PNG.sync.read(await p.screenshot({ type: 'png' }));
    const px = (x, y) => { x = Math.max(0, Math.min(png.width - 1, Math.round(x))); y = Math.max(0, Math.min(png.height - 1, Math.round(y))); const i = (y * png.width + x) * 4; return [png.data[i], png.data[i + 1], png.data[i + 2]]; };
    const low = [];
    for (const t of texts) {
      // the background behind the text: the pixels inside its box that are farthest from the text colour (text pixels excluded)
      const samples = []; for (let i = 0; i <= 12; i++) for (let j = 0; j <= 4; j++) samples.push(px(t.x + (t.w * i) / 12, t.y + (t.h * j) / 4));
      const rs = samples.map(s => ratio(t.c, s)).sort((a, b) => b - a);
      const bgRatio = rs[Math.floor(rs.length * 0.25)];      // a robust "background" contrast: the 75th percentile of the samples
      const need = (t.fs >= 24 || (t.fs >= 18.66 && t.fw >= 700)) ? 3 : 4.5;
      if (bgRatio < need) low.push({ t: t.t, ratio: +bgRatio.toFixed(2), need, fs: t.fs, c: t.c.join(',') });
    }
    // keyboard: the first 12 tab stops must show a focus indicator
    let noFocus = [];
    if (w > 1000 && theme === 'dark') { for (let i = 0; i < 12; i++) { await p.keyboard.press('Tab'); const f = await p.evaluate(() => { const e = document.activeElement; if (!e || e === document.body) return null; const cs = getComputedStyle(e); const ring = cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0 || /rgb/.test(cs.boxShadow) && cs.boxShadow !== 'none'; return { tag: e.tagName, t: (e.textContent || e.getAttribute('aria-label') || '').trim().slice(0, 24), ring }; }); if (f && !f.ring) noFocus.push(f.tag + ':' + f.t); } }
    const h1 = await p.evaluate(() => [...document.querySelectorAll('h1')].filter(e => e.getBoundingClientRect().width).length);
    out.push({ slug, theme, w, errs: [...new Set(errs)].slice(0, 4), fails: [...new Set(fails)].slice(0, 4), low: low.slice(0, 8), lowCount: low.length, texts: texts.length, noFocus, h1 });
    process.stdout.write(`${slug} ${theme} ${w} errs=${errs.length} fails=${fails.length} low=${low.length}/${texts.length} h1=${h1}\n`);
  }
  await ctx.close();
}
await b.close();
fs.writeFileSync(process.argv[2], JSON.stringify(out));
