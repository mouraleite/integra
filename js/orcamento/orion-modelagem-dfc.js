/* Órion › Modelagem Financeira › DFC calculado pelo Integra (21/12/2026, decisão do Marcelo: DFC agora, DRE e Balanço depois).
 * A aba DFC deixa de depender do arquivo M_: sai da mesma simulação do Caixa projetado (simularCaixa), por empresa,
 * 100% de cada uma, por ano (clique no ano abre os meses):
 *  - saldo inicial (saldo bancário do Sienge no fim do mês passado);
 *  - meses do DFC do Integra (forecast vigente ou orçamento): os grupos do DFC gerencial (01 a 11);
 *  - meses da projeção: carteira (parte da empresa), impostos sobre ela, vendas novas (viabilidades, líquido) e despesas;
 *  - dividendos e aportes entre as empresas e com os sócios; variação e saldo final.
 * O DFC da planilha M_ continua no botão "Foto 0+12". A Visão geral mostra as linhas principais de cada empresa sem
 * somar empresas (os dividendos entre elas contariam duas vezes), como antes. Não grava nada. */
(function () {
  const A = window.OrionModelagemApp;
  if (!A) return;
  const GRUPOS = ['01', '02', '04', '05', '07', '09', '11'];
  const NOME_PADRAO = { '01': 'Recebimentos', '02': 'Impostos', '04': 'Custos de obras, projetos e terrenos', '05': 'Despesas', '07': 'Outras entradas e saídas', '09': 'Financiamentos', '11': 'Dividendos e aportes' };

  Object.assign(A, {
    dfcFoto: false,
    dfcAno: '',
    setDfcFoto(x) { this.dfcFoto = !!x; this.render(); },
    setDfcAno(a) { this.dfcAno = this.dfcAno === a ? '' : a; this.render(); },
    /** Linhas do DFC de uma empresa (mês a mês, reais) a partir da simulação. */
    dfcLinhas(v, X) {
      const P = this.ponte, ks = Object.keys(X.saldo).sort();
      const grupos = {};
      GRUPOS.forEach((g) => { grupos[g] = {}; });
      P.anos.forEach((a) => {
        const I = this.integra[a], o = X.emp && I && I.porEmp ? I.porEmp[X.emp] : null;
        GRUPOS.forEach((g) => { const m = o ? this.somaIntegraM(o, g) : new Array(12).fill(0); m.forEach((y, i) => { const k = a + '-' + String(i + 1).padStart(2, '0'); if (k >= P.k1 && k < P.kProj) grupos[g][k] = y; }); });
      });
      const nome = (g) => { for (const a of P.anos) { const n = this.integra[a] && this.integra[a].nomes && this.integra[a].nomes[g]; if (n) return n; } return NOME_PADRAO[g]; };
      const varc = {}; let ant = X.saldoIni;
      ks.forEach((k) => { varc[k] = X.saldo[k] - ant; ant = X.saldo[k]; });
      const L = [];
      L.push({ t: 'DFC do Integra (forecast vigente ou orçamento)', sec: true });
      GRUPOS.forEach((g) => L.push({ t: g + ' ' + nome(g), m: grupos[g] }));
      L.push({ t: 'Projeção', sec: true });
      L.push({ t: 'Carteira de recebíveis (parte da empresa)', m: X.cart });
      L.push({ t: 'Impostos sobre a carteira', m: X.imp });
      L.push({ t: 'Vendas novas (viabilidades, líquido)', m: X.vn });
      L.push({ t: `Despesas da empresa (${P.anoBase} corrigidas)`, m: X.desp });
      L.push({ t: 'Dividendos e aportes', sec: true });
      L.push({ t: 'Dividendos e devoluções recebidos das investidas', m: X.recebido });
      L.push({ t: 'Aportes pagos às investidas', m: X.aporteML });
      L.push({ t: 'Investidas sem modelo e repasse do Taguaí', m: X.outros });
      L.push({ t: 'Dividendos pagos à OCA, SOMA e PR&F', m: X.pagos });
      L.push({ t: 'Aportes dos sócios', m: X.aporte });
      L.push({ t: 'Distribuído aos sócios (dividendos e devolução de aportes)', m: X.distrib });
      L.push({ t: 'Variação de caixa', m: varc, forte: true });
      return { L, ks, varc };
    },
    htmlDfcIntegra(v, d) {
      const falta = this.faltaCaixa(v);
      const foto = `<button type="button" class="btn btn-outline mf-btn" onclick="OrionModelagemApp.setDfcFoto(true)">Ver a foto 0+12 da planilha (${this.esc(v.nome || '')})</button>`;
      if (falta.erro) return `<div class="mf-card mf-erro"><b>Não foi possível montar o DFC:</b> ${this.esc(falta.erro)} <button type="button" class="btn btn-outline mf-btn" onclick="OrionModelagemApp.relerPonte()">Tentar de novo</button> ${foto}</div>`;
      if (falta.length) return `<div class="mf-card"><p><b>Montando o DFC pelo Integra: ${falta.join(' · ')}…</b> Leva 1 a 3 minutos na primeira vez. ${foto}</p></div>`;
      const R = this.simularCaixa(v);
      const P = this.ponte, a0 = Number(P.k1.slice(0, 4));
      const anos = []; for (let a = a0; a <= 2055; a++) anos.push(String(a));
      const un = this.unid === 'mi' ? 'R$ milhões' : 'R$ mil';
      const intro = `<p>${this.esc(this.textoPonte())} 100% da empresa, em ${un}. Clique num ano para ver os meses. Saídas com sinal negativo. ${foto}</p>`;
      const td = (x, cls) => `<td class="${cls || ''} ${x < 0 ? 'mf-neg' : ''}">${x == null ? '—' : Math.abs(x) < 0.5 ? '–' : this.fv(x)}</td>`;
      if (!d) {
        // Visão geral: linhas principais de cada empresa, sem somar empresas
        const ents = (v.entidades || []).filter((e) => R[e.chave]);
        const LIN = [['Geração de caixa antes de dividendos', (X, a) => this.somaAno(X.ger, a)], ['Dividendos e aportes', (X, a) => ['recebido', 'aporteML', 'outros', 'pagos', 'aporte', 'distrib'].reduce((s, c) => s + this.somaAno(X[c], a), 0)], ['Variação de caixa', (X, a) => X.saldo[a + '-12'] - (a === String(a0) ? X.saldoIni : X.saldo[(Number(a) - 1) + '-12'])], ['Saldo final de caixa', (X, a) => X.saldo[a + '-12']]];
        const blocos = LIN.map(([t, f]) => `<tr class="mf-forte"><td class="l" colspan="${anos.length + 1}">${t}</td></tr>` + ents.map((e) => `<tr onclick="OrionModelagemApp.setEnt('${this.esc(e.chave)}')" style="cursor:pointer"><td class="l">${this.esc(e.nome)}</td>${anos.map((a) => td(f(R[e.chave], a))).join('')}</tr>`).join('')).join('');
        return `<div class="mf-card"><h3>Fluxo de caixa por empresa (Integra)</h3>${intro}<p>Linhas principais de cada empresa, sem somar empresas (os dividendos entre elas contariam duas vezes). Clique numa empresa para abrir o DFC completo.</p>
          <div class="mf-scroll"><table class="cc-table mf-tab"><thead><tr><th class="l">Empresa</th>${anos.map((a) => `<th>${a}</th>`).join('')}</tr></thead><tbody>${blocos}</tbody></table></div></div>`;
      }
      const e = (v.entidades || []).find((x) => x.chave === d.chave), X = e && R[e.chave];
      if (!X) return `<div class="mf-card"><p>Esta empresa não entra no caixa projetado.</p>${foto}</div>`;
      const { L } = this.dfcLinhas(v, X);
      const mesAno = this.dfcAno && anos.indexOf(this.dfcAno) >= 0 ? this.dfcAno : '';
      const cols = mesAno ? ['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12'].map((m) => mesAno + '-' + m) : anos;
      const val = (m, c) => (mesAno ? (c < P.k1 ? null : m[c] || 0) : this.somaAno(m, c));
      const ini = (c) => { if (mesAno) { if (c < P.k1) return null; if (c === P.k1) return X.saldoIni; const pr = Object.keys(X.saldo).filter((k) => k < c).sort().pop(); return pr ? X.saldo[pr] : X.saldoIni; } return c === String(a0) ? X.saldoIni : X.saldo[(Number(c) - 1) + '-12']; };
      const fim = (c) => (mesAno ? (c < P.k1 ? null : X.saldo[c]) : X.saldo[c + '-12']);
      const vazia = (l) => !l.sec && !l.forte && cols.every((c) => { const x = val(l.m, c); return x == null || Math.abs(x) < 0.5; });
      const rows = [`<tr class="mf-forte"><td class="l">Saldo inicial</td>${cols.map((c) => td(ini(c))).join('')}</tr>`]
        .concat(L.filter((l) => !vazia(l)).map((l) => (l.sec ? `<tr class="mf-forte"><td class="l" colspan="${cols.length + 1}" style="background:#f3f6f4">${this.esc(l.t)}</td></tr>` : `<tr class="${l.forte ? 'mf-forte' : ''}"><td class="l" style="padding-left:${l.forte ? 8 : 16}px">${this.esc(l.t)}</td>${cols.map((c) => td(val(l.m, c))).join('')}</tr>`)))
        .concat([`<tr class="mf-forte"><td class="l">Saldo final de caixa</td>${cols.map((c) => td(fim(c))).join('')}</tr>`]);
      // conferência: soma das linhas = variação de caixa e saldo inicial + variação = saldo final (o saldo do Caixa projetado)
      const itens = L.filter((l) => !l.sec && !l.forte);
      const dif = cols.filter((c) => { const i = ini(c), f = fim(c); if (i == null || f == null) return false; const soma = itens.reduce((s, l) => s + (val(l.m, c) || 0), 0); return Math.abs(i + soma - f) > 1; });
      const rot = (c) => (mesAno ? ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'][Number(c.slice(5)) - 1] : c);
      return `<div class="mf-card"><h3>Fluxo de caixa direto pelo Integra${mesAno ? ' · ' + mesAno + ' mês a mês' : ' (soma do ano)'}</h3>${intro.replace('<p>', `<p>${this.esc(d.nome)}${X.emp ? ' (Sienge ' + this.esc(X.emp) + ')' : ''} · `)}
        ${mesAno ? `<p><button type="button" class="btn btn-outline mf-btn" onclick="OrionModelagemApp.setDfcAno('${mesAno}')">‹ Voltar aos anos</button></p>` : ''}
        <p class="${dif.length ? 'mf-neg' : ''}">${dif.length ? 'Conferência: saldo inicial + soma das linhas ≠ saldo final em ' + dif.map(rot).join(', ') : 'Conferência: saldo inicial + soma das linhas = saldo final em todos os períodos (o mesmo saldo do Caixa projetado).'}</p>
        <div class="mf-scroll"><table class="cc-table mf-tab"><thead><tr><th class="l">Linha</th>${cols.map((c) => `<th>${mesAno ? rot(c) : `<a href="javascript:void(0)" onclick="OrionModelagemApp.setDfcAno('${c}')" title="Ver os meses de ${c}">${c}</a>`}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div></div>`;
    },
    somaAno(o, a) { let t = 0; Object.keys(o || {}).forEach((k) => { if (k.slice(0, 4) === String(a)) t += o[k] || 0; }); return t; }
  });

  /** Resumo: caixa pelo Integra (mesma simulação); o quadro da planilha fica no botão da foto. */
  A.htmlResumoIntegra = function (v, d) {
    const falta = this.faltaCaixa(v);
    if (falta.erro) return `<div class="mf-card mf-erro">Caixa pelo Integra: ${this.esc(falta.erro)}</div>`;
    if (falta.length) return `<div class="mf-card"><p><b>Montando o caixa pelo Integra: ${falta.join(' · ')}…</b></p></div>`;
    const R = this.simularCaixa(v);
    const fim = (X, a) => (X.saldo[a + '-12'] == null ? null : X.saldo[a + '-12']);
    const td = (x) => `<td class="${x < 0 ? 'mf-neg' : ''}">${x == null ? '—' : this.fv(x)}</td>`;
    const ents = (v.entidades || []).filter((e) => R[e.chave] && (!d || e.chave === d.chave));
    const linhas = ents.map((e) => { const X = R[e.chave]; return `<tr ${d ? '' : `onclick="OrionModelagemApp.setEnt('${this.esc(e.chave)}')" style="cursor:pointer"`}><td class="l"><b>${this.esc(e.nome)}</b></td>${td(X.saldoIni)}${td(fim(X, 2027))}${td(fim(X, 2030))}${td(fim(X, 2035))}<td class="${X.menor.v < 0 ? 'mf-neg' : ''}">${this.fv(X.menor.v)} <small>${this.rotMes(X.menor.k)}</small></td><td>${X.negativos || '—'}</td></tr>`; }).join('');
    return `<div class="mf-card"><h3>Caixa pelo Integra</h3><p>${this.esc(this.textoPonte())} 100% de cada empresa, em ${this.unid === 'mi' ? 'R$ milhões' : 'R$ mil'}. Menor caixa e meses negativos: da projeção (a partir de ${this.rotMes(this.ponte.kProj)}). O detalhe fica nas abas DFC e Caixa projetado.</p>
      <div class="mf-scroll"><table class="cc-table mf-tab"><thead><tr><th class="l">Empresa</th><th>Saldo inicial</th><th>Caixa dez/27</th><th>Caixa dez/30</th><th>Caixa dez/35</th><th>Menor caixa</th><th>Meses c/ caixa negativo</th></tr></thead><tbody>${linhas}</tbody></table></div></div>
      <p style="margin:12px 0 4px"><button type="button" class="btn btn-outline mf-btn" onclick="OrionModelagemApp.setResumoFoto(true)">Ver a foto 0+12 da planilha (${this.esc(v.nome || '')})</button></p>`;
  };
  const oR = A.htmlResumo, oGe = A.htmlGeral;
  // 22/12/2026: o Resumo mostra só os números do Integra; a tabela da planilha fica no botão da foto
  const voltarResumo = '<p><button type="button" class="btn btn-primary mf-btn" onclick="OrionModelagemApp.setResumoFoto(false)">‹ Voltar ao Resumo do Integra</button> <b>Foto da planilha M_</b>: números dos arquivos carregados, como estão (não se atualizam).</p>';
  A.resumoFoto = false;
  A.setResumoFoto = function (x) { this.resumoFoto = !!x; this.render(); };
  if (typeof oR === 'function') A.htmlResumo = function (d) { return this.resumoFoto ? voltarResumo + oR.call(this, d) : this.htmlResumoIntegra(this.versaoAtual(), d); };
  if (typeof oGe === 'function') A.htmlGeral = function (v) { return this.resumoFoto ? voltarResumo + oGe.call(this, v) : this.htmlResumoIntegra(v, null); };

  // a aba DFC (empresa e Visão geral) passa a ser a do Integra; a foto da planilha fica num botão
  const voltar = '<p><button type="button" class="btn btn-primary mf-btn" onclick="OrionModelagemApp.setDfcFoto(false)">‹ Voltar ao DFC do Integra</button> <b>Foto da planilha M_</b>: números dos arquivos carregados, como estão (não se atualizam).</p>';
  const oQ = A.htmlQuadro, oG = A.htmlGeralQuadro;
  if (typeof oQ === 'function') A.htmlQuadro = function (d, k) { if (k !== 'dfc') return oQ.call(this, d, k); return this.dfcFoto ? voltar + oQ.call(this, d, k) : this.htmlDfcIntegra(this.versaoAtual(), d); };
  if (typeof oG === 'function') A.htmlGeralQuadro = function (v, k) { if (k !== 'dfc') return oG.call(this, v, k); return this.dfcFoto ? voltar + oG.call(this, v, k) : this.htmlDfcIntegra(v, null); };
})();
