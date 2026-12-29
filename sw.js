// Funciona sem internet: guarda a app e as letras na primeira visita.
const V = 'salao-v207';
const APP = ['./', 'index.html', 'manifest.webmanifest', 'css/app.css', 'js/app.js', 'js/db.js', 'js/util.js', 'js/model.js', 'js/agenda.js', 'js/marcacao.js', 'js/caixa.js', 'js/clientes.js', 'js/menu.js', 'js/relatorios.js', 'js/stock.js', 'js/contab.js', 'js/fecho.js', 'js/encomendas.js', 'js/destinos.js', 'js/pdf.js', 'js/depositos.js', 'js/fechopdf.js', 'js/fechocaixa.js', 'js/series.js', 'js/sync.js', 'js/espera.js', 'js/vagas.js', 'js/lembretes.js', 'js/precos.js', 'js/gastos.js', 'js/formula.js', 'js/tamanhos.js', 'icons/icon-192.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(V).then(c => c.addAll(APP)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (u.origin === location.origin) {
    // a app: rede primeiro (para receber atualizações). Se não houver internet, ou o site falhar
    // (erro, página em falta, site desligado), abre a última versão guardada no telemóvel.
    const guardada = () => caches.match(e.request, { ignoreSearch: true }).then(r => r || (e.request.mode === 'navigate' ? caches.match('index.html') : null));
    e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(r => {
      if (r.ok) { const c = r.clone(); caches.open(V).then(k => k.put(e.request, c)); return r; }
      return guardada().then(g => g || r);
    }).catch(() => guardada().then(g => g || Response.error())));
  } else if (/fonts\.(googleapis|gstatic)\.com$/.test(u.hostname)) {
    e.respondWith(caches.match(e.request).then(r => r || fetch(e.request).then(n => { const c = n.clone(); caches.open(V).then(k => k.put(e.request, c)); return n; })));
  }
});
