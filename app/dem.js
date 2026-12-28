'use strict';
// Höhendaten lesen und daraus Kacheln rechnen (Fels, Hangneigung), alles in EINEM Hintergrund-Thread, damit die Karte nicht ruckelt.
// WICHTIG: Bilddaten nie über ein Canvas auslesen. Safari verrauscht ausgelesene Canvas-Pixel absichtlich (Schutz vor Tracking, immer im
// privaten Modus). Bei Höhenkacheln ist 1 Farbstufe bis zu 256 m → alles „über 45°“, violett (Flo 28.12.). Darum wird das PNG hier selbst entpackt.
const Dem = (() => {
  function core() { // läuft im Worker, ohne Worker im Hauptthread; darf nichts von außen benutzen
    const memo = (m, id, max, f) => {
      let p = m.get(id);
      if (p) { m.delete(id); m.set(id, p); return p; } // zuletzt benutzt nach hinten
      p = f(); m.set(id, p); p.catch(() => m.delete(id)); if (m.size > max) m.delete(m.keys().next().value); return p;
    };
    const tiles = new Map(), slopes = new Map();
    let ras = null;

    // PNG (8 Bit, RGB oder RGBA, nicht verschachtelt) → { w, h, c, d }
    async function unpng(buf) {
      const b = new Uint8Array(buf), v = new DataView(buf); if (v.getUint32(0) !== 0x89504e47) throw new Error('kein PNG');
      let p = 8, w = 0, h = 0, c = 0; const parts = [];
      while (p < b.length) {
        const len = v.getUint32(p), t = v.getUint32(p + 4), o = p + 8;
        if (t === 0x49484452) { w = v.getUint32(o); h = v.getUint32(o + 4); c = { 2: 3, 6: 4 }[b[o + 9]]; if (b[o + 8] !== 8 || !c || b[o + 12]) throw new Error('PNG-Art'); }
        else if (t === 0x49444154) parts.push(b.subarray(o, o + len)); else if (t === 0x49454e44) break;
        p = o + len + 4;
      }
      const raw = new Uint8Array(await new Response(new Blob(parts).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());
      const n = w * c, d = new Uint8Array(n * h); if (raw.length < (n + 1) * h) throw new Error('PNG unvollständig');
      for (let y = 0, s = 0, o = 0; y < h; y++, o += n) {
        const f = raw[s++], u = o - n; d.set(raw.subarray(s, s + n), o); s += n; const e = o + n;
        if (f === 1) for (let i = o + c; i < e; i++) d[i] += d[i - c];
        else if (f === 2) { if (y) for (let i = o; i < e; i++) d[i] += d[i - n]; }
        else if (f === 3) for (let i = o; i < e; i++) d[i] += ((i - c >= o ? d[i - c] : 0) + (y ? d[i - n] : 0)) >> 1;
        else if (f === 4) for (let i = o, j = u; i < e; i++, j++) {
          const A = i - c >= o ? d[i - c] : 0, B = y ? d[j] : 0, C = y && i - c >= o ? d[j - c] : 0, q = B - C, r = A - C, pa = q < 0 ? -q : q, pb = r < 0 ? -r : r, pc = q + r < 0 ? -q - r : q + r;
          d[i] += pa <= pb && pa <= pc ? A : pb <= pc ? B : C;
        }
      }
      return { w, h, c, d };
    }
    // Sehr alte Browser ohne DecompressionStream (die verrauschen auch noch nicht): über das Canvas
    async function viaCanvas(buf) {
      const bmp = await createImageBitmap(new Blob([buf], { type: 'image/png' })), w = bmp.width, h = bmp.height;
      const cv = typeof document === 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
      const g = cv.getContext('2d', { willReadFrequently: true }); g.drawImage(bmp, 0, 0); const d = g.getImageData(0, 0, w, h).data; cv.width = cv.height = 0; return { w, h, c: 4, d };
    }
    async function read(url) {
      const r = await fetch(url); if (!r.ok) throw new Error('png ' + r.status);
      const buf = await r.arrayBuffer(); return typeof DecompressionStream === 'undefined' ? viaCanvas(buf) : unpng(buf);
    }
    // Rohbild mit n Kanälen; keep = 1. Kanal (Neigung) für raster() behalten
    async function png(url, n, keep) {
      const { w, h, c, d } = await read(url); if (keep) { const R = new Uint8Array(w * h); for (let i = 0; i < R.length; i++) R[i] = d[i * c]; ras = { R, w, h }; }
      if (c === n) return d;
      const o = new Uint8Array(w * h * n); for (let i = 0, a = 0, b = 0; i < w * h; i++, a += c, b += n) { o[b] = d[a]; if (n > 1) o[b + 1] = d[a + 1]; if (n > 2) o[b + 2] = d[a + 2]; if (n > 3) o[b + 3] = 255; }
      return o;
    }
    const height = (url, z, x, y) => memo(tiles, z + '/' + x + '/' + y, 40, async () => {
      const { w, c, d } = await read(url.replace('{z}', z).replace('{x}', x).replace('{y}', y)), H = new Float32Array(65536); if (w !== 256) throw new Error('Kachelgröße');
      for (let i = 0, a = 0; i < 65536; i++, a += c) H[i] = d[a] * 256 + d[a + 1] + d[a + 2] / 256 - 32768;
      return H;
    });
    const heights = async (url, z, x, y) => (await height(url, z, x, y)).slice();
    const pic = o => createImageBitmap(new ImageData(o, 256, 256)); // direkt als Bild an die Karte: kein PNG packen und wieder entpacken

    // Fels: steile Hänge (> ~35°) halten keinen Schnee → grau getönt, breiter Kern (±2 Punkte) und weicher Übergang
    async function rock(url, z, x, y) {
      const H = await height(url, z, x, y), o = new Uint8ClampedArray(262144), A = new Float32Array(65536), K = 2, mpp = 40075016.7 / Math.cosh(Math.PI * (1 - 2 * (y + 0.5) / Math.pow(2, z))) / (256 * Math.pow(2, z)), f = 1 / (2 * K * mpp);
      for (let j = 0; j < 256; j++) for (let i = 0; i < 256; i++) {
        const dx = (H[j * 256 + Math.min(255, i + K)] - H[j * 256 + Math.max(0, i - K)]) * f, dy = (H[Math.min(255, j + K) * 256 + i] - H[Math.max(0, j - K) * 256 + i]) * f, g = dx * dx + dy * dy;
        if (g < 0.36) continue; // unter 31°
        const t = Math.min(1, Math.max(0, (Math.atan(Math.sqrt(g)) * 57.2958 - 31) / 19)); A[j * 256 + i] = t * t * (3 - 2 * t);
      }
      for (let j = 0; j < 256; j++) for (let i = 0; i < 256; i++) {
        let a = 0, n = 0; for (let q = Math.max(0, j - 1); q <= Math.min(255, j + 1); q++) for (let p = Math.max(0, i - 1); p <= Math.min(255, i + 1); p++) { a += A[q * 256 + p]; n++; }
        a /= n; if (a < 0.02) continue; const k = (j * 256 + i) * 4; o[k] = 112; o[k + 1] = 122; o[k + 2] = 138; o[k + 3] = 185 * a;
      }
      return pic(o);
    }

    // Neigung je z14-Höhenkachel (6,5 m je Punkt), Rand aus den Nachbarkacheln, sonst sieht man die Kachelkanten
    const slopeOf = (url, tx, ty) => memo(slopes, tx + '/' + ty, 16, async () => {
      const soft = p => p.catch(() => null), get = (a, b) => height(url, 14, a, b), [M, w, e, n, u] = await Promise.all([get(tx, ty), soft(get(tx - 1, ty)), soft(get(tx + 1, ty)), soft(get(tx, ty - 1)), soft(get(tx, ty + 1))]);
      const H = new Float32Array(260 * 260), S = new Float32Array(258 * 258), mpp = 40075016.7 / Math.cosh(Math.PI * (1 - 2 * (ty + 0.5) / 16384)) / (256 * 16384);
      const cl = v => Math.max(0, Math.min(255, v)), edge = (i, j) => { // fehlt der Nachbar: Gefälle am Rand fortsetzen
        const N = i < 0 ? w : i > 255 ? e : j < 0 ? n : j > 255 ? u : M, out = (i < 0 || i > 255) && (j < 0 || j > 255);
        if (N && !out) return N[((j + 256) % 256) * 256 + (i + 256) % 256];
        const a = cl(i), b = cl(j); return 2 * M[b * 256 + a] - M[cl(2 * b - j) * 256 + cl(2 * a - i)];
      };
      for (let j = -2; j < 258; j++) for (let i = -2; i < 258; i++) H[(j + 2) * 260 + i + 2] = i >= 0 && j >= 0 && i < 256 && j < 256 ? M[j * 256 + i] : edge(i, j);
      for (let j = 0; j < 258; j++) for (let i = 0; i < 258; i++) { const q = (j + 1) * 260 + i + 1, a = H[q + 1] - H[q - 1], b = H[q + 260] - H[q - 260]; S[j * 258 + i] = Math.atan(Math.sqrt(a * a + b * b) / 2 / mpp) * 57.29578; }
      return { S, H };
    });
    const lin = (A, r, u, v) => { // bilinear zwischen den Messpunkten; r = Rand des Feldes
      const W = 256 + 2 * r; u = Math.max(0, Math.min(W - 1.001, u - 0.5 + r)); v = Math.max(0, Math.min(W - 1.001, v - 0.5 + r)); const i = u | 0, j = v | 0, a = u - i, b = v - j, q = j * W + i;
      return (A[q] * (1 - a) + A[q + 1] * a) * (1 - b) + (A[q + W] * (1 - a) + A[q + W + 1] * a) * b;
    };
    const COL = s => s >= 45 ? [123, 31, 162] : s >= 40 ? [213, 0, 0] : s >= 35 ? [245, 124, 0] : [253, 216, 53];
    const dot = (o, q, s) => { const c = COL(s); o[q] = c[0]; o[q + 1] = c[1]; o[q + 2] = c[2]; o[q + 3] = 190 * Math.min(1, s - 29.5); }; // unterste Grenze weich
    async function slope(url, z, x, y) {
      const k = Math.pow(2, z - 14), { S } = await slopeOf(url, Math.floor(x / k), Math.floor(y / k)), o = new Uint8ClampedArray(262144), x0 = (x % k) * 256 / k, y0 = (y % k) * 256 / k;
      for (let j = 0; j < 256; j++) for (let i = 0; i < 256; i++) { const s = lin(S, 1, x0 + (i + 0.5) / k, y0 + (j + 0.5) / k); if (s >= 29.5) dot(o, (j * 256 + i) * 4, s); }
      return pic(o);
    }
    // Neigung, Höhe, Richtung der Falllinie an einem Punkt (u, v in Bildpunkten der z14-Kachel)
    async function point(url, x, y, u, v) {
      const { S, H } = await slopeOf(url, x, y), w = lin(H, 2, u + 1, v) - lin(H, 2, u - 1, v), n = lin(H, 2, u, v + 1) - lin(H, 2, u, v - 1);
      return { slope: Math.round(lin(S, 1, u, v)), ele: Math.round(lin(H, 2, u, v)), dir: (Math.atan2(-w, n) * 57.29578 + 360) % 360 };
    }
    // Neigungskachel aus dem mitgelieferten Raster (13 m): von weiter weg gemittelt, nah nur als Ersatz ohne Netz
    async function raster(m, z, x, y) {
      if (!ras) throw new Error('kein Raster');
      const { R, w, h } = ras, n = Math.pow(2, z), o = new Uint8ClampedArray(262144), f = w / (m.mx1 - m.mx0) / n / 256, X0 = (x / n - m.mx0) / (m.mx1 - m.mx0) * w, Y0 = (y / n - m.my0) / (m.my1 - m.my0) * h, k = Math.max(1, Math.round(f));
      for (let j = 0; j < 256; j++) { const v = Math.floor(Y0 + j * f + 1e-6); if (v + k <= 0 || v >= h) continue;
        for (let i = 0; i < 256; i++) { const u = Math.floor(X0 + i * f + 1e-6); if (u + k <= 0 || u >= w) continue;
          let a = 0, r = 0, g = 0, b = 0;
          for (let q = Math.max(0, v); q < Math.min(h, v + k); q++) for (let p = Math.max(0, u); p < Math.min(w, u + k); p++) { const s = R[q * w + p]; if (s < 30) continue; const c = COL(s); a++; r += c[0]; g += c[1]; b += c[2]; }
          if (!a) continue; const t = (j * 256 + i) * 4; o[t] = r / a; o[t + 1] = g / a; o[t + 2] = b / a; o[t + 3] = 190 * a / (k * k); } }
      return pic(o);
    }
    return { png, heights, rock, slope, point, raster };
  }

  let W = null, seq = 0, here = null; const wait = new Map();
  try {
    W = new Worker(URL.createObjectURL(new Blob(['const ops = (' + core + ')();\nonmessage = async e => { const { id, op, a } = e.data; try { const r = await ops[op](...a); postMessage({ id, r }, r && r.buffer ? [r.buffer] : r && typeof ImageBitmap !== "undefined" && r instanceof ImageBitmap ? [r] : []); } catch (err) { postMessage({ id, err: String(err && err.message || err) }); } };'], { type: 'text/javascript' })));
    W.onmessage = e => { const w = wait.get(e.data.id); if (!w) return; wait.delete(e.data.id); e.data.err ? w.rej(new Error(e.data.err)) : w.res(e.data.r); };
    W.onerror = () => { W = null; wait.forEach(w => run(w.op, w.a).then(w.res, w.rej)); wait.clear(); }; // Worker kaputt → im Hauptthread weiter
  } catch (e) { W = null; }
  function run(op, a) {
    if (!W) { here = here || core(); return here[op](...a); }
    return new Promise((res, rej) => { const id = ++seq; wait.set(id, { res, rej, op, a }); W.postMessage({ id, op, a }); });
  }
  return { png: (url, n, keep) => run('png', [new URL(url, location.href).href, n, keep]), heights: (z, x, y) => run('heights', [DEM_URL, z, x, y]), rock: (z, x, y) => run('rock', [DEM_URL, z, x, y]),
    slope: (z, x, y) => run('slope', [DEM_URL, z, x, y]), point: (x, y, u, v) => run('point', [DEM_URL, x, y, u, v]), raster: (m, z, x, y) => run('raster', [m, z, x, y]) };
})();
