// Après-Ski: geprüfte Liste, Zeiten (auch nach Mitternacht), Events von heute, Heimweg ohne Piste. Server: cd app && python3 -m http.server 8765
const { chromium } = require('playwright');
const SHOTS = process.env.SHOTS; // Ordner für Bilder (optional)
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  let bad = 0; const ok = (n, c, x) => { if (!c) bad++; console.log(c ? 'OK  ' : 'FAIL', n, x === undefined ? '' : '| ' + x); };
  async function open(when, area, lang, pos) {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: SHOTS ? 2 : 1, timezoneId: 'Europe/Vienna', serviceWorkers: 'block' });
    const p = await ctx.newPage(); await p.addInitScript(() => localStorage.setItem('skinavi.terms', '2')); p.errs = []; p.on('pageerror', e => p.errs.push(e.message));
    await p.route(/^https?:\/\/(?!localhost)/, r => /openfreemap|terrarium/.test(r.request().url()) && SHOTS ? r.continue() : r.fulfill({ status: 404, body: '' }));
    await p.clock.setSystemTime(new Date(when));
    await p.addInitScript(([a, l]) => { localStorage.setItem('skinavi.area', a); localStorage.setItem('skinavi.lang', l); localStorage.setItem('skinavi.welcome', '1'); }, [area, lang]);
    await p.goto('http://localhost:8765/index.html');
    await p.waitForTimeout(5000); await p.evaluate(() => { if (!G) map.fire('load'); });
    await p.waitForFunction(() => typeof G !== 'undefined' && G && SkiPOI.all().length && BUS.ready !== undefined, null, { timeout: 60000 });
    await p.waitForTimeout(2500);
    await p.evaluate(m => { hideSheet(); me = m; }, pos);
    return p;
  }
  const text = p => p.$eval('#sheetBody', e => e.innerText);
  const list = p => p.$$eval('.clist li', l => l.map(x => x.innerText.replace(/\n+/g, ' · ')));
  const chip = p => p.evaluate(() => document.querySelector('.chip[data-cat="apres"]').click()).then(() => p.waitForTimeout(1500));

  // 1) Arlberg, 16:30, im Ort
  let p = await open('2026-12-22T16:30:00+01:00', 'arlberg', 'de', [10.2565, 47.1285]);
  await chip(p);
  let l = await list(p), t = await text(p);
  console.log(l.slice(0, 6).join('\n'));
  ok('Liste', l.length === 27, l.length);
  ok('MooserWirt offen bis 20', l.some(x => /MooserWirt.*offen bis 20:00/.test(x)));
  ok('Event heute', /Heute los[\s\S]*KeloBar/.test(t));
  ok('Taxi', /Taxi Harry/.test(t));
  const f = await p.evaluate(() => JSON.stringify(map.getFilter('poi'))); ok('Karte gefiltert', /"ap"/.test(f), f);
  if (SHOTS) await p.screenshot({ path: SHOTS + '/liste.png' });
  await p.evaluate(() => document.querySelector('[data-apg="nacht"]').click()); await p.waitForTimeout(300);
  l = await list(p); ok('Filter Nacht', l.length > 4 && l.length < 12 && l.some(x => /Postkeller.*öffnet um 22:00/.test(x)), l.length);
  await p.evaluate(() => { document.querySelector('[data-apg="alle"]').click(); document.querySelector('#apMore').click(); }); await p.waitForTimeout(300);
  t = await text(p); ok('Weitere Bars ohne Fehltreffer', /Scotch Club|Fanghouse/.test(t) && !/Skyspace|Showdance|Kräuterwerkstatt/.test(t));
  await p.evaluate(() => { [...document.querySelectorAll('.clist li')].find(x => /Krazy/.test(x.querySelector('.t').innerText)).click(); }); await p.waitForTimeout(900);
  t = await text(p); ok('Ortsblatt', /Krazy Kanguruh[\s\S]*offen bis 20:00[\s\S]*Unterkunft merken/.test(t));
  if (SHOTS) await p.screenshot({ path: SHOTS + '/lokal.png' });
  // Unterkunft über die Suche merken
  await p.evaluate(() => document.querySelector('#apHomeFrom').click()); await p.waitForTimeout(300);
  await p.fill('#q', 'Sonnegg'); await p.waitForTimeout(500); await p.click('#suggest li[data-i]'); await p.waitForTimeout(2500);
  let r = await p.evaluate(() => ({ home: localStorage.getItem('skinavi.home.arlberg'), kinds: [...new Set(state.alts[state.sel].route.edges.map(e => e.kind))], lab: state.alts[state.sel].labels, alts: state.alts.map(a => a.labels.join('/')) }));
  ok('Unterkunft gemerkt', /Sonnegg/.test(r.home || '')); ok('Heimweg ohne Piste', !r.kinds.includes('piste') && !r.kinds.includes('lift'), JSON.stringify(r));
  t = await text(p); ok('Heimweg-Blatt', /Taxi rufen/.test(t) && /Seilwinden/.test(t));
  // Von MooserWirt um 19 Uhr
  await p.clock.setSystemTime(new Date('2026-12-22T19:10:00+01:00'));
  await p.evaluate(() => { toBrowse(); }); await chip(p);
  await p.evaluate(() => { [...document.querySelectorAll('.clist li')].find(x => /MooserWirt/.test(x.querySelector('.t').innerText)).click(); }); await p.waitForTimeout(500);
  await p.evaluate(() => document.querySelector('#apHomeFrom').click()); await p.waitForTimeout(2500);
  r = await p.evaluate(() => ({ from: state.from && state.from.name, kinds: [...new Set(state.alts[state.sel].route.edges.map(e => e.kind))], min: Math.round(state.alts[state.sel].route.time / 60), alts: state.alts.map(a => a.labels.join('/') + ' ' + Math.round(a.route.time / 60)) }));
  ok('19:10 ab MooserWirt', r.from === 'MooserWirt' && !r.kinds.includes('piste'), JSON.stringify(r));
  if (SHOTS) await p.screenshot({ path: SHOTS + '/heimweg.png' });
  // normale Kategorien unverändert
  await p.evaluate(() => { toBrowse(); document.querySelector('.chip[data-cat="hut"]').click(); }); await p.waitForTimeout(1200);
  l = await list(p); ok('Hütten-Liste', l.length > 10 && l.some(x => /Hospiz Alm|Thony/.test(x)), l.length);
  // Zeiten nach Mitternacht
  r = await p.evaluate(() => { const s = (h, d) => Apres.status({ h }, new Date(d)).txt; return [s('Mo-Th,Su 12:00-02:00; Fr,Sa 12:00-04:00', '2026-12-27T03:00:00+01:00'), s('Mo-Th,Su 12:00-02:00; Fr,Sa 12:00-04:00', '2026-12-28T03:00:00+01:00'), s('Mo-Su 22:00-04:00', '2026-12-22T01:00:00+01:00'), s('Mo,Th-Su 12:00-00:00', '2026-12-22T13:00:00+01:00'), s('Mo,Th-Su 12:00-00:00', '2026-12-24T23:30:00+01:00'), s('Mo-Su 11:00-20:00', '2026-12-22T21:00:00+01:00')]; });
  ok('Zeiten', JSON.stringify(r) === JSON.stringify(['offen bis 04:00', 'öffnet um 12:00', 'offen bis 04:00', 'heute zu', 'offen bis 00:00', 'heute schon zu']), r.join(' | '));
  ok('Keine Fehler', !p.errs.length, p.errs.join(';')); await p.context().close();

  // 2) Flachau, Englisch, Samstag 23 Uhr
  p = await open('2026-12-26T23:00:00+01:00', 'flachau', 'en', [13.3923, 47.3439]);
  await chip(p); l = await list(p); t = await text(p);
  ok('Flachau', l.length === 14 && /Musistadl/.test(l.join()) && /open until 04:00/.test(l.join()), l.length);
  ok('Englisch vollständig', !/Heute|Heimweg|offen|Lokale|Unterkunft|Ändern|öffnet|Pisten/.test(t), (t.match(/.*(Heute|Heimweg|offen|Lokale|Unterkunft|öffnet|Pisten).*/g) || []).join(' / '));
  if (SHOTS) await p.screenshot({ path: SHOTS + '/flachau-en.png' });
  ok('Keine Fehler', !p.errs.length, p.errs.join(';'));
  await b.close(); process.exit(bad ? 1 : 0);
})();
