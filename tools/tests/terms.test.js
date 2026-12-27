// Nutzungsbedingungen: Erststart, Bestandsnutzer, keine Route ohne Häkchen, Notruf-Route geht immer, alle vier Sprachen
const { chromium } = require('playwright'); const OUT = process.env.SHOTS;
let bad = 0; const ok = (c, t) => { console.log((c ? 'OK   ' : 'FAIL ') + t); if (!c) bad++; };
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const open = async ls => {
    const cx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: OUT ? 2 : 1, locale: 'de-DE', timezoneId: 'Europe/Vienna', serviceWorkers: 'block' });
    const p = await cx.newPage(); p.errs = []; p.on('pageerror', e => p.errs.push(e.message));
    await p.addInitScript(o => { for (const k in o) if (localStorage.getItem(k) === null) localStorage.setItem(k, o[k]); }, ls);
    await p.route(/^https?:\/\/(?!localhost)/, r => r.fulfill({ status: 404, body: '' }));
    await p.goto('http://localhost:8765/index.html');
    await p.waitForTimeout(3000); await p.evaluate(() => { if (!G) map.fire('load'); });
    await p.waitForFunction(() => typeof G !== 'undefined' && G, null, { timeout: 60000 });
    await p.waitForSelector('#tmChk', { timeout: 40000 }); return p;
  };
  const known = l => ({ 'skinavi.lang': l, 'skinavi.beta1': '1', 'skinavi.share': '0', 'skinavi.area': 'arlberg' });
  const words = { de: 'Nutzungsbedingungen', en: 'terms of use', nl: 'gebruiksvoorwaarden', es: 'condiciones de uso' };
  await Promise.all(Object.keys(words).map(async l => {
    const p = await open(known(l)); const t = await p.textContent('#sheetBody');
    ok(new RegExp(words[l], 'i').test(t) && !(await p.$('#wGo')), l + ': Bestandsnutzer sehen nur die Bedingungen');
    if (l !== 'de') ok(!/[äöß]|Häkchen|Sperren|Bitte|Verletzungen|Karte/.test(t), l + ': kein Deutsch übrig');
    ok(await p.evaluate(() => document.querySelectorAll('.tmkey li').length === 4), l + ': Hinweise samt Haftung sichtbar'); ok(!(await p.isChecked('#tmChk')), l + ': Häkchen ist nicht vorab gesetzt');
    if (OUT) await p.screenshot({ path: `${OUT}/bestaetigen-${l}.png` });
    if (l === 'de') {
      await p.click('#tmGo'); ok(await p.evaluate(() => !termsOk() && !!$('tmChk')), 'ohne Häkchen wird nichts gespeichert');
      const go = sos => p.evaluate(s => { hideSheet(); state.from = { name: 'A', coord: [10.2695, 47.1291] }; state.to = { name: 'Ulmer Hütte', coord: [10.209241, 47.147059], sos: s }; state.alts = null; computeRoute(); return { asks: !!$('tmChk'), alts: (state.alts || []).length }; }, sos);
      let r = await go(true); ok(!r.asks && r.alts > 0, 'Weg aus dem Notruf geht ohne Bestätigung ' + JSON.stringify(r));
      r = await go(false); ok(r.asks && !r.alts, 'normale Route fragt zuerst ' + JSON.stringify(r));
      await p.check('#tmChk'); await p.click('#tmGo'); await p.waitForTimeout(1500);
      ok(await p.evaluate(() => termsOk() && !$('tmChk') && state.alts && state.alts.length > 0), 'nach dem Bestätigen kommt die Route');
      await p.evaluate(() => showAbout()); ok(await p.$('#sheetBody a[href^="nutzungsbedingungen.html"]'), 'Link im Über-Blatt');
      ok(/Impressum/.test(await p.textContent('#sheetBody')), 'Impressum im Über-Blatt');
      if (OUT) await p.evaluate(() => { $('sheet').classList.add('expanded'); $('sheetBody').scrollTop = 1e5; }).then(() => p.waitForTimeout(500)).then(() => p.screenshot({ path: OUT + '/ueber.png' }));
      await p.goto('http://localhost:8765/nutzungsbedingungen.html'); ok(await p.isVisible('[data-owner]'), 'Bedingungen nennen den Medieninhaber'); if (OUT) await p.screenshot({ path: OUT + '/seite.png' });
      await p.goto('http://localhost:8765/index.html'); await p.waitForTimeout(6000); ok(await p.evaluate(() => !needWelcome() && !$('tmChk')), 'beim nächsten Start keine Frage mehr');
    }
    ok(!p.errs.length, l + ': keine Fehler ' + p.errs.join('|'));
  }));
  const q = await open(Object.assign(known('de'), { 'skinavi.terms': '1' })); ok(/Neue Nutzungsbedingungen/.test(await q.textContent('#sheetBody')), 'alte Fassung bestätigt: neue wird gefragt');
  const p = await open({}); ok(!!(await p.$('#wGo')), 'Erststart: alles auf einem Blatt');
  if (OUT) await p.screenshot({ path: OUT + '/erststart.png' });
  await b.close(); console.log(bad ? bad + ' FAIL' : 'alle ok'); process.exit(bad ? 1 : 0);
})();
