// Lawinenverbauungen auf der Karte + Luftbild-Knopf (v102). App unter localhost:PORT (8765), Höhenkacheln aus dem Internet (s3).
// SHOTS=<Ordner> macht Bilder. LUFT=1 prüft zusätzlich echte Luftbild-Kacheln (mapsneu.wien.gv.at muss erreichbar sein).
const { chromium } = require('playwright');
const OUT = process.env.SHOTS; let fail = 0; const ok = (c, t) => { console.log((c ? 'OK   ' : 'FAIL ') + t); if (!c) fail++; };
const URL0 = `http://localhost:${process.env.PORT || 8765}/index.html`;
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }), errs = [], luft = [];
  const open = async (area, lang) => {
    const cx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: OUT ? 2 : 1, serviceWorkers: 'block' }), p = await cx.newPage(); p.on('pageerror', e => errs.push(e.message));
    await p.addInitScript(([a, l, T]) => { for (const [k, v] of Object.entries({ lang: l, terms: T, beta1: '1', share: '0', area: a })) localStorage.setItem('skinavi.' + k, v); }, [area, lang, process.env.TERMS || '2']);
    await p.route(/^https?:\/\/(?!localhost)/, r => { const u = r.request().url(); if (/basemap\/bmap/.test(u)) { luft.push(u); return process.env.LUFT ? r.continue() : r.fulfill({ status: 404, body: '' }); } return /elevation-tiles-prod/.test(u) ? r.continue() : r.fulfill({ status: 404, body: '' }); });
    await p.goto(URL0); await p.waitForFunction(() => typeof G !== 'undefined' && G && map.getLayer('route') && map.getLayer('bauten3d') && SkiTerrain.shown, null, { timeout: 90000 });
    await p.evaluate(() => { Cut.off && Cut.off(); hideSheet(); $('splash').classList.add('hidden'); }); return p;
  };
  const go = async (p, v) => { await p.evaluate(v => { map._elevationFreeze = false; map.jumpTo(v); }, v); await p.waitForFunction(() => map.areTilesLoaded() && !map.isMoving(), null, { timeout: 60000 }).catch(() => {}); await p.waitForTimeout(1500); };
  const shot = (p, n) => OUT ? p.screenshot({ path: `${OUT}/${n}.png` }) : 0;
  const seen = (p, l) => p.evaluate(l => map.queryRenderedFeatures({ layers: [l] }).length, l);
  await Promise.all([(async () => {
    const p = await open('arlberg', 'de'); ok(await p.evaluate(() => Bauten.n > 3500), 'Arlberg: Bauten geladen');
    const V = { center: [10.1185, 47.1435], zoom: 15.2, pitch: 60, bearing: 0 };
    // dichteste Stelle suchen, damit der Test nicht an einer Koordinate hängt
    V.center = await p.evaluate(async () => { const j = await (await fetch(AREA.files.bauten)).json(), m = {}; j.l.filter(r => r[0] === 0).forEach(r => { const k = Math.round(r[1] / 300) + ',' + Math.round(r[2] / 200); (m[k] = m[k] || []).push(r); }); const g = Object.values(m).sort((a, b) => b.length - a.length)[0]; return [g[g.length >> 1][1] / 1e5, g[g.length >> 1][2] / 1e5]; });
    console.log('Ansicht', V.center); await go(p, V); await shot(p, 'nah-3d');
    ok(await seen(p, 'bauten3d') > 20, 'nah: Werke stehen in 3D');
    const h = await p.evaluate(() => { const c = document.querySelector('canvas').getBoundingClientRect(); for (let y = c.height * 0.3; y < c.height * 0.7; y += 4) for (let x = 60; x < c.width - 90; x += 4) { const q = new maplibregl.Point(x, y); if (!featureAt(q) && Bauten.hit(q) === 0) return [x, y]; } return null; });
    ok(h, 'Werk am Finger gefunden'); if (h) { await p.mouse.click(...h); await p.waitForTimeout(1500); const t = await p.evaluate(() => $('sheetBody').innerText); ok(/Lawinenverbauung/.test(t) && /Heißt nicht, dass der Hang sicher ist/.test(t) && /fehlen/.test(t), 'Antippen: Art, Warnung, Lücken'); await shot(p, 'antippen'); }
    await p.evaluate(() => toBrowse()); await go(p, { ...V, zoom: 13.2, pitch: 50 }); await shot(p, 'mittel'); ok(await seen(p, 'bauten') > 20 && !await seen(p, 'bauten3d'), 'mittel: nur Linien');
    await p.evaluate(() => buildings3d(false)); ok(await p.evaluate(() => map.getLayoutProperty('bauten3d', 'visibility')) === 'none', 'Navigation: keine 3D-Klötze'); await p.evaluate(() => buildings3d(true));
    ok(!luft.length, 'Luftbild lädt nicht von selbst'); await p.click('#btnPhoto'); await go(p, V); ok(luft.length && await p.evaluate(() => Bauten.photo && map.getLayoutProperty('luft', 'visibility') === 'visible'), 'Luftbild an'); if (process.env.LUFT) { await p.waitForTimeout(4000); await shot(p, 'luftbild'); await go(p, { ...V, zoom: 16.6 }); await p.waitForTimeout(4000); await shot(p, 'luftbild-nah'); await go(p, V); }
    ok(await p.evaluate(() => $('legend').classList.contains('hidden') && map.getPaintProperty('terrain-ov', 'raster-opacity') === 0), 'Luftbild ohne Neigungsfarbe');
    await p.click('#btnPhoto'); ok(await p.evaluate(() => map.getLayoutProperty('luft', 'visibility')) === 'none', 'Luftbild aus'); ok(await p.evaluate(() => !$('legend').classList.contains('hidden') && map.getLayoutProperty('bauten3d', 'visibility') === 'visible'), 'danach Neigung und 3D-Werke zurück');
    await p.evaluate(() => set3d(false)); await p.waitForTimeout(900); ok(await p.evaluate(() => map.getLayoutProperty('bauten3d', 'visibility')) === 'none', '2D: nur Linien'); await go(p, { ...V, pitch: 0 }); await shot(p, '2d');
    await p.evaluate(() => showAvSheet()); await p.waitForTimeout(500); ok(/Schneezaun/.test(await p.evaluate(() => $('sheetBody').innerText)), 'Lawinenblatt: Legende'); await shot(p, 'blatt');
  })(), (async () => {
    const p = await open('flachau', 'en'); ok(await p.evaluate(() => Bauten.n > 80), 'Flachau: Bauten geladen');
    for (const l of ['en', 'nl', 'es']) { const t = await p.evaluate(async l => { I18N.set(l); showPlace(Bauten.place(0, { lng: 13.26, lat: 47.3 })); await new Promise(r => setTimeout(r, 300)); let t = $('sheetBody').innerText; await showAvSheet(); await new Promise(r => setTimeout(r, 300)); return t + document.querySelector('.bkey').innerText + document.querySelector('.bkey + .muted').innerText; }, l); ok(!/Hang|Lawinen|Werke|Schnee|Bauten|Eingezeichnet/.test(t), l + ': übersetzt'); }
  })()]);
  ok(!errs.length, 'keine Fehler ' + errs.slice(0, 3)); await b.close(); console.log(fail ? fail + ' Fehler' : 'alle ok'); process.exit(fail ? 1 : 0);
})();
