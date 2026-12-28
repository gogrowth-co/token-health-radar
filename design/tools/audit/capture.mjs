// THS design audit rig: every screen x every size, screenshot + measurements.
// Usage: node capture.mjs <outDir> [--only <slug,slug>] [--sizes 390,1440] [--base http://localhost:5391]
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
const require = createRequire(import.meta.url);
const { chromium } = require('/Users/gabrielmangabeira/Documents/Gabriel Mangabeira/marketing/node_modules/playwright/index.js');
const NA = require('/Users/gabrielmangabeira/Documents/Gabriel Mangabeira/manga-os-v4/ops/lib/no_analytics.cjs');

const args = process.argv.slice(2);
const out = path.resolve(args[0]);
const arg = n => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null; };
const BASE = arg('--base') ?? 'http://localhost:5391';
const ONLY = arg('--only')?.split(',');
const SIZES_ALL = [[360, 800], [390, 844], [768, 1024], [1024, 768], [1280, 800], [1440, 900], [1920, 1080]];
const SIZES = arg('--sizes') ? SIZES_ALL.filter(s => arg('--sizes').split(',').includes(String(s[0]))) : SIZES_ALL;
const THEME_EXTRA = arg('--no-dark') ? [] : [390, 1440]; // the other theme at these widths
fs.mkdirSync(out, { recursive: true });

const LINK = '0x514910771af9ca656af840dff83e8264ecf986ca';
const SCREENS = [
  { slug: 'home', path: '/' },
  { slug: 'pricing', path: '/pricing' },
  { slug: 'auth', path: '/auth' },
  { slug: 'reset-password', path: '/reset-password' },
  { slug: 'confirm', path: '/confirm' },
  { slug: 'scan-loading', path: `/scan-loading?chain=0x1&address=${LINK}`, holdScan: true },
  { slug: 'scan-result', path: `/scan-result?chain=0x1&address=${LINK}`, settle: 6000 },
  { slug: 'scan-result-healthy', path: '/scan-result?chain=0x1&address=0x7fc66500c84a76ad7e9c93437bfc5ac33e2ddae9', settle: 6000 },
  { slug: 'scan-result-partial', path: '/scan-result?chain=0x1&address=0x808507121b80c02388fad14726482e061b8da827', settle: 6000 },
  { slug: 'scan-result-limited', path: '/scan-result?chain=0x1&address=0x579cea1889991f68acc35ff5c3dd0621ff29b0c9', settle: 6000 },
  { slug: 'scan-result-labelled', path: '/scan-result?chain=0x1&address=0x4c9edd5852cd905f086c759e8383e09bff1e68b3', settle: 6000 },
  { slug: 'scan-result-nodata', path: '/scan-result?chain=0x1&address=0x054b8f99d15cc5b35a42a926635977d62692f0b3', settle: 6000 },
  { slug: 'scan-result-long', path: '/scan-result?chain=0x89&address=0x7ceb23fd6bc0add59e62ac25578270cff1b9f619', settle: 6000 },
  { slug: 'token-directory', path: '/token' },
  { slug: 'token-report', path: '/token/link', settle: 5000 },
  { slug: 'copilot', path: '/copilot' },
  { slug: 'dashboard', path: '/dashboard' },
  { slug: 'ai-agents', path: '/ai-agents' },
  { slug: 'agent-payments', path: '/agent-payments' },
  { slug: 'agent-scan', path: '/agent-scan' },
  { slug: 'agent-scan-search', path: '/agent-scan/search?q=agent' },
  { slug: 'agent-directory', path: '/agent-directory' },
  { slug: 'agent-scan-result', discover: { from: '/agent-directory', match: /^\/agent-scan\/[^/]+\/[^/]+$/ }, settle: 5000 },
  { slug: 'publications', path: '/publications' },
  { slug: 'publication-article', discover: { from: '/publications', match: /^\/publications\/[^/]+$/ } },
  { slug: 'token-scan-guide', path: '/token-scan-guide' },
  { slug: 'comparison', path: '/token-sniffer-vs-tokenhealthscan' },
  { slug: 'solana-launchpads', path: '/solana-launchpads' },
  { slug: 'ethereum-launchpads', path: '/ethereum-launchpads' },
  { slug: 'privacy', path: '/privacy' },
  { slug: 'terms', path: '/terms' },
  { slug: 'unsubscribe', path: '/unsubscribe' },
  { slug: 'not-found', path: '/this-page-does-not-exist' },
].filter(s => !ONLY || ONLY.includes(s.slug));

