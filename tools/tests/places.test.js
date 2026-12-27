// Ortssuche: „Stuben“, „Lech“, „St. Anton“, „Zürs“, „Warth“ → Ort steht ganz oben
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: 390, height: 844 } }); await p.addInitScript(() => localStorage.setItem('skinavi.terms', '1'));
  await p.route(/^https?:\/\/(?!localhost)/, r => r.fulfill({ status: 404, body: '' }));
  await p.goto('http://localhost:8765/index.html');
  await p.waitForTimeout(6000); await p.evaluate(() => { if (!G) map.fire('load'); });
  await p.waitForFunction(() => typeof G !== 'undefined' && G && SkiPOI.all().length, null, { timeout: 60000 });
  const r = await p.evaluate(() => ['Stuben', 'stu', 'Lech', 'St. Anton', 'sankt anton', 'Zürs', 'zuers', 'Warth', 'Galzig', 'Hotel Post'].map(v => {
    const l = SkiSearch.searchLocal(INDEX, v, 4); return `${v} → ${l.map(x => x.name + ' [' + x.kind + ']').join(' | ')}`; }));
  console.log(r.join('\n'));
  await b.close();
})();
