/* Órion › Modelagem Financeira › Realizado pelo balancete do Sienge (08/12/2026).
 * Para cada empresa do modelo com empresa do Sienge, lê o balancete contábil (com o fechamento) de jan até o último
 * mês fechado pela contabilidade e mostra, ao lado do ano de 2026 do modelo:
 *  - DRE acumulada no ano, nos mesmos grupos da tela Contábil › DRE (ContabilApp.montarDre);
 *  - Balanço no fim do mês: caixa (1.1.01), ativo (1), passivo sem o PL (2.1 + 2.2 + 2.3) e PL com o resultado do ano.
 * A contabilidade fecha cada mês no mês seguinte (ex.: novembro em dezembro); por isso o mês sugerido é o de dois
 * meses atrás, e a tela avisa quando o mês escolhido pode não estar fechado. Só lê: não grava nada. */
(function () {
  const A = window.OrionModelagemApp;
  if (!A) return;
  const MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const mesK = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
  const fimMes = (k) => { const d = new Date(Number(k.slice(0, 4)), Number(k.slice(5, 7)), 0); return k + '-' + String(d.getDate()).padStart(2, '0'); };
  const mesBr = (k) => MES[Number(k.slice(5, 7)) - 1] + '/' + k.slice(0, 4);
  const sinal = (b) => (b && Number.isFinite(Number(b.value)) ? (String(b.type || '').toUpperCase().indexOf('C') === 0 ? -1 : 1) * Number(b.value) : 0);

  Object.assign(A, {
    real: null,
    realMes: '',
    mesSugerido() { const h = new Date(); return mesK(new Date(h.getFullYear(), h.getMonth() - 2, 1)); },
    setRealMes(k) { this.realMes = k; this.render(); },
    /** Lê o balancete de jan até o mês, por empresa do Sienge (3 por vez). Guarda só na memória da tela. */
    async carregarReal(v, mes) {
      const st = this.real || (this.real = {});
      const ents = (v.entidades || []).filter((e) => this.dados[e.chave]);
      const emps = [...new Set(ents.map((e) => this.empresaSienge(v, this.dados[e.chave])).filter(Boolean))];
      const ch = mes;
      const faltam = emps.filter((id) => !(st[id + '|' + ch]));
      if (!faltam.length || st._lendo === ch) return;
      st._lendo = ch; st._feitas = 0; st._total = faltam.length;
      this.render();
      const api = window.SiengeApiService;
      const ini = ch.slice(0, 4) + '-01-01', fim = fimMes(ch);
      const fila = faltam.slice();
      const trabalhar = async () => {
        while (fila.length) {
          const id = fila.shift();
          try {
            const L = await api.getTrialBalanceContabil(id, ini, fim);
            st[id + '|' + ch] = this.lerBalancete(L || []);
          } catch (e) { st[id + '|' + ch] = { erro: e.message || String(e) }; }
          st._feitas += 1; this.render();
        }
      };
      await Promise.all([trabalhar(), trabalhar(), trabalhar()]);
      st._lendo = '';
      this.render();
    },
    /** Resume o balancete: DRE do período (movimento) e saldos do fim do período. */
    lerBalancete(L) {
      const C = window.ContabilApp;
      const cur = {}, mov = {};
      L.forEach((x) => { const c = String(x.account || ''); if (!c) return; cur[c] = sinal(x.balances && x.balances.current); mov[c] = (Number(x.debit) || 0) - (Number(x.credit) || 0); });
      let dre = null;
      try { dre = C.montarDre(C.classificar(C.montarArvore(C.juntar([L])))); } catch (e) { dre = null; }
      const resultado = -((mov['3'] || 0) + (mov['4'] || 0));
      const passivo = -((cur['2.1'] || 0) + (cur['2.2'] || 0) + (cur['2.3'] || 0));
      return { n: L.length, dre, caixa: cur['1.1.01'] || 0, ativo: cur['1'] || 0, passivo, pl: -(cur['2.4'] || 0) + resultado, resultado };
    },
    htmlReal(v, d) {
      const hj = mesK(new Date()), sug = this.mesSugerido();
      const mes = this.realMes || sug;
      const st = this.real || {};
      if (!st._lendo) setTimeout(() => this.carregarReal(v, mes), 0);
      const ops = []; for (let m = 1; m <= Number(hj.slice(5, 7)) - 1; m++) ops.push(hj.slice(0, 4) + '-' + String(m).padStart(2, '0'));
      if (Number(hj.slice(5, 7)) === 1) ops.push(String(Number(hj.slice(0, 4)) - 1) + '-12');
      const sel = `<label>Até o mês fechado<select class="idx-select" onchange="OrionModelagemApp.setRealMes(this.value)">${ops.map((k) => `<option value="${k}" ${k === mes ? 'selected' : ''}>${mesBr(k)}${k > sug ? ' (pode não estar fechado)' : ''}</option>`).join('')}</select></label>`;
      const ents = (v.entidades || []).filter((e) => this.dados[e.chave] && (!d || e.chave === d.chave));
      const ano = Number(mes.slice(0, 4));
      const modelo = (dd, q, re) => { const t = dd.anual && dd.anual[q]; const l = t && t.linhas.find((x) => re.test(x.n)); const i = t ? t.anos.indexOf(ano) : -1; return l && i >= 0 ? Number(l.v[i]) || 0 : null; };
      const DRE = [['Receita bruta', 'bruta', /^Receita bruta/], ['(−) Deduções, descontos e distratos', 'deducao', /^\(-\) Deducoes/], ['Receita líquida', 'liquida', /^RECEITA LIQUIDA/], ['(−) Custo dos imóveis vendidos', 'custo', /^\(-\) Custos dos imoveis/], ['Lucro bruto', 'bruto', /^LUCRO BRUTO/],
        ['(−) Despesas operacionais (vendas e administrativas)', 'despesas', /^\(-\) Despesas operacionais/], ['Resultado financeiro', 'financeiro', /^Resultado financeiro/], ['Equivalência patrimonial / participações', 'equiv', /^Equivalencia patrimonial/], ['Resultado antes do IR/CS', 'lair', /^RESULTADO ANTES DO IR/], ['(−) IRPJ e CSLL', 'imposto', /^\(-\) IRPJ e CSLL/], ['Lucro líquido', 'liquido', /^LUCRO LIQUIDO DO ANO/]];
      const BP = [['Caixa e equivalentes de caixa', 'caixa', /^Caixa e equivalentes/], ['Ativo total', 'ativo', /^ATIVO$/], ['Passivo (sem o patrimônio líquido)', 'passivo', /^PASSIVO$/], ['Patrimônio líquido (com o resultado do ano)', 'pl', /^PATRIMONIO LIQUIDO/]];
      const pct = (r, m) => (m && Math.abs(m) > 0.5 && r != null ? (r / m * 100).toLocaleString('pt-BR', { maximumFractionDigits: 0 }) + '%' : '—');
      const td = (x) => `<td class="${x < 0 ? 'mf-neg' : ''}">${x == null ? '—' : this.fv(x)}</td>`;
      let lendo = 0;
      const blocos = ents.map((e) => {
        const dd = this.dados[e.chave], emp = this.empresaSienge(v, dd);
        const cab = `<tr class="mf-forte"><td class="l" colspan="4">${this.esc(dd.nome)}${emp ? ' <small>(Sienge ' + this.esc(emp) + ')</small>' : ' <small class="mf-neg">sem empresa do Sienge</small>'}</td></tr>`;
        if (!emp) return cab;
        const R = st[emp + '|' + mes];
        if (!R) { lendo += 1; return cab + '<tr><td class="l" colspan="4" style="padding-left:16px">lendo o balancete…</td></tr>'; }
        if (R.erro) return cab + `<tr><td class="l mf-neg" colspan="4" style="padding-left:16px">Não foi possível ler o balancete: ${this.esc(R.erro)}</td></tr>`;
        if (!R.n) return cab + '<tr><td class="l" colspan="4" style="padding-left:16px">Balancete sem movimento no período.</td></tr>';
        const lin = (t, r, m, forte) => `<tr class="${forte ? 'mf-forte' : ''}"><td class="l" style="padding-left:16px">${t}</td>${td(r)}${td(m)}<td>${pct(r, m)}</td></tr>`;
        return cab
          + `<tr><td class="l" style="padding-left:8px" colspan="4"><b>DRE</b> · realizado de jan a ${mesBr(mes)} × modelo ${ano} (ano inteiro)</td></tr>`
          + DRE.map(([t, k, re]) => lin(t, R.dre ? R.dre[k] : null, modelo(dd, 'dre', re), /^(Receita líquida|Lucro)/.test(t))).join('')
          + `<tr><td class="l" style="padding-left:8px" colspan="4"><b>Balanço</b> · fim de ${mesBr(mes)} × modelo dez/${ano}</td></tr>`
          + BP.map(([t, k, re]) => lin(t, R[k], modelo(dd, 'bp', re), false)).join('');
      }).join('');
      const prog = st._lendo ? ` <b>Lendo o balancete no Sienge: ${st._feitas || 0} de ${st._total || 0} empresas…</b>` : lendo ? ' <b>Lendo…</b>' : '';
      return `<div class="mf-card"><h3>Realizado pelo balancete do Sienge × modelo</h3>
        <p>Balancete contábil do Sienge de cada empresa, de janeiro até o último mês fechado pela contabilidade. A contabilidade fecha cada mês no mês seguinte (novembro é fechado em dezembro), por isso o mês sugerido é ${mesBr(sug)}; meses depois dele podem mudar. <b>DRE</b>: acumulada no ano, nos mesmos grupos da tela Contábil › DRE, ao lado do ano inteiro do modelo (a coluna % mostra quanto do ano do modelo já foi realizado). <b>Balanço</b>: saldos no fim do mês ao lado do saldo de dezembro do modelo; o patrimônio líquido inclui o resultado do ano ainda não encerrado. 100% de cada empresa. Valores em ${this.unid === 'mi' ? 'R$ milhões' : 'R$ mil'}. Só lê, não grava nada.</p>
        <div class="mf-barra" style="align-items:flex-end">${sel}${prog}</div>
        <div class="mf-scroll"><table class="cc-table mf-tab"><thead><tr><th class="l">Linha</th><th>Realizado (Sienge)</th><th>Modelo ${ano}</th><th>% do modelo</th></tr></thead><tbody>${blocos}</tbody></table></div></div>`;
    }
  });
})();
