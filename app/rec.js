'use strict';
// A2B Ski Fahrtenbuch: zeichnet GPS-Spur, Routen, Ansagen und Fehler auf (nur auf dem Gerät), Export als Datei zum Teilen.
const REC = (() => {
  const KEY = 'skinavi.rec', ON = 'skinavi.recOn';
  let log = null, on = localStorage.getItem(ON) === '1', dirty = 0, wake = null;
  const load = () => { if (!log) { try { log = JSON.parse(localStorage.getItem(KEY)) || null; } catch (e) { log = null; } } if (!log) log = { v: 1, started: new Date().toISOString(), ua: navigator.userAgent, gps: [], ev: [] }; return log; };
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(log)); dirty = 0; } catch (e) { // Speicher voll: älteste Punkte ausdünnen
    log.gps = log.gps.filter((_, i) => i % 2 === 0); try { localStorage.setItem(KEY, JSON.stringify(log)); } catch (e2) {} } };
  setInterval(() => { if (on && dirty) save(); }, 10000);
  document.addEventListener('visibilitychange', () => { if (on) { ev('app', document.visibilityState); save(); if (document.visibilityState === 'visible') keepAwake(); } });
  function keepAwake() { if (on && 'wakeLock' in navigator) navigator.wakeLock.request('screen').then(w => { wake = w; }).catch(() => {}); }
  // GPS-Punkt: [Zeit s, lon, lat, Genauigkeit m, Höhe m, Tempo m/s, Richtung°]
  function gps(p) {
    if (!on) return; load();
    const c = p.coords, r = (x, n) => x == null || isNaN(x) ? null : +x.toFixed(n);
    log.gps.push([Math.round(p.timestamp / 1000), r(c.longitude, 6), r(c.latitude, 6), r(c.accuracy, 0), r(c.altitude, 0), r(c.speed, 1), r(c.heading, 0)]);
    dirty++; if (dirty > 60) save();
  }
  function ev(type, data) { if (!on) return; load(); log.ev.push([Math.round(Date.now() / 1000), type, data]); dirty++; }
  window.addEventListener('error', e => ev('error', (e.message || '') + ' @' + (e.filename || '').split('/').pop() + ':' + e.lineno));
  window.addEventListener('unhandledrejection', e => ev('error', 'promise: ' + (e.reason && (e.reason.message || e.reason))));
  function set(v) {
    on = !!v; localStorage.setItem(ON, on ? '1' : '0');
    if (on) { load(); ev('rec', 'start'); keepAwake(); } else { ev('rec', 'stop'); save(); upload(false); if (wake) { wake.release().catch(() => {}); wake = null; } }
    document.body.classList.toggle('recording', on);
  }
  async function share() {
    load(); save();
    const name = 'skinavi-fahrt-' + new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-') + '.json';
    const file = new File([JSON.stringify(log)], name, { type: 'application/json' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) { try { await navigator.share({ files: [file], title: 'A2B Ski Fahrt' }); return 'shared'; } catch (e) { if (e.name === 'AbortError') return 'abort'; } }
    const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = name; document.body.appendChild(a); a.click(); a.remove();
    return 'download';
  }
  function clear() { log = null; localStorage.removeItem(KEY); localStorage.removeItem('skinavi.recUp'); if (on) { load(); ev('rec', 'start'); } }
  const stats = () => { const l = load(); const g = l.gps; return { pts: g.length, ev: l.ev.length, min: g.length > 1 ? Math.round((g[g.length - 1][0] - g[0][0]) / 60) : 0, kb: Math.round(JSON.stringify(l).length / 1024) }; };
  // ---------- Hochladen (nur mit Einwilligung, „skinavi.share“ = 1) ----------
  // Zufällige Geräte-Kennung, kein Name. Stückweise: nur was seit dem letzten Upload dazukam.
  const dev = () => { let d = localStorage.getItem('skinavi.dev'); if (!/^[a-z0-9]{16,40}$/.test(d || '')) { d = [...crypto.getRandomValues(new Uint8Array(12))].map(b => b.toString(36).padStart(2, '0')).join('').slice(0, 24); localStorage.setItem('skinavi.dev', d); } return d; };
  const consent = () => localStorage.getItem('skinavi.share') === '1';
  let busy = false;
  async function upload(beacon) {
    if (!consent() || busy || !navigator.onLine) return;
    const l = load();
    let up; try { up = JSON.parse(localStorage.getItem('skinavi.recUp')) || {}; } catch (e) { up = {}; }
    if (up.started !== l.started) up = { started: l.started, gps: 0, ev: 0, part: 0 };
    if (up.gps > l.gps.length || up.ev > l.ev.length) up = { started: l.started, gps: 0, ev: 0, part: up.part || 0 }; // ausgedünnt → neu
    const gps = l.gps.slice(up.gps), evs = l.ev.slice(up.ev);
    if (!gps.length && !evs.length) return;
    const body = JSON.stringify({ dev: dev(), started: l.started, part: up.part, ua: navigator.userAgent, ver: window.SKINAVI_VER || '', lang: (window.I18N && I18N.lang) || '', gps, ev: evs });
    busy = true;
    try {
      const r = await fetch('/api/ride', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: beacon && body.length < 60000 });
      if (r.ok) { up.gps = l.gps.length; up.ev = l.ev.length; up.part++; localStorage.setItem('skinavi.recUp', JSON.stringify(up)); }
    } catch (e) {} finally { busy = false; }
  }
  setInterval(() => { if (on) upload(false); }, 5 * 60e3);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && on) upload(true); });
  async function forget() {
    const r = await fetch('/api/forget', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dev: dev() }) });
    if (!r.ok) throw new Error('forget ' + r.status);
    localStorage.removeItem('skinavi.recUp');
    return r.json();
  }
  function setConsent(v) { localStorage.setItem('skinavi.share', v ? '1' : '0'); if (v && on) upload(false); }
  const recent = n => { const l = load(); return l.ev.slice(-(n || 60)); };

  if (on) document.addEventListener('DOMContentLoaded', () => { document.body.classList.add('recording'); keepAwake(); });
  return { gps, ev, set, share, clear, stats, upload, forget, setConsent, recent, dev, get consent() { return consent(); }, get asked() { return localStorage.getItem('skinavi.share') != null; }, get on() { return on; } };
})();

