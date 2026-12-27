// Arlberg-Lehren im Gebiet Flachau · Zauchensee: Busregeln, Lift-Ein-/Ausstieg, Hütten nur am Berg, keine Skitouren, Liftzeiten
const { chromium } = require('playwright');
let fail = 0; const ok = (c, t) => { console.log((c ? 'OK   ' : 'FAIL ') + t); if (!c) fail++; };
const TOWNS = ['Flachau', 'Wagrain', 'Kleinarl', 'Altenmarkt', 'Radstadt', 'Zauchensee', 'Flachauwinkl', 'Alpendorf', 'Eben'];
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const open = async when => {
    const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, timezoneId: 'Europe/Vienna', serviceWorkers: 'block' })).newPage();
    p.errs = []; p.on('pageerror', e => p.errs.push(e.message));
    await p.clock.setFixedTime(new Date(when));
    await p.addInitScript(() => { localStorage.setItem('skinavi.lang', 'de'); localStorage.setItem('skinavi.terms', '1'); localStorage.setItem('skinavi.beta1', '1'); localStorage.setItem('skinavi.share', '0'); });
    await p.route(/^https?:\/\/(?!localhost)/, r => r.fulfill({ status: 404, body: '' }));
    await p.goto('http://localhost:8765/index.html?gebiet=flachau');
    await p.waitForTimeout(3000); await p.evaluate(() => { if (!G) map.fire('load'); });
    await p.waitForFunction(() => typeof G !== 'undefined' && G && BUS.ready() && SkiPOI.all().length, null, { timeout: 60000 });
    await p.evaluate(() => SkiTerrain.load());
    return p;
  };
  const bus = async when => {
    const p = await open(when);
    const r = await p.evaluate(TOWNS => {
      const at = n => SkiSearch.searchLocal(INDEX, n, 1)[0], tops = ['Rosskopfhütte', 'Kogelalm', 'Lumberjack Bio-Bergrestaurant', 'Hofalm'], bad = []; let n = 0, withBus = 0;
      const pairs = []; TOWNS.forEach(a => TOWNS.forEach(z => { if (a !== z) pairs.push([a, z]); })); tops.forEach(t => ['Flachau', 'Zauchensee', 'Altenmarkt'].forEach(z => pairs.push([t, z], [z, t])));
      for (const [f, t] of pairs) {
        state.from = at(f); state.to = at(t); computeRoute(); n++;
        const say = m => bad.push(`${f} → ${t}: ${m}`), bs = state.alts.filter(x => x.bus), valley = TOWNS.includes(f) && TOWNS.includes(t);
        if (valley && !bs.length) say('kein Bus'); if (bs.length) withBus++;
        if (!state.alts.length) say('keine Route');
        for (const x of bs) {
          const st = x.route.steps, bi = st.findIndex(s => s.kind === 'bus'), ski = s => s.kind === 'lift' || s.kind === 'piste';
          if (x.id === 'bus' && valley && st.some(ski)) say('Bus-Variante über Piste/Lift');
          if (x.valley && st.slice(0, bi).some(ski)) say('Tal-Start mit Ski vor dem Bus');
          if (st.slice(bi).some(s => s.kind === 'lift') && !liftsOpenAt(x.bus.legs.filter(l => l.type === 'bus').pop().arr, 0)) say('Lift nach Bus, aber Lifte zu');
          if (st.slice(0, bi).some(ski) && liftsClosed()) say('Zubringer über Lift, obwohl Lifte zu');
        }
        if (bs.length && state.alts[0] !== bs[0]) say('Bus nicht zuerst');
        const sel = state.alts[state.sel]; if (sel && sel.hardest === 4) say('Skiroute vorgewählt'); if (sel && sel.closed && state.alts.some(x => !x.closed && x.hardest !== 4)) say('Lifte zu vorgewählt');
        const q = state.alts.filter(x => !x.bus && x.hardest < 4 && x.lifts); if (q.length && !bs.length && q.some(x => x.fastest) && q.find(x => x.fastest).route.time > Math.min(...q.map(x => x.route.time)) + 1) say('„Schnellste“ falsch');
      }
      return { bad, n, withBus };
    }, TOWNS);
    ok(!r.bad.length, `Bus/Route ${when.slice(5, 16)}: ${r.n} Strecken, ${r.withBus} mit Bus ` + r.bad.slice(0, 15).join(' | '));
    ok(!p.errs.length, 'keine Fehler ' + p.errs.slice(0, 2).join(' | ')); await p.context().close();
  };
  const data = async () => {
    const p = await open('2026-12-28T10:00:00+01:00');
    const r = await p.evaluate(() => {
      const ele = c => (SkiTerrain.at(c) || {}).ele, D = SkiGraph.dist, lifts = G.segs.filter(s => s.kind === 'lift'), out = { lift: [], hut: [], reach: [] };
      for (const s of lifts) { // jeder Lift: Einstieg unten, Ausstieg oben, Marker genau an den Enden
        const e = G.edges.flat().find(x => x.kind === 'lift' && !x.down && G.segs[x.seg] === s); if (!e) { out.lift.push(s.name + ': nicht im Netz'); continue; }
        setRouteStops([e]); const [i, o] = routeStops.map(m => m.getLngLat().toArray());
        if (!routeStops[1].getElement().classList.contains('out') || D(i, s.coords[0]) > 2 || D(o, s.coords[s.coords.length - 1]) > 2) out.lift.push(s.name + ': Marker falsch');
        if (ele(i) > ele(o) + 25) out.lift.push(`${s.name}: Einstieg oben (${ele(i)} → ${ele(o)})`);
      }
      setRouteStops([]);
      const huts = SkiPOI.all().filter(o => o.cat === 'hut');
      for (const o of huts) {
        if (!G.near(o.c, 400).length) out.hut.push(o.n + ' außerhalb');
        const low = Math.min(...lifts.filter(s => D(s.coords[0], o.c) < 2500).map(s => ele(s.coords[0]))); if (ele(o.c) < low + 100) out.hut.push(`${o.n} im Tal (${ele(o.c)} m)`);
      }
      const at = n => SkiSearch.searchLocal(INDEX, n, 1)[0];
      for (const o of huts) { state.from = at('Flachau'); state.to = { name: o.n, coord: o.c }; computeRoute(); if (!state.alts.some(x => x.bus || x.lifts)) out.reach.push(o.n); }
      out.n = [lifts.length, huts.length]; out.tour = G.segs.filter(s => /Skitour|Knappensteig|,/.test(s.name || '')).map(s => s.name);
      out.valleyHut = ['Herzerlalm', "D'Bachstubn", 'Arlhofhütte Altenmarkt'].map(n => { const o = SkiPOI.all().find(x => x.n === n); return o && o.cat; });
      const h = (d, s) => liftsOpenAt(new Date(d).getTime(), s || 0); out.open = [h('2026-12-28T08:29'), h('2026-12-28T15:59'), h('2026-12-28T16:05'), h('2027-02-03T16:10'), h('2027-02-03T16:20')];
      return out;
    });
    ok(!r.lift.length, `${r.n[0]} Lifte: Ein-/Ausstieg ` + r.lift.join(' | ')); ok(!r.hut.length, `${r.n[1]} Hütten nur am Berg ` + r.hut.join(' | '));
    ok(!r.tour.length, 'keine Skitouren/Kettennamen ' + r.tour.join(' | ')); ok(r.valleyHut.every(c => c && c !== 'hut'), 'Tal-Lokale sind keine Hütten: ' + r.valleyHut);
    ok(r.open.join() === 'false,true,false,true,false', 'Liftzeiten 8:30–16:00, ab Februar 16:15: ' + r.open); ok(!r.reach.length, 'jede Hütte ab Flachau mit Lift oder Bus erreichbar ' + r.reach.join(' | '));
    ok(!p.errs.length, 'keine Fehler ' + p.errs.slice(0, 2).join(' | '));
  };
  await Promise.all([bus('2026-12-28T10:00:00+01:00'), bus('2026-12-28T15:40:00+01:00'), bus('2026-12-28T22:45:00+01:00'), data()]);
  await b.close(); console.log(fail ? fail + ' Fehler' : 'alle ok'); process.exit(fail ? 1 : 0);
})();
