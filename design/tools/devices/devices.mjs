// Every public screen in a real browser or a simulator, over WebDriver: Safari, Firefox, Mobile Safari (Appium), Chrome on Android.
// Usage: node devices.mjs <safari|firefox|ios|android> <outDir> --driver http://localhost:4444 [--name iphone-17] [--udid X] [--sizes 1440x900,768x1024]
import fs from 'node:fs';
import http from 'node:http';
import { execFileSync } from 'node:child_process';
const [kind, out] = process.argv.slice(2); const arg = (n, d) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; };
const DRIVER = arg('--driver', 'http://127.0.0.1:4444'), NAME = arg('--name', kind), UDID = arg('--udid'), BASE = arg('--base', 'http://localhost:5394');
const SIZES = arg('--sizes', '1440x900').split(',').map(s => s.split('x').map(Number)); const PHONE = kind === 'ios' || kind === 'android';
fs.mkdirSync(out, { recursive: true });
const Q = 'chain=0x1&address=';
const SCREENS = { home: '/', pricing: '/pricing', auth: '/auth', 'reset-password': '/reset-password', confirm: '/confirm', 'scan-loading': `/scan-loading?${Q}0x514910771af9ca656af840dff83e8264ecf986ca`,
  'scan-result': `/scan-result?${Q}0x514910771af9ca656af840dff83e8264ecf986ca`, 'scan-result-healthy': `/scan-result?${Q}0x7fc66500c84a76ad7e9c93437bfc5ac33e2ddae9`, 'scan-result-partial': `/scan-result?${Q}0x808507121b80c02388fad14726482e061b8da827`,
  'scan-result-limited': `/scan-result?${Q}0x579cea1889991f68acc35ff5c3dd0621ff29b0c9`, 'scan-result-labelled': `/scan-result?${Q}0x4c9edd5852cd905f086c759e8383e09bff1e68b3`, 'scan-result-nodata': `/scan-result?${Q}0x054b8f99d15cc5b35a42a926635977d62692f0b3`,
  'scan-result-long': '/scan-result?chain=0x89&address=0x7ceb23fd6bc0add59e62ac25578270cff1b9f619', 'token-directory': '/token', 'token-report': '/token/link', copilot: '/copilot', dashboard: '/dashboard', 'ai-agents': '/ai-agents',
  'agent-payments': '/agent-payments', 'agent-scan': '/agent-scan', 'agent-scan-search': '/agent-scan/search?q=agent', 'agent-directory': '/agent-directory', 'agent-scan-result': ['/agent-directory', '^/agent-scan/[^/]+/[^/]+$'],
  publications: '/publications', 'publication-article': ['/publications', '^/publications/[^/]+$'], 'token-scan-guide': '/token-scan-guide', comparison: '/token-sniffer-vs-tokenhealthscan', 'solana-launchpads': '/solana-launchpads',
  'ethereum-launchpads': '/ethereum-launchpads', privacy: '/privacy', terms: '/terms', unsubscribe: '/unsubscribe', 'not-found': '/this-page-does-not-exist' };
const LIGHT = PHONE ? ['home', 'scan-result', 'scan-result-limited', 'token-report', 'token-directory', 'agent-scan-result', 'dashboard', 'pricing'] : Object.keys(SCREENS);
const sleep = ms => new Promise(r => setTimeout(r, ms));
// node:http, not fetch: fetch gives up after 5 minutes without an answer, and the first iPhone session builds Apple's helper for longer
const send = (method, path, body, timeout) => new Promise((ok, no) => { const data = body === undefined ? '' : JSON.stringify(body);
  const r = http.request(DRIVER + path, { method, headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) }, agent: false }, res => { const c = []; res.on('data', d => c.push(d)); res.on('end', () => { try { ok(JSON.parse(Buffer.concat(c).toString())); } catch (e) { no(e); } }); });
  r.setTimeout(timeout, () => r.destroy(new Error('no answer in ' + timeout / 1000 + ' s'))); r.on('error', no); r.end(data); });
