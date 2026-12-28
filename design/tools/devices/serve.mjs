// Serves the built site to test browsers. A test browser is never a visitor and never writes:
// the content security policy lets the page talk only to this server and to Supabase (no tag, analytics or pixel host),
// consent is stored as "deny", a scan never starts and nothing is written to the database.
// Usage: node serve.mjs <dist> [port]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
const dist = path.resolve(process.argv[2]), port = Number(process.argv[3] || 5394);
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.txt': 'text/plain', '.xml': 'application/xml' };
const CSP = "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src * data: blob:; font-src 'self' data:; connect-src 'self' https://*.supabase.co wss://*.supabase.co; frame-src 'none'; worker-src 'self' blob:";
const INJECT = `<script>(function(){
  window.__errs=[];window.__open=[];var add=function(x){x=String(x).slice(0,220);if(window.__errs.length<20)window.__errs.push(x)};
  addEventListener('error',function(e){if(e.message)add('ERROR '+e.message)});
  addEventListener('unhandledrejection',function(e){add('REJECTED '+((e.reason&&e.reason.message)||e.reason))});
  var ce=console.error;console.error=function(){add('CONSOLE '+[].slice.call(arguments).join(' '));ce.apply(console,arguments)};
  document.cookie='ths_consent=deny; path=/; max-age=86400';
  try{var t=new URLSearchParams(location.search).get('__theme');if(t)localStorage.setItem('theme',t)}catch(e){}
  window.__visit=new URLSearchParams(location.search).get('__visit');
  try{navigator.sendBeacon=function(){return true}}catch(e){}
  var f=window.fetch;window.fetch=function(i,o){var u=String((i&&i.url)||i),m=String((o&&o.method)||(i&&i.method)||'GET').toUpperCase();
    if(/\\/functions\\/v1\\/run-token-scan/.test(u))return new Promise(function(){});
    if(/\\/rest\\/v1\\/(?!rpc\\/)/.test(u)&&['GET','HEAD','OPTIONS'].indexOf(m)<0)return Promise.reject(new TypeError('blocked by the test server'));
    var n=u.slice(0,110);window.__open.push(n);var done=function(){var k=window.__open.indexOf(n);if(k>=0)window.__open.splice(k,1)};var q=f.apply(this,arguments);q.then(done,done);return q};
})();</script>`;
http.createServer((req, res) => {
  let p; try { p = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { res.writeHead(400); return res.end(); }
  let file = path.join(dist, path.normalize(p)); if (!file.startsWith(dist)) { res.writeHead(403); return res.end(); }
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.extname(p) ? null : path.join(dist, 'index.html');
  if (!file) { res.writeHead(404); return res.end(); }
  const ext = path.extname(file); let body = fs.readFileSync(file);
  if (ext === '.html') body = Buffer.from(body.toString().replace(/<head>/i, '<head>' + INJECT));
  res.writeHead(200, { 'content-type': TYPES[ext] || 'application/octet-stream', 'content-security-policy': CSP, 'cache-control': 'no-store' }); res.end(body);
}).listen(port, '0.0.0.0', () => console.log('serving', dist, port));
