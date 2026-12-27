// Mitmachen + Feedback + Upload gegen lokalen Cloudflare-Server (wrangler pages dev auf Port 8788 mit D1 „DB“ und ADMIN_KEY=testkey)
const { chromium } = require('playwright');
const BASE = 'http://localhost:8788';
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'de-DE' });
  const p = await ctx.newPage(); await p.addInitScript(() => localStorage.setItem('skinavi.terms', '1')); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.route(/^https?:\/\/(?!localhost)/, r => r.fulfill({ status: 404, body: '' }));
  await p.goto(BASE + '/index.html');
  await p.waitForTimeout(6000); await p.evaluate(() => { if (!G) map.fire('load'); });
  await p.waitForFunction(() => typeof G !== 'undefined' && G, null, { timeout: 60000 });
  await p.evaluate(() => { document.getElementById('splash').style.display = 'none'; set3d(false); });
  await p.waitForTimeout(1500);
  // Sprache wählen → Einladung
  await p.evaluate(() => { if (!document.querySelector('.langs button')) showLang(); });
  await p.click('.langs button[data-l="de"]'); await p.waitForTimeout(800);
  await p.screenshot({ path: '/tmp/fb1.png' });
  await p.click('#joinYes'); await p.waitForTimeout(300);
  const st = await p.evaluate(async () => {
    const t = Date.now(); for (let i = 0; i < 30; i++) REC.gps({ timestamp: t + i * 1000, coords: { longitude: 10.25 + i * 1e-4, latitude: 47.13, accuracy: 6, altitude: 1800, speed: 8, heading: 90 } });
    REC.ev('test', 'x'); await REC.upload(false); return { on: REC.on, consent: REC.consent, up: localStorage.getItem('skinavi.recUp') };
  });
  console.log('Aufzeichnung:', JSON.stringify(st));
  await p.click('#fbChip'); await p.waitForTimeout(500);
  await p.click('.fbcats button[data-c="nav"]'); await p.fill('#fbText', 'Test: Abzweigung unter Galzig falsch angesagt.'); await p.fill('#fbContact', 'Testperson');
  await p.screenshot({ path: '/tmp/fb2.png' });
  await p.click('#fbSend'); await p.waitForTimeout(1200);
  console.log('Toast:', await p.textContent('#toast'));
  const adm = await p.evaluate(async () => (await fetch('/api/admin?what=summary', { headers: { 'X-Admin-Key': 'testkey' } })).json());
  console.log('Server:', JSON.stringify(adm));
  await p.evaluate(() => showSettings()); await p.waitForTimeout(500); await p.screenshot({ path: '/tmp/fb3.png' });
  if (errs.length) console.log('ERR', errs);
  await b.close();
})();