async function wd(method, path, body, timeout = 90000) {
  const j = await send(method, path, body, timeout); if (j.value && j.value.error) throw new Error(j.value.error + ': ' + String(j.value.message).slice(0, 300)); return j.value;
}
const caps = {
  safari: { browserName: 'safari' },
  firefox: { browserName: 'firefox', 'moz:firefoxOptions': { args: ['-headless'], prefs: { 'privacy.trackingprotection.enabled': false } } },
  ios: { platformName: 'iOS', browserName: 'Safari', 'appium:automationName': 'XCUITest', 'appium:udid': UDID, 'appium:nativeWebTap': true, 'appium:wdaLaunchTimeout': 900000, 'appium:wdaConnectionTimeout': 900000, 'appium:webviewConnectTimeout': 90000, 'appium:newCommandTimeout': 600, 'appium:safariIgnoreFraudWarning': true },
  android: { browserName: 'chrome', 'goog:chromeOptions': { androidPackage: 'com.android.chrome', androidUseRunningApp: true } },
}[kind];
const made = await wd('POST', '/session', { capabilities: { alwaysMatch: caps } }, 1500000); const S = '/session/' + made.sessionId;
console.log('session', NAME, made.capabilities.browserVersion || made.capabilities.platformVersion || '', made.capabilities.platformName || '');
const js = (src, ...a) => wd('POST', S + '/execute/sync', { script: src, args: a });
// a page counts as open when its own address is there, it has finished loading and the app has drawn something: a simulator can be slow
let visit = 0;
const go = async (p, theme) => { const id = ++visit; await wd('POST', S + '/url', { url: BASE + p + (p.includes('?') ? '&' : '?') + '__theme=' + theme + '&__visit=' + id }).catch(e => console.log('   slow load', p, e.message.slice(0, 80)));
  for (let i = 0; i < 60; i++) { if (await js('return window.__visit==arguments[0]&&document.readyState==="complete"&&!!document.querySelector("#root main,#root h1,#root form")', id).catch(e => { if (/invalid session/.test(e.message)) throw e; return false; })) return; await sleep(500); }
  throw new Error('page did not open: ' + p); };
const find = async x => Object.values(await wd('POST', S + '/element', { using: 'xpath', value: x }))[0];
const tap = async x => wd('POST', `${S}/element/${await find(x)}/click`, {});
const shot = async n => { const f = `${out}/${NAME}.${n}`;
  if (kind === 'android') await sleep(3000); // the emulator draws in software: an earlier picture shows the page before

  if (kind === 'ios') { execFileSync('xcrun', ['simctl', 'io', UDID, 'screenshot', '--type=jpeg', f + '.jpg'], { stdio: 'ignore' }); return; }
  if (kind === 'android') { fs.writeFileSync(f + '.png', execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 5e7 })); return; }
  fs.writeFileSync(f + '.png', Buffer.from(await wd('GET', S + '/screenshot'), 'base64')); };
