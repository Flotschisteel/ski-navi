// Einzige Stelle für Name, Wohnort und App-E-Mail (Impressum, Datenschutz, Nutzungsbedingungen, Über-Blatt).
// Ohne E-Mail steht als Kontakt der Feedback-Knopf; ohne Name oder Ort wird nichts angezeigt.
window.OWNER = { name: 'Florian Fehleisen', ort: 'Fohnsdorf', mail: 'a2bski.info@gmail.com' };
window.ownerHtml = () => {
  const o = window.OWNER, e = s => s.replace(/[&<>"]/g, c => '&#' + c.charCodeAt(0) + ';');
  if (!o.name || !o.ort) return '';
  return `<b>Medieninhaber:</b> ${e(o.name)}, ${e(o.ort)}, Österreich<br><b>Kontakt:</b> ${o.mail ? `<a href="mailto:${e(o.mail)}">${e(o.mail)}</a>` : 'über den Knopf „Feedback“ in der App'}<br>A2B Ski ist ein privates Projekt und informiert über Wege, Lifte und Verhältnisse in Skigebieten.`;
};
document.querySelectorAll('[data-owner]').forEach(el => { const h = window.ownerHtml(); if (h) { el.innerHTML = h; el.hidden = false; } });
