/* Órion › Book de resultados › 05 Mais análises (08/12/2026).
 * Cinco quadros que juntam o que outras telas do Integra já calculam, com as mesmas regras (nada recalculado à parte):
 *  1. Carteira e cobrança: carteira a receber de cada empresa (Modelagem Financeira › Carteira de recebíveis, Sienge),
 *     por ano de vencimento, com a correção projetada e a parte da empresa; junto da inadimplência do Book.
 *  2. Banco de terrenos: estoque à venda (Posição de estoque), lançamentos do orçamento ainda não lançados e pipeline.
 *  3. Resultado por empreendimento: viabilidades aprovadas (VGV, lucro e TIR previstos) × vendas e entradas do período.
 *  4. Caixa projetado: o caixa projetado de cada empresa da Modelagem Financeira (versão vigente, sem cenário).
 *  5. Canal e corretor: vendas do período por imobiliária e por corretor (reservas do CV) e o marketing por venda
 *     (saída de marketing do Resultado de caixa ÷ vendas brutas). CAC completo precisa das comissões, que o Integra não separa.
 * Não grava nada. */
(function () {
  const A = window.OrionBookApp;
  if (!A) return;
  const MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const idx = (k) => Number(k.slice(0, 4)) * 12 + Number(k.slice(5, 7)) - 1;

  Object.assign(A, {
    ex: {},
    async exModelagem() {
      const M = window.OrionModelagemApp; if (!M) throw new Error('A Modelagem Financeira não carregou nesta página.');
      if (!M.versoes) { this.lendo = 'Abrindo a Modelagem Financeira…'; this.pintar(); await M.init(); }
      const v = M.versaoAtual(); if (!v) throw new Error('A Modelagem Financeira ainda não tem versão gravada.');
      for (let i = 0; i < 60 && !Object.keys(M.dados || {}).length; i++) await new Promise((r) => setTimeout(r, 1000));
      return { M, v };
    },
    async exCarregar(q) {
      this.ex[q] = { lendo: true }; this.render();
      try {
        if (q === 'cart') {
          const { M, v } = await this.exModelagem();
          this.lendo = 'Lendo a carteira de cada empresa no Sienge (até 3 minutos na primeira vez; depois fica guardada 24 h neste navegador)…'; this.pintar();
          // espera todas as empresas da versão terem a carteira lida (a Modelagem lê aos poucos)
          for (let i = 0; i < 300; i++) {
            const falta = !M.cart || !M.cart.tx || (v.entidades || []).some((e) => { const dd = M.dados[e.chave], c = dd && M.empresaSienge(v, dd); return c && !M.cart.emp[c]; });
            if (!falta && !(M.cart && M.cart.lendo)) break;
            if (!(M.cart && M.cart.lendo)) M.carregarCarteira(v);
            this.lendo = (M.cart && M.cart.passo) || this.lendo; this.pintar(); await new Promise((r) => setTimeout(r, 1000));
          }
          await this.garantirInad();
          const ents = (v.entidades || []).map((e) => ({ e, c: M.dados[e.chave] && M.empresaSienge(v, M.dados[e.chave]) })).filter((x) => x.c);
          this.ex.cart = { linhas: ents.map(({ e, c }) => ({ nome: e.nome, emp: c, x: (M.cart.emp || {})[c] })), versao: v.nome };
        } else if (q === 'caixa') {
          const { M, v } = await this.exModelagem();
          for (let i = 0; i < 300; i++) {
            const int27 = (M.integra || {})[2027], falta = !M.cart || M.cart.lendo || !M.cart.tx || (v.entidades || []).some((e) => { const dd = M.dados[e.chave], c = dd && M.empresaSienge(v, dd); return c && !M.cart.emp[c]; });
            if (!falta && int27 && int27.pronto && M.viab && M.viab.pronto && M.socios && !M.socios.lendo) break;
            M.htmlCaixa(v, null); // dispara as leituras que faltam (DFC 2027, viabilidades, carteira, sócios)
            this.lendo = 'Montando o caixa projetado da Modelagem (carteira, DFC 2027, viabilidades e sócios; 1 a 3 minutos)…'; this.pintar();
            await new Promise((r) => setTimeout(r, 1500));
          }
          const R = M.simularCaixa(v);
          this.ex.caixa = { versao: v.nome, linhas: (v.entidades || []).filter((e) => R[e.chave]).map((e) => ({ nome: e.nome, X: R[e.chave] })) };
        } else if (q === 'canal') {
          const CA = window.ComercialApp; if (!CA || !CA.carregarReservas) throw new Error('O Dashboard Comercial não carregou.');
          this.lendo = 'Lendo as reservas do CV (pode levar 1 a 2 minutos)…'; this.pintar();
          await CA.carregarReservas();
          for (let i = 0; i < 180 && CA._lendoRes; i++) await new Promise((r) => setTimeout(r, 1000));
          if (CA.state.resErro) throw new Error(CA.state.resErro);
          await this.garantirComercial();
          try { await this.garantirCaixa(); } catch (e) { /* marketing fica "–" */ }
          this.ex.canal = { ok: true };
        } else if (q === 'emp') {
          await this.garantirComercial(); await this.garantirOrcado();
          try { await this.garantirCaixa(); } catch (e) { /* entradas "–" */ }
          const B = window.OrionBanco, snap = await B.getDocs(B.collection(B.db, 'orion_viabilidades')), l = [];
          snap.forEach((d) => { const x = d.data(); x._id = d.id; if (x.status === 'Aprovado' && !x.versao_de && !x.excluido) l.push(x); });
          const pad = window.OrionPremissasApp ? JSON.parse(JSON.stringify(window.OrionPremissasApp.FUNDING_PADRAO)) : {};
          const tax = (await window.OrionStore.ler('taxas_funding', pad)).itens || {}, V = window.OrionViabilidadeCalc;
          this.ex.emp = { linhas: l.map((d) => { let ind = null; try { const fases = Array.isArray(d.fases) ? d.fases : JSON.parse(d.fases_json || '[]'); const dd = Object.assign({}, d, { fases }); const rs = fases.map((f, i) => V.calcular(V.faseDoDoc(dd, i), null, tax)); ind = rs.length === 1 ? rs[0].indicators : V.consolidar(rs, (d.taxa_desconto_vpl || 12) / 100); } catch (e) { ind = null; } const arq = /(?:^|[_\/])(\d{5})_/.exec(String(d.arquivo_origem || '').split('/').pop() || ''); return { nome: d.project_name, cidade: d.city || '', cc: String(d.obra_cc || (arq ? arq[1] : '')).replace(/\D/g, ''), ind }; }).sort((a, b) => String(a.nome).localeCompare(String(b.nome), 'pt-BR')) };
        } else if (q === 'terr') {
          await this.garantirComercial(); await this.garantirOrcado(); await this.garantirPipeline();
          if (this.carregarExtras && (!this._est || !this._est.a)) { const CA = window.ComercialApp; if (CA && !CA.state.estoquePorEmp && CA.carregarUnidadesEstoque) await CA.carregarUnidadesEstoque(); const P = this.colunas()[0]; this._est = { a: this.estoqueEm(Number(P.fim.slice(0, 4)), Number(P.fim.slice(5, 7))), b: null }; }
          this.htmlOper(this.colunas()); // cronograma
          this.ex.terr = { ok: true };
        }
      } catch (e) { this.ex[q] = { erro: e.message || String(e) }; }
      this.lendo = ''; this.pintar(); this.render();
    },

    htmlExtras(cols) {
      const P = cols[0], Y = cols.find((c) => c.id === 'ytd') || P;
      const sec = (q, tit, desc, corpo) => `<div class="mf-card"><h3>${tit}</h3><p class="bk-fonte">${desc}</p>
        ${this.ex[q] && this.ex[q].lendo ? `<p><b>Lendo…</b> <span id="bk-lendo">${this.esc(this.lendo || '')}</span></p>` : this.ex[q] && this.ex[q].erro ? `<p class="mf-neg">${this.esc(this.ex[q].erro)}</p>` : this.ex[q] ? corpo() : ''}
        <div class="mf-barra"><button type="button" class="btn ${this.ex[q] && !this.ex[q].erro && !this.ex[q].lendo ? 'btn-secondary' : 'btn-primary'}" style="height:40px" onclick="OrionBookApp.exCarregar('${q}')">${this.ex[q] && !this.ex[q].erro && !this.ex[q].lendo ? 'Atualizar' : 'Montar este quadro'}</button></div></div>`;
      const mi = (v) => (v == null || !Number.isFinite(v) ? '—' : (v / 1e6).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }));
      const hoje = new Date().getFullYear();

      const cart = () => {
        const L = this.ex.cart.linhas, anos = [hoje, hoje + 1, hoje + 2, hoje + 3, hoje + 4];
        const soma = (x, f) => (x && x.p ? Object.entries(x.p.anos).filter(([a]) => f(Number(a))).reduce((t, [, o]) => t + o.spe, 0) : null);
        const face = (x) => (x && x.p ? Object.values(x.p.anos).reduce((t, o) => t + o.face, 0) : null);
        const rows = L.map((l) => `<tr><td class="l">${this.esc(l.nome)} <small>(${this.esc(l.emp)})</small></td><td>${l.x && l.x.erro ? '<span class="mf-neg">' + this.esc(l.x.erro) + '</span>' : mi(face(l.x))}</td>${anos.map((a) => `<td>${mi(soma(l.x, (y) => y === a))}</td>`).join('')}<td>${mi(soma(l.x, (y) => y > anos[4]))}</td><td><b>${mi(soma(l.x, () => true))}</b></td></tr>`).join('');
        const tot = (f) => L.reduce((t, l) => t + (f(l.x) || 0), 0);
        const f = this.inad ? this.fotoDoMes(P.fim) : null;
        return `<div class="mf-scroll"><table class="cc-table mf-tab"><thead><tr><th class="l">Empresa</th><th>Carteira hoje (saldo)</th>${anos.map((a) => `<th>${a}</th>`).join('')}<th>Depois de ${anos[4]}</th><th>Total da empresa</th></tr></thead><tbody>${rows}
          <tr class="mf-forte"><td class="l">Total</td><td>${mi(tot(face))}</td>${anos.map((a) => `<td>${mi(tot((x) => soma(x, (y) => y === a)))}</td>`).join('')}<td>${mi(tot((x) => soma(x, (y) => y > anos[4])))}</td><td>${mi(tot((x) => soma(x, () => true)))}</td></tr></tbody></table></div>
          <p class="bk-fonte">R$ milhões. Carteira em aberto com vencimento de hoje em diante (as parcelas já vencidas estão na inadimplência). Colunas por ano = parte da empresa (sem a parte do parceiro), com a correção projetada pelos índices. Versão da Modelagem: ${this.esc(this.ex.cart.versao || '')}.${f ? ` Vencido no fim de ${MES[Number(P.fim.slice(5, 7)) - 1]}/${P.fim.slice(2, 4)}: R$ ${mi(Number(f.total_value))} M, R$ ${mi(Number(f.subjudice_value))} M em cobrança jurídica (aba 04 Anexos).` : ''}</p>`;
      };

      const terr = () => {
        const est = (this._est && this._est.a) || [], fim = est.reduce((t, x) => t + x.fim, 0);
        const cr = (this._crono || []).filter((c) => c.fonte !== 'real');
        const O = this.orc && this.orc[this.ano];
        const unid = (cc) => (O ? O.lo.filter((x) => String(x.cc) === String(cc) && Number(x.vendas) > 0 && !/distrato/i.test(String(x.obs || ''))).reduce((t, x) => t + Number(x.vendas), 0) : 0);
        const pipe = this.pipe && !this.pipe.erro ? this.pipe.linhas.filter((l) => !/^(em andamento|lançamento|lancamento|encerrado)$/i.test(l.status) && l.etapa !== 'Descartada') : [];
        const porSt = {}; pipe.forEach((l) => { const k = l.status || 'Sem status', o = porSt[k] || (porSt[k] = { n: 0, vgv: 0, ml: 0 }); o.n += 1; o.vgv += l.vgv || 0; if (l.ml != null) o.ml += (l.vgv || 0) * l.ml; });
        const rot = (k) => (k ? MES[Number(k.slice(5, 7)) - 1] + '/' + k.slice(2, 4) : '—');
        return `<div class="bk-2col"><div><h4 class="bk-sec">Lançados: estoque à venda no fim de ${rot(P.fim)}</h4><table class="cc-table mf-tab"><thead><tr><th class="l">Produto</th><th>Lotes à venda</th></tr></thead><tbody>${est.slice().sort((a, b) => b.fim - a.fim).filter((x) => x.fim > 0).map((x) => `<tr><td class="l">${this.esc(this.nomeBonito ? this.nomeBonito(x.nome) : x.nome)}</td><td>${this.fi(x.fim)}</td></tr>`).join('')}<tr class="mf-forte"><td class="l">Total</td><td>${this.fi(fim)}</td></tr></tbody></table></div>
          <div><h4 class="bk-sec">A lançar no orçamento de ${this.ano}</h4><table class="cc-table mf-tab"><thead><tr><th class="l">Produto</th><th>Lançamento orçado</th><th>Nova data</th><th>Unidades orçadas no ano</th></tr></thead><tbody>${cr.map((c) => `<tr><td class="l">${this.esc(this.nomeBonito ? this.nomeBonito(c.nome) : c.nome)}</td><td>${rot(c.orc)}</td><td>${rot(c.novo)} <small>${this.esc(c.fonte || '')}</small></td><td>${this.fi(unid(c.cc))}</td></tr>`).join('') || '<tr><td colspan="4">Todos os lançamentos do orçamento já tiveram venda.</td></tr>'}</tbody></table>
          <h4 class="bk-sec">Pipeline de terrenos (viabilidades)</h4><table class="cc-table mf-tab"><thead><tr><th class="l">Status</th><th>Terrenos</th><th>VGV (R$ mi)</th><th>VGV Moura Leite (R$ mi)</th></tr></thead><tbody>${Object.entries(porSt).map(([k, o]) => `<tr><td class="l">${this.esc(k)}</td><td>${this.fi(o.n)}</td><td>${mi(o.vgv)}</td><td>${mi(o.ml)}</td></tr>`).join('')}<tr class="mf-forte"><td class="l">Total</td><td>${this.fi(pipe.length)}</td><td>${mi(pipe.reduce((t, l) => t + (l.vgv || 0), 0))}</td><td>${mi(pipe.reduce((t, l) => t + (l.ml != null ? (l.vgv || 0) * l.ml : 0), 0))}</td></tr></tbody></table></div></div>
          <p class="bk-fonte">Estoque: Posição de estoque do Dashboard Comercial (disponível, reservada e proposta). A lançar: produtos do orçamento de vendas sem venda ainda (nova data pelo forecast ou pela viabilidade). Pipeline: aba 04 Anexos.</p>`;
      };

      const emp = () => {
        const R = {}, RN = []; const o = this.opDe(Y.meses); Object.entries(o.prod).forEach(([nm, x]) => { R[String(x.eid)] = Object.assign({ nome: nm }, x); RN.push([this.normP(String(nm).replace(/^[^-]+-\s*/, '')), R[String(x.eid)]]); });
        const porNome = (n) => { const q = this.normP(n); const f = RN.find(([k]) => k === q) || RN.find(([k]) => k && q && (k.indexOf(q) >= 0 || q.indexOf(k) >= 0) && !/^\s*[IVX0-9]/.test(k.replace(q, '').trim())); return f ? f[1] : null; };
        const X = (this.cx || {})[P.fim], ent = {}; if (X && !X.erro) X.ent.rows.forEach((r) => (r.ids || [r.key]).forEach((id) => { ent[String(id)] = r; }));
        const rows = this.ex.emp.linhas.map((l) => { const r = R[l.cc] || porNome(l.nome) || {}, e = ent[l.cc] || (r.eid ? ent[String(r.eid)] : null); return `<tr><td class="l">${this.esc(l.nome)}${l.cidade ? ' <small>' + this.esc(l.cidade) + '</small>' : ''}</td><td>${this.esc(l.cc || '—')}</td><td>${l.ind ? mi(l.ind.vgv_total) : '—'}</td><td>${l.ind ? mi(l.ind.lucro_liquido) : '—'}</td><td>${l.ind && l.ind.tir_aa != null ? Number(l.ind.tir_aa).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + '%' : '—'}</td><td>${this.fi(r.vb || 0)}</td><td>${this.fi(r.d || 0)}</td><td>${mi(r.vgvB || 0)}</td><td>${e ? mi(e.acum.real) : '—'}</td><td>${e ? mi(e.acum.orc) : '—'}</td></tr>`; }).join('');
        return `<div class="mf-scroll"><table class="cc-table mf-tab"><thead><tr><th class="l">Empreendimento (viabilidade aprovada)</th><th>Centro de custo</th><th>VGV previsto</th><th>Lucro previsto</th><th>TIR prevista</th><th>Vendas ${this.esc(Y.tit)}</th><th>Distratos</th><th>VGV vendido</th><th>Entradas real</th><th>Entradas orçado</th></tr></thead><tbody>${rows || '<tr><td colspan="10">Nenhuma viabilidade aprovada.</td></tr>'}</tbody></table></div>
          <p class="bk-fonte">R$ milhões. Previsto: viabilidade aprovada (versão oficial) no Órion. Vendas: Dashboard Comercial; entradas: Resultado de caixa (só os empreendimentos que a tela separa; os demais estão em "Outros"). Previsto × realizado completo de cada obra: <a href="javascript:void(0)" onclick="switchTab('orion-acompanhamento','Acompanhamento de empreendimentos')">Acompanhamento de empreendimentos</a>.</p>`;
      };

      const caixa = () => {
        const L = this.ex.caixa.linhas, ks = L.length ? Object.keys(L[0].X.saldo).sort() : [], dezs = ks.filter((k) => /-12$/.test(k)).slice(0, 5);
        const rows = L.map(({ nome, X }) => `<tr><td class="l">${this.esc(nome)}</td>${dezs.map((k) => `<td class="${X.saldo[k] < 0 ? 'mf-neg' : ''}">${mi(X.saldo[k])}</td>`).join('')}<td class="${X.menor.v < 0 ? 'mf-neg' : ''}">${mi(X.menor.v)} <small>${X.menor.k ? MES[Number(X.menor.k.slice(5, 7)) - 1] + '/' + X.menor.k.slice(2, 4) : ''}</small></td><td>${this.fi(X.negativos)}</td><td class="l"><small>${this.esc(X.regra || '')}</small></td></tr>`).join('');
        return `<div class="mf-scroll"><table class="cc-table mf-tab"><thead><tr><th class="l">Empresa</th>${dezs.map((k) => `<th>Saldo dez/${k.slice(2, 4)}</th>`).join('')}<th>Menor saldo</th><th>Meses negativos</th><th class="l">Regra de dividendos e aportes</th></tr></thead><tbody>${rows}</tbody></table></div>
          <p class="bk-fonte">R$ milhões. Caixa projetado da Modelagem Financeira (versão ${this.esc(this.ex.caixa.versao || '')}), sem cenário: 2027 pelo DFC do Integra; depois, carteira projetada, vendas novas das viabilidades e despesas corrigidas. Cenários de lançamento: <a href="javascript:void(0)" onclick="switchTab('orion-modelagem','Modelagem Financeira')">Modelagem Financeira › Cenários</a>.</p>`;
      };

      const canal = () => {
        const CA = window.ComercialApp, L = (CA.state.reservas || []);
        const ini = Y.meses[0] + '-01', fim = Y.meses[Y.meses.length - 1] + '-31';
        const vend = L.filter((r) => r[11] && r[11] >= ini && r[11] <= fim);
        const agr = (i) => { const m = {}; vend.forEach((r) => { const k = r[i] || 'SEM INFORMAÇÃO', o = m[k] || (m[k] = { n: 0, v: 0, c: 0 }); o.n += 1; o.v += Number(r[13]) || 0; if (r[12]) o.c += 1; }); return Object.entries(m).sort((a, b) => b[1].n - a[1].n); };
        const tab = (t, arr) => `<div><h4 class="bk-sec">${t}</h4><table class="cc-table mf-tab"><thead><tr><th class="l">${t.split(' ')[1] ? t.replace(/^Por /, '') : t}</th><th>Vendas</th><th>% das vendas</th><th>Valor (R$ mi)</th><th>Canceladas depois</th></tr></thead><tbody>${arr.slice(0, 12).map(([k, o]) => `<tr><td class="l">${this.esc(k)}</td><td>${this.fi(o.n)}</td><td>${vend.length ? this.fp(o.n / vend.length) : '—'}</td><td>${mi(o.v)}</td><td>${this.fi(o.c)}</td></tr>`).join('')}${arr.length > 12 ? `<tr><td class="l">Demais (${arr.length - 12})</td><td>${this.fi(arr.slice(12).reduce((t, [, o]) => t + o.n, 0))}</td><td></td><td>${mi(arr.slice(12).reduce((t, [, o]) => t + o.v, 0))}</td><td></td></tr>` : ''}</tbody></table></div>`;
        const X = (this.cx || {})[P.fim], mk = X && !X.erro ? X.sai.rows.find((r) => /marketing/i.test(r.nome)) : null, vb = this.opDe(Y.meses).vb;
        return `<div class="mf-kpis"><div class="mf-kpi"><span>Vendas no CV (${this.esc(Y.tit)})</span><strong>${this.fi(vend.length)}</strong><small>reservas com data de venda no período</small></div>
          <div class="mf-kpi"><span>Marketing por venda</span><strong>${mk && vb ? 'R$ ' + this.fmil(mk.acum.real / vb) + ' mil' : '—'}</strong><small>${mk ? 'marketing R$ ' + mi(mk.acum.real) + ' mi ÷ ' + this.fi(vb) + ' vendas brutas' : 'sem a linha de marketing no Resultado de caixa'}</small></div></div>
          <div class="bk-2col">${tab('Por imobiliária', agr(9))}${tab('Por corretor', agr(8))}</div>
          <p class="bk-fonte">Reservas do CV CRM (aba Reservas do Dashboard Comercial) com data de venda no período; "canceladas depois" = reservas vendidas que têm data de cancelamento. Marketing: saída de marketing do Resultado de caixa no acumulado. O CAC completo também precisa das comissões pagas a corretores e imobiliárias, que hoje não aparecem separadas no Integra.</p>`;
      };

      return sec('cart', 'Carteira e cobrança', 'Carteira a receber de cada empresa por ano de vencimento (Sienge, regra da Modelagem Financeira), com a inadimplência do período.', cart)
        + sec('terr', 'Banco de terrenos', 'Estoque à venda, lançamentos do orçamento ainda por lançar e o pipeline de terrenos num quadro só.', terr)
        + sec('emp', 'Resultado por empreendimento', 'Viabilidades aprovadas (previsto) ao lado das vendas e entradas do período.', emp)
        + sec('caixa', 'Caixa projetado', 'Saldo projetado de cada empresa nos próximos anos, da Modelagem Financeira.', caixa)
        + sec('canal', 'Canal, corretor e marketing por venda', 'Vendas por imobiliária e por corretor (CV) e o gasto de marketing por venda.', canal);
    }
  });
})();