const PROBE = `
  var W=document.documentElement.clientWidth, vis=function(e){var r=e.getBoundingClientRect(),c=getComputedStyle(e);return r.width>1&&r.height>1&&c.visibility!=='hidden'&&+c.opacity>0.05};
  var all=[].slice.call(document.body.querySelectorAll('*'));
  var inScroller=function(e){for(var p=e.parentElement;p&&p!==document.body;p=p.parentElement){var o=getComputedStyle(p).overflowX;if(o!=='visible')return true}return false};
  var over=all.filter(function(e){var r=e.getBoundingClientRect();return vis(e)&&(r.right>W+2||r.left<-2)&&r.width>8&&!inScroller(e)}).slice(0,4).map(function(e){return e.tagName+'.'+String(e.className&&e.className.baseVal===undefined?e.className:'').slice(0,60)+' '+(e.textContent||'').trim().slice(0,30)});
  var cut=all.filter(function(e){return /^(BUTTON|A|H1|H2|H3)$/.test(e.tagName)&&vis(e)&&!e.closest('.sr-only')&&!e.querySelector('.sr-only')&&e.scrollWidth>e.clientWidth+3&&getComputedStyle(e).display!=='inline'&&getComputedStyle(e).textOverflow!=='ellipsis'}).slice(0,4).map(function(e){return e.tagName+' '+(e.textContent||'').trim().slice(0,40)+' '+e.scrollWidth+'>'+e.clientWidth});
  var g=document.querySelector('.glass'),gc=g&&getComputedStyle(g);
  var zoom=[].slice.call(document.querySelectorAll('input,select,textarea')).filter(function(e){return vis(e)&&parseFloat(getComputedStyle(e).fontSize)<16&&!/checkbox|radio|range|hidden/.test(e.type)}).slice(0,4).map(function(e){return (e.placeholder||e.name||e.tagName)+' '+getComputedStyle(e).fontSize});
  var cv=document.querySelector('.scene canvas'),px=null; if(cv){try{var x=cv.getContext('2d'),d=x.getImageData(0,Math.floor(cv.height*0.9),cv.width,1).data,s=0;for(var i=0;i<d.length;i+=4)s+=d[i]+d[i+1]+d[i+2];px=Math.round(s/(d.length/4))}catch(e){px='err '+e.message}}
  return {seen:document.visibilityState,y:Math.round(scrollY),w:innerWidth,h:innerHeight,docW:document.documentElement.scrollWidth,H:document.documentElement.scrollHeight,h1:[].slice.call(document.querySelectorAll('h1')).filter(vis).length,over:over,cut:cut,
    blur:gc?(gc.backdropFilter||gc.webkitBackdropFilter||'none'):null,zoom:zoom,scene:px,font:document.fonts?document.fonts.check('16px Archivo'):null,
    broken:[].slice.call(document.images).filter(function(i){return i.complete&&!i.naturalWidth&&vis(i)}).map(function(i){return i.src.slice(0,90)}).slice(0,3),
    dark:document.documentElement.classList.contains('dark'),errs:(window.__errs||[]).slice(0,6)}`;
const rows = []; const found = {};
if (kind === 'android') { // the tab that is really on the screen, not one in the background
  for (const h of await wd('GET', S + '/window/handles')) { await wd('POST', S + '/window', { handle: h }); if (await js('return document.visibilityState') === 'visible') break; }
  console.log('tab', await js('return document.visibilityState+" "+location.href')); }
const note = (n, m) => { const bad = []; if (m.seen !== 'visible') bad.push('PAGE NOT ON SCREEN'); if (m.y > 5) bad.push('opens scrolled to ' + m.y); if (m.docW > m.w + 1 && m.docW > 0) bad.push('scrolls sideways ' + m.docW + '>' + m.w); if (m.h1 !== 1 && m.h1 !== undefined) bad.push('h1=' + m.h1); if (m.over?.length) bad.push('over ' + m.over[0]); if (m.cut?.length) bad.push('cut ' + m.cut.join(' | ')); if (m.blur === 'none') bad.push('no blur'); if (m.zoom?.length && kind === 'ios') bad.push('zooms on focus ' + m.zoom.join(' | ')); if (m.broken?.length) bad.push('broken img ' + m.broken[0]); if (m.font === false) bad.push('font missing');
  const real = (m.errs || []).filter(e => !/404 Error: User attempted|Content.Security|blocked by the test server|Refused to|gpteng/i.test(e)); if (real.length) bad.push('errors ' + real.slice(0, 2).join(' | ').slice(0, 260)); if (typeof m.scene === 'string') bad.push(m.scene);
  rows.push({ n, ...m, bad }); console.log(bad.length ? 'BAD ' : 'ok  ', NAME, n, `${m.w}x${m.h}`, m.scene ?? '', bad.join(' ; ')); };
