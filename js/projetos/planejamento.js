(() => {
  const dateLabel = value => {
    const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value || '');
    return parts ? [parts[3], parts[2], parts[1]].join('/') : '—';
  };

  const pesosComuns = {
    'FUNDIARIA': 7, 'DIRETRIZES': 5, 'PROJETOS CONCEITUAIS': 5,
    'APROVACAO PREVIA': 12, 'GRAPROHAB': 22, 'REGISTRO': 10, 'FORMALIZACOES': 2
  };
  const pesosAbertos = { ...pesosComuns,
    'PROJETOS EXECUTIVOS': 12, 'PROJETOS COMPLEMENTARES': 10, 'APROVACAO FINAL': 15
  };
  const pesosFechados = { ...pesosComuns,
    'PROJETOS EXECUTIVOS': 9, 'PROJETOS COMPLEMENTARES': 8, 'APROVACAO FINAL': 12,
    'ASSOCIACAO': 2, 'REGISTRO DA ASSOCIACAO': 2,
    'DECRETO DE PERMISSAO DE USO': 2, 'APROVACAO DA ASSOCIACAO': 2
  };

  // Doação (unidade construtiva 10): pesos das etapas das planilhas PESO_ATIVIDADES_DOACAO do SharePoint
  // (Time Projetos > Banco de Dados Oficial). Loteamento fechado tem a etapa de doações condominiais.
  const pesosDoacaoAberto = {
    'DOACOES A CONCESSIONARIA DE ENERGIA': 15, 'TERMO DE VISTORIA DE OBRA - TVO': 25,
    'LICENCAS DE OPERACAO - LO': 25, 'DOACOES A CONCESSIONARIA DE AGUA E ESGOTO': 25,
    'BAIXAS DE ENCERRAMENTO': 10
  };
  const pesosDoacaoFechado = { ...pesosDoacaoAberto,
    'LICENCAS DE OPERACAO - LO': 20, 'DOACOES A CONCESSIONARIA DE AGUA E ESGOTO': 20, 'DOACOES CONDOMINIAIS': 10
  };

  function etapaPlanejamento(description) {
    return String(description ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .trim().replace(/^(?:\d+\s*[-–—]\s*|[-–—]\s*)/, '')
      .replace(/\s*\(\d+\)$/, '').replace(/\s+/g, ' ').toUpperCase()
      .replace('APROVACAO PREVIA DA PREFEITURA', 'APROVACAO PREVIA')
      .replace('APROVACAO FINAL DA PREFEITURA', 'APROVACAO FINAL')
      .replace(/^REGISTRO NO CARTORIO$/, 'REGISTRO')
      .replace(/^REGISTRO DA ASSOCIACAO NO CARTORIO$/, 'REGISTRO DA ASSOCIACAO');
  }

  function agruparAtividades(tasks, measurements, completo, pesosArquivo) {
    const ancestors = [];
    const entries = tasks.map(task => {
      const level = Number.isSafeInteger(task.level) && task.level > 0 ? task.level : 1;
      while (ancestors.length && ancestors.at(-1).level >= level) ancestors.pop();
      const entry = {
        task, level, parent: ancestors.at(-1), expanded: true,
        description: task.description || String(task.presentationId),
        weight: 0, weightedProgress: 0, unknownProgress: false,
        stageWeight: 0, weightedStageProgress: 0, unknownStageProgress: false
      };
      ancestors.push(entry);
      return entry;
    });

    const etapas = entries.filter(entry => entry.level === 2);
    const modeloFechado = etapas.some(entry => {
      const etapa = etapaPlanejamento(entry.description);
      return Object.hasOwn(pesosFechados, etapa) && !Object.hasOwn(pesosAbertos, etapa);
    });
    const nomesEtapas = etapas.map(entry => etapaPlanejamento(entry.description));
    const modeloDoacao = nomesEtapas.some(nome => Object.hasOwn(pesosDoacaoAberto, nome));
    const pesos = modeloDoacao
      ? (nomesEtapas.includes('DOACOES CONDOMINIAIS') ? pesosDoacaoFechado : pesosDoacaoAberto)
      : modeloFechado ? pesosFechados : pesosAbertos;

    for (let i = entries.length - 1; i >= 0; i--) {
      const entry = entries[i];
      const { task, parent } = entry;
      const recorded = measurements?.get(String(task.id));
      if (entry.stageWeight > 0) {
        entry.measured = entry.unknownStageProgress ? null : entry.weightedStageProgress / entry.stageWeight;
      } else if (entry.weight > 0) {
        entry.measured = recorded ?? (entry.unknownProgress ? null : entry.weightedProgress / entry.weight);
      } else if (task.summary) {
        entry.measured = recorded ?? null;
        entry.unknownProgress = entry.measured === null;
      } else {
        entry.measured = recorded ?? (completo ? 0 : null);
        // Doação: dentro da etapa, partes iguais (como nas planilhas de pesos); Aprovação: pela duração.
        entry.weight = modeloDoacao ? 1 : task.duration > 0 ? task.duration : 1;
        entry.weightedProgress = entry.weight * (entry.measured ?? 0);
        entry.unknownProgress = entry.measured === null;
      }
      entry.contrib = modeloDoacao ? 1 : entry.weight;
      if (parent) {
        parent.weight += entry.contrib;
        parent.weightedProgress += modeloDoacao ? (entry.measured ?? 0) : entry.weightedProgress;
        parent.unknownProgress ||= entry.unknownProgress;
        if (entry.level === 2) {
          const etapa = etapaPlanejamento(entry.description);
          const peso = Object.hasOwn(pesos, etapa) ? pesos[etapa] : 0;
          entry.peso = peso;
          parent.stageWeight += peso;
          parent.weightedStageProgress += peso * (entry.measured ?? 0);
          parent.unknownStageProgress ||= !peso || entry.measured === null;
        }
      }
    }
    if (pesosArquivo && Object.keys(pesosArquivo).length) aplicarPesosArquivo(entries, pesosArquivo);
    return entries;
  }

  // Pesos da planilha PESO_ATIVIDADES_APROVACAO (Banco de Dados Oficial do Time Projetos), carregada no
  // Integra pelo botão "Carregar pesos": peso de cada tarefa no projeto (soma 100%). Com ela, o medido de
  // cada grupo é a média ponderada por esses pesos, e o previsto também (calcularPesos).
  function aplicarPesosArquivo(entries, pesosArquivo) {
    for (const entry of entries) {
      entry.pesoArquivo = 0;
      entry.medidoPonderado = 0;
      entry.medidoDesconhecido = false;
      entry.temFilhas = false;
    }
    for (let i = entries.length - 1; i >= 0; i--) {
      const entry = entries[i];
      if (!entry.temFilhas) {
        entry.pesoArquivo = Number(pesosArquivo[String(entry.task.presentationId)]) || 0;
        entry.medidoPonderado = entry.pesoArquivo * (entry.measured ?? 0);
        entry.medidoDesconhecido = entry.pesoArquivo > 0 && entry.measured === null;
      } else if (entry.pesoArquivo > 0) {
        entry.measured = entry.medidoDesconhecido ? null : entry.medidoPonderado / entry.pesoArquivo;
      }
      const { parent } = entry;
      if (parent) {
        parent.temFilhas = true;
        parent.pesoArquivo += entry.pesoArquivo;
        parent.medidoPonderado += entry.medidoPonderado;
        parent.medidoDesconhecido ||= entry.medidoDesconhecido;
      }
    }
    entries.pesosArquivo = true;
  }

  const normal = window.ProjetosPaineis.normal;
  const dayMs = 86400000;
  const todayFormat = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' });
  const monthFormat = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const percentageFormat = new Intl.NumberFormat('pt-BR', { style: 'percent', maximumFractionDigits: 2 });

  // Um painel por configuração de js/projetos/paineis.js (Aprovação e Doação).
  function montar(cfg) {
  const D = cfg.dados();
  const form = document.getElementById(cfg.id('projetos-planejamento-filtro'));
  const obra = document.getElementById(cfg.id('projetos-planejamento-obra'));
  const button = form.querySelector('button');
  const status = document.getElementById(cfg.id('projetos-planejamento-status'));
  const table = document.getElementById(cfg.id('projetos-planejamento-lista'));
  const body = table.querySelector('tbody');
  const hierarchy = document.getElementById(cfg.id('projetos-planejamento-hierarquia'));
  const filters = document.getElementById(cfg.id('projetos-planejamento-filtros-tarefas'));
  const groupFilter = document.getElementById(cfg.id('projetos-planejamento-filtro-grupo'));
  const typeFilter = document.getElementById(cfg.id('projetos-planejamento-filtro-tipo'));
  const situationFilter = document.getElementById(cfg.id('projetos-planejamento-filtro-situacao'));
  const progressChart = document.getElementById(cfg.id('projetos-planejamento-avanco'));
  const progressCanvas = progressChart.querySelector('canvas');
  const progressBox = progressChart.querySelector('.planejamento-avanco-grafico');
  const planningPanel = document.getElementById(cfg.id('projetos-aprovacao-planejamento'));
  let chartInstance = null;
  const filterStatus = document.getElementById(cfg.id('projetos-planejamento-filtro-status'));
  const gantt = document.getElementById(cfg.id('projetos-planejamento-gantt'));
  const ganttAxis = gantt.querySelector('.planejamento-gantt-eixo');
  const ganttRows = gantt.querySelector('.planejamento-gantt-linhas');
  const MESES_CURTOS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const monthLabel = new Intl.DateTimeFormat('pt-BR', { month: 'short', year: '2-digit', timeZone: 'UTC' });

  function renderizarGantt() {
    const dated = taskRows.filter(({start, finish}) => Number.isFinite(start) && finish >= start);
    if (!dated.length) return;
    const first = new Date(Math.min(...dated.map(entry => entry.start)));
    const last = new Date(Math.max(...dated.map(entry => entry.finish)));
    const start = Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), 1);
    const end = Date.UTC(last.getUTCFullYear(), last.getUTCMonth() + 1, 1);
    const monthCount = (last.getUTCFullYear() - first.getUTCFullYear()) * 12
      + last.getUTCMonth() - first.getUTCMonth() + 1;
    const step = Math.max(1, Math.ceil(monthCount / 8));
    for (let month = 0; month < monthCount; month += step) {
      const tick = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + month, 1));
      const label = document.createElement('span');
      label.style.insetInlineStart = (tick.getTime() - start) * 100 / (end - start) + '%';
      label.textContent = monthLabel.format(tick);
      ganttAxis.append(label);
    }

    const rows = document.createDocumentFragment();
    for (const entry of taskRows) {
      const line = document.createElement('div');
      line.className = 'planejamento-gantt-linha';
      const label = document.createElement('div');
      label.className = 'planejamento-gantt-atividade';
      label.style.paddingInlineStart = (0.75 + Math.min(entry.level - 1, 5) * 0.65) + 'rem';
      const name = document.createElement('span');
      name.textContent = String(entry.task.presentationId).padStart(3, '0') + ' - '
        + entry.description.replace(/^\s*[-–—]\s*/, '');
      name.title = name.textContent;
      if (entry.toggle) {
        const toggle = document.createElement('button');
        toggle.type = 'button';
        toggle.className = 'planejamento-gantt-toggle';
        toggle.addEventListener('click', () => entry.toggle.click());
        entry.ganttToggle = toggle;
        label.append(toggle);
      }
      label.append(name);
      const track = document.createElement('div');
      track.className = 'planejamento-gantt-faixa';
      if (Number.isFinite(entry.start) && entry.finish >= entry.start) {
        const bar = document.createElement('div');
        bar.className = 'planejamento-gantt-barra';
        bar.style.insetInlineStart = (entry.start - start) * 100 / (end - start) + '%';
        bar.style.inlineSize = (entry.finish - entry.start + dayMs) * 100 / (end - start) + '%';
        bar.title = dateLabel(entry.task.startDate) + ' a ' + dateLabel(entry.task.finishDate);
        if (entry.measured !== null) {
          const progress = document.createElement('span');
          progress.style.inlineSize = Math.min(100, Math.max(0, entry.measured)) + '%';
          bar.title += ' · ' + percentageFormat.format(entry.measured / 100) + ' medido';
          bar.append(progress);
        }
        track.append(bar);
        if (entry.measured !== null) {
          const label = document.createElement('span');
          label.className = 'planejamento-gantt-pct';
          label.style.insetInlineStart = 'calc(' + (entry.finish - start + dayMs) * 100 / (end - start) + '% + 0.3rem)';
          label.textContent = percentageFormat.format(entry.measured / 100);
          track.append(label);
        }
      }
      line.append(label, track);
      rows.append(line);
      entry.ganttRow = line;
    }
    ganttRows.append(rows);
    gantt.hidden = false;
  }

  // Peso de cada tarefa no avanço físico do projeto (entry.share): pesos físicos das etapas e, dentro
  // delas, a duração. Devolve as tarefas sem filhas com datas (leaves) e a soma dos pesos delas.
  function calcularPesos(entries) {
    const children = new Map();
    for (const entry of entries) {
      if (entry.parent) children.set(entry.parent, [...(children.get(entry.parent) || []), entry]);
      const start = Date.parse(entry.task.startDate);
      const finish = Date.parse(entry.task.finishDate);
      entry.start ??= start;
      entry.finish ??= finish;
    }
    const roots = entries.filter(entry => !entry.parent);
    if (entries.pesosArquivo) {
      const totalArquivo = roots.reduce((sum, entry) => sum + entry.pesoArquivo, 0);
      for (const entry of entries) entry.share = totalArquivo > 0 ? entry.pesoArquivo / totalArquivo : 0;
    } else {
      const rootWeight = roots.reduce((sum, entry) => sum + entry.weight, 0);
      for (const entry of entries) {
        const { parent } = entry;
        if (!parent) entry.share = rootWeight > 0 ? entry.weight / rootWeight : 1 / roots.length;
        else if (parent.stageWeight > 0) entry.share = parent.share * (entry.peso || 0) / parent.stageWeight;
        else entry.share = parent.weight > 0 ? parent.share * (entry.contrib ?? entry.weight) / parent.weight : 0;
      }
    }
    const leaves = entries.filter(entry => !children.has(entry) && entry.share > 0
      && Number.isFinite(entry.start) && entry.finish >= entry.start);
    const total = leaves.reduce((sum, entry) => sum + entry.share, 0);
    return { leaves, total, children };
  }
  D.calculo = { agruparAtividades, etapaPlanejamento, calcularPesos };

  // Avanço físico planejado: peso de cada tarefa (pesos físicos das etapas e, dentro delas, a duração)
  // espalhado pelos dias corridos da tarefa; colunas = planejado no mês, linha = planejado acumulado.
  function renderizarAvanco() {
    if (!window.Chart) return;
    const { leaves, total } = calcularPesos(taskRows);
    if (!leaves.length || total <= 0) return;

    const first = new Date(Math.min(...leaves.map(entry => entry.start)));
    const last = new Date(Math.max(...leaves.map(entry => entry.finish)));
    const firstMonth = first.getUTCFullYear() * 12 + first.getUTCMonth();
    const monthCount = last.getUTCFullYear() * 12 + last.getUTCMonth() - firstMonth + 1;
    const monthly = new Array(monthCount).fill(0);
    for (const entry of leaves) {
      const perDay = entry.share / total / ((entry.finish - entry.start) / dayMs + 1);
      for (let day = entry.start; day <= entry.finish; day += dayMs) {
        const date = new Date(day);
        monthly[date.getUTCFullYear() * 12 + date.getUTCMonth() - firstMonth] += perDay;
      }
    }
    let running = 0;
    const accumulated = monthly.map(value => (running += value) * 100);
    const labels = monthly.map((_, index) => {
      const month = firstMonth + index;
      return MESES_CURTOS[month % 12] + '/' + String(Math.floor(month / 12) % 100).padStart(2, '0');
    });

    progressBox.style.minWidth = Math.max(100, monthCount * 2.4) + 'rem';
    progressChart.hidden = false;
    chartInstance?.destroy();
    const percent = value => monthFormat.format(value) + '%';
    chartInstance = new window.Chart(progressCanvas, {
      data: {
        labels,
        datasets: [
          { type: 'line', label: 'Planejado acumulado', data: accumulated, yAxisID: 'acumulado',
            borderColor: '#105436', backgroundColor: '#105436', pointRadius: 2, borderWidth: 2, order: 0 },
          { type: 'bar', label: 'Planejado mensal', data: monthly.map(value => value * 100), yAxisID: 'mensal',
            backgroundColor: '#a8d5ba', order: 1 }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { display: false },
          tooltip: { callbacks: { label: context => context.dataset.label + ': ' + percent(context.parsed.y) } }
        },
        scales: {
          mensal: { position: 'left', beginAtZero: true, title: { display: true, text: 'Mensal' },
            ticks: { callback: value => value + '%' } },
          acumulado: { position: 'right', min: 0, max: 100, grid: { drawOnChartArea: false },
            title: { display: true, text: 'Acumulado' }, ticks: { callback: value => value + '%' } }
        }
      },
      plugins: [{
        id: 'planejamentoRotulos',
        afterDatasetsDraw(chart) {
          const { ctx } = chart;
          const bars = chart.getDatasetMeta(1).data;
          const line = chart.getDatasetMeta(0).data;
          if (!bars.length || bars[0].width < 22) return;
          ctx.save();
          ctx.font = '10px sans-serif';
          ctx.textAlign = 'center';
          bars.forEach((bar, index) => {
            const value = chart.data.datasets[1].data[index];
            if (value >= 0.05) {
              ctx.fillStyle = '#2f6b4a';
              ctx.fillText(percent(value), bar.x, bar.y - 4);
            }
            const point = line[index];
            if (point && index % 3 === 2) {
              ctx.fillStyle = '#105436';
              ctx.fillText(percent(chart.data.datasets[0].data[index]), point.x, point.y - 8);
            }
          });
          ctx.restore();
        }
      }]
    });
  }
  let taskRows = [];

  function atualizarHierarquia() {
    for (const entry of taskRows) {
      const { row, parent, toggle, expanded } = entry;
      row.hidden = entry.filterVisible === false || Boolean(parent && (parent.row.hidden || !parent.expanded));
      if (entry.ganttRow) entry.ganttRow.hidden = row.hidden;
      if (toggle) {
        for (const button of [toggle, entry.ganttToggle].filter(Boolean)) {
          button.setAttribute('aria-expanded', String(expanded));
          button.setAttribute('aria-label', (expanded ? 'Recolher ' : 'Expandir ') + entry.description);
          button.textContent = expanded ? '▾' : '▸';
        }
      }
    }
  }

  for (const control of hierarchy.querySelectorAll('button')) {
    control.addEventListener('click', () => {
      const expanded = control.dataset.expand === 'true';
      for (const entry of taskRows) entry.expanded = expanded;
      atualizarHierarquia();
    });
  }
  let obrasCarregadas = false;
  let carregandoObras = false;
  let consulta = 0;

  function aplicarFiltrosTarefas() {
    const selected = groupFilter.value === '' ? null : taskRows[Number(groupFilter.value)];
    const type = typeFilter.value;
    const situation = situationFilter.value;
    const narrowed = Boolean(selected || type || situation);
    let matches = 0;
    for (const entry of taskRows) {
      entry.inSelectedGroup = !selected || entry === selected || Boolean(entry.parent?.inSelectedGroup);
      const milestone = /^(?:\s*\d+\s*[-–—]\s*)?\s*\*/.test(entry.description);
      const typeOk = !type || (type === 'marco' ? milestone : !milestone);
      const situationOk = !situation || entry.situacao === situation;
      entry.filterVisible = entry.inSelectedGroup && typeOk && situationOk;
      if (entry.filterVisible) matches += 1;
    }
    for (let index = taskRows.length - 1; index >= 0; index--) {
      const { parent, filterVisible } = taskRows[index];
      if (parent && filterVisible) {
        parent.filterVisible = true;
        if (narrowed) parent.expanded = true;
      }
    }
    filterStatus.textContent = matches ? '' : 'Nenhuma tarefa corresponde aos filtros.';
    atualizarHierarquia();
  }

  groupFilter.addEventListener('change', aplicarFiltrosTarefas);
  typeFilter.addEventListener('change', aplicarFiltrosTarefas);
  situationFilter.addEventListener('change', aplicarFiltrosTarefas);

  function limparConsulta() {
    consulta += 1;
    button.disabled = !obrasCarregadas;
    table.hidden = true;
    body.replaceChildren();
    taskRows = [];
    filters.hidden = true;
    groupFilter.options.length = 1;
    groupFilter.value = '';
    typeFilter.value = '';
    situationFilter.value = '';
    progressChart.hidden = true;
    chartInstance?.destroy();
    chartInstance = null;
    filterStatus.textContent = '';
    hierarchy.hidden = true;
    gantt.hidden = true;
    ganttAxis.replaceChildren();
    ganttRows.replaceChildren();
    status.textContent = '';
  }

  window[cfg.iniciar] = async function () {
    if (obrasCarregadas || carregandoObras) return;

    carregandoObras = true;
    status.textContent = 'Carregando obras do Landbank…';
    try {
      // Supabase: documentos do Landbank em configuracoes ("landbank/<id>").
      const snapshot = await window.ProjetosBase.tabela();
      const obras = new Map();
      for (const doc of snapshot.docs) {
        const { idSienge, nomeSienge, nomeAprovacao, status: landbankStatus } = doc.data();
        const etapa = String(landbankStatus ?? '').split('|').at(-1).trim().replace(/^\d+(?:\.\d+)*\.?\s+/, '');
        const grupo = cfg.seletor.status.find(s => normal(etapa).replace(/[\s-]+/g, '').startsWith(s));
        if (!grupo) continue;
        // Doação: só obras abertas no Sienge (códigos que não começam com 99), como no Consolidado.
        if (cfg.seletor.todosAbertos && String(idSienge).startsWith('99')) continue;
        // Fora do painel (pedido da Isabella, 23/12/2026): 16200 e concluídos que não sejam 13700 e 13800.
        if (!window.ProjetosBase.noPainel(idSienge, grupo === 'CONCLUIDO')) continue;
        if (Number.isSafeInteger(idSienge) && idSienge > 0 && !obras.has(idSienge)) {
          obras.set(idSienge, { nome: nomeSienge || nomeAprovacao || '', grupo, rotulo: etapa.toUpperCase() });
        }
      }
      const ordem = ([a, x], [b, y]) => cfg.seletor.status.indexOf(x.grupo) - cfg.seletor.status.indexOf(y.grupo) || a - b;
      for (const [id, { nome, rotulo }] of [...obras].sort(ordem)) {
        obra.add(new Option(rotulo + ' | ' + id + (nome ? ' - ' + nome : ''), String(id)));
      }
      obrasCarregadas = obras.size > 0;
      obra.disabled = !obrasCarregadas;
      limparConsulta();
      if (!obrasCarregadas) status.textContent = 'Nenhuma obra ' + (cfg.nome === 'doacao' ? 'em Obra, Doação ou Concluído' : 'em Aprovação') + ' com ID Sienge encontrada no Landbank.';
    } catch (error) {
      console.error('Falha ao carregar obras do Landbank', error);
      status.textContent = 'Não foi possível carregar as obras. Abra ' + (cfg.nome === 'doacao' ? 'Doação' : 'Aprovação') + ' novamente para tentar de novo.';
    } finally {
      carregandoObras = false;
    }
  };

  obra.addEventListener('change', () => {
    limparConsulta();
    if (obra.value && !planningPanel.hidden && obrasCarregadas) form.requestSubmit();
  });
  // Ao abrir a aba com um projeto já escolhido, consulta sozinho (como o Orçamento), sem o botão
  // "Consultar planejamento" (pedido da Isabella, 28/12/2026: painel no padrão dos outros).
  new MutationObserver(() => {
    if (!planningPanel.hidden && obra.value && obrasCarregadas && !body.rows.length && !form.dataset.consultando) form.requestSubmit();
  }).observe(planningPanel, { attributes: true, attributeFilter: ['hidden'] });

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (!window.hasCrmPerm('mod_projetos')) return;
    limparConsulta();
    const current = consulta;
    const buildingId = obra.value;
    button.disabled = true;
    status.textContent = 'Consultando o planejamento no Sienge…';
    try {
      const tasks = await D.tarefas(buildingId);
      if (current !== consulta || !window.hasCrmPerm('mod_projetos')) return;
      let measurements = null;
      let measurementError = null;
      if (tasks.length) {
        status.textContent = 'Consultando as medições no Sienge…';
        try {
          const result = await D.medicoes(buildingId, tasks.map(task => task.id));
          measurements = result.measured;
          measurementError = result.itemError;
        } catch (error) {
          measurementError = error;
        }
      }
      const pesosArquivo = D.pesos ? await D.pesos(buildingId).catch(() => null) : null;
      if (current !== consulta || !window.hasCrmPerm('mod_projetos')) return;
      const today = Date.parse(todayFormat.format(new Date()));
      tasks.sort((a, b) => a.presentationId - b.presentationId);
      const rows = document.createDocumentFragment();
      taskRows = agruparAtividades(tasks, measurements, Boolean(measurements && !measurementError), pesosArquivo?.pesos);
      for (const entry of taskRows) {
        const { task, parent, level, measured } = entry;
        const row = document.createElement('tr');
        entry.row = row;
        const start = Date.parse(task.startDate);
        const finish = Date.parse(task.finishDate);
        entry.start = start;
        entry.finish = finish;
        const days = Number.isFinite(start) && finish >= start ? (finish - start) / dayMs + 1 : null;
        const elapsedDays = (today - start) / dayMs;
        const overdue = days === null || measured === null
          ? null
          : measured >= 100 ? 0 : Math.max(0, Math.floor(elapsedDays - days * Math.max(0, measured) / 100));
        entry.situacao = measured >= 100 ? 'concluida'
          : overdue > 0 ? 'atrasada'
            : (measured > 0 || start <= today) ? 'andamento' : 'iniciar';

        // Colunas do Power BI: Nível 2 | Nível 3 | Tarefa (o texto vai na coluna do nível dele).
        const nameColumn = level <= 2 ? 0 : level === 3 ? 1 : 2;
        for (let column = 0; column < 3; column++) {
          const cell = row.insertCell();
          cell.className = 'planejamento-nivel';
          if (column !== nameColumn) continue;
          const name = document.createElement('span');
          name.textContent = String(task.presentationId).padStart(3, '0') + ' - '
            + entry.description.replace(/^\s*[-–—]\s*/, '');
          name.title = name.textContent;
          cell.append(name);
          if (level > 4) cell.style.paddingInlineStart = (0.7 + (level - 4) * 0.75) + 'rem';
          if (task.summary) cell.style.fontWeight = '700';
          entry.nameCell = cell;
        }
        const untilDays = date => Number.isFinite(date) && date >= today ? Math.round((date - today) / dayMs) : null;
        const values = [dateLabel(task.startDate), dateLabel(task.finishDate), task.duration, days,
          days === null ? null : monthFormat.format(days / 30.4375)];
        for (const value of values) row.insertCell().textContent = value ?? '—';
        const progressCell = row.insertCell();
        progressCell.textContent = measured === null ? '—' : percentageFormat.format(measured / 100);
        const notes = [];
        if (entry.stageWeight > 0) {
          notes.push(entry.unknownStageProgress
            ? 'Há etapas sem peso correspondente ou sem medição disponível.'
            : 'Avanço ponderado pelos pesos físicos das etapas do cronograma.');
        }
        if (overdue > 0) notes.push(overdue + (overdue === 1 ? ' dia' : ' dias') + ' de atraso pelo percentual medido.');
        progressCell.title = notes.join(' ');
        if (measured >= 100) progressCell.style.color = '#166534';
        else if (overdue > 0) progressCell.style.color = '#b91c1c';
        for (const value of [untilDays(start), untilDays(finish)]) row.insertCell().textContent = value ?? '—';

        if (parent && !parent.toggle) {
          const toggle = document.createElement('button');
          toggle.type = 'button';
          toggle.className = 'btn btn-secondary btn-sm';
          toggle.style.marginInlineEnd = '0.5rem';
          toggle.addEventListener('click', () => {
            parent.expanded = !parent.expanded;
            atualizarHierarquia();
          });
          parent.nameCell.prepend(toggle);
          parent.toggle = toggle;
        }
        rows.append(row);
      }
      body.append(rows);
      renderizarGantt();
      renderizarAvanco();
      taskRows.forEach((entry, index) => {
        if (!entry.toggle) return;
        const indent = ' '.repeat(Math.min(entry.level - 1, 5));
        groupFilter.add(new Option(indent + entry.task.presentationId + ' · ' + entry.description, String(index)));
      });
      hierarchy.hidden = groupFilter.options.length === 1;
      groupFilter.disabled = hierarchy.hidden;
      filters.hidden = !taskRows.length;
      atualizarHierarquia();
      table.hidden = tasks.length === 0;
      status.textContent = tasks.length
        ? tasks.length + (tasks.length === 1 ? ' atividade encontrada.' : ' atividades encontradas.')
        : 'Nenhuma atividade encontrada para esta obra e unidade.';
      if (tasks.length && D.pesos) {
        status.textContent += pesosArquivo?.pesos
          ? ' Avanço pelos pesos da planilha ' + (pesosArquivo.arquivo || '') + '.'
          : ' Sem planilha de pesos para este projeto: avanço pelos pesos das etapas e ' + (cfg.nome === 'doacao' ? 'partes iguais dentro de cada etapa.' : 'pela duração das tarefas.');
      }
      if (measurements?.size) {
        status.textContent += ' Medição acumulada encontrada para ' + measurements.size
          + (measurements.size === 1 ? ' atividade.' : ' atividades.');
      } else if (tasks.length && !measurementError) {
        status.textContent += ' Nenhuma medição acumulada foi encontrada para essas atividades.';
      }
      if (measurementError) {
        console.error('Falha ao consultar as medições do planejamento', measurementError);
        const etapa = measurementError.measurementStage === 'itens' ? 'os itens' : 'a lista';
        const motivo = measurementError.status ? 'HTTP ' + measurementError.status : 'resposta inválida';
        status.textContent += ' Não foi possível ler ' + etapa + ' das medições (' + motivo + ').';
        if (measurements?.size) status.textContent += ' A tabela mostra apenas os percentuais confirmados.';
      }
    } catch (error) {
      if (current !== consulta) return;
      if (error.status === 401 || error.status === 403) {
        status.textContent = 'A consulta foi recusada. Confira sua sessão no Integra e o acesso da integração ao Planejamento do Sienge.';
      } else if (error.status === 404) {
        status.textContent = 'Planejamento indisponível para a unidade construtiva ' + cfg.unidade + ' desta obra.';
      } else {
        console.error('Falha ao consultar o planejamento', error);
        status.textContent = 'Não foi possível carregar o planejamento. Tente consultar novamente.';
      }
    } finally {
      if (current === consulta) button.disabled = false;
    }
  });
  }

  window.ProjetosPaineis.forEach(montar);
})();
