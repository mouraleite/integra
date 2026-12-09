/* Órion › Book de resultados › apresentação de Cenários de lançamento (08/12/2026).
 * Segundo tipo de modelo de apresentação (tipo "cenarios"), na mesma tela, prévia, aprovação e PDF do Book.
 * Os números vêm da Modelagem Financeira › Cenários de lançamento (mesma simulação do Caixa projetado, só a Moura
 * Leite, de 2027 a dez/2035): menor caixa e mês, meses negativos de 2028 a 2035, caixa em dez/2030, dez/2032 e dez/2035, captação
 * máxima sem juros, lançamentos por ano, lançamentos adiados e o caixa mês a mês. Quem gera escolhe até 4 cenários
 * (posições 1 a 4 do modelo: cen1_…, cen2_…); a posição 1 é a referência das diferenças.
 * Fora, por decisão do Marcelo (08/12/2026): lucro líquido, VPL, juros e captação com juros. */
(function () {
  const A = window.OrionBookApp;
  if (!A) return;
  const MES_NOME = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  const ANOS = []; for (let a = 2027; a <= 2035; a++) ANOS.push(String(a));
  const PADRAO = ['atual', 'c1'];
  const PREMISSA = {
    atual: 'Datas atuais de lançamento, com Zarif I e II. Referência para a comparação.',
    c1: 'Sem Zarif. Mesmas datas do cenário atual; Zarif I e II desligados.'
  };

  // marcadores, blocos e tabelas que a conferência do modelo reconhece
  const G = 'Cenários de lançamento';
  const POR = [
    ['nome', 'Nome do cenário'], ['nome_maiusc', 'Nome em maiúsculas'], ['desc', 'Resumo ("Datas atuais, sem Zarif"; "11 lançamentos adiados, sem Zarif")'], ['premissa', 'Premissa do cenário (texto longo)'],
    ['menor', 'Menor caixa (R$ mi, ex.: -36,4)'], ['menor_rs', 'Menor caixa ("R$ -36,4 mi")'], ['menor_mes', 'Mês do menor caixa (jan/31)'], ['menor_mes_longo', 'Mês do menor caixa (jan/2031)'], ['menor_tab', 'Menor caixa e mês ("-36,4 (jan/31)")'],
    ['menor_dif', 'Diferença do menor caixa para a posição 1 ("R$ 7,8 mi melhor")'], ['menor_nota', 'Nota do cartão: "em jan/2031" (posição 1) ou "jul/2031 · R$ 7,8 mi melhor"'],
    ['neg', 'Meses com caixa negativo, 2028 a 2035 (número)'], ['neg_txt', 'Meses com caixa negativo ("52 meses")'], ['neg_periodo', 'Período negativo ("de mar/28 a jun/32")'],
    ['cx30', 'Caixa em dez/2030 (R$ mi)'], ['cx32', 'Caixa em dez/2032 (R$ mi)'], ['cx35', 'Caixa em dez/2035 (R$ mi)'], ['cx35_rs', 'Caixa em dez/2035 ("R$ 210,6 mi")'], ['cx_nota', 'Nota: caixa em dez/2030 ("dez/2030: R$ -47,6 mi")'],
    ['captacao', 'Captação máxima sem juros (R$ mi)'], ['captacao_rs', 'Captação máxima sem juros ("R$ 53,0 mi" ou "sem necessidade")'],
    ['lanc_total', 'Lançamentos de 2027 a 2035'], ['lanc_txt', '"21 lançamentos de 2027 a 2035"'], ['adiados_n', 'Lançamentos adiados em relação à posição 1'], ['adiados_txt', '"11 lançamentos adiados"'], ['mantidos', 'Lançamentos futuros mantidos na data da posição 1 (lista)']
  ];
  const GER = [['cen_versao', 'Versão da Modelagem Financeira usada'], ['cen_data', 'Mês de hoje por extenso ("dezembro de 2026")'], ['cen_n', 'Quantos cenários entram']];
  const TXT = [['texto_cen_premissas', 'Premissas comuns'], ['texto_cen_resultados', 'Manchete dos resultados'], ['texto_cen_adiados', 'Subtítulo dos adiados'], ['texto_cen_indicadores', 'Manchete dos indicadores'], ['texto_cen_rec1', 'Recomendação 1 (números)'], ['texto_cen_rec2', 'Recomendação 2 (números)'], ['texto_cen_rec3', 'Recomendação 3 (números)'], ['texto_cen_rec5', 'Recomendação 5 (sem automático)']];
  if (A.VARS) {
    GER.forEach(([t, d]) => A.VARS.push([t, G, d]));
    POR.forEach(([t, d]) => A.VARS.push(['cen1_' + t, G, d + ' — posição 1 (troque 1 por 2, 3 ou 4)']));
    for (let i = 2; i <= 4; i++) POR.forEach(([t]) => A.VARS.push(['cen' + i + '_' + t, G, 'Igual a cen1_' + t + ', posição ' + i]));
    TXT.forEach(([t, d]) => A.VARS.push([t, 'Textos', d]));
  }
  if (A.BLOCOS) { A.BLOCOS.cen_caixa_mes = 'Cenários: caixa da Moura Leite no fim de cada mês, 2027 a 2035 (R$ mi)'; for (let i = 1; i <= 4; i++) A.BLOCOS['cen' + i + '_caixa'] = `Cenários: caixa mês a mês da posição 1${i > 1 ? ' e da posição ' + i : ''}`; }
  if (A.TABELAS) { A.TABELAS.cen_lanc_ano = 'Cenários: lançamentos por ano'; A.TABELAS.cen_indicadores = 'Cenários: indicadores lado a lado'; for (let i = 1; i <= 4; i++) A.TABELAS['cen' + i + '_adiados'] = `Cenários: lançamentos adiados da posição ${i} em relação à posição 1`; }

  Object.assign(A, {
    cenLista: null, cenListaErro: '',
    async garantirCenLista() {
      if (this.cenLista) return;
      try {
        const M = window.OrionModelagemApp;
        if (!M || !window.OrionModelagemCenarios) throw new Error('A Modelagem Financeira não carregou nesta tela.');
        await M.carregarCenSalvos();
        this.cenLista = window.OrionModelagemCenarios.lista();
      } catch (e) { this.cenLista = []; this.cenListaErro = e.message || String(e); }
      this.render();
    },
    cenSlots() {
      const T = this.textos || {};
      let s = null; try { s = T.__cen_slots ? JSON.parse(T.__cen_slots) : null; } catch (e) { s = null; }
      if (!Array.isArray(s)) {
        const salvos = (this.cenLista || []).filter((c) => !c.fixo);
        const c3 = salvos.find((c) => /menor exposi|cen[aá]rio 3/i.test(c.nome)) || salvos[salvos.length - 1];
        s = PADRAO.concat(c3 ? [c3.id] : []);
      }
      return [0, 1, 2, 3].map((i) => s[i] || '');
    },
    setCenSlot(i, id) { const s = this.cenSlots(); s[i] = id; this.setTexto('__cen_slots', JSON.stringify(s)); this.pv = null; this.render(); },
    htmlCenSlots() {
      if (!this.cenLista) { setTimeout(() => this.garantirCenLista(), 0); return '<p><b>Lendo os cenários gravados na Modelagem…</b></p>'; }
      const s = this.cenSlots(), L = this.cenLista;
      const sel = (i) => `<label>Posição ${i + 1}${i === 0 ? ' (referência)' : ''}<select class="idx-select" onchange="OrionBookApp.setCenSlot(${i}, this.value)"><option value="">—</option>${L.map((c) => `<option value="${this.esc(c.id)}" ${s[i] === c.id ? 'selected' : ''}>${this.esc(c.nome)}</option>`).join('')}</select></label>`;
      return `<h4 class="bk-sec">Cenários desta apresentação</h4>
        <p class="bk-fonte">Os números vêm da Modelagem Financeira › Cenários de lançamento (só a Moura Leite). A posição 1 é a referência das diferenças (ex.: "R$ 7,8 mi melhor"). Para um cenário novo, grave-o na Modelagem. A escolha fica guardada junto dos comentários do período.</p>
        ${this.cenListaErro ? `<p class="mf-neg">${this.esc(this.cenListaErro)}</p>` : ''}
        <div class="mf-barra" style="align-items:flex-end;flex-wrap:wrap">${[0, 1, 2, 3].map(sel).join('')}</div>`;
    },

    /** Números dos cenários escolhidos para os marcadores, gráficos e tabelas. */
    async dadosCenarios() {
      const MC = window.OrionModelagemCenarios;
      if (!MC) throw new Error('A Modelagem Financeira não carregou nesta tela.');
      await MC.preparar((t) => { this.lendo = 'Cenários de lançamento: ' + t; this.pintar(); });
      await this.garantirCenLista();
      const ids = this.cenSlots().filter(Boolean);
      if (!ids.length) throw new Error('Escolha ao menos um cenário.');
      const rs = ids.map((id) => { const r = MC.calcular(id); if (!r) throw new Error('Cenário não encontrado: ' + id + '. Escolha de novo.'); return r; });
      const { rot, rotLongo, mi } = MC, r1 = rs[0];
      const rs$ = (v) => 'R$ ' + mi(v) + ' mi';
      const V = { cen_versao: MC.versao(), cen_n: String(rs.length) };
      const hj = new Date(); V.cen_data = MES_NOME[hj.getMonth()] + ' de ' + hj.getFullYear();
      const zarif = (r) => r.desligados.length && r.desligados.every((n) => /zarif/i.test(n));
      const desc = (r) => {
        const adi = r.difs.filter((d) => !d.desligado && d.meses > 0).length, ant = r.difs.filter((d) => !d.desligado && d.meses < 0).length;
        const a = adi || ant ? [adi ? `${adi} lançamento${adi > 1 ? 's' : ''} adiado${adi > 1 ? 's' : ''}` : '', ant ? `${ant} antecipado${ant > 1 ? 's' : ''}` : ''].filter(Boolean).join(' e ') : 'Datas atuais';
        const z = !r.desligados.length ? (r1 === r || !r1.desligados.length ? ', com Zarif I e II' : '') : zarif(r) ? ', sem Zarif' : ', sem ' + r.desligados.join(', ');
        return a + z;
      };
      rs.forEach((r, j) => {
        const p = 'cen' + (j + 1) + '_', s = (this.cenLista || []).find((c) => c.id === r.id) || {};
        const dif = j && r.menor && r1.menor ? r.menor.v - r1.menor.v : null;
        const adi = r.difs.filter((d) => !d.desligado && d.meses > 0).length;
        Object.assign(V, {
          [p + 'nome']: r.nome, [p + 'nome_maiusc']: r.nome.toUpperCase(), [p + 'desc']: desc(r), [p + 'premissa']: PREMISSA[r.id] || s.desc || desc(r) + '.',
          [p + 'menor']: r.menor ? mi(r.menor.v) : '–', [p + 'menor_rs']: r.menor ? rs$(r.menor.v) : '–', [p + 'menor_mes']: r.menor ? rot(r.menor.k) : '–', [p + 'menor_mes_longo']: r.menor ? rotLongo(r.menor.k) : '–',
          [p + 'menor_tab']: r.menor ? mi(r.menor.v) + ' (' + rot(r.menor.k) + ')' : '–',
          [p + 'menor_dif']: dif == null ? '' : Math.abs(dif) < 50000 ? 'igual à ' + r1.nome : 'R$ ' + mi(Math.abs(dif)) + ' mi ' + (dif > 0 ? 'melhor' : 'pior'),
          [p + 'neg']: String(r.negativos), [p + 'neg_txt']: r.negativos ? r.negativos + (r.negativos > 1 ? ' meses' : ' mês') : 'nenhum mês',
          [p + 'neg_periodo']: r.negativos ? 'de ' + rot(r.negDe) + ' a ' + rot(r.negAte) : 'caixa positivo em todos os meses',
          [p + 'cx30']: mi(r.cx['2030']), [p + 'cx32']: mi(r.cx['2032']), [p + 'cx35']: mi(r.cx['2035']), [p + 'cx35_rs']: rs$(r.cx['2035']), [p + 'cx_nota']: 'dez/2030: ' + rs$(r.cx['2030']),
          [p + 'captacao']: mi(r.captacao || 0), [p + 'captacao_rs']: r.captacao > 50000 ? rs$(r.captacao) : 'sem necessidade',
          [p + 'lanc_total']: String(r.totalLanc), [p + 'lanc_txt']: r.totalLanc + ' lançamentos de 2027 a 2035',
          [p + 'adiados_n']: String(adi), [p + 'adiados_txt']: adi + (adi === 1 ? ' lançamento adiado' : ' lançamentos adiados'), [p + 'mantidos']: r.mantidos.join(', ') || '–'
        });
        V[p + 'menor_nota'] = j ? V[p + 'menor_mes_longo'] + ' · ' + V[p + 'menor_dif'] : 'em ' + V[p + 'menor_mes_longo'];
      });
      // gráficos
      const cats = r1.serie.map((x) => x.k.slice(0, 4)), ser = (r) => ({ nome: r.nome, vals: r.serie.map((x) => Math.round(x.v / 1e5) / 10) });
      const S = { cen_caixa_mes: { cats, series: rs.map(ser) } };
      rs.forEach((r, j) => { S['cen' + (j + 1) + '_caixa'] = { cats, series: j ? [ser(r1), ser(r)] : [ser(r1)] }; });
      // tabelas
      const TB = {
        cen_lanc_ano: { corpo: () => rs.map((r) => [r.nome].concat(ANOS.map((a) => String(r.porAno[a]))).concat([{ t: String(r.totalLanc), b: true }])), semCap: true },
        cen_indicadores: {
          cab: [['R$ milhões'].concat(rs.map((r) => r.nome))], semCap: true,
          corpo: () => [
            ['Menor caixa (até dez/2035)'].concat(rs.map((r) => (r.menor ? mi(r.menor.v) + ' (' + rot(r.menor.k) + ')' : '–'))),
            ['Meses com caixa negativo (2028 a 2035)'].concat(rs.map((r) => String(r.negativos))),
            ['Caixa em dez/2030'].concat(rs.map((r) => mi(r.cx['2030']))),
            ['Caixa em dez/2032'].concat(rs.map((r) => mi(r.cx['2032']))),
            ['Caixa em dez/2035'].concat(rs.map((r) => mi(r.cx['2035']))),
            ['Captação máxima, sem juros'].concat(rs.map((r) => (r.captacao > 50000 ? mi(r.captacao) : '0,0'))),
            ['Lançamentos de 2027 a 2035'].concat(rs.map((r) => String(r.totalLanc)))
          ]
        }
      };
      rs.forEach((r, j) => {
        TB['cen' + (j + 1) + '_adiados'] = {
          cab: [['Empreendimento', 'Cidade', r1.nome.replace(/\s*\(.*\)$/, ''), r.nome.replace(/\s*[–-].*$/, ''), 'Adiamento']], semCap: true,
          corpo: () => (r.difs.length ? r.difs.map((d) => [d.nome, d.cidade || '–', rot(d.atual), d.desligado ? 'desligado' : rot(d.novo), d.desligado ? '–' : (d.meses > 0 ? '+' : '') + d.meses + ' meses']) : [['Nenhuma mudança de data', '', '', '', '']])
        };
      });
      this._cenRs = rs;
      return { V, S, TB };
    },
    /** Comentários automáticos só com os números dos cenários (o editado vale no lugar). */
    textosCen(V) {
      const rs = this._cenRs || [], t = {};
      if (!rs.length) return t;
      const MC = window.OrionModelagemCenarios, mi = MC.mi, rot = MC.rot, r1 = rs[0], ult = rs[rs.length - 1], r2 = rs[1];
      t.cen_premissas = `Todos partem da Modelagem Financeira do Integra (${V.cen_versao}), com a mesma simulação do caixa projetado da Moura Leite; muda só a data de lançamento ou se o produto entra.`;
      if (r1.menor && ult.menor && ult !== r1) t.cen_resultados = ult.menor.v > r1.menor.v + 50000 ? `O menor caixa da Moura Leite vai de R$ ${mi(r1.menor.v)} mi no ${r1.nome} para R$ ${mi(ult.menor.v)} mi no ${ult.nome}` : `O menor caixa da Moura Leite é de R$ ${mi(r1.menor.v)} mi no ${r1.nome} e de R$ ${mi(ult.menor.v)} mi no ${ult.nome}`;
      else if (r1.menor) t.cen_resultados = `O menor caixa da Moura Leite é de R$ ${mi(r1.menor.v)} mi, em ${rot(r1.menor.k)}`;
      if (ult !== r1) {
        const adi = ult.difs.filter((d) => !d.desligado && d.meses > 0).length, ant = ult.difs.filter((d) => !d.desligado && d.meses < 0).length, des = ult.difs.filter((d) => d.desligado).length;
        t.cen_adiados = `${adi} lançamento${adi === 1 ? '' : 's'} adiado${adi === 1 ? '' : 's'}${ant ? ', ' + ant + ' antecipado' + (ant > 1 ? 's' : '') : ', nenhum antecipado'}${des ? ', ' + des + ' desligado' + (des > 1 ? 's' : '') : ''}; os demais ficam na data do ${r1.nome}`;
      }
      const melhor = rs.filter((r) => r.menor).sort((a, b) => b.menor.v - a.menor.v)[0];
      if (melhor) t.cen_indicadores = melhor.captacao > 50000 ? `Sem considerar juros, o ${melhor.nome} é o de menor captação máxima: R$ ${mi(melhor.captacao)} mi no pior mês (${rot(melhor.menor.k)})` : `O ${melhor.nome} não precisa de captação: o caixa não fica abaixo de zero${melhor.negativos ? ' em mais de R$ ' + mi(-melhor.menor.v) + ' mi' : ''}`;
      if (r2 && ult !== r2 && ult.menor && r2.menor) t.cen_rec1 = `Leva a captação máxima de R$ ${mi(r2.captacao || 0)} mi (${r2.nome}) para ${ult.captacao > 50000 ? 'R$ ' + mi(ult.captacao) + ' mi' : 'zero'} (${ult.nome}). Caixa em dez/2035 de R$ ${mi(ult.cx['2035'])} mi, contra R$ ${mi(r2.cx['2035'])} mi.`;
      if (r2 && r1.menor && r2.menor) { const dc = r1.cx['2035'] - r2.cx['2035'], dm = r1.menor.v - r2.menor.v; t.cen_rec2 = `No ${r1.nome}, o caixa de dez/2035 fica R$ ${mi(Math.abs(dc))} mi ${dc >= 0 ? 'acima' : 'abaixo'} do ${r2.nome}, com menor caixa R$ ${mi(Math.abs(dm))} mi ${dm >= 0 ? 'melhor' : 'pior'} (R$ ${mi(r1.menor.v)} mi contra R$ ${mi(r2.menor.v)} mi).`; }
      if (ult.menor) t.cen_rec3 = ult.negativos ? `No ${ult.nome} o caixa fica negativo em ${ult.negativos} ${ult.negativos > 1 ? 'meses' : 'mês'} (de ${rot(ult.negDe)} a ${rot(ult.negAte)}), com o pior mês em R$ ${mi(ult.menor.v)} mi.` : `No ${ult.nome} o caixa fica positivo em todos os meses; o menor saldo é de R$ ${mi(ult.menor.v)} mi, em ${rot(ult.menor.k)}.`;
      return t;
    }
  });
})();
