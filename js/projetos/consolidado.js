(() => {
  // Consolidado (Projetos > Aprovação), no layout do painel do Power BI: todos os projetos do Landbank
  // agrupados por status, com as datas marco e o avanço físico lidos no Sienge projeto a projeto.
  // Só leitura: nada é gravado; os resultados ficam guardados enquanto a página está aberta.
  const D = window.AprovacaoDados;
  const painel = document.getElementById('projetos-aprovacao-consolidado');
  const aba = document.getElementById('projetos-aprovacao-abrir-consolidado');
  const obra = document.getElementById('projetos-planejamento-obra');
  if (!D?.calculo || !painel || !aba || !obra) return;

  const el = id => document.getElementById(id);
  const status = el('projetos-consolidado-status');
  const atualizar = el('projetos-consolidado-atualizar');
  const totalProjetos = el('projetos-consolidado-projetos');
  const totalMunicipios = el('projetos-consolidado-municipios');
  const canvasStatus = el('projetos-consolidado-status-grafico');
  const canvasRegistro = el('projetos-consolidado-registro');
  const corpo = el('projetos-consolidado-tabela').querySelector('tbody');

  // Só os projetos ativos (pedido da Isabella, 18/12/2026): concluídos ficam de fora.
  const ORDEM = ['STANDBY', 'APROVACAO', 'OBRA', 'DOACAO'];
  const NOMES = { STANDBY: 'STANDBY', APROVACAO: 'APROVAÇÃO', OBRA: 'OBRA', DOACAO: 'DOAÇÃO' };
  const COLUNAS_MARCO = ['APROVACAO PREVIA', 'GRAPROHAB', 'APROVACAO FINAL', 'REGISTRO', 'FORMALIZACOES'];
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
  async function calcularProjeto(id) {
    const tarefas = await D.tarefas(id);
    if (!tarefas.length) return { semPlanejamento: true };
    const medicoes = await D.medicoes(id, tarefas.map(t => t.id));
    const hoje = Date.parse(hojeTexto.format(new Date()));
    const ordenadas = [...tarefas].sort((a, b) => a.presentationId - b.presentationId);
    const entradas = D.calculo.agruparAtividades(ordenadas, medicoes.measured,
      Boolean(medicoes.measured && !medicoes.itemError));
    const { leaves, total, children } = D.calculo.calcularPesos(entradas);
    const fracao = e => hoje < e.start ? 0 : hoje >= e.finish ? 1 : ((hoje - e.start) / diaMs + 1) / ((e.finish - e.start) / diaMs + 1);
    const previsto = total > 0 ? leaves.reduce((s, e) => s + e.share * fracao(e), 0) / total * 100 : null;
    const raizes = entradas.filter(e => !e.parent);
    const pesoRaizes = raizes.reduce((s, e) => s + e.share, 0);
    const medido = raizes.every(e => Number.isFinite(e.measured)) && pesoRaizes > 0
      ? raizes.reduce((s, e) => s + e.share * e.measured, 0) / pesoRaizes : null;
    const descende = (e, ancestral) => { for (let p = e.parent; p; p = p.parent) if (p === ancestral) return true; return false; };
    const marcos = COLUNAS_MARCO.map(nome => {
      const etapa = entradas.find(e => e.level === 2 && D.calculo.etapaPlanejamento(e.description) === nome);
      if (!etapa) return null;
      const ultimo = entradas.filter(t => !children.has(t) && marco(t.description) && descende(t, etapa)).at(-1);
      return ultimo ? { data: ultimo.task.finishDate, feito: ultimo.measured >= 100, tarefa: ultimo.description } : null;
    });
    return {
      previsto, medido,
      idp: Number.isFinite(medido) && previsto > 0 ? medido / previsto : null,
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

  function preencherLinha(p) {
    const linha = p.linha;
    while (linha.cells.length > 4) linha.deleteCell(4);
    const r = p.resultado;
    if (!r || r.erro || r.semPlanejamento || r.carregando) {
      const c = linha.insertCell();
      c.colSpan = 10;
      c.className = 'consol-aviso';
      c.textContent = r?.carregando ? 'Consultando o Sienge…'
        : r?.semPlanejamento ? 'Sem planejamento no Sienge (unidade construtiva 1).'
          : r?.erro ? 'Não foi possível ler este projeto no Sienge.'
            : p.id ? 'Aguardando a consulta…' : 'Sem ID do Sienge no Landbank.';
      return;
    }
    for (const m of r.marcos) {
      const c = linha.insertCell();
      c.className = 'is-center' + (m?.feito ? ' consol-feito' : '');
      c.textContent = m ? data(m.data) : '';
      if (m) c.title = (m.feito ? 'Concluído: ' : 'Previsto: ') + String(m.tarefa).replace(/^\s*[-–—]\s*/, '');
    }
    linha.append(celulaBarra(r.previsto, 'is-previsto'), celulaBarra(r.medido, 'is-medido'));
    const cIdp = linha.insertCell();
    cIdp.className = 'is-num';
    if (Number.isFinite(r.idp)) {
      cIdp.textContent = indice.format(r.idp);
      cIdp.classList.add(r.idp >= 1 ? 'consol-bom' : r.idp >= 0.85 ? 'consol-atencao' : 'consol-ruim');
    } else cIdp.textContent = '—';
    if (r.parcial) cIdp.title = 'Parte das medições não pôde ser lida no Sienge.';
    for (let i = 0; i < 2; i++) {
      const c = linha.insertCell();
      c.className = 'is-num';
      c.textContent = '—';
      c.title = i === 0 ? 'Fórmula do IDC ainda não definida.' : 'O IDT vem do relatório de custo por nível do Sienge, sem consulta pela API.';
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

  function desenharRegistro() {
    if (!window.Chart) return;
    const porMes = new Map();
    for (const p of projetos) {
      const d = /^(\d{4})-(\d{2})/.exec(p.resultado?.marcos?.[3]?.data || '');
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
  }

  async function carregar(forcar) {
    if (painel.hidden || (carregado && !forcar) || !window.hasCrmPerm('mod_projetos')) return;
    const atual = ++execucao;
    carregado = true;
    atualizar.disabled = true;
    status.textContent = 'Carregando os projetos do Landbank…';
    try {
      const docs = (await window.DadosNucleo.listarDocs('landbank')).docs.map(d => d.data());
      if (atual !== execucao) return;
      projetos = docs.map(t => {
        const etapa = normal(String(t.status ?? '').split('|').at(-1).replace(/^\s*\d+(?:\.\d+)*\.?\s+/, ''));
        return {
          id: Number.isSafeInteger(t.idSienge) && t.idSienge > 0 ? t.idSienge : null,
          nome: t.nomeSienge || t.nomeAprovacao || '',
          municipio: String(t.municipio ?? '').trim(),
          tipologia: String(t.tipologia ?? '').toUpperCase(),
          grupo: ORDEM.find(s => etapa.replace(/[\s-]+/g, '').startsWith(s)) || null
        };
      }).filter(p => p.grupo).sort((a, b) => ORDEM.indexOf(a.grupo) - ORDEM.indexOf(b.grupo) || (a.id ?? 0) - (b.id ?? 0));

      totalProjetos.textContent = String(projetos.length);
      totalMunicipios.textContent = String(new Set(projetos.map(p => normal(p.municipio)).filter(Boolean)).size);
      desenharStatus();
      corpo.replaceChildren();
      for (const p of projetos) {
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
        p.resultado = null;
        preencherLinha(p);
      }
      aplicarFiltroProjeto();
      desenharRegistro();

      const fila = projetos.filter(p => p.id);
      let feitos = 0;
      const proximo = async () => {
        while (fila.length && atual === execucao) {
          const p = fila.shift();
          p.resultado = { carregando: true };
          preencherLinha(p);
          try {
            p.resultado = await calcularProjeto(String(p.id));
          } catch (erro) {
            console.error('Falha ao ler o projeto ' + p.id + ' no Sienge', erro);
            p.resultado = { erro };
          }
          if (atual !== execucao) return;
          preencherLinha(p);
          feitos += 1;
          status.textContent = 'Consultando o Sienge: ' + feitos + ' de ' + projetos.filter(q => q.id).length + ' projetos…';
        }
      };
      status.textContent = 'Consultando o Sienge projeto a projeto…';
      await Promise.all([proximo(), proximo()]);
      if (atual !== execucao) return;
      desenharRegistro();
      const falhas = projetos.filter(p => p.resultado?.erro).length;
      const parciais = projetos.filter(p => p.resultado?.parcial).length;
      status.textContent = projetos.length + ' projetos.'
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
  atualizar.addEventListener('click', () => carregar(true));
  obra.addEventListener('change', () => { if (projetos.length) aplicarFiltroProjeto(); });
})();
