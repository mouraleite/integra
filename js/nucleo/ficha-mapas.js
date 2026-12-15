/* 15/12/2026: Ficha do cliente › mapas do empreendimento.
 * - Janela "Mapas do lote" (quase tela cheia): Google Maps do bairro à esquerda e o mapa do Projeto urbanístico à direita.
 *   Abre pelo botão "Ver mapas" e pelo selo "Necessário Upload do KMZ" quando o empreendimento não tem KMZ.
 * - Cartão "Mapa do empreendimento" (aba Vizinhos): lista o mapa geral e o da quadra do lote, com Visualizar e Baixar.
 * - Aba "Mapa do Empreendimento" da ficha: os dois mapas lado a lado, com Visualizar, Baixar e Abrir em nova aba.
 * Os mapas vêm de MapasEmp.mapasDoEmpreendimento (js/nucleo/mapa-empreendimentos.js). O Google Maps usa a
 * busca pública (?q=…&output=embed), sem chave.
 */
(function () {
  "use strict";
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const icones = () => { if (window.lucide) window.lucide.createIcons(); };

  // "TATUÍ - JARDIM DAS FLORES" → "JARDIM DAS FLORES, TATUÍ, Brasil"
  function buscaGoogle(empNome, empId) {
    let n = String(empNome || (typeof window.knownCostCenterName === "function" ? window.knownCostCenterName(empId) : "") || "").trim();
    n = n.replace(/^\s*\d{3,6}\s*-\s*/, "").replace(/_/g, " ").trim();
    if (!n) return "";
    const partes = n.split(/\s+-\s+|\s*-\s+|\s+-\s*/).map((x) => x.trim()).filter(Boolean);
    if (partes.length >= 2) return partes.slice(1).join(" ") + ", " + partes[0] + ", Brasil";
    return n + ", Brasil";
  }
  const urlGoogle = (q, embed) => "https://www.google.com/maps?q=" + encodeURIComponent(q) + (embed ? "&output=embed" : "");
  const ehImagem = (nome) => /\.(jpe?g|png|gif|webp)$/i.test(String(nome || ""));

  // Lê os mapas do empreendimento: a quadra do lote primeiro, depois o(s) geral(is).
  async function carregar(empId, unidade, bloco, empNome) {
    const ctx = { empId: String(empId || ""), unidade: String(unidade || ""), empNome: empNome || "", itens: [], quadra: "", sel: 0, erro: "" };
    if (!ctx.empNome && typeof window.knownCostCenterName === "function") ctx.empNome = window.knownCostCenterName(ctx.empId);
    if (window.MapasEmp && ctx.empId) {
      try {
        const mp = await window.MapasEmp.mapasDoEmpreendimento(ctx.empId);
        const q = window.MapasEmp.quadraDoLote(ctx.unidade) || window.MapasEmp.normQ(String(bloco || "").trim());
        ctx.quadra = q;
        const qd = q && mp.quadras ? mp.quadras[q] : null;
        if (qd && qd.url) ctx.itens.push({ rot: "Quadra " + q, nome: qd.nome, url: qd.url });
        (mp.geral || []).forEach((g, i, arr) => { if (g.url) ctx.itens.push({ rot: "Mapa geral" + (arr.length > 1 ? " " + (i + 1) : ""), nome: g.nome, url: g.url }); });
      } catch (e) { ctx.erro = (e && e.message) || "Falha ao ler os mapas."; }
    }
    window._fichaMapasAtual = ctx;
    return ctx;
  }

  function nomeArquivo(ctx, it) {
    const ext = (String(it.nome || "").match(/\.[A-Za-z0-9]+$/) || [".pdf"])[0];
    const base = (ctx.empId + " " + (ctx.empNome || "") + " " + it.rot).replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim();
    return base + ext;
  }

  async function baixar(i) {
    const ctx = window._fichaMapasAtual; const it = ctx && ctx.itens[i]; if (!it) return;
    try {
      const r = await fetch(it.url);
      if (!r.ok) throw new Error("HTTP " + r.status);
      const blob = await r.blob();
      const u = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = u; a.download = nomeArquivo(ctx, it);
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(u), 4000);
    } catch (e) { window.open(it.url, "_blank", "noopener"); }
  }
  function visualizar(i) {
    const ctx = window._fichaMapasAtual; const it = ctx && ctx.itens[i]; if (!it) return;
    const v = document.createElement("div");
    v.className = "fm-modal fm-modal-cheio";
    v.innerHTML = `<div class="fm-caixa"><div class="fm-topo"><div><h3>${esc(it.rot)}</h3><p>${esc([ctx.empId, ctx.empNome].filter(Boolean).join(" - "))}</p></div>
      <button type="button" class="btn btn-fechar">Fechar</button></div><div class="fm-zoom fm-zoom-cheio"></div></div>`;
    const sair = () => { v.remove(); document.removeEventListener("keydown", tecla, true); };
    const tecla = (e) => { if (e.key === "Escape") { e.stopPropagation(); sair(); } };
    v.querySelector(".btn-fechar").onclick = sair;
    v.addEventListener("mousedown", (e) => { if (e.target === v) sair(); });
    document.addEventListener("keydown", tecla, true);
    document.body.appendChild(v);
    montarVisor(v.querySelector(".fm-zoom"), it);
  }
  function novaAba(i) {
    const ctx = window._fichaMapasAtual; const it = ctx && ctx.itens[i]; if (it) window.open(it.url, "_blank", "noopener");
  }

  // Conteúdo do visualizador do mapa do projeto (lado direito). 15/12/2026: visor próprio (pdf.js → imagem com zoom e arrastar).
  function visorHtml(ctx) {
    if (!ctx.itens.length) {
      return `<div class="fm-vazio"><i data-lucide="map-off"></i><strong>Nenhum mapa no Projeto urbanístico para este empreendimento.</strong><span>Envie em Configurações › Projeto urbanístico.</span></div>`;
    }
    return `<div class="fm-zoom" data-fmvisor="${ctx.sel}"><div class="fm-carregando">Abrindo o mapa…</div></div>`;
  }

  /* ---------- visor com zoom (roda do mouse), arrastar e "Ajustar" ---------- */
  const cacheImg = new Map(); // url → Promise<{src, w, h}>
  function pdfjs() { return window.pdfjsLib || window["pdfjs-dist/build/pdf"] || null; }
  function rasterizar(url, nome) {
    if (cacheImg.has(url)) return cacheImg.get(url);
    const pr = (async () => {
      if (ehImagem(nome)) {
        const img = new Image();
        await new Promise((ok, erro) => { img.onload = ok; img.onerror = () => erro(new Error("Não abriu a imagem.")); img.src = url; });
        return { src: url, w: img.naturalWidth, h: img.naturalHeight };
      }
      const lib = pdfjs();
      if (!lib) throw new Error("Leitor de PDF indisponível.");
      const doc = await lib.getDocument({ url }).promise;
      const pg = await doc.getPage(1);
      const v1 = pg.getViewport({ scale: 1 });
      // Alta resolução para dar zoom sem borrar, com teto de ~36 milhões de pixels.
      let esc_ = Math.min(8000 / Math.max(v1.width, v1.height), Math.sqrt(36e6 / (v1.width * v1.height)));
      esc_ = Math.max(1, esc_);
      const vp = pg.getViewport({ scale: esc_ });
      const cv = document.createElement("canvas");
      cv.width = Math.floor(vp.width); cv.height = Math.floor(vp.height);
      const c2 = cv.getContext("2d");
      c2.fillStyle = "#fff"; c2.fillRect(0, 0, cv.width, cv.height);
      await pg.render({ canvasContext: c2, viewport: vp }).promise;
      const blob = await new Promise((ok) => cv.toBlob(ok, "image/png"));
      return { src: URL.createObjectURL(blob), w: cv.width, h: cv.height };
    })();
    cacheImg.set(url, pr);
    pr.catch(() => cacheImg.delete(url));
    return pr;
  }
  async function montarVisor(el, it) {
    if (!el || !it) return;
    el.innerHTML = `<div class="fm-carregando">Abrindo o mapa…</div>`;
    let r;
    try { r = await rasterizar(it.url, it.nome); }
    catch (e) {
      el.innerHTML = `<iframe src="${esc(it.url)}#view=Fit&navpanes=0&pagemode=none" title="${esc(it.rot)}"></iframe>`;
      return;
    }
    el.innerHTML = `<img class="fm-zimg" src="${esc(r.src)}" alt="${esc(it.rot)}" draggable="false">
      <div class="fm-zbar">
        <button type="button" data-fmz="-" title="Diminuir">−</button>
        <span data-fmzp>100%</span>
        <button type="button" data-fmz="+" title="Aumentar">+</button>
        <button type="button" data-fmz="fit" title="Ver o mapa inteiro">Ajustar</button>
      </div>
      <div class="fm-zdica">Roda do mouse: zoom · arraste para mover · duplo clique: aproximar</div>`;
    const img = el.querySelector(".fm-zimg");
    const st = { k: 1, x: 0, y: 0, fit: 1 };
    const aplicar = () => {
      img.style.transform = `translate(${st.x}px, ${st.y}px) scale(${st.k})`;
      const p = el.querySelector("[data-fmzp]"); if (p) p.textContent = Math.round(st.k / st.fit * 100) + "%";
    };
    const ajustar = () => {
      const W = el.clientWidth, H = el.clientHeight;
      if (!W || !H) return;
      st.fit = Math.min(W / r.w, H / r.h) * 0.98;
      st.k = st.fit; st.x = (W - r.w * st.k) / 2; st.y = (H - r.h * st.k) / 2;
      aplicar();
    };
    const zoom = (f, cx, cy) => {
      const W = el.clientWidth, H = el.clientHeight;
      if (cx == null) { cx = W / 2; cy = H / 2; }
      const nk = Math.max(st.fit * 0.5, Math.min(st.fit * 40, st.k * f));
      const f2 = nk / st.k;
      st.x = cx - (cx - st.x) * f2; st.y = cy - (cy - st.y) * f2; st.k = nk;
      aplicar();
    };
    img.style.transformOrigin = "0 0";
    img.style.width = r.w + "px"; img.style.height = r.h + "px";
    ajustar();
    el.addEventListener("wheel", (e) => {
      e.preventDefault();
      const b = el.getBoundingClientRect();
      zoom(e.deltaY < 0 ? 1.2 : 1 / 1.2, e.clientX - b.left, e.clientY - b.top);
    }, { passive: false });
    el.addEventListener("dblclick", (e) => { const b = el.getBoundingClientRect(); zoom(2, e.clientX - b.left, e.clientY - b.top); });
    let arr = null;
    el.addEventListener("pointerdown", (e) => {
      if (e.target.closest(".fm-zbar")) return;
      arr = { px: e.clientX, py: e.clientY, x: st.x, y: st.y }; el.setPointerCapture(e.pointerId); el.classList.add("is-arrastando");
    });
    el.addEventListener("pointermove", (e) => { if (!arr) return; st.x = arr.x + e.clientX - arr.px; st.y = arr.y + e.clientY - arr.py; aplicar(); });
    const solta = () => { arr = null; el.classList.remove("is-arrastando"); };
    el.addEventListener("pointerup", solta); el.addEventListener("pointercancel", solta);
    el.querySelector(".fm-zbar").addEventListener("click", (e) => {
      const b = e.target.closest("[data-fmz]"); if (!b) return;
      const v = b.dataset.fmz;
      if (v === "fit") ajustar(); else zoom(v === "+" ? 1.4 : 1 / 1.4);
    });
    if (window.ResizeObserver) { let w0 = el.clientWidth; new ResizeObserver(() => { if (Math.abs(el.clientWidth - w0) > 4) { w0 = el.clientWidth; ajustar(); } }).observe(el); }
  }
  function montarVisores(raiz) {
    const ctx = window._fichaMapasAtual; if (!ctx) return;
    (raiz || document).querySelectorAll("[data-fmvisor]").forEach((el) => {
      if (el.dataset.fmok) return; el.dataset.fmok = "1";
      montarVisor(el, ctx.itens[+el.dataset.fmvisor] || ctx.itens[0]);
    });
  }

  /* ---------- Google Maps do bairro com o contorno (OpenStreetMap) ---------- */
  const normTxt = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/\s+/g, " ").trim();
  function partesEmp(empNome, empId) {
    let n = String(empNome || (typeof window.knownCostCenterName === "function" ? window.knownCostCenterName(empId) : "") || "").trim();
    n = n.replace(/^\s*\d{3,6}\s*-\s*/, "").replace(/_/g, " ").trim();
    const p = n.split(/\s*-\s*/).map((x) => x.trim()).filter(Boolean);
    return p.length >= 2 ? { cidade: p[0], bairro: p.slice(1).join(" ") } : { cidade: "", bairro: n };
  }
  const cacheBairro = new Map();
  function acharBairro(bairro, cidade) {
    const chave = normTxt(bairro + "|" + cidade);
    if (cacheBairro.has(chave)) return cacheBairro.get(chave);
    const pr = (async () => {
      const busca = async (q) => {
        const u = "https://nominatim.openstreetmap.org/search?format=jsonv2&polygon_geojson=1&addressdetails=1&countrycodes=br&limit=8&q=" + encodeURIComponent(q);
        const r = await fetch(u, { headers: { "Accept-Language": "pt-BR" } });
        return r.ok ? r.json() : [];
      };
      const cid = normTxt(cidade);
      const daCidade = (x) => !cid || normTxt(x.display_name).includes(cid);
      // 15/12/2026: "DESMEMBRAMENTO GLEBA C" não é bairro: tira o ruído; sem nome que sobre, vai direto para a cidade.
      const limpo = normTxt(bairro).replace(/\b(DESMEMBRAMENTO|GLEBA|LOTEAMENTO|RESIDENCIAL|CONDOMINIO|FASE|ETAPA|[A-Z]|[IVX]+|\d+)\b/g, " ").replace(/\s+/g, " ").trim();
      const TIPOS = ["suburb", "neighbourhood", "quarter", "residential", "hamlet", "city_district", "borough"];
      if (limpo.length >= 3) {
        const lista = (await busca([bairro, cidade, "São Paulo", "Brasil"].filter(Boolean).join(", ")))
          .filter((x) => daCidade(x) && TIPOS.includes(x.addresstype) && normTxt(x.name) !== cid);
        const poli = lista.find((x) => x.geojson && /Polygon/.test(x.geojson.type));
        if (poli) return { tipo: "poligono", geo: poli.geojson, lat: +poli.lat, lon: +poli.lon };
        const pt = lista[0];
        if (pt) return { tipo: "ponto", lat: +pt.lat, lon: +pt.lon, bb: (pt.boundingbox || []).map(Number) };
      }
      if (cidade) {
        const cs = await busca(cidade + ", São Paulo, Brasil");
        const c = cs.find((x) => ["city", "town", "municipality", "village"].includes(x.addresstype) && normTxt(x.name) === cid) || cs[0];
        if (c) return { tipo: "cidade", lat: +c.lat, lon: +c.lon, bb: (c.boundingbox || []).map(Number) };
      }
      return null;
    })();
    cacheBairro.set(chave, pr);
    pr.catch(() => cacheBairro.delete(chave));
    return pr;
  }
  async function montarGoogle(el) {
    const cidade = el.dataset.fmcidade || "";
    const qCidade = cidade ? cidade + ", SP, Brasil" : (el.dataset.fmq || "");
    const linkGoogle = (q) => { const col = el.closest(".fm-col"); const a = col && col.querySelector("header a"); if (a && q) a.href = urlGoogle(q, false); };
    const embed = (q) => { linkGoogle(q); el.innerHTML = `<iframe src="${esc(urlGoogle(q, true))}" title="Google Maps" loading="lazy" referrerpolicy="no-referrer-when-downgrade"></iframe>`; };
    let achado = null;
    if (window.L) { try { achado = await acharBairro(el.dataset.fmbairro || "", cidade); } catch (e) {} }
    if (!achado || !window.L) return embed(achado && achado.tipo !== "cidade" ? (el.dataset.fmq || qCidade) : qCidade);
    if (achado.tipo === "cidade") linkGoogle(qCidade);
    el.innerHTML = `<div class="fm-gmap"></div><div class="fm-gleg"></div>`;
    const box = el.querySelector(".fm-gmap");
    // Zoom pela roda do mouse, sem Ctrl.
    const map = L.map(box, { zoomControl: true, attributionControl: false, scrollWheelZoom: true, wheelPxPerZoomLevel: 80 });
    const ruas = L.tileLayer("https://{s}.google.com/vt/lyrs=m&x={x}&y={y}&z={z}", { maxZoom: 21, subdomains: ["mt0", "mt1", "mt2", "mt3"] });
    const sat = L.tileLayer("https://{s}.google.com/vt/lyrs=y&x={x}&y={y}&z={z}", { maxZoom: 21, subdomains: ["mt0", "mt1", "mt2", "mt3"] });
    box._fmMap = map;
    map.setView([achado.lat, achado.lon], achado.tipo === "cidade" ? 13 : 15);
    ruas.addTo(map);
    L.control.layers({ "Mapa": ruas, "Satélite": sat }, {}, { position: "topright" }).addTo(map);
    const estilo = { color: "#dc2626", weight: 3, fillColor: "#dc2626", fillOpacity: 0.08, dashArray: "6 4" };
    let leg;
    if (achado.tipo === "poligono") {
      const forma = L.geoJSON(achado.geo, { style: estilo }).addTo(map);
      map.fitBounds(forma.getBounds(), { padding: [30, 30] });
      leg = "Contorno do bairro (OpenStreetMap)";
    } else if (achado.tipo === "ponto") {
      let raio = 700;
      const bb = achado.bb;
      if (bb && bb.length === 4) raio = Math.max(raio, Math.min(3000, map.distance([bb[0], bb[2]], [bb[1], bb[3]]) / 2));
      const forma = L.circle([achado.lat, achado.lon], Object.assign({ radius: raio }, estilo)).addTo(map);
      map.fitBounds(forma.getBounds(), { padding: [30, 30] });
      leg = "Área aproximada do bairro";
    } else {
      const bb = achado.bb;
      if (bb && bb.length === 4) map.fitBounds([[bb[0], bb[2]], [bb[1], bb[3]]], { padding: [10, 10], maxZoom: 14 });
      leg = "Bairro não localizado: mostrando a cidade";
    }
    el.querySelector(".fm-gleg").textContent = leg;
    if (window.ResizeObserver) new ResizeObserver(() => map.invalidateSize()).observe(box);
  }
  function montarGoogles(raiz) {
    (raiz || document).querySelectorAll("[data-fmq]").forEach((el) => { if (el.dataset.fmok) return; el.dataset.fmok = "1"; montarGoogle(el); });
  }
  function montar(raiz) { montarGoogles(raiz); montarVisores(raiz); icones(); }

  function chipsHtml(ctx) {
    if (!ctx.itens.length) return "";
    const i = ctx.sel;
    return `<div class="fm-chips">${ctx.itens.map((it, k) => `<button type="button" class="fm-chip${k === i ? " is-on" : ""}" onclick="FichaMapas.selecionar(${k})">${esc(it.rot)}</button>`).join("")}</div>
      <div class="fm-acoes">
        <button type="button" class="btn btn-outline btn-sm" onclick="FichaMapas.visualizar(FichaMapas.sel())" title="Ver em tela cheia"><i data-lucide="maximize-2"></i> Visualizar</button>
        <button type="button" class="btn btn-outline btn-sm" onclick="FichaMapas.baixar(FichaMapas.sel())"><i data-lucide="download"></i> Baixar</button>
        <button type="button" class="btn btn-outline btn-sm" onclick="FichaMapas.novaAba(FichaMapas.sel())"><i data-lucide="external-link"></i> Nova aba</button>
      </div>`;
  }
  // Painel lado a lado: Google Maps do bairro | mapa do projeto.
  function painelHtml(ctx) {
    const q = buscaGoogle(ctx.empNome, ctx.empId);
    const pe = partesEmp(ctx.empNome, ctx.empId);
    const google = q
      ? `<div class="fm-gbox" data-fmq="${esc(q)}" data-fmbairro="${esc(pe.bairro)}" data-fmcidade="${esc(pe.cidade)}"><div class="fm-carregando">Localizando o bairro…</div></div>`
      : `<div class="fm-vazio"><strong>Sem nome do empreendimento para buscar no Google Maps.</strong></div>`;
    return `<div class="fm-painel">
      <section class="fm-col">
        <header><span><i data-lucide="map-pinned"></i> Bairro no Google Maps</span>${q ? `<a class="btn btn-outline btn-sm" href="${esc(urlGoogle(q, false))}" target="_blank" rel="noopener"><i data-lucide="external-link"></i> Abrir no Google Maps</a>` : ""}</header>
        <div class="fm-corpo">${google}</div>
      </section>
      <section class="fm-col">
        <header><span><i data-lucide="map"></i> Projeto urbanístico${ctx.quadra ? ` <small>lote da quadra ${esc(ctx.quadra)}</small>` : ""}</span>${chipsHtml(ctx)}</header>
        <div class="fm-corpo fm-visor">${visorHtml(ctx)}</div>
      </section>
    </div>`;
  }
  function repintar() {
    const ctx = window._fichaMapasAtual; if (!ctx) return;
    document.querySelectorAll(".fm-painel").forEach((p) => {
      const cols = p.querySelectorAll(".fm-col");
      const col = cols[1]; if (!col) return;
      const ch = col.querySelector("header .fm-chips"); const ac = col.querySelector("header .fm-acoes");
      if (ch) ch.remove(); if (ac) ac.remove();
      col.querySelector("header").insertAdjacentHTML("beforeend", chipsHtml(ctx));
      col.querySelector(".fm-visor").innerHTML = visorHtml(ctx);
    });
    montar();
  }
  function selecionar(i) { const ctx = window._fichaMapasAtual; if (!ctx || !ctx.itens[i]) return; ctx.sel = i; repintar(); }

  // Janela quase cheia (96vw × 92vh).
  function fechar() {
    const m = document.getElementById("fm-modal"); if (m) m.remove();
    document.removeEventListener("keydown", teclaEsc, true);
  }
  function teclaEsc(e) { if (e.key === "Escape" && document.getElementById("fm-modal") && !document.querySelector("#map-viewer-modal.active")) { e.stopPropagation(); fechar(); } }
  async function abrirJanela(empId, unidade, empNome, bloco) {
    fechar();
    const m = document.createElement("div");
    m.id = "fm-modal"; m.className = "fm-modal";
    m.innerHTML = `<div class="fm-caixa" role="dialog" aria-modal="true" aria-label="Mapas do lote">
      <div class="fm-topo"><div><h3>Mapas do lote</h3><p>${esc([empId, empNome || (typeof window.knownCostCenterName === "function" ? window.knownCostCenterName(empId) : "")].filter(Boolean).join(" - "))}${unidade ? " · " + esc(unidade) : ""} · sem KMZ: veja o bairro e o projeto lado a lado</p></div>
        <button type="button" class="btn btn-fechar" onclick="FichaMapas.fechar()">Fechar</button></div>
      <div class="fm-miolo"><div class="fm-carregando">Carregando mapas…</div></div></div>`;
    m.addEventListener("mousedown", (e) => { if (e.target === m) fechar(); });
    document.body.appendChild(m);
    document.addEventListener("keydown", teclaEsc, true);
    const ctx = await carregar(empId, unidade, bloco, empNome);
    const miolo = m.querySelector(".fm-miolo"); if (!miolo) return;
    miolo.innerHTML = painelHtml(ctx);
    montar(miolo);
  }

  // Cartão da aba Vizinhos: lista com Visualizar e Baixar.
  async function cartaoHtml(empId, unidade, bloco, empNome) {
    const ctx = await carregar(empId, unidade, bloco, empNome);
    const linhas = ctx.itens.map((it, k) => `<tr><td><strong>${esc(it.rot)}</strong></td><td class="fm-arq">${esc(it.nome)}</td>
      <td class="fm-td-acoes"><button type="button" class="btn btn-outline btn-sm" onclick="FichaMapas.visualizar(${k})"><i data-lucide="eye"></i> Visualizar</button>
      <button type="button" class="btn btn-outline btn-sm" onclick="FichaMapas.baixar(${k})"><i data-lucide="download"></i> Baixar</button></td></tr>`).join("");
    return `<div class="fm-cartao">
      <div class="fm-cartao-topo"><strong><i data-lucide="map"></i> Mapa do empreendimento</strong>
        ${ctx.itens.length ? `<button type="button" class="btn btn-primary btn-sm" onclick="FichaMapas.visualizar(0)"><i data-lucide="map"></i> Ver mapa</button>` : ""}</div>
      ${ctx.itens.length ? `<table class="cc-table fm-tabela"><thead><tr><th>Mapa</th><th>Arquivo</th><th class="is-center">Ações</th></tr></thead><tbody>${linhas}</tbody></table>`
        : `<p class="fm-sem">Nenhum mapa no Projeto urbanístico para este empreendimento${ctx.erro ? " (" + esc(ctx.erro) + ")" : ""}.</p>`}
    </div>`;
  }

  // Aba "Mapa do Empreendimento" da ficha.
  async function renderAba() {
    const el = document.getElementById("mapa-emp-content"); if (!el) return;
    el.innerHTML = `<div class="fm-carregando">Carregando os mapas do empreendimento…</div>`;
    try {
      const lote = typeof window.fichaResolverLote === "function" ? await window.fichaResolverLote("FichaMapas.renderAba();") : { vazio: true };
      if (lote.vazio || !lote.enterpriseId) {
        el.innerHTML = `<div class="fm-sem">Este cliente não tem lote em contrato hoje. O mapa aparece quando há um lote vinculado.</div>`;
        return;
      }
      const ctx = await carregar(lote.enterpriseId, lote.unitName, lote.blocoUnidade, lote.enterpriseName);
      el.innerHTML = (lote.seletorHtml || "") + `<div class="fm-aba-info">${esc([ctx.empId, ctx.empNome].filter(Boolean).join(" - "))}${ctx.unidade ? " · lote " + esc(ctx.unidade) : ""}</div>` + painelHtml(ctx);
      montar(el);
    } catch (e) {
      el.innerHTML = `<div class="fm-sem" style="color:#b91c1c">Não foi possível carregar os mapas: ${esc(e && e.message)}</div>`;
    }
  }

  window.FichaMapas = { buscaGoogle, carregar, painelHtml, cartaoHtml, abrirJanela, fechar, selecionar, sel: () => (window._fichaMapasAtual ? window._fichaMapasAtual.sel : 0), visualizar, baixar, novaAba, renderAba, montar };
  window.fichaMapasSemKmz = abrirJanela;
  window.renderMapaEmpTab = renderAba;
})();
