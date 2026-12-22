/* Órion › Balanço Patrimonial › Fechamentos e carga › Conferir com o arquivo do Sienge (22/12/2026, pedido do Marcelo).
 * Em cada passo do fechamento a Controladoria escolhe o mesmo Excel que salvou para o Power BI; o Integra lê o arquivo no
 * navegador e compara com o valor calculado, por empreendimento, centro, conta ou obra. Nada do arquivo é enviado.
 * Leitores (relatórios do Sienge): 4803 Contas a receber, 1575 e 1320 Posição de saldos, 1674 Contas a pagar (sintético e
 * analítico), 642 Custo por nível, 811 Unidades, 708 Vendas e 1843 Contas pagas. Arquivo de outro relatório ou de outro mês é
 * recusado. Guarda só totais por centro, conta ou obra: sem nome de cliente ou credor e sem o arquivo.
 * A conferência fica na memória até o passo ser fechado; aí vai para bp_meses_conferencias/<mês>_<passo>_<hora>. */
(function () {
  const Calc = () => window.OrionBPCalc;
  const txt = (v) => String(v == null ? '' : v).trim();
  const br = (d) => d.split('-').reverse().join('/');
  const isoBr = (t) => { const m = /(\d{2})\/(\d{2})\/(\d{4})/.exec(txt(t)); return m ? `${m[3]}-${m[2]}-${m[1]}` : ''; };
  const datas = (t) => (txt(t).match(/\d{2}\/\d{2}\/\d{4}/g) || []).map(isoBr);
  const num = (v) => {
    if (typeof v === 'number') return v;
    const s = txt(v).replace(/[^\d,.-]/g, ''); if (!s) return 0;
    return Number(s.indexOf(',') >= 0 ? s.replace(/\./g, '').replace(',', '.') : s) || 0;
  };
  const cod = (v) => { const m = /^(\d{1,6})\s*-/.exec(txt(v)); return m ? m[1] : ''; };
  const mais = (o, k, v) => { o[k] = (o[k] || 0) + v; };
  // valor ao lado de um rótulo ("Período", "Empresa"…): a próxima célula preenchida da linha
  const ao = (r, rot) => { const i = r.findIndex((c) => txt(c).replace(/:$/, '').trim().toLowerCase() === rot.toLowerCase()); return i < 0 ? '' : txt(r.slice(i + 1).find((c) => txt(c))); };
  const colunas = (r) => { const o = {}; r.forEach((c, i) => { const t = txt(c); if (t && o[t] == null) o[t] = i; }); return o; };
  const erro = (t) => { throw new Error(t); };

  /** Lê um relatório: { rel, periodo: [de, até], data, emissao, empresas, ... }. */
  function ler(R) {
    const cab = R.slice(0, 14).map((r) => r.map(txt).filter(Boolean)), titulo = (cab.find((r) => r.length === 1) || [''])[0];
    const rod = R.slice(-12).map((r) => txt(r.find((c) => txt(c)))).filter((t) => /^\d{2}\/\d{2}\/\d{4} - \d{2}:\d{2}/.test(t)).pop() || '';
    const a = { titulo, emissao: rod ? rod.slice(0, 5) + ' ' + rod.slice(13, 18) : '', emissaoIso: isoBr(rod), empresas: [], periodo: [], data: '' };
    const val = {}, linhas = {}; let col = null, emp = '', cc = '', plano = '';
    const cabecalho = (r) => {
      const e = ao(r, 'Empresa'); if (e && cod(e)) { emp = cod(e); if (a.empresas.indexOf(emp) < 0) a.empresas.push(emp); }
      const p = ao(r, 'Período') || ao(r, 'Periodo') || ao(r, 'Período do contrato'); if (p && datas(p).length === 2) a.periodo = datas(p);
    };
    if (/Contas a Receber \(por Centro de Custo\)/i.test(titulo)) {
      a.rel = '4803';
      R.forEach((r) => { cabecalho(r); if (/^Centro de custo$/i.test(txt(r[0])) && r.some((c) => txt(c) === 'Total')) { col = colunas(r); return; } const c = cod(r[0]); if (c && col) { const o = linhas[c] || (linhas[c] = { saldo: 0, total: 0 }); o.saldo += num(r[col['Saldo atual']]); o.total += num(r[col.Total]); } });
    } else if (/Posição de Saldos/i.test(titulo)) {
      R.forEach((r) => {
        cabecalho(r);
        const pos = ao(r, 'Posição em'), dt = ao(r, 'Data'); if (pos) { a.rel = '1575'; a.data = isoBr(pos); } else if (dt && isoBr(dt)) { a.rel = '1320'; a.data = isoBr(dt); }
        if (/^(Centro de custo|Conta corrente)$/i.test(txt(r[0]))) { col = colunas(r); return; }
        if (!col || !txt(r[0]) || /^Total/i.test(txt(r[0])) || /^\d{2}\/\d{2}\/\d{4}/.test(txt(r[0]))) return;
        if (a.rel === '1575') { const c = cod(r[0]); if (c) mais(val, c, num(r[col['A receber']])); }
        else if (a.rel === '1320' && emp && col['Saldo atual'] != null) mais(val, `${emp}|${txt(r[0])}`, num(r[col['Saldo atual']]));
      });
    } else if (/Contas a Pagar \(por Centro de Custo\) Sintético/i.test(titulo)) {
      a.rel = '1674s';
      R.forEach((r) => { cabecalho(r); if (/^Centro de custo$/i.test(txt(r[0]))) { col = colunas(r); return; } const c = cod(r[0]); if (c && col) mais(val, c, num(r[col.Total])); else if (col && txt(r[0]) === 'Total') a.total = num(r[col.Total]); });
    } else if (/Contas a Pagar \(por Centro de Custo\)/i.test(titulo)) {
      a.rel = '1674a';
      R.forEach((r) => {
        cabecalho(r);
        const t = txt(r[0]);
        if (/^Centro de custo:?$/i.test(t)) { cc = cod(ao(r, 'Centro de Custo')); return; }
        if (/^Total do centro de custo/i.test(t) && cc) { const n = r.filter((c, i) => i > 0 && txt(c)); mais(val, cc, num(n[n.length - 1])); cc = ''; }
      });
    } else if (/Custo por Nível/i.test(titulo)) {
      a.rel = '642'; let obra = '';
      R.forEach((r) => {
        const o = cod(ao(r, 'Obra')); if (o) obra = o;
        if (txt(r[0]) === 'Código') { col = colunas(r); return; }
        if (/^Total da obra/i.test(txt(r[0])) && col && obra) linhas[obra] = { verba: num(r[col['Verba disponível']]), reprog: num(r[col['Custo reprogramado']]) };
      });
    } else if (/Unidades por Empreendimento/i.test(titulo)) {
      a.rel = '811';
      R.forEach((r) => {
        cabecalho(r); const e = cod(ao(r, 'Empreendimento')); if (e) { cc = e; return; }
        if (txt(r[0]) === 'Unidade') { col = colunas(r); return; }
        if (!col || !cc) return; const s = txt(r[col['Estoque Comercial']]);
        if (!/^(Disponível|Reserva|Reservada|Proposta|Pré)/i.test(s)) return;
        const o = linhas[cc] || (linhas[cc] = { lotes: 0, area: 0 }); o.lotes++; o.area += num(r[col['Área privativa']]);
      });
    } else if (/Vendas por Empreendimento/i.test(titulo)) {
      a.rel = '708';
      R.forEach((r) => {
        cabecalho(r); const e = cod(ao(r, 'Empreendimento')); if (e) { cc = e; return; }
        if (/^N\. do contrato/i.test(txt(r[0]))) { col = colunas(r); return; }
        if (!col || !cc || !isoBr(r[col['Data do contrato']])) return;
        const o = linhas[cc] || (linhas[cc] = { valor: 0, area: 0 }); o.valor += num(r[col.Valor]); o.area += num(r[col['Área (m2)']]);
      });
    } else if (/Contas Pagas/i.test(titulo)) {
      a.rel = '1843';
      R.forEach((r) => {
        cabecalho(r); const c = ao(r, 'Conta'); if (txt(r[0]) === 'Conta' && c) { plano = c.split(' - ')[0]; return; }
        const i = r.findIndex((x) => txt(x) === 'Dt. pagto.'); if (i >= 0) { col = colunas(r); return; }
        if (!col) return; const d = isoBr(r[col['Dt. pagto.']]); if (d) mais(val, `${emp}|${plano}|${d.slice(0, 7)}`, num(r[col['Líquido']]));
      });
    } else erro('não reconheci o relatório');
    a.val = val; a.linhas = linhas;
    if (!Object.keys(val).length && !Object.keys(linhas).length && a.rel !== '1320' && a.rel !== '1575') a.vazio = true;
    return a;
  }

  // relatórios aceitos em cada passo
  const ACEITA = { cart: ['4803', '1575'], atr: ['4803'], pdis: ['1674a', '1674s'], pobr: ['1674s'], pare: ['1674s'], prep: ['1674s'], obras: ['642'], disp: ['1320'], part: ['1843'], dist: ['1843'], est: ['811', '708'] };

  /** O arquivo é do passo e do mês? Devolve o motivo da recusa ou ''. */
  function recusa(k, mes, a) {
    const Q = Calc(), fim = Q.fimMes(mes), seg = Q.deIdx(Q.idx(mes) + 1), [de, ate] = a.periodo;
    if (ACEITA[k].indexOf(a.rel) < 0) return `é o relatório "${a.titulo}", e este passo usa o ${Q.LIN[k].rel}`;
    const doMes = (d) => d > fim && d.slice(0, 7) === seg; // tirado no mês seguinte ao do fechamento
    const p = de ? `o período é ${br(de)} a ${br(ate)}` : 'não achei o período';
    if (a.rel === '4803') {
      if (k === 'atr') return ate === fim ? '' : `${p}; o atrasado de ${Q.rotM(mes)} vai até ${br(fim)}`;
      return de && doMes(de) && ate > fim ? '' : `${p}; a carteira de ${Q.rotM(mes)} começa em ${br(seg + '-01')}`;
    }
    if (a.rel === '1575') return a.data === fim || doMes(a.data) ? '' : `a posição é de ${a.data ? br(a.data) : 'data não encontrada'}`;
    if (a.rel === '1320') return a.data === fim ? '' : `o saldo é de ${a.data ? br(a.data) : 'data não encontrada'} e o fechamento é em ${br(fim)}`;
    if (a.rel === '1674s' || a.rel === '1674a') {
      if (!de || !doMes(de)) return `${p}; o vencimento começa em ${br(seg + '-01')}`;
      if (k === 'prep') return ate === Q.fimMes(seg) ? '' : `${p}; o repasse é só de ${Q.rotM(seg)}`;
      return ate > Q.fimMes(seg) ? '' : `${p}; este passo vai até 31/12/2222`;
    }
    if (a.rel === '708') return de === mes + '-01' && ate === fim ? '' : `${p}; as vendas são de ${Q.rotM(mes)}`;
    if (a.rel === '1843') return de && de <= mes + '-01' && ate >= fim ? (a.emissaoIso && a.emissaoIso < fim ? `foi emitido em ${br(a.emissaoIso)}, antes do fim de ${Q.rotM(mes)}` : k === 'part' && a.empresas.indexOf(Q.EMP_PARTICIPACOES) < 0 ? `é da empresa ${a.empresas.join(', ')}, e as participações usam a empresa ${Q.EMP_PARTICIPACOES}` : '') : `${p}; precisa ter ${Q.rotM(mes)} inteiro`;
    // 642 e 811 não trazem a data do fechamento: vale a emissão; o 811 em Excel sai sem ela (fica o aviso na conferência)
    if (a.rel === '811' && !a.emissaoIso) return '';
    return a.emissaoIso && (a.emissaoIso === fim || doMes(a.emissaoIso)) ? '' : `foi emitido em ${a.emissaoIso ? br(a.emissaoIso) : 'data não encontrada'}`;
  }

  /** O 1320 traz o nome da conta e a leitura do Sienge, o número: casa pelo código, pelos dígitos e, por fim, pelo saldo igual. */
  function casaContas(i, a) {
    const o = {}, dig = (c) => { const [e, x] = c.split('|'), n = x.replace(/\D/g, '').replace(/^0+/, ''); return n.length >= 5 ? `${e}|${n}` : c; };
    // a mesma conta em mais de um cadastro do Sienge (037837670-5 e 37837670-5) soma no maior saldo
    const por = {}; Object.keys(i).sort((x, y) => Math.abs(i[y]) - Math.abs(i[x])).forEach((k) => { const d = dig(k); if (por[d]) { i[por[d]] += i[k]; delete i[k]; } else por[d] = k; });
    const livre = new Set(Object.keys(i)), alvo = (c) => (i[c] != null ? c : por[dig(c)]), emp = (c) => c.split('|')[0];
    const passa = (l, acha) => l.filter((c) => { const k = acha(c); if (!k) return true; mais(o, k, a[c]); livre.delete(k); return false; });
    let l = passa(Object.keys(a), (c) => { const k = alvo(c); return k && Math.abs(a[c] - i[k]) < 1 ? k : ''; });   // mesma conta, mesmo saldo
    l = passa(l, (c) => (Math.abs(a[c]) > 0.004 ? [...livre].find((k) => emp(k) === emp(c) && Math.abs(a[c] - i[k]) < 0.005) : ''));   // aplicação: só o saldo casa
    passa(l, alvo).forEach((c) => mais(o, c, a[c]));
    return o;
  }

  /** Medidas do passo: { nome, i: {chave: v}, a: {chave: v}, fora(chave), tol, info, qtd }. */
  function medidas(k, mes, d, arqs) {
    const Q = Calc(), pre = Q.prefixo, de = (r) => arqs.filter((a) => a.rel === r), bal = new Set(d.bal || []), foraP = (c) => !bal.has(pre(c)), out = [];
    // carteira e atrasados: o Sienge guarda o contrato num centro só e o relatório divide a parceria; compara pelo empreendimento
    const grupo = (o) => { const g = {}; Object.entries(o).forEach(([c, v]) => { if (Number(c) < 70000) mais(g, pre(c), v); }); return g; };
    const bruto = (i, emps) => { const o = {}; Object.entries(d.bruto || {}).forEach(([c, v]) => { if (!emps || emps.indexOf(v[0]) >= 0) o[c] = v[i]; }); return grupo(o); };
    const junta = (l, f) => { const o = {}; l.forEach((a) => Object.entries(f(a)).forEach(([c, v]) => mais(o, c, v))); return o; };
    const campo = (l, f) => junta(l, (a) => { const o = {}; Object.entries(a.linhas).forEach(([c, v]) => { o[c] = v[f]; }); return o; });
    const empresas = (l) => [...new Set(l.reduce((s, a) => s.concat(a.empresas), []))];
    if (k === 'cart') {
      if (de('4803').length) out.push({ nome: 'Valor futuro (4803, saldo atual)', i: bruto(2), a: grupo(campo(de('4803'), 'saldo')), fora: foraP, grupo: 1 });
      if (de('1575').length) out.push({ nome: `Valor presente (1575, a receber · empresas ${empresas(de('1575')).join(', ')})`, i: bruto(1, empresas(de('1575'))), a: grupo(junta(de('1575'), (a) => a.val)), fora: foraP, grupo: 1 });
    } else if (k === 'atr') out.push({ nome: 'Atrasado com multa e juros (4803, total)', i: bruto(1), a: grupo(campo(de('4803'), 'total')), fora: foraP, grupo: 1, tol: 5 });
    else if (Q.PAGAR[k]) out.push({ nome: 'Títulos em aberto (1674, total)', i: d.bruto || {}, a: junta(arqs, (a) => a.val), fora: foraP });
    else if (k === 'disp') {
      const es = empresas(de('1320')), i = {}; (d.contas || []).forEach((c) => { if (es.indexOf(c[0]) >= 0 && !(d.ext || {})[c[0]]) mais(i, `${c[0]}|${c[1]}`, c[2]); });
      out.push({ nome: `Saldo das contas (1320 · empresas ${es.join(', ')})`, i, a: casaContas(i, junta(de('1320'), (a) => a.val)), fora: (c) => /^(1-1$|Mútuo)/i.test(c.split('|')[1]) });
    } else if (k === 'obras') {
      const i = {}; (d.ob || []).forEach((r) => mais(i, r[1], -r[3])); const s = (o) => { const n = {}; Object.keys(o).forEach((c) => { if (i[c] != null) n[c] = o[c]; }); return n; }, temArq = campo(de('642'), 'verba');
      const ii = {}; Object.keys(i).forEach((c) => { if (temArq[c] != null) ii[c] = i[c]; });
      out.push({ nome: 'Verba disponível (642: orçado menos comprometido)', i: ii, a: s(temArq), info: 1 }, { nome: 'Custo reprogramado (642: também conta os títulos já lançados)', i: ii, a: s(campo(de('642'), 'reprog')), info: 1 });
    } else if (k === 'est') {
      const lot = {}, ar = {}, foraE = (c) => !(d.cc || {})[c]; // ex.: 16300, que está em Áreas para lotear
      Object.entries(d.cc || {}).forEach(([c, v]) => { lot[c] = v[3]; ar[c] = v[4]; });
      if (de('811').length) out.push({ nome: 'Lotes em estoque (811)', i: lot, a: campo(de('811'), 'lotes'), fora: foraE, qtd: 1, tol: 0.5 }, { nome: 'Área em estoque, m² (811)', i: ar, a: campo(de('811'), 'area'), fora: foraE, qtd: 1 });
      if (de('708').length) { const v = {}; Object.entries(d.vendas || {}).forEach(([c, x]) => { v[c] = x[0]; }); out.push({ nome: 'Valor vendido no mês (708)', i: v, a: campo(de('708'), 'valor'), fora: () => false }); }
    } else if (k === 'part' || k === 'dist') {
      const a = {}; arqs.forEach((q) => Object.entries(q.val).forEach(([c, v]) => { const [e, p, m] = c.split('|'); if (m === mes && (k === 'part' ? e === Q.EMP_PARTICIPACOES : e === '1')) mais(a, k === 'part' ? 'Pago no mês' : p, v); }));
      const i = {}; if (k === 'part') i['Pago no mês'] = d.pago || 0; else (d.rows || []).forEach((r) => { const p = String(r[2]).split(' - ')[0]; mais(i, /^\d{5}$/.test(p) ? `${p[0]}.${p.slice(1, 3)}.${p.slice(3)}` : p, r[7]); });
      out.push({ nome: 'Pagamentos do mês (1843, líquido)', i, a });
    }
    return out;
  }

  function comparar(k, mes, d, arqs) {
    const meds = medidas(k, mes, d, arqs).map((m) => {
      const tol = m.tol || 1, linhas = [...new Set(Object.keys(m.i).concat(Object.keys(m.a)))].map((c) => { const i = m.i[c] || 0, a = m.a[c] || 0; return { c, i: Math.round(i * 100) / 100, a: Math.round(a * 100) / 100, d: Math.round((i - a) * 100) / 100, fora: !!(m.fora && m.fora(c)) }; })
        .filter((l) => Math.abs(l.i) > 0.004 || Math.abs(l.a) > 0.004);
      const dentro = linhas.filter((l) => !l.fora), s = (f) => dentro.reduce((t, l) => t + f(l), 0);
      return { nome: m.nome, info: !!m.info, qtd: !!m.qtd, grupo: !!m.grupo, tol, linhas, i: s((l) => l.i), a: s((l) => l.a), dif: s((l) => l.d), n: dentro.filter((l) => Math.abs(l.d) > tol).length };
    });
    const conta = meds.filter((m) => !m.info), ruins = conta.filter((m) => m.n);
    return { meds, info: !conta.length, bate: !ruins.length, dif: ruins.reduce((x, m) => { const t = m.linhas.filter((l) => !l.fora).reduce((s, l) => s + Math.abs(l.d), 0); return Math.max(x, t); }, 0) };
  }

  const App = {
    res: {},   // mês -> passo -> conferência
    arqs: {},  // mês -> passo -> arquivos lidos (só totais), para refazer quando recalcular
    erros: {}, // mês|passo -> arquivos recusados
    ler, recusa, comparar,
    de(mes, k) { return (this.res[mes] && this.res[mes][k]) || null; },

    escolher(k) {
      const i = document.createElement('input'); i.type = 'file'; i.multiple = true; i.accept = '.xlsx,.xls';
      i.onchange = () => this.receber(k, [...i.files]); i.click();
    },
    async receber(k, files) {
      const Q = Calc(), mes = Q.mesEscolhido, bons = [], ruins = []; if (!files.length) return;
      Q.aberta = k; Q.msg = '';
      for (const f of files) {
        try {
          const wb = window.XLSX.read(await f.arrayBuffer(), { type: 'array' });
          const a = ler(window.XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: null, blankrows: false }));
          const r = recusa(k, mes, a);
          if (r) ruins.push(`${f.name}: ${r}.`);
          else if (bons.some((b) => b.rel === a.rel && b.emissao === a.emissao && JSON.stringify([b.val, b.linhas]) === JSON.stringify([a.val, a.linhas]))) ruins.push(`${f.name}: é igual a outro arquivo escolhido; contei uma vez só.`);
          else {
            bons.push(a);
            const s = Object.values(a.val).reduce((t, v) => t + v, 0);
            if (a.total != null && Math.abs(a.total - s) > 1) ruins.push(`${f.name}: os centros somam ${s.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} e o total do arquivo é ${a.total.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}. Falta alguma linha no arquivo?`);
            if (a.rel === '811' && !a.emissaoIso) ruins.push(`${f.name}: o 811 não traz a data; confira se é o de ${Q.rotM(mes)}.`);
          }
        } catch (e) { ruins.push(`${f.name}: ${e.message || e}.`); }
      }
      this.erros[mes + '|' + k] = ruins;
      if (bons.length) {
        // escolher só um dos relatórios do passo mantém o outro já lido (4803 e 1575; 811 e 708)
        const antes = ((this.arqs[mes] || {})[k] || []).filter((a) => !bons.some((b) => b.rel === a.rel));
        (this.arqs[mes] || (this.arqs[mes] = {}))[k] = antes.concat(bons); this.refazer(mes, k);
        if (Q.infoMes(mes).linhas[k] && !(Q.previas[mes] && Q.previas[mes][k])) await this.gravarFechado(mes, k);
      } else Q.msg = `Nenhum arquivo serviu para conferir ${Q.LIN[k].nome}.`;
      Q.render();
    },
    refazer(mes, k) {
      const Q = Calc(), a = this.arqs[mes] && this.arqs[mes][k], f = Q.fotoDe(mes, k);
      if (!f) return;
      if (!a) { if (this.res[mes]) delete this.res[mes][k]; return; }
      const em = a.map((x) => x.emissao).filter(Boolean).sort();
      (this.res[mes] || (this.res[mes] = {}))[k] = Object.assign(comparar(k, mes, f.dados, a), { emissao: em[em.length - 1] || '', calculado: f.em, n: a.length });
    },
    /** Guarda a conferência do passo (só totais) e devolve o que vai para o índice do mês. */
    async guardar(mes, k) {
      const B = window.OrionBanco, r = this.de(mes, k), id = `${mes}_${k}_${Date.now()}`, em = new Date().toISOString(), por = window.OrionStore.usuario();
      await B.setDoc(B.doc(B.db, 'bp_meses_conferencias', id), { mes, linha: k, txt: JSON.stringify(r), em, por });
      return { id, em, por, bate: r.bate, dif: Math.round(r.dif * 100) / 100, emissao: r.emissao };
    },
    async gravarFechado(mes, k) {
      const Q = Calc();
      try {
        const g = await this.guardar(mes, k); await Q.lerCfg();
        const cfg = JSON.parse(JSON.stringify(Q.cfg)), info = cfg.meses[mes]; if (!info) return;
        (info.conferencias || (info.conferencias = {}))[k] = g;
        Q.versaoCfg = await window.OrionStore.gravar('bp_meses', cfg, Q.versaoCfg); Q.cfg = cfg;
      } catch (e) { Q.msg = 'A conferência não foi guardada: ' + (e.message || e); }
    },
    async lerGuardadas(mes, info) {
      const B = window.OrionBanco;
      for (const [k, v] of Object.entries((info && info.conferencias) || {})) {
        if (this.de(mes, k) || !info.linhas[k]) continue;
        const s = await B.getDoc(B.doc(B.db, 'bp_meses_conferencias', v.id));
        if (s && s.exists()) (this.res[mes] || (this.res[mes] = {}))[k] = JSON.parse(s.data().txt);
      }
    },

    html(mes, k, D, esc, fmt) {
      const er = this.erros[mes + '|' + k] || [], r = this.de(mes, k);
      const av = er.length ? `<ul class="bp-avisos">${er.map((e) => `<li>${esc(e)}</li>`).join('')}</ul>` : '';
      if (!r) return av;
      const nome = (m, c) => {
        if (c.indexOf('|') > 0) { const [e, x] = c.split('|'), y = D.empresas.find((z) => z[0] === e); return `${e}${y ? ' · ' + y[1] : ''} · ${x}`; }
        if (m.grupo) { const l = Object.keys(D.cad).filter((x) => x.length === 5 && x.startsWith(c)).sort(); const p = l.find((x) => D.cad[x][0]); return `${c}xx${p ? ' · ' + D.cad[p][0] : ''}`; }
        return `${c}${D.cad[c] ? ' · ' + D.cad[c][0] : ''}`;
      };
      const f = (m, v) => (m.qtd ? (Math.round(v * 100) / 100).toLocaleString('pt-BR') : (Math.round(v * 100) / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2 }));
      const linha = (m, l) => `<tr class="${!l.fora && !m.info && Math.abs(l.d) > m.tol ? 'is-alerta' : ''}"><td title="${esc(nome(m, l.c))}">${esc(nome(m, l.c))}</td><td class="is-right">${f(m, l.i)}</td><td class="is-right">${f(m, l.a)}</td><td class="is-right">${Math.abs(l.d) > 0.004 ? f(m, l.d) : '–'}</td></tr>`;
      return `${av}<div class="bp-conf"><h5>Conferência com o arquivo do Sienge</h5>
        <p class="bp-fonte">${r.n || 1} arquivo(s), emitido em ${esc(r.emissao || 'hora não encontrada')}; Integra calculado em ${new Date(r.calculado).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}. Pagamentos, recebimentos e vendas entre as duas horas aparecem como diferença: se for o caso, clique em Recalcular.</p>
        ${r.meds.map((m) => {
          const d = m.linhas.filter((l) => !l.fora).sort((a, b) => Math.abs(b.d) - Math.abs(a.d)), fo = m.linhas.filter((l) => l.fora).sort((a, b) => Math.abs(b.a) - Math.abs(a.a));
          return `<details ${m.n || m.info ? 'open' : ''}><summary><b>${esc(m.nome)}</b> ${m.info ? '<span class="bp-selo bp-s-lendo">só para comparar</span>' : m.n ? `<span class="bp-selo bp-s-falta">${m.n} com diferença</span>` : '<span class="bp-selo bp-s-fech">bate</span>'}</summary>
            <div class="cc-scroll" style="max-height:340px;"><table class="cc-table bp-tab"><colgroup><col><col style="width:150px"><col style="width:150px"><col style="width:140px"></colgroup>
            <thead><tr><th>${m.grupo ? 'Empreendimento (com a parceria)' : k === 'disp' ? 'Conta' : k === 'obras' ? 'Obra' : 'Centro'}</th><th class="is-right">Integra</th><th class="is-right">Arquivo</th><th class="is-right">Diferença</th></tr></thead>
            <tbody><tr class="bp-total"><td>Total no balanço</td><td class="is-right">${f(m, m.i)}</td><td class="is-right">${f(m, m.a)}</td><td class="is-right">${f(m, m.dif)}</td></tr>${d.map((l) => linha(m, l)).join('')}
            ${fo.length ? `<tr class="bp-sub"><td colspan="4">Fora do balanço, como no Power BI (não conta como diferença)</td></tr>${fo.map((l) => linha(m, l)).join('')}` : ''}</tbody></table></div></details>`;
        }).join('')}</div>`;
    }
  };
  window.OrionBPConferir = App;
  if (typeof module !== 'undefined' && module.exports) module.exports = { ler, recusa, comparar };
})();
