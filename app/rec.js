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
