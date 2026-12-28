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
// "webkit" is Safari's engine through Playwright, spoken to with the same few commands as the real browsers. It is here for one reason:
// GitHub's Macs cannot draw a canvas in Safari itself (not even on an empty test page), and this engine can.
let page, pw; const refs = [];
async function webkit(method, path, body) {
  const p = path.replace(/^\/session\/[^/]+/, '');
  if (path === '/session') { const { createRequire } = await import('node:module'); pw = await createRequire(process.env.PW_DIR + '/')('playwright').webkit.launch(); page = await pw.newPage(); return { sessionId: 'pw', capabilities: { browserVersion: pw.version(), platformName: 'webkit' } }; }
  if (method === 'DELETE') return pw.close();
  if (p === '/url') { await page.goto(body.url, { timeout: 60000 }); return null; }
  if (p === '/window/rect') return page.setViewportSize({ width: body.width, height: body.height });
  if (p === '/execute/sync') return page.evaluate(`(function(){${body.script}}).apply(null,${JSON.stringify(body.args)})`);
  if (p === '/screenshot') return (await page.screenshot()).toString('base64');
  if (p === '/element') { const l = page.locator('xpath=' + body.value).first(); await l.waitFor({ state: 'attached', timeout: 5000 }); return { id: refs.push(l) - 1 }; }
  const [, id, what] = p.match(/^\/element\/(\d+)\/(click|value)$/); return what === 'click' ? refs[id].click({ timeout: 8000 }) : refs[id].pressSequentially(body.text, { delay: 40 });
}
async function wd(method, path, body, timeout = 90000) {
  if (kind === 'webkit') return webkit(method, path, body);
  const j = await send(method, path, body, timeout); if (j.value && j.value.error) throw new Error(j.value.error + ': ' + String(j.value.message).slice(0, 300)); return j.value;
}
const caps = {
  safari: { browserName: 'safari' },
  webkit: {},
  firefox: { browserName: 'firefox', 'moz:firefoxOptions': { args: ['-headless'], prefs: { 'privacy.trackingprotection.enabled': false } } },
  ios: { platformName: 'iOS', browserName: 'Safari', 'appium:automationName': 'XCUITest', 'appium:udid': UDID, 'appium:isHeadless': true, 'appium:simulatorStartupTimeout': 900000, 'appium:wdaLaunchTimeout': 900000, 'appium:wdaConnectionTimeout': 900000, 'appium:webviewConnectTimeout': 90000, 'appium:newCommandTimeout': 600, 'appium:safariIgnoreFraudWarning': true },
  android: { browserName: 'chrome', 'goog:chromeOptions': { androidPackage: 'com.android.chrome', androidUseRunningApp: true } },
}[kind];
// a cold simulator sometimes drops the first start
const open = () => wd('POST', '/session', { capabilities: { alwaysMatch: caps } }, 3000000);
const made = await open().catch(async e => { console.log('first start failed, once more:', e.message.slice(0, 160)); await sleep(20000); return open(); }); const S = '/session/' + made.sessionId;
console.log('session', NAME, made.capabilities.browserVersion || made.capabilities.platformVersion || '', made.capabilities.platformName || '');
const js = (src, ...a) => wd('POST', S + '/execute/sync', { script: src, args: a });
// a page counts as open when its own address is there, it has finished loading and the app has drawn something: a simulator can be slow
let visit = 0;
const STUCK = "var r=performance.getEntriesByType('resource').slice(-3).map(function(e){return e.name.slice(0,90)+' '+Math.round(e.duration)+'ms'});return JSON.stringify({visit:window.__visit,state:document.readyState,h1:document.querySelectorAll('h1').length,open:(window.__open||[]).slice(0,5),images:[].slice.call(document.images).filter(function(i){return !i.complete}).map(function(i){return i.src.slice(0,80)}).slice(0,4),last:r,text:(document.querySelector('#root')||document.body).innerText.replace(/\\s+/g,' ').slice(0,160)})";
const slow = [];
const go = async (p, theme) => {
  for (let turn = 1; turn <= 2; turn++) { const id = ++visit; const t0 = Date.now(); await wd('POST', S + '/url', { url: BASE + p + (p.includes('?') ? '&' : '?') + '__theme=' + theme + '&__visit=' + id }).catch(e => console.log('   slow load', p, e.message.slice(0, 80)));
    for (let i = 0; i < 80; i++) { if (await js('return window.__visit==arguments[0]&&document.readyState==="complete"&&!!document.querySelector("#root h1")', id).catch(e => { if (/invalid session/.test(e.message)) throw e; return false; })) return; await sleep(500); }
    const why = await js(STUCK).catch(e => e.message); slow.push(p); console.log('STUCK', NAME, new Date(t0).toISOString().slice(11, 19), 'to', new Date().toISOString().slice(11, 19), p, String(why).slice(0, 900)); }
  throw new Error('page did not open twice: ' + p); };
