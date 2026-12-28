// Projetos › Configurações (pedido da Isabella, 28/12/2026): recessos dos órgãos, feriados por município e eleições
// municipais, para o planejamento e os replanejamentos da aprovação.
//  - Recesso: órgão parado (prefeitura, câmara, cartório...) num período; conta os dias úteis perdidos.
//  - Feriado: nacional, estadual, municipal ou ponto facultativo; pode repetir todo ano (ex.: aniversário da cidade).
//  - Eleição: 1º e 2º turno, posse do novo prefeito e o início do período de atenção (aprovação que atravessa a troca
//    de governo pode ter de recomeçar).
// Dados: coleção "projetos_calendario" (DadosNucleo, um documento por item). Excluir só marca "excluido"; editar guarda
// o antes em "historico". Leitura para outras telas: window.ProjetosCalendario (lista, doMunicipio, verificarPeriodo).
(() => {
  const COL = 'projetos_calendario';
  const TODOS = 'TODOS';
  const OUTRO = '__outro';
  const TIPOS = {
    recesso: { nome: 'Recessos', novo: 'Incluir recesso', prefixo: 'rec' },
    feriado: { nome: 'Feriados', novo: 'Incluir feriado', prefixo: 'fer' },
    eleicao: { nome: 'Eleições municipais', novo: 'Incluir eleição', prefixo: 'ele' }
  };
  const TIPOS_FERIADO = ['Nacional', 'Estadual', 'Municipal', 'Ponto facultativo'];
  const SEMANA = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

  const esc = v => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const norm = v => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().trim();
  const usuario = () => window.MouraAuth?.usuarioAtual?.()?.email || window.auth?.currentUser?.email || '';
  const iso = d => d.toISOString().slice(0, 10);
  const dataUTC = s => { const [a, m, d] = String(s).split('-').map(Number); return new Date(Date.UTC(a, m - 1, d)); };
  const somaDias = (s, n) => { const d = dataUTC(s); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
  const br = s => (s ? String(s).split('-').reverse().join('/') : '—');
  const valida = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && !Number.isNaN(dataUTC(s).getTime());

  // ---------- Dados ----------
  let itens = null; // [{id, tipo, ...}] sem os excluídos
  let todosDocs = [];
  async function carregar(forcar) {
    if (itens && !forcar) return itens;
    const snap = await window.DadosNucleo.listarDocs(COL);
    todosDocs = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    itens = todosDocs.filter(i => !i.excluido && TIPOS[i.tipo]);
    return itens;
  }
  async function gravar(doc) {
    await window.DadosNucleo.gravarConfig(doc.id, doc, {}, COL);
  }

  // Páscoa (algoritmo de Meeus), para Carnaval, Sexta-feira Santa e Corpus Christi.
  function pascoa(ano) {
    const a = ano % 19, b = Math.floor(ano / 100), c = ano % 100, d = Math.floor(b / 4), e = b % 4;
    const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
    const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
    const mes = Math.floor((h + l - 7 * m + 114) / 31), dia = ((h + l - 7 * m + 114) % 31) + 1;
    return iso(new Date(Date.UTC(ano, mes - 1, dia)));
  }
  function feriadosNacionais(ano) {
    const p = pascoa(ano);
    const f = (md, nome, tipo = 'Nacional') => ({ data: ano + '-' + md, nome, tipo });
    return [
      f('01-01', 'Confraternização Universal'),
      { data: somaDias(p, -48), nome: 'Carnaval (segunda-feira)', tipo: 'Ponto facultativo' },
      { data: somaDias(p, -47), nome: 'Carnaval (terça-feira)', tipo: 'Ponto facultativo' },
      { data: somaDias(p, -2), nome: 'Sexta-feira Santa', tipo: 'Nacional' },
      f('04-21', 'Tiradentes'),
      f('05-01', 'Dia do Trabalho'),
      { data: somaDias(p, 60), nome: 'Corpus Christi', tipo: 'Ponto facultativo' },
      f('07-09', 'Revolução Constitucionalista (SP)', 'Estadual'),
      f('09-07', 'Independência do Brasil'),
      f('10-12', 'Nossa Senhora Aparecida'),
      f('11-02', 'Finados'),
      f('11-15', 'Proclamação da República'),
      f('11-20', 'Dia Nacional de Zumbi e da Consciência Negra'),
      f('12-25', 'Natal')
    ];
  }
  // Eleição municipal (Constituição, art. 29): 1º turno no primeiro domingo de outubro, 2º turno no último domingo de
  // outubro (só municípios com mais de 200 mil eleitores) e posse em 1º de janeiro do ano seguinte.
  function eleicaoMunicipal(ano) {
    const primeiro = new Date(Date.UTC(ano, 9, 1));
    primeiro.setUTCDate(1 + ((7 - primeiro.getUTCDay()) % 7));
    const ultimo = new Date(Date.UTC(ano, 9, 31));
    ultimo.setUTCDate(31 - ultimo.getUTCDay());
    return { turno1: iso(primeiro), turno2: iso(ultimo), posse: (ano + 1) + '-01-01', atencao: ano + '-07-01' };
  }

  // Feriados de um município num período, com os que repetem todo ano já trazidos para o ano certo.
  function feriadosNoPeriodo(lista, municipio, inicio, fim) {
    const m = norm(municipio);
    const saida = [];
    for (const f of lista.filter(i => i.tipo === 'feriado' && (i.municipio === TODOS || norm(i.municipio) === m))) {
      if (!valida(f.data)) continue;
      if (f.recorrente) {
        for (let a = Number(inicio.slice(0, 4)); a <= Number(fim.slice(0, 4)); a++) {
          const d = a + f.data.slice(4);
          if (d >= inicio && d <= fim) saida.push({ ...f, data: d });
        }
      } else if (f.data >= inicio && f.data <= fim) saida.push(f);
    }
    return saida.sort((a, b) => a.data.localeCompare(b.data));
  }
  // Dias úteis (seg a sex, sem os feriados e pontos facultativos do município) entre duas datas, inclusive.
  function diasUteis(lista, municipio, inicio, fim) {
    if (!valida(inicio) || !valida(fim) || fim < inicio) return 0;
    const fer = new Set(feriadosNoPeriodo(lista, municipio, inicio, fim).map(f => f.data));
    let n = 0;
    for (let d = inicio; d <= fim; d = somaDias(d, 1)) {
      const s = dataUTC(d).getUTCDay();
      if (s !== 0 && s !== 6 && !fer.has(d)) n++;
    }
    return n;
  }
  const corridos = (inicio, fim) => (valida(inicio) && valida(fim) && fim >= inicio
    ? Math.round((dataUTC(fim) - dataUTC(inicio)) / 864e5) + 1 : 0);

  // Para o planejamento: o que cai num período de uma aprovação no município.
  async function verificarPeriodo(municipio, inicio, fim) {
    const lista = await carregar();
    const m = norm(municipio);
    const doMun = i => i.municipio === TODOS || norm(i.municipio) === m;
    const recessos = lista.filter(i => i.tipo === 'recesso' && doMun(i) && i.inicio <= fim && i.fim >= inicio)
      .map(r => ({ ...r, diasUteis: diasUteis(lista, municipio, r.inicio < inicio ? inicio : r.inicio, r.fim > fim ? fim : r.fim) }));
    const eleicoes = lista.filter(i => i.tipo === 'eleicao' && doMun(i) && valida(i.posse)
      && (i.atencao || i.turno1) <= fim && i.posse >= inicio)
      .map(e => ({ ...e, trocaDeGoverno: inicio < e.posse && fim >= e.posse }));
    return {
      recessos,
      feriados: feriadosNoPeriodo(lista, municipio, inicio, fim),
      eleicoes,
      trocaDeGoverno: eleicoes.some(e => e.trocaDeGoverno),
      diasUteis: diasUteis(lista, municipio, inicio, fim),
      diasUteisEmRecesso: recessos.reduce((s, r) => s + r.diasUteis, 0)
    };
  }

  window.ProjetosCalendario = {
    lista: () => carregar(),
    doMunicipio: async municipio => (await carregar()).filter(i => i.municipio === TODOS || norm(i.municipio) === norm(municipio)),
    verificarPeriodo,
    diasUteis: async (municipio, inicio, fim) => diasUteis(await carregar(), municipio, inicio, fim),
    esquecer: () => { itens = null; }
  };

  // ---------- Tela ----------
  const estado = { aba: 'recesso', municipio: TODOS, ano: 'todos', editando: null, munForm: TODOS, outro: '' };
  let municipios = []; // [{id: NORM, label}]
  let raiz = null;

  async function lerMunicipios() {
    const contagem = new Map();
    try {
      const docs = (await window.ProjetosBase.tabela()).docs.map(d => d.data());
      for (const t of docs) {
        const nome = String(t.municipio ?? '').trim();
        if (!nome) continue;
        const k = norm(nome);
        const v = contagem.get(k) || new Map();
        v.set(nome, (v.get(nome) || 0) + 1);
        contagem.set(k, v);
      }
    } catch (e) { console.error('Configurações de Projetos: falha ao ler os municípios', e); }
    for (const i of itens || []) if (i.municipio && i.municipio !== TODOS && !contagem.has(norm(i.municipio))) contagem.set(norm(i.municipio), new Map([[i.municipio, 1]]));
    municipios = [...contagem].map(([k, v]) => ({ id: k, label: bonito([...v].sort((a, b) => b[1] - a[1])[0][0]) }))
      .sort((a, b) => a.label.localeCompare(b.label, 'pt-BR'));
  }
  // Nome todo em minúsculas na Tabela de Projetos (ex.: "pedreira") aparece com as iniciais maiúsculas.
  const bonito = n => (n === n.toLowerCase() ? n.replace(/(^|\s)(\S)/g, (x, a, b) => a + b.toUpperCase()).replace(/ (Da|De|Do|Das|Dos|E) /g, x => x.toLowerCase()) : n);
  const nomeMun = m => (m === TODOS ? 'Todos os municípios' : (municipios.find(x => x.id === norm(m))?.label || m));

  function filtrados() {
    const m = estado.municipio;
    return (itens || []).filter(i => i.tipo === estado.aba)
      .filter(i => m === TODOS || i.municipio === TODOS || norm(i.municipio) === m)
      .filter(i => {
        if (estado.ano === 'todos') return true;
        const a = estado.ano;
        if (i.tipo === 'recesso') return (i.inicio || '').slice(0, 4) <= a && (i.fim || '').slice(0, 4) >= a;
        if (i.tipo === 'feriado') return i.recorrente || (i.data || '').startsWith(a);
        return (i.turno1 || '').startsWith(a) || (i.posse || '').startsWith(a);
      })
      .sort((a, b) => (a.inicio || a.data || a.turno1 || '').localeCompare(b.inicio || b.data || b.turno1 || '')
        || nomeMun(a.municipio).localeCompare(nomeMun(b.municipio), 'pt-BR'));
  }
  function anos() {
    const s = new Set([String(new Date().getFullYear())]);
    for (const i of itens || []) for (const c of ['inicio', 'fim', 'data', 'turno1', 'posse']) if (valida(i[c]) && !(c === 'data' && i.recorrente)) s.add(i[c].slice(0, 4));
    return [...s].sort();
  }

  const EXPLICA = {
    recesso: 'Períodos em que um órgão para (prefeitura, câmara, cartório, GRAPROHAB…). Servem para calcular quanto tempo a aprovação perde quando o planejamento cai nessas datas.',
    feriado: 'Feriados nacionais, estaduais e do município, e pontos facultativos. Entram na conta dos dias úteis do planejamento e dos recessos.',
    eleicao: 'Eleição do prefeito e posse do novo governo. Uma aprovação que começa no período de atenção e termina depois da posse atravessa a troca de governo e pode ter de recomeçar.'
  };

  function htmlFormulario() {
    const t = estado.aba;
    const e = estado.editando || {};
    const mun = MlSelectUnico.html({
      id: 'pcfg-form-mun', label: 'Município', semId: true, largura: '100%',
      items: municipios.concat([{ id: OUTRO, label: 'Outro município (digitar)…' }]),
      selectedId: estado.munForm, todos: { id: TODOS, label: 'Todos os municípios' }, placeholder: 'Digite ou escolha o município'
    });
    const outro = `<div class="pcfg-campo" ${estado.munForm === OUTRO ? '' : 'hidden'} id="pcfg-outro-box"><label for="pcfg-outro">Nome do município</label><input id="pcfg-outro" type="text" maxlength="80" value="${esc(estado.outro)}"></div>`;
    const campo = (id, rot, tipo, valor, extra = '') => `<div class="pcfg-campo"><label for="${id}">${rot}</label><input id="${id}" type="${tipo}" value="${esc(valor ?? '')}" ${extra}></div>`;
    let corpo = '';
    if (t === 'recesso') {
      corpo = campo('pcfg-orgao', 'Órgão', 'text', e.orgao ?? 'Prefeitura', 'maxlength="80" placeholder="Prefeitura, câmara, cartório…"')
        + campo('pcfg-inicio', 'Início', 'date', e.inicio) + campo('pcfg-fim', 'Fim', 'date', e.fim);
    } else if (t === 'feriado') {
      corpo = campo('pcfg-data', 'Data', 'date', e.data) + campo('pcfg-nome', 'Nome', 'text', e.nome, 'maxlength="100" placeholder="Ex.: Aniversário da cidade"')
        + `<div class="pcfg-campo"><label for="pcfg-tipo">Tipo</label><select id="pcfg-tipo">${TIPOS_FERIADO.map(x => `<option${(e.feriado || 'Municipal') === x ? ' selected' : ''}>${x}</option>`).join('')}</select></div>`
        + `<label class="pcfg-check"><input id="pcfg-recorrente" type="checkbox"${e.recorrente ? ' checked' : ''}> Repete todo ano na mesma data</label>`;
    } else {
      corpo = campo('pcfg-turno1', '1º turno', 'date', e.turno1) + campo('pcfg-turno2', '2º turno (se houver)', 'date', e.turno2)
        + campo('pcfg-posse', 'Posse do novo prefeito', 'date', e.posse) + campo('pcfg-atencao', 'Atenção a partir de', 'date', e.atencao, 'title="Aprovação que começa a partir desta data e termina depois da posse atravessa a troca de governo."');
    }
    return `<div class="resumo-card pcfg-form" id="pcfg-form">
      <h3>${e.id ? 'Editar' : TIPOS[t].novo.replace('Incluir', 'Novo').replace('Novo eleição', 'Nova eleição')}</h3>
      <div class="pcfg-grade"><div class="pcfg-campo pcfg-mun">${mun}</div>${outro}${corpo}
        <div class="pcfg-campo pcfg-obs"><label for="pcfg-obs">Observação</label><input id="pcfg-obs" type="text" maxlength="300" value="${esc(e.observacao ?? '')}"></div>
      </div>
      <p class="pcfg-erro" id="pcfg-erro" role="alert"></p>
      <div class="pcfg-botoes"><button type="button" class="btn btn-outline" id="pcfg-cancelar">Cancelar</button>
        <button type="button" class="btn btn-primary" id="pcfg-salvar"><i data-lucide="check" style="width:16px;height:16px;"></i> Salvar</button></div>
    </div>`;
  }

  function htmlTabela() {
    const lista = filtrados();
    const t = estado.aba;
    const acoes = i => `<td class="is-right tvig-acoes">${window.botoesAcaoHtml ? botoesAcaoHtml([
      { tipo: 'editar', onclick: `ProjetosConfiguracoes.editar('${esc(i.id)}')` },
      { tipo: 'excluir', onclick: `ProjetosConfiguracoes.excluir('${esc(i.id)}')` }
    ]) : ''}</td>`;
    const munCel = i => `<td title="${esc(nomeMun(i.municipio))}">${i.municipio === TODOS ? '<span class="pcfg-todos">Todos</span>' : esc(nomeMun(i.municipio))}</td>`;
    const obs = i => `<td class="pcfg-quebra" title="${esc(i.observacao || '')}">${esc(i.observacao || '')}</td>`;
    let cab, cols, linha;
    if (t === 'recesso') {
      cols = '<col style="width:16%"><col style="width:14%"><col style="width:90px"><col style="width:90px"><col style="width:80px"><col style="width:80px"><col><col style="width:84px">';
      cab = '<th>Município</th><th>Órgão</th><th class="is-center">Início</th><th class="is-center">Fim</th><th class="is-right">Dias corridos</th><th class="is-right">Dias úteis</th><th>Observação</th><th class="is-right">Ações</th>';
      linha = i => `<tr>${munCel(i)}<td>${esc(i.orgao || '')}</td><td class="is-center">${br(i.inicio)}</td><td class="is-center">${br(i.fim)}</td>
        <td class="is-right">${corridos(i.inicio, i.fim)}</td><td class="is-right">${i.municipio === TODOS && estado.municipio === TODOS ? diasUteis(itens, '', i.inicio, i.fim) : diasUteis(itens, i.municipio === TODOS ? estado.municipio : i.municipio, i.inicio, i.fim)}</td>${obs(i)}${acoes(i)}</tr>`;
    } else if (t === 'feriado') {
      cols = '<col style="width:90px"><col style="width:50px"><col style="width:16%"><col><col style="width:130px"><col style="width:90px"><col style="width:18%"><col style="width:84px">';
      cab = '<th class="is-center">Data</th><th class="is-center">Dia</th><th>Município</th><th>Feriado</th><th>Tipo</th><th class="is-center">Todo ano</th><th>Observação</th><th class="is-right">Ações</th>';
      linha = i => {
        const d = i.recorrente && estado.ano !== 'todos' ? estado.ano + i.data.slice(4) : i.data;
        return `<tr>${'<td class="is-center">' + (i.recorrente ? br(d).slice(0, 5) + (estado.ano !== 'todos' ? '/' + estado.ano : '') : br(d)) + '</td>'}
        <td class="is-center">${valida(d) ? SEMANA[dataUTC(d).getUTCDay()] : ''}</td>${munCel(i)}<td class="pcfg-quebra">${esc(i.nome || '')}</td>
        <td><span class="pcfg-selo pcfg-${norm(i.feriado || '').replace(/\s+/g, '-').toLowerCase()}">${esc(i.feriado || '')}</span></td>
        <td class="is-center">${i.recorrente ? 'Sim' : '—'}</td>${obs(i)}${acoes(i)}</tr>`;
      };
    } else {
      cols = '<col style="width:16%"><col style="width:60px"><col style="width:92px"><col style="width:92px"><col style="width:120px"><col style="width:150px"><col><col style="width:84px">';
      cab = '<th>Município</th><th class="is-center">Ano</th><th class="is-center">1º turno</th><th class="is-center">2º turno</th><th class="is-center">Posse</th><th class="is-center">Período de atenção</th><th>Observação</th><th class="is-right">Ações</th>';
      const hoje = iso(new Date());
      linha = i => {
        const emAtencao = i.atencao && hoje >= i.atencao && hoje < i.posse;
        return `<tr class="${emAtencao ? 'is-alerta' : ''}">${munCel(i)}<td class="is-center">${esc((i.turno1 || '').slice(0, 4))}</td>
        <td class="is-center">${br(i.turno1)}</td><td class="is-center">${i.turno2 ? br(i.turno2) : '—'}</td>
        <td class="is-center">${br(i.posse)}${emAtencao ? ' <span class="cc-selo-alerta">AGORA</span>' : ''}</td>
        <td class="is-center">${i.atencao ? br(i.atencao) + ' a ' + br(somaDias(i.posse, -1)) : '—'}</td>${obs(i)}${acoes(i)}</tr>`;
      };
    }
    const corpo = lista.length ? lista.map(linha).join('')
      : `<tr><td colspan="8" style="text-align:center;padding:30px;white-space:normal;">Nenhum ${t === 'eleicao' ? 'registro de eleição' : t} para exibir${estado.municipio !== TODOS || estado.ano !== 'todos' ? ' com estes filtros' : ''}.</td></tr>`;
    return `<div class="cc-scroll pcfg-scroll"><table class="cc-table pcfg-tabela"><colgroup>${cols}</colgroup><thead><tr>${cab}</tr></thead><tbody>${corpo}</tbody></table></div>
      <p class="pcfg-rodape">${lista.length} ${lista.length === 1 ? 'item' : 'itens'}${t === 'recesso' ? ' · dias úteis = segunda a sexta, sem os feriados e pontos facultativos do município' : ''}${t === 'eleicao' ? ' · o 2º turno só acontece em municípios com mais de 200 mil eleitores' : ''}</p>`;
  }

  function render() {
    if (!raiz) return;
    const t = estado.aba;
    const anoSug = estado.ano !== 'todos' ? Number(estado.ano) : new Date().getFullYear();
    const anoEleicao = Math.ceil(anoSug / 4) * 4;
    const extra = t === 'feriado'
      ? `<button type="button" class="btn btn-outline" id="pcfg-nacionais" title="Inclui os feriados nacionais, o 9 de julho (SP) e os pontos facultativos de Carnaval e Corpus Christi para todos os municípios"><i data-lucide="calendar-plus" style="width:16px;height:16px;"></i> Feriados nacionais de ${anoSug}</button>`
      : t === 'eleicao'
        ? `<button type="button" class="btn btn-outline" id="pcfg-eleicao-auto" title="Inclui a eleição municipal de ${anoEleicao} para todos os municípios: 1º turno no primeiro domingo de outubro, 2º turno no último domingo de outubro e posse em 1º de janeiro"><i data-lucide="calendar-plus" style="width:16px;height:16px;"></i> Eleição municipal de ${anoEleicao}</button>`
        : '';
    raiz.innerHTML = `
      <div class="ml-tabs proj-abas pcfg-abas" role="tablist">${Object.entries(TIPOS).map(([k, v]) =>
        `<button type="button" role="tab" class="ml-tab${k === t ? ' is-active' : ''}" aria-selected="${k === t}" data-aba="${k}">${v.nome}</button>`).join('')}</div>
      <p class="pcfg-explica">${EXPLICA[t]}</p>
      <div class="pcfg-barra">
        ${MlSelectUnico.html({ id: 'pcfg-filtro-mun', label: 'Município', semId: true, largura: '22rem', items: municipios, selectedId: estado.municipio, todos: { id: TODOS, label: 'Todos os municípios' }, placeholder: 'Digite ou escolha o município' })}
        <div class="pcfg-campo"><label for="pcfg-ano">Ano</label><select id="pcfg-ano"><option value="todos">Todos</option>${anos().map(a => `<option${a === estado.ano ? ' selected' : ''}>${a}</option>`).join('')}</select></div>
        <div class="pcfg-acoes">${extra}<button type="button" class="btn btn-primary" id="pcfg-novo"><i data-lucide="plus" style="width:16px;height:16px;"></i> ${TIPOS[t].novo}</button></div>
      </div>
      <p class="pcfg-aviso" id="pcfg-aviso" role="status"></p>
      ${estado.editando ? htmlFormulario() : ''}
      ${htmlTabela()}`;
    ligar();
    window.lucide?.createIcons?.();
  }

  function aviso(txt, erro) {
    const a = document.getElementById('pcfg-aviso');
    if (a) { a.textContent = txt; a.classList.toggle('is-erro', !!erro); }
  }

  function ligar() {
    raiz.querySelectorAll('[data-aba]').forEach(b => b.addEventListener('click', () => {
      estado.aba = b.dataset.aba; estado.editando = null; render();
    }));
    MlSelectUnico.bind('pcfg-filtro-mun', { onSelect: id => { estado.municipio = id; render(); } });
    document.getElementById('pcfg-ano').addEventListener('change', e => { estado.ano = e.target.value; render(); });
    document.getElementById('pcfg-novo').addEventListener('click', () => abrirForm({}));
    document.getElementById('pcfg-nacionais')?.addEventListener('click', incluirNacionais);
    document.getElementById('pcfg-eleicao-auto')?.addEventListener('click', incluirEleicao);
    if (estado.editando) {
      MlSelectUnico.bind('pcfg-form-mun', { onSelect: id => {
        estado.munForm = id;
        document.getElementById('pcfg-outro-box').hidden = id !== OUTRO;
        if (id === OUTRO) document.getElementById('pcfg-outro').focus();
      } });
      document.getElementById('pcfg-cancelar').addEventListener('click', () => { estado.editando = null; render(); });
      document.getElementById('pcfg-salvar').addEventListener('click', salvar);
      if (estado.aba === 'eleicao') {
        document.getElementById('pcfg-turno1').addEventListener('change', e => {
          if (!valida(e.target.value)) return;
          const a = Number(e.target.value.slice(0, 4));
          const posse = document.getElementById('pcfg-posse'), at = document.getElementById('pcfg-atencao');
          if (!posse.value) posse.value = (a + 1) + '-01-01';
          if (!at.value) at.value = a + '-07-01';
        });
      }
      document.getElementById('pcfg-form').scrollIntoView({ block: 'nearest' });
    }
  }

  function abrirForm(item) {
    estado.editando = { tipo: estado.aba, ...item };
    const m = item.municipio;
    if (!item.id) { estado.munForm = estado.municipio; estado.outro = ''; }
    else if (m === TODOS) { estado.munForm = TODOS; estado.outro = ''; }
    else if (municipios.some(x => x.id === norm(m))) { estado.munForm = norm(m); estado.outro = ''; }
    else { estado.munForm = OUTRO; estado.outro = m || ''; }
    render();
  }

  async function salvar() {
    const erro = document.getElementById('pcfg-erro');
    const v = id => (document.getElementById(id)?.value ?? '').trim();
    const t = estado.aba;
    let municipio = estado.munForm === TODOS ? TODOS : estado.munForm === OUTRO ? v('pcfg-outro') : nomeMun(estado.munForm);
    const falta = [];
    if (!municipio) falta.push('o município');
    const dados = { observacao: v('pcfg-obs') };
    if (t === 'recesso') {
      Object.assign(dados, { orgao: v('pcfg-orgao'), inicio: v('pcfg-inicio'), fim: v('pcfg-fim') });
      if (!dados.orgao) falta.push('o órgão');
      if (!valida(dados.inicio)) falta.push('o início');
      if (!valida(dados.fim)) falta.push('o fim');
      if (valida(dados.inicio) && valida(dados.fim) && dados.fim < dados.inicio) { erro.textContent = 'O fim do recesso está antes do início.'; return; }
    } else if (t === 'feriado') {
      Object.assign(dados, { data: v('pcfg-data'), nome: v('pcfg-nome'), feriado: v('pcfg-tipo'), recorrente: !!document.getElementById('pcfg-recorrente')?.checked });
      if (!valida(dados.data)) falta.push('a data');
      if (!dados.nome) falta.push('o nome');
    } else {
      Object.assign(dados, { turno1: v('pcfg-turno1'), turno2: v('pcfg-turno2'), posse: v('pcfg-posse'), atencao: v('pcfg-atencao') });
      if (!valida(dados.turno1)) falta.push('o 1º turno');
      if (!valida(dados.posse)) falta.push('a posse');
      if (dados.turno2 && !valida(dados.turno2)) falta.push('um 2º turno válido');
      if (dados.atencao && !valida(dados.atencao)) falta.push('uma data de atenção válida');
      if (valida(dados.turno1) && valida(dados.posse) && dados.posse <= dados.turno1) { erro.textContent = 'A posse precisa ser depois do 1º turno.'; return; }
      if (dados.turno2 && valida(dados.turno2) && dados.turno2 <= dados.turno1) { erro.textContent = 'O 2º turno precisa ser depois do 1º turno.'; return; }
    }
    if (falta.length) { erro.textContent = 'Preencha ' + falta.join(', ').replace(/, ([^,]*)$/, ' e $1') + '.'; return; }
    const botao = document.getElementById('pcfg-salvar');
    botao.disabled = true;
    try {
      const agora = new Date().toISOString();
      const antes = estado.editando.id ? todosDocs.find(d => d.id === estado.editando.id) : null;
      const doc = antes
        ? { ...antes, ...dados, municipio, alteradoEm: agora, alteradoPor: usuario(),
          historico: [...(antes.historico || []), { em: agora, por: usuario(), antes: Object.fromEntries(Object.entries(antes).filter(([k]) => k !== 'historico')) }].slice(-30) }
        : { id: TIPOS[t].prefixo + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), tipo: t, ...dados, municipio, criadoEm: agora, criadoPor: usuario() };
      await gravar(doc);
      estado.editando = null;
      await carregar(true);
      await lerMunicipios();
      render();
      aviso(antes ? 'Alteração gravada.' : 'Incluído.');
    } catch (e) {
      console.error('Configurações de Projetos: falha ao gravar', e);
      botao.disabled = false;
      erro.textContent = 'Não foi possível gravar agora. Tente de novo.';
    }
  }

  async function confirmar(texto, titulo, perigo) {
    if (window.MlJanela?.confirmar) return window.MlJanela.confirmar({ titulo, texto, botao: perigo ? 'Excluir' : 'Confirmar', perigo });
    if (window.mouraConfirm) return !!(await window.mouraConfirm(texto));
    return window.confirm(texto);
  }

  async function excluir(id) {
    const i = todosDocs.find(d => d.id === id);
    if (!i) return;
    const desc = i.tipo === 'recesso' ? `o recesso de ${i.orgao} (${br(i.inicio)} a ${br(i.fim)})`
      : i.tipo === 'feriado' ? `o feriado "${i.nome}" (${br(i.data)})` : `a eleição de ${(i.turno1 || '').slice(0, 4)}`;
    if (!(await confirmar(`Excluir ${desc} de ${nomeMun(i.municipio)}? Ele deixa de valer no planejamento.`, 'Excluir', true))) return;
    try {
      await gravar({ ...i, excluido: true, excluidoEm: new Date().toISOString(), excluidoPor: usuario() });
      await carregar(true);
      render();
      aviso('Excluído.');
    } catch (e) {
      console.error('Configurações de Projetos: falha ao excluir', e);
      aviso('Não foi possível excluir agora. Tente de novo.', true);
    }
  }

  async function incluirVarios(novos, descricao) {
    if (!(await confirmar(`Incluir ${novos.length} ${descricao} para todos os municípios? Os que já estão cadastrados não são repetidos.`, 'Incluir', false))) return;
    try {
      const agora = new Date().toISOString();
      let n = 0;
      for (const d of novos) {
        await gravar({ id: TIPOS[d.tipo].prefixo + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), ...d, municipio: TODOS, criadoEm: agora, criadoPor: usuario(), origem: 'automatico' });
        n++;
      }
      await carregar(true);
      render();
      aviso(n + (n === 1 ? ' item incluído.' : ' itens incluídos.'));
    } catch (e) {
      console.error('Configurações de Projetos: falha ao incluir', e);
      await carregar(true);
      render();
      aviso('Parte não foi gravada. Tente de novo: os já incluídos não se repetem.', true);
    }
  }
  function incluirNacionais() {
    const ano = estado.ano !== 'todos' ? Number(estado.ano) : new Date().getFullYear();
    const ja = new Set((itens || []).filter(i => i.tipo === 'feriado' && i.municipio === TODOS).map(i => i.data));
    const novos = feriadosNacionais(ano).filter(f => !ja.has(f.data)).map(f => ({ tipo: 'feriado', data: f.data, nome: f.nome, feriado: f.tipo, recorrente: false, observacao: '' }));
    if (!novos.length) { aviso('Os feriados nacionais de ' + ano + ' já estão cadastrados.'); return; }
    incluirVarios(novos, 'feriados e pontos facultativos de ' + ano);
  }
  function incluirEleicao() {
    const base = estado.ano !== 'todos' ? Number(estado.ano) : new Date().getFullYear();
    const ano = Math.ceil(base / 4) * 4;
    const e = eleicaoMunicipal(ano);
    if ((itens || []).some(i => i.tipo === 'eleicao' && i.municipio === TODOS && (i.turno1 || '').startsWith(String(ano)))) {
      aviso('A eleição municipal de ' + ano + ' já está cadastrada.'); return;
    }
    incluirVarios([{ tipo: 'eleicao', ...e, observacao: '2º turno só em municípios com mais de 200 mil eleitores. Confira as datas no calendário do TSE.' }], 'registro da eleição municipal de ' + ano);
  }

  async function abrir() {
    raiz = document.getElementById('projetos-config-root');
    if (!raiz) return;
    raiz.innerHTML = '<p class="pcfg-explica">Carregando…</p>';
    try {
      await carregar(true);
      await lerMunicipios();
      render();
    } catch (e) {
      console.error('Configurações de Projetos: falha ao carregar', e);
      raiz.innerHTML = '<p class="pcfg-aviso is-erro">Não foi possível carregar as configurações. Recarregue a página.</p>';
    }
  }

  window.ProjetosConfiguracoes = {
    abrir,
    editar: id => { const i = todosDocs.find(d => d.id === id); if (i) abrirForm(i); },
    excluir,
    _feriadosNacionais: feriadosNacionais,
    _eleicaoMunicipal: eleicaoMunicipal
  };
})();
