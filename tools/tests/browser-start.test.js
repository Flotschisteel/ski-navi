// Start in schwierigen Browsern: Speicher gesperrt → App läuft trotzdem; WebGL aus / Skriptfehler → Meldung statt endlosem Startbild; Standort-Hilfe je Browser
const { chromium } = require('playwright');
let fail = 0; const ok = (c, t) => { console.log((c ? 'OK   ' : 'FAIL ') + t); if (!c) fail++; };
const GL = ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
(async () => {
  const run = async (name, args, opt, init, fn, extra) => {
    const b = await chromium.launch({ args }), p = await (await b.newContext(Object.assign({ viewport: { width: 1100, height: 760 }, locale: 'de-AT', serviceWorkers: 'block' }, opt))).newPage();
    p.errs = []; p.on('pageerror', e => p.errs.push(e.message.slice(0, 100)));
    if (init) await p.addInitScript(init);
    await p.route(/^https?:\/\/(?!localhost)/, r => r.abort()); if (extra) await extra(p);
    await p.goto('http://localhost:8765/', { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(9000);
    await fn(p, await p.evaluate(() => ({ splash: document.getElementById('splash').className, net: typeof G !== 'undefined' && !!G, msg: (document.querySelector('.bootfail') || {}).innerText || '', welcome: /Willkommen/.test(document.body.innerText) })), name);
    if (process.env.SHOT) await p.screenshot({ path: `${process.env.SHOT}/${name}.png` }); await b.close();
  };
  await run('normal', GL, {}, null, async (p, s, n) => ok(s.splash === 'done' && s.net && s.welcome && !s.msg && !p.errs.length, n + ': startet ' + p.errs));
  await run('speicher-gesperrt', GL, {}, () => ['localStorage', 'sessionStorage'].forEach(k => Object.defineProperty(window, k, { configurable: true, get() { throw new DOMException('Access is denied for this document.', 'SecurityError'); } })), async (p, s, n) => ok(s.splash === 'done' && s.net && s.welcome && !s.msg && !p.errs.length, n + ': startet ' + p.errs));
  await run('webgl-aus', ['--disable-gpu', '--disable-3d-apis'], {}, null, async (p, s, n) => ok(/Karte kann hier nicht starten/.test(s.msg) && /Grafikbeschleunigung/.test(s.msg), n + ': Meldung mit Anleitung'));
  await run('skript-fehlt', GL, {}, null, async (p, s, n) => ok(/konnte nicht starten/.test(s.msg), n + ': Meldung statt Startbild'), p => p.route(/maplibre-gl\.js/, r => r.abort()));
  for (const [n, userAgent, re] of [
    ['chrome-iphone', 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/143.0.7499.38 Mobile/15E148 Safari/604.1', /Apps › Chrome › Standort/],
    ['chrome-android', 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36', /Berechtigungen › Standort/],
    ['chrome-pc', undefined, /Der Browser gibt/]]) await run(n, GL, { userAgent }, () => localStorage.setItem('skinavi.terms', '2'), async (p, s) => { const t = await p.evaluate(() => { showGpsHelp(); return document.getElementById('sheetBody').innerText; }); ok(re.test(t) && !/Safari/.test(t), n + ': passende Standort-Hilfe'); });
  console.log(fail ? fail + ' Fehler' : 'alle ok'); process.exit(fail ? 1 : 0);
})();
