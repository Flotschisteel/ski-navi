// Routen-Alternativen: mehrere echte Optionen je Strecke
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: 390, height: 844 } }); await p.addInitScript(() => localStorage.setItem('skinavi.terms', '2')); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.route(/^https?:\/\/(?!localhost)/, r => r.fulfill({ status: 404, body: '' }));
  await p.goto('http://localhost:8765/index.html');
  await p.waitForTimeout(6000); await p.evaluate(() => { if (!G) map.fire('load'); });
  await p.waitForFunction(() => typeof G !== 'undefined' && G, null, { timeout: 60000 });
  const r = await p.evaluate(async () => {
    set3d(false); const out = [];
    const T = [['St. Anton → Ulmer Hütte', [10.2695, 47.1291], [10.209241, 47.147059]], ['Lech → Zürs', [10.142, 47.208], [10.168, 47.170]], ['Galzig → Rendl', [10.234, 47.141], [10.243, 47.112]], ['Zürs → Warth', [10.168, 47.170], [10.183, 47.257]], ['Rüfikopf → St. Christoph', [10.150, 47.195], [10.193, 47.130]]];
    for (const [n, a, bb] of T) {
      me = a; state.from = null; state.to = { name: 'Ziel', coord: bb }; computeRoute();
      out.push(n + ':\n  ' + state.alts.map((x, i) => `${i === state.sel ? '▶' : ' '} ${Math.round(x.route.time / 60)} min ${x.fastest ? '⚡' : ''}[${x.labels.join('/')}] max${x.hardest} ${x.lifts} Lifte: ${x.route.steps.filter(s => s.kind === 'lift').map(s => s.label.replace(/^\\S+ /, '')).join(', ')}`).join('\n  ') + `\n  Karte grau: ${map.getSource('alts')._data.features.length}, Knöpfe: ${document.querySelectorAll('.opt').length}`);
    }
    return out;
  });
  console.log(r.join('\n')); if (errs.length) console.log('ERR', errs);
  await b.close();
})();
