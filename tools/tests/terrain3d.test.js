// 3D-Gelände: Funkloch darf die Karte nicht dauerhaft flach machen (Flo 23.12. „Karte ist schon wieder flach“)
// Braucht Internet für Höhenkacheln (s3). Port über PORT änderbar.
const { chromium } = require('playwright');
let fail = 0; const ok = (c, t) => { console.log((c ? 'OK   ' : 'FAIL ') + t); if (!c) fail++; };
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await b.newContext({ viewport: { width: 390, height: 700 }, serviceWorkers: 'block' }), p = await ctx.newPage(); await p.addInitScript(() => localStorage.setItem('skinavi.terms', '1'));
  let mode = 'ok', n = 0;
  await p.addInitScript(() => { localStorage.setItem('skinavi.lang', 'de'); localStorage.setItem('skinavi.beta1', '1'); localStorage.setItem('skinavi.share', '0'); });
  await p.route(/^https?:\/\/(?!localhost)/, r => {
    if (!/elevation-tiles-prod/.test(r.request().url())) return r.fulfill({ status: 404, body: '' });
    if (mode === 'aus' || (mode === 'wackelig' && n++ % 3 === 0)) return r.abort();
    return r.continue();
  });
  const start = async () => { await p.goto(`http://localhost:${process.env.PORT || 8765}/index.html`); await p.waitForFunction(() => typeof G !== 'undefined' && G && map.getLayer('route'), null, { timeout: 40000 }); };
  const st = () => p.evaluate(() => ({ is3d, terrain: !!map.getTerrain(), pitch: Math.round(map.getPitch()) }));
  const is = on => p.waitForFunction(v => is3d === v && !!map.getTerrain() === v, on, { timeout: 25000 }).then(() => true, () => false);
  mode = 'aus'; await start();
  ok(await is(false), 'ohne Höhendaten: vorübergehend 2D');
  mode = 'ok'; ok(await is(true), 'Netz wieder da: von selbst 3D'); await p.waitForTimeout(1500);
  const s = await st(); ok(s.pitch > 30, 'Karte wieder gekippt ' + JSON.stringify(s));
  mode = 'aus'; await start(); await is(false); mode = 'ok'; await start(); await p.waitForTimeout(3000);
  ok((await st()).terrain, 'Neustart nach Funkloch: 3D');
  await p.evaluate(() => localStorage.setItem('skinavi.3d', '0')); mode = 'wackelig'; await start(); await p.waitForTimeout(6000);
  ok((await st()).terrain, 'alter gespeicherter 2D-Wert + wackeliges Netz: 3D bleibt');
  mode = 'ok'; await p.evaluate(() => $('btn3d').onclick()); await start(); await p.waitForTimeout(1500);
  ok(!(await st()).terrain, 'selbst gewähltes 2D bleibt gemerkt');
  await b.close(); console.log(fail ? fail + ' Fehler' : 'alle ok'); process.exit(fail ? 1 : 0);
})();
