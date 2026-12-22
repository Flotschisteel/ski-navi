// Export für Flo: Feedback und Fahrten als JSON. Schutz: geheimer Schlüssel ADMIN_KEY (in Cloudflare eingetragen), per Kopfzeile.
import { json, db, badOrigin } from '../../server/util.js';
function same(a, b) { if (!a || !b || a.length !== b.length) return false; let x = 0; for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i); return x === 0; }
// Passwort: entweder Cloudflare-Secret ADMIN_KEY oder – einfacher – beim ersten Öffnen der Admin-Seite selbst festgelegt
// (nur der SHA-256-Wert liegt in der Datenbank, Tabelle admin_cfg).
async function sha(s) { const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('a2b-admin:' + s)); return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join(''); }
async function stored(d) { await d.prepare('CREATE TABLE IF NOT EXISTS admin_cfg (k TEXT PRIMARY KEY, v TEXT)').run(); const r = await d.prepare("SELECT v FROM admin_cfg WHERE k = 'keyhash'").first(); return r ? r.v : null; }
async function guard(request, env, d) {
  const k = request.headers.get('X-Admin-Key') || '';
  if (env.ADMIN_KEY) return same(k, env.ADMIN_KEY) ? null : json({ error: 'forbidden' }, 403);
  if (!d) return json({ error: 'Datenbank DB nicht verbunden' }, 503);
  const h = await stored(d);
  if (!h) return json({ error: 'setup' }, 403);
  return k && same(await sha(k), h) ? null : json({ error: 'forbidden' }, 403);
}
// Feedback als erledigt / wieder offen markieren: { id, done: true|false }
export async function onRequestPost({ request, env }) {
  const d = await db(env);
  let b; try { b = await request.json(); } catch (e) { return json({ error: 'bad json' }, 400); }
  // Erstes Öffnen: Passwort festlegen (nur solange noch keins existiert)
  if (b.setup !== undefined) {
    if (env.ADMIN_KEY || !d || badOrigin(request)) return json({ error: 'nicht möglich' }, 400);
    if (await stored(d)) return json({ error: 'Passwort ist schon festgelegt' }, 409);
    const k = String(b.setup || '');
    if (k.length < 8) return json({ error: 'Mindestens 8 Zeichen' }, 400);
    await d.prepare("INSERT INTO admin_cfg (k, v) VALUES ('keyhash', ?)").bind(await sha(k)).run();
    return json({ ok: true });
  }
  const g = await guard(request, env, d); if (g) return g;
  const id = +b.id; if (!(id > 0)) return json({ error: 'id?' }, 400);
  if (b.done) await d.prepare('INSERT OR REPLACE INTO feedback_done (fb, at) VALUES (?, ?)').bind(id, new Date().toISOString()).run();
  else await d.prepare('DELETE FROM feedback_done WHERE fb = ?').bind(id).run();
  return json({ ok: true });
}
export async function onRequestGet({ request, env }) {
  const d = await db(env);
  const g = await guard(request, env, d); if (g) return g;
  const u = new URL(request.url), what = u.searchParams.get('what') || 'summary', since = u.searchParams.get('since') || '2000';
  if (what === 'summary') {
    const r = await d.prepare('SELECT COUNT(*) n, COUNT(DISTINCT dev) devs, SUM(pts) pts, MAX(at) last FROM rides').first();
    const f = await d.prepare('SELECT COUNT(*) n, MAX(at) last FROM feedback').first();
    const tts = await d.prepare("SELECT k, n FROM counters WHERE k LIKE 'tts:all:%' ORDER BY k DESC LIMIT 7").all();
    return json({ rides: r, feedback: f, tts: tts.results });
  }
  if (what === 'usage') { // anonyme Tagessummen aus /api/hit (Schlüssel use:…)
    const r = await d.prepare("SELECT k, n FROM counters WHERE k LIKE 'use:%' OR k LIKE 'ureg:%' OR k LIKE 'ugeb:%'").all();
    return json(r.results);
  }
  if (what === 'feedback') {
    const r = await d.prepare('SELECT f.*, (i.fb IS NOT NULL) has_img, o.at done FROM feedback f LEFT JOIN feedback_img i ON i.fb = f.id LEFT JOIN feedback_done o ON o.fb = f.id WHERE f.at >= ? ORDER BY f.id').bind(since).all();
    return json(r.results.map(x => Object.assign(x, { body: JSON.parse(x.body || '{}') })));
  }
  if (what === 'img') { const r = await d.prepare('SELECT img FROM feedback_img WHERE fb = ?').bind(+u.searchParams.get('id') || 0).first(); return r ? json({ img: r.img }) : json({ error: 'kein Foto' }, 404); }
  if (what === 'rides') { const r = await d.prepare('SELECT * FROM rides WHERE at >= ? ORDER BY dev, started, part LIMIT 2000').bind(since).all(); return json(r.results.map(x => Object.assign(x, { body: JSON.parse(x.body || '{}') }))); }
  return json({ error: 'what?' }, 400);
}
