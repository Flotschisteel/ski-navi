// Nutzungsbedingungen: Erststart, Bestandsnutzer, keine Route ohne Häkchen, Notruf-Route geht immer, alle vier Sprachen
const { chromium } = require('playwright'); const OUT = process.env.SHOTS;
let bad = 0; const ok = (c, t) => { console.log((c ? 'OK   ' : 'FAIL ') + t); if (!c) bad++; };
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const open = async (ls, w = 390, h = 844) => {
    const cx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: OUT ? 2 : 1, locale: 'de-DE', timezoneId: 'Europe/Vienna', serviceWorkers: 'block' });
    const p = await cx.newPage(); p.errs = []; p.on('pageerror', e => p.errs.push(e.message));
    await p.addInitScript(o => { for (const k in o) if (localStorage.getItem(k) === null) localStorage.setItem(k, o[k]); }, ls);
    await p.route(/^https?:\/\/(?!localhost)/, r => r.fulfill({ status: 404, body: '' }));
    await p.goto('http://localhost:8765/index.html');
    await p.waitForTimeout(3000); await p.evaluate(() => { if (!G) map.fire('load'); });
    await p.waitForFunction(() => typeof G !== 'undefined' && G, null, { timeout: 60000 });
    await p.waitForSelector('#tmOk', { timeout: 40000 }); return p;
  };
  const known = l => ({ 'skinavi.lang': l, 'skinavi.beta1': '1', 'skinavi.share': '0', 'skinavi.area': 'arlberg' });
  const words = { de: 'Nutzungsbedingungen', en: 'terms of use', nl: 'gebruiksvoorwaarden', es: 'condiciones de uso' };
  await Promise.all(Object.keys(words).map(async l => {
    const p = await open(known(l)); const t = await p.textContent('#sheetBody');
    ok(new RegExp(words[l], 'i').test(t) && !(await p.$('#wGo')), l + ': Bestandsnutzer sehen nur die Bedingungen');
    if (l !== 'de') ok(!/[äöß]|Häkchen|Sperren|Bitte|Verletzungen|Karte/.test(t), l + ': kein Deutsch übrig');
    ok(await p.evaluate(() => document.querySelectorAll('.tmkey li').length === 4), l + ': Hinweise samt Haftung sichtbar'); ok(await p.evaluate(() => document.querySelectorAll('#sheetBody input').length === 0 && document.querySelectorAll('#sheetBody button').length === 1), l + ': ein Tipp, kein Häkchen');
    if (OUT) await p.screenshot({ path: `${OUT}/bestaetigen-${l}.png` });
    if (l === 'de') {
      ok(await p.evaluate(() => !termsOk()), 'ohne Tipp ist nichts bestätigt');
      const go = sos => p.evaluate(s => { hideSheet(); state.from = { name: 'A', coord: [10.2695, 47.1291] }; state.to = { name: 'Ulmer Hütte', coord: [10.209241, 47.147059], sos: s }; state.alts = null; if (s) gate.lift(); computeRoute(); return { asks: !!$('tmOk'), alts: (state.alts || []).length }; }, sos);
      let r = await go(true); ok(!r.asks && r.alts > 0, 'Weg aus dem Notruf geht ohne Bestätigung ' + JSON.stringify(r));
      r = await go(false); ok(r.asks && !r.alts, 'normale Route fragt zuerst ' + JSON.stringify(r));
      await p.click('#tmGo'); await p.waitForTimeout(1500);
      ok(await p.evaluate(() => termsOk() && !$('tmOk') && state.alts && state.alts.length > 0), 'nach dem Bestätigen kommt die Route');
      await p.evaluate(() => showAbout()); ok(await p.$('#sheetBody a[href^="nutzungsbedingungen.html"]'), 'Link im Über-Blatt');
      ok(/Impressum/.test(await p.textContent('#sheetBody')), 'Impressum im Über-Blatt');
      if (OUT) await p.evaluate(() => { $('sheet').classList.add('expanded'); $('sheetBody').scrollTop = 1e5; }).then(() => p.waitForTimeout(500)).then(() => p.screenshot({ path: OUT + '/ueber.png' }));
      await p.goto('http://localhost:8765/nutzungsbedingungen.html'); ok(await p.isVisible('[data-owner]'), 'Bedingungen nennen den Medieninhaber'); if (OUT) await p.screenshot({ path: OUT + '/seite.png' });
      await p.goto('http://localhost:8765/index.html'); await p.waitForTimeout(6000); ok(await p.evaluate(() => !needWelcome() && !$('tmOk')), 'beim nächsten Start keine Frage mehr');
    }
    ok(!p.errs.length, l + ': keine Fehler ' + p.errs.join('|'));
  }));
  const q = await open(Object.assign(known('de'), { 'skinavi.terms': '1' })); ok(/Neue Nutzungsbedingungen/.test(await q.textContent('#sheetBody')), 'alte Fassung bestätigt: neue wird gefragt');
  // Erststart: ein Knopf, alles ohne Scrollen sichtbar (Safari mit Adressleiste), in jeder Sprache
  await Promise.all([[402, 678], [375, 553], [360, 560]].map(async ([w, h]) => {
    const p = await open({}, w, h); ok(!(await p.$('#wNo')) && !(await p.isChecked('#wShare')), h + ': ein Startknopf, Fahrten senden nicht vorab angehakt');
    for (const l of ['en', 'nl', 'es', 'de']) {
      await p.click(`.langs [data-l="${l}"]`); await p.waitForTimeout(500);
      const r = await p.evaluate(() => ({ off: [...document.querySelectorAll('.welcome .langs button, #tmOk, #wShare, #wGo, #btnSos')].filter(e => { const r = e.getBoundingClientRect(), t = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return !(t && (e === t || e.contains(t))); }).map(e => e.id || e.textContent), rest: $('sheetBody').scrollHeight - $('sheetBody').clientHeight, t: $('sheetBody').innerText }));
      ok(!r.off.length, `${w}x${h} ${l}: Sprachen, Häkchen, Knopf und SOS frei sichtbar ${r.off} (Rest ${r.rest})`);
      if (l !== 'de') ok(!/Ich |Fahrten|Sperren|Haftung|haften|Danach|Freiwillig|Nutzungs|Knopf|Bestätigen/.test(r.t), l + ': Erststart übersetzt');
      if (OUT) await p.screenshot({ path: `${OUT}/start-${h}-${l}.png` });
    }
    await p.evaluate(() => { window.asked = { k: 0, g: 0 }; DeviceOrientationEvent.requestPermission = () => { asked.k++; return Promise.resolve('granted'); }; const g = navigator.geolocation; ['getCurrentPosition', 'watchPosition'].forEach(n => { g[n] = () => { asked.g++; return 1; }; }); });
    if (h === 678) await p.check('#wShare'); await p.click('#wGo'); await p.waitForTimeout(500);
    ok(await p.evaluate(() => asked.g > 0 && asked.k === 0), 'ein Tipp: nur Standort, keine Kompass-Frage (iPhone)'); await p.evaluate(() => { hideSheet(); $('btnLocate').click(); }); ok(await p.evaluate(() => asked.k === 1), 'Kompass erst beim Tippen auf ◎');
    ok(await p.evaluate(() => termsOk() ? localStorage.getItem('skinavi.share') : 'nein') === (h === 678 ? '1' : '0'), 'Fahrten senden nur mit eigenem Häkchen'); ok(!p.errs.length, 'keine Fehler ' + p.errs);
  }));
  await b.close(); console.log(bad ? bad + ' FAIL' : 'alle ok'); process.exit(bad ? 1 : 0);
})();
