/*
 * Integra no celular › Jurídico (10/12/2026). Principais números do jurídico, só leitura:
 *   - Cobrança judicial (sub judice): valor, títulos e clientes do último retrato do Sienge
 *     (inadimplencia_snapshots.subjudice_*), por empreendimento;
 *   - Fase judicial de cada cliente sub judice: última nota "Judicial" (jud_notes), com prazo vencido ou não,
 *     mesma regra de getClientJudicialPhaseInfo no computador (prazo da nota ou entrada + dias da fase);
 *   - Processos contra / movidos pela empresa (processos_contra): em andamento, etapas vencidas, valor da causa;
 */
(function () {
  "use strict";

  const ACORDO = "Acordo Realizado";
  const est = { raiz: null, carregando: false, erro: "", dados: null, fase: "", aberto: "", mostrar: 30, topico: "", busca: "", verEmp: false, fin: {} };

  const esc = (v) => String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
  const curto = (n) => {
    const v = num(n), a = Math.abs(v);
    if (a >= 1e6) return "R$ " + (v / 1e6).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " mi";
    if (a >= 1e3) return "R$ " + Math.round(v / 1e3).toLocaleString("pt-BR") + " mil";
    return "R$ " + v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  };
  const dataBr = (s) => (s && String(s).length >= 10 ? String(s).slice(8, 10) + "/" + String(s).slice(5, 7) + "/" + String(s).slice(2, 4) : "—");
  const hojeIso = () => { const d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
  const somaDias = (iso, n) => { const d = new Date(String(iso).slice(0, 10) + "T12:00:00"); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
  const entre = (a, b) => Math.round((new Date(String(b).slice(0, 10) + "T12:00:00") - new Date(String(a).slice(0, 10) + "T12:00:00")) / 864e5);
  const json = (v) => { if (typeof v === "string") { try { return JSON.parse(v); } catch (e) { return null; } } return v; };
  const sem = (t) => String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().trim();

  async function supa() {
    if (!window.sb) await new Promise((ok) => window.addEventListener("supabase-pronto", ok, { once: true }));
    return window.sb;
  }

  // Fases judiciais (configuracoes crm_moura_judiciais): folhas da árvore, com o nome do pai na frente quando houver.
  function catalogo(lista) {
    const l = (Array.isArray(lista) ? lista : []).filter((x) => x && x.id);
    const por = {}, filhos = {};
    l.forEach((x) => { por[x.id] = x; const k = x.parentId || ""; (filhos[k] = filhos[k] || []).push(x); });
    Object.keys(filhos).forEach((k) => filhos[k].sort((a, b) => num(a.order) - num(b.order)));
    const out = [];
    const anda = (pai, ordem) => (filhos[pai] || []).forEach((x) => {
      if (filhos[x.id] && filhos[x.id].length) anda(x.id, ordem);
      else out.push({ id: String(x.id), nome: String(x.nome || ""), pai: x.parentId && por[x.parentId] ? String(por[x.parentId].nome || "") : "", dias: parseInt(x.dias, 10) || 0, ordem: out.length });
    });
    anda("");
    return out;
  }
  function faseDe(cat, nota) {
    if (nota.fase_id) { const f = cat.find((s) => s.id === String(nota.fase_id)); if (f) return f; }
    const n = sem(nota.fase);
    if (!n) return null;
    return cat.find((s) => sem(s.nome) === n) || cat.find((s) => n.endsWith(" - " + sem(s.nome))) || null;
  }

  async function carregar() {
    est.carregando = true; est.erro = "";
    pintar();
    try {
      const sb = await supa();
      const hoje = hojeIso(), ano = hoje.slice(0, 4);
      const [snapR, cfgR, pcR, flR] = await Promise.all([
        sb.from("inadimplencia_snapshots").select("date, subjudice_value, subjudice_count, subjudice_customers, subjudice_detail, total_value").order("date", { ascending: false }).limit(1),
        sb.from("configuracoes").select("chave, valor").in("chave", ["crm_moura_judiciais"]),
        sb.from("processos_contra").select("id, polo_empresa, autor_nome, reu_nome, valor_causa, motivo, motivo_id, processo, created_at, extra"),
        sb.from("fluxos_processo").select("id, nome, etapas")
      ]);
      [snapR, cfgR, pcR, flR].forEach((r) => { if (r.error) throw new Error(r.error.message); });

      // Sub judice
      const snap = (snapR.data || [])[0] || {};
      const det = json(snap.subjudice_detail) || {};
      const clientes = (det.clients || []).map((c) => ({ id: String(c.id), nome: c.name || "Cliente " + c.id, cc: String(c.cc || ""), valor: num(c.value), titulos: num(c.titles) }));
      const ccs = (det.cost_centers || []).map((c) => ({ id: String(c.id), valor: num(c.value), titulos: num(c.titles), clientes: num(c.clients) })).sort((a, b) => b.valor - a.valor);

      // Fase judicial atual de cada cliente sub judice
      const cfg = (cfgR.data || []).find((x) => x.chave === "crm_moura_judiciais");
      const cat = catalogo(json(cfg && cfg.valor));
      const ids = clientes.map((c) => c.id);
      const notas = {};
      for (let i = 0; i < ids.length; i += 150) {
        const r = await sb.from("jud_notes").select("customer_id, date, fase, fase_id, prazo, sem_alteracao, etapa_inicio, extra").eq("type", "Judicial").in("customer_id", ids.slice(i, i + 150));
        if (r.error) throw new Error(r.error.message);
        (r.data || []).forEach((n) => {
          if (!n.fase || n.fase === "Nota Interna" || n.fase === ACORDO || (n.extra && n.extra.status === "Cancelada")) return;
          const k = String(n.customer_id), a = notas[k];
          if (!a || String(n.date) > String(a.date)) notas[k] = n;
        });
      }
      clientes.forEach((c) => {
        const n = notas[c.id];
        if (!n) { c.fase = "Sem fase"; c.status = "SEM"; return; }
        const f = faseDe(cat, n);
        c.fase = f ? f.nome : String(n.fase);
        c.faseOrdem = f ? f.ordem : 999;
        const entrada = String((n.sem_alteracao && n.etapa_inicio) || n.date || "").slice(0, 10);
        let prazo = n.prazo ? String(n.prazo).slice(0, 10) : "";
        if (!prazo && entrada && f && f.dias > 0) prazo = somaDias(entrada, f.dias);
        c.entrada = entrada; c.prazo = prazo;
        c.restam = prazo ? entre(hoje, prazo) : null;
        c.status = c.restam == null ? "SEM" : c.restam < 0 ? "VENCIDO" : "NO_PRAZO";
      });

      // Nome dos empreendimentos (centro de custo = empreendimento do Sienge).
      const nomes = {};
      const ccIds = [...new Set(clientes.map((c) => c.cc).concat(ccs.map((c) => c.id)).filter(Boolean))];
      if (ccIds.length) {
        const r = await sb.from("estoque_comercial").select("enterprise_id, enterprise_name").in("enterprise_id", ccIds).eq("rel_fin", "inadimplente").limit(2000);
        (r.data || []).forEach((x) => { if (x.enterprise_name) nomes[String(x.enterprise_id)] = x.enterprise_name; });
      }

      // Processos contra / movidos pela empresa
      const fluxos = {};
      (flR.data || []).forEach((f) => { fluxos[String(f.id)] = catalogo(json(f.etapas)); });
      const processos = (pcR.data || []).map((p) => {
        const x = json(p.extra) || {};
        const encerrado = x.status === "encerrado" || !!x.encerradoEm;
        const etapas = fluxos[String(p.motivo_id || "")] || [];
        const et = etapas.find((e) => e.id === String(x.etapaAtualId || "")) || null;
        const ini = String(x.etapaInicioEm || p.created_at || "").slice(0, 10);
        const limite = et && et.dias > 0 && ini ? somaDias(ini, et.dias) : "";
        return { id: p.id, polo: p.polo_empresa === "autor" ? "autor" : "reu", autor: p.autor_nome || "", reu: p.reu_nome || "", valor: num(p.valor_causa), motivo: p.motivo || "", numero: p.processo || "",
          encerrado, etapa: et ? et.nome : "", limite, vencida: !!limite && limite < hoje };
      });

      est.dados = { em: new Date().toISOString(), snapData: snap.date || "", sj: { valor: num(snap.subjudice_value), titulos: num(snap.subjudice_count), clientes: num(snap.subjudice_customers), atrasoTotal: num(snap.total_value) },
        clientes, ccs, processos, ano, nomes };
    } catch (e) {
      est.erro = (e && e.message) || String(e);
    }
    est.carregando = false;
    pintar();
  }

  const prazoTxt = (c) => c.restam == null ? "sem prazo" : c.restam < 0 ? `vencido há ${-c.restam} dia${c.restam === -1 ? "" : "s"}` : c.restam === 0 ? "vence hoje" : `vence em ${c.restam} dia${c.restam === 1 ? "" : "s"}`;
  const UI = () => window.IntegraUI;
  const plural = (n, um, v) => n + " " + (n === 1 ? um : v);
  const sinalC = (c) => (c.status === "VENCIDO" ? "ruim" : c.status === "NO_PRAZO" && c.restam <= 5 ? "atencao" : c.status === "SEM" ? "" : "ok");

  /* 12/12/2026: tela no padrão do app: destaque (sub judice), tópicos e consultas curtas (uma linha por cliente;
     tocar mostra fase, prazo e empreendimento). */
  function contas(D) {
    const venc = D.clientes.filter((c) => c.status === "VENCIDO");
    const fases = {};
    D.clientes.forEach((c) => { const o = fases[c.fase] || (fases[c.fase] = { nome: c.fase, ordem: c.faseOrdem == null ? 999 : c.faseOrdem, n: 0, v: 0, venc: 0 }); o.n++; o.v += c.valor; if (c.status === "VENCIDO") o.venc++; });
    const lf = Object.keys(fases).map((k) => fases[k]).sort((a, b) => a.ordem - b.ordem || b.n - a.n);
    const ab = D.processos.filter((p) => !p.encerrado);
    return { venc, lf, ab, pVenc: ab.filter((p) => p.vencida), reu: ab.filter((p) => p.polo === "reu"), autor: ab.filter((p) => p.polo === "autor") };
  }
  const soma = (l) => l.reduce((t, p) => t + p.valor, 0);
  const nomeEmp = (D, id) => D.nomes[id] || (id ? "Empreendimento " + id : "—");

  function linhaCli(c, D) {
    const ab = est.aberto === "c" + c.id;
    return UI().linha({ sinal: sinalC(c), tit: c.nome, sub: esc(c.fase) + " · " + esc(prazoTxt(c)), dir: curto(c.valor), dirCls: c.status === "VENCIDO" ? "ruim" : "",
      attr: `data-cli="${esc(c.id)}"`, aberto: ab,
      det: ab ? UI().grade([["Fase judicial", esc(c.fase), "lg"], ["Prazo da fase", c.prazo ? dataBr(c.prazo) : "—", c.status === "VENCIDO" ? "ruim" : ""], ["Na fase desde", dataBr(c.entrada)],
        ["Valor sub judice", curto(c.valor)], ["Títulos", String(c.titulos)], ["Empreendimento", esc(nomeEmp(D, c.cc)), "lg"]]) + htmlFin(c) : "" });
  }
  /* 12/12/2026: números para avaliar propostas do advogado: por título, valor do contrato, já pago, vencido original
     × com juros e multa, a vencer (valor futuro), quitação hoje (VP do Sienge) e o extrato em PDF. */
  const brl = (v) => num(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  function vencidoComJuros(inst, hoje) {
    const cb = num(inst && inst.currentBalance);
    if (!(cb > 0.009)) return 0;
    for (const k of ["correctedValueWithAdditions", "currentBalanceWithAddition", "updatedValue"]) { const n = Number(inst[k]); if (Number.isFinite(n) && n > cb + 0.009) return n; }
    const partes = num(inst.additionalValue || inst.additionsValue) + num(inst.fine || inst.fineAmount) + num(inst.interest || inst.interestAmount) + num(inst.monetaryCorrection || inst.correctionAmount);
    if (partes > 0.009) return cb + partes;
    const due = String(inst.dueDate || "").slice(0, 10);
    const dias = /^\d{4}-\d{2}-\d{2}$/.test(due) && due < hoje ? entre(due, hoje) : 0;
    return dias >= 1 ? cb * 1.02 + cb * 0.01 * (dias / 30) : cb;
  }
  async function carregarFin(c) {
    if (est.fin[c.id] && !est.fin[c.id].erro) return;
    est.fin[c.id] = { lendo: true };
    try {
      if (typeof window.siengeFetchWithRetry !== "function") throw new Error("Sienge indisponível no app.");
      const sb = await supa(), hoje = hojeIso();
      const [cliR, estR] = await Promise.all([
        sb.from("sienge_customers").select("cpf, cnpj").eq("id", c.id).maybeSingle(),
        sb.from("estoque_comercial").select("name, enterprise_name, receivable_bill_id, contract_number, rel_fin, contract_value, received_amount, outstanding_balance, kpi_vencidas, kpi_a_vencer").eq("customer_id", c.id).limit(20)
      ]);
      const doc = String((cliR.data && (cliR.data.cpf || cliR.data.cnpj)) || "").replace(/\D/g, "");
      const par = doc.length === 14 ? "cnpj=" + doc : doc.length === 11 ? "cpf=" + doc : "";
      const tits = {};
      (estR.data || []).forEach((r) => { if (r.rel_fin === "distratado" || r.rel_fin === "quitado") return; const t = String(r.receivable_bill_id || ""); if (t) tits[t] = { t, unid: r.name || "", emp: r.enterprise_name || "", contrato: num(r.contract_value), pago: num(r.received_amount), nContrato: r.contract_number || "", vencOrig: 0, vencJur: 0, aVencer: 0, nVenc: 0, nAVencer: 0, vp: null, kVenc: num(r.kpi_vencidas), kAVencer: num(r.kpi_a_vencer) }; });
      if (par) {
        const r = await window.siengeFetchWithRetry(`/current-debit-balance?${par}&dueDateStart=1996-01-01&dueDateEnd=2050-01-01`, 3);
        const L = (r && (r.results || r)) || [];
        (Array.isArray(L) ? L : []).forEach((b) => {
          const t = String(b.billReceivableId || b.receivableBillId || "");
          if (!t) return;
          const x = tits[t] || (tits[t] = { t, unid: "", emp: "", contrato: 0, pago: 0, nContrato: "", vencOrig: 0, vencJur: 0, aVencer: 0, nVenc: 0, nAVencer: 0, vp: null });
          x.sienge = true;
          (b.installments || []).forEach((i) => {
            const cb = num(i.currentBalance);
            if (!(cb > 0.009)) return;
            if (String(i.dueDate || "").slice(0, 10) < hoje) { x.vencOrig += cb; x.vencJur += vencidoComJuros(i, hoje); x.nVenc++; }
            else { x.aVencer += cb; x.nAVencer++; }
          });
        });
        await Promise.all(Object.keys(tits).map(async (t) => {
          try {
            const v = await window.siengeFetchWithRetry(`/total-current-debit-balance?${par}&receivableBillsIds=${encodeURIComponent(t)}`, 2);
            const n = v && Array.isArray(v.results) && v.results.length ? v.results[0].totalCurrentDebitBalanceValue : v && v.totalCurrentDebitBalanceValue;
            if (n != null && Number.isFinite(Number(n))) tits[t].vp = Number(n);
          } catch (e) {}
        }));
      }
      // Sem leitura do Sienge para o título: usa o batimento diário (valores nominais, sem juros).
      Object.values(tits).forEach((x) => { if (!x.sienge) { x.vencOrig = x.kVenc || 0; x.vencJur = x.vencOrig; x.aVencer = x.kAVencer || 0; x.semJuros = true; } });
      const lista = Object.values(tits).filter((x) => x.sienge || x.contrato > 0).sort((a, b) => (b.vencJur + b.aVencer) - (a.vencJur + a.aVencer));
      est.fin[c.id] = { lista, semDoc: !par };
    } catch (e) {
      est.fin[c.id] = { erro: (e && e.message) || String(e) };
    }
    if (est.aberto === "c" + c.id) pintar();
  }
  function htmlFin(c) {
    const F = est.fin[c.id];
    if (!F || F.lendo) return `<div class="jr-fin"><p class="jr-fin-lendo">Buscando quitação e saldos no Sienge…</p></div>`;
    if (F.erro) return `<div class="jr-fin"><p class="cp-erro">Sienge: ${esc(F.erro)}</p><button type="button" class="c3-bt" data-fin-de-novo="${esc(c.id)}">Tentar de novo</button></div>`;
    const blocos = F.lista.map((x) => {
      const futuro = x.vencJur + x.aVencer, desc = x.vp != null && futuro > 0 ? futuro - x.vp : null;
      return `<div class="jr-fin-tit"><div class="jr-fin-cab"><b>Título ${esc(x.t)}</b><span>${esc([x.unid, x.emp].filter(Boolean).join(" · "))}</span></div>`
        + UI().grade([
          ["Valor total do contrato", x.contrato ? brl(x.contrato) : "—"],
          ["Já pago", brl(x.pago), "ok"],
          ["Vencido · valor original", `${brl(x.vencOrig)}${x.nVenc ? `<small> ${x.nVenc} parc.</small>` : ""}`],
          ["Vencido · com juros e multa", x.semJuros ? "sem leitura do Sienge" : brl(x.vencJur), x.vencJur > 0 && !x.semJuros ? "ruim" : ""],
          ["A vencer · valor futuro", `${brl(x.aVencer)}${x.nAVencer ? `<small> ${x.nAVencer} parc.</small>` : ""}`],
          ["Total futuro (vencido c/ juros + a vencer)", brl(futuro), "lg"],
          ["Quitação hoje (valor presente)", x.vp != null ? brl(x.vp) : F.semDoc ? "sem CPF/CNPJ" : "—", "lg ok"],
          desc != null && desc > 0.5 ? ["Desconto da quitação sobre o total futuro", `${brl(desc)} (${(desc / futuro * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%)`, "lg"] : null
        ].filter(Boolean))
        + `<button type="button" class="c3-bt" data-jr-extrato="${esc(c.id)}|${esc(x.t)}">📄 Baixar extrato do título ${esc(x.t)}</button></div>`;
    }).join("");
    return `<div class="jr-fin"><div class="jr-fin-h">Valores para avaliar propostas</div>${blocos || `<p class="jr-fin-lendo">Nenhum título em aberto no Sienge.</p>`}</div>`;
  }
  /* 22/12/2026: titular do título no Sienge. O extrato em PDF só sai com o titular: para o co-comprador o Sienge
     responde 422 "No report generated" (como já faz o Integra no computador, getCustomerFinancialStatementsPdf). */
  async function titularDoTitulo(t) {
    try {
      const bill = await window.siengeFetchWithRetry(`/accounts-receivable/receivable-bills/${encodeURIComponent(t)}`, 2);
      const b = (bill && bill.results && bill.results[0]) || bill || {};
      const id = b.customerId || (b.customer && b.customer.id) || (Array.isArray(b.customers) && b.customers[0] && (b.customers[0].id || b.customers[0].customerId));
      return id ? String(id) : "";
    } catch (e) { return ""; }
  }
  const MSG_SEM_EXTRATO = "O Sienge não gerou o extrato deste título. Abra pelo Integra no computador ou peça ao operador.";
  async function baixarExtrato(cid, t, nome, btn) {
    const txt = btn.textContent; btn.disabled = true; btn.textContent = "Gerando extrato…";
    try {
      let url = "", erro = null;
      const tenta = async (cli) => {
        for (const reneg of [false, true]) {
          try {
            const r = await window.siengeFetchWithRetry(`/customer-financial-statements/pdf?customerId=${encodeURIComponent(cli)}&billReceivableId=${encodeURIComponent(t)}&includeSubJudice=true&includeRemadeInstallments=${reneg ? "S" : "N"}&includeRenegotiation=${reneg ? "S" : "N"}`, 3);
            const x = (r && r.results && r.results[0]) || (Array.isArray(r) ? r[0] : r) || {};
            url = x.urlReport || x.value || "";
            if (url) return;
          } catch (e) { erro = e; }
        }
      };
      await tenta(cid);
      if (!url) { const tit = await titularDoTitulo(t); if (tit && tit !== String(cid)) await tenta(tit); }
      if (!url) { if (erro) console.warn("[extrato] " + erro.message + " · título " + t); throw new Error(`${MSG_SEM_EXTRATO} (título ${t})`); }
      const arq = `Extrato título ${t} ｜ ${nome}.pdf`.replace(/\s+/g, " ");
      const a = document.createElement("a");
      a.href = "/api/proxy-download?url=" + encodeURIComponent(url) + "&filename=" + encodeURIComponent(arq);
      a.download = arq; document.body.appendChild(a); a.click(); a.remove();
    } catch (e) { btn.disabled = false; btn.textContent = txt; alert("Não foi possível baixar o extrato. " + ((e && e.message) || e)); }
    btn.disabled = false; btn.textContent = txt;
  }
  function listaCli(L, D, vazio) {
    const l = L.slice().sort((a, b) => (a.restam == null ? 1e9 : a.restam) - (b.restam == null ? 1e9 : b.restam) || b.valor - a.valor);
    return l.length ? l.slice(0, est.mostrar).map((c) => linhaCli(c, D)).join("") + UI().mais("jr-mais", l.length - est.mostrar) : UI().vazio(vazio || "Nenhum cliente aqui.");
  }

  function topicos(D, C) {
    const faseTop = C.lf.filter((f) => f.nome !== "Sem fase").sort((a, b) => b.n - a.n)[0];
    const empTop = D.ccs[0];
    return [
      { grupo: "Cobrança judicial", id: "venc", ic: "⏰", tit: "Prazos vencidos", alerta: !!C.venc.length,
        resumo: C.venc.length ? `<b class="ruim">${C.venc.length}</b> cliente${C.venc.length === 1 ? "" : "s"} com o prazo da fase vencido · ${curto(soma(C.venc))}` : "Nenhum prazo de fase vencido" },
      { grupo: "Cobrança judicial", id: "fases", ic: "⚖️", tit: "Fases judiciais",
        resumo: faseTop ? `<b>${C.lf.filter((f) => f.nome !== "Sem fase").length}</b> fases com clientes · mais em ${esc(faseTop.nome)} (${faseTop.n})` : "Nenhuma fase registrada" },
      { grupo: "Cobrança judicial", id: "emp", ic: "🏘️", tit: "Por empreendimento",
        resumo: empTop ? `Maior: <b>${esc(nomeEmp(D, empTop.id))}</b> · ${curto(empTop.valor)}` : "—" },
      { grupo: "Cobrança judicial", id: "busca", ic: "🔎", tit: "Consultar cliente", resumo: `${D.clientes.length} clientes sub judice · buscar por nome` },
      { grupo: "Processos da empresa", id: "proc", ic: "📁", tit: "Processos contra e movidos pela empresa", alerta: !!C.pVenc.length,
        resumo: D.processos.length ? `<b>${C.ab.length}</b> em andamento · ré em ${C.reu.length} · autora em ${C.autor.length}${C.pVenc.length ? ` · <b class="ruim">${C.pVenc.length}</b> etapa vencida` : ""}` : "Nenhum processo cadastrado" }
    ];
  }

  function htmlInicio(D, C) {
    const pctTot = D.sj.atrasoTotal ? D.sj.valor / D.sj.atrasoTotal * 100 : null;
    return UI().hero({ rotulo: "Cobrança judicial (sub judice)", valor: curto(D.sj.valor), sub: `${plural(D.sj.clientes, "cliente", "clientes")} · ${plural(D.sj.titulos, "título", "títulos")}`,
        lado: pctTot != null ? { v: pctTot.toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + "%", r: "do total em atraso", cls: "neutro" } : null,
        kpis: [
          { v: C.venc.length, r: "prazo de fase vencido", cls: C.venc.length ? "ruim" : "ok", attr: 'data-u-top="venc"' },
          { v: C.ab.length, r: "processos da empresa", attr: 'data-u-top="proc"' },
          { v: curto(soma(C.ab)), r: "valor das causas", attr: 'data-u-top="proc"' }
        ] })
      + UI().topicos(topicos(D, C));
  }

  function htmlTopico(D, C) {
    const t = topicos(D, C).find((x) => x.id === est.topico);
    if (!t) { est.topico = ""; return htmlInicio(D, C); }
    let corpo = "";
    if (t.id === "venc") corpo = UI().secao("", listaCli(C.venc, D, "Nenhum prazo vencido."));
    else if (t.id === "fases") {
      corpo = UI().secao("Clientes em cada fase", UI().barras(C.lf.map((f) => ({ nome: f.nome, v: f.n, cor: f.nome === "Sem fase" ? "#94a3b8" : "#1d4ed8",
          txt: `${f.n}${f.venc ? ` <small class="ruim">${f.venc} venc.</small>` : ""}`, sub: curto(f.v), attr: `data-fase="${esc(f.nome)}"` }))), { dir: "toque para ver" })
        + (est.fase ? UI().secao(est.fase, listaCli(D.clientes.filter((c) => c.fase === est.fase), D), { acao: { txt: "Fechar ✕", attr: 'data-fase=""' } }) : "");
    } else if (t.id === "emp") {
      // 12/12/2026: nº de clientes contado pela lista de clientes sub judice (o retrato vinha com 0) e toque abre os clientes.
      const tot = soma(D.ccs) || 1, n = est.verEmp ? D.ccs.length : 8;
      const doEmp = (id) => D.clientes.filter((c) => c.cc === id);
      const sel = est.empSel && D.ccs.find((c) => c.id === est.empSel);
      corpo = UI().secao("Valor sub judice por empreendimento", UI().barras(D.ccs.slice(0, n).map((c) => { const nc = doEmp(c.id).length || c.clientes; return { nome: nomeEmp(D, c.id), v: c.valor, cor: est.empSel === c.id ? "#105436" : "#1d4ed8",
          txt: `${curto(c.valor)} <small>${(c.valor / tot * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%</small>`, sub: `${plural(nc, "cliente", "clientes")} · ${plural(c.titulos, "título", "títulos")}`, attr: `data-jr-emp="${esc(c.id)}"` }; }), { vazioToca: true }), { dir: "toque para ver os clientes" })
        + (D.ccs.length > 8 ? `<button type="button" class="u-mais" id="jr-ver-emp">${est.verEmp ? "Mostrar só os 8 maiores" : `Ver todos os ${D.ccs.length}`}</button>` : "")
        + (sel ? `<div id="jr-emp-cli">${UI().secao(nomeEmp(D, sel.id), listaCli(doEmp(sel.id), D, "Nenhum cliente sub judice deste empreendimento na lista do Sienge."), { acao: { txt: "Fechar ✕", attr: 'data-jr-emp=""' } })}</div>` : "");
    } else if (t.id === "busca") {
      const b = sem(est.busca);
      const l = b ? D.clientes.filter((c) => sem([c.nome, nomeEmp(D, c.cc), c.fase].join(" ")).indexOf(b) >= 0) : D.clientes;
      corpo = UI().busca("jr-busca", "Nome do cliente, empreendimento ou fase", est.busca) + UI().secao(`${l.length} cliente${l.length === 1 ? "" : "s"}`, listaCli(l, D, "Nenhum cliente com essa busca."), { dir: "prazos mais próximos primeiro" });
    } else if (t.id === "proc") {
      const l = C.ab.slice().sort((a, b) => (b.vencida - a.vencida) || b.valor - a.valor);
      corpo = UI().grade([["Em andamento", String(C.ab.length)], ["Etapa vencida", String(C.pVenc.length), C.pVenc.length ? "ruim" : "ok"],
          ["Empresa é ré", `${C.reu.length} · ${curto(soma(C.reu))}`], ["Empresa é autora", `${C.autor.length} · ${curto(soma(C.autor))}`]])
        + UI().secao("Processos em andamento", l.length ? l.slice(0, est.mostrar).map((p) => {
          const ab = est.aberto === "p" + p.id;
          return UI().linha({ sinal: p.vencida ? "ruim" : "ok", tit: p.polo === "reu" ? p.autor || "Autor" : p.reu || "Réu", sub: esc((p.polo === "reu" ? "Empresa é ré" : "Empresa é autora") + (p.motivo ? " · " + p.motivo : "")),
            dir: curto(p.valor), dirCls: p.vencida ? "ruim" : "", attr: `data-proc="${esc(p.id)}"`, aberto: ab,
            det: ab ? UI().grade([["Motivo", esc(p.motivo || "—"), "lg"], ["Número", esc(p.numero || "—"), "lg"], ["Etapa", esc(p.etapa || "—")], ["Prazo da etapa", p.limite ? dataBr(p.limite) : "—", p.vencida ? "ruim" : ""]]) : "" });
        }).join("") + UI().mais("jr-mais", l.length - est.mostrar) : UI().vazio("Nenhum processo em andamento."));
    }
    return UI().pagina(t.tit, t.resumo) + corpo;
  }

  function pintar() {
    const raiz = est.raiz;
    if (!raiz) return;
    const D = est.dados;
    if (!D) {
      raiz.innerHTML = est.erro
        ? `<div class="aviso"><b>Não foi possível carregar</b>${esc(est.erro)}<br><br><button type="button" class="btn" id="jr-atu">Tentar de novo</button></div>`
        : `<div class="carregando"><div class="giro"></div>Buscando os dados do jurídico…</div>`;
      const b = raiz.querySelector("#jr-atu");
      if (b) b.onclick = carregar;
      return;
    }
    const C = contas(D);
    raiz.innerHTML = `<div class="vd-barra"><span>Sienge de ${dataBr(D.snapData)}</span><button type="button" id="jr-atu">${est.carregando ? "Buscando…" : "Atualizar"}</button></div>
      ${est.erro ? `<p class="cp-erro">${esc(est.erro)}</p>` : ""}
      ${est.topico ? htmlTopico(D, C) : htmlInicio(D, C)}
      ${UI().regra("De onde vêm os números", "Sub judice: clientes em cobrança judicial no Sienge, no retrato diário do Dashboard de inadimplência. Fase: a última nota judicial do cliente (Mapa jurídico); o prazo é o da nota ou a entrada na fase + os dias da fase. Processos: Jurídico › Processo contra.")}`;
    raiz.querySelector("#jr-atu").onclick = carregar;
    UI().ligar(raiz, est, pintar, () => { est.aberto = ""; est.mostrar = 30; est.fase = ""; est.empSel = ""; });
    raiz.querySelectorAll("[data-fase]").forEach((b) => { b.onclick = () => { const f = b.getAttribute("data-fase"); est.fase = est.fase === f ? "" : f; est.mostrar = 30; est.aberto = ""; pintar(); if (est.fase) { const s = raiz.querySelectorAll(".u-sec")[1]; if (s) s.scrollIntoView({ block: "start", behavior: "smooth" }); } }; });
    raiz.querySelectorAll("[data-cli]").forEach((b) => { b.onclick = () => { const id = b.getAttribute("data-cli"), k = "c" + id; est.aberto = est.aberto === k ? "" : k; pintar();
      const c = est.aberto && D.clientes.find((x) => x.id === id); if (c) carregarFin(c).then(() => {}); }; });
    raiz.querySelectorAll("[data-fin-de-novo]").forEach((b) => { b.onclick = () => { const c = D.clientes.find((x) => x.id === b.getAttribute("data-fin-de-novo")); if (c) { delete est.fin[c.id]; pintar(); carregarFin(c); } }; });
    raiz.querySelectorAll("[data-jr-extrato]").forEach((b) => { b.onclick = () => { const [cid, t] = b.getAttribute("data-jr-extrato").split("|"); const c = D.clientes.find((x) => x.id === cid); baixarExtrato(cid, t, c ? c.nome : "", b); }; });
    raiz.querySelectorAll("[data-proc]").forEach((b) => { b.onclick = () => { const k = "p" + b.getAttribute("data-proc"); est.aberto = est.aberto === k ? "" : k; pintar(); }; });
    const mais = raiz.querySelector("#jr-mais"); if (mais) mais.onclick = () => { est.mostrar += 30; pintar(); };
    raiz.querySelectorAll("[data-jr-emp]").forEach((b) => { b.onclick = () => { const id = b.getAttribute("data-jr-emp"); est.empSel = !id || est.empSel === id ? "" : id; est.aberto = ""; est.mostrar = 30; pintar();
      const s2 = est.empSel && raiz.querySelector("#jr-emp-cli"); if (s2) s2.scrollIntoView({ block: "start", behavior: "smooth" }); }; });
    const ve = raiz.querySelector("#jr-ver-emp"); if (ve) ve.onclick = () => { est.verEmp = !est.verEmp; pintar(); };
    UI().ligarBusca(raiz, "jr-busca", (v) => { est.busca = v; est.mostrar = 30; pintar(); }, 250);
  }

  function abrir(raiz) {
    est.raiz = raiz;
    pintar();
    if (!est.dados || Date.now() - new Date(est.dados.em).getTime() > 5 * 60000) carregar();
  }

  window.IntegraCelularJuridico = { abrir, _est: est, _catalogo: catalogo };
})();
