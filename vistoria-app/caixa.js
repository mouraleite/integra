/*
 * Integra no celular › Saldo caixa (18/12/2026).
 * - Contas e disponível: a "foto" que o Fluxo de caixa diário do Integra publica por empresa (configuracoes,
 *   caixa_app_posicao/<empresa>, em caixa-diario.js publicarFoto): a lista de contas com o tipo (corrente,
 *   investimento, mútuo) e se entra no disponível (contas ligadas, parcerias fora do caixa). O saldo de cada conta é
 *   relido agora no Sienge (/accounts-balances de hoje), na mesma lista.
 * - Fluxo operacional: da mesma foto (projeção do fluxo diário): falta de caixa nos próximos 60 dias, sobra para CDB
 *   (fica acima do saldo mínimo por mais de 31 dias, IOF zero) ou compromissada (entre o prazo mínimo e 31 dias) e os
 *   resgates previstos. A data da projeção aparece na tela.
 * - Aplicações: extrato das contas de investimento nos últimos 12 meses (/bulk-data/v1/bank-movement), classificado
 *   como no Integra (js/financeiro/caixa-indicadores.js): rendimento, IR/IOF, ganho líquido e % do CDI (BCB 4391).
 * - Fluxo diário (24/12/2026): pagamentos e recebimentos dia a dia dos próximos 60 dias, com as estimativas de
 *   repasse e distribuição, da mesma foto (foto.dias, js/financeiro/caixa-diario.js caixaDiasFoto).
 * Só leitura (Sienge pelo /api/sienge-proxy).
 */
