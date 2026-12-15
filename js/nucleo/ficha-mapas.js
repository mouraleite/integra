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
    if (typeof window.showProjectMap === "function") window.showProjectMap(it.url); else window.open(it.url, "_blank", "noopener");
  }
  function novaAba(i) {
    const ctx = window._fichaMapasAtual; const it = ctx && ctx.itens[i]; if (it) window.open(it.url, "_blank", "noopener");
  }

  // Conteúdo do visualizador do mapa do projeto (lado direito).
  function visorHtml(ctx) {
    if (!ctx.itens.length) {
      return `<div class="fm-vazio"><i data-lucide="map-off"></i><strong>Nenhum mapa no Projeto urbanístico para este empreendimento.</strong><span>Envie em Configurações › Projeto urbanístico.</span></div>`;
    }
    const it = ctx.itens[ctx.sel] || ctx.itens[0];
    return ehImagem(it.nome)
      ? `<div class="fm-img"><img src="${esc(it.url)}" alt="${esc(it.rot)}"></div>`
      : `<iframe src="${esc(it.url)}" title="${esc(it.rot)}"></iframe>`;
  }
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
    const google = q
      ? `<iframe src="${esc(urlGoogle(q, true))}" title="Google Maps" loading="lazy" referrerpolicy="no-referrer-when-downgrade"></iframe>`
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
    icones();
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
    icones();
  }

  // Cartão da aba Vizinhos: lista com Visualizar e Baixar.
  async function cartaoHtml(empId, unidade, bloco, empNome) {
    const ctx = await carregar(empId, unidade, bloco, empNome);
    const linhas = ctx.itens.map((it, k) => `<tr><td><strong>${esc(it.rot)}</strong></td><td class="fm-arq">${esc(it.nome)}</td>
      <td class="fm-td-acoes"><button type="button" class="btn btn-outline btn-sm" onclick="FichaMapas.visualizar(${k})"><i data-lucide="eye"></i> Visualizar</button>
      <button type="button" class="btn btn-outline btn-sm" onclick="FichaMapas.baixar(${k})"><i data-lucide="download"></i> Baixar</button></td></tr>`).join("");
    return `<div class="fm-cartao">
      <div class="fm-cartao-topo"><strong><i data-lucide="map"></i> Mapa do empreendimento</strong>
        <button type="button" class="btn btn-primary btn-sm" onclick="FichaMapas.abrirJanela(${JSON.stringify(ctx.empId).replace(/"/g, "&quot;")}, ${JSON.stringify(ctx.unidade).replace(/"/g, "&quot;")}, ${JSON.stringify(ctx.empNome || "").replace(/"/g, "&quot;")}, ${JSON.stringify(String(bloco || "")).replace(/"/g, "&quot;")})"><i data-lucide="columns-2"></i> Ver com Google Maps</button></div>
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
      icones();
    } catch (e) {
      el.innerHTML = `<div class="fm-sem" style="color:#b91c1c">Não foi possível carregar os mapas: ${esc(e && e.message)}</div>`;
    }
  }

  window.FichaMapas = { buscaGoogle, carregar, painelHtml, cartaoHtml, abrirJanela, fechar, selecionar, sel: () => (window._fichaMapasAtual ? window._fichaMapasAtual.sel : 0), visualizar, baixar, novaAba, renderAba };
  window.fichaMapasSemKmz = abrirJanela;
  window.renderMapaEmpTab = renderAba;
})();
