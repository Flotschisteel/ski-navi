// v96: „Gefahr pro Hang“ nur nach Freischaltung (Admin-Passwort), Legende Hangneigung für alle. Lokal: python3 -m http.server 8765 in app/
// SHOTS=<Ordner> macht Bilder (lädt dafür Geländekacheln über curl)
const { chromium } = require('playwright'), { execFile } = require('child_process');
const OUT = process.env.SHOTS; let fail = 0; const ok = (c, t) => { console.log((c ? 'OK   ' : 'FAIL ') + t); if (!c) fail++; };
const VERBOTEN = /Gefahr pro Hang|Simulation|simulier|Auslauf|Danger per slope|simulation|runout|Gevaar per helling|simulatie|Peligro por ladera|simulación/i;
const VAL = [10.2085, 47.1605], now = Date.now();
const bul = (ids) => ({ bulletinID: ids.join(), publicationTime: new Date(now - 36e5).toISOString(), validTime: { startTime: new Date(now - 72e5).toISOString(), endTime: new Date(now + 72e5).toISOString() }, regions: ids.map(regionID => ({ regionID })),
  dangerRatings: [{ mainValue: 'high', validTimePeriod: 'all_day' }], avalancheProblems: [] });
const B = { bulletins: [bul(['AT-07-07', 'AT-07-10', 'AT-07-11', 'AT-07-01']), bul(['AT-08-03-01', 'AT-08-03-02', 'AT-08-04', 'AT-08-02'])] };
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }), errs = [];
  const open = async (lang, ls = {}) => {
    const cx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: OUT ? 2 : 1, timezoneId: 'Europe/Vienna', serviceWorkers: 'block' });
    const p = await cx.newPage(); await p.addInitScript(() => localStorage.setItem('skinavi.terms', '1')); p.on('pageerror', e => errs.push(e.message));
    await p.addInitScript(o => { for (const k in o) if (localStorage.getItem('t.' + k) === null) { localStorage.setItem('t.' + k, '1'); localStorage.setItem(k, o[k]); } }, Object.assign({ 'skinavi.lang': lang, 'skinavi.beta1': '1', 'skinavi.share': '0', 'skinavi.area': 'arlberg' }, ls));
    await p.route(/^https?:\/\/(?!localhost)/, r => { const u = r.request().url();
      if (/CAAMLv6/.test(u)) return r.fulfill({ json: B, headers: { 'access-control-allow-origin': '*' } });
      if (OUT && /elevation-tiles-prod/.test(u)) return execFile('curl', ['-s', '-m', '20', u], { encoding: 'buffer', maxBuffer: 1e7 }, (e, o) => e ? r.fulfill({ status: 404, body: '' }) : r.fulfill({ body: o, contentType: 'image/png', headers: { 'access-control-allow-origin': '*' } }));
      return r.fulfill({ status: 404, body: '' }); });
    await p.route(/\/api\/admin/, r => r.fulfill({ status: r.request().headers()['x-admin-key'] === 'richtig123' ? 200 : 403, json: {} }));
    await start(p); return p;
  };
  const start = async p => { await p.goto('http://localhost:8765/index.html'); await p.waitForTimeout(2500); await p.evaluate(() => { if (!G) map.fire('load'); });
    await p.waitForFunction(() => typeof G !== 'undefined' && G && SkiTerrain.shown, null, { timeout: 60000 }); await p.evaluate(async () => { set3d(false); hideSheet(); $('splash').classList.add('hidden'); await SkiTerrain.loadAvalanche(); }); };
  const texts = p => p.evaluate(async c => { const w = ms => new Promise(r => setTimeout(r, ms)), o = {};
    o.legende = $('legend').classList.contains('hidden') ? '' : $('legend').innerText; showAbout(); await w(200); o.ueber = $('sheetBody').innerText; await showAvSheet(); await w(300); o.blatt = $('sheetBody').innerText; o.risk = !!document.querySelector('.segb[data-m="risk"]');
    o.key = !$('slopeKey').classList.contains('hidden'); showPlace({ name: 'Hang', sub: 'x', icon: '📍', coord: c, hang: true }); await w(1500); o.hang = $('sheetBody').innerText; const s = G.segs.find(s => s.diff === 4 && s.name); showPlace({ name: s.name, icon: '⛷️', coord: s.coords[0], seg: s }); await w(2500); o.route = $('sheetBody').innerText; hideSheet(); return o; }, VAL);
  // Alle anderen: auch mit alter Bestätigung und altem Modus vom Vortag nichts zu sehen
  await Promise.all(['de', 'en', 'nl', 'es'].map(async l => {
    const p = await open(l, { 'skinavi.ov': 'risk', 'skinavi.riskOk': '1:' + new Date().toLocaleDateString('sv-SE') }), t = await texts(p);
    const bad = Object.entries(t).filter(([, v]) => VERBOTEN.test(v)).map(([k]) => k);
    ok(!t.risk && !bad.length, l + ': nichts von Gefahr pro Hang/Simulation ' + bad); ok(/30°/.test(t.legende) && /45°/.test(t.legende) && /30–35°/.test(t.blatt) && t.key, l + ': Legende beim Start und im Blatt'); ok(/\d+°/.test(t.hang), l + ': Hang antippen zeigt Neigung');
    if (l !== 'de') ok(!/ungefärbt|heißt|über 45|Hangneigung/i.test(t.legende + t.blatt), l + ': übersetzt');
    if (l === 'de') { console.log(t.legende.replace(/\n+/g, ' | ')); console.log(t.blatt.replace(/\n+/g, ' | '));
      if (OUT) { await p.evaluate(c => map.jumpTo({ center: c, zoom: 13.2 }), VAL); await p.waitForTimeout(6000); await p.screenshot({ path: OUT + '/start.png' }); await p.evaluate(async () => { await showAvSheet(); document.querySelector('.segb[data-m="slope"]').click(); }); await p.waitForTimeout(5000); await p.screenshot({ path: OUT + '/blatt.png' }); await p.evaluate(() => hideSheet()); await p.waitForTimeout(1500); await p.screenshot({ path: OUT + '/neigung.png' }); }
      const off = await p.evaluate(async () => { const w = ms => new Promise(r => setTimeout(r, ms)); await showAvSheet(); document.querySelector('.segb[data-m=""]').click(); await w(200); const a = $('legend').classList.contains('hidden'); document.querySelector('.segb[data-m="slope"]').click(); await w(1500); return a && !$('legend').classList.contains('hidden'); }); ok(off, 'Legende geht mit der Hangneigung aus und an'); }
  }));
  // Flo: 5× auf „Testversion“ tippen, falsches/richtiges Passwort, bleibt nach Neustart, wieder ausblenden
  const p = await open('de'); const un = k => p.evaluate(async k => { const w = ms => new Promise(r => setTimeout(r, ms)); showAbout(); for (let i = 0; i < 5; i++) $('abVer').click(); await w(200); $('unKey').value = k; $('unGo').click(); await w(1500); return { on: riskOn(), btn: !!document.querySelector('.segb[data-m="risk"]'), ls: JSON.stringify(localStorage).includes(k) }; }, k);
  const f = await un('falsch123'); ok(!f.on && !f.btn, 'falsches Passwort: bleibt zu'); const g = await un('richtig123'); ok(g.on && g.btn && !g.ls, 'richtiges Passwort: frei, Passwort nicht gespeichert');
  await start(p); const q = await p.evaluate(async () => { await showAvSheet(); return !!document.querySelector('.segb[data-m="risk"]') && SkiTerrain.shown === 'slope'; }); ok(q, 'nach Neustart weiter frei, Start = Hangneigung');
  const h = await p.evaluate(async () => { const w = ms => new Promise(r => setTimeout(r, ms)); document.querySelector('.segb[data-m="risk"]').click(); await w(200); const ask = !!$('riskChk'); $('riskChk').click(); $('riskGo').click(); for (let i = 0; i < 80 && SkiTerrain.shown !== 'risk'; i++) await w(100); const on = SkiTerrain.shown === 'risk'; showAbout(); for (let i = 0; i < 5; i++) $('abVer').click(); $('unOff').click(); await showAvSheet(); return ask && on && !riskOn() && SkiTerrain.shown === 'slope' && !document.querySelector('.segb[data-m="risk"]'); }); ok(h, 'Bestätigung bleibt, Ausblenden schaltet zurück auf Hangneigung');
  ok(!errs.length, 'keine JS-Fehler ' + errs.slice(0, 3)); await b.close(); process.exit(fail ? 1 : 0);
})();
