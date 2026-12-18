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
    svg.setAttribute('viewBox', '-40 0 300 132');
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
      const promessa = guardar(chave, () => window.SiengeApiService.getBuildingPlanningMeasurements(obra, u.padStart(2, '0'), idsTarefas));
      // Leitura incompleta dos itens (ex.: limite do Sienge) não fica guardada.
      promessa.then(r => { if (r?.itemError && guardadas.get(chave)?.promessa === promessa) guardadas.delete(chave); }, () => {});
      return promessa;
    },
    // Última medição aprovada (ou sem situação) com os itens: quantidade medida no mês e acumulada.
    ultimaMedicao(obra) {
      return guardar('ultima|' + u + '|' + obra, async () => {
        const filtros = new URLSearchParams({
          buildingId: obra, buildingUnitId: u, measurementStartDate: '2000-01-01', measurementEndDate: '2200-01-01'
        });
        const medicoes = (await paginas('/building-projects/progress-logs?' + filtros))
          .filter(m => m.statusApproval !== 'REPROVADA' && /^\d+$/.test(String(m.measurementNumber)))
          .sort((a, b) => String(b.date ?? '').localeCompare(String(a.date ?? ''))
            || Number(b.measurementNumber) - Number(a.measurementNumber));
        if (!medicoes.length) return null;
        const ultima = medicoes[0];
        const itens = await paginas('/building-projects/' + obra + '/progress-logs/' + ultima.measurementNumber + '/items/' + u);
        return { numero: ultima.measurementNumber, data: ultima.date, itens };
      });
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
