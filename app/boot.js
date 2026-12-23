// Läuft als erstes Skript: Die App darf nie stumm auf dem Startbild stehen bleiben.
// 1) Browser mit gesperrtem Speicher (Cookies blockiert): localStorage durch einen Speicher im Arbeitsspeicher ersetzen
// 2) Grafik (WebGL) aus oder Startfehler: verständliche Meldung statt endlosem Startbild
(() => {
  const memory = () => { const m = new Map(); return { getItem: k => (m.has(String(k)) ? m.get(String(k)) : null), setItem: (k, v) => { m.set(String(k), String(v)); }, removeItem: k => { m.delete(String(k)); }, clear: () => m.clear(), key: i => [...m.keys()][i] ?? null, get length() { return m.size; } }; };
  for (const n of ['localStorage', 'sessionStorage']) {
    try { window[n].getItem('x'); if (!window[n]) throw 0; } catch (e) { try { Object.defineProperty(window, n, { value: memory(), configurable: true }); } catch (e2) {} }
  }

  const T = {
    de: { gl: 'Die Karte kann hier nicht starten', glx: 'Dein Browser hat die 3D-Grafik (WebGL) ausgeschaltet. So geht es:', st: ['Browser-Einstellungen öffnen, bei Chrome: Einstellungen › System.', '„Grafikbeschleunigung“ einschalten.', 'Browser ganz schließen und neu öffnen.'], mo: ['Link in Safari (iPhone) oder Chrome (Android) öffnen, nicht in WhatsApp oder Instagram.', 'Stromsparmodus ausschalten.', 'Andere Apps schließen und neu laden.', 'iPhone: Blockierungsmodus für diese Seite ausschalten.'], er: 'Die App konnte nicht starten', erx: 'Bitte neu laden. Hilft das nicht, öffne die Seite in einem anderen Browser.', re: 'Neu laden' },
    en: { gl: 'The map cannot start here', glx: 'Your browser has 3D graphics (WebGL) turned off. To fix it:', st: ['Open your browser settings, in Chrome: Settings › System.', 'Turn on “graphics acceleration”.', 'Close the browser completely and open it again.'], mo: ['Open the link in Safari (iPhone) or Chrome (Android), not inside WhatsApp or Instagram.', 'Turn off low power mode.', 'Close other apps and reload.', 'iPhone: turn off Lockdown Mode for this page.'], er: 'The app could not start', erx: 'Please reload. If that does not help, open the page in another browser.', re: 'Reload' },
    nl: { gl: 'De kaart kan hier niet starten', glx: 'Je browser heeft 3D-graphics (WebGL) uitgeschakeld. Zo los je het op:', st: ['Open de browserinstellingen, in Chrome: Instellingen › Systeem.', 'Zet „grafische versnelling” aan.', 'Sluit de browser helemaal en open hem opnieuw.'], mo: ['Open de link in Safari (iPhone) of Chrome (Android), niet in WhatsApp of Instagram.', 'Zet de energiebesparing uit.', 'Sluit andere apps en laad opnieuw.', 'iPhone: zet de isolatiemodus uit voor deze pagina.'], er: 'De app kon niet starten', erx: 'Laad de pagina opnieuw. Helpt dat niet, open de pagina dan in een andere browser.', re: 'Opnieuw laden' },
    es: { gl: 'El mapa no puede iniciarse aquí', glx: 'Tu navegador tiene desactivados los gráficos 3D (WebGL). Solución:', st: ['Abre los ajustes del navegador, en Chrome: Configuración › Sistema.', 'Activa la «aceleración gráfica».', 'Cierra el navegador por completo y vuelve a abrirlo.'], mo: ['Abre el enlace en Safari (iPhone) o Chrome (Android), no dentro de WhatsApp o Instagram.', 'Desactiva el modo de ahorro de batería.', 'Cierra otras apps y recarga.', 'iPhone: desactiva el modo de aislamiento para esta página.'], er: 'La app no pudo iniciarse', erx: 'Recarga la página. Si no funciona, ábrela en otro navegador.', re: 'Recargar' }
  };
  const lang = () => { const l = (localStorage.getItem('skinavi.lang') || navigator.language || 'de').slice(0, 2); return T[l] || T.en; };
  const hasGl = () => { try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch (e) { return false; } };
  let firstError = '', shown = false;
  const started = () => document.getElementById('splash').classList.contains('done');
  function fail() {
    if (shown || started()) return; shown = true;
    const t = lang(), gl = hasGl(), box = document.createElement('div'), el = (tag, txt, cls) => { const x = document.createElement(tag); x.textContent = txt; if (cls) x.className = cls; return x; };
    box.className = 'bootfail notranslate'; box.append(el('h2', gl ? t.er : t.gl), el('p', gl ? t.erx : t.glx));
    if (!gl) { const ol = document.createElement('ol'); (/iPhone|iPad|Android/i.test(navigator.userAgent) ? t.mo : t.st).forEach(s => ol.append(el('li', s))); box.append(ol); }
    const b = el('button', t.re); b.onclick = () => location.reload(); box.append(b);
    if (firstError) box.append(el('small', 'Info: ' + firstError));
    const s = document.getElementById('splash'); s.querySelector('.load')?.remove(); s.append(box);
  }
  // Fehler in den eigenen Skripten vor dem Start: kurz warten, ob die App trotzdem hochkommt
  window.addEventListener('error', e => {
    if (started()) return;
    if (!firstError) firstError = (hasGl() ? String(e.message || 'Skript nicht geladen') : 'WebGL aus').slice(0, 120);
    setTimeout(fail, 4000);
  }, true);
})();