(function () {
  "use strict";

  const est = {
    raiz: null, aba: "caixa", carregando: false, erro: "", fotos: null, vivo: {}, vivoEm: "", aberta: "", diasAbertos: {},
    apl: { carregando: false, erro: "", dados: null, passo: "" }, aplAberta: ""
  };
  const CHAVE_APL = "cx2_aplicacoes_v2";

  const CI = () => window.CaixaIndicadores;
  const UI = () => window.IntegraUI;
  const esc = (v) => String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
  const brl = (n) => "R$ " + num(n).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const curto = (n) => {
    const v = num(n), a = Math.abs(v);
    if (a >= 1e6) return "R$ " + (v / 1e6).toLocaleString("pt-BR", { maximumFractionDigits: 2 }) + " mi";
    if (a >= 1e3) return "R$ " + (v / 1e3).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + " mil";
    return brl(v);
  };
  const pct = (v) => (v == null ? "—" : num(v).toLocaleString("pt-BR", { maximumFractionDigits: 0 }) + "%");
  const hojeIso = () => { const d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
  const somaDias = (iso, n) => { const d = new Date(String(iso).slice(0, 10) + "T12:00:00"); d.setDate(d.getDate() + n); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
  const dataBr = (s) => (s && String(s).length >= 10 ? String(s).slice(8, 10) + "/" + String(s).slice(5, 7) : "—");
  const dataHora = (iso) => {
    if (!iso) return "—";
    const d = new Date(iso);
    if (isNaN(d)) return "—";
    return String(d.getDate()).padStart(2, "0") + "/" + String(d.getMonth() + 1).padStart(2, "0") + " " + String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
  };
  const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
  const mesCurto = (ym) => MESES[Number(String(ym).slice(5, 7)) - 1] || ym;
  const get = (ep, t) => window.siengeFetchWithRetry(ep, t || 3);

  async function pronto() {
    if (!window.sb) await new Promise((ok) => window.addEventListener("supabase-pronto", ok, { once: true }));
  }

  /** Lista em paralelo, no máximo n de cada vez. */
  async function emLotes(lista, n, fn) {
    const out = new Array(lista.length);
    let i = 0;
    const w = async () => { while (i < lista.length) { const k = i++; out[k] = await fn(lista[k], k); } };
    await Promise.all(Array.from({ length: Math.max(1, Math.min(n, lista.length)) }, w));
    return out;
  }

  // ---------------------------------------------------------------- dados
  function saldoDe(row) {
    const l = [row.amount, row.balance, row.balanceAmount, row.currentBalance, row.lastBalance, row.lastBalanceAmount, row.availableAmount, row.availableBalance, row.value];
    for (let i = 0; i < l.length; i++) {
      if (l[i] == null || l[i] === "") continue;
      const n = Number(l[i]);
      if (Number.isFinite(n)) return n;
    }
    return null;
  }

  async function saldosVivos(companyId) {
    const ep = "/accounts-balances?balanceDate=" + hojeIso() + "&showLastBalanceIfNotExistBalance=S&companyId=" + encodeURIComponent(companyId);
    const out = {};
    for (let off = 0; off < 3000; off += 200) {
      const r = await get(ep + "&limit=200&offset=" + off);
      const lista = (r && (r.results || r.data)) || (Array.isArray(r) ? r : []);
      lista.forEach((row) => {
        const n = CI().normNum(row.accountNumber || row.number || row.accountName || row.name);
        const v = saldoDe(row);
        if (!n || v == null) return;
        const dt = String(row.balanceDate || "").slice(0, 10);
        const ja = out[n];
        if (!ja || dt >= ja.dt) out[n] = { v, dt };
      });
      if (lista.length < 200) break;
    }
    return out;
  }

  /** Empresa pronta para a tela: contas com o saldo de agora, disponível e situação do fluxo. */
  function montarEmpresa(f) {
    const vivo = est.vivo[f.companyId] || null;
    const contas = (f.contas || []).map((c) => {
      const v = vivo ? vivo[CI().normNum(c.numero)] || vivo[CI().normNum(c.nome)] : null;
      return Object.assign({}, c, { agora: v ? v.v : num(c.saldo), vivo: !!v });
    });
    const ligadas = contas.filter((c) => c.ligada && c.tipo !== "mutuo");
    const cc = ligadas.filter((c) => c.tipo !== "investimento").reduce((s, c) => s + c.agora, 0);
    const inv = ligadas.filter((c) => c.tipo === "investimento").reduce((s, c) => s + c.agora, 0);
    const hoje = hojeIso();
    const lim30 = somaDias(hoje, 29);
    const sem = f.semSaldo && f.semSaldo.date ? f.semSaldo : null;
    let sit = "ok";
    if (sem && sem.date <= lim30) sit = "risco";
    else if (sem) sit = "atencao";
    else if (num(f.cdb) > 0.5 || num(f.comp) > 0.5) sit = "aplicar";
    return { f, contas, cc, inv, total: cc + inv, sit, sem, velha: String(f.hoje || "") < hoje };
  }

  async function carregar() {
    if (est.carregando) return;
    est.carregando = true;
    est.erro = "";
    pintar();
    try {
      await pronto();
      const snap = await window.DadosNucleo.listarDocs(CI().COLECAO_FOTO);
      const fotos = [];
      (snap && snap.docs ? snap.docs : []).forEach((d) => { const x = d.data(); if (x && x.companyId) fotos.push(x); });
      est.fotos = fotos;
      pintar();
      const vivo = {};
      await emLotes(fotos, 3, async (f) => {
        try { vivo[f.companyId] = await saldosVivos(f.companyId); } catch (e) { console.warn("[Saldo caixa] saldo", f.companyId, e); }
      });
      est.vivo = vivo;
      est.vivoEm = new Date().toISOString();
    } catch (e) {
      console.error("[Saldo caixa]", e);
      est.erro = e && e.message ? e.message : "Não consegui ler o caixa.";
    } finally {
      est.carregando = false;
      pintar();
    }
  }

  // ---------------------------------------------------------------- aplicações
  async function cdiDe(meses) {
    try {
      const ini = meses[0], fim = meses[meses.length - 1];
      const ult = new Date(Number(fim.slice(0, 4)), Number(fim.slice(5, 7)), 0);
      const q = "code=4391&dataInicial=" + encodeURIComponent("01/" + ini.slice(5, 7) + "/" + ini.slice(0, 4)) +
        "&dataFinal=" + encodeURIComponent(String(ult.getDate()).padStart(2, "0") + "/" + fim.slice(5, 7) + "/" + fim.slice(0, 4));
      const r = await fetch("/api/bcb-sgs?" + q);
      if (!r.ok) return {};
      return CI().cdiPorMes(await r.json());
    } catch (e) { return {}; }
  }

  function atualizarPasso() {
    const A = est.apl, r = est.raiz;
    if (!r) return;
    const p = r.querySelector("#cx2-passo"), i = r.querySelector("#cx2-prog-i"), n = r.querySelector("#cx2-prog-n");
    if (p) p.textContent = A.passo || "";
    if (i) i.style.width = (A.pct || 0) + "%";
    if (n) n.textContent = (A.pct || 0) + "%";
  }
  async function carregarAplicacoes(forcar) {
    const A = est.apl;
    if (A.carregando || !est.fotos) return;
    if (!forcar && !A.dados) {
      try {
        const c = JSON.parse(localStorage.getItem(CHAVE_APL) || "null");
        if (c && c.dia === hojeIso() && Date.now() - new Date(c.em).getTime() < 12 * 3600e3) { A.dados = c; pintar(); return; }
      } catch (e) {}
    }
    if (!forcar && A.dados) return;
    A.carregando = true;
    A.erro = "";
    A.pct = 0;
    pintar();
    try {
      const hoje = hojeIso();
      const meses = CI().mesesAte(hoje.slice(0, 7), 12);
      const emps = est.fotos.map(montarEmpresa)
        .map((e) => ({ e, contas: e.contas.filter((c) => c.tipo === "investimento") })) // 18/12/2026: todas as contas de investimento, inclusive fora do caixa
        .filter((x) => x.contas.length);
      const pedidos = [];
      emps.forEach((x) => meses.forEach((mk) => {
        const fimMes = new Date(Number(mk.slice(0, 4)), Number(mk.slice(5, 7)), 0);
        const fim = mk === hoje.slice(0, 7) ? hoje : mk + "-" + String(fimMes.getDate()).padStart(2, "0");
        pedidos.push({ id: x.e.f.companyId, ini: mk + "-01", fim });
      }));
      let feitos = 0;
      const porEmp = {};
      // 29/12/2026: o Sienge limita pedidos por minuto (429). Menos pedidos ao mesmo tempo e, se ele pedir calma,
      // espera e tenta de novo (até 4 vezes, cada vez esperando mais) em vez de parar a tela com o erro.
      const getCalmo = async (ep) => {
        for (let t = 0; ; t++) {
          try { return await get(ep); }
          catch (e) {
            if (t >= 4 || !/429|rate limit/i.test(String(e && e.message || e))) throw e;
            A.passo = "O Sienge pediu uma pausa, continuando em instantes…";
            atualizarPasso();
            await new Promise((ok) => setTimeout(ok, 4000 * Math.pow(2, t)));
          }
        }
      };
      const [cdi] = await Promise.all([cdiDe(meses), emLotes(pedidos, 2, async (p) => {
        const r = await getCalmo("/bulk-data/v1/bank-movement?startDate=" + p.ini + "&endDate=" + p.fim + "&selectionType=M&companyId=" + encodeURIComponent(p.id));
        const lista = (r && Array.isArray(r.data)) ? r.data : (Array.isArray(r) ? r : []);
        (porEmp[p.id] = porEmp[p.id] || []).push.apply(porEmp[p.id], lista);
        feitos++;
        A.pct = Math.round(feitos / pedidos.length * 100);
        A.passo = "Lendo o extrato das aplicações…";
        atualizarPasso();
      })]);
      // % do CDI só com meses fechados: o mês em curso ainda não tem o rendimento todo.
      const cdiFechado = Object.assign({}, cdi);
      delete cdiFechado[hoje.slice(0, 7)];
      const empresas = emps.map((x) => {
        const movs = porEmp[x.e.f.companyId] || [];
        const contas = x.contas.map((c) => Object.assign({ numero: c.numero, nome: c.descricao || c.nome, banco: c.banco, saldo: c.agora, ligada: !!c.ligada },
          CI().rendimentosConta({ companyId: x.e.f.companyId, number: c.numero, saldo: c.agora }, movs, meses, cdiFechado)))
          .sort((a, b) => b.saldo - a.saldo);
        return { companyId: x.e.f.companyId, nome: x.e.f.nome, contas };
      });
      A.dados = { em: new Date().toISOString(), dia: hoje, meses, cdi, empresas };
      try { localStorage.setItem(CHAVE_APL, JSON.stringify(A.dados)); } catch (e) {}
    } catch (e) {
      console.error("[Saldo caixa] aplicações", e);
      const m = e && e.message ? e.message : "";
      A.erro = /429|rate limit/i.test(m) ? "O Sienge está recebendo muitos pedidos agora. Espere um minuto e toque em Tentar de novo." : (m || "Não consegui ler o extrato das aplicações.");
    } finally {
      A.carregando = false;
      A.passo = "";
      pintar();
    }
  }

  // ---------------------------------------------------------------- tela
  const SELO = {
    risco: (e) => `<span class="cx2-selo ruim">Falta em ${dataBr(e.sem.date)}</span>`,
    atencao: (e) => `<span class="cx2-selo atencao">Atenção ${dataBr(e.sem.date)}</span>`,
    aplicar: (e) => `<span class="cx2-selo bom">Aplicar ${curto(num(e.f.cdb) + num(e.f.comp))}</span>`,
    ok: () => `<span class="cx2-selo ok">Folga ok</span>`
  };
  const ORDEM = { risco: 0, atencao: 1, aplicar: 2, ok: 3 };

  function fluxoHtml(e) {
    const f = e.f;
    const par = CI().lerComp(f.par);
    const L = [];
    if (e.sem) {
      const pior = e.sem.menorData && e.sem.menorData !== e.sem.date ? ` O ponto mais baixo é ${dataBr(e.sem.menorData)}, com ${brl(e.sem.menor)}.` : "";
      L.push(`<p class="cx2-msg ruim"><b>Sem dinheiro em ${dataBr(e.sem.date)}</b>Conta corrente e aplicação somadas ficam em ${brl(e.sem.valor)} nesse dia.${pior}</p>`);
    }
    if (num(f.cdb) > 0.5) L.push(`<p class="cx2-msg bom"><b>Aplicar em CDB: ${brl(f.cdb)}</b>Fica acima do mínimo da conta corrente por ${f.diasCdb} dias, até ${dataBr(f.fimCdb)}, mais que os 31 dias em que o IOF zera.</p>`);
    if (num(f.comp) > 0.5) L.push(`<p class="cx2-msg comp"><b>Compromissada: ${brl(f.comp)}</b>Pode ficar aplicado por ${f.diasComp} dias, até ${dataBr(f.fimComp)} (prazo mínimo de ${par.prazo} dias).</p>`);
    (f.resgates || []).forEach((r) => {
      L.push(`<p class="cx2-msg resg"><b>Resgatar em ${dataBr(r.dia)}: ${brl(r.valor)}</b>Cobre as despesas de ${r.uteis || 7} dia(s) úteis${r.fim ? ", até " + dataBr(r.fim) : ""}.${num(r.falta) > 0.5 ? " A aplicação não alcança " + brl(r.falta) + "." : ""}</p>`);
    });
    if (!L.length) L.push(`<p class="cx2-msg ok"><b>Folga ok</b>Nos próximos 60 dias o caixa não fica negativo e não sobra valor acima do mínimo para aplicar.</p>`);
    const quando = `Projeção do fluxo diário de ${dataHora(f.em)}${f.por ? " · " + esc(f.por) : ""} · mínimo na conta corrente ${curto(par.piso)}`;
    return `<div class="cx2-fluxo"><div class="cx2-fluxo-tit">Fluxo operacional</div>${L.join("")}<small class="cx2-quando${e.velha ? " velha" : ""}">${e.velha ? "⚠ Não é de hoje. " : ""}${quando}</small></div>`;
  }

  /* 24/12/2026: fluxo diário (pagamentos e recebimentos por dia, com as estimativas de repasse e distribuição),
     da mesma projeção do Fluxo de caixa diário do Integra (foto.dias). */
  function diasHtml(e) {
    const f = e.f, dias = Array.isArray(f.dias) ? f.dias : null;
    if (!dias) return `<div class="cx2-dias"><div class="cx2-fluxo-tit">Fluxo diário</div><p class="cx2-dias-vazio">Aparece na próxima atualização do caixa (7h, 11h e 15h).</p></div>`;
    if (!dias.length) return `<div class="cx2-dias"><div class="cx2-fluxo-tit">Fluxo diário</div><p class="cx2-dias-vazio">Sem pagamentos ou recebimentos previstos nos próximos 60 dias.</p></div>`;
    const sem = dias.find((d) => num(d.saldo) < 0);
    const abertos = est.diasAbertos[f.companyId] || {};
    const sd = (d) => { const w = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"][new Date(d + "T12:00:00").getDay()]; return w + " " + dataBr(d).slice(0, 5); };
    return `<div class="cx2-dias"><div class="cx2-fluxo-tit">Fluxo diário · próximos 60 dias</div>
      ${sem ? `<p class="cx2-msg ruim"><b>Saldo negativo em ${dataBr(sem.d)}</b>O saldo do dia fica em ${brl(sem.saldo)}.</p>` : ""}
      <div class="cx2-dias-cab"><span>Dia</span><span>Entra</span><span>Sai</span><span>Saldo</span></div>
      ${dias.map((d) => {
        const ab = !!abertos[d.d];
        const temEst = (d.it || []).some((x) => x[3] === "est");
        // 29/12/2026 (pedido do Israel): como no fluxo de caixa diário do Integra: primeiro as entradas detalhadas, depois as saídas.
        const linhaIt = (x) => `<div class="cx2-it ${x[0] === "e" ? "ent" : "sai"}"><span>${esc(x[1])}${x[3] === "est" ? ` <em class="cx2-est">Estimativa</em>` : ""}</span><b>${x[0] === "e" ? "+" : "−"} ${curto(x[2])}</b></div>`;
        const grupoIt = (tp, nome) => {
          const L = (d.it || []).filter((x) => x[0] === tp);
          if (!L.length) return "";
          const outros = (x) => /^Outros \(/.test(String(x[1] || ""));
          L.sort((a, b) => (outros(a) - outros(b)) || (num(b[2]) - num(a[2])));
          const tot = L.reduce((t, x) => t + num(x[2]), 0);
          return `<div class="cx2-it-cab ${tp === "e" ? "ent" : "sai"}"><span>${nome}</span><b>${curto(tot)}</b></div>${L.map(linhaIt).join("")}`;
        };
        const itens = ab ? `<div class="cx2-dia-it">${(grupoIt("e", "Entradas") + grupoIt("s", "Saídas")) || `<p class="cx2-dias-vazio">Sem movimento.</p>`}</div>` : "";
        return `<div class="cx2-dia${ab ? " aberto" : ""}${num(d.saldo) < 0 ? " neg" : ""}"><button type="button" class="cx2-dia-b" data-cx2-dia="${esc(f.companyId)}|${esc(d.d)}">
          <span class="cx2-dia-d">${esc(sd(d.d))}${temEst ? ` <em class="cx2-est" title="Estimativa de repasse ou distribuição">E</em>` : ""}</span>
          <span class="ent">${num(d.e) ? curto(d.e) : "—"}</span><span class="sai">${num(d.s) ? curto(d.s) : "—"}</span><span class="${num(d.saldo) < 0 ? "neg" : ""}">${curto(d.saldo)}</span></button>${itens}</div>`;
      }).join("")}</div>`;
  }

  function contasHtml(lista, titulo, todas) {
    if (!lista.length) return "";
    const tot = lista.filter((c) => todas || c.ligada).reduce((s, c) => s + c.agora, 0);
    return `<div class="cx2-grupo"><div class="cx2-grupo-tit"><b>${titulo}</b><span>${brl(tot)}</span></div>${lista.map((c) => `<div class="cx2-conta${c.ligada ? "" : " fora"}">
        <span><b>${esc(c.descricao || c.nome || c.numero)}</b><small>${esc([c.banco, c.numero].filter(Boolean).join(" · "))}${c.ligada ? "" : " · fora do caixa"}</small></span>
        <b class="${c.agora < 0 ? "neg" : ""}">${brl(c.agora)}</b></div>`).join("")}</div>`;
  }

  function empresaHtml(e) {
    const aberta = est.aberta === e.f.companyId;
    const cor = { risco: "ruim", atencao: "atencao", aplicar: "ok", ok: "ok" }[e.sit];
    const corpo = aberta ? `<div class="cx2-emp-corpo">
        ${fluxoHtml(e)}
        ${diasHtml(e)}
        ${contasHtml(e.contas.filter((c) => c.tipo !== "investimento" && c.tipo !== "mutuo"), "Conta corrente")}
        ${contasHtml(e.contas.filter((c) => c.tipo === "investimento"), "Investimento")}
        ${contasHtml(e.contas.filter((c) => c.tipo === "mutuo").map((c) => Object.assign({}, c, { ligada: false })), "Mútuo (fora do caixa)", true)}
      </div>` : "";
    return `<div class="cx2-emp${aberta ? " aberta" : ""}"><button type="button" class="cx2-emp-b" data-cx2-emp="${esc(e.f.companyId)}">
        <span class="u-sinal ${cor}"></span>
        <span class="cx2-emp-tx"><b>${esc(e.f.nome || "Empresa " + e.f.companyId)}</b><small>CC ${curto(e.cc)} · Inv. ${curto(e.inv)}</small></span>
        <span class="cx2-emp-dir"><b class="${e.total < 0 ? "neg" : ""}">${curto(e.total)}</b>${SELO[e.sit](e)}</span>
      </button>${corpo}</div>`;
  }

  function caixaHtml() {
    if (!est.fotos) return `<p class="u-vazio">${est.carregando ? "Lendo o caixa…" : esc(est.erro || "")}</p>`;
    if (!est.fotos.length) return `<p class="u-vazio">Ainda não há posição publicada. No Integra, abra Financeiro › Fluxo de caixa diário (ou clique em "Publicar no app") para gerar.</p>`;
    const emps = est.fotos.map(montarEmpresa).sort((a, b) => ORDEM[a.sit] - ORDEM[b.sit] || b.total - a.total);
    const cc = emps.reduce((s, e) => s + e.cc, 0);
    const inv = emps.reduce((s, e) => s + e.inv, 0);
    const riscos = emps.filter((e) => e.sit === "risco");
    const aplicar = emps.filter((e) => e.sit === "aplicar");
    const hero = UI().hero({
      cls: riscos.length ? "ruim" : "",
      rotulo: "Disponível nas empresas",
      valor: curto(cc + inv),
      sub: est.carregando ? "Atualizando saldos no Sienge…" : (est.vivoEm ? "Saldos do Sienge às " + dataHora(est.vivoEm).slice(6) : ""),
      kpis: [{ v: curto(cc), r: "Conta corrente" }, { v: curto(inv), r: "Investimento" }, { v: String(emps.length), r: "Empresas" }]
    });
    const avisos = [];
    if (riscos.length) avisos.push(`<div class="cx2-aviso ruim"><b>Risco de falta de caixa em 30 dias</b>${riscos.map((e) => `<button type="button" data-cx2-emp="${esc(e.f.companyId)}">${esc(e.f.nome)} · ${dataBr(e.sem.date)} · ${brl(e.sem.valor)}</button>`).join("")}</div>`);
    if (aplicar.length) avisos.push(`<div class="cx2-aviso bom"><b>Sobra para aplicar</b>${aplicar.map((e) => `<button type="button" data-cx2-emp="${esc(e.f.companyId)}">${esc(e.f.nome)} · ${num(e.f.cdb) > 0.5 ? "CDB " + curto(e.f.cdb) : ""}${num(e.f.cdb) > 0.5 && num(e.f.comp) > 0.5 ? " + " : ""}${num(e.f.comp) > 0.5 ? "compromissada " + curto(e.f.comp) : ""}</button>`).join("")}</div>`);
    return hero + avisos.join("") + `<div class="cx2-emps">${emps.map(empresaHtml).join("")}</div>` +
      UI().regra("Como é calculado", `<p>As contas e o que entra no disponível seguem o Fluxo de caixa diário do Integra: contas ligadas, tipo da conta (corrente ou investimento) e contas de parceria fora do caixa. Mútuo não entra.</p>
        <p>O saldo de cada conta é lido agora no Sienge.</p>
        <p>O fluxo operacional vem da projeção do fluxo diário (recebimentos, contas a pagar e estimativas): falta de caixa quando conta corrente e aplicação somadas ficam negativas nos próximos 60 dias; CDB quando a sobra acima do saldo mínimo da conta corrente fica parada por mais de 31 dias (IOF zero); compromissada entre o prazo mínimo e 31 dias.</p>`);
  }

  function barrasMes(meses, valores) {
    const max = Math.max(1, ...valores.map((v) => Math.abs(v)));
    // 19/12/2026: valor do mês em R$ mil em cima de cada barra (o title não abre no celular).
    const mil = (v) => { const m = num(v) / 1e3; return m.toLocaleString("pt-BR", { maximumFractionDigits: Math.abs(m) < 1 && m !== 0 ? 1 : 0 }); };
    return `<div class="cx2-barras">${meses.map((mk, i) => `<div class="cx2-bar" title="${esc(mesCurto(mk) + ": " + brl(valores[i]))}"><em${valores[i] < 0 ? ' class="neg"' : ""}>${mil(valores[i])}</em><i style="height:${Math.max(2, Math.abs(valores[i]) / max * 72).toFixed(0)}%"${valores[i] < 0 ? ' class="neg"' : ""}></i><small>${mesCurto(mk)}</small></div>`).join("")}</div>`;
  }

  function aplicacoesHtml() {
    const A = est.apl;
    if (!A.dados) {
      // 29/12/2026 (pedido do Israel): barrinha verde mostrando o progresso.
      if (A.carregando) return `<div class="cx2-prog"><p id="cx2-passo">${esc(A.passo || "Lendo o extrato das aplicações…")}</p>
        <div class="cx2-prog-bar"><i id="cx2-prog-i" style="width:${A.pct || 0}%"></i></div><small id="cx2-prog-n">${A.pct || 0}%</small></div>`;
      if (A.erro) return `<div class="u-vazio">${esc(A.erro)}<br><br><button type="button" class="btn" id="cx2-apl-tentar">Tentar de novo</button></div>`;
      return `<p class="u-vazio">${esc(est.fotos ? "" : "Lendo o caixa…")}</p>`;
    }
    const D = A.dados;
    // 18/12/2026: o fundo Terracotta fica à parte, no topo, e não soma nos totais das aplicações convencionais.
    const ehTerracotta = (c) => /TERRACOTTA/i.test(String(c.nome || "") + " " + String(c.banco || ""));
    const terra = [];
    D.empresas.forEach((e) => e.contas.forEach((c) => { if (ehTerracotta(c)) terra.push(Object.assign({ empresa: e.nome }, c)); }));
    const empresasConv = D.empresas.map((e) => Object.assign({}, e, { contas: e.contas.filter((c) => !ehTerracotta(c)) })).filter((e) => e.contas.length);
    const todas = [];
    empresasConv.forEach((e) => e.contas.forEach((c) => todas.push(c)));
    const mesAtual0 = mesCurto(D.meses[D.meses.length - 1]);
    const terraHtml = terra.length ? UI().secao("Terracotta", terra.map((c) => `<div class="cx2-apl">
          <div class="cx2-apl-top"><span><b>${esc(c.nome || c.numero)}</b><small>${esc([c.empresa, c.banco, c.numero].filter(Boolean).join(" · "))}</small></span><b>${brl(c.saldo)}</b></div>
          ${UI().grade([["Rendimento " + mesAtual0, brl(c.rendimentoMes)], ["Rendimento 12m", brl(c.rendimento)], ["IR/IOF 12m", brl(Math.abs(c.tarifas))], ["Líquido 12m", brl(c.liquido)], ["% do CDI 12m", pct(c.pctCdi)], ["Aportes − resgates", brl(c.aportes + c.resgates)]])}
        </div>`).join(""), { dir: esc(brl(terra.reduce((s, c) => s + num(c.saldo), 0))) + " · não soma no total" }) : "";
    if (!todas.length) return terraHtml + `<p class="u-vazio">Nenhuma aplicação convencional.</p>`;
    const soma = (campo) => todas.reduce((s, c) => s + num(c[campo]), 0);
    const porMes = D.meses.map((mk, i) => todas.reduce((s, c) => s + num(c.meses[i] && c.meses[i].rendimento) + num(c.meses[i] && c.meses[i].tarifas), 0));
    // % do CDI do grupo: média dos % das contas, pesada pelo saldo.
    let pesoT = 0, pctT = 0;
    todas.forEach((c) => { if (c.pctCdi != null && c.saldo > 0) { pesoT += c.saldo; pctT += c.pctCdi * c.saldo; } });
    const pctGrupo = pesoT > 0 ? pctT / pesoT : null;
    const mesAtual = mesCurto(D.meses[D.meses.length - 1]);
    const hero = UI().hero({
      rotulo: "Aplicado hoje",
      valor: curto(soma("saldo")),
      sub: "Ganho líquido em 12 meses: " + brl(soma("liquido")),
      lado: { v: pct(pctGrupo), r: "do CDI" },
      kpis: [
        { v: curto(soma("rendimentoMes") + soma("tarifasMes")), r: "Líquido em " + mesAtual },
        { v: curto(soma("rendimento")), r: "Rendimento 12m" },
        { v: curto(Math.abs(soma("tarifas"))), r: "IR/IOF 12m" }
      ]
    });
    const graf = UI().secao("Ganho líquido por mês", barrasMes(D.meses, porMes), { dir: "em R$ mil" });
    const emps = empresasConv.map((e) => {
      const ab = est.aplAberta === e.companyId;
      const sal = e.contas.reduce((s, c) => s + c.saldo, 0);
      const liq = e.contas.reduce((s, c) => s + c.liquido, 0);
      const linhas = ab ? `<div class="cx2-emp-corpo">${e.contas.map((c) => `<div class="cx2-apl">
          <div class="cx2-apl-top"><span><b>${esc(c.nome || c.numero)}</b><small>${esc([c.banco, c.numero].filter(Boolean).join(" · "))}${c.ligada === false ? " · fora do caixa" : ""}</small></span><b>${brl(c.saldo)}</b></div>
          ${UI().grade([["Rendimento " + mesAtual, brl(c.rendimentoMes)], ["Rendimento 12m", brl(c.rendimento)], ["IR/IOF 12m", brl(Math.abs(c.tarifas))], ["Líquido 12m", brl(c.liquido)], ["% do CDI 12m", pct(c.pctCdi)], ["Aportes − resgates", brl(c.aportes + c.resgates)]])}
        </div>`).join("")}</div>` : "";
      return `<div class="cx2-emp${ab ? " aberta" : ""}"><button type="button" class="cx2-emp-b" data-cx2-apl="${esc(e.companyId)}">
          <span class="u-sinal ok"></span>
          <span class="cx2-emp-tx"><b>${esc(e.nome)}</b><small>${e.contas.length} conta(s) · líquido 12m ${curto(liq)}</small></span>
          <span class="cx2-emp-dir"><b>${curto(sal)}</b></span></button>${linhas}</div>`;
    }).join("");
    return terraHtml + hero + graf + `<div class="cx2-emps">${emps}</div>
      <p class="cx2-rodape">Extrato lido em ${dataHora(D.em)} · <button type="button" id="cx2-apl-atualizar">Atualizar</button></p>` +
      UI().regra("Como é calculado", `<p>Todas as contas de investimento das empresas, inclusive as que ficam fora do disponível do Fluxo de caixa diário (marcadas "fora do caixa"). Os movimentos do extrato do Sienge (12 meses) são classificados como na tela Aplicações do Integra: aporte, resgate, rendimento e IR/IOF/tarifa.</p>
        <p>Ganho líquido = rendimento − IR/IOF. % do CDI: rendimento de cada mês fechado sobre o saldo do início do mês, comparado ao CDI do mesmo mês (Banco Central, série 4391). O mês em curso fica fora do %.</p>
        <p>O fundo Terracotta aparece à parte, no topo, e não entra nos totais.</p>`);
  }

  function pintar() {
    const raiz = est.raiz;
    if (!raiz || !document.body.contains(raiz)) return;
    const corpo = est.aba === "aplicacoes" ? aplicacoesHtml() : caixaHtml();
    raiz.innerHTML = `<div class="ca-abas cx2-abas"><button type="button" class="${est.aba === "caixa" ? "on" : ""}" data-cx2-aba="caixa">Saldo e disponível</button><button type="button" class="${est.aba === "aplicacoes" ? "on" : ""}" data-cx2-aba="aplicacoes">Aplicações</button></div>
      ${est.erro && est.fotos ? `<p class="cx2-erro">${esc(est.erro)}</p>` : ""}${corpo}`;
    raiz.querySelectorAll("[data-cx2-aba]").forEach((b) => { b.onclick = () => { est.aba = b.getAttribute("data-cx2-aba"); pintar(); if (est.aba === "aplicacoes") carregarAplicacoes(false); }; });
    raiz.querySelectorAll("[data-cx2-emp]").forEach((b) => { b.onclick = () => {
      const k = b.getAttribute("data-cx2-emp");
      const doAviso = !b.classList.contains("cx2-emp-b");
      est.aberta = doAviso ? k : (est.aberta === k ? "" : k);
      pintar();
      const alvo = raiz.querySelector(`.cx2-emp-b[data-cx2-emp="${CSS.escape(k)}"]`);
      if (alvo && doAviso) alvo.scrollIntoView({ block: "start", behavior: "smooth" });
    }; });
    raiz.querySelectorAll("[data-cx2-dia]").forEach((b) => { b.onclick = () => {
      const [emp, dia] = b.getAttribute("data-cx2-dia").split("|");
      const m = est.diasAbertos[emp] = est.diasAbertos[emp] || {};
      m[dia] = !m[dia];
      pintar();
    }; });
    raiz.querySelectorAll("[data-cx2-apl]").forEach((b) => { b.onclick = () => { const k = b.getAttribute("data-cx2-apl"); est.aplAberta = est.aplAberta === k ? "" : k; pintar(); }; });
    const at = raiz.querySelector("#cx2-apl-atualizar");
    if (at) at.onclick = () => carregarAplicacoes(true);
    const tn = raiz.querySelector("#cx2-apl-tentar"); if (tn) tn.onclick = () => carregarAplicacoes(true);
  }

  async function abrir(raiz) {
    est.raiz = raiz;
    pintar();
    if (!est.fotos || !est.vivoEm || Date.now() - new Date(est.vivoEm).getTime() > 5 * 60000) await carregar();
    if (est.aba === "aplicacoes") carregarAplicacoes(false);
  }

  window.IntegraCelularCaixa = { abrir, _est: est, _montarEmpresa: montarEmpresa };
})();
