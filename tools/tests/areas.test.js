// Gebiete: Flachau · Zauchensee lädt, Routen stimmen, Wechsel hin und zurück, Standort im anderen Gebiet
// Lokal: python3 -m http.server 8765 in app/
const { chromium } = require('playwright');
const OUT = process.env.SHOTS;
let fail = 0; const ok = (c, t) => { console.log((c ? 'OK   ' : 'FAIL ') + t); if (!c) fail++; };
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const errs = [], reqs = [];
  const open = async (qs, set, geo) => {
    const cx = await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'de-AT', timezoneId: 'Europe/Vienna', ...(geo ? { geolocation: geo, permissions: ['geolocation'] } : {}) });
    const p = await cx.newPage();
    p.on('pageerror', e => errs.push(e.message)); p.on('request', r => { if (/\/data\//.test(r.url())) reqs.push(r.url().split('/data/')[1]); });
    await p.route(/^https?:\/\/(?!localhost)/, r => r.fulfill({ status: 404, body: '' }));
    await p.addInitScript(s => { if (!localStorage.getItem('t')) { localStorage.setItem('t', '1'); Object.entries(s).forEach(([k, v]) => localStorage.setItem(k, v)); } }, set || {});
    if (geo !== undefined) await p.addInitScript(() => { navigator.permissions.query = () => Promise.resolve({ state: 'denied' }); }); // Erststart: die App fragt erst beim Tippen
    await p.goto('http://localhost:8765/index.html' + qs); await ready(p); return p;
  };
  const ready = async p => { await p.waitForTimeout(3000); await p.evaluate(() => { if (!G) map.fire('load'); }); await p.waitForFunction(() => typeof G !== 'undefined' && G && SkiPOI.all().length, null, { timeout: 40000 }); };
  const DONE = { 'skinavi.terms': '1', 'skinavi.lang': 'de', 'skinavi.beta': '1', 'skinavi.share': '0' };
  await Promise.all([(async () => { // 1) neues Gebiet
    const p = await open('?gebiet=flachau', DONE);
    const r = await p.evaluate(async () => {
      await SkiTerrain.load();
      const at = n => { const h = SkiSearch.searchLocal(INDEX, n, 1)[0]; return h && { name: h.name, coord: h.coord, kind: h.kind }; };
      const go = (a, z) => { state.from = at(a); state.to = at(z); computeRoute(); const r = (state.alts.find(x => !x.bus && x.fastest) || state.alts.filter(x => !x.bus).sort((p, q) => p.route.time - q.route.time)[0]).route; return { min: Math.round(r.time / 60), lifts: r.edges.filter(e => e.kind === 'lift').length, steps: r.steps.map(s => s.label + ' ' + Math.round(s.len)).join(' | '), walk: Math.round(r.edges.filter(e => e.kind === 'walk').reduce((s, e) => s + e.len, 0)), hint: /Skibus-Fahrpläne/.test($('sheetBody').textContent) }; };
      const routes = {}; for (const [a, z] of [['Flachau', 'Wagrain'], ['Flachau', 'Alpendorf'], ['Flachauwinkl', 'Zauchensee'], ['Zauchensee', 'Flachauwinkl'], ['Flachau', 'Zauchensee'], ['Kleinarl', 'Flachau'], ['Hochbifangbahn I', 'Königslehenbahn I'], ['Altenmarkt', 'Flachau'], ['Eben', 'Popolo 2 Bergstation']]) routes[a + ' → ' + z] = go(a, z);
      const find = ['Flachauwinkel', 'zauchense', 'Rosskopf', 'Achterjet', 'Lisa Alm', 'Skischule', 'Altenmarkt'].map(q => q + ' → ' + SkiSearch.searchLocal(INDEX, q, 3).map(x => x.name + ' [' + x.kind + ']').join(' | '));
      const reg = [[13.392, 47.344], [13.457, 47.292], [13.2, 47.32], [13.41, 47.40]].map(c => SkiTerrain.regionOf(c));
      showSkibus(); const sk = document.querySelectorAll('.skib').length;
      await showEvents('Alle'); const ev = [...document.querySelectorAll('.evn')].map(x => x.textContent), h2 = $('sheetBody').querySelector('h2').textContent;
      return { routes, find, reg, sk, ev, h2, chip: $('areaChip').textContent, title: document.title, el: SkiTerrain.at([13.457, 47.292]).ele, bad: G.segs.filter(s => /Winkl Link/.test(s.name)).length, tops: topStations().length, huts: SkiPOI.all().filter(o => o.cat === 'hut').map(o => o.n), status: liftStatusUrl([13.45, 47.29]) };
    });
    console.log(JSON.stringify(r, null, 1));
    ok(r.reg.join() === 'AT-05-08,AT-05-08,AT-05-12,AT-05-12', 'Lawinenregionen'); ok(Math.abs(r.el - 1350) <= 40, 'Höhe Zauchensee ' + r.el); ok(!r.bad, 'geplante Lifte nicht im Netz');
    const quick = await p.evaluate(() => { const at = n => SkiSearch.searchLocal(INDEX, n, 1)[0]; state.from = at('Flachau'); state.to = at('Zauchensee'); computeRoute(); const ski = state.alts.filter(x => !x.bus && x.hardest < 4), m = Math.min(...ski.map(x => x.route.time)); const f = state.alts.find(x => x.fastest); return ski.length > 1 && !!f && (f.bus ? f.route.time < m : f.route.time === m); }); // je nach Uhrzeit ist der Bus schneller
    ok(quick, '„Schnellste“ zählt den Fußweg zum Lift mit');
    const R = r.routes; ok(['Flachau → Wagrain', 'Flachauwinkl → Zauchensee', 'Zauchensee → Flachauwinkl', 'Flachau → Zauchensee', 'Flachau → Alpendorf', 'Kleinarl → Flachau', 'Hochbifangbahn I → Königslehenbahn I'].every(k => R[k].lifts > 0 && R[k].walk < 2600), 'Skirouten mit Lift, kurze Fußwege');
    ok(r.sk === 1 && r.ev.length > 0, 'Skibus-Links, Events');
    ok(/zauchensee/.test(r.status), 'Lift-Status-Link');
    // zurück zum Arlberg
    await p.evaluate(() => showAreas()); await Promise.all([p.waitForNavigation(), p.click('[data-area=arlberg]')]); await ready(p);
    const a = await p.evaluate(() => ({ id: AREA_ID, url: location.href, lift: G.segs.some(s => s.name === 'Galzigbahn'), plan: G.segs.some(s => /Projekt/.test(s.name)) }));
    ok(a.id === 'arlberg' && a.lift && !/gebiet/.test(a.url) && !a.plan, 'Wechsel zurück zum Arlberg');
    // Selbst umgeschaltet → bleibt, obwohl der Standort in Flachau liegt; nach 12 h entscheidet wieder der Standort (mitten in einer Route: fragen)
    const FL = "onGps({ coords: { longitude: 13.392, latitude: 47.344, accuracy: 10 }, timestamp: Date.now() })";
    const o = await p.evaluate(f => { hideSheet(); state.mode = 'browse'; eval(f); return $('sheet').classList.contains('hidden') && AREA_ID; }, FL);
    ok(o === 'arlberg', 'Selbst umgeschaltet: bleibt im gewählten Gebiet');
    const q = await p.evaluate(f => { localStorage.setItem('skinavi.areaPin', String(Date.now() - 13 * 3600e3)); me = null; state.mode = 'dir'; eval(f); return $('sheetBody').textContent; }, FL);
    ok(/Du bist im Gebiet Flachau/.test(q), 'Mitten in einer Route: erst fragen');
    const sos = await p.evaluate(async f => { hideSheet(); state.mode = 'browse'; state.to = state.place = null; me = null; SOS.show(); eval(f); await new Promise(r => setTimeout(r, 800)); return SOS.open && AREA_ID === 'arlberg' && /Snow Space/.test($('sosBody').textContent); }, FL);
    ok(sos, 'Notruf offen: Gebiet wechselt nicht, Rettung passt zum Standort'); await p.evaluate(() => SOS.hide());
    await Promise.all([p.waitForNavigation(), p.evaluate(f => { hideSheet(); state.mode = 'browse'; state.to = state.place = null; eval(f); }, FL)]); await ready(p);
    ok(await p.evaluate(() => AREA_ID === 'flachau'), 'Nächster Tag: Standort öffnet das Gebiet von selbst');
  })(), ...[['Flachau', { longitude: 13.392, latitude: 47.344 }], ['Arlberg', { longitude: 10.268, latitude: 47.129 }], ['zu Hause', { longitude: 16.37, latitude: 48.2 }], ['gesperrt', null]].map(([n, geo]) => (async () => { // 2) erster Start: zuerst Standort
    const p = await open('', {}, geo);
    await p.waitForSelector('.welcome', { timeout: 20000 });
    ok(!(await p.$('.welcome [data-area]')) && /Zuerst dein Standort/.test(await p.textContent('.welcome')), `Erster Start (${n}): Standort zuerst, keine Gebietsauswahl`);
    if (OUT && n === 'Flachau') await p.screenshot({ path: OUT + '/willkommen.png' });
    if (n === 'Flachau') {
      await p.click('#wNo'); ok(await p.evaluate(() => !$('sheet').classList.contains('hidden') && needWelcome()), 'ohne Häkchen geht es nicht weiter'); await p.check('#tmChk'); await Promise.all([p.waitForNavigation(), p.click('#wNo')]); await ready(p); await p.waitForFunction(() => me && $('toast').textContent, null, { timeout: 15000 }).catch(() => {});
      const r = await p.evaluate(() => ({ a: AREA_ID, sheet: $('sheet').classList.contains('hidden'), toast: $('toast').textContent, chip: $('areaChip').textContent, me, c: map.getCenter().toArray() }));
      ok(r.a === 'flachau' && r.sheet && /Standort erkannt: Flachau/.test(r.toast) && /Flachau/.test(r.chip) && !!r.me, 'öffnet Flachau von selbst, Umschalter oben ' + JSON.stringify(r)); if (OUT) await p.screenshot({ path: OUT + '/nach-standort.png' });
    } else {
      await p.check('#tmChk'); await p.click('#wNo'); await p.waitForTimeout(2500);
      const r = await p.evaluate(() => ({ a: AREA_ID, hid: $('sheet').classList.contains('hidden'), t: $('sheetBody').textContent, pins: document.querySelectorAll('#sheetBody [data-area]').length }));
      if (n === 'Arlberg') ok(r.a === 'arlberg' && r.hid, 'bleibt am Arlberg'); else { ok(r.pins === 2 && /Wo fährst du/.test(r.t), n + ': Gebiet selbst wählen'); if (OUT) await p.screenshot({ path: `${OUT}/${n.replace(' ', '-')}.png` });
        await Promise.all([p.waitForNavigation(), p.click('[data-area=flachau]')]); await ready(p); ok(await p.evaluate(() => AREA_ID === 'flachau' && !needWelcome()), n + ': gewähltes Gebiet lädt'); }
    }
  })()), (async () => { // 3) ohne Wahl, Standort Flachau → wechselt von selbst; Bestandsnutzer sonst Arlberg
    const p = await open('', DONE); ok(await p.evaluate(() => AREA_ID === 'arlberg'), 'Bestandsnutzer bleiben am Arlberg');
    await Promise.all([p.waitForNavigation(), p.evaluate(() => { onGps({ coords: { longitude: 13.457, latitude: 47.292, accuracy: 10 }, timestamp: Date.now() }); })]).catch(() => {});
    await ready(p); ok(await p.evaluate(() => AREA_ID === 'flachau'), 'Standort Zauchensee lädt das Gebiet von selbst');
  })()]);
  ok(!errs.length, 'keine Fehler ' + errs.slice(0, 5).join(' | ')); console.log([...new Set(reqs)].join(' '));
  await b.close(); console.log(fail ? fail + ' Fehler' : 'alle ok'); process.exit(fail ? 1 : 0);
})();
