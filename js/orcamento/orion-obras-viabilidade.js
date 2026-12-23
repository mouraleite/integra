/* Órion (transição) › Acompanhamento de empreendimentos › aba "Viabilidade × realizado" (03/12/2026: aba própria, com seletor de
 * empreendimento, indicadores, categorias, fluxo por ano, vendas e gráfico do caixa acumulado; o acompanhamento entra sem os
 * repasses ao parceiro, porque a viabilidade é o empreendimento 100%). A comparação usa o mesmo caixa
 * do Acompanhamento (realizado + contas em aberto + cronograma de obra + terreno informado + projeção do estoque), na visão
 * consolidada, contra a viabilidade aprovada ligada à obra (campo "obra_cc" da viabilidade, o mesmo da tela Viabilidades):
 *  - por categoria, na mesma separação do DRE do Acompanhamento (receita, impostos, terreno, projetos, obras, adm. da obra, extras,
 *    marketing, comercial, administrativas, despesas extras, funding e lucro), com diferença, % e semáforo;
 *  - por ano: fluxo de caixa da viabilidade (alinhado ao mês 1) × fluxo do Acompanhamento;
 *  - sem viabilidade ligada: escolher uma viabilidade aprovada numa lista e vincular (grava só obra_cc / obra_cc_nome nela).
 * Só leitura, menos o vínculo. */
