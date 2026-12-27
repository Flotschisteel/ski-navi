// Notruf: richtige Pistenrettung je Standort, nächste Liftstation, ohne Standort, in der Navigation, Suche, Sprachen.
// Server: cd app && python3 -m http.server 8765   ·   SHOTS=<Ordner> macht Bilder
const { chromium } = require('playwright');
const SHOTS = process.env.SHOTS;
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  let bad = 0; const ok = (n, c, x) => { if (!c) bad++; console.log(c ? 'OK  ' : 'FAIL', n, x === undefined ? '' : '| ' + x); };
  async function open(area, lang = 'de', size = { width: 390, height: 844 }) {
    const ctx = await b.newContext({ viewport: size, deviceScaleFactor: SHOTS ? 2 : 1, timezoneId: 'Europe/Vienna', serviceWorkers: 'block' });
    const p = await ctx.newPage(); await p.addInitScript(() => localStorage.setItem('skinavi.terms', '1')); p.errs = []; p.on('pageerror', e => p.errs.push(e.message));
    await p.route(/^https?:\/\/(?!localhost)/, r => r.fulfill({ status: 404, body: '' }));
    await p.clock.setSystemTime(new Date('2026-12-23T11:00:00+01:00'));
    await p.addInitScript(([a, l]) => { localStorage.setItem('skinavi.area', a); localStorage.setItem('skinavi.lang', l); localStorage.setItem('skinavi.welcome', '1'); localStorage.setItem('skinavi.beta1', '1'); localStorage.setItem('skinavi.share', '0'); }, [area, lang]);
    await p.goto('http://localhost:8765/index.html');
    await p.waitForTimeout(3000); await p.evaluate(() => { if (!G) map.fire('load'); });
    await p.waitForFunction(() => typeof G !== 'undefined' && G && SkiPOI.all().length, null, { timeout: 60000 });
    await p.evaluate(() => { hideSheet(); $('splash').classList.add('hidden'); return SkiTerrain.load().catch(() => {}); });
    return p;
  }
  const at = (p, c, acc = 8, ago = 0) => p.evaluate(([c, acc, ago]) => { SOS.hide(); me = c; meFix = { acc, t: Date.now() - ago }; SOS.show(); return $('sosBody').innerText; }, [c, acc, ago]);
  const nums = p => p.$$eval('#sosBody a.sosbig', l => l.map(a => a.getAttribute('href')));
  const shot = (p, n) => SHOTS && p.screenshot({ path: `${SHOTS}/${n}.png` });

  // SOS-Knopf wirklich antippbar (nicht verdeckt, nicht aus dem Bild geschoben)
  const free = p => p.evaluate(() => { const r = $('btnSos').getBoundingClientRect(); return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === $('btnSos') && r.top >= 0; });

  async function arlberg() {
    const p = await open('arlberg');
    await shot(p, 'karte');
    await p.click('#btnSos'); // noch ohne Standort
    let t = await p.innerText('#sosBody'), n = await nums(p);
    ok('ohne Standort: 140, 144, 112', n.join() === 'tel:140,tel:144,tel:112', n.join());
    ok('ohne Standort: alle 6 Pistenrettungen', await p.locator('.soslist a').count() === 6);
    ok('ohne Standort: Hinweis', /Noch kein Standort/.test(t));
    await p.click('#sosClose'); ok('schließt', await p.isHidden('#sos'));
    for (const [name, c, tel] of [['Galzig', [10.2345, 47.1405], '+4354462352223'], ['Rendl', [10.262, 47.103], '+4354462352223'], ['Albona', [10.172, 47.122], '+435582550'], ['Zürs', [10.166, 47.172], '+4355832855'], ['Oberlech', [10.135, 47.217], '+4355832855'], ['Warth', [10.176, 47.26], '+435583360132'], ['Schröcken', [10.131, 47.266], '+436645400028'], ['Sonnenkopf', [10.058, 47.112], '+435582292']]) {
      t = await at(p, c); n = await nums(p);
      ok(name + ' → ' + tel, n[0] === 'tel:' + tel && n.includes('tel:140') && n.includes('tel:144') && n.includes('tel:112'), n[0] + ' | ' + (t.match(/Hier bist du[\s\S]*?Standort senden/) || [''])[0].replace(/\s+/g, ' ') + ' | ' + (t.match(/Nächste Liftstation\s+(.*)/) || ['', '-'])[1]);
      if (name === 'Galzig') await shot(p, 'notruf');
    }
    ok('nächste Liftstation da', /Route zur Liftstation/.test(t));
    ok('veralteter Standort gewarnt', /10 min alt/.test(await at(p, [10.2345, 47.1405], 8, 600000)));
    ok('ungenauer Standort gewarnt', /ungenau/.test(await at(p, [10.2345, 47.1405], 400)));
    t = await at(p, [11.4, 47.27]); n = await nums(p); // Innsbruck
    ok('weit weg: keine Pistenrettung vorgeschlagen', n[0] === 'tel:140' && !/am nächsten bei dir/.test(t), n.join());
    ok('steht in Zauchensee, Arlberg geladen → 144', (await at(p, [13.457, 47.292]), await nums(p))[0] === 'tel:144');
    await at(p, [10.2345, 47.1405]); await p.click('#sosRoute');
    ok('Route zur Liftstation', await p.isHidden('#sos') && await p.evaluate(() => state.mode === 'dir' && state.alts.length > 0), await p.evaluate(() => state.to.name));
    // während der Navigation: Notruf öffnet, Navigation läuft weiter
    await p.evaluate(async () => { me = [10.2695, 47.1291]; state.from = null; state.to = { name: 'Ulmer Hütte', coord: [10.209241, 47.147059] }; computeRoute(); await state.footP; Nav.start(state.alts[state.sel].route, true); });
    await p.waitForTimeout(800); await shot(p, 'navigation');
    await p.click('#navSos'); ok('in der Navigation offen', await p.isVisible('#sos'));
    await p.click('#sosClose'); ok('Navigation läuft weiter', await p.evaluate(() => Nav.active));
    await p.evaluate(() => { Nav.stop(); toBrowse(); });
    for (const w of ['notruf', 'pistenrettung', 'ski patrol', 'unfall']) ok('Suche: ' + w, await p.evaluate(w => (catFromQuery(w) || [])[0], w) === 'sos');
    ok('keine Fehler', !p.errs.length, p.errs.join());
  }
  async function flachau() {
    const p = await open('flachau', 'de', { width: 375, height: 667 });
    for (const [name, c, re] of [['Flachau', [13.372, 47.345], /Snow Space/], ['Zauchensee', [13.455, 47.29], /Zauchensee/], ['Kleinarl', [13.33, 47.285], /Shuttleberg/], ['Eben', [13.405, 47.402], /Eben/]]) {
      const t = await at(p, c), n = await nums(p);
      ok(name + ' → 144', n[0] === 'tel:144' && n.length === 3 && re.test(t.split('140')[0]), t.split('\n').filter(Boolean).slice(0, 3).join(' '));
    }
    await shot(p, 'flachau-klein'); await p.evaluate(() => SOS.hide());
    ok('SOS frei: Karte', await free(p)); await shot(p, 'flachau-karte-klein');
    await p.evaluate(() => showPlace(placeFromFeature({ properties: { i: G.segs.findIndex(s => s.kind === 'lift' && s.name) }, layer: { id: 'lifts' } }, { lng: 13.3, lat: 47.3 }))); await p.waitForTimeout(500);
    ok('SOS frei: Ortsblatt', await free(p)); await p.evaluate(() => $('aRoute').click()); await p.waitForTimeout(1500);
    ok('SOS frei: Routenblatt', await free(p)); await shot(p, 'flachau-route-klein');
    ok('keine Fehler', !p.errs.length, p.errs.join());
  }
  async function langs(l) {
    const DE = /[äöüß]|\b(und|der|die|das|dein|Rettung|Talstation|Bergstation|Nächste|nicht|Standort|Hilfe|Quelle|blau|rot)\b/;
    for (const area of ['arlberg', 'flachau']) {
      const p = await open(area, l);
      for (const c of [null, area === 'arlberg' ? [10.2345, 47.1405] : [13.372, 47.345]]) {
        await at(p, c, 400, 600000); await p.waitForTimeout(200);
        const left = await p.evaluate(src => { const DE = new RegExp(src), out = [], tw = document.createTreeWalker($('sos'), NodeFilter.SHOW_TEXT); let n; while ((n = tw.nextNode())) if (!n.parentElement.closest('.notranslate') && DE.test(n.nodeValue)) out.push(n.nodeValue.trim()); return out; }, DE.source);
        ok(`${l} ${area} ${c ? 'mit' : 'ohne'} Standort übersetzt`, !left.length, left.join(' | '));
      }
      if (l === 'en' && area === 'arlberg') await shot(p, 'notruf-en');
      ok(l + ' keine Fehler', !p.errs.length, p.errs.join());
    }
  }
  await Promise.all([arlberg(), flachau(), langs('en'), langs('nl'), langs('es')]);
  await b.close(); console.log(bad ? bad + ' FEHLER' : 'alles ok'); process.exit(bad ? 1 : 0);
})();
