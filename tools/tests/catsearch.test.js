// Kategorie-Suche: „Restaurant in der Nähe“, „WC“, „ski rental“ … → Liste nach Entfernung + Karte gefiltert, ohne Online-Anfrage beim Tippen
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: 390, height: 844 } }); await p.addInitScript(() => localStorage.setItem('skinavi.terms', '1'));
  const ext = []; await p.route(/^https?:\/\/(?!localhost)/, r => { if (/nominatim/.test(r.request().url())) ext.push(r.request().url()); r.fulfill({ status: 404, body: '' }); });
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('http://localhost:8765/index.html');
  await p.waitForTimeout(6000); await p.evaluate(() => { if (!G) map.fire('load'); });
  await p.waitForFunction(() => typeof G !== 'undefined' && G && SkiPOI.all().length, null, { timeout: 60000 });
  await p.evaluate(() => { document.querySelectorAll('#sheet').forEach(s => s.classList.add('hidden')); me = [10.2695, 47.1291]; });
  const unit = await p.evaluate(() => ['Restaurant in der Nähe', 'restaurants near me', 'Hütte', 'WC', 'toilet nearby', 'Skiverleih', 'ski rental', 'Hotel', 'Hotel Post', 'Galzig', 'restaurante cerca', 'alquiler de esquís', 'parkeerplaats in de buurt', 'Bushaltestelle', 'Après-Ski', 'Café']
    .map(v => v + ' → ' + ((catFromQuery(v) || [])[0] || '–')));
  console.log(unit.join('\n'));
  let fail = 0;
  for (const [v, enter] of [['Restaurant in der Nähe', true], ['WC', false], ['ski rental', true]]) {
    await p.evaluate(() => { goBack(); toBrowse && toBrowse(); });
    await p.fill('#q', ''); await p.click('#q'); await p.type('#q', v, { delay: 30 }); await p.waitForTimeout(400);
    const row = await p.$eval('#suggest', u => (u.querySelector('li[data-cat]') || {}).textContent || '');
    if (enter) await p.press('#q', 'Enter'); else await p.click('#suggest li[data-cat]');
    await p.waitForTimeout(1200);
    const res = await p.evaluate(() => ({ h: (document.querySelector('#sheet h2') || {}).textContent, n: document.querySelectorAll('.clist li').length, first: [...document.querySelectorAll('.clist li')].slice(0, 3).map(li => li.querySelector('.t').textContent + ' ' + li.querySelector('.cd').textContent), filt: JSON.stringify(map.getFilter('poi')).slice(0, 90) }));
    console.log(`\n„${v}“ Zeile: ${row}\n  → ${res.h} · ${res.n} Treffer · ${res.first.join(' | ')}\n  Filter ${res.filt}`);
    if (!row || !res.n) fail++;
  }
  console.log('\nNominatim beim Tippen/Kategorie:', ext.length, '| Fehler:', fail, errs.length ? errs : '');
  await b.close();
})();
