// Gemeinsame Helfer für die Cloudflare Pages Functions (Feedback, Fahrten, Admin, Stimme)
// Seit 20.12. heißt die App a2bski.pages.dev – ohne diesen Eintrag lehnte der Server Feedback/Fahrten von der neuen Adresse ab (403).
export const ALLOWED = /^https:\/\/([a-z0-9-]+\.)?(ski-navi|a2bski)\.pages\.dev$|^https:\/\/(www\.)?a2bski\.(com|app)$|^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
export const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
export function badOrigin(request) {
  const o = request.headers.get('Origin') || '';
  return o && !ALLOWED.test(o);
}
const ready = new WeakSet();
export async function db(env) {
  const d = env.DB;
  if (!d) return null;
  if (!ready.has(d)) {
    await d.batch([
      d.prepare('CREATE TABLE IF NOT EXISTS rides (id INTEGER PRIMARY KEY AUTOINCREMENT, dev TEXT, started TEXT, part INTEGER, at TEXT, ua TEXT, pts INTEGER, body TEXT)'),
      d.prepare('CREATE INDEX IF NOT EXISTS rides_dev ON rides(dev)'),
      d.prepare('CREATE TABLE IF NOT EXISTS feedback (id INTEGER PRIMARY KEY AUTOINCREMENT, dev TEXT, at TEXT, cat TEXT, text TEXT, contact TEXT, body TEXT)'),
      d.prepare('CREATE TABLE IF NOT EXISTS counters (k TEXT PRIMARY KEY, n INTEGER)'),
      // Foto/Screenshot zum Feedback (JPEG als data-URL, eigene Tabelle, damit die Liste leicht bleibt) und Status „erledigt“
      d.prepare('CREATE TABLE IF NOT EXISTS feedback_img (fb INTEGER PRIMARY KEY, img TEXT)'),
      d.prepare('CREATE TABLE IF NOT EXISTS feedback_done (fb INTEGER PRIMARY KEY, at TEXT)')
    ]);
    ready.add(d);
  }
  // Aufräumen: alles älter als 90 Tage automatisch löschen (ab und zu bei einem Aufruf)
  if (Math.random() < 0.05) {
    const old = new Date(Date.now() - 90 * 864e5).toISOString();
    await d.batch([d.prepare('DELETE FROM rides WHERE at < ?').bind(old), d.prepare('DELETE FROM feedback WHERE at < ?').bind(old),
      d.prepare('DELETE FROM feedback_img WHERE fb NOT IN (SELECT id FROM feedback)'), d.prepare('DELETE FROM feedback_done WHERE fb NOT IN (SELECT id FROM feedback)'),
      d.prepare("DELETE FROM counters WHERE k NOT LIKE 'tts:all:%' AND k NOT LIKE 'use:%' AND k NOT LIKE 'ureg:%' AND k NOT LIKE 'ugeb:%' AND substr(k, -10) < ?").bind(old.slice(0, 10))]);
  }
  return d;
}
export const day = () => new Date().toISOString().slice(0, 10);
export const ipOf = request => request.headers.get('CF-Connecting-IP') || 'local';
// Zähler hochzählen und prüfen (z. B. Uploads pro Gerät/IP und Tag)
export async function bump(d, key, add, max) {
  const r = await d.prepare('INSERT INTO counters (k, n) VALUES (?1, ?2) ON CONFLICT(k) DO UPDATE SET n = n + ?2 RETURNING n').bind(key, add).first();
  return r.n <= max;
}
export async function peek(d, key) { const r = await d.prepare('SELECT n FROM counters WHERE k = ?').bind(key).first(); return r ? r.n : 0; }
export const devOk = s => typeof s === 'string' && /^[a-z0-9]{16,40}$/.test(s);
