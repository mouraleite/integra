/* Órion › Orçamento e Forecast › subgrupos por área (17/12/2026, pedido do Marcelo para a apresentação interna).
 * No menu, Vendas, Marketing e Pessoas têm um subgrupo com as telas que já existem, abertas já na área:
 * Painel da área, Elaborar, Justificar desvios, Acompanhamento por área e, só em Pessoas, Quadro de pessoas, Premissas de
 * pessoal e Orçamento de pessoal detalhado (tela própria, OrionNovoPessoalApp, desde 18/12/2026, permissão sub_orion_novo_pessoal_acessar). Os outros itens usam a permissão da própria tela.
 * O departamento é procurado pelo NOME no cadastro de Departamentos (sem acento e sem maiúscula).
 * Controladoria (18/12/2026) também tem grupo: Painel da Controladoria, Calendário e ciclos, Receitas e resultado, as telas da área
 * e os atalhos de análise; Painel da área e Elaborar saíram do topo do menu (abrem pelos grupos).
 * Depois da apresentação o Marcelo decide se os subgrupos ficam (sair = apagar o bloco do menu e este arquivo). */
(function () {
  'use strict';

  const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
  const toast = (m, t) => { if (typeof window.showToast === 'function') window.showToast(m, t || 'warning'); };
  const espera = (ms) => new Promise((r) => setTimeout(r, ms));

  async function cadastro() {
    const r = await window.OrionStore.ler('departamentos', { departamentos: [] });
    return (r && r.itens) || { departamentos: [] };
  }
  async function depPorNome(nome) {
    const cad = await cadastro();
    const dep = (cad.departamentos || []).find((d) => norm(d.nome) === norm(nome) && d.ativo !== false);
    if (!dep) toast(`O departamento "${nome}" não está ativo no cadastro de Departamentos.`);
    return { dep, cad };
  }
  /** Espera a tela Elaborar terminar de ler (até 20 s). */
  async function elaborarPronto() {
    const L = window.OrionNovoLancamentoApp;
    for (let i = 0; i < 80; i++) { if (L && L.D && !L.carregando) return true; await espera(250); }
    return false;
  }

  const Areas = {
    async ir(nome, destino) {
      if (!window.OrionStore) return toast('O cadastro ainda está carregando. Tente de novo.');
      const { dep, cad } = await depPorNome(nome);
      if (!dep) return;
      const id = String(dep.id);
      const L = window.OrionNovoLancamentoApp;
      if (destino === 'painel') {
        try { localStorage.setItem('nma-dep', id); } catch (e) { /* sem localStorage */ }
        const P = window.OrionNovoMinhaAreaApp;
        if (P) P.dep = id;
        const vis = document.getElementById('tab-orion-novo-minha-area');
        if (vis && vis.style.display !== 'none' && P) return P.abrir();
        return window.switchTab('orion-novo-minha-area', 'Painel da área (Orçamento e Forecast)');
      }
      if (destino === 'elaborar') return L && L.irDe({ departamentoId: id });
      if (destino === 'justificar') return window.OrionNovoJustificativas && window.OrionNovoJustificativas.abrir(dep, cad);
      if (destino === 'acompanhamento') return window.switchTab('orcamento-area', 'Acompanhamento por área');
      // Pessoas (18/12/2026): quadro de pessoas, premissas e o detalhado ficam na tela própria de Pessoas.
      if (destino === 'premissas' || destino === 'quadro' || destino === 'detalhe') {
        if (window.OrionNovoPessoalApp) return window.OrionNovoPessoalApp.ir(destino);
        if (destino === 'premissas' && L) { L.irDe({ departamentoId: id }); if (await elaborarPronto()) L.abrirPremissas(); }
      }
    }
  };

  window.OrionNovoAreas = Areas;
})();
