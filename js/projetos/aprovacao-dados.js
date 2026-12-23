(() => {
  // Consultas ao Sienge do painel Gerenciamento de Projetos (Projetos > Aprovação), guardadas por alguns
  // minutos para o Planejamento, o Resumo e o Orçamento não repetirem a mesma consulta (o Sienge limita
  // as consultas por minuto e responde 429). Só leitura: nada é gravado.
  const VALIDADE_MS = 5 * 60 * 1000;
  const guardadas = new Map();

  const esperar = ms => new Promise(resolve => setTimeout(resolve, ms));
  const limiteSienge = erro => Number(erro?.status) === 429 || /\b429\b/.test(String(erro?.message || ''));

  async function comNovaTentativa(consulta) {
    for (let tentativa = 0; ; tentativa++) {
      try {
        return await consulta();
      } catch (erro) {
        if (!limiteSienge(erro) || tentativa >= 2) throw erro;
        await esperar(15000 * (tentativa + 1));
      }
    }
  }

  function guardar(chave, consulta) {
    const atual = guardadas.get(chave);
    if (atual && Date.now() - atual.em < VALIDADE_MS) return atual.promessa;
    const promessa = comNovaTentativa(consulta);
    guardadas.set(chave, { em: Date.now(), promessa });
    promessa.catch(() => { if (guardadas.get(chave)?.promessa === promessa) guardadas.delete(chave); });
    return promessa;
  }

  async function paginas(caminho) {
    const resultados = [];
    const separador = caminho.includes('?') ? '&' : '?';
    for (let offset = 0; ; ) {
      const pagina = await window.siengeFetchWithRetry(caminho + separador + 'offset=' + offset + '&limit=200');
      if (!Array.isArray(pagina?.results)) throw new Error('Resposta inválida do Sienge.');
      resultados.push(...pagina.results);
      offset += pagina.results.length;
      if (!pagina.results.length || offset >= Number(pagina.resultSetMetadata?.count ?? 0)) return resultados;
    }
  }


  const pct = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  const indice = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const textoPct = valor => valor === null || valor === undefined || !Number.isFinite(valor) ? '—' : pct.format(valor) + '%';

  // Velocímetro de 0% a 120%, como no Power BI.
  function velocimetro(titulo, valor, idx, marcador, cor, aviso, opcoes = {}) {
    const max = opcoes.max ?? 120;
    const formato = opcoes.formato ?? textoPct;
    const card = document.createElement('section');
    card.className = 'resumo-card resumo-velocimetro';
    const h = document.createElement('h3');
    h.textContent = titulo;
    card.append(h);
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '-34 -14 288 148'); // folga em cima e dos lados: o rótulo do marcador não corta no PDF
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', titulo + ': ' + (Number.isFinite(valor) ? formato(valor) : 'sem dado'));
    const ponto = fracao => {
      const ang = Math.PI * (1 - Math.max(0, Math.min(1, fracao)));
      return [110 + 80 * Math.cos(ang), 110 - 80 * Math.sin(ang)];
    };
    const arco = (de, ate, corArco) => {
      const [x1, y1] = ponto(de);
      const [x2, y2] = ponto(ate);
      const path = document.createElementNS(ns, 'path');
      path.setAttribute('d', `M ${x1} ${y1} A 80 80 0 0 1 ${x2} ${y2}`);
      path.setAttribute('fill', 'none');
      path.setAttribute('stroke', corArco);
      path.setAttribute('stroke-width', '26');
      svg.append(path);
    };
    arco(0, 1, '#e5e7eb');
    if (Number.isFinite(valor) && valor > 0) arco(0, valor / max, cor);
    if (Number.isFinite(marcador)) {
      const ang = Math.PI * (1 - Math.max(0, Math.min(1, marcador / max)));
      const linha = document.createElementNS(ns, 'line');
      linha.setAttribute('x1', 110 + 64 * Math.cos(ang));
      linha.setAttribute('y1', 110 - 64 * Math.sin(ang));
      linha.setAttribute('x2', 110 + 98 * Math.cos(ang));
      linha.setAttribute('y2', 110 - 98 * Math.sin(ang));
      linha.setAttribute('stroke', '#111');
      linha.setAttribute('stroke-width', '2');
      svg.append(linha);
      const t = document.createElementNS(ns, 'text');
      t.setAttribute('x', 110 + 104 * Math.cos(ang));
      t.setAttribute('y', 110 - 104 * Math.sin(ang));
      t.setAttribute('font-size', '10');
      t.setAttribute('text-anchor', Math.cos(ang) >= 0 ? 'start' : 'end');
      t.textContent = formato(marcador);
      svg.append(t);
    }
    const textos = [[opcoes.rotuloMin ?? '0%', 22, 126, 'middle'], [opcoes.rotuloMax ?? '120%', 198, 126, 'middle']];
    for (const [txt, x, y, ancora] of textos) {
      const t = document.createElementNS(ns, 'text');
      t.setAttribute('x', x);
      t.setAttribute('y', y);
      t.setAttribute('font-size', '9');
      t.setAttribute('fill', '#52655a');
      t.setAttribute('text-anchor', ancora);
      t.textContent = txt;
      svg.append(t);
    }
    const central = document.createElementNS(ns, 'text');
    central.setAttribute('x', '110');
    central.setAttribute('y', '104');
    central.setAttribute('text-anchor', 'middle');
    central.setAttribute('font-size', '17');
    central.setAttribute('font-weight', '700');
    central.setAttribute('fill', Number.isFinite(valor) ? cor : '#94a3b8');
    central.textContent = Number.isFinite(valor)
      ? formato(valor) + (Number.isFinite(idx) ? ' (' + indice.format(idx) + ')' : '')
      : '—';
    svg.append(central);
    card.append(svg);
    if (aviso) {
      const p = document.createElement('p');
      p.className = 'resumo-aviso';
      p.textContent = aviso;
      card.append(p);
    }
    return card;
  }

  // Pesos das atividades (planilhas PESO_ATIVIDADES_APROVACAO e PESO_ATIVIDADES_DOACAO do Time Projetos),
  // guardados no Integra como documento genérico: configuracoes "aprovacao_pesos/<obra>" (unidade 1) e
  // "doacao_pesos/<obra>" (unidade 10, pedido da Isabella em 21/12/2026: mesmas regras da Aprovação).
  const COLECAO_PESOS = { '1': 'aprovacao_pesos', '10': 'doacao_pesos' };

  // Lê a planilha de pesos (Excel): cabeçalho com "ID" e "PESO"; cada linha com ID numérico e peso maior
  // que zero vira { "<ID da tarefa no Sienge>": peso } (fração do projeto; a soma esperada é 100%).
  function lerPlanilhaPesos(conteudo) {
    if (!window.XLSX) throw new Error('Leitor de Excel indisponível.');
    const livro = window.XLSX.read(conteudo, { type: 'array' });
    const folha = livro.Sheets[livro.SheetNames[0]];
    const linhas = window.XLSX.utils.sheet_to_json(folha, { header: 1, raw: true, defval: null });
    const normal = t => String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().trim();
    const iCab = linhas.findIndex(l => l.some(c => normal(c) === 'ID') && l.some(c => normal(c) === 'PESO'));
    if (iCab < 0) throw new Error('A planilha não tem as colunas "ID" e "PESO".');
    const cab = linhas[iCab].map(normal);
    const cId = cab.indexOf('ID');
    const cPeso = cab.lastIndexOf('PESO');
    const pesos = {};
    let soma = 0;
    for (const linha of linhas.slice(iCab + 1)) {
      const id = Number(linha[cId]);
      let peso = linha[cPeso];
      if (typeof peso === 'string') peso = Number(peso.replace('%', '').replace(/\./g, '').replace(',', '.')) / 100;
      if (!Number.isSafeInteger(id) || id <= 0 || !Number.isFinite(peso) || peso <= 0) continue;
      pesos[String(id)] = peso;
      soma += peso;
    }
    if (!Object.keys(pesos).length) throw new Error('Nenhuma tarefa com peso encontrada na planilha.');
    return { pesos, tarefas: Object.keys(pesos).length, soma };
  }

  // Pesos padrão da Doação (pedido da Isabella, 22/12/2026): loteamento aberto segue a planilha
  // 13900_10_PESO_ATIVIDADES_LB0.xlsx e fechado a 14000_10_PESO_ATIVIDADES_LB0.xlsx (PESO_ATIVIDADES_DOACAO do
  // Time Projetos), tarefa a tarefa pela descrição. Vale para a obra que não tem planilha própria carregada.
  const MODELOS_PESOS_DOACAO = {
    aberto: [
      ["Contratar o as built da energia", 0.0102],
      ["Receber o as built da energia", 0.0102],
      ["Conferir o as built da energia", 0.0102],
      ["Alterar o as built da energia", 0.0102],
      ["Validar o as built da energia", 0.0102],
      ["Contratar o processo de doação da energia", 0.0099],
      ["Receber o processo de doação da energia", 0.0099],
      ["Conferir o processo de doação da energia", 0.0099],
      ["Alterar o processo de doação da energia", 0.0099],
      ["Validar o processo de doação da energia", 0.0099],
      ["*Protocolar a doação da energia", 0.0099],
      ["Receber o aceite da doação da energia, com pendências", 0.0099],
      ["Atender as demandas das pendências da energia", 0.0099],
      ["Protocolar as pendências da doação da energia", 0.0099],
      ["**Receber o aceite da doação da energia", 0.0099],
      ["Contratar o as built de projetos para o TVO", 0.025],
      ["Receber o as built de projetos para o TVO", 0.025],
      ["Conferir o as built de projetos para o TVO", 0.025],
      ["Alterar o as built de projetos para o TVO", 0.025],
      ["Validar o as built de projetos para o TVO", 0.025],
      ["*Protocolar o TVO", 0.025],
      ["Receber o TVO, com pendências", 0.025],
      ["Atender as demandas do TVO", 0.025],
      ["Protocolar as pendências do TVO", 0.025],
      ["**Receber o TVO", 0.025],
      ["Contratar o processo de LO", 0.025],
      ["Receber o processo de LO", 0.025],
      ["Conferir o processo de LO", 0.025],
      ["Alterar o processo de LO", 0.025],
      ["Validar o processo de LO", 0.025],
      ["*Protocolar o LO", 0.025],
      ["Receber o LO, com pendências", 0.025],
      ["Atender as demandas do LO", 0.025],
      ["Protocolar as pendências do LO", 0.025],
      ["**Receber o LO", 0.025],
      ["*Protocolar a carta de aceite de operação", 0.03125],
      ["Receber a carta de aceite de operação", 0.03125],
      ["Contratar o as built da água e esgoto", 0.0125],
      ["Receber o as built da água e esgoto", 0.0125],
      ["Conferir o as built da água e esgoto", 0.0125],
      ["Alterar o as built da água e esgoto", 0.0125],
      ["Validar o as built da água e esgoto", 0.0125],
      ["Contratar o processo de doação da água e esgoto", 0.0125],
      ["Receber o processo de doação da água e esgoto", 0.0125],
      ["Conferir o processo de doação da água e esgoto", 0.0125],
      ["Alterar o processo de doação da água e esgoto", 0.0125],
      ["Validar o processo de doação da água e esgoto", 0.0125],
      ["*Protocolar a doação de água e esgoto", 0.0125],
      ["Receber o aceite da doação de água e esgoto, com pendências", 0.0125],
      ["Atender as demandas das pendências da doação de água e esgoto", 0.0125],
      ["Protocolar as pendências da doação de água e esgoto", 0.0125],
      ["**Receber o aceite da doação de água e esgoto", 0.0125],
      ["Solicitar a baixa da hipoteca na prefeitura", 0.017],
      ["Receber a baixa da hipoteca da prefeitura", 0.017],
      ["*Protocolar a baixa da hipoteca no cartório", 0.017],
      ["Receber a baixa da hipoteca do cartório", 0.017],
      ["Averbar o descaucionamento", 0.016],
      ["**Receber as matrículas sem hipoteca", 0.016]
    ],
    fechado: [
      ["Contratar o as built da energia", 0.0102],
      ["Receber o as built da energia", 0.0102],
      ["Conferir o as built da energia", 0.0102],
      ["Alterar o as built da energia", 0.0102],
      ["Validar o as built da energia", 0.0102],
      ["Contratar o processo de doação da energia", 0.0099],
      ["Receber o processo de doação da energia", 0.0099],
      ["Conferir o processo de doação da energia", 0.0099],
      ["Alterar o processo de doação da energia", 0.0099],
      ["Validar o processo de doação da energia", 0.0099],
      ["**Protocolar a doação da energia", 0.0099],
      ["Receber o aceite da doação da energia, com pendências", 0.0099],
      ["Atender as demandas das pendências da energia", 0.0099],
      ["Protocolar as pendências da doação da energia", 0.0099],
      ["**Receber o aceite da doação da energia", 0.0099],
      ["Contratar o as built de projetos para o TVO", 0.025],
      ["Receber o as built de projetos para o TVO", 0.025],
      ["Conferir o as built de projetos para o TVO", 0.025],
      ["Alterar o as built de projetos para o TVO", 0.025],
      ["Validar o as built de projetos para o TVO", 0.025],
      ["*Protocolar o TVO", 0.025],
      ["Receber o TVO, com pendências", 0.025],
      ["Atender as demandas do TVO", 0.025],
      ["Protocolar as pendências do TVO", 0.025],
      ["**Receber o TVO", 0.025],
      ["Contratar o processo de LO", 0.02],
      ["Receber o processo de LO", 0.02],
      ["Conferir o processo de LO", 0.02],
      ["Alterar o processo de LO", 0.02],
      ["Validar o processo de LO", 0.02],
      ["*Protocolar o LO", 0.02],
      ["Receber o LO, com pendências", 0.02],
      ["Atender as demandas do LO", 0.02],
      ["Protocolar as pendências do LO", 0.02],
      ["**Receber o LO", 0.02],
      ["*Protocolar a carta de aceite de operação", 0.025],
      ["Receber a carta de aceite de operação", 0.025],
      ["Contratar o as built da água e esgoto", 0.01],
      ["Receber o as built da água e esgoto", 0.01],
      ["Conferir o as built da água e esgoto", 0.01],
      ["Alterar o as built da água e esgoto", 0.01],
      ["Validar o as built da água e esgoto", 0.01],
      ["Contratar o processo de doação da água e esgoto", 0.01],
      ["Receber o processo de doação da água e esgoto", 0.01],
      ["Conferir o processo de doação da água e esgoto", 0.01],
      ["Alterar o processo de doação da água e esgoto", 0.01],
      ["Validar o processo de doação da água e esgoto", 0.01],
      ["*Protocolar a doação de água e esgoto", 0.01],
      ["Receber o aceite da doação de água e esgoto, com pendências", 0.01],
      ["Atender as demandas das pendências da doação de água e esgoto", 0.01],
      ["Protocolar as pendências da doação de água e esgoto", 0.01],
      ["**Receber o aceite da doação de água e esgoto", 0.01],
      ["Contratar o as built condominial", 0.0066],
      ["Receber o as built condominial", 0.0066],
      ["Conferir o as built condominial", 0.0066],
      ["Alterar o as built condominial", 0.0066],
      ["Validar o as built condominial", 0.0066],
      ["Contratar o processo de doação condominial", 0.0066],
      ["Receber o processo de doação condominial", 0.0066],
      ["Conferir o processo de doação condominial", 0.0066],
      ["Alterar o processo de doação condominial", 0.0066],
      ["Validar o processo de doação condominial", 0.0066],
      ["*Protocolar a doação condominial", 0.0068],
      ["Receber o aceite da doação condominial, com pendências", 0.0068],
      ["Atender as demandas das pendências condominial", 0.0068],
      ["Protocolar as pendências da doação condominial", 0.0068],
      ["**Receber o aceite da doação condominial", 0.0068],
      ["Solicitar a baixa da hipoteca na prefeitura", 0.017],
      ["Receber a baixa da hipoteca da prefeitura", 0.017],
      ["*Protocolar a baixa da hipoteca no cartório", 0.017],
      ["Receber a baixa da hipoteca do cartório", 0.017],
      ["Averbar o descaucionamento", 0.016],
      ["**Receber as matrículas sem hipoteca", 0.016]
    ]
  };
  const chaveTarefa = t => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[*.,;:()]/g, ' ').split(/\s+/)
    .filter(w => w && !['o', 'a', 'os', 'as', 'de', 'da', 'do', 'das', 'dos', 'e', 'para', 'na', 'no', 'com'].includes(w)).join(' ');
  const MAPAS_DOACAO = Object.fromEntries(Object.entries(MODELOS_PESOS_DOACAO)
    .map(([tipo, lista]) => [tipo, new Map(lista.map(([d, p]) => [chaveTarefa(d), p]))]));

  // Pesos padrão da Doação para a obra: { presentationId: peso } pelo modelo da tipologia (Landbank).
  // null quando a tipologia não é aberta/fechada ou alguma tarefa folha não está no modelo (outro formato de
  // planejamento, ex.: 15300): aí continua a regra das etapas.
  async function pesosPadraoDoacao(obra, tarefas) {
    const lb = await window.ProjetosBase.tabela().catch(() => null);
    const doc = lb?.docs?.map(d => d.data()).find(d => String(d.idSienge) === String(obra));
    const tipo = /fechad/i.test(doc?.tipologia || '') ? 'fechado' : /abert/i.test(doc?.tipologia || '') ? 'aberto' : null;
    if (!tipo) return null;
    const mapa = MAPAS_DOACAO[tipo];
    const folhas = (tarefas || []).filter(t => !t.summary);
    if (!folhas.length) return null;
    const pesos = {};
    for (const t of folhas) {
      const peso = mapa.get(chaveTarefa(t.description));
      if (!(peso > 0)) return null;
      pesos[String(t.presentationId)] = peso;
    }
    const soma = Object.values(pesos).reduce((a, b) => a + b, 0);
    return {
      obra: String(obra), unidade: 10, modelo: tipo, tarefas: folhas.length, soma, pesos,
      arquivo: (tipo === 'fechado' ? '14000' : '13900') + '_10_PESO_ATIVIDADES_LB0.xlsx (padrão de loteamento ' + tipo + ')'
    };
  }

  // Um conjunto de consultas por unidade construtiva do Sienge: Aprovação usa a 1 e Doação a 10
  // (pedido da Isabella, 18/12/2026). As consultas guardadas levam a unidade na chave.
  function criar(unidade) {
    const u = String(Number(unidade));
    return {
    unidade: u,
    velocimetro,
    tarefas(obra) {
      return guardar('tarefas|' + u + '|' + obra, () => window.SiengeApiService.getBuildingPlanningTasks(obra, u.padStart(2, '0')));
    },
    medicoes(obra, idsTarefas) {
      const chave = 'medicoes|' + u + '|' + obra;
      // Medições guardadas no banco do Integra (atualização diária); sem elas, consulta o Sienge.
      const promessa = guardar(chave, async () => {
        const doBanco = await window.ProjetosAtualizacao?.medidoPorTarefa(u, obra).catch(() => undefined);
        if (doBanco !== undefined) return doBanco;
        return window.SiengeApiService.getBuildingPlanningMeasurements(obra, u.padStart(2, '0'), idsTarefas);
      });
      // Leitura incompleta dos itens (ex.: limite do Sienge) não fica guardada.
      promessa.then(r => { if (r?.itemError && guardadas.get(chave)?.promessa === promessa) guardadas.delete(chave); }, () => {});
      return promessa;
    },
    // Última medição aprovada (ou sem situação) com os itens: quantidade medida no mês e acumulada.
    // Com "ate" (AAAA-MM-DD), a última medição até essa data: o Resumo usa a do mês de referência.
    ultimaMedicao(obra, ate) {
      return guardar('ultima|' + u + '|' + obra + '|' + (ate || ''), async () => {
        // Medições guardadas no banco do Integra (atualização diária); sem elas, consulta o Sienge.
        const doBanco = await window.ProjetosAtualizacao?.ultimaMedicao(u, obra, ate).catch(() => undefined);
        if (doBanco !== undefined) return doBanco;
        const filtros = new URLSearchParams({
          buildingId: obra, buildingUnitId: u, measurementStartDate: '2000-01-01', measurementEndDate: '2200-01-01'
        });
        const medicoes = (await paginas('/building-projects/progress-logs?' + filtros))
          .filter(m => m.statusApproval !== 'REPROVADA' && /^\d+$/.test(String(m.measurementNumber)))
          .filter(m => !ate || String(m.date ?? '').slice(0, 10) <= ate)
          .sort((a, b) => String(b.date ?? '').localeCompare(String(a.date ?? ''))
            || Number(b.measurementNumber) - Number(a.measurementNumber));
        if (!medicoes.length) return null;
        const ultima = medicoes[0];
        const itens = await paginas('/building-projects/' + obra + '/progress-logs/' + ultima.measurementNumber + '/items/' + u);
        return { numero: ultima.measurementNumber, data: ultima.date, itens };
      });
    },
    // Pesos da planilha da obra (unidade 1 ou 10); null quando a obra não tem planilha carregada.
    pesos(obra) {
      if (!COLECAO_PESOS[u]) return Promise.resolve(null);
      return guardar('pesos|' + u + '|' + obra, async () => {
        const doc = await window.DadosNucleo.lerConfig(String(obra), COLECAO_PESOS[u]);
        if (doc.exists()) return doc.data();
        // Doação sem planilha própria: padrão do loteamento aberto (13900) ou fechado (14000).
        return u === '10' ? pesosPadraoDoacao(obra, await this.tarefas(obra)) : null;
      });
    },
    async gravarPesos(obra, dados) {
      if (!COLECAO_PESOS[u]) throw new Error('Unidade construtiva sem planilha de pesos.');
      await window.DadosNucleo.gravarConfig(String(obra), dados, {}, COLECAO_PESOS[u]);
      guardadas.delete('pesos|' + u + '|' + obra);
    },
    lerPlanilhaPesos,
    // Esquece as consultas guardadas de uma obra (depois do botão Atualizar).
    esquecer(obra) {
      for (const k of [...guardadas.keys()]) if (k.includes('|' + u + '|' + obra)) guardadas.delete(k);
    },
    planilhasOrcamento(obra) {
      return guardar('planilhas|' + obra, () => window.SiengeApiService.getBuildingBudgetSheets(obra));
    },
    itensOrcamento(obra, planilha) {
      return guardar('itens|' + obra + '|' + planilha, () => window.SiengeApiService.getBuildingBudgetItems(obra, planilha));
    }
    };
  }

  window.AprovacaoDados = criar('1');
  window.DoacaoDados = criar('10');
})();