const find = async x => Object.values(await wd('POST', S + '/element', { using: 'xpath', value: x }))[0];
// A tap where a finger would land: the element is brought to the middle first (Safari's own bar floats over the bottom of the page),
// and it must be the thing that is really under that point. On iOS the offset between page and screen is measured, not guessed.
let shift = null, tries = 0;
const nativeTap = (x, y) => wd('POST', S + '/execute/sync', { script: 'mobile: tap', args: [{ x, y }] });
const measureShift = async () => { const [w, h] = await js('return [innerWidth,innerHeight]');
  await js("window.__tap=null;var stop=function(e){e.preventDefault();e.stopPropagation()};addEventListener('click',stop,{capture:true});addEventListener('touchstart',function(e){window.__tap=[e.touches[0].clientX,e.touches[0].clientY]},{capture:true,once:true});setTimeout(function(){removeEventListener('click',stop,{capture:true})},2500)");
  const at = [Math.round(w / 2), Math.round(h * (0.35 + 0.1 * (tries++ % 4)))]; await nativeTap(...at); // another height each time: something of Safari's own may cover one
  await sleep(700); const got = await js('return window.__tap'); await sleep(2200); if (!got) return false; shift = [at[0] - got[0], at[1] - got[1]]; return true; };
const tap = async x => { const id = await find(x); if (kind === 'webkit') return wd('POST', `${S}/element/${id}/click`, {});
  const p = await js("var e=arguments[0],r=e.getBoundingClientRect();if(r.top<80||r.bottom>innerHeight*0.7){e.scrollIntoView({block:'center'})}return 1", { 'element-6066-11e4-a52e-4f735466cecf': id }) && (await sleep(700), await js("var e=arguments[0],r=e.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2,u=document.elementFromPoint(x,y);return [x,y,u===e||e.contains(u)||!!u&&u.contains(e),u?u.tagName+' '+String(u.className).slice(0,60):'nothing']", { 'element-6066-11e4-a52e-4f735466cecf': id }));
  if (!p[2]) throw new Error('covered by ' + p[3] + ' at ' + p.slice(0, 2)); if (kind !== 'ios') return wd('POST', `${S}/element/${id}/click`, {}); if (!shift) throw new Error('tap offset unknown'); return nativeTap(Math.round(p[0] + shift[0]), Math.round(p[1] + shift[1])); };
const shot = async n => { const f = `${out}/${NAME}.${n}`;
  if (kind === 'android') await sleep(3000); // the emulator draws in software: an earlier picture shows the page before

  if (kind === 'ios') { execFileSync('xcrun', ['simctl', 'io', UDID, 'screenshot', '--type=jpeg', f + '.jpg'], { stdio: 'ignore' }); return; }
  if (kind === 'android') { fs.writeFileSync(f + '.png', execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 5e7 })); return; }
  const png = Buffer.from(await wd('GET', S + '/screenshot'), 'base64'); fs.writeFileSync(f + '.png', png);
  if (png.length < 45000) throw new Error('the picture is blank: ' + n); };