const verdict = (n, ok, m) => { console.log(ok ? 'ok  ' : 'BAD ', NAME, n, JSON.stringify(m)); rows.push({ n, ...m, bad: ok ? [] : ['did not work'] }); };
const guard = async (n, f) => { try { await f(); } catch (e) { rows.push({ n, failed: e.message }); console.log('FAIL', NAME, n, e.message.slice(0, 200)); } };
const resolve = async (slug, theme) => { const p = SCREENS[slug]; if (typeof p === 'string') return p; if (!found[slug]) { await go(p[0], theme); await sleep(5000); found[slug] = await js(`var re=new RegExp(arguments[0]);var a=[].slice.call(document.querySelectorAll('a[href]')).map(function(x){return x.getAttribute('href')}).filter(function(h){return re.test(h)});return a[0]||null`, p[1]); } if (!found[slug]) throw new Error('no link found'); return found[slug]; };
const settle = slug => /result|report|article|agents/.test(slug) ? 5000 : 2800;
async function screens(tag) {
  for (const theme of ['dark', 'light']) for (const slug of theme === 'dark' ? Object.keys(SCREENS) : LIGHT) await guard(`${slug}.${tag}${theme}`, async () => {
    await go(await resolve(slug, theme), theme); await sleep(settle(slug)); note(`${slug}.${tag}${theme}`, await js(PROBE)); await shot(`${slug}.${tag}${theme}.fold`);
    if (theme === 'dark') { await js('window.scrollTo(0,innerHeight*0.85)'); await sleep(700); await shot(`${slug}.${tag}${theme}.next`); await js('window.scrollTo(0,document.documentElement.scrollHeight)'); await sleep(500); await shot(`${slug}.${tag}${theme}.end`); }
  });
}
async function drive(tag) {
  await guard(tag + 'footer link', async () => { await go('/', 'dark'); await sleep(2500); await js('window.scrollTo(0,document.documentElement.scrollHeight)'); await sleep(900); await tap('//footer//a[normalize-space()="Privacy"]'); await sleep(2500); const m = await js('return {path:location.pathname,y:Math.round(scrollY)}'); verdict(tag + 'footer link', m.path === '/privacy' && m.y < 5, m); });
  await guard(tag + 'chat box', async () => { await go(SCREENS['scan-result'], 'dark'); await sleep(5000); const id = await find('//textarea'); await js('document.querySelector("textarea").scrollIntoView({block:"center"})'); await sleep(900); await wd('POST', `${S}/element/${id}/click`, {}); await sleep(1500); const m = await js('return {scale:window.visualViewport?Math.round(visualViewport.scale*100)/100:1,focus:document.activeElement.tagName}'); verdict(tag + 'chat box', m.scale < 1.02 && m.focus === 'TEXTAREA', m); await shot(tag + 'chat'); });
  await guard(tag + 'search', async () => { await go('/', 'dark'); await sleep(2500); const id = await find('(//main//input | //section//input)[1]'); await wd('POST', `${S}/element/${id}/click`, {}); await sleep(900); await wd('POST', `${S}/element/${id}/value`, { text: 'pepe' }); await sleep(6000);
    const z = await js(`var o=document.querySelector('.off-scene');return {scale:window.visualViewport?visualViewport.scale:1,rows:o?o.innerText.replace(/\\s+/g,' ').slice(0,80):null}`); verdict(tag + 'search', !!z.rows && z.scale < 1.02, z); await shot(tag + 'search'); });
  await guard(tag + 'menu', async () => { await go('/', 'dark'); await sleep(2500); if (await js('return innerWidth>=1280')) return; await tap('//button[@aria-label="Open menu"]'); await sleep(900); await shot(tag + 'menu');
    const m = await js(`var d=document.querySelector('[role=dialog]');if(!d)return null;var r=d.getBoundingClientRect(),a=[].slice.call(d.querySelectorAll('a')).pop().getBoundingClientRect();return {right:Math.round(innerWidth-r.right),h:Math.round(r.height),win:innerHeight,last:Math.round(a.bottom)}`);
    await tap('//*[@role="dialog"]//a[normalize-space()="Pricing"]'); await sleep(2500); const p = await js('return {path:location.pathname,open:!!document.querySelector("[role=dialog]")}'); verdict(tag + 'menu', !!m && Math.abs(m.right) < 2 && p.path === '/pricing' && !p.open, { ...m, ...p }); });
  await guard(tag + 'row', async () => { await go(SCREENS['scan-result'], 'dark'); await sleep(6000); await tap('(//section//button[contains(.,"Development")])[1]'); await sleep(2200); const m = await js(`var t=document.querySelector('[role=tab][data-state=active]'),l=t.closest('[role=tablist]').getBoundingClientRect(),r=t.getBoundingClientRect();return {tab:t.textContent.trim(),inStrip:r.left>=l.left-2&&r.right<=l.right+2,onScreen:r.top>=0&&r.bottom<=innerHeight,tooltip:!!document.querySelector('[role=tooltip]')}`);
    verdict(tag + 'row', m.tab === 'Development' && m.inStrip && m.onScreen && !m.tooltip, m); await shot(tag + 'row'); });
}
if (kind === 'ios') await guard('safari tip', async () => { // Safari's own welcome tip covers the page and eats the first tap
  await go('/', 'dark'); await sleep(8000); await wd('POST', S + '/context', { name: 'NATIVE_APP' });
  try { for (let i = 0; i < 3; i++) { const id = await find('//XCUIElementTypeButton[contains(translate(@name,"CLOSE","close"),"close") or contains(translate(@label,"CLOSE","close"),"close")]').catch(() => null); if (!id) break; await wd('POST', `${S}/element/${id}/click`, {}); console.log('tip closed'); await sleep(1500); } }
  finally { const all = await wd('GET', S + '/contexts'); await wd('POST', S + '/context', { name: all.find(c => String(c.id || c).startsWith('WEBVIEW')) }); }
  await shot('start'); });
