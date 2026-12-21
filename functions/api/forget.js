// „Meine Daten löschen“: alle Fahrten und Feedbacks dieses Geräts entfernen (Geräte-Kennung ist zufällig und nur auf dem Handy)
import { json, badOrigin, db, devOk } from '../../server/util.js';
export async function onRequestPost({ request, env }) {
  if (badOrigin(request)) return json({ error: 'forbidden' }, 403);
  const d = await db(env); if (!d) return json({ error: 'not configured' }, 503);
  let b; try { b = await request.json(); } catch (e) { return json({ error: 'bad json' }, 400); }
  if (!devOk(b.dev)) return json({ error: 'bad data' }, 400);
  const r = await d.batch([d.prepare('DELETE FROM rides WHERE dev = ?').bind(b.dev), d.prepare('DELETE FROM feedback WHERE dev = ?').bind(b.dev),
    d.prepare('DELETE FROM feedback_img WHERE fb NOT IN (SELECT id FROM feedback)'), d.prepare('DELETE FROM feedback_done WHERE fb NOT IN (SELECT id FROM feedback)')]);
  return json({ ok: true, rides: r[0].meta.changes, feedback: r[1].meta.changes });
}
