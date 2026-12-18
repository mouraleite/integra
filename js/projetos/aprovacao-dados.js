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

  window.AprovacaoDados = {
    tarefas(obra) {
      return guardar('tarefas|' + obra, () => window.SiengeApiService.getBuildingPlanningTasks(obra, '01'));
    },
    medicoes(obra, idsTarefas) {
      const chave = 'medicoes|' + obra;
      const promessa = guardar(chave, () => window.SiengeApiService.getBuildingPlanningMeasurements(obra, '01', idsTarefas));
      // Leitura incompleta dos itens (ex.: limite do Sienge) não fica guardada.
      promessa.then(r => { if (r?.itemError && guardadas.get(chave)?.promessa === promessa) guardadas.delete(chave); }, () => {});
      return promessa;
    },
    // Última medição aprovada (ou sem situação) com os itens: quantidade medida no mês e acumulada.
    ultimaMedicao(obra) {
      return guardar('ultima|' + obra, async () => {
        const filtros = new URLSearchParams({
          buildingId: obra, buildingUnitId: '1', measurementStartDate: '2000-01-01', measurementEndDate: '2200-01-01'
        });
        const medicoes = (await paginas('/building-projects/progress-logs?' + filtros))
          .filter(m => m.statusApproval !== 'REPROVADA' && /^\d+$/.test(String(m.measurementNumber)))
          .sort((a, b) => String(b.date ?? '').localeCompare(String(a.date ?? ''))
            || Number(b.measurementNumber) - Number(a.measurementNumber));
        if (!medicoes.length) return null;
        const ultima = medicoes[0];
        const itens = await paginas('/building-projects/' + obra + '/progress-logs/' + ultima.measurementNumber + '/items/1');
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
})();
