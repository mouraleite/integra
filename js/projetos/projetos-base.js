(() => {
  // Base dos painéis Gerenciamento de Projetos (Aprovação e Doação) guardada no banco do Integra
  // (pedido da Isabella, 23/12/2026). As três listas que ficavam no SharePoint foram copiadas inteiras,
  // um documento por item (o id é o ID do item na lista) e um documento "_campos" com as colunas:
  //   projetos_tabela      Tabela de Projetos (Time Novos Negócios): status, Id Sienge, datas dos marcos…
  //   projetos_lista_itens Lista de Projetos (Time Novos Negócios): áreas, lotes e viabilidade;
  //                        "nomeAprovacao" é o ID da linha na Tabela de Projetos
  //   projetos_parceiros   Informações Parceiros (Time Projetos): observação e plano de ação por mês
  // Daqui em diante o Integra é a fonte: o painel lê só daqui.
  const COLECOES = { tabela: 'projetos_tabela', lista: 'projetos_lista_itens', parceiros: 'projetos_parceiros' };
  const guardadas = {};

  function ler(qual) {
    if (!guardadas[qual]) {
      guardadas[qual] = window.DadosNucleo.listarDocs(COLECOES[qual])
        .then(q => q.docs.filter(d => d.id !== '_campos'));
      guardadas[qual].catch(() => { delete guardadas[qual]; });
    }
    return guardadas[qual];
  }

  // Regras da Isabella (23/12/2026): o 16200 (Reserva Ramos II) não entra nos painéis; dos concluídos, só
  // ficam 13700 (Central Parque) e 13800 (Reserva Central Parque).
  const FORA = new Set(['16200']);
  const CONCLUIDOS_NO_PAINEL = new Set(['13700', '13800']);

  window.ProjetosBase = {
    COLECOES,
    FORA,
    CONCLUIDOS_NO_PAINEL,
    // A obra (código Sienge) entra no painel? "concluido" = status Concluído na Tabela de Projetos.
    noPainel(idSienge, concluido) {
      const id = String(idSienge);
      if (FORA.has(id)) return false;
      return concluido ? CONCLUIDOS_NO_PAINEL.has(id) : true;
    },
    // Obras do painel com código Sienge aberto (sem os que começam com 99), para a atualização diária.
    async obrasDoPainel() {
      const docs = (await ler('tabela')).map(d => d.data());
      const ids = docs.filter(d => {
        const etapa = String(d.status || '').split('|').at(-1);
        if (!(Number.isSafeInteger(d.idSienge) && d.idSienge > 0) || String(d.idSienge).startsWith('99')) return false;
        if (!/Standby|Aprova|Obra|Doa|Conclu/i.test(etapa)) return false;
        return this.noPainel(d.idSienge, /Conclu/i.test(etapa));
      }).map(d => String(d.idSienge));
      return [...new Set(ids)].sort();
    },

    // Tabela de Projetos no mesmo formato que o painel lia do Landbank: { docs: [{ id, data() }] }.
    async tabela() {
      return { docs: await ler('tabela') };
    },

    // Áreas e lotes por ID da Tabela de Projetos: { itens: { <id>: { areaGleba, areaLotes, lotes, … } } }.
    async areas() {
      const itens = {};
      for (const d of await ler('lista')) {
        const a = d.data();
        if (a.nomeAprovacao === undefined || a.nomeAprovacao === null) continue;
        itens[a.nomeAprovacao] = { ...a, itemLista: a.id, obsUrbanistico: a.observacaoUrbanistico ?? null };
      }
      return { itens };
    },

    // Observações e planos de ação de uma obra (código Sienge), como estão na lista.
    async anotacoes(obra) {
      return (await ler('parceiros')).map(d => d.data()).filter(x => String(x.projeto ?? '').trim() === String(obra));
    },

    // Esquece o que foi lido (depois de editar a base numa tela do Integra).
    limpar(qual) {
      for (const k of qual ? [qual] : Object.keys(COLECOES)) delete guardadas[k];
    }
  };
})();
