/*
 * Integra no celular › Parceiros (10/12/2026).
 * Resumo de uma parceria: vendas e distratos (mês e ano), posição do estoque, fluxo de recebíveis até o fim
 * da carteira (valor nominal) e inadimplência. Tudo vem pronto do /api/parceiro (contas no servidor,
 * lib/parceiro-core.js); esta tela não lê Sienge nem banco, por isso serve também ao parceiro de fora.
 * - Parceiro (e-mail de fora, convidado no Entra ID): vê só as parcerias liberadas para ele.
 * - Interno com o menu Parceiros: escolhe qualquer parceria. ADMINISTRADOR: libera e-mails de parceiros.
 */
(function () {
  "use strict";

  const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
  const est = { raiz: null, opts: {}, eu: null, erro: "", sel: "", dados: {}, carregando: false, graficos: [], acessos: null, msgAcesso: "", empAberto: "", aba: "inicio" };
  const esc = (v) => String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const int = (n) => Math.round(Number(n) || 0).toLocaleString("pt-BR");
  const brl = (n) => "R$ " + (Number(n) || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const curto = (n) => {
    const v = Number(n) || 0, a = Math.abs(v);
    if (a >= 1e6) return "R$ " + (v / 1e6).toLocaleString("pt-BR", { maximumFractionDigits: 2 }) + " mi";
    if (a >= 1e3) return "R$ " + (v / 1e3).toLocaleString("pt-BR", { maximumFractionDigits: 0 }) + " mil";
    return brl(v);
  };
  const pc = (n, t) => (t ? (n / t * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) : "0") + "%";
  const mesRot = (ym) => MESES[Number(String(ym).slice(5, 7)) - 1] + "/" + String(ym).slice(2, 4);
  const dataBr = (s) => (s && s.length >= 10 ? s.slice(8, 10) + "/" + s.slice(5, 7) + "/" + s.slice(0, 4) : "");

  async function api(caminho, corpo) {
    const token = window.MouraAuth ? await window.MouraAuth.getIntegraToken() : "";
    const r = await fetch("/api/parceiro" + caminho, {
      method: corpo ? "POST" : "GET",
      headers: Object.assign({ Accept: "application/json" }, token ? { "X-Integra-Token": token } : {}, corpo ? { "Content-Type": "application/json" } : {}),
      body: corpo ? JSON.stringify(corpo) : undefined
    });
    let j = {};
    try { j = await r.json(); } catch (e) {}
    if (!r.ok) { const er = new Error(j.error || "Erro " + r.status); er.status = r.status; throw er; }
    return j;
  }

  async function carregarEu() {
    est.carregando = true; est.erro = ""; pintar();
    try {
      est.eu = await api("?acao=eu");
      const ids = (est.eu.parcerias || []).map((p) => p.id);
      if (!est.sel || ids.indexOf(est.sel) < 0) est.sel = ids.length === 1 ? ids[0] : "";
    } catch (e) {
      est.erro = e.message; est.eu = null;
    }
    est.carregando = false;
    pintar();
    if (est.sel) carregarResumo(false);
  }

  async function carregarResumo(novo) {
    const id = est.sel;
    if (!id) return;
    est.dados[id] = Object.assign({}, est.dados[id] || {}, { carregando: true, erro: "" });
    pintar();
    try {
      const d = await api("?acao=resumo&parceria=" + encodeURIComponent(id) + (novo ? "&novo=1" : ""));
      est.dados[id] = { d };
    } catch (e) {
      est.dados[id] = { erro: e.message, d: (est.dados[id] || {}).d };
    }
    pintar();
    if (est.eu && est.eu.admin && !est.opts.simular) carregarAcessos();
  }

  async function carregarAcessos() {
    if (!est.sel) return;
    try { est.acessos = (await api("?acao=acessos&parceria=" + encodeURIComponent(est.sel))).acessos || []; }
    catch (e) { est.acessos = null; est.msgAcesso = e.message; }
    pintarAcessos();
  }

  async function gravarAcesso(email, ativo) {
    est.msgAcesso = "Gravando…"; pintarAcessos();
    try {
      await api("?acao=acesso", { email, parceria: est.sel, ativo });
      est.msgAcesso = ativo ? `Liberado. ${email} já pode entrar (precisa estar convidado no Entra ID).` : `Acesso de ${email} desligado.`;
      await carregarAcessos();
    } catch (e) { est.msgAcesso = e.message; pintarAcessos(); }
  }

  // ---------- cartões ----------
  function htmlVendas(v) {
    const ano = new Date().getFullYear();
    const emps = (v.empreendimentos || []).filter((e) => e.vendasAno || e.distratosAno);
    return `<section class="card pc-card">
      <h3>Vendas e distratos</h3>
      ${v.aviso ? `<p class="pc-aviso">${esc(v.aviso)}</p>` : ""}
      <div class="pc-kpis">
        <div><small>Vendas no mês</small><b>${int(v.mes.vendas)}</b><span>${curto(v.mes.vgv)}</span></div>
        <div><small>Vendas em ${ano}</small><b>${int(v.ano.vendas)}</b><span>${curto(v.ano.vgv)}</span></div>
        <div class="ruim"><small>Distratos no mês</small><b>${int(v.mes.distratos)}</b><span>${curto(v.mes.valorDistratos)}</span></div>
        <div class="ruim"><small>Distratos em ${ano}</small><b>${int(v.ano.distratos)}</b><span>${curto(v.ano.valorDistratos)}</span></div>
      </div>
      <div class="pc-graf"><canvas id="pc-g-vendas"></canvas></div>
      ${emps.length > 1 ? `<table class="pc-tab"><thead><tr><th>Empreendimento</th><th>Vend. mês</th><th>Vend. ano</th><th>Distr. ano</th></tr></thead>
        <tbody>${emps.map((e) => `<tr><td>${esc(e.nome)}</td><td>${int(e.vendasMes)}</td><td>${int(e.vendasAno)}</td><td class="${e.distratosAno ? "ruim" : ""}">${int(e.distratosAno)}</td></tr>`).join("")}</tbody></table>` : ""}
    </section>`;
  }

  // 12/12/2026: velocímetro de quanto do loteamento já foi vendido (vendidos ÷ total de lotes).
  function velVendido(t) {
    const G = window.IntegraCelularGraf;
    if (!G || !(t && t.total > 0)) return "";
    const p = t.V / t.total * 100;
    return `<div class="pc-vel">${G.velocimetro(p, { texto: p.toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + "%", rotulo: "vendido · " + int(t.V) + " de " + int(t.total) + " lotes", cor: "#1b8253", extremos: ["0%", "100%"], grande: true })}</div>`;
  }

  function htmlEstoque(e) {
    const t = e.total;
    const barra = (x) => `<span class="es-barra">${["V", "D", "R", "C"].map((k) => (x[k] ? `<i class="${k.toLowerCase()}" style="width:${(x[k] / x.total * 100).toFixed(2)}%"></i>` : "")).join("")}${x.outros ? `<i class="x" style="width:${(x.outros / x.total * 100).toFixed(2)}%"></i>` : ""}</span>`;
    return `<section class="card pc-card">
      <h3>Posição do estoque</h3>
      ${velVendido(t)}
      <div class="es-resumo">
        <div><b>${int(t.total)}</b><span>lotes no total</span></div>
        <div class="v"><b>${int(t.V)}</b><span>vendidos · ${pc(t.V, t.total)}</span></div>
        <div class="d"><b>${int(t.D)}</b><span>disponíveis · ${pc(t.D, t.total)}</span></div>
        <div class="r"><b>${int(t.R)}</b><span>reserva técnica · ${pc(t.R, t.total)}</span></div>
        <div class="c"><b>${int(t.C)}</b><span>reservados · ${pc(t.C, t.total)}</span></div>
      </div>
      ${barra(t)}
      <div class="es-leg"><span><i class="v"></i>Vendido</span><span><i class="d"></i>Disponível</span><span><i class="r"></i>Reserva técnica</span><span><i class="c"></i>Reservado</span></div>
      ${(e.empreendimentos || []).length > 1 ? `<div class="pc-emps">${e.empreendimentos.map((x) => `<div class="pc-emp"><div class="pc-emp-tit"><b>${esc(x.nome)}</b><span>${int(x.D)} disp. de ${int(x.total)}</span></div>${barra(x)}</div>`).join("")}</div>` : ""}
    </section>
    ${htmlEspelhoPc(e)}`;
  }

  /* 12/12/2026: espelho dos lotes por quadra, como no Estoque do app. Vendido em verde, disponível em cinza. */
  const SIT = { V: "Vendido", D: "Disponível", R: "Reserva técnica", C: "Reservado" };
  const clsLote = (t) => (t === "V" ? "v" : t === "D" ? "d" : t === "R" ? "r" : t === "C" ? "c" : "x");
  function htmlEspelhoPc(e) {
    const emps = (e.empreendimentos || []).filter((x) => Array.isArray(x.lotes) && x.lotes.length);
    if (!emps.length) return "";
    const emp = emps.find((x) => x.id === est.espEmp) || emps[0];
    const quadras = {};
    emp.lotes.forEach(([nome, t]) => {
      const i = nome.lastIndexOf("-");
      const q = i > 0 ? nome.slice(0, i) : "", n = i > 0 ? nome.slice(i + 1) : nome;
      (quadras[q] = quadras[q] || []).push({ nome, n, t });
    });
    const sel = est.espLote || "";
    const x = sel && emp.lotes.find((l) => l[0] === sel);
    const grade = Object.keys(quadras).sort((a, b) => a.localeCompare(b, "pt-BR", { numeric: true })).map((q) => `<div class="es-quadra">
        <div class="es-q-nome">${q ? "Quadra " + esc(q) : "Lotes"} <small>${int(quadras[q].filter((y) => y.t === "D").length)} disp. de ${int(quadras[q].length)}</small></div>
        <div class="es-grade">${quadras[q].map((y) => `<button type="button" class="es-u ${clsLote(y.t)}${sel === y.nome ? " sel" : ""}" data-pc-lote="${esc(y.nome)}">${esc(y.n)}</button>`).join("")}</div>
      </div>`).join("");
    return `<section class="card pc-card">
      <h3>Espelho dos lotes</h3>
      ${emps.length > 1 ? `<div class="f2-chips">${emps.map((y) => `<button type="button" class="f2-chip${y.id === emp.id ? " on" : ""}" data-pc-esp="${esc(y.id)}">${esc(y.nome)}</button>`).join("")}</div>` : ""}
      <div class="es-leg"><span><i class="v"></i>Vendido</span><span><i class="d"></i>Disponível</span><span><i class="r"></i>Reserva técnica</span><span><i class="c"></i>Reservado</span></div>
      <div class="es-sel${x ? "" : " muted"}">${x ? `Lote <b>${esc(x[0])}</b> · ${esc(SIT[x[1]] || "Outros")}` : "Toque num lote para ver a situação."}</div>
      <div class="es-espelho">${grade}</div>
    </section>`;
  }

  function htmlRecebiveis(r) {
    return `<section class="card pc-card">
      <h3>Fluxo de recebíveis</h3>${SELO_BRUTO}
      <div class="pc-kpis">
        <div><small>Carteira bruta a receber</small><b>${curto(r.aVencer)}</b><span>${int(r.contratos)} contratos</span></div>
        <div><small>Última parcela</small><b>${ultimaTxt(r)}</b><span>${int((r.meses || []).length)} meses</span></div>
        <div class="ruim"><small>Vencido em aberto</small><b>${curto(r.vencido)}</b><span>fora do fluxo</span></div>
      </div>
      <div class="pc-graf"><canvas id="pc-g-receb"></canvas></div>
      <p class="pc-nota">Valor bruto: soma das parcelas em aberto pelo valor de face, sem correção, juros ou descontos. Não desconta inadimplência, antecipações nem distratos futuros. Não conta quitados nem distratados.</p>
    </section>`;
  }

  // 12/12/2026: indicadores de cobrança em blocos: principais, tempo de atraso (cor que escurece), concentração e empreendimentos.
  const COR_ATRASO = ["#f59e0b", "#ea580c", "#dc2626", "#7f1d1d", "#450a0a"];
  function htmlInad(i) {
    const fx = i.faixas || [];
    const totV = fx.reduce((a, f) => a + (Number(f.valor) || 0), 0) || Number(i.valor) || 0;
    const max = Math.max(1, ...fx.map((f) => f.valor));
    const acima90 = fx.filter((f) => f.id === "91a180" || f.id === "mais180").reduce((a, f) => a + (Number(f.valor) || 0), 0);
    const maior = fx.slice().sort((a, b) => b.valor - a.valor)[0];
    const pctTot = (v) => pc(v, totV);
    return `<section class="card pc-card">
      <h3>Inadimplência</h3>
      <div class="pc-grupo-t">Indicadores principais</div>
      <div class="pc-ind">
        <div class="ruim"><small>Valor vencido</small><b>${curto(i.valor)}</b><span>${pc(i.valor, i.carteira)} da carteira bruta</span></div>
        <div class="ruim"><small>Contratos em atraso</small><b>${int(i.lotes)}</b><span>${pctTxt(i.pctLotes)} de ${int(i.ativos)} ativos</span></div>
        <div><small>Vencido médio por contrato</small><b>${brl(i.ticketAtraso)}</b><span>entre os em atraso</span></div>
        <div><small>Contratos em dia</small><b>${int(Math.max(0, (i.ativos || 0) - (i.lotes || 0)))}</b><span>${pc(Math.max(0, (i.ativos || 0) - (i.lotes || 0)), i.ativos)} dos ativos</span></div>
      </div>
      <div class="pc-grupo-t">Por tempo de atraso</div>
      ${totV > 0 ? `<div class="pc-ag-pilha" role="img" aria-label="Divisão do vencido por tempo de atraso">${fx.map((f, k) => f.valor > 0 ? `<i style="flex:${f.valor} 1 0;background:${COR_ATRASO[Math.min(k, COR_ATRASO.length - 1)]}" title="${esc(f.nome)}">${f.valor / totV >= 0.12 ? pctTot(f.valor) : ""}</i>` : "").join("")}</div>` : ""}
      <div class="pc-aging">${fx.map((f, k) => { const cor = COR_ATRASO[Math.min(k, COR_ATRASO.length - 1)], zero = !(f.valor > 0); return `<div class="pc-ag${zero ? " zero" : ""}">
          <div class="pc-ag-top"><span><i style="background:${cor}"></i>${esc(f.nome)}</span><b>${curto(f.valor)}</b><em>${pctTot(f.valor)}</em></div>
          <div class="pc-ag-bar"><i style="width:${zero ? 0 : Math.max(2, f.valor / max * 100).toFixed(1)}%;background:${cor}"></i></div>
          <small>${int(f.lotes)} ${f.lotes === 1 ? "contrato" : "contratos"}</small>
        </div>`; }).join("")}</div>
      ${maior && maior.valor > 0 ? `<div class="pc-conc"><b>${pctTot(maior.valor)}</b><span>do vencido está na faixa <b>${esc(maior.nome)}</b>${acima90 > 0 ? ` · ${pctTot(acima90)} há mais de 90 dias` : " · nada acima de 90 dias"}</span></div>` : ""}
      ${(i.empreendimentos || []).length > 1 ? `<div class="pc-grupo-t">Por empreendimento</div><table class="pc-tab"><thead><tr><th>Empreendimento</th><th>Contratos</th><th>Vencido</th><th>%</th></tr></thead><tbody>${i.empreendimentos.map((e) => `<tr><td>${esc(e.nome)}</td><td>${int(e.lotes)}</td><td>${curto(e.valor)}</td><td>${pctTot(e.valor)}</td></tr>`).join("")}</tbody></table>` : ""}
      <p class="pc-nota">Atraso = dias desde a parcela vencida mais antiga de cada contrato. Só totais, sem dados de clientes.</p>
    </section>`;
  }

  /* 11/12/2026: o portal em tópicos, agrupados (Comercial, Financeiro, Administração). A entrada mostra cada tópico
     com o resumo numa linha; ao tocar, abre a página do tópico, com "‹ Tópicos" para voltar (o Voltar do celular também). */
  const SELO_BRUTO = `<span class="pc-selo">Valor bruto da carteira</span>`;
  const pctTxt = (n) => String(n == null ? 0 : n).replace(".", ",") + "%";
  const ultimaTxt = (r) => (r.ultima ? MESES[Number(r.ultima.slice(5, 7)) - 1] + "/" + r.ultima.slice(0, 4) : "—");
  function topicos(d) {
    const ano = new Date().getFullYear();
    const v = d.vendas, e = d.estoque.total, r = d.recebiveis, i = d.inadimplencia;
    const st = i.situacao || { emDia: 0, inadimplentes: 0, quitados: 0 };
    const tem12 = !!r.proximos12;
    const lista = [
      { grupo: "Comercial", id: "vendas", ic: "📈", tit: "Vendas e distratos",
        resumo: `<b>${int(v.ano.vendas)}</b> vendas em ${ano} · <b class="ruim">${int(v.ano.distratos)}</b> distratos · ${curto(v.ano.vgv)} de VGV`,
        html: () => htmlVendas(Object.assign({}, v, { aviso: d.avisoVendas })) },
      { grupo: "Comercial", id: "perfil", ic: "🧭", tit: "Perfil das vendas", se: !!(v.perfil && v.perfil.vendas),
        resumo: v.perfil && v.perfil.vendas ? v.perfil.faixas.map((f) => `${esc(f.nome)} <b>${pctTxt(f.pct)}</b>`).join(" · ") : "",
        html: () => htmlPerfil(v.perfil, "Perfil das vendas de " + ano) + htmlPerfil(v.perfilMes, "Perfil das vendas do mês") },
      { grupo: "Comercial", id: "estoque", ic: "🗺️", tit: "Estoque de lotes",
        resumo: `<b>${int(e.D)}</b> disponíveis de ${int(e.total)} · <b>${pc(e.V, e.total)}</b> vendido`,
        html: () => htmlEstoque(d.estoque) },
      { grupo: "Financeiro", id: "receb", ic: "📅", tit: tem12 ? "Recebimento nos próximos 12 meses" : "Fluxo de recebíveis",
        resumo: tem12 ? `<b>${curto(r.total12)}</b> brutos em 12 meses · média ${curto(r.mediaMes12)}/mês` : `<b>${curto(r.aVencer)}</b> de carteira bruta até ${ultimaTxt(r)}`,
        html: () => (tem12 ? htmlReceb12(r) : htmlRecebiveis(r)) },
      { grupo: "Financeiro", id: "anos", ic: "🗓️", tit: "Recebíveis ao longo dos anos", se: tem12,
        resumo: `<b>${curto(r.aVencer)}</b> de carteira bruta até ${ultimaTxt(r)} · <b class="ruim">${curto(r.vencido)}</b> vencido`,
        html: () => htmlRecebAnos(r) },
      { grupo: "Financeiro", id: "carteira", ic: "📋", tit: "Situação dos contratos",
        resumo: `<b>${int(st.emDia)}</b> em dia · <b class="ruim">${int(st.inadimplentes)}</b> inadimplentes · <b>${int(st.quitados)}</b> quitados`,
        html: () => htmlCarteira(i) },
      { grupo: "Financeiro", id: "inad", ic: "⚠️", tit: "Inadimplência",
        resumo: `<b class="ruim">${curto(i.valor)}</b> vencido · ${pctTxt(i.pctLotes)} dos contratos`,
        html: () => htmlInad(i) },
      { grupo: "Obra", id: "obras", ic: "🏗️", tit: "Andamento da obra", se: !!(d.obras && d.obras.length),
        resumo: (d.obras || []).filter((o) => o.fisReal != null).map((o) => `${esc(o.nome.split(" - ").pop())} <b>${String(o.fisReal).replace(".", ",")}%</b>`).join(" · ")
          + ((d.obras || []).find((o) => o.entrega) ? ` · entrega ${mesAno((d.obras || []).find((o) => o.entrega).entrega)}` : ""),
        html: () => htmlObras(d.obras) },
      { grupo: "Administração", id: "acessos", ic: "🔐", tit: "Acessos dos parceiros", se: !!(est.eu && est.eu.admin) && !est.opts.simular,
        resumo: "Liberar e desligar os e-mails que veem esta parceria",
        html: () => htmlAcessos() }
    ];
    return lista.filter((t) => t.se !== false);
  }
  function htmlInicio(d) {
    const ts = topicos(d), grupos = [];
    ts.forEach((t) => { if (grupos.indexOf(t.grupo) < 0) grupos.push(t.grupo); });
    return grupos.map((g) => `<div class="pc-grupo">${esc(g)}</div><div class="pc-topicos">${ts.filter((t) => t.grupo === g).map((t) => `<button type="button" class="pc-topico" data-pc-aba="${t.id}">
        <span class="pc-topico-ic">${t.ic}</span><span class="pc-topico-tx"><b>${esc(t.tit)}</b><small>${t.resumo}</small></span><span class="pc-topico-seta">›</span></button>`).join("")}</div>`).join("")
      + `<details class="rk-regra"><summary>De onde vêm os números</summary>Vendas e distratos: contratos do Sienge no ano (vendas pela data do contrato; distratos pela data do cancelamento), em lotes. Estoque, recebíveis e inadimplência: posição do Sienge gravada todo dia às 7h (Comercial › Posição de estoque), dos empreendimentos desta parceria.</details>`;
  }
  function htmlTopico(d) {
    const ts = topicos(d), t = ts.find((x) => x.id === est.aba);
    if (!t) { est.aba = "inicio"; return htmlInicio(d); }
    const doGrupo = ts.filter((x) => x.grupo === t.grupo);
    return `<div class="pc-topo-tp"><button type="button" class="pc-voltar" id="pc-voltar">‹ Tópicos</button><span>${esc(t.grupo)}</span></div>
      ${doGrupo.length > 1 ? `<nav class="pc-abas">${doGrupo.map((x) => `<button type="button" class="pc-aba${x.id === t.id ? " on" : ""}" data-pc-aba="${x.id}" data-pc-troca="1">${esc(x.tit)}</button>`).join("")}</nav>` : ""}
      ${t.html()}`;
  }
  function irTopico(id, troca) {
    const antes = est.aba;
    est.aba = id;
    try {
      if (id !== "inicio" && antes === "inicio") history.pushState({ pcTopico: id }, "");
      else if (id !== "inicio" && troca) history.replaceState({ pcTopico: id }, "");
    } catch (e) {}
    pintar();
    if (est.raiz && est.raiz.scrollIntoView) est.raiz.scrollIntoView({ block: "start" });
    window.scrollTo(0, 0);
  }
  window.addEventListener("popstate", () => {
    if (est.raiz && document.body.contains(est.raiz) && est.aba !== "inicio") { est.aba = "inicio"; pintar(); }
  });

  const COR_PERFIL = { avista: "#105436", curto: "#22a06b", longo: "#93c5fd" };
  function htmlPerfilBarra(p) {
    return `<span class="pc-pbar">${p.faixas.map((f) => (f.vendas ? `<i style="width:${f.pct}%;background:${COR_PERFIL[f.id]}"></i>` : "")).join("")}</span>
      <div class="pc-pleg">${p.faixas.map((f) => `<span><i style="background:${COR_PERFIL[f.id]}"></i>${esc(f.nome)} <b>${pctTxt(f.pct)}</b></span>`).join("")}</div>`;
  }
  function htmlPerfil(p, titulo) {
    if (!p || !p.vendas) return "";
    return `<section class="card pc-card">
      <h3>${titulo}</h3>
      ${htmlPerfilBarra(p)}
      <div class="pc-perfis">${p.faixas.map((f) => `<div class="pc-perfil" style="border-top-color:${COR_PERFIL[f.id]}">
        <div class="pc-perfil-tit"><b>${esc(f.nome)}</b>${f.sub ? `<small>${esc(f.sub)}</small>` : ""}</div>
        <div class="pc-perfil-n"><b>${int(f.vendas)}</b><span>${f.vendas === 1 ? "lote" : "lotes"} · ${pctTxt(f.pct)}</span></div>
        <dl><dt>VGV</dt><dd>${curto(f.vgv)}</dd><dt>Ticket médio</dt><dd>${curto(f.ticket)}</dd>${f.id !== "avista" ? `<dt>Prazo médio</dt><dd>${f.prazoMedio ? int(f.prazoMedio) + " meses" : "—"}</dd><dt>Com juros</dt><dd>${f.vendas ? pc(f.comJuros, f.vendas) : "—"}</dd>` : ""}</dl>
      </div>`).join("")}</div>
      <div class="pc-linha"><span>Ticket médio geral <b>${curto(p.ticket)}</b></span><span>Prazo médio (parcelados) <b>${p.prazoMedio ? int(p.prazoMedio) + " meses" : "—"}</b></span></div>
      <p class="pc-nota">Prazo = maior número de parcelas entre as condições de pagamento do contrato. Curto prazo: até 36 meses; longo prazo: mais de 36.</p>
    </section>`;
  }

  function htmlReceb12(r) {
    const tot = r.aVencer || 0;
    return `<section class="card pc-card">
      <h3>Próximos 12 meses</h3>${SELO_BRUTO}
      <div class="pc-kpis">
        <div><small>Bruto a receber em 12 meses</small><b>${curto(r.total12)}</b><span>${pc(r.total12, tot)} da carteira bruta</span></div>
        <div><small>Média bruta por mês</small><b>${curto(r.mediaMes12)}</b><span>${int(r.contratos)} contratos pagando</span></div>
      </div>
      <div class="pc-graf"><canvas id="pc-g-12"></canvas></div>
      <p class="pc-nota">Valor bruto: soma das parcelas em aberto pelo valor de face, sem correção, juros ou descontos. Não desconta inadimplência, antecipações nem distratos futuros. Não conta quitados nem distratados.</p>
    </section>`;
  }
  function htmlRecebAnos(r) {
    const tot = r.aVencer || 0;
    const maxA = Math.max(1, ...(r.anos || []).map((a) => a.valor));
    return `<section class="card pc-card">
      <h3>Ao longo dos anos</h3>${SELO_BRUTO}
      <div class="pc-kpis">
        <div><small>Carteira bruta a receber</small><b>${curto(r.aVencer)}</b><span>última parcela ${ultimaTxt(r)}</span></div>
        <div class="ruim"><small>Vencido em aberto</small><b>${curto(r.vencido)}</b><span>fora do fluxo</span></div>
      </div>
      <div class="pc-anos">${(r.anos || []).map((a) => `<div class="pc-ano"><span>${esc(a.ano)}</span><span class="pc-fbar"><i style="width:${(a.valor / maxA * 100).toFixed(1)}%"></i></span><b>${curto(a.valor)}</b><small>${pc(a.valor, tot)}</small></div>`).join("")}</div>
      <p class="pc-nota">Valor bruto: soma das parcelas em aberto pelo valor de face, sem correção, juros ou descontos. Não desconta inadimplência, antecipações nem distratos futuros. Não conta quitados nem distratados.</p>
    </section>`;
  }

  function htmlCarteira(i) {
    const st = i.situacao || { emDia: 0, inadimplentes: 0, quitados: 0 };
    const tot = st.emDia + st.inadimplentes + st.quitados;
    const ativos = st.emDia + st.inadimplentes;
    const seg = (n, cls) => (n ? `<i class="${cls}" style="width:${(n / tot * 100).toFixed(2)}%"></i>` : "");
    const G = window.IntegraCelularGraf;
    const pEmDia = ativos ? st.emDia / ativos * 100 : 0;
    const vel = G && ativos ? `<div class="pc-vel">${G.velocimetro(pEmDia, { texto: pEmDia.toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + "%", rotulo: "dos contratos ativos pagando em dia", cor: "#1b8253", extremos: ["0%", "100%"], grande: true })}</div>` : "";
    const cartao = (cls, ic, n, nome, sub) => `<div class="pc-st ${cls}"><span class="pc-st-ic">${ic}</span><b>${int(n)}</b><span class="pc-st-nome">${nome}</span><small>${sub}</small></div>`;
    return `<section class="card pc-card">
      <h3>Situação dos contratos</h3>
      ${vel}
      <div class="pc-sts">
        ${cartao("ok", "✓", st.emDia, "Em dia", pc(st.emDia, tot) + " do total")}
        ${cartao("atr", "!", st.inadimplentes, "Inadimplentes", pc(st.inadimplentes, tot) + " do total")}
        ${cartao("qt", "★", st.quitados, "Quitados", pc(st.quitados, tot) + " do total")}
      </div>
      <span class="pc-pbar">${seg(st.emDia, "ok")}${seg(st.inadimplentes, "atr")}${seg(st.quitados, "qt")}</span>
      <div class="pc-pleg"><span><i style="background:#16a34a"></i>Em dia</span><span><i style="background:#dc2626"></i>Inadimplentes</span><span><i style="background:#6366f1"></i>Quitados</span></div>
      <div class="pc-rod">
        <div><small>Contratos no total</small><b>${int(tot)}</b></div>
        <div><small>Carteira bruta a receber</small><b>${curto(i.carteira)}</b></div>
        <div><small>Vencido médio por contrato em atraso</small><b>${brl(i.ticketAtraso)}</b></div>
      </div>
    </section>`;
  }

  /* 12/12/2026: obra para o parceiro, simples: avanço físico (real × planejado), marcos e dias para a entrega. Sem custos. */
  const mesAno = (d) => (d ? MESES[Number(d.slice(5, 7)) - 1] + "/" + d.slice(0, 4) : "—");
  function htmlObras(obras) {
    const G = window.IntegraCelularGraf;
    return (obras || []).map((o) => {
      const tem = o.fisReal != null;
      const st = !tem ? "" : o.atrasoPP == null ? "" : o.atrasoPP > 2 ? `<span class="pc-ob-st atr">Abaixo do planejado · ${String(o.atrasoPP).replace(".", ",")} p.p.</span>` : `<span class="pc-ob-st ok">No ritmo planejado</span>`;
      const vel = tem && G ? `<div class="pc-vel">${G.velocimetro(Math.min(100, o.fisReal), { texto: String(o.fisReal).replace(".", ",") + "%", rotulo: "obra executada" + (o.fisPlan != null ? " · planejado " + String(o.fisPlan).replace(".", ",") + "%" : ""), cor: "#1b8253", extremos: ["0%", "100%"], grande: true })}</div>` : "";
      const dias = o.diasEntrega;
      return `<section class="card pc-card">
        <h3>${esc(o.nome)}${o.ref ? ` <small>medição de ${esc(mesRot(o.ref))}</small>` : ""}</h3>
        ${vel}${st}
        ${o.entrega ? `<div class="pc-ob-ent ${dias != null && dias < 0 ? "atr" : ""}"><b>${dias == null ? "—" : int(Math.abs(dias))}</b><span>${dias != null && dias < 0 ? "dias após a data de entrega" : "dias para a entrega ao cliente"}</span><small>${dataBr(o.entrega)}</small></div>` : ""}
        ${o.marcos.length ? `<ol class="pc-marcos">${o.marcos.map((m) => `<li class="${m.passou ? "ok" : ""}"><i>${m.passou ? "✓" : ""}</i><span>${esc(m.nome)}</span><b>${m.passou ? "concluído em " : "previsto "}${mesAno(m.data)}</b></li>`).join("")}</ol>` : ""}
      </section>`;
    }).join("") + `<p class="pc-nota">Avanço físico do último relatório de obra (RAO). Datas do acompanhamento de obra da Moura Leite; marcos já passados aparecem como concluídos pela data prevista.</p>`;
  }

  function htmlAcessos() {
    if (!(est.eu && est.eu.admin) || !est.sel) return "";
    const lista = est.acessos;
    return `<section class="card pc-card" id="pc-acessos">
      <h3>Acessos dos parceiros <small>só administrador</small></h3>
      ${lista === null ? `<p class="muted">Carregando…</p>` : lista.length ? `<ul class="pc-acs">${lista.map((a) => `<li class="${a.ativo ? "" : "off"}"><span>${esc(a.email)}<small>${a.ativo ? "liberado" : "desligado"}${a.criado_por ? " · por " + esc(a.criado_por) : ""}</small></span><button type="button" class="vd-link" data-ac="${esc(a.email)}" data-on="${a.ativo ? "0" : "1"}">${a.ativo ? "Desligar" : "Religar"}</button></li>`).join("")}</ul>` : `<p class="muted">Nenhum parceiro liberado nesta parceria.</p>`}
      <div class="pc-novo"><input type="email" id="pc-email" placeholder="e-mail do parceiro" autocomplete="off"><button type="button" class="btn" id="pc-liberar">Liberar</button></div>
      ${est.msgAcesso ? `<p class="pc-nota">${esc(est.msgAcesso)}</p>` : ""}
      <p class="pc-nota">O parceiro precisa ser convidado como usuário externo no Entra ID da Moura Leite. Depois ele entra em integra-mouraleite.vercel.app/vistoria-app com o e-mail dele e vê só esta parceria.</p>
    </section>`;
  }
  function pintarAcessos() {
    const box = est.raiz && est.raiz.querySelector("#pc-acessos");
    if (!box) return;
    box.outerHTML = htmlAcessos();
    ligarAcessos();
  }
  function ligarAcessos() {
    const r = est.raiz;
    if (!r) return;
    const b = r.querySelector("#pc-liberar");
    if (b) b.onclick = () => { const e = String((r.querySelector("#pc-email") || {}).value || "").trim().toLowerCase(); if (e) gravarAcesso(e, true); };
    r.querySelectorAll("[data-ac]").forEach((x) => { x.onclick = () => gravarAcesso(x.getAttribute("data-ac"), x.getAttribute("data-on") === "1"); });
  }

  function graficos(d) {
    est.graficos.forEach((g) => { try { g.destroy(); } catch (e) {} });
    est.graficos = [];
    if (typeof window.Chart !== "function") return;
    const fmt = (v) => (!v ? "0" : Math.abs(v) >= 1e6 ? (v / 1e6).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + " mi" : Math.round(v / 1e3) + " mil");
    const base = (tick) => ({
      responsive: true, maintainAspectRatio: false, animation: false, interaction: { mode: "index", intersect: false },
      plugins: { legend: { position: "bottom", labels: { boxWidth: 10, font: { size: 11 } } } },
      scales: { x: { grid: { display: false }, ticks: { font: { size: 10 }, maxRotation: 0, autoSkip: true } }, y: { beginAtZero: true, ticks: { font: { size: 10 }, callback: tick } } }
    });
    const cv1 = est.raiz.querySelector("#pc-g-vendas");
    if (cv1) {
      const m = d.vendas.meses || [];
      est.graficos.push(new window.Chart(cv1.getContext("2d"), {
        type: "bar",
        data: { labels: m.map((x) => mesRot(x.mes)), datasets: [
          { label: "Vendas", data: m.map((x) => x.vendas), backgroundColor: "#105436", borderRadius: 3 },
          { label: "Distratos", data: m.map((x) => x.distratos), backgroundColor: "#dc2626", borderRadius: 3 }
        ] },
        options: base((v) => (Number.isInteger(v) ? v : ""))
      }));
    }
    const cv12 = est.raiz.querySelector("#pc-g-12");
    if (cv12) {
      const m = d.recebiveis.proximos12 || [];
      const o = base(fmt);
      o.plugins.legend.display = false;
      o.plugins.tooltip = { callbacks: { label: (c) => brl(c.raw) } };
      est.graficos.push(new window.Chart(cv12.getContext("2d"), {
        type: "bar",
        data: { labels: m.map((x) => mesRot(x.mes)), datasets: [{ label: "A receber", data: m.map((x) => x.valor), backgroundColor: "#1b8253", borderRadius: 4 }] },
        options: o
      }));
    }
    const cv2 = est.raiz.querySelector("#pc-g-receb");
    if (cv2) {
      const m = d.recebiveis.meses || [];
      const o = base(fmt);
      o.plugins.legend.display = false;
      o.plugins.tooltip = { callbacks: { label: (c) => brl(c.raw) } };
      est.graficos.push(new window.Chart(cv2.getContext("2d"), {
        type: "bar",
        data: { labels: m.map((x) => mesRot(x.mes)), datasets: [{ label: "A receber", data: m.map((x) => x.valor), backgroundColor: "#1b8253", borderRadius: 2 }] },
        options: o
      }));
    }
  }

  function pintar() {
    const raiz = est.raiz;
    if (!raiz) return;
    if (!est.eu) {
      raiz.innerHTML = est.carregando ? `<div class="carregando"><div class="giro"></div>Abrindo o portal do parceiro…</div>`
        : `<div class="aviso"><b>${est.opts.parceiro ? "Acesso de parceiro não liberado" : "Não foi possível abrir"}</b>${esc(est.erro)}<br><br><button type="button" class="btn" id="pc-de-novo">Tentar de novo</button></div>`;
      const b = raiz.querySelector("#pc-de-novo");
      if (b) b.onclick = carregarEu;
      return;
    }
    // 12/12/2026: simulação (ADM vendo como o parceiro): faixa com a escolha da parceria; quem não é ADM volta.
    if (est.opts.simular && !est.eu.admin) {
      raiz.innerHTML = `<div class="aviso"><b>Só o administrador simula a visão do parceiro</b>Seu usuário é interno. Volte para a visão de funcionário.<br><br><button type="button" class="btn" id="pc-sim-sair">Voltar à visão de funcionário</button></div>`;
      raiz.querySelector("#pc-sim-sair").onclick = () => est.opts.aoSairSimulacao && est.opts.aoSairSimulacao();
      return;
    }
    const ps = est.eu.parcerias || [];
    if (!ps.length) { raiz.innerHTML = `<div class="aviso"><b>Nenhuma parceria</b>Não há parceria liberada para ${esc(est.eu.email)}.</div>`; return; }
    const seletor = est.opts.simular ? `<div class="pc-sim"><div class="pc-sim-tx"><b>Simulação</b><span>Você está vendo exatamente o que o parceiro vê.</span></div>
        <select id="pc-parceria"><option value="">Escolha o parceiro</option>${ps.map((p) => `<option value="${esc(p.id)}" ${p.id === est.sel ? "selected" : ""}>${esc(p.nome)}</option>`).join("")}</select>
        <button type="button" class="vd-link" id="pc-sim-sair">Sair da simulação</button></div>`
      : (est.eu.admin && !est.opts.parceiro ? `<div class="pc-sim-atalho"><button type="button" class="vd-link" id="pc-sim-entrar">👁 Ver como parceiro</button></div>` : "")
      + (ps.length > 1 ? `<div class="card pc-sel"><select id="pc-parceria"><option value="">Escolha a parceria</option>${ps.map((p) => `<option value="${esc(p.id)}" ${p.id === est.sel ? "selected" : ""}>${esc(p.nome)}</option>`).join("")}</select></div>` : "");
    const atual = est.dados[est.sel] || {};
    const d = atual.d;
    let corpo = "";
    if (!est.sel) corpo = `<p class="rk-vazio">Escolha uma parceria para ver o resumo.</p>`;
    else if (!d && atual.carregando !== false && !atual.erro) corpo = `<div class="carregando"><div class="giro"></div>Montando o resumo da parceria…<small>Leva até 1 minuto na primeira vez.</small></div>`;
    else if (!d) corpo = `<div class="aviso"><b>Não foi possível montar o resumo</b>${esc(atual.erro)}<br><br><button type="button" class="btn" id="pc-resumo-novo">Tentar de novo</button></div>`;
    else {
      corpo = `<div class="vd-barra"><span>${esc(d.parceria.nome)}${d.posicaoEm ? " · posição de " + dataBr(d.posicaoEm) : ""}</span><button type="button" id="pc-atualizar">${atual.carregando ? "Atualizando…" : "Atualizar"}</button></div>
        ${atual.erro ? `<p class="cp-erro">${esc(atual.erro)}</p>` : ""}
        ${est.aba === "inicio" ? htmlInicio(d) : htmlTopico(d)}`;
    }
    raiz.innerHTML = seletor + corpo;
    const s = raiz.querySelector("#pc-parceria");
    if (s) s.onchange = () => { est.sel = s.value; est.acessos = null; est.msgAcesso = ""; pintar(); if (est.sel && !(est.dados[est.sel] || {}).d) carregarResumo(false); else if (est.eu.admin && !est.opts.simular) carregarAcessos(); };
    const ss = raiz.querySelector("#pc-sim-sair");
    if (ss) ss.onclick = () => est.opts.aoSairSimulacao && est.opts.aoSairSimulacao();
    const se = raiz.querySelector("#pc-sim-entrar");
    if (se) se.onclick = () => window.IntegraCelularSimularParceiro && window.IntegraCelularSimularParceiro();
    const at = raiz.querySelector("#pc-atualizar");
    if (at) at.onclick = () => carregarResumo(true);
    const rn = raiz.querySelector("#pc-resumo-novo");
    if (rn) rn.onclick = () => carregarResumo(true);
    raiz.querySelectorAll("[data-pc-esp]").forEach((b) => { b.onclick = () => { est.espEmp = b.getAttribute("data-pc-esp"); est.espLote = ""; pintar(); }; });
    raiz.querySelectorAll("[data-pc-lote]").forEach((b) => { b.onclick = () => { const v = b.getAttribute("data-pc-lote"); est.espLote = est.espLote === v ? "" : v; pintar(); }; });
    raiz.querySelectorAll("[data-pc-aba]").forEach((b) => { b.onclick = () => irTopico(b.getAttribute("data-pc-aba"), b.hasAttribute("data-pc-troca")); });
    const vt = raiz.querySelector("#pc-voltar");
    if (vt) vt.onclick = () => { if (history.state && history.state.pcTopico) history.back(); else { est.aba = "inicio"; pintar(); } };
    const ab = raiz.querySelector(".pc-aba.on"); if (ab && ab.scrollIntoView) ab.scrollIntoView({ block: "nearest", inline: "center" });
    ligarAcessos();
    if (d) graficos(d);
  }

  function abrir(raiz, opts) {
    est.raiz = raiz;
    est.opts = opts || {};
    if (est.eu) { pintar(); return; }
    carregarEu();
  }

  window.IntegraCelularParceiros = { abrir, _est: est };
})();
