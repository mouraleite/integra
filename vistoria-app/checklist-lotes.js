/*
 * Integra no celular › Estoque › Check list de lotes (13/12/2026).
 * Vistoria de rotina dos lotes em estoque (disponíveis e reserva técnica) a cada 90 dias: mato, lixo, marcos e
 * divisas, erosão e invasão. As vistorias nascem na rotina diária do servidor (api/_lib/checklist-estoque.js);
 * "Fotografar" abre a mesma página de fotos da vistoria (vistoria.html). A configuração fica no Integra (Regra do app de vistoria).
 */
(function () {
  "use strict";
  const est = { raiz: null, dados: null, erro: "", carregando: false, filtro: "", msg: "" };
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
    const desligado = !(d.cfg && d.cfg.ligado) ? `<div class="ck-aviso">O check list está <b>desligado</b>: nenhuma vistoria nova é criada.${" O administrador liga no Integra, em Engenharia › Verificar construção › Regra do app de vistoria."}</div>` : "";
    const pass = (i) => !est.filtro || i.sit === est.filtro || (est.filtro === "vistoriar" && i.sit === "enviada");
    const ordem = { atrasada: 0, vistoriar: 1, enviada: 2, problema: 3, ok: 4 };
    // Cidade (antes do " - " no nome do empreendimento) › empreendimento › quadra e lote em ordem crescente.
    const partes = (u) => String(u || "").replace(/^Quadra-Lote:\s*/i, "").split(/[\s\-\/.]+/).filter(Boolean);
    const cmpUn = (a, b) => {
      const x = partes(a.unidade), y = partes(b.unidade);
      for (let k = 0; k < Math.max(x.length, y.length); k++) {
        if (x[k] == null) return -1; if (y[k] == null) return 1;
        const c = x[k].localeCompare(y[k], "pt", { numeric: true, sensitivity: "base" });
        if (c) return c;
      }
      return 0;
    };
    const itens = (d.itens || []).filter(pass);
    const cidades = {};
    itens.forEach((i) => {
      const nome = String(i.emp || "").trim();
      const m = nome.split(/\s+-\s+/);
      const cidade = m.length > 1 ? m[0] : "Outras cidades";
      const emp = m.length > 1 ? m.slice(1).join(" - ") : (nome || "Sem empreendimento");
      const g = (i.cc ? i.cc + " · " : "") + emp;
      const c = (cidades[cidade] = cidades[cidade] || {});
      (c[g] = c[g] || { emp, itens: [] }).itens.push(i);
    });
    const plural = (n) => int(n) + " lote" + (n > 1 ? "s" : "");
    const lista = Object.keys(cidades).sort((a, b) => a === "Outras cidades" ? 1 : b === "Outras cidades" ? -1 : a.localeCompare(b, "pt")).map((cid) => {
      const emps = cidades[cid];
      const nomes = Object.keys(emps).sort((a, b) => emps[a].emp.localeCompare(emps[b].emp, "pt", { numeric: true }) || a.localeCompare(b, "pt"));
      const total = nomes.reduce((s, g) => s + emps[g].itens.length, 0);
      return `<div class="ck-cid"><div class="ck-cid-tit">📍 ${esc(cid)} <small>${plural(total)}</small></div>
        ${nomes.map((g) => { const its = emps[g].itens.sort(cmpUn); return `<div class="card ck-emp"><div class="ck-emp-tit">${esc(g)} <small>${plural(its.length)}</small></div>${its.map(htmlItem).join("")}</div>`; }).join("")}</div>`;
    }).join("");
    return `${hero}
      ${est.msg ? `<div class="ck-msg">${esc(est.msg)}</div>` : ""}
      ${desligado}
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
  }

  function abrir(raiz) { est.raiz = raiz; if (est.dados) { pintar(); carregar(); } else carregar(); }
  window.IntegraCelularChecklist = { abrir, _est: est };
})();
