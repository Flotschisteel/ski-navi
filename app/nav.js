'use strict';
// SkiNavi Navigationsmodus wie Auto-Navi: mitdrehende 3D-Karte, Abbiege-Pfeil oben, Restzeit unten, Sprachansagen
const Nav = (() => {
  const DIFF_TXT = ['Anfänger', 'blau', 'rot', 'schwarz', 'Skiroute'];
  const OFF_ROUTE_M = 60;     // weiter weg = neu berechnen
  const SNAP_M = 30;          // so nah an der Route: Symbol auf die Piste setzen
  const ANNOUNCE_M = 150;     // Vorankündigung
  const SIM_SPEED = 30;       // Vorschau: 30-fach
  let R = null, line = [], cum = [], steps = [], events = [], total = 0;
  let d = 0, idx = 0, k = -1, active = false, sim = false, simTimer = null, simD = 0, arrived = false;
  let tracking = true, muted = localStorage.getItem('skinavi.mute') === '1', announced = new Set();
  let marker = null, wake = null, offCount = 0, lastPos = null, lastBearing = 0;

  const toRad = x => x * Math.PI / 180;
  const angDiff = (a, b) => ((b - a + 540) % 360) - 180;
  function bearing(a, b) {
    const y = Math.sin(toRad(b[0] - a[0])) * Math.cos(toRad(b[1]));
    const x = Math.cos(toRad(a[1])) * Math.sin(toRad(b[1])) - Math.sin(toRad(a[1])) * Math.cos(toRad(b[1])) * Math.cos(toRad(b[0] - a[0]));
    return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
  }
  function pointAt(dist) {
    dist = Math.max(0, Math.min(total, dist));
    // binäre Suche statt von vorne zählen (Bus-/Fußwege haben tausende Punkte, das läuft 60× pro Sekunde)
    let lo = 1, hi = cum.length - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (cum[m] < dist) lo = m + 1; else hi = m; }
    const i = lo;
    const seg = cum[i] - cum[i - 1] || 1, t = (dist - cum[i - 1]) / seg;
    const a = line[i - 1], b = line[i];
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  }
  const dirAt = (dist, back, fwd) => bearing(pointAt(dist - back), pointAt(dist + fwd));
  // Punkt auf die Route projizieren (lokal um den letzten Index suchen, sonst überall)
  // Position auf die Route legen. Nicht nur „nächster Punkt“: Fahrtrichtung (GPS-Kurs) und bisheriger Fortschritt zählen mit,
  // damit z. B. im Lift nicht die Piste darunter gewählt wird (Lift bergauf, Piste bergab = entgegengesetzte Richtung).
  function project(p, fx) {
    const cosLat = Math.cos(toRad(p[1])), M = 111320;
    const hd = fx && fx.heading != null && !isNaN(fx.heading) && fx.speed > 1.2 ? fx.heading : null;
    const cs_ = steps && steps[Math.max(0, k)], ride = cs_ && cs_.kind === 'lift' && d < cs_.endDist - 30 ? cs_ : null; // im Lift: nicht auf spätere Teile springen
    let best = null;
    const scan = (lo, hi) => {
      for (let i = Math.max(1, lo); i < Math.min(line.length, hi); i++) {
        const a = line[i - 1], b = line[i];
        const ax = (a[0] - p[0]) * cosLat * M, ay = (a[1] - p[1]) * M, bx = (b[0] - p[0]) * cosLat * M, by = (b[1] - p[1]) * M;
        const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy || 1e-9;
        let t = -(ax * dx + ay * dy) / L2; t = Math.max(0, Math.min(1, t));
        const qx = ax + t * dx, qy = ay + t * dy, off = Math.hypot(qx, qy);
        const cd = cum[i - 1] + t * (cum[i] - cum[i - 1]);
        let cost = off;
        if (hd != null && L2 > 25) { const sb = (Math.atan2(dx, dy) * 180 / Math.PI + 360) % 360, df = Math.abs(((hd - sb + 540) % 360) - 180); if (df > 70) cost += 35 + (df - 70) * 0.4; }
        if (!sim) { if (cd < d - 40) cost += 40; if (cd > d + 400) cost += (cd - d - 400) * 0.05; if (ride && cd > ride.endDist + 30) cost += 80; }
        if (!best || cost < best.cost) best = { i, off, d: cd, cost };
      }
    };
    scan(idx - 10, idx + 80);
    if (!best || best.off > OFF_ROUTE_M) scan(1, line.length);
    return best;
  }

  // ---------- Anweisungen wie bei Google: Richtung + Ziel ----------
  const WALK_TURN = {
    left: { w: 'Links', s: 'links abbiegen', a: -90 }, right: { w: 'Rechts', s: 'rechts abbiegen', a: 90 },
    'slight left': { w: 'Leicht links', s: 'leicht links', a: -35 }, 'slight right': { w: 'Leicht rechts', s: 'leicht rechts', a: 35 },
    'sharp left': { w: 'Scharf links', s: 'scharf links', a: -140 }, 'sharp right': { w: 'Scharf rechts', s: 'scharf rechts', a: 140 },
    uturn: { w: 'Wenden', s: 'umdrehen', a: 180 }, straight: { w: 'Geradeaus', s: 'geradeaus', a: 0 }
  };
  function turnWord(t) {
    const a = Math.abs(t), side = t > 0 ? 'rechts' : 'links';
    if (a < 22) return { w: 'Geradeaus', s: 'geradeaus' };
    if (a < 55) return { w: `Leicht ${side}`, s: `leicht ${side}` };
    if (a < 130) return { w: side === 'rechts' ? 'Rechts' : 'Links', s: `${side} abbiegen` };
    return { w: `Scharf ${side}`, s: `scharf ${side}` };
  }
  function target(s) {
    if (s.kind === 'lift' || s.kind === 'bus') return s.label;
    if (s.kind === 'walk') return s.approach ? s.label : 'zu Fuß weiter';
    if (s.kind === 'connection') return s.label;
    return /^Skiroute/.test(s.label) ? s.label : `${s.label} (${DIFF_TXT[s.diff ?? 1]})`;
  }
  // Text für Banner (kurz) und Sprache (ganzer Satz)
  function instr(ev) {
    if (!ev) return { text: 'Ziel', say: 'Ziel' };
    if (ev.type === 'end') return { text: 'Ziel erreicht', say: 'dein Ziel erreicht' };
    if (ev.type === 'walkturn') {
      const W = WALK_TURN[ev.mod] || WALK_TURN.straight, nm = ev.name ? ` in ${ev.name}` : '';
      if (ev.kind === 'roundabout' || ev.kind === 'rotary') return { text: `Im Kreisverkehr${nm}`, say: `im Kreisverkehr weiter${nm}` };
      return { text: nm ? `${W.w}${nm}` : (/^(Links|Rechts)$/.test(W.w) ? `${W.w} abbiegen` : W.w), say: `${W.s}${nm}` };
    }
    if (ev.type === 'fork') {
      const side = ev.turn > 0 ? 'rechts' : 'links';
      return { text: `${side === 'rechts' ? 'Rechts' : 'Links'} halten · ${target(ev.step)}`, say: `${side} halten, weiter auf ${target(ev.step)}` };
    }
    const s = ev.step;
    if (s.kind === 'bus') return { text: `${s.label} · ${s.depTxt}`, say: `an der Haltestelle ${s.board} ${s.label} nehmen, Abfahrt ${s.depTxt.replace(':', ' Uhr ')}` };
    if (s.kind === 'lift') {
      const tw = Math.abs(ev.turn) >= 40 ? turnWord(ev.turn).s + ' zum ' : '';
      return { text: `${s.label}${s.down ? '' : ' nehmen'}`, say: `${tw}${s.label} nehmen` };
    }
    if (ev.prevLift) return { text: `Ausstieg: ${target(s)}`, say: `nach dem Ausstieg ${target(s)}` };
    if (s.kind === 'walk' && s.approach) return { text: s.label, say: s.label.replace(/^Zu/, 'zu') };
    if (s.kind === 'walk') return { text: 'Zu Fuß weiter', say: 'zu Fuß weiter' };
    const tw = turnWord(ev.turn);
    if (tw.s === 'geradeaus') return { text: `Weiter auf ${target(s)}`, say: `geradeaus weiter auf ${target(s)}` };
    return { text: `${tw.w} auf ${target(s)}`, say: `${tw.s} auf ${target(s)}` };
  }
  // Pfeil-Symbol wie im Auto-Navi
  function arrowSvg(ev) {
    if (!ev || ev.type === 'end') return '<svg viewBox="0 0 48 48"><path d="M14 42 V8" stroke="#fff" stroke-width="4" stroke-linecap="round"/><path d="M14 8 H36 L31 15 L36 22 H14" fill="#fff"/></svg>';
    if (ev.type === 'step' && ev.step.kind === 'bus') return '<svg viewBox="0 0 48 48"><rect x="10" y="6" width="28" height="30" rx="5" fill="#fff"/><rect x="14" y="11" width="20" height="10" rx="2" fill="#6a1b9a"/><circle cx="16" cy="29" r="2.5" fill="#6a1b9a"/><circle cx="32" cy="29" r="2.5" fill="#6a1b9a"/><path d="M15 36v5M33 36v5" stroke="#fff" stroke-width="4" stroke-linecap="round"/></svg>';
    if (ev.type === 'step' && ev.step.kind === 'lift') return '<svg viewBox="0 0 48 48"><path d="M4 12 L44 4" stroke="#fff" stroke-width="3"/><path d="M24 8 V18" stroke="#fff" stroke-width="3"/><rect x="13" y="18" width="22" height="18" rx="5" fill="#fff"/><rect x="17" y="22" width="6" height="6" rx="1" fill="#0d47a1"/><rect x="25" y="22" width="6" height="6" rx="1" fill="#0d47a1"/></svg>';
    let t = ev.type === 'fork' ? Math.sign(ev.turn) * 35 : ev.type === 'walkturn' ? (WALK_TURN[ev.mod] || WALK_TURN.straight).a : ev.turn;
    if (ev.type === 'step' && ev.prevLift) t = 0;
    t = Math.max(-150, Math.min(150, t));
    const L = 15, x2 = 24 + L * Math.sin(toRad(t)), y2 = 22 - L * Math.cos(toRad(t));
    const hx = x2 + 7 * Math.sin(toRad(t)), hy = y2 - 7 * Math.cos(toRad(t));
    const p1x = x2 + 7 * Math.cos(toRad(t)), p1y = y2 + 7 * Math.sin(toRad(t)), p2x = x2 - 7 * Math.cos(toRad(t)), p2y = y2 - 7 * Math.sin(toRad(t));
    const ghost = ev.type === 'fork' ? `<path d="M24 44 V22 L${24 - L * Math.sin(toRad(t))} ${22 - L * Math.cos(toRad(t))}" stroke="#ffffff66" stroke-width="5" fill="none" stroke-linecap="round" stroke-linejoin="round"/>` : '';
    return `<svg viewBox="0 0 48 48">${ghost}<path d="M24 44 V22 L${x2.toFixed(1)} ${y2.toFixed(1)}" stroke="#fff" stroke-width="6" fill="none" stroke-linecap="round" stroke-linejoin="round"/><path d="M${hx.toFixed(1)} ${hy.toFixed(1)} L${p1x.toFixed(1)} ${p1y.toFixed(1)} L${p2x.toFixed(1)} ${p2y.toFixed(1)} Z" fill="#fff"/></svg>`;
  }


  // Beste verfügbare deutsche Stimme: Premium/Erweitert (iOS-Download) > Siri/Neural/Google > Rest
  let voiceCache = null;
  function bestVoice() {
    if (voiceCache) return voiceCache;
    if (!('speechSynthesis' in window)) return null;
    const want = localStorage.getItem('skinavi.voice');
    const L = I18N.speech, inLang = v => new RegExp('^' + L + '([-_]|$)', 'i').test(v.lang);
    if (want) { const v = speechSynthesis.getVoices().find(x => x.voiceURI === want); if (v && inLang(v)) return (voiceCache = v); }
    const vs = speechSynthesis.getVoices().filter(inLang);
    if (!vs.length) return null;
    // Spaß-/Effektstimmen (iPhone hat davon viele auf Englisch) klingen wie Kauderwelsch → nie automatisch wählen
    const FUN = /\b(albert|bad news|bahh|bells|boing|bubbles|cellos|good news|jester|organ|superstar|trinoids|whisper|wobble|zarvox|junior|ralph|fred|kathy|eddy|flo|grandma|grandpa|reed|rocko|sandy|shelley|novelty|eloquence)\b/i;
    const score = v => {
      const n = v.name + ' ' + (v.voiceURI || '');
      let p = 0;
      if (FUN.test(n)) p -= 500;
      if (/premium/i.test(n)) p += 100;
      if (/enhanced|erweitert/i.test(n)) p += 80;
      if (/siri/i.test(n)) p += 60;
      if (/neural|natural|online|google/i.test(n)) p += 50;
      if (/compact/i.test(n)) p -= 20;
      if (v.lang.replace('_', '-').toLowerCase() === I18N.speechLocale.toLowerCase()) p += 12; // en-GB vor en-US/en-IN …
      if (/^(de-(DE|AT)|en-(GB|US|IE|AU)|nl-(NL|BE))/i.test(v.lang.replace('_', '-'))) p += 5;
      if (/anna|helena|petra|markus|yannick|viktor|katja|conrad|serena|daniel|samantha|ava|xander|claire|ellen|kate|oliver|arthur|martha|karen|moira|tessa|zoe|evan|nathan|noelle|fiona|joelle|tom|susan|allison/i.test(n)) p += 10;
      if (v.localService === false) p -= 3;
      return p;
    };
    voiceCache = vs.sort((a, b) => score(b) - score(a))[0];
    return voiceCache;
  }
  if ('speechSynthesis' in window) speechSynthesis.addEventListener?.('voiceschanged', () => { voiceCache = null; });
  // Letzte Ansage merken: Vorschau fährt jeden Abschnitt genau so lang, wie die Ansage dauert
  let talk = { t0: 0, est: 0, done: true, len: 1, started: true };
  // Sprechgeschwindigkeit (Zeichen/s) wird an der echten Stimme gelernt
  const cps = () => +(localStorage.getItem('skinavi.cps') || 13.5) * +(localStorage.getItem('skinavi.rate') || 1) / +(localStorage.getItem('skinavi.cpsRate') || localStorage.getItem('skinavi.rate') || 1);
  const estSpeech = t => Math.max(1.2, t.length / cps()); // Sekunden
  // ---------- KI-Stimme (Google über eigenen Server), sonst Systemstimme ----------
  const AI = { ok: null, audio: new Audio(), cache: new Map() };
  AI.audio.preload = 'auto'; AI.audio.setAttribute('playsinline', '');
  const aiOn = () => localStorage.getItem('skinavi.ai') !== '0' && AI.ok !== false && navigator.onLine !== false;
  function aiClip(t) {
    const rate = +(localStorage.getItem('skinavi.rate') || 1), key = I18N.lang + '|' + rate + '|' + t;
    if (AI.cache.has(key)) return AI.cache.get(key);
    const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), 3500);
    const p = fetch('/api/tts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: t, lang: I18N.lang, rate }), signal: ctl.signal })
      .then(async r => {
        if (r.status === 503 || r.status === 403 || r.status === 404 || r.status === 405) { AI.ok = false; return null; }
        if (!r.ok || !/audio/.test(r.headers.get('Content-Type') || '')) return null;
        AI.ok = true; return URL.createObjectURL(await r.blob());
      }).catch(() => null).finally(() => clearTimeout(to));
    AI.cache.set(key, p); p.then(u => { if (!u) AI.cache.delete(key); });
    return p;
  }
  function sayAI(t, tk, fin, fallback) {
    if ('speechSynthesis' in window) speechSynthesis.cancel();
    const a = AI.audio; a.pause();
    aiClip(t).then(url => {
      if (talk !== tk || tk.done) return;
      if (!url) return fallback();
      tk.real = true;
      a.onloadedmetadata = () => { if (isFinite(a.duration) && a.duration > 0.3) tk.est = a.duration; };
      a.onplaying = () => { if (!tk.started) { tk.t0 = performance.now(); tk.started = true; } };
      a.onended = () => { if (talk === tk) fin(); };
      a.onerror = () => { if (talk === tk && !tk.started) fallback(); };
      a.src = url; a.play().catch(() => { if (talk === tk && !tk.started) fallback(); });
    });
  }
  // iPhone spielt Ton nur nach einem Tipp: beim Tippen auf Start/Vorschau kurz „stumm“ abspielen
  const SILENT = 'data:audio/wav;base64,UklGRsQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YaAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
  // iPhone: Sprachausgabe muss einmal direkt im Tippen starten, sonst bleibt sie stumm.
  // Darum bei jedem Start-Tipp sofort eine leise Mini-Ansage + stummer Ton (Audio für KI-Stimme)
  let unlockBusy = false;
  function unlock() {
    if (AI.ok !== false) { try { const a = AI.audio; a.src = SILENT; const p = a.play(); if (p) p.catch(() => {}); } catch (e) {} }
    if ('speechSynthesis' in window && !muted) {
      try {
        if (speechSynthesis.paused) speechSynthesis.resume();
        if (!speechSynthesis.speaking && !speechSynthesis.pending) { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; u.lang = I18N.speechLocale; unlockBusy = true; u.onend = u.onerror = () => { unlockBusy = false; }; setTimeout(() => { unlockBusy = false; }, 1500); speechSynthesis.speak(u); }
      } catch (e) {}
    }
  }
  // Ist die KI-Stimme auf dem Server überhaupt eingerichtet? Einmal beim Laden fragen,
  // damit ohne Schlüssel sofort (und noch im Tippen) die iPhone-Stimme spricht
  if (localStorage.getItem('skinavi.ai') !== '0' && location.protocol === 'https:') {
    fetch('/api/tts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"text":""}' })
      .then(r => { if (r.status !== 400) AI.ok = false; }).catch(() => { AI.ok = false; });
  } else AI.ok = false;
  function say(t, onEnd) {
    t = I18N.tr(t);
    REC.ev('say', t);
    const tk = talk = { t0: performance.now(), est: estSpeech(t), done: false, len: Math.max(1, t.length), started: false, bnd: null };
    const fin = () => {
      if (tk.done) return;
      // Stimme meldet „fertig“, ohne je gesprochen zu haben (stumm, blockiert, keine Audio-Ausgabe):
      // dann läuft die Vorschau nach der geschätzten Sprechdauer, statt durchzurasen
      if (tk.real && !tk.started && (performance.now() - tk.t0) / 1000 < tk.est * 0.4) {
        tk.real = false; tk.started = true; tk.t0 = performance.now(); setTimeout(fin, tk.est * 1000); return;
      }
      tk.done = true;
      const dur = (performance.now() - tk.t0) / 1000;
      if (tk.started && tk.real && dur > 0.8 && t.length > 15) { // gelernte Geschwindigkeit nachführen
        const c = t.length / dur, old = +(localStorage.getItem('skinavi.cps') || c);
        localStorage.setItem('skinavi.cps', (old * 0.6 + c * 0.4).toFixed(2)); localStorage.setItem('skinavi.cpsRate', localStorage.getItem('skinavi.rate') || '1');
      }
      if (onEnd) onEnd();
    };
    if (muted) { tk.started = true; setTimeout(fin, tk.est * 1000); return; }
    if (aiOn()) { sayAI(t, tk, fin, () => { if (talk === tk && !tk.done) sysSay(t, tk, fin); }); return; }
    sysSay(t, tk, fin);
  }
  function sysSay(t, tk, fin) {
    if (!('speechSynthesis' in window)) { tk.started = true; setTimeout(fin, tk.est * 1000); return; }
    const u = new SpeechSynthesisUtterance(t); u.lang = I18N.speechLocale; u.rate = +(localStorage.getItem('skinavi.rate') || 1); const v = bestVoice(); if (v) { u.voice = v; u.lang = v.lang; }
    tk.real = true;
    u.onstart = () => { tk.t0 = performance.now(); tk.started = true; };
    u.onboundary = ev => { if (ev.charIndex > 0) tk.bnd = { ci: ev.charIndex, t: performance.now() }; };
    setTimeout(() => { if (!tk.started) { tk.started = true; } }, 1500); // falls „Start“ nie gemeldet wird
    u.onend = fin;
    u.onerror = () => setTimeout(fin, Math.max(0, tk.est * 1000 - (performance.now() - tk.t0))); // ohne Stimme: geschätzte Dauer
    // cancel() direkt vor speak() verschluckt auf dem iPhone manchmal die Ansage → nur wenn nötig
    if ((speechSynthesis.speaking || speechSynthesis.pending) && !unlockBusy) speechSynthesis.cancel();
    if (speechSynthesis.paused) speechSynthesis.resume();
    speechSynthesis.speak(u);
  }
  const speaking = () => !muted && 'speechSynthesis' in window && (speechSynthesis.speaking || speechSynthesis.pending);
  const roundDist = m => m >= 1000 ? (Math.round(m / 100) / 10).toString().replace('.', ',') + ' km' : (m >= 100 ? Math.round(m / 50) * 50 : Math.max(10, Math.round(m / 10) * 10)) + ' m';

  // Abzweigungen innerhalb einer Piste finden: wo eine andere Piste spitz abgeht → „links/rechts halten“
  function findForks(edgeStart) {
    const out = [];
    R.edges.forEach((e, i) => {
      if (i === 0 || (e.kind !== 'piste' && e.kind !== 'connection')) return;
      const prev = R.edges[i - 1];
      if (prev.kind === 'lift') return;
      const n = e.from, at = edgeStart[i];
      const ours = dirAt(at, 0, 30);
      let best = null;
      for (const a of G.edges[n]) {
        if ((a.kind !== 'piste' && a.kind !== 'connection') || a.to === e.to || a.seg === e.seg || a.seg === prev.seg) continue;
        const alt = bearing(G.nodes[n], G.nodes[a.to]);
        const diff = angDiff(alt, ours);
        if (Math.abs(diff) < 70 && (!best || Math.abs(diff) < Math.abs(best))) best = diff;
      }
      if (best != null && Math.abs(best) >= 8) out.push({ type: 'fork', dist: at, turn: best > 0 ? 1 : -1 });
    });
    return out;
  }

  function start(route, simulate, quiet, here) {
    REC.ev('nav', { sim: !!simulate, time: Math.round(route.time), steps: route.steps.map(s => s.label) });
    // Neuberechnung unterwegs: hat man die Karte gerade verschoben, bleibt die Ansicht, wo sie ist
    const free = active && !sim && !simulate && !tracking;
    R = route; sim = !!simulate; active = true; tracking = !free; camLock = 0; camLast = 0; $('nav').classList.toggle('sim', sim); announced = new Set(); offCount = 0; idx = 0; k = -1; d = 0; arrived = false;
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

    // Ereignisse: jeder Wechsel (mit Abbiege-Winkel) + Abzweigungen + Ziel
    events = steps.slice(1).map((s, j) => ({ type: 'step', step: s, dist: s.startDist, prevLift: steps[j].kind === 'lift' || steps[j].kind === 'bus', turn: angDiff(dirAt(s.startDist, 30, 0), dirAt(s.startDist, 0, 40)) }));
    const forks = findForks(edgeStart).filter(f => !events.some(ev => Math.abs(ev.dist - f.dist) < 60));
    forks.forEach(f => { f.step = steps.filter(s => s.startDist <= f.dist + 1).pop(); });
    events = events.concat(forks.filter(f => f.step && f.step.kind !== 'lift')).sort((a, b) => a.dist - b.dist);
    // Abzweigungen dicht hintereinander zusammenlegen
    events = events.filter((ev, i) => !(ev.type === 'fork' && i > 0 && ev.dist - events[i - 1].dist < 60));
    // Fußwege: Abbiegen an Straßen/Gehwegen (vom Fußgänger-Router) als eigene Ansagen
    route.edges.forEach((e, ei) => {
      if (!e.turns || !e.coords) return;
      let acc = 0; const cs = e.coords;
      const cd = cs.map((c, j) => (acc += j ? SkiGraph.dist(cs[j - 1], c) : 0));
      e.turns.forEach(t => {
        let bj = 0, bd = Infinity; cs.forEach((c, j) => { const dd = SkiGraph.dist(c, t.loc); if (dd < bd) { bd = dd; bj = j; } });
        const dist = edgeStart[ei] + cd[bj];
        if (bd < 25 && dist > 15 && !events.some(ev => Math.abs(ev.dist - dist) < 20)) events.push({ type: 'walkturn', dist, mod: t.mod, name: t.name, kind: t.type });
      });
    });
    events.sort((a, b) => a.dist - b.dist);
    events.push({ type: 'end', dist: total });

    if (!free && !held) map.stop();
    dimOthers(true);
    document.body.classList.add('navigating'); buildings3d(false);
    $('nav').classList.remove('hidden'); $('navRecenter').classList.toggle('hidden', !free);
    $('navMute').textContent = muted ? '🔇' : '🔊';
    map.getSource('alts').setData({ type: 'FeatureCollection', features: [] });
    if (!marker) marker = new maplibregl.Marker({ element: skierEl('nav-skier'), rotationAlignment: 'viewport', pitchAlignment: 'viewport' });
    marker.setLngLat(line[0]).addTo(map);
    if (typeof meMarker !== 'undefined' && meMarker) meMarker.getElement().style.display = 'none';
    if (!is3d) set3d(true);
    if ('wakeLock' in navigator) navigator.wakeLock.request('screen').then(w => { wake = w; }).catch(() => {});
    if (simTimer) cancelAnimationFrame(simTimer); simTimer = null;
    const first = instr(events[0]);
    if (sim) { simD = 0; update(line[0]); say(`Vorschau. ${simText(steps[0], events.find(ev => ev.type !== 'end' && ev.dist > steps[0].startDist + 5) || events[events.length - 1]).replace(/^Gehe |^/, '')}`); k = 0; seg = null; simTimer = requestAnimationFrame(simFrame); }
    else { update(here || me || line[0]); if (!quiet) say(`Route gestartet. ${target(steps[0])}.`); }
  }

  function simText(cur, next) {
    const nx = next && next.type !== 'end' ? ` Danach ${instr(next).say}.` : ' Danach bist du am Ziel.';
    if (cur.kind === 'bus') return `${cur.label}. Aussteigen bei ${cur.alight}.${nx}`;
    if (cur.kind === 'lift') return `${cur.label}. Fahrzeit ${fmtMin(cur.time).replace('min', 'Minuten')}.${nx}`;
    if (cur.diff === 4) return `Achtung: ${target(cur)}, nicht präpariert. Nur fahren, wenn sie geöffnet ist.${nx}`;
    return `${target(cur)}, ${roundDist(cur.endDist - cur.startDist)}.${nx}`;
  }
  // Vorschau: jeder Abschnitt (Piste, Lift, Fußweg) dauert genau so lang wie seine Ansage.
  // Der Punkt startet, wenn die Stimme zu sprechen beginnt, folgt dem Sprech-Fortschritt (Wort für Wort)
  // und kommt genau mit dem letzten Wort am Ende des Abschnitts an. Flüssig mit 60 Bildern/s.
  let seg = null;
  function speechProgress(T, now) {
    if (!T.started) return 0;
    const el = (now - T.t0) / 1000;
    let p = el / T.est;
    if (T.bnd) { const c = T.bnd.ci / Math.max(0.25, (T.bnd.t - T.t0) / 1000); p = (T.bnd.ci + c * (now - T.bnd.t) / 1000) / T.len; }
    return Math.min(0.985, Math.max(0, p));
  }
  // Höchsttempo in der Vorschau (m/s): ist die Ansage kurz, fährt der Punkt gleichmäßig mit diesem Tempo weiter
  // statt zu springen; ist sie lang, wird er langsamer und kommt mit dem letzten Wort an.
  const VMAX = { lift: 220, walk: 80, piste: 110, bus: 400 };
  // Vorschau-Tempo (Knopf unten): bei 0,5× und 1× wartet der Punkt auf die Ansage, bei 2× und 4× fährt er durch
  const SPEEDS = [0.5, 1, 1.5, 4]; // Flo 21.12.
  let simF = SPEEDS.includes(+localStorage.getItem('skinavi.simSpeed')) ? +localStorage.getItem('skinavi.simSpeed') : 1;
  const speedTxt = () => String(simF).replace('.', ',') + '×';
  function setSimSpeed(f) {
    if (!SPEEDS.includes(f)) return;
    simF = f; localStorage.setItem('skinavi.simSpeed', f); $('navSpeed').textContent = speedTxt();
    if (seg) { seg.vm = (VMAX[seg.s.kind] || VMAX.piste) * simF; seg.tMin = (seg.L - (simD - seg.d0)) / seg.vm; seg.d0 = simD; seg.L = Math.max(0, seg.s.endDist - simD); seg.ts = performance.now(); }
  }
  function simFrame(ts) {
    simTimer = null;
    if (!active || !sim || arrived) return;
    const s = steps.find(x => simD >= x.startDist - 0.01 && simD < x.endDist) || steps[steps.length - 1];
    const now = performance.now();
    if (!seg || seg.s !== s) {
      const L = Math.max(0, s.endDist - simD), vm = (VMAX[s.kind] || VMAX.piste) * simF;
      const prev = seg; seg = { s, d0: simD, L, T: talk, t0: now, last: prev ? prev.last : now, tMin: L / vm, go: !!prev, ts: now, v: prev ? Math.min(prev.v, vm) : 0, vm };
    }
    const T = seg.T, dt = Math.min(0.1, (now - seg.last) / 1000); seg.last = now;
    // los geht's, sobald die Stimme spricht (spätestens nach 0,45 s – nicht lange stillstehen)
    if (!seg.go && (simF > 1 || T.started || T.done || now - seg.t0 > 450)) { seg.go = true; seg.ts = now; }
    if (seg.go) {
      const el = (now - seg.ts) / 1000;
      let rest = 0;
      if (!T.done && simF <= 1) { const p = speechProgress(T, now); rest = Math.max(0.2, (1 - p) * (T.bnd ? T.len / Math.max(1, T.bnd.ci / Math.max(0.25, (T.bnd.t - T.t0) / 1000)) : T.est)); }
      const tEnd = Math.max(el + rest, seg.tMin), left = seg.L - (simD - seg.d0);
      let v = left / Math.max(0.05, tEnd - el);
      v = Math.min(v, seg.vm * 1.15);
      seg.v += (v - seg.v) * Math.min(1, dt * 6); // weich anpassen, kein Ruckeln
      simD = Math.min(s.endDist, simD + Math.max(seg.v, 2) * dt);
      if (simD >= s.endDist - 0.05) simD = Math.min(total, s.endDist + 0.6);
    }
    update(pointAt(simD));
    if (tracking) camApply(ts || now);
    if (simD < total) simTimer = requestAnimationFrame(simFrame);
  }

  // Live: GPS-Punkt mit Kurs/Tempo/Genauigkeit. Im Lift läuft der Punkt zwischen den (in der Gondel oft seltenen)
  // GPS-Meldungen mit Liftgeschwindigkeit weiter bergauf, statt stehen zu bleiben.
  let fix = null, drTimer = null;
  function onPosition(p, fx) {
    if (!active || sim) return;
    if (fx && fx.acc > 120) return; // sehr ungenauer Punkt (z. B. in der Station): ignorieren
    fix = { t: performance.now(), fx: fx || null };
    update(p, null, fx);
    fix.d = d;
    if (!drTimer) drTimer = setInterval(liftDR, 250);
  }
  function liftDR() {
    if (!active || sim || !fix) { clearInterval(drTimer); drTimer = null; return; }
    const cur = steps[Math.max(0, k)];
    if (!cur || (cur.kind !== 'lift' && cur.kind !== 'bus') || d >= cur.endDist - 5) return;
    if (cur.kind === 'bus' && Date.now() < cur.dep) return; // Bus noch nicht abgefahren
    const v = (cur.endDist - cur.startDist) / (cur.kind === 'bus' ? Math.max(30, (cur.arr - cur.dep) / 1000) : Math.max(30, cur.time - 60)); // Fahrt ohne Wartezeit
    const age = (performance.now() - fix.t) / 1000;
    if (age > 45) return; // lange kein GPS: nicht ins Blaue fahren
    const dEst = Math.min(cur.endDist - 3, fix.d + v * age, fix.d + 400);
    if (dEst > d + 0.5) update(pointAt(dEst), dEst);
  }

  // Text/HTML nur schreiben, wenn er sich ändert: sonst rechnet der Browser 60× pro Sekunde das Layout neu (Ruckeln)
  const domCache = new Map();
  function setTxt(id, v) { if (domCache.get(id + 't') === v) return; domCache.set(id + 't', v); $(id).textContent = v; }
  function setHtml(id, v) { if (domCache.get(id + 'h') === v) return; domCache.set(id + 'h', v); $(id).innerHTML = v; }
  function update(p, dForce, fx) {
    lastPos = p;
    const pr = dForce != null ? { i: idx, off: 0, d: dForce } : project(p, fx);
    if (!pr) return;
    if (dForce == null) idx = pr.i;
    const curK = steps[Math.max(0, k)];
    // an der Bergstation (letzte 80 m) zählt man nicht mehr als „im Lift“ → Verfahren nach dem Ausstieg wird erkannt
    const onWalk = curK && curK.kind === 'walk', onLift = curK && (curK.kind === 'lift' || curK.kind === 'bus') && !(curK.kind === 'lift' && curK.endDist != null && (d >= curK.endDist - 80 || d <= curK.startDist + 60));
    if (marker) marker.getElement().classList.toggle('walking', !!onWalk);
    // Sitzt man in einem anderen Lift als geplant: nach 2 Messungen ab dessen Bergstation neu planen
    if (!sim && dForce == null && pr.off > (onLift ? 80 : 15)) {
      let L = liftAt(p, fx);
      if (L && L.off + 10 >= pr.off) L = null; // Route passt besser als der fremde Lift
      if (L && (++liftCount >= 2 || pr.off > 150)) { liftCount = 0; return rerouteFromLift(L, p); }
      if (L) return; // erst die zweite Messung abwarten, nicht vorher normal neu berechnen
      if (!L) liftCount = 0;
    } else if (dForce == null) liftCount = 0;
    // im Lift nie neu berechnen (GPS in der Gondel springt), zu Fuß im Ort großzügig
    if (!sim && !onLift && dForce == null && pr.off > (onWalk ? 120 : OFF_ROUTE_M) && !(fx && fx.acc > 60 && pr.off < 2 * OFF_ROUTE_M)) {
      // verfahren: schnell neu rechnen (2 Messungen, bei weit daneben sofort), aber höchstens alle 8 s
      if ((++offCount >= 2 || pr.off > 150) && performance.now() - lastReroute > 8000) return reroute(p);
    } else if (dForce == null) offCount = 0;
    // Einstieg in den Lift früh erkennen: an der Talstation und es geht in Liftrichtung voran → sofort Liftabschnitt
    if (!sim && fx && fx.speed > 2) {
      const nl = steps.find(s => s.kind === 'lift' && s.startDist > d - 20 && s.startDist < d + 120);
      if (nl && Math.abs(pr.d - nl.startDist) < 90 && pr.d >= nl.startDist - 25) pr.d = Math.max(pr.d, nl.startDist + 6);
    }
    d = Math.max(sim ? 0 : d - 30, pr.d); // nicht zurückspringen durch GPS-Zittern
    let nk = 0; for (let i = 0; i < steps.length; i++) if (steps[i].startDist <= d + 5) nk = i;
    const cur = steps[nk];
    const ei = events.findIndex(ev => ev.dist > d + 5);
    const next = events[ei >= 0 ? ei : events.length - 1], then = ei >= 0 ? events[ei + 1] : null;
    const toNext = Math.max(0, next.dist - d);

    // Banner oben
    const nav = $('navTop');
    if (cur.kind === 'bus' && d < cur.endDist - 10) {
      const wait = (cur.dep - Date.now()) / 1000, left = wait > 30 ? 0 : cur.time * (cur.endDist - d) / Math.max(1, cur.endDist - cur.startDist);
      setHtml('navIcon', arrowSvg({ type: 'step', step: cur }));
      setTxt('navDist', !sim && wait > 30 ? `Abfahrt ${cur.depTxt} · in ${fmtMin(wait)}` : `Aussteigen in ${fmtMin(left)}`); $('navDist').classList.add('long');
      setTxt('navText', `${cur.label} · bis ${cur.alight}`);
      nav.classList.add('lift');
    } else if (cur.kind === 'lift' && d < cur.endDist - 10) {
      const left = cur.time * (cur.endDist - d) / Math.max(1, cur.endDist - cur.startDist);
      setHtml('navIcon', arrowSvg({ type: 'step', step: cur }));
      setTxt('navDist', `${cur.down ? 'Talstation' : 'Bergstation'} in ${fmtMin(left)}`); $('navDist').classList.add('long');
      setTxt('navText', cur.label);
      nav.classList.add('lift');
    } else {
      nav.classList.remove('lift');
      setHtml('navIcon', arrowSvg(next));
      setTxt('navDist', next.type === 'end' && toNext < 25 ? '' : roundDist(toNext)); $('navDist').classList.remove('long');
      setTxt('navText', instr(next).text);
    }
    const thenEv = (cur.kind === 'lift' || cur.kind === 'bus') && d < cur.endDist - 10 ? next : then;
    $('navThen').classList.toggle('hidden', !thenEv || thenEv.type === 'end' && cur.kind !== 'lift' && cur.kind !== 'bus');
    if (thenEv) setHtml('navThen', `<span class="mini">${arrowSvg(thenEv)}</span> Dann: ${esc(instr(thenEv).text)}`);

    // Restzeit / Ankunft
    let rem = 0; for (const s of steps) { if (d <= s.startDist) rem += s.time; else if (d < s.endDist) rem += s.time * (s.endDist - d) / Math.max(1, s.endDist - s.startDist); }
    const eta = new Date(Date.now() + rem * 1000);
    setTxt('navEta', rem < 30 ? 'Gleich da' : fmtMin(rem));
    setTxt('navRemain', `${fmtLen(Math.max(0, total - d))} · Ankunft ${eta.getHours()}:${String(eta.getMinutes()).padStart(2, '0')}`);

    // Ansagen
    if (nk !== k && sim) {
      k = nk;
      if (nk > 0) say(simText(cur, next));
    } else if (nk !== k) {
      k = nk;
      if (cur.diff === 4) {
        const rk = cur.risk;
        say(`Achtung: ${target(cur)}, nicht präpariert${rk ? `, steilste Stelle ${rk.slope} Grad` : ''}. Nur fahren, wenn sie geöffnet ist.`);
      } else if (nk > 0) {
        if (cur.kind === 'bus') say(`${cur.label}. Aussteigen bei ${cur.alight}, Ankunft ${cur.arrTxt.replace(':', ' Uhr ')}.`);
        else if (cur.kind === 'lift') say(`${cur.label}. Fahrzeit ${fmtMin(cur.time).replace('min', 'Minuten')}. Danach ${instr(next).say}.`);
        else if (next.type !== 'end' && toNext > ANNOUNCE_M) say(`${target(cur)}. In ${roundDist(toNext)} ${instr(next).say}.`);
      }
    }
    const key = next.type + '@' + Math.round(next.dist);
    if (!sim && next.type !== 'end' && toNext < (next.type === 'walkturn' ? 45 : ANNOUNCE_M) && toNext > (next.type === 'walkturn' ? 5 : 15) && !announced.has(key) && !((cur.kind === 'lift' || cur.kind === 'bus') && d < cur.endDist - 10)) {
      announced.add(key); say(`In ${roundDist(toNext)} ${instr(next).say}.`);
    }
    if (next.type === 'end' && (sim ? d >= total - 1 : toNext < 25) && !arrived) {
      arrived = true; say('Du hast dein Ziel erreicht.'); if (!sim) USE.x('end', 'angekommen');
      setTxt('navEta', 'Ziel erreicht');
    }

    // Symbol auf der Piste (wie Auto auf der Straße), Blick in Fahrtrichtung
    const here = pointAt(d), la = sim && seg ? Math.max(45, Math.min(160, seg.v * 0.9)) : 40;
    const ahead = pointAt(d + la), behind = pointAt(Math.max(0, d - la * 0.4));
    const br = SkiGraph.dist(behind, ahead) > 3 ? bearing(behind, ahead) : lastBearing;
    lastBearing = br;
    const pos = sim || pr.off <= SNAP_M ? here : p;
    marker.setLngLat(pos);
    // In der Gondel/im Sessel: Punkt fährt in Seilhöhe mit, nicht am Boden
    liftAir = null;
    if (cur.kind === 'lift' && typeof cableDh === 'function') {
      const e = R.edges[cur.e0], L = cur.endDist - cur.startDist;
      if (e && e.seg != null) { const m = Math.max(0, Math.min(L, d - cur.startDist)); liftAir = { ll: pos, dh: cableDh(e.seg, e.down ? L - m : m) }; }
    }
    airOffset();
    camTarget = { center: pos, bearing: br, pitch: cur.kind === 'lift' ? 55 : 58, zoom: cur.kind === 'lift' ? 15.4 : cur.kind === 'bus' ? 14.6 : 16.1 };
    if (tracking) startCam();
  }

  let liftAir = null;
  function airOffset() {
    if (!marker) return;
    if (!liftAir || !liftAir.dh) { marker.setOffset([0, 0]); return; }
    const mc = maplibregl.MercatorCoordinate.fromLngLat(liftAir.ll), g = map.queryTerrainElevation(liftAir.ll) || 0;
    const a = map.transform.coordinatePoint(mc, g), b = map.transform.coordinatePoint(mc, g + liftAir.dh);
    marker.setOffset([b.x - a.x, b.y - a.y]);
  }
  // Kamera nie im Berg: Sichtlinie von der Kamera zum Skifahrer abtasten, bei Hang dahinter flacher/weiter weg
  function safeView(t) {
    if (!map.getTerrain || !map.getTerrain()) return t;
    const tr = map.transform;
    const D0 = tr.cameraToCenterDistance / tr._pixelPerMeter;
    const back = (t.bearing + 180) % 360;
    const off = (c, m) => { const r = m / 6371000, b = toRad(back), la = toRad(c[1]), lo = toRad(c[0]);
      const la2 = Math.asin(Math.sin(la) * Math.cos(r) + Math.cos(la) * Math.sin(r) * Math.cos(b));
      const lo2 = lo + Math.atan2(Math.sin(b) * Math.sin(r) * Math.cos(la), Math.cos(r) - Math.sin(la) * Math.sin(la2));
      return [lo2 * 180 / Math.PI, la2 * 180 / Math.PI]; };
    const base = map.queryTerrainElevation(t.center) || 0;
    const ok = (pitch, zoom) => {
      const D = D0 * Math.pow(2, map.getZoom() - zoom), hor = D * Math.sin(toRad(pitch)), ver = D * Math.cos(toRad(pitch));
      for (const f of [0.15, 0.3, 0.45, 0.6, 0.8, 1.0, 1.15]) {
        const h = (map.queryTerrainElevation(off(t.center, hor * f)) || 0) - base;
        if (f * ver - h < 25 + 35 * f) return false;
      }
      return true;
    };
    for (let z = t.zoom; z >= t.zoom - 1.5; z -= 0.25)
      for (let pch = t.pitch; pch >= 25; pch -= 5) if (ok(pch, z)) return Object.assign({}, t, { pitch: pch, zoom: z });
    return Object.assign({}, t, { pitch: 25, zoom: t.zoom - 1.5 });
  }

  // Weiche Kamerafahrt mit jumpTo pro Frame (easeTo-Ketten frieren die Geländehöhe ein → Kamera im Berg)
  let camTarget = null, camRaf = null, safe = null, safeT = 0, camLast = 0, camLock = 0;
  // Kamera wie im Auto-Navi: der Skifahrer bleibt fest an seiner Stelle im Bild, die Karte läuft darunter.
  // Glättung zeitbasiert (gleich weich bei 30 und 120 Bildern/s); in der Vorschau wird die Kamera im
  // selben Bild wie der Punkt bewegt → kein Zittern zwischen Punkt und Karte.
  function camApply(ts) {
    if (!active || !tracking || held || !camTarget) return;
    const dt = camLast ? Math.min(0.1, Math.max(0.001, (ts - camLast) / 1000)) : 0.016; camLast = ts;
    if (map._elevationFreeze) map._elevationFreeze = false;
    if (!safe || ts - safeT > 300) { safe = safeView(camTarget); safeT = ts; } else safe = Object.assign({}, safe, { center: camTarget.center, bearing: camTarget.bearing });
    camLock = Math.min(1, camLock + dt / 1.2);
    const c = map.getCenter(), t = safe;
    const kc = sim ? Math.max(1 - Math.exp(-dt * 5), camLock * camLock) : 1 - Math.exp(-dt * 4);
    // Einstieg (erste 1,2 s): Zoom und Richtung zügig auf die Startansicht ziehen, statt sekundenlang durch alle
    // Zoomstufen zu gleiten (jede Zwischenstufe lädt neue Kacheln → „Vorschau lädt so lange“)
    const intro = camLock < 1 ? camLock * camLock : 0;
    const kb = Math.max(1 - Math.exp(-dt * 2.2), intro), kz = Math.max(1 - Math.exp(-dt * 1.2), intro);
    const nb = map.getBearing() + angDiff(map.getBearing(), t.bearing) * kb;
    map.jumpTo({ center: [c.lng + (t.center[0] - c.lng) * kc, c.lat + (t.center[1] - c.lat) * kc], bearing: nb, pitch: map.getPitch() + (t.pitch - map.getPitch()) * kz, zoom: map.getZoom() + (t.zoom - map.getZoom()) * kz });
    turnMarker();
  }
  function turnMarker() {
    const cone = marker && marker.getElement().querySelector('.cone');
    if (cone) cone.style.transform = `rotate(${lastBearing - map.getBearing()}deg)`;
    airOffset();
  }
  function startCam() {
    if (camRaf) return;
    map.setPadding({ top: Math.round(innerHeight * 0.34), bottom: 40, left: 0, right: 0 });
    const step = (ts) => {
      camRaf = null;
      if (!active || !tracking || !camTarget) return;
      if (!sim || !simTimer) camApply(ts); // Vorschau: simFrame bewegt die Kamera selbst
      camRaf = requestAnimationFrame(step);
    };
    camRaf = requestAnimationFrame(step);
  }

  // Liegt der Standort auf einem Liftseil (und geht es in Liftrichtung)? → Lift + Rest bis Bergstation
  let LIFTS = null, liftCount = 0, lastReroute = 0;
  function liftAt(p, fx) {
    if (!LIFTS) { LIFTS = []; G.edges.forEach(es => es.forEach(e => { if (e.kind === 'lift' && !e.down && e.seg != null) LIFTS.push(e); })); }
    const cosLat = Math.cos(toRad(p[1])), M = 111320;
    const hd = fx && fx.heading != null && !isNaN(fx.heading) && fx.speed > 1 ? fx.heading : null;
    const tol = Math.min(60, Math.max(30, (fx && fx.acc) || 30));
    let best = null;
    for (const e of LIFTS) {
      const cs = G.segs[e.seg].coords;
      let acc = 0;
      for (let i = 1; i < cs.length; i++) {
        const a = cs[i - 1], b = cs[i];
        const ax = (a[0] - p[0]) * cosLat * M, ay = (a[1] - p[1]) * M, bx = (b[0] - p[0]) * cosLat * M, by = (b[1] - p[1]) * M;
        const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy || 1e-9, L = Math.sqrt(L2);
        let t = -(ax * dx + ay * dy) / L2; t = Math.max(0, Math.min(1, t));
        const off = Math.hypot(ax + t * dx, ay + t * dy);
        if (off <= tol && (!best || off < best.off)) {
          const sb = (Math.atan2(dx, dy) * 180 / Math.PI + 360) % 360;
          const ok = hd != null ? Math.abs(((hd - sb + 540) % 360) - 180) < 45 : off < 20;
          if (ok) best = { e, off, i, t, at: acc + t * L };
        }
        acc += L;
      }
    }
    if (!best) return null;
    const cs = G.segs[best.e.seg].coords, total = cs.reduce((x, c, i) => x + (i ? SkiGraph.dist(cs[i - 1], c) : 0), 0);
    if (best.at < 40 || total - best.at < 60) return null; // an Tal-/Bergstation: normale Logik
    const a = cs[best.i - 1], b = cs[best.i], here = [a[0] + (b[0] - a[0]) * best.t, a[1] + (b[1] - a[1]) * best.t];
    return Object.assign(best, { coords: [here].concat(cs.slice(best.i)), rem: total - best.at, total });
  }
  function rerouteFromLift(L, p) {
    if (!sim) USE.x('reroute', 'anderer Lift als geplant');
    lastReroute = performance.now(); offCount = 0;
    const goal = (state.to && state.to.coord) || G.nodes[R.edges[R.edges.length - 1].to];
    const nb = goalNode(goal, [[L.e.to, 0]]);
    if (!nb) return;
    const opt = (state.alts[state.sel] && !state.alts[state.sel].bus && state.alts[state.sel]) || { maxDiff: 3 };
    const r = L.e.to === nb[0] ? { time: 0, edges: [], steps: [], start: nb[0] } : SkiGraph.route(G, [[L.e.to, 0]], nb[0], opt.maxDiff, opt) || openAll(() => SkiGraph.route(G, [[L.e.to, 0]], nb[0], opt.maxDiff, opt));
    if (!r) return;
    REC.ev('reroute', { lift: G.segs[L.e.seg].name, p });
    addWalkLegs(r, G.nodes[L.e.to], goal, r.start, nb[0]);
    const s = G.segs[L.e.seg], cost = L.e.cost * L.rem / Math.max(1, L.total);
    const le = { kind: 'lift', seg: L.e.seg, coords: L.coords, len: L.rem, cost, from: -1, to: L.e.to };
    r.edges.unshift(le); r.time += cost;
    r.steps.forEach(st => { st.e0 += 1; });
    const label = (SkiGraph.LIFT_NAMES[s.liftType] || 'Lift') + (s.name ? ' ' + s.name : '');
    r.steps.unshift({ key: 'lift:' + (s.name || s.id), kind: 'lift', label, name: s.name || '', liftType: s.liftType, down: false, len: L.rem, time: cost, segId: s.id, e0: 0 });
    say(`Neue Route ab der Bergstation ${s.name || ''}.`.replace(' .', '.'));
    setRouteGeo(r.edges);
    highlightLifts(r);
    start(r, false, true, p);
  }
  function reroute(p) {
    if (!sim) USE.x('reroute', 'neu berechnet (falsch abgebogen)');
    lastReroute = performance.now();
    REC.ev('reroute', p);
    offCount = 0;
    say('Route wird neu berechnet.');
    const goal = (state.to && state.to.coord) || G.nodes[R.edges[R.edges.length - 1].to];
    if (R.edges.length === 1 && R.edges[0].to === -2) { // reiner Fußweg: neu ab hier
      const w = walkRoute(p, goal); setRouteGeo(w.edges); start(w, false);
      footPaths([{ route: w, direct: goal }], p).then(ch => { if (ch && R === w && active) { setRouteGeo(w.edges); start(w, false); } });
      return;
    }
    let seeds = SkiGraph.entrySeeds(G, p, 400);
    if (!seeds.length) seeds = SkiGraph.entrySeeds(G, p, 4000);
    if (!seeds.length) seeds = SkiGraph.farSeeds(G, p, 6);
    const nb = goalNode(goal, seeds.map(x => [x[0], x[1]]));
    if (!seeds.length || !nb) return;
    const opt = state.alts[state.sel] || { maxDiff: 3 };
    let r = SkiGraph.route(G, seeds.map(x => [x[0], x[1]]), nb[0], opt.maxDiff, opt);
    if (!r && G.closed) r = openAll(() => SkiGraph.route(G, seeds.map(x => [x[0], x[1]]), nb[0], opt.maxDiff, opt)); // nur über geschlossene Lifte
    if (!r) { toast('Keine neue Route gefunden'); return; }
    addWalkLegs(r, p, goal, r.start, nb[0]);
    setRouteGeo(r.edges);
    highlightLifts(r);
    start(r, false);
    footPaths([{ route: r }], p).then(ch => { if (ch && R === r && active) { setRouteGeo(r.edges); start(r, false); } });
  }

  // Während der Navigation: übrige Pisten/Lifte blasser, Route sticht heraus
  function dimOthers(on) {
    map.setPaintProperty('pistes', 'line-opacity', on ? 0.4 : 0.95);
    map.setPaintProperty('pistes-case', 'line-opacity', on ? 0.3 : 0.85);
    map.setPaintProperty('piste-areas', 'fill-opacity', on ? 0.08 : 0.18);
    CableLayer.dim = on; CableLayer.rebuild(); liftGround();
  }

  function stop() {
    if (active && !sim && !arrived) USE.x('end', 'abgebrochen');
    buildings3d(true);
    active = false; if (simTimer) cancelAnimationFrame(simTimer); simTimer = null;
    if (wake) { wake.release().catch(() => {}); wake = null; }
    if ('speechSynthesis' in window) speechSynthesis.cancel();
    AI.audio.pause();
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
  $('navSpeed').textContent = speedTxt();
  $('navSpeed').onclick = () => { setSimSpeed(SPEEDS[(SPEEDS.indexOf(simF) + 1) % SPEEDS.length]); toast(`Vorschau-Tempo ${speedTxt()}${simF > 1 ? ' (fährt ohne auf die Ansage zu warten)' : ''}`); };
  $('navMute').onclick = () => { muted = !muted; localStorage.setItem('skinavi.mute', muted ? '1' : '0'); $('navMute').textContent = muted ? '🔇' : '🔊'; if (muted) speechSynthesis.cancel(); };
  // Karte frei verschieben, zoomen, drehen wie bei Google Maps; „Zentrieren“ holt die Ansicht zurück.
  // jumpTo bricht in MapLibre laufende Fingergesten ab. Darum pausiert die Kamera schon beim Aufsetzen des Fingers
  // (held) und nicht erst bei 'dragstart' – das käme sonst nie an.
  let held = false, downAt = null;
  function freeMap() { if (!active || !tracking) return; tracking = false; $('navRecenter').classList.remove('hidden'); }
  { const box = map.getCanvasContainer(), o = { capture: true, passive: true }, pt = e => (e.touches ? e.touches[0] : e);
    const down = e => { if (!active) return; held = true; if (e.touches && e.touches.length > 1) freeMap(); else downAt = [pt(e).clientX, pt(e).clientY]; };
    const move = e => { if (held && downAt && Math.hypot(pt(e).clientX - downAt[0], pt(e).clientY - downAt[1]) > 6) freeMap(); };
    const up = e => { if (!e.touches || !e.touches.length) { held = false; downAt = null; } };
    box.addEventListener('touchstart', down, o); box.addEventListener('mousedown', down, o); box.addEventListener('wheel', freeMap, o);
    ['touchmove', 'mousemove'].forEach(t => window.addEventListener(t, move, o));
    ['touchend', 'touchcancel', 'mouseup', 'blur'].forEach(t => window.addEventListener(t, up, o)); }
  $('navRecenter').onclick = () => { map.stop(); tracking = true; camLock = 0; $('navRecenter').classList.add('hidden'); startCam(); };
  map.on('move', () => { if (active && !tracking) turnMarker(); });
  document.addEventListener('visibilitychange', () => { if (active && document.visibilityState === 'visible' && 'wakeLock' in navigator) navigator.wakeLock.request('screen').then(w => { wake = w; }).catch(() => {}); });

  // Für die Einstellungen: Stimmen-Liste, Probe, Ton an/aus
  function voices() {
    if (!('speechSynthesis' in window)) return [];
    const FUN = /\b(albert|bad news|bahh|bells|boing|bubbles|cellos|good news|jester|organ|superstar|trinoids|whisper|wobble|zarvox|junior|ralph|fred|kathy|eddy|flo|grandma|grandpa|reed|rocko|sandy|shelley)\b/i;
    const q = v => (FUN.test(v.name) ? 0 : /premium/i.test(v.name) ? 3 : /enhanced|erweitert|siri|neural|natural/i.test(v.name) ? 2 : 1);
    const L = new RegExp('^' + I18N.speech, 'i');
    return speechSynthesis.getVoices().slice().sort((a, b) => (L.test(b.lang) - L.test(a.lang)) || (q(b) - q(a)) || a.lang.localeCompare(b.lang) || a.name.localeCompare(b.name))
      .map(v => ({ uri: v.voiceURI, name: v.name, lang: v.lang, q: q(v) }));
  }
  function setVoice(uri) { if (uri) localStorage.setItem('skinavi.voice', uri); else localStorage.removeItem('skinavi.voice'); voiceCache = null; }
  function test() { USE.x('feat', 'Stimme getestet'); const was = muted; muted = false; say('In 200 m links abbiegen auf Piste 53 (blau).'); muted = was; }
  function setMuted(m) { muted = !!m; localStorage.setItem('skinavi.mute', muted ? '1' : '0'); if (muted && 'speechSynthesis' in window) speechSynthesis.cancel(); }
  return { SPEEDS, get simSpeed() { return simF; }, setSimSpeed: f => { setSimSpeed(f); }, unlock, aiStatus: () => AI.ok, resetVoice: () => { voiceCache = null; AI.cache.clear(); }, _rv: () => { voiceCache = null; }, start: (r, sm) => { lastReroute = 0; liftCount = 0; start(r, sm); }, stop, onPosition, get active() { return active; }, get muted() { return muted; }, _events: () => events, _reroute: reroute, _pos: () => (sim ? pointAt(simD) : lastPos), voices, setVoice, test, setMuted, currentVoice: () => bestVoice() };
})();
