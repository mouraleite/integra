/* Órion (transição) › DFC de empreendimentos — tela do ML Órion (dashboard/tracking/dfc): a DFC da vida do empreendimento,
 * com o mesmo caixa e as mesmas regras do Acompanhamento de empreendimentos (realizado + contas em aberto + projeção do estoque,
 * terreno informado na obra, receitas excluídas, distratos à parte e visão de parceria), na visão DFC do Integra, por ano ou por
 * mês, grupos que abrem nos planos, a conferência do lucro com o Acompanhamento e o painel "Como lemos estes números".
 * Usa a leitura guardada pelo Acompanhamento (orion_acompanhamento_cache); "Atualizar com o Sienge" lê de novo. Só leitura. */
const OrionObrasDfcApp = {
  id: "", periodo: "ano", anos: [], abertos: {}, erro: "", visao: "empreendedor", comoLemos: false, cat: "",

  C() { return window.OrionAcompanhamentoCalc; },
  O() { return window.OrionObrasApp; },
  root() { return document.getElementById("orion-obras-dfc-root"); },
  esc(s) { return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); },
  R$(v) { return Math.abs(v) < 0.5 ? "—" : Number(v).toLocaleString("pt-BR", { maximumFractionDigits: 0 }); },
  P(v) { return v == null || isNaN(v) ? "N/A" : (Number(v) / 100).toLocaleString("pt-BR", { style: "percent", minimumFractionDigits: 1, maximumFractionDigits: 1 }); },

  async init() {
    this.render();
    const O = this.O();
    if (O && !O.grupos && !O.carregando) { await O.carregarBase(); }
    // taxas do funding: o fluxo das viabilidades (Land Bank) usa o mesmo cálculo da tela da viabilidade
    if (O && typeof O.vvLerTaxas === "function" && !O.vvTaxas) await O.vvLerTaxas();
    const l = this.lista();
    if (l.length && !l.some((x) => x.id === this.id)) this.id = l[0].id;
    this.render();
  },
  /** Obras acompanhadas + viabilidades do Land Bank (as mesmas do Acompanhamento), filtradas pela categoria. */
  todos() { const O = this.O(); return ((O && O.grupos) || []).concat((O && O.viabs) || []).slice().sort((a, b) => (a.cidade + a.nome).localeCompare(b.cidade + b.nome, "pt-BR")); },
  lista() { return this.todos().filter((g) => !this.cat || g.categoria === this.cat); },
  set(c, v) {
    this[c] = v;
    if (c === "cat") { const l = this.lista(); if (!l.some((x) => x.id === this.id)) { this.id = l.length ? l[0].id : ""; c = "id"; } }
    if (c === "id") { this.abertos = {}; this.anos = []; this.visao = "empreendedor"; }
    this.render();
  },
  alternar(k) { this.abertos[k] = !this.abertos[k]; this.render(); },
  alternarAno(a) { const s = new Set(this.anos); if (s.has(a)) s.delete(a); else s.add(a); this.anos = [...s].sort(); this.render(); },
  async atualizar() { const O = this.O(); await O.atualizar(this.id); this.erro = O.erro; this.render(); },

  montar() {
    const O = this.O(), C = this.C();
    const g = this.todos().find((x) => x.id === this.id);
    if (!g) return null;
    if (g.tipo === "viabilidade") return this.montarViab(g);
    const cache = O.cache[g.chave];
    if (!cache) return { g, semDados: true };
    // o mesmo cálculo do Acompanhamento (aba Empreendimentos), na visão de parceria escolhida
    const visao = g.tipo === "obra" || g.membros ? this.visao : "consolidado";
    if (visao === "mldu" && O.semMldu(g)) return { g, semDados: true, motivo: O.textoMldu(g) };
    const acts = O.actsDe(g, visao, false);
    const lista = O.actsDe(g, visao, true);
    const tma = O.tmaDe(g.membros.map((m) => m.cc));
    const det = C.detalheGrupo(acts, tma);
    const centros = cache.centros.map((c, i) => ({ entrada: acts[i]._entrada || c.entrada, calc: acts[i], opts: Object.assign({ semAportes: true }, O.optsVisao(c.cc, visao)) }));
    const grupos = (window.OrionRealizado && window.OrionRealizado.grupos && window.OrionRealizado.grupos()) || [];
    // conferência com a lista: sem as projeções (estoque, cronograma de obra e repasse projetado), os dois cálculos leem o mesmo Sienge
    const projLista = lista.reduce((s2, a) => s2 + ((a._entrada && a._entrada.previsto) || []).filter((r) => r.projetado && r.tipo === "OUTCOME").reduce((s3, r) => s3 + (Number(r.valor) || 0), 0), 0);
    return Object.assign({ g, cache, det, visao }, C.dfcVida({ centros, grupos, hoje: O.hoje(), lucroAcomp: det.lucro_liq_operacional, lucroLista: lista.reduce((s2, a) => s2 + (a.lucro_liq_operacional || 0), 0) + projLista }));
  },

  /** Mapa dos campos do fluxo da viabilidade → grupo da visão DFC do Integra (código) e plano mostrado. */
  MAPA_VIAB: [
    ["Receitas_Entrada", "01.01", "Viabilidade: entradas", 1], ["Receitas_Parcelas", "01.01", "Viabilidade: parcelas", 1], ["Receitas_Juros", "01.01", "Viabilidade: juros", 1],
    ["Impostos_PIS", "02.01", "Viabilidade: PIS", -1], ["Impostos_COFINS", "02.01", "Viabilidade: COFINS", -1],
    ["Impostos_IRPJ_CSLL", "02.02", "Viabilidade: IRPJ/CSLL", -1], ["Impostos_Outros", "02.02", "Viabilidade: outros impostos", -1],
    ["Terreno", "04.05", "Viabilidade: terreno", -1], ["Obras_Aq", "04.05", "Viabilidade: aquisição de área", -1],
    ["Obras_Proj", "04.02", "Viabilidade: projetos e aprovações", -1], ["Obras_Custo", "04.03", "Viabilidade: obras de infraestrutura", -1],
    ["_obras_extra", "04.03", "Viabilidade: custos extras de obra", -1], ["Obras_Adm", "04.04", "Viabilidade: administração de obras", -1],
    ["Despesas_Com", "05.01", "Viabilidade: comercial", -1], ["Despesas_Mkt", "05.02", "Viabilidade: marketing", -1],
    ["Despesas_Adm", "05.03", "Viabilidade: administrativas (G&A)", -1], ["_desp_extra", "05.03", "Viabilidade: despesas extras", -1],
    ["Funding_Entrada", "09.04", "Viabilidade: captação", 1], ["Funding_Amortizacao", "09.05", "Viabilidade: amortização", -1], ["_fund_desp", "09.02", "Viabilidade: juros e custos do funding", -1]
  ],
  /** DFC de um produto do Land Bank: o fluxo mês a mês da viabilidade aprovada (todas as fases, na visão de parceria), na visão DFC do Integra. */
  montarViab(g) {
    const O = this.O(), C = this.C(), VA = window.OrionViabilidadesApp;
    const doc = VA && (VA.lista || []).find((d) => "v-" + d._id === g.id);
    if (!doc) return { g, semDados: true, viab: true, motivo: "A viabilidade deste produto não foi encontrada." };
    if (!O.vvTaxas || typeof O.vvFluxos !== "function") return { g, semDados: true, viab: true, motivo: "Lendo as taxas do funding…" };
    const visao = this.visao;
    if (visao === "mldu" && O.semMldu(g)) return { g, semDados: true, viab: true, motivo: O.textoMldu(g) };
    const rs = O.vvFluxos(doc, visao) || [];
    const prev = O.vvPrevisto(doc, visao) || {};
    const ini = O.vvInicio(doc);
    if (!/^\d{4}-\d{2}$/.test(ini)) return { g, semDados: true, viab: true, motivo: "A viabilidade não tem as datas para posicionar o fluxo (mês 1)." };
    const [a0, m0] = ini.split("-").map(Number);
    const mesDe = (i) => { const t = a0 * 12 + (m0 - 1) + i; return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`; };
    const grupos = (window.OrionRealizado && window.OrionRealizado.grupos && window.OrionRealizado.grupos()) || [];
    const gidCod = {}; grupos.forEach((x) => { const cod = (/^\s*(\d{2}(?:\.\d{2})*)\s+/.exec(String(x.name || x.nome || "")) || [])[1]; if (cod) gidCod[cod] = x.id; });
    const linhas = []; let fluxoViab = 0;
    rs.forEach((r) => (r.monthly_cashflow || []).forEach((m, i) => {
      const n = (k) => Number(m[k]) || 0;
      const v = Object.assign({}, m, { _obras_extra: n("Obras") - n("Obras_Custo") - n("Obras_Proj") - n("Obras_Aq") - n("Obras_Adm"), _desp_extra: n("Despesas") - n("Despesas_Mkt") - n("Despesas_Com") - n("Despesas_Adm"), _fund_desp: n("Funding_Despesas") - n("Funding_Amortizacao") });
      fluxoViab += n("Fluxo_de_Caixa");
      const mes = mesDe(i);
      this.MAPA_VIAB.forEach(([campo, cod, plano, sinal]) => {
        const val = Number(v[campo]) || 0;
        if (Math.abs(val) < 0.005 || !gidCod[cod]) return;
        // a DFC lê entradas e saídas pelo tipo; um valor do lado contrário (ex.: estorno) entra com o tipo trocado
        const ent = val * sinal > 0;
        linhas.push({ tipo: ent ? "INCOME" : "OUTCOME", categoria: plano, plano: "", grupo: "", gid: gidCod[cod], mes, valor: Math.abs(val), projetado: "viabilidade" });
      });
    }));
    const lucroViab = prev.cat ? prev.cat.lucro : 0;
    const dfc = C.dfcVida({ centros: [{ entrada: { real: [], previsto: linhas }, calc: {}, opts: { semAportes: true } }], grupos, hoje: O.hoje(), lucroAcomp: lucroViab, lucroLista: null });
    const l12 = dfc.linhas.find((l) => l.codigo === "12");
    const varCaixa = l12 ? l12.total : 0;
    const ind = prev.ind || {};
    const det = { tir_anual: ind.tir_aa, mtir_anual: ind.mtir_aa, payback: ind.payback, sem_exposicao: !(ind.exposicao_maxima < 0), exposicao_maxima: ind.exposicao_maxima || 0, vgv_total: prev.vgvTotal || 0, vida: (prev.fluxo || []).length };
    return Object.assign({ g, doc, viab: true, det, visao, ini, fluxoViab, varCaixa, lucroViab }, dfc);
  },

  exportar() {
    const d = this.montar();
    if (!d || d.semDados || typeof XLSX === "undefined") return;
    const cols = this.colunas(d);
    const lin = [[`${d.g.nome} · visão ${this.O().nomeVisao(d.visao).titulo}`], ["Código", "Descrição"].concat(cols.map((c) => c.rot)).concat(["Total"])];
    d.linhas.forEach((l) => {
      lin.push([l.codigo, l.descricao].concat(cols.map((c) => Math.round((c.ano ? l.valores[c.ano] : l.valores_mes[c.mes]) || 0))).concat([Math.round(this.totalVis(l, cols))]));
      l.planos.forEach((p) => lin.push(["", "   " + p.descricao].concat(cols.map((c) => Math.round((c.ano ? p.valores[c.ano] : p.valores_mes[c.mes]) || 0))).concat([Math.round(this.totalVis(p, cols))])));
    });
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(lin), "DFC");
    XLSX.writeFile(wb, `dfc_${d.g.nome.replace(/[^\w]+/g, "_")}_${this.periodo}.xlsx`);
  },
  colunas(d) {
    const M = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
    if (this.periodo === "ano") return d.anos.map((a) => ({ ano: a, rot: a }));
    const anos = this.anos.length ? d.anos.filter((a) => this.anos.indexOf(a) >= 0) : d.anos;
    return [].concat(...anos.map((a) => M.map((m, i) => ({ mes: `${a}-${String(i + 1).padStart(2, "0")}`, rot: `${m} ${a}` }))));
  },
  htmlComoLemos(d) {
    const O = this.O();
    if (!O || typeof O.htmlComoLemosPara !== "function") return "";
    const fatos = d && d.det && !d.viab ? O.fatosComoLemos(d.g, d.det) : null;
    const extra = `<section><h4>DFC de empreendimentos</h4><p>Esta DFC usa o mesmo caixa e as mesmas regras do Acompanhamento: o que já foi pago ou recebido (baixas do Sienge), o que está em aberto (títulos lançados), o cronograma de obra, o terreno informado na obra e a venda do estoque projetada com os tributos presumidos. Os distratos ficam em Cancelamentos de vendas e não entram no lucro. Por isso o lucro da DFC confere com o lucro líquido operacional da aba Empreendimentos.</p>
      <p>A Visão Geral do Acompanhamento mostra o lucro sem a projeção do estoque; o card Diferença mostra os dois números lado a lado.</p><p><b>Land Bank:</b> o produto ainda não tem Sienge, então a DFC é o fluxo mês a mês da última viabilidade aprovada (a mesma que o Acompanhamento mostra), com todas as fases, na visão de parceria escolhida. O mês 1 do fluxo é posicionado pelas datas da viabilidade. Cada linha do fluxo vai para o grupo da visão DFC do Integra (receitas em Venda de imóveis, PIS/COFINS em Impostos sobre vendas, IRPJ/CSLL em Impostos trimestrais, terreno e aquisição em Aquisição de novas áreas, e assim por diante). A variação de caixa da DFC confere com o fluxo da viabilidade.</p></section>`;
    return O.htmlComoLemosPara(fatos, "OrionObrasDfcApp.comoLemos=false;OrionObrasDfcApp.render()", extra);
  },
  totalVis(l, cols) { return cols.reduce((s, c) => s + ((c.ano ? l.valores[c.ano] : l.valores_mes[c.mes]) || 0), 0); },

  render() {
    const root = this.root();
    if (!root) return;
    const O = this.O();
    if (!O || !this.C()) { root.innerHTML = `<div style="padding:12px;color:#991b1b">Arquivo de cálculo não carregou. Recarregue a página.</div>`; return; }
    if (!O.grupos) { root.innerHTML = `<div style="text-align:center;padding:16px;color:#64748b;"><div class="spinner" style="margin:0 auto 10px;"></div>${this.esc(O.passo || "Carregando…")}</div>`; return; }
    const todos = this.todos();
    const lista = this.lista();
    if (lista.length && !lista.some((x) => x.id === this.id)) this.id = lista[0].id;
    const d = this.montar();
    let corpo = "";
    if (!d) corpo = `<div style="padding:20px;color:#64748b">${lista.length ? "Escolha o empreendimento." : todos.length ? "Nenhum empreendimento nesta categoria." : "Nenhuma obra acompanhada. Faça a carga do Órion (parte 5)."}</div>`;
    else if (d.semDados) corpo = `<div style="padding:20px;text-align:center;color:#64748b">${d.viab || d.motivo ? this.esc(d.motivo || "") : "Este empreendimento ainda não foi lido do Sienge. Clique em <b>Atualizar com o Sienge</b>."}</div>`;
    else {
      const cols = this.colunas(d);
      const cf = d.conferencia;
      const card = (t, v, sub, st) => `<div style="border:1px solid #e2e8f0;border-radius:10px;padding:10px;background:#fff;${st || ""}"><div style="font-size:0.64rem;color:#64748b;text-transform:uppercase;font-weight:700">${t}</div><div style="font-size:1.05rem;font-weight:800">${v}</div>${sub ? `<div style="font-size:0.66rem;color:#64748b">${sub}</div>` : ""}</div>`;
      const dt = d.det;
      const okV = d.viab && Math.abs(d.varCaixa - d.fluxoViab) < 1;
      const conf = d.viab ? `<div style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;margin-bottom:10px">
          ${card("Lucro da viabilidade", "R$ " + this.R$(d.lucroViab), "mesmo número do Acompanhamento")}
          ${card("Lucro DFC", "R$ " + this.R$(cf.lucro_dfc), "soma da DFC (com captação e amortização, se houver)")}
          ${card("Fluxo da viabilidade", "R$ " + this.R$(d.fluxoViab), "variação de caixa da DFC: R$ " + this.R$(d.varCaixa))}
          <div style="border:1px solid ${okV ? "#bbf7d0" : "#fde68a"};background:${okV ? "#f0fdf4" : "#fffbeb"};border-radius:10px;padding:10px;display:flex;flex-direction:column;align-items:center;justify-content:center;font-weight:800;color:${okV ? "#105436" : "#92400e"}">${okV ? "Confere" : "Diverge"}<span style="font-size:0.66rem;font-weight:600;color:#64748b">${okV ? "mesmo fluxo da viabilidade" : "avise o time: os dois deveriam bater"}</span></div></div>
        <div style="display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:10px;margin-bottom:10px">
          ${card("TIR (a.a.)", this.P(dt.tir_anual))}${card("MTIR (a.a.)", this.P(dt.mtir_anual))}${card("Payback (desde o 1º gasto)", dt.sem_exposicao ? "Sem exposição" : (dt.payback || 0) + "º mês", dt.sem_exposicao ? "" : "mês do fluxo · após o lançamento: ver Acompanhamento")}
          ${card("Exposição máxima", "R$ " + this.R$(dt.exposicao_maxima))}${card("VGV", "R$ " + this.R$(dt.vgv_total), "da viabilidade")}${card("Vida", (dt.vida || 0) + " meses")}</div>` : `<div style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;margin-bottom:10px">
          ${card("Lucro do Acompanhamento", "R$ " + this.R$(cf.lucro_acomp), "lucro líq. operacional · aba Empreendimentos")}
          ${card("Lucro DFC", "R$ " + this.R$(cf.lucro_dfc), "soma da DFC sem cancelamentos de vendas")}
          ${card("Diferença", "R$ " + this.R$(cf.desvio), cf.projecao ? `sem a projeção do estoque: DFC R$ ${this.R$(cf.lucro_dfc_sem_proj)} · Visão Geral R$ ${this.R$(cf.lucro_lista)}` : "Visão Geral: R$ " + this.R$(cf.lucro_lista))}
          <div style="border:1px solid ${cf.ok ? "#bbf7d0" : "#fde68a"};background:${cf.ok ? "#f0fdf4" : "#fffbeb"};border-radius:10px;padding:10px;display:flex;flex-direction:column;align-items:center;justify-content:center;font-weight:800;color:${cf.ok ? "#105436" : "#92400e"}">${cf.ok ? "Confere" : "Diverge"}<span style="font-size:0.66rem;font-weight:600;color:#64748b">${cf.ok ? "mesmo cálculo do Acompanhamento" : "avise o time: os dois deveriam bater"}</span></div></div>
        <div style="display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:10px;margin-bottom:10px">
          ${card("TIR (a.a.)", this.P(dt.tir_anual))}${card("MTIR (a.a.)", this.P(dt.mtir_anual))}${card("Payback (desde o 1º gasto)", dt.sem_exposicao ? "Sem exposição" : (dt.payback || 0) + "º mês", dt.sem_exposicao ? "" : "mês do fluxo · após o lançamento: ver Acompanhamento")}
          ${card("Exposição máxima", "R$ " + this.R$(dt.exposicao_maxima))}${card("VGV em estoque", "R$ " + this.R$(dt.vgv_estoque), (dt.estoque_unidades || 0) + " un. · entra como projeção")}${card("Vida", (dt.vida || 0) + " meses")}</div>`;
      let rows = "";
      d.linhas.forEach((l) => {
        if (!l.planos.length && Math.abs(l.total) < 0.005 && l.nivel > 0) return;
        const ab = !!this.abertos[l.id], tem = l.planos.length > 0;
        const formula = ["03", "06", "08", "10", "12"].indexOf(l.codigo) >= 0;
        rows += `<tr style="${l.nivel === 0 ? "background:#e7f6ee;font-weight:800;color:#105436" : ""}${formula ? "background:#105436 !important;color:#fff;font-weight:800" : ""}${tem ? ";cursor:pointer" : ""}" ${tem ? `onclick="OrionObrasDfcApp.alternar('${this.esc(l.id)}')"` : ""}>
          <td style="padding-left:${8 + l.nivel * 16}px;${formula ? "background:#105436;color:#fff" : l.nivel === 0 ? "background:#e7f6ee" : ""}">${tem ? (ab ? "▾ " : "▸ ") : ""}<span style="color:${formula ? "#d1fae5" : "#64748b"};font-family:monospace;margin-right:6px">${this.esc(l.codigo)}</span>${this.esc(l.descricao)}</td>
          ${cols.map((c) => { const v = (c.ano ? l.valores[c.ano] : l.valores_mes[c.mes]) || 0; return `<td class="is-right" style="${formula ? "background:#105436;color:#fff;" : l.nivel === 0 ? "background:#e7f6ee;" : ""}${v < -0.5 && !formula ? "color:#b91c1c" : ""}">${this.R$(v)}</td>`; }).join("")}
          <td class="is-right" style="font-weight:800;${formula ? "background:#105436;color:#fff" : l.nivel === 0 ? "background:#e7f6ee" : ""}">${this.R$(this.totalVis(l, cols))}</td></tr>`;
        if (ab) l.planos.forEach((p) => { rows += `<tr><td style="padding-left:${28 + l.nivel * 16}px;color:#475569">${this.esc(p.descricao)}</td>${cols.map((c) => { const v = (c.ano ? p.valores[c.ano] : p.valores_mes[c.mes]) || 0; return `<td class="is-right" style="${v < -0.5 ? "color:#b91c1c" : ""}">${this.R$(v)}</td>`; }).join("")}<td class="is-right">${this.R$(this.totalVis(p, cols))}</td></tr>`; });
      });
      const M = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
      const visTxt = O.nomeVisao(d.visao).de + (d.visao === "mldu" ? " (" + O.textoMldu(d.g).replace(/\.$/, "") + ")" : "");
      const rodape = d.viab ? `${this.esc(d.g.nome)} · ${this.esc(d.g.cidade)} · ${this.esc(d.g.categoria)} · fluxo da viabilidade aprovada "${this.esc(d.doc.project_name || "")}" · mês 1 = ${M[Number(d.ini.slice(5, 7)) - 1]}/${d.ini.slice(0, 4)} · visão ${this.esc(visTxt)} · visão DFC do Integra · entradas +, saídas − (valores em R$). Os planos "Viabilidade: …" são as linhas do fluxo da viabilidade (as receitas já sem a comissão). Clique no grupo para ver os planos.` : "";
      corpo = d.viab ? `${conf}<div style="font-size:0.7rem;color:#64748b;margin-bottom:6px">${rodape}</div>
        <div class="cc-scroll" style="max-height:70vh"><table class="cc-table or-larga"><thead><tr><th style="min-width:320px">Categoria / plano</th>${cols.map((c) => `<th class="is-right">${c.rot}</th>`).join("")}<th class="is-right">Total</th></tr></thead><tbody>${rows}</tbody></table></div>` : `${conf}${O.avisoOrcadoMkt && O.avisoOrcadoMkt(d.g) ? `<div style="font-size:0.72rem;margin-bottom:4px">${O.avisoOrcadoMkt(d.g)}</div>` : ""}<div style="font-size:0.7rem;color:#64748b;margin-bottom:6px">${this.esc(d.g.nome)} · ${this.esc(d.g.cidade)} · centros ${d.g.membros.map((m) => this.esc(m.cc)).join(", ")} · lido do Sienge em ${new Date(d.cache.em).toLocaleString("pt-BR")} · visão ${this.esc(visTxt)} · visão DFC do Integra · entradas +, saídas − (valores em R$). A projeção do estoque aparece nos planos "Projeção: …". Clique no grupo para ver os planos.${d.sem_mes && d.sem_mes.n ? ` ${d.sem_mes.n} lançamento(s) sem mês (R$ ${this.R$(d.sem_mes.valor)}) entram no lucro mas não aparecem em nenhuma coluna.` : ""}</div>
        <div class="cc-scroll" style="max-height:70vh"><table class="cc-table or-larga"><thead><tr><th style="min-width:320px">Categoria / plano</th>${cols.map((c) => `<th class="is-right">${c.rot}</th>`).join("")}<th class="is-right">Total</th></tr></thead><tbody>${rows}</tbody></table></div>`;
    }
    const anosDisp = d && !d.semDados ? d.anos : [];
    root.innerHTML = `${this.erro ? `<div style="padding:10px 14px;border:1px solid #fecaca;background:#fef2f2;color:#991b1b;border-radius:8px;margin-bottom:12px">${this.esc(this.erro)}</div>` : ""}
      ${O.carregando ? `<div style="text-align:center;padding:12px;color:#64748b;"><div class="spinner" style="margin:0 auto 8px;"></div>${this.esc(O.passo || "Aguarde…")}</div>` : ""}
      ${window.OrionFiltros.grade([{ campos: [
        // 17/12/2026: empreendimento primeiro e sem o botão de seta solto; os 4 campos fecham a linha.
        window.MlSelectUnico
          ? `<div class="ofg-f ofg-span3">${MlSelectUnico.html({ id: "odfc-emp", label: "Empreendimento", items: lista.map((g) => ({ id: g.id, label: `${g.cidade} - ${g.nome}` })), selectedId: this.id || "", semId: true, semSeta: true, placeholder: "Digite o nome ou escolha na lista..." })}</div>`
          : window.OrionFiltros.campo("Empreendimento", `<select class="idx-select" onchange="OrionObrasDfcApp.set('id', this.value)">${lista.map((g) => `<option value="${this.esc(g.id)}" ${g.id === this.id ? "selected" : ""}>${this.esc(g.cidade)} - ${this.esc(g.nome)}</option>`).join("")}</select>`, "ofg-span3"),
        window.OrionFiltros.campo("Categoria", `<select class="idx-select" onchange="OrionObrasDfcApp.set('cat', this.value)"><option value="">Todas categorias</option>${[...new Set(todos.map((g) => g.categoria).filter(Boolean))].sort().map((c) => `<option ${c === this.cat ? "selected" : ""}>${this.esc(c)}</option>`).join("")}</select>`),
        window.OrionFiltros.campo("Visão de parceria", `<select class="idx-select" onchange="OrionObrasDfcApp.set('visao', this.value)">${O.opcoesVisao(this.visao)}</select>`),
        window.OrionFiltros.campo("Período", window.OrionFiltros.seg([["ano", "Ano", "OrionObrasDfcApp.set('periodo', 'ano')"], ["mes", "Mês", "OrionObrasDfcApp.set('periodo', 'mes')"]], this.periodo)),
        this.periodo === "mes" && anosDisp.length ? window.OrionFiltros.campo("Anos", `<div class="ofg-chips" style="min-height:40px">${anosDisp.map((a) => `<button type="button" class="btn ${this.anos.indexOf(a) >= 0 ? "btn-primary" : "btn-secondary"}" onclick="OrionObrasDfcApp.alternarAno('${a}')">${a}</button>`).join("")}</div>`, "ofg-span3") : ""] }],
        // 16/12/2026 (pedido do Marcelo): barra alinhada: filtros numa linha (empreendimento mais largo), botões na linha de baixo à direita,
        // no padrão do Acompanhamento (contorno verde; Exportar Excel em verde cheio)
        `<button type="button" class="odfc-como" onclick="OrionObrasDfcApp.comoLemos=true;OrionObrasDfcApp.render()">ⓘ Como lemos estes números</button>
        ${window.ViabIntegra ? ViabIntegra.botao("dfc") : ""}
        <button type="button" class="btn btn-outline" ${O.carregando || (d && d.viab) ? "disabled" : ""} ${d && d.viab ? `title="Produto do Land Bank: o fluxo vem da viabilidade aprovada, não do Sienge."` : ""} onclick="OrionObrasDfcApp.atualizar()">Atualizar com o Sienge</button>
        <button type="button" class="btn btn-primary" onclick="OrionObrasDfcApp.exportar()">⬇ Exportar Excel</button>`, { acaoCls: (this.periodo === "mes" && anosDisp.length ? "ofg-acao3" : "ofg-acao-linha") + " odfc-acoes", cls: "odfc-barra" })}
      <style>.odfc-barra .odfc-acoes{border-top:1px solid #eef2f7;padding-top:12px}.odfc-barra .odfc-acoes.ofg-acao3{border-top:0;padding-top:0}
        .odfc-barra .odfc-como{margin-right:auto;align-self:center;background:none;border:0;padding:0 4px;color:#105436;font-weight:700;font-size:.8rem;cursor:pointer;font-family:inherit;text-decoration:underline;text-underline-offset:3px}
        .odfc-barra .odfc-acoes .btn{min-width:170px}</style>
      ${corpo}
      ${this.comoLemos ? this.htmlComoLemos(d) : ""}`;
    if (window.MlSelectUnico && document.getElementById("odfc-emp")) {
      if (window.lucide) window.lucide.createIcons();
      MlSelectUnico.bind("odfc-emp", { onSelect: (id) => this.set("id", id) });
    }
  }
};
window.OrionObrasDfcApp = OrionObrasDfcApp;
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && OrionObrasDfcApp.comoLemos) { OrionObrasDfcApp.comoLemos = false; OrionObrasDfcApp.render(); } });
