/* Órion › Modelagem Financeira › Vendas novas pelas viabilidades do Integra (07/12/2026).
 * Cada linha liga uma viabilidade cadastrada no Integra (Órion › Viabilidades, motor orion-viabilidade-calc.js, cenário
 * base) a uma empresa do modelo, com o % da empresa e o mês de lançamento. A lista começa com o Cadastro do
 * T_Viabilidades da Controladoria (pasta 0+12: empresa de destino, %, lançamento e ativo) e a viabilidade do Integra de
 * nome mais parecido (a versão de nome mais recente); tudo é editável e só vale depois de gravado.
 * O fluxo da viabilidade (parte do empreendedor, mês 1, 2, …) é posto no calendário com o 1º mês de venda no mês de
 * lançamento e multiplicado pelo % da empresa. Gravado: orion_config/modelagem_viabilidades (lista de vínculos). */
(function () {
  const A = window.OrionModelagemApp;
  if (!A) return;
  const PADRAO = [{"cod": "PQC2_LOT", "emp": "Parque Cidade II", "nat": "Loteamento", "modelo": "PARQUE_CIDADE_II", "pct": 1.0, "ativo": true, "lanc": "2028-07", "cc": "15000"}, {"cod": "PQC2_INC", "emp": "Parque Cidade II", "nat": "Incorporacao", "modelo": "PARQUE_CIDADE_II", "pct": 1.0, "ativo": true, "lanc": "2028-07", "cc": "15000"}, {"cod": "ALTAVISTA1", "emp": "Altavista I (Terras de Itu)", "nat": "Loteamento", "modelo": "TERRAS_DE_ITU", "pct": 1.0, "ativo": true, "lanc": "2026-11", "cc": "15300"}, {"cod": "ALTAVISTA2", "emp": "Altavista II (Terras de Itu)", "nat": "Loteamento", "modelo": "TERRAS_DE_ITU", "pct": 1.0, "ativo": true, "lanc": "2029-06", "cc": "14400"}, {"cod": "PIRA1", "emp": "Pirapitingui I", "nat": "Loteamento", "modelo": "PIRAPITINGUI", "pct": 1.0, "ativo": true, "lanc": "2030-10", "cc": "15400"}, {"cod": "PIRA2", "emp": "Pirapitingui II", "nat": "Loteamento", "modelo": "PIRAPITINGUI", "pct": 1.0, "ativo": true, "lanc": "2033-03", "cc": "99002.13"}, {"cod": "PIRA3", "emp": "Pirapitingui III", "nat": "Loteamento", "modelo": "PIRAPITINGUI", "pct": 1.0, "ativo": true, "lanc": "2035-03", "cc": "99002.14"}, {"cod": "RAMOS2", "emp": "Tatui - Reserva dos Ramos II", "nat": "Loteamento", "modelo": "RAMOS", "pct": 1.0, "ativo": true, "lanc": "2029-12", "cc": "10003"}, {"cod": "RAMOS3", "emp": "Tatui - Reserva dos Ramos III", "nat": "Loteamento", "modelo": "RAMOS", "pct": 1.0, "ativo": true, "lanc": "2031-10", "cc": "10003"}, {"cod": "ML_MIRANTE", "emp": "Aracoiaba da Serra - Parque Mirante da Serra (Triade)", "nat": "Loteamento", "modelo": "MOURA_LEITE", "pct": 1.0, "ativo": true, "lanc": "2028-05", "cc": "10001"}, {"cod": "ML_ZARIF1", "emp": "Boituva - Zarif Fase I", "nat": "Loteamento", "modelo": "MOURA_LEITE", "pct": 1.0, "ativo": true, "lanc": "2030-07", "cc": "10003"}, {"cod": "ML_ZARIF2", "emp": "Boituva - Zarif Fase II", "nat": "Loteamento", "modelo": "MOURA_LEITE", "pct": 1.0, "ativo": true, "lanc": "2032-07", "cc": "10004"}, {"cod": "ML_GRANJA", "emp": "Aracariguama - Granja", "nat": "Loteamento", "modelo": "MOURA_LEITE", "pct": 1.0, "ativo": true, "lanc": "2030-08", "cc": "10003"}, {"cod": "ML_MENDONCA", "emp": "Botucatu - Familia Mendonca", "nat": "Loteamento", "modelo": "MOURA_LEITE", "pct": 1.0, "ativo": true, "lanc": "2030-03", "cc": "15200"}, {"cod": "ML_ABAETE", "emp": "Botucatu - Vale do Abaete", "nat": "Loteamento", "modelo": "MOURA_LEITE", "pct": 1.0, "ativo": true, "lanc": "2030-03", "cc": "15500"}, {"cod": "ML_AVARE", "emp": "Avare - Ellenco (ML 40% de 65%)", "nat": "Loteamento", "modelo": "MOURA_LEITE", "pct": 0.615385, "ativo": true, "lanc": "2029-11", "cc": "10002"}, {"cod": "ML_PFELIZ", "emp": "Porto Feliz - Triade (ML 49% de 64%)", "nat": "Loteamento", "modelo": "MOURA_LEITE", "pct": 0.765625, "ativo": true, "lanc": "2030-05", "cc": "10006"}, {"cod": "ML_IGAVETA", "emp": "Aracariguama - Igaveta", "nat": "Loteamento", "modelo": "MOURA_LEITE", "pct": 1.0, "ativo": true, "lanc": "2028-12", "cc": "15700"}, {"cod": "ML_SHIGUENO", "emp": "Itapetininga - Shigueno (Reserva Itapetininga)", "nat": "Loteamento", "modelo": "MOURA_LEITE", "pct": 1.0, "ativo": true, "lanc": "2027-08", "cc": "15800"}, {"cod": "ML_CERRADO", "emp": "Taquarituba - Fazenda Cerrado", "nat": "Loteamento", "modelo": "MOURA_LEITE", "pct": 1.0, "ativo": false, "lanc": "2028-03", "cc": "15900"}, {"cod": "ML_MADUREIRA", "emp": "Aracariguama - Madureira", "nat": "Loteamento", "modelo": "MOURA_LEITE", "pct": 1.0, "ativo": true, "lanc": "2029-07", "cc": "16000"}, {"cod": "ML_CASCATA", "emp": "Botucatu - Bacia do Cascatas (SPA)", "nat": "Loteamento", "modelo": "MOURA_LEITE", "pct": 1.0, "ativo": true, "lanc": "2029-05", "cc": "16300"}, {"cod": "ML_GASTAO", "emp": "Botucatu - Gastao dal Farra", "nat": "Loteamento", "modelo": "MOURA_LEITE", "pct": 1.0, "ativo": true, "lanc": "2028-09", "cc": "16400"}, {"cod": "ML_PQC3", "emp": "Botucatu - Parque Cidade III (Florianopolis III)", "nat": "Loteamento", "modelo": "MOURA_LEITE", "pct": 1.0, "ativo": true, "lanc": "2030-02", "cc": "16500"}, {"cod": "ML_CCESAR1", "emp": "Cerqueira Cesar - Marcelo Toledo Fase I", "nat": "Loteamento", "modelo": "MOURA_LEITE", "pct": 1.0, "ativo": true, "lanc": "2029-10", "cc": "17300"}, {"cod": "ML_CCESAR2", "emp": "Cerqueira Cesar - Marcelo Toledo Fase II", "nat": "Loteamento", "modelo": "MOURA_LEITE", "pct": 1.0, "ativo": true, "lanc": "2032-10", "cc": "17400"}];
  const MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const norm = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();
  const PARE = { DE: 1, DO: 1, DOS: 1, DA: 1, DAS: 1, E: 1, FASE: 1, ML: 1, SPA: 0 };
  const ROM = { I: 1, II: 1, III: 1, IV: 1, V: 1 };
  const toks = (t) => norm(t).split(' ').filter((w) => w && !PARE[w] && !/^\d{2}$|^\d{4}$/.test(w));

  Object.assign(A, {
    viab: null,
    async carregarViab() {
      if (this.viab && (this.viab.pronto || this.viab.lendo)) return;
      this.viab = { lendo: true };
      this.render();
      try {
        if (typeof window.crmCarregarGrupoSobDemanda === 'function') await window.crmCarregarGrupoSobDemanda('orcamento');
        const V = window.OrionViabilidadeCalc;
        if (!V) throw new Error('O motor das viabilidades não carregou.');
        const B = window.OrionBanco;
        const padraoFunding = window.OrionPremissasApp ? JSON.parse(JSON.stringify(window.OrionPremissasApp.FUNDING_PADRAO)) : {};
        const [snap, tax, vin] = await Promise.all([B.getDocs(B.collection(B.db, 'orion_viabilidades')), window.OrionStore.ler('taxas_funding', padraoFunding), window.OrionStore.ler('modelagem_viabilidades', [])]);
        const docs = [];
        snap.forEach((d) => { const x = d.data(); if (x && !x.excluido) { x._id = d.id; docs.push(x); } });
        docs.sort((a, b) => String(a.project_name || '').localeCompare(String(b.project_name || ''), 'pt-BR'));
        const gravados = vin.itens || [];
        const linhas = gravados.length ? gravados.map((x) => Object.assign({}, x)) : PADRAO.map((p) => Object.assign({}, p, { viabId: this.acharViab(p, docs) }));
        let estoque = null;
        try { const hj = new Date(); for (let i = 0; i < 3 && !estoque; i++) { const d = new Date(hj.getFullYear(), hj.getMonth() - i, 1), id = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); const sd = await B.getDoc(B.doc(B.db, 'comercial_estoque_mensal', id)); if (sd && sd.exists()) estoque = sd.data(); } } catch (e) { /* sem foto */ }
        let perc = null;
        try { perc = window.OrionPercentuais ? await window.OrionPercentuais.versaoVigente() : null; } catch (e) { /* sem percentuais */ }
        if (perc) linhas.forEach((l) => { if (!l.percKey) l.percKey = this.acharPerc(l, perc.linhas); });
        this.viab = { pronto: true, docs, taxas: tax.itens || {}, linhas, versao: vin.versao || 0, gravado: !!gravados.length, calc: {}, estoque, perc };
        linhas.forEach((l) => { this.seguirFamilia(l); this.aplicarLancViab(l); });
      } catch (e) { this.viab = { pronto: true, erro: e.message || String(e) }; }
      this.render();
    },
    /** Família da viabilidade (a original e as versões/cenários criados dela, campo versao_de) e a última Aprovada
     *  pela data de criação — a mesma regra do Acompanhamento de empreendimentos (21/12/2026). */
    familiaViab(id) {
      const docs = (this.viab && this.viab.docs) || [];
      const d = id ? docs.find((x) => x._id === id) : null;
      if (!d) return null;
      const raiz = d.versao_de || d._id;
      const membros = docs.filter((x) => x._id === raiz || x.versao_de === raiz);
      const criada = (x) => String(x.created_at || x.criado_em || x.importado_em || x.atualizado_em || '');
      const ap = membros.filter((x) => x.status === 'Aprovado').sort((x, y) => criada(y).localeCompare(criada(x)));
      return { raiz, membros, ultima: ap[0] || null };
    },
    /** Linha não fixada segue sozinha a última versão Aprovada da família; a trocada fica marcada para o aviso da tela. */
    seguirFamilia(l) {
      l._trocou = null;
      const f = this.familiaViab(l.viabId);
      if (!f) return;
      l.familia = f.raiz;
      if (l.fixar || !f.ultima || f.ultima._id === l.viabId) return;
      const antes = this.viab.docs.find((x) => x._id === l.viabId);
      l._trocou = { de: antes ? antes.project_name : l.viabId, para: f.ultima.project_name };
      l.viabId = f.ultima._id;
      this.viab.sujo = true;
    },
    /** Lançamento gravado na própria viabilidade (Marcos Principais › Lançamento; com fases, a mais cedo), 'AAAA-MM'. */
    lancDaViab(id) {
      const doc = id && this.viab && this.viab.docs ? this.viab.docs.find((d) => d._id === id) : null;
      if (!doc) return '';
      let fases = [];
      try { fases = Array.isArray(doc.fases) ? doc.fases : JSON.parse(doc.fases_json || '[]'); } catch (e) { fases = []; }
      const ds = fases.map((f) => String((f && f.dates && f.dates.data_lancamento) || '').slice(0, 7)).concat([String((doc.dates && doc.dates.data_lancamento) || '').slice(0, 7)]).filter((x) => /^\d{4}-\d{2}$/.test(x)).sort();
      return ds[0] || '';
    },
    /** A data da viabilidade manda; o mês digitado só vale quando a viabilidade não tem data de lançamento. */
    aplicarLancViab(l) {
      if (l.lancDigitado == null) l.lancDigitado = l.lanc || '';
      const dv = this.lancDaViab(l.viabId);
      l.lancFonte = dv ? 'viab' : 'digitado';
      l.lanc = dv || l.lancDigitado;
    },
    /** Viabilidade do Integra de nome mais parecido com a linha do Cadastro (numerais romanos têm de ser iguais). */
    acharViab(p, docs) {
      const alvo = toks(p.emp + ' ' + (p.nat === 'Incorporacao' ? 'INCORPORACAO' : p.cod === 'PQC2_LOT' ? 'LOTEAMENTO' : ''));
      const romA = [...new Set(alvo.filter((w) => ROM[w]))].sort().join(',');
      let melhor = null, pts = 0;
      docs.forEach((d) => {
        const t = toks(d.project_name);
        if ([...new Set(t.filter((w) => ROM[w]))].sort().join(',') !== romA) return;
        const n = t.filter((w) => !ROM[w] && alvo.indexOf(w) >= 0).length;
        const recente = /^\d{2}\/\d{2}\/\d{4}/.test(String(d.project_name || '')) ? String(d.project_name).slice(6, 10) + String(d.project_name).slice(3, 5) + String(d.project_name).slice(0, 2) : '';
        const chave = n * 1e9 + (recente ? Number(recente) % 1e8 : 0);
        if (n > 0 && chave > pts) { pts = chave; melhor = d; }
      });
      return melhor ? melhor._id : '';
    },
    /** Linha de Configurações › Percentuais dos empreendimentos de nome mais parecido (chave cod|projeto). */
    acharPerc(l, linhas) {
      const alvo = toks(l.emp + ' ' + (l.nat === 'Incorporacao' ? 'INCORPORACAO' : l.cod === 'PQC2_LOT' ? 'LOTEAMENTO' : ''));
      const romA = [...new Set(alvo.filter((w) => ROM[w]))].sort().join(',');
      let melhor = '', pts = 0;
      (linhas || []).forEach((x) => {
        const t = toks(x.projeto);
        if ([...new Set(t.filter((w) => ROM[w]))].sort().join(',') !== romA) return;
        const n = t.filter((w) => !ROM[w] && alvo.indexOf(w) >= 0).length + (String(x.cod) === String(l.cc) ? 1 : 0);
        if (n > pts) { pts = n; melhor = x.cod + '|' + x.projeto; }
      });
      return melhor;
    },
    /** % da empresa do modelo na viabilidade, pelos Percentuais vigentes: na Moura Leite, a parte dela dentro do
     *  empreendedor (ML ÷ empreendedor); numa SPE, a soma dos sócios ÷ empreendedor (a SPE inteira). */
    pctDe(l) {
      const P = this.viab && this.viab.perc;
      const x = P && l.percKey ? P.linhas.find((y) => y.cod + '|' + y.projeto === l.percKey) : null;
      if (!x || !(Number(x.emp) > 0)) return { p: Number(l.pct) || 0, fonte: 'sem linha nos Percentuais: usa o % do T_Viabilidades', ok: false };
      const E = x.E || {}, ml = Number(E.ML) || 0, soma = Object.values(E).reduce((a, b) => a + (Number(b) || 0), 0);
      const daML = String(l.modelo).toUpperCase() === 'MOURA_LEITE';
      const p = Math.min(1, (daML ? ml : soma) / Number(x.emp));
      const f = (v) => (v * 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 }) + '%';
      return { p, ok: true, fonte: `${x.projeto} (Percentuais ${P.vigencia ? P.vigencia.slice(5) + '/' + P.vigencia.slice(0, 4) : ''}): ${daML ? 'Moura Leite ' + f(ml) : 'sócios ' + f(soma)} de ${f(Number(x.emp))} do empreendedor` };
    },
    /** Resultado mensal da viabilidade na parte do EMPREENDEDOR (sem a do terrenista/parceiro), que é a base do % de pctDe, e sem a
     *  despesa administrativa da viabilidade, que já está nas despesas da empresa (regra dos M_: "G&A fora do modelo"). Correção
     *  aprovada pelo Marcelo em 22/12/2026. O VGV e as colunas _100 continuam de 100% do empreendimento. */
    viabRes(id) {
      const V = window.OrionViabilidadeCalc, st = this.viab;
      if (st.calc[id] !== undefined) return st.calc[id];
      const doc = st.docs.find((d) => d._id === id);
      let r = null;
      if (doc) {
        try {
          const fases = Array.isArray(doc.fases) ? doc.fases : JSON.parse(doc.fases_json || '[]');
          const d = Object.assign({}, doc, { fases });
          const res = fases.map((f, i) => V.calcular(V.faseDoDoc(d, i), null, st.taxas));
          const df = [];
          res.forEach((x) => {
            if (!Array.isArray(x.monthly_cashflow_empreendedor) || !x.monthly_cashflow_empreendedor.length) throw new Error('a viabilidade não trouxe o fluxo do empreendedor');
            x.monthly_cashflow_empreendedor.forEach((m, i) => { const o = df[i] || (df[i] = {}); Object.keys(m).forEach((k) => { if (k !== 'Mes' && k !== 'VGV_Vendido' && typeof m[k] === 'number') o[k] = (o[k] || 0) + m[k]; }); });
            (x.monthly_cashflow || []).forEach((m, i) => { const o = df[i] || (df[i] = {}); o.VGV_Vendido = (o.VGV_Vendido || 0) + (m.VGV_Vendido || 0); ['Receitas', 'Receitas_Juros', 'Impostos', 'Impostos_IRPJ_CSLL'].forEach((k) => { o[k + '_100'] = (o[k + '_100'] || 0) + (m[k] || 0); }); });
          });
          for (let i = 0; i < df.length; i++) { const o = df[i] || (df[i] = {}), adm = o.Despesas_Adm || 0; o.Despesas = (o.Despesas || 0) - adm; o.Fluxo_de_Caixa = (o.Fluxo_de_Caixa || 0) + adm; o.Despesas_Adm = 0; }
          const i0 = Math.max(0, (df || []).findIndex((x) => (x.VGV_Vendido || 0) > 0));
          r = { df: df || [], i0, vgv: (df || []).reduce((s, x) => s + (x.VGV_Vendido || 0), 0) };
        } catch (e) { r = { erro: e.message || String(e) }; }
      }
      st.calc[id] = r;
      return r;
    },
    /** Fluxo da linha no calendário: { 'AAAA': {rec, cus, imp, fun, fl} } × % da empresa. */
    /** Empreendimento já lançado (racional dos empreendimentos em andamento): o que já foi vendido está na carteira
     *  de recebíveis; da viabilidade ficam só os meses de hoje em diante, com as vendas restantes ajustadas ao estoque
     *  real à venda (foto mensal do estoque do Dashboard Comercial) e os recebimentos só dessas vendas novas, pelo mesmo
     *  perfil de pagamento da viabilidade. Obra e despesas: as da viabilidade de hoje em diante. */
    emAndamento(l, r, base) {
      const hj = new Date(), kHoje = hj.getFullYear() * 12 + hj.getMonth();
      const iHoje = kHoje - base;
      if (iHoje <= r.i0) return null;
      const ob = this.viab.estoque && this.viab.estoque.obras ? this.viab.estoque.obras[String(l.cc)] : null;
      const df = r.df, N = df.length, V = df.map((x) => x.VGV_Vendido || 0), R = df.map((x) => x.Receitas_100 || 0);
      // perfil de recebimento de 100% × parte do empreendedor (o fluxo dele tem o acerto do repasse retido, que distorce o perfil)
      const r100 = R.reduce((a, b) => a + b, 0), parte = r100 > 0 ? df.reduce((s, x) => s + (x.Receitas || 0), 0) / r100 : 1;
      // perfil de recebimento por R$ 1 vendido (deconvolução a partir do 1º mês de venda)
      const K = new Array(N).fill(0), v0 = V[r.i0];
      if (!(v0 > 0)) return null;
      for (let j = 0; r.i0 + j < N; j++) { let a = R[r.i0 + j]; for (let s2 = 1; s2 <= j; s2++) a -= V[r.i0 + s2] * K[j - s2]; K[j] = a / v0; }
      const vTot = V.reduce((a, b) => a + b, 0), vRest = V.slice(Math.max(0, iHoje)).reduce((a, b) => a + b, 0);
      let f = 1, nota = 'sem foto do estoque: vendas restantes como na viabilidade';
      if (ob && ob.total > 0 && vRest > 0) {
        const c = ob.cont || {}, aVenda = (c.D || 0) + (c.C || 0) + (c.P || 0);
        f = (vTot * aVenda / ob.total) / vRest;
        nota = `${aVenda} de ${ob.total} lotes à venda (foto ${this.viab.estoque.mes}); vendas restantes da viabilidade × ${f.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}`;
      }
      const vN = V.map((x, i) => (i >= iHoje ? x * f : 0)), rec = new Array(N).fill(0);
      for (let s2 = Math.max(0, iHoje); s2 < N; s2++) if (vN[s2]) for (let t = s2; t < N; t++) rec[t] += vN[s2] * K[t - s2] * parte;
      return { iHoje, vN, rec, nota };
    },
    /** Fluxo da linha no calendário, mês a mês: { 'AAAA-MM': {rec, cus, imp, fun, fl, vgv} } × % da empresa. */
    viabMeses(l) {
      const r = l.viabId ? this.viabRes(l.viabId) : null;
      if (!r || r.erro || !/^\d{4}-\d{2}$/.test(l.lanc || '')) return null;
      const base = Number(l.lanc.slice(0, 4)) * 12 + Number(l.lanc.slice(5, 7)) - 1 - r.i0;
      const p = this.pctDe(l).p, out = {};
      const and = this.emAndamento(l, r, base);
      l._nota = and ? and.nota : '';
      const chave = (k) => Math.floor(k / 12) + '-' + String((k % 12) + 1).padStart(2, '0');
      r.df.forEach((x, i) => {
        if (and && i < and.iHoje) return;
        const k = chave(base + i);
        const o = out[k] || (out[k] = { rec: 0, cus: 0, imp: 0, fun: 0, fl: 0, vgv: 0, ret: 0 });
        const cus = (x.Obras || 0) + (x.Despesas || 0) + (x.Terreno || 0), fun = (x.Funding_Entrada || 0) - (x.Funding_Despesas || 0) - (x.Funding_Amortizacao || 0);
        if (and) {
          const recV = x.Receitas_100 || 0, imp = recV > 0 ? (x.Impostos_100 || 0) * and.rec[i] / recV : 0;
          o.vgv += and.vN[i] * p; o.rec += and.rec[i] * p; o.cus += cus * p; o.imp += imp * p; o.fun += fun * p;
          o.fl += (and.rec[i] - cus - imp + fun) * p;
        } else {
          o.vgv += (x.VGV_Vendido || 0) * p; o.rec += (x.Receitas || 0) * p; o.cus += cus * p;
          o.imp += (x.Impostos || 0) * p; o.fun += fun * p; o.fl += (x.Fluxo_de_Caixa || 0) * p; o.ret += ((x.Fluxo_de_Caixa || 0) - (x.Receitas || 0) + cus + (x.Impostos || 0) - fun) * p;
        }
      });
      return out;
    },
    /** O mesmo fluxo somado por ano. */
    viabAnos(l) {
      const m = this.viabMeses(l);
      if (!m) return null;
      const out = {};
      Object.entries(m).forEach(([k, x]) => { const o = out[k.slice(0, 4)] || (out[k.slice(0, 4)] = { rec: 0, cus: 0, imp: 0, fun: 0, fl: 0, vgv: 0, ret: 0 }); Object.keys(x).forEach((c) => { o[c] += x[c]; }); });
      return out;
    },
    setViab(i, campo, valor) {
      const l = this.viab.linhas[i]; if (!l) return;
      if (campo === 'pct') l.pct = Math.max(0, Math.min(100, Number(String(valor).replace(',', '.')) || 0)) / 100;
      else if (campo === 'ativo') l.ativo = !!valor;
      else if (campo === 'lanc') { l.lancDigitado = valor; this.aplicarLancViab(l); }
      else if (campo === 'fixar') { l.fixar = !!valor; if (!l.fixar) this.seguirFamilia(l); this.aplicarLancViab(l); }
      else if (campo === 'viabId') {
        // escolher à mão uma versão que não é a última aprovada da família fixa a linha nela
        l.viabId = valor; l._trocou = null;
        const f = this.familiaViab(valor);
        l.familia = f ? f.raiz : '';
        l.fixar = !!(f && f.ultima && f.ultima._id !== valor);
        this.aplicarLancViab(l);
      } else l[campo] = valor;
      this.viab.sujo = true; this.render();
    },
    async gravarViab() {
      const st = this.viab;
      if (!this.ehAdmin()) { st.msg = 'Só administrador grava os vínculos.'; this.render(); return; }
      try {
        const r = await window.OrionStore.ler('modelagem_viabilidades', []);
        st.versao = await window.OrionStore.gravar('modelagem_viabilidades', st.linhas.map((l) => ({ cod: l.cod, emp: l.emp, nat: l.nat, modelo: l.modelo, pct: l.pct, ativo: !!l.ativo, lanc: l.lancDigitado != null ? l.lancDigitado : l.lanc, cc: l.cc, viabId: l.viabId || '', percKey: l.percKey || '', familia: l.familia || '', fixar: !!l.fixar })), r.versao || 0);
        st.linhas.forEach((l) => { l._trocou = null; });
        st.gravado = true; st.sujo = false; st.msg = 'Vínculos gravados.';
      } catch (e) { st.msg = 'Não foi possível gravar: ' + (e.message || e); }
      this.render();
    },
    htmlViab(v, d) {
      const st = this.viab;
      if (!st || !st.pronto) { if (!st) setTimeout(() => this.carregarViab(), 0); return '<div class="mf-card"><p><b>Lendo e calculando as viabilidades do Integra…</b></p></div>'; }
      if (st.erro) return `<div class="mf-card mf-erro">${this.esc(st.erro)}</div>`;
      const ents = v.entidades || [];
      const entDe = (modelo) => ents.find((e) => String(e.arquivo || '').toUpperCase() === 'M_' + String(modelo).toUpperCase() + '.XLSX');
      const anos = []; for (let a = 2027; a <= 2045; a++) anos.push(String(a));
      const linhas = st.linhas.map((l, i) => ({ l, i, e: entDe(l.modelo), y: l.ativo ? this.viabAnos(l) : null }));
      const filtro = d ? linhas.filter((x) => x.e && x.e.chave === d.chave) : linhas;
      const opV = (sel) => ['<option value="">— sem viabilidade —</option>'].concat(st.docs.map((x) => `<option value="${this.esc(x._id)}" ${x._id === sel ? 'selected' : ''}>${this.esc(x.project_name)} (${this.esc(x.status || '')})</option>`)).join('');
      const opE = (sel) => ents.map((e) => { const k = String(e.arquivo || '').replace(/^M_|\.xlsx$/gi, ''); return `<option value="${this.esc(k)}" ${k.toUpperCase() === String(sel).toUpperCase() ? 'selected' : ''}>${this.esc(e.nome)}</option>`; }).join('');
      const adm = this.ehAdmin();
      const hj = new Date(), hojeK = hj.getFullYear() + '-' + String(hj.getMonth() + 1).padStart(2, '0');
      const rowsCad = filtro.map(({ l, i, y }) => {
        const r = l.viabId ? this.viabRes(l.viabId) : null;
        const vgv = y ? Object.values(y).reduce((s, o) => s + o.vgv, 0) : 0, fl = y ? Object.values(y).reduce((s, o) => s + o.fl, 0) : 0;
        return `<tr><td class="l"><b>${this.esc(l.emp)}</b><br><small>${this.esc(l.cod)} · cc ${this.esc(l.cc || '—')}</small></td>
          <td class="l"><select class="idx-select mfv-sel" ${adm ? '' : 'disabled'} onchange="OrionModelagemApp.setViab(${i},'viabId',this.value)">${opV(l.viabId)}</select>${r && r.erro ? '<br><small class="mf-neg">' + this.esc(r.erro) + '</small>' : ''}${(() => {
            const f = this.familiaViab(l.viabId); if (!f) return '';
            const txt = l.fixar ? 'fixada nesta versão' : f.ultima ? 'segue a última versão aprovada' : 'família sem versão aprovada: fica a escolhida';
            return `<br><small class="${l._trocou ? 'mf-dif' : ''}">${l._trocou ? '<b>versão nova entrou sozinha</b> · ' : ''}${txt} · ${f.membros.length} na família</small>${adm ? `<br><label style="font-size:12px"><input type="checkbox" ${l.fixar ? 'checked' : ''} onchange="OrionModelagemApp.setViab(${i},'fixar',this.checked)"> fixar esta versão</label>` : ''}`;
          })()}</td>
          <td class="l"><select class="idx-select mfv-sel" ${adm ? '' : 'disabled'} onchange="OrionModelagemApp.setViab(${i},'modelo',this.value)">${opE(l.modelo)}</select></td>
          <td class="l">${(() => { const pc = this.pctDe(l); const P = st.perc; const op = P ? ['<option value="">— sem linha —</option>'].concat(P.linhas.map((y) => { const k = y.cod + '|' + y.projeto; return `<option value="${this.esc(k)}" ${k === l.percKey ? 'selected' : ''}>${this.esc(y.cod + ' · ' + y.projeto)}</option>`; })).join('') : ''; return `<b class="${pc.ok ? '' : 'mf-neg'}" title="${this.esc(pc.fonte)}">${(pc.p * 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%</b>${P ? `<br><select class="idx-select mfv-sel" style="min-width:200px" ${adm ? '' : 'disabled'} onchange="OrionModelagemApp.setViab(${i},'percKey',this.value)">${op}</select>` : '<br><small class="mf-neg">Percentuais não carregaram</small>'}`; })()}</td>
          <td>${l.lancFonte === 'viab' ? `<b>${this.esc(l.lanc.slice(5) + '/' + l.lanc.slice(0, 4))}</b><br><small>da viabilidade</small>` : `<input type="month" class="mfp-in" style="width:130px" ${adm ? '' : 'disabled'} value="${this.esc(l.lanc || '')}" onchange="OrionModelagemApp.setViab(${i},'lanc',this.value)"><br><small>viabilidade sem data de lançamento</small>`}</td>
          <td><input type="checkbox" ${l.ativo ? 'checked' : ''} ${adm ? '' : 'disabled'} onchange="OrionModelagemApp.setViab(${i},'ativo',this.checked)"></td>
          <td>${y ? this.fv(vgv) : '—'}${l.ativo && l.lanc && l.lanc <= hojeK ? `<br><small title="Empreendimento em andamento: o que já foi vendido está na carteira de recebíveis; daqui só entram os meses de hoje em diante e as vendas do estoque que resta. ${this.esc(l._nota || '')}">em andamento: só o estoque restante</small>` : ''}</td><td class="${fl < 0 ? 'mf-neg' : ''}">${y ? this.fv(fl) : '—'}</td></tr>`;
      }).join('');
      // por empresa e ano
      const porEnt = {};
      linhas.forEach(({ e, y }) => { if (!e || !y) return; const o = porEnt[e.chave] || (porEnt[e.chave] = { nome: e.nome, a: {} }); Object.entries(y).forEach(([a, x]) => { const t = o.a[a] || (o.a[a] = { rec: 0, cus: 0, imp: 0, fun: 0, fl: 0, vgv: 0, ret: 0 }); Object.keys(x).forEach((k) => { t[k] += x[k]; }); }); });
      const blocos = Object.entries(porEnt).filter(([k]) => !d || k === d.chave).map(([, o]) => {
        const lin = [['vgv', 'VGV vendido'], ['rec', 'Recebimentos'], ['cus', 'Custos e despesas (obra, terreno, comercial, marketing)'], ['imp', 'Impostos'], ['fun', 'Funding (entradas − custos − amortização)'], ['ret', 'Repasse do parceiro retido (+) e pago depois (−)'], ['fl', 'Fluxo de caixa']];
        return `<tr class="mf-forte"><td class="l" colspan="${anos.length + 1}">${this.esc(o.nome)}</td></tr>` + lin.map(([k, t]) => `<tr class="${k === 'fl' ? 'mf-forte' : ''}"><td class="l" style="padding-left:16px">${t}</td>${anos.map((a) => { const x = o.a[a] ? (k === 'cus' || k === 'imp' ? -o.a[a][k] : o.a[a][k]) : 0; return `<td class="${x < 0 ? 'mf-neg' : ''}">${this.fv(x)}</td>`; }).join('')}</tr>`).join('');
      }).join('');
      const trocas = st.linhas.filter((l) => l._trocou);
      const aviso = trocas.length ? `<div class="mf-card" style="border-left:4px solid #e8a33d"><b>Versão nova de viabilidade já em uso na Modelagem:</b> ${trocas.map((l) => `${this.esc(l.emp)}: ${this.esc(l._trocou.de)} → <b>${this.esc(l._trocou.para)}</b>`).join(' · ')}. O caixa projetado e os cenários já usam a versão nova.${adm ? ' Grave os vínculos para guardar a troca.' : ''}</div>` : '';
      const fonte = st.gravado ? 'vínculos gravados no Integra' : 'proposta inicial (Cadastro do T_Viabilidades + viabilidade do Integra de nome mais parecido), ainda não gravada';
      return `${aviso}<div class="mf-card"><h3>Vendas novas pelas viabilidades do Integra</h3>
        <p>Cada linha liga uma viabilidade do Integra (cenário base) a uma empresa do modelo. Entra a parte do empreendedor, já sem a do terrenista ou parceiro, e sem a despesa administrativa da viabilidade, que já está nas despesas da empresa; o VGV é de 100% do empreendimento. A linha segue sozinha a <b>última versão aprovada</b> da família da viabilidade (a original e as versões e cenários criados dela), como o Acompanhamento de empreendimentos; escolher outra versão à mão fixa a linha nela. O 1º mês com venda da viabilidade é posto no mês de lançamento, e o fluxo é multiplicado pelo % da empresa, que vem de Configurações › Percentuais dos empreendimentos (versão vigente): na Moura Leite, a parte dela dentro do empreendedor; numa SPE, a SPE inteira. O lançamento é a data de Lançamento gravada na própria viabilidade (Marcos Principais; com fases, a mais cedo), para não ficar diferente da viabilidade; o mês digitado só vale quando a viabilidade não tem essa data. Origem desta lista: <b>${fonte}</b>. Confira a viabilidade escolhida em cada linha${adm ? ' e grave' : ''}. Valores em ${this.unid === 'mi' ? 'R$ milhões' : 'R$ mil'}.</p>
        ${adm ? `<p><button type="button" class="btn btn-primary mf-btn" ${st.sujo || !st.gravado ? '' : 'disabled'} onclick="OrionModelagemApp.gravarViab()"><i data-lucide="save"></i> Gravar vínculos</button> ${st.msg ? '<b>' + this.esc(st.msg) + '</b>' : ''}</p>` : ''}
        <div class="mf-scroll"><table class="cc-table mf-tab mfv-tab"><thead><tr><th class="l">Empreendimento (T_Viabilidades)</th><th class="l">Viabilidade do Integra</th><th class="l">Empresa do modelo</th><th class="l">% da empresa (Percentuais dos empreendimentos)</th><th>Lançamento</th><th>Ativo</th><th>VGV vendido</th><th>Fluxo de caixa total</th></tr></thead><tbody>${rowsCad || '<tr><td colspan="8">Nenhuma viabilidade ligada a esta empresa.</td></tr>'}</tbody></table></div></div>
        <div class="mf-card"><h3>Fluxo das vendas novas por empresa e ano</h3><p>Soma das viabilidades ativas, já com o % da empresa. Saídas com sinal negativo.</p>
        <div class="mf-scroll"><table class="cc-table mf-tab"><thead><tr><th class="l">Linha</th>${anos.map((a) => `<th>${a}</th>`).join('')}</tr></thead><tbody>${blocos || `<tr><td colspan="${anos.length + 1}">Sem viabilidades ativas com lançamento.</td></tr>`}</tbody></table></div></div>`;
    }
  });
  /* ---------- Caixa projetado do Integra (07/12/2026) ----------
   * Por empresa e ano, antes de dividendos e aportes:
   *  2027: DFC do Integra (orçamento/forecast vigente), linha 10 (GCO líquido do resultado);
   *  2028 em diante (regra do modelo: "despesas de 2027 + correção anual, sem repasses, impostos e receitas"):
   *    + carteira de recebíveis do Sienge (aba Carteira)
   *    − impostos sobre a carteira (aba Impostos do modelo: lucro presumido trimestral, PIS 0,65%, COFINS 3%,
   *      IRPJ 15% + adicional de 10% acima de R$ 60 mil no trimestre sobre 8% de presunção, CSLL 9% sobre 12%, e o
   *      acréscimo da LC 224/2025 e LC 239/2026 (20% a mais na presunção) sobre a receita do ano acima de R$ 5 milhões)
   *    + fluxo líquido das vendas novas (viabilidades do Integra, já com obra, despesas e impostos da viabilidade)
   *    − despesas da empresa do DFC 2027 do Integra (grupo 05 sem comercial e marketing, que vêm das viabilidades),
   *      corrigidas pela taxa "Correcao anual das despesas" da aba Parametros do modelo (5% se não houver). */
  const IMP = { pis: 0.0065, cofins: 0.03, irpj: 0.15, adic: 0.10, lim: 60000, csll: 0.09, pIr: 0.08, pCs: 0.12, limAno: 5000000 };
  const acrIr = (fimTri) => (fimTri >= '2027-01' ? 0.2 : fimTri >= '2026-01' ? 0.1 : 0);
  const acrCs = (fimTri) => (fimTri >= '2027-03' ? 0.2 : fimTri >= '2026-04' ? 0.1 : 0);
  Object.assign(A, {
    /** Impostos por ano (competência) sobre a receita mensal { 'AAAA-MM': reais }. */
    impostosCarteira(mensal) {
      if (!this._triV) this._triV = {};
      const anos = {}, tri = {};
      Object.keys(mensal).sort().forEach((k) => { const a = k.slice(0, 4), q = a + '-' + Math.ceil(Number(k.slice(5, 7)) / 3); tri[q] = (tri[q] || 0) + mensal[k]; });
      const acum = {};
      Object.keys(tri).sort().forEach((q) => {
        const a = q.slice(0, 4), R = tri[q], fim = a + '-' + String(Number(q.slice(5)) * 3).padStart(2, '0');
        const antes = acum[a] || 0, depois = antes + R; acum[a] = depois;
        const exc = Math.max(0, depois - IMP.limAno) - Math.max(0, antes - IMP.limAno);
        const bIr = R * IMP.pIr + exc * IMP.pIr * acrIr(fim), bCs = R * IMP.pCs + exc * IMP.pCs * acrCs(fim);
        const v = R * (IMP.pis + IMP.cofins) + bIr * IMP.irpj + Math.max(0, bIr - IMP.lim) * IMP.adic + bCs * IMP.csll;
        anos[a] = (anos[a] || 0) + v; this._triV[q] = v;
      });
      return anos;
    },
    /** Imposto de cada trimestre ('AAAA-T'), pela mesma regra. */
    impostosCarteiraTri(mensal) { this._triV = {}; this.impostosCarteira(mensal); return this._triV; },
    htmlCaixa(v, d) {
      const faltaCart = !this.cart || this.cart.lendo || !this.cart.tx;
      const int27 = (this.integra || {})[2027];
      if (!int27) setTimeout(() => this.carregarIntegra(2027), 0);
      if (!this.viab) setTimeout(() => this.carregarViab(), 0);
      if (faltaCart && !(this.cart && this.cart.lendo)) setTimeout(() => this.carregarCarteira(v), 0);
      if (faltaCart || !int27 || !int27.pronto || !this.viab || !this.viab.pronto) return `<div class="mf-card"><p><b>Montando o caixa projetado: ${[faltaCart ? (this.cart && this.cart.passo) || 'carteira no Sienge' : '', !int27 || !int27.pronto ? 'DFC 2027 do Integra' : '', !this.viab || !this.viab.pronto ? 'viabilidades' : ''].filter(Boolean).join(' · ')}…</b> Leva 1 a 3 minutos na primeira vez.</p></div>`;
      const anos = []; for (let a = 2027; a <= 2045; a++) anos.push(String(a));
      const ents = (v.entidades || []).filter((e) => this.dados[e.chave] && (!d || e.chave === d.chave));
      const viabPorEnt = {};
      (this.viab.linhas || []).forEach((l) => { if (!l.ativo) return; const e = (v.entidades || []).find((x) => String(x.arquivo || '').toUpperCase() === 'M_' + String(l.modelo).toUpperCase() + '.XLSX'); const y = e && this.viabAnos(l); if (!y) return; const o = viabPorEnt[e.chave] || (viabPorEnt[e.chave] = {}); Object.entries(y).forEach(([a, x]) => { o[a] = (o[a] || 0) + x.fl; }); });
      const linhaMod = (dd, re) => { const q = dd.anual && dd.anual.dfc; const l = q && q.linhas.find((x) => re.test(x.n)); return (a) => { const i = q ? q.anos.indexOf(Number(a)) : -1; return l && i >= 0 ? l.v[i] || 0 : null; }; };
      const blocos = ents.map((e) => {
        const dd = this.dados[e.chave], emp = this.empresaSienge(v, dd);
        const corr = Number((dd.params || {})['Correcao anual das despesas (2028 em diante)']); const tx = Number.isFinite(corr) && corr > 0 && corr < 1 ? corr : 0.05;
        const o27 = emp && int27.porEmp ? int27.porEmp[emp] : null;
        const g27 = o27 ? this.somaIntegra(o27, '10') / 100 : 0;
        const desp27 = o27 ? (this.somaIntegra(o27, '05') - this.somaIntegra(o27, '05.01') - this.somaIntegra(o27, '05.02')) / 100 : 0;
        const E = emp ? this.cart.emp[emp] : null;
        const cartA = {}, cartM = {}, repA = {};
        if (E && E.p) Object.entries(E.p.mensal).forEach(([k, x]) => { const val = x.face + x.cor, a = k.slice(0, 4); cartM[k] = x.spe; cartA[a] = (cartA[a] || 0) + val; repA[a] = (repA[a] || 0) - (val - x.spe); });
        const semCad = E && E.p ? Object.entries(E.p.porCc).filter(([, o]) => !o.cad || o.p === 0).map(([cc, o]) => `${cc}${o.cad ? ' (0%)' : ' (sem %)'}`) : [];
        const impA = this.impostosCarteira(cartM);
        const vn = viabPorEnt[e.chave] || {};
        const m10 = linhaMod(dd, /^10 GCO/), mSaldo = linhaMod(dd, /^Saldo final de caixa/);
        const s26 = mSaldo('2026');
        const L = { cart: {}, rep: {}, imp: {}, vn: {}, desp: {}, g: {}, mod: {}, dif: {}, sI: {}, sM: {} };
        let sI = s26 || 0, sM = s26 || 0;
        anos.forEach((a) => {
          const n = Number(a);
          if (n === 2027) { L.g[a] = g27; }
          else {
            L.cart[a] = cartA[a] || 0; L.rep[a] = repA[a] || 0; L.imp[a] = -(impA[a] || 0); L.vn[a] = vn[a] || 0; L.desp[a] = desp27 * Math.pow(1 + tx, n - 2027);
            L.g[a] = L.cart[a] + L.rep[a] + L.imp[a] + L.vn[a] + L.desp[a];
          }
          const mm = m10(a); L.mod[a] = mm; L.dif[a] = mm == null ? null : L.g[a] - mm;
          sI += L.g[a]; sM += mm || 0; L.sI[a] = sI; L.sM[a] = mm == null ? null : sM;
        });
        const tr = (t, o, cls, forte) => `<tr class="${forte ? 'mf-forte' : ''}"><td class="l" style="padding-left:16px">${t}</td>${anos.map((a) => { const x = o[a]; return `<td class="${cls ? cls(x, a) : x < 0 ? 'mf-neg' : ''}">${x == null ? '—' : this.fv(x)}</td>`; }).join('')}</tr>`;
        const difCls = (x, a) => (x != null && L.mod[a] != null && Math.abs(x) > 10000 && Math.abs(x) > Math.abs(L.mod[a]) * 0.05 ? 'mf-dif' : '');
        return `<tr class="mf-forte"><td class="l" colspan="${anos.length + 1}">${this.esc(dd.nome)}${emp ? ' <small>(Sienge ' + this.esc(emp) + ')</small>' : ' <small class="mf-neg">sem empresa do Sienge</small>'} · despesas corrigidas a ${(tx * 100).toLocaleString('pt-BR')}% a.a.${semCad.length ? ' · <small>centros de custo só do parceiro (0%) ou sem % no cadastro: ' + this.esc(semCad.join(', ')) + '</small>' : ''}</td></tr>`
          + tr('Carteira de recebíveis (Sienge, 100%)', L.cart) + tr('Repasse ao parceiro (parte dele na carteira)', L.rep) + tr('Impostos sobre a parte da empresa na carteira', L.imp) + tr('Vendas novas (viabilidades, líquido)', L.vn)
          + tr('Despesas da empresa (DFC 2027 do Integra, corrigidas)', L.desp) + tr('Integra: geração de caixa antes de dividendos', L.g, null, true)
          + tr('Modelo: 10 GCO líquido do resultado', L.mod) + tr('Diferença', L.dif, difCls)
          + tr(`Integra: saldo acumulado (parte do saldo do modelo em dez/26: ${s26 == null ? '—' : this.fv(s26)})`, L.sI) + tr('Modelo: saldo acumulado sem dividendos e aportes', L.sM);
      }).join('');
      return `<div class="mf-card"><h3>Caixa projetado pelo Integra × modelo</h3>
        <p>Antes de dividendos e aportes, 100% de cada empresa. <b>2027</b>: DFC do Integra (orçamento e forecast vigente), linha 10. <b>2028 em diante</b>, na regra do modelo: carteira de recebíveis do Sienge; impostos sobre ela pelas regras da aba Impostos do modelo (lucro presumido trimestral, PIS 0,65%, COFINS 3%, IRPJ e CSLL com o acréscimo das LC 224/2025 e 239/2026 sobre a receita do ano acima de R$ 5 milhões); fluxo líquido das vendas novas (viabilidades do Integra, com os impostos e custos da própria viabilidade); e as despesas da empresa do DFC 2027 do Integra (grupo 05, sem comercial e marketing, que vêm das viabilidades), corrigidas pela taxa da aba Parametros do modelo. O repasse ao parceiro usa o % ML de cada centro de custo (Cadastros › Centros de custo): com 0% a carteira toda é do parceiro (centros de custo que recebem só os valores do parceiro, como 13201 e 17702); sem % cadastrado, toda da empresa. Os impostos incidem só na parte da empresa. <b>Ainda não entram</b>: dividendos e aportes, receitas de serviços e rendimentos do caixa. Valores em ${this.unid === 'mi' ? 'R$ milhões' : 'R$ mil'}; em amarelo, diferença acima de 5% e de R$ 10 mil.</p>
        <div class="mf-scroll"><table class="cc-table mf-tab"><thead><tr><th class="l">Linha</th>${anos.map((a) => `<th>${a}</th>`).join('')}</tr></thead><tbody>${blocos}</tbody></table></div></div>`;
    }
  });
})();
