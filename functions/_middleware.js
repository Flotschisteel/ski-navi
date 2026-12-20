// Alte Adresse ski-navi.pages.dev leitet dauerhaft auf den neuen Namen a2bski.pages.dev um (Pfad + Query bleiben).
export async function onRequest({ request, next }) {
  const url = new URL(request.url);
  if (url.hostname === 'ski-navi.pages.dev') {
    url.hostname = 'a2bski.pages.dev';
    return Response.redirect(url.toString(), 301);
  }
  return next();
}
