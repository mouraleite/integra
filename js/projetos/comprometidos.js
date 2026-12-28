(() => {
  // Comprometidos do orçamento das obras (Projetos › Aprovação e Doação), pedido da Isabella em 18/12/2026.
  //
  // O Sienge não filtra títulos por obra: a leitura traz todos os títulos da empresa, trimestre a trimestre
  // (leva alguns minutos). Por isso a leitura roda uma vez por dia (a primeira pessoa que abre o painel no dia)
  // ou pelo botão "Atualizar agora", e o resultado fica guardado por obra na coleção aprovacao_comprometidos.
  // Só se acrescenta/atualiza documentos dessa coleção; nada mais no banco é tocado.
  //
  // Regras (conferidas com os relatórios "Custo por nível" do Sienge de 7 obras, 18/12/2026):
  // - entram só títulos completos (status de consistência S) apropriados nas unidades 1 (Aprovação) e 10 (Doação);
  // - realizado = títulos que não são previsão, pelo valor sem o imposto retido;
  // - previsão (PPC/PCT, título de pedido ou contrato) conta no comprometido pelo que ainda não foi
  //   substituído pela nota (baixa do tipo "Substituição");
  // - comprometido = realizado + previsões em aberto.
  const COLECAO = 'aprovacao_comprometidos';
  const STATUS = '_status';
  const UNIDADES = ['1', '10'];
  const INICIO = '2021-01-01';
  const AUTO_ESPERA_MS = 30 * 60 * 1000; // outra pessoa atualizando há menos de 30 min: não começa outra leitura

  const guardadas = new Map();
  const ouvintes = new Set();
  let andamento = null;

  const iso = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const hojeIso = () => iso(new Date());
  const esperar = ms => new Promise(resolve => setTimeout(resolve, ms));
  const centavos = v => Math.round((Number(v) || 0) * 100) / 100;

  function avisar(estado) {
    for (const fn of ouvintes) { try { fn(estado); } catch (e) { console.error(e); } }
  }

  async function lerDoc(id) {
    const doc = await window.DadosNucleo.lerConfig(String(id), COLECAO);
    return doc.exists() ? doc.data() : null;
  }

  function ler(obra) {
    const chave = String(obra);
    if (!guardadas.has(chave)) {
      const p = lerDoc(chave);
      guardadas.set(chave, p);
      p.catch(() => guardadas.delete(chave));
    }
    return guardadas.get(chave);
  }

  const status = () => lerDoc(STATUS);

  // Faixas de um trimestre; se o Sienge recusar (resposta pesada), tenta mês a mês.
  function faixas(inicio, fim) {
    const out = [];
    let d = new Date(inicio + 'T12:00:00');
    const f = new Date(fim + 'T12:00:00');
    while (d <= f) {
      const a = new Date(d);
      const b = new Date(d.getFullYear(), d.getMonth() + 3, 0, 12);
      out.push([iso(a), iso(b > f ? f : b)]);
      d = new Date(d.getFullYear(), d.getMonth() + 3, 1, 12);
    }
    return out;
  }

  async function lerFaixa(a, b) {
    const url = '/bulk-data/v1/outcome?startDate=' + a + '&endDate=' + b
      + '&selectionType=I&correctionIndexerId=0&correctionDate=2023-01-01&withAuthorizations=false';
    for (let tentativa = 0; tentativa < 3; tentativa++) {
      try {
        const p = await window.siengeFetchWithRetry(url, 1);
        const lista = p?.data ?? p;
        if (Array.isArray(lista)) return lista;
        throw new Error('Resposta inválida da API Sienge.');
      } catch (erro) {
        if (tentativa === 2) {
          // Último recurso: mês a mês dentro da faixa.
          const ini = new Date(a + 'T12:00:00');
          const fim = new Date(b + 'T12:00:00');
          if (ini.getMonth() === fim.getMonth() && ini.getFullYear() === fim.getFullYear()) throw erro;
          const out = [];
          for (let d = ini; d <= fim; d = new Date(d.getFullYear(), d.getMonth() + 1, 1, 12)) {
            const fm = new Date(d.getFullYear(), d.getMonth() + 1, 0, 12);
            out.push(...await lerFaixa(iso(d), iso(fm > fim ? fim : fm)));
          }
          return out;
        }
        await esperar(5000 * (tentativa + 1));
      }
    }
    return [];
  }

  function lancamentosDoTitulo(bill) {
    if (String(bill.consistencyStatus ?? 'S').trim().toUpperCase() !== 'S') return [];
    const previsao = String(bill.forecastDocument ?? '').trim().toUpperCase() === 'S';
    const valor = Number(bill.originalAmount) || 0;
    const imposto = Number(bill.taxAmount) || 0;
    const substituido = (bill.payments || [])
      .filter(p => /SUBSTITU/i.test(String(p.operationTypeName || '')))
      .reduce((s, p) => s + (Number(p.grossAmount) || 0), 0);
    // Pago: baixas que não são substituição (valor líquido, sem o imposto retido).
    const pago = (bill.payments || [])
      .filter(p => !/SUBSTITU|ESTORNO|CANCEL/i.test(String(p.operationTypeName || '')))
      .reduce((s, p) => s + (Number(p.netAmount) || 0), 0);
    const categoria = [...new Set((bill.paymentsCategories || []).map(c => String(c.financialCategoryName || '').trim()).filter(Boolean))].join(' / ');
    const out = [];
    for (const bc of bill.buildingsCosts || []) {
      const u = String(bc.buildingUnitId);
      if (!UNIDADES.includes(u)) continue;
      const f = (Number(bc.rate) || 0) / 100;
      const comprometido = centavos((previsao ? valor - substituido : valor - imposto) * f);
      if (previsao && comprometido <= 0.005) continue;
      const pagoItem = previsao ? 0 : Math.min(comprometido, centavos(pago * f));
      // Situação, como no Power BI: PREVISÃO (PPC/PCT em aberto), REALIZADO (pago) ou A REALIZAR (lançado, sem pagamento).
      const situacao = previsao ? 'PREVISÃO' : pagoItem >= comprometido - 0.01 ? 'REALIZADO' : 'A REALIZAR';
      out.push({
        obra: String(bc.buildingId),
        u,
        it: String(bc.costEstimationSheetId || '').trim(),
        dt: String(bill.issueDate || '').slice(0, 10),
        vc: String(bill.dueDate || '').slice(0, 10),
        or: String(bill.originId || '').trim(),
        tit: bill.billId,
        par: bill.installmentId,
        doc: String(bill.documentIdentificationId || '').trim(),
        num: String(bill.documentNumber || '').trim(),
        forn: String(bill.creditorName || '').trim(),
        cat: categoria,
        p: previsao ? 1 : 0,
        s: situacao,
        c: comprometido,
        r: pagoItem, // realizado = pago
        l: previsao ? 0 : comprometido // lançado (nota/guia, pago ou não): base da tendência, como o Custo por nível
      });
    }
    return out;
  }

  async function atualizar(opcoes = {}) {
    if (andamento) return andamento;
    andamento = (async () => {
      const por = String(window.currentUser
        || (typeof AppState !== 'undefined' && AppState.currentUser ? AppState.currentUser.name : '') || '');
      try {
        const atual = await status().catch(() => null);
        if (!opcoes.forcar && atual?.desde && Date.now() - Date.parse(atual.desde) < AUTO_ESPERA_MS && !atual.atualizadoEm?.startsWith(hojeIso())) {
          return { pulado: true };
        }
        await window.DadosNucleo.gravarConfig(STATUS, { ...(atual || {}), desde: new Date().toISOString(), desdePor: por }, {}, COLECAO);
        const lista = faixas(INICIO, hojeIso());
        const porObra = new Map();
        const vistos = new Set();
        for (let i = 0; i < lista.length; i++) {
          avisar({ etapa: 'lendo', feito: i, total: lista.length });
          for (const bill of await lerFaixa(...lista[i])) {
            const chave = bill.billId + '|' + bill.installmentId;
            if (vistos.has(chave)) continue;
            vistos.add(chave);
            for (const l of lancamentosDoTitulo(bill)) {
              if (!porObra.has(l.obra)) porObra.set(l.obra, []);
              const { obra, ...resto } = l;
              porObra.get(l.obra).push(resto);
            }
          }
        }
        avisar({ etapa: 'gravando', feito: lista.length, total: lista.length });
        const agora = new Date().toISOString();
        const obras = [...porObra.keys()].sort();
        for (const obra of obras) {
          const lanc = porObra.get(obra).sort((a, b) => a.it.localeCompare(b.it) || a.dt.localeCompare(b.dt));
          await window.DadosNucleo.gravarConfig(obra, { obra, atualizadoEm: agora, atualizadoPor: por, desde: INICIO, lancamentos: lanc }, {}, COLECAO);
          guardadas.delete(obra);
        }
        await window.DadosNucleo.gravarConfig(STATUS, { atualizadoEm: agora, atualizadoPor: por, obras, desde: null, desdePor: null }, {}, COLECAO);
        avisar({ etapa: 'pronto', atualizadoEm: agora });
        return { atualizadoEm: agora, obras };
      } catch (erro) {
        console.error('Falha ao atualizar os comprometidos', erro);
        try {
          const atual = await status();
          await window.DadosNucleo.gravarConfig(STATUS, { ...(atual || {}), desde: null, desdePor: null }, {}, COLECAO);
        } catch (e) { /* segue */ }
        avisar({ etapa: 'erro', erro });
        throw erro;
      } finally {
        andamento = null;
      }
    })();
    return andamento;
  }

  // Primeira abertura do dia: atualiza em segundo plano.
  async function autoAtualizar() {
    try {
      const s = await status();
      if (s?.atualizadoEm && iso(new Date(s.atualizadoEm)) === hojeIso()) return;
      atualizar().catch(() => {});
    } catch (e) { console.error(e); }
  }

  // Totais por item do orçamento (código WBS) de uma unidade: { item: { c, r } }.
  function totaisPorItem(dados, unidade) {
    const u = String(Number(unidade));
    const out = {};
    for (const l of dados?.lancamentos || []) {
      if (l.u !== u) continue;
      const t = out[l.it] || (out[l.it] = { c: 0, r: 0, pp: 0, l: 0 });
      t.c += l.c;
      t.r += l.r;
      t.l += l.l ?? l.r;
      // Previsão: só as previsões em aberto de pedido (PPC) e contrato (PCT).
      if (l.p && ['PPC', 'PCT'].includes(l.doc)) t.pp += l.c;
    }
    return out;
  }

  // Tendência do item, como o relatório "Custo por nível" do Sienge (fórmula 3): o maior entre o
  // comprometido e realizado + reprogramado; o reprogramado segue o % medido do item.
  function tendencia(orcado, medidoPct, realizado, comprometido) {
    const I = Number(orcado) || 0, G = Number(medidoPct) || 0, N = Number(realizado) || 0, T = Number(comprometido) || 0;
    let x;
    if (G < 20) x = Math.max(I - N, 0);
    else if (G <= 50) x = I - I * G / 100;
    else x = N * (100 - G) / G;
    return Math.max(N + x, T);
  }

  // % medido de cada item do orçamento: vínculo planejamento × orçamento do Sienge (costItems das tarefas)
  // × % medido de cada tarefa. idPorItem: { sheetItemId: wbs }.
  function medidoPorItem(tarefas, medidas, wbsPorId) {
    const out = {};
    for (const t of tarefas || []) {
      const p = Number(medidas?.get?.(String(t.id))) || 0;
      for (const c of t.costItems || []) {
        const w = wbsPorId[String(c.sheetItemId)];
        if (!w) continue;
        out[w] = (out[w] || 0) + (Number(c.costRatio) || 0) * p / 100;
      }
    }
    return out;
  }

  // Orçado, % medido, realizado, comprometido, previsão em aberto e tendência de cada item folha do orçamento
  // e o total da planilha. D = AprovacaoDados ou DoacaoDados (a planilha é a unidade do painel: 1 ou 10).
  // Devolve null quando os comprometidos da obra ainda não foram lidos.
  // opcoes.ate (AAAA-MM-DD): só lançamentos emitidos até a data (relatório do mês de referência);
  // opcoes.medidas (Map id da tarefa → % acumulado): medição do mês de referência no lugar da atual.
  async function resumoObra(obra, D, planilha, itensProntos, opcoes = {}) {
    const dados = await ler(obra);
    if (!dados) return null;
    const unidade = String(Number(planilha ?? D.unidade));
    const itens = itensProntos || await D.itensOrcamento(obra, unidade);
    // Medição incompleta (ex.: limite de consultas do Sienge) zera o % medido e infla a tendência: não calcula.
    const tarefas = await D.tarefas(obra);
    const medidas = opcoes.medidas ? { measured: opcoes.medidas }
      : tarefas.length ? await D.medicoes(obra, tarefas.map(t => t.id)) : null;
    if (medidas?.itemError) throw new Error('Medições incompletas no Sienge (limite de consultas). Tente de novo em instantes.');
    const wbsPorId = {};
    for (const i of itens) wbsPorId[String(i.id)] = String(i.wbsCode || '').trim();
    const medido = medidoPorItem(tarefas, medidas?.measured, wbsPorId);
    const dadosAte = opcoes.ate ? { ...dados, lancamentos: (dados.lancamentos || []).filter(l => !l.dt || l.dt <= opcoes.ate) } : dados;
    const totais = totaisPorItem(dadosAte, unidade);
    const codigos = itens.map(i => String(i.wbsCode || '').trim()).filter(Boolean);
    const porItem = {};
    const total = { I: 0, N: 0, T: 0, Y: 0, P: 0, L: 0 };
    for (const item of itens) {
      const w = String(item.wbsCode || '').trim();
      if (!w || codigos.some(c => c.startsWith(w + '.'))) continue; // só folhas
      const I = Number(item.totalPrice) || 0;
      const t = totais[w] || { c: 0, r: 0, pp: 0, l: 0 };
      const G = Math.min(100, medido[w] || 0);
      const Y = tendencia(I, G, t.l, t.c);
      porItem[w] = { I, G, L: I * G / 100, N: t.r, T: t.c, P: t.pp, Y };
      total.I += I; total.L += I * G / 100; total.N += t.r; total.T += t.c; total.P += t.pp; total.Y += Y;
    }
    return {
      atualizadoEm: dados.atualizadoEm, unidade, porItem, total,
      idt: total.I > 0 ? total.Y / total.I : null,
      lancamentos: (dadosAte.lancamentos || []).filter(l => l.u === unidade)
    };
  }

  window.ProjetosComprometidos = {
    COLECAO, ler, status, atualizar, autoAtualizar, totaisPorItem, tendencia, medidoPorItem, resumoObra,
    get atualizando() { return Boolean(andamento); },
    ouvir(fn) { ouvintes.add(fn); return () => ouvintes.delete(fn); }
  };
})();
