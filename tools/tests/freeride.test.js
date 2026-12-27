// „Ich will Skirouten fahren“: Suche „Skiroute“ listet Skirouten, Routen bevorzugen danach Skirouten (Variante „Skirouten“ vorgewählt)
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 }); await p.addInitScript(() => localStorage.setItem('skinavi.terms', '2'));
  await p.route(/^https?:\/\/(?!localhost)/, r => r.fulfill({ status: 404, body: '' }));
  await p.addInitScript(() => { localStorage.setItem('skinavi.lang', 'de'); localStorage.setItem('skinavi.beta1', '1'); localStorage.setItem('skinavi.share', '0'); });
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('http://localhost:8765/index.html');
  await p.waitForTimeout(6000); await p.evaluate(() => { if (!G) map.fire('load'); });
  await p.waitForFunction(() => typeof G !== 'undefined' && G && INDEX.length > 1000, null, { timeout: 60000 });
  const run = () => p.evaluate(async () => {
    const out = [];
    for (const [n, a, z] of [['Valluga → St. Anton', [10.2132, 47.1575], [10.2645, 47.1290]], ['Galzig → St. Christoph', [10.2385, 47.1405], [10.2134, 47.1279]], ['Zürs Trittkopf → Zürs', [10.1795, 47.1655], [10.1640, 47.1705]], ['Schafberg → St. Anton', [10.2440, 47.1440], [10.2645, 47.1290]]]) {
      state.from = { name: 'A', coord: a }; state.to = { name: 'B', coord: z }; computeRoute(); await new Promise(r => setTimeout(r, 300));
      const s = state.alts[state.sel];
      out.push(`${n}: gewählt ${s.labels.join('/')} ${Math.round(s.route.time / 60)} min, Skirouten-Anteil ${Math.round(s.route.edges.filter(e => e.diff === 4).reduce((x, e) => x + e.len, 0))} m | alle: ${state.alts.map(x => x.labels[0] + (x.freeride ? '*' : '') + ' ' + Math.round(x.route.time / 60)).join(', ')}`);
    }
    return out.join('\n');
  });
  console.log('AUS:\n' + await run());
  await p.evaluate(() => { goBack(); toBrowse && toBrowse(); me = [10.2645, 47.1290]; });
  await p.fill('#q', ''); await p.click('#q'); await p.type('#q', 'ich will routen fahren', { delay: 15 }); await p.waitForTimeout(300);
  const row = await p.$eval('#suggest', u => (u.querySelector('li[data-cat]') || {}).textContent || '–');
  await p.press('#q', 'Enter'); await p.waitForTimeout(1200);
  const list = await p.evaluate(() => ({ h: document.querySelector('#sheet h2').textContent, n: document.querySelectorAll('.clist li').length, first: [...document.querySelectorAll('.clist li .t')].slice(0, 3).map(x => x.textContent), fr: localStorage.getItem('skinavi.freeride') }));
  console.log(`\nSuche-Zeile: ${row}\nListe: ${JSON.stringify(list)}`);
  await p.screenshot({ path: '/tmp/fr-list.png' });
  console.log('\nAN:\n' + await run());
  await p.screenshot({ path: '/tmp/fr-route.png' });
  console.log(errs.length ? errs : 'keine JS-Fehler');
  await b.close();
})();
