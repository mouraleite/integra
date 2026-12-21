(() => {
  // Painéis "Gerenciamento de Projetos" do módulo Projetos, no layout do Power BI. A Doação é o mesmo
  // painel da Aprovação (pedido da Isabella, 18/12/2026), com outra unidade construtiva no Sienge (10),
  // outros status e as datas marco das doações. Cada módulo (Planejamento, Orçamento, Resumo,
  // Consolidado e cabeçalho) monta um painel para cada configuração abaixo.
  const normal = texto => String(texto ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().trim();

  window.ProjetosPaineis = [
    {
      nome: 'aprovacao',
      id: original => original,
      dados: () => window.AprovacaoDados,
      unidade: 1,
      planilha: 1,
      iniciar: 'iniciarPlanejamentoProjetos',
      // Seletor de projeto: só obras em Aprovação no Landbank.
      seletor: { status: ['APROVACAO'], todosAbertos: false },
      consolidado: {
        status: ['STANDBY', 'APROVACAO', 'OBRA', 'DOACAO', 'CONCLUIDO'],
        // Etapa (nível 2) do planejamento de cada coluna de data marco.
        marcos: ['APROVACAO PREVIA', 'GRAPROHAB', 'APROVACAO FINAL', 'REGISTRO', 'FORMALIZACOES']
          .map(nome => ({ nome, etapa: etapa => etapa === nome })),
        // Datas realizadas na Tabela de Projetos do SharePoint (copiada no Landbank do Integra).
        realizados: ['aprovacaoPrevia', 'graprohab', 'aprovacaoFinal', 'registro', 'formalizacao'],
        grafico: 'registro'
      },
      // Etapas do Resumo com a coluna de data marco.
      etapaComMarco: etapa => ['APROVACAO PREVIA', 'GRAPROHAB', 'APROVACAO FINAL', 'REGISTRO', 'FORMALIZACOES'].includes(etapa)
    },
    {
      nome: 'doacao',
      id: original => original.replace(/^tab-projetos-aprovacao$/, 'tab-projetos-doacao')
        .replace(/^projetos-aprovacao-/, 'projetos-doacao-')
        .replace(/^projetos-(?!doacao-)/, 'projetos-doacao-'),
      dados: () => window.DoacaoDados,
      // Avanço previsto e dias contados até a data da última medição (referência do mês), como no Power BI.
      referenciaMedicao: true,
      unidade: 10,
      planilha: 10,
      iniciar: 'iniciarPlanejamentoDoacao',
      // Seletor de projeto: os mesmos projetos do Consolidado (Obra, Doação e Concluído), como no Power BI.
      seletor: { status: ['OBRA', 'DOACAO', 'CONCLUIDO'], todosAbertos: true },
      consolidado: {
        status: ['OBRA', 'DOACAO', 'CONCLUIDO'],
        marcos: [
          { nome: 'TVO', cor: '#6f9fdc', etapa: e => /\bTVO\b|VISTORIA DE OBRA/.test(e) },
          { nome: 'LO', cor: '#6b7a99', etapa: e => /\bLO\b|LICENCAS? DE OPERACAO/.test(e) },
          { nome: 'ENERGIA', cor: '#f2d45c', etapa: e => /ENERGIA/.test(e) },
          { nome: 'ÁGUA E ESGOTO', cor: '#e87d7d', etapa: e => /AGUA|ESGOTO/.test(e) },
          { nome: 'HIPOTECA', cor: '#5cb88f', etapa: e => /HIPOTECA|BAIXAS? DE ENCERRAMENTO/.test(e) }
        ],
        // A Tabela de Projetos ainda não tem as datas realizadas das doações: se ganhar estes campos,
        // a data realizada aparece em verde, como na Aprovação.
        realizados: ['tvo', 'lo', 'energia', 'aguaEsgoto', 'hipoteca'],
        grafico: 'histograma',
        // Só projetos com planejamento na unidade 10; o seletor fica com os mesmos projetos.
        soComPlanejamento: true,
        // Concluídos (pedido da Isabella, 18/12/2026, para ficar com 13700 e 13800 como no Power BI): etapa de
        // doação da Aprovação 100% concluída há menos de 2 anos.
        concluidoFica: (r, hoje) => Boolean(r?.doacao?.feita && Number.isFinite(r.doacao.fim) && hoje - r.doacao.fim < 2 * 365 * 86400000)
        // Quadro de áreas e lotes: saiu do Consolidado a pedido da Isabella (21/12/2026); para voltar, areas: true
        // e o quadro "Áreas e lotes" no index.html. As áreas continuam no Resumo do projeto.
      },
      // Na Doação toda etapa é um marco (TVO, LO, energia, água e esgoto, baixas).
      etapaComMarco: () => true
    }
  ];

  window.ProjetosPaineis.normal = normal;

  // Áreas e lotes de cada projeto: cópia da Lista de Projetos do SharePoint (Time Novos Negócios) em
  // configuracoes "projetos_lista/areas" ({ copiadoEm, itens: { <ID da Tabela de Projetos>: {...} } }).
  // A chave é o ID da Tabela de Projetos, o mesmo campo "id" dos documentos do Landbank.
  let areasGuardadas = null;
  window.ProjetosPaineis.areas = () => {
    if (!areasGuardadas) {
      areasGuardadas = window.DadosNucleo.lerConfig('areas', 'projetos_lista').then(d => d.data() || null);
      areasGuardadas.catch(() => { areasGuardadas = null; });
    }
    return areasGuardadas;
  };
})();
