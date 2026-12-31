'use strict';
// Notruf: Nummern (offline, aus areas.js), eigener Standort zum Vorlesen, zuständige Pistenrettung und nächste Liftstation.
// Eigenes Vollbild-Blatt über allem, damit es auch während der Navigation geht und danach alles steht wie vorher.
// Ein Tipp auf SOS ruft nie sofort an; erst der Tipp auf eine Nummer öffnet das Telefon.
const SOS = (() => {
  const OLD_MS = 120000;       // ab hier gilt der Standort als alt
  const ZONE_MAX_M = 6000;     // weiter weg von allen Gebietspunkten: keine Pistenrettung vorschlagen
  let open = false, drawn = null;
  const tel = n => 'tel:' + n.replace(/[^+\d]/g, '');

  // Gebiet nach echtem Standort (nicht nach geladener Karte), sonst das geladene
  function area() { const k = me && areaAt(me); return k ? AREAS[k] : AREA; }
  // Pistenrettungen, die nächste zuerst; near = eine ist wirklich in der Nähe
  function rescues() {
    const l = area().rescue.map(r => ({ ...r, d: me ? Math.min(...r.at.map(c => SkiGraph.dist(me, c))) : Infinity }));
    if (me) l.sort((a, b) => a.d - b.d);
    return { l, near: !!me && l.length > 0 && l[0].d <= ZONE_MAX_M };
  }

  // kürzester Abstand Punkt ↔ Linie in Metern (flache Näherung, reicht für einige 100 m)
  function lineDist(c, line) {
    const kx = Math.cos(c[1] * Math.PI / 180) * 111320, ky = 110540; let best = Infinity;
    for (let i = 1; i < line.length; i++) {
      const ax = (line[i - 1][0] - c[0]) * kx, ay = (line[i - 1][1] - c[1]) * ky, vx = (line[i][0] - line[i - 1][0]) * kx, vy = (line[i][1] - line[i - 1][1]) * ky;
      const t = Math.max(0, Math.min(1, -(ax * vx + ay * vy) / (vx * vx + vy * vy || 1))), d = Math.hypot(ax + t * vx, ay + t * vy);
      if (d < best) best = d;
    }
    return best;
  }
  // Die Leitstelle fragt nach Piste (Farbe, Nummer) oder Liftname
  function around() {
    let piste = null, lift = null;
    if (!G || !me) return { piste, lift };
    G.segs.forEach(s => {
      if (!s.coords || s.coords.length < 2 || (s.kind !== 'lift' && (s.kind !== 'piste' || s.area))) return;
      const d = lineDist(me, s.coords);
      if (s.kind === 'lift') { if (s.name && d < 600 && (!lift || d < lift.d)) lift = { s, d }; }
      else if ((s.ref || s.name) && d < 150 && (!piste || d < piste.d)) piste = { s, d };
    });
    return { piste, lift };
  }
  const coordTxt = () => `${me[1].toFixed(5)}, ${me[0].toFixed(5)}`;
  function height() { try { const t = SkiTerrain.ready() && SkiTerrain.at(me); return t && t.ele ? Math.round(t.ele / 10) * 10 : null; } catch (e) { return null; } }

  // Nächste Liftstation nach Fahr-/Gehzeit: dort kann das Personal die Pistenrettung rufen
  function station() {
    if (!G || !me || !meInArea()) return null;
    const seeds = SkiGraph.entrySeeds(G, me, 1500), cost = seeds.length ? SkiGraph.costsFrom(G, seeds.map(x => [x[0], x[1]]), 2) : null;
    let best = null;
    G.segs.forEach(s => {
      if (s.kind !== 'lift' || !s.name || /magic|rope|platter/.test(s.liftType || '')) return; // Übungslifte sind oft unbesetzt
      [[0, 'Talstation'], [s.coords.length - 1, 'Bergstation']].forEach(([i, what]) => {
        const c = s.coords[i], n = s.nodeIds[i], air = SkiGraph.dist(me, c);
        let t = air < 300 ? air * 1.3 / WALK_MS + climbSec(me, c) : Infinity;
        if (cost && isFinite(cost[n])) t = Math.min(t, cost[n]);
        if (isFinite(t) && (!best || t < best.t)) best = { s, what, c, t };
      });
    });
    return best;
  }

  function placeHtml() {
    if (!me) return `<div class="soswarn">Noch kein Standort. Sag am Telefon Pistennummer, Liftname oder Hütte.</div><button class="btn wide" id="sosGps">${ico('locate')} Standort holen</button>`;
    const { piste, lift } = around(), h = height(), age = Date.now() - meFix.t, acc = Math.round(meFix.acc || 0), off = piste && piste.d > Math.max(25, acc);
    const rows = [];
    if (piste) rows.push(`<div class="soswhere"><span>${off ? 'Neben Piste' : 'Piste'}</span> <b class="notranslate">${esc(piste.s.ref || piste.s.name)}</b>${piste.s.ref && piste.s.name ? ` <span class="notranslate">${esc(piste.s.name)}</span>` : ''} <span>(${DIFF_TXT[piste.s.diff]})</span>${off ? ` <span class="muted">${Math.max(10, Math.round(piste.d / 10) * 10)} m</span>` : ''}</div>`);
    if (lift) rows.push(`<div class="soswhere"><span>${lift.d > 100 ? 'Nächster Lift' : 'Beim Lift'}</span> <b class="notranslate">${esc(lift.s.name)}</b>${lift.d > 100 ? ` <span class="muted">${Math.round(lift.d / 50) * 50} m</span>` : ''}</div>`);
    rows.push(`<div class="soscoord notranslate">${coordTxt()}</div>`);
    rows.push(`<div class="sm muted">${acc ? `<span>GPS ± ${acc} m</span>` : ''}${h ? `<span> · ${h} m Seehöhe</span>` : ''}</div>`);
    if (age > OLD_MS) rows.push(`<div class="soswarn">Standort ist ${Math.round(age / 60000)} min alt</div>`);
    else if (acc > 100) rows.push('<div class="soswarn">Standort ist ungenau</div>');
    return `${rows.join('')}<button class="btn wide" id="sosShare">${ico('pin')} Standort senden</button>`;
  }
  const big = (n, t, s, cls) => `<a class="sosbig ${cls || ''}${n.length > 6 ? ' long' : ''}" href="${tel(n)}">${ico('phone')}<span><b>${t}</b><small>${s}</small></span><span class="sosnum notranslate">${esc(n)}</span></a>`;

  function draw() {
    const A = area(), { l, near } = rescues(), own = l.filter(r => r.tel), first = near ? l[0] : null, st = station();
    const y = $('sos').scrollTop;
    const lead = first && first.tel ? big(first.tel, 'Pistenrettung', `<span class="notranslate">${esc(first.n)}</span>`, 'red') : '';
    $('sosBody').innerHTML = `
      ${lead}
      ${first && !first.tel ? big('144', 'Pistenrettung · Rettung', `<span class="notranslate">${esc(first.n)}</span>`, 'red') : ''}
      ${big('140', 'Bergrettung', 'Am Berg und im Gelände', lead || first ? '' : 'red')}
      ${first && !first.tel ? '' : big('144', 'Rettung', 'Notarzt und Rettungswagen')}
      ${big('112', 'Euronotruf', 'Geht über jedes Handynetz')}
      <h3>Hier bist du</h3><div class="sosbox">${placeHtml()}</div>
      ${st ? `<h3>Nächste Liftstation</h3><div class="sosbox"><div class="soswhere"><b class="notranslate">${esc(st.s.name)}</b> <span>${st.what}</span> <span class="muted">ca. ${fmtMin(st.t)}</span></div>
        <div class="sm muted">${liftsClosed(0) ? 'Lifte haben jetzt zu, dort ist vielleicht niemand mehr. Besser anrufen.' : 'Das Liftpersonal kann die Pistenrettung rufen.'}</div>
        <button class="btn wide" id="sosRoute">➜ Route zur Liftstation</button></div>` : ''}
      ${own.length ? `<h3>Alle Pistenrettungen</h3><div class="soslist">${own.map(r => `<a href="${tel(r.tel)}"><span><b class="notranslate">${esc(r.n)}</b>${r === first ? '<small>am nächsten bei dir</small>' : ''}</span><span class="notranslate">${esc(r.tel)}</span></a>`).join('')}</div>` : ''}
      ${A.rescueNote ? `<div class="sm muted">${A.rescueNote}</div>` : ''}
      <h3>Bis Hilfe kommt</h3><ol class="sostips"><li>Unfallstelle absichern: Ski oberhalb gekreuzt in den Schnee stecken.</li><li>Anrufen: Wo, was ist passiert, wie viele Verletzte, deine Nummer.</li><li>Verletzte warm halten und nicht allein lassen.</li></ol>
      <button class="btn wide" id="sosDoc">${ico('med')} Arzt und Apotheke in der Nähe</button>
      <div class="sm muted sossrc">Nummern ohne Gewähr, geprüft am 23.12.2026. <a href="${A.rescueSrc}" target="_blank" rel="noopener">Quelle</a></div>`;
    $('sos').scrollTop = y;
    if ($('sosGps')) $('sosGps').onclick = () => { toast('Suche deinen Standort …'); if (navigator.geolocation) navigator.geolocation.getCurrentPosition(onGps, onGpsErr, { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 }); startGps(); };
    if ($('sosShare')) $('sosShare').onclick = share;
    if ($('sosRoute')) $('sosRoute').onclick = () => {
      gate.lift(); hide(); if (Nav.active) Nav.stop();
      setChip(null); poiFocus(null);
      state.from = null; state.to = { name: st.s.name + ' ' + st.what, sub: st.what, icon: '🚡', coord: st.c, sos: true }; computeRoute();
    };
    $('sosDoc').onclick = () => { gate.lift(); hide(); if (Nav.active) Nav.stop(); showCatQuery(CAT_WORDS.find(c => c[0] === 'health')); };
    drawn = { me: me && me.slice(), t: Date.now(), g: !!G };
  }

  async function share() {
    const { piste, lift } = around();
    const text = I18N.tr('Notfall! Ich bin hier:') + ' ' + [piste && `${I18N.tr('Piste')} ${piste.s.ref || piste.s.name}`, lift && lift.s.name, coordTxt()].filter(Boolean).join(', ') + ` https://maps.google.com/?q=${me[1].toFixed(5)},${me[0].toFixed(5)}`;
    try { if (navigator.share) { await navigator.share({ text }); return; } } catch (e) { if (e.name === 'AbortError') return; }
    try { await navigator.clipboard.writeText(text); toast('Standort kopiert'); } catch (e) { toast('Kopieren geht nicht. Bitte den Standort vorlesen.'); }
  }

  function show() {
    USE.x('feat', 'Notruf');
    open = true; $('sos').classList.remove('hidden'); $('sos').scrollTop = 0; draw(); $('sos').focus({ preventScroll: true });
    if (typeof SkiTerrain !== 'undefined' && !SkiTerrain.ready()) SkiTerrain.load().then(() => { if (open) draw(); }).catch(() => {});
    if (me) startGps(); // frischer Standort; ohne Erlaubnis fragt erst der Knopf, damit nichts vor den Nummern aufgeht
  }
  function hide() { open = false; $('sos').classList.add('hidden'); }
  // neuer Standort: nur neu zeichnen, wenn sich etwas tut (sonst springt der Knopf unter dem Finger weg)
  function moved() { if (open && (!drawn.me || SkiGraph.dist(drawn.me, me) > 25 || Date.now() - drawn.t > 30000)) draw(); }

  $('sosClose').onclick = hide;
  $('btnSos').onclick = show; $('navSos').onclick = show;
  document.addEventListener('keydown', e => { if (open && e.key === 'Escape') hide(); });
  setInterval(() => { if (open && ((G && !drawn.g) || (me && Date.now() - drawn.t > 60000))) draw(); }, 5000); // Karte fertig geladen bzw. Alter des Standorts
  return { show, hide, moved, get open() { return open; }, _station: station, _rescues: rescues };
})();
