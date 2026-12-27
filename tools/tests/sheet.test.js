// Blatt unten per Wischen: hoch → groß, runter → halb → klein
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const p = await ctx.newPage(); await p.addInitScript(() => localStorage.setItem('skinavi.terms', '2')); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.route(/^https?:\/\/(?!localhost)/, r => r.fulfill({ status: 404, body: '' }));
  await p.goto('http://localhost:8765/index.html');
  await p.waitForTimeout(6000); await p.evaluate(() => { if (!G) map.fire('load'); });
  await p.waitForFunction(() => typeof G !== 'undefined' && G, null, { timeout: 60000 });
  await p.evaluate(() => { document.getElementById('splash').style.display = 'none'; set3d(false); localStorage.setItem('skinavi.share', '0'); hideSheet(); showSettings(); });
  await p.waitForTimeout(500);
  const cdp = await ctx.newCDPSession(p);
  const swipe = async (x, y0, y1) => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: y0 }] });
    for (let k = 1; k <= 8; k++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y0 + (y1 - y0) * k / 8 }] }); await p.waitForTimeout(16); }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await p.waitForTimeout(450);
  };
  const h = () => p.evaluate(() => Math.round($('sheet').getBoundingClientRect().height) + ' ' + $('sheet').className);
  const top = async () => p.evaluate(() => Math.round($('sheet').getBoundingClientRect().top));
  console.log('Start', await h());
  let t = await top(); await swipe(195, t + 10, t - 300); console.log('hoch am Griff', await h());
  t = await top(); await swipe(195, t + 150, t + 400); console.log('runter im Inhalt (oben gescrollt)', await h());
  t = await top(); await swipe(195, t + 10, t + 250); console.log('runter am Griff', await h());
  t = await top(); await swipe(195, t + 60, t - 200); console.log('hoch im Inhalt', await h());
  // ganz weg wischen: von klein nach unten → zu; von halb kräftig ganz runter → zu (Flo 21.12.)
  t = await top(); await swipe(195, t + 10, t + 600); console.log('runter am Griff (halb → ganz runter)', await h());
  await p.evaluate(() => showSettings()); await p.waitForTimeout(400);
  t = await top(); await swipe(195, t + 10, t + 250); console.log('runter auf klein', await h());
  t = await top(); await swipe(195, t + 10, t + 120); console.log('von klein nochmal runter', await h());
  await p.screenshot({ path: '/tmp/sh1.png' });
  if (errs.length) console.log('ERR', errs);
  await b.close();
})();
