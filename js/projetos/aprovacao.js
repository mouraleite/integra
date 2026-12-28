(() => {
  // Um painel por configuração de js/projetos/paineis.js (Aprovação e Doação).
  function montar(cfg) {
  // Cabeçalho do painel "Gerenciamento de Projetos" (Projetos > Aprovação), no layout do Power BI:
  // abas Consolidado / Resumo do projeto / Orçamento / Planejamento, seletor de projeto e "atualizado em".
  const abas = [...(document.getElementById(cfg.id('tab-projetos-aprovacao'))?.querySelectorAll('.aprov-painel-abas [role="tab"]') || [])];
  const obra = document.getElementById(cfg.id('projetos-planejamento-obra'));
  const atualizado = document.getElementById(cfg.id('projetos-aprovacao-atualizado'));
  const statusOrcamento = document.getElementById(cfg.id('projetos-orcamento-status'));
  const formulario = document.getElementById(cfg.id('projetos-planejamento-filtro'));
  const consultarOrcamento = document.getElementById(cfg.id('projetos-orcamento-consultar'));
  const planilha = document.getElementById(cfg.id('projetos-orcamento-planilha'));
  if (!abas.length || !obra || !atualizado) return;

  const fuso = 'America/Sao_Paulo';
  const formatoData = new Intl.DateTimeFormat('pt-BR', { timeZone: fuso, day: 'numeric', month: 'long', year: 'numeric' });
  const formatoHora = new Intl.DateTimeFormat('pt-BR', { timeZone: fuso, hour: '2-digit', minute: '2-digit' });
  const formatoSemana = new Intl.DateTimeFormat('pt-BR', { timeZone: fuso, weekday: 'long' });

  function marcarAtualizacao() {
    const agora = new Date();
    atualizado.textContent = 'atualizado em ' + formatoData.format(agora) + ' às '
      + formatoHora.format(agora) + ', ' + formatoSemana.format(agora);
  }

  function mostrarPainel(nome, focar) {
    for (const aba of abas) {
      const ativa = aba.dataset.painel === nome;
      aba.classList.toggle('is-active', ativa);
      aba.setAttribute('aria-selected', String(ativa));
      aba.tabIndex = ativa ? 0 : -1;
      const painel = document.getElementById(aba.getAttribute('aria-controls'));
      if (painel) painel.hidden = !ativa;
      if (ativa && focar) aba.focus();
    }
    if (nome === 'orcamento' && !obra.value && statusOrcamento) {
      statusOrcamento.textContent = 'Selecione um projeto para consultar o orçamento.';
    }
  }

  abas.forEach((aba, indice) => {
    aba.addEventListener('click', () => mostrarPainel(aba.dataset.painel));
    aba.addEventListener('keydown', evento => {
      const passo = { ArrowRight: 1, ArrowLeft: -1 }[evento.key];
      if (!passo) return;
      evento.preventDefault();
      const proxima = abas[(indice + passo + abas.length) % abas.length];
      mostrarPainel(proxima.dataset.painel, true);
    });
  });

  // Cada consulta ao Sienge atualiza a linha "atualizado em".
  formulario?.addEventListener('submit', marcarAtualizacao);
  consultarOrcamento?.addEventListener('click', marcarAtualizacao);
  planilha?.addEventListener('change', marcarAtualizacao);

  const iniciarPlanejamento = window[cfg.iniciar];
  window[cfg.iniciar] = function (...argumentos) {
    if (!atualizado.textContent) marcarAtualizacao();
    return iniciarPlanejamento?.apply(this, argumentos);
  };

  const ativa = abas.find(aba => aba.classList.contains('is-active')) || abas[0];
  mostrarPainel(ativa.dataset.painel);
  }

  window.ProjetosPaineis.forEach(montar);
})();
