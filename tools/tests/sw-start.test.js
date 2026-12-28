// Service Worker: 2. Start kommt aus dem Speicher (auch langsames Netz / offline), neue Fassung wird übernommen. Startet eigenen Server.
const { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path');
const APP = path.join(__dirname, '../../app'), T = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
let fail = 0, delay = 0, ver = null, log = []; const ok = (c, t) => { console.log((c ? 'OK   ' : 'FAIL ') + t); if (!c) fail++; };
const old = fs.readFileSync(path.join(APP, 'sw.js'), 'utf8').match(/VERSION = '(v\d+)'/)[1];
const srv = http.createServer((q, r) => { const u = q.url.split('?')[0], f = path.join(APP, u === '/' ? 'index.html' : u); log.push(u);
  setTimeout(() => { if (!fs.existsSync(f) || !f.startsWith(APP)) { r.writeHead(404); return r.end(); } let b = fs.readFileSync(f); if (ver && /(sw|app)\.js$/.test(f)) b = b.toString().replaceAll("'" + old + "'", "'" + ver + "'"); r.writeHead(200, { 'content-type': T[path.extname(f)] || 'application/octet-stream' }); r.end(b); }, delay); });
(async () => {
  await new Promise(r => srv.listen(0, r)); const url = `http://localhost:${srv.address().port}/`;
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }), ctx = await b.newContext({ viewport: { width: 200, height: 300 } });
  await ctx.addInitScript(() => { for (const [k, v] of Object.entries({ lang: 'de', beta1: '1', terms: '2', share: '0' })) localStorage.setItem('skinavi.' + k, v); });
  await ctx.route(/^https?:\/\/(?!localhost)/, r => r.abort());
  const p = await ctx.newPage(), start = async () => { const t = Date.now(); await p.goto(url, { waitUntil: 'commit' }); await p.waitForFunction(() => typeof G !== 'undefined' && G && window.SKINAVI_VER, null, { timeout: 60000, polling: 50 }); return Date.now() - t; };
  await start(); await p.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 30000 }); await p.waitForTimeout(1500);
  delay = 1200; log = []; const slow = await start(); ok(slow < 6000, `2. Start bei langsamem Netz (1,2 s je Datei): Routennetz bereit nach ${slow} ms`);
  delay = 0; await p.waitForTimeout(5500); ver = 'v999'; const v1 = await start().then(() => p.evaluate(() => SKINAVI_VER)); ok(v1 === old, 'neue Fassung liegt bereit, Start zuerst mit ' + v1);
  ok(await p.waitForFunction(() => window.SKINAVI_VER === 'v999', null, { timeout: 25000 }).then(() => 1, () => 0), 'neue Fassung übernimmt von selbst, solange nichts angetippt wurde');
  await p.waitForTimeout(1000); await ctx.setOffline(true); srv.close(); srv.closeAllConnections(); const off = await start().catch(() => 0); ok(off > 0 && await p.evaluate(() => SKINAVI_VER) === 'v999', `ohne Netz: Start nach ${off} ms`);
  await b.close(); console.log(fail ? fail + ' Fehler' : 'alle ok'); process.exit(fail ? 1 : 0);
})();
