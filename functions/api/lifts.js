// Live-Liftstatus Ski Arlberg: holt die öffentliche Tabelle „Cable cars and lifts“ von skiarlberg.at (alle 85 Lifte in einem Abruf)
// und gibt sie klein als JSON weiter. Höchstens EIN Abruf alle 3 Minuten für alle Nutzer zusammen (Zwischenspeicher in D1).
// Antwort: { at: Abrufzeit in ms, lifts: [{ n: Name, s: 'open'|'closed', h: '08:45-16:15' }] }
import { json, badOrigin } from '../../server/util.js';
const TTL = 3 * 60e3, WAIT = 8000, MIN_ROWS = 40; // weniger Zeilen = Seite umgebaut → lieber kein Status als ein halber
const SRC = { arlberg: 'https://www.skiarlberg.at/en/live-info/table/lifts?regionId=3&loadMore=1&orderState=ASC' };
const mem = {}, busy = {};
const text = s => s.replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/&#0?39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();

export function parse(html) {
  const out = [];
  for (const row of html.split(/<tr\b/).slice(1)) {
    const cell = id => { const m = new RegExp(`headers="liveInfoTable-${id}"[^>]*>([\\s\\S]*?)</td>`).exec(row); return m ? text(m[1]) : ''; };
    const n = cell('name'), st = cell('state').toLowerCase(), h = /(\d{1,2}:\d\d)\s*[-–]\s*(\d{1,2}:\d\d)/.exec(cell('uptime'));
    if (n && (st === 'open' || st === 'closed')) out.push({ n, s: st, h: h ? `${h[1]}-${h[2]}` : '' }); // andere Texte = kein Status
  }
  return out;
}
async function pull(g) {
  const r = await fetch(SRC[g], { method: 'POST', headers: { 'X-Requested-With': 'XMLHttpRequest', Accept: 'application/json' }, signal: AbortSignal.timeout(WAIT) });
  if (!r.ok) throw new Error('source ' + r.status);
  const lifts = parse(String((await r.json()).html || ''));
  if (lifts.length < MIN_ROWS) throw new Error('rows ' + lifts.length);
  return { at: Date.now(), lifts };
}
// D1 ist nur der gemeinsame Zwischenspeicher: fällt sie aus, geht es mit dem Speicher dieses Servers weiter
async function read(d, g) { try { await d.prepare('CREATE TABLE IF NOT EXISTS live (k TEXT PRIMARY KEY, at INTEGER, tried INTEGER, body TEXT)').run(); return await d.prepare('SELECT at, tried, body FROM live WHERE k = ?').bind(g).first(); } catch (e) { return null; } }
async function refresh(d, g) {
  const row = d ? await read(d, g) : null, old = row && row.body ? { at: row.at, lifts: JSON.parse(row.body) } : mem[g] || null;
  if (old && Date.now() - old.at < TTL) return old;
  if (d) { // nur einer darf holen; nach einem Fehler frühestens in 1 min wieder
    const now = Date.now();
    try {
      const won = await d.prepare('INSERT INTO live (k, at, tried, body) VALUES (?1, 0, ?2, NULL) ON CONFLICT(k) DO UPDATE SET tried = ?2 WHERE tried < ?3 RETURNING k').bind(g, now, now - 60e3).first();
      if (!won) return old;
    } catch (e) { /* ohne D1 weiter */ }
  }
  try {
    const f = await pull(g);
    if (d) await d.prepare('UPDATE live SET at = ?2, body = ?3 WHERE k = ?1').bind(g, f.at, JSON.stringify(f.lifts)).run().catch(() => {});
    return f;
  } catch (e) { console.log('lifts', String(e)); return old; } // alter Stand mit alter Uhrzeit; die App zeigt ihn nach 20 min nicht mehr
}
export async function onRequestGet({ request, env }) {
  if (badOrigin(request)) return json({ error: 'forbidden' }, 403);
  const g = new URL(request.url).searchParams.get('g');
  if (!Object.hasOwn(SRC, g)) return json({ error: 'unknown area' }, 404);
  if (!mem[g] || Date.now() - mem[g].at >= TTL) {
    busy[g] = busy[g] || refresh(env.DB, g).finally(() => { busy[g] = null; });
    const f = await busy[g]; if (f) mem[g] = f;
  }
  return mem[g] ? json(mem[g]) : json({ error: 'unavailable' }, 503);
}
