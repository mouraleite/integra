/*
 * Integra no celular › padrão das telas (12/12/2026).
 * Peças comuns para os módulos ficarem iguais: cartão de destaque (grandes números), lista de tópicos (cada tópico
 * com o resumo numa linha; tocar abre a página do tópico), página com "‹ Voltar", seção, barras horizontais,
 * linha de lista (com detalhe ao abrir) e busca. Só monta HTML; cada módulo liga os cliques.
 * Navegação: UI.irTopico(est, id, pintar) guarda o tópico no histórico, para o Voltar do celular voltar ao início.
 */
(function () {
  "use strict";
  const esc = (v) => String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const attr = (a) => (a ? " " + a : "");

  /** Cartão de destaque: rótulo, valor grande, um selo ao lado (ex.: % da carteira) e até 4 números menores. */
  function hero(o) {
    const k = (o.kpis || []).filter(Boolean);
    return `<div class="u-hero ${o.cls || ""}">
      <div class="u-hero-top"><div><small>${esc(o.rotulo)}</small><b class="u-hero-v">${o.valor}</b>${o.sub ? `<span class="u-hero-sub">${o.sub}</span>` : ""}</div>
        ${o.lado ? `<div class="u-hero-lado ${o.lado.cls || ""}"><b>${o.lado.v}</b><small>${esc(o.lado.r)}</small></div>` : ""}</div>
      ${k.length ? `<div class="u-hero-kpis n${Math.min(4, k.length)}">${k.map((x) => `<${x.attr ? "button type=\"button\"" : "div"} class="${x.cls || ""}"${attr(x.attr)}><b>${x.v}</b><span>${esc(x.r)}</span></${x.attr ? "button" : "div"}>`).join("")}</div>` : ""}
      ${o.nota ? `<small class="u-hero-nota">${o.nota}</small>` : ""}
    </div>`;
  }

  /** Lista de tópicos agrupados: [{grupo, id, ic, tit, resumo (HTML), alerta}] → botões data-u-top. */
  function topicos(lista) {
    const grupos = [];
    lista.forEach((t) => { const g = t.grupo || ""; if (grupos.indexOf(g) < 0) grupos.push(g); });
    return grupos.map((g) => `${g ? `<div class="u-grupo">${esc(g)}</div>` : ""}<div class="u-topicos">${lista.filter((t) => (t.grupo || "") === g).map((t) => `<button type="button" class="u-topico${t.alerta ? " alerta" : ""}" data-u-top="${esc(t.id)}">
        <span class="u-topico-ic">${t.ic || "•"}</span><span class="u-topico-tx"><b>${esc(t.tit)}</b>${t.resumo ? `<small>${t.resumo}</small>` : ""}</span><span class="u-topico-seta">›</span></button>`).join("")}</div>`).join("");
  }

  /** Cabeçalho da página de um tópico. */
  const pagina = (titulo, sub) => `<div class="u-pag"><button type="button" class="u-volta" data-u-voltar="1" aria-label="Voltar">‹</button><div><b>${esc(titulo)}</b>${sub ? `<small>${sub}</small>` : ""}</div></div>`;

  /** 19/12/2026: trilha de níveis clicável: "‹ Voltar" + [{t, attr}]; o último é onde você está (sem clique). */
  const trilha = (partes, voltarAttr) => `<div class="u-trilha"><button type="button" class="u-volta"${attr(voltarAttr || 'data-u-voltar="1"')} aria-label="Voltar">‹</button><nav>${partes.map((p, i) => i === partes.length - 1 || !p.attr
    ? `<b>${esc(p.t)}</b>` : `<button type="button"${attr(p.attr)}>${esc(p.t)}</button><i>›</i>`).join("")}</nav></div>`;

  /** 19/12/2026: escolha segmentada (ex.: Ver por Empreendimento | Tempo de atraso): [{id, t}], atual, nome do data-attr. */
  const segmento = (rotulo, ops, atual, dado) => `<div class="u-seg">${rotulo ? `<span>${esc(rotulo)}</span>` : ""}<div>${ops.map((o) => `<button type="button" class="${o.id === atual ? "on" : ""}" data-${dado}="${esc(o.id)}">${esc(o.t)}</button>`).join("")}</div></div>`;

  /** Seção (cartão) com título e uma ação opcional à direita. */
  const secao = (titulo, corpo, o) => `<section class="card u-sec${o && o.cls ? " " + o.cls : ""}">${titulo ? `<div class="u-sec-tit"><b>${esc(titulo)}</b>${o && o.dir ? `<span>${o.dir}</span>` : ""}${o && o.acao ? `<button type="button" class="u-sec-acao"${attr(o.acao.attr)}>${esc(o.acao.txt)}</button>` : ""}</div>` : ""}${corpo}</section>`;

  /** Barras horizontais: [{nome, v (número), txt (HTML à direita), sub, cor, attr}] (com attr, a linha é um botão). */
  function barras(lista, o) {
    const max = Math.max(1, ...lista.map((x) => Number(x.v) || 0));
    return `<div class="u-barras">${lista.map((x) => {
      const tag = x.attr ? "button" : "div";
      return `<${tag}${x.attr ? ' type="button"' : ""} class="u-bar${x.attr ? " toca" : ""}"${attr(x.attr)}${x.attr && !(Number(x.v) > 0) && !(o && o.vazioToca) ? " disabled" : ""}>
        <span class="u-bar-top"><span class="u-bar-nome">${x.ic ? `<i style="background:${x.cor || "#16a34a"}"></i>` : ""}${esc(x.nome)}</span><span class="u-bar-val">${x.txt}</span></span>
        <span class="u-bar-trilho"><i style="width:${((Number(x.v) || 0) / max * 100).toFixed(1)}%;background:${x.cor || "#16a34a"}"></i></span>
        ${x.sub ? `<small>${x.sub}</small>` : ""}</${tag}>`;
    }).join("")}</div>`;
  }

  /** Linha de lista: {sinal (ok|atencao|ruim|cor css), tit, sub, dir, dirCls, attr, aberto, det}. */
  function linha(x) {
    const cor = x.sinal && /^#|^rgb/.test(x.sinal) ? ` style="background:${x.sinal}"` : "";
    return `<div class="u-lin${x.aberto ? " aberta" : ""}"><${x.attr ? 'button type="button"' : "div"} class="u-lin-b"${attr(x.attr)}>
        <span class="u-sinal ${cor ? "" : x.sinal || ""}"${cor}></span>
        <span class="u-lin-tx"><b>${esc(x.tit)}</b>${x.sub ? `<small>${x.sub}</small>` : ""}</span>
        ${x.dir != null ? `<span class="u-lin-dir ${x.dirCls || ""}">${x.dir}</span>` : ""}
        ${x.attr ? `<span class="u-lin-seta">${x.aberto ? "▴" : "▾"}</span>` : ""}
      </${x.attr ? "button" : "div"}>${x.aberto && x.det ? `<div class="u-lin-det">${x.det}</div>` : ""}</div>`;
  }

  /** Pares rótulo/valor em grade (resumo de um registro). */
  const grade = (pares) => `<div class="u-grade">${pares.filter(Boolean).map((p) => `<div class="${p[2] || ""}"><small>${esc(p[0])}</small><b>${p[1]}</b></div>`).join("")}</div>`;

  const busca = (id, ph, valor) => `<div class="u-busca"><input type="search" id="${id}" placeholder="${esc(ph)}" value="${esc(valor || "")}" autocomplete="off" enterkeyhint="search"></div>`;
  const vazio = (t) => `<p class="u-vazio">${esc(t)}</p>`;
  const mais = (id, n) => (n > 0 ? `<button type="button" class="u-mais" id="${id}">Mostrar mais (${n})</button>` : "");
  const regra = (titulo, html) => `<details class="rk-regra"><summary>${esc(titulo || "Como a conta é feita")}</summary>${html}</details>`;

  /** Abre um tópico (id) ou volta ao início (""), com o Voltar do celular. est precisa de raiz e topico. */
  function irTopico(est, id, pintar) {
    const antes = est.topico || "";
    est.topico = id || "";
    try { if (est.topico && !antes) history.pushState({ uTopico: est.topico }, ""); } catch (e) {}
    pintar();
    window.scrollTo(0, 0);
  }
  /** Liga o "‹ Voltar" e os tópicos de uma raiz; o popstate do celular volta ao início do módulo. */
  function ligar(raiz, est, pintar, aoAbrir) {
    raiz.querySelectorAll("[data-u-top]").forEach((b) => { b.onclick = () => { if (aoAbrir) aoAbrir(b.getAttribute("data-u-top")); irTopico(est, b.getAttribute("data-u-top"), pintar); }; });
    raiz.querySelectorAll("[data-u-voltar]").forEach((b) => { b.onclick = () => { if (history.state && history.state.uTopico) history.back(); else { est.topico = ""; pintar(); window.scrollTo(0, 0); } }; });
    if (!est._uPop) {
      est._uPop = true;
      window.addEventListener("popstate", () => { if (est.raiz && document.body.contains(est.raiz) && est.topico) { est.topico = ""; pintar(); } });
    }
  }
  /** Busca com espera (não repinta a cada letra) e cursor no fim depois de repintar. */
  function ligarBusca(raiz, id, aoMudar, ms) {
    const el = raiz.querySelector("#" + id);
    if (!el) return;
    let t = null;
    el.oninput = () => {
      clearTimeout(t);
      t = setTimeout(() => {
        aoMudar(el.value);
        const n = document.getElementById(id);
        if (n) { n.focus(); const k = n.value.length; try { n.setSelectionRange(k, k); } catch (e) {} }
      }, ms || 300);
    };
  }

  window.IntegraUI = { esc, hero, topicos, pagina, trilha, segmento, secao, barras, linha, grade, busca, vazio, mais, regra, irTopico, ligar, ligarBusca };
})();