if (PHONE) {
  await screens(''); await drive('');
  await guard('landscape', async () => { if (kind === 'ios') await wd('POST', S + '/orientation', { orientation: 'LANDSCAPE' }); else { execFileSync('adb', ['shell', 'settings', 'put', 'system', 'accelerometer_rotation', '0']); execFileSync('adb', ['shell', 'settings', 'put', 'system', 'user_rotation', '1']); } await sleep(2500);
    for (const slug of ['home', 'scan-result', 'dashboard', 'token-report', 'auth']) await guard(slug + '.landscape', async () => { await go(SCREENS[slug], 'dark'); await sleep(settle(slug)); note(slug + '.landscape', await js(PROBE)); await shot(slug + '.landscape'); });
    await guard('landscape-menu', async () => { await go('/', 'dark'); await sleep(2500); if (await js('return innerWidth>=1280')) return; await tap('//button[@aria-label="Open menu"]'); await sleep(900); await shot('landscape-menu'); }); });
} else for (const [w, h] of SIZES) { await wd('POST', S + '/window/rect', { x: 0, y: 0, width: w, height: h }); await sleep(500); await screens(w + '.'); await drive(w + '.'); }
fs.writeFileSync(`${out}/${NAME}.json`, JSON.stringify(rows)); await wd('DELETE', S).catch(() => {});
console.log('DONE', NAME, 'checked', rows.length, 'bad', rows.filter(r => r.bad?.length).length, 'failed', rows.filter(r => r.failed).length);
process.exitCode = rows.some(r => r.failed || r.bad?.length) ? 1 : 0; // green means every screen passed
