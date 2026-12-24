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
  // 24/12/2026: a atualização diária regravava todas as obras (cerca de 1.600 registros) mesmo sem mudança.
  // Agora só grava quando o conteúdo mudou, sem contar a data/autor do download (a data da última conferência
  // fica no _status de projetos_atualizacao, como já era). Comparação com as chaves em ordem (o banco reordena).
  const canonico = (v) => Array.isArray(v) ? '[' + v.map(canonico).join(',') + ']'
    : v && typeof v === 'object' ? '{' + Object.keys(v).sort().filter(k => v[k] !== undefined).map(k => JSON.stringify(k) + ':' + canonico(v[k])).join(',') + '}'
    : JSON.stringify(v === undefined ? null : v);
  const semCampos = (o, campos) => { const c = { ...(o || {}) }; for (const k of campos) delete c[k]; return c; };
  // Grava só se mudou (ignorando "campos"). Devolve true quando gravou.
  async function gravarSeMudou(id, doc, col, campos = []) {
    const atual = await ler(id, col).catch(() => null);
    if (atual && canonico(semCampos(atual, campos)) === canonico(semCampos(JSON.parse(JSON.stringify(doc)), campos))) return false;
    await window.DadosNucleo.gravarConfig(id, doc, {}, col);
    return true;
  }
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
      await gravarSeMudou(u + '_' + obra + '_m' + m.numero, { obra: String(obra), unidade: Number(u), ...m, itens: itens.map(enxuto) }, COL_MED);
      m.gravada = true;
      lidas++;
    }
    await gravarSeMudou(u + '_' + obra, { obra: String(obra), unidade: Number(u), atualizadoEm: new Date().toISOString(), medicoes: lista }, COL_MED, ['atualizadoEm']);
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
      // Sem mudança no relatório, o registro guarda a data da última mudança; a da última conferência vem do _status.
      if (ultimo) {
        const st = await status().catch(() => null);
        const conferido = st?.obras?.[u + '_' + obra]?.custoNivel;
        ultimo.conferidoEm = conferido && String(conferido) > String(ultimo.baixadoEm || '') ? conferido : ultimo.baixadoEm;
      }
      if (!mes || !ultimo || String(ultimo.baixadoEm).slice(0, 7) <= mes) return ultimo;
      return (await ler(u + '_' + obra + '_' + mes, COL_CN)) || null;
    });
  }

  // Grava os relatórios recebidos do Sienge ({ baixadoEm, unidade, obras: [{ obra, periodoFim, itens }] }).
  // Relatório de um mês anterior (histórico): a obra traz "mes" (AAAA-MM) e o período final foi o último dia
  // desse mês; grava só a foto do mês, sem mexer no último baixado.
  async function gravarCustoNivel(pacote) {
    const u = String(Number(pacote.unidade || 1));
    const feitas = [];
    for (const o of pacote.obras || []) {
      const historico = /^\d{4}-\d{2}$/.test(o.mes || '');
      const mes = historico ? o.mes : String(pacote.baixadoEm).slice(0, 7);
      const iNivel = CAMPOS_CN.indexOf('nivel');
      const raiz = (o.itens || []).filter(l => Number(l[iNivel]) === 1);
      const total = {};
      for (const c of ['orcado', 'medido', 'realizado', 'estoque', 'comprometido', 'verba', 'reprogramado', 'tendencia', 'saldoPedidoContrato']) {
        const i = CAMPOS_CN.indexOf(c);
        total[c] = Math.round(raiz.reduce((s, l) => s + (Number(l[i]) || 0), 0) * 100) / 100;
      }
      const doc = { obra: String(o.obra), unidade: Number(u), baixadoEm: pacote.baixadoEm, baixadoPor: usuario(),
        mesReferencia: mes, periodoFim: o.periodoFim || '', campos: CAMPOS_CN, total, itens: o.itens || [] };
      if (!historico) await gravarSeMudou(u + '_' + o.obra, doc, COL_CN, ['baixadoEm', 'baixadoPor']);
      await gravarSeMudou(u + '_' + o.obra + '_' + mes, doc, COL_CN, ['baixadoEm', 'baixadoPor']);
      feitas.push(historico ? String(o.obra) + ' ' + mes : String(o.obra));
    }
    for (const k of [...guardadas.keys()]) if (k.startsWith('cn|')) guardadas.delete(k);
    const atuais = (pacote.obras || []).filter(o => !/^\d{4}-\d{2}$/.test(o.mes || '')).map(o => String(o.obra));
    if (atuais.length) await marcarStatus(atuais.map(o => [u + '_' + o, { custoNivel: pacote.baixadoEm }]));
    return feitas;
  }

  async function marcarStatus(pares) {
    const atual = (await ler('_status', COL_ST)) || { obras: {} };
    atual.obras = atual.obras || {};
    for (const [chave, dados] of pares) {
      atual.obras[chave] = { ...(atual.obras[chave] || {}), ...dados };
      // Custo por Nível baixado: a obra sai da lista de pendentes.
      if (dados.custoNivel && atual.pendentesCustoNivel) {
        const obra = String(chave).split('_')[1];
        atual.pendentesCustoNivel = atual.pendentesCustoNivel.filter(o => String(o) !== obra);
      }
    }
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

  // Botão "Atualizar" (pedido da Isabella, 23/12/2026): só as obras com algo novo desde a última atualização,
  // para não gastar consultas no Sienge. Duas consultas acham as obras alteradas:
  //   - medições de todas as obras (lista sem filtro de obra), comparadas com as guardadas no banco;
  //   - títulos emitidos desde a última atualização (Bulk Data de parcelas a pagar) apropriados na unidade.
  // As medições dessas obras são relidas na hora; o Custo por Nível delas fica marcado como pendente
  // ("pendentesCustoNivel") para a próxima coleta na tela do Sienge.
  async function atualizarAlteradas(unidade, obrasDoPainel, aoAndar) {
    const u = String(Number(unidade));
    const painel = new Set((obrasDoPainel || []).map(String));
    const st = await status();
    const hoje = hojeISO();
    const ultima = String(st.em || '').slice(0, 10) || hoje;
    const desde = new Date(Date.parse(ultima + 'T12:00:00') - 86400000).toISOString().slice(0, 10);
    const alteradas = new Map();
    aoAndar?.('Procurando medições novas no Sienge…');
    const inicio = new Date(Date.now() - 400 * 86400000).toISOString().slice(0, 10);
    const lista = await paginas('/building-projects/progress-logs?' + new URLSearchParams({
      buildingUnitId: u, measurementStartDate: inicio, measurementEndDate: '2200-01-01'
    }));
    const porObra = new Map();
    for (const m of lista) {
      const o = String(m.buildingId);
      if (painel.size && !painel.has(o)) continue;
      if (!porObra.has(o)) porObra.set(o, []);
      porObra.get(o).push(m);
    }
    for (const [o, meds] of porObra) {
      const indice = await ler(u + '_' + o, COL_MED);
      const conhecidas = new Set((indice?.medicoes || []).map(x => x.numero + '|' + x.data + '|' + x.status));
      if (meds.some(m => !conhecidas.has(Number(m.measurementNumber) + '|' + String(m.date ?? '').slice(0, 10) + '|' + (m.statusApproval || '')))) {
        alteradas.set(o, 'medição');
      }
    }
    aoAndar?.('Procurando notas e títulos lançados desde ' + desde.split('-').reverse().join('/') + '…');
    const titulos = await window.siengeFetchWithRetry('/bulk-data/v1/outcome?startDate=' + desde + '&endDate=' + hoje
      + '&selectionType=I&correctionIndexerId=0&correctionDate=2023-01-01&withAuthorizations=false', 3);
    for (const t of (titulos?.data ?? titulos) || []) {
      for (const bc of t.buildingsCosts || []) {
        const o = String(bc.buildingId);
        if (String(bc.buildingUnitId) !== u || (painel.size && !painel.has(o))) continue;
        if (!alteradas.has(o)) alteradas.set(o, 'título');
      }
    }
    const obras = [...alteradas.keys()];
    let res = { ok: [], erro: [] };
    if (obras.length) {
      res = await atualizarMedicoesDe(obras, u, (i, n, o) => aoAndar?.('Atualizando as medições: obra ' + o + ' (' + (i + 1) + ' de ' + n + ')…'));
    }
    const atual = (await ler('_status', COL_ST)) || { obras: {} };
    atual.pendentesCustoNivel = [...new Set([...(atual.pendentesCustoNivel || []), ...obras])].sort();
    atual.em = new Date().toISOString();
    atual.por = usuario();
    await window.DadosNucleo.gravarConfig('_status', atual, {}, COL_ST);
    guardadas.delete('status');
    return { alteradas: Object.fromEntries(alteradas), medicoes: res, desde };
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
    CAMPOS_CN, hojeISO, atualizarMedicoes, atualizarMedicoesDe, atualizarAlteradas, ultimaMedicao, medidoPorTarefa, custoNivel,
    gravarCustoNivel, status, marcarStatus, receberDoEndereco,
    limpar() { guardadas.clear(); }
  };
  receberDoEndereco();
})();
