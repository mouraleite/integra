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
  const C = window.ProjetosComprometidos;
  const refresh = document.getElementById(cfg.id('projetos-orcamento-atualizar-comprometidos'));
  const refreshInfo = document.getElementById(cfg.id('projetos-orcamento-comprometidos-info'));
  const docsTable = table.querySelector('.orcamento-documentos table');
  const docsBody = docsTable.querySelector('tbody');
  const docsTotal = docsTable.querySelector('tfoot td');
  const kpis = dashboard.querySelectorAll('.orc-pbi-kpis strong');
  const dataBr = new Intl.DateTimeFormat('pt-BR', {day: '2-digit', month: '2-digit', year: 'numeric'});
  const dataHora = new Intl.DateTimeFormat('pt-BR', {day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit'});
  let atual = null; // {resumo, entries, roots, itens, selecionado}

  function clearItems() {
    table.hidden = true;
    dashboard.hidden = true;
    activeStage = null;
    clearStage.hidden = true;
    stageChart?.destroy();
    stageChart = null;
    body.replaceChildren();
    atual = null;
    for (const k of kpis) if (k.id !== budgetTotal.id) k.textContent = '—';
    mensagemLancamentos('Clique num item da estrutura orçamentária para ver os comprometidos dele.');
  }

  function mensagemLancamentos(texto) {
    const row = docsBody.insertRow();
    docsBody.replaceChildren(row);
    const cell = row.insertCell();
    cell.colSpan = 10;
    cell.textContent = texto;
    docsTotal.textContent = '—';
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
        row.classList.add('orcamento-clicavel');
        row.title = 'Clique para ver os comprometidos deste item';
        row.addEventListener('click', event => {
          if (event.target.closest('button')) return;
          selecionarItem(entry);
        });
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
    return {roots, entries, total};
  }

  const money = value => numberLabel(value, currency);
  const fmtData = texto => {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(texto || '');
    return m ? m[3] + '/' + m[2] + '/' + m[1] : '—';
  };

  // Soma os valores das folhas em cada grupo da estrutura.
  function valoresDoNo(node, porItem) {
    if (!node.children.length) {
      const v = porItem[String(node.item?.wbsCode || '').trim()];
      node.fin = v ? {...v} : null;
      return node.fin;
    }
    let soma = null;
    for (const filho of node.children) {
      const v = valoresDoNo(filho, porItem);
      if (!v) continue;
      soma = soma || {I: 0, N: 0, T: 0, Y: 0, P: 0, L: 0};
      for (const k of ['I', 'N', 'T', 'Y', 'P', 'L']) soma[k] += v[k] || 0;
    }
    node.fin = soma;
    return soma;
  }

  function preencherLinha(cells, v) {
    if (!v) return;
    // Avanço financeiro: % medido da matriz planejamento × orçamento (grupos e total: valor medido ÷ orçado).
    cells[1].textContent = v.I > 0 ? number.format(v.L / v.I * 100) + '%' : (Number.isFinite(v.G) ? number.format(v.G) + '%' : '—');
    cells[3].textContent = money(v.Y);
    cells[4].textContent = money(v.T);
    cells[5].textContent = money(v.I - v.Y);
    cells[6].textContent = money(v.I - v.T);
    cells[7].textContent = money(v.N);
    cells[8].textContent = money(v.T - v.N); // A realizar = comprometido − realizado
    cells[9].textContent = money(v.P);
    for (const i of [5, 6]) cells[i].classList.toggle('orcamento-negativo', cells[i].textContent.includes('-'));
  }

  function selecionarItem(entry) {
    if (!atual) return;
    for (const e of atual.entries) e.row.classList.toggle('is-selecionado', e === entry);
    atual.selecionado = entry;
    if (!atual.resumo) {
      mensagemLancamentos('Os comprometidos desta obra ainda não foram lidos do Sienge. Clique em "Atualizar agora".');
      return;
    }
    const codigo = String(entry.node.item?.wbsCode || entry.node.code || '').trim();
    const nomes = {};
    for (const i of atual.itens) nomes[String(i.wbsCode || '').trim()] = i.description;
    const lista = atual.resumo.lancamentos
      .filter(l => !codigo || l.it === codigo || l.it.startsWith(codigo + '.'))
      .sort((a, b) => (b.vc || b.dt).localeCompare(a.vc || a.dt) || a.it.localeCompare(b.it));
    if (!lista.length) {
      mensagemLancamentos('Nenhum comprometido em ' + [codigo, entry.node.item?.description].filter(Boolean).join(' · ') + '.');
      return;
    }
    docsBody.replaceChildren();
    let total = 0;
    for (const l of lista) {
      const row = docsBody.insertRow();
      if (l.p) row.className = 'orcamento-previsao';
      // Data = vencimento da parcela; Categoria = situação (Realizado, A realizar ou Previsão), como no Power BI.
      const valores = [fmtData(l.vc || l.dt), l.or || '—', String(l.tit), String(l.par ?? ''), l.doc,
        l.num || '—', l.forn || '—', money(l.c), l.s || (l.p ? 'PREVISÃO' : '—'), [l.it, nomes[l.it]].filter(Boolean).join(' · ')];
      valores.forEach((texto, i) => {
        const cell = row.insertCell();
        cell.textContent = texto;
        if (i === 7) cell.className = 'is-num';
      });
      total += l.c;
    }
    docsTotal.textContent = money(total);
  }

  async function preencherFinanceiro(id, itens, montagem) {
    atual = {resumo: null, itens, ...montagem, selecionado: null};
    const unidade = String(Number(sheets.value));
    if (!['1', '10'].includes(unidade) || !C) {
      refreshInfo.textContent = 'Comprometidos só das planilhas 1 (Aprovação) e 10 (Doação).';
      return;
    }
    let resumo = null;
    try {
      resumo = await C.resumoObra(obra.value, D, unidade, itens);
    } catch (erro) {
      console.error('Falha ao calcular os comprometidos', erro);
      if (id === request && atual) {
        refreshInfo.textContent = 'Não foi possível calcular a tendência agora (' + (erro.message || 'erro no Sienge') + ').';
        return;
      }
    }
    if (id !== request || !atual) return;
    mostrarInfo();
    if (!resumo) return;
    atual.resumo = resumo;
    for (const root of montagem.roots) valoresDoNo(root, resumo.porItem);
    for (const entry of montagem.entries) preencherLinha(entry.row.cells, entry.node.fin);
    const foot = table.querySelector('.orcamento-matriz tfoot tr').cells;
    preencherLinha(foot, resumo.total);
    const t = resumo.total;
    kpis[1].textContent = money(t.Y);
    kpis[2].textContent = Number.isFinite(resumo.idt) ? number.format(resumo.idt) : '—';
    kpis[3].textContent = money(t.I - t.Y);
    renderComparison(t.I, t);
    if (stageChart) {
      const stages = montagem.roots.flatMap(root => root.children.length ? root.children : [root]);
      stageChart.data.datasets.push(
        {label: 'Tendência', data: stages.map(s => s.fin?.Y ?? 0), backgroundColor: '#e08a4f'},
        {label: 'Comprometido', data: stages.map(s => s.fin?.T ?? 0), backgroundColor: '#9aa6b2'}
      );
      stageChart.options.plugins.tooltip.callbacks.label = context => context.dataset.label + ': ' + currency.format(context.parsed.y);
      stageChart.update();
    }
    for (const legenda of dashboard.querySelectorAll('.orc-pbi-legenda span[title]')) legenda.removeAttribute('title');
  }

  async function mostrarInfo(estado) {
    if (!refreshInfo) return;
    if (estado?.etapa === 'lendo') {
      refreshInfo.textContent = 'Lendo os títulos no Sienge… ' + Math.round(100 * estado.feito / estado.total) + '%';
      return;
    }
    if (estado?.etapa === 'gravando') { refreshInfo.textContent = 'Gravando os comprometidos…'; return; }
    if (estado?.etapa === 'erro') { refreshInfo.textContent = 'Não foi possível atualizar os comprometidos no Sienge.'; return; }
    if (C?.atualizando) { refreshInfo.textContent = 'Atualizando os comprometidos…'; return; }
    try {
      const dados = obra.value ? await C.ler(obra.value) : null;
      refreshInfo.textContent = dados?.atualizadoEm
        ? 'Comprometidos de ' + dataHora.format(new Date(dados.atualizadoEm))
        : 'Comprometidos desta obra ainda não lidos: clique em "Atualizar agora".';
    } catch (e) {
      refreshInfo.textContent = '';
    }
  }

  function renderComparison(total, fin) {
    const maximo = Number.isFinite(total) && total > 0 ? total * 1.2 : undefined;
    gauge.replaceChildren(window.AprovacaoDados.velocimetro('Tendência', fin ? fin.Y : null,
      fin && total > 0 ? fin.Y / total : null, fin ? total : null, '#3b82c4',
      fin ? 'Tendência × orçado (marcador). Entre parênteses, o IDT.' : 'A tendência aparece depois que os comprometidos da obra forem lidos do Sienge.',
      {rotuloMin: '0', rotuloMax: maximo ? number.format(maximo) : '', max: maximo, formato: value => number.format(value)}));
    const rows = [
      ['Orçado', total, '#4a86c8'],
      ['Tendência', fin ? fin.Y : null, '#e08a4f'],
      ['Comprometido', fin ? fin.T : null, '#9aa6b2'],
      ['Desvio tend.', fin ? fin.I - fin.Y : null, '#5cb88f']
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
        const parte = total > 0 ? value / total * 100 : null;
        if (parte !== null) bar.style.width = Math.min(100, parte) + '%';
        const text = document.createElement('b');
        text.textContent = number.format(value) + (parte !== null ? ' (' + number.format(parte) + '%)' : '');
        bar.append(text);
        track.append(bar);
      } else {
        track.textContent = Number.isFinite(value) && value < 0 ? number.format(value) : '—';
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
      if (items.length) preencherFinanceiro(id, items, renderBudget(items));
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
      let result = await D.planilhasOrcamento(obra.value);
      if (id !== request || !window.hasCrmPerm('mod_projetos')) return;
      // Unidade construtiva fixa (pedido da Isabella, 21/12/2026): Aprovação na 1 e Doação na 10; as outras
      // planilhas não aparecem.
      const fixa = true;
      if (fixa) result = result.filter(sheet => Number(sheet.id) === cfg.planilha);
      for (const sheet of result) {
        sheets.add(new Option(sheet.description ? sheet.id + ' — ' + sheet.description : String(sheet.id), String(sheet.id)));
      }
      sheets.disabled = fixa || result.length === 0;
      status.textContent = result.length ? 'Selecione uma planilha de orçamento.'
        : fixa ? 'Esta obra não tem a unidade construtiva ' + cfg.planilha + ' no orçamento do Sienge.' : 'Nenhuma planilha de orçamento encontrada.';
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

  if (C) {
    C.ouvir(estado => {
      mostrarInfo(estado);
      refresh.disabled = estado.etapa === 'lendo' || estado.etapa === 'gravando';
      if (estado.etapa === 'pronto' && !budgetPanel.hidden && obra.value && sheets.value) loadItems();
    });
    refresh.addEventListener('click', () => {
      if (C.atualizando) return;
      refresh.disabled = true;
      C.atualizar({forcar: true}).catch(() => {}).finally(() => { refresh.disabled = false; });
    });
    budgetTab?.addEventListener('click', () => { C.autoAtualizar(); mostrarInfo(); });
    obra.addEventListener('change', () => mostrarInfo());
  }
  }

  window.ProjetosPaineis.forEach(montar);
})();
