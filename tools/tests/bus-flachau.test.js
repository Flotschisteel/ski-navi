// Bus im Gebiet Flachau · Zauchensee: Tal → Tal immer mit Bus, Tickets, Abfahrten wie im amtlichen Skibus-Aushang, nachts/Sommer sinnvoll
const { chromium } = require('playwright');
let fail = 0; const ok = (c, t) => { console.log((c ? 'OK   ' : 'FAIL ') + t); if (!c) fail++; };
const PAIRS = [['Altenmarkt', 'Zauchensee'], ['Zauchensee', 'Altenmarkt'], ['Radstadt', 'Flachau'], ['Flachau', 'Flachauwinkl'], ['Flachauwinkl', 'Altenmarkt'], ['Wagrain', 'Kleinarl'], ['Altenmarkt', 'Wagrain'], ['Eben', 'Flachau'], ['Zauchensee', 'Radstadt'], ['Wagrain', 'Alpendorf']];
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const run = async (when, lang) => {
    const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, timezoneId: 'Europe/Vienna', serviceWorkers: 'block' })).newPage();
    const errs = []; p.on('pageerror', e => errs.push(e.message));
    await p.clock.setFixedTime(new Date(when));
    await p.addInitScript(l => { localStorage.setItem('skinavi.lang', l); localStorage.setItem('skinavi.terms', '2'); localStorage.setItem('skinavi.beta1', '1'); localStorage.setItem('skinavi.share', '0'); }, lang || 'de');
    await p.route(/^https?:\/\/(?!localhost)/, r => r.fulfill({ status: 404, body: '' }));
    await p.goto('http://localhost:8765/index.html?gebiet=flachau');
    await p.waitForTimeout(3000); await p.evaluate(() => { if (!G) map.fire('load'); });
    await p.waitForFunction(() => typeof G !== 'undefined' && G && BUS.ready(), null, { timeout: 60000 });
    const r = await p.evaluate(async PAIRS => {
      await SkiTerrain.load();
      const at = n => SkiSearch.searchLocal(INDEX, n, 1)[0], hm = t => new Date(t).toTimeString().slice(0, 5), out = {};
      for (const [f, t] of PAIRS) {
        state.from = at(f); state.to = at(t); const t0 = performance.now(); computeRoute(); const ms = Math.round(performance.now() - t0);
        const i = state.alts.findIndex(x => x.bus); if (i < 0) { out[f + ' → ' + t] = null; continue; }
        state.sel = i; renderRoute(false); await new Promise(r => setTimeout(r, 60)); const x = state.alts[i];
        out[f + ' → ' + t] = { ms, min: Math.round(x.route.time / 60), alts: state.alts.map(a => a.id + ' ' + Math.round(a.route.time / 60)).join(', '),
          legs: x.bus.legs.map(l => l.type === 'bus' ? `${l.line} ${hm(l.dep)} ${BUS.name(l.fromStop)} → ${hm(l.arr)} ${BUS.name(l.toStop)}` : `Fuß ${Math.round(l.len || 0)}`), ticket: (document.querySelector('.busticket') || {}).innerText };
      }
      const s = BUS.stopsGeo().features.findIndex(f => f.properties.name === 'Radstadt Bahnhof');
      return { out, dep: BUS.departures(s, new Date(new Date().setHours(8, 30, 0)), 300).filter(d => d.line === '522' && /Flachauwinkl/.test(d.head)).map(d => hm(d.at)).slice(0, 11) };
    }, PAIRS);
    r.errs = errs; await p.context().close(); return r;
  };
  const [day, night, en] = await Promise.all([run('2026-12-28T10:00:00+01:00'), run('2026-12-28T22:45:00+01:00'), run('2026-12-28T10:00:00+01:00', 'en')]);
  for (const [n, r] of [['10:00', day], ['22:45', night]]) for (const [k, v] of Object.entries(r.out)) {
    const feet = v ? v.legs.filter(l => /^Fuß/.test(l)).reduce((s, l) => s + +l.slice(4), 0) : 0;
    ok(v && feet < 3000, `${n} ${k}: ` + (v ? `${v.min} min | ${v.legs.join(' | ')} | [${v.alts}] ${v.ms} ms` : 'KEIN BUS'));
  }
  ok(/Zauchensee: mit Skipass gratis/.test(day.out['Altenmarkt → Zauchensee'].ticket), 'Ticket SAZ: ' + day.out['Altenmarkt → Zauchensee'].ticket);
  ok(/530: in der Skisaison/.test(day.out['Wagrain → Kleinarl'].ticket), 'Ticket 530: ' + day.out['Wagrain → Kleinarl'].ticket);
  ok(/Ticket kaufen \(Salzburg Verkehr\)/.test(day.out['Altenmarkt → Wagrain'].ticket) && !/VMOBIL|FAIRTIQ/.test(JSON.stringify(day.out)), 'Ticket Altenmarkt → Wagrain: ' + day.out['Altenmarkt → Wagrain'].ticket);
  ok(!/Ticket nötig|gratis|Linie/.test(Object.values(en.out).map(v => v && v.ticket).join()), 'Englisch übersetzt');
  // amtlicher Aushang Skibus Radstadt → Flachauwinkl 19.12.2026–29.3.2027
  ok('08:40 09:10 09:40 10:40 11:40 12:40 13:40 14:40 15:40 16:40 17:40' === day.dep.join(' '), 'Aushang Radstadt Bhf: ' + day.dep.join(' '));
  ok(![...day.errs, ...night.errs, ...en.errs].length, 'keine Fehler ' + [...day.errs, ...night.errs, ...en.errs].slice(0, 3).join(' | '));
  await b.close(); console.log(fail ? fail + ' Fehler' : 'alle ok'); process.exit(fail ? 1 : 0);
})();
