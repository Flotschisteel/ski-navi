// Live-Liftstatus in der App: Umfahren, Hinweis, Karte, alte/fehlende Daten. Server: python3 -m http.server 8765 in app/
const { chromium } = require('playwright');
const OUT = process.env.SHOTS, SkiGraph = require('../../app/graph.js');
// Fall vom 26.12.2026: Arlbergpass dicht, 10 Lifte zu
const SHUT = ['Arlenmähderbahn', 'Madlochbahn', 'Muggengratbahn', 'Übungslift-Nasserein-Kinderpark', 'Schafalplift', 'Schindlergratbahn', 'St. Christophbahn', 'Vallugabahn I', 'Vallugabahn II', 'Vallugalift'];
const LIFTS = { lifts: SkiGraph.extractSegments(require('../../app/data/arlberg.json')).filter(s => s.kind === 'lift' && s.name).map(s => ({ n: s.name, s: SHUT.includes(s.name) ? 'closed' : 'open', h: '08:45-16:15' })) };
let fail = 0; const ok = (c, t) => { console.log((c ? 'OK   ' : 'FAIL ') + t); if (!c) fail++; };
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const run = async (name, hour, mode, fn) => {
    const cx = await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'de-AT', timezoneId: 'Europe/Vienna', deviceScaleFactor: OUT ? 2 : 1 });
    const p = await cx.newPage(), errs = []; p.on('pageerror', e => errs.push(e.message));
    const now = new Date(`2026-12-26T${hour}:00+01:00`).getTime();
    await p.clock.install({ time: now });
    await p.route(/^https?:\/\/(?!localhost)/, r => r.fulfill({ status: 404, body: '' }));
    await p.route(/\/api\//, r => !/api\/lifts/.test(r.request().url()) || mode === 'down' ? r.fulfill({ status: 503, body: '{}' })
      : r.fulfill({ json: { at: now - (mode === 'old' ? 40 : 1) * 60e3, lifts: mode === 'allopen' || mode === 'one' ? LIFTS.lifts.map(l => ({ ...l, s: mode === 'one' && l.n === 'Vallugalift' ? 'closed' : 'open' })) : LIFTS.lifts } }));
    await p.addInitScript(() => { localStorage.setItem('skinavi.lang', 'de'); localStorage.setItem('skinavi.terms', '1'); localStorage.setItem('skinavi.beta', '1'); localStorage.setItem('skinavi.share', '0'); });
    await p.goto('http://localhost:8765/index.html'); await p.waitForTimeout(3000);
    await p.evaluate(() => { if (!G) map.fire('load'); }); await p.waitForFunction(() => typeof G !== 'undefined' && G, null, { timeout: 40000 }); await p.waitForTimeout(2500);
    console.log('--', name); await fn(p); ok(!errs.length, 'keine JS-Fehler ' + errs.slice(0, 2)); await cx.close();
  };
  const go = (p, a, z) => p.evaluate(([a, z]) => { const at = n => { const h = SkiSearch.searchLocal(INDEX, n, 1)[0]; return { name: h.name, coord: h.coord }; };
    state.from = at(a); state.to = at(z); computeRoute();
    return { alts: state.alts.map(x => ({ id: x.id, closed: !!x.closed, lifts: x.route.steps.filter(s => s.kind === 'lift').map(s => s.name) })), hint: [...document.querySelectorAll('.lifthint')].map(x => x.textContent).join(' ') }; }, [a, z]);
  const shut = LIFTS.lifts.filter(l => l.s === 'closed').map(l => l.n);
  let base;
  await run('10:30, alle offen', '10:30', 'allopen', async p => { base = await go(p, 'Galzigbahn', 'Ulmer Hütte'); console.log(JSON.stringify(base)); ok(/Alle Lifte dieser Route sind offen/.test(base.hint), 'Hinweis „alle offen“'); });
  await run('10:30, echter Stand', '10:30', '', async p => {
    ok((await p.evaluate(() => G.closed && G.closed.size)) === shut.length, `${shut.length} Lifte gesperrt`);
    const r = await go(p, 'Galzigbahn', 'Ulmer Hütte'); console.log(JSON.stringify(r));
    ok(/Gerade geschlossen: .*Valluga/.test(r.hint) && r.alts[0].closed, 'Pass dicht: Hinweis nennt geschlossene Lifte'); 
    ok(await p.evaluate(() => LiftLabels.shut.size + document.querySelectorAll('.shutx').length === 2 && document.querySelectorAll('.si.shut').length === 2), 'rotes X an beiden geschlossenen Liften der Route und in der Liste');
    if (OUT) { await p.screenshot({ path: OUT + '/live-route.png' }); await p.evaluate(() => { $('sheet').style.display = 'none'; const c = midOf(G.segs.find(s => s.name === 'Vallugabahn I').coords); map.jumpTo({ center: c, zoom: 12.8 }); }); await p.waitForFunction(() => Object.keys(CABLE).length > 60, null, { timeout: 20000 }).catch(() => {}); await p.waitForTimeout(1500);
      console.log('Seile', await p.evaluate(() => Object.keys(CABLE).length), 'Namen', await p.evaluate(() => LiftLabels.shown.size)); await p.screenshot({ path: OUT + '/live-x.png' });
      await p.evaluate(() => map.jumpTo({ center: [10.24, 47.135], zoom: 13.6, bearing: 40, pitch: 60 })); await p.waitForTimeout(1500); await p.screenshot({ path: OUT + '/live-x2.png' });
      console.log('Rechenzeit Namen je Bild (ms):', await p.evaluate(() => { const gl = LiftLabels.gl, n = 200, t = performance.now(); const o = gl.drawArrays; gl.drawArrays = () => {}; for (let i = 0; i < n; i++) LiftLabels.render(gl); gl.drawArrays = o; map.triggerRepaint(); return ((performance.now() - t) / n).toFixed(2); }));
      await p.evaluate(() => { set3d(false); map.jumpTo({ pitch: 0, bearing: 0, zoom: 12.8 }); }); await p.waitForTimeout(1500); await p.screenshot({ path: OUT + '/live-2d.png' }); await p.evaluate(() => set3d(true)); await p.evaluate(() => { $('sheet').style.display = ''; }); }
    ok(await p.evaluate(() => /10 zu/.test($('liftChip').textContent)), 'Knopf „Lifte · 10 zu“');
    const bd = await p.evaluate(() => { showBoard(); const n = document.querySelectorAll('.lbr').length, first = document.querySelector('.lbr').className; $('lbQ').value = 'schindler'; $('lbQ').oninput(); const f = document.querySelectorAll('.lbr').length, x = LiftLabels.shut.size + document.querySelectorAll('.shutx').length; $('lbQ').value = ''; $('lbQ').oninput(); return { n, first, f, x }; });
    ok(bd.n > 80 && /closed/.test(bd.first) && bd.f === 1 && bd.x === 0, 'Anzeigetafel: Liste, Suche, Route weg ' + JSON.stringify(bd)); if (OUT) { await p.waitForTimeout(500); await p.screenshot({ path: OUT + '/live-tafel.png' }); }
    await p.evaluate(() => document.querySelector('.lbr').click()); ok(await p.evaluate(() => /Geschlossen/.test(document.querySelector('.llive').textContent)), 'Lift in der Tafel antippen zeigt Status');
    const v = await go(p, 'Galzigbahn', 'Vallugabahn II'); ok(v.alts[0].lifts.includes('Vallugabahn I'), 'kein stundenlanger Fußweg als Ersatz');
    const u = await go(p, 'Galzigbahn', 'Kapallbahn'); ok(u.alts.length && !u.alts.some(x => x.closed), 'offene Route bleibt offen');
    if (OUT) { await p.evaluate(() => { goBack(); hideSheet(); map.jumpTo({ center: [10.222, 47.145], zoom: 13 }); }); await p.waitForTimeout(2500); await p.screenshot({ path: OUT + '/live-karte.png' }); }
    await p.evaluate(() => { const i = G.segs.findIndex(s => s.name === 'Schindlergratbahn'), s = G.segs[i]; showPlace({ name: s.name, sub: 'Gondel · Talstation', icon: '🚡', coord: s.coords[0], seg: s }); });
    await p.waitForTimeout(2500); ok(await p.evaluate(() => /Geschlossen/.test(document.querySelector('.llive').textContent)), 'Liftblatt „Geschlossen“'); if (OUT) await p.screenshot({ path: OUT + '/live-lift.png' });
  });
  await run('10:30, nur Vallugalift zu', '10:30', 'one', async p => { const r = await go(p, 'Galzigbahn', 'Ulmer Hütte'); console.log(JSON.stringify(r)); ok(r.alts.length && !r.alts.some(x => x.closed || x.lifts.includes('Vallugalift')) && /sind offen/.test(r.hint), 'geschlossener Lift wird umfahren'); });
  await run('Daten 40 min alt', '10:30', 'old', async p => { const r = await go(p, 'Galzigbahn', 'Ulmer Hütte'); ok(JSON.stringify(r.alts) === JSON.stringify(base.alts) && /Sind alle Lifte offen/.test(r.hint), 'wie bisher, kein Status behauptet'); });
  await run('Server weg', '10:30', 'down', async p => { const r = await go(p, 'Galzigbahn', 'Ulmer Hütte'); ok(JSON.stringify(r.alts) === JSON.stringify(base.alts), 'Route wie bisher'); });
  await run('20:00', '20:00', '', async p => { ok(await p.evaluate(() => !G.closed), 'abends keine Sperre'); });
  await b.close(); process.exit(fail ? 1 : 0);
})();
