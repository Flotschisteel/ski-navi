// Fahrtenbuch-Upload (nur mit Einwilligung in der App): Stück einer Aufzeichnung speichern.
import { json, badOrigin, db, day, ipOf, bump, devOk } from '../../server/util.js';
const MAX_BYTES = 600000;
export async function onRequestPost({ request, env }) {
  if (badOrigin(request)) return json({ error: 'forbidden' }, 403);
  const d = await db(env); if (!d) return json({ error: 'not configured' }, 503);
  const raw = await request.text();
  if (raw.length > MAX_BYTES) return json({ error: 'too large' }, 413);
  let b; try { b = JSON.parse(raw); } catch (e) { return json({ error: 'bad json' }, 400); }
  if (!devOk(b.dev) || !Array.isArray(b.gps) || !Array.isArray(b.ev)) return json({ error: 'bad data' }, 400);
  if (!(await bump(d, `ip:${ipOf(request)}:${day()}`, 1, 400)) || !(await bump(d, `dev:${b.dev}:${day()}`, 1, 300))) return json({ error: 'limit' }, 429);
  await d.prepare('INSERT INTO rides (dev, started, part, at, ua, pts, body) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(b.dev, String(b.started || '').slice(0, 40), +b.part || 0, new Date().toISOString(), String(b.ua || '').slice(0, 300), b.gps.length, JSON.stringify({ gps: b.gps, ev: b.ev, ver: b.ver, lang: b.lang })).run();
  return json({ ok: true });
}
