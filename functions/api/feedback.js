// Feedback aus der App (Text, Kategorie, optional Foto, Standort/Route und letzte Ereignisse)
import { json, badOrigin, db, day, ipOf, bump, devOk } from '../../server/util.js';
export async function onRequestPost({ request, env }) {
  if (badOrigin(request)) return json({ error: 'forbidden' }, 403);
  const d = await db(env); if (!d) return json({ error: 'not configured' }, 503);
  const raw = await request.text();
  if (raw.length > 1200000) return json({ error: 'too large' }, 413);
  let b; try { b = JSON.parse(raw); } catch (e) { return json({ error: 'bad json' }, 400); }
  const text = String(b.text || '').trim().slice(0, 4000);
  if (!text || !devOk(b.dev)) return json({ error: 'empty' }, 400);
  if (!(await bump(d, `fb:${ipOf(request)}:${day()}`, 1, 60))) return json({ error: 'limit' }, 429);
  const ctx = { ver: b.ver, lang: b.lang, ua: String(b.ua || '').slice(0, 300), pos: b.pos || null, to: b.to || null, route: b.route || null, ev: Array.isArray(b.ev) ? b.ev.slice(-80) : [] };
  const img = typeof b.img === 'string' && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(b.img) && b.img.length <= 1000000 ? b.img : null;
  const row = await d.prepare('INSERT INTO feedback (dev, at, cat, text, contact, body) VALUES (?, ?, ?, ?, ?, ?) RETURNING id')
    .bind(b.dev, new Date().toISOString(), String(b.cat || '').slice(0, 40), text, String(b.contact || '').slice(0, 200), JSON.stringify(ctx)).first();
  if (img && row) await d.prepare('INSERT INTO feedback_img (fb, img) VALUES (?, ?)').bind(row.id, img).run();
  return json({ ok: true });
}
