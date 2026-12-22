/* Órion (transição) › Acompanhamento de empreendimentos — mesma tela do ML Órion (dashboard/tracking e tracking/[id]),
 * com a identidade visual do Integra. Mantém o cálculo e a leitura do Sienge de orion-obras.js; aqui ficam só as telas:
 *  - Visão Geral: 8 indicadores, filtros (empreendimentos, categorias, status), selo do caixa realizado e da última leitura,
 *    e a tabela de indicadores por empreendimento;
 *  - Empreendimentos: seletor, visão de parceria, "Como lemos estes números", Atualizar com o Sienge, Exportar,
 *    10 indicadores, DRE, Planos contratados (rosca e barras), Velocidade de vendas (ano › mês) e Fluxo de caixa;
 *  - viabilidade aprovada sem obra (Land Bank): os números vêm da própria viabilidade, como no Órion. */
(function () {
  const A = window.OrionObrasApp;
  if (!A) return;
  const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
  const ORDEM_PLANOS = ["Até 6X", "Até 12x", "Até 24x", "Até 36x", "Até 48x", "Até 60x", "Até 120x", "Até 156x", "Até 180x", "Sem plano"];

  Object.assign(A, {
    visaoVG: "empreendedor", filtroCats: [], filtroCatAberto: false, filtroCatBusca: "", filtroSts: [], filtroStAberto: false, filtroStBusca: "", comoLemos: false,

    estilosTela() {
      if (document.getElementById("oac-estilos")) return;
      const st = document.createElement("style");
      st.id = "oac-estilos";
      st.textContent = `
        #orion-obras-root .oac-titulo { font-size:1.6rem; font-weight:800; color:var(--color-primary); letter-spacing:-0.01em; margin:0; text-transform:uppercase; }
        #orion-obras-root .oac-cab { display:flex; justify-content:space-between; align-items:center; gap:12px; flex-wrap:wrap; margin-bottom:14px; }
        #orion-obras-root .oac-abas { display:flex; gap:8px; margin-bottom:16px; }
        #orion-obras-root .oac-aba { border:none; background:var(--color-bg-light); padding:8px 16px; border-radius:20px; font-family:var(--font-family); font-size:0.8rem; font-weight:700; color:var(--color-text-muted); cursor:pointer; }
        #orion-obras-root .oac-aba:hover { background:rgba(16,84,54,.05); color:var(--color-primary); }
        #orion-obras-root .oac-aba.on { background:var(--color-primary); color:#fff; }
        #orion-obras-root .oac-kpis { display:grid; gap:12px; margin-bottom:16px; }
        #orion-obras-root .oac-kpis8 { grid-template-columns:repeat(8,minmax(0,1fr)); }
        @media (max-width:1280px) { #orion-obras-root .oac-kpis8 { grid-template-columns:repeat(4,minmax(0,1fr)); } }
        #orion-obras-root .oac-kpis6 { grid-template-columns:repeat(6,minmax(0,1fr)); }
        @media (max-width:1280px) { #orion-obras-root .oac-kpis6 { grid-template-columns:repeat(3,minmax(0,1fr)); } }
        #orion-obras-root .oac-kpi { background:#fff; border:1px solid rgba(16,84,54,.08); border-radius:var(--border-radius-md); box-shadow:var(--shadow-sm); padding:14px 12px; text-align:center; }
        #orion-obras-root .oac-kpi .r { font-size:0.68rem; font-weight:700; color:#64748b; text-transform:uppercase; letter-spacing:.04em; }
        #orion-obras-root .oac-kpi .v { font-size:1.3rem; font-weight:800; color:#1c2e24; margin-top:6px; font-variant-numeric:tabular-nums; }
        #orion-obras-root .oac-kpi .v.neg { color:var(--color-danger); } #orion-obras-root .oac-kpi .v.pos { color:var(--color-primary-light); }
        #orion-obras-root .oac-card { background:#fff; border:1px solid rgba(16,84,54,.08); border-radius:var(--border-radius-md); box-shadow:var(--shadow-sm); overflow:hidden; margin-bottom:16px; }
        #orion-obras-root .oac-card > h3 { margin:0; padding:12px 16px; font-size:0.85rem; font-weight:800; color:var(--color-primary); text-transform:uppercase; letter-spacing:.04em; border-bottom:1px solid #e7f0ea; background:#f7faf8; }
        #orion-obras-root .oac-selo { display:inline-flex; align-items:center; gap:6px; font-size:0.72rem; border-radius:8px; padding:5px 10px; }
        #orion-obras-root .oac-badge { display:inline-block; padding:3px 9px; border-radius:999px; font-size:0.62rem; font-weight:800; text-transform:uppercase; }
        #orion-obras-root .oac-seg { display:flex; background:var(--color-bg-light); border-radius:8px; padding:3px; height:40px; box-sizing:border-box; }
        #orion-obras-root .oac-seg button { border:none; background:transparent; border-radius:6px; padding:0 14px; font-family:var(--font-family); font-size:0.8rem; font-weight:700; color:var(--color-text-muted); cursor:pointer; }
        #orion-obras-root .oac-seg button.on { background:#fff; color:var(--color-primary); box-shadow:0 1px 2px rgba(0,0,0,.08); }
        #orion-obras-root .btn.oac-out { background:#fff; color:var(--color-primary); border:1px solid var(--color-primary); }
        #orion-obras-root .btn.oac-out:hover { background:rgba(16,84,54,.05); }
        #orion-obras-root .cc-table tr.oac-prev td { background:#eef6ff !important; }
        #orion-obras-root .cc-table tr.oac-ano td { background:#f7faf8; font-weight:700; cursor:pointer; }
        /* Ficha: a coluna "Indicadores" fica parada e cobre o que passa por baixo ao rolar para o lado */
        #orion-obras-root .oac-ficha th:first-child, #orion-obras-root .oac-ficha td:first-child { position:sticky; left:0; min-width:230px; max-width:260px; white-space:normal; box-shadow:2px 0 0 #dfe9e3; }
        #orion-obras-root .oac-ficha td:first-child { z-index:2; background:#ffffff; }
        #orion-obras-root .oac-ficha tbody tr:nth-child(even) td:first-child { background:#f7faf8; }
        #orion-obras-root .oac-ficha tbody tr:hover td:first-child { background:#eef6f1; }
        #orion-obras-root .oac-ficha thead th:first-child { z-index:4; }
        #orion-obras-root .oac-ficha tr.oac-sec td:first-child { z-index:2; }
        #orion-obras-root .cc-table tr.oac-sec td { background:#e7f0ea !important; color:var(--color-primary); font-size:0.7rem; font-weight:800; text-transform:uppercase; letter-spacing:.05em; padding-top:8px; padding-bottom:8px; }
        .oac-painel-fundo { position:fixed; inset:0; z-index:9000; background:rgba(12,41,29,.35); display:flex; justify-content:flex-end; }
        .oac-painel { width:min(480px,100%); height:100%; background:#fff; box-shadow:-8px 0 24px rgba(0,0,0,.15); display:flex; flex-direction:column; font-family:var(--font-family); }
        .oac-painel header { padding:20px 22px; border-bottom:1px solid #e7f0ea; display:flex; justify-content:space-between; gap:12px; }
        .oac-painel .corpo { padding:20px 22px; overflow-y:auto; display:flex; flex-direction:column; gap:18px; }
        .oac-painel h4 { margin:0 0 4px; font-size:0.8rem; font-weight:800; color:var(--color-primary); text-transform:uppercase; letter-spacing:.04em; }
        .oac-painel p { margin:0; font-size:0.85rem; color:#334155; line-height:1.5; }
        @media (max-width:1280px) { #orion-obras-root .ofg .ofg-acao { flex-wrap:wrap; } #orion-obras-root .ofg .ofg-acao .btn { flex:0 0 auto; } }
        /* 22/12/2026: celular: cartões 2 por linha, botões na largura toda e a coluna "Indicadores" mais estreita, para os valores aparecerem */
        @media (max-width:767px) {
          #orion-obras-root { padding-left:0 !important; padding-right:0 !important; }
          #orion-obras-root .oac-kpis { grid-template-columns:repeat(2,minmax(0,1fr)) !important; gap:8px; }
          #orion-obras-root .oac-kpi { padding:10px 6px; min-width:0; }
          #orion-obras-root .oac-kpi .r { font-size:0.58rem; letter-spacing:0; overflow-wrap:anywhere; }
          #orion-obras-root .oac-kpi .v { font-size:0.95rem; }
          #orion-obras-root .oac-abas { flex-wrap:wrap; gap:4px; }
          #orion-obras-root .oac-aba { padding:8px 10px; font-size:0.74rem; }
          #orion-obras-root .ofg { padding-left:10px; padding-right:10px; }
          #orion-obras-root .ofg .ofg-acao .btn { flex:1 1 100%; min-width:0; max-width:100%; height:auto; min-height:40px; padding:6px 10px; white-space:normal; line-height:1.2; text-align:center; }
          #orion-obras-root .ofg { grid-template-columns:minmax(0,1fr); } #orion-obras-root .ofg > * { grid-column:1 / -1 !important; }
          #orion-obras-root .oac-ficha th:not(:first-child) { min-width:118px !important; font-size:0.68rem; }
          #orion-obras-root .oac-ficha th:first-child, #orion-obras-root .oac-ficha td:first-child { min-width:112px; max-width:112px; padding-left:8px; padding-right:6px; font-size:0.72rem; overflow-wrap:break-word; }
        }
        @media print { body * { visibility:hidden; } #orion-obras-root, #orion-obras-root * { visibility:visible; } #orion-obras-root { position:absolute; left:0; top:0; width:100%; } #orion-obras-root .oac-nao-imprime { display:none !important; } }
      `;
      document.head.appendChild(st);
    },
    Mi(v) { return v == null || isNaN(v) ? "N/A" : "R$ " + (Number(v) / 1e6).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + " Mi"; },
    miPainel(v) { const n = Number(v) || 0; return Math.abs(n) >= 50000 ? "R$ " + (n / 1e6).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " mi" : this.R$(n); },
    kpi(r, v, cls, sub) { return `<div class="oac-kpi"><div class="r">${r}</div><div class="v ${cls || ""}">${v}</div>${sub ? `<div style="font-size:0.68rem;color:#64748b;margin-top:2px;line-height:1.25">${sub}</div>` : ""}</div>`; },
    badge(cat) { const s = cat === "Land Bank" ? "background:#fef3c7;color:#b45309" : cat === "Em Andamento" ? "background:#dbeafe;color:#1d4ed8" : "background:#e7f6ee;color:#105436"; return `<span class="oac-badge" style="${s}">${this.esc(cat)}</span>`; },
    ultimaLeitura() { let m = null; Object.values(this.cache || {}).forEach((c) => { if (c && c.em && (!m || c.em > m)) m = c.em; }); return m; },
    irEmpreendimentos() { const l = this.filtrada().slice().sort((x, y) => String(x.nome || "").localeCompare(String(y.nome || ""), "pt-BR", { sensitivity: "base" })); if (l.length) this.abrir(l[0].id); },

    filtrada() {
      return this.linhasLista().filter((r) => (!this.filtroEmp.length || this.filtroEmp.indexOf(r.nome) >= 0) && (!this.filtroCats.length || this.filtroCats.indexOf(r.categoria) >= 0) && (!this.filtroSts.length || this.filtroSts.indexOf(r.status) >= 0));
    },

    /* ---------- Visão Geral ---------- */
    /** Ficha do Land Bank da linha: a da viabilidade (Land Bank) ou a da viabilidade aprovada ligada à obra. */
    fichaDe(r) {
      const LB = window.OrionLandbankCalc, VA = window.OrionViabilidadesApp, visao = this.visaoVG || "empreendedor";
      if (r.tipo === "viabilidade") {
        if (!r.ficha) return null;
        const dv = VA && (VA.lista || []).find((x) => "v-" + x._id === r.id);
        return dv ? this.fichaViabVisao(dv, visao) : r.ficha;
      }
      const d = LB && VA && typeof this.vvDaObra === "function" ? this.vvDaObra(r) : null;
      if (!d) return r.tipo === "obra" ? this.fichaObra(r) : null;
      return this.fichaViabVisao(d, visao);
    },
    /**
     * Visão Geral com filtro "Visão de parceria" (07/12/2026). Ficha da viabilidade na visão pedida, sobre o fluxo consolidado
     * (100%), o do empreendedor (cálculo da viabilidade) ou o do parceiro (consolidado − empreendedor, mês a mês).
     * VGV bruto = total do empreendimento (100%) em qualquer visão (21/12/2026). Sem rateio configurado: parceiro sem números.
     */
    fichaViabVisao(doc, visao) {
      const LB = window.OrionLandbankCalc, VA = window.OrionViabilidadesApp, V = window.OrionViabilidadeCalc;
      const k = doc._id + "|" + (doc.versao || 0) + "|" + visao + (visao === "mldu" ? "|" + this.mlduSig() : "");
      this._fichasV = this._fichasV || {};
      if (k in this._fichasV) return this._fichasV[k];
      let f = null;
      try {
        const res = VA.resultados(doc), f0 = res.fases && res.fases[0], fase = VA.fasesDe(doc)[0];
        if (f0 && res.fases.length === 1) {
          const r = f0.r, base = LB.ficha(doc, fase, r, V, this.criterios);
          f = Object.assign({}, base, { socios: null }); // avaliação: a do LB, sobre a parte do empreendedor (como antes)
          const cons = r.monthly_cashflow || [], emp = r.monthly_cashflow_empreendedor || null;
          const pMl = visao === "mldu" ? this.pctMlduDoc(doc) : { p: null };
          const fluxo = this.fluxoVisao(cons, base.rateio ? emp : null, visao, pMl.p); // sem parceria: o empreendedor fica com 100%
          // 22/12/2026 (pedido do Marcelo): participação, VGV líquido e custo de obra também seguem a visão; só o VGV bruto fica em 100%
          const pe = base.part_ml == null ? 100 : base.part_ml;
          const part = visao === "consolidado" ? 100 : visao === "empreendedor" ? pe : visao === "parceiro" ? 100 - pe : pMl.p == null ? null : pe * pMl.p;
          Object.assign(f, { part_visao: part, vgv_visao: part == null ? null : base.vgv_liquido * (part / 100), custo_obra: null, obra_vgv: null, exposicao: null, exposicao_vgv: null, sem_mldu: visao === "mldu" && pMl.p == null ? pMl.fonte : "" });
          if (fluxo && fluxo.length) {
            const dre = LB.dreResumo(V, fluxo);
            const cf = fluxo.map((m) => Number(m.Fluxo_de_Caixa) || 0);
            const tma = (Number(doc.taxa_desconto_vpl) || 12) / 100, tm = Math.pow(1 + tma, 1 / 12) - 1;
            const tir = this.tirLegivel(V.irr ? V.irr(cf) : null);
            const vpl = V.npv ? V.npv(tm, cf) / (doc.vpl_desconta_mes1 ? 1 + tm : 1) : null;
            let acc = 0, mn = 0, idx = 0; const acum = cf.map((v) => (acc += v)); acum.forEach((v, i) => { if (v < mn) { mn = v; idx = i; } });
            let pb = null; for (let j = idx; j < acum.length; j++) if (acum[j] >= -0.005) { pb = j + 1; break; } // meio centavo de folga (como em vvIndFluxo)
            // 16/12/2026: viabilidade sem "data base do fluxo" (ex.: Jardim dos Ipês III) ficava sem data do payback; usa o mês 1 do fluxo das outras telas (vvInicio)
            const mes1 = ((fase && fase.dates) || {}).data_base_fluxo || (typeof this.vvInicio === "function" ? this.vvInicio(doc) : "") || "", lanc = base.lancamento || "";
            const dataPb = pb && mes1 ? LB.somaMeses(mes1, pb - 1) : "";
            const vgv = base.vgv_bruto; // 21/12/2026 (decisão do Marcelo): VGV bruto = total do empreendimento (100%) em qualquer visão
            f.custo_obra = fluxo.reduce((s2, m) => s2 + (Number(m.Obras_Custo) || 0), 0); f.obra_vgv = vgv ? (f.custo_obra / vgv) * 100 : null;
            f.vgv_bruto = vgv; f.exposicao = mn; f.exposicao_vgv = vgv ? (Math.abs(mn) / vgv) * 100 : null;
            f.socios = Object.assign(dre, { tir, vpl, data_payback: dataPb, payback_meses: pb || null, payback_apos_lancamento: dataPb && lanc ? LB.difMeses(lanc, dataPb) : null,
              vpl_vgv: vgv && vpl != null ? (vpl / vgv) * 100 : null, lucro_vgv: vgv ? (dre.lucro_liquido / vgv) * 100 : null });
          }
        }
      } catch (e) { f = null; }
      this._fichasV[k] = f;
      return f;
    },
    /** Indicadores da linha (vendas, VGV, exposição) na visão do filtro: obra recalculada com a Parametrização de Parceiro. */
    kpisVisao(r) {
      const visao = this.visaoVG || "empreendedor";
      if (r.tipo !== "obra" || visao === "consolidado") return r.kpis || {};
      const g = (this.grupos || []).find((x) => x.id === r.id) || r, cache = this.cache[g.chave];
      if (!cache) return r.kpis || {};
      if (visao === "mldu" && this.semMldu(g)) return { vendas_acumuladas: null, perc_vendido: null, exposicao_max_caixa: null, exposicao_caixa_vgv: null };
      const PPk = window.ParametrizacaoParceiroApp, npk = PPk && Array.isArray(PPk.items) ? PPk.items.length : 0; // 22/12/2026: a Parametrização de Parceiro pode chegar depois da 1ª pintura
      const k = `${g.chave}|${cache.em}|${npk}|${visao}${visao === "mldu" ? "|" + this.mlduSig() : ""}`;
      this._kpisV = this._kpisV || {};
      if (!(k in this._kpisV)) { try { const acts = this.actsDe(g, visao, true); this._kpisV[k] = acts ? this.C().kpisGrupo(acts, this.tmaDe(g.membros.map((m) => m.cc))) : r.kpis || {}; } catch (e) { this._kpisV[k] = r.kpis || {}; } }
      return this._kpisV[k];
    },
    async setVisaoVG(v) { this.visaoVG = v; if (v !== "consolidado" && typeof this.garantirParcerias === "function") await this.garantirParcerias(); this.render(); },
    /**
     * Ficha de uma obra sem viabilidade ligada, só com o que o Sienge e o cadastro têm (nada estimado):
     * lotes e área (unidades), VGV (vendido + estoque), lançamento (primeira venda), custo de obra (pago + em aberto + cronograma),
     * participação do empreendedor (Parametrização de Parceiro; sem parceria, 100%), DRE e indicadores da visão do empreendedor
     * (o mesmo cálculo do detalhe), avaliação pelos critérios. Registro e início de obras não existem no Sienge: ficam "—".
     */
    fichaObra(r) {
      // números na visão do filtro; a avaliação (Em atenção / Ruins) continua sobre a parte do empreendedor, como antes
      const vis = this.visaoVG || "empreendedor", sem = vis === "mldu" ? this.semMldu(r) : "";
      const f = this.fichaObraCalc(r, sem ? "empreendedor" : vis);
      if (!f) return f;
      if (sem) return Object.assign({}, f, { sem_mldu: sem, socios: null, part_visao: null, vgv_visao: null, custo_obra: null, obra_vgv: null, exposicao: null, exposicao_vgv: null, terreno_caixa: null, avaliacao: (this.fichaObraCalc(r, "legado") || {}).avaliacao || null });
      const leg = this.fichaObraCalc(r, "legado");
      return Object.assign({}, f, { avaliacao: leg ? leg.avaliacao : null });
    },
    /** modo: consolidado / empreendedor / parceiro / mldu, ou "legado" (o cálculo de antes: consolidado, com os sócios na visão do empreendedor). */
    fichaObraCalc(r, modo) {
      const g = (this.grupos || []).find((x) => x.id === r.id) || r, cache = this.cache[g.chave];
      const C = this.C(), LB = window.OrionLandbankCalc, V = window.OrionViabilidadeCalc;
      if (!cache || !LB || !C) return null;
      const PP = window.ParametrizacaoParceiroApp, np = PP && Array.isArray(PP.items) ? PP.items.length : 0;
      const visao = modo === "legado" ? "consolidado" : modo;
      const key = `${g.chave}|${cache.em}|${this.hoje()}|${np}|${g.rateioObra ? g.rateioObra.pct : ""}|${modo}${modo === "mldu" ? "|" + this.mlduSig() : ""}`; // a Parametrização de Parceiro pode chegar depois da 1ª pintura
      this._fichasObra = this._fichasObra || {};
      if (key in this._fichasObra) return this._fichasObra[key];
      let f = null;
      try {
        const ccs = g.membros.map((m) => m.cc), tma = this.tmaDe(ccs);
        const acts = this.actsDe(g, visao, false), d = C.detalheGrupo(acts, tma);
        const ents = cache.centros.map((c) => c.entrada || {});
        const lotes = ents.reduce((s2, e) => s2 + (Number(e.unidades && e.unidades.total) || 0), 0);
        const temArea = ents.some((e) => e.unidades && e.unidades.area_total != null);
        const area = temArea ? ents.reduce((s2, e) => s2 + (Number(e.unidades && e.unidades.area_total) || 0), 0) : null;
        const lanc = ents.flatMap((e) => (e.vendas || []).filter((v) => v.categoria === "VGV Vendido").map((v) => v.mes)).sort()[0] || "";
        // 21/12/2026 (decisão do Marcelo): VGV bruto = total do empreendimento (100%) em qualquer visão; os indicadores "/ VGV" dividem por ele
        const vgv = (visao === "consolidado" ? d.vgv_total : C.kpisGrupo(this.actsDe(g, "consolidado", true), tma).vgv_total) || 0;
        const custoObra = acts.reduce((s2, a) => s2 + (a.obras || 0) + (a.adm_obra || 0) + (a.custo_extra_obra || 0), 0);
        // 21/12/2026: o repasse aos sócios de uma sociedade (repasseSocio) fica no grupo REPASSES TERRENISTAS, mas não é terreno
        const repSoc = acts.reduce((s2, a) => s2 + [].concat((a._entrada && a._entrada.real) || [], (a._entrada && a._entrada.previsto) || []).reduce((s3, r) => s3 + (r.repasseSocio ? Number(r.valor) || 0 : 0), 0), 0);
        const terrenoCaixa = Math.max(0, acts.reduce((s2, a) => s2 + (a.terreno || 0), 0) - repSoc); // 16/12/2026: área própria ou permuta não passa pelo caixa da obra
        const principal = g.membros.slice().sort((x, y) => (x.nome || "").length - (y.nome || "").length)[0].cc;
        let tipologia = "";
        try { tipologia = (typeof window.nexCcConfig === "function" && (window.nexCcConfig(principal, "") || {}).tipo_cc) || ""; } catch (e) { tipologia = ""; }
        const par = g.membros.map((m) => this.parceriaDoCc(m.cc)).find((p) => p && p.pct > 0 && p.kind !== "sociedade");
        const partMl = par ? 100 - par.pct : 100;
        // participação da visão no projeto; na MLDU, a parte do empreendedor × o peso dos centros (cada um com o % da sua empresa) nas vendas
        const vgvE = visao === "mldu" ? C.kpisGrupo(this.actsDe(g, "empreendedor", true), tma).vgv_total : 0;
        const partVisao = visao === "consolidado" ? 100 : visao === "parceiro" ? 100 - partMl : visao === "mldu" ? (vgvE > 0 ? partMl * (d.vgv_total / vgvE) : null) : partMl;
        // 07/12/2026: indicadores na visão do filtro da Visão Geral; no modo "legado", os sócios na visão do empreendedor (como antes)
        const ae = modo === "legado" && par ? this.actsDe(g, "empreendedor", false) : acts, de = ae === acts ? d : C.detalheGrupo(ae, tma);
        const L = {}; (de.dre || []).forEach((x) => { if (typeof x.valor === "number") L[x.item] = x.valor; });
        const cf = {}; ae.forEach((a) => Object.entries(a.final_cf_dict || {}).forEach(([m, v]) => { if (/^\d{4}-\d{2}$/.test(m)) cf[m] = (cf[m] || 0) + v; }));
        const mes1 = Object.keys(cf).sort()[0] || "";
        const tm = Math.pow(1 + tma, 1 / 12) - 1, serie = C.serieMensal(cf);
        const vpl = serie.length && V && V.npv ? V.npv(tm, serie) : null;
        const dataPb = !de.sem_exposicao && de.payback && mes1 ? LB.somaMeses(mes1, de.payback - 1) : "";
        const rl = L["RECEITA LÍQUIDA"] || 0, llo = L["LUCRO LÍQUIDO OPERACIONAL"] || 0;
        const socios = { receita_bruta: L["RECEITA BRUTA"] || 0, receita_liquida: rl, custos: L["CUSTO"] || 0, margem_bruta: L["MARGEM BRUTA"] || 0, despesas: L["DV&A (Despesas Operacionais)"] || 0,
          lucro_operacional: llo, irpj_csll: null, lucro_liquido: llo, margem_liquida: rl ? (llo / rl) * 100 : null, tir: de.tir_anual, vpl,
          data_payback: dataPb, payback_meses: !de.sem_exposicao && de.payback ? de.payback : null, payback_apos_lancamento: dataPb && lanc ? LB.difMeses(lanc, dataPb) : null,
          vpl_vgv: vgv && vpl != null ? (vpl / vgv) * 100 : null, lucro_vgv: vgv ? (llo / vgv) * 100 : null };
        const expVgv = vgv ? (Math.abs(d.exposicao_maxima || 0) / vgv) * 100 : null;
        f = { fonte: "sienge", tipologia, codigo: principal, lotes, area_vendavel: area, valor_m2: area ? vgv / area : null, ticket_medio: lotes ? vgv / lotes : null,
          registro: "", inicio_obras: "", lancamento: lanc, ano_lancamento: lanc ? Number(lanc.slice(0, 4)) : null,
          vgv_bruto: vgv, vgv_liquido: null, part_ml: partMl, vgv_liquido_ml: null, part_visao: partVisao, vgv_visao: partVisao == null ? null : vgv * (partVisao / 100) /* 22/12/2026 (decisão do Marcelo): valor dos contratos, sem descontar comissão */, custo_obra: custoObra, terreno_caixa: terrenoCaixa, sem_terreno: !(terrenoCaixa > 0.5), terreno_parceiro: !!par, obra_vgv: vgv ? (custoObra / vgv) * 100 : null,
          exposicao: d.exposicao_maxima || 0, exposicao_vgv: expVgv, rateio: true, socios,
          avaliacao: LB.avaliar({ tir: socios.tir, lucro_vgv: socios.lucro_vgv, exposicao_vgv: expVgv, payback: socios.payback_apos_lancamento }, this.criterios) };
      } catch (e) { f = null; }
      this._fichasObra[key] = f;
      return f;
    },
    mesAno(s) { const m = /^(\d{4})-(\d{2})/.exec(String(s || "")); return m ? `${m[2]}/${m[1]}` : "—"; },

    htmlLista() {
      const todas = this.linhasLista(), f = this.filtrada(), k100 = (r) => r.kpis || {}, k = (r) => this.kpisVisao(r);
      const vis = this.visaoVG || "empreendedor", nomeVis = this.nomeVisao(vis).de, suf = this.nomeVisao(vis).curto;
      const fi = (r) => this.fichaDe(r);
      const vgv = f.reduce((s, r) => s + (fi(r) ? fi(r).vgv_bruto : k100(r).vgv_total || 0), 0), vend = f.reduce((s, r) => s + (k(r).vendas_acumuladas || 0), 0), vend100 = f.reduce((s, r) => s + (k100(r).vendas_acumuladas || 0), 0);
      const lotes = f.reduce((s, r) => s + (fi(r) ? fi(r).lotes : 0), 0);
      const vgvMl = f.reduce((s, r) => s + (fi(r) && fi(r).vgv_visao != null ? fi(r).vgv_visao : 0), 0);
      const avaliadas = f.filter((r) => fi(r) && fi(r).avaliacao);
      const cont = (a) => avaliadas.filter((r) => fi(r).avaliacao.avaliacao === a).length;
      const uniq = (fn) => [...new Set(todas.map(fn).filter(Boolean))].sort((x, y) => String(x).localeCompare(String(y), "pt-BR", { sensitivity: "base" }));
      const filtro = (id, label, lista, sel, aberto, busca) => window.MlEmpresaFilter ? MlEmpresaFilter.html({ id, label, items: lista.map((n) => ({ id: n, label: n })), selectedIds: sel, open: aberto, query: busca, emptyMeansAll: true }) : "";
      const ult = this.ultimaLeitura();
      const n = f.length;
      const sec = (t, nota) => `<tr class="oac-sec"><td>${t}${nota ? `<span style="font-weight:500;text-transform:none;letter-spacing:0;color:#4a6355;margin-left:8px">${nota}</span>` : ""}</td>${f.map(() => "<td></td>").join("")}</tr>`;
      const linha = (rot, fn, cls, nota) => `<tr><td style="font-weight:700">${rot}${nota ? `<div style="font-weight:500;font-size:0.68rem;color:#64748b;line-height:1.25">${nota}</div>` : ""}</td>${f.map((r) => `<td class="${cls || "is-center"}">${fn(r)}</td>`).join("")}</tr>`;
      const semCalc = (r) => (r.tipo === "obra" && !r.kpis ? `<span style="color:#b45309">clique em Atualizar</span>` : null);
      const traco = `<span style="color:#94a3b8">—</span>`;
      const semFicha = (r) => (fi(r) ? null : `<span style="color:#94a3b8" title="${r.tipo === "obra" ? "Obra sem viabilidade aprovada ligada" : r.varias_fases ? "Viabilidade com várias fases" : "Sem cálculo"}">—</span>`);
      const semRateio = `<span style="color:#b45309;font-size:0.72rem" title="Configure o rateio da viabilidade (aba Permutas) para ver a visão dos sócios">rateio não configurado</span>`;
      const F = (fn) => (r) => semFicha(r) || fn(fi(r));
      const So = (fn) => (r) => semFicha(r) || (fi(r).socios ? fn(fi(r).socios, fi(r)) : fi(r).sem_mldu ? `<span style="color:#94a3b8" title="${this.esc(fi(r).sem_mldu)}">–</span>` : semRateio);
      const R = (v) => (v == null ? traco : this.R$(v)), Pc = (v) => (v == null ? traco : this.P(v)), Nu = (v) => (v == null || v === "" ? traco : this.N(v));
      const neg = (v) => (v == null ? traco : `<span style="${v < 0 ? "color:#b91c1c" : ""}">${this.R$(v)}</span>`);
      const corAv = { Bom: "background:#dcfce7;color:#166534", "Atenção": "background:#fef3c7;color:#92400e", Ruim: "background:#fee2e2;color:#b91c1c" };
      const pontoCor = (p) => (p === 2 ? "color:#b91c1c;font-weight:700" : p === 1 ? "color:#b45309;font-weight:700" : "");
      const av = (r) => { const x = fi(r); if (!x) return semFicha(r); if (!x.avaliacao) return semRateio; return x.avaliacao; };
      const tab = n ? `<div class="cc-scroll" style="max-height:72vh"><table class="cc-table or-larga oac-ficha"><thead><tr><th>Indicadores</th>${f.map((r) => `<th class="is-center" style="min-width:170px;white-space:normal;cursor:pointer" title="Abrir ${this.esc(r.nome)}" onclick="OrionObrasApp.abrir('${this.esc(r.id)}')">${this.esc(String(r.nome).toUpperCase())}</th>`).join("")}</tr></thead><tbody>
          ${sec("Operacionais")}
          ${linha("Categoria", (r) => this.badge(r.categoria))}${linha("Status do Empreendimento", (r) => this.esc(r.status_landbank || r.status || "—"))}${linha("Cidade", (r) => this.esc(r.cidade))}
          ${linha("Tipologia", F((x) => (x.tipologia ? this.esc(x.tipologia) : traco)))}${linha("Código", F((x) => (x.codigo ? this.esc(x.codigo) : traco)))}${linha("Lotes", F((x) => Nu(x.lotes)))}
          ${linha("Área vendável (m²)", F((x) => Nu(x.area_vendavel)))}${linha("Valor do m² (R$)", F((x) => (x.valor_m2 == null ? traco : x.valor_m2.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 2 }))))}${linha("Ticket médio (R$)", F((x) => R(x.ticket_medio)))}
          ${linha("Registro", F((x) => this.mesAno(x.registro)))}${linha("Início de obras", F((x) => this.mesAno(x.inicio_obras)))}${linha("Lançamento", F((x) => this.mesAno(x.lancamento)))}${linha("Ano de lançamento", F((x) => (x.ano_lancamento || traco)))}
          ${sec("Financeiros (R$)")}
          ${linha("VGV bruto", (r) => semCalc(r) || (fi(r) ? `<b>${this.R$(fi(r).vgv_bruto)}</b>` : `<b>${this.R$(k100(r).vgv_total)}</b>`), "", "total do empreendimento (100%), em qualquer visão")}
          ${linha("Participação " + nomeVis, F((x) => Pc(x.part_visao)), "", "parte no projeto")}${linha("VGV líquido " + nomeVis, F((x) => R(x.vgv_visao)), "", "VGV × participação. Viabilidades: sem a comissão. Obras do Sienge: valor dos contratos")}${linha("Custo de obra", F((x) => R(x.custo_obra)))}${linha("Obra / VGV bruto", F((x) => Pc(x.obra_vgv)))}
          ${linha("Vendas acumuladas", (r) => semCalc(r) || R(k(r).vendas_acumuladas))}${linha("% Vendido", (r) => semCalc(r) || `<b>${Pc(k(r).perc_vendido)}</b>`)}
          ${linha("Exposição máxima de caixa", (r) => semCalc(r) || (fi(r) && fi(r).exposicao == null ? traco : `<span style="color:#b91c1c">${this.R$(fi(r) ? fi(r).exposicao : k(r).exposicao_max_caixa)}</span>`))}
          ${linha(`Data do payback (${suf})`, So((s) => this.mesAno(s.data_payback)), "", "mês em que o caixa acumulado volta a ficar positivo")}${linha(`Payback (meses desde o 1º gasto, ${suf})`, So((s) => Nu(s.payback_meses)), "", "conta a partir do 1º mês com caixa da obra (inclui o pré-lançamento)")}${linha(`Payback após o lançamento (meses, ${suf})`, So((s) => Nu(s.payback_apos_lancamento)), "", "conta a partir da 1ª venda: mesma data do payback, outro ponto de partida")}
          ${linha("Terreno no caixa da obra", F((x) => (x.fonte !== "sienge" || x.sem_terreno ? traco : R(x.terreno_caixa))))}
          ${sec(`DRE — visão ${nomeVis} (R$)`)}
          ${linha("Receita bruta", So((s) => R(s.receita_bruta)))}${linha("Receita líquida", So((s) => R(s.receita_liquida)))}${linha("Custos", So((s) => neg(s.custos)))}${linha("Margem bruta", So((s) => neg(s.margem_bruta)))}
          ${linha("Despesas", So((s) => neg(s.despesas)))}${linha("Lucro operacional", So((s) => neg(s.lucro_operacional)))}${linha("IRPJ / CSLL", So((s) => neg(s.irpj_csll)))}${linha("Lucro líquido", So((s) => `<b>${neg(s.lucro_liquido)}</b>`))}${linha("Margem líquida (s/ receita líquida)", So((s) => Pc(s.margem_liquida)))}
          ${sec("Indicadores")}
          ${linha(`TIR anual (${suf})`, So((s) => Pc(s.tir)))}${linha(`VPL à TMA (${suf})`, So((s) => neg(s.vpl)))}${linha("VPL / VGV bruto", So((s) => Pc(s.vpl_vgv)))}${linha(`Lucro líquido / VGV bruto (${suf})`, So((s) => Pc(s.lucro_vgv)))}
          ${linha("Exposição / VGV bruto", (r) => semCalc(r) || Pc(fi(r) ? fi(r).exposicao_vgv : k(r).exposicao_caixa_vgv))}
          ${sec("Avaliação", "sempre sobre a parte do empreendedor, qualquer que seja a visão escolhida · critérios em Viabilidade › Configurações › Premissas › Critérios de avaliação")}
          ${linha("Pontos de atenção", (r) => { const a = av(r); return typeof a === "string" ? a : `<b>${a.pontos}</b> <span style="font-size:0.7rem;color:#64748b">(TIR <span style="${pontoCor(a.por_indicador.tir)}">${a.por_indicador.tir}</span> · Lucro <span style="${pontoCor(a.por_indicador.lucro_vgv)}">${a.por_indicador.lucro_vgv}</span> · Exp. <span style="${pontoCor(a.por_indicador.exposicao_vgv)}">${a.por_indicador.exposicao_vgv}</span> · Payback <span style="${pontoCor(a.por_indicador.payback)}">${a.por_indicador.payback}</span>)</span>`; })}
          ${linha("Avaliação", (r) => { const a = av(r); return typeof a === "string" ? a : `<span class="oac-badge" style="${corAv[a.avaliacao]}">${a.avaliacao}</span>`; })}
          ${linha("Alertas", (r) => { const a = av(r); return typeof a === "string" ? a : `<span style="font-size:0.75rem;white-space:normal">${this.esc(a.alertas) || traco}</span>`; })}
        </tbody></table></div>` : `<div style="padding:30px;text-align:center;color:#64748b">${(this.obras || []).length ? "Nenhum projeto encontrado." : "Nenhuma obra acompanhada. Faça a carga do Órion (parte 5: obras do acompanhamento)."}</div>`;
      return `<div class="oac-kpis oac-kpis6">
          ${this.kpi("Empreendimentos", n)}${this.kpi("Lotes", this.N(lotes))}${this.kpi("VGV bruto", this.Mi(vgv))}${this.kpi("VGV líq. " + suf, this.Mi(vgvMl))}
          ${this.kpi("Vendas (Acum.)", this.Mi(vend))}${this.kpi("% Vendido (VGV)", this.P(vgv > 0 ? (vend100 / vgv) * 100 : 0), "pos")}
          </div>
        <div class="oac-card"><div style="padding:14px 16px;border-bottom:1px solid #e7f0ea" class="oac-nao-imprime">${window.OrionFiltros.grade([{ titulo: "Filtros", campos: [
            `<div class="ofg-f">${filtro("oob-emp", "Empreendimentos", uniq((r) => r.nome), this.filtroEmp, this.filtroEmpAberto, this.filtroEmpBusca)}</div>`,
            `<div class="ofg-f">${filtro("oob-cat", "Categorias", uniq((r) => r.categoria), this.filtroCats, this.filtroCatAberto, this.filtroCatBusca)}</div>`,
            `<div class="ofg-f">${filtro("oob-st", "Status", uniq((r) => r.status), this.filtroSts, this.filtroStAberto, this.filtroStBusca)}</div>`,
            window.OrionFiltros.campo("Visão de parceria", `<select class="idx-select" onchange="OrionObrasApp.setVisaoVG(this.value)">${this.opcoesVisao(vis)}</select>`)] }],
            `${window.ViabIntegra ? ViabIntegra.botao("obras") : ""}
            <button type="button" class="btn oac-out" title="Pedir aos administradores a atualização dos dados urbanísticos de uma viabilidade, com o arquivo novo" onclick="OrionObrasApp.urbAbrir()">Atualizar dados urbanísticos</button>
            <button type="button" class="btn oac-out" title="Mudar a etapa da negociação do terreno de uma viabilidade (vale na hora, com histórico)" onclick="OrionObrasApp.negAbrir('etapa_negociacao')">Etapa da negociação</button>
            <button type="button" class="btn oac-out" title="Mudar a temperatura (chance de fechar o negócio) de uma viabilidade (vale na hora, com histórico)" onclick="OrionObrasApp.negAbrir('temperatura')">Temperatura</button>
            ${this.podeEditar() ? `<button type="button" class="btn oac-out" onclick="OrionObrasApp.abrirEditor()">Obras acompanhadas</button>` : ""}
            <button type="button" class="btn btn-primary" ${this.carregando ? "disabled" : ""} onclick="OrionObrasApp.atualizar()">Atualizar todos com o Sienge</button>`,
            { cls: "ofg-plano", colunas: 4, acaoCls: "ofg-acao-linha", rodape: `<div class="ofg-full" style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end">
              <span class="oac-selo" style="border:1px solid #dfe9e3;color:#4a6355" title="Mesmo recorte de caixa efetivo do orçamento: caixa e bancos do Integra (visão DFC) e contas a pagar / receber em aberto do Sienge.">Caixa realizado: <b>contas a pagar / receber</b></span>
              ${ult ? `<span class="oac-selo" style="border:1px solid #bbf7d0;background:#f0fdf4;color:#105436" title="Data e horário da última leitura do Sienge">🕒 Sienge lido em: <b>${new Date(ult).toLocaleDateString("pt-BR")} às ${new Date(ult).toLocaleTimeString("pt-BR")}</b></span>` : ""}</div>` })}</div>
          ${vis === "mldu" ? `<div style="font-size:0.72rem;color:#4a6355;padding:8px 16px">MLDU = números do empreendedor × parte da Moura Leite no empreendedor. Obras: % da empresa no cadastro de Empresas. Land Bank: Percentuais dos empreendimentos ou, em SPE, o % da empresa.${f.some((r) => fi(r) && fi(r).sem_mldu) ? ` <b style="color:#92400e">Sem % da Moura Leite: ${this.esc(f.filter((r) => fi(r) && fi(r).sem_mldu).map((r) => `${r.nome} (${fi(r).sem_mldu})`).join("; "))}.</b>` : ""}</div>` : ""}
          ${tab}</div>`;
    },

    /* ---------- Empreendimentos (detalhe) ---------- */
    /** Viabilidade aprovada ainda sem obra (Land Bank): mesmo detalhe que o Órion monta da viabilidade. */
    /**
     * Velocidade de vendas da viabilidade (mesmo formato da obra: ano > meses, com vendas, distratos, saldo, % e velocidade),
     * pelas unidades da curva de vendas (vvUnidadesViab, índice 0 = mês 1 = vvInicio). Unidades quebradas (lotes comerciais)
     * são arredondadas mês a mês levando a sobra para o mês seguinte, para o total fechar no número de lotes.
     */
    velocidadeViab(doc, pesos) {
      if (typeof this.vvUnidadesViab !== "function" || typeof this.vvInicio !== "function") return [];
      const ini = this.vvInicio(doc);
      if (!/^\d{4}-\d{2}$/.test(ini)) return [];
      const u = this.vvUnidadesViab(doc), idx = Object.keys(u).map(Number).sort((x, y) => x - y);
      const [ai, mi] = ini.split("-").map(Number);
      let acum = 0, feito = 0;
      const meses = [];
      idx.forEach((i) => {
        acum += Number(u[i]) || 0;
        const n = Math.round(acum) - feito;
        feito += n;
        if (!n) return;
        const t = ai * 12 + (mi - 1) + i;
        meses.push({ mes: `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`, vendas: n });
      });
      const total = meses.reduce((s2, m) => s2 + m.vendas, 0);
      if (!total) return [];
      const pr = (v) => Math.round(v * 100) / 100, anos = {};
      meses.forEach((m) => {
        const a = m.mes.slice(0, 4), x = anos[a] || (anos[a] = { ano: a, vendas: 0, distratos: 0, saldo: 0, perc: 0, vel: 0, meses: [] });
        const p = (m.vendas / total) * 100;
        x.vendas += m.vendas; x.saldo += m.vendas;
        // 16/12/2026: unidades do mês divididas pelo % de cada condição do plano ativo (maiores restos, para o mês fechar)
        let planos = null;
        const pk = Object.keys(pesos || {}).filter((k) => pesos[k] > 0), ps = pk.reduce((s2, k) => s2 + pesos[k], 0);
        if (ps > 0) {
          const bruto = pk.map((k) => ({ k, v: (m.vendas * pesos[k]) / ps })), base = bruto.map((b) => ({ k: b.k, n: Math.floor(b.v), r: b.v - Math.floor(b.v) }));
          let falta = m.vendas - base.reduce((s2, b) => s2 + b.n, 0);
          base.slice().sort((x2, y2) => y2.r - x2.r).forEach((b) => { if (falta > 0) { b.n += 1; falta -= 1; } });
          planos = {}; base.forEach((b) => { if (b.n) planos[b.k] = { vendas: b.n, distratos: 0 }; });
        }
        x.meses.push({ mes: m.mes, vendas: m.vendas, distratos: 0, saldo: m.vendas, perc: pr(p), vel: pr(p), planos });
      });
      return Object.values(anos).sort((x, y) => x.ano.localeCompare(y.ano)).map((x) => Object.assign(x, { perc: pr((x.vendas / total) * 100), vel: pr((x.vendas / total) * 100) }));
    },
    detalheViab(item) {
      const VA = window.OrionViabilidadesApp, doc = ((VA && VA.lista) || []).find((d) => "v-" + d._id === item.id);
      if (!doc) return null;
      let r = null; try { r = VA.resultados(doc); } catch (e) { r = null; }
      const f = r && r.fases && r.fases[0] ? r.fases[0].r : null;
      const c100 = (f && f.indicators) || {};
      const fase = (VA.fasesDe(doc) || [])[0] || {}, dt = fase.dates || {};
      // 22/12/2026 (pedido do Marcelo): o detalhe do Land Bank segue a visão de parceria, com o mesmo fluxo da ficha da Visão Geral
      const V = window.OrionViabilidadeCalc, LB = window.OrionLandbankCalc, visao = this.visao || "empreendedor";
      const emp = f && LB && LB.rateioConfigurado(fase) ? f.monthly_cashflow_empreendedor : null;
      const fluxoV = f ? this.fluxoVisao(f.monthly_cashflow || [], emp, visao, visao === "mldu" ? this.pctMlduDoc(doc).p : null) : [];
      if (!fluxoV) return { motivo: visao === "mldu" ? this.textoMldu(item) : "A parceria desta viabilidade não está configurada (aba Permutas): não há visão do parceiro." };
      const c = fluxoV.length ? this.vvIndFluxo(fluxoV.map((m) => Number(m.Fluxo_de_Caixa) || 0), doc, 0) : {};
      // 21/12/2026: o mês 1 do fluxo é a data base do fluxo da viabilidade (a mesma do motor e da ficha da Visão Geral); sem ela, a data mais antiga
      let base = /^\d{4}-\d{2}/.test(String(dt.data_base_fluxo || "")) ? new Date(String(dt.data_base_fluxo).slice(0, 7) + "-01T12:00:00") : null;
      if (!base) ["data_registro", "data_lancamento", "data_inicio_obras", "data_inicio_projetos", "data_inicio_aquisicao", "data_inicio_comercial", "data_inicio_mkt"].forEach((k) => { if (dt[k]) { const x = new Date(String(dt[k]).slice(0, 10) + "T12:00:00"); if (!isNaN(x) && (!base || x < base)) base = x; } });
      const anual = {}, mensal = [];
      fluxoV.forEach((m, i) => {
        const dm = base ? new Date(base.getFullYear(), base.getMonth() + i, 1) : null;
        mensal.push({ Mes: dm ? `${dm.getFullYear()}-${String(dm.getMonth() + 1).padStart(2, "0")}` : "Mês " + (i + 1), Entradas: m.Receitas || 0, Devolucao_Distratos: 0, Tributos: m.Impostos || 0, Terreno: m.Terreno || 0,
          Obras: (m.Obras || 0) - (m.Obras_Proj || 0) - (m.Obras_Adm || 0), Projetos: m.Obras_Proj || 0, Marketing: m.Despesas_Mkt || 0, Comercial: m.Despesas_Com || 0,
          Administrativas: (m.Despesas || 0) - (m.Despesas_Mkt || 0) - (m.Despesas_Com || 0) + (m.Obras_Adm || 0) });
        const ano = base ? String(new Date(base.getFullYear(), base.getMonth() + i, 1).getFullYear()) : "Ano " + (Math.floor(i / 12) + 1);
        const a = anual[ano] || (anual[ano] = { Ano: ano, Entradas: 0, Devolucao_Distratos: 0, Tributos: 0, Terreno: 0, Obras: 0, Projetos: 0, Marketing: 0, Comercial: 0, Administrativas: 0, Total_Saidas: 0, Saldo_Mes: 0, is_forecast: true });
        a.Entradas += m.Receitas || 0; a.Tributos += m.Impostos || 0; a.Obras += (m.Obras || 0) - (m.Obras_Proj || 0) - (m.Obras_Adm || 0); a.Terreno += m.Terreno || 0; a.Projetos += m.Obras_Proj || 0;
        a.Marketing += m.Despesas_Mkt || 0; a.Comercial += m.Despesas_Com || 0; a.Administrativas += (m.Despesas || 0) - (m.Despesas_Mkt || 0) - (m.Despesas_Com || 0) + (m.Obras_Adm || 0);
        a.Total_Saidas += (m.Obras || 0) + (m.Despesas || 0) + (m.Impostos || 0) + (m.Terreno || 0);
      });
      let acc = 0;
      const fluxo_caixa = Object.values(anual).map((a) => { a.Saldo_Mes = a.Entradas - a.Total_Saidas; acc += a.Saldo_Mes; a.Saldo_Acumulado = acc; return a; });
      const vgv = c100.vgv_total || 0; // sempre 100% do empreendimento
      const linD = V && fluxoV.length ? V.dre(fluxoV) : [], lucro = ((linD.find((l) => l.nome === "Lucro líquido") || {}).valor) || 0;
      const dre = linD.map((l) => ({ item: l.nome, valor: l.valor, bold: l.nivel < 2, indent: l.nivel === 2 }));
      // planos: as condições de pagamento da viabilidade (no Órion este quadro vinha fixo para as viabilidades)
      const C = this.C(), bins = {};
      const cj = (() => { const v = (fase.revenue || {}).condicoes_pagamento_json; if (typeof v === "string") { try { return JSON.parse(v); } catch (e) { return []; } } return v || []; })();
      const plano = (cj || []).find((p) => p && p.nome === (fase.revenue || {}).plano_ativo) || (cj || [])[0];
      ((plano && plano.condicoes) || []).forEach((x) => { const n = /vista/i.test(x.nome) ? 1 : parseInt(String(x.nome).replace(/\D/g, ""), 10) || 1; const kk = C.faixaParcelas(n); bins[kk] = (bins[kk] || 0) + (Number(x.perc) || 0); });
      const expo = c.exposicao_maxima || 0;
      // 07/12/2026: velocidade de vendas pela curva de vendas da viabilidade (sem distratos), a partir do mês 1 do fluxo
      const velocidade_vendas = this.velocidadeViab(doc, bins);
      return { viab: true, doc, tir_mensal: c.tir_am, tir_anual: c.tir_aa, mtir_mensal: c.mtir_am, mtir_anual: c.mtir_aa, rent_inv: vgv > 0 ? (lucro / vgv) * 100 : 0, sem_exposicao: !(expo < 0),
        exposicao_maxima: expo, periodo_exposicao: c.periodo_exposicao || 0, payback: c.payback || 0, vida: c.vida || 0, exposicao_caixa_vgv: vgv ? (Math.abs(expo) / vgv) * 100 : 0,
        dre, fluxo_caixa, fluxo_mensal: mensal, planos_vendas: C.planosDasVendas ? C.planosDasVendas(bins) : { curto_longo: [], distribuicao: [] }, velocidade_vendas, total_units: 0, total_sold: 0, total_returned: 0, total_balance: 0,
        vgv_estoque: 0, estoque_unidades: 0 };
    },
    graficoRosca(cl) {
      const v = cl.map((x) => Number(x.value) || 0), tot = v.reduce((s, x) => s + x, 0) || 1, cores = ["#105436", "#94a3b8"];
      let ang = -Math.PI / 2;
      const R = 70, r = 50, cx = 110, cy = 95;
      const arcos = v.map((x, i) => {
        const a0 = ang, a1 = ang + (x / tot) * Math.PI * 2 - (x > 0 && x < tot ? 0.03 : 0); ang += (x / tot) * Math.PI * 2;
        if (x <= 0) return "";
        if (x >= tot) return `<circle cx="${cx}" cy="${cy}" r="${(R + r) / 2}" fill="none" stroke="${cores[i]}" stroke-width="${R - r}"/>`;
        const p = (a, rr) => `${cx + rr * Math.cos(a)},${cy + rr * Math.sin(a)}`, g = a1 - a0 > Math.PI ? 1 : 0;
        const meio = (a0 + a1) / 2, lx = cx + R * 1.32 * Math.cos(meio), ly = cy + R * 1.32 * Math.sin(meio);
        return `<path d="M${p(a0, R)} A${R},${R} 0 ${g} 1 ${p(a1, R)} L${p(a1, r)} A${r},${r} 0 ${g} 0 ${p(a0, r)} Z" fill="${cores[i]}"/><text x="${lx}" y="${ly}" font-size="11" font-weight="600" fill="#64748b" text-anchor="${lx > cx ? "start" : "end"}" dominant-baseline="central">${x.toFixed(1).replace(".", ",")}%</text>`;
      }).join("");
      return `<svg viewBox="-40 0 300 190" width="100%" height="190">${arcos}</svg>`;
    },
    graficoBarras(dist) {
      const d = dist.filter((x) => (x.curto || 0) + (x.longo || 0) > 0 || true);
      const W = 420, H = 190, L = 34, B = 34, T = 16, mx = Math.max(10, ...d.map((x) => Math.max(x.curto || 0, x.longo || 0)));
      const topo = Math.ceil(mx / 10) * 10, bw = (W - L) / (d.length || 1);
      const y = (v) => T + (H - B - T) * (1 - v / topo);
      return `<svg viewBox="0 0 ${W} ${H + 18}" width="100%" height="${H + 18}">
        ${[0, 0.25, 0.5, 0.75, 1].map((t) => `<line x1="${L}" x2="${W}" y1="${y(topo * t)}" y2="${y(topo * t)}" stroke="#e2e8f0" stroke-dasharray="3 3"/><text x="${L - 4}" y="${y(topo * t) + 3}" font-size="10" fill="#64748b" text-anchor="end">${Math.round(topo * t)}%</text>`).join("")}
        ${d.map((x, i) => { const v = x.curto || x.longo || 0, cor = x.curto ? "#105436" : "#94a3b8", w = Math.min(34, bw * 0.55), xx = L + i * bw + (bw - w) / 2; return `${v > 0 ? `<rect x="${xx}" y="${y(v)}" width="${w}" height="${H - B - y(v)}" rx="3" fill="${cor}"><title>${this.esc(x.name)}: ${String(v).replace(".", ",")}%</title></rect><text x="${xx + w / 2}" y="${y(v) - 4}" font-size="9" font-weight="600" fill="#64748b" text-anchor="middle">${String(v).replace(".", ",")}%</text>` : ""}<text x="${L + i * bw + bw / 2}" y="${H - B + 16}" font-size="10" fill="#64748b" text-anchor="middle">${this.esc(x.name)}</text>`; }).join("")}
        <circle cx="${W / 2 - 70}" cy="${H + 8}" r="5" fill="#105436"/><text x="${W / 2 - 60}" y="${H + 12}" font-size="10" fill="#105436">Plano Curto</text><circle cx="${W / 2 + 20}" cy="${H + 8}" r="5" fill="#94a3b8"/><text x="${W / 2 + 30}" y="${H + 12}" font-size="10" fill="#64748b">Plano Longo</text></svg>`;
    },
    htmlDetalhe() {
      const C = this.C();
      const lista = this.linhasLista();
      const item = lista.find((r) => r.id === this.aberto);
      if (!item) return `<div style="padding:20px">Empreendimento não encontrado. <button type="button" class="btn btn-secondary" onclick="OrionObrasApp.voltar()">Voltar</button></div>`;
      const ehObra = item.tipo === "obra";
      const sel = window.MlSelectUnico ? MlSelectUnico.html({ id: "oob-sel", label: "Selecione o empreendimento", items: lista.slice().sort((x, y) => String(x.nome || "").localeCompare(String(y.nome || ""), "pt-BR", { sensitivity: "base" })).map((r) => ({ id: r.id, label: r.nome })), selectedId: item.id, largura: "340px", semId: true, placeholder: "Digite o nome ou escolha na lista..." })
        : `<div><label class="ml-emp-filter-label">Selecione o empreendimento</label><select class="idx-select" style="height:40px;min-width:320px" onchange="OrionObrasApp.abrir(this.value)">${lista.map((r) => `<option value="${this.esc(r.id)}" ${r.id === item.id ? "selected" : ""}>${this.esc(r.nome)}</option>`).join("")}</select></div>`;
      const barra = `<div class="oac-nao-imprime">${window.OrionFiltros.grade([{ campos: [
          `<div class="ofg-f ofg-span2">${sel}</div>`,
          // 22/12/2026: Empreendedor, Parceiro e MLDU, também nas viabilidades sem obra (Land Bank)
          window.OrionFiltros.campo("Visão de parceria", `<select class="idx-select" onchange="OrionObrasApp.setVisao(this.value)">${this.opcoesVisao(this.visao)}</select>`)] }],
          `<button type="button" class="btn oac-out" onclick="OrionObrasApp.comoLemos=true;OrionObrasApp.render()">Como lemos estes números</button>
            ${window.ViabIntegra ? ViabIntegra.botao("obras") : ""}
            ${ehObra && typeof this.vvDaObra === "function" && this.vvDaObra(item) ? `<button type="button" class="btn oac-out" onclick="OrionObrasApp.abrirTelaVV('${this.esc(item.id)}')">Viabilidade × realizado</button>` : ""}
            ${ehObra ? `<button type="button" class="btn oac-out" ${this.carregando ? "disabled" : ""} title="Relê só o ano passado e o atual; os anos já fechados ficam como estavam" onclick="OrionObrasApp.atualizar('${this.esc(item.id)}')">⟳ Atualizar com o Sienge</button>` : ""}
            ${ehObra ? `<button type="button" class="btn oac-out" ${this.carregando ? "disabled" : ""} title="Relê o caixa inteiro desde ${this.ANO_SIENGE} (mais demorado). Use quando houver lançamento retroativo em ano já fechado." onclick="OrionObrasApp.atualizar('${this.esc(item.id)}', true)">⟳ Reler desde ${this.ANO_SIENGE}</button>` : ""}
            <button type="button" class="btn btn-primary" title="Excel com tudo o que está nesta tela: indicadores, DRE, planos, velocidade de vendas e fluxo de caixa (por ano, por mês e lançamentos)" onclick="OrionObrasApp.exportarFluxo(true)">⬇ Exportar Excel</button>`, { acaoCls: ehObra ? "ofg-acao-linha" : "ofg-acao3" })}${ehObra ? this.htmlNotaLeitura(item) : ""}</div>`;
      let d;
      if (ehObra) {
        if (this.visao === "mldu" && this.semMldu(item)) return barra + `<div class="oac-card" style="padding:28px;text-align:center;color:#92400e">${this.esc(this.textoMldu(item))}</div>`;
        const acts = this.actsDe(item, this.visao, false);
        if (!acts) return barra + `<div class="oac-card" style="padding:28px;text-align:center;color:#64748b">Este empreendimento ainda não foi lido do Sienge. Clique em <b>Atualizar com o Sienge</b> (lê vendas, realizado e contas em aberto de ${item.membros.map((m) => m.cc).join(", ")}).</div>`
          ;
        d = C.detalheGrupo(acts, this.tmaDe(item.membros.map((m) => m.cc)));
        // 21/12/2026: 1º mês do caixa e lançamento como na ficha da Visão Geral (fichaObra), para os cartões mostrarem as datas
        const cf = {}; acts.forEach((a) => Object.entries(a.final_cf_dict || {}).forEach(([m, v]) => { if (/^\d{4}-\d{2}$/.test(m)) cf[m] = (cf[m] || 0) + v; }));
        d._mes1 = Object.keys(cf).sort()[0] || "";
        // 22/12/2026: exposição ÷ VGV do empreendimento inteiro (100%), como na Visão Geral
        const v100 = this.visao === "consolidado" ? d.vgv_total : (item.kpis || {}).vgv_total || 0;
        d.exposicao_caixa_vgv = v100 > 0 ? (Math.abs(d.exposicao_maxima || 0) / v100) * 100 : 0;
        d._lanc = this.cache[item.chave].centros.flatMap((c) => ((c.entrada || {}).vendas || []).filter((v) => v.categoria === "VGV Vendido").map((v) => v.mes)).sort()[0] || "";
      } else {
        d = this.detalheViab(item);
        if (d && d.motivo) return barra + `<div class="oac-card" style="padding:28px;text-align:center;color:#92400e">${this.esc(d.motivo)}</div>`;
        if (d) { const m0 = ((d.fluxo_mensal || [])[0] || {}).Mes; d._mes1 = /^\d{4}-\d{2}$/.test(String(m0 || "")) ? m0 : ""; const dl = (((window.OrionViabilidadesApp.fasesDe(d.doc) || [])[0] || {}).dates || {}).data_lancamento; d._lanc = dl ? String(dl).slice(0, 7) : ""; }
      }
      if (!d) return barra + `<div class="oac-card" style="padding:28px;text-align:center;color:#64748b">Não encontrei a viabilidade deste item. Abra Viabilidade › Viabilidades e clique em Atualizar.</div>`;
      this._detalheAtual = { item, d };
      const P = (v) => (v == null ? "n/d" : this.P(v));
      const kpis = `<div class="oac-kpis" style="grid-template-columns:repeat(5,minmax(0,1fr))">
          ${this.kpi("TIR Mensal", P(d.tir_mensal))}${this.kpi("TIR Anual", P(d.tir_anual))}${this.kpi("MTIR Mensal", this.P(d.mtir_mensal || 0))}${this.kpi("MTIR Anual", this.P(d.mtir_anual || 0))}${this.kpi("Rentabilidade do Investimento", d.rent_inv == null ? "—" : this.P(d.rent_inv))}
          ${this.kpi("Exposição Máxima de Caixa", this.R$(d.exposicao_maxima || 0), "neg")}${(() => {
            // 21/12/2026 (pedido do Marcelo): o mês é contado desde o 1º mês do caixa; mostra a data e, no payback, os meses após o lançamento (como a Visão Geral)
            const LB = window.OrionLandbankCalc, m1 = d._mes1, ok = LB && m1, mA = (s) => this.mesAno(s);
            const dExp = ok && d.periodo_exposicao ? LB.somaMeses(m1, d.periodo_exposicao - 1) : "", dPb = ok && !d.sem_exposicao && d.payback ? LB.somaMeses(m1, d.payback - 1) : "";
            const apos = dPb && d._lanc ? LB.difMeses(d._lanc, dPb) : null;
            const meses = (n) => `${n} ${Math.abs(n) === 1 ? "mês" : "meses"}`;
            // decisão do Marcelo (21/12/2026): o número em destaque é o mês contado desde o 1º gasto (o mesmo da Visão Geral)
            // 21/12/2026 (Marcelo e gerente): ficam as duas leituras, cada uma com o seu rótulo
            const vPb = d.sem_exposicao ? "Sem exposição" : `${meses(d.payback || 0)} <span style="font-size:0.72rem;font-weight:600;color:#4a6355">desde o 1º gasto</span>`;
            const subPb = dPb ? [apos != null ? `<b>${meses(apos)} após o lançamento</b>` : "", `payback em ${mA(dPb)}`, `1º gasto ${mA(m1)}`, d._lanc ? `lançamento ${mA(d._lanc)}` : ""].filter(Boolean).join(" · ") : "";
            return this.kpi("Período (Exposição)", dExp ? `${this.N(d.periodo_exposicao)}º mês · ${mA(dExp)}` : this.N(d.periodo_exposicao || 0), "", dExp ? `pior saldo do caixa · contado desde o 1º gasto (${mA(m1)})` : "")
              + this.kpi("Payback", vPb, "", subPb);
          })()}${this.kpi("Vida", this.N(d.vida || 0))}${this.kpi("Exposição de Caixa / VGV", this.P(d.exposicao_caixa_vgv || 0))}</div>`;
      const nomeDre = (t) => { const s = String(t || ""); return s === s.toUpperCase() && /[A-Z]/.test(s) ? s.charAt(0) + s.slice(1).toLowerCase() : s; };
      const dre = `<div class="oac-card"><h3>DRE</h3><table class="cc-table" style="font-size:0.8rem"><colgroup><col><col style="width:170px"></colgroup><tbody>${d.dre.map((r) => `<tr><td style="${r.indent ? "padding-left:22px;color:#4a6355" : ""}${r.bold ? "font-weight:800;color:#1c2e24" : ""}">${this.esc(nomeDre(r.item))}</td><td class="is-right" style="${r.bold ? "font-weight:800;" : ""}${typeof r.valor === "number" && r.valor < 0 ? "color:#b91c1c" : ""}">${r.is_percentage ? this.esc(String(r.valor).replace(".", ",")) : this.R$(r.valor)}</td></tr>`).join("")}</tbody></table></div>`;
      const pv = d.planos_vendas || { curto_longo: [], distribuicao: [] };
      const temPlanos = (pv.curto_longo || []).some((x) => x.value > 0);
      const planos = `<div class="oac-card"><h3>Planos contratados</h3>${temPlanos ? `<div style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.9fr);gap:8px;padding:12px 14px;align-items:center">
          <div>${this.graficoRosca(pv.curto_longo)}<div style="font-size:0.66rem;color:#64748b;font-weight:600">**Plano Curto: Até 48x<br>e Plano Longo: de 60x até 180x</div></div><div>${this.graficoBarras(pv.distribuicao.filter((x) => x.curto || x.longo))}</div></div>
          ${d.viab ? `<div style="font-size:0.68rem;color:#64748b;padding:0 14px 10px">Viabilidade sem vendas: percentual do VGV pelas condições do plano de pagamento da viabilidade.</div>` : ""}` : `<div style="padding:24px;text-align:center;color:#64748b;font-size:0.85rem">Sem contratos de venda para montar os planos.</div>`}</div>`;
      let vel = "";
      (d.velocidade_vendas || []).forEach((a) => {
        const ab = !!this.velAbertos[a.ano];
        vel += `<tr class="oac-ano" onclick="OrionObrasApp.alternarAno('${a.ano}')"><td>${ab ? "▾" : "▸"} ${a.ano}</td><td class="is-center">${a.vendas}</td><td class="is-center">${a.distratos > 0 ? a.distratos : "-"}</td><td class="is-center">${a.saldo}</td><td class="is-center">${Number(a.perc).toFixed(2).replace(".", ",")}%</td><td class="is-center">${Number(a.vel).toFixed(2).replace(".", ",")}%</td></tr>`;
        // 16/12/2026 (pedido do Marcelo): o mês abre as vendas por plano (faixa de parcelas, a mesma do gráfico Planos contratados)
        if (ab) (a.meses || []).forEach((m) => {
          const pl = m.planos || {}, ks = ORDEM_PLANOS.filter((k) => pl[k]).concat(Object.keys(pl).filter((k) => ORDEM_PLANOS.indexOf(k) < 0));
          const abM = ks.length && !!this.velAbertos[m.mes];
          vel += `<tr ${ks.length ? `class="oac-mes" style="cursor:pointer" onclick="OrionObrasApp.alternarAno('${m.mes}')"` : ""}><td style="padding-left:28px">${ks.length ? (abM ? "▾ " : "▸ ") : ""}${MESES[Number(String(m.mes).slice(5, 7)) - 1] || m.mes}</td><td class="is-center">${m.vendas}</td><td class="is-center">${m.distratos > 0 ? m.distratos : "-"}</td><td class="is-center">${m.saldo}</td><td class="is-center">${Number(m.perc).toFixed(2).replace(".", ",")}%</td><td class="is-center">${Number(m.vel).toFixed(2).replace(".", ",")}%</td></tr>`;
          if (abM) ks.forEach((k) => { const q = pl[k], sd = (q.vendas || 0) - (q.distratos || 0); vel += `<tr style="color:#4a6355;font-size:0.92em"><td style="padding-left:52px">${this.esc(k === "Até 6X" ? "Até 6x" : k)}</td><td class="is-center">${q.vendas || "-"}</td><td class="is-center">${q.distratos > 0 ? q.distratos : "-"}</td><td class="is-center">${sd}</td><td class="is-center">${m.saldo ? ((sd / m.saldo) * 100).toFixed(2).replace(".", ",") + "% do mês" : "–"}</td><td class="is-center"></td></tr>`; });
        });
      });
      const vt = (d.velocidade_vendas || []).reduce((s, a) => ({ v: s.v + a.vendas, d: s.d + a.distratos, s: s.s + a.saldo, p: s.p + a.perc, ve: s.ve + a.vel }), { v: 0, d: 0, s: 0, p: 0, ve: 0 });
      const velT = `<div class="oac-card"><h3>Velocidade de vendas</h3><div class="cc-scroll" style="max-height:420px"><table class="cc-table" style="font-size:0.78rem"><thead><tr><th>Ano / mês</th><th class="is-center">Vendas</th><th class="is-center">Distratos</th><th class="is-center">Saldo</th><th class="is-center">% sobre total vendido</th><th class="is-center">Velocidade</th></tr></thead>
          <tbody>${vel || `<tr><td colspan="6" style="text-align:center;padding:14px">Nenhum dado de velocidade de vendas disponível.</td></tr>`}${vel ? `<tr class="oob-total"><td>Total</td><td class="is-center">${vt.v}</td><td class="is-center">${vt.d}</td><td class="is-center">${vt.s}</td><td class="is-center">${vt.p.toFixed(2).replace(".", ",")}%</td><td class="is-center">${vt.ve.toFixed(2).replace(".", ",")}%</td></tr>` : ""}</tbody></table></div>${d.viab && vel ? `<div style="font-size:0.68rem;color:#64748b;padding:6px 14px 10px">Viabilidade sem vendas: unidades pela curva de vendas da viabilidade, a partir do mês 1 do fluxo (sem distratos); no mês, divididas pelo % de cada condição do plano de pagamento.</div>` : ""}</div>`;
      const cols = [["Entradas", "Entradas"], ["Devolucao_Distratos", "Dev. Distrato"], ["Tributos", "Tributos"], ["Terreno", "Terreno"], ["Obras", "Obras"], ["Projetos", "Projetos"], ["Marketing", "MKT"], ["Comercial", "Comercial"], ["Administrativas", "Admin"], ["Total_Saidas", "Total Saídas (T)"], ["Saldo_Mes", "Saldo"], ["Saldo_Acumulado", "Saldo acumulado"]];
      const tot = {}; cols.forEach(([k]) => { tot[k] = (d.fluxo_caixa || []).reduce((s, r) => s + (r[k] || 0), 0); });
      const fluxo = `<div class="oac-card"><h3 style="display:flex;align-items:center;gap:10px">Fluxo de caixa <button type="button" class="btn btn-outline oac-nao-imprime" style="margin-left:auto;height:30px;font-size:0.75rem" title="Excel com o fluxo por ano, por mês e cada valor que entra nele (centro, grupo, plano financeiro), na visão escolhida" onclick="OrionObrasApp.exportarFluxo()">⬇ Exportar Excel</button></h3><div class="cc-scroll" style="max-height:60vh"><table class="cc-table or-larga" style="font-size:0.78rem"><thead><tr><th>Ano</th>${cols.map(([, t]) => `<th class="is-right">${t}</th>`).join("")}</tr></thead>
          <tbody>${(d.fluxo_caixa || []).map((r) => `<tr class="${r.is_forecast ? "oac-prev" : ""}"><td style="font-weight:700">${this.esc(r.Ano)}${r.is_forecast ? ` <span class="oac-badge" style="background:#dbeafe;color:#1d4ed8">Previsto</span>` : ""}</td>${cols.map(([k]) => `<td class="is-right">${this.R$(r[k] || 0)}</td>`).join("")}</tr>`).join("") || `<tr><td colspan="${cols.length + 1}" style="text-align:center;padding:14px">Nenhum fluxo de caixa projetado / realizado disponível.</td></tr>`}
          ${(d.fluxo_caixa || []).length ? `<tr class="oob-total"><td>Total</td>${cols.map(([k]) => `<td class="is-right">${k === "Saldo_Acumulado" ? "" : this.R$(tot[k])}</td>`).join("")}</tr>` : ""}</tbody></table></div></div>`;
      const cache = ehObra ? this.cache[item.chave] : null;
      const info = `<div style="font-size:0.72rem;color:#6b8474;margin:-6px 0 12px">${this.esc(item.nome)} · ${this.esc(item.cidade)} · ${this.esc(item.status)} · ${this.badge(item.categoria)}${ehObra ? ` · centros ${item.membros.map((m) => this.esc(m.cc)).join(", ")}${cache ? ` · lido do Sienge em ${new Date(cache.em).toLocaleString("pt-BR")}${cache.por ? " por " + this.esc(cache.por) : ""}` : ""}` : " · números da viabilidade aprovada · visão " + this.nomeVisao(this.visao).de}${this.visao === "mldu" ? " · " + this.esc(this.textoMldu(item)) : ""}${ehObra && this.visao !== "consolidado" ? " · visão " + this.nomeVisao(this.visao).de + ": " + this.esc(item.membros.map((m) => { const par = this.parceriaDoCc(m.cc); return par ? `${m.cc} parceiro ${String(par.pct).replace(".", ",")}% (Parametrização de Parceiro${par.nome ? " " + par.nome : ""})` : null; }).filter(Boolean).join("; ") || "sem Parametrização de Parceiro para estes centros (usa a participação do Órion)") : ""}</div>`;
      return barra + info + kpis + `<div style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:16px;align-items:start"><div>${dre}</div><div>${planos}${velT}</div></div>` + fluxo
;
    },

    /**
     * 16/12/2026 (pedido do Marcelo): Excel do Fluxo de caixa com todos os níveis. Abas: Por ano (a tabela da tela), Por mês e
     * Lançamentos (obra: cada valor que entra no fluxo, por centro × mês × grupo × plano financeiro, na visão escolhida, com o imposto
     * rateado, o terreno informado e as projeções) e Conferência (soma dos lançamentos × tabela, por ano e coluna).
     */
    exportarFluxo(completo) {
      const at = this._detalheAtual;
      if (!at || typeof XLSX === "undefined") { alert("Não foi possível montar o Excel agora. Recarregue a tela e tente de novo."); return; }
      const { item, d } = at;
      const COLS = [["Entradas", "Entradas"], ["Devolucao_Distratos", "Dev. distrato"], ["Tributos", "Tributos"], ["Terreno", "Terreno"], ["Obras", "Obras"], ["Projetos", "Projetos"], ["Marketing", "MKT"], ["Comercial", "Comercial"], ["Administrativas", "Admin"]];
      const SAI = COLS.slice(1).map(([k]) => k), rd = (v) => Math.round((Number(v) || 0) * 100) / 100;
      const linhaTot = (x) => { const ts = SAI.reduce((s, k) => s + (x[k] || 0), 0); return { ts, sd: (x.Entradas || 0) - ts }; };
      const cab = (pri) => pri.concat(COLS.map(([, t]) => t)).concat(["Total saídas", "Saldo", "Saldo acumulado"]);
      const wb = XLSX.utils.book_new(), visao = this.nomeVisao(this.visao).titulo + (item.tipo === "obra" ? "" : " (viabilidade)");
      const info = [[`${item.nome} · ${completo ? "Empreendimento" : "Fluxo de caixa"} · visão ${visao}`], [`Gerado em ${new Date().toLocaleString("pt-BR")} pelo Integra`]];
      // 16/12/2026 (pedido do Marcelo): o "Exportar" do alto da tela (antes abria a impressão do navegador) leva tudo o que está na tela
      if (completo) {
        const pct = (v) => (v == null || !isFinite(v) ? "n/d" : rd(v));
        const ind = info.concat([[], ["Indicador", "Valor"], ["TIR mensal (%)", pct(d.tir_mensal)], ["TIR anual (%)", pct(d.tir_anual)], ["MTIR mensal (%)", pct(d.mtir_mensal || 0)], ["MTIR anual (%)", pct(d.mtir_anual || 0)],
          ["Rentabilidade do investimento (%)", d.rent_inv == null ? "—" : pct(d.rent_inv)], ["Exposição máxima de caixa (R$)", rd(d.exposicao_maxima || 0)], ["Período (exposição, meses)", d.periodo_exposicao || 0],
          ["Payback (meses)", d.sem_exposicao ? "Sem exposição" : d.payback || 0], ["Vida (meses)", d.vida || 0], ["Exposição de caixa / VGV (%)", pct(d.exposicao_caixa_vgv || 0)]]);
        XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(ind), "Indicadores");
        const dre = info.concat([[], ["Linha", "Valor"]]);
        (d.dre || []).forEach((r) => dre.push([(r.indent ? "   " : "") + r.item, r.is_percentage || typeof r.valor !== "number" ? String(r.valor) : rd(r.valor)]));
        XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(dre), "DRE");
        const pv = d.planos_vendas || {}, pl = info.concat([[], ["Plano", "% do total"]]);
        (pv.curto_longo || []).forEach((x) => pl.push([x.name, x.value]));
        pl.push([], ["Faixa de parcelas", "% plano curto", "% plano longo"]);
        (pv.distribuicao || []).forEach((x) => pl.push([x.name === "Até 6X" ? "Até 6x" : x.name, x.curto || 0, x.longo || 0]));
        if (d.viab) pl.push([], ["Viabilidade sem vendas: percentual do VGV pelas condições do plano de pagamento da viabilidade."]);
        XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(pl), "Planos contratados");
        const vel = info.concat([[], ["Ano", "Mês", "Plano (faixa de parcelas)", "Vendas", "Distratos", "Saldo", "% sobre total vendido", "Velocidade (%)"]]);
        (d.velocidade_vendas || []).forEach((a) => {
          vel.push([a.ano, "", "", a.vendas, a.distratos, a.saldo, a.perc, a.vel]);
          (a.meses || []).forEach((m) => {
            vel.push([a.ano, m.mes, "", m.vendas, m.distratos, m.saldo, m.perc, m.vel]);
            const p = m.planos || {};
            ORDEM_PLANOS.filter((k) => p[k]).concat(Object.keys(p).filter((k) => ORDEM_PLANOS.indexOf(k) < 0)).forEach((k) => vel.push([a.ano, m.mes, k === "Até 6X" ? "Até 6x" : k, p[k].vendas || 0, p[k].distratos || 0, (p[k].vendas || 0) - (p[k].distratos || 0), "", ""]));
          });
        });
        XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(vel), "Velocidade de vendas");
      }
      // Por ano
      let acc = 0;
      const ano = info.concat([[], cab(["Ano", "Realizado/Previsto"])]);
      (d.fluxo_caixa || []).forEach((r) => { const { ts, sd } = linhaTot(r); acc += sd; ano.push([r.Ano, r.is_forecast ? "Previsto" : "Realizado"].concat(COLS.map(([k]) => rd(r[k]))).concat([rd(ts), rd(sd), rd(acc)])); });
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(ano), "Por ano");
      // Por mês e lançamentos
      const mes = info.concat([[], cab(["Mês", "Realizado/Previsto"])]);
      if (item.tipo === "obra") {
        const acts = this.actsDe(item, this.visao, false) || [], nomeCc = {};
        (item.membros || []).forEach((m) => { nomeCc[String(m.cc)] = m.nome || ""; });
        const lanc = [].concat(...acts.map((a) => (a.lanc_fluxo || []).map((l) => Object.assign({ cc: a._cc }, l))));
        const pm = {};
        lanc.forEach((l) => { const k = l.mes + "|" + (l.real ? "R" : "P"), x = pm[k] || (pm[k] = { mes: l.mes, real: l.real }); x[l.col] = (x[l.col] || 0) + l.valor; });
        acc = 0;
        Object.values(pm).sort((x, y) => (x.mes + (x.real ? 0 : 1)).localeCompare(y.mes + (y.real ? 0 : 1))).forEach((x) => { const { ts, sd } = linhaTot(x); acc += sd; mes.push([x.mes, x.real ? "Realizado" : "Previsto"].concat(COLS.map(([k]) => rd(x[k]))).concat([rd(ts), rd(sd), rd(acc)])); });
        XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(mes), "Por mês");
        const nomeCol = {}; COLS.forEach(([k, t]) => { nomeCol[k] = t; });
        const lin = info.concat([[], ["Ano", "Mês", "Realizado/Previsto", "Centro de custo", "Nome do centro", "Coluna do fluxo", "Grupo", "Plano financeiro / origem", "Valor"]]);
        lanc.slice().sort((x, y) => (x.mes + x.col + x.cc).localeCompare(y.mes + y.col + y.cc)).forEach((l) => lin.push([l.mes.slice(0, 4), l.mes, l.real ? "Realizado" : "Previsto", l.cc, nomeCc[String(l.cc)] || "", nomeCol[l.col] || l.col, l.grupo, l.categoria, rd(l.valor)]));
        XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(lin), "Lançamentos");
        // conferência: lançamentos × tabela da tela
        const cf = info.concat([[], ["Ano", "Coluna", "Tabela da tela", "Soma dos lançamentos", "Diferença"]]);
        (d.fluxo_caixa || []).forEach((r) => COLS.forEach(([k, t]) => { const s = lanc.filter((l) => l.col === k && l.mes.slice(0, 4) === String(r.Ano)).reduce((s2, l) => s2 + l.valor, 0); cf.push([r.Ano, t, rd(r[k]), rd(s), rd((r[k] || 0) - s)]); }));
        XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(cf), "Conferência");
      } else {
        acc = 0;
        (d.fluxo_mensal || []).forEach((x) => { const { ts, sd } = linhaTot(x); acc += sd; mes.push([x.Mes, "Previsto"].concat(COLS.map(([k]) => rd(x[k]))).concat([rd(ts), rd(sd), rd(acc)])); });
        mes.push([], ["Viabilidade: os números vêm do fluxo mensal da viabilidade aprovada (não há plano financeiro por trás)."]);
        XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(mes), "Por mês");
      }
      XLSX.writeFile(wb, `${completo ? "empreendimento" : "fluxo"}_${String(item.nome || "empreendimento").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^\w]+/g, "_")}_${visao.toLowerCase()}.xlsx`);
    },

    /** Como a obra foi lida: caixa desde quando, cronograma de obra (orçamento no Sienge) e repasse projetado. */
    htmlNotaLeitura(item) {
      const cache = this.cache[item.chave];
      if (!cache) return "";
      const c0 = (cache.centros || [])[0], e = (c0 && c0.entrada) || {};
      const cr = cache.cronograma || null;
      const ex = this.cronogramaLinhas(item, cache), proj = Object.values(ex).reduce((s, l) => s + l.reduce((s2, r) => s2 + r.valor, 0), 0);
      const partes = [];
      partes.push(e.realDesde ? `Caixa realizado desde ${e.realDesde}${e.leitura ? " · última leitura " + this.esc(e.leitura) : ""}` : `<span style="color:#b45309">Leitura antiga (caixa só a partir da primeira venda): clique em Atualizar com o Sienge</span>`);
      if (!cr) partes.push("Cronograma de obra: ainda não lido");
      else if (cr.erro) partes.push(`<span style="color:#b45309">Cronograma de obra: ${this.esc(cr.erro)}</span>`);
      else if (cr.nota) partes.push("Cronograma de obra: " + this.esc(cr.nota));
      else partes.push(`Cronograma de obra (orçamento ${this.esc(cr.building)} no Sienge): ${this.R$(cr.total)}; a desembolsar projetado ${this.R$(proj)}`);
      const acts = this.actsDe(item, "consolidado", false) || [];
      const rep = acts.reduce((s, a) => s + ((a._entrada && a._entrada.previsto) || []).filter((r) => r.projetado === "repasse").reduce((s2, r) => s2 + r.valor, 0), 0);
      if (rep > 0) partes.push(`Repasse projetado ao parceiro: ${this.R$(rep)}`);
      const om = this.avisoOrcadoMkt(item);
      if (om) partes.push(om);
      return `<div style="font-size:0.72rem;color:#64748b;margin-top:6px">${partes.join(" · ")}</div>`;
    },
    /* ---------- Como lemos estes números ---------- */
    htmlComoLemos() {
      const det = this.aberto && this._detalheAtual && this._detalheAtual.item.id === this.aberto ? this._detalheAtual : null;
      const l = this.filtrada();
      let fatos = null;
      if (det) fatos = this.fatosComoLemos(det.item, det.d);
      else if (l.length === 1) { const k = l[0].kpis || {}; fatos = { nome: l[0].nome, fase: l[0].status, estoqueUnidades: 0, vgvEstoque: 0, terreno: 0, obrasPagas: 0, obrasPrevistas: 0, tirAnual: k.tir_anual == null ? null : Number(k.tir_anual), semExposicao: !!k.sem_exposicao, mtirAnual: Number(k.mtir_anual) || 0, payback: Number(k.payback) || 0, exposicao: Number(k.exposicao_max_caixa) || 0 }; }
      return this.htmlComoLemosPara(fatos, "OrionObrasApp.comoLemos=false;OrionObrasApp.render()");
    },
    /** Fatos do painel "Como lemos estes números" a partir do detalhe de um empreendimento (detalheGrupo). */
    fatosComoLemos(item, d) {
      const fc = d.fluxo_caixa || [];
      let pagas = 0, prev = 0, ter = 0;
      fc.forEach((r) => { const o = Math.abs(Number(r.Obras) || 0); ter += Math.abs(Number(r.Terreno) || 0); if (r.is_forecast) prev += o; else pagas += o; });
      const terDre = (d.dre || []).find((r) => /terreno|aquisi[cç][aã]o (de )?[aá]rea/i.test(String(r.item || "")));
      let cron = 0, rep = 0;
      try {
        const cache = this.cache[item.chave];
        if (cache) {
          cron = Object.values(this.cronogramaLinhas(item, cache)).reduce((s, l) => s + l.reduce((s2, r) => s2 + r.valor, 0), 0);
          rep = (this.actsDe(item, "consolidado", false) || []).reduce((s, a) => s + ((a._entrada && a._entrada.previsto) || []).filter((r) => r.projetado === "repasse").reduce((s2, r) => s2 + r.valor, 0), 0);
        }
      } catch (e) { /* sem leitura */ }
      return { nome: item.nome, fase: item.status, estoqueUnidades: d.estoque_unidades || 0, vgvEstoque: d.vgv_estoque || 0, terreno: terDre ? Math.abs(Number(terDre.valor) || 0) : ter, obrasPagas: pagas, obrasPrevistas: prev,
        cronograma: cron, repasse: rep, tirAnual: d.tir_anual, mtirAnual: Number(d.mtir_anual) || 0, payback: Number(d.payback) || 0, semExposicao: !!d.sem_exposicao, exposicao: Number(d.exposicao_maxima) || 0 };
    },
    /** Aviso curto: marketing/comercial do ano seguinte pelo orçado neste empreendimento (21/12/2026), ou "". */
    avisoOrcadoMkt(item) {
      const om = typeof this.orcadoMktDe === "function" ? this.orcadoMktDe(item) : null;
      if (!om) return "";
      const tot = Object.values(om.linhas).reduce((s, l) => s + l.reduce((s2, r) => s2 + r.valor, 0), 0);
      const areas = [...om.areas].map((a) => (a === "marketing" ? "Marketing" : "Comercial")).join(" e ");
      return `<span style="color:#105436">${areas} de ${om.ano} pelo orçado (${this.esc((this._orcMkt.docs || []).join("; ") || "orçamento")}): ${this.R$(tot)}, no lugar do previsto no Sienge</span>`;
    },
    /** Texto do "Como lemos estes números" sobre marketing e comercial do ano seguinte. */
    textoOrcadoMkt() {
      const O = this._orcMkt, ano = O ? O.ano : String(Number(this.hoje().slice(0, 4)) + 1);
      const fonte = !O ? "O orçado ainda está sendo lido; até lá vale o Sienge." : O.docs && O.docs.length ? `Orçado usado agora: ${this.esc(O.docs.join("; "))}.` : `Ainda não há orçado de ${ano}: tudo segue com o Sienge.`;
      return `<p>No ano seguinte (hoje ${ano}), Marketing e Comercial vêm do <b>orçado</b> das áreas, quando o produto tem orçamento: centro de custo do produto com orçado de Marketing (05.02) troca só o marketing; com orçado de Comercial (05.01), só o comercial. Nessa área e nesse ano, o previsto do Sienge sai inteiro (títulos em aberto que vencem no ano e saldo do orçamento da obra), para não contar duas vezes. Continuam com o Sienge: a área sem orçado, o ano atual e os anos depois do ano seguinte. Enquanto não houver orçado do ano seguinte, tudo segue com o que está lançado no Sienge. ${fonte}</p>`;
    },
    /** Painel "Como lemos estes números" (usado no Acompanhamento e na DFC de empreendimentos). extra = html a mais no fim. */
    htmlComoLemosPara(fatos, fecharJs, extra) {
      this.estilosTela();
      const f1 = (v) => (Number(v) || 0).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
      const LB = window.OrionLandbankCalc, cr = LB ? LB.criterios(this.criterios) : null;
      const pb = fatos ? (fatos.semExposicao ? "Sem exposição (o caixa acumulado nunca fica negativo)" : `Payback no ${Math.round(fatos.payback)}º mês do fluxo`) : "";
      const tir = fatos
        ? (fatos.tirAnual == null
          ? `Neste produto a TIR não existe (N/A): o fluxo não tem mês negativo e positivo ao mesmo tempo. A taxa da vida é a MTIR, ${f1(fatos.mtirAnual)}% a.a. ${pb}. Exposição máxima ${this.miPainel(Math.abs(fatos.exposicao))}.`
          : `TIR ${f1(fatos.tirAnual)}% a.a. MTIR ${f1(fatos.mtirAnual)}% a.a. ${pb}. Exposição máxima ${this.miPainel(Math.abs(fatos.exposicao))}.`)
        : "";
      const camada = (cor, t, x) => `<div style="display:flex;gap:10px"><div style="width:6px;border-radius:4px;background:${cor};flex-shrink:0"></div><div><p style="font-weight:700;color:#1c2e24">${t}</p><p>${x}</p></div></div>`;
      const tile = (r, v) => `<div style="flex:1;min-width:120px;border:1px solid #dfe9e3;border-radius:8px;padding:10px;background:#f7faf8"><div style="font-size:0.66rem;font-weight:700;color:#64748b;text-transform:uppercase">${r}</div><div style="font-size:1rem;font-weight:800;color:#105436">${v}</div></div>`;
      const sec = (t, x) => `<section><h4>${t}</h4>${x}</section>`;
      const crit = cr ? `TIR abaixo de ${cr.tir.vermelho}% (vermelho) ou ${cr.tir.amarelo}% (amarelo); lucro líquido / VGV abaixo de ${cr.lucro_vgv.vermelho}% ou ${cr.lucro_vgv.amarelo}%; exposição / VGV acima de ${cr.exposicao_vgv.vermelho}% ou ${cr.exposicao_vgv.amarelo}%; payback após o lançamento acima de ${cr.payback.vermelho} ou ${cr.payback.amarelo} meses. Vermelho vale 2 pontos e amarelo 1: com ${cr.pontos_ruim} pontos ou mais é Ruim, com ${cr.pontos_atencao} ou mais é Atenção, abaixo disso é Bom.` : "";
      return `<div class="oac-painel-fundo" onclick="if(event.target===this){${fecharJs}}"><aside class="oac-painel" role="dialog" aria-modal="true">
        <header><div><div style="font-size:0.66rem;font-weight:800;color:#f37021;text-transform:uppercase;letter-spacing:.06em">Método</div><div style="font-size:1.2rem;font-weight:800;color:#105436">Como lemos estes números</div><div style="font-size:0.8rem;color:#6b8474">${fatos ? this.esc([fatos.nome, fatos.fase].filter(Boolean).join(" · ")) : "O método é o mesmo em todos os produtos. Abra um empreendimento para ver os números desta obra."}</div></div>
          <button type="button" class="btn oac-out" style="height:34px;align-self:flex-start;white-space:nowrap;padding:0 12px" onclick="${fecharJs}">✕ Fechar</button></header>
        <div class="corpo">
          ${fatos ? `<div style="display:flex;gap:8px;flex-wrap:wrap">${tile("Obra paga", this.miPainel(fatos.obrasPagas))}${tile("Obra a pagar (títulos + cronograma do Sienge)", this.miPainel(fatos.obrasPrevistas))}${tile("Saldo do orçamento no cronograma", this.miPainel(fatos.cronograma || 0))}${tile("Terreno", this.miPainel(fatos.terreno))}${tile("Repasse projetado ao parceiro", this.miPainel(fatos.repasse || 0))}</div>` : ""}
          <div style="display:flex;flex-direction:column;gap:12px">
            ${camada("#105436", "1. Pago", "As baixas do Sienge (caixa e bancos), pela visão DFC do Integra, desde 2016 e em todas as empresas dos centros de custo da obra (um custo pago por outra empresa com o centro da obra também entra).")}
            ${camada("#1b8253", "2. Comprometido", "Os títulos em aberto no Sienge, a pagar e a receber, inclusive os vencidos: já lançados, ainda sem baixa. Conta só a fatia do título que é do centro de custo. Os títulos de obra em aberto entram aqui e não contam de novo no saldo do orçamento.")}
            ${camada("#f59e0b", "3. Custo da obra (orçamento e cronograma do Sienge)", "O que falta pagar de obra = os títulos de obra em aberto (camada 2) + o saldo do orçamento da obra no Sienge ainda não pago nem comprometido. O saldo é calculado natureza a natureza: orçamento de obra − obra paga − títulos de obra em aberto; orçamento de projetos − projetos pagos − em aberto; e assim com marketing e comercial. Cada saldo é distribuído do mês que vem em diante, na proporção do cronograma de desembolso da própria natureza (planilhas e o % previsto de cada tarefa por mês); o saldo de obra nunca cai nos meses de projetos. Se o cronograma de uma natureza já acabou, o saldo dela vai todo no mês que vem. Obra com gasto maior que o orçamento fica sem saldo (só os títulos em aberto). Se a leitura do orçamento no Sienge falha no meio, ela não é usada: fica a última leitura completa e a tela avisa. Obra encerrada não tem cronograma. O RAO da Engenharia não entra neste cálculo (decisão de 11/12/2026).")}
            ${camada("#0284c7", "4. Venda do estoque", "As unidades em estoque são vendidas no ritmo médio dos últimos 6 meses que tiveram venda, ao preço médio do m² desses meses, e recebidas nos mesmos planos (número de parcelas) dessas vendas.")}
            ${camada("#7c3aed", "5. Repasse ao parceiro", "A regra da Prestação de Contas do Integra: em cada mês futuro, o que entra e sai nas contas da parceria vezes o % do parceiro (Parametrização de Parceiro). Despesa bancária e os próprios repasses ficam fora. O resultado é pago no mês seguinte; mês negativo acumula e é abatido dos meses seguintes. Repasses já lançados em aberto no Sienge são descontados para não contar duas vezes. Só na visão consolidada; em sociedade não se aplica.")}
          </div>
          ${fatos && fatos.estoqueUnidades > 0 ? `<p style="background:#f0f9ff;border-radius:8px;padding:8px 10px">Estoque neste produto: ${fatos.estoqueUnidades} unidades${fatos.vgvEstoque > 0 ? " · " + this.miPainel(fatos.vgvEstoque) : ""}.</p>` : ""}
          ${sec("O que fica fora do fluxo", "<p>Aportes e dividendos (grupo 11 da DFC) são dinheiro de sócio, não resultado do empreendimento. AFAC e contas fora da visão DFC (transferências) também ficam fora. Distratos aparecem à parte, como devolução.</p>")}
          ${sec("Marketing e comercial do ano seguinte", this.textoOrcadoMkt())}
          ${sec("Impostos", "<p>O que já foi pago entra como pago. O PIS, a COFINS, o IRPJ e a CSLL sobre as vendas são pagos no Sienge num centro da empresa (ex.: 70100), não nos centros da obra: cada pagamento é dividido entre os centros pela receita de vendas (PIS/COFINS: a do mês anterior ao pagamento; IRPJ/CSLL: a do último trimestre fechado), sobre a receita de todos os centros da empresa que entram na base de imposto. A parte da receita de fora das obras fica com a empresa. Esse rateio é lido em segundo plano ao abrir a tela. Nos centros da obra ficam também as retenções de fornecedores (INSS, ISS). Para o futuro vale a regra da tela Estimativas do Integra (Lucro Presumido, alíquotas da tela Fiscal), sobre a carteira a receber e a venda do estoque, mais o já recebido no mês e no trimestre correntes que ainda não pagou imposto: PIS 0,65% e COFINS 3% sobre vendas e serviços, no mês seguinte; IRPJ 15% e CSLL 9% sobre a base presumida do trimestre (vendas 8% e 12%, serviços 32%, receitas financeiras 100%), no mês seguinte ao fim do trimestre. O adicional de 10% do IRPJ é da empresa: soma o lucro presumido de todas as obras dela no trimestre, aplica acima de R$ 60 mil e divide entre as obras na proporção da base de cada uma (receita da empresa fora das obras não entra, por isso o adicional pode sair um pouco menor). Centro de parceiro, ou com \"imposto pago pela empresa\" desmarcado no cadastro, fica fora. Lucro recebido, dividendo e aporte não são base.</p>")}
          ${sec("Terreno e repasses ao parceiro", "<p>Terreno no caixa da obra = pagamentos dos centros da obra no grupo AQUISIÇÃO DE NOVAS ÁREAS (planos Aquisição de Terrenos e Distribuição Lucro - Aquisição) e em contas com \"terreno\" no nome, mais o terreno informado em Configurar obras. O grupo REPASSES TERRENISTAS (planos Repasses e Adiantamento a Parceiros) não é aquisição de terreno: é a parte do resultado distribuída ao parceiro pela parceria, quando o terreno é dele (comprado antes da parceria). Nas visões Empreendedor, Parceiro e MLDU esses repasses, pagos e projetados, ficam fora do fluxo, porque a parte do parceiro já sai pelo % da Parametrização de Parceiro; contá-los de novo tiraria duas vezes a parte dele. Por isso Empreendedor + Parceiro = caixa da obra sem os repasses.</p><p>Sociedade (ex.: Vercellino SPE, Morada dos Ipês II e Reserva dos Ipês): o repasse aos sócios é pago nos centros dos sócios, fora das obras (plano Distribuição Lucro - Repasse). Ele entra como repasse ao parceiro nas visões Empreendedor e Consolidada: o pago, dividido entre as obras da sociedade pela receita de vendas do mês; o futuro, com o mesmo % do realizado (repasse pago acumulado ÷ vendas recebidas acumuladas) sobre as vendas a receber, no mês seguinte.</p>")}
          ${sec("Visão de parceria", "<p>Consolidada: 100% do caixa da obra. Empreendedor e parceiro: cada conta vezes o % da Parametrização de Parceiro; as contas marcadas como \"não se aplica\" ficam 100% do empreendedor. A visão escolhida muda todos os valores; só o VGV bruto e os dados do projeto (lotes, área, ticket e datas) ficam sempre no total do empreendimento.</p><p><b>MLDU:</b> a parte da Moura Leite = números do empreendedor × % da Moura Leite dentro do empreendedor. Obras do Sienge (e viabilidades ligadas a elas): o % MLDU da empresa de cada centro no cadastro de Empresas. Land Bank: o % da Moura Leite em Percentuais dos empreendimentos ÷ o % do empreendedor na viabilidade; Terras de Itu e Parque Cidade II, feitos em SPE, usam o % da empresa. No Zarif a parte do empreendedor é toda da MLDU. Quando a Moura Leite é todo o lado empreendedor, as duas visões saem iguais. Em qualquer visão da viabilidade, TIR acima de 10.000% ao ano não aparece (quem quase não investe não tem TIR com leitura). Na sociedade Vercellino, o % da empresa é aplicado antes do repasse aos outros sócios, para não descontar a parte deles duas vezes. Sem % cadastrado, a visão mostra – e o motivo.</p>")}
          ${sec("VGV e estoque", "<p>O VGV vendido soma os contratos de venda, sem os distratos. O estoque é a área que ainda não vendeu vezes o preço médio do m² dos últimos 6 meses com venda. VGV total = vendido + estoque.</p>")}
          ${sec("DRE", "<p>É caixa, não competência: receita bruta = tudo o que entra; redutor = impostos; custo = terreno, projetos e obras; despesas = marketing, comercial, administrativas e funding; lucro líquido operacional = receita líquida − custo − despesas. Não é o VGV dos contratos.</p>")}
          ${sec("TIR, MTIR e VPL", `<p>A TIR é a taxa mensal que zera o fluxo mensal, levada ao ano ((1 + taxa)^12 − 1). Só existe quando o fluxo tem meses negativos e positivos; sem investimento, aparece N/A. A MTIR usa a TMA (12% a.a., ou a da viabilidade ligada) para financiar os meses negativos e reinvestir os positivos, e por isso sempre existe. O VPL desconta o fluxo à TMA.</p>${tir ? `<p><b>Neste produto:</b> ${this.esc(tir)}</p>` : ""}`)}
          ${sec("Exposição e payback", "<p>A exposição máxima é o pior saldo acumulado do caixa. O payback é o primeiro mês, depois desse pior momento, em que o acumulado volta a ficar positivo. Se o acumulado nunca fica negativo, aparece \"Sem exposição\". A mesma data do payback é lida de dois jeitos, e as duas leituras aparecem nas telas: <b>desde o 1º gasto</b> conta a partir do 1º mês com caixa da obra (inclui o pré-lançamento: terreno, projetos, infraestrutura) e mostra o tempo total do investimento; <b>após o lançamento</b> conta a partir da 1ª venda e mostra a rapidez do retorno depois de vender. Exemplo, CVA - MRV: 1º gasto em 09/2019, lançamento em 06/2025, payback em 07/2025 = 71 meses desde o 1º gasto = 1 mês após o lançamento. A Avaliação da ficha usa os meses após o lançamento. É a mesma regra das viabilidades. Obra com área própria ou permuta não tem terreno no caixa dos centros: o investimento antes do lançamento fica pequeno e o payback e a TIR saem muito melhores que os de uma viabilidade; a ficha avisa e o terreno pode ser informado em Configurar obras (entra uma vez, pela curva e início informados).</p>")}
          ${sec("Ficha e avaliação", `<p>Viabilidades e obras ligadas a uma viabilidade aprovada usam os números da viabilidade. As obras sem viabilidade usam o Sienge: lotes e área das unidades, VGV vendido + estoque, lançamento na primeira venda, custo de obra pago + a pagar + cronograma, e a visão do empreendedor (sem parceria, 100%). Registro e início de obras não existem no Sienge e ficam "—".</p><p>VGV líquido = VGV × participação da visão escolhida. Nas viabilidades, o VGV já sai sem a comissão. Nas obras do Sienge a comissão de corretagem não passa pelo caixa da obra: vale o valor dos contratos e do estoque, sem descontar comissão.</p>${crit ? `<p>${crit} Os critérios ficam em Viabilidade › Configurações › Premissas › Critérios de avaliação.</p>` : ""}`)}
          ${sec("Atualização com o Sienge", "<p>A primeira leitura de cada obra lê o caixa desde 2016. Depois, \"Atualizar\" relê só o ano passado e o atual; os anos já fechados ficam guardados. As contas em aberto, as vendas, as unidades e o cronograma são lidos inteiros toda vez. Para lançamento retroativo em ano fechado, use \"Reler desde 2016\" no detalhe da obra.</p>")}
          ${extra || ""}</div></aside></div>`;
    }
  });

  /* tela: título, abas Visão Geral / Empreendimentos e o painel do método, em volta do que orion-obras.js já desenha */
  A.render = function () {
    if (window.OrionObrasDfcApp && document.getElementById("orion-obras-dfc-root") && document.getElementById("orion-obras-dfc-root").offsetParent) { try { OrionObrasDfcApp.render(); } catch (e) { /* tela da DFC */ } }
    const root = this.root();
    if (!root) return;
    if (typeof this.garantirEditorConfig === "function") this.garantirEditorConfig();
    if (!this.C()) { root.innerHTML = `<div style="padding:12px;color:#991b1b">Arquivo de cálculo não carregou. Recarregue a página.</div>`; return; }
    this.estilosTela();
    if (!document.getElementById("oob-estilos")) { const st = document.createElement("style"); st.id = "oob-estilos"; st.textContent = ".cc-table tr.oob-total td { background:#105436 !important; color:#fff !important; font-weight:800; }"; document.head.appendChild(st); }
    const cab = this.editor ? "" : `<div class="oac-cab" style="justify-content:flex-end">${this.aberto ? "" : `<button type="button" class="btn oac-out oac-nao-imprime" style="height:40px" onclick="OrionObrasApp.comoLemos=true;OrionObrasApp.render()">Como lemos estes números</button>`}</div>
      <div class="oac-abas oac-nao-imprime"><button type="button" class="oac-aba ${this.aberto || this.telaVV ? "" : "on"}" onclick="OrionObrasApp.voltar()">Visão Geral</button><button type="button" class="oac-aba ${this.aberto && !this.telaVV ? "on" : ""}" onclick="OrionObrasApp.irEmpreendimentos()">Empreendimentos</button><button type="button" class="oac-aba ${this.telaVV ? "on" : ""}" title="A viabilidade aprovada × o acompanhamento, empreendimento a empreendimento" onclick="OrionObrasApp.abrirTelaVV()">Viabilidade × realizado</button></div>`;
    root.innerHTML = `${cab}${this.erro ? `<div style="padding:10px 14px;border:1px solid #fecaca;background:#fef2f2;color:#991b1b;border-radius:8px;margin-bottom:12px">${this.esc(this.erro)}</div>` : ""}
      ${this.aviso ? `<div style="padding:10px 14px;border:1px solid #bbf7d0;background:#f0fdf4;color:#105436;border-radius:8px;margin-bottom:12px">${this.esc(this.aviso)}</div>` : ""}
      ${this.carregando ? `<div style="text-align:center;padding:16px;color:#64748b;"><div class="spinner" style="margin:0 auto 10px;"></div>${this.esc(this.passo || "Aguarde…")}</div>` : ""}
      ${this.editor ? this.htmlEditor() : this.grupos ? (this.telaVV && typeof this.htmlTelaVV === "function" ? this.htmlTelaVV() : this.aberto ? this.htmlDetalhe() : this.htmlLista()) : ""}
      ${this.comoLemos && !this.editor ? this.htmlComoLemos() : ""}`;
    if (window.lucide && window.lucide.createIcons) { try { window.lucide.createIcons(); } catch (e) { /* ícones */ } }
    if (this.editor || !this.grupos) return;
    if (this.telaVV) return; // os seletores da aba são ligados em orion-obras-viabilidade.js
    if (this.aberto) {
      if (window.MlSelectUnico && document.getElementById("oob-sel")) MlSelectUnico.bind("oob-sel", { onSelect: (id) => this.abrir(id) });
      return;
    }
    if (!window.MlEmpresaFilter) return;
    const todas = this.linhasLista();
    const liga = (id, campo, aberto, busca, valores) => {
      if (!document.getElementById(id)) return;
      MlEmpresaFilter.bind(id, {
        toggleOpen: () => { this[aberto] = !this[aberto]; this.render(); },
        close: () => { if (this[aberto]) { this[aberto] = false; setTimeout(() => this.render(), 0); } },
        setQuery: (q) => { this[busca] = q; this.render(); },
        toggleId: (x, on) => { const s = new Set(this[campo]); if (on) s.add(x); else s.delete(x); this[campo] = [...s]; this.render(); },
        selectAll: () => { this[campo] = valores; this.render(); },
        selectNone: () => { this[campo] = []; this.render(); }
      });
    };
    liga("oob-emp", "filtroEmp", "filtroEmpAberto", "filtroEmpBusca", [...new Set(todas.map((r) => r.nome))]);
    liga("oob-cat", "filtroCats", "filtroCatAberto", "filtroCatBusca", [...new Set(todas.map((r) => r.categoria))]);
    liga("oob-st", "filtroSts", "filtroStAberto", "filtroStBusca", [...new Set(todas.map((r) => r.status))]);
  };
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && A.comoLemos) { A.comoLemos = false; A.render(); } });
})();
