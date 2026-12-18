(() => {
  // Um painel por configuração de js/projetos/paineis.js (Aprovação e Doação).
  function montar(cfg) {
  const D = cfg.dados();
  const obra = document.getElementById(cfg.id('projetos-planejamento-obra'));
  const consultar = document.getElementById(cfg.id('projetos-orcamento-consultar'));
  const sheets = document.getElementById(cfg.id('projetos-orcamento-planilha'));
  const status = document.getElementById(cfg.id('projetos-orcamento-status'));
  const table = document.getElementById(cfg.id('projetos-orcamento-tabela'));
  const body = table.querySelector('tbody');
  const dashboard = document.getElementById(cfg.id('projetos-orcamento-resumo'));
  const budgetTotal = document.getElementById(cfg.id('projetos-orcamento-total'));
  const tableTotal = document.getElementById(cfg.id('projetos-orcamento-total-tabela'));
  const columnsCanvas = document.getElementById(cfg.id('projetos-orcamento-colunas'));
  const gauge = document.getElementById(cfg.id('projetos-orcamento-velocimetro'));
  const comparison = document.getElementById(cfg.id('projetos-orcamento-comparativo'));
  const budgetPanel = document.getElementById(cfg.id('projetos-aprovacao-orcamento'));
  const budgetTab = document.getElementById(cfg.id('projetos-aprovacao-abrir-orcamento'));
  const number = new Intl.NumberFormat('pt-BR', {minimumFractionDigits: 2, maximumFractionDigits: 2});
  let stageChart = null;
  let loadedFor = null;
  const clearStage = document.getElementById(cfg.id('projetos-orcamento-limpar-etapa'));
  let activeStage = null;
  const currency = new Intl.NumberFormat('pt-BR', {style: 'currency', currency: 'BRL'});
  const codes = new Intl.Collator('pt-BR', {numeric: true});
  let request = 0;

  function clearItems() {
    table.hidden = true;
    dashboard.hidden = true;
    activeStage = null;
    clearStage.hidden = true;
    stageChart?.destroy();
    stageChart = null;
    body.replaceChildren();
  }

  function setError(error, subject) {
    console.error('Falha ao consultar ' + subject + ' do orçamento', error);
    const cause = error.status ? ' (HTTP ' + error.status + ')' : '';
    status.textContent = 'Não foi possível consultar ' + subject + ' no Sienge' + cause + '.';
  }

  function numberLabel(value, formatter) {
    return Number.isFinite(value) ? formatter.format(value) : '—';
  }

  function buildStructure(items) {
    const groups = new Map();
    const roots = [];
    for (const item of items) {
      const code = String(item.wbsCode ?? '').trim();
      const parts = code.split('.');
      while (parts.length > 1 && /^0+$/.test(parts.at(-1))) parts.pop();
      if (!parts[0]) {
        roots.push({code: '', item, children: [], total: item.totalPrice});
        continue;
      }
      let parent = null;
      for (let depth = 1; depth <= parts.length; depth++) {
        const key = parts.slice(0, depth).join('.');
        let group = groups.get(key);
        if (!group) {
          group = {code: key, parent, children: []};
          groups.set(key, group);
          (parent ? parent.children : roots).push(group);
        }
        parent = group;
      }
      parent.item = item;
    }

    function totalize(siblings) {
      siblings.sort((a, b) => codes.compare(a.code, b.code));
      let total = null;
      for (const node of siblings) {
        const childrenTotal = totalize(node.children);
        node.total = childrenTotal ?? node.item?.totalPrice;
        if (Number.isFinite(node.total)) total = (total ?? 0) + node.total;
      }
      return total;
    }
    return {roots, total: totalize(roots)};
  }
  D.estruturaOrcamento = buildStructure;

  function renderBudget(items) {
    const {roots, total} = buildStructure(items);
    budgetTotal.textContent = numberLabel(total, currency);
    tableTotal.textContent = budgetTotal.textContent;
    const stages = roots.flatMap(root => root.children.length ? root.children : [root]);
    const max = Math.max(0, ...stages.map(stage => stage.total ?? 0));
    const entries = [];

    function updateVisibility() {
      for (const entry of entries) {
        const included = !activeStage || entry.node === activeStage
          || entry.ancestors.includes(activeStage)
          || entriesByNode.get(activeStage)?.ancestors.includes(entry.node);
        entry.row.hidden = !included || entry.ancestors.some(node => !entriesByNode.get(node).expanded);
      }
      if (stageChart) {
        stageChart.data.datasets[0].backgroundColor = stages.map(stage => !activeStage || stage === activeStage ? '#4a86c8' : '#c9d9ec');
        stageChart.update('none');
      }
      clearStage.hidden = !activeStage;
    }

    function addRows(nodes, ancestors = []) {
      for (const node of nodes) {
        const row = document.createElement('tr');
        const entry = {node, row, ancestors, expanded: ancestors.length === 0};
        entries.push(entry);
        const label = row.insertCell();
        label.style.paddingInlineStart = (0.75 + ancestors.length * 1) + 'rem';
        const name = node.item?.description || node.code;
        if (node.children.length) {
          row.className = 'orcamento-grupo';
          const button = document.createElement('button');
          button.type = 'button';
          button.className = 'planejamento-gantt-toggle';
          function setExpanded(expanded) {
            entry.expanded = expanded;
            button.textContent = expanded ? '−' : '+';
            button.setAttribute('aria-expanded', String(expanded));
            button.setAttribute('aria-label', (expanded ? 'Recolher ' : 'Expandir ') + name);
          }
          entry.setExpanded = setExpanded;
          setExpanded(entry.expanded);
          button.addEventListener('click', () => {
            setExpanded(!entry.expanded);
            updateVisibility();
          });
          label.append(button);
        }
        const text = document.createElement('span');
        text.textContent = [node.code, node.item?.description].filter(Boolean).join(' · ') || '—';
        label.append(text);
        for (let col = 1; col < 10; col++) {
          row.insertCell().textContent = col === 2 ? numberLabel(node.total, currency) : '—';
        }
        body.append(row);
        addRows(node.children, [...ancestors, node]);
      }
    }
    addRows(roots);
    const entriesByNode = new Map(entries.map(entry => [entry.node, entry]));
    function selectStage(stage) {
      activeStage = activeStage === stage ? null : stage;
      if (activeStage) {
        const entry = entriesByNode.get(stage);
        for (const node of [...entry.ancestors, stage]) entriesByNode.get(node).setExpanded?.(true);
      }
      updateVisibility();
    }
    if (window.Chart && columnsCanvas) {
      stageChart = new window.Chart(columnsCanvas, {
        type: 'bar',
        data: {
          labels: stages.map(stage => stage.item?.description || stage.code || 'Sem código'),
          datasets: [{label: 'Orçado', data: stages.map(stage => stage.total ?? 0), backgroundColor: '#4a86c8'}]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          layout: {padding: {top: 64}},
          plugins: {
            legend: {display: false},
            tooltip: {callbacks: {label: context => 'Orçado: ' + currency.format(context.parsed.y)}}
          },
          scales: {
            x: {ticks: {autoSkip: false, maxRotation: 55, minRotation: 35, font: {size: 10}}},
            y: {beginAtZero: true, ticks: {callback: value => number.format(value / 1000).replace(/,00$/, '') + ' mil'}}
          },
          onClick: (_event, elements) => { if (elements.length) selectStage(stages[elements[0].index]); },
          onHover: (event, elements) => { event.native.target.style.cursor = elements.length ? 'pointer' : 'default'; }
        },
        plugins: [{
          id: 'orcamentoRotulos',
          afterDatasetsDraw(chartRef) {
            const {ctx} = chartRef;
            ctx.save();
            ctx.font = '10px sans-serif';
            ctx.fillStyle = '#1c2e24';
            ctx.textAlign = 'left';
            ctx.textBaseline = 'middle';
            chartRef.getDatasetMeta(0).data.forEach((bar, index) => {
              ctx.save();
              ctx.translate(bar.x, bar.y - 4);
              ctx.rotate(-Math.PI / 2);
              ctx.fillText(number.format(chartRef.data.datasets[0].data[index]), 0, 0);
              ctx.restore();
            });
            ctx.restore();
          }
        }]
      });
    }
    renderComparison(total);

    clearStage.onclick = () => {
      activeStage = null;
      updateVisibility();
    };
    updateVisibility();
    dashboard.hidden = false;
    table.hidden = false;
  }

  function renderComparison(total) {
    gauge.replaceChildren(window.AprovacaoDados.velocimetro('Tendência', null, null, null, '#3b82c4',
      'A tendência vem do relatório de custo por nível do Sienge (IDT), ainda sem consulta pela API.',
      {rotuloMin: '0', rotuloMax: '', formato: value => number.format(value)}));
    const rows = [
      ['Orçado', total, '#4a86c8'],
      ['Tendência', null],
      ['Comprometido', null],
      ['Desvio tend.', null]
    ];
    comparison.replaceChildren();
    const head = document.createElement('div');
    head.className = 'orc-pbi-comp-topo';
    head.textContent = Number.isFinite(total) && total > 0 ? '100%' : '';
    comparison.append(head);
    for (const [label, value, color] of rows) {
      const row = document.createElement('div');
      row.className = 'orc-pbi-comp-linha';
      const name = document.createElement('span');
      name.textContent = label;
      const track = document.createElement('span');
      track.className = 'orc-pbi-comp-faixa';
      if (Number.isFinite(value) && value > 0) {
        const bar = document.createElement('i');
        bar.style.background = color;
        const text = document.createElement('b');
        text.textContent = number.format(value) + ' (100,00%)';
        bar.append(text);
        track.append(bar);
      } else {
        track.textContent = '—';
      }
      row.append(name, track);
      comparison.append(row);
    }
  }

  function autoLoad() {
    if (!budgetPanel.hidden && obra.value && loadedFor !== obra.value && !consultar.disabled) consultar.click();
  }

  async function loadItems() {
    if (!obra.value || !window.hasCrmPerm('mod_projetos')) return;
    const id = ++request;
    clearItems();
    if (!sheets.value) {
      status.textContent = 'Selecione uma planilha de orçamento.';
      return;
    }
    status.textContent = 'Consultando itens do orçamento…';
    try {
      const items = await D.itensOrcamento(obra.value, sheets.value);
      if (id !== request || !window.hasCrmPerm('mod_projetos')) return;
      if (items.length) renderBudget(items);
      status.textContent = items.length
        ? items.length + (items.length === 1 ? ' item encontrado.' : ' itens encontrados.')
        : 'A planilha selecionada não tem itens.';
    } catch (error) {
      if (id === request) setError(error, 'os itens do orçamento');
    }
  }

  obra.addEventListener('change', () => {
    request += 1;
    consultar.disabled = !obra.value;
    sheets.options.length = 1;
    sheets.disabled = true;
    clearItems();
    status.textContent = obra.value ? '' : 'Selecione um projeto para consultar o orçamento.';
    loadedFor = null;
    autoLoad();
  });
  budgetTab?.addEventListener('click', () => setTimeout(autoLoad, 0));
  consultar.addEventListener('click', async () => {
    if (!obra.value || !window.hasCrmPerm('mod_projetos')) return;
    const id = ++request;
    loadedFor = obra.value;
    consultar.disabled = true;
    sheets.options.length = 1;
    sheets.disabled = true;
    clearItems();
    status.textContent = 'Consultando planilhas do orçamento…';
    try {
      const result = await D.planilhasOrcamento(obra.value);
      if (id !== request || !window.hasCrmPerm('mod_projetos')) return;
      for (const sheet of result) {
        sheets.add(new Option(sheet.description ? sheet.id + ' — ' + sheet.description : String(sheet.id), String(sheet.id)));
      }
      sheets.disabled = result.length === 0;
      status.textContent = result.length ? 'Selecione uma planilha de orçamento.' : 'Nenhuma planilha de orçamento encontrada.';
      // Aprovação usa a planilha 1 (Custos Projetos e Regularizações) e Doação a 10, como o Power BI e o Resumo.
      const preferred = result.length === 1 ? result[0] : result.find(sheet => Number(sheet.id) === cfg.planilha);
      if (preferred) {
        sheets.value = String(preferred.id);
        consultar.disabled = false;
        await loadItems();
      }
    } catch (error) {
      if (id === request) {
        loadedFor = null;
        setError(error, 'as planilhas do orçamento');
      }
    } finally {
      if (id === request) consultar.disabled = false;
    }
  });
  sheets.addEventListener('change', loadItems);
  }

  window.ProjetosPaineis.forEach(montar);
})();
