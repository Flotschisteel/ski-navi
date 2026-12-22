'use strict';
// Après-Ski: von Hand geprüfte Lokale (data/apres*.json, gebaut mit tools/build_apres.py), Events von heute und der Heimweg.
// Heimweg = gemerkte Unterkunft (nur auf diesem Gerät) + Route mit Bus/zu Fuß statt Piste + Taxi-Nummern.
const Apres = (() => {
  const GROUPS = [['alle', 'Alle'], ['piste', 'An der Piste'], ['ort', 'Im Ort'], ['nacht', 'Spät nachts']];
  const HOME_KEY = 'skinavi.home.' + AREA_ID;
  let D = null, P = null, group = 'alle', more = false, homePick = false;

  const load = () => P || (P = fetch(AREA.files.apres).then(r => { if (!r.ok) throw new Error('apres ' + r.status); return r.json(); }).then(d => (D = d)).catch(e => { P = null; throw e; }));
  // Ortsdaten kennzeichnen, bevor sie auf die Karte kommen
  function tag(list, d) {
    d.venues.forEach(v => {
      if (v.own) return; // Bar gehört zu einem Hotel/Restaurant, das seinen eigenen Eintrag behält
      const o = list.find(x => x.n === v.p && x.c[0] === v.c[0] && x.c[1] === v.c[1]); if (o) o.ap = 1;
    });
    d.venues.filter(v => v.own).forEach(v => list.push({ k: 'bar', n: v.n, c: v.c, ap: 1 }));
    return list;
  }

  // ---------- Öffnungszeiten ----------
  // Spannen eines Tages in Minuten ab Mitternacht (Ende nach Mitternacht = über 1440); null = nicht lesbar
  const DN = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
  function spans(h, wd) {
    let res = [];
    for (const part of h.split(';')) {
      const m = part.trim().match(/^((?:[A-Z][a-z](?:-[A-Z][a-z])?(?:,\s*)?)+)?\s*(off|(?:\d\d:\d\d-\d\d:\d\d(?:,\s*)?)+)$/); if (!m) return null;
      const on = !m[1] || m[1].split(',').some(r => { const [a, b] = r.trim().split('-'), ia = DN.indexOf(a), ib = DN.indexOf(b || a); return ia <= ib ? wd >= ia && wd <= ib : wd >= ia || wd <= ib; });
      if (!on) continue;
      res = m[2] === 'off' ? [] : m[2].split(',').map(r => { const [s, e] = r.trim().split('-').map(t => +t.slice(0, 2) * 60 + +t.slice(3)); return [s, e > s ? e : e + 1440]; });
    }
    return res;
  }
  const hm = m => String(Math.floor(m / 60) % 24).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
  // { open: true|false|null, txt }  (null = Zeiten unbekannt)
  function status(v, now) {
    const t = now.getHours() * 60 + now.getMinutes(), wd = now.getDay();
    if (v.h) {
      const today = spans(v.h, wd), yest = spans(v.h, (wd + 6) % 7);
      if (today && yest) {
        const cur = yest.map(([s, e]) => [s - 1440, e - 1440]).concat(today).find(([s, e]) => t >= s && t < e);
        if (cur) return { open: true, txt: 'offen bis ' + hm(cur[1]) };
        const next = today.filter(([s]) => s > t).sort((a, b) => a[0] - b[0])[0];
        return { open: false, txt: next ? 'öffnet um ' + hm(next[0]) : today.length ? 'heute schon zu' : 'heute zu' };
      }
    }
    if (v.ab) return { open: null, txt: 'los ab ' + v.ab };
    return { open: null, txt: '' };
  }

  // ---------- Heute los ----------
  const PARTY = /apr[eè]s|\bdj\b|live[- ]?musi|party|konzert|clubbing/i;
  function tonight() { return EVENTS ? eventsToday().filter(e => !isRegular(e) || e.img === 'apres').filter(e => e.img === 'apres' || PARTY.test(e.t)) : []; }

  // ---------- Heimweg ----------
  function home() { try { const h = JSON.parse(localStorage.getItem(HOME_KEY)); return h && h.coord ? h : null; } catch (e) { return null; } }
  function setHome() {
    toBrowse(); homePick = true;
    openPick('to', 'Wo wohnst du? Hotel, Pension, Ort …');
  }
  // von computeRoute(): das gewählte Ziel ist die neue Unterkunft
  function takeHome() {
    if (!homePick) return;
    homePick = false;
    const p = state.to; if (!p || !p.coord) return;
    const h = { name: p.name, sub: p.sub || '', icon: p.icon || '🏨', coord: p.coord };
    localStorage.setItem(HOME_KEY, JSON.stringify(h));
    state.to = { ...h, home: true };
    toast('Unterkunft gemerkt (nur auf diesem Handy)');
  }
  function goHome(from) { // from: Lokal, sonst eigener Standort
    const h = home(); if (!h) { setHome(); return; }
    USE.x('feat', 'Heimweg');
    setChip(null); poiFocus(null);
    state.from = from || null; state.to = { ...h, home: true };
    computeRoute();
  }
  // Heimweg: nie eine Abfahrt vorwählen, wenn es Bus oder Fußweg gibt
  function homeSel(alts) {
    if (!state.to || !state.to.home) return -1;
    const safe = alts.map((x, i) => [x, i]).filter(([x]) => !x.route.edges.some(e => e.kind === 'piste' || e.kind === 'lift'));
    if (!safe.length) return -1;
    return safe.sort((a, b) => a[0].route.time - b[0].route.time)[0][1];
  }
  function taxis(c) { // nächstgelegene zuerst
    return AREA.taxis.map(t => ({ n: t[0], tel: t[1], at: t[2], d: SkiGraph.dist(c || AREA.center, t[3]) })).sort((a, b) => a.d - b.d).slice(0, 3);
  }
  function taxiHtml(c) {
    return `<div class="aptaxi">${taxis(c).map(t => `<a class="btn" href="tel:${t.tel.replace(/[^+\d]/g, '')}">${ico('phone')}<span class="notranslate">${esc(t.n)}<small>${esc(t.at)}</small></span></a>`).join('')}</div>`;
  }
  const SAFE = '<div class="lifthint warn">' + ico('info') + '<span>Nach Betriebsschluss sind Pisten gesperrt: Pistengeräte und Seilwinden sind unterwegs. Nach dem Feiern besser Bus, Taxi oder zu Fuß.</span></div>';
  function routeHtml() { // Zusatz im Routenblatt beim Heimweg
    if (!state.to || !state.to.home) return '';
    return `${SAFE}<div class="apsub">Taxi rufen</div>${taxiHtml(state.from ? state.from.coord : me)}`;
  }
  function homeHtml(c) {
    const h = home();
    return `<div class="evday">Heimweg</div>
      <div class="aphome">${h ? `<button class="btn primary" id="apHome">${ico('bed')}<span>Heim: <span class="notranslate">${esc(h.name)}</span></span></button><button class="btn" id="apHomeSet">Ändern</button>`
        : `<button class="btn primary" id="apHomeSet">${ico('bed')}<span>Unterkunft merken</span></button>`}</div>
      ${taxiHtml(c)}${SAFE}`;
  }

  // ---------- Liste ----------
  const poiOf = v => SkiPOI.all().find(o => o.n === (v.own ? v.n : v.p) && o.c[0] === v.c[0] && o.c[1] === v.c[1]);
  function placeOf(v) {
    const o = poiOf(v) || {};
    return { name: v.n, sub: 'Après-Ski · ' + v.town, icon: '🍸', coord: v.c, apres: v,
      poi: { ...o, n: v.n, c: v.c, opening_hours: v.h || o.opening_hours, phone: v.phone || o.phone } };
  }
  function placeHtml(p) { // Zusatz im Ortsblatt
    const v = p.apres; if (!v) return '';
    const s = status({ ...v, h: v.h || (p.poi && p.poi.opening_hours) }, new Date());
    return `<div class="apinfo">${s.txt ? `<b class="${s.open ? 'opn' : s.open === false ? 'cls' : ''}">${s.txt}</b>` : ''}<div class="notranslate">${esc(loc(v, 't'))}</div>
      <div class="muted small">${v.h || v.ab ? 'Zeiten ohne Gewähr' : 'Zeiten bitte beim Lokal prüfen'} · <a href="${esc(v.src)}" target="_blank" rel="noopener">Quelle</a></div></div>
      <button class="btn wide" id="apHomeFrom">${ico('bed')} ${home() ? 'Heimweg von hier' : 'Unterkunft merken'}</button>`;
  }
  function bindPlace(p) { if ($('apHomeFrom')) $('apHomeFrom').onclick = () => goHome(p); }
  // Karten-Treffer oder Suche: ist das ein geprüftes Lokal?
  function enrich(p) {
    if (p.apres || !D || !p.poi) return p;
    const v = D.venues.find(x => x.n === p.poi.n && x.own && x.c[0] === p.coord[0] || !x.own && x.p === p.poi.n && x.c[0] === p.coord[0] && x.c[1] === p.coord[1]);
    return v ? placeOf(v) : p;
  }

  async function show(ch) {
    suggestOpen = false; $('suggest').classList.add('hidden'); q.blur();
    state.mode = 'list'; setChip(ch); $('btnBack').classList.remove('hidden');
    setMarker('goal', null); setMarker('start', null); clearRoute();
    try { await load(); } catch (e) { toast('Après-Ski-Daten nicht erreichbar (offline?)'); goBack(); return; }
    await loadEvents().catch(() => {});
    if (state.mode !== 'list' || !ch.classList.contains('on')) return; // inzwischen woanders
    USE.x('feat', 'Après-Ski');
    const ref = me && meInArea() ? me : map.getCenter().toArray(), fromMe = ref === me, now = new Date();
    const rank = s => s.open === false ? 1 : 0;
    const all = D.venues.map(v => { const o = poiOf(v) || {}; return { v, d: SkiGraph.dist(ref, v.c), s: status({ ...v, h: v.h || o.opening_hours }, now) }; })
      .sort((a, b) => rank(a.s) - rank(b.s) || a.d - b.d);
    const known = new Set(D.venues.map(v => poiOf(v)).filter(Boolean));
    const bars = SkiPOI.all().map((o, i) => ({ o, i })).filter(x => (x.o.cat === 'bar' || x.o.cat === 'pub') && x.o.n && !known.has(x.o) && !D.hide.includes(x.o.n))
      .map(x => ({ p: SkiPOI.place(x.i), d: SkiGraph.dist(ref, x.o.c) })).sort((a, b) => a.d - b.d).slice(0, 25);
    const row = (key, name, sub, d) => `<li data-ap="${key}"><span class="ic k-bar">${ico('bar')}</span><span class="cl"><div class="t notranslate">${esc(name)}</div>${sub}</span><span class="cd">${fmtDist(d)}</span></li>`;
    const draw = fit => {
      const list = all.filter(x => group === 'alle' || x.v.g.includes(group)), ev = tonight();
      poiFocus(more ? ['bar', 'pub'] : [], true);
      sheet(`<h2>${ico('bar')} Après-Ski</h2>
        <div class="evtabs">${GROUPS.map(([k, t]) => `<button class="chip ${k === group ? 'on' : ''}" data-apg="${k}">${t}</button>`).join('')}</div>
        ${ev.length ? `<div class="evday">Heute los</div>${ev.map(e => `<button class="evreg apev" data-ape="${EVENTS.events.indexOf(e)}">${ico('calendar')}<span><b class="notranslate">${esc(loc(e, 't'))}</b><br><span class="notranslate">${esc((e.time ? e.time + ' · ' : '') + e.place)}</span></span><span class="gchev">›</span></button>`).join('')}` : ''}
        <div class="sm muted lsub">${fromMe ? 'Nach Entfernung von deinem Standort' : 'Nach Entfernung von der Kartenmitte'} · ${list.length} Lokale</div>
        <ul class="clist">${list.map(x => row(all.indexOf(x), x.v.n, `<div class="s">${esc(x.v.town)}${x.s.txt ? ` · <span class="${x.s.open ? 'opn' : x.s.open === false ? 'cls' : ''}">${x.s.txt}</span>` : ''}</div><div class="s apt notranslate">${esc(loc(x.v, 't'))}</div>`, x.d)).join('')}</ul>
        ${bars.length ? `<button class="evreg" id="apMore">${ico('bar')}<span><b>Weitere Bars</b> · ${bars.length}</span><span class="gchev">${more ? '▾' : '›'}</span></button>${more ? `<ul class="clist">${bars.map((x, k) => row('b' + k, x.p.name, `<div class="s">${esc(x.p.sub || '')}</div>`, x.d)).join('')}</ul>` : ''}` : ''}
        ${homeHtml(ref)}
        <div class="disc">Lokale von Hand ausgewählt, Stand ${D.updated.split('-').reverse().join('.')}. Zeiten ohne Gewähr.</div>`);
      const keep = f => { const y = $('sheetBody').scrollTop; f(); $('sheetBody').scrollTop = y; };
      document.querySelectorAll('[data-apg]').forEach(b => b.onclick = () => { group = b.dataset.apg; draw(true); });
      document.querySelectorAll('[data-ap]').forEach(li => li.onclick = () => { const k = li.dataset.ap; showPlace(k[0] === 'b' ? bars[+k.slice(1)].p : placeOf(all[+k].v)); });
      document.querySelectorAll('[data-ape]').forEach(b => b.onclick = () => openEvent(EVENTS.events[+b.dataset.ape]));
      if ($('apMore')) $('apMore').onclick = () => { more = !more; keep(() => draw(false)); };
      if ($('apHome')) $('apHome').onclick = () => goHome();
      if ($('apHomeSet')) $('apHomeSet').onclick = setHome;
      const near = list.slice(0, 6).map(x => x.v.c);
      if (fit && near.length) { const b = new maplibregl.LngLatBounds(near[0], near[0]); near.forEach(c => b.extend(c)); if (fromMe) b.extend(ref); map.fitBounds(b, { padding: { top: 140, bottom: Math.round(innerHeight * 0.5), left: 40, right: 60 }, maxZoom: 15.5, duration: 700 }); }
    };
    draw(true);
  }
  // Event → Lokal, falls bekannt; sonst Event-Seite
  function openEvent(e) {
    const k = s => SkiSearch.norm(s).replace(/[^a-z0-9]/g, '');
    const v = D.venues.find(x => k(e.place).includes(k(x.n)));
    if (v) showPlace(placeOf(v));
    else if (e.c) showPlace({ name: e.place, sub: loc(e, 't'), coord: e.c, icon: '📅' });
    else { setChip(null); showEvents('Alle'); }
  }
  return { load, tag, show, enrich, placeHtml, bindPlace, takeHome, homeSel, routeHtml, goHome, status, cancelPick: () => { homePick = false; } };
})();
