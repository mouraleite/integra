// Service worker do Integra no celular (/vistoria-app/).
// Guarda só a "casca" do app para abrir rápido e mostrar um aviso sem internet. Os dados vêm sempre da rede.
// Estratégia: rede primeiro; se falhar, usa a cópia guardada. Nada de /api/ nem de outros sites passa por aqui.
const CACHE = "integra-celular-v240";
const CASCA = ["/vistoria-app/", "/vistoria-app/logo-ml.png?v=1", "/vistoria-app/icone-192.png?v=2", "/vistoria-app/badge-96.png?v=2"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(CASCA)).catch(() => {}).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys()
    .then((nomes) => Promise.all(nomes.filter((n) => n !== CACHE).map((n) => caches.delete(n))))
    .then(() => self.clients.claim()));
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || !url.pathname.startsWith("/vistoria-app/")) return;
  event.respondWith(fetch(req).then((resp) => {
    if (resp && resp.ok && resp.type === "basic") {
      const copia = resp.clone();
      caches.open(CACHE).then((c) => c.put(req, copia)).catch(() => {});
    }
    return resp;
  }).catch(() => caches.match(req, { ignoreSearch: req.mode === "navigate" }).then((r) => r || (req.mode === "navigate"
    ? new Response('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><body style="font-family:sans-serif;text-align:center;padding:30vh 20px;color:#105436"><h2>Sem internet</h2><p style="color:#64748b">O Integra precisa de internet. Verifique a conexão e abra de novo.</p><button onclick="location.reload()" style="padding:12px 20px;border:0;border-radius:10px;background:#105436;color:#fff;font-weight:700">Tentar de novo</button></body>', { headers: { "Content-Type": "text/html; charset=utf-8" } })
    : Response.error()))));
});

// 10/12/2026: toque na notificação (ex.: "Vendas e distratos atualizados") abre ou traz o app para a tela certa.
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const alvo = (event.notification.data && event.notification.data.url) || "/gestao";
  // 16/12/2026: o app também abre pelos links /gestao (equipe) e /cliente (cliente), apelidos da pasta vistoria-app.
  const doApp = (p) => p.indexOf("/vistoria-app/") === 0 || /^\/(gestao|cliente)(\/|$)/.test(p);
  const ehCliente = (p) => p.indexOf("/cliente.html") >= 0 || /^\/cliente(\/|$)/.test(p);
  event.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((lista) => {
    const caminho = new URL(alvo, self.location.origin).pathname;
    // 15/12/2026: link fora do app (PDF de aviso) abre numa janela nova, mesmo com o app aberto.
    if (!doApp(caminho)) return self.clients.openWindow(alvo);
    const cliente = ehCliente(caminho);
    const aberto = lista.find((c) => { const p = new URL(c.url).pathname; return doApp(p) && ehCliente(p) === cliente; });
    if (aberto && cliente) return aberto.focus().catch(() => null);
    // App já aberto: só troca a tela (sem recarregar, para não perder o que foi buscado).
    if (aberto) { aberto.postMessage({ tipo: "integra-abrir", hash: new URL(alvo, self.location.origin).hash }); return aberto.focus().catch(() => null); }
    return self.clients.openWindow(alvo);
  }));
});

// 11/12/2026: push da regra do app de vistoria (/api/vistoria-app, lib/push.js). Toque abre a aba Novas.
self.addEventListener("push", (event) => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch (e) { d = { corpo: event.data ? event.data.text() : "" }; }
  event.waitUntil(self.registration.showNotification(d.titulo || "Integra", {
    body: d.corpo || "", tag: d.tag || undefined, renotify: !!d.tag,
    icon: "/vistoria-app/icone-192.png?v=2", badge: "/vistoria-app/badge-96.png?v=2",
    data: { url: d.url || "/vistoria-app/#vistoria" }
  }));
});
