(() => {
  // Um botão por painel de js/projetos/paineis.js (Aprovação: unidade 1; Doação: unidade 10).
  function montar(cfg) {
  // Botão "Carregar pesos" (Projetos > Aprovação): sobe a planilha PESO_ATIVIDADES_APROVACAO de uma obra
  // (Excel com as colunas ID e PESO) e guarda os pesos no Integra (configuracoes "aprovacao_pesos/<obra>").
  // A obra sai do começo do nome do arquivo (ex.: 14400_1_PESO_ATIVIDADES_LB0.xlsx) ou do projeto escolhido.
  const D = cfg.dados();
  const botao = document.getElementById(cfg.id('projetos-aprovacao-carregar-pesos'));
  const arquivo = document.getElementById(cfg.id('projetos-aprovacao-arquivo-pesos'));
  const info = document.getElementById(cfg.id('projetos-aprovacao-pesos-info'));
  const obra = document.getElementById(cfg.id('projetos-planejamento-obra'));
  if (!D?.gravarPesos || !botao || !arquivo || !info || !obra) return;

  const quando = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric' });
  const pct = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 });
  const usuario = () => window.currentUser
    || (typeof AppState !== 'undefined' && AppState.currentUser ? AppState.currentUser.name : '') || '';

  async function mostrar() {
    const id = obra.value;
    info.title = '';
    if (!id) { info.textContent = ''; return; }
    info.textContent = 'Conferindo os pesos…';
    const dados = await D.pesos(id).catch(() => null);
    if (obra.value !== id) return;
    if (dados?.pesos) {
      const data = dados.carregadoEm ? quando.format(new Date(dados.carregadoEm)) : '';
      info.textContent = 'Pesos: ' + (dados.arquivo || 'planilha') + (data ? ' (' + data + ')' : '');
      info.title = (dados.tarefas || '') + ' tarefas com peso, soma ' + pct.format((dados.soma || 0) * 100) + '%'
        + (dados.carregadoPor ? ', carregada por ' + dados.carregadoPor : '') + '.';
    } else {
      info.textContent = 'Sem planilha de pesos para este projeto.';
    }
  }

  botao.addEventListener('click', () => {
    if (!window.hasCrmPerm('mod_projetos')) return;
    arquivo.click();
  });

  arquivo.addEventListener('change', async () => {
    const escolhido = arquivo.files?.[0];
    arquivo.value = '';
    if (!escolhido || !window.hasCrmPerm('mod_projetos')) return;
    const doNome = /^(\d{4,6})_/.exec(escolhido.name);
    const codigo = doNome ? doNome[1] : obra.value;
    if (!codigo) {
      info.textContent = 'Escolha o projeto antes ou use o nome padrão do arquivo (código_' + D.unidade + '_PESO_ATIVIDADES…).';
      return;
    }
    botao.disabled = true;
    info.textContent = 'Lendo a planilha ' + escolhido.name + '…';
    try {
      const lido = D.lerPlanilhaPesos(await escolhido.arrayBuffer());
      if (lido.soma < 0.95 || lido.soma > 1.05) {
        info.textContent = 'A soma dos pesos da planilha é ' + pct.format(lido.soma * 100)
          + '% (o esperado é 100%). Nada foi gravado: confira a planilha.';
        return;
      }
      await D.gravarPesos(codigo, {
        obra: codigo,
        unidade: Number(D.unidade),
        arquivo: escolhido.name,
        tarefas: lido.tarefas,
        soma: lido.soma,
        carregadoEm: new Date().toISOString(),
        carregadoPor: usuario(),
        pesos: lido.pesos
      });
      info.textContent = 'Pesos de ' + codigo + ' carregados: ' + lido.tarefas + ' tarefas, soma ' + pct.format(lido.soma * 100) + '%.';
      // Recalcula a aba aberta com os pesos novos.
      if (codigo === obra.value) obra.dispatchEvent(new Event('change'));
    } catch (erro) {
      console.error('Falha ao carregar a planilha de pesos', erro);
      info.textContent = 'Não foi possível carregar a planilha: ' + (erro?.message || 'erro desconhecido') + '.';
    } finally {
      botao.disabled = false;
    }
  });

  obra.addEventListener('change', () => { mostrar(); });
  }

  window.ProjetosPaineis.forEach(montar);
})();
