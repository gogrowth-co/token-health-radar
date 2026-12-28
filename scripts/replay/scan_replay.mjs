// Scan replay: node scripts/replay/scan_replay.mjs [https://tokenhealthscan.com]
// Opens the scan page as a visitor and as a crawler and reads the GA4 events the page queues. Nothing reaches GA4: the browser is
// launched through manga-os-v4 ops/lib/no_analytics.cjs (MOS_DIR = that repo). One real scan runs (one anonymous slot, free providers
// within the hour); the refused ones are answered here.
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
const MOS = process.env.MOS_DIR || `${homedir()}/Documents/Gabriel Mangabeira/manga-os-v4`;
const NA = createRequire(`${MOS}/ops/lib/x.cjs`)('./no_analytics.cjs');
const { chromium } = createRequire(`${MOS}/packages/kernel/x.cjs`)('playwright-core');
const base = (process.argv[2] || 'https://tokenhealthscan.com').replace(/\/$/, '');
const exe = process.env.CHROME_EXE || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36';
const LINK = '/scan-loading?chain=eth&address=0x514910771af9ca656af840dff83e8264ecf986ca';
// a person's browser does not announce automation; the crawler case sets the 800x600 screen instead
const b = await NA.launch(chromium, { executablePath: exe, args: ['--disable-blink-features=AutomationControlled'] });
let fails = 0;
const check = (ok, what) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${what}`); if (!ok) fails++; };

async function visit({ screen = { width: 1440, height: 900 }, refuse = null }) {
  const ctx = await b.newContext({ userAgent: UA, viewport: screen, screen });
  if (refuse) await ctx.route('**/functions/v1/run-token-scan', (r) => (refuse === 'network' ? r.abort('failed')
    : r.fulfill({ status: refuse, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: '{"success":false}' })));
  const page = await ctx.newPage();
  await page.goto(base + LINK, { waitUntil: 'domcontentloaded' });
  const names = () => page.evaluate(() => (window.dataLayer || []).filter((x) => x && x[0] === 'event' && /^scan_/.test(x[1])).map((x) => [x[1], x[2]]));
  await page.waitForFunction(() => (window.dataLayer || []).some((x) => x && x[0] === 'event' && /^scan_(completed|failed)/.test(x[1])), null, { timeout: 60000 }).catch(() => {});
  const events = await names();
  const result = refuse ? null : await page.waitForURL(/scan-result/, { timeout: 10000 }).then(() => page.waitForSelector('section[aria-label$="scan result"]', { timeout: 20000 })).then(() => page.waitForTimeout(3000)).then(() => page.evaluate(() => Math.round(scrollY)), () => null);
  await ctx.close();
  return { events, seq: events.map((e) => e[0]).join(' > '), last: events.at(-1)?.[1] ?? {}, result };
}

const [real, over, down, bot] = await Promise.all([visit({}), visit({ refuse: 402 }), visit({ refuse: 'network' }), visit({ screen: { width: 800, height: 600 }, refuse: 402 })]);
check(real.seq === 'scan_started > scan_completed' && real.result === 0, `visitor, real scan: ${real.seq}, result page opens at ${real.result} px (0 = on its score), ${JSON.stringify(real.last)}`);
check(over.seq === 'scan_started > scan_failed' && over.last.reason === 'http_402', `visitor, backend refuses: ${over.seq} ${JSON.stringify(over.last)}`);
check(/^scan_started > scan_failed$/.test(down.seq) && down.last.reason === 'network', `visitor, no answer: ${down.seq} ${JSON.stringify(down.last)}`);
check(bot.seq === 'scan_started_auto > scan_failed_auto', `crawler: ${bot.seq}`);
await b.close();
process.exit(fails ? 1 : 0);
