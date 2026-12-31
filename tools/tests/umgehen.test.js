// Nutzungsbedingungen lassen sich nicht umgehen (Flo 31.12.): wischen, tippen, neu laden, Direktlink. Notruf bleibt frei.
const { chromium } = require('playwright'); const PORT = process.env.PORT || 8765, OUT = process.env.SHOTS;
let bad = 0; const ok = (c, t) => { console.log((c ? 'OK   ' : 'FAIL ') + t); if (!c) bad++; };
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const run = async (name, ls, steps, qs = '') => {
    const cx = await b.newContext({ viewport: { width: 390, height: 720 }, deviceScaleFactor: OUT ? 2 : 1, hasTouch: true, isMobile: true, locale: 'de-DE', timezoneId: 'Europe/Vienna', serviceWorkers: 'block' });
    const p = await cx.newPage(), errs = []; p.on('pageerror', e => errs.push(e.message));
    await p.addInitScript(o => { for (const k in o) if (localStorage.getItem(k) === null) localStorage.setItem(k, o[k]); }, ls);
    await p.route(/^https?:\/\/(?!localhost)/, r => r.fulfill({ status: 404, body: '' }));
    const load = async () => { await p.goto(`http://localhost:${PORT}/index.html${qs}`); await p.waitForTimeout(3000); await p.evaluate(() => { if (!G) map.fire('load'); }); await p.waitForFunction(() => typeof G !== 'undefined' && G, null, { timeout: 60000 }); await p.waitForSelector('#tmChk', { timeout: 40000 }); await p.waitForTimeout(400); };
    // steht das Bestätigungsblatt noch da und ist alles andere gesperrt?
    const held = () => p.evaluate(() => !!$('tmChk') && !$('sheet').classList.contains('hidden') && $('sheet').getBoundingClientRect().top < innerHeight - 200 && ['q', 'btnSettings', 'areaChip'].every(id => { const r = $(id).getBoundingClientRect(), t = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return !(t && $(id).contains(t)); }));
    const tap = async (x, y) => { await p.touchscreen.tap(x, y); await p.waitForTimeout(700); };
    const swipe = async (x, y1, y2) => { const c = await cx.newCDPSession(p), t = (type, y) => c.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] }); await t('touchStart', y1); for (let i = 1; i <= 8; i++) { await t('touchMove', y1 + (y2 - y1) * i / 8); await p.waitForTimeout(16); } await t('touchEnd'); await p.waitForTimeout(700); };
    await load(); await steps({ p, held, tap, swipe, load, ok: (c, t) => ok(c, name + ': ' + t) }); ok(!errs.length, name + ': keine Fehler ' + errs.join('|')); await cx.close();
  };
  const known = { 'skinavi.lang': 'de', 'skinavi.beta1': '1', 'skinavi.share': '0', 'skinavi.area': 'arlberg' };
  const attack = async ({ p, held, tap, swipe, load, ok }) => {
    if (OUT) await p.screenshot({ path: `${OUT}/sperre-${await p.evaluate(() => $('wGo') ? 'neu' : 'alt')}.png` });
    ok(await held(), 'Sperre steht beim Öffnen');
    const top = () => p.evaluate(() => Math.round($('sheet').getBoundingClientRect().top));
    let y = await top(); await swipe(120, y + 40, 715); ok(await held(), 'Fenster nach unten wischen');
    await swipe(120, Math.min(await top() + 12, 700), 715); await swipe(120, Math.min(await top() + 8, 712), 718); ok(await held(), 'am Rand mehrmals wischen');
    await tap(150, 120); ok(await held(), 'auf die Karte tippen');
    await tap(150, 38); ok(await held(), 'in die Suche tippen'); await tap(60, 94); ok(await held(), 'auf die Leiste tippen'); await tap(355, 38); ok(await held(), 'auf die Einstellungen tippen');
    for (let i = 0; i < 12; i++) await p.keyboard.press('Tab'); ok(await p.evaluate(() => !$('top').contains(document.activeElement)), 'mit der Tastatur nicht in die Suche');
    await load(); ok(await held(), 'neu laden');
  };
  await Promise.all([run('neu', {}, attack), run('bekannt', known, attack), run('Direktlink', { ...known, 'skinavi.area': 'arlberg' }, async a => { a.ok(await a.held(), 'Sperre steht'); a.ok(await a.p.evaluate(() => AREA_ID === 'flachau'), 'richtiges Gebiet'); }, '?gebiet=flachau'),
    run('Notruf', known, async ({ p, held, ok }) => {
      await p.tap('#btnSos'); await p.waitForTimeout(500);
      ok(await p.evaluate(() => { const r = $('sosBody').getBoundingClientRect(); return SOS.open && $('sos').contains(document.elementFromPoint(195, 300)); }), 'öffnet über der Sperre');
      await p.evaluate(() => SOS.hide()); ok(await held(), 'nach dem Schließen wieder gesperrt');
      await p.evaluate(() => { onGps({ coords: { longitude: 10.2695, latitude: 47.1291, accuracy: 10 }, timestamp: Date.now() }); SOS.show(); }); await p.waitForTimeout(600);
      if (await p.$('#sosRoute')) { await p.evaluate(() => $('sosRoute').click()); await p.waitForTimeout(2000); ok(await p.evaluate(() => !gate.on && state.alts && state.alts.length > 0 && !$('sheet').classList.contains('hidden')), 'Weg zur Station geht ohne Häkchen'); await p.evaluate(() => toBrowse()); await p.waitForTimeout(1200); ok(await held(), 'danach wieder gesperrt'); } else ok(false, 'Knopf Weg zur Station fehlt');
      await p.evaluate(() => { SOS.show(); $('sosDoc').click(); }); await p.waitForTimeout(1500); ok(await p.evaluate(() => !$('sheet').classList.contains('hidden') && !$('tmChk')), 'Arztliste geht'); await p.evaluate(() => hideSheet()); await p.waitForTimeout(1200); ok(await held(), 'nach der Arztliste wieder gesperrt');
      await p.check('#tmChk'); await p.tap('#tmGo'); await p.waitForTimeout(500); await p.tap('#btnSettings'); await p.waitForTimeout(400); ok(await p.evaluate(() => termsOk() && !gate.on && !!$('setAbout')), 'nach dem Häkchen ist alles frei');
    })]);
  await b.close(); console.log(bad ? bad + ' FAIL' : 'alle ok'); process.exit(bad ? 1 : 0);
})();
