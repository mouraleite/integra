/*
 * Integra no celular › Reservas CV (13/12/2026).
 * Reservas em andamento no CV (sem venda e sem cancelamento), por etapa do workflow: quantas, valor e há quantos
 * dias estão paradas. Lidas a cada 2 horas (todo dia) pela rotina do servidor (api/_lib/cv-estoque.js), sem dados do cliente.
 * Linha gravada: [id, cadastro, desde, fonteData, situacao, idsituacao, empCod, empNome, unidade, corretor, imobiliaria, valor, aprovada]
 */
(function () {
  "use strict";
  const est = { raiz: null, dados: null, erro: "", carregando: false, etapa: "", empAberto: "", aberta: "", atu: "", atuErro: "", atuando: false };
  const esc = (v) => String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const int = (n) => Math.round(Number(n) || 0).toLocaleString("pt-BR");
  const curto = (v) => { const a = Math.abs(v); return "R$ " + (a >= 1e6 ? (v / 1e6).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + " mi" : a >= 1e3 ? Math.round(v / 1e3).toLocaleString("pt-BR") + " mil" : int(v)); };
  const hojeIso = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
  const dias = (d) => (d ? Math.max(0, Math.round((Date.parse(hojeIso() + "T12:00:00Z") - Date.parse(d + "T12:00:00Z")) / 864e5)) : null);
  const corDias = (n) => (n == null ? "" : n > 15 ? "rc-d3" : n > 7 ? "rc-d2" : "rc-d1");

  async function carregar(silencioso) {
    est.carregando = true; est.erro = ""; if (!silencioso) pintar();
    try {
      const token = window.MouraAuth ? await window.MouraAuth.getIntegraToken() : "";
      const r = await fetch("/api/cv-estoque?acao=reservas", { headers: token ? { "X-Integra-Token": token } : {} });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "Falha " + r.status);
      est.dados = j;
    } catch (e) { est.erro = e.message; }
    est.carregando = false; pintar();
  }

  /* 12/12/2026: etapas na ordem e na cor do workflow do CV (lista lida pelo servidor; sem ela, ordem do idsituacao e
     paleta do início ao fim do funil). Vencidas ficam de fora. Tocar na reserva abre o detalhe do CV (sem dados
     pessoais; do cliente só o nome do titular). */
  const PALETA = ["#2563eb", "#0891b2", "#7c3aed", "#db2777", "#ea580c", "#d97706", "#65a30d", "#16a34a", "#0f766e", "#475569"];
  const ehVencida = (s) => /VENCID/.test(String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase());
  function workflowDe(d, todas) {
    const wf = Array.isArray(d.workflow) ? d.workflow : null, cores = d.cores || {};
    const porId = {}, porNome = {};
    if (wf) wf.forEach((w) => { porId[w.id] = w; porNome[String(w.nome).toUpperCase()] = w; });
    const ids = [...new Set(todas.map((r) => r.ord))].sort((x, y) => x - y);
    return (r) => {
      const w = porId[r.ord] || porNome[String(r.sit).toUpperCase()];
      const pos = w ? w.ordem : ids.indexOf(r.ord);
      const cor = (w && w.cor) || cores[r.ord] || PALETA[Math.max(0, ids.indexOf(r.ord)) % PALETA.length];
      return { pos: wf && !w ? 1e6 + r.ord : pos, cor };
    };
  }
  const rotulo = (k) => { const t = String(k).replace(/^_/, "").replace(/_/g, " ").replace(/\bid\b/i, "nº").trim(); return t.charAt(0).toUpperCase() + t.slice(1); };
  function valorTxt(k, v) {
    const t = String(v);
    const m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/.exec(t);
    if (m) return m[3] + "/" + m[2] + "/" + m[1] + (m[4] && m[4] + m[5] !== "0000" ? " " + m[4] + ":" + m[5] : "");
    if (/valor|entrada|financ|sinal|desconto|comiss|preco|parcela|saldo|total/i.test(k) && /^-?\d+(\.\d+)?$/.test(t)) return (Number(t)).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
    if (t === "S" || t === "Sim") return "Sim";
    if (t === "N" || t === "Não" || t === "Nao") return "Não";
    return t;
  }
  function htmlDetalhe(r, corEt) {
    const d = r.det || {};
    const usados = new Set();
    const bloco = (tit, teste) => {
      const ks = Object.keys(d).filter((k) => k !== "_titular" && !usados.has(k) && teste(k));
      ks.forEach((k) => usados.add(k));
      return ks.length ? `<div class="rc-det-b"><h4>${tit}</h4>${ks.map((k) => `<div class="rc-det-l"><span>${esc(rotulo(k))}</span><b>${esc(valorTxt(k, d[k]))}</b></div>`).join("")}</div>` : "";
    };
    const venda = bloco("Venda", (k) => /corretor|imobili|gerente|regional|superint|captad|coordenad|equipe|origem|midia/i.test(k));
    const valores = bloco("Valores", (k) => /valor|entrada|financ|sinal|desconto|comiss|preco|parcela|saldo|total/i.test(k));
    const reserva = bloco("Reserva", (k) => /reserva|^data|data_|aprovad|validade|venciment|situa|prazo|contrato/i.test(k));
    const mais = bloco("Mais informações do CV", () => true);
    return `<div class="rc-det" style="--cor:${corEt}">
      <div class="rc-det-topo"><span class="rc-selo" style="--cor:${corEt}">${esc(r.sit)}</span><span>${r.dias == null ? "" : int(r.dias) + " dia" + (r.dias === 1 ? "" : "s") + " na etapa"}</span></div>
      ${d._titular ? `<div class="rc-det-b"><h4>Cliente</h4><div class="rc-det-l"><span>Titular</span><b>${esc(d._titular)}</b></div></div>` : ""}
      ${reserva}${venda}${valores}${mais}
      ${Object.keys(d).length ? "" : `<p class="rc-mais">Toque em ⟳ Atualizar para trazer o detalhe do CV.</p>`}</div>`;
  }

  const ORIGENS = [["SDR", "#7c3aed", /SDR/i], ["Imobiliária", "#0891b2", /IMOBILI/i], ["Time Moura Leite", "#15803d", /TIME|MOURA/i], ["Interna", "#d97706", /INTERN/i], ["Não informado", "#94a3b8", /^$/]];
  function origemDe(tv) { const t = String(tv || "").trim(); if (!t) return "Não informado"; const o = ORIGENS.find((x) => x[2].test(t)); return o ? o[0] : t.slice(0, 30); }
  function corOrig(k) { const o = ORIGENS.find((x) => x[0] === k); return o ? o[1] : "#64748b"; }
  function html() {
    const d = est.dados;
    if (!d) return est.carregando ? `<div class="carregando"><div class="giro"></div>Buscando as reservas…</div>`
      : `<div class="aviso"><b>Não foi possível carregar</b>${esc(est.erro)}<br><br><button type="button" class="btn" id="rc-de-novo">Tentar de novo</button></div>`;
    if (d.vazio || !Array.isArray(d.l)) {
      return `<div class="vazio">${est.atuando ? `<div class="giro"></div>${esc(est.atu)}` : `A primeira leitura das reservas do CV ainda não terminou.${est.atuErro ? `<br><br><b>${esc(est.atuErro)}</b>` : ""}<br><br><button type="button" class="btn" id="rc-ler">Ler agora</button>`}</div>`;
    }
    const todas = d.l.map((r) => ({ id: r[0], cad: r[1], desde: r[2], fonte: r[3], sit: r[4] || "Sem etapa", ord: r[5], emp: r[7] || r[6] || "—", un: r[8], cor: r[9], imob: r[10], valor: r[11], apr: r[12] === 1, det: r[13] || null, dias: dias(r[2]),
        tv: r[14] || (r[13] && r[13].tipovenda) || "", midia: r[15] || (r[13] && r[13].midia) || "" }))
      .filter((r) => !ehVencida(r.sit));
    // 14/12/2026 (Z124): origem da venda pelo campo tipovenda do CV (SDR × imobiliária × time × interna).
    todas.forEach((r) => { r.orig = origemDe(r.tv); });
    const porOrig = {};
    todas.forEach((r) => { const o = porOrig[r.orig] || (porOrig[r.orig] = { n: 0, v: 0, d: 0 }); o.n++; o.v += r.valor; o.d += r.dias || 0; });
    if (est.origem && !porOrig[est.origem]) est.origem = "";
    const wf = workflowDe(d, todas);
    todas.forEach((r) => { const w = wf(r); r.pos = w.pos; r.corEt = w.cor; });
    // 13/12/2026: organizado por empreendimento; cada um fechado, abre um por vez. A esteira filtra a etapa em todos.
    const empSel = est.origem ? todas.filter((r) => r.orig === est.origem) : todas;
    const lista = empSel.filter((r) => !est.etapa || r.sit === est.etapa);
    const tot = empSel.reduce((t, r) => t + r.valor, 0);
    const media = empSel.length ? empSel.reduce((t, r) => t + (r.dias || 0), 0) / empSel.length : 0;
    const etapas = {};
    empSel.forEach((r) => { const e = etapas[r.sit] || (etapas[r.sit] = { n: 0, v: 0, pos: r.pos, cor: r.corEt }); e.n++; e.v += r.valor; });
    const ordEt = Object.keys(etapas).sort((a, b) => etapas[a].pos - etapas[b].pos || a.localeCompare(b, "pt"));
    const UI = window.IntegraUI;
    const paradas = empSel.filter((r) => r.dias > 15).length;
    const hero = UI ? UI.hero({ rotulo: "Reservas em andamento no CV", valor: int(empSel.length), sub: curto(tot) + " em contratos · média de " + int(media) + " dias na etapa",
      lado: { v: int(paradas), r: "paradas há +15 dias", cls: paradas ? "ruim" : "" } }) : "";
    const ORD = ORIGENS.map((o) => o[0]).filter((k) => porOrig[k]);
    const chipsOrig = ORD.length > 1 ? `<div class="rc-orig-chips"><span>Origem</span><button type="button" class="${est.origem ? "" : "on"}" data-rc-or="">Todas <em>${int(todas.length)}</em></button>${ORD.map((k) =>
      `<button type="button" class="${est.origem === k ? "on" : ""}" data-rc-or="${esc(k)}" style="--cor:${corOrig(k)}">${esc(k)} <em>${int(porOrig[k].n)}</em></button>`).join("")}</div>` : "";
    const totN = todas.length || 1, totV = todas.reduce((t, r) => t + r.valor, 0) || 1;
    const blocoOrig = ORD.length ? `<details class="card rc-orig" ${est.origAberto ? "open" : ""}><summary>Por origem <small>SDR × imobiliária</small></summary>${ORD.map((k) => { const o = porOrig[k];
      return `<div class="rc-orig-l"><div class="rc-orig-top"><b style="color:${corOrig(k)}">${esc(k)}</b><span>${int(o.n)} · ${Math.round(o.n / totN * 100)}% · ${curto(o.v)}</span></div>
        <div class="rc-orig-barra"><i style="width:${Math.max(2, Math.round(o.v / totV * 100))}%;background:${corOrig(k)}"></i></div><small>média de ${int(o.d / o.n)} dias na etapa · ticket ${curto(o.v / o.n)}</small></div>`; }).join("")}
      ${(() => { const m = {}; empSel.forEach((r) => { if (r.midia) m[r.midia] = (m[r.midia] || 0) + 1; }); const ks = Object.keys(m).sort((a, c) => m[c] - m[a]).slice(0, 8);
        return ks.length ? `<p class="rc-midias"><b>Por mídia:</b> ${ks.map((k) => esc(k) + " " + int(m[k])).join(" · ")}</p>` : ""; })()}</details>` : "";
    const esteira = `<div class="rc-esteira">${ordEt.map((k, i) => `<button type="button" class="rc-et${est.etapa === k ? " on" : ""}" style="--cor:${etapas[k].cor}" data-rc-et="${esc(k)}"><i></i><em>${i + 1}</em><b>${int(etapas[k].n)}</b><span>${esc(k)}</span><small>${curto(etapas[k].v)}</small></button>`).join("")}</div>`;
    const grupos = {};
    lista.forEach((r) => { (grupos[r.emp] || (grupos[r.emp] = [])).push(r); });
    const nomesEmp = Object.keys(grupos).sort((a, b) => grupos[b].length - grupos[a].length || a.localeCompare(b, "pt"));
    if (est.empAberto && !grupos[est.empAberto]) est.empAberto = "";
    const linha = (r) => `<div class="rc-lin${est.aberta === r.id ? " on" : ""}" data-rc-id="${esc(r.id)}" style="--cor:${r.corEt}">
        <div class="rc-lin-top"><b>${esc(r.un || "—")}</b><span class="rc-dias ${corDias(r.dias)}">${r.dias == null ? "—" : int(r.dias) + " dia" + (r.dias === 1 ? "" : "s")}</span></div>
        <div class="rc-lin-emp"><span class="rc-selo" style="--cor:${r.corEt}">${esc(r.sit)}</span>${r.orig !== "Não informado" ? `<span class="rc-selo rc-selo-or" style="--cor:${corOrig(r.orig)}">${esc(r.orig)}</span>` : ""}</div>
        <div class="rc-lin-pe"><small>${esc(r.cor || "sem corretor")}${r.imob ? " · " + esc(r.imob) : ""}</small><b>${curto(r.valor)}</b></div>
        ${est.aberta === r.id ? htmlDetalhe(r, r.corEt) : ""}
      </div>`;
    const blocos = nomesEmp.map((e) => {
      const rs = grupos[e].slice().sort((a, b) => a.pos - b.pos || (b.dias || 0) - (a.dias || 0));
      const v = rs.reduce((t, r) => t + r.valor, 0), par = rs.filter((r) => r.dias > 15).length, on = est.empAberto === e;
      const porEt = {}; rs.forEach((r) => { porEt[r.sit] = porEt[r.sit] || { n: 0, cor: r.corEt, pos: r.pos }; porEt[r.sit].n++; });
      const barra = Object.keys(porEt).sort((a, b) => porEt[a].pos - porEt[b].pos).map((k) => `<i style="flex:${porEt[k].n};background:${porEt[k].cor}" title="${esc(k)}: ${porEt[k].n}"></i>`).join("");
      return `<div class="card rc-emp${on ? " on" : ""}">
        <button type="button" class="rc-emp-cab" data-rc-emp="${esc(e)}"><span class="rc-emp-nome">${esc(e)}</span>
          <span class="rc-emp-num"><b>${int(rs.length)}</b> reserva${rs.length === 1 ? "" : "s"} · ${curto(v)}${par ? ` · <em>${int(par)} parada${par === 1 ? "" : "s"}</em>` : ""}</span>
          <span class="rc-emp-barra">${barra}</span><span class="rc-emp-seta">${on ? "▴" : "▾"}</span></button>
        ${on ? `<div class="rc-lista">${rs.map(linha).join("")}</div>` : ""}</div>`;
    }).join("");
    const fonteCad = todas.some((r) => r.fonte === "cadastro");
    const em = d.em ? new Date(d.em).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "";
    const hora = d.em ? new Date(d.em).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) : "";
    const dia = d.em && new Date(d.em).toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" }) !== hojeIso() ? " de " + new Date(d.em).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }) : "";
    const barraAtu = `<div class="rc-atu${est.atuErro ? " erro" : ""}">${est.atuando ? `<span class="rc-atu-giro"></span><span>${esc(est.atu)}</span>`
      : `<span>${est.atuErro ? esc(est.atuErro) : "Atualizado às " + hora + dia}</span><button type="button" id="rc-atualizar">⟳ Atualizar</button>`}</div>`;
    return `${hero}${barraAtu}${chipsOrig}${blocoOrig}${esteira}
      ${est.etapa ? `<p class="rc-filtro">Etapa: <b>${esc(est.etapa)}</b> · <button type="button" class="vd-link" id="rc-limpar">ver todas</button></p>` : ""}
      ${blocos || `<div class="card"><p class="vazio">Nenhuma reserva em andamento${est.etapa ? " nesta etapa" : ""}.</p></div>`}
      <details class="rk-regra"><summary>De onde vem</summary>Relatório de reservas do CV, lido ${em ? "em " + em : "a cada 2 horas"} (sozinho a cada 2 horas, ao abrir a tela se a leitura tiver mais de 15 minutos, ou pelo ⟳ Atualizar). Entram as reservas sem venda, sem cancelamento e não vencidas. Etapas ${d.workflowFonte ? "na ordem e nas cores do workflow de reservas do CV" : "na ordem do número da etapa no CV"}. Toque numa reserva para ver o detalhe (do cliente, só o nome). Dias = ${fonteCad ? "desde o cadastro da reserva (o CV não informou a data da etapa)" : "desde a entrada na etapa atual"}; âmbar acima de 7 dias, vermelho acima de 15.</details>`;
  }
  // 13/12/2026: Atualizar (botão ou sozinho ao abrir): lê as reservas no CV em partes de ~40 s até terminar.
  const espera = (ms) => new Promise((ok) => setTimeout(ok, ms));
  async function atualizar(auto) {
    if (est.atuando) return;
    est.atuando = true; est.atuErro = ""; est.atu = "Atualizando do CV…"; pintar();
    let terminou = false;
    try {
      for (let i = 0; i < 8 && !terminou; i++) {
        const token = window.MouraAuth ? await window.MouraAuth.getIntegraToken() : "";
        const r = await fetch("/api/cv-estoque", { method: "POST", headers: Object.assign({ "Content-Type": "application/json" }, token ? { "X-Integra-Token": token } : {}), body: JSON.stringify({ acao: "atualizar" }) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error || "Falha " + r.status);
        if (j.erro) throw new Error("CV não respondeu, tente de novo.");
        if (j.recente || j.feito) { terminou = true; break; }
        est.atu = "Atualizando do CV… página " + int(j.pagina) + (j.total ? " de " + int(j.total) : "");
        pintar();
        if (j.andamento) await espera(5000);
      }
      if (!terminou) throw new Error("A leitura continua; toque em Atualizar de novo em instantes.");
    } catch (e) { est.atuErro = (e && e.message) || "CV não respondeu, tente de novo."; }
    est.atuando = false;
    await carregar(true);
  }
  function pintar() {
    const raiz = est.raiz;
    if (!raiz) return;
    raiz.innerHTML = html();
    const b = raiz.querySelector("#rc-de-novo"); if (b) b.onclick = carregar;
    const lr = raiz.querySelector("#rc-ler"); if (lr) lr.onclick = () => atualizar(); const ra = raiz.querySelector("#rc-atualizar"); if (ra) ra.onclick = () => atualizar();
    raiz.querySelectorAll("[data-rc-emp]").forEach((x) => { x.onclick = () => { const e = x.getAttribute("data-rc-emp"); est.empAberto = est.empAberto === e ? "" : e; est.aberta = ""; pintar(); if (est.empAberto) { const n = raiz.querySelector('[data-rc-emp="' + (window.CSS && CSS.escape ? CSS.escape(e) : e) + '"]'); if (n) n.scrollIntoView({ block: "start", behavior: "smooth" }); } }; });
    raiz.querySelectorAll("[data-rc-id]").forEach((x) => { x.onclick = (ev) => { if (ev.target.closest(".rc-det")) return; const id = x.getAttribute("data-rc-id"); est.aberta = est.aberta === id ? "" : id; pintar(); const n = raiz.querySelector('[data-rc-id="' + (window.CSS && CSS.escape ? CSS.escape(id) : id) + '"]'); if (n && est.aberta) n.scrollIntoView({ block: "nearest" }); }; });
    raiz.querySelectorAll("[data-rc-et]").forEach((x) => { x.onclick = () => { const k = x.getAttribute("data-rc-et"); est.etapa = est.etapa === k ? "" : k; pintar(); }; });
    raiz.querySelectorAll("[data-rc-or]").forEach((x) => { x.onclick = () => { est.origem = x.getAttribute("data-rc-or"); est.etapa = ""; pintar(); }; });
    const dor = raiz.querySelector(".rc-orig"); if (dor) dor.ontoggle = () => { est.origAberto = dor.open; };
    const l = raiz.querySelector("#rc-limpar"); if (l) l.onclick = () => { est.etapa = ""; pintar(); };
  }
  async function abrir(raiz) {
    est.raiz = raiz; if (est.dados) pintar();
    await carregar();
    // atualiza sozinho ao abrir quando a leitura tem mais de 15 minutos (a tela já mostra o que tem)
    const d = est.dados;
    if (d && est.raiz === raiz && (d.vazio || !d.em || Date.now() - Date.parse(d.em) > 15 * 60000)) atualizar(true);
  }
  window.IntegraCelularReservasCv = { abrir, _est: est };
})();
