(() => {
  // Um painel por configuração de js/projetos/paineis.js (Aprovação e Doação).
  function montar(cfg) {
  // Consolidado (Projetos > Aprovação), no layout do painel do Power BI: todos os projetos do Landbank
  // agrupados por status, com as datas marco e o avanço físico lidos no Sienge projeto a projeto.
  // Só leitura: nada é gravado; os resultados ficam guardados enquanto a página está aberta.
  const D = cfg.dados();
  // Regra dos concluídos sempre pela etapa de doação do planejamento da Aprovação (unidade 1).
  const DA = window.AprovacaoDados;
  const painel = document.getElementById(cfg.id('projetos-aprovacao-consolidado'));
  const aba = document.getElementById(cfg.id('projetos-aprovacao-abrir-consolidado'));
  const obra = document.getElementById(cfg.id('projetos-planejamento-obra'));
  if (!D?.calculo || !painel || !aba || !obra) return;

  const el = id => document.getElementById(cfg.id(id));
  const status = el('projetos-consolidado-status');
  const atualizar = el('projetos-consolidado-atualizar');
  const totalProjetos = el('projetos-consolidado-projetos');
  const totalMunicipios = el('projetos-consolidado-municipios');
  const canvasStatus = el('projetos-consolidado-status-grafico');
  const canvasRegistro = el('projetos-consolidado-registro');
  const C = cfg.consolidado;
  const corpo = el('projetos-consolidado-tabela').querySelector('tbody');

  // Pedido da Isabella (18/12/2026): Standby, Aprovação, Obra e Doação; concluídos só enquanto não fez
  // 1 ano desde a última tarefa de doação (etapa "Doações e as built" do planejamento no Sienge).
  // Doação (18/12/2026): Obra, Doação e Concluído, com as datas marco TVO, LO, energia, água e esgoto e hipoteca.
  const ORDEM = C.status;
  const NOMES = { STANDBY: 'STANDBY', APROVACAO: 'APROVAÇÃO', OBRA: 'OBRA', DOACAO: 'DOAÇÃO', CONCLUIDO: 'CONCLUÍDO' };
  const UM_ANO_MS = 365 * 86400000;
  const COLUNAS_MARCO = C.marcos;
  // Datas realizadas dos marcos na Tabela de Projetos (banco do Integra, projetos_tabela).
  const CAMPOS_REALIZADO = C.realizados;
  const diaMs = 86400000;
  const hojeTexto = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' });
  const pct = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 });
  const indice = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

  const normal = texto => String(texto ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().trim();
  const marco = texto => /^(?:\s*\d+\s*[-–—]\s*)?\s*\*/.test(texto || '');
  const data = texto => {
    const p = /^(\d{4})-(\d{2})-(\d{2})/.exec(texto || '');
    return p ? p[3] + '/' + p[2] + '/' + p[1] : '';
  };

  let projetos = [];
  let execucao = 0;
  let carregado = false;
  let graficoStatus = null;
  let graficoRegistro = null;

  // Mesmas contas do Resumo do projeto: avanço previsto até hoje pelos pesos do Planejamento,
  // medido no Sienge, IDP = medido ÷ previsto e data marco = término da última tarefa marco (*) da etapa.
  async function calcularProjeto(id, Dx = D) {
    const tarefas = await Dx.tarefas(id);
    if (!tarefas.length) return { semPlanejamento: true };
    const medicoes = await Dx.medicoes(id, tarefas.map(t => t.id));
    // Doação: previsto até a data da última medição (referência do mês), como no Resumo e no Power BI.
    const ultima = cfg.referenciaMedicao && Dx === D ? await Dx.ultimaMedicao(id).catch(() => null) : null;
    const hoje = /^\d{4}-\d{2}-\d{2}/.test(ultima?.data || '')
      ? Date.parse(ultima.data.slice(0, 10)) : Date.parse(hojeTexto.format(new Date()));
    const ordenadas = [...tarefas].sort((a, b) => a.presentationId - b.presentationId);
    const pesosArquivo = Dx.pesos ? await Dx.pesos(id).catch(() => null) : null;
      const entradas = D.calculo.agruparAtividades(ordenadas, medicoes.measured,
        Boolean(medicoes.measured && !medicoes.itemError), pesosArquivo?.pesos);
    const { leaves, total, children } = D.calculo.calcularPesos(entradas);
    // Doação sem nenhuma medição no Sienge: previsto 0% e IDP 1,00, como no Power BI (pedido da Isabella, 18/12/2026).
    const semMedicao = Boolean(cfg.referenciaMedicao && Dx === D && !ultima);
    const fracao = e => semMedicao || hoje < e.start ? 0 : hoje >= e.finish ? 1 : ((hoje - e.start) / diaMs + 1) / ((e.finish - e.start) / diaMs + 1);
    const previsto = semMedicao ? 0 : total > 0 ? leaves.reduce((s, e) => s + e.share * fracao(e), 0) / total * 100 : null;
    const raizes = entradas.filter(e => !e.parent);
    const pesoRaizes = raizes.reduce((s, e) => s + e.share, 0);
    const medidoCalc = raizes.every(e => Number.isFinite(e.measured)) && pesoRaizes > 0
      ? raizes.reduce((s, e) => s + e.share * e.measured, 0) / pesoRaizes : null;
    const medido = semMedicao ? 0 : medidoCalc;
    const descende = (e, ancestral) => { for (let p = e.parent; p; p = p.parent) if (p === ancestral) return true; return false; };
    const marcos = COLUNAS_MARCO.map(coluna => {
      const etapa = entradas.find(e => e.level === 2 && coluna.etapa(D.calculo.etapaPlanejamento(e.description)));
      if (!etapa) return null;
      const ultimo = entradas.filter(t => !children.has(t) && marco(t.description) && descende(t, etapa)).at(-1);
      return ultimo ? { data: ultimo.task.finishDate, feito: ultimo.measured >= 100, tarefa: ultimo.description } : null;
    });
    const etapaDoacao = entradas.filter(e => e.level === 2 && /^DOAC/.test(D.calculo.etapaPlanejamento(e.description))).at(-1);
    const fimDoacao = etapaDoacao && Number.isFinite(etapaDoacao.finish) ? etapaDoacao.finish : null;
    // IDT pelo Custo por Nível do Sienge guardado no banco (último baixado): tendência ÷ orçado.
    const cn = Dx === D ? await window.ProjetosAtualizacao?.custoNivel(cfg.planilha, id).catch(() => null) : null;
    const idt = cn?.total?.orcado > 0 ? cn.total.tendencia / cn.total.orcado : null;
    return {
      previsto, medido, idt, idtEm: cn?.baixadoEm || null,
      doacao: etapaDoacao ? { fim: fimDoacao, feita: etapaDoacao.measured >= 100 } : null,
      idp: semMedicao ? 1 : Number.isFinite(medido) && previsto > 0 ? medido / previsto : null,
      marcos,
      parcial: Boolean(medicoes.itemError)
    };
  }

  function celulaBarra(valor, classe) {
    const c = document.createElement('td');
    if (!Number.isFinite(valor)) { c.textContent = '—'; return c; }
    const caixa = document.createElement('div');
    caixa.className = 'consol-barra-pct ' + classe;
    const b = document.createElement('i');
    b.style.inlineSize = Math.max(0, Math.min(100, valor)) + '%';
    const t = document.createElement('span');
    t.textContent = pct.format(valor) + '%';
    caixa.append(b, t);
    c.append(caixa);
    return c;
  }

  function preencherMarcos(linha, p, marcos) {
    COLUNAS_MARCO.forEach((_, i) => {
      const c = linha.insertCell();
      const realizado = p.realizados?.[i];
      const m = marcos?.[i];
      if (realizado) {
        c.className = 'is-center consol-feito';
        c.textContent = data(realizado);
        c.title = 'Realizado (Tabela de Projetos)';
      } else {
        c.className = 'is-center' + (m?.feito ? ' consol-feito' : '');
        c.textContent = m ? data(m.data) : '';
        if (m) c.title = (m.feito ? 'Concluído no Sienge: ' : 'Planejado no Sienge: ') + String(m.tarefa).replace(/^\s*[-–—]\s*/, '');
      }
    });
  }

  function dataRegistro(p) {
    return p.realizados?.[3] || p.resultado?.marcos?.[3]?.data || '';
  }

  function preencherLinha(p) {
    const linha = p.linha;
    while (linha.cells.length > 4) linha.deleteCell(4);
    const r = p.resultado;
    if (r?.semPlanejamento && C.soComPlanejamento && p.grupo === 'CONCLUIDO') {
      // Doação: concluído sem planejamento na unidade 10 aparece em branco, como no Power BI.
      preencherMarcos(linha, p, null);
      for (let i = 0; i < 5; i++) linha.insertCell();
      return;
    }
    if (!r || r.erro || r.semPlanejamento || r.carregando) {
      preencherMarcos(linha, p, null);
      const c = linha.insertCell();
      c.colSpan = 5;
      c.className = 'consol-aviso';
      c.textContent = r?.carregando ? 'Consultando o Sienge…'
        : r?.semPlanejamento ? 'Sem planejamento no Sienge (unidade construtiva ' + cfg.unidade + ').'
          : r?.erro ? 'Não foi possível ler este projeto no Sienge.'
            : p.id ? 'Aguardando a consulta…' : 'Sem ID do Sienge no Landbank.';
      return;
    }
    preencherMarcos(linha, p, r.marcos);
    linha.append(celulaBarra(r.previsto, 'is-previsto'), celulaBarra(r.medido, 'is-medido'));
    const cIdp = linha.insertCell();
    cIdp.className = 'is-num';
    if (Number.isFinite(r.idp)) {
      cIdp.textContent = indice.format(r.idp);
      cIdp.classList.add(r.idp >= 1 ? 'consol-bom' : r.idp >= 0.85 ? 'consol-atencao' : 'consol-ruim');
    } else cIdp.textContent = '—';
    if (r.parcial) cIdp.title = 'Parte das medições não pôde ser lida no Sienge.';
    const cIdc = linha.insertCell();
    cIdc.className = 'is-num';
    cIdc.textContent = '—';
    cIdc.title = 'Fórmula do IDC ainda não definida.';
    // Tend. IDT: relatório Custo por Nível do Sienge (baixado toda manhã). Cores da Isabella (23/12/2026): ao
    // contrário do IDP, quanto menor, mais economia: até 0,80 verde, de 0,81 a 0,99 amarelo e 1,00 ou mais vermelho.
    const cIdt = linha.insertCell();
    cIdt.className = 'is-num';
    if (Number.isFinite(r.idt)) {
      const v = Math.round(r.idt * 100) / 100;
      cIdt.textContent = indice.format(r.idt);
      cIdt.classList.add(v <= 0.8 ? 'consol-bom' : v < 1 ? 'consol-atencao' : 'consol-ruim');
      cIdt.title = 'Custo por Nível do Sienge baixado em ' + String(r.idtEm).slice(0, 10).split('-').reverse().join('/') + '.';
    } else {
      cIdt.textContent = '—';
      cIdt.title = 'Custo por Nível do Sienge ainda não baixado para esta obra.';
    }
  }

  function desenharStatus() {
    if (!window.Chart) return;
    const contagem = ORDEM.map(s => projetos.filter(p => p.grupo === s).length);
    graficoStatus?.destroy();
    graficoStatus = new window.Chart(canvasStatus, {
      type: 'bar',
      data: { labels: ORDEM.map(s => NOMES[s]), datasets: [{ data: contagem, backgroundColor: '#4fb88b', borderColor: '#1c2e24', borderWidth: 1 }] },
      options: {
        indexAxis: 'y', responsive: true, maintainAspectRatio: false, layout: { padding: { right: 24 } },
        plugins: { legend: { display: false } },
        scales: { x: { display: false, beginAtZero: true }, y: { grid: { display: false }, ticks: { font: { size: 10 } } } }
      },
      plugins: [{
        id: 'consolRotulos',
        afterDatasetsDraw(c) {
          const { ctx } = c;
          ctx.save();
          ctx.font = '11px sans-serif';
          ctx.fillStyle = '#1c2e24';
          ctx.textBaseline = 'middle';
          c.getDatasetMeta(0).data.forEach((b, i) => ctx.fillText(String(contagem[i]), b.x + 5, b.y));
          ctx.restore();
        }
      }]
    });
  }

  // Histograma da Doação: quantas datas marco caem em cada mês, por marco, em colunas empilhadas.
  function desenharHistograma() {
    if (!window.Chart) return;
    const contagem = COLUNAS_MARCO.map(() => new Map());
    const anos = new Set();
    for (const p of projetos) {
      COLUNAS_MARCO.forEach((_, i) => {
        const d = /^(\d{4})-(\d{2})/.exec(p.realizados?.[i] || p.resultado?.marcos?.[i]?.data || '');
        if (!d) return;
        anos.add(Number(d[1]));
        contagem[i].set(d[1] + '-' + d[2], (contagem[i].get(d[1] + '-' + d[2]) || 0) + 1);
      });
    }
    const listaAnos = [...anos].sort((a, b) => a - b);
    const meses = [];
    if (listaAnos.length) {
      for (let ano = listaAnos[0]; ano <= listaAnos.at(-1); ano++) {
        for (let m = 1; m <= 12; m++) meses.push(ano + '-' + String(m).padStart(2, '0'));
      }
    }
    const totais = meses.map(m => contagem.reduce((s, c) => s + (c.get(m) || 0), 0));
    graficoRegistro?.destroy();
    graficoRegistro = new window.Chart(canvasRegistro, {
      type: 'bar',
      data: {
        labels: meses.map(m => MESES[Number(m.slice(5)) - 1] + '/' + m.slice(2, 4)),
        datasets: COLUNAS_MARCO.map((coluna, i) => ({
          label: coluna.nome, data: meses.map(m => contagem[i].get(m) || null),
          backgroundColor: coluna.cor, borderColor: '#ffffff', borderWidth: 1, stack: 'marcos'
        }))
      },
      options: {
        responsive: true, maintainAspectRatio: false, layout: { padding: { top: 18 } },
        plugins: {
          legend: { position: 'top', labels: { boxWidth: 10, font: { size: 10 } } },
          tooltip: { callbacks: { label: c => c.dataset.label + ': ' + c.parsed.y } }
        },
        scales: {
          x: { stacked: true, grid: { display: false }, ticks: { font: { size: 9 }, autoSkip: false, maxRotation: 90 } },
          y: { stacked: true, display: false, beginAtZero: true, suggestedMax: Math.max(2, ...totais) + 1 }
        }
      },
      plugins: [{
        id: 'consolHistogramaRotulos',
        afterDatasetsDraw(c) {
          const { ctx } = c;
          ctx.save();
          ctx.font = '10px sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          c.data.datasets.forEach((ds, i) => {
            if (c.getDatasetMeta(i).hidden) return;
            c.getDatasetMeta(i).data.forEach((b, j) => {
              if (!ds.data[j]) return;
              ctx.fillStyle = '#1c2e24';
              ctx.fillText(String(ds.data[j]), b.x, (b.y + b.base) / 2);
            });
          });
          ctx.fillStyle = '#52655a';
          ctx.textBaseline = 'bottom';
          const ultimo = c.getDatasetMeta(c.data.datasets.length - 1).data;
          totais.forEach((t, j) => {
            if (!t) return;
            const topo = Math.min(...c.data.datasets.map((_, i) => c.getDatasetMeta(i).data[j]?.y ?? Infinity));
            ctx.fillText(String(t), ultimo[j]?.x ?? 0, topo - 3);
          });
          ctx.restore();
        }
      }]
    });
  }

  function desenharGrafico() {
    if (C.grafico === 'histograma') desenharHistograma();
    else desenharRegistro();
  }

  function desenharRegistro() {
    if (!window.Chart) return;
    const porMes = new Map();
    for (const p of projetos) {
      const d = /^(\d{4})-(\d{2})/.exec(dataRegistro(p));
      if (d) porMes.set(d[1] + '-' + d[2], (porMes.get(d[1] + '-' + d[2]) || 0) + 1);
    }
    const meses = [...porMes.keys()].sort();
    graficoRegistro?.destroy();
    graficoRegistro = new window.Chart(canvasRegistro, {
      type: 'line',
      data: {
        labels: meses.map(m => MESES[Number(m.slice(5)) - 1] + '/' + m.slice(2, 4)),
        datasets: [{ data: meses.map(m => porMes.get(m)), borderColor: '#2e7d57', backgroundColor: '#2e7d57', pointRadius: 4, tension: 0 }]
      },
      options: {
        responsive: true, maintainAspectRatio: false, layout: { padding: { top: 18 } },
        plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => c.parsed.y + (c.parsed.y === 1 ? ' registro' : ' registros') } } },
        scales: { y: { display: false, beginAtZero: true, suggestedMax: Math.max(2, ...porMes.values()) + 1 }, x: { grid: { display: false }, ticks: { font: { size: 10 } } } }
      },
      plugins: [{
        id: 'consolRegistroRotulos',
        afterDatasetsDraw(c) {
          const { ctx } = c;
          ctx.save();
          ctx.font = 'bold 11px sans-serif';
          ctx.fillStyle = '#2e7d57';
          ctx.textAlign = 'center';
          c.getDatasetMeta(0).data.forEach((ponto, i) => ctx.fillText(String(c.data.datasets[0].data[i]), ponto.x, ponto.y - 9));
          ctx.restore();
        }
      }]
    });
  }

  function aplicarFiltroProjeto() {
    const escolhido = obra.value;
    for (const p of projetos) p.linha.hidden = Boolean(escolhido) && String(p.id) !== escolhido;
    for (const p of projetos) {
      const primeira = projetos.find(q => q.grupo === p.grupo && !q.linha.hidden);
      p.linha.cells[0].textContent = primeira === p ? NOMES[p.grupo] : '';
    }
    desenharAreas();
  }

  function concluidoFica(r) {
    const hoje = Date.parse(hojeTexto.format(new Date()));
    if (C.concluidoFica) return C.concluidoFica(r, hoje);
    if (!r?.doacao) return false;
    if (!r.doacao.feita) return true;
    return Number.isFinite(r.doacao.fim) && hoje - r.doacao.fim < UM_ANO_MS;
  }

  function criarLinha(p) {
    const linha = corpo.insertRow();
    linha.className = 'consol-grupo-' + p.grupo.toLowerCase();
    linha.insertCell().className = 'consol-status-cel';
    linha.insertCell().textContent = p.id ?? '—';
    const nome = linha.insertCell();
    nome.textContent = p.nome || '—';
    nome.title = p.nome;
    const tipo = linha.insertCell();
    tipo.className = 'is-center';
    tipo.textContent = p.tipologia || '—';
    p.linha = linha;
    preencherLinha(p);
  }

  // Quadro de áreas e lotes (Doação), como no Power BI: Lista de Projetos do banco do Integra.
  const corpoAreas = C.areas ? el('projetos-consolidado-areas')?.querySelector('tbody') : null;
  const notaAreas = el('projetos-consolidado-areas-nota');
  const n0 = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 });
  const n2 = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const p2 = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  let listaAreas = null;

  function somaAreas(lista) {
    const t = { lotes: 0, lotesV: 0, gleba: 0, verde: 0, al: 0, alv: 0, tem: false };
    for (const a of lista) {
      if (!a) continue;
      t.tem = true;
      t.lotes += a.lotes || 0;
      t.lotesV += (a.lotes || 0) - (a.lotesNaoVendaveis || 0);
      t.gleba += a.areaGleba || 0;
      t.verde += a.areaVerde || 0;
      t.al += a.areaLotes || 0;
      t.alv += (a.areaLotes || 0) - (a.areaNaoVendavel || 0);
    }
    return t;
  }

  function linhaAreas(rotulo, p, a, t, classe) {
    const linha = corpoAreas.insertRow();
    if (classe) linha.className = classe;
    const cel = (texto, cl) => { const c = linha.insertCell(); c.textContent = texto; if (cl) c.className = cl; return c; };
    const num = (v, f) => (t.tem && Number.isFinite(v) && v !== 0 ? f.format(v) : '');
    cel(rotulo).title = rotulo;
    cel(p?.tipologia || '', 'is-center');
    cel(a?.dataUrbanistico ? data(a.dataUrbanistico) : '', 'is-center');
    cel(a?.obsUrbanistico || '').title = a?.obsUrbanistico || '';
    cel(num(t.lotes, n0), 'is-num');
    cel(num(t.lotesV, n0), 'is-num');
    cel(num(t.gleba, n0), 'is-num');
    cel(num(t.verde, n0), 'is-num');
    cel(num(t.al, n0), 'is-num');
    cel(num(t.alv, n0), 'is-num');
    cel(a && a.lotePadrao > 0 ? n2.format(a.lotePadrao) : '', 'is-num');
    cel(t.tem && t.lotesV > 0 ? n2.format(t.alv / t.lotesV) : '', 'is-num');
    const util = t.gleba - t.verde;
    const pct = (v, c) => {
      if (!(t.tem && Number.isFinite(v))) return cel('');
      if (classe) return cel(p2.format(v) + '%', 'is-num');
      const td = celulaBarra(v, 'is-medido');
      td.firstChild?.lastChild && (td.firstChild.lastChild.textContent = p2.format(v) + '%');
      linha.append(td);
      return td;
    };
    pct(t.gleba > 0 ? util / t.gleba * 100 : NaN);
    pct(util > 0 ? t.al / util * 100 : NaN);
    if (!t.tem && p) linha.cells[0].title = rotulo + ' — sem linha na Lista de Projetos do Integra.';
  }

  async function desenharAreas() {
    if (!corpoAreas) return;
    if (!listaAreas) {
      listaAreas = await window.ProjetosPaineis.areas().catch(() => null);
      if (notaAreas && listaAreas) {
        notaAreas.textContent = 'Áreas em m², da Lista de Projetos do Integra. Lotes e área vendáveis = total menos os não vendáveis da lista.';
      }
    }
    corpoAreas.replaceChildren();
    const visiveis = projetos.filter(p => !p.linha?.hidden);
    const todos = [];
    for (const g of ORDEM) {
      const doGrupo = visiveis.filter(p => p.grupo === g);
      if (!doGrupo.length) continue;
      const itens = doGrupo.map(p => listaAreas?.itens?.[p.tabela] || null);
      todos.push(...itens);
      linhaAreas(NOMES[g], null, null, somaAreas(itens), 'consol-areas-grupo');
      doGrupo.forEach((p, i) => linhaAreas(p.id + ' - ' + (p.nome || ''), p, itens[i], somaAreas([itens[i]])));
    }
    if (todos.length) linhaAreas('Total', null, null, somaAreas(todos), 'consol-areas-total');
  }

  function atualizarCartoes() {
    desenharAreas();
    totalProjetos.textContent = String(projetos.length);
    totalMunicipios.textContent = String(new Set(projetos.map(p => normal(p.municipio)).filter(Boolean)).size);
    desenharStatus();
  }

  async function carregar(forcar) {
    if (painel.hidden || (carregado && !forcar) || !window.hasCrmPerm('mod_projetos')) return;
    const atual = ++execucao;
    carregado = true;
    atualizar.disabled = true;
    status.textContent = 'Carregando os projetos do Landbank…';
    try {
      const docs = (await window.ProjetosBase.tabela()).docs.map(d => d.data());
      if (atual !== execucao) return;
      projetos = docs.map(t => {
        const etapa = normal(String(t.status ?? '').split('|').at(-1).replace(/^\s*\d+(?:\.\d+)*\.?\s+/, ''));
        return {
          id: Number.isSafeInteger(t.idSienge) && t.idSienge > 0 ? t.idSienge : null,
          nome: t.nomeSienge || t.nomeAprovacao || '',
          municipio: String(t.municipio ?? '').trim(),
          tipologia: String(t.tipologia ?? '').toUpperCase(),
          tabela: t.id ?? null,
          realizados: CAMPOS_REALIZADO.map(campo => (typeof t[campo] === 'string' ? t[campo] : '')),
          grupo: ORDEM.find(s => etapa.replace(/[\s-]+/g, '').startsWith(s)) || null
        };
      // Só obras abertas no Sienge (pedido da Isabella, 18/12/2026): com ID e sem os códigos que começam com 99.
      }).filter(p => p.grupo && p.id && !String(p.id).startsWith('99')
        && window.ProjetosBase.noPainel(p.id, p.grupo === 'CONCLUIDO')).sort((a, b) => ORDEM.indexOf(a.grupo) - ORDEM.indexOf(b.grupo) || (a.id ?? 0) - (b.id ?? 0));
      const candidatos = projetos.filter(p => p.grupo === 'CONCLUIDO' && p.id);
      projetos = projetos.filter(p => p.grupo !== 'CONCLUIDO');

      atualizarCartoes();
      corpo.replaceChildren();
      for (const p of projetos) {
        p.resultado = null;
        criarLinha(p);
      }
      aplicarFiltroProjeto();
      desenharGrafico();

      const fila = [...projetos.filter(p => p.id), ...candidatos];
      const totalFila = fila.length;
      let feitos = 0;
      let semPlanejamento = 0;
      const proximo = async () => {
        while (fila.length && atual === execucao) {
          const p = fila.shift();
          const candidato = p.grupo === 'CONCLUIDO';
          if (!candidato) {
            p.resultado = { carregando: true };
            preencherLinha(p);
          }
          try {
            if (candidato && D !== DA) {
              // Doação: o concluído fica pela regra da Aprovação; os números vêm da unidade da Doação.
              // Concluídos que ficam no painel: só 13700 e 13800 (ProjetosBase.noPainel), sempre (pedido da
              // Isabella, 23/12/2026); os números vêm da unidade da Doação.
              p.resultado = await calcularProjeto(String(p.id));
              p.fica = true;
            } else {
              p.resultado = await calcularProjeto(String(p.id));
              p.fica = true;
            }
          } catch (erro) {
            console.error('Falha ao ler o projeto ' + p.id + ' no Sienge', erro);
            p.resultado = { erro };
          }
          if (atual !== execucao) return;
          if (!candidato && C.soComPlanejamento && p.resultado?.semPlanejamento) {
            // Doação: projeto sem planejamento na unidade 10 fica fora, como no Power BI.
            p.linha.remove();
            projetos.splice(projetos.indexOf(p), 1);
            semPlanejamento += 1;
            atualizarCartoes();
            aplicarFiltroProjeto();
          } else if (!candidato) preencherLinha(p);
          else if (p.fica) {
            projetos.push(p);
            projetos.sort((a, b) => ORDEM.indexOf(a.grupo) - ORDEM.indexOf(b.grupo) || (a.id ?? 0) - (b.id ?? 0));
            criarLinha(p);
            const posicao = projetos.indexOf(p);
            const depois = projetos[posicao + 1]?.linha;
            if (depois) corpo.insertBefore(p.linha, depois);
            atualizarCartoes();
            aplicarFiltroProjeto();
          }
          feitos += 1;
          status.textContent = 'Consultando o Sienge: ' + feitos + ' de ' + totalFila + ' projetos…';
        }
      };
      status.textContent = 'Consultando o Sienge projeto a projeto…';
      await Promise.all([proximo(), proximo()]);
      if (atual !== execucao) return;
      desenharGrafico();
      if (C.soComPlanejamento) {
        // O seletor da Doação fica só com os projetos do Consolidado, como no Power BI.
        const ids = new Set(projetos.map(p => String(p.id)));
        for (const opcao of [...obra.options]) if (opcao.value && !ids.has(opcao.value)) opcao.remove();
      }
      const falhas = projetos.filter(p => p.resultado?.erro).length;
      const parciais = projetos.filter(p => p.resultado?.parcial).length;
      status.textContent = projetos.length + ' projetos.'
        + (semPlanejamento ? ' ' + semPlanejamento + ' em Obra ou Doação sem planejamento na unidade construtiva ' + cfg.unidade + ' (fora).' : '')
        + ''
        + (falhas ? ' ' + falhas + ' não puderam ser lidos no Sienge (clique em Atualizar para tentar de novo).' : '')
        + (parciais ? ' ' + parciais + ' com medições incompletas.' : '');
    } catch (erro) {
      if (atual !== execucao) return;
      carregado = false;
      console.error('Falha ao montar o consolidado', erro);
      status.textContent = 'Não foi possível carregar o consolidado. Clique em Atualizar para tentar de novo.';
    } finally {
      if (atual === execucao) atualizar.disabled = false;
    }
  }

  aba.addEventListener('click', () => setTimeout(() => carregar(false), 0));
  // Atualizar (pedido da Isabella, 23/12/2026): só as obras com medição nova ou título lançado desde a última
  // atualização têm as medições relidas no Sienge; o Custo por Nível delas fica pendente para a próxima coleta.
  // Sem o módulo de atualização (ou na Doação), relê tudo como antes.
  atualizar.addEventListener('click', async () => {
    const A = window.ProjetosAtualizacao;
    if (!A || Number(cfg.unidade) !== 1) return carregar(true);
    atualizar.disabled = true;
    try {
      const obras = projetos.map(p => p.id).filter(Boolean);
      const r = await A.atualizarAlteradas(cfg.unidade, obras, texto => { status.textContent = texto; });
      const lista = Object.keys(r.alteradas);
      for (const o of lista) D.esquecer?.(o);
      await carregar(true);
      status.textContent = (lista.length
        ? 'Atualizadas as medições de ' + lista.length + ' obra' + (lista.length > 1 ? 's' : '') + ' com lançamento novo: ' + lista.join(', ')
          + '. O IDT delas entra na próxima coleta do Custo por Nível.'
        : 'Nenhuma obra com medição ou título novo desde ' + r.desde.split('-').reverse().join('/') + '.') + ' ' + status.textContent;
    } catch (e) {
      console.error('Falha ao atualizar as obras alteradas', e);
      status.textContent = 'Não foi possível procurar as obras alteradas no Sienge agora. Tente de novo em alguns minutos.';
    } finally {
      atualizar.disabled = false;
    }
  });
  obra.addEventListener('change', () => { if (projetos.length) aplicarFiltroProjeto(); });
  // A Doação abre no Consolidado: carrega ao entrar no painel.
  const iniciar = window[cfg.iniciar];
  window[cfg.iniciar] = function (...argumentos) {
    const r = iniciar?.apply(this, argumentos);
    setTimeout(() => carregar(false), 0);
    return r;
  };
  }

  window.ProjetosPaineis.forEach(montar);
})();
