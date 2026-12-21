// Export für Flo: Feedback und Fahrten als JSON. Schutz: geheimer Schlüssel ADMIN_KEY (in Cloudflare eingetragen), per Kopfzeile.
import { json, db } from '../../server/util.js';
function same(a, b) { if (!a || !b || a.length !== b.length) return false; let x = 0; for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i); return x === 0; }
async function guard(request, env) {
  if (!env.ADMIN_KEY) return json({ error: 'ADMIN_KEY fehlt' }, 503);
  if (!same(request.headers.get('X-Admin-Key') || '', env.ADMIN_KEY)) return json({ error: 'forbidden' }, 403);
  return null;
}
// Feedback als erledigt / wieder offen markieren: { id, done: true|false }
export async function onRequestPost({ request, env }) {
  const g = await guard(request, env); if (g) return g;
  const d = await db(env); if (!d) return json({ error: 'Datenbank DB nicht verbunden' }, 503);
  let b; try { b = await request.json(); } catch (e) { return json({ error: 'bad json' }, 400); }
  const id = +b.id; if (!(id > 0)) return json({ error: 'id?' }, 400);
  if (b.done) await d.prepare('INSERT OR REPLACE INTO feedback_done (fb, at) VALUES (?, ?)').bind(id, new Date().toISOString()).run();
  else await d.prepare('DELETE FROM feedback_done WHERE fb = ?').bind(id).run();
  return json({ ok: true });
}
export async function onRequestGet({ request, env }) {
  if (!env.ADMIN_KEY) return json({ error: 'ADMIN_KEY fehlt' }, 503);
  if (!same(request.headers.get('X-Admin-Key') || '', env.ADMIN_KEY)) return json({ error: 'forbidden' }, 403);
  const d = await db(env); if (!d) return json({ error: 'Datenbank DB nicht verbunden' }, 503);
  const u = new URL(request.url), what = u.searchParams.get('what') || 'summary', since = u.searchParams.get('since') || '2000';
  if (what === 'summary') {
    const r = await d.prepare('SELECT COUNT(*) n, COUNT(DISTINCT dev) devs, SUM(pts) pts, MAX(at) last FROM rides').first();
    const f = await d.prepare('SELECT COUNT(*) n, MAX(at) last FROM feedback').first();
    const tts = await d.prepare("SELECT k, n FROM counters WHERE k LIKE 'tts:all:%' ORDER BY k DESC LIMIT 7").all();
    return json({ rides: r, feedback: f, tts: tts.results });
  }
  if (what === 'usage') { // anonyme Tagessummen aus /api/hit (Schlüssel use:…)
    const r = await d.prepare("SELECT k, n FROM counters WHERE k LIKE 'use:%'").all();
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
