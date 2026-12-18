'use strict';
// SkiNavi Navigationsmodus: mitdrehende 3D-Karte, Anweisung oben, Restzeit unten, Sprachansagen
const Nav = (() => {
  const DIFF_TXT = ['Anfänger', 'blau', 'rot', 'schwarz', 'Skiroute'];
  const OFF_ROUTE_M = 60;     // weiter weg = neu berechnen
  const ANNOUNCE_M = 150;     // Vorankündigung
  let R = null, line = [], cum = [], steps = [], total = 0;
  let d = 0, idx = 0, k = -1, active = false, sim = false, simTimer = null, simD = 0;
  let tracking = true, muted = localStorage.getItem('skinavi.mute') === '1', announced = new Set();
  let marker = null, wake = null, offCount = 0, lastPos = null, lastBearing = 0;

  const toRad = x => x * Math.PI / 180;
  function bearing(a, b) {
    const y = Math.sin(toRad(b[0] - a[0])) * Math.cos(toRad(b[1]));
    const x = Math.cos(toRad(a[1])) * Math.sin(toRad(b[1])) - Math.sin(toRad(a[1])) * Math.cos(toRad(b[1])) * Math.cos(toRad(b[0] - a[0]));
    return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
  }
  function pointAt(dist) {
    dist = Math.max(0, Math.min(total, dist));
    let i = 1; while (i < cum.length - 1 && cum[i] < dist) i++;
    const seg = cum[i] - cum[i - 1] || 1, t = (dist - cum[i - 1]) / seg;
    const a = line[i - 1], b = line[i];
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  }
  // Punkt auf die Route projizieren (lokal um den letzten Index suchen, sonst überall)
  function project(p) {
    const cosLat = Math.cos(toRad(p[1])), M = 111320;
    let best = null;
    const scan = (lo, hi) => {
      for (let i = Math.max(1, lo); i < Math.min(line.length, hi); i++) {
        const a = line[i - 1], b = line[i];
        const ax = (a[0] - p[0]) * cosLat * M, ay = (a[1] - p[1]) * M, bx = (b[0] - p[0]) * cosLat * M, by = (b[1] - p[1]) * M;
        const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy || 1e-9;
        let t = -(ax * dx + ay * dy) / L2; t = Math.max(0, Math.min(1, t));
        const qx = ax + t * dx, qy = ay + t * dy, off = Math.hypot(qx, qy);
        if (!best || off < best.off) best = { i, off, d: cum[i - 1] + t * (cum[i] - cum[i - 1]) };
      }
    };
    scan(idx - 10, idx + 80);
    if (!best || best.off > OFF_ROUTE_M) scan(1, line.length);
    return best;
  }

  function instr(s) {
    if (!s) return 'Ziel';
    if (s.kind === 'lift') return `${s.label} nehmen`;
    if (s.kind === 'walk') return 'Zu Fuß weiter';
    if (s.kind === 'connection') return s.name ? `Verbindungsweg ${s.name}` : 'Verbindungsweg nehmen';
    return (s.name ? `Piste ${s.name}` : 'Piste') + ` (${DIFF_TXT[s.diff ?? 1]})`;
  }
  function icon(s) { return !s ? '🏁' : s.kind === 'lift' ? '🚡' : s.kind === 'walk' ? '🚶' : '⛷️'; }
  function say(t) {
    if (muted || !('speechSynthesis' in window)) return;
    const u = new SpeechSynthesisUtterance(t); u.lang = 'de-DE'; u.rate = 1.0;
    speechSynthesis.cancel(); speechSynthesis.speak(u);
  }
  const roundDist = m => m >= 1000 ? (Math.round(m / 100) / 10).toString().replace('.', ',') + ' km' : (m >= 100 ? Math.round(m / 50) * 50 : Math.max(10, Math.round(m / 10) * 10)) + ' m';

  function start(route, simulate) {
    R = route; sim = !!simulate; active = true; tracking = true; announced = new Set(); offCount = 0; idx = 0; k = -1; d = 0;
    // Linie mit kumulierter Länge, Startdistanz je Kante
    line = []; cum = []; const edgeStart = [];
    route.edges.forEach(e => {
      const c = edgeCoords(e);
      edgeStart.push(line.length ? cum[cum.length - 1] : 0);
      c.forEach((p, j) => {
        if (line.length && j === 0) return;
        if (line.length) cum.push(cum[cum.length - 1] + SkiGraph.dist(line[line.length - 1], p)); else cum.push(0);
        line.push(p);
      });
    });
    total = cum[cum.length - 1];
    steps = route.steps.map((s, i) => Object.assign({}, s, { startDist: i === 0 ? 0 : edgeStart[s.e0] ?? 0 }));
    steps.forEach((s, i) => { s.endDist = i + 1 < steps.length ? steps[i + 1].startDist : total; });

    map.stop();
    dimOthers(true);
    document.body.classList.add('navigating');
    $('nav').classList.remove('hidden'); $('navRecenter').classList.add('hidden');
    $('navMute').textContent = muted ? '🔇' : '🔊';
    map.getSource('alts').setData({ type: 'FeatureCollection', features: [] });
    if (!marker) {
      const el = document.createElement('div'); el.className = 'nav-me';
      el.innerHTML = '<svg viewBox="0 0 48 48" width="48" height="48"><circle cx="24" cy="24" r="21" fill="#fff" opacity=".95"/><path d="M24 7 L37 37 L24 30 L11 37 Z" fill="#1a73e8" stroke="#fff" stroke-width="1.5" stroke-linejoin="round"/></svg>';
      marker = new maplibregl.Marker({ element: el, rotationAlignment: 'map', pitchAlignment: 'viewport' });
    }
    marker.setLngLat(line[0]).addTo(map);
    if (typeof meMarker !== 'undefined' && meMarker) meMarker.getElement().style.display = 'none';
    if (!is3d) set3d(true);
    if ('wakeLock' in navigator) navigator.wakeLock.request('screen').then(w => { wake = w; }).catch(() => {});
    if (sim) { simD = 0; clearInterval(simTimer); simTimer = setInterval(simTick, 200); update(line[0]); }
    else update(me || line[0]);
    say(`Route gestartet. ${instr(steps[0])}.`);
  }

  // Vorschau: fährt die Route in 30-facher Geschwindigkeit ab
  function simTick() {
    const s = steps.find(x => simD >= x.startDist && simD < x.endDist) || steps[steps.length - 1];
    const v = (s.endDist - s.startDist) / Math.max(1, s.time);
    simD += v * 0.2 * 30;
    if (simD >= total) { simD = total; clearInterval(simTimer); }
    update(pointAt(simD));
  }

  function onPosition(p) { if (active && !sim) update(p); }

  function update(p) {
    lastPos = p;
    const pr = project(p);
    if (!pr) return;
    idx = pr.i;
    if (pr.off > OFF_ROUTE_M && !sim) {
      if (++offCount >= 3) return reroute(p);
    } else offCount = 0;
    d = Math.max(sim ? 0 : d - 30, pr.d); // nicht zurückspringen durch GPS-Zittern
    let nk = 0; for (let i = 0; i < steps.length; i++) if (steps[i].startDist <= d + 5) nk = i;
    const cur = steps[nk], next = steps[nk + 1], then = steps[nk + 2];
    const toNext = (next ? next.startDist : total) - d;

    // Anzeige oben
    if (cur.kind === 'lift' && d < cur.endDist - 10) {
      const left = cur.time * (cur.endDist - d) / Math.max(1, cur.endDist - cur.startDist);
      $('navIcon').textContent = '🚡';
      $('navDist').textContent = `${cur.down ? 'Talstation' : 'Bergstation'} in ${fmtMin(left)}`;
      $('navText').textContent = cur.label;
    } else {
      $('navIcon').textContent = icon(next);
      $('navDist').textContent = roundDist(toNext);
      $('navText').textContent = next ? instr(next) : 'Ziel erreicht';
    }
    const thenStep = cur.kind === 'lift' ? next : then;
    $('navThen').classList.toggle('hidden', !thenStep);
    if (thenStep) $('navThen').textContent = 'Dann: ' + instr(thenStep);

    // Restzeit / Ankunft
    let rem = 0; for (const s of steps) { if (d <= s.startDist) rem += s.time; else if (d < s.endDist) rem += s.time * (s.endDist - d) / Math.max(1, s.endDist - s.startDist); }
    const eta = new Date(Date.now() + rem * 1000);
    $('navEta').textContent = fmtMin(rem);
    $('navRemain').textContent = `${fmtLen(Math.max(0, total - d))} · Ankunft ${eta.getHours()}:${String(eta.getMinutes()).padStart(2, '0')}`;

    // Ansagen
    if (nk !== k) {
      k = nk;
      if (next) say(cur.kind === 'lift' ? `${cur.label}. Danach ${instr(next)}.` : `${instr(cur)}. Dann in ${roundDist(toNext)} ${instr(next)}.`);
    }
    if (next && toNext < ANNOUNCE_M && toNext > 20 && !announced.has(nk) && cur.kind !== 'lift') { announced.add(nk); say(`In ${roundDist(toNext)}: ${instr(next)}.`); }
    if (!next && toNext < 25 && !announced.has('end')) { announced.add('end'); say('Du hast dein Ziel erreicht.'); }

    // Kamera wie Auto-Navi: Blick in Fahrtrichtung, Position im unteren Drittel
    const ahead = pointAt(d + 40), here = pointAt(d);
    const br = SkiGraph.dist(here, ahead) > 3 ? bearing(here, ahead) : lastBearing;
    lastBearing = br;
    marker.setLngLat(sim ? here : p).setRotation(br);
    camTarget = { center: sim ? here : p, bearing: br, pitch: 60, zoom: cur.kind === 'lift' ? 15.2 : 16.3 };
    if (tracking) startCam();
  }

  // Weiche Kamerafahrt mit jumpTo pro Frame (easeTo-Ketten frieren die Geländehöhe ein → Kamera im Berg)
  let camTarget = null, camRaf = null;
  const angDiff = (a, b) => ((b - a + 540) % 360) - 180;
  function startCam() {
    if (camRaf) return;
    map.setPadding({ top: Math.round(innerHeight * 0.32), bottom: 40, left: 0, right: 0 });
    const step = () => {
      camRaf = null;
      if (!active || !tracking || !camTarget) return;
      // MapLibre 4 lässt nach abgebrochenen Animationen die Geländehöhe eingefroren → Kamera landet im Berg
      if (map._elevationFreeze) map._elevationFreeze = false;
      const c = map.getCenter(), t = camTarget, f = 0.12;
      const nb = map.getBearing() + angDiff(map.getBearing(), t.bearing) * f;
      map.jumpTo({ center: [c.lng + (t.center[0] - c.lng) * f, c.lat + (t.center[1] - c.lat) * f], bearing: nb, pitch: map.getPitch() + (t.pitch - map.getPitch()) * f, zoom: map.getZoom() + (t.zoom - map.getZoom()) * f });
      camRaf = requestAnimationFrame(step);
    };
    camRaf = requestAnimationFrame(step);
  }

  function reroute(p) {
    offCount = 0;
    say('Route wird neu berechnet.');
    const nb = SkiGraph.nearestNode(G, R.edges.length ? G.nodes[R.edges[R.edges.length - 1].to] : p);
    const na = SkiGraph.nearestNode(G, p);
    if (!na || !nb) return;
    const opt = state.alts[state.sel] || { maxDiff: 3 };
    const r = SkiGraph.route(G, na[0], nb[0], opt.maxDiff, opt);
    if (!r) { toast('Keine neue Route gefunden'); return; }
    map.getSource('route').setData({ type: 'FeatureCollection', features: r.edges.map(e => ({ type: 'Feature', properties: { color: e.kind === 'lift' ? '#ffffff' : e.kind === 'walk' ? '#c39bd3' : (e.diff === 1 ? '#6ea8ff' : COLORS[e.diff] || '#1e6ff0') }, geometry: { type: 'LineString', coordinates: edgeCoords(e) } })) });
    start(r, false);
  }

  // Während der Navigation: übrige Pisten/Lifte blasser, Route sticht heraus
  function dimOthers(on) {
    map.setPaintProperty('pistes', 'line-opacity', on ? 0.4 : 0.95);
    map.setPaintProperty('lifts', 'line-opacity', on ? 0.4 : 1);
    map.setPaintProperty('piste-areas', 'fill-opacity', on ? 0.08 : 0.18);
  }

  function stop() {
    active = false; clearInterval(simTimer);
    if (wake) { wake.release().catch(() => {}); wake = null; }
    if ('speechSynthesis' in window) speechSynthesis.cancel();
    if (marker) marker.remove();
    if (typeof meMarker !== 'undefined' && meMarker) meMarker.getElement().style.display = '';
    document.body.classList.remove('navigating');
    $('nav').classList.add('hidden');
    if (camRaf) { cancelAnimationFrame(camRaf); camRaf = null; }
    dimOthers(false);
    map.setPadding({ top: 0, bottom: 0, left: 0, right: 0 });
    renderRoute(true);
  }

  $('navExit').onclick = stop;
  $('navMute').onclick = () => { muted = !muted; localStorage.setItem('skinavi.mute', muted ? '1' : '0'); $('navMute').textContent = muted ? '🔇' : '🔊'; if (muted) speechSynthesis.cancel(); };
  $('navRecenter').onclick = () => { tracking = true; $('navRecenter').classList.add('hidden'); if (lastPos) update(lastPos); startCam(); };
  map.on('dragstart', () => { if (active) { tracking = false; $('navRecenter').classList.remove('hidden'); } });
  document.addEventListener('visibilitychange', () => { if (active && document.visibilityState === 'visible' && 'wakeLock' in navigator) navigator.wakeLock.request('screen').then(w => { wake = w; }).catch(() => {}); });

  return { start, stop, onPosition, get active() { return active; } };
})();
