(() => {
  // Atualização diária dos painéis Gerenciamento de Projetos (pedido da Isabella, 23/12/2026): toda manhã
  // (7h) as medições (API do Sienge) e o relatório Custo por Nível (tela do Sienge, CSV) de cada obra são
  // guardados no banco do Integra, e o painel lê daqui. O planejamento continua direto da API do Sienge.
  //
  //   projetos_medicoes   "<unidade>_<obra>"            índice: { atualizadoEm, medicoes: [{ numero, data, status }] }
  //                       "<unidade>_<obra>_m<número>"  uma medição: { numero, data, itens: [...] } (itens como no Sienge)
  //   projetos_custonivel "<unidade>_<obra>"            último relatório baixado
  //                       "<unidade>_<obra>_<AAAA-MM>"  foto do mês (o último baixado no mês)
  //                       { obra, unidade, baixadoEm, periodoFim, total: {...}, itens: [[...CAMPOS_CN]] }
  //   projetos_atualizacao "_status"                    { em, por, obras: { "<unidade>_<obra>": { medicoes, custoNivel } } }
  const COL_MED = 'projetos_medicoes';
  const COL_CN = 'projetos_custonivel';
  const COL_ST = 'projetos_atualizacao';
  // Colunas do Custo por Nível guardadas por item (na ordem de cada linha de "itens").
  const CAMPOS_CN = ['codigo', 'descricao', 'nivel', 'pctMedido', 'orcado', 'medido', 'realizado', 'estoque',
    'comprometido', 'verba', 'reprogramado', 'tendencia', 'saldoPedidoContrato'];
  const guardadas = new Map();
  const guardar = (chave, fn) => {
    if (!guardadas.has(chave)) {
      const p = fn();
      guardadas.set(chave, p);
      p.catch(() => guardadas.delete(chave));
    }
    return guardadas.get(chave);
  };
  const ler = async (id, col) => {
    const d = await window.DadosNucleo.lerConfig(String(id), col);
    return d.exists() ? d.data() : null;
  };
  const usuario = () => window.MouraAuth?.usuarioAtual?.()?.email || window.auth?.currentUser?.email || '';
  const hojeISO = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });

  async function paginas(caminho) {
    const out = [];
    const sep = caminho.includes('?') ? '&' : '?';
    for (let offset = 0; ;) {
      const p = await window.siengeFetchWithRetry(caminho + sep + 'offset=' + offset + '&limit=200');
      if (!Array.isArray(p?.results)) throw new Error('Resposta inválida do Sienge.');
      out.push(...p.results);
      offset += p.results.length;
      if (!p.results.length || offset >= Number(p.resultSetMetadata?.count ?? 0)) return out;
    }
  }

  const ITEM_MED = ['taskId', 'presentationId', 'description', 'summary', 'plannedQuantity', 'measuredQuantity',
    'cumulativeMeasuredQuantity', 'cumulativePercentage'];
  const enxuto = item => Object.fromEntries(ITEM_MED.filter(k => item[k] !== undefined).map(k => [k, item[k]]));

  // Medições: lista da obra no Sienge; grava as que ainda não estão no banco e regrava as duas últimas
  // (podem ter sido corrigidas). Devolve quantas medições foram lidas do Sienge.
  async function atualizarMedicoes(obra, unidade) {
    const u = String(Number(unidade));
    const filtros = new URLSearchParams({
      buildingId: obra, buildingUnitId: u, measurementStartDate: '2000-01-01', measurementEndDate: '2200-01-01'
    });
    const lista = (await paginas('/building-projects/progress-logs?' + filtros))
      .filter(m => /^\d+$/.test(String(m.measurementNumber)))
      .map(m => ({ numero: Number(m.measurementNumber), data: String(m.date ?? '').slice(0, 10), status: m.statusApproval || '' }))
      .sort((a, b) => a.data.localeCompare(b.data) || a.numero - b.numero);
    const indice = await ler(u + '_' + obra, COL_MED);
    const tinha = new Set((indice?.medicoes || []).filter(m => m.gravada).map(m => m.numero));
    const validas = lista.filter(m => m.status !== 'REPROVADA');
    const refazer = new Set(validas.slice(-2).map(m => m.numero));
    let lidas = 0;
    for (const m of validas) {
      if (tinha.has(m.numero) && !refazer.has(m.numero)) { m.gravada = true; continue; }
      const itens = await paginas('/building-projects/' + obra + '/progress-logs/' + m.numero + '/items/' + u);
      await window.DadosNucleo.gravarConfig(u + '_' + obra + '_m' + m.numero, { obra: String(obra), unidade: Number(u), ...m, itens: itens.map(enxuto) }, {}, COL_MED);
      m.gravada = true;
      lidas++;
    }
    await window.DadosNucleo.gravarConfig(u + '_' + obra, { obra: String(obra), unidade: Number(u), atualizadoEm: new Date().toISOString(), medicoes: lista }, {}, COL_MED);
    for (const k of [...guardadas.keys()]) if (k.includes('|' + u + '_' + obra)) guardadas.delete(k);
    return lidas;
  }

  // Última medição (não reprovada) até "ate" (AAAA-MM-DD), do banco; undefined quando a obra ainda não
  // tem medições guardadas (aí o painel consulta o Sienge como antes).
  function ultimaMedicao(unidade, obra, ate) {
    const u = String(Number(unidade));
    return guardar('ultima|' + u + '_' + obra + '|' + (ate || ''), async () => {
      const indice = await ler(u + '_' + obra, COL_MED);
      if (!indice) return undefined;
      const m = (indice.medicoes || []).filter(x => x.status !== 'REPROVADA' && x.gravada && (!ate || x.data <= ate))
        .sort((a, b) => b.data.localeCompare(a.data) || b.numero - a.numero)[0];
      if (!m) return null;
      const doc = await ler(u + '_' + obra + '_m' + m.numero, COL_MED);
      return doc ? { numero: m.numero, data: m.data, itens: doc.itens || [], doBanco: true } : undefined;
    });
  }

  // Percentual acumulado medido por tarefa (taskId → %), da última medição guardada.
  async function medidoPorTarefa(unidade, obra) {
    const ultima = await ultimaMedicao(unidade, obra);
    if (ultima === undefined) return undefined;
    const measured = new Map();
    for (const item of ultima?.itens || []) {
      if (item.summary) continue;
      const planejada = Number(item.plannedQuantity);
      const acum = item.cumulativePercentage !== null && item.cumulativePercentage !== undefined
        ? Number(item.cumulativePercentage)
        : planejada > 0 ? Number(item.cumulativeMeasuredQuantity) / planejada * 100 : null;
      if (Number.isFinite(acum)) measured.set(String(item.taskId), acum);
    }
    return { measured, doBanco: true };
  }

  // Custo por Nível da obra: o do mês de referência (foto do mês) ou o último baixado.
  function custoNivel(unidade, obra, mes) {
    const u = String(Number(unidade));
    return guardar('cn|' + u + '_' + obra + '|' + (mes || ''), async () => {
      const ultimo = await ler(u + '_' + obra, COL_CN);
      if (!mes || !ultimo || String(ultimo.baixadoEm).slice(0, 7) <= mes) return ultimo;
      return (await ler(u + '_' + obra + '_' + mes, COL_CN)) || null;
    });
  }

  // Grava os relatórios recebidos do Sienge ({ baixadoEm, unidade, obras: [{ obra, periodoFim, itens }] }).
  async function gravarCustoNivel(pacote) {
    const u = String(Number(pacote.unidade || 1));
    const mes = String(pacote.baixadoEm).slice(0, 7);
    const feitas = [];
    for (const o of pacote.obras || []) {
      const iNivel = CAMPOS_CN.indexOf('nivel');
      const raiz = (o.itens || []).filter(l => Number(l[iNivel]) === 1);
      const total = {};
      for (const c of ['orcado', 'medido', 'realizado', 'estoque', 'comprometido', 'verba', 'reprogramado', 'tendencia', 'saldoPedidoContrato']) {
        const i = CAMPOS_CN.indexOf(c);
        total[c] = Math.round(raiz.reduce((s, l) => s + (Number(l[i]) || 0), 0) * 100) / 100;
      }
      const doc = { obra: String(o.obra), unidade: Number(u), baixadoEm: pacote.baixadoEm, baixadoPor: usuario(),
        periodoFim: o.periodoFim || '', campos: CAMPOS_CN, total, itens: o.itens || [] };
      await window.DadosNucleo.gravarConfig(u + '_' + o.obra, doc, {}, COL_CN);
      await window.DadosNucleo.gravarConfig(u + '_' + o.obra + '_' + mes, doc, {}, COL_CN);
      feitas.push(String(o.obra));
    }
    for (const k of [...guardadas.keys()]) if (k.startsWith('cn|')) guardadas.delete(k);
    await marcarStatus(feitas.map(o => [u + '_' + o, { custoNivel: pacote.baixadoEm }]));
    return feitas;
  }

  async function marcarStatus(pares) {
    const atual = (await ler('_status', COL_ST)) || { obras: {} };
    for (const [chave, dados] of pares) atual.obras[chave] = { ...(atual.obras[chave] || {}), ...dados };
    atual.em = new Date().toISOString();
    atual.por = usuario();
    await window.DadosNucleo.gravarConfig('_status', atual, {}, COL_ST);
    guardadas.delete('status');
  }

  const status = () => guardar('status', async () => (await ler('_status', COL_ST)) || { obras: {} });

  // Medições de todas as obras pedidas (uma por vez, para não estourar o limite do Sienge).
  async function atualizarMedicoesDe(obras, unidade, aoAndar) {
    const u = String(Number(unidade));
    const resultado = { ok: [], erro: [] };
    for (const [i, obra] of obras.entries()) {
      aoAndar?.(i, obras.length, obra);
      try {
        await atualizarMedicoes(obra, u);
        resultado.ok.push(String(obra));
      } catch (e) {
        console.error('Falha ao guardar as medições da obra ' + obra, e);
        resultado.erro.push(String(obra) + ': ' + (e?.message || e));
      }
    }
    await marcarStatus(resultado.ok.map(o => [u + '_' + o, { medicoes: new Date().toISOString() }]));
    return resultado;
  }

  // Pacote do Custo por Nível vindo da aba do Sienge pelo endereço (#custonivel=<gzip em base64url>):
  // grava no banco, limpa o endereço e deixa o resultado em window.__custoNivelRecebido.
  async function receberDoEndereco() {
    const m = /#custonivel=([A-Za-z0-9_-]+)/.exec(location.hash);
    if (!m) return;
    history.replaceState(null, '', location.pathname + location.search);
    window.__custoNivelRecebido = { etapa: 'lendo' };
    try {
      const b64 = m[1].replace(/-/g, '+').replace(/_/g, '/');
      const bin = atob(b64 + '==='.slice((b64.length + 3) % 4));
      const u8 = Uint8Array.from(bin, c => c.charCodeAt(0));
      const texto = await new Response(new Blob([u8]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
      const pacote = JSON.parse(texto);
      for (let i = 0; i < 60 && !window.DadosNucleo; i++) await new Promise(r => setTimeout(r, 1000));
      const feitas = await gravarCustoNivel(pacote);
      window.__custoNivelRecebido = { etapa: 'pronto', obras: feitas, baixadoEm: pacote.baixadoEm };
    } catch (e) {
      console.error('Falha ao gravar o Custo por Nível recebido', e);
      window.__custoNivelRecebido = { etapa: 'erro', erro: String(e?.message || e) };
    }
  }

  window.ProjetosAtualizacao = {
    CAMPOS_CN, hojeISO, atualizarMedicoes, atualizarMedicoesDe, ultimaMedicao, medidoPorTarefa, custoNivel,
    gravarCustoNivel, status, marcarStatus, receberDoEndereco,
    limpar() { guardadas.clear(); }
  };
  receberDoEndereco();
})();
