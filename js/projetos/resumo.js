(() => {
  // Um painel por configuração de js/projetos/paineis.js (Aprovação e Doação).
  function montar(cfg) {
  // Resumo do projeto (Projetos > Aprovação), no layout do painel do Power BI. Só leitura: planejamento,
  // medições e orçamento do Sienge (pelas consultas guardadas em AprovacaoDados) e o Landbank do Integra.
  const D = cfg.dados();
  const painel = document.getElementById(cfg.id('projetos-aprovacao-resumo'));
  const aba = document.getElementById(cfg.id('projetos-aprovacao-abrir-resumo'));
  const obra = document.getElementById(cfg.id('projetos-planejamento-obra'));
  if (!D?.calculo || !painel || !aba || !obra) return;

  const el = id => document.getElementById(cfg.id(id));
  const status = el('projetos-resumo-status');
  const conteudo = el('projetos-resumo-conteudo');
  const referencia = el('projetos-resumo-referencia');
  const gerais = el('projetos-resumo-gerais');
  const financeiro = el('projetos-resumo-financeiro');
  const velocimetros = el('projetos-resumo-velocimetros');
  const realizadas = el('projetos-resumo-realizadas').querySelector('tbody');
  const etapas = el('projetos-resumo-etapas').querySelector('tbody');
  const proximas = el('projetos-resumo-proximas').querySelector('tbody');
  const gantt = el('projetos-resumo-gantt');

  const diaMs = 86400000;
  const fuso = 'America/Sao_Paulo';
  const hojeTexto = new Intl.DateTimeFormat('sv-SE', { timeZone: fuso });
  const pct = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  const indice = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const moeda = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const mesAno = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const SEM_FONTE_AREAS = 'Projeto sem linha na Lista de Projetos do SharePoint (Time Novos Negócios).';
  const FONTE_AREAS = 'Lista de Projetos do SharePoint (Time Novos Negócios), copiada no Integra.';

  const data = texto => {
    const p = /^(\d{4})-(\d{2})-(\d{2})/.exec(texto || '');
    return p ? p[3] + '/' + p[2] + '/' + p[1] : '—';
  };
  const mesCurto = ms => {
    const d = new Date(ms);
    return MESES[d.getUTCMonth()] + '/' + String(d.getUTCFullYear() % 100).padStart(2, '0');
  };
  const codigo = entrada => String(entrada.task.presentationId).padStart(3, '0');
  const nomeLimpo = texto => String(texto ?? '').replace(/^\s*[-–—]\s*/, '').replace(/\s*\(\d+\)\s*$/, '').trim();
  const marco = texto => /^(?:\s*\d+\s*[-–—]\s*)?\s*\*/.test(texto || '');
  const textoPct = valor => valor === null || valor === undefined || !Number.isFinite(valor) ? '—' : pct.format(valor) + '%';

  function celula(linha, texto, classe) {
    const c = linha.insertCell();
    c.textContent = texto;
    if (classe) c.className = classe;
    return c;
  }

  function barra(valor, classe) {
    const caixa = document.createElement('div');
    caixa.className = 'resumo-barra ' + classe;
    const faixa = document.createElement('i');
    faixa.style.inlineSize = Math.max(0, Math.min(100, valor ?? 0)) * 0.6 + '%';
    const rotulo = document.createElement('span');
    rotulo.textContent = textoPct(valor);
    caixa.append(faixa, rotulo);
    return caixa;
  }

  const velocimetro = (...args) => D.velocimetro(...args);

  function linhaFinanceira(rotulo, valor, cor, maximo) {
    const linha = document.createElement('div');
    linha.className = 'resumo-fin-linha';
    const nome = document.createElement('span');
    nome.textContent = rotulo;
    const faixa = document.createElement('span');
    faixa.className = 'resumo-fin-faixa';
    if (Number.isFinite(valor) && maximo > 0) {
      const b = document.createElement('i');
      b.style.background = cor;
      b.style.inlineSize = Math.max(1, valor / maximo * 70) + '%';
      faixa.append(b);
    }
    const numero = document.createElement('strong');
    numero.textContent = Number.isFinite(valor) ? moeda.format(valor) : '—';
    faixa.append(numero);
    linha.append(nome, faixa);
    return linha;
  }

  function desenharFinanceiro(orcado, aviso) {
    financeiro.replaceChildren(
      linhaFinanceira('Orçamento', orcado, '#6b6b6b', orcado),
      linhaFinanceira('Tendência calculada', null),
      linhaFinanceira('Comprometido', null)
    );
    if (aviso) {
      const p = document.createElement('p');
      p.className = 'resumo-aviso';
      p.textContent = aviso;
      financeiro.append(p);
    }
  }

  async function carregarOrcamento(id, pedidoAtual) {
    desenharFinanceiro(null, 'Consultando o orçamento no Sienge…');
    try {
      const planilhas = await D.planilhasOrcamento(id);
      if (pedidoAtual !== pedido) return;
      if (!planilhas.length) return desenharFinanceiro(null, 'Nenhuma planilha de orçamento no Sienge.');
      const planilha = planilhas.find(p => Number(p.id) === cfg.planilha) || planilhas[0];
      const itens = await D.itensOrcamento(id, String(planilha.id));
      if (pedidoAtual !== pedido) return;
      const total = D.estruturaOrcamento ? D.estruturaOrcamento(itens).total : null;
      desenharFinanceiro(total, planilhas.length > 1
        ? 'Orçamento da planilha ' + planilha.id + (planilha.description ? ' — ' + planilha.description : '') + '.'
        : '');
    } catch (erro) {
      if (pedidoAtual !== pedido) return;
      console.error('Falha ao consultar o orçamento do resumo', erro);
      desenharFinanceiro(null, 'Não foi possível consultar o orçamento no Sienge.');
    }
  }

  function desenharGerais(id, terreno, areas) {
    const m2 = v => Number.isFinite(v) && v > 0 ? moeda.format(v) + ' m²' : '—';
    const etapa = String(terreno?.status ?? '').split('|').at(-1).trim().replace(/^\d+(?:\.\d+)*\.?\s+/, '');
    const nome = terreno?.nomeSienge || terreno?.nomeAprovacao || '';
    const linhas = [
      ['Projeto', id + (nome ? ' - ' + nome : '')],
      ['Município', terreno?.municipio || '—'],
      ['Status', etapa ? etapa.toUpperCase() : '—'],
      ['Tipologia', terreno?.tipologia ? String(terreno.tipologia).toUpperCase() : '—'],
      ['Área da gleba', m2(areas?.areaGleba), areas ? FONTE_AREAS : SEM_FONTE_AREAS],
      ['Área de lotes', m2(areas?.areaLotes), areas ? FONTE_AREAS : SEM_FONTE_AREAS],
      ['Lotes', areas?.lotes > 0 ? String(areas.lotes) : '—', areas ? FONTE_AREAS : SEM_FONTE_AREAS]
    ];
    gerais.replaceChildren();
    for (const [rotulo, valor, dica] of linhas) {
      const dt = document.createElement('dt');
      dt.textContent = rotulo + ':';
      const dd = document.createElement('dd');
      dd.textContent = valor;
      if (dica) dd.title = dica;
      gerais.append(dt, dd);
    }
  }

  function desenharGantt(listaEtapas, hoje) {
    gantt.replaceChildren();
    const comDatas = listaEtapas.filter(e => Number.isFinite(e.start) && e.finish >= e.start);
    if (!comDatas.length) return;
    const primeiro = new Date(Math.min(...comDatas.map(e => e.start), hoje));
    const ultimo = new Date(Math.max(...comDatas.map(e => e.finish), hoje));
    const inicio = Date.UTC(primeiro.getUTCFullYear(), 0, 1);
    const fim = Date.UTC(ultimo.getUTCFullYear() + 1, 0, 1);
    const pos = ms => (ms - inicio) * 100 / (fim - inicio) + '%';

    const grade = document.createElement('div');
    grade.className = 'resumo-gantt-grade';
    const cabecalho = document.createElement('div');
    cabecalho.className = 'planejamento-gantt-linha planejamento-gantt-datas';
    const vazio = document.createElement('div');
    vazio.className = 'planejamento-gantt-atividade';
    const eixo = document.createElement('div');
    eixo.className = 'planejamento-gantt-eixo';
    for (let ano = primeiro.getUTCFullYear(); ano <= ultimo.getUTCFullYear(); ano++) {
      const s = document.createElement('span');
      s.style.insetInlineStart = pos(Date.UTC(ano, 6, 1));
      s.textContent = String(ano);
      eixo.append(s);
    }
    cabecalho.append(vazio, eixo);
    grade.append(cabecalho);

    for (const e of listaEtapas) {
      const linha = document.createElement('div');
      linha.className = 'planejamento-gantt-linha';
      const nome = document.createElement('div');
      nome.className = 'planejamento-gantt-atividade';
      const span = document.createElement('span');
      span.textContent = codigo(e) + ' | ' + nomeLimpo(e.description);
      span.title = span.textContent;
      nome.append(span);
      const faixa = document.createElement('div');
      faixa.className = 'planejamento-gantt-faixa';
      if (Number.isFinite(e.start) && e.finish >= e.start) {
        const b = document.createElement('div');
        b.className = 'planejamento-gantt-barra resumo-gantt-barra';
        b.style.insetInlineStart = pos(e.start);
        b.style.inlineSize = (e.finish - e.start + diaMs) * 100 / (fim - inicio) + '%';
        if (Number.isFinite(e.measured)) {
          const m = document.createElement('span');
          m.style.inlineSize = Math.max(0, Math.min(100, e.measured)) + '%';
          b.append(m);
        }
        faixa.append(b);
        const rotulo = document.createElement('span');
        rotulo.className = 'planejamento-gantt-pct resumo-gantt-rotulo';
        rotulo.style.insetInlineStart = 'calc(' + pos(e.finish + diaMs) + ' + 0.3rem)';
        rotulo.textContent = nomeLimpo(e.description) + ' | ' + mesCurto(e.start) + ' a ' + mesCurto(e.finish)
          + ' | ' + textoPct(e.measured);
        faixa.append(rotulo);
      }
      linha.append(nome, faixa);
      grade.append(linha);
    }
    const camada = document.createElement('div');
    camada.className = 'resumo-gantt-camada';
    const linhaHoje = document.createElement('div');
    linhaHoje.className = 'resumo-gantt-hoje';
    linhaHoje.style.insetInlineStart = pos(hoje);
    linhaHoje.title = 'Hoje';
    camada.append(linhaHoje);
    grade.append(camada);
    gantt.append(grade);
  }

  let pedido = 0;
  let carregadoPara = null;

  async function carregar() {
    if (painel.hidden) return;
    const id = obra.value;
    if (!id) {
      pedido += 1;
      carregadoPara = null;
      conteudo.hidden = true;
      status.textContent = 'Selecione um projeto para ver o resumo.';
      return;
    }
    if (carregadoPara === id || !window.hasCrmPerm('mod_projetos')) return;
    const atual = ++pedido;
    carregadoPara = id;
    conteudo.hidden = true;
    status.textContent = 'Consultando o planejamento e as medições no Sienge…';
    try {
      const [tarefas, landbank, lista] = await Promise.all([
        D.tarefas(id),
        window.DadosNucleo.listarDocs('landbank').catch(() => null),
        window.ProjetosPaineis.areas().catch(() => null)
      ]);
      if (atual !== pedido) return;
      const medicoes = tarefas.length ? await D.medicoes(id, tarefas.map(t => t.id)) : { measured: new Map() };
      if (atual !== pedido) return;
      const ultima = await D.ultimaMedicao(id).catch(erro => ({ erro }));
      if (atual !== pedido) return;

      // Doação: previsto e dias contados até a data da última medição (referência do mês), como no Power BI.
      const hoje = cfg.referenciaMedicao && /^\d{4}-\d{2}-\d{2}/.test(ultima?.data || '')
        ? Date.parse(ultima.data.slice(0, 10)) : Date.parse(hojeTexto.format(new Date()));
      const ordenadas = [...tarefas].sort((a, b) => a.presentationId - b.presentationId);
      const pesosArquivo = D.pesos ? await D.pesos(id).catch(() => null) : null;
      const entradas = D.calculo.agruparAtividades(ordenadas, medicoes.measured,
        Boolean(medicoes.measured && !medicoes.itemError), pesosArquivo?.pesos);
      const { leaves, total, children } = D.calculo.calcularPesos(entradas);
      // Doação sem nenhuma medição no Sienge: previsto 0% e IDP 1,00, como no Power BI.
      const semMedicao = Boolean(cfg.referenciaMedicao && !ultima?.erro && !ultima?.itens);
      const fracao = e => semMedicao || hoje < e.start ? 0 : hoje >= e.finish ? 1 : ((hoje - e.start) / diaMs + 1) / ((e.finish - e.start) / diaMs + 1);
      const previsto = lista => {
        const soma = lista.reduce((s, e) => s + e.share, 0);
        return soma > 0 ? lista.reduce((s, e) => s + e.share * fracao(e), 0) / soma * 100 : null;
      };
      const descende = (e, ancestral) => { for (let p = e.parent; p; p = p.parent) if (p === ancestral) return true; return false; };

      // Cabeçalho, informações gerais e velocímetros.
      const terreno = landbank?.docs.map(d => d.data()).find(t => String(t.idSienge) === String(id));
      desenharGerais(id, terreno, lista?.itens?.[terreno?.id]);
      const raizes = entradas.filter(e => !e.parent);
      const pesoRaizes = raizes.reduce((s, e) => s + e.share, 0);
      const medidoProjeto = raizes.every(e => Number.isFinite(e.measured)) && pesoRaizes > 0
        ? raizes.reduce((s, e) => s + e.share * e.measured, 0) / pesoRaizes : null;
      const previstoProjeto = total > 0 ? previsto(leaves) : null;
      const idp = semMedicao ? 1 : Number.isFinite(medidoProjeto) && previstoProjeto > 0 ? medidoProjeto / previstoProjeto : null;
      velocimetros.replaceChildren(
        velocimetro('Avanço físico (IDP)', medidoProjeto, idp, previstoProjeto, '#2e9e68',
          'Medido no Sienge × previsto ' + (cfg.referenciaMedicao ? 'até a data da última medição' : 'até hoje') + ' pelo planejamento (marcador).'),
        velocimetro('Avanço econômico (IDC)', null, null, null, '#3b82c4', 'Fórmula ainda não definida.'),
        velocimetro('Tendência calculada (IDT)', null, null, null, '#e08a4f',
          'Vem do relatório de custo por nível do Sienge, que não tem consulta pela API.')
      );
      carregarOrcamento(id, atual);

      // Atividades realizadas na última medição.
      realizadas.replaceChildren();
      if (ultima?.itens) {
        const d = /^(\d{4})-(\d{2})/.exec(ultima.data || '');
        referencia.textContent = d ? 'Referência ' + mesAno.format(new Date(Date.UTC(+d[1], +d[2] - 1, 1))) : '';
        referencia.title = 'Medição ' + ultima.numero + ' de ' + data(ultima.data) + ' no Sienge.';
        const feitas = ultima.itens.filter(i => !i.summary && Number(i.measuredQuantity) > 0)
          .sort((a, b) => a.presentationId - b.presentationId);
        for (const item of feitas) {
          const planejada = Number(item.plannedQuantity);
          const mensal = planejada > 0 ? Number(item.measuredQuantity) / planejada * 100 : null;
          const acumulada = item.cumulativePercentage !== null && item.cumulativePercentage !== undefined
            ? Number(item.cumulativePercentage)
            : planejada > 0 ? Number(item.cumulativeMeasuredQuantity) / planejada * 100 : null;
          const linha = realizadas.insertRow();
          const nome = String(item.presentationId).padStart(3, '0') + ' | ' + nomeLimpo(item.description);
          celula(linha, nome).title = nome;
          celula(linha, textoPct(mensal), 'is-num');
          celula(linha, textoPct(acumulada), 'is-num');
        }
        if (!feitas.length) celula(realizadas.insertRow(), 'Nenhuma atividade medida na última medição.').colSpan = 3;
      } else {
        referencia.textContent = '';
        celula(realizadas.insertRow(), ultima?.erro ? 'Não foi possível ler a última medição.' : 'Nenhuma medição no Sienge.').colSpan = 3;
      }

      // Previsto × medido por etapa (nível 2) e Gantt.
      const listaEtapas = entradas.filter(e => e.level === 2);
      etapas.replaceChildren();
      for (const e of listaEtapas) {
        const linha = etapas.insertRow();
        celula(linha, codigo(e) + ' | ' + nomeLimpo(e.description)).title = e.description;
        const celulaMarco = celula(linha, '', 'is-center');
        if (cfg.etapaComMarco(D.calculo.etapaPlanejamento(e.description))) {
          const marcos = entradas.filter(t => !children.has(t) && marco(t.description) && descende(t, e));
          const ultimoMarco = marcos.at(-1);
          if (ultimoMarco) {
            celulaMarco.textContent = data(ultimoMarco.task.finishDate) + ' ';
            const bola = document.createElement('span');
            const feito = ultimoMarco.measured >= 100;
            bola.className = 'resumo-marco' + (feito ? ' is-feito' : '');
            bola.title = (feito ? 'Marco concluído: ' : 'Marco: ') + nomeLimpo(ultimoMarco.description);
            celulaMarco.append(bola);
          }
        }
        celula(linha, data(e.task.finishDate), 'is-center');
        const folhas = leaves.filter(t => t === e || descende(t, e));
        linha.insertCell().append(barra(previsto(folhas), 'is-previsto'));
        linha.insertCell().append(barra(Number.isFinite(e.measured) ? e.measured : null, 'is-medido'));
      }
      desenharGantt(listaEtapas, hoje);

      // Próximas atividades: tarefas sem filhas ainda não concluídas, pela data de término.
      proximas.replaceChildren();
      const pendentes = entradas.filter(e => !children.has(e) && !(e.measured >= 100)
        && Number.isFinite(e.finish)).sort((a, b) => a.finish - b.finish || a.task.presentationId - b.task.presentationId);
      for (const e of pendentes) {
        const linha = proximas.insertRow();
        const nome = codigo(e) + ' | ' + nomeLimpo(e.description);
        celula(linha, nome).title = nome;
        const dif = Math.round((e.finish - hoje) / diaMs);
        const c = celula(linha, String(dif), 'is-num' + (dif < 0 ? ' resumo-dif-neg' : ''));
        c.title = dif < 0 ? Math.abs(dif) + ' dias depois do término planejado' : dif + ' dias até o término planejado';
        celula(linha, data(e.task.finishDate), 'is-center');
        celula(linha, textoPct(Number.isFinite(e.measured) ? e.measured : 0), 'is-num');
      }
      if (!pendentes.length) celula(proximas.insertRow(), 'Todas as atividades estão concluídas.').colSpan = 4;

      conteudo.hidden = false;
      status.textContent = medicoes.itemError
        ? 'Parte das medições não pôde ser lida no Sienge; os percentuais mostram só o que foi confirmado.'
        : '';
    } catch (erro) {
      if (atual !== pedido) return;
      carregadoPara = null;
      console.error('Falha ao montar o resumo do projeto', erro);
      status.textContent = /\b429\b/.test(String(erro?.message)) || Number(erro?.status) === 429
        ? 'O Sienge está limitando as consultas agora. Aguarde um minuto e abra a aba de novo.'
        : 'Não foi possível montar o resumo. Abra a aba de novo para tentar outra vez.';
    }
  }

  new MutationObserver(() => { status.hidden = !status.textContent; })
    .observe(status, { childList: true, characterData: true, subtree: true });
  aba.addEventListener('click', carregar);
  obra.addEventListener('change', () => { carregadoPara = null; carregar(); });
  }

  window.ProjetosPaineis.forEach(montar);
})();