function measure() {
  const vw = innerWidth, vh = innerHeight;
  const vis = el => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && +cs.opacity > 0.05; };
  const fonts = {}, weights = {}, families = {}, colors = {};
  let small = 0, total = 0;
  const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let biggest = null; const heads = [];
  for (let n = tw.nextNode(); n; n = tw.nextNode()) {
    const t = n.textContent.trim(); if (!t) continue;
    const el = n.parentElement; if (!el || !vis(el) || el.closest('script,style,noscript')) continue;
    const cs = getComputedStyle(el); const fs = Math.round(parseFloat(cs.fontSize) * 10) / 10;
    fonts[fs] = (fonts[fs] || 0) + t.length; weights[cs.fontWeight] = (weights[cs.fontWeight] || 0) + t.length;
    const fam = cs.fontFamily.split(',')[0].replace(/["']/g, '').trim(); families[fam] = (families[fam] || 0) + t.length;
    colors[cs.color] = (colors[cs.color] || 0) + t.length;
    total += t.length; if (fs < 12) small += t.length;
    const r = el.getBoundingClientRect();
    if (r.top + scrollY < vh && r.top >= 0) heads.push({ t: t.slice(0, 60), fs, w: cs.fontWeight, top: Math.round(r.top) });
  }
  heads.sort((a, b) => b.fs - a.fs || a.top - b.top);
  biggest = heads.slice(0, 3);
  let off4 = 0, off8 = 0, sp = 0; const offVals = {};
  const radii = {}, shadows = {}, bgs = {};
  const props = ['paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'marginTop', 'marginBottom', 'rowGap', 'columnGap'];
  let overflowEls = 0; const overflowSample = [];
  for (const el of document.body.querySelectorAll('*')) {
    if (!vis(el)) continue;
    const cs = getComputedStyle(el);
    for (const p of props) { const v = parseFloat(cs[p]); if (!v || v < 0 || Number.isNaN(v)) continue; sp++; const rv = Math.round(v * 10) / 10; if (rv % 4 !== 0) { off4++; offVals[rv] = (offVals[rv] || 0) + 1; } if (rv % 8 !== 0) off8++; }
    const br = cs.borderTopLeftRadius; if (br && br !== '0px') radii[br] = (radii[br] || 0) + 1;
    if (cs.boxShadow && cs.boxShadow !== 'none') shadows[cs.boxShadow] = (shadows[cs.boxShadow] || 0) + 1;
    if (cs.backgroundColor && cs.backgroundColor !== 'rgba(0, 0, 0, 0)') bgs[cs.backgroundColor] = (bgs[cs.backgroundColor] || 0) + 1;
    const r = el.getBoundingClientRect();
    if (r.right > vw + 1 && r.width > 8 && cs.position !== 'fixed') { overflowEls++; if (overflowSample.length < 3) overflowSample.push((el.tagName + '.' + String(el.className).slice(0, 50) + ' ' + (el.textContent || '').trim().slice(0, 30))); }
  }
  let tapSmall = 0, taps = 0; const tapSample = [];
  for (const el of document.querySelectorAll('a,button,[role=button],input,select,textarea,[role=tab]')) {
    if (!vis(el)) continue; const r = el.getBoundingClientRect(); taps++;
    if (r.height < 40 || r.width < 40) { tapSmall++; if (tapSample.length < 4) tapSample.push(`${(el.textContent || el.getAttribute('aria-label') || el.tagName).trim().slice(0, 24)} ${Math.round(r.width)}x${Math.round(r.height)}`); }
  }
  const top = o => Object.entries(o).sort((a, b) => b[1] - a[1]);
  return {
    vw, height: document.documentElement.scrollHeight, hscroll: document.documentElement.scrollWidth > vw + 1, scrollWidth: document.documentElement.scrollWidth,
    fontSizes: top(fonts), fontSizeCount: Object.keys(fonts).length, weights: top(weights), families: top(families), textColors: Object.keys(colors).length,
    smallTextShare: total ? small / total : 0, textChars: total, biggest,
    spacing: { n: sp, off4, off8, offTop: top(offVals).slice(0, 8) },
    radii: top(radii).slice(0, 8), radiusCount: Object.keys(radii).length, shadowCount: Object.keys(shadows).length, bgCount: Object.keys(bgs).length,
    overflowEls, overflowSample, taps, tapSmall, tapSample,
    h1: [...document.querySelectorAll('h1')].filter(vis).map(h => h.textContent.trim().slice(0, 80)),
    title: document.title,
  };
}

const browser = await NA.launch(chromium, { headless: true });
const results = [];
const discovered = {};
for (const [w, h] of SIZES) {
  const PRIMARY = arg('--primary') ?? 'light', OTHER = PRIMARY === 'light' ? 'dark' : 'light';
  const themes = arg('--theme') ? [arg('--theme')] : [PRIMARY, ...(THEME_EXTRA.includes(w) ? [OTHER] : [])];
  for (const theme of themes) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, isMobile: w < 700, hasTouch: w < 700, colorScheme: theme, reducedMotion: 'reduce' });
    if (NA.guardContext) await NA.guardContext(ctx);
    if (!arg('--consent-bar')) await ctx.addCookies([{ name: 'ths_consent', value: 'deny', url: BASE }]);
    await ctx.addInitScript(t => { try { localStorage.setItem('theme', t); localStorage.setItem('ths_consent', 'deny'); localStorage.setItem('cookie_consent', 'deny'); } catch {} }, theme);
    // never run a scan or write to production from the rig
    await ctx.route(/\/functions\/v1\/run-token-scan/, r => new Promise(() => {}));
    await ctx.route(/\/rest\/v1\/(?!rpc\/)/, r => (r.request().method() === 'GET' || r.request().method() === 'HEAD' || r.request().method() === 'OPTIONS') ? r.fallback() : r.abort());
    const page = await ctx.newPage();
    for (const s of SCREENS) {
      let p = s.path;
      try {
        if (s.discover) {
          if (!discovered[s.slug]) {
            await page.goto(BASE + s.discover.from, { waitUntil: 'networkidle', timeout: 45000 }).catch(() => {});
            await page.waitForTimeout(2500);
            const hrefs = await page.$$eval('a[href]', as => as.map(a => a.getAttribute('href')));
            discovered[s.slug] = hrefs.find(hf => s.discover.match.test(hf || '')) || null;
          }
          p = discovered[s.slug];
          if (!p) { results.push({ slug: s.slug, w, theme, error: 'no link found to discover this screen' }); continue; }
        }
        await page.goto(BASE + p, { waitUntil: s.holdScan ? 'domcontentloaded' : 'networkidle', timeout: 45000 }).catch(() => {});
        await page.waitForTimeout(s.settle ?? 2500);
        // scroll through once so lazy content mounts, then back
        await page.evaluate(async () => { const H = document.documentElement.scrollHeight; for (let y = 0; y < H; y += innerHeight) { scrollTo(0, y); await new Promise(r => setTimeout(r, 120)); } scrollTo(0, 0); });
        await page.waitForTimeout(500);
        const m = await page.evaluate(measure);
        const name = `${s.slug}.${w}.${theme}`;
        await page.screenshot({ path: path.join(out, name + '.fold.jpg'), type: 'jpeg', quality: 70 });
        await page.screenshot({ path: path.join(out, name + '.full.jpg'), type: 'jpeg', quality: 55, fullPage: true });
        results.push({ slug: s.slug, path: p, finalUrl: page.url().replace(BASE, ''), w, h, theme, ...m });
        process.stdout.write(`${name} h=${m.height} fonts=${m.fontSizeCount} hscroll=${m.hscroll}\n`);
      } catch (e) { results.push({ slug: s.slug, w, theme, error: String(e.message).slice(0, 200) }); process.stdout.write(`${s.slug}.${w}.${theme} ERROR ${String(e.message).slice(0, 120)}\n`); }
    }
    await ctx.close();
  }
}
await browser.close();
fs.writeFileSync(path.join(out, (arg('--metrics') ?? 'metrics') + '.json'), JSON.stringify(results));
console.log('done', results.length);