const PROBE = `
  var W=document.documentElement.clientWidth, vis=function(e){var r=e.getBoundingClientRect(),c=getComputedStyle(e);return r.width>1&&r.height>1&&c.visibility!=='hidden'&&+c.opacity>0.05};
  var all=[].slice.call(document.body.querySelectorAll('*'));
  var inScroller=function(e){for(var p=e.parentElement;p&&p!==document.body;p=p.parentElement){var o=getComputedStyle(p).overflowX;if(o!=='visible')return true}return false};
  var over=all.filter(function(e){var r=e.getBoundingClientRect();return vis(e)&&(r.right>W+2||r.left<-2)&&r.width>8&&!inScroller(e)}).slice(0,4).map(function(e){return e.tagName+'.'+String(e.className&&e.className.baseVal===undefined?e.className:'').slice(0,60)+' '+(e.textContent||'').trim().slice(0,30)});
  var cut=all.filter(function(e){return /^(BUTTON|A|H1|H2|H3)$/.test(e.tagName)&&vis(e)&&!e.closest('.sr-only')&&!e.querySelector('.sr-only')&&e.scrollWidth>e.clientWidth+3&&getComputedStyle(e).display!=='inline'&&getComputedStyle(e).textOverflow!=='ellipsis'}).slice(0,4).map(function(e){return e.tagName+' '+(e.textContent||'').trim().slice(0,40)+' '+e.scrollWidth+'>'+e.clientWidth});
  var g=document.querySelector('.glass'),gc=g&&getComputedStyle(g);
  var zoom=[].slice.call(document.querySelectorAll('input,select,textarea')).filter(function(e){return vis(e)&&parseFloat(getComputedStyle(e).fontSize)<16&&!/checkbox|radio|range|hidden/.test(e.type)}).slice(0,4).map(function(e){return (e.placeholder||e.name||e.tagName)+' '+getComputedStyle(e).fontSize});
  var cv=document.querySelector('.scene canvas'),px=null; if(cv){try{var x=cv.getContext('2d'),d=x.getImageData(0,Math.floor(cv.height*0.9),cv.width,1).data,s=0;for(var i=0;i<d.length;i+=4)s+=d[i]+d[i+1]+d[i+2];px=Math.round(s/(d.length/4))}catch(e){var k=document.createElement('canvas'),o;k.width=k.height=4;try{o=k.getContext('2d');o.fillRect(0,0,4,4);o.getImageData(0,0,1,1);px='err '+e.message}catch(z){px=null}}}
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
  if (process.argv.includes('--taps')) return; // a quick run of the taps alone, for work on this script
  for (const theme of ['dark', 'light']) for (const slug of theme === 'dark' ? Object.keys(SCREENS) : LIGHT) await guard(`${slug}.${tag}${theme}`, async () => {
    await go(await resolve(slug, theme), theme); await sleep(settle(slug)); note(`${slug}.${tag}${theme}`, await js(PROBE)); await shot(`${slug}.${tag}${theme}.fold`);
    if (theme === 'dark') { await js('window.scrollTo(0,innerHeight*0.85)'); await sleep(700); await shot(`${slug}.${tag}${theme}.next`); await js('window.scrollTo(0,document.documentElement.scrollHeight)'); await sleep(500); await shot(`${slug}.${tag}${theme}.end`); }
  });
}
async function drive(tag) {
  if (kind === 'ios' && !shift) await guard('tap offset', async () => { await go('/', 'dark'); await sleep(4000); for (let i = 0; i < 8 && !shift; i++) await measureShift(); console.log('tap offset, second try', shift); await shot('before-taps'); if (!shift) throw new Error('taps do not reach the page'); });
  await guard(tag + 'footer link', async () => { await go('/', 'dark'); await sleep(2500); await js('window.scrollTo(0,document.documentElement.scrollHeight)'); await sleep(900); await tap('//footer//a[normalize-space()="Privacy"]'); await sleep(2500); const m = await js('return {path:location.pathname,y:Math.round(scrollY)}'); verdict(tag + 'footer link', m.path === '/privacy' && m.y < 5, m); });
  await guard(tag + 'chat box', async () => { await go(SCREENS['scan-result'], 'dark'); await sleep(5000); await tap('//textarea'); await sleep(1500); const m = JSON.parse(await js('return JSON.stringify({zoom:String(Math.round(100*document.documentElement.clientWidth/visualViewport.width)/100),focus:document.activeElement.tagName})')); verdict(tag + 'chat box', +m.zoom < 1.02 && m.focus === 'TEXTAREA', m); await shot(tag + 'chat'); });
  await guard(tag + 'search', async () => { await go('/', 'dark'); await sleep(2500); const id = await find('(//main//input | //section//input)[1]'); await tap('(//main//input | //section//input)[1]'); await sleep(900); await wd('POST', `${S}/element/${id}/value`, { text: 'pepe' }); await sleep(6000);
    const z = JSON.parse(await js(`var o=document.querySelector('.off-scene');return JSON.stringify({zoom:String(Math.round(100*document.documentElement.clientWidth/visualViewport.width)/100),rows:o?o.innerText.replace(/\\s+/g,' ').slice(0,80):null})`)); verdict(tag + 'search', !!z.rows && +z.zoom < 1.02, z); await shot(tag + 'search'); });
  await guard(tag + 'menu', async () => { await go('/', 'dark'); await sleep(2500); if (await js('return innerWidth>=1280')) return; await tap('//button[@aria-label="Open menu"]'); await sleep(900); await shot(tag + 'menu');
    const m = await js(`var d=document.querySelector('[role=dialog]');if(!d)return null;var r=d.getBoundingClientRect(),a=[].slice.call(d.querySelectorAll('a')).pop().getBoundingClientRect();return {right:Math.round(innerWidth-r.right),h:Math.round(r.height),win:innerHeight,last:Math.round(a.bottom)}`);
    await tap('//*[@role="dialog"]//a[normalize-space()="Pricing"]'); await sleep(2500); const p = await js('return {path:location.pathname,open:!!document.querySelector("[role=dialog]")}'); verdict(tag + 'menu', !!m && Math.abs(m.right) < 2 && p.path === '/pricing' && !p.open, { ...m, ...p }); });
  await guard(tag + 'row', async () => { await go(SCREENS['scan-result'], 'dark'); await sleep(6000); await tap('(//section//button[contains(.,"Development")])[1]'); await sleep(2200); const m = await js(`var t=document.querySelector('[role=tab][data-state=active]'),l=t.closest('[role=tablist]').getBoundingClientRect(),r=t.getBoundingClientRect();return {tab:t.textContent.trim(),inStrip:r.left>=l.left-2&&r.right<=l.right+2,onScreen:r.top>=0&&r.bottom<=innerHeight,tooltip:!!document.querySelector('[role=tooltip]')}`);
    verdict(tag + 'row', m.tab === 'Development' && m.inStrip && m.onScreen && !m.tooltip, m); await shot(tag + 'row'); });
}
if (kind === 'ios') await guard('safari tip', async () => { // Safari's own welcome tip covers the page and swallows a tap: close it with its own button
  await go('/', 'dark'); const web = await wd('GET', S + '/context'); let closed = false;
  await wd('POST', S + '/context', { name: 'NATIVE_APP' });
  try { for (let i = 0; i < 10 && !closed; i++) { const id = await find('//XCUIElementTypeButton[@name="Close" or @label="Close" or @name="close" or @name="xmark"]').catch(() => null); if (id) { await wd('POST', `${S}/element/${id}/click`, {}); closed = true; } else await sleep(3000); } }
  finally { await wd('POST', S + '/context', { name: web }); }
  console.log('safari tip', closed ? 'closed' : 'not seen'); await sleep(1500);
  let ok = false; for (let i = 0; i < 4 && !ok; i++) ok = await measureShift(); console.log('tap offset', shift); await shot('start'); }); // no offset yet is not a failure: it is measured again before the taps
if (PHONE) {
  await screens(''); await drive('');
  await guard('landscape', async () => { if (kind === 'ios') await wd('POST', S + '/orientation', { orientation: 'LANDSCAPE' }); else { execFileSync('adb', ['shell', 'settings', 'put', 'system', 'accelerometer_rotation', '0']); execFileSync('adb', ['shell', 'settings', 'put', 'system', 'user_rotation', '1']); } await sleep(2500);
    if (kind === 'ios') { await go('/', 'dark'); await sleep(2000); shift = null; for (let i = 0; i < 3 && !shift; i++) await measureShift(); }
    for (const slug of ['home', 'scan-result', 'dashboard', 'token-report', 'auth']) await guard(slug + '.landscape', async () => { await go(SCREENS[slug], 'dark'); await sleep(settle(slug)); note(slug + '.landscape', await js(PROBE)); await shot(slug + '.landscape'); });
    await guard('landscape-menu', async () => { await go('/', 'dark'); await sleep(2500); if (await js('return innerWidth>=1280')) return; await tap('//button[@aria-label="Open menu"]'); await sleep(900); await shot('landscape-menu'); }); });
} else for (const [w, h] of SIZES) { await wd('POST', S + '/window/rect', { x: 0, y: 0, width: w, height: h }); await sleep(500); await screens(w + '.'); await drive(w + '.'); }
fs.writeFileSync(`${out}/${NAME}.json`, JSON.stringify(rows)); await wd('DELETE', S).catch(() => {});
console.log('DONE', NAME, 'checked', rows.length, 'bad', rows.filter(r => r.bad?.length).length, 'failed', rows.filter(r => r.failed).length);
process.exitCode = rows.some(r => r.failed || r.bad?.length) ? 1 : 0; // green means every screen passed
