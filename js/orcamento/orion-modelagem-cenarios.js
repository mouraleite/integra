/* Órion › Modelagem Financeira › Cenários de lançamento (08/12/2026).
 * Muda o mês de lançamento (ou liga/desliga) as vendas novas das viabilidades do Integra e roda de novo o caixa
 * projetado (mesma simulação da aba Caixa projetado, com aportes e dividendos). Mostra, por empresa, o menor caixa,
 * os meses negativos, o lucro e o VPL das vendas novas no cenário × base (vínculos gravados).
 * O VPL usa a taxa de desconto de cada viabilidade (campo "taxa de desconto do VPL"; sem ela, 12% a.a., a mesma do
 * motor das viabilidades), descontado até o mês de hoje. Só simula: não grava nada. Empreendimento já lançado
 * (em andamento) não muda de data: o que falta vender dele sai do estoque real. */
(function () {
  const A = window.OrionModelagemApp;
  if (!A) return;
  const idx = (k) => Number(k.slice(0, 4)) * 12 + Number(k.slice(5, 7)) - 1;
  const chave = (n) => Math.floor(n / 12) + '-' + String((n % 12) + 1).padStart(2, '0');
  const somaMes = (k, n) => chave(idx(k) + n);
  const hojeK = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); };
  const mesBr = (k) => (k ? k.slice(5) + '/' + k.slice(0, 4) : '—');

  Object.assign(A, {
    cen: { lanc: {}, ativo: {}, desl: 0 },
    setCen(campo, i, valor) {
      const c = this.cen;
      if (campo === 'desl') c.desl = Math.max(-120, Math.min(120, Math.round(Number(valor) || 0)));
      else if (campo === 'lanc') { if (/^\d{4}-\d{2}$/.test(valor)) c.lanc[i] = valor; else delete c.lanc[i]; }
      else if (campo === 'ativo') c.ativo[i] = !!valor;
      this.render();
    },
    limparCen() { this.cen = { lanc: {}, ativo: {}, desl: 0 }; this.render(); },
    /** Linhas do cenário: cópia dos vínculos com as datas e o liga/desliga do cenário. */
    linhasCen() {
      const hj = hojeK(), c = this.cen;
      return this.viab.linhas.map((l, i) => {
        const futuro = /^\d{4}-\d{2}$/.test(l.lanc || '') && l.lanc > hj;
        let lanc = l.lanc;
        if (futuro && c.lanc[i]) lanc = c.lanc[i] > hj ? c.lanc[i] : l.lanc;
        else if (futuro && c.desl) { const n = somaMes(l.lanc, c.desl); lanc = n > hj ? n : somaMes(hj, 1); }
        return Object.assign({}, l, { lanc, ativo: c.ativo[i] != null ? c.ativo[i] : !!l.ativo });
      });
    },
    /** Roda a simulação com outras linhas, sem mexer nos vínculos. */
    comLinhas(linhas, fn) { const orig = this.viab.linhas; this.viab.linhas = linhas; try { return fn(); } finally { this.viab.linhas = orig; } },
    /** Lucro (soma do fluxo) e VPL das vendas novas por empresa do modelo. */
    resultadoVendas(v, linhas) {
      const ents = v.entidades || [], hj = idx(hojeK()), out = {};
      linhas.forEach((l) => {
        if (!l.ativo) return;
        const e = ents.find((x) => String(x.arquivo || '').toUpperCase() === 'M_' + String(l.modelo).toUpperCase() + '.XLSX');
        const m = e && this.viabMeses(l);
        if (!m) return;
        const doc = this.viab.docs.find((d) => d._id === l.viabId) || {};
        const tAa = Number(doc.taxa_desconto_vpl) > 0 ? Number(doc.taxa_desconto_vpl) / 100 : 0.12;
        const tm = Math.pow(1 + tAa, 1 / 12) - 1;
        const o = out[e.chave] || (out[e.chave] = { lucro: 0, vpl: 0, vgv: 0 });
        Object.entries(m).forEach(([k, x]) => { const n = idx(k) - hj; o.lucro += x.fl; o.vgv += x.vgv; o.vpl += x.fl / Math.pow(1 + tm, Math.max(0, n)); });
      });
      return out;
    },
    htmlCenarios(v, d) {
      const faltaCart = !this.cart || this.cart.lendo || !this.cart.tx || (v.entidades || []).some((e) => { const dd = this.dados[e.chave], c = dd && this.empresaSienge(v, dd); return c && !this.cart.emp[c]; }); // empresa que ainda não teve a carteira lida (os arquivos carregam aos poucos)
      const int27 = (this.integra || {})[2027];
      if (faltaCart || !int27 || !int27.pronto || !this.viab || !this.viab.pronto || !this.socios || this.socios.lendo) {
        return this.htmlCaixa(v, d).replace('Montando o caixa projetado', 'Montando o caixa projetado para os cenários');
      }
      if (this.viab.erro) return `<div class="mf-card mf-erro">${this.esc(this.viab.erro)}</div>`;
      const hj = hojeK(), c = this.cen;
      const base = this.viab.linhas, cen = this.linhasCen();
      const mudou = cen.filter((l, i) => l.lanc !== base[i].lanc || !!l.ativo !== !!base[i].ativo).length;
      const RB = this.comLinhas(base, () => this.simularCaixa(v));
      const RC = mudou ? this.comLinhas(cen, () => this.simularCaixa(v)) : RB;
      const VB = this.comLinhas(base, () => this.resultadoVendas(v, base));
      const VC = mudou ? this.comLinhas(cen, () => this.resultadoVendas(v, cen)) : VB;
      const ents = (v.entidades || []).filter((e) => RB[e.chave] && (!d || e.chave === d.chave));
      const adm = true; // só simula: qualquer um pode mexer
      const ents2 = v.entidades || [];
      const nomeEnt = (modelo) => { const e = ents2.find((x) => String(x.arquivo || '').toUpperCase() === 'M_' + String(modelo).toUpperCase() + '.XLSX'); return e ? e.nome : modelo; };
      const linhasTab = base.map((l, i) => ({ l, i, n: cen[i] })).filter(({ l }) => !d || nomeEnt(l.modelo) === d.nome);
      const rowsLin = linhasTab.map(({ l, i, n }) => {
        const futuro = /^\d{4}-\d{2}$/.test(l.lanc || '') && l.lanc > hj;
        const alt = n.lanc !== l.lanc || !!n.ativo !== !!l.ativo;
        return `<tr class="${alt ? 'mf-dif' : ''}"><td class="l"><b>${this.esc(l.emp)}</b><br><small>${this.esc(nomeEnt(l.modelo))}</small></td>
          <td>${mesBr(l.lanc)}${l.ativo ? '' : '<br><small>desligado</small>'}</td>
          <td>${futuro ? `<input type="month" class="mfp-in" style="width:140px" min="${somaMes(hj, 1)}" value="${this.esc(n.lanc || '')}" onchange="OrionModelagemApp.setCen('lanc',${i},this.value)">` : '<small>já lançado: segue o estoque real</small>'}</td>
          <td><input type="checkbox" ${n.ativo ? 'checked' : ''} ${adm ? '' : 'disabled'} onchange="OrionModelagemApp.setCen('ativo',${i},this.checked)"></td></tr>`;
      }).join('');
      const td = (x, neg) => `<td class="${neg || x < 0 ? 'mf-neg' : ''}">${x == null ? '—' : this.fv(x)}</td>`;
      const dif = (a, b) => { const x = b - a; return `<td class="${Math.abs(x) > 0.5 ? (x < 0 ? 'mf-neg' : 'mf-pos') : ''}">${Math.abs(x) > 0.5 ? (x > 0 ? '+' : '') + this.fv(x) : '='}</td>`; };
      const rowsRes = ents.map((e) => {
        const b = RB[e.chave], k = RC[e.chave], vb = VB[e.chave] || { lucro: 0, vpl: 0 }, vk = VC[e.chave] || { lucro: 0, vpl: 0 };
        return `<tr><td class="l"><b>${this.esc(this.dados[e.chave].nome)}</b></td>
          ${td(b.menor.v)}<td><small>${mesBr(b.menor.k)}</small></td>${td(k.menor.v)}<td><small>${mesBr(k.menor.k)}</small></td>${dif(b.menor.v, k.menor.v)}
          <td>${b.negativos}</td><td class="${k.negativos > b.negativos ? 'mf-neg' : ''}">${k.negativos}</td>
          ${td(vb.lucro)}${td(vk.lucro)}${dif(vb.lucro, vk.lucro)}${td(vb.vpl)}${td(vk.vpl)}${dif(vb.vpl, vk.vpl)}</tr>`;
      }).join('');
      // saldo final por ano da empresa escolhida (ou da Moura Leite)
      const alvo = d ? ents[0] : (v.entidades || []).find((e) => /^M_MOURA_LEITE\.XLSX$/i.test(String(e.arquivo || '')) && RB[e.chave]);
      const anos = []; for (let a = 2027; a <= 2045; a++) anos.push(String(a));
      const quadroAno = alvo ? (() => {
        const b = RB[alvo.chave], k = RC[alvo.chave];
        const soma = (o, a) => Object.keys(o).filter((x) => x.slice(0, 4) === a).reduce((s, x) => s + (o[x] || 0), 0);
        const tr = (t, fn, forte) => `<tr class="${forte ? 'mf-forte' : ''}"><td class="l" style="padding-left:16px">${t}</td>${anos.map((a) => { const x = fn(a); return `<td class="${x < 0 ? 'mf-neg' : ''}">${this.fv(x)}</td>`; }).join('')}</tr>`;
        return `<div class="mf-card"><h3>${this.esc(this.dados[alvo.chave].nome)}: base × cenário, ano a ano</h3>
          <div class="mf-scroll"><table class="cc-table mf-tab"><thead><tr><th class="l">Linha</th>${anos.map((a) => `<th>${a}</th>`).join('')}</tr></thead><tbody>
          ${tr('Vendas novas (líquido) · base', (a) => soma(b.vn, a))}${tr('Vendas novas (líquido) · cenário', (a) => soma(k.vn, a))}
          ${tr('Saldo final de caixa · base', (a) => b.saldo[a + '-12'], true)}${tr('Saldo final de caixa · cenário', (a) => k.saldo[a + '-12'], true)}
          ${tr('Diferença no saldo', (a) => k.saldo[a + '-12'] - b.saldo[a + '-12'])}</tbody></table></div></div>`;
      })() : '';
      return `<div class="mf-card"><h3>Cenários de lançamento</h3>
        <p>Mude o mês de lançamento das vendas novas (ou desligue uma) e veja o efeito no caixa projetado, com a mesma conta da aba Caixa projetado (carteira, impostos, despesas, aportes e dividendos). <b>Base</b>: os vínculos da aba Vendas novas, com a data de lançamento de cada viabilidade. <b>Lucro</b>: soma do fluxo das vendas novas até ${2055}, já com o % da empresa. <b>VPL</b>: o mesmo fluxo descontado até ${mesBr(hj)} pela taxa de desconto de cada viabilidade (sem taxa cadastrada, 12% a.a., como o motor das viabilidades). Empreendimento já lançado não muda de data. Na carteira, as parcelas em aberto que estão no centro de custo do parceiro seguem o rateio da parceria, como o Sienge faz no recebimento (o extrato de clientes do Sienge mostra o título com um centro só). <b>Nada é gravado</b>: ao sair da tela o cenário volta ao base.</p>
        <div class="mf-barra" style="align-items:flex-end">
          <label>Deslocar todos os lançamentos futuros (meses)<input type="number" class="idx-input" style="width:120px;height:40px" step="1" min="-120" max="120" value="${c.desl}" onchange="OrionModelagemApp.setCen('desl',0,this.value)"></label>
          <button type="button" class="btn btn-secondary" style="height:40px" onclick="OrionModelagemApp.limparCen()">Voltar ao base</button>
          <span><b>${mudou}</b> linha(s) diferente(s) do base</span>
        </div>
        <div class="mf-scroll"><table class="cc-table mf-tab"><thead><tr><th class="l" rowspan="2">Empresa</th><th colspan="5">Menor caixa até 2055</th><th colspan="2">Meses negativos</th><th colspan="3">Lucro das vendas novas</th><th colspan="3">VPL das vendas novas</th></tr>
          <tr><th>Base</th><th>Mês</th><th>Cenário</th><th>Mês</th><th>Diferença</th><th>Base</th><th>Cenário</th><th>Base</th><th>Cenário</th><th>Diferença</th><th>Base</th><th>Cenário</th><th>Diferença</th></tr></thead>
          <tbody>${rowsRes}</tbody></table></div></div>
        ${quadroAno}
        <div class="mf-card"><h3>Lançamentos do cenário</h3><p>Em amarelo, as linhas que mudaram. Uma data escolhida na linha vale mais que o deslocamento geral.</p>
        <div class="mf-scroll"><table class="cc-table mf-tab"><thead><tr><th class="l">Empreendimento</th><th>Lançamento base</th><th>Lançamento no cenário</th><th>Ativo no cenário</th></tr></thead><tbody>${rowsLin || '<tr><td colspan="4">Sem vendas novas nesta empresa.</td></tr>'}</tbody></table></div></div>`;
    }
  });
})();
