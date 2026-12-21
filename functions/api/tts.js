// KI-Stimme für SkiNavi: Cloudflare Pages Function, ruft Google Text-to-Speech (Chirp 3 HD) auf.
// Der API-Schlüssel liegt nur hier auf dem Server (Umgebungsvariable GOOGLE_TTS_KEY), nie in der App.
// Ohne Schlüssel antwortet sie mit 503, dann spricht die App mit der iPhone-Stimme.
const VOICES = { de: ['de-DE', 'de-DE-Chirp3-HD-Kore'], en: ['en-GB', 'en-GB-Chirp3-HD-Kore'], nl: ['nl-NL', 'nl-NL-Chirp3-HD-Kore'], es: ['es-ES', 'es-ES-Chirp3-HD-Kore'] };
import { ALLOWED, db, day, ipOf, bump, peek } from '../../server/util.js';
// Kostendeckel: pro Tag insgesamt (TTS_DAILY_CHARS, Standard 20.000 ≈ 600.000/Monat, unter Googles 1 Mio. Gratis) und pro IP 3.000 Zeichen

async function sha(s) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('');
}

export async function onRequestPost({ request, env, waitUntil }) {
  const origin = request.headers.get('Origin') || '';
  if (!ALLOWED.test(origin)) return new Response('forbidden', { status: 403 });
  if (!env.GOOGLE_TTS_KEY) return new Response('not configured', { status: 503 });
  let body; try { body = await request.json(); } catch (e) { return new Response('bad json', { status: 400 }); }
  const text = String(body.text || '').slice(0, 300).trim(), lang = VOICES[body.lang] ? body.lang : 'de';
  const rate = Math.min(1.3, Math.max(0.8, +body.rate || 1));
  if (!text) return new Response('empty', { status: 400 });
  const [code, name] = VOICES[lang];
  const voice = env['TTS_VOICE_' + lang.toUpperCase()] || name;
  // Gleiche Ansage nicht zweimal bezahlen: Ergebnis im Cloudflare-Cache halten
  const key = new Request(`https://tts.cache/${lang}/${voice}/${rate}/${await sha(text)}.mp3`);
  const cache = caches.default;
  const hit = await cache.match(key);
  if (hit) return hit;
  // nur neue (nicht zwischengespeicherte) Ansagen zählen; ohne Datenbank kein Deckel möglich → dann aus
  const d = await db(env);
  if (!d) return new Response('no budget db', { status: 503 });
  const cap = +env.TTS_DAILY_CHARS || 20000;
  if ((await peek(d, `tts:all:${day()}`)) + text.length > cap) return new Response('daily limit', { status: 429 });
  if (!(await bump(d, `tts:ip:${ipOf(request)}:${day()}`, text.length, 3000))) return new Response('limit', { status: 429 });
  await bump(d, `tts:all:${day()}`, text.length, Infinity);
  const r = await fetch(`https://texttospeech.googleapis.com/v1/text:synthesize?key=${env.GOOGLE_TTS_KEY}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ input: { text }, voice: { languageCode: code, name: voice }, audioConfig: { audioEncoding: 'MP3', speakingRate: rate } })
  });
  if (!r.ok) return new Response('tts error ' + r.status, { status: 502 });
  const j = await r.json();
  const bin = Uint8Array.from(atob(j.audioContent), c => c.charCodeAt(0));
  const res = new Response(bin, { headers: { 'Content-Type': 'audio/mpeg', 'Cache-Control': 'public, max-age=31536000' } });
  waitUntil(cache.put(key, res.clone()));
  return res;
}
