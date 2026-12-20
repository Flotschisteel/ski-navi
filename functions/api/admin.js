// Export für Flo: Feedback und Fahrten als JSON. Schutz: geheimer Schlüssel ADMIN_KEY (in Cloudflare eingetragen), per Kopfzeile.
import { json, db } from '../../server/util.js';
function same(a, b) { if (!a || !b || a.length !== b.length) return false; let x = 0; for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i); return x === 0; }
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
  if (what === 'feedback') { const r = await d.prepare('SELECT * FROM feedback WHERE at >= ? ORDER BY id').bind(since).all(); return json(r.results.map(x => Object.assign(x, { body: JSON.parse(x.body || '{}') }))); }
  if (what === 'rides') { const r = await d.prepare('SELECT * FROM rides WHERE at >= ? ORDER BY dev, started, part LIMIT 2000').bind(since).all(); return json(r.results.map(x => Object.assign(x, { body: JSON.parse(x.body || '{}') }))); }
  return json({ error: 'what?' }, 400);
}
