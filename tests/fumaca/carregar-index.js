// Teste de fumaça: abre o index.html servido localmente e falha se algum script do próprio Integra der erro ao carregar.
// Erros de sites externos (CDN bloqueado, Firebase, Supabase sem login) não contam: só arquivos deste repositório.
// Uso: node tests/fumaca/carregar-index.js  (precisa do playwright instalado)
const http = require("http");
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");

const RAIZ = path.resolve(__dirname, "..", "..");
const TIPOS = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".ico": "image/x-icon", ".webmanifest": "application/manifest+json" };

function servidor() {
  return http.createServer((req, res) => {
    const u = decodeURIComponent(new URL(req.url, "http://x").pathname);
    let f = path.join(RAIZ, u === "/" ? "index.html" : u);
    if (!f.startsWith(RAIZ) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { "Content-Type": TIPOS[path.extname(f)] || "application/octet-stream" });
    fs.createReadStream(f).pipe(res);
  });
}

(async () => {
  const srv = servidor();
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const base = "http://127.0.0.1:" + srv.address().port;
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const erros = [];
  const faltando = [];
  page.on("pageerror", (e) => {
    const pilha = String(e.stack || "");
    if (pilha.includes(base)) erros.push(String(e.message).slice(0, 200) + " | " + (pilha.split("\n").find((l) => l.includes(base)) || "").trim());
  });
  page.on("response", (r) => {
    if (r.url().startsWith(base) && r.status() === 404 && /\.(js|css)(\?|$)/.test(r.url())) faltando.push(r.url().replace(base, ""));
  });
  await page.route((u) => !u.href.startsWith(base), (rota) => rota.abort());
  await page.goto(base + "/index.html", { waitUntil: "load", timeout: 120000 });
  await page.waitForTimeout(3000);
  await browser.close();
  srv.close();
  // Erros que só acontecem porque o teste bloqueia a internet (bibliotecas de CDN ausentes).
  const DE_CDN = /pdfjsLib|GlobalWorkerOptions|firebase is not defined|Chart is not defined|XLSX is not defined|supabase is not defined|lucide is not defined|jspdf/i;
  const reais = erros.filter((m) => !DE_CDN.test(m));
  if (faltando.length) console.log("Arquivos não encontrados:\n  " + faltando.join("\n  "));
  if (reais.length) console.log("Erros de script do Integra:\n  " + reais.join("\n  "));
  console.log(`fumaça: ${reais.length} erro(s), ${faltando.length} arquivo(s) faltando, ${erros.length - reais.length} ignorado(s) por CDN bloqueado`);
  process.exit(reais.length || faltando.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