(function () {
  const A = window.OrionObrasApp;
  if (!A) return;
  const MES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

  Object.assign(A, {
    vvMemo: {}, vvVisao: "empreendedor", vvTaxas: null, vvLendoTaxas: false, vvEscolha: "", vvGravando: false, vvMsg: "", vvAberto: true,

    vvPodeVincular() { return (typeof window.isCrmSuperAdmin === "function" && window.isCrmSuperAdmin()) || (typeof window.hasCrmPerm === "function" && window.hasCrmPerm("sub_orion_geral_viabilidades_editar")); },
    vvLista() { const VA = window.OrionViabilidadesApp; return ((VA && VA.lista) || []).filter((d) => !d.excluido); },
    async setVvVisao(v) { this.vvVisao = v; if (v !== "consolidado" && typeof this.garantirParcerias === "function") await this.garantirParcerias(); this.render(); },
    /** Data em que a versão foi criada (para achar a última versão de um projeto; atualizado_em muda até num vínculo). */
    vvCriadaEm(d) { return String(d.created_at || d.criado_em || d.importado_em || d.atualizado_em || ""); },
    /**
     * Viabilidade da obra (07/12/2026): o vínculo vale para o projeto inteiro (a versão ligada ao centro e todas as outras
     * versões dela). Mostra a última versão aprovada desse projeto; sem nenhuma aprovada, nenhuma.
     */
    vvDaObra(item) {
      const ccs = new Set((item.membros || []).map((m) => String(m.cc)));
      const vivos = this.vvLista();
      const raizes = new Set(vivos.filter((d) => d.obra_cc && ccs.has(String(d.obra_cc))).map((d) => d.versao_de || d._id));
      const ap = vivos.filter((d) => d.status === "Aprovado" && raizes.has(d.versao_de || d._id));
      return ap.sort((a, b) => this.vvCriadaEm(b).localeCompare(this.vvCriadaEm(a)))[0] || null;
    },
    vvFases(doc) { if (Array.isArray(doc.fases)) return doc.fases; try { return JSON.parse(doc.fases_json || "[]"); } catch (e) { return []; } },
    vvInicio(doc) {
      if (doc.mes1_acompanhamento) return doc.mes1_acompanhamento;
      const f0 = this.vvFases(doc)[0] || {}, dt = f0.dates || {};
      // mês 1 do fluxo da viabilidade = a data de cada etapa menos o "mês de início" da curva dela (aquisição, projetos, obras,
      // marketing, comercial, vendas); vale a data que mais se repete (antes usava a data de lançamento, que é o mês da 1ª venda)
      const mi = (j) => { try { const o = typeof j === "string" ? JSON.parse(j) : j; return o && Number(o.mes_inicio) > 0 ? Number(o.mes_inicio) : null; } catch (e) { return null; } };
      const c = f0.construction || {}, ex = f0.expenses || {}, rv = f0.revenue || {};
      const pares = [[dt.data_inicio_aquisicao, mi(c.curva_aquisicao_json)], [dt.data_inicio_projetos, mi(c.curva_projetos_json)], [dt.data_inicio_obras, mi(c.curva_obras_json)],
        [dt.data_inicio_mkt, mi(ex.curva_marketing_json)], [dt.data_inicio_comercial, mi(ex.curva_comercial_json)], [dt.data_lancamento, mi(rv.velocidade_vendas_json)]];
      const conta = {};
      pares.forEach(([d, m]) => {
        if (!/^\d{4}-\d{2}/.test(String(d || "")) || !m) return;
        const [a, mm] = String(d).slice(0, 7).split("-").map(Number), t = a * 12 + (mm - 1) - (m - 1);
        const k = `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`;
        conta[k] = (conta[k] || 0) + 1;
      });
      const melhor = Object.entries(conta).sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]))[0];
      if (melhor) return melhor[0];
      const d = dt.data_base_fluxo || dt.data_lancamento || dt.data_inicio_obras || dt.data_registro || dt.data_inicio_comercial || "";
      return /^\d{4}-\d{2}/.test(String(d)) ? String(d).slice(0, 7) : "";
    },
    async vvLerTaxas() {
      if (this.vvTaxas || this.vvLendoTaxas || !window.OrionStore) return;
      this.vvLendoTaxas = true;
      try {
        const padrao = window.OrionPremissasApp ? JSON.parse(JSON.stringify(window.OrionPremissasApp.FUNDING_PADRAO || {})) : {};
        this.vvTaxas = (await window.OrionStore.ler("taxas_funding", padrao)).itens || {};
      } catch (e) { this.vvTaxas = {}; }
      this.vvLendoTaxas = false;
      this.render();
    },
    /** Cálculo de cada fase da viabilidade, com o fluxo mês a mês na visão de parceria (índice 0 = mês 1). */
    vvFluxos(doc, visao) {
      const V = window.OrionViabilidadeCalc;
      if (!V || !this.vvTaxas) return null;
      const fases = this.vvFases(doc);
      const d = Object.assign({}, doc, { fases });
      // 07/12/2026: visão de parceria — fluxo do empreendedor (cálculo da viabilidade) ou do parceiro (consolidado − empreendedor)
      return fases.map((f, i) => {
        const r0 = V.calcular(V.faseDoDoc(d, i), null, this.vvTaxas);
        if (visao === "consolidado") return r0;
        const cons = r0.monthly_cashflow || [], emp = r0.monthly_cashflow_empreendedor || cons;
        const fl = this.fluxoVisao(cons, emp, visao, visao === "mldu" ? this.pctMlduDoc(doc).p : null) || [];
        return Object.assign({}, r0, { monthly_cashflow: fl });
      });
    },
    /** Viabilidade: totais por categoria (todas as fases) e fluxo por mês (índice 0 = mês 1). */
    vvPrevisto(doc, visaoForcada) {
      const V = window.OrionViabilidadeCalc;
      if (!V || !this.vvTaxas) return null;
      const visao = visaoForcada || this.vvVisao || "consolidado";
      const k = doc._id + "|" + (doc.versao || 0) + "|" + (doc.atualizado_em || "") + "|" + visao + (visao === "mldu" ? "|" + this.mlduSig() : "");
      if (this.vvMemo[k]) return this.vvMemo[k];
      const fases = this.vvFases(doc);
      const rs = this.vvFluxos(doc, visao);
      const S = (c) => rs.reduce((s, r) => s + (r.monthly_cashflow || []).reduce((x, m) => x + (Number(m[c]) || 0), 0), 0);
      const obras = S("Obras"), desp = S("Despesas");
      const cat = {
        receita: S("Receitas"), impostos: S("Impostos"), terreno: S("Terreno") + S("Obras_Aq"), projetos: S("Obras_Proj"), obras: S("Obras_Custo"), adm_obra: S("Obras_Adm"),
        custo_extra_obra: obras - S("Obras_Custo") - S("Obras_Proj") - S("Obras_Aq") - S("Obras_Adm"),
        marketing: S("Despesas_Mkt"), comercial: S("Despesas_Com"), administrativas: S("Despesas_Adm"), despesas_extras: desp - S("Despesas_Mkt") - S("Despesas_Com") - S("Despesas_Adm"),
        funding: S("Funding_Despesas") - S("Funding_Amortizacao")
      };
      cat.lucro = cat.receita - cat.impostos - obras - S("Terreno") - desp - cat.funding;
      const n = Math.max(0, ...rs.map((r) => (r.monthly_cashflow || []).length));
      const fluxo = [];
      for (let i = 0; i < n; i++) fluxo.push(rs.reduce((s, r) => s + (((r.monthly_cashflow || [])[i] || {}).Fluxo_de_Caixa || 0), 0));
      const ind = visao !== "consolidado" ? this.vvIndFluxo(fluxo, doc, S("Receitas")) : rs.length === 1 ? rs[0].indicators : V.consolidar(rs, (doc.taxa_desconto_vpl || 12) / 100);
      const vgvVend = [];
      for (let i = 0; i < n; i++) vgvVend.push(rs.reduce((s2, r) => s2 + ((((r.monthly_cashflow || [])[i] || {}).VGV_Vendido) || 0), 0));
      const pd = fases.map((f) => f.physical_data || {});
      const vgvTotal = fases.reduce((s2, f) => s2 + (Number((f.revenue || {}).vgv_total) || 0), 0);
      const lotes = pd.reduce((s2, x) => s2 + (Number(x.qtde_lotes_residenciais) || 0) + (Number(x.qtde_lotes_comerciais) || 0) + (Number(x.qtde_lotes_mistos) || 0), 0);
      // planos: % do VGV em curto (até 48x) e longo, pelas condições de pagamento da viabilidade
      let curto = 0, longo = 0;
      fases.forEach((f) => {
        let cj = (f.revenue || {}).condicoes_pagamento_json;
        try { if (typeof cj === "string") cj = JSON.parse(cj); } catch (e) { cj = null; }
        const ativo = (f.revenue || {}).plano_ativo;
        const pl = Array.isArray(cj) ? (cj.find((x) => x && x.nome === ativo) || cj[0]) : null;
        ((pl && pl.condicoes) || []).forEach((c) => { const nParc = /vista/i.test(String(c.nome || "")) ? 0 : Number(String(c.nome || "").replace(/\D/g, "")) || 0; if (nParc <= 48) curto += Number(c.perc) || 0; else longo += Number(c.perc) || 0; });
      });
      return (this.vvMemo[k] = { cat, fluxo, ind, vgvVend, vgvTotal, lotes, planos: curto + longo > 0 ? { curto: (curto / (curto + longo)) * 100, longo: (longo / (curto + longo)) * 100 } : null });
    },
    /** TIR anual em % a partir da mensal; null quando não existe ou passa de 10.000% a.a. (quem quase não investe, ex.: parceiro do Jardim dos Ipês III: a tela mostra "–"). 22/12/2026, pedido do Marcelo. */
    tirLegivel(tirM) {
      if (tirM == null || !isFinite(tirM) || tirM <= -1) return null;
      const a = (Math.pow(1 + tirM, 12) - 1) * 100;
      return a > 10000 ? null : a;
    },
    /** Indicadores de um fluxo mensal da viabilidade (mesmas contas do cálculo da viabilidade), para as visões empreendedor e parceiro. */
    vvIndFluxo(cf, doc, receita) {
      const V = window.OrionViabilidadeCalc;
      const tma = (Number(doc.taxa_desconto_vpl) || 12) / 100, tm = Math.pow(1 + tma, 1 / 12) - 1;
      let tirM = V.irr ? V.irr(cf) : null, tirA = null;
      tirA = this.tirLegivel(tirM); if (tirA == null) tirM = null;
      let mtirM = 0, mtirA = 0; const mv = V.mirr ? V.mirr(cf, tm, tm) : null;
      if (mv && !isNaN(mv)) { mtirA = (Math.pow(1 + mv, 12) - 1) * 100; mtirM = mv * 100; }
      let acc = 0, mn = cf.length ? cf[0] : 0, idx = 0; const acum = cf.map((v) => (acc += v));
      acum.forEach((v, i) => { if (v < mn) { mn = v; idx = i; } });
      const expo = Math.min(0, mn), periodo = cf.length ? idx + 1 : 0;
      let payback = null; for (let j = Math.max(0, periodo - 1); j < cf.length; j++) if (acum[j] >= -0.005) { payback = j + 1; break; } // 22/12/2026: meio centavo de folga; com o repasse retido o acumulado para em zero e o % da MLDU deixa resíduo
      return { tir_am: tirM != null ? tirM * 100 : null, tir_aa: tirA, mtir_am: mtirM, mtir_aa: mtirA, exposicao_maxima: expo, periodo_exposicao: periodo, payback, vida: cf.length,
        expo_vgv: receita > 0 ? (Math.abs(expo) / receita) * 100 : 0, vpl: V.npv ? V.npv(tm, cf) / (doc.vpl_desconta_mes1 ? 1 + tm : 1) : null };
    },
    /** Acompanhamento (com projeção) na visão de parceria escolhida (visaoForcada para a parte de vendas, sempre consolidada): os mesmos totais por categoria. */
    vvAcomp(item, visaoForcada) {
      const visao = visaoForcada || this.vvVisao || "consolidado";
      // a viabilidade é 100% do empreendimento (a parte do parceiro é divisão de lucro): compara sem os repasses ao parceiro
      const acts = this.actsDe(item, visao, false, { semRepasse: true });
      if (!acts) return null;
      const comRep = visao === "consolidado" ? this.actsDe(item, "consolidado", false) || [] : [];
      const ehRep = (r) => r && r.tipo === "OUTCOME" && (r.gid === "g_04_01" || String(r.grupo || "").toUpperCase() === "REPASSES TERRENISTAS");
      let repPago = 0, repProj = 0;
      comRep.forEach((a) => { const e = a._entrada || {}; (e.real || []).forEach((r) => { if (ehRep(r)) repPago += Math.abs(Number(r.valor) || 0); }); (e.previsto || []).forEach((r) => { if (ehRep(r)) repProj += Math.abs(Number(r.valor) || 0); }); });
      const vendAno = {};
      acts.forEach((a) => ((a._entrada || {}).vendas || []).forEach((v) => { const ano = String(v.mes || "").slice(0, 4); if (/^\d{4}$/.test(ano)) vendAno[ano] = (vendAno[ano] || 0) + (Number(v.valor) || 0); }));
      const s = (k) => acts.reduce((x, a) => x + (Number(a[k]) || 0), 0);
      const det = this.C().detalheGrupo(acts, this.tmaDe(item.membros.map((m) => m.cc)));
      return { det, cat: { receita: s("receita_bruta"), impostos: s("impostos"), terreno: s("terreno"), projetos: s("projetos"), obras: s("obras"), adm_obra: s("adm_obra"), custo_extra_obra: s("custo_extra_obra"),
        marketing: s("marketing"), comercial: s("comercial"), administrativas: s("administrativas"), despesas_extras: s("despesas_extras"), funding: s("funding"), lucro: s("lucro_liq_operacional") },
        repasse: { pago: repPago, projetado: repProj }, vendAno };
    },
    vvFarol(n, ref, tipo) {
      const C = window.OrionOrcamentoCalc;
      if (!C || !C.semaforo) return "";
      const s = C.semaforo(Math.round(n * 100), Math.round(ref * 100), tipo);
      const cores = { azul: "#0ea5e9", cinza: "#cbd5e1", verde: "#10b981", amarelo: "#fbbf24", vermelho: "#ef4444" };
      return `<span title="${this.esc(s.titulo)}" style="display:inline-block;width:9px;height:9px;border-radius:50%;background:${cores[s.cor]};margin-right:6px;vertical-align:middle"></span>`;
    },

    /* ---------- vínculo ---------- */
    vvEscolher(id) { this.vvEscolha = id; this.vvMsg = ""; },
    /** Vai ao bloco: abre o empreendimento (o atual ou o primeiro da lista) e rola até "Viabilidade × realizado". */
    irViab() { this.abrirTelaVV(); },
    /** Aba Viabilidade × realizado: o empreendimento aberto (ou o último escolhido; senão o primeiro com viabilidade ligada). */
    /** 16/12/2026 (pedido do Marcelo): a aba só lista as obras com viabilidade aprovada ligada (a ligação fica na capa da viabilidade, campo "Obra vinculada"). */
    vvObrasLigadas() { return this.linhasLista().filter((r) => r.tipo === "obra" && this.vvDaObra(r)); },
    abrirTelaVV(id) {
      const l = this.vvObrasLigadas();
      const alvo = (id && l.some((r) => r.id === id) ? id : null) || (this.aberto && l.some((r) => r.id === this.aberto) ? this.aberto : null) || (this.vvItem && l.some((r) => r.id === this.vvItem) ? this.vvItem : null)
        || ((l[0] || {}).id);
      this.telaVV = true; this.vvItem = alvo || null; this.vvAberto = true; this.aberto = null; this.comoLemos = false;
      if (["empreendedor", "parceiro", "mldu"].indexOf(this.vvVisao) < 0) this.vvVisao = "empreendedor";
      this.render(); window.scrollTo(0, 0);
      if (typeof this.garantirParcerias === "function") Promise.resolve(this.garantirParcerias()).then(() => { if (this.telaVV) this.render(); }).catch(() => {});
    },
    htmlTelaVV() {
      const l = this.vvObrasLigadas().sort((x, y) => String(x.nome || "").localeCompare(String(y.nome || ""), "pt-BR", { sensitivity: "base" }));
      const item = l.find((r) => r.id === this.vvItem);
      // 07/12/2026: mesma barra da aba Empreendimentos (só o nome do empreendimento, sem o código interno da obra)
      const sel = window.MlSelectUnico ? MlSelectUnico.html({ id: "oob-vv-emp", label: "Selecione o empreendimento", items: l.map((r) => ({ id: r.id, label: r.nome })), selectedId: this.vvItem || "", largura: "340px", semId: true, placeholder: "Digite o nome ou escolha na lista..." }) : "";
      const visSel = window.OrionFiltros.campo("Visão de parceria", `<select class="idx-select" onchange="OrionObrasApp.setVvVisao(this.value)">${this.opcoesVisao(this.vvVisao || "empreendedor")}</select>`);
      const barra = `<div class="oac-nao-imprime">${window.OrionFiltros.grade([{ campos: [`<div class="ofg-f ofg-span2">${sel}</div>`, visSel] }],
          `${item ? `<button type="button" class="btn oac-out" onclick="OrionObrasApp.abrir('${this.esc(item.id)}')">Abrir em Empreendimentos</button>` : ""}
            <button type="button" class="btn btn-primary" onclick="window.print()">⬇ Exportar</button>`, { acaoCls: "ofg-acao3" })}</div>`;
      if (!l.length) return barra + `<div class="oac-card" style="padding:24px;text-align:center;color:#64748b">Nenhuma obra tem viabilidade aprovada ligada. Para ligar, abra a viabilidade e escolha a obra no campo "Obra vinculada".</div>`;
      if (!item) return barra + `<div class="oac-card" style="padding:24px;text-align:center;color:#64748b">Escolha um empreendimento.</div>`;
      return barra + this.htmlViabRealizado(item);
    },
    /**
     * Unidades vendidas por mês na viabilidade (índice 0 = mês 1), somando as fases: cada condição de pagamento do plano ativo
     * tem a sua curva (em lotes quando is_raw_lots; senão em % dos lotes da condição); sem curva própria, usa a velocidade de
     * vendas da fase. A curva da condição começa no mês de início da velocidade de vendas (mesma regra do cálculo).
     */
    vvUnidadesViab(doc) {
      const out = {};
      const js = (x) => { try { return typeof x === "string" ? JSON.parse(x) : x; } catch (e) { return null; } };
      this.vvFases(doc).forEach((f) => {
        const rv = f.revenue || {}, pd = f.physical_data || {};
        const lotes = (Number(pd.qtde_lotes_residenciais) || 0) + (Number(pd.qtde_lotes_comerciais) || 0) + (Number(pd.qtde_lotes_mistos) || 0);
        const vel = js(rv.velocidade_vendas_json) || {}, velOff = Math.max(1, Number(vel.mes_inicio) || 1);
        const cj = js(rv.condicoes_pagamento_json);
        const pl = Array.isArray(cj) ? (cj.find((x) => x && x.nome === rv.plano_ativo) || cj[0]) : null;
        const conds = (pl && pl.condicoes) || [];
        const somaPerc = conds.reduce((s2, c) => s2 + (Number(c.perc) || 0), 0) || 100;
        const por = (curva, off, mult) => (curva.meses || []).forEach((v, i) => { const m = off - 1 + i; out[m] = (out[m] || 0) + (Number(v) || 0) * mult; });
        if (!conds.length && Array.isArray(vel.meses)) { const tv = vel.meses.reduce((s2, v) => s2 + (Number(v) || 0), 0) || 1; por(vel, velOff, vel.is_raw_lots ? 1 : lotes / tv); return; }
        conds.forEach((c) => {
          const cv = js(c.curve_json), lotesCond = lotes * ((Number(c.perc) || 0) / somaPerc);
          if (cv && Array.isArray(cv.meses) && cv.meses.some((v) => Number(v) > 0)) {
            const off = velOff + Math.max(0, (Number(cv.mes_inicio) || 1) - 1), tv = cv.meses.reduce((s2, v) => s2 + (Number(v) || 0), 0) || 1;
            por(cv, off, cv.is_raw_lots ? 1 : lotesCond / tv);
          } else if (Array.isArray(vel.meses)) {
            const tv = vel.meses.reduce((s2, v) => s2 + (Number(v) || 0), 0) || 1;
            por(vel, velOff, lotesCond / tv);
          }
        });
      });
      return out;
    },
    /** Gráfico de linhas simples em SVG: rótulos no eixo x, séries { nome, cor, tracejada, vals }, fmt para o eixo y e a dica. */
    vvLinhas(rotulos, series, fmt, passoRot) {
      if (rotulos.length < 2) return "";
      const W = 720, H = 220, pl = 56, pr = 12, pt = 12, pb = 28;
      const todos = [].concat(...series.map((x) => x.vals), [0]), mn = Math.min(...todos), mx = Math.max(...todos), amp = mx - mn || 1;
      const x = (i) => pl + (i * (W - pl - pr)) / (rotulos.length - 1), y = (v) => pt + ((mx - v) * (H - pt - pb)) / amp;
      const passo = passoRot || Math.max(1, Math.ceil(rotulos.length / 12));
      return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;max-height:260px" role="img">
        ${[mn, (mn + mx) / 2, mx].map((t) => `<line x1="${pl}" x2="${W - pr}" y1="${y(t).toFixed(1)}" y2="${y(t).toFixed(1)}" stroke="#e2e8f0"/><text x="${pl - 6}" y="${(y(t) + 4).toFixed(1)}" font-size="10" text-anchor="end" fill="#64748b">${fmt(t)}</text>`).join("")}
        ${rotulos.map((a, i) => (i % passo === 0 ? `<text x="${x(i).toFixed(1)}" y="${H - 8}" font-size="10" text-anchor="middle" fill="#64748b">${a}</text>` : "")).join("")}
        ${series.map((sr) => `<polyline fill="none" stroke="${sr.cor}" stroke-width="2.5" ${sr.tracejada ? 'stroke-dasharray="6 4"' : ""} points="${sr.vals.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ")}"/>` + sr.vals.map((v, i) => `<circle cx="${x(i).toFixed(1)}" cy="${y(v).toFixed(1)}" r="2.5" fill="${sr.cor}"><title>${rotulos[i]} · ${sr.nome}: ${fmt(v)}</title></circle>`).join("")).join("")}</svg>
        <div style="display:flex;gap:16px;font-size:0.72rem;color:#475569;margin-top:2px">${series.map((sr) => `<span><span style="display:inline-block;width:18px;border-top:2.5px ${sr.tracejada ? "dashed" : "solid"} ${sr.cor};vertical-align:middle;margin-right:6px"></span>${sr.nome}</span>`).join("")}</div>`;
    },
    /**
     * Curva de vendas (07/12/2026: dois painéis com os mesmos meses): em cima as linhas do % das unidades vendidas acumulado
     * (régua 0–100%), embaixo as barras com as unidades vendidas no mês (régua própria, em unidades). Linha "hoje" no mês atual,
     * meses futuros sombreados e o destaque Sienge × viabilidade em hoje. Todos os números ficam escritos no gráfico.
     * unA/pctA = null nos meses depois de hoje.
     */
    vvCurvaVendas(rot, unV, unA, pctV, pctA) {
      const n = rot.length; if (n < 2) return "";
      const W = 1400, pl = 48, pr = 20, larg = (W - pl - pr) / n;
      const t1 = 34, h1 = 200, t2 = t1 + h1 + 34, h2 = 130, H = t2 + h2 + 26; // painel do % e painel das unidades
      const xm = (i) => pl + larg * (i + 0.5), yP = (v) => t1 + ((100 - Math.min(100, Math.max(0, v))) * h1) / 100;
      const maxU0 = Math.max(1, ...unV, ...unA.map((v) => v || 0)), pas = maxU0 <= 10 ? 2 : maxU0 <= 50 ? 10 : maxU0 <= 100 ? 25 : maxU0 <= 250 ? 50 : 100;
      const maxU = Math.ceil(maxU0 / pas) * pas, yU = (v) => t2 + h2 - (Math.max(0, v) * h2) / maxU;
      const bw = Math.max(4, Math.min(18, larg * 0.36));
      const fmtU = (v) => Math.round(v).toLocaleString("pt-BR"), fs = n > 40 ? 9 : 11;
      const hoje = pctA.reduce((u, v, i) => (v != null ? i : u), -1);
      let svg = `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block" role="img" aria-label="Curva de vendas">`;
      // meses futuros sombreados e linha "hoje" nos dois painéis
      if (hoje >= 0 && hoje < n - 1) svg += `<rect x="${(pl + larg * (hoje + 1)).toFixed(1)}" y="${t1 - 6}" width="${(W - pr - pl - larg * (hoje + 1)).toFixed(1)}" height="${t2 + h2 - t1 + 6}" fill="#f8fafc"/>`;
      // painel 1: % acumulado
      svg += `<text x="${pl}" y="${t1 - 16}" font-size="12" font-weight="700" fill="#105436">% das unidades vendidas (acumulado)</text>`;
      [0, 25, 50, 75, 100].forEach((t) => { svg += `<line x1="${pl}" x2="${W - pr}" y1="${yP(t).toFixed(1)}" y2="${yP(t).toFixed(1)}" stroke="#e5ebe8"/><text x="${pl - 6}" y="${(yP(t) + 4).toFixed(1)}" font-size="11" text-anchor="end" fill="#94a3b8">${t}%</text>`; });
      // painel 2: unidades no mês
      svg += `<text x="${pl}" y="${t2 - 16}" font-size="12" font-weight="700" fill="#105436">Unidades vendidas no mês</text>`;
      [0, maxU / 2, maxU].forEach((t) => { svg += `<line x1="${pl}" x2="${W - pr}" y1="${yU(t).toFixed(1)}" y2="${yU(t).toFixed(1)}" stroke="#e5ebe8"/><text x="${pl - 6}" y="${(yU(t) + 4).toFixed(1)}" font-size="11" text-anchor="end" fill="#94a3b8">${fmtU(t)}</text>`; });
      if (hoje >= 0) {
        const xh = (pl + larg * (hoje + 1)).toFixed(1);
        svg += `<line x1="${xh}" x2="${xh}" y1="${t1 - 6}" y2="${t2 + h2}" stroke="#64748b" stroke-dasharray="3 3"/><text x="${(+xh + 4).toFixed(1)}" y="${t1 + 4}" font-size="11" fill="#64748b">hoje</text>`;
      }
      const passo = n <= 30 ? 1 : Math.ceil(n / 24);
      for (let i = 0; i < n; i++) {
        const v = unV[i] || 0, a = unA[i];
        if (v > 0) { const y0 = yU(v); svg += `<rect x="${(xm(i) - bw - 1).toFixed(1)}" y="${y0.toFixed(1)}" width="${bw}" height="${(t2 + h2 - y0).toFixed(1)}" fill="#fdba74" rx="1.5"><title>${rot[i]} · viabilidade: ${fmtU(v)} un.</title></rect><text x="${(xm(i) - bw / 2 - 1).toFixed(1)}" y="${(y0 - 4).toFixed(1)}" font-size="${fs - 1}" text-anchor="middle" fill="#c2410c">${fmtU(v)}</text>`; }
        if (a != null && a !== 0) { const y0 = yU(a); svg += `<rect x="${(xm(i) + 1).toFixed(1)}" y="${y0.toFixed(1)}" width="${bw}" height="${(t2 + h2 - y0).toFixed(1)}" fill="#1b8253" rx="1.5"><title>${rot[i]} · Sienge: ${a} un. (vendas − distratos)</title></rect><text x="${(xm(i) + bw / 2 + 1).toFixed(1)}" y="${(y0 - 4).toFixed(1)}" font-size="${fs - 1}" text-anchor="middle" fill="#105436" font-weight="700">${a}</text>`; }
        if (i % passo === 0) svg += `<text x="${xm(i).toFixed(1)}" y="${H - 6}" font-size="11" text-anchor="middle" fill="#64748b">${rot[i]}</text>`;
      }
      const linha = (arr, cor, tr) => { const pts = arr.map((v, i) => (v == null ? null : `${xm(i).toFixed(1)},${yP(v).toFixed(1)}`)).filter(Boolean); return pts.length > 1 ? `<polyline fill="none" stroke="${cor}" stroke-width="2.5" ${tr ? 'stroke-dasharray="7 5"' : ""} points="${pts.join(" ")}"/>` : ""; };
      svg += linha(pctV, "#f37021", true) + linha(pctA, "#105436", false);
      // todos os % escritos: Sienge acima da linha, viabilidade abaixo
      const rotulos = (arr, cor, acima) => arr.map((v, i) => (v == null ? "" : `<circle cx="${xm(i).toFixed(1)}" cy="${yP(v).toFixed(1)}" r="3" fill="${cor}"><title>${rot[i]}: ${Math.round(v)}% das unidades vendidas</title></circle><text x="${xm(i).toFixed(1)}" y="${(yP(v) + (acima ? -8 : 15)).toFixed(1)}" font-size="${fs}" font-weight="700" text-anchor="middle" fill="${cor}">${Math.round(v)}%</text>`)).join("");
      svg += rotulos(pctV, "#c2410c", false) + rotulos(pctA, "#105436", true);
      // destaque em hoje
      if (hoje >= 0 && pctV[hoje] != null) {
        const dif = Math.round(pctA[hoje]) - Math.round(pctV[hoje]);
        const txt = `Hoje (${rot[hoje]}): Sienge ${Math.round(pctA[hoje])}% × viabilidade ${Math.round(pctV[hoje])}% · ${dif === 0 ? "em linha" : `${Math.abs(dif)} pontos ${dif > 0 ? "à frente" : "atrás"}`}`;
        svg += `<text x="${W - pr}" y="${t1 - 16}" font-size="12" font-weight="700" text-anchor="end" fill="${dif < 0 ? "#b91c1c" : "#105436"}">${txt}</text>`;
      }
      svg += "</svg>";
      return svg + `<div style="display:flex;justify-content:center;gap:16px;flex-wrap:wrap;font-size:0.72rem;color:#475569;margin-top:6px">
        <span><span style="display:inline-block;width:18px;border-top:2.5px dashed #f37021;vertical-align:middle;margin-right:6px"></span>Viabilidade: % das unidades vendidas (acumulado)</span>
        <span><span style="display:inline-block;width:18px;border-top:2.5px solid #105436;vertical-align:middle;margin-right:6px"></span>Sienge: % das unidades vendidas (acumulado)</span>
        <span><span style="display:inline-block;width:10px;height:10px;background:#fdba74;vertical-align:middle;margin-right:6px"></span>Viabilidade: unidades no mês (curva de vendas)</span>
        <span><span style="display:inline-block;width:10px;height:10px;background:#1b8253;vertical-align:middle;margin-right:6px"></span>Sienge: unidades no mês (vendas − distratos)</span>
        <span><span style="display:inline-block;width:14px;height:10px;background:#f1f5f9;border:1px solid #e2e8f0;vertical-align:middle;margin-right:6px"></span>meses futuros (só projeção)</span></div>`;
    },
    /** Gráfico das duas curvas de caixa acumulado por ano (viabilidade × acompanhamento), em SVG simples. */
    vvGrafico(anos, acV, acA) {
      if (anos.length < 2) return "";
      const W = 1400, H = 400, pl = 80, pr = 34, pt = 30, pb = 54; // 07/12/2026: largura toda do cartão e mais altura
      const todos = acV.concat(acA, [0]), mn = Math.min(...todos), mx = Math.max(...todos), amp = mx - mn || 1;
      const x = (i) => pl + (i * (W - pl - pr)) / (anos.length - 1), y = (v) => pt + ((mx - v) * (H - pt - pb)) / amp;
      const linha = (arr, cor, tr) => `<polyline fill="none" stroke="${cor}" stroke-width="2.5" ${tr ? 'stroke-dasharray="6 4"' : ""} points="${arr.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ")}"/>` + arr.map((v, i) => `<circle cx="${x(i).toFixed(1)}" cy="${y(v).toFixed(1)}" r="4" fill="${cor}"><title>${anos[i]}: ${this.R$(v)}</title></circle>`).join("");
      const mi = (v) => (Math.abs(v) >= 1e6 ? (v / 1e6).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + " mi" : Math.round(v / 1e3).toLocaleString("pt-BR") + " mil");
      const ticks = [mn, (mn + mx) / 2, mx];
      // 07/12/2026: valor escrito em cada ano (R$ milhões, 1 casa); a linha de cima leva o número acima do ponto e a de baixo, abaixo (iguais: um número só)
      const rotulos = anos.map((a, i) => {
        const v = acV[i], ac = acA[i], mm = (n) => (n / 1e6).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }).replace(/^-0,0$/, "0,0"), tv = mm(v), ta = mm(ac);
        const tx = (val, txt, cor, acima) => `<text x="${x(i).toFixed(1)}" y="${(y(val) + (acima ? -9 : 17)).toFixed(1)}" font-size="${anos.length > 24 ? 10.5 : 12}" font-weight="700" text-anchor="middle" fill="${cor}" stroke="#fff" stroke-width="3" paint-order="stroke">${txt}</text>`;
        if (tv === ta) return tx(Math.max(v, ac), ta, "#475569", true);
        return ac >= v ? tx(ac, ta, "#105436", true) + tx(v, tv, "#c2410c", false) : tx(v, tv, "#c2410c", true) + tx(ac, ta, "#105436", false);
      }).join("");
      return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block" role="img" aria-label="Caixa acumulado por ano">
        ${ticks.map((t) => `<line x1="${pl}" x2="${W - pr}" y1="${y(t).toFixed(1)}" y2="${y(t).toFixed(1)}" stroke="#e2e8f0"/><text x="${pl - 6}" y="${(y(t) + 4).toFixed(1)}" font-size="12" text-anchor="end" fill="#64748b">${mi(t)}</text>`).join("")}
        <line x1="${pl}" x2="${W - pr}" y1="${y(0).toFixed(1)}" y2="${y(0).toFixed(1)}" stroke="#94a3b8"/>
        ${anos.map((a, i) => (anos.length <= 30 || i % 2 === 0 ? `<text x="${x(i).toFixed(1)}" y="${H - 10}" font-size="12" text-anchor="middle" fill="#64748b">${a}</text>` : "")).join("")}
        ${linha(acV, "#f37021", true)}${linha(acA, "#105436", false)}${rotulos}</svg>
        <div style="display:flex;justify-content:center;gap:16px;flex-wrap:wrap;font-size:0.72rem;color:#475569;margin-top:6px"><span><span style="display:inline-block;width:18px;border-top:2.5px dashed #f37021;vertical-align:middle;margin-right:6px"></span>Viabilidade (acumulado)</span><span><span style="display:inline-block;width:18px;border-top:2.5px solid #105436;vertical-align:middle;margin-right:6px"></span>Acompanhamento (acumulado)</span><span>valores em R$ milhões</span></div>`;
    },
    /** Tira o vínculo: apaga o centro de custo da obra em todas as versões do projeto que estão ligadas (obra_cc e obra_cc_nome ficam vazios). */
    async vvDesvincular(id) {
      const doc = this.vvLista().find((d) => d._id === id);
      if (!doc || !this.vvPodeVincular()) return;
      const raiz = doc.versao_de || doc._id;
      const ligadas = this.vvLista().filter((d) => (d.versao_de || d._id) === raiz && d.obra_cc);
      if (!ligadas.length) return;
      const cc = ligadas[0].obra_cc;
      if (!window.confirm(`Tirar o vínculo do projeto ${doc.project_name} com o centro ${cc}? A comparação deixa de aparecer nesta obra até vincular de novo.`)) return;
      const fx = window.OrionBanco;
      this.vvGravando = true; this.render();
      try {
        for (const d of ligadas) {
          const ref = fx.doc(window.OrionBanco.db, "orion_viabilidades", d._id);
          await fx.runTransaction(window.OrionBanco.db, async (tx) => {
            const s2 = await tx.get(ref);
            if (!s2.exists()) throw new Error("Viabilidade não encontrada.");
            const atual = s2.data();
            tx.set(ref, Object.assign({}, atual, { obra_cc: "", obra_cc_nome: "", versao: (Number(atual.versao) || 0) + 1, atualizado_por: window.OrionStore ? window.OrionStore.usuario() : "", atualizado_em: new Date().toISOString() }));
          });
          d.obra_cc = ""; d.obra_cc_nome = "";
        }
        this.vvEscolha = ""; this.vvMsg = `Vínculo do projeto ${doc.project_name} com o centro ${cc} retirado.`;
      } catch (e) { this.vvMsg = "Não consegui gravar: " + (e.message || e); }
      this.vvGravando = false; this.render();
    },
    async vvVincular(item) {
      const id = this.vvEscolha;
      const doc = this.vvLista().find((d) => d._id === id);
      if (!doc || !this.vvPodeVincular()) return;
      const cc = String((item.membros[0] || {}).cc || "");
      const nome = (item.membros[0] || {}).nome || item.nome;
      if (doc.obra_cc && String(doc.obra_cc) !== cc && !window.confirm(`A viabilidade ${doc.project_name} já está ligada ao centro ${doc.obra_cc}. Trocar para ${cc}?`)) return;
      const fx = window.OrionBanco;
      this.vvGravando = true; this.render();
      try {
        const ref = fx.doc(window.OrionBanco.db, "orion_viabilidades", doc._id);
        await fx.runTransaction(window.OrionBanco.db, async (tx) => {
          const s = await tx.get(ref);
          if (!s.exists()) throw new Error("Viabilidade não encontrada.");
          const atual = s.data();
          tx.set(ref, Object.assign({}, atual, { obra_cc: cc, obra_cc_nome: nome, versao: (Number(atual.versao) || 0) + 1, atualizado_por: window.OrionStore ? window.OrionStore.usuario() : "", atualizado_em: new Date().toISOString() }));
        });
        doc.obra_cc = cc; doc.obra_cc_nome = nome;
        this.vvMsg = `Viabilidade ${doc.project_name} ligada ao centro ${cc}.`;
      } catch (e) { this.vvMsg = "Não consegui gravar: " + (e.message || e); }
      this.vvGravando = false; this.render();
    },

    /* ---------- bloco ---------- */
    htmlViabRealizado(item) {
      const VA = window.OrionViabilidadesApp;
      if (VA && !VA.lista && typeof VA.carregar === "function" && !this._vvCarregandoViab) { this._vvCarregandoViab = true; Promise.resolve(VA.carregar()).then(() => this.render()).catch(() => {}); }
      if (!this.vvTaxas) this.vvLerTaxas();
      const titulo = `<h3 style="display:flex;align-items:center;gap:10px;cursor:pointer" onclick="OrionObrasApp.vvAberto=!OrionObrasApp.vvAberto;OrionObrasApp.render()">${this.vvAberto ? "▾" : "▸"} Viabilidade × realizado <span style="font-size:0.7rem;font-weight:600;color:#6b8474;text-transform:none;letter-spacing:0">o que a viabilidade aprovada previu × o caixa do Acompanhamento (realizado + em aberto + projeção)</span></h3>`;
      if (!this.vvAberto) return `<div id="oob-vv" class="oac-card oac-nao-imprime" style="overflow:visible;margin-top:16px">${titulo}</div>`;
      const doc = this.vvDaObra(item);
      if (!doc) {
        const lista = this.vvLista().filter((d) => d.status === "Aprovado").sort((a, b) => String(a.project_name).localeCompare(String(b.project_name), "pt-BR"));
        const sel = window.MlSelectUnico && lista.length ? MlSelectUnico.html({ id: "oob-vv-sel", label: "Viabilidade aprovada", items: lista.map((d) => ({ id: d._id, label: `${d.project_name}${d.city ? " · " + d.city : ""}${d.obra_cc ? " (ligada ao centro " + d.obra_cc + ")" : ""}` })), selectedId: this.vvEscolha, semId: true, placeholder: "Digite o nome da viabilidade..." }) : "";
        return `<div id="oob-vv" class="oac-card" style="overflow:visible;margin-top:16px;scroll-margin-top:16px">${titulo}<div style="padding:14px 16px;font-size:0.82rem;color:#4a6355">
            <p style="margin:0 0 10px">Nenhuma viabilidade <b>aprovada</b> está ligada aos centros desta obra (${item.membros.map((m) => this.esc(m.cc)).join(", ")}). ${lista.length ? "Escolha a viabilidade desta obra para comparar:" : "Não há viabilidade aprovada no Integra. Aprove a viabilidade em Viabilidade › Viabilidades para comparar aqui."}</p>
            ${lista.length && this.vvPodeVincular() ? window.OrionFiltros.grade([{ campos: [`<div class="ofg-f ofg-span3">${sel}</div>`] }], `<button type="button" class="btn btn-primary" ${this.vvGravando ? "disabled" : ""} onclick="OrionObrasApp.vvVincular(OrionObrasApp.linhasLista().find((r) => r.id === (OrionObrasApp.aberto || OrionObrasApp.vvItem)))">${this.vvGravando ? "Gravando…" : "Vincular à obra"}</button>`, { cls: "ofg-plano" }) : lista.length ? `<p style="margin:0;color:#92400e">Só quem edita viabilidades pode fazer o vínculo.</p>` : ""}
            ${this.vvMsg ? `<p style="margin:8px 0 0;color:#105436">${this.esc(this.vvMsg)}</p>` : ""}</div></div>`;
      }
      const prev = this.vvPrevisto(doc);
      const ac = this.vvAcomp(item);
      if (!ac) return `<div id="oob-vv" class="oac-card" style="overflow:visible;margin-top:16px">${titulo}<div style="padding:16px;color:#64748b;font-size:0.82rem">Viabilidade ligada: <b>${this.esc(doc.project_name)}</b>. Clique em <b>Atualizar com o Sienge</b> para ler o caixa da obra e montar a comparação.${this.vvPodeVincular() ? ` <button type="button" class="btn oac-out" style="height:30px;padding:0 10px;margin-left:8px" onclick="OrionObrasApp.vvDesvincular('${this.esc(doc._id)}')">✕ Desvincular</button>` : ""}</div></div>`;
      if (this.vvVisao === "mldu" && this.semMldu(item)) return `<div id="oob-vv" class="oac-card" style="margin-top:16px">${titulo}<div style="padding:20px;text-align:center;color:#92400e">${this.esc(this.textoMldu(item))}</div></div>`;
      if (!prev || !ac) return `<div id="oob-vv" class="oac-card" style="overflow:visible;margin-top:16px;scroll-margin-top:16px">${titulo}<div style="padding:20px;text-align:center;color:#64748b"><div class="spinner" style="margin:0 auto 8px"></div>Calculando a viabilidade…</div></div>`;
      const R = (v) => this.R$(Math.abs(v || 0) < 0.5 ? 0 : v);
      const N0 = (v) => (Math.abs(v || 0) < 0.5 ? "—" : Math.round(v).toLocaleString("pt-BR"));
      const pc = (a, b) => (Math.abs(b) > 0.5 ? (((a - b) / Math.abs(b)) * 100).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + "%" : "—");
      const linhas = [
        ["Receita bruta", "receita", "RECEITAS", 0], ["Impostos", "impostos", "DESPESAS", 1],
        ["Custo", null, null, 0], ["Terreno / aquisição de área", "terreno", "DESPESAS", 1], ["Projetos", "projetos", "DESPESAS", 1], ["Obras de infraestrutura", "obras", "DESPESAS", 1], ["Administração da obra", "adm_obra", "DESPESAS", 1], ["Custos extras de obras", "custo_extra_obra", "DESPESAS", 1],
        ["Despesas operacionais", null, null, 0], ["Marketing", "marketing", "DESPESAS", 1], ["Comercial / comissões", "comercial", "DESPESAS", 1], ["Administrativas", "administrativas", "DESPESAS", 1], ["Despesas extras", "despesas_extras", "DESPESAS", 1],
        ["Funding (juros e estruturação)", "funding", "DESPESAS", 0], ["Lucro líquido operacional", "lucro", "RECEITAS", 0]
      ];
      const somaG = (o, ks) => ks.reduce((s, k) => s + (o[k] || 0), 0);
      const grupos = { "Custo": ["terreno", "projetos", "obras", "adm_obra", "custo_extra_obra"], "Despesas operacionais": ["marketing", "comercial", "administrativas", "despesas_extras"] };
      const corpo = linhas.map(([nome, k, tipo, nivel]) => {
        const v = k ? prev.cat[k] : somaG(prev.cat, grupos[nome]), a = k ? ac.cat[k] : somaG(ac.cat, grupos[nome]), t = tipo || "DESPESAS";
        const ruim = t === "DESPESAS" ? a - v > 0.5 : v - a > 0.5;
        const forte = !k || k === "lucro" || k === "receita";
        return `<tr style="${k === "lucro" ? "background:#105436;color:#fff;font-weight:800" : forte ? "font-weight:800;background:#f7faf8" : ""}"><td style="padding-left:${10 + nivel * 18}px;${k === "lucro" ? "background:#105436;color:#fff" : ""}">${this.esc(nome)}</td>
          <td class="is-right" style="${k === "lucro" ? "background:#105436;color:#fff" : ""}">${R(v)}</td><td class="is-right" style="${k === "lucro" ? "background:#105436;color:#fff" : ""}">${R(a)}</td>
          <td class="is-right" style="${k === "lucro" ? "background:#105436;color:#fff" : ruim ? "color:#b91c1c" : ""}">${this.vvFarol(a, v, t)}${R(a - v)}</td><td class="is-right" style="${k === "lucro" ? "background:#105436;color:#fff" : ruim ? "color:#b91c1c" : ""}">${pc(a, v)}</td></tr>`;
      }).join("");
      // por ano: viabilidade alinhada ao mês 1 × fluxo do Acompanhamento
      const ini = this.vvInicio(doc);
      const porAnoV = {};
      if (/^\d{4}-\d{2}$/.test(ini)) { const [ai, mi] = ini.split("-").map(Number); prev.fluxo.forEach((v, i) => { const ano = ai + Math.floor((mi - 1 + i) / 12); porAnoV[ano] = (porAnoV[ano] || 0) + v; }); }
      const porAnoA = {};
      (ac.det.fluxo_caixa || []).forEach((r) => { porAnoA[r.Ano] = (porAnoA[r.Ano] || 0) + (r.Saldo_Mes || 0); });
      const anos = [...new Set(Object.keys(porAnoV).concat(Object.keys(porAnoA)))].sort();
      let acV = 0, acA = 0;
      const anosT = anos.map((y) => { const v = porAnoV[y] || 0, a = porAnoA[y] || 0; acV += v; acA += a; return `<tr><td style="font-weight:700">${y}</td><td class="is-right">${N0(v)}</td><td class="is-right">${N0(a)}</td><td class="is-right" style="${a - v < -0.5 ? "color:#b91c1c" : ""}">${N0(a - v)}</td><td class="is-right">${N0(acV)}</td><td class="is-right">${N0(acA)}</td></tr>`; }).join("");
      const ind = prev.ind || {}, d = ac.det;
      const P = (v) => (v == null || isNaN(v) ? "n/d" : this.P(v));
      // indicadores lado a lado (os mesmos do topo do empreendimento); a diferença em pontos percentuais, R$ ou meses
      const fN = (v) => (v == null || isNaN(v) ? null : Number(v));
      const rentV = Math.abs(prev.cat.receita || 0) > 0.5 ? (prev.cat.lucro / prev.cat.receita) * 100 : null;
      const indL = [
        ["TIR mensal", ind.tir_am, d.tir_mensal, "%", 1], ["TIR anual", ind.tir_aa, d.tir_anual, "%", 1],
        ["MTIR mensal", ind.mtir_am, d.mtir_mensal, "%", 1], ["MTIR anual", ind.mtir_aa, d.mtir_anual, "%", 1],
        ["Rentabilidade do investimento (lucro / receita)", rentV, d.rent_inv, "%", 1],
        ["Exposição máxima de caixa", ind.exposicao_maxima, d.exposicao_maxima, "R$", 1],
        ["Período de exposição (meses)", ind.periodo_exposicao, d.periodo_exposicao, "m", -1],
        ["Payback (mês do fluxo)", ind.payback, d.sem_exposicao ? null : d.payback, "m", -1],
        ["Vida (meses)", ind.vida, d.vida, "m", 0],
        ["Exposição de caixa / VGV", ind.expo_vgv, d.exposicao_caixa_vgv, "%", -1]
      ];
      const fmtI = (v, u) => (v == null ? "n/d" : u === "%" ? this.P(v) : u === "R$" ? R(v) : Math.round(v).toLocaleString("pt-BR"));
      const difI = (v, a, u) => { if (v == null || a == null) return "—"; const x = a - v; return u === "%" ? (x >= 0 ? "+" : "") + x.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + " p.p." : u === "R$" ? R(x) : (x > 0 ? "+" : "") + Math.round(x).toLocaleString("pt-BR"); };
      const indT = indL.map(([nome, v0, a0, u, bom]) => {
        const v = fN(v0), a = fN(a0);
        const pior = v != null && a != null && bom !== 0 && (bom > 0 ? a < v - 1e-9 : a > v + 1e-9);
        const melhor = v != null && a != null && bom !== 0 && (bom > 0 ? a > v + 1e-9 : a < v - 1e-9);
        const cor = pior ? "#ef4444" : melhor ? "#10b981" : "#cbd5e1";
        return `<tr><td>${this.esc(nome)}</td><td class="is-right">${fmtI(v, u)}</td><td class="is-right">${fmtI(a, u)}</td><td class="is-right" style="${pior ? "color:#b91c1c" : ""}"><span style="display:inline-block;width:9px;height:9px;border-radius:50%;background:${cor};margin-right:6px;vertical-align:middle" title="${pior ? "Pior que a viabilidade" : melhor ? "Melhor que a viabilidade" : "Igual ou sem comparação"}"></span>${difI(v, a, u)}</td></tr>`;
      }).join("");
      const kp = (t, v, a) => `<div style="border:1px solid #dfe9e3;border-radius:8px;padding:8px 10px;background:#fff"><div style="font-size:0.64rem;color:#64748b;font-weight:700;text-transform:uppercase">${t}</div><div style="font-size:0.85rem;font-weight:800;color:#1c2e24">${v} <span style="color:#94a3b8;font-weight:600">→</span> ${a}</div><div style="font-size:0.64rem;color:#64748b">viabilidade → acompanhamento</div></div>`;
      return `<div id="oob-vv" class="oac-card" style="overflow:visible;margin-top:16px;scroll-margin-top:16px">${titulo}
        <div style="display:flex;gap:12px;align-items:flex-start;padding:0 16px 6px">        <div style="flex:1;font-size:0.72rem;color:#6b8474">Viabilidade <b>${this.esc(doc.project_name)}</b> (aprovada${doc.versao_de ? ", cenário" : ""}) · ${this.vvFases(doc).length} fase(s) · mês 1 = ${ini ? this.esc(ini.split("-").reverse().join("/")) : "sem data (o por ano fica vazio)"} · ligada ao centro ${this.esc(doc.obra_cc)}. Viabilidade e acompanhamento na visão ${this.nomeVisao(this.vvVisao).de}, com a projeção do estoque.${this.vvVisao === "mldu" ? " " + this.esc(this.textoMldu(item)) : ""} Semáforo: custo acima do previsto ou receita/lucro abaixo ficam em vermelho.</div>
          ${this.vvPodeVincular() ? `<button type="button" class="btn oac-out oac-nao-imprime" style="height:32px;padding:0 12px;white-space:nowrap;flex-shrink:0" ${this.vvGravando ? "disabled" : ""} title="Tira o centro de custo da obra desta viabilidade" onclick="OrionObrasApp.vvDesvincular('${this.esc(doc._id)}')">${this.vvGravando ? "Gravando…" : "✕ Desvincular"}</button>` : ""}</div>
        ${this.vvMsg ? `<div style="padding:0 16px 6px;font-size:0.75rem;color:#105436">${this.esc(this.vvMsg)}</div>` : ""}
        <div style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;padding:6px 16px 10px">
          ${kp("Lucro", R(prev.cat.lucro), R(ac.cat.lucro))}${kp("TIR (a.a.)", P(ind.tir_aa), P(d.tir_anual))}${kp("Exposição máxima", R(ind.exposicao_maxima), R(d.exposicao_maxima))}${kp("Payback (desde o 1º mês do fluxo)", (ind.payback || "—") + "º mês", (d.payback || "—") + "º mês")}</div>
        <div style="display:grid;grid-template-columns:minmax(0,1.25fr) minmax(0,1fr);gap:16px;padding:0 16px 14px;align-items:start">
          <div><div style="font-size:0.72rem;font-weight:800;color:#105436;text-transform:uppercase;margin-bottom:4px">Por categoria (vida do empreendimento)</div>
            <div class="cc-scroll"><table class="cc-table" style="font-size:0.78rem"><colgroup><col><col style="width:120px"><col style="width:120px"><col style="width:120px"><col style="width:70px"></colgroup>
            <thead><tr><th>Categoria</th><th class="is-right">Viabilidade</th><th class="is-right">Acompanhamento</th><th class="is-right">Diferença</th><th class="is-right">%</th></tr></thead><tbody>${corpo}</tbody></table></div></div>
          <div><div style="font-size:0.72rem;font-weight:800;color:#105436;text-transform:uppercase;margin-bottom:4px">Fluxo de caixa por ano <span style="font-weight:600;color:#6b8474;text-transform:none">(R$)</span></div>
            <div class="cc-scroll" style="max-height:420px"><table class="cc-table" style="font-size:0.78rem"><thead><tr><th>Ano</th><th class="is-right">Viabilidade</th><th class="is-right">Acompanh.</th><th class="is-right">Diferença</th><th class="is-right">Acum. viab.</th><th class="is-right">Acum. acomp.</th></tr></thead>
            <tbody>${anosT || `<tr><td colspan="6" style="text-align:center;padding:14px">Sem mês 1 na viabilidade.</td></tr>`}${anos.length ? `<tr class="oob-total"><td>Total</td><td class="is-right">${N0(acV)}</td><td class="is-right">${N0(acA)}</td><td class="is-right">${N0(acA - acV)}</td><td></td><td></td></tr>` : ""}</tbody></table></div></div></div>
        <div style="padding:0 16px 16px"><div style="font-size:0.72rem;font-weight:800;color:#105436;text-transform:uppercase;margin-bottom:4px">Indicadores <span style="font-weight:600;color:#6b8474;text-transform:none">(viabilidade aprovada × acompanhamento com projeção, na visão ${this.nomeVisao(this.vvVisao).de}; verde melhor, vermelho pior que a viabilidade)</span></div>
          <div class="cc-scroll"><table class="cc-table" style="font-size:0.78rem"><colgroup><col><col style="width:150px"><col style="width:150px"><col style="width:160px"></colgroup>
          <thead><tr><th>Indicador</th><th class="is-right">Viabilidade</th><th class="is-right">Acompanhamento</th><th class="is-right">Diferença</th></tr></thead><tbody>${indT}</tbody></table></div>
          <div style="font-size:0.68rem;color:#6b8474;margin-top:4px">Payback, período de exposição e vida contam meses a partir do mês 1 de cada fluxo (viabilidade: mês 1 = ${ini ? this.esc(ini.split("-").reverse().join("/")) : "sem data"}; acompanhamento: primeiro mês com movimento — realizado, em aberto ou projeção).</div></div></div>`;
    }
  });

  // aba própria: nota dos repasses no topo; depois do bloco, Vendas (viabilidade × Sienge) e o gráfico do caixa acumulado
  const vvOrig = A.htmlViabRealizado;
  A.htmlViabRealizado = function (item) {
    const h = vvOrig.call(this, item);
    try {
      // vendas (VGV e unidades) ficam sempre na visão consolidada; o caixa acumulado segue o filtro de visão de parceria
      const doc = this.vvDaObra(item), prevV = doc && this.vvPrevisto(doc), prev = doc && this.vvPrevisto(doc, "consolidado"), acV = doc && this.vvAcomp(item), ac = doc && this.vvAcomp(item, "consolidado");
      if (!doc || !prev || !prevV || !ac || !acV) return h;
      const R = (v) => this.R$(Math.abs(v || 0) < 0.5 ? 0 : v);
      const P1 = (v) => (v == null || isNaN(v) ? "—" : Number(v).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + "%");
      const rep = ac.repasse || { pago: 0, projetado: 0 };
      const notaRep = (this.vvVisao || "consolidado") === "consolidado" && rep.pago + rep.projetado > 0.5 ? `<div class="oac-card" style="padding:10px 16px;margin-bottom:12px;font-size:0.78rem;color:#4a6355;background:#f7faf8">A viabilidade é o empreendimento 100% (a parte do parceiro é divisão do lucro). Por isso o acompanhamento aqui fica <b>sem os repasses ao parceiro/terrenista</b>: ${R(rep.pago)} já pagos e ${R(rep.projetado)} projetados pela regra da Prestação de Contas. Na tela Empreendimentos, visão consolidada, eles entram como custo de terreno.</div>` : "";
      // vendas por ano
      const ini = this.vvInicio(doc), vAno = {};
      if (/^\d{4}-\d{2}$/.test(ini)) { const [ai, mi] = ini.split("-").map(Number); (prev.vgvVend || []).forEach((v, i) => { const ano = ai + Math.floor((mi - 1 + i) / 12); vAno[ano] = (vAno[ano] || 0) + v; }); }
      const aAno = ac.vendAno || {};
      const anos = [...new Set(Object.keys(vAno).filter((k) => Math.abs(vAno[k]) > 0.5).concat(Object.keys(aAno)))].sort();
      const vgvV = prev.vgvTotal || Object.values(vAno).reduce((s2, v) => s2 + v, 0); // VGV de tabela da viabilidade (sem juros)
      const d = ac.det, vgvA = d.vgv_total || 0;
      let cV = 0, cA = 0;
      const linhasAno = anos.map((y) => { const v = vAno[y] || 0, a = aAno[y] || 0; cV += v; cA += a; return `<tr><td style="font-weight:700">${y}</td><td class="is-right">${R(v)}</td><td class="is-right">${R(a)}</td><td class="is-right" style="${a - v < -0.5 ? "color:#b91c1c" : ""}">${R(a - v)}</td><td class="is-right">${P1(vgvV ? (cV / vgvV) * 100 : null)}</td><td class="is-right">${P1(vgvA ? (cA / vgvA) * 100 : null)}</td></tr>`; }).join("");
      const lotA = Number(d.total_units) || 0, pmV = prev.lotes ? vgvV / prev.lotes : null, pmA = lotA ? vgvA / lotA : null;
      const curA = ((d.planos_vendas || {}).curto_longo || []).find((x) => /curto/i.test(x.name)), lonA = ((d.planos_vendas || {}).curto_longo || []).find((x) => /longo/i.test(x.name));
      const lin = (nome, v, a, fmt, bom) => { const dif = v != null && a != null ? a - v : null; const pior = dif != null && bom && (bom > 0 ? dif < -1e-9 : dif > 1e-9); return `<tr><td style="white-space:normal;overflow:visible;text-overflow:clip">${nome}</td><td class="is-right">${v == null ? "n/d" : fmt(v)}</td><td class="is-right">${a == null ? "n/d" : fmt(a)}</td><td class="is-right" style="${pior ? "color:#b91c1c" : ""}">${dif == null ? "—" : fmt(dif)}</td></tr>`; };
      const nF = (v) => Math.round(v).toLocaleString("pt-BR");
      const resumo = lin("Lotes / unidades", prev.lotes || null, lotA || null, nF, 0) + lin("VGV total (vendido + estoque)", vgvV, vgvA, R, 1) + lin("Preço médio por unidade", pmV, pmA, R, 1)
        + lin("VGV vendido (líquido)", null, d.vgv_vendido != null ? d.vgv_vendido - (d.distratos || 0) : null, R, 0)
        + lin("Vendidas / distratadas (un.)", null, null, nF, 0).replace("<td class=\"is-right\">n/d</td><td class=\"is-right\">n/d</td>", `<td class="is-right">—</td><td class="is-right">${nF(d.total_sold || 0)} / ${nF(d.total_returned || 0)}</td>`)
        + lin("Planos curtos (até 48x)", prev.planos ? prev.planos.curto : null, curA ? curA.value : null, P1, 0) + lin("Planos longos (60x ou mais)", prev.planos ? prev.planos.longo : null, lonA ? lonA.value : null, P1, 0);
      // curva de vendas em UNIDADES: viabilidade pelas curvas de lotes de cada condição de pagamento (a partir do mês 1),
      // Sienge pelos contratos (cada contrato = 1 unidade; distrato tira 1). Linhas = % das unidades vendidas acumulado.
      let curva = "";
      try {
        const vU = {}, aU = {};
        const unPorMes = this.vvUnidadesViab(doc); // { índice do mês (0 = mês 1): unidades }
        if (/^\d{4}-\d{2}$/.test(ini)) { const [ai, mi] = ini.split("-").map(Number); Object.entries(unPorMes).forEach(([i2, v]) => { if (!v) return; const t = ai * 12 + (mi - 1) + Number(i2), k = `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`; vU[k] = (vU[k] || 0) + v; }); }
        (this.actsDe(item, "consolidado", false, { semRepasse: true }) || []).forEach((a2) => ((a2._entrada || {}).vendas || []).forEach((v) => { const k = String(v.mes || ""); if (/^\d{4}-\d{2}$/.test(k)) aU[k] = (aU[k] || 0) + (v.categoria === "Distrato" ? -1 : 1); }));
        const ks = Object.keys(vU).concat(Object.keys(aU)).sort();
        if (ks.length) {
          const hojeK = new Date().toISOString().slice(0, 7);
          let [y0, m0] = ks[0].split("-").map(Number); const fimK = ks[ks.length - 1] > hojeK ? ks[ks.length - 1] : hojeK;
          const meses = []; let k = ks[0];
          while (k <= fimK && meses.length < 400) { meses.push(k); m0++; if (m0 > 12) { m0 = 1; y0++; } k = `${y0}-${String(m0).padStart(2, "0")}`; }
          const totV = prev.lotes || Object.values(vU).reduce((s2, v) => s2 + v, 0), totA = Number(d.total_units) || 0;
          let sv = 0, sa = 0; const serV = [], serA = [];
          meses.forEach((mm) => { sv += vU[mm] || 0; sa += aU[mm] || 0; serV.push(totV ? (sv / totV) * 100 : 0); serA.push(mm <= hojeK && totA ? (sa / totA) * 100 : null); });
          const rot = meses.map((mm) => mm.slice(5) + "/" + mm.slice(2, 4));
          const unV = meses.map((mm) => vU[mm] || 0), unA = meses.map((mm) => (mm <= hojeK ? aU[mm] || 0 : null));
          const g = this.vvCurvaVendas(rot, unV, unA, serV, serA);
          curva = `<div style="padding:0 16px 14px"><div style="font-size:0.72rem;font-weight:800;color:#105436;text-transform:uppercase;margin-bottom:4px">Curva de vendas <span style="font-weight:600;color:#6b8474;text-transform:none">(em unidades: em cima, % das ${Math.round(totA || totV).toLocaleString("pt-BR")} unidades vendidas acumulado; embaixo, unidades vendidas no mês; o Sienge vai até o mês atual)</span></div>${g}</div>`;
        }
      } catch (e) { curva = ""; }
      const vendas = `<div class="oac-card" style="overflow:visible;margin-top:16px"><h3>Vendas <span style="font-size:0.7rem;font-weight:600;color:#6b8474;text-transform:none;letter-spacing:0">viabilidade × contratos do Sienge (VGV pelo valor de venda)</span></h3>
        <div style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.2fr);gap:16px;padding:0 16px 14px;align-items:start">
          <div class="cc-scroll"><table class="cc-table" style="font-size:0.78rem"><thead><tr><th>Item</th><th class="is-right">Viabilidade</th><th class="is-right">Acompanhamento</th><th class="is-right">Diferença</th></tr></thead><tbody>${resumo}</tbody></table></div>
          <div class="cc-scroll" style="max-height:360px"><table class="cc-table" style="font-size:0.78rem"><thead><tr><th>Ano</th><th class="is-right">VGV vendido viab.</th><th class="is-right">VGV vendido acomp.</th><th class="is-right">Diferença</th><th class="is-right">% vendido viab.</th><th class="is-right">% vendido acomp.</th></tr></thead><tbody>${linhasAno || `<tr><td colspan="6" style="text-align:center;padding:12px">Sem vendas.</td></tr>`}</tbody></table></div></div>
        ${curva}
        <div style="padding:0 16px 12px;font-size:0.68rem;color:#6b8474">Na tabela, % vendido = VGV vendido acumulado ÷ VGV total de cada lado; no gráfico, % das unidades vendidas = unidades vendidas acumuladas ÷ total de unidades. A viabilidade vende pela curva de velocidade de vendas a partir do mês 1; o acompanhamento usa os contratos do Sienge (vendas − distratos no mês do contrato e do distrato).</div></div>`;
      // caixa acumulado por ano
      const fV = {}, fA = {};
      if (/^\d{4}-\d{2}$/.test(ini)) { const [ai, mi] = ini.split("-").map(Number); prevV.fluxo.forEach((v, i) => { const ano = ai + Math.floor((mi - 1 + i) / 12); fV[ano] = (fV[ano] || 0) + v; }); }
      (acV.det.fluxo_caixa || []).forEach((r) => { fA[r.Ano] = (fA[r.Ano] || 0) + (r.Saldo_Mes || 0); });
      const anosF = [...new Set(Object.keys(fV).concat(Object.keys(fA)))].sort();
      let sV = 0, sA = 0; const serV = [], serA = [];
      anosF.forEach((y) => { sV += fV[y] || 0; sA += fA[y] || 0; serV.push(sV); serA.push(sA); });
      const graf = this.vvGrafico(anosF, serV, serA);
      const grafico = graf ? `<div class="oac-card" style="overflow:visible;margin-top:16px"><h3>Caixa acumulado <span style="font-size:0.7rem;font-weight:600;color:#6b8474;text-transform:none;letter-spacing:0">quando o dinheiro sai e volta, nos dois fluxos</span></h3><div style="padding:0 16px 14px">${graf}</div></div>` : "";
      return notaRep + h + vendas + grafico;
    } catch (e) { console.warn("[Viabilidade × realizado]", e); return h; }
  };

  // liga o seletor de viabilidade depois de cada render do detalhe
  const renderAntes = A.render;
  A.render = function () {
    renderAntes.apply(this, arguments);
    if ((this.aberto || this.telaVV) && window.MlSelectUnico && document.getElementById("oob-vv-sel")) MlSelectUnico.bind("oob-vv-sel", { onSelect: (id) => this.vvEscolher(id) });
    if (this.telaVV && window.MlSelectUnico && document.getElementById("oob-vv-emp")) MlSelectUnico.bind("oob-vv-emp", { onSelect: (id) => { this.vvItem = id; this.vvMsg = ""; this.vvEscolha = ""; this.render(); } });
  };
})();
