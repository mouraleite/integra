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
  const campoMes = el('projetos-resumo-mes');
  const campoModo = el('projetos-resumo-modo');
  const botaoPdf = el('projetos-resumo-pdf');
  const infoPdf = el('projetos-resumo-pdf-info');
  const faixa = el('projetos-resumo-faixa');
  const listaObs = el('projetos-resumo-observacao');
  const listaPlano = el('projetos-resumo-plano');
  const C = window.ProjetosComprometidos;
  let titulo = '';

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

  // Mês de referência: o relatório é sempre do mês que já passou (pedido da Isabella, 18/12/2026). Abre no mês
  // anterior ao de hoje; na virada do mês passa sozinho para o novo mês anterior.
  const MESES_LONGOS = ['JANEIRO', 'FEVEREIRO', 'MARÇO', 'ABRIL', 'MAIO', 'JUNHO', 'JULHO', 'AGOSTO', 'SETEMBRO', 'OUTUBRO', 'NOVEMBRO', 'DEZEMBRO'];
  function mesAnterior() {
    const [a, m] = hojeTexto.format(new Date()).split('-').map(Number);
    const d = new Date(Date.UTC(a, m - 2, 1));
    return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0');
  }
  let mesPadrao = mesAnterior();
  if (campoMes && !campoMes.value) campoMes.value = mesPadrao;
  const mesRef = () => (/^\d{4}-\d{2}$/.test(campoMes?.value || '') ? campoMes.value : mesAnterior());
  const fimDoMes = mes => {
    const [a, m] = mes.split('-').map(Number);
    return new Date(Date.UTC(a, m, 0)).toISOString().slice(0, 10);
  };
  const modo = () => campoModo?.value || 'analise';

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

  function desenharFinanceiro(orcado, aviso, fin) {
    const maximo = Math.max(orcado || 0, fin?.Y || 0, fin?.T || 0);
    financeiro.replaceChildren(
      linhaFinanceira('Orçamento', orcado, '#6b6b6b', maximo),
      linhaFinanceira('Tendência calculada', fin ? fin.Y : null, '#e08a4f', maximo),
      linhaFinanceira('Comprometido', fin ? fin.T : null, '#f2c12e', maximo)
    );
    if (aviso) {
      const p = document.createElement('p');
      p.className = 'resumo-aviso';
      p.textContent = aviso;
      financeiro.append(p);
    }
  }

  // Velocímetro do IDT: tendência ÷ orçado, com os comprometidos guardados (aba Orçamento).
  function desenharIdt(fin, aviso) {
    const antigo = velocimetros.querySelector('.resumo-idt');
    if (!antigo) return;
    const idt = fin && fin.I > 0 ? fin.Y / fin.I : null;
    const novo = velocimetro('Tendência calculada (IDT)', Number.isFinite(idt) ? idt * 100 : null, idt, 100, '#e08a4f',
      aviso || 'Tendência ÷ orçado (marcador em 100%), pelos títulos e medições do Sienge até o fim do mês de referência.');
    novo.classList.add('resumo-idt');
    antigo.replaceWith(novo);
    aplicarModo();
  }

  async function carregarOrcamento(id, pedidoAtual, opcoes = {}) {
    desenharFinanceiro(null, 'Consultando o orçamento no Sienge…');
    try {
      const planilhas = await D.planilhasOrcamento(id);
      if (pedidoAtual !== pedido) return;
      if (!planilhas.length) return desenharFinanceiro(null, 'Nenhuma planilha de orçamento no Sienge.');
      const planilha = planilhas.find(p => Number(p.id) === cfg.planilha) || planilhas[0];
      const itens = await D.itensOrcamento(id, String(planilha.id));
      if (pedidoAtual !== pedido) return;
      const total = D.estruturaOrcamento ? D.estruturaOrcamento(itens).total : null;
      const nota = planilhas.length > 1
        ? 'Orçamento da planilha ' + planilha.id + (planilha.description ? ' — ' + planilha.description : '') + '.'
        : '';
      desenharFinanceiro(total, nota);
      let fin = null, aviso = '';
      if (C && [1, 10].includes(Number(planilha.id))) {
        try {
          const r = await C.resumoObra(id, D, String(planilha.id), itens, opcoes);
          fin = r ? r.total : null;
          if (!r) aviso = 'Comprometidos desta obra ainda não lidos do Sienge (aba Orçamento › Atualizar agora).';
        } catch (erro) {
          console.error('Falha ao calcular a tendência do resumo', erro);
          aviso = 'Não foi possível calcular a tendência agora (' + (erro.message || 'Sienge') + ').';
        }
      }
      if (pedidoAtual !== pedido) return;
      desenharFinanceiro(total, [nota, aviso].filter(Boolean).join(' '), fin);
      desenharIdt(fin, aviso);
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
    linhaHoje.title = 'Fim do mês de referência';
    camada.append(linhaHoje);
    grade.append(camada);
    gantt.append(grade);
  }

  // Análise: a tela completa. Diretoria: faixa com obra e mês no topo. Parceiro: sem informações financeiras
  // (IDP e IDT ficam); com Observação e Plano de ação da lista InformacoesParceiros.
  function aplicarModo() {
    const m = modo();
    faixa.hidden = m === 'analise';
    painel.classList.toggle('resumo-modo-parceiro', m === 'parceiro');
    for (const c of painel.querySelectorAll('.resumo-so-parceiro')) c.hidden = m !== 'parceiro';
    for (const c of painel.querySelectorAll('.resumo-so-interno')) c.hidden = m === 'parceiro';
  }

  const normal = t => String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().trim();
  function preencherLista(ul, itens, vazio) {
    ul.replaceChildren();
    // Itens já vêm na ordem da Prioridade da lista; o número mostra essa ordem.
    itens.forEach((texto, i) => {
      const li = document.createElement('li');
      const n = document.createElement('span');
      n.className = 'resumo-anotacao-num';
      n.textContent = String(i + 1);
      const t = document.createElement('span');
      t.textContent = texto;
      li.append(n, t);
      ul.append(li);
    });
    if (!itens.length && vazio) {
      const li = document.createElement('li');
      li.textContent = vazio;
      li.className = 'resumo-anotacao-vazia';
      ul.append(li);
    }
  }

  async function carregarAnotacoes(id, mes, pedidoAtual) {
    if (!listaObs || !listaPlano) return;
    preencherLista(listaObs, [], 'Consultando a lista de informações dos parceiros…');
    preencherLista(listaPlano, [], '');
    try {
      const auth = window.MouraAuth;
      const token = auth && typeof auth.getIntegraToken === 'function' ? await auth.getIntegraToken() : '';
      const r = await fetch('/api/parceiros-anotacoes?obra=' + encodeURIComponent(id) + '&mes=' + encodeURIComponent(mes),
        { headers: token ? { 'X-Integra-Token': token } : {} });
      let j = await r.json().catch(() => ({}));
      if (pedidoAtual !== pedido) return;
      // Sem a permissão própria do Integra no SharePoint: usa a cópia da lista guardada no Integra
      // (parceiros_anotacoes/<obra>, copiada pelo navegador de quem tem acesso à lista).
      if (!r.ok) {
        const copia = await window.DadosNucleo.lerConfig(String(id), 'parceiros_anotacoes').catch(() => null);
        if (!copia?.exists()) {
          // Projeto sem anotações na cópia da lista (ex.: 13900): é falta de informação, não de permissão.
          // Só avisa a permissão quando não há cópia nenhuma no Integra.
          const algum = await window.DadosNucleo.listarDocs('parceiros_anotacoes').then(q => q.docs.length > 0).catch(() => false);
          if (!algum) throw Object.assign(new Error(j.error || 'Falha ' + r.status), { codigo: j.codigo });
        }
        const todos = (copia?.exists() ? copia.data().itens || [] : []).filter(x => x.mostrar !== false && /^\d{4}-\d{2}/.test(x.data || ''));
        const meses = [...new Set(todos.map(x => x.data.slice(0, 7)))].filter(m => m <= mes).sort();
        const usado = meses.includes(mes) ? mes : meses.at(-1) || null;
        j = { mes: usado, itens: usado ? todos.filter(x => x.data.slice(0, 7) === usado)
          .sort((a, b) => (a.prioridade ?? 999) - (b.prioridade ?? 999) || (a.id || 0) - (b.id || 0)) : [] };
      }
      if (pedidoAtual !== pedido) return;
      const obs = j.itens.filter(x => normal(x.categoria).startsWith('OBSERV')).map(x => x.informacao);
      const plano = j.itens.filter(x => normal(x.categoria).startsWith('PLANO')).map(x => x.informacao);
      const nota = j.mes && j.mes !== mes ? ' (anotações de ' + j.mes.split('-').reverse().join('/') + ')' : '';
      // Sem anotação na lista: quadros em branco (pedido da Isabella, 21/12/2026).
      preencherLista(listaObs, obs, '');
      preencherLista(listaPlano, plano, '');
      if (nota && (obs.length || plano.length)) listaObs.title = 'Anotações' + nota;
    } catch (erro) {
      if (pedidoAtual !== pedido) return;
      console.error('Falha ao ler as anotações dos parceiros', erro);
      preencherLista(listaObs, [], erro.codigo === 'sem-permissao'
        ? 'O Integra ainda não tem permissão para ler a lista InformacoesParceiros do SharePoint (pedido ao Israel).'
        : 'Não foi possível ler a lista InformacoesParceiros do SharePoint.');
      preencherLista(listaPlano, [], '');
    }
  }

  async function gerarPdf() {
    if (!window.html2canvas || !window.jspdf?.jsPDF) { infoPdf.textContent = 'Gerador de PDF indisponível. Recarregue a página.'; return; }
    botaoPdf.disabled = true;
    infoPdf.textContent = 'Gerando o PDF…';
    const faixaEscondida = faixa.hidden;
    faixa.hidden = false; // o PDF sempre leva a faixa com obra e mês
    conteudo.classList.add('resumo-imprimindo');
    // O gerador de imagem desenha mal os velocímetros (SVG): troca cada um por uma imagem do mesmo tamanho.
    const trocados = [];
    try {
      for (const svg of conteudo.querySelectorAll('.resumo-velocimetro svg')) {
        const r = svg.getBoundingClientRect();
        if (!r.width) continue;
        const copia = svg.cloneNode(true);
        copia.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
        copia.setAttribute('width', r.width * 2);
        copia.setAttribute('height', r.height * 2);
        copia.querySelectorAll('text').forEach(t => { if (!t.getAttribute('font-family')) t.setAttribute('font-family', 'Arial, Helvetica, sans-serif'); });
        const url = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(copia));
        const img = await new Promise((ok, erro) => { const i = new Image(); i.onload = () => ok(i); i.onerror = erro; i.src = url; });
        const tela = document.createElement('canvas');
        tela.width = Math.round(r.width * 2);
        tela.height = Math.round(r.height * 2);
        tela.getContext('2d').drawImage(img, 0, 0, tela.width, tela.height);
        const foto = document.createElement('img');
        foto.src = tela.toDataURL('image/png');
        foto.style.cssText = 'display:block;margin:0 auto;width:' + r.width + 'px;height:' + r.height + 'px';
        svg.replaceWith(foto);
        trocados.push([foto, svg]);
      }
    } catch (erro) { console.error('Falha ao preparar os velocímetros para o PDF', erro); }
    try {
      await new Promise(r => setTimeout(r, 80));
      const cv = await window.html2canvas(conteudo, { scale: 2, backgroundColor: '#ffffff', useCORS: true, logging: false,
        windowWidth: Math.max(1400, conteudo.scrollWidth) });
      // Uma página A4 em pé: a imagem do relatório é reduzida para caber inteira (pedido da Isabella, 18/12/2026).
      const pdf = new window.jspdf.jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
      const margem = 6;
      const pagW = pdf.internal.pageSize.getWidth();
      // Título como no modelo do Power BI.
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(15);
      pdf.setTextColor(15, 42, 29);
      pdf.text('GERENCIAMENTO DE PROJETOS', pagW / 2, margem + 6, { align: 'center' });
      pdf.setDrawColor(46, 125, 90);
      pdf.setLineWidth(0.4);
      pdf.line(margem, margem + 9.5, pagW - margem, margem + 9.5);
      const topo = margem + 12;
      const larg = pagW - 2 * margem;
      const alt = pdf.internal.pageSize.getHeight() - topo - margem;
      const escala = Math.min(larg / cv.width, alt / cv.height);
      const w = cv.width * escala, h = cv.height * escala;
      pdf.addImage(cv.toDataURL('image/jpeg', 0.95), 'JPEG', margem + (larg - w) / 2, topo, w, h);
      const nomes = { analise: 'Analise', diretoria: 'Diretoria', parceiro: 'Parceiro' };
      pdf.save('Relatorio_' + nomes[modo()] + '_' + obra.value + '_' + mesRef() + '.pdf');
      infoPdf.textContent = '';
    } catch (erro) {
      console.error('Falha ao gerar o PDF do resumo', erro);
      infoPdf.textContent = 'Não foi possível gerar o PDF.';
    } finally {
      for (const [foto, svg] of trocados) foto.replaceWith(svg);
      conteudo.classList.remove('resumo-imprimindo');
      faixa.hidden = faixaEscondida;
      botaoPdf.disabled = false;
    }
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
    const mes = mesRef();
    const fim = fimDoMes(mes);
    const chave = id + '|' + mes;
    if (carregadoPara === chave || !window.hasCrmPerm('mod_projetos')) return;
    const atual = ++pedido;
    carregadoPara = chave;
    if (botaoPdf) botaoPdf.disabled = true;
    conteudo.hidden = true;
    status.textContent = 'Consultando o planejamento e as medições no Sienge…';
    try {
      const [tarefas, landbank, lista] = await Promise.all([
        D.tarefas(id),
        window.DadosNucleo.listarDocs('landbank').catch(() => null),
        window.ProjetosPaineis.areas().catch(() => null)
      ]);
      if (atual !== pedido) return;
      // Medição do mês de referência: a última até o fim do mês, com o acumulado de cada tarefa.
      const ultima = await D.ultimaMedicao(id, fim).catch(erro => ({ erro }));
      if (atual !== pedido) return;
      let medicoes;
      if (ultima?.itens) {
        const mapa = new Map();
        for (const item of ultima.itens) {
          if (item.summary) continue;
          const planejada = Number(item.plannedQuantity);
          const acum = item.cumulativePercentage !== null && item.cumulativePercentage !== undefined
            ? Number(item.cumulativePercentage)
            : planejada > 0 ? Number(item.cumulativeMeasuredQuantity) / planejada * 100 : null;
          if (Number.isFinite(acum)) mapa.set(String(item.taskId), acum);
        }
        medicoes = { measured: mapa };
      } else if (ultima?.erro) {
        medicoes = tarefas.length ? await D.medicoes(id, tarefas.map(t => t.id)) : { measured: new Map() };
        medicoes.semMes = true;
      } else {
        medicoes = { measured: new Map() };
      }
      if (atual !== pedido) return;

      // Previsto e dias contados até o fim do mês de referência. Doação: até a data da medição do mês, como no Power BI.
      const hoje = cfg.referenciaMedicao && /^\d{4}-\d{2}-\d{2}/.test(ultima?.data || '')
        ? Date.parse(ultima.data.slice(0, 10)) : Date.parse(fim);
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
      const [anoRef, mesNum] = mes.split('-').map(Number);
      titulo = id + ' - ' + String(terreno?.nomeSienge || terreno?.nomeAprovacao || '').toUpperCase()
        + ' | ' + MESES_LONGOS[mesNum - 1] + ' / ' + anoRef;
      faixa.textContent = titulo;
      const raizes = entradas.filter(e => !e.parent);
      const pesoRaizes = raizes.reduce((s, e) => s + e.share, 0);
      const medidoProjeto = raizes.every(e => Number.isFinite(e.measured)) && pesoRaizes > 0
        ? raizes.reduce((s, e) => s + e.share * e.measured, 0) / pesoRaizes : null;
      const previstoProjeto = total > 0 ? previsto(leaves) : null;
      const idp = semMedicao ? 1 : Number.isFinite(medidoProjeto) && previstoProjeto > 0 ? medidoProjeto / previstoProjeto : null;
      velocimetros.replaceChildren(
        velocimetro('Avanço físico (IDP)', medidoProjeto, idp, previstoProjeto, '#2e9e68',
          'Medido no Sienge × previsto ' + (cfg.referenciaMedicao ? 'até a data da medição do mês' : 'até o fim do mês de referência') + ' pelo planejamento (marcador).'),
        velocimetro('Tendência calculada (IDT)', null, null, null, '#e08a4f', 'Calculando…')
      );
      velocimetros.children[1].classList.add('resumo-idt');
      carregarOrcamento(id, atual, { ate: fim, medidas: ultima?.itens ? medicoes.measured : undefined });
      carregarAnotacoes(id, mes, atual);

      // Atividades realizadas na medição do mês de referência.
      realizadas.replaceChildren();
      referencia.textContent = 'Referência ' + mesAno.format(new Date(Date.UTC(anoRef, mesNum - 1, 1)));
      referencia.title = '';
      // Só entra a medição feita dentro do mês de referência; a de um mês anterior não aparece aqui
      // (os percentuais acumulados dela continuam valendo para o IDP e o Previsto x medido).
      const medicaoDoMes = ultima?.itens && String(ultima.data || '').slice(0, 7) === mes;
      if (medicaoDoMes) {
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
        if (!feitas.length) celula(realizadas.insertRow(), 'Nenhuma atividade medida na medição do mês.').colSpan = 3;
      } else {
        celula(realizadas.insertRow(), ultima?.erro ? 'Não foi possível ler a medição do mês.' : 'Sem medição no mês de referência.').colSpan = 3;
      }

      // Previsto × medido por etapa (nível 2) e Gantt.
      const listaEtapas = entradas.filter(e => e.level === 2);
      etapas.replaceChildren();
      for (const e of listaEtapas) {
        const linha = etapas.insertRow();
        celula(linha, codigo(e) + ' | ' + nomeLimpo(e.description)).title = e.description;
        const celulaMarco = celula(linha, '', 'is-center');
        const nomeEtapa = D.calculo.etapaPlanejamento(e.description);
        if (cfg.etapaComMarco(nomeEtapa)) {
          const marcos = entradas.filter(t => !children.has(t) && marco(t.description) && descende(t, e));
          const ultimoMarco = marcos.at(-1);
          // Data real da Tabela de Projetos do SharePoint (Landbank); sem ela, a data de término da última tarefa com "*" do planejamento do Sienge (pedido da Isabella, 21/12/2026).
          const iMarco = (cfg.consolidado?.marcos || []).findIndex(m => m.etapa(nomeEtapa));
          const campo = iMarco >= 0 ? cfg.consolidado?.realizados?.[iMarco] : null;
          const dataReal = campo ? String(terreno?.[campo] ?? '').slice(0, 10) : '';
          const feito = /^\d{4}-\d{2}-\d{2}$/.test(dataReal);
          const dataFinal = feito ? dataReal : (ultimoMarco?.task?.finishDate || '');
          if (dataFinal || feito) {
            celulaMarco.textContent = data(dataFinal) + ' ';
            const bola = document.createElement('span');
            bola.className = 'resumo-marco' + (feito ? ' is-feito' : '');
            bola.title = feito
              ? 'Marco concluído em ' + data(dataReal) + ' (Tabela de Projetos do SharePoint).'
              : 'Marco: ' + nomeLimpo(ultimoMarco?.description || nomeEtapa);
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
      aplicarModo();
      if (botaoPdf) botaoPdf.disabled = false;
      status.textContent = medicoes.semMes
        ? 'Não foi possível ler a medição do mês de referência; os percentuais são os de hoje.'
        : medicoes.itemError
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
  aba.addEventListener('click', () => {
    // Virada do mês com a tela aberta: passa para o novo mês anterior se ninguém escolheu outro.
    const novo = mesAnterior();
    if (novo !== mesPadrao) { if (campoMes.value === mesPadrao) campoMes.value = novo; mesPadrao = novo; }
    carregar();
  });
  obra.addEventListener('change', () => { carregadoPara = null; carregar(); });
  campoMes?.addEventListener('change', () => { carregadoPara = null; carregar(); });
  campoModo?.addEventListener('change', aplicarModo);
  botaoPdf?.addEventListener('click', gerarPdf);
  }

  window.ProjetosPaineis.forEach(montar);
})();
