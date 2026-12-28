// Safari verrauscht ausgelesene Canvas-Pixel (Schutz vor Tracking, privater Modus). Höhen, Neigung, Fels und Seile dürfen sich davon nicht ändern
// (Flo 28.12.: „da ist alles violett“). Der Schutz wird hier nachgestellt, im Hauptthread und in den Workern. Braucht Internet (s3) und PORT (8765).
const { chromium } = require('playwright');
let fail = 0; const ok = (c, t) => { console.log((c ? 'OK   ' : 'FAIL ') + t); if (!c) fail++; };
const schutz = () => {
  const f = function () {
    const n = c => { if (!c) return; const g = c.prototype.getImageData; c.prototype.getImageData = function (...a) { const r = g.apply(this, a), d = r.data; for (let i = 0; i < d.length; i++) if (i % 4 < 3 && d[i | 3]) d[i] += ((Math.imul(i + 17, 2654435761) >>> 29) % 3) - 1; return r; }; };
    n(self.CanvasRenderingContext2D); n(self.OffscreenCanvasRenderingContext2D);
  };
  f(); const B = self.Blob; self.Blob = function (p, o) { return new B(o && /javascript/.test(o.type) ? ['(' + f + ')();\n', ...p] : p || [], o); }; self.Blob.prototype = B.prototype;
};
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const run = async mit => {
    const p = await (await b.newContext({ viewport: { width: 300, height: 500 }, serviceWorkers: 'block' })).newPage(), errs = []; p.on('pageerror', e => errs.push(e.message));
    if (mit) await p.addInitScript(schutz);
    await p.addInitScript(() => { localStorage.setItem('skinavi.lang', 'de'); localStorage.setItem('skinavi.terms', '2'); localStorage.setItem('skinavi.beta1', '1'); localStorage.setItem('skinavi.share', '0'); });
    await p.route(/^https?:\/\/(?!localhost)/, r => /elevation-tiles-prod/.test(r.request().url()) ? r.continue() : r.fulfill({ status: 404, body: '' }));
    await p.goto(`http://localhost:${process.env.PORT || 8765}/index.html`);
    await p.waitForFunction(() => typeof G !== 'undefined' && G && SkiTerrain.ready() && Object.keys(CABLE).length > 20, null, { timeout: 60000 });
    const r = await p.evaluate(async () => {
      map.painter.render = () => {};
      const noisy = (() => { const g = Object.assign(document.createElement('canvas'), { width: 8, height: 8 }).getContext('2d'); g.fillStyle = '#808080'; g.fillRect(0, 0, 8, 8); return g.getImageData(0, 0, 8, 8).data.some((v, i) => i % 4 < 3 && v !== 128); })();
      const sum = a => { let s = 0; for (let i = 0; i < a.length; i++) s = (s * 31 + a[i]) | 0; return s; };
      const violett = async bmp => { const gl = Object.assign(document.createElement('canvas'), { width: 256, height: 256 }).getContext('webgl', { preserveDrawingBuffer: true }), t = gl.createTexture(), f = gl.createFramebuffer(), d = new Uint8Array(262144); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bmp); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); gl.readPixels(0, 0, 256, 256, gl.RGBA, gl.UNSIGNED_BYTE, d); let v = 0; for (let i = 0; i < d.length; i += 4) if (d[i + 3] && d[i + 2] > d[i]) v++; return v / 65536; };
      const c = [10.113971, 47.213954], x = Math.floor((c[0] + 180) / 360 * 16384), y = Math.floor(maplibregl.MercatorCoordinate.fromLngLat(c).y * 16384), xy = z => [x >> (14 - z), y >> (14 - z)];
      const out = { noisy, raster: sum(SkiTerrain.grid().px), hoehen: sum(await Dem.heights(13, ...xy(13))), punkt: await SkiTerrain.fine(c), nah: await violett(await Dem.slope(14, x, y)), seil: Math.round(Math.max(...Object.values(CABLE).flatMap(s => s.dh || []))) };
      const g = SkiTerrain.grid(); { const o = map.style._order.map(id => LIES.test(map.style._layers[id].type)); out.folge = o.lastIndexOf(true) < o.indexOf(false); } out.fern = await violett(await Dem.raster({ mx0: g.mx0, mx1: g.mx1, my0: g.my0, my1: g.my1 }, 12, ...xy(12))); return out;
    });
    ok(!errs.length, (mit ? 'mit' : 'ohne') + ' Schutz: keine Skriptfehler ' + errs.slice(0, 2)); return r;
  };
  const [a, m] = await Promise.all([run(false), run(true)]);
  ok(!a.noisy && m.noisy, 'Safari-Schutz ist nachgestellt');
  for (const k of ['raster', 'hoehen', 'punkt', 'nah', 'fern', 'seil']) ok(JSON.stringify(a[k]) === JSON.stringify(m[k]), `${k}: gleich mit und ohne Schutz (${JSON.stringify(a[k])}${JSON.stringify(a[k]) === JSON.stringify(m[k]) ? '' : ' / ' + JSON.stringify(m[k])})`);
  ok(a.folge, 'Ebenen in 3D: erst alles Liegende, dann alles Stehende (sonst wird das Gelände mehrfach gezeichnet)');
  ok(a.nah < 0.3 && a.nah > 0.005, `Kriegerhorn: ${Math.round(a.nah * 100)} % der Kachel über 45°`);
  await b.close(); console.log(fail ? fail + ' Fehler' : 'alle ok'); process.exit(fail ? 1 : 0);
})();
