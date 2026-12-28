/*
 * Integra no celular › MKT (10/12/2026).
 * Budget de marketing por empreendimento, calculado no servidor todo dia às 7h com a mesma conta da tela
 * Marketing › Budget do computador (lib/marketing-budget-core.js): verba = VGV × %, realizado, comprometido
 * (em aberto + previsão), verba disponível, custo ao longo do tempo e gasto por conta com os pagamentos e as notas.
 * Período: desde a primeira despesa de marketing do empreendimento.
 * Fica em configuracoes "marketing/budget_celular"; aqui só lê. Atualizar pede ao servidor para refazer a conta.
 */
(function () {
  "use strict";

  const est = { raiz: null, carregando: false, recalculando: false, dados: null, erro: "", emp: "", graficos: [], notas: {}, zip: "", zipTxt: "", gv: null, autoRefeito: false, aba: "resumo", f: null, painel: "", buscaCred: "", mostrarPag: 40,
    // 10/12/2026: filtros recolhidos; plano aberto mostra as notas logo abaixo da barra dele.
    fAberto: false, planoAberto: "", mostrarPl: 20, zipOnde: "", nPlanos: 5, mostrarPrev: {} };
  const esc = (v) => String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
  const rs = (n) => num(n).toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
  const mi = (n) => {
    const v = num(n), a = Math.abs(v);
    if (a >= 1e6) return "R$ " + (v / 1e6).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " mi";
    if (a >= 1e3) return "R$ " + Math.round(v / 1e3).toLocaleString("pt-BR") + " mil";
    return rs(v);
  };
  const pct = (v) => num(v).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + "%";
  const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
  const ym = (k) => MESES[+String(k).slice(5, 7) - 1] + "/" + String(k).slice(2, 4);

  async function carregar() {
    est.carregando = true; est.erro = "";
    if (!est.dados) pintar();
    try {
      const s = await window.DadosNucleo.lerConfig("budget_celular", "marketing");
      est.dados = s && s.exists() ? s.data() : null;
    } catch (e) {
      est.erro = (e && e.message) || String(e);
    }
    est.carregando = false;
    pintar();
    vigiar();
    // 10/12/2026: cálculo que só tem erro do Sienge (nenhum empreendimento com dados) também é refeito ao abrir, uma vez.
    if ((formatoAntigo(est.dados) || soErro(est.dados)) && !est.autoRefeito && !est.recalculando) { est.autoRefeito = true; recalcular(true); }
  }

  const soErro = (D) => !!(D && (D.empreendimentos || []).length && (D.empreendimentos || []).every((e) => e && e.erro && !Array.isArray(e.categorias)));
  // Documento gravado antes de 10/12/2026: contas só com {nome, valor}, sem a lista de pagamentos.
  function formatoAntigo(D) {
    // 10/12/2026: também sem a lista de previsões pendentes (aba Previsões).
    return !!(D && (D.empreendimentos || []).some((e) => !Array.isArray(e.pendentes) || (e.categorias || []).some((c) => !Array.isArray(c.pagamentos))));
  }

  async function recalcular(silencioso) {
    if (est.recalculando) return;
    est.recalculando = true; pintar();
    try {
      const token = window.MouraAuth ? await window.MouraAuth.getIntegraToken() : "";
      const r = await fetch("/api/marketing-budget-celular?refazer=1", { method: "POST", headers: token ? { "X-Integra-Token": token } : {} });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || j.ok === false) throw new Error(j.error || ("Servidor respondeu " + r.status));
    } catch (e) {
      if (silencioso !== true) alert("Não foi possível atualizar agora: " + ((e && e.message) || e));
    }
    est.recalculando = false;
    await carregar();
  }

  // O servidor faz os empreendimentos em partes; enquanto faltar algum, lê de novo a cada 20 s.
  function vigiar() {
    clearTimeout(est.timer);
    if (est.dados && est.dados.faltam && est.dados.faltam.length) {
      est.timer = setTimeout(() => { if (est.raiz && document.body.contains(est.raiz) && !est.zip) carregar(); else vigiar(); }, 20000);
    }
  }

  function limparGraficos() {
    est.graficos.forEach((g) => { try { g.destroy(); } catch (e) {} });
    est.graficos = [];
  }

  const CHAVE_EMP = "integra-celular-mkt-emp";
  const listaEmp = (D) => (D.empreendimentos || []).filter((e) => !e.erro || e.verba != null).slice().sort((a, b) => String(a.cc).localeCompare(String(b.cc), "pt-BR", { numeric: true }));
  const nomeCurto = (n) => String(n || "").replace(/^[^-]*-\s*/, "").trim() || String(n || "");
  const dataBr = (d) => (d && /^\d{4}-\d{2}-\d{2}/.test(d) ? d.slice(8, 10) + "/" + d.slice(5, 7) + "/" + d.slice(2, 4) : "—");
  const pctVgv = (v) => num(v).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + "%";

  // Um empreendimento por vez: caixa com o nome (abre a lista do celular) e setas para o anterior / seguinte.
  // 13/12/2026: empreendimentos em chips roláveis (bolinha = quanto da verba já foi usado); a lista completa fica no "Todos ▾".
  const usoPct = (e) => num(e.verba) > 0 ? (num(e.realizado) + num(e.comprometido)) / num(e.verba) * 100 : null;
  const corUso = (p) => p == null ? "cinza" : p > 100 ? "ruim" : p >= 85 ? "atencao" : "bom";
  function htmlSeletor(l, atual) {
    return `<div class="mk-chips" id="mk-chips">${l.map((x) => { const p = usoPct(x); return `<button type="button" class="mk-chip${x.cc === atual ? " on" : ""}" data-emp="${esc(x.cc)}"><i class="${corUso(p)}"></i><span><b>${esc(nomeCurto(x.nome) || x.cc)}</b><small>${esc(x.cc)}${p == null ? "" : " · " + Math.round(p) + "% usado"}</small></span></button>`; }).join("")}
        <label class="mk-chip mk-chip-todos">Todos ▾<select id="mk-emp" aria-label="Empreendimento">${l.map((x) => `<option value="${esc(x.cc)}"${x.cc === atual ? " selected" : ""}>${esc(x.cc)} · ${esc(nomeCurto(x.nome))}</option>`).join("")}</select></label>
      </div>`;
  }

  /* 13/12/2026: cartão verde do topo, com todos os empreendimentos: verba em gestão, disponível e custo por venda
     líquida (realizado ÷ (vendas − distratos) desde o início do marketing de cada um, conta do servidor). */
  const vendasLiq = (D, e) => { const v = D && D.vendasLiq && D.vendasLiq[e.cc]; return v ? num(v.vendas) - num(v.distratos) : null; };
  function htmlHero(l, D) {
    const UI = window.IntegraUI;
    if (!UI) return "";
    const s = (k) => l.reduce((t, e) => t + num(e[k]), 0);
    const verba = s("verba"), real = s("realizado"), comp = s("comprometido"), disp = s("saldo");
    const usado = verba > 0 ? (real + comp) / verba * 100 : 0;
    let rl = 0, liq = 0;
    l.forEach((e) => { const q = vendasLiq(D, e); if (q != null) { rl += num(e.realizado); liq += q; } });
    const cac = liq > 0 ? rs(rl / liq) : "—";
    return UI.hero({ rotulo: "Verba de marketing em gestão", valor: mi(verba), sub: `${l.length} empreendimento${l.length === 1 ? "" : "s"} · realizado ${mi(real)} · comprometido ${mi(comp)}`,
      lado: { v: mi(disp), r: "disponível", cls: disp < 0 ? "ruim" : "" },
      kpis: [{ v: pct(usado), r: "da verba usada", cls: usado > 100 ? "neg" : "" }, { v: cac, r: "por venda líquida" }, { v: liq ? liq.toLocaleString("pt-BR") : "—", r: "vendas líquidas" }],
      nota: D && D.vendasLiq ? "Custo por venda líquida = realizado ÷ (vendas − distratos) desde o início do marketing de cada empreendimento." : "O custo por venda líquida aparece na próxima atualização." });
  }

  function htmlVerba(e) {
    const verba = num(e.verba), real = num(e.realizado), comp = num(e.comprometido), disp = num(e.saldo);
    const base = Math.max(verba, real + comp, 1);
    const wR = real / base * 100, wC = comp / base * 100;
    const estourou = real + comp > verba && verba > 0;
    return `<div class="card mk-verba">
        <small>Verba de marketing</small>
        <b class="mk-verba-num">${mi(verba)}</b>
        <span class="mk-verba-sub">${pct(e.pct)} de ${mi(e.vgv)} de VGV${e.inicioMkt ? " · desde " + ym(e.inicioMkt) : ""}</span>
        <div class="mk-enche${estourou ? " estourou" : ""}"><i class="r" style="width:${wR.toFixed(2)}%"></i><i class="c" style="left:${wR.toFixed(2)}%;width:${wC.toFixed(2)}%"></i>${estourou ? `<em style="left:${(verba / base * 100).toFixed(2)}%"></em>` : ""}</div>
        <div class="mk-verba-leg">
          <span><i class="r"></i>Realizado <b>${mi(real)}</b></span>
          <span><i class="c"></i>Comprometido <b>${mi(comp)}</b></span>
          <span>Disponível <b class="${disp < 0 ? "neg" : "pos"}">${mi(disp)}</b></span>
        </div>
        ${(() => { const q = vendasLiq(est.dados, e); return q == null ? "" : `<div class="mk-cac"><span>Custo por venda líquida</span><b>${q > 0 ? rs(real / q) : "—"}</b><small>${q.toLocaleString("pt-BR")} vendas líquidas desde ${e.inicioMkt ? ym(e.inicioMkt) : "o início"}</small></div>`; })()}
      </div>`;
  }

  const CHAVE_GV = "integra-celular-mkt-gv";
  function selGv() {
    if (!est.gv) {
      est.gv = { r: true, c: true };
      try { const x = JSON.parse(localStorage.getItem(CHAVE_GV) || "null"); if (x && (x.r || x.c)) est.gv = { r: !!x.r, c: !!x.c }; } catch (z) {}
    }
    return est.gv;
  }

  // Velocímetro: o que estiver marcado (realizado e/ou comprometido) em % do VGV, de 0 até o limite de marketing.
  function htmlGauge(e) {
    const G = window.IntegraCelularGraf;
    if (!G || !(num(e.vgv) > 0) || !(num(e.pct) > 0)) return "";
    const s = selGv();
    const real = num(e.realizado), comp = num(e.comprometido);
    const valor = (s.r ? real : 0) + (s.c ? comp : 0);
    const pVgv = valor / num(e.vgv) * 100;
    const escala = (v) => v / num(e.vgv) * 100 / num(e.pct) * 100;
    const daVerba = escala(valor);
    const sobra = num(e.verba) - valor;
    const partes = [];
    if (s.r) partes.push({ v: escala(real), cor: daVerba > 100 ? "#dc2626" : "#1b8253" });
    if (s.c) partes.push({ v: escala(comp), cor: daVerba > 100 ? "#ef4444" : "#f59e0b", listra: true });
    const botao = (k, rot, v) => `<button type="button" class="${k}${s[k] ? " on" : ""}" data-gv="${k}" aria-pressed="${s[k]}"><i>${s[k] ? "✓" : ""}</i>${rot}</button>`;
    return `<div class="card mk-gv">
        <div class="mk-gv-tit"><div class="vd-tit" style="margin:0">Uso do VGV</div></div>
        <div class="mk-tg">${botao("r", "Realizado")}${botao("c", "Comprometido")}</div>
        ${G.velocimetro(daVerba, { texto: pctVgv(pVgv) + " do VGV", grande: true, partes, extremos: ["0%", pct(e.pct)] })}
        <div class="mk-gv-kpis">
          <div><span>Marcado</span><b>${mi(valor)}</b></div>
          <div><span>Verba</span><b>${mi(e.verba)}</b></div>
          <div><span>${sobra < 0 ? "Acima" : "Sobra"}</span><b class="${sobra < 0 ? "neg" : "pos"}">${mi(Math.abs(sobra))}</b></div>
        </div>
        <small class="ob-nota">Marque Realizado e/ou Comprometido para ver quanto do VGV já foi usado.</small>
      </div>`;
  }

  /* 10/12/2026: aba Gastos. Filtros: plano financeiro (vários), credor (vários), período (de/até) e ordem
     (data ou valor). As barras por plano e a lista de pagamentos seguem os filtros. */
  const filtroVazio = () => ({ planos: [], credores: [], de: "", ate: "", per: "", ordem: "data", dir: -1 });
  const filtro = () => est.f || (est.f = filtroVazio());
  const contas = (e) => (e.categorias || []).map((c) => (Array.isArray(c.pagamentos) || c.realizado != null ? c : { nome: c.nome, realizado: c.valor, comprometido: 0, antigo: true }))
    .filter((c) => num(c.realizado) > 0 || num(c.comprometido) > 0);
  // Todos os pagamentos do empreendimento: { p (formato curto), plano }.
  const todosPags = (e) => contas(e).flatMap((c) => (c.pagamentos || []).map((p) => ({ p, plano: c.nome })));
  function filtrar(e, semPlano, semCred) {
    const f = filtro();
    return todosPags(e).filter(({ p, plano }) =>
      (semPlano || !f.planos.length || f.planos.includes(plano)) &&
      (semCred || !f.credores.length || f.credores.includes(p[3] || "Sem fornecedor")) &&
      (!f.de || String(p[2]) >= f.de) && (!f.ate || String(p[2]).slice(0, 10) <= f.ate));
  }
  const temFiltro = () => { const f = filtro(); return !!(f.planos.length || f.credores.length || f.de || f.ate); };

  function htmlPainel(e) {
    const f = filtro();
    if (est.painel === "planos") {
      const cs = contas(e);
      return `<div class="mk-painel"><div class="mk-painel-top"><b>Plano financeiro</b><button type="button" data-todos="planos">${f.planos.length ? "Limpar" : "Todos"}</button></div>
        ${cs.map((c) => `<label class="mk-chk"><input type="checkbox" data-pl="${esc(c.nome)}" ${f.planos.includes(c.nome) ? "checked" : ""}><span>${esc(c.nome)}</span><small>${mi(c.realizado)}</small></label>`).join("")}
        <button type="button" class="btn mk-painel-ok" data-fechar-painel>Pronto</button></div>`;
    }
    if (est.painel === "credores") {
      return `<div class="mk-painel"><div class="mk-painel-top"><b>Credor</b><button type="button" data-todos="credores">${f.credores.length ? "Limpar" : "Todos"}</button></div>
        <input type="search" class="mk-busca" id="mk-busca-cred" placeholder="Buscar credor" value="${esc(est.buscaCred)}">
        <div id="mk-cred-lista">${htmlCredores(e)}</div>
        <button type="button" class="btn mk-painel-ok" data-fechar-painel>Pronto</button></div>`;
    }
    return "";
  }
  function htmlCredores(e) {
    const f = filtro(), por = {};
    // A lista de credores segue plano e período, mas não o próprio filtro de credor (para dar para marcar vários).
    filtrar(e, false, true).forEach(({ p }) => { const k = p[3] || "Sem fornecedor"; por[k] = (por[k] || 0) + num(p[6]); });
    f.credores.forEach((k) => { if (!(k in por)) por[k] = 0; });
    const b = dobra(est.buscaCred);
    const l = Object.keys(por).filter((k) => !b || dobra(k).includes(b) || f.credores.includes(k))
      .sort((a, c) => (f.credores.includes(c) - f.credores.includes(a)) || por[c] - por[a]);
    return l.length ? l.map((k) => `<label class="mk-chk"><input type="checkbox" data-cr="${esc(k)}" ${f.credores.includes(k) ? "checked" : ""}><span>${esc(k)}</span><small>${mi(por[k])}</small></label>`).join("")
      : `<p class="mk-pag-vazio">Nenhum credor encontrado.</p>`;
  }

  function htmlGastos(e) {
    const cs = contas(e);
    if (!cs.length) return `<div class="card"><p class="mk-pag-vazio">Nenhum gasto de marketing ainda.</p></div>`;
    if (cs.some((c) => c.antigo)) return `<div class="card"><div class="vd-tit">Gasto por plano financeiro</div>
      ${cs.map((c) => `<div class="mk-conta-top"><span>${esc(c.nome)}</span><b>${mi(c.realizado)}</b></div>`).join("")}
      <p class="mk-pag-vazio">${est.recalculando ? "Atualizando a lista de pagamentos no servidor…" : "A lista de pagamentos chega na próxima atualização. Toque em Atualizar lá em cima."}</p></div>`;
    const f = filtro();
    const lista = filtrar(e);
    const total = lista.reduce((t, x) => t + num(x.p[6]), 0);
    const ord = lista.slice().sort((a, b) => f.ordem === "valor"
      ? f.dir * (num(a.p[6]) - num(b.p[6])) || String(b.p[2]).localeCompare(String(a.p[2]))
      : f.dir * String(a.p[2]).localeCompare(String(b.p[2])) || num(b.p[6]) - num(a.p[6]));

    // Barras por plano: seguem credor e período (não o filtro de plano, para dar para marcar outros).
    const porPlano = {};
    filtrar(e, true).forEach(({ p, plano }) => { porPlano[plano] = (porPlano[plano] || 0) + num(p[6]); });
    const barras = cs.map((c) => ({ c, v: f.credores.length || f.de || f.ate ? (porPlano[c.nome] || 0) : num(c.realizado) })).filter((x) => x.v > 0 || (!f.credores.length && !f.de && !f.ate && num(x.c.comprometido) > 0))
      .sort((a, b) => b.v - a.v || num(b.c.comprometido) - num(a.c.comprometido)); // mais expressivos primeiro
    const somaB = barras.reduce((t, x) => t + x.v, 0) || 1, maior = Math.max(1, ...barras.map((x) => x.v));
    const semFiltroExtra = !f.credores.length && !f.de && !f.ate;

    const rotSel = (l, todos) => !l.length ? todos : l.length === 1 ? l[0] : l.length + " selecionados";
    const ordBtn = (k, t) => `<button type="button" class="${f.ordem === k ? "on" : ""}" data-ordem="${k}">${t}${f.ordem === k ? (f.dir < 0 ? " ↓" : " ↑") : ""}</button>`;
    const st = (t) => est.notas[t] || "";
    const ordena = (l) => l.slice().sort((a, b) => f.ordem === "valor"
      ? f.dir * (num(a.p[6]) - num(b.p[6])) || String(b.p[2]).localeCompare(String(a.p[2]))
      : f.dir * String(a.p[2]).localeCompare(String(b.p[2])) || num(b.p[6]) - num(a.p[6]));
    const htmlPag = ({ p, plano }, comPlano) => `<div class="mk-pag">
          <div class="mk-pag-top"><b>${esc(p[3] || "Sem fornecedor")}</b><b>${rs2(p[6])}</b></div>
          <div class="mk-pag-inf"><span>Pago ${dataBr(p[2])}${comPlano ? " · " + esc(plano) : ""}<br>Título ${esc(p[0])}${p[1] ? "/" + esc(p[1]) : ""} · ${esc([p[4], p[5]].filter(Boolean).join(" ") || "sem documento")}</span>
            <button type="button" class="mk-nota" data-nota="${esc(p[0])}" data-nome="${esc(nomeArquivo(p))}" ${st(p[0]) === "baixando" ? "disabled" : ""}>${st(p[0]) === "baixando" ? "…" : st(p[0]) === "sem" ? "sem nota" : st(p[0]) === "erro" ? "tentar de novo" : "Nota"}</button></div>
        </div>`;
    const zipBtn = (onde, txt) => `<button type="button" class="mk-zip" data-zip="${esc(onde)}">${est.zip && est.zipOnde === onde ? esc(est.zipTxt || "Baixando…") : txt}</button>`;
    // Pagamentos do plano aberto, logo abaixo da barra (seguem credor e período).
    const htmlDoPlano = (nome) => {
      const l = ordena(filtrar(e, true).filter((x) => x.plano === nome));
      if (!l.length) return `<div class="mk-pl-notas"><p class="mk-pag-vazio">Nenhum pagamento neste plano com esses filtros.</p></div>`;
      return `<div class="mk-pl-notas">
        <div class="mk-pl-notas-top"><span>${l.length} pagamento${l.length === 1 ? "" : "s"} · ${rs2(l.reduce((t, x) => t + num(x.p[6]), 0))}</span>${zipBtn(nome, "⬇ Notas (.zip)")}</div>
        ${l.slice(0, est.mostrarPl).map((x) => htmlPag(x, false)).join("")}
        ${l.length > est.mostrarPl ? `<button type="button" class="mk-mais" id="mk-mais-pl">Mostrar mais (${l.length - est.mostrarPl})</button>` : ""}
        <button type="button" class="mk-pl-fechar" data-pl-barra="${esc(nome)}">Fechar ▴</button>
      </div>`;
    };
    const nF = f.planos.length + f.credores.length + (f.de || f.ate ? 1 : 0);
    const resumoF = [f.planos.length ? rotSel(f.planos, "") : "", f.credores.length ? rotSel(f.credores, "") : "",
      f.de || f.ate ? (f.de ? dataBr(f.de) : "…") + " a " + (f.ate ? dataBr(f.ate) : "hoje") : ""].filter(Boolean);
    // 13/12/2026: filtros sempre à vista, em chips: plano, credor (com × para limpar), período rápido e ordem.
    const chip = (k, rot, l) => `<button type="button" class="mk-fc${l.length ? " on" : ""}${est.painel === k ? " aberto" : ""}" data-painel="${k}"><small>${rot}</small><b>${esc(rotSel(l, "Todos"))}</b>${l.length ? `<span class="mk-fc-x" data-x="${k}" role="button" aria-label="Limpar ${rot}">×</span>` : `<em>▾</em>`}</button>`;
    const PER = [["", "Tudo"], ["30", "30 dias"], ["90", "90 dias"], ["ano", "Este ano"], ["custom", "Escolher"]];
    return `<div class="card mk-fcard">
        <div class="mk-fchips">${chip("planos", "Plano financeiro", f.planos)}${chip("credores", "Credor", f.credores)}</div>
        ${htmlPainel(e)}
        <div class="mk-fper">${PER.map(([k, t]) => `<button type="button" class="${(f.per || "") === k ? "on" : ""}" data-per="${k}">${t}</button>`).join("")}</div>
        ${f.per === "custom" ? `<div class="mk-f-lin mk-f-datas">
          <label><small>De</small><input type="date" id="mk-de" value="${esc(f.de)}"></label>
          <label><small>Até</small><input type="date" id="mk-ate" value="${esc(f.ate)}"></label>
        </div>` : ""}
        <div class="mk-fpe"><span>${lista.length} pagamento${lista.length === 1 ? "" : "s"} · <b>${mi(total)}</b></span>
          <span class="mk-f-ordem">Ordem ${ordBtn("data", "Data")}${ordBtn("valor", "Valor")}</span>
          ${temFiltro() ? `<button type="button" class="mk-f-limpar" id="mk-limpar">Limpar tudo</button>` : ""}</div>
      </div>
      <div class="card"><div class="vd-tit">Gasto por plano financeiro</div>
        ${barras.slice(0, Math.max(est.nPlanos, barras.findIndex((x) => x.c.nome === est.planoAberto) + 1)).map((x) => { const ab = est.planoAberto === x.c.nome; return `<div class="mk-pl${ab ? " aberto" : ""}"><button type="button" class="mk-conta-btn mk-plano${ab ? " on" : ""}" data-pl-barra="${esc(x.c.nome)}">
          <div class="mk-conta-top"><span>${esc(x.c.nome)}</span><b>${mi(x.v)} <em class="mk-pl-seta">${ab ? "▴" : "▾"}</em></b></div>
          <div class="mk-conta-barra"><i style="width:${(x.v / maior * 100).toFixed(1)}%"></i></div>
          <small>${pct(x.v / somaB * 100)} do gasto${semFiltroExtra && num(x.c.comprometido) ? " · + " + mi(x.c.comprometido) + " comprometido" : ""}</small>
        </button>${ab ? htmlDoPlano(x.c.nome) : ""}</div>`; }).join("") || `<p class="mk-pag-vazio">Nada pago com esses filtros.</p>`}
        ${barras.length > est.nPlanos ? `<button type="button" class="mk-mais" id="mk-mais-planos">Ver mais ${Math.min(5, barras.length - est.nPlanos)} planos (${barras.length - est.nPlanos} restantes)</button>`
          : barras.length > 5 ? `<button type="button" class="mk-mais" id="mk-menos-planos">Mostrar só os 5 maiores</button>` : ""}
        <small class="ob-nota">Toque num plano financeiro para ver os pagamentos e as notas dele.</small>
      </div>`;
  }
  const dobra = (t) => String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();
  const rs2 = (n) => num(n).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  // Sem acento: o Chrome do Android perde o nome do arquivo baixado quando ele tem acento.
  const limpa = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim();
  // Mesmo padrão do zip do computador: "NFS 129 - FORNECEDOR".
  const nomeArquivo = (p) => (limpa([p[4], p[5]].filter(Boolean).join(" ")) || "Título " + p[0]) + " - " + limpa(p[3] || "sem credor");

  /* ---------- Notas: anexos do título no Sienge, pelo proxy do Integra (as credenciais ficam no servidor). ---------- */
  const espera = (ms) => new Promise((r) => setTimeout(r, ms));
  async function chamarSienge(path) {
    const token = window.MouraAuth ? await window.MouraAuth.getIntegraToken() : "";
    const esperas = [1500, 4000, 9000];
    for (let t = 0; ; t++) {
      let res = null;
      try { res = await fetch("/api/sienge-proxy" + path, { headers: token ? { "X-Integra-Token": token } : {} }); } catch (e) { res = null; }
      const st = res ? res.status : 0;
      const tipo = res ? String(res.headers.get("content-type") || "") : "";
      const htmlNoArquivo = res && res.ok && /\/attachments\/[^/]+$/.test(path) && /json|text\/html/i.test(tipo);
      if (res && res.ok && !htmlNoArquivo) return res;
      if (res && !(st === 429 || st === 408 || st >= 500) && !htmlNoArquivo) return res;
      if (t >= esperas.length) return res;
      await espera(esperas[t]);
    }
  }
  /** Arquivos da nota de um título: [{ nome, blob }]; [] = sem anexo; null = falhou. */
  async function arquivosDoTitulo(titulo, nomeBase) {
    const lr = await chamarSienge("/bills/" + encodeURIComponent(titulo) + "/attachments");
    if (lr && lr.status === 404) return [];
    if (!lr || !lr.ok) return null;
    const data = await lr.json().catch(() => null);
    if (!data) return null;
    const anexos = ((data && data.results) || []).map((a) => ({ id: a.attachmentid != null ? a.attachmentid : a.attachmentId, name: String(a.name || "anexo.pdf"), description: String(a.description || "").trim() }))
      .filter((a) => a.id != null && a.id !== "");
    const out = [];
    for (const a of anexos) {
      const res = await chamarSienge("/bills/" + encodeURIComponent(titulo) + "/attachments/" + encodeURIComponent(a.id));
      const tipo = res ? String(res.headers.get("content-type") || "") : "";
      if (!res || !res.ok || /json|text\/html/i.test(tipo)) return null;
      const ext = ((a.name.match(/\.([a-z0-9]{2,5})$/i) || [, "pdf"])[1]).toLowerCase();
      const extra = anexos.length > 1 && a.description && !/^pdf$/i.test(a.description) ? " - " + limpa(a.description) : "";
      out.push({ nome: (nomeBase + extra).slice(0, 150) + "." + ext, blob: await res.blob() });
    }
    return out;
  }
  // 10/12/2026: baixa direto (sem a janela de compartilhar do celular).
  function entregar(arquivos) {
    const files = arquivos.map((a) => new File([a.blob], a.nome, { type: a.blob.type || "application/octet-stream" }));
    files.forEach((f) => {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(f); a.download = f.name;
      document.body.appendChild(a); a.click();
      setTimeout(() => { a.remove(); URL.revokeObjectURL(a.href); }, 60000);
    });
  }
  /* 10/12/2026: a nota abre dentro do app, num visualizador por cima da tela (PDF desenhado com o pdf.js, imagem
     como imagem). Antes abria numa aba nova com o arquivo da memória do app, e no celular (app instalado) essa aba
     não enxerga o arquivo e dá erro. Botão Baixar salva o arquivo; Voltar do celular fecha. */
  const PDFJS = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/";
  function carregarPdfJs() {
    if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
    return new Promise((ok, falha) => {
      const sc = document.createElement("script");
      sc.src = PDFJS + "pdf.min.js";
      sc.onload = () => { if (!window.pdfjsLib) return falha(new Error("leitor de PDF")); window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS + "pdf.worker.min.js"; ok(window.pdfjsLib); };
      sc.onerror = () => falha(new Error("Não foi possível carregar o leitor de PDF."));
      document.head.appendChild(sc);
    });
  }
  let vis = null;
  function fecharVis(doVoltar) {
    if (!vis) return;
    const v = vis; vis = null;
    v.el.remove(); document.body.classList.remove("mk-vis-aberto");
    v.urls.forEach((u) => URL.revokeObjectURL(u));
    window.removeEventListener("popstate", v.pop);
    if (!doVoltar && history.state && history.state.mkVis) history.back();
  }
  function abrirVis(titulo) {
    fecharVis();
    const el = document.createElement("div");
    el.className = "mk-vis";
    el.innerHTML = `<div class="mk-vis-top"><button type="button" class="mk-vis-x" aria-label="Fechar">✕</button><b class="mk-vis-nome">Nota do título ${esc(titulo)}</b><button type="button" class="mk-vis-baixar" disabled>Baixar</button></div>
      <div class="mk-vis-corpo"><div class="carregando"><div class="giro"></div>Abrindo a nota…</div></div>`;
    document.body.appendChild(el); document.body.classList.add("mk-vis-aberto");
    const pop = () => fecharVis(true);
    vis = { el, urls: [], pop, titulo };
    try { history.pushState({ mkVis: 1 }, "", location.href); window.addEventListener("popstate", pop); } catch (e) {}
    el.querySelector(".mk-vis-x").onclick = () => fecharVis();
    return vis;
  }
  async function mostrarNoVis(v, arq) {
    if (vis !== v) return;
    const corpo = v.el.querySelector(".mk-vis-corpo");
    v.el.querySelector(".mk-vis-nome").textContent = arq.length > 1 ? arq[0].nome + " (+" + (arq.length - 1) + ")" : arq[0].nome;
    const bx = v.el.querySelector(".mk-vis-baixar");
    bx.disabled = false; bx.onclick = () => entregar(arq);
    corpo.innerHTML = "";
    for (const a of arq) {
      if (vis !== v) return;
      const caixa = document.createElement("div");
      caixa.className = "mk-vis-arq";
      if (arq.length > 1) caixa.innerHTML = `<div class="mk-vis-arq-n">${esc(a.nome)}</div>`;
      corpo.appendChild(caixa);
      const ehPdf = /\.pdf$/i.test(a.nome) || /pdf/i.test(a.blob.type);
      const ehImg = /\.(png|jpe?g|gif|webp|bmp)$/i.test(a.nome) || /^image\//i.test(a.blob.type);
      if (ehImg) {
        const u = URL.createObjectURL(a.blob); v.urls.push(u);
        const img = document.createElement("img"); img.src = u; img.alt = a.nome; img.className = "mk-vis-pag";
        caixa.appendChild(img);
        continue;
      }
      if (!ehPdf) { caixa.insertAdjacentHTML("beforeend", `<p class="mk-vis-aviso">Este arquivo não tem visualização no celular. Toque em Baixar.</p>`); continue; }
      try {
        const lib = await carregarPdfJs();
        const doc = await lib.getDocument({ data: new Uint8Array(await a.blob.arrayBuffer()) }).promise;
        const larg = Math.min(corpo.clientWidth || window.innerWidth, 1000) - 16;
        const dpr = Math.min(window.devicePixelRatio || 1, 3);
        for (let n = 1; n <= doc.numPages; n++) {
          if (vis !== v) return;
          const pag = await doc.getPage(n);
          const base = pag.getViewport({ scale: 1 });
          const vp = pag.getViewport({ scale: larg / base.width * dpr });
          const cv = document.createElement("canvas");
          cv.width = Math.floor(vp.width); cv.height = Math.floor(vp.height);
          cv.className = "mk-vis-pag"; cv.style.width = larg + "px";
          caixa.appendChild(cv);
          await pag.render({ canvasContext: cv.getContext("2d"), viewport: vp }).promise;
        }
      } catch (e) {
        caixa.insertAdjacentHTML("beforeend", `<p class="mk-vis-aviso">Não deu para mostrar o PDF aqui (${esc((e && e.message) || "erro")}). Toque em Baixar para abrir no celular.</p>`);
      }
    }
  }
  async function baixarNota(titulo, nome) {
    const v = abrirVis(titulo);
    est.notas[titulo] = "baixando"; pintarContas();
    const arq = await arquivosDoTitulo(titulo, nome).catch(() => null);
    est.notas[titulo] = arq == null ? "erro" : !arq.length ? "sem" : "";
    pintarContas();
    if (vis !== v) return;
    if (!arq || !arq.length) {
      v.el.querySelector(".mk-vis-corpo").innerHTML = `<p class="mk-vis-aviso">${arq ? "Este título não tem nota anexada no Sienge." : "Não foi possível buscar a nota no Sienge agora. Feche e tente de novo."}</p>`;
      return;
    }
    await mostrarNoVis(v, arq);
  }
  function carregarJsZip() {
    if (window.JSZip) return Promise.resolve();
    return new Promise((ok, falha) => {
      const s = document.createElement("script");
      s.src = "https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js";
      s.onload = ok; s.onerror = () => falha(new Error("Não foi possível carregar o compactador."));
      document.head.appendChild(s);
    });
  }
  async function baixarZip(plano) {
    if (est.zip) return;
    const e = empAtual();
    if (!e) return;
    const f = filtro();
    const cat = plano || (f.planos.length === 1 ? f.planos[0] : temFiltro() ? "filtro" : "todas");
    const porTitulo = new Map();
    est.zipOnde = plano || "";
    (plano ? filtrar(e, true).filter((x) => x.plano === plano) : filtrar(e)).forEach(({ p }) => { if (!porTitulo.has(String(p[0]))) porTitulo.set(String(p[0]), p); });
    const lista = [...porTitulo.values()];
    if (lista.length > 60 && !confirm(lista.length + " títulos: o download pode demorar alguns minutos. Continuar?")) return;
    est.zip = cat; est.zipTxt = "Preparando…"; pintarContas();
    try {
      await carregarJsZip();
      const zip = new window.JSZip();
      const usados = new Set();
      let feitos = 0, sem = 0, falhas = 0;
      for (const p of lista) {
        est.zipTxt = `Baixando… ${feitos} de ${lista.length}`; pintarContas();
        const arq = await arquivosDoTitulo(p[0], nomeArquivo(p)).catch(() => null);
        if (arq == null) falhas++; else if (!arq.length) sem++;
        (arq || []).forEach((a) => {
          let n = a.nome, i = 2;
          while (usados.has(n.toLowerCase())) n = a.nome.replace(/(\.[^.]+)$/, ` (${i++})$1`);
          usados.add(n.toLowerCase());
          zip.file(n, a.blob);
        });
        feitos++;
        await espera(400);
      }
      if (!Object.keys(zip.files).length) { alert("Nenhuma nota anexada nesses títulos."); return; }
      const blob = await zip.generateAsync({ type: "blob" });
      await entregar([{ nome: limpa("Notas " + e.cc + " - " + cat) + ".zip", blob }]);
      if (sem || falhas) alert((sem ? sem + " título(s) sem nota anexada. " : "") + (falhas ? falhas + " não baixaram (Sienge ocupado); tente de novo." : ""));
    } catch (err) {
      alert("Não foi possível baixar as notas: " + ((err && err.message) || err));
    } finally {
      est.zip = ""; est.zipTxt = ""; pintarContas();
    }
  }

  // 10/12/2026: "No tempo" foi para baixo do velocímetro, no Resumo; aba nova de previsões pendentes.
  const ABAS = [["resumo", "Resumo"], ["gastos", "Gastos"], ["previsoes", "Previsões"]];
  const ehPedido = (x) => x[4] === "PPC" || x[4] === "PCT";
  // 10/12/2026: só PPC e PCT (pedidos e contratos que ainda não viraram título de nota). Filtro por situação/tipo,
  // agrupado por mês de vencimento, com dias de atraso ou dias para vencer.
  const MESES_L = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
  /* 11/12/2026: aba Previsões para gestão: quanto está comprometido, quando sai do caixa (horizontes),
     peso na verba, e a lista por mês ou por fornecedor. */
  function htmlPrevisoes(e) {
    if (!Array.isArray(e.pendentes)) return `<div class="card"><p class="mk-pag-vazio">${est.recalculando ? "Atualizando as previsões no servidor…" : "As previsões chegam na próxima atualização. Toque em Atualizar lá em cima."}</p></div>`;
    const todos = e.pendentes.filter(ehPedido);
    if (!todos.length) return `<div class="card mk-pg-vazio"><b>Nada a pagar em pedidos e contratos</b><small>Nenhum PPC ou PCT aberto neste empreendimento.</small></div>`;
    const soma = (a) => a.reduce((t, x) => t + num(x[6]), 0);
    const hoje = new Date(); hoje.setHours(12, 0, 0, 0);
    const dias = (x) => x[2] ? Math.round((new Date(String(x[2]).slice(0, 10) + "T12:00:00") - hoje) / 864e5) : null;
    const faixa = (x) => { const d = dias(x); return x[8] || (d != null && d < 0) ? "venc" : d == null ? "depois" : d <= 30 ? "30" : d <= 90 ? "90" : "depois"; };
    const FX = [["venc", "Vencido"], ["30", "Até 30 dias"], ["90", "31 a 90 dias"], ["depois", "Depois"]];
    const porFx = {}; FX.forEach(([k]) => { porFx[k] = todos.filter((x) => faixa(x) === k); });
    const total = soma(todos);
    // 13/12/2026: calendário de pagamentos — vencidos, os próximos 6 meses e "depois". Tocar num mês filtra a lista.
    const ymHoje = hoje.toISOString().slice(0, 7);
    const proxMeses = []; for (let k = 0; k < 6; k++) { const d = new Date(hoje.getFullYear(), hoje.getMonth() + k, 15); proxMeses.push(d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0")); }
    const cal = (x) => faixa(x) === "venc" ? "venc" : !x[2] ? "depois" : proxMeses.includes(String(x[2]).slice(0, 7)) ? String(x[2]).slice(0, 7) : "depois";
    const nomeCal = (k) => k === "venc" ? "Vencido" : k === "depois" ? "Depois" : (k === ymHoje ? "Este mês" : MESES[+k.slice(5, 7) - 1] + "/" + k.slice(2, 4));
    const linhasCal = ["venc"].concat(proxMeses, ["depois"]).map((k) => { const it = todos.filter((x) => cal(x) === k); return { k, n: it.length, v: soma(it) }; }).filter((c) => c.n);
    const maiorCal = Math.max(1, ...linhasCal.map((c) => c.v));
    const verba = num(e.verba), disp = num(e.saldo);
    const venc = soma(porFx.venc), em30 = soma(porFx["30"]);
    const nPed = todos.filter((x) => x[4] === "PPC").length, nCt = todos.length - nPed;
    const qtd = [nPed ? `${nPed} ${nPed === 1 ? "pedido" : "pedidos"}` : "", nCt ? `${nCt} ${nCt === 1 ? "contrato" : "contratos"}` : ""].filter(Boolean).join(" e ");
    const f = est.prevF || "", tp = est.prevT || "";
    const l = todos.filter((x) => (!f || cal(x) === f) && (!tp || x[4] === tp));
    const nT = (t) => todos.filter((x) => x[4] === t).length;
    const tipos = nT("PPC") && nT("PCT") ? `<div class="mk-pg-seg">${[["", "Todos"], ["PPC", "Pedidos"], ["PCT", "Contratos"]].map(([k, t]) => `<button type="button" class="${tp === k ? "on" : ""}" data-prev-t="${k}">${t}</button>`).join("")}</div>` : "";
    const ver = est.prevV || "mes";
    const quando = (x) => {
      const d = dias(x);
      if (d == null) return `<span class="mk-pv-dt">sem data</span>`;
      const txt = d < 0 ? `${-d} dia${d === -1 ? "" : "s"} de atraso` : d === 0 ? "vence hoje" : `em ${d} dia${d === 1 ? "" : "s"}`;
      return `<span class="mk-pv-dt${faixa(x) === "venc" ? " venc" : d <= 7 ? " logo" : ""}"><b>${dataBr(x[2])}</b><small>${txt}</small></span>`;
    };
    const linha = (x, semForn) => `<div class="mk-pv${faixa(x) === "venc" ? " venc" : ""}">
        <div class="mk-pv-tx">${semForn ? "" : `<b>${esc(x[3] || "Sem fornecedor")}</b>`}
          <small><i class="mk-pv-doc ${x[4] === "PCT" ? "pct" : "ppc"}">${x[4] === "PCT" ? "Contrato" : "Pedido"}${x[5] ? " " + esc(x[5]) : ""}</i>${esc(x[7] || "")}</small>
          <small class="mk-pv-tit">Título ${esc(x[0])}${x[1] ? "/" + esc(x[1]) : ""}</small></div>
        <div class="mk-pv-dir"><b>${rs2(x[6])}</b>${quando(x)}</div>
      </div>`;
    const grupos = [], porChave = {};
    const ordenada = l.slice().sort((a, b) => String(a[2] || "9").localeCompare(String(b[2] || "9")) || num(b[6]) - num(a[6]));
    ordenada.forEach((x) => {
      let k, nome;
      if (ver === "forn") { k = String(x[3] || "Sem fornecedor"); nome = k; }
      else if (faixa(x) === "venc") { k = "venc"; nome = "Vencidos"; }
      else if (!x[2]) { k = "sem"; nome = "Sem data"; }
      else { k = String(x[2]).slice(0, 7); const m = MESES_L[+k.slice(5, 7) - 1]; nome = m.charAt(0).toUpperCase() + m.slice(1) + " de " + k.slice(0, 4); }
      let g = porChave[k];
      if (!g) { g = porChave[k] = { k, nome, itens: [] }; grupos.push(g); }
      g.itens.push(x);
    });
    if (ver === "forn") grupos.sort((a, b) => soma(b.itens) - soma(a.itens));
    else grupos.sort((a, b) => (a.k === "venc" ? -1 : b.k === "venc" ? 1 : a.k.localeCompare(b.k)));
    const somaL = soma(l);
    const lim = est.mostrarPrev.ped || 40;
    let usados = 0;
    const corpo = grupos.map((g) => {
      if (usados >= lim) return "";
      const itens = g.itens.slice(0, lim - usados); usados += itens.length;
      const v = soma(g.itens);
      return `<div class="mk-pv-grupo">
        <div class="mk-pv-gtop${g.k === "venc" ? " venc" : ""}"><span>${esc(g.nome)} <i>${g.itens.length}</i></span><b>${rs2(v)}<small>${somaL > 0 ? Math.round(v / somaL * 100) + "%" : ""}</small></b></div>
        <div class="mk-pv-gbar${g.k === "venc" ? " venc" : ""}"><i style="width:${(somaL > 0 ? v / somaL * 100 : 0).toFixed(1)}%"></i></div>
        ${itens.map((x) => linha(x, ver === "forn")).join("")}
      </div>`;
    }).join("");
    const filtroTxt = f ? nomeCal(f).toLowerCase() : "";
    return `<div class="card mk-pg mk-pg2">
        <small class="mk-pg-rot">Quanto ainda vai sair do caixa</small>
        <p class="mk-pg-frase">Você ainda vai pagar <b>${mi(total)}</b> em ${qtd} já fechados com fornecedores.</p>
        <ul class="mk-pg-itens">
          ${venc > 0 ? `<li class="venc"><b>${mi(venc)}</b> já venceu e ainda não foi pago.</li>` : `<li class="ok">Nada vencido.</li>`}
          <li><b>${mi(em30)}</b> vence nos próximos 30 dias.</li>
          ${verba > 0 ? `<li class="${disp < 0 ? "venc" : "ok"}">Depois de pagar tudo, ${disp < 0 ? `a verba fica <b>${mi(-disp)}</b> acima do limite` : `sobram <b>${mi(disp)}</b> da verba`} (${(total / verba * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}% da verba está nesses compromissos).</li>` : ""}
        </ul>
        <details class="mk-pg-oque"><summary>O que entra aqui?</summary>Pedidos de compra (PPC) e contratos (PCT) do Sienge que ainda não viraram nota fiscal. É dinheiro já combinado com o fornecedor que vai sair do caixa; quando a nota chega, sai daqui e passa para Gastos.</details>
      </div>
      <div class="card mk-cal">
        <div class="vd-tit">Calendário de pagamentos</div>
        ${linhasCal.map((c) => `<button type="button" class="mk-cal-l${f === c.k ? " on" : ""}${c.k === "venc" ? " venc" : ""}" data-prev-f="${c.k}">
          <span class="mk-cal-m">${esc(nomeCal(c.k))}</span>
          <span class="mk-cal-b"><i style="width:${(c.v / maiorCal * 100).toFixed(1)}%"></i></span>
          <span class="mk-cal-v"><b>${mi(c.v)}</b><small>${c.n}</small></span></button>`).join("")}
        <small class="ob-nota">Toque num mês para ver só o que vence nele.</small>
      </div>
      <div class="mk-pg-ctrl">
        <div class="mk-pg-seg"><span class="mk-pg-seg-rot">Agrupar</span>${[["mes", "Por mês"], ["forn", "Por fornecedor"]].map(([k, t]) => `<button type="button" class="${ver === k ? "on" : ""}" data-prev-v="${k}">${t}</button>`).join("")}</div>
        ${tipos}
      </div>
      <div class="card mk-pv-card">
        <div class="mk-pags-tit"><b>${l.length} a pagar${filtroTxt ? ` · ${filtroTxt}` : ""}</b><b>${rs2(somaL)}</b></div>
        ${f ? `<button type="button" class="mk-pg-limpa" data-prev-f="${f}">Limpar filtro ×</button>` : `<small class="ob-nota">Toque num mês do calendário para filtrar.</small>`}
        ${corpo || `<p class="mk-pag-vazio">Nenhum com esse filtro.</p>`}
        ${l.length > lim ? `<button type="button" class="mk-mais" data-mais-prev="ped">Mostrar mais (${l.length - lim})</button>` : ""}
      </div>`;
  }
  function htmlEmp(e, D) {
    const faltaEste = (D.faltam || []).some((x) => String(x.cc || x) === String(e.cc));
    const corpo = est.aba === "gastos" ? `<div id="mk-contas">${htmlGastos(e)}</div>`
      : est.aba === "previsoes" ? htmlPrevisoes(e)
      : htmlVerba(e) + htmlGauge(e) + `<div class="card"><div class="vd-tit">Custo ao longo do tempo</div>
          <div class="mk-graf-sub">Gasto acumulado × verba total do empreendimento</div>
          <div class="mk-graf-box grande"><canvas id="mk-tempo"></canvas></div>
          <small class="ob-nota">A linha vermelha é a verba do empreendimento inteiro (o teto do total gasto), não um limite por mês.</small>
          <div class="mk-graf-sub">Pago em cada mês</div>
          <div class="mk-graf-box"><canvas id="mk-mes"></canvas></div></div>
        <details class="rk-regra"><summary>Como a conta é feita</summary>
          Verba = VGV × % de marketing (Marketing › Configurações), contada desde a primeira despesa de marketing do empreendimento. Realizado = tudo o que foi pago desde então, com os impostos retidos. Comprometido = títulos em aberto e previsões; PPC e PCT que já viraram nota saem, porque o gasto passa a ser a nota. Disponível = verba − realizado − comprometido. Centro de custo de MARKETING entra inteiro; nos demais, só as contas do grupo 2.03.05 Marketing.
        </details>`;
    return `<div class="mk-abas" role="tablist">${ABAS.map(([k, t]) => `<button type="button" role="tab" class="${est.aba === k ? "on" : ""}" data-aba="${k}" aria-selected="${est.aba === k}">${t}</button>`).join("")}</div>
      ${faltaEste ? `<p class="mk-aviso">Ainda calculando este empreendimento. Os números se completam em instantes.</p>` : ""}
      ${e.consumoPct == null && est.aba === "resumo" ? `<p class="mk-aviso">Sem VGV ou % de marketing cadastrado: a verba fica zerada.</p>` : ""}
      ${corpo}
      <p class="ob-rodape">${e.inicioMkt ? "Desde " + ym(e.inicioMkt) + " · " : ""}calculado ${new Date(e.calculadoEm || D.calculadoEm).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</p>`;
  }

  function graficos(e) {
    if (typeof window.Chart !== "function") return;
    const hojeYm = new Date().toISOString().slice(0, 7);
    const meses = (e.meses || []).filter((m) => m.ym <= hojeYm);
    const fmt = (v) => (!v ? "0" : Math.abs(v) >= 1e6 ? (v / 1e6).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + " mi" : Math.round(v / 1e3) + " mil");
    let acc = 0;
    const acumulado = meses.map((m) => (acc += num(m.realizado)));
    const verba = num(e.verba);
    const cv1 = est.raiz.querySelector("#mk-tempo");
    // 10/12/2026: acumulado e verba num gráfico só (mesma escala), e o pago do mês em outro. Antes a linha da verba
    // ficava junto das barras do mês e parecia um teto mensal.
    const rotuloVerba = {
      id: "mkRotuloVerba",
      afterDatasetsDraw(ch) {
        if (!verba) return;
        const y = ch.scales.y.getPixelForValue(verba), a = ch.chartArea, c = ch.ctx;
        c.save(); c.font = "600 10px sans-serif"; c.fillStyle = "#b42318"; c.textAlign = "left"; c.textBaseline = "bottom";
        c.fillText("Verba total " + fmt(verba), a.left + 4, y - 3); c.restore();
      }
    };
    if (cv1) est.graficos.push(new window.Chart(cv1.getContext("2d"), {
      data: {
        labels: meses.map((m) => ym(m.ym)),
        datasets: [
          { type: "line", label: "Gasto acumulado", data: acumulado, borderColor: "#105436", backgroundColor: "rgba(16,84,54,.14)", fill: true, pointRadius: 2, pointHoverRadius: 4, borderWidth: 2.5, tension: 0.2 },
          ...(verba ? [{ type: "line", label: "Verba total (teto do empreendimento)", data: meses.map(() => verba), borderColor: "#dc2626", borderDash: [6, 4], pointRadius: 0, pointHoverRadius: 0, borderWidth: 1.5, fill: false }] : [])
        ]
      },
      plugins: [rotuloVerba],
      options: {
        responsive: true, maintainAspectRatio: false, animation: false, interaction: { mode: "index", intersect: false },
        plugins: { legend: { position: "bottom", labels: { boxWidth: 10, font: { size: 11 } } },
          tooltip: { filter: (c) => c.datasetIndex === 0, callbacks: { label: (c) => `Acumulado: ${rs(c.raw)}`, afterLabel: (c) => verba ? `${(c.raw / verba * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}% da verba total` : "" } } },
        scales: {
          x: { grid: { display: false }, ticks: { font: { size: 10 }, maxRotation: 0, autoSkip: true } },
          y: { beginAtZero: true, suggestedMax: verba ? verba * 1.08 : undefined, ticks: { font: { size: 10 }, callback: fmt } }
        }
      }
    }));
    const cv2 = est.raiz.querySelector("#mk-mes");
    if (cv2) est.graficos.push(new window.Chart(cv2.getContext("2d"), {
      type: "bar",
      data: { labels: meses.map((m) => ym(m.ym)), datasets: [{ label: "Pago no mês", data: meses.map((m) => m.realizado), backgroundColor: "#1b8253", borderRadius: 3 }] },
      options: {
        responsive: true, maintainAspectRatio: false, animation: false,
        plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c) => `Pago no mês: ${rs(c.raw)}` } } },
        scales: { x: { grid: { display: false }, ticks: { font: { size: 10 }, maxRotation: 0, autoSkip: true } }, y: { beginAtZero: true, ticks: { font: { size: 10 }, callback: fmt } } }
      }
    }));
  }

  function empAtual() {
    const D = est.dados;
    return D && listaEmp(D).find((x) => x.cc === est.emp);
  }

  // Redesenha só a aba Gastos (mantém a rolagem da tela).
  function pintarContas() {
    const box = est.raiz && est.raiz.querySelector("#mk-contas");
    const e = empAtual();
    if (!box || !e) return;
    box.innerHTML = htmlGastos(e);
    ligarContas();
  }
  function ligarContas() {
    const r = est.raiz, f = filtro(), e = empAtual();
    const muda = () => { est.mostrarPag = 40; pintarContas(); };
    const alterna = (l, v) => { const i = l.indexOf(v); if (i >= 0) l.splice(i, 1); else l.push(v); };
    r.querySelectorAll("[data-painel]").forEach((b) => { b.onclick = () => { const k = b.getAttribute("data-painel"); est.painel = est.painel === k ? "" : k; est.buscaCred = ""; pintarContas(); }; });
    r.querySelectorAll("[data-fechar-painel]").forEach((b) => { b.onclick = () => { est.painel = ""; pintarContas(); }; });
    r.querySelectorAll("[data-todos]").forEach((b) => { b.onclick = () => { f[b.getAttribute("data-todos")] = []; muda(); }; });
    r.querySelectorAll("[data-pl]").forEach((b) => { b.onchange = () => { alterna(f.planos, b.getAttribute("data-pl")); muda(); }; });
    r.querySelectorAll("[data-pl-barra]").forEach((b) => { b.onclick = () => {
      const k = b.getAttribute("data-pl-barra"), fechando = est.planoAberto === k;
      est.planoAberto = fechando ? "" : k; est.mostrarPl = 20; pintarContas();
      const alvo = r.querySelector(".mk-pl.aberto") || (fechando && [...r.querySelectorAll("[data-pl-barra]")].find((x) => x.getAttribute("data-pl-barra") === k));
      if (alvo && alvo.getBoundingClientRect().top < 60) alvo.scrollIntoView({ block: "start", behavior: "smooth" });
    }; });
    r.querySelectorAll("[data-x]").forEach((x) => { x.onclick = (ev) => { ev.stopPropagation(); f[x.getAttribute("data-x")] = []; est.painel = ""; muda(); }; });
    r.querySelectorAll("[data-per]").forEach((b) => { b.onclick = () => {
      const k = b.getAttribute("data-per"), d = new Date(); f.per = k;
      const isoD = (x) => x.toISOString().slice(0, 10);
      if (k === "30" || k === "90") { d.setDate(d.getDate() - Number(k)); f.de = isoD(d); f.ate = ""; }
      else if (k === "ano") { f.de = d.getFullYear() + "-01-01"; f.ate = ""; }
      else if (k === "") { f.de = ""; f.ate = ""; }
      muda();
    }; });
    const maisPlanos = r.querySelector("#mk-mais-planos"); if (maisPlanos) maisPlanos.onclick = () => { est.nPlanos += 5; pintarContas(); };
    const menosPlanos = r.querySelector("#mk-menos-planos"); if (menosPlanos) menosPlanos.onclick = () => { est.nPlanos = 5; pintarContas(); };
    const maisPl = r.querySelector("#mk-mais-pl"); if (maisPl) maisPl.onclick = () => { est.mostrarPl += 20; pintarContas(); };
    const ligarCred = () => r.querySelectorAll("[data-cr]").forEach((b) => { b.onchange = () => { alterna(f.credores, b.getAttribute("data-cr")); muda(); }; });
    ligarCred();
    const busca = r.querySelector("#mk-busca-cred");
    if (busca) busca.oninput = () => { est.buscaCred = busca.value; const l = r.querySelector("#mk-cred-lista"); if (l && e) { l.innerHTML = htmlCredores(e); ligarCred(); } };
    const de = r.querySelector("#mk-de"), ate = r.querySelector("#mk-ate");
    if (de) de.onchange = () => { f.de = de.value; muda(); };
    if (ate) ate.onchange = () => { f.ate = ate.value; muda(); };
    r.querySelectorAll("[data-ordem]").forEach((b) => { b.onclick = () => { const k = b.getAttribute("data-ordem"); if (f.ordem === k) f.dir = -f.dir; else { f.ordem = k; f.dir = -1; } pintarContas(); }; });
    const limpar = r.querySelector("#mk-limpar"); if (limpar) limpar.onclick = () => { est.f = filtroVazio(); est.painel = ""; muda(); };
    const mais = r.querySelector("#mk-mais-pag"); if (mais) mais.onclick = () => { est.mostrarPag += 40; pintarContas(); };
    r.querySelectorAll("[data-nota]").forEach((b) => { b.onclick = () => baixarNota(b.getAttribute("data-nota"), b.getAttribute("data-nome")); });
    r.querySelectorAll("[data-zip]").forEach((b) => { b.onclick = () => baixarZip(b.getAttribute("data-zip")); });
  }

  const htmlGirando = (txt) => `<div class="carregando"><div class="giro"></div>${esc(txt)}<small style="display:block;margin-top:6px">Pode levar cerca de 1 minuto. A tela atualiza sozinha.</small></div>`;
  function pintar() {
    const raiz = est.raiz;
    if (!raiz) return;
    limparGraficos();
    if (!est.dados) {
      raiz.innerHTML = est.carregando || est.recalculando
        ? htmlGirando(est.recalculando ? "Calculando o budget de marketing no Sienge…" : "Buscando o budget de marketing…")
        : `<div class="aviso"><b>${est.erro ? "Não foi possível carregar" : "Budget ainda não calculado"}</b>${esc(est.erro || "Ele é calculado todo dia às 7h. Toque em Atualizar para calcular agora (leva cerca de 1 minuto).")}<br><br><button type="button" class="btn" id="mk-recalc">${est.recalculando ? "Calculando…" : "Atualizar"}</button></div>`;
      const b = raiz.querySelector("#mk-recalc");
      if (b) b.onclick = recalcular;
      return;
    }
    const D = est.dados;
    const em = new Date(D.calculadoEm);
    const hojeTxt = new Date().toDateString() === em.toDateString() ? "hoje" : em.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
    const topo = `<div class="vd-barra"><span>Atualizado ${hojeTxt} às ${em.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</span><button type="button" id="mk-recalc">${est.recalculando ? "Calculando…" : "Atualizar"}</button></div>`;
    const l = listaEmp(D);
    if (!est.emp) { try { est.emp = localStorage.getItem(CHAVE_EMP) || ""; } catch (x) {} }
    const e = l.find((x) => x.cc === est.emp) || l[0];
    // 10/12/2026: enquanto o servidor calcula (Atualizar, recálculo automático ou partes que faltam), círculo girando
    // no lugar do aviso de "nenhum empreendimento".
    if (!e && (est.recalculando || est.carregando || (D.faltam && D.faltam.length))) {
      raiz.innerHTML = htmlGirando("Calculando o budget de marketing no Sienge…");
    } else if (!e) {
      const comErro = (D.empreendimentos || []).filter((x) => x && x.erro);
      raiz.innerHTML = topo + (comErro.length
        ? `<div class="aviso"><b>O Sienge não respondeu</b>No último cálculo o Sienge deu erro (${esc(comErro[0].erro)}) em ${comErro.length} empreendimento${comErro.length === 1 ? "" : "s"}, e ainda não havia um cálculo anterior para mostrar. ${est.recalculando ? "Calculando de novo…" : "Toque em Atualizar para tentar de novo (leva cerca de 1 minuto)."}</div>`
        : `<div class="aviso"><b>Nenhum empreendimento</b>Cadastre o % de marketing em Marketing › Configurações no computador.</div>`);
    } else {
      est.emp = e.cc;
      const velho = e.erro ? `<p class="cp-erro">O Sienge deu erro (${esc(e.erro)}) na última atualização. Mostrando o cálculo de ${e.calculadoEm ? new Date(e.calculadoEm).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "antes"}.</p>` : "";
      raiz.innerHTML = htmlHero(l, D) + topo + velho + htmlSeletor(l, e.cc) + htmlEmp(e, D);
      const ir = (cc) => {
        if (!cc || cc === est.emp) return;
        est.emp = cc;
        est.f = null; est.painel = ""; est.mostrarPag = 40; est.planoAberto = ""; est.fAberto = false; est.nPlanos = 5;
        try { localStorage.setItem(CHAVE_EMP, est.emp); } catch (x) {}
        pintar();
      };
      const i = l.findIndex((x) => x.cc === e.cc);
      raiz.querySelector("#mk-emp").onchange = (ev) => ir(ev.target.value);
      raiz.querySelectorAll("[data-emp]").forEach((b) => { b.onclick = () => ir(b.getAttribute("data-emp")); });
      const chOn = raiz.querySelector(".mk-chip.on"), chBox = raiz.querySelector("#mk-chips");
      if (chOn && chBox) chBox.scrollLeft = Math.max(0, chOn.offsetLeft - 12);
      void i;
      const ligarGv = () => raiz.querySelectorAll("[data-gv]").forEach((b) => {
        b.onclick = () => {
          const s = selGv(), k = b.getAttribute("data-gv");
          if (s[k] && !s[k === "r" ? "c" : "r"]) return; // sempre fica um marcado
          s[k] = !s[k];
          try { localStorage.setItem(CHAVE_GV, JSON.stringify(s)); } catch (x) {}
          const card = raiz.querySelector(".mk-gv");
          const novo = document.createElement("div");
          novo.innerHTML = htmlGauge(e);
          card.replaceWith(novo.firstElementChild);
          ligarGv();
        };
      });
      ligarGv();
      raiz.querySelectorAll("[data-aba]").forEach((b) => { b.onclick = () => { est.aba = b.getAttribute("data-aba"); est.painel = ""; pintar(); }; });
      if (est.aba === "tempo") est.aba = "resumo";
      if (est.aba === "resumo") graficos(e);
      raiz.querySelectorAll("[data-mais-prev]").forEach((b) => { b.onclick = () => { const k = b.getAttribute("data-mais-prev"); est.mostrarPrev[k] = (est.mostrarPrev[k] || 40) + 40; pintar(); }; });
      raiz.querySelectorAll("[data-prev-f]").forEach((b) => { b.onclick = () => { const v = b.getAttribute("data-prev-f"); est.prevF = est.prevF === v ? "" : v; est.mostrarPrev = {}; pintar(); }; });
      raiz.querySelectorAll("[data-prev-v]").forEach((b) => { b.onclick = () => { est.prevV = b.getAttribute("data-prev-v"); est.mostrarPrev = {}; pintar(); }; });
      raiz.querySelectorAll("[data-prev-t]").forEach((b) => { b.onclick = () => { est.prevT = b.getAttribute("data-prev-t"); est.mostrarPrev = {}; pintar(); }; });
      if (est.aba === "gastos") ligarContas();
    }
    const bRec = raiz.querySelector("#mk-recalc"); if (bRec) bRec.onclick = recalcular;
  }

  function abrir(raiz) {
    est.raiz = raiz;
    if (!window.DadosNucleo) { est.erro = "Banco do Integra não carregou. Atualize o app."; pintar(); return; }
    pintar();
    carregar();
  }

  // 10/12/2026: abre a nota de um título no visualizador (usado também pela caução da obra).
  async function verNota(titulo, nome) {
    const v = abrirVis(titulo);
    const arq = await arquivosDoTitulo(titulo, limpa(nome || "Nota " + titulo)).catch(() => null);
    if (vis !== v) return;
    if (!arq || !arq.length) {
      v.el.querySelector(".mk-vis-corpo").innerHTML = `<p class="mk-vis-aviso">${arq ? "Este título não tem nota anexada no Sienge." : "Não foi possível buscar a nota no Sienge agora. Feche e tente de novo."}</p>`;
      return;
    }
    await mostrarNoVis(v, arq);
  }
  window.IntegraCelularMkt = { abrir, verNota, _est: est };
})();
