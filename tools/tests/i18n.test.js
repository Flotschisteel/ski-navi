// Sprachtest: App auf Englisch/Niederländisch stellen, alle Hauptansichten öffnen, deutsche Reste melden.
const { chromium } = require('playwright');
const LANG = process.argv[2] || 'en';
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'de-DE' });
  await ctx.addInitScript(l => localStorage.setItem('skinavi.lang', l), LANG);
  const p = await ctx.newPage(); await p.addInitScript(() => localStorage.setItem('skinavi.terms', '2'));
  await p.route(/^https?:\/\/(?!localhost)/, r => r.fulfill({ status: 404, body: '' }));
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('http://localhost:8765/index.html');
  await p.waitForTimeout(6000); await p.evaluate(() => { if (!G) map.fire('load'); });
  await p.waitForFunction(() => typeof G !== 'undefined' && G, null, { timeout: 60000 });
  const res = await p.evaluate(async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    set3d(false); await wait(800);
    const DE = /[äöüß]|\b(und|zur|zum|nach|mit|oder|Ziel|Start|Fußweg|Zu Fuß|Lift|Talstation|Bergstation|Piste|Minuten|heute|Stimme|Einstellungen|Lawinen|Hütte|Ansage|Vorschau|Route|Gehen|wählen|Schließen|Quelle)\b/;
    const vis = el => el && el.offsetParent !== null;
    const grab = (name) => {
      const out = new Set();
      const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      let n; while ((n = tw.nextNode())) { const t = n.nodeValue.trim(); if (!t || !vis(n.parentElement) || n.parentElement.closest('.notranslate,script,style,.maplibregl-ctrl-attrib')) continue; if (DE.test(t)) out.add(t.slice(0, 90)); }
      return [name, [...out]];
    };
    const R = [];
    R.push(grab('home'));
    $('btnSettings').click(); await wait(300); R.push(grab('settings'));
    me = [10.2695, 47.1291]; state.mode = 'dir'; state.from = null; state.to = { name: 'Ulmer Hütte', coord: [10.209241, 47.147059] }; computeRoute(); await state.footP; await wait(300);
    R.push(grab('route'));
    const said = []; const os = speechSynthesis.speak.bind(speechSynthesis); speechSynthesis.speak = u => { said.push(u.text); };
    Nav.start(state.alts[state.sel].route, true); await wait(2500); R.push(grab('nav'));
    Nav.test(); await wait(200);
    Nav.stop(); await wait(300);
    if (typeof showEvents === 'function') { try { await showEvents(); await wait(500); R.push(grab('events')); } catch (e) { R.push(['events-err', [e.message]]); } }
    if ($('btnAv')) { $('btnAv').click(); await wait(800); R.push(grab('avalanche')); }
    if (typeof showPlace === 'function') { showPlace(placeFromFeature({ properties: { i: G.segs.findIndex(s => s.kind === 'lift' && s.name) }, layer: { id: 'lifts' } }, { lng: 10.2, lat: 47.1 })); await wait(300); R.push(grab('place')); }
    R.push(['speech', said.filter(t => /[äöüß]|\b(und|nach|links|rechts|abbiegen|Piste|nehmen|Fahrzeit|Danach)\b/.test(t))]);
    return R;
  });
  for (const [k, v] of res) console.log(k.padEnd(10), v.length ? v.join(' | ') : 'ok');
  if (errs.length) console.log('ERR', errs);
  await b.close();
})();
