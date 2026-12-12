/*
 * Integra no celular › Estoque › Check list de lotes (13/12/2026).
 * Vistoria de rotina dos lotes em estoque (disponíveis e reserva técnica) a cada 90 dias: mato, lixo, marcos e
 * divisas, erosão e invasão. As vistorias nascem na rotina diária do servidor (api/_lib/checklist-estoque.js);
 * "Fotografar" abre a mesma página de fotos da vistoria (vistoria.html). O administrador liga/desliga e configura aqui.
 */
(function () {
  "use strict";
  const est = { raiz: null, dados: null, erro: "", carregando: false, filtro: "", cfgAberta: false, msg: "", salvando: false };
  const esc = (v) => String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const int = (n) => Math.round(Number(n) || 0).toLocaleString("pt-BR");
  const dataBr = (iso) => (iso ? String(iso).slice(8, 10) + "/" + String(iso).slice(5, 7) + "/" + String(iso).slice(0, 4) : "");
  const SIT = {
    atrasada: { t: "Atrasado", c: "ck-atr" }, vistoriar: { t: "A vistoriar", c: "ck-vis" }, enviada: { t: "Enviada", c: "ck-env" },
    problema: { t: "Problema", c: "ck-prob" }, ok: { t: "Ok", c: "ck-ok" }
  };

  async function api(metodo, corpo) {
    const token = window.MouraAuth ? await window.MouraAuth.getIntegraToken() : "";
    const h = Object.assign({ "Content-Type": "application/json" }, token ? { "X-Integra-Token": token } : {});
    const r = await fetch("/api/checklist-estoque", { method: metodo, headers: h, body: corpo ? JSON.stringify(corpo) : undefined });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || "Falha " + r.status);
    return j;
  }
  async function carregar() {
    est.carregando = true; est.erro = ""; pintar();
    try { est.dados = await api("GET"); } catch (e) { est.erro = e.message; }
    est.carregando = false; pintar();
  }

  function selo(i) {
    const s = SIT[i.sit] || SIT.vistoriar;
    let t = s.t;
    if (i.sit === "vistoriar" && i.resta != null) t = i.resta === 0 ? "Vence hoje" : "Vence em " + i.resta + " dia" + (i.resta > 1 ? "s" : "");
    if (i.sit === "atrasada" && i.resta != null) t = "Atrasado " + -i.resta + " dia" + (i.resta < -1 ? "s" : "");
    if (i.sit === "ok") t = "Ok em " + dataBr(i.feitaEm).slice(0, 5);
    return `<span class="ck-selo ${s.c}">${esc(t)}</span>`;
  }
  function htmlItem(i) {
    const aberta = i.sit === "vistoriar" || i.sit === "atrasada";
    return `<div class="ck-item">
      <div class="ck-item-top"><b>${esc(String(i.unidade).replace(/^Quadra-Lote:\s*/i, ""))}</b>${selo(i)}</div>
      ${i.problemas && i.problemas.length ? `<div class="ck-prob-txt">⚠️ ${esc(i.problemas.join(", "))}</div>` : ""}
      ${i.obs ? `<div class="ck-obs">${esc(i.obs)}</div>` : ""}
      <div class="ck-item-pe"><small>${i.tipo === "R" ? "Reserva técnica" : "Disponível"}${i.ultima ? " · última em " + dataBr(i.ultima) : " · primeira vistoria"}${i.prazo && aberta ? " · prazo " + dataBr(i.prazo) : ""}</small>
        ${aberta ? `<a class="btn ck-foto" href="/vistoria.html?id=${encodeURIComponent(i.id)}&app=1">📷 Fotografar</a>` : ""}</div>
    </div>`;
  }
  function htmlConfig(d) {
    const c = d.cfg || {};
    return `<div class="card ck-cfg">
      <label class="ck-liga"><input type="checkbox" id="ck-ligado" ${c.ligado ? "checked" : ""}> <b>Check list ligado</b></label>
      <div class="ck-cfg-g">
        <label>Repetir a cada (dias)<input type="number" id="ck-rec" min="15" max="365" value="${esc(c.recorrenciaDias)}"></label>
        <label>Prazo para fotografar (dias úteis)<input type="number" id="ck-prazo" min="1" max="60" value="${esc(c.prazoDiasUteis)}"></label>
        <label>Lotes novos por dia (no máximo)<input type="number" id="ck-max" min="1" max="300" value="${esc(c.maxPorDia)}"></label>
        <label>Responsável<input type="text" id="ck-resp" value="${esc(c.responsavel === "ADM" ? "ADM" : c.responsavel)}" placeholder="ADM ou e-mail"></label>
      </div>
      <small class="ck-nota">ADM = os administradores recebem o aviso no celular. Para um empreendimento ter outro responsável, fale com a equipe do Integra.</small>
      <div class="ck-cfg-acoes"><button type="button" class="btn" id="ck-salvar" ${est.salvando ? "disabled" : ""}>${est.salvando ? "Salvando…" : "Salvar"}</button>
        ${c.ligado ? `<button type="button" class="btn btn-outline" id="ck-rodar" ${est.salvando ? "disabled" : ""}>Gerar as vistorias agora</button>` : ""}</div>
    </div>`;
  }

  function html() {
    if (!est.dados) return est.carregando ? `<div class="carregando"><div class="giro"></div>Buscando o check list…</div>`
      : `<div class="aviso"><b>Não foi possível carregar</b>${esc(est.erro)}<br><br><button type="button" class="btn" id="ck-de-novo">Tentar de novo</button></div>`;
    const d = est.dados, k = d.kpis || {};
    const UI = window.IntegraUI;
    const hero = UI ? UI.hero({
      rotulo: "Check list de lotes do estoque", valor: int(k.vistoriar + k.atrasadas), sub: "lotes para vistoriar · a cada " + int((d.cfg || {}).recorrenciaDias || 90) + " dias",
      lado: { v: int(k.atrasadas), r: "atrasados", cls: k.atrasadas ? "ruim" : "" },
      kpis: [
        { v: int(k.vistoriar), r: "A vistoriar", attr: 'data-ck-f="vistoriar"', cls: est.filtro === "vistoriar" ? "on" : "" },
        { v: int(k.atrasadas), r: "Atrasados", attr: 'data-ck-f="atrasada"', cls: est.filtro === "atrasada" ? "on" : "" },
        { v: int(k.ok), r: "Ok (90 dias)", attr: 'data-ck-f="ok"', cls: est.filtro === "ok" ? "on" : "" },
        { v: int(k.problema), r: "Com problema", attr: 'data-ck-f="problema"', cls: est.filtro === "problema" ? "on" : "" }
      ]
    }) : "";
    const desligado = !(d.cfg && d.cfg.ligado) ? `<div class="ck-aviso">O check list está <b>desligado</b>: nenhuma vistoria nova é criada.${d.admin ? " Ligue em ⚙️ Configurar." : " Peça ao administrador para ligar."}</div>` : "";
    const pass = (i) => !est.filtro || i.sit === est.filtro || (est.filtro === "vistoriar" && i.sit === "enviada");
    const ordem = { atrasada: 0, vistoriar: 1, enviada: 2, problema: 3, ok: 4 };
    const itens = (d.itens || []).filter(pass).sort((a, b) => ordem[a.sit] - ordem[b.sit] || String(a.prazo).localeCompare(String(b.prazo)) || String(a.unidade).localeCompare(String(b.unidade), "pt", { numeric: true }));
    const grupos = {};
    itens.forEach((i) => { const g = (i.cc ? i.cc + " · " : "") + (i.emp || ""); (grupos[g] = grupos[g] || []).push(i); });
    const lista = Object.keys(grupos).sort((a, b) => a.localeCompare(b, "pt")).map((g) => `<div class="card ck-emp"><div class="ck-emp-tit">${esc(g)} <small>${int(grupos[g].length)} lote${grupos[g].length > 1 ? "s" : ""}</small></div>${grupos[g].map(htmlItem).join("")}</div>`).join("");
    return `${hero}
      ${est.msg ? `<div class="ck-msg">${esc(est.msg)}</div>` : ""}
      ${desligado}
      ${d.admin ? `<button type="button" class="ck-cfg-btn" id="ck-cfg-btn">⚙️ Configurar ${est.cfgAberta ? "▴" : "▾"}</button>${est.cfgAberta ? htmlConfig(d) : ""}` : ""}
      ${lista || `<div class="vazio">${est.filtro ? "Nenhum lote nesta situação." : "Nenhuma vistoria de rotina ainda."}</div>`}
      <details class="rk-regra"><summary>Como funciona</summary>
        Lotes disponíveis e de reserva técnica de empreendimentos sem obra em andamento recebem uma vistoria a cada ${int((d.cfg || {}).recorrenciaDias || 90)} dias (depois do fim de uma obra, a primeira vem ${int((d.cfg || {}).recorrenciaDias || 90)} dias após a entrega). As fotos vão para os anexos da unidade no Sienge como "Vistoria de rotina estoque". Lote vendido antes da vistoria sai da lista. Problema marcado (mato alto, lixo, divisas, erosão ou invasão) avisa o responsável e os administradores.
      </details>`;
  }

  function pintar() {
    const raiz = est.raiz;
    if (!raiz) return;
    raiz.innerHTML = html();
    const b = raiz.querySelector("#ck-de-novo"); if (b) b.onclick = carregar;
    raiz.querySelectorAll("[data-ck-f]").forEach((x) => { x.onclick = () => { const f = x.getAttribute("data-ck-f"); est.filtro = est.filtro === f ? "" : f; pintar(); }; });
    const cb = raiz.querySelector("#ck-cfg-btn"); if (cb) cb.onclick = () => { est.cfgAberta = !est.cfgAberta; pintar(); };
    const sv = raiz.querySelector("#ck-salvar");
    if (sv) sv.onclick = async () => {
      const v = (id) => raiz.querySelector(id).value;
      const cfg = { ligado: raiz.querySelector("#ck-ligado").checked, recorrenciaDias: Number(v("#ck-rec")), prazoDiasUteis: Number(v("#ck-prazo")), maxPorDia: Number(v("#ck-max")), responsavel: String(v("#ck-resp")).trim() || "ADM" };
      est.salvando = true; est.msg = ""; pintar();
      try { const o = await api("POST", { acao: "config", cfg }); est.dados.cfg = o.cfg; est.msg = "Configuração salva."; }
      catch (e) { est.msg = e.message; }
      est.salvando = false; pintar();
    };
    const rd = raiz.querySelector("#ck-rodar");
    if (rd) rd.onclick = async () => {
      est.salvando = true; est.msg = ""; pintar();
      try { const o = await api("POST", { acao: "rodar" }); est.msg = o.nada || ("Criadas " + int(o.criadas) + " vistorias (" + int(o.devidos) + " lotes devidos)."); est.dados = await api("GET"); }
      catch (e) { est.msg = e.message; }
      est.salvando = false; pintar();
    };
  }

  function abrir(raiz) { est.raiz = raiz; if (est.dados) { pintar(); carregar(); } else carregar(); }
  window.IntegraCelularChecklist = { abrir, _est: est };
})();