// ---------- Anonyme Nutzungszahlen (für Flos Admin-Seite) ----------
// Keine Geräte-Kennung, keine Cookies: auf dem Handy liegt nur das Datum des letzten Starts.
// Gesendet wird z. B. {e:'open', fd:1} = „heute zum ersten Mal geöffnet“; der Server zählt nur Summen pro Tag.
const USE = (() => {
  const Q = 'skinavi.useq', L = 'skinavi.useLast', OFF = 'skinavi.useOff';
  const vd = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Vienna' }).format(new Date());
  const week = s => { const t = new Date(s + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() + 3 - (t.getUTCDay() + 6) % 7); const y = t.getUTCFullYear(), w = 1 + Math.floor((t - Date.UTC(y, 0, 1)) / 6048e5); return `${y}-W${String(w).padStart(2, '0')}`; }; // ISO-Kalenderwoche
  const off = () => localStorage.getItem(OFF) === '1';
  let busy = false, hiddenAt = 0;
  function hit(e) {
    if (off()) return;
    const d = vd(), w = week(d), last = localStorage.getItem(L) || '';
    const h = { e, d, g: typeof AREA_ID !== 'undefined' ? AREA_ID : '' }; // g = gewähltes Skigebiet
    if (e === 'open') {
      if (last !== d) Object.assign(h, { fd: 1, l: (typeof I18N !== 'undefined' && I18N.lang) || '', v: window.SKINAVI_VER || '', i: matchMedia('(display-mode: standalone)').matches || navigator.standalone ? 1 : 0 });
      if (week(last || '2000-01-01') !== w) h.fw = 1, h.w = w;
      if (last.slice(0, 7) !== d.slice(0, 7)) h.fm = 1;
      const gk = L + '.' + h.g; if (localStorage.getItem(gk) !== d) { h.fg = 1; localStorage.setItem(gk, d); } // heute zum ersten Mal in diesem Skigebiet
      if (!last) h.n = 1;
      else if (last !== d) h.r = 1; // Wiederkehrer: schon früher mal benutzt, heute wieder da
      h.h = parseInt(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Vienna', hour: 'numeric', hourCycle: 'h23' }).format(new Date()), 10);
      localStorage.setItem(L, d);
    }
    let q; try { q = JSON.parse(localStorage.getItem(Q)) || []; } catch (x) { q = []; }
    q.push(h); localStorage.setItem(Q, JSON.stringify(q.slice(-60)));
    flush();
  }
  async function flush(beacon) {
    if (busy || !navigator.onLine) return;
    let q; try { q = JSON.parse(localStorage.getItem(Q)) || []; } catch (x) { q = []; }
    if (!q.length) return;
    busy = true;
    try {
      const r = await fetch('/api/hit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ h: q }), keepalive: !!beacon });
      if (r.ok || r.status === 400 || r.status === 413) { const now = JSON.parse(localStorage.getItem(Q) || '[]'); localStorage.setItem(Q, JSON.stringify(now.slice(q.length))); }
    } catch (x) {} finally { busy = false; }
  }
  // Start der App zählt als „geöffnet“, ebenso Zurückkommen nach über 30 Minuten im Hintergrund
  if (location.protocol.startsWith('http')) setTimeout(() => hit('open'), 2500);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); flush(true); }
    else if (hiddenAt && Date.now() - hiddenAt > 30 * 60e3) hit('open');
  });
  addEventListener('online', () => flush());
  // Einzelne Zähler mit Bezeichnung, z. B. x('dest', 'Ulmer Hütte'), x('q0', 'mooserwirt'), x('feat', 'wetter').
  // Nur Namen aus der App bzw. Suchwörter, keine Koordinaten. Gleiches pro Sitzung höchstens 3×.
  const seen = {};
  function x(t, s) {
    if (off()) return;
    s = String(s == null ? '' : s).replace(/[:\n\r\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
    const k = t + '|' + s; if ((seen[k] = (seen[k] || 0) + 1) > 3) return;
    let q; try { q = JSON.parse(localStorage.getItem(Q)) || []; } catch (y) { q = []; }
    q.push({ e: 'x', d: vd(), t, s, g: typeof AREA_ID !== 'undefined' ? AREA_ID : '' }); localStorage.setItem(Q, JSON.stringify(q.slice(-60)));
    clearTimeout(x.tm); x.tm = setTimeout(flush, 4000);
  }
  // App-Fehler (nur die Meldung, gekürzt) – max. 5 pro Sitzung
  let errs = 0;
  // „Script error.“ = Fehler in fremdem Skript (Browser-Erweiterung, Cloudflare-Statistik) ohne Details → nicht behebbar, nicht zählen
  // „$/map nicht gefunden“ in nav.js/sos.js = app.js ist vorher abgebrochen (Ursache steht als eigener Fehler) → nur einmal als Folgefehler
  let follow = false;
  const err = m => {
    if (window.A2B_NOGL) return; m = String(m);
    if (/^Script error\.?\s*(@\s*:?0?)?$/i.test(m.trim())) return;
    if (/(Can't find variable:? (\$|map)\b|\b(\$|map) is not defined)/.test(m)) { if (follow) return; follow = true; m = 'Folgefehler: App-Start abgebrochen (app.js nicht fertig geladen)'; }
    const at = m.match(/\s@[\w.-]+(:\d+)?$/); if (at && m.length > 60) m = m.slice(0, 60 - at[0].length).trim() + at[0]; // Fundstelle nie abschneiden
    if (++errs <= 5) x('err', m);
  };
  addEventListener('error', e => err((e.message || 'Fehler') + ' @' + (e.filename || '').split('/').pop() + ':' + e.lineno));
  // Promise-Fehler mit Fehlerart und erster eigener Code-Stelle, damit man die Ursache findet
  const where = st => { const m = String(st || '').match(/([a-z-]+\.js):(\d+)/); return m ? ' @' + m[1] + ':' + m[2] : ''; };
  addEventListener('unhandledrejection', e => { const r = e.reason; err('promise: ' + (r && r.name && r.name !== 'Error' ? r.name + ' ' : '') + (r && (r.message || r)) + where(r && r.stack)); });
  // Gebiet grob aus einem Punkt (nächster Ort im Umkreis von 6 km), es wird nur der Ortsname gezählt
  function area(c) { if (!c) return 'unbekannt'; let best = null, bd = 6; for (const [n, lo, la] of AREA.stat) { const dk = Math.hypot((c[0] - lo) * 75.6, (c[1] - la) * 111.2); if (dk < bd) { bd = dk; best = n; } } return best || 'außerhalb'; }
  return { hit, x, area, get off() { return off(); }, set(v) { if (v) localStorage.removeItem(OFF); else { localStorage.setItem(OFF, '1'); localStorage.removeItem(Q); } } };
})();
