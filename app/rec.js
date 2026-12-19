'use strict';
// SkiNavi Fahrtenbuch: zeichnet GPS-Spur, Routen, Ansagen und Fehler auf (nur auf dem Gerät), Export als Datei zum Teilen.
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
    if (on) { load(); ev('rec', 'start'); keepAwake(); } else { ev('rec', 'stop'); save(); if (wake) { wake.release().catch(() => {}); wake = null; } }
    document.body.classList.toggle('recording', on);
  }
  async function share() {
    load(); save();
    const name = 'skinavi-fahrt-' + new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-') + '.json';
    const file = new File([JSON.stringify(log)], name, { type: 'application/json' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) { try { await navigator.share({ files: [file], title: 'SkiNavi Fahrt' }); return 'shared'; } catch (e) { if (e.name === 'AbortError') return 'abort'; } }
    const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = name; document.body.appendChild(a); a.click(); a.remove();
    return 'download';
  }
  function clear() { log = null; localStorage.removeItem(KEY); if (on) { load(); ev('rec', 'start'); } }
  const stats = () => { const l = load(); const g = l.gps; return { pts: g.length, ev: l.ev.length, min: g.length > 1 ? Math.round((g[g.length - 1][0] - g[0][0]) / 60) : 0, kb: Math.round(JSON.stringify(l).length / 1024) }; };
  if (on) document.addEventListener('DOMContentLoaded', () => { document.body.classList.add('recording'); keepAwake(); });
  return { gps, ev, set, share, clear, stats, get on() { return on; } };
})();
