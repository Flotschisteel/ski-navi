// Anonyme Nutzungszählung (ohne Geräte-Kennung, ohne Cookies): die App schickt nur „App geöffnet / Route / Navigation“
// plus Merker „erster Besuch heute/diese Woche/diesen Monat/überhaupt“. Gespeichert werden NUR Summen pro Tag in counters (use:…).
import { json, badOrigin, db, day, ipOf, bump } from '../../server/util.js';
const XT = ['dest', 'area', 'noroute', 'opt', 'qweb', 'q0', 'feat', 'end', 'reroute', 'err', 'gpserr'];
const EVS = ['open', 'route', 'nav', 'sim'], LANGS = ['de', 'en', 'nl', 'es'], OSS = ['ios', 'android', 'pc'];
const viennaDay = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Vienna' }).format(new Date());
function os(ua) { return /iPhone|iPad|iPod|Macintosh.*Mobile/.test(ua) ? 'ios' : /Android/.test(ua) ? 'android' : 'pc'; }
// Herkunft grob: Bundesland/Kanton/Region, die Cloudflare aus der IP ableitet (IP selbst wird nicht gespeichert).
// Jede Zählung wird zusätzlich unter ureg:<Region>:… abgelegt, damit die Admin-Seite alles nach Bundesland filtern kann.
function region(request) {
  const cf = request.cf || {}, c = String(cf.country || 'XX').slice(0, 2).toUpperCase();
  const r = String(cf.region || '').replace(/[:\u0000-\u001f]+/g, ' ').trim().slice(0, 40);
  return ['AT', 'DE', 'CH', 'IT', 'LI'].includes(c) && r ? `${c} ${r}` : c;
}
export async function onRequestPost({ request, env }) {
  if (badOrigin(request)) return json({ error: 'forbidden' }, 403);
  const d = await db(env); if (!d) return json({ error: 'not configured' }, 503);
  const raw = await request.text();
  if (raw.length > 20000) return json({ error: 'too large' }, 413);
  let b; try { b = JSON.parse(raw); } catch (e) { return json({ error: 'bad json' }, 400); }
  const list = (Array.isArray(b.h) ? b.h : []).slice(0, 60);
  if (!list.length) return json({ error: 'empty' }, 400);
  if (!(await bump(d, `hit:${ipOf(request)}:${day()}`, list.length, 600))) return json({ error: 'limit' }, 429);
  const today = viennaDay(), min = new Date(Date.now() - 3 * 864e5).toISOString().slice(0, 10), ua = request.headers.get('User-Agent') || '';
  const reg = region(request), add = {}, put = k => { add[k] = (add[k] || 0) + 1; };
  let geb = ''; // Skigebiet des Ereignisses (z. B. arlberg, flachau) → zusätzlich unter ugeb:<gebiet>:…
  const inc = (k, noGeb) => { put(k); put('ureg:' + reg + ':' + k.slice(4)); if (geb && !noGeb) put('ugeb:' + geb + ':' + k.slice(4)); };
  for (const h of list) {
    if (!h || !(EVS.includes(h.e) || h.e === 'x')) continue;
    geb = typeof h.g === 'string' && /^[a-z0-9-]{2,20}$/.test(h.g) ? h.g : '';
    // nachgereichte Zählungen (offline auf der Piste) dürfen bis 3 Tage alt sein, sonst gilt heute
    const dd = typeof h.d === 'string' && /^\d{4}-\d\d-\d\d$/.test(h.d) && h.d >= min && h.d <= today ? h.d : today;
    if (h.e === 'x') { // benannter Zähler, z. B. beliebtes Ziel oder Suche ohne Treffer
      const t = XT.includes(h.t) ? h.t : null, sub = String(h.s || '').replace(/[:\u0000-\u001f]+/g, ' ').trim().slice(0, 60);
      if (t && sub) inc(`use:x:${t}:${sub}:${dd}`);
      continue;
    }
    inc(`use:${h.e}:${dd}`);
    if (h.e === 'open' && Number.isInteger(h.h) && h.h >= 0 && h.h < 24) inc(`use:hour:${String(h.h).padStart(2, '0')}:${dd}`);
    if (h.e === 'open' && h.fd && h.r) inc(`use:ret:${dd}`);
    if (h.e === 'open' && h.fg && geb) put(`ugeb:${geb}:u:${dd}`); // Nutzer pro Skigebiet und Tag
    if (h.fd) { // erster Start an diesem Tag → zählt als 1 Nutzer, dazu Sprache/Gerät/installiert
      inc(`use:u:${dd}`, true);
      inc(`use:lang:${LANGS.includes(h.l) ? h.l : 'x'}:${dd}`);
      inc(`use:os:${os(ua)}:${dd}`);
      inc(`use:inst:${h.i ? 1 : 0}:${dd}`);
      if (typeof h.v === 'string' && /^v\d{1,4}$/.test(h.v)) inc(`use:ver:${h.v}:${dd}`);
    }
    if (h.fw && typeof h.w === 'string' && /^\d{4}-W\d\d$/.test(h.w)) inc(`use:uw:${h.w}`);
    if (h.fm) inc(`use:um:${dd.slice(0, 7)}`);
    if (h.n) inc(`use:new:${dd}`);
  }
  const keys = Object.keys(add);
  if (keys.length) await d.batch(keys.map(k => d.prepare('INSERT INTO counters (k, n) VALUES (?1, ?2) ON CONFLICT(k) DO UPDATE SET n = n + ?2').bind(k, add[k])));
  return json({ ok: true });
}
