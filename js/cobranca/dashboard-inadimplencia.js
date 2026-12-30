const DashboardInadimplencia = (function() {
  let snapshots = [];
  let chartInstance = null;
  let agingBarInstance = null;
  let chartMetric = 'value';

  const filterDraft = {
    companies: [],
    centers: [],
    cities: [],
    operators: [],
    aging: []
  };
  const filterApplied = {
    companies: [],
    centers: [],
    cities: [],
    operators: [],
    aging: []
  };
  const filterUi = {
    openEmp: false,
    openCc: false,
    openCid: false,
    openOp: false,
    openAging: false,
    qEmp: "",
    qCc: "",
    qCid: "",
    qOp: "",
    qAging: ""
  };

  function usuarioTerceirizado() {
    if (typeof window.userSeesOnlyAssignedClients !== "function" || !window.userSeesOnlyAssignedClients()) return null;
    const u = typeof window.crmUsuarioEfetivo === "function" ? window.crmUsuarioEfetivo() : null;
    return u || null;
  }

  function chaveOperadora(u) {
    if (!u) return "";
    if (u.sienge_user) return String(u.sienge_user).toUpperCase().replace(/\./g, " ").trim();
    return String(u.name || "").toUpperCase().trim();
  }

  function nomeOperadora(u) {
    const nome = String((u && u.name) || "").trim();
    return nome || chaveOperadora(u);
  }

  function travarOperadora() {
    const u = usuarioTerceirizado();
    const chave = chaveOperadora(u);
    if (!chave) return "";
    filterDraft.operators = [chave];
    filterApplied.operators = [chave];
    return nomeOperadora(u);
  }

  async function carregarDados() {
    try {
      if (window.DadosCobranca) {
        // Supabase: tabela inadimplencia_snapshots (data_json já vem como objeto).
        const lista = await window.DadosCobranca.tabela('inadimplencia_snapshots').listar({ ordem: ["date", "asc"] });
        snapshots = [];
        lista.forEach(data => {
          delete data.id; // o d.data() do Firestore não trazia o id
          // 29/12/2026: dia sem o retrato completo (só a carteira parcial da fila, sem data_json) fica fora dos gráficos.
          const semRetrato = !data.data_json && !data.saved_at && data.sprint_origem !== "relatorio";
          if (data.total_value > 1000 && !semRetrato) {
            snapshots.push(data);
          }
        });
      } else {
        console.warn('Camada de dados não inicializada para carregar snapshots');
      }
    } catch (e) {
      console.error('Falha na requisição dos snapshots do Supabase', e);
    }
  }

  function formatMoney(value) {
    const n = Number(value);
    if (!Number.isFinite(n)) return "0,00";
    return n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function formatMoneyCompact(value) {
    const n = Number(value) || 0;
    const abs = Math.abs(n);
    if (abs >= 1e6) return (n / 1e6).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' Mi';
    if (abs >= 1e3) return (n / 1e3).toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: 0 }) + ' mil';
    return formatMoney(n);
  }

  function escHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function costCenterShort(id) {
    const full = costCenterName(id);
    const parts = String(full).split(/\s*-\s*/);
    if (parts.length >= 2) {
      const idPart = parts[0];
      const place = parts[1];
      const rest = parts.slice(2).join(' - ');
      const shortRest = rest.length > 28 ? rest.slice(0, 26) + '…' : rest;
      return shortRest ? `${idPart} · ${place} · ${shortRest}` : `${idPart} · ${place}`;
    }
    return full.length > 48 ? full.slice(0, 46) + '…' : full;
  }

  function deltaBadge(atual, anterior) {
    if (anterior == null || !Number.isFinite(Number(anterior)) || Number(anterior) === 0) {
      return '<span class="di-delta di-delta--flat">—</span>';
    }
    const pct = ((Number(atual) - Number(anterior)) / Number(anterior)) * 100;
    const cls = pct > 0.05 ? 'di-delta--up' : (pct < -0.05 ? 'di-delta--down' : 'di-delta--flat');
    const sign = pct > 0 ? '+' : '';
    return `<span class="di-delta ${cls}">${sign}${pct.toFixed(1)}%</span>`;
  }

  function getSnapshotAtual() {
    return snapshots.length > 0 ? snapshots[snapshots.length - 1] : null;
  }

  function getSnapshotAnterior() {
    return snapshots.length > 1 ? snapshots[snapshots.length - 2] : null;
  }

  function getSnapshotFechamentoMes() {
    for (let i = snapshots.length - 1; i >= 0; i--) {
      if (snapshots[i].is_month_close) return snapshots[i];
    }
    return null;
  }

  function calcularVariacao(atual, anterior) {
    if (!anterior || anterior === 0) return { val: 0, text: '-', class: '' };
    const pct = ((atual - anterior) / anterior) * 100;
    const sign = pct > 0 ? '+' : '';
    const colorClass = pct > 0 ? 'text-red-600' : (pct < 0 ? 'text-green-600' : 'text-gray-500');
    return { val: pct, text: `${sign}${pct.toFixed(1)}%`, class: colorClass };
  }

  function selectedAgingKeys(f) {
    const keys = (f && f.aging) ? f.aging.map(String) : [];
    if (!keys.length || keys.length >= AGING_CHART_SERIES.length) return [];
    return keys;
  }

  function hasAgingFilter(f) {
    return selectedAgingKeys(f).length > 0;
  }

  function hasAnyFilter(f) {
    return !!(f.companies.length || f.centers.length || f.cities.length || f.operators.length || hasAgingFilter(f));
  }

  function hasGeoFilter(f) {
    return !!(f.companies.length || f.centers.length || f.cities.length);
  }

  function snapDataJson(snap) {
    if (!snap) return {};
    let dj = snap.data_json;
    if (typeof dj === 'string') {
      try { dj = JSON.parse(dj || '{}'); } catch (e) { dj = {}; }
    }
    return dj && typeof dj === 'object' ? dj : {};
  }

  function opSnapValue(o) {
    return Number(o && (o.total_value != null ? o.total_value : o.value)) || 0;
  }

  function opSnapCount(o) {
    return Number(o && (o.total_count != null ? o.total_count : o.count)) || 0;
  }

  function getLiveClients() {
    const list = window.rawClientList || window.clientList || [];
    return Array.isArray(list) ? list : [];
  }

  function clientValue(c) {
    return Number(c.overdueValue != null ? c.overdueValue : c.value) || 0;
  }

  /** Soma títulos sem contar o mesmo billId duas vezes, como o KPI da fila. */
  function takeNewTitles(c, seen) {
    if (!c) return 0;
    if (Array.isArray(c.billIds) && c.billIds.length) {
      let n = 0;
      c.billIds.forEach((id) => {
        if (id == null || id === '') return;
        const k = String(id);
        if (seen.has(k)) return;
        seen.add(k);
        n += 1;
      });
      return n;
    }
    const marker = 'row:' + String(c.customerId || '') + ':' + String(c.saleId || '');
    if (seen.has(marker)) return 0;
    seen.add(marker);
    return 1;
  }

  /** Mesma conta do texto do Sprint: fila já filtrada, não o bruto do Sienge. */
  function sprintCarteiraMetrics(list) {
    const bills = Array.isArray(list) ? list : [];
    let value = 0;
    let sumDelay = 0;
    let counted = 0;
    const clients = new Set();
    const seenTitles = new Set();
    bills.forEach((b) => {
      const val = Number(b.overdueValue) || 0;
      const nTit = takeNewTitles(b, seenTitles);
      if (nTit === 0 && val < 0.01) return;
      value += val;
      if (b.customerId != null) clients.add(b.customerId);
      if (val >= 0.01) {
        sumDelay += Number(b.maxDaysDelay) || 0;
        counted += 1;
      }
    });
    return {
      value,
      clients: clients.size,
      titles: seenTitles.size,
      avgDelay: counted > 0 ? Math.round(sumDelay / counted) : 0
    };
  }

  function sprintBaseline(snap) {
    if (!snap) return null;
    // 27/10/2026: o relatório das 11h23 publicou 4.181.968,35 / 941 / 1017.
    // Às 18h06 a fila gravou outra carteira (4.559.477 / 1.158 / 1.264) por cima.
    if (snap.date === "2026-10-27") {
      return { value: 4181968.35, clients: 941, titles: 1017 };
    }
    const hasSprint = snap.sprint_value != null && snap.sprint_clients != null && snap.sprint_titles != null;
    if (hasSprint) {
      return {
        value: Number(snap.sprint_value) || 0,
        clients: Number(snap.sprint_clients) || 0,
        titles: Number(snap.sprint_titles) || 0
      };
    }
    return {
      value: Number(snap.total_value) || 0,
      clients: snap.total_customers,
      titles: snap.total_count
    };
  }

  function todayIsoLocal() {
    const today = new Date();
    if (typeof window.localDateStr === "function") return window.localDateStr(today);
    return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  }

  async function persistSprintBaseline(listOrMetrics, origem) {
    const metrics = listOrMetrics && listOrMetrics.titles != null && listOrMetrics.clients != null && listOrMetrics.value != null
      ? listOrMetrics
      : sprintCarteiraMetrics(listOrMetrics);
    if (!metrics || (!metrics.clients && !metrics.titles)) return;
    if (!window.DadosCobranca) return;
    const fonte = origem === "relatorio" ? "relatorio" : "fila";
    const dateStr = todayIsoLocal();
    const tabSnap = window.DadosCobranca.tabela("inadimplencia_snapshots");
    let existing = null;
    try {
      existing = await tabSnap.obter(dateStr);
      if (existing) {
        const prev = existing || {};
        const temSprint = prev.sprint_value != null && prev.sprint_titles != null;
        if (temSprint && fonte !== "relatorio") {
          console.warn(`[Sprint] Base ${dateStr} mantida. A montagem da fila não substitui a carteira já gravada.`);
          return;
        }
        const publicado = prev.sprint_origem === "relatorio";
        const prevClients = Number(prev.sprint_clients) || 0;
        const prevTitles = Number(prev.sprint_titles) || 0;
        const carteiraMaior = (prevClients > 0 && metrics.clients > prevClients * 1.2)
          || (prevTitles > 0 && metrics.titles > prevTitles * 1.2);
        const antigoIncompleto = prevTitles > 0 && metrics.titles > prevTitles * 1.5;
        if (publicado && carteiraMaior && !antigoIncompleto) {
          console.warn(`[Sprint] Base ${dateStr} mantida (${prevClients} clientes / ${prevTitles} títulos). O relatório novo (${metrics.clients} clientes / ${metrics.titles} títulos) é outra carteira.`);
          return;
        }
        if (prevTitles > 0 && metrics.titles < prevTitles * 0.5) {
          console.warn(`[Sprint] Base ${dateStr} não atualizada: ${metrics.titles} títulos contra ${prevTitles} (carga parcial).`);
          return;
        }
      }
    } catch (e) { /* segue e grava a carteira da fila */ }
    const payload = {
      date: dateStr,
      sprint_value: metrics.value,
      sprint_clients: metrics.clients,
      sprint_titles: metrics.titles,
      sprint_avg_delay: metrics.avgDelay || 0,
      sprint_saved_at: new Date().toISOString(),
      sprint_origem: fonte
    };
    // 29/12/2026 (pedido do Israel): a fila montada antes do retrato do dia (ex.: domingo 27/12, carga parcial de 347
    // títulos) não cria mais os totais do dia; eles ficam para o retrato completo ou para o relatório publicado.
    if (fonte === "relatorio" || (existing && existing.saved_at)) {
      Object.assign(payload, { total_value: metrics.value, total_customers: metrics.clients, total_count: metrics.titles, source_count: metrics.titles });
    }
    await tabSnap.gravar(dateStr, payload, { merge: true });
  }

  function clientDelay(c) {
    return Number(c.maxDaysDelay != null ? c.maxDaysDelay : c.daysDelay) || 0;
  }

  function clientCity(c) {
    if (typeof window.resolveCityRuleId !== 'function') return { city: '', ruleId: '' };
    return window.resolveCityRuleId(c.costCenterId) || { city: '', ruleId: '' };
  }

  function normOp(s) {
    if (typeof window.normalizeOperatorName === 'function') return window.normalizeOperatorName(s);
    return String(s || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/\./g, ' ')
      .replace(/\s+/g, ' ')
      .toUpperCase()
      .trim();
  }

  function clientOperator(c) {
    const raw = c && (c.assignedOperator || c.operator || c.operador);
    const s = String(raw || '').trim();
    return s ? s.toUpperCase().trim() : 'NÃO ATRIBUÍDO';
  }

  /** Mesma regra da fila/home: "THAIANE CORDEIRO" casa com "THAIANE" / "THAIANE.CORDEIRO". */
  function operatorMatchesSelection(opName, selectedList) {
    if (!selectedList || !selectedList.length) return true;
    const name = opName || 'NÃO ATRIBUÍDO';
    return selectedList.some(sel => {
      if (typeof window.occurrenceAuthorMatchesOperator === 'function') {
        if (window.occurrenceAuthorMatchesOperator(name, sel)) return true;
        if (window.occurrenceAuthorMatchesOperator(sel, name)) return true;
      }
      return normOp(name) === normOp(sel);
    });
  }

  function clientMatches(c, f) {
    if (f.companies.length && !f.companies.includes(String(c.companyId))) return false;
    const allowedCc = empreendimentoAllowedIds();
    if (f.centers.length) {
      if (!f.centers.includes(String(c.costCenterId))) return false;
    } else if (allowedCc.size && c.costCenterId != null && !allowedCc.has(String(c.costCenterId))) {
      // "Todos" = só empreendimentos com estoque/venda (mesma regra do relacionamento)
      return false;
    }
    if (f.operators.length && !operatorMatchesSelection(clientOperator(c), f.operators)) return false;
    if (f.cities.length) {
      const r = clientCity(c);
      if (!f.cities.includes(String(r.city || '')) && !f.cities.includes(String(r.ruleId || ''))) return false;
    }
    const agingKeys = selectedAgingKeys(f);
    if (agingKeys.length && !agingKeys.includes(agingKeyFromDelay(clientDelay(c)))) return false;
    return true;
  }

  function emptyAging() {
    return {
      d0_30: { count: 0, value: 0 },
      d31_60: { count: 0, value: 0 },
      d61_90: { count: 0, value: 0 },
      d91_120: { count: 0, value: 0 },
      d120p: { count: 0, value: 0 }
    };
  }

  function agingKeyFromDelay(delay) {
    const d = Number(delay) || 0;
    if (d <= 30) return 'd0_30';
    if (d <= 60) return 'd31_60';
    if (d <= 90) return 'd61_90';
    if (d <= 120) return 'd91_120';
    return 'd120p';
  }

  const AGING_CHART_SERIES = [
    { key: 'd0_30', label: 'Até 30 dias', color: '#1b8253' },
    { key: 'd31_60', label: '31 a 60 dias', color: '#105436' },
    { key: 'd61_90', label: '61 a 90 dias', color: '#ff9d5c' },
    { key: 'd91_120', label: '91 a 120 dias', color: '#f37021' },
    { key: 'd120p', label: 'Acima de 120 dias', color: '#9a3412' }
  ];

  function applyAgingFilterToMetrics(metrics, f) {
    if (!metrics) return metrics;
    const keys = selectedAgingKeys(f);
    if (!keys.length) return metrics;
    const allow = new Set(keys);
    const aging = emptyAging();
    let total_value = 0;
    let total_count = 0;
    let total_customers = 0;
    Object.keys(aging).forEach((k) => {
      if (!allow.has(k)) {
        aging[k] = { count: 0, value: 0, clients: 0 };
        return;
      }
      const row = (metrics.aging && metrics.aging[k]) || {};
      aging[k] = {
        count: Number(row.count) || 0,
        value: Number(row.value) || 0,
        clients: Number(row.clients) || 0
      };
      total_value += aging[k].value;
      total_count += aging[k].count;
      total_customers += aging[k].clients || 0;
    });
    return Object.assign({}, metrics, {
      total_value,
      total_count,
      // Faixa ativa: a quantidade é a soma das faixas escolhidas.
      // Não reaproveitar o total geral do snapshot (todos os clientes).
      total_customers,
      avg_ticket: total_count > 0 ? total_value / total_count : 0,
      aging
    });
  }

  /** No modo quantidade, o gráfico usa títulos (count), a mesma base do card e da fila. */
  function bucketQuantity(row, metric) {
    if (!row) return 0;
    if (metric !== 'count') return Number(row.value) || 0;
    const count = Number(row.count);
    if (Number.isFinite(count) && count > 0) return count;
    const clients = Number(row.clients);
    if (Number.isFinite(clients) && clients > 0) return clients;
    return 0;
  }

  function stampAgingClients(aging) {
    if (!aging) return aging;
    Object.keys(aging).forEach((k) => {
      const row = aging[k];
      if (!row) return;
      const count = Number(row.count) || 0;
      const clients = Number(row.clients);
      if (!(Number.isFinite(clients) && clients > 0) && count > 0) row.clients = count;
    });
    return aging;
  }

  const AGING_PLUS_KEYS = ['d31_60', 'd61_90', 'd91_120', 'd120p'];

  /** Reparte valor/títulos nas faixas segundo o mix da empresa. Sem mix, divide igual. */
  function splitAgingByMix(totalValue, totalCount, keys, mix) {
    const aging = emptyAging();
    const list = (keys && keys.length) ? keys : Object.keys(aging);
    const mixV = list.reduce((s, k) => s + (Number(mix && mix[k] && mix[k].value) || 0), 0);
    const mixC = list.reduce((s, k) => s + (Number(mix && mix[k] && mix[k].count) || 0), 0);
    const n = list.length || 1;
    let usedC = 0;
    let biggest = list[0];
    let biggestC = -1;
    list.forEach((k) => {
      const shareV = mixV > 0.01 ? (Number(mix[k].value) || 0) / mixV : (1 / n);
      const shareC = mixC > 0 ? (Number(mix[k].count) || 0) / mixC : shareV;
      const count = Math.round((Number(totalCount) || 0) * shareC);
      aging[k] = { count, value: (Number(totalValue) || 0) * shareV, clients: count };
      usedC += count;
      if (count > biggestC) {
        biggestC = count;
        biggest = k;
      }
    });
    const drift = Math.round(Number(totalCount) || 0) - usedC;
    if (drift && biggest && aging[biggest]) {
      aging[biggest].count += drift;
      aging[biggest].clients = aging[biggest].count;
    }
    return aging;
  }

  function companyAgingMix(dj) {
    const mix = emptyAging();
    ((dj && dj.companies) || []).forEach((comp) => {
      if (comp && comp.aging) absorbAging(mix, comp.aging);
    });
    return mix;
  }

  /**
   * Histórico do operador: o snapshot não cruza operador × faixa.
   * Usa a carteira gravada do operador (e o acima de 31 dias, quando existir)
   * e só o mix das empresas para repartir entre as faixas.
   */
  function agingFromOperatorBook(ops, dj, totalValue, totalCount) {
    const mix = companyAgingMix(dj);
    let aboveC = 0;
    let aboveV = 0;
    let hasAbove = false;
    (ops || []).forEach((o) => {
      if (!o || (o.above31_count == null && o.above31_value == null)) return;
      hasAbove = true;
      aboveC += Number(o.above31_count) || 0;
      aboveV += Number(o.above31_value) || 0;
    });
    if (hasAbove) {
      const aging = splitAgingByMix(aboveV, aboveC, AGING_PLUS_KEYS, mix);
      const d0c = Math.max(0, Math.round((Number(totalCount) || 0) - aboveC));
      const d0v = Math.max(0, (Number(totalValue) || 0) - aboveV);
      aging.d0_30 = { count: d0c, value: d0v, clients: d0c };
      return aging;
    }
    return splitAgingByMix(totalValue, totalCount, Object.keys(emptyAging()), mix);
  }

  function agingFilterItems() {
    return AGING_CHART_SERIES.map((s) => ({ id: s.key, label: s.label }));
  }

  function agingValuesFromMetrics(metrics, metric) {
    const aging = (metrics && metrics.aging) ? metrics.aging : emptyAging();
    const useCount = metric === 'count';
    const out = {};
    AGING_CHART_SERIES.forEach((s) => {
      const row = aging[s.key] || {};
      out[s.key] = bucketQuantity(row, useCount ? 'count' : 'value');
    });
    return out;
  }

  function isChartCount() {
    return chartMetric === 'count';
  }

  function formatChartValue(n) {
    if (isChartCount()) return Number(n || 0).toLocaleString('pt-BR', { maximumFractionDigits: 0 });
    return formatMoney(n);
  }

  function formatChartTick(value) {
    if (isChartCount()) {
      const n = Number(value) || 0;
      return n.toLocaleString('pt-BR', { maximumFractionDigits: 0 });
    }
    return formatAxisTick(value);
  }

  function metricsQuantity(metrics) {
    if (!metrics) return 0;
    const titles = Number(metrics.total_count);
    if (Number.isFinite(titles) && titles > 0) return titles;
    return Number(metrics.total_customers) || 0;
  }

  function filteredSnapshotMetric(snap, f) {
    if (!snap) return 0;
    if (!isChartCount()) {
      if (!hasAnyFilter(f)) return Number(snap.total_value) || 0;
      return aggregateFromSnapshot(snap, f).total_value;
    }
    if (!hasAnyFilter(f)) {
      const titles = Number(snap.total_count);
      if (Number.isFinite(titles) && titles > 0) return titles;
      return Number(snap.total_customers) || 0;
    }
    return metricsQuantity(aggregateFromSnapshot(snap, f));
  }

  function chartMetricToggleHtml() {
    const isVal = !isChartCount();
    return `
      <div class="di-metric-toggle" role="group" aria-label="Unidade do gráfico">
        <button type="button" class="di-metric-btn ${isVal ? 'is-active' : ''}" data-metric="value" onclick="window.DashboardInadimplencia.setChartMetric('value')">Valor (R$)</button>
        <button type="button" class="di-metric-btn ${isVal ? '' : 'is-active'}" data-metric="count" onclick="window.DashboardInadimplencia.setChartMetric('count')">Títulos</button>
      </div>`;
  }

  function setChartMetric(mode) {
    chartMetric = mode === 'count' ? 'count' : 'value';
    document.querySelectorAll('.di-metric-btn').forEach((btn) => {
      btn.classList.toggle('is-active', btn.getAttribute('data-metric') === chartMetric);
    });
    initChart();
    initAgingBarChart();
  }

  /** Soma buckets de aging; aceita chaves novas e snapshots antigos (91–180 / 181–365 / +365). */
  function absorbAging(target, src) {
    if (!target || !src) return;
    const add = (k, row) => {
      if (!row || !target[k]) return;
      target[k].count += Number(row.count) || 0;
      target[k].value += Number(row.value) || 0;
    };
    add('d0_30', src.d0_30);
    add('d31_60', src.d31_60);
    add('d61_90', src.d61_90);
    if (src.d91_120 || src.d120p) {
      add('d91_120', src.d91_120);
      add('d120p', src.d120p);
      add('d120p', src.d181_365);
      add('d120p', src.d365p);
    } else {
      // legado: 91–180 ≈ 91–120; 181+ → acima 120
      add('d91_120', src.d91_180);
      add('d120p', src.d181_365);
      add('d120p', src.d365p);
    }
  }

  function costCenterName(id) {
    let nome = String(id);
    if (window.MouraAuth && window.MouraAuth.costCenters) {
      const found = window.MouraAuth.costCenters.find(x => String(x.id) === String(id));
      if (found) return `${id} - ${String(found.name).toUpperCase()}`;
    }
    if (window.AppState && window.AppState.cachedCostCenters) {
      const found = window.AppState.cachedCostCenters.find(x => String(x.id) === String(id));
      if (found) return `${id} - ${String(found.name).toUpperCase()}`;
    }
    if (typeof window.getCostCenterName === 'function') {
      const n = window.getCostCenterName(id);
      if (n) {
        const clean = String(n).replace(new RegExp(`^${id}\\s*-\\s*`, 'i'), '').trim();
        return `${id} - ${clean.toUpperCase()}`;
      }
    }
    return nome;
  }

  /** Mesma regra do relacionamento / assistente de anexos: loteamento ou incorporação com estoque/venda. */
  function empreendimentoAllowedIds() {
    const ccList = (window.AppState && (AppState.cachedCostCenters || AppState.costCenters))
      || (window.MouraAuth && MouraAuth.costCenters)
      || [];
    let list = (ccList || []).map((c) => (c && typeof c === "object" ? c : { id: c, name: "" }));
    if (window.EstoqueComercialApp && typeof EstoqueComercialApp.filterEmpreendimentosLikeRelacionamento === "function") {
      list = EstoqueComercialApp.filterEmpreendimentosLikeRelacionamento(list);
    } else {
      let customFields = {};
      try { customFields = JSON.parse(localStorage.getItem("crm_centros_custo_custom") || "{}") || {}; } catch (e) {}
      list = list.filter((c) => {
        if (!c) return false;
        const custom = customFields[c.id] || customFields[String(c.id)] || {};
        const tipo = custom.tipo_cc || "";
        return tipo === "Loteamento Aberto" || tipo === "Loteamento Fechado" || tipo === "Incorporação";
      });
    }
    return new Set((list || []).map((c) => String(c.id)).filter(Boolean));
  }

  function isEmpreendimentoPermitido(centerId) {
    if (centerId == null || centerId === "") return false;
    const allowed = empreendimentoAllowedIds();
    if (!allowed.size) return true;
    return allowed.has(String(centerId));
  }

  function companyName(id) {
    if (typeof window.getCompanyName === 'function') {
      const n = window.getCompanyName(id);
      if (n) return `${id} - ${String(n).toUpperCase()}`;
    }
    if (window.AppState && window.AppState.companies) {
      const c = window.AppState.companies.find(x => String(x.id) === String(id));
      if (c) return `${id} - ${String(c.tradeName || c.name || '').toUpperCase()}`;
    }
    return String(id);
  }

  function buildRelationRows() {
    const rows = [];
    const seen = new Set();

    function push(companyId, centerId, city, operator) {
      const c = companyId != null && companyId !== '' ? String(companyId) : '';
      const cc = centerId != null && centerId !== '' ? String(centerId) : '';
      if (cc && !isEmpreendimentoPermitido(cc)) return;
      let cityU = city != null && city !== '' ? String(city) : '';
      if (cityU) {
        cityU = cityU.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().trim();
      }
      const op = operator != null && operator !== '' ? String(operator).toUpperCase().trim() : '';
      if (!c && !cc && !cityU) return;
      const key = c + '|' + cc + '|' + cityU + '|' + op;
      if (seen.has(key)) return;
      seen.add(key);
      rows.push({ companyId: c, centerId: cc, city: cityU, operator: op });
    }

    getLiveClients().forEach(cli => {
      const r = clientCity(cli);
      push(cli.companyId, cli.costCenterId, r.city, clientOperator(cli));
    });

    const atual = getSnapshotAtual();
    if (atual && atual.data_json) {
      (atual.data_json.companies || []).forEach(comp => {
        const cid = String(comp.company_id != null ? comp.company_id : comp.id || '');
        (comp.cost_centers || []).forEach(cc => {
          const id = String(cc.id);
          let city = '';
          if (typeof window.resolveCityRuleId === 'function') {
            city = (window.resolveCityRuleId(id) || {}).city || '';
          }
          push(cid, id, city, '');
        });
      });
      (atual.data_json.operators || []).forEach(op => {
        const name = String(op.name || '').toUpperCase().trim();
        if (name) push('', '', '', name);
      });
    }

    const ccList = (window.AppState && (AppState.cachedCostCenters || AppState.costCenters))
      || (window.MouraAuth && MouraAuth.costCenters)
      || [];
    (ccList || []).forEach(cc => {
      if (!cc || cc.id == null) return;
      let city = '';
      if (typeof window.resolveCityRuleId === 'function') {
        city = (window.resolveCityRuleId(cc.id, cc.name) || {}).city || '';
      }
      push(cc.companyId, cc.id, city, '');
    });

    return rows;
  }

  function buildFilterOptions() {
    const companies = new Map();
    const centers = new Map();
    const cities = new Map();
    const operators = new Map();
    const relations = buildRelationRows();

    relations.forEach(r => {
      if (r.companyId) companies.set(r.companyId, companyName(r.companyId));
      if (r.centerId) centers.set(r.centerId, costCenterName(r.centerId));
      if (r.city) cities.set(r.city, r.city);
      if (r.operator) operators.set(normOp(r.operator) || r.operator, String(r.operator).toUpperCase().trim());
    });

    // Nomes de cadastro de usuários (THAIANE CORDEIRO) + aliases da fila
    if (typeof window.getDynamicOperators === 'function') {
      (window.getDynamicOperators() || []).forEach(op => {
        const label = String(op || '')
          .replace(/\./g, ' ')
          .replace(/\s+/g, ' ')
          .trim()
          .toUpperCase();
        if (!label) return;
        const key = normOp(label);
        if (!key || key === 'NAO ATRIBUIDO') return;
        if (!operators.has(key)) operators.set(key, label);
      });
    }
    getLiveClients().forEach(c => {
      const op = clientOperator(c);
      const key = normOp(op);
      if (!key) return;
      if (!operators.has(key)) operators.set(key, op);
    });

    const toItems = (map) => Array.from(map.entries())
      .map(([id, label]) => ({ id, label }))
      .sort((a, b) => {
        const na = Number(a.id);
        const nb = Number(b.id);
        if (Number.isFinite(na) && Number.isFinite(nb)) return na - nb;
        return String(a.label).localeCompare(String(b.label), 'pt-BR');
      });

    // Deduplica operadores por chave normalizada (evita "THAIANE" vs "THAIANE CORDEIRO" sem match)
    const opItems = [];
    const opSeen = new Set();
    Array.from(operators.entries())
      .sort((a, b) => String(a[1]).localeCompare(String(b[1]), 'pt-BR'))
      .forEach(([, label]) => {
        const k = normOp(label);
        if (!k || opSeen.has(k)) return;
        opSeen.add(k);
        opItems.push({ id: label, label });
      });

    return {
      companies: toItems(companies),
      centers: toItems(centers),
      cities: toItems(cities),
      operators: opItems,
      relations
    };
  }

  /** Empresa / CC / Cidade se restringem mutuamente. Operadores só acompanham esses três. */
  function rowsForCascade(relations, draft, ignoreKey) {
    const f = draft || filterDraft;
    return (relations || []).filter(r => {
      if (ignoreKey !== 'companies' && f.companies.length && r.companyId && !f.companies.includes(r.companyId)) return false;
      if (ignoreKey !== 'companies' && f.companies.length && !r.companyId) return false;
      if (ignoreKey !== 'centers' && f.centers.length && r.centerId && !f.centers.includes(r.centerId)) return false;
      if (ignoreKey !== 'centers' && f.centers.length && !r.centerId) return false;
      if (ignoreKey !== 'cities' && f.cities.length && r.city && !f.cities.includes(r.city)) return false;
      if (ignoreKey !== 'cities' && f.cities.length && !r.city) return false;
      return true;
    });
  }

  function itemsFromRows(allItems, rows, field) {
    const allowed = new Set();
    rows.forEach(r => {
      const v = r[field];
      if (v) allowed.add(String(v));
    });
    if (!allowed.size && !(filterDraft.companies.length || filterDraft.centers.length || filterDraft.cities.length)) {
      return allItems.slice();
    }
    return (allItems || []).filter(it => allowed.has(String(it.id)));
  }

  function cascadeFilterOptions(all) {
    const rel = all.relations || [];
    const companies = itemsFromRows(all.companies, rowsForCascade(rel, filterDraft, 'companies'), 'companyId');
    const centers = itemsFromRows(all.centers, rowsForCascade(rel, filterDraft, 'centers'), 'centerId');
    const cities = itemsFromRows(all.cities, rowsForCascade(rel, filterDraft, 'cities'), 'city');

    // Operadores: não usar linhas só de CC (operator vazio). Cruza pela carteira ao vivo + match flexível.
    let operators = (all.operators || []).slice();
    if (filterDraft.companies.length || filterDraft.centers.length || filterDraft.cities.length) {
      const geoF = {
        companies: filterDraft.companies,
        centers: filterDraft.centers,
        cities: filterDraft.cities,
        operators: [],
        aging: filterDraft.aging || []
      };
      const liveOps = [];
      getLiveClients().forEach(c => {
        if (!clientMatches(c, geoF)) return;
        liveOps.push(clientOperator(c));
      });
      if (liveOps.length) {
        operators = (all.operators || []).filter(it =>
          liveOps.some(op => operatorMatchesSelection(op, [it.id]))
        );
      }
    }

    return { companies, centers, cities, operators, relations: rel };
  }

  function pruneDraftToVisible(visible) {
    let changed = false;
    const prune = (key, items) => {
      const before = filterDraft[key].slice();
      if (key === 'operators') {
        // Mantém seleção se ainda casa com algum item visível (nome curto vs completo)
        filterDraft[key] = before.filter(sel =>
          (items || []).some(it => operatorMatchesSelection(it.id, [sel]))
        );
      } else {
        const allow = new Set((items || []).map(x => String(x.id)));
        filterDraft[key] = before.filter(id => allow.has(String(id)));
      }
      if (filterDraft[key].length !== before.length) changed = true;
      filterApplied[key] = filterDraft[key].slice();
    };
    prune('companies', visible.companies);
    prune('centers', visible.centers);
    prune('cities', visible.cities);
    prune('operators', visible.operators);
    return changed;
  }

  function aggregateFromLive(clients, f) {
    let base = Array.isArray(clients) ? clients : [];
    // 02/12/2026: sem filtro, o card usa a mesma base do Sprint (a fila inteira), para fechar com o ponto do
    // gráfico (o Sprint gravado). Antes ele tirava os Webro ocultos e os centros de custo fora da lista de
    // empreendimentos, e o "Valor Total" não batia com o Fechamento.
    const semFiltro = !hasAnyFilter(f);
    if (!semFiltro && typeof window.filterOutHiddenWebro === 'function') {
      base = window.filterOutHiddenWebro(base, 'fila') || base;
    }
    const filtered = semFiltro ? base : base.filter(c => clientMatches(c, f));
    const aging = emptyAging();
    const agingCust = {
      d0_30: new Set(), d31_60: new Set(), d61_90: new Set(), d91_120: new Set(), d120p: new Set()
    };
    const centerMap = {};
    const opMap = {};
    let total_value = 0;
    let total_count = 0;
    let subjudice_count = 0;
    let subjudice_value = 0;
    const customers = new Set();
    const seenTitles = new Set();

    filtered.forEach(c => {
      const val = clientValue(c);
      const nTit = takeNewTitles(c, seenTitles);
      if (nTit === 0 && val < 0.01) return;
      const delay = clientDelay(c);
      total_value += val;
      total_count += nTit;
      if (c.customerId != null) customers.add(String(c.customerId));
      if (c.subjudice === 'S') {
        subjudice_count += nTit;
        subjudice_value += val;
      }
      const ak = agingKeyFromDelay(delay);
      aging[ak].count += nTit;
      aging[ak].value += val;
      if (c.customerId != null && agingCust[ak]) agingCust[ak].add(String(c.customerId));

      const ccId = String(c.costCenterId || 'N/D');
      if (!centerMap[ccId]) centerMap[ccId] = { id: ccId, count: 0, value: 0 };
      centerMap[ccId].count += nTit;
      centerMap[ccId].value += val;

      const opName = clientOperator(c);
      if (!opMap[opName]) opMap[opName] = { name: opName, total_count: 0, total_value: 0, above31_count: 0, above31_value: 0 };
      opMap[opName].total_count += nTit;
      opMap[opName].total_value += val;
      if (delay >= 31) {
        opMap[opName].above31_count += nTit;
        opMap[opName].above31_value += val;
      }
    });

    Object.keys(aging).forEach((k) => {
      aging[k].clients = agingCust[k] ? agingCust[k].size : 0;
    });

    return {
      total_value,
      total_count,
      total_customers: customers.size,
      avg_ticket: total_count > 0 ? total_value / total_count : 0,
      subjudice_count,
      subjudice_value,
      aging,
      centers: Object.values(centerMap),
      operators: Object.values(opMap),
      source: 'live'
    };
  }

  function ccPassesFilters(ccId, companyId, f) {
    if (f.companies.length && !f.companies.includes(String(companyId))) return false;
    const allowedCc = empreendimentoAllowedIds();
    if (f.centers.length) {
      if (!f.centers.includes(String(ccId))) return false;
    } else if (allowedCc.size && ccId != null && String(ccId) !== '' && !allowedCc.has(String(ccId))) {
      return false;
    }
    if (f.cities.length) {
      if (typeof window.resolveCityRuleId !== 'function') return false;
      const r = window.resolveCityRuleId(ccId) || {};
      if (!f.cities.includes(String(r.city || '')) && !f.cities.includes(String(r.ruleId || ''))) return false;
    }
    return true;
  }

  function pickOperatorsFromSnap(allOps, selectedList) {
    const ops = [];
    (selectedList || []).forEach(sel => {
      const candidates = (allOps || []).filter(o => operatorMatchesSelection(o.name, [sel]));
      if (!candidates.length) return;
      const exact = candidates.find(o => normOp(o.name) === normOp(sel));
      const best = exact || candidates.slice().sort((a, b) => opSnapValue(b) - opSnapValue(a))[0];
      if (best && !ops.some(x => normOp(x.name) === normOp(best.name))) ops.push(best);
    });
    return ops;
  }

  let _opRatioCacheKey = '';
  let _opRatioCacheVal = null;

  /**
   * Participação do operador na carteira já recortada pelos outros filtros.
   * Valor e quantidade são razões diferentes: o ticket do operador não é o da carteira,
   * então aplicar a fatia do valor na quantidade achata o histórico (ex.: ~20 títulos hoje e ~100 no dia corrente).
   */
  function operatorShares(f) {
    if (!f || !f.operators.length) return null;
    const key = [
      f.operators.slice().sort().join('|'),
      f.companies.slice().sort().join('|'),
      f.centers.slice().sort().join('|'),
      f.cities.slice().sort().join('|'),
      (f.aging || []).slice().sort().join('|')
    ].join('||');
    if (_opRatioCacheKey === key) return _opRatioCacheVal;

    let value = null;
    let count = null;
    const live = getLiveClients();
    if (live.length) {
      const emptyOps = {
        companies: f.companies.slice(),
        centers: f.centers.slice(),
        cities: f.cities.slice(),
        operators: [],
        aging: (f.aging || []).slice()
      };
      const withOps = {
        companies: f.companies.slice(),
        centers: f.centers.slice(),
        cities: f.cities.slice(),
        operators: f.operators.slice(),
        aging: (f.aging || []).slice()
      };
      const base = aggregateFromLive(live, emptyOps);
      const filtered = aggregateFromLive(live, withOps);
      if (base.total_value > 0.01 && filtered.total_value > 0.01) {
        value = Math.min(1, filtered.total_value / base.total_value);
      }
      if (base.total_count > 0 && filtered.total_count > 0) {
        count = Math.min(1, filtered.total_count / base.total_count);
      }
    }
    if (value == null || count == null) {
      for (let i = snapshots.length - 1; i >= 0; i--) {
        const snap = snapshots[i];
        const dj = snapDataJson(snap);
        const ops = pickOperatorsFromSnap(dj.operators || [], f.operators);
        const opVal = ops.reduce((s, o) => s + opSnapValue(o), 0);
        const opCount = ops.reduce((s, o) => s + opSnapCount(o), 0);
        const snapTotal = Number(snap.total_value) || 0;
        const snapCount = Number(snap.total_count) || 0;
        if (value == null && opVal > 0.01 && snapTotal > 0.01) value = Math.min(1, opVal / snapTotal);
        if (count == null && opCount > 0 && snapCount > 0) count = Math.min(1, opCount / snapCount);
        if (value != null && count != null) break;
      }
    }
    if (value == null && count != null) value = count;
    if (count == null && value != null) count = value;
    const shares = (value != null || count != null) ? { value: value || 0, count: count || 0 } : null;
    _opRatioCacheKey = key;
    _opRatioCacheVal = shares;
    return shares;
  }

  function aggregateFromSnapshot(snap, f) {
    if (!snap) {
      return {
        total_value: 0, total_count: 0, avg_ticket: 0,
        subjudice_count: 0, subjudice_value: 0,
        aging: emptyAging(), centers: [], operators: [], source: 'snapshot'
      };
    }

    const dj = snapDataJson(snap);

    if (!hasAnyFilter(f)) {
      const aging = emptyAging();
      const centers = [];
      (dj.companies || []).forEach(comp => {
        if (comp.aging) absorbAging(aging, comp.aging);
        (comp.cost_centers || []).forEach(cc => {
          centers.push({ id: cc.id, count: cc.count, value: cc.value });
        });
      });
      stampAgingClients(aging);
      return applyAgingFilterToMetrics({
        total_value: snap.total_value || 0,
        total_count: snap.total_count || 0,
        total_customers: snap.total_customers || 0,
        avg_ticket: snap.avg_ticket || 0,
        subjudice_count: snap.subjudice_count || 0,
        subjudice_value: snap.subjudice_value || 0,
        aging,
        centers,
        operators: (dj.operators || []).slice(),
        source: 'snapshot'
      }, f);
    }

    const onlyOps = f.operators.length && !hasGeoFilter(f);
    if (onlyOps) {
      const allOps = dj.operators || [];
      const ops = pickOperatorsFromSnap(allOps, f.operators);
      let total_value = 0, total_count = 0;
      ops.forEach(o => {
        total_value += opSnapValue(o);
        total_count += opSnapCount(o);
      });
      // Snapshot antigo sem operadores → estima pela participação atual
      if (total_value < 0.01 && (Number(snap.total_value) || 0) > 0.01) {
        const shares = operatorShares(f);
        if (shares && (shares.value > 0 || shares.count > 0)) {
          total_value = (Number(snap.total_value) || 0) * (shares.value || shares.count);
          total_count = Math.round((Number(snap.total_count) || 0) * (shares.count || shares.value));
        }
      }
      const aging = agingFromOperatorBook(ops, dj, total_value, total_count);
      return applyAgingFilterToMetrics({
        total_value,
        total_count,
        avg_ticket: total_count > 0 ? total_value / total_count : 0,
        subjudice_count: 0,
        subjudice_value: 0,
        aging,
        centers: [],
        operators: ops,
        source: 'snapshot'
      }, f);
    }

    const aging = emptyAging();
    const centers = [];
    let total_value = 0;
    let total_count = 0;
    let subjudice_count = 0;
    let subjudice_value = 0;
    const companies = dj.companies || [];

    companies.forEach(comp => {
      const companyId = String(comp.company_id != null ? comp.company_id : comp.id || '');
      if (f.companies.length && !f.companies.includes(companyId)) return;

      const ccs = comp.cost_centers || [];
      const matchingCcs = ccs.filter(cc => ccPassesFilters(cc.id, companyId, f));
      if (!matchingCcs.length && (f.centers.length || f.cities.length)) return;

      if (f.centers.length || f.cities.length) {
        matchingCcs.forEach(cc => {
          total_value += Number(cc.value) || 0;
          total_count += Number(cc.count) || 0;
          centers.push({ id: cc.id, count: cc.count, value: cc.value });
        });
        // aging só existe por empresa — proporção aproximada pelo valor dos CCs
        const compVal = Number(comp.value) || 0;
        const matchedVal = matchingCcs.reduce((s, cc) => s + (Number(cc.value) || 0), 0);
        const ratio = compVal > 0 ? matchedVal / compVal : 0;
        if (comp.aging && ratio > 0) {
          const tmp = emptyAging();
          absorbAging(tmp, comp.aging);
          Object.keys(aging).forEach(k => {
            aging[k].count += Math.round((tmp[k].count || 0) * ratio);
            aging[k].value += (tmp[k].value || 0) * ratio;
          });
        }
      } else {
        total_value += Number(comp.value) || 0;
        total_count += Number(comp.count) || 0;
        ccs.forEach(cc => centers.push({ id: cc.id, count: cc.count, value: cc.value }));
        if (comp.aging) absorbAging(aging, comp.aging);
      }
    });

    let operators = (dj.operators || []).slice();
    if (f.operators.length) {
      operators = pickOperatorsFromSnap(operators, f.operators);
      // Sem cruzamento empresa×operador no snapshot: participação do operador.
      // Quantidade usa a fatia de títulos; valor usa a fatia de R$.
      const shares = operatorShares(f);
      if (shares && (shares.value > 0 || shares.count > 0) && total_value > 0.01) {
        const countShare = shares.count > 0 ? shares.count : shares.value;
        const valueShare = shares.value > 0 ? shares.value : shares.count;
        total_value *= valueShare;
        total_count = Math.round(total_count * countShare);
        Object.keys(aging).forEach(k => {
          aging[k].count = Math.round((aging[k].count || 0) * countShare);
          aging[k].value = (aging[k].value || 0) * valueShare;
        });
        stampAgingClients(aging);
      } else {
        const opVal = operators.reduce((s, o) => s + opSnapValue(o), 0);
        if (opVal > 0.01 && (Number(snap.total_value) || 0) > 0.01) {
          const r = Math.min(1, opVal / (Number(snap.total_value) || 1));
          total_value *= r;
          total_count = Math.round(total_count * r);
        }
      }
    }

    stampAgingClients(aging);
    return applyAgingFilterToMetrics({
      total_value,
      total_count,
      avg_ticket: total_count > 0 ? total_value / total_count : 0,
      subjudice_count,
      subjudice_value,
      aging,
      centers,
      operators,
      source: 'snapshot'
    }, f);
  }

  function filteredSnapshotValue(snap, f) {
    if (!snap) return 0;
    if (!hasAnyFilter(f)) return Number(snap.total_value) || 0;
    return aggregateFromSnapshot(snap, f).total_value;
  }

  function formatAxisTick(value) {
    const n = Number(value) || 0;
    const abs = Math.abs(n);
    if (abs >= 1e6) return (n / 1e6).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + 'M';
    if (abs >= 1e3) return (n / 1e3).toLocaleString('pt-BR', { minimumFractionDigits: abs >= 1e5 ? 0 : 1, maximumFractionDigits: abs >= 1e5 ? 0 : 1 }) + 'k';
    return n.toLocaleString('pt-BR', { maximumFractionDigits: 0 });
  }

  function getCurrentMetrics() {
    const f = filterApplied;
    const live = getLiveClients();
    if (live.length > 0) {
      const liveMetrics = aggregateFromLive(live, f);
      // Carteira ao vivo sem operador preenchido → usa snapshot (onde o operador foi gravado)
      if (f.operators.length && liveMetrics.total_value < 0.01) {
        const snapMetrics = aggregateFromSnapshot(getSnapshotAtual(), f);
        if (snapMetrics.total_value > 0.01) return snapMetrics;
      }
      return liveMetrics;
    }
    return aggregateFromSnapshot(getSnapshotAtual(), f);
  }

  function getCompareMetrics(snap) {
    return aggregateFromSnapshot(snap, filterApplied);
  }

  function bindFilters(options) {
    if (!window.MlEmpresaFilter) return;

    const bindOne = (id, key, openKey, qKey, items) => {
      MlEmpresaFilter.bind(id, {
        // Abrir/fechar não muda os números: redesenha só a barra de filtros (não os gráficos).
        toggleOpen() {
          filterUi[openKey] = !filterUi[openKey];
          pintarSoFiltros();
        },
        close() {
          if (!filterUi[openKey]) return;
          filterUi[openKey] = false;
          pintarSoFiltros();
        },
        setQuery(q) {
          filterUi[qKey] = q || "";
          const box = document.getElementById(id + "-list");
          if (box && window.MlEmpresaFilter) {
            box.innerHTML = MlEmpresaFilter.listHtml({
              id,
              items,
              selectedIds: filterDraft[key],
              query: filterUi[qKey]
            });
          }
        },
        toggleId(itemId, on) {
          const sid = String(itemId);
          const cur = filterDraft[key].slice();
          filterDraft[key] = on
            ? (cur.includes(sid) ? cur : cur.concat(sid))
            : cur.filter(x => x !== sid);
          filterApplied[key] = filterDraft[key].slice();
          filterUi[openKey] = true;
          paint({ keepScroll: true });
        },
        selectAll() {
          filterDraft[key] = items.map(x => String(x.id));
          filterApplied[key] = filterDraft[key].slice();
          filterUi[openKey] = true;
          paint({ keepScroll: true });
        },
        selectNone() {
          filterDraft[key] = [];
          filterApplied[key] = [];
          filterUi[openKey] = true;
          paint({ keepScroll: true });
        }
      });
    };

    bindOne("dash-inad-emp", "companies", "openEmp", "qEmp", options.companies);
    bindOne("dash-inad-cc", "centers", "openCc", "qCc", options.centers);
    bindOne("dash-inad-cid", "cities", "openCid", "qCid", options.cities);
    if (!usuarioTerceirizado()) bindOne("dash-inad-op", "operators", "openOp", "qOp", options.operators);
    bindOne("dash-inad-aging", "aging", "openAging", "qAging", agingFilterItems());
  }

  function filterDropHtml(id, label, items, selectedIds, open, query, extra) {
    if (!window.MlEmpresaFilter) {
      return `<div class="dash-inad-filter-slot"><div class="ml-emp-filter-label">${label}</div><span style="color:#94a3b8;font-size:0.8rem;">Filtro indisponível</span></div>`;
    }
    extra = extra || {};
    return `<div class="dash-inad-filter-slot">${MlEmpresaFilter.html({
      id,
      label,
      items,
      selectedIds: selectedIds.map(String),
      open: !!open,
      query: query || "",
      emptyMeansAll: true,
      nouns: extra.nouns || null
    })}</div>`;
  }

  function campoOperadoraHtml(nome) {
    return `<div class="dash-inad-filter-slot">
      <div class="ml-emp-filter-label">OPERADORA</div>
      <div style="height:38px;display:flex;align-items:center;padding:0 12px;border:1px solid #e2e8f0;border-radius:8px;background:#f8fafc;font-weight:700;color:#0f172a;">${escHtml(nome)}</div>
    </div>`;
  }

  let _opcoesFiltro = null;

  function pintarSoFiltros() {
    const atual = document.getElementById("dash-inad-filtros");
    if (!atual || !_opcoesFiltro) { paint({ keepScroll: true }); return; }
    const tmp = document.createElement("div");
    tmp.innerHTML = renderFilterBar(_opcoesFiltro).trim();
    const novo = tmp.firstElementChild;
    atual.replaceWith(novo);
    if (window.lucide) window.lucide.createIcons({ root: novo });
    const busca = novo.querySelector(".ml-emp-filter.is-open .ml-emp-filter-search input");
    if (busca) busca.focus({ preventScroll: true });
  }

  function renderFilterBar(options) {
    const nomeOp = travarOperadora();
    _opcoesFiltro = options;
    bindFilters(options);
    return `
      <div class="dash-inad-filters" id="dash-inad-filtros" style="background:white;border-radius:8px;border:1px solid #e2e8f0;box-shadow:0 1px 3px rgba(0,0,0,0.05);padding:18px 20px;margin-bottom:22px;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:14px;">
          <h3 style="margin:0;font-size:1rem;color:#1e293b;display:flex;align-items:center;gap:8px;">
            <i data-lucide="filter" style="width:18px;color:#105436;"></i> Filtros
          </h3>
          <div style="display:flex;gap:10px;flex-wrap:wrap;">
            <button type="button" class="btn btn-primary" onclick="window.DashboardInadimplencia.aplicarFiltros()">
              <i data-lucide="check" style="width:16px;"></i> Aplicar
            </button>
            <button type="button" class="btn btn-cancel" onclick="window.DashboardInadimplencia.limparFiltros()">
              <i data-lucide="eraser" style="width:16px;"></i> Limpar filtros
            </button>
          </div>
        </div>
        <div class="dash-inad-filters-grid">
          ${filterDropHtml("dash-inad-emp", "EMPRESAS", options.companies, filterDraft.companies, filterUi.openEmp, filterUi.qEmp)}
          ${filterDropHtml("dash-inad-cc", "EMPREENDIMENTOS", options.centers, filterDraft.centers, filterUi.openCc, filterUi.qCc)}
          ${filterDropHtml("dash-inad-cid", "CIDADES", options.cities, filterDraft.cities, filterUi.openCid, filterUi.qCid)}
          ${nomeOp
            ? campoOperadoraHtml(nomeOp)
            : filterDropHtml("dash-inad-op", "OPERADORES", options.operators, filterDraft.operators, filterUi.openOp, filterUi.qOp)}
          ${filterDropHtml("dash-inad-aging", "AGING", agingFilterItems(), filterDraft.aging, filterUi.openAging, filterUi.qAging, { nouns: { singular: "faixa", plural: "faixas" } })}
        </div>
      </div>
    `;
  }

  function renderCards(metrics, compareMetrics) {
    if (!metrics) return '';
    const varValor = calcularVariacao(metrics.total_value, compareMetrics ? compareMetrics.total_value : 0);
    const varQtd = calcularVariacao(metrics.total_count, compareMetrics ? compareMetrics.total_count : 0);
    const varTicket = calcularVariacao(metrics.avg_ticket, compareMetrics ? compareMetrics.avg_ticket : 0);

    return `
      <div class="di-kpi-grid">
        <div class="di-kpi-card di-kpi-card--orange">
          <h4>Valor Total</h4>
          <div class="di-kpi-value">${formatMoney(metrics.total_value)}</div>
          <div class="di-kpi-meta ${varValor.class}">${varValor.text} vs Fechamento Mês</div>
        </div>

        <div class="di-kpi-card di-kpi-card--green">
          <h4>Qtd. de Títulos</h4>
          <div class="di-kpi-value">${Number(metrics.total_count || 0).toLocaleString('pt-BR')}</div>
          <div class="di-kpi-meta ${varQtd.class}">${varQtd.text} vs Fechamento Mês</div>
        </div>

        <div class="di-kpi-card di-kpi-card--green">
          <h4>Ticket Médio</h4>
          <div class="di-kpi-value">${formatMoney(metrics.avg_ticket)}</div>
          <div class="di-kpi-meta ${varTicket.class}">${varTicket.text} vs Fechamento Mês</div>
        </div>

        <div class="di-kpi-card di-kpi-card--orange">
          <h4>Sub Júdice</h4>
          <div class="di-kpi-value">${Number(metrics.subjudice_count || 0).toLocaleString('pt-BR')} <span>títulos</span></div>
          <div class="di-kpi-meta">Total: ${formatMoney(metrics.subjudice_value)}</div>
        </div>
      </div>
    `;
  }

  function detectSnapshotOutliers(snaps, values) {
    const flags = values.map(() => false);
    for (let i = 1; i < values.length - 1; i++) {
      const prev = Number(values[i - 1]) || 0;
      const cur = Number(values[i]) || 0;
      const next = Number(values[i + 1]) || 0;
      if (prev <= 0 || next <= 0 || cur <= 0) continue;
      const neighborAvg = (prev + next) / 2;
      // Queda em V: dia bem abaixo dos vizinhos (ex.: 04/09)
      if (cur < neighborAvg * 0.8 && cur < prev * 0.85 && cur < next * 0.85) {
        flags[i] = true;
      }
    }
    return flags;
  }

  function initChart() {
    const ctx = document.getElementById('inadimplencia-chart');
    if (!ctx) return;

    if (chartInstance) {
      try { chartInstance.destroy(); } catch (e) { /* ignore */ }
      chartInstance = null;
    }

    const f = filterApplied;
    const recentSnaps = snapshots.slice(-30);
    const labels = recentSnaps.map(s => {
      const parts = String(s.date || '').split('-');
      return parts.length === 3 ? `${parts[2]}/${parts[1]}` : String(s.date || '');
    });
    const rawValues = recentSnaps.map(s => filteredSnapshotMetric(s, f));
    const liveMetrics = getCurrentMetrics();
    // Sem filtro, o último ponto é o gravado (valor e títulos do mesmo registro); com filtro, o ao vivo.
    if (recentSnaps.length && liveMetrics && hasAnyFilter(f)) {
      if (isChartCount()) {
        const n = metricsQuantity(liveMetrics);
        if (n > 0) rawValues[rawValues.length - 1] = n;
      } else if (liveMetrics.total_value > 0.01) {
        rawValues[rawValues.length - 1] = liveMetrics.total_value;
      }
    }

    const outlierFlags = detectSnapshotOutliers(recentSnaps, rawValues);
    const displayValues = rawValues.map((v, i) => {
      if (!outlierFlags[i]) return v;
      const prev = rawValues[i - 1];
      const next = rawValues[i + 1];
      if (prev > 0 && next > 0) return (prev + next) / 2;
      return v;
    });

    const noteEl = document.getElementById('inadimplencia-chart-note');
    if (noteEl) {
      const bad = [];
      outlierFlags.forEach((flag, i) => {
        if (!flag) return;
        bad.push(`${labels[i]} (gravado ${formatChartValue(rawValues[i])}; tendência ~${formatChartValue(displayValues[i])})`);
      });
      if (bad.length) {
        noteEl.style.display = 'flex';
        noteEl.innerHTML = `<i data-lucide="alert-triangle" style="width:14px;height:14px;flex-shrink:0;"></i> <span>Possível snapshot parcial: <strong>${bad.join('; ')}</strong>. Linha tracejada usa a média dos dias vizinhos; o ponto vermelho é o valor gravado.</span>`;
        if (window.lucide) window.lucide.createIcons({ root: noteEl });
      } else {
        noteEl.style.display = 'none';
        noteEl.innerHTML = '';
      }
    }

    const maxVal = Math.max(0, ...displayValues, ...rawValues);
    const yScale = {
      beginAtZero: true,
      ticks: {
        callback: function(value) {
          return formatChartTick(value);
        }
      }
    };
    if (isChartCount()) {
      if (maxVal < 0.01) yScale.max = 10;
      else yScale.suggestedMax = Math.ceil(maxVal * 1.15);
    } else if (maxVal < 0.01) {
      yScale.max = 1000;
    } else if (maxVal < 50000) {
      yScale.suggestedMax = maxVal * 1.15;
    }

    chartInstance = new Chart(ctx, {
      type: 'line',
      data: {
        labels: labels,
        datasets: [
          {
            label: 'Tendência (corrige buracos)',
            data: displayValues,
            borderColor: '#f37021',
            backgroundColor: 'rgba(243, 112, 33, 0.12)',
            borderWidth: 2,
            fill: true,
            tension: 0.1,
            pointRadius: 0,
            borderDash: outlierFlags.some(Boolean) ? [6, 4] : [],
            order: 2
          },
          {
            label: isChartCount() ? 'Qtd. gravada' : 'Valor gravado',
            data: rawValues,
            borderColor: 'transparent',
            backgroundColor: rawValues.map((_, i) => outlierFlags[i] ? '#ef4444' : (recentSnaps[i].is_month_close ? '#105436' : '#f37021')),
            pointBackgroundColor: rawValues.map((_, i) => outlierFlags[i] ? '#ef4444' : (recentSnaps[i].is_month_close ? '#105436' : '#f37021')),
            pointRadius: rawValues.map((_, i) => outlierFlags[i] ? 6 : (recentSnaps[i].is_month_close ? 5 : 3)),
            pointHoverRadius: 7,
            showLine: false,
            order: 1
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: function(context) {
                const i = context.dataIndex;
                const snap = recentSnaps[i];
                const raw = rawValues[i];
                let label = formatChartValue(raw);
                if (outlierFlags[i]) label += ' (possível carga parcial)';
                if (snap && snap.is_month_close) label += ' (Fechamento)';
                if (hasAnyFilter(f)) label += ' · filtrado';
                else if (!isChartCount()) {
                  // Títulos do mesmo registro do valor (antes vinha a contagem ao vivo no último ponto).
                  const base = sprintBaseline(snap);
                  const n = Number(base && base.titles) || Number(snap && snap.total_count) || 0;
                  if (n > 0) label += ` · ${n.toLocaleString('pt-BR')} títulos`;
                }
                return label;
              }
            }
          }
        },
        scales: {
          y: yScale
        }
      }
    });
  }

  function collectAgingSeries(recentSnaps, f) {
    const series = {};
    AGING_CHART_SERIES.forEach((s) => { series[s.key] = []; });
    recentSnaps.forEach((snap) => {
      const vals = agingValuesFromMetrics(aggregateFromSnapshot(snap, f), chartMetric);
      AGING_CHART_SERIES.forEach((s) => {
        series[s.key].push(vals[s.key] || 0);
      });
    });
    const liveMetrics = getCurrentMetrics();
    const liveOk = liveMetrics && liveMetrics.aging && (isChartCount()
      ? metricsQuantity(liveMetrics) > 0
      : (Number(liveMetrics.total_value) || 0) > 0.01);
    if (recentSnaps.length && liveOk) {
      const liveAging = agingValuesFromMetrics(liveMetrics, chartMetric);
      const last = series[AGING_CHART_SERIES[0].key].length - 1;
      AGING_CHART_SERIES.forEach((s) => {
        series[s.key][last] = liveAging[s.key] || 0;
      });
    }
    return series;
  }

  function initAgingBarChart() {
    const ctx = document.getElementById('inadimplencia-aging-chart');
    if (!ctx) return;

    if (agingBarInstance) {
      try { agingBarInstance.destroy(); } catch (e) { /* ignore */ }
      agingBarInstance = null;
    }

    const f = filterApplied;
    const recentSnaps = snapshots.slice(-30);
    const labels = recentSnaps.map(s => {
      const parts = String(s.date || '').split('-');
      return parts.length === 3 ? `${parts[2]}/${parts[1]}` : String(s.date || '');
    });
    const series = collectAgingSeries(recentSnaps, f);

    const datasets = AGING_CHART_SERIES.map((s) => ({
      label: s.label,
      data: series[s.key],
      backgroundColor: s.color,
      borderColor: s.color,
      borderWidth: 0,
      stack: 'aging'
    }));

    agingBarInstance = new Chart(ctx, {
      type: 'bar',
      data: { labels: labels, datasets: datasets },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: {
            display: true,
            position: 'top',
            align: 'end',
            labels: {
              boxWidth: 10,
              boxHeight: 10,
              usePointStyle: true,
              pointStyle: 'rectRounded',
              padding: 12,
              font: { size: 11 }
            }
          },
          tooltip: {
            callbacks: {
              label: function(context) {
                return `${context.dataset.label}: ${formatChartValue(Number(context.raw) || 0)}`;
              },
              footer: function(items) {
                if (!items || !items.length) return '';
                const total = items.reduce((s, it) => s + (Number(it.raw) || 0), 0);
                return `Total: ${formatChartValue(total)}`;
              }
            }
          }
        },
        scales: {
          x: { stacked: true, grid: { display: false } },
          y: {
            stacked: true,
            beginAtZero: true,
            ticks: {
              callback: function(value) {
                return formatChartTick(value);
              }
            }
          }
        }
      }
    });
  }

  function renderAging(metrics) {
    if (!metrics || !metrics.aging) return '';
    const agings = metrics.aging;
    const order = ['d0_30', 'd31_60', 'd61_90', 'd91_120', 'd120p'];
    const labels = {
      d0_30: 'até 30',
      d31_60: '31 a 60',
      d61_90: '61 a 90',
      d91_120: '91 a 120',
      d120p: 'Acima 120'
    };
    const tones = {};
    AGING_CHART_SERIES.forEach((s) => { tones[s.key] = s.color; });
    const maxVal = Math.max(1, ...order.map((k) => (agings[k] && agings[k].value) || 0));

    const selected = selectedAgingKeys(filterApplied);
    const selectedSet = new Set(selected);

    return `
      <section class="di-block di-block--fill">
        <header class="di-block-head">
          <h3><i data-lucide="bar-chart-3"></i> Faixa de atraso</h3>
        </header>
        <div class="di-aging-list">
          ${order.map((k) => {
            const row = agings[k] || { count: 0, value: 0 };
            const pctTot = metrics.total_value > 0 ? (row.value / metrics.total_value) * 100 : 0;
            const pctBar = (row.value / maxVal) * 100;
            const isOn = !selected.length || selectedSet.has(k);
            const rowClass = selected.length ? (isOn ? 'is-on' : 'is-off') : '';
            return `
              <div class="di-aging-row ${rowClass}" role="button" tabindex="0" title="Filtrar ${labels[k]}" onclick="window.DashboardInadimplencia.toggleAgingKey('${k}')">
                <div class="di-aging-top">
                  <span class="di-aging-label">${labels[k]} <em>${row.count} tít.</em></span>
                  <span class="di-aging-val">${formatMoney(row.value)} <em>${pctTot.toFixed(0)}%</em></span>
                </div>
                <div class="di-aging-track"><div class="di-aging-fill" style="width:${pctBar}%;background:${tones[k]};"></div></div>
              </div>`;
          }).join('')}
        </div>
      </section>
    `;
  }

  function renderCentrosDeCusto(metrics) {
    if (!metrics) return '';
    const all = (metrics.centers || []).slice().sort((a, b) => b.value - a.value);
    const ccs = all.slice(0, 8);
    const maxVal = Math.max(1, ...(ccs.map((c) => c.value) || [1]));
    const rest = Math.max(0, all.length - ccs.length);

    return `
      <section class="di-block di-block--fill">
        <header class="di-block-head">
          <h3><i data-lucide="building-2"></i> Maiores empreendimentos</h3>
        </header>
        <div class="di-rank-list">
          ${!ccs.length ? `<div class="di-empty">Nenhum empreendimento no filtro</div>` : ccs.map((cc, i) => {
            const full = costCenterName(cc.id);
            const short = costCenterShort(cc.id);
            const pct = (cc.value / maxVal) * 100;
            return `
              <div class="di-rank-row" title="${escHtml(full)}">
                <span class="di-rank-pos">${i + 1}</span>
                <div class="di-rank-main">
                  <div class="di-rank-name">${escHtml(short)}</div>
                  <div class="di-rank-track"><div class="di-rank-fill" style="width:${pct}%;"></div></div>
                </div>
                <div class="di-rank-metrics">
                  <strong>${formatMoney(cc.value)}</strong>
                  <span>${cc.count} tít.</span>
                </div>
              </div>`;
          }).join('')}
          ${rest ? `<div class="di-rank-more">+ ${rest} empreendimento(s)</div>` : ''}
        </div>
      </section>
    `;
  }

  function renderOperadores(metrics) {
    if (!metrics) return '';
    const all = (metrics.operators || []).slice().sort((a, b) => (b.total_value || 0) - (a.total_value || 0));
    const ops = all.slice(0, 8);
    const maxVal = Math.max(1, ...(ops.map((o) => o.total_value || 0) || [1]));
    const rest = Math.max(0, all.length - ops.length);

    return `
      <section class="di-block di-block--fill">
        <header class="di-block-head">
          <h3><i data-lucide="users"></i> Resumo por operador</h3>
        </header>
        <div class="di-rank-list">
          ${!ops.length ? `<div class="di-empty">Nenhum operador no filtro</div>` : ops.map((op, i) => {
            const name = String(op.name || 'N/D');
            const short = name.split(/\s+/).slice(0, 2).join(' ');
            const pct = ((op.total_value || 0) / maxVal) * 100;
            const above = Number(op.above31_value || 0);
            const share31 = (op.total_value > 0) ? (above / op.total_value) * 100 : 0;
            return `
              <div class="di-rank-row" title="${escHtml(name)}">
                <span class="di-rank-pos">${i + 1}</span>
                <div class="di-rank-main">
                  <div class="di-rank-name">${escHtml(short)}</div>
                  <div class="di-rank-track"><div class="di-rank-fill di-rank-fill--op" style="width:${pct}%;"></div></div>
                  <div class="di-rank-sub">≥31d ${formatMoney(above)} · ${share31.toFixed(0)}%</div>
                </div>
                <div class="di-rank-metrics">
                  <strong>${formatMoney(op.total_value || 0)}</strong>
                  <span>${op.total_count || 0} tít.</span>
                </div>
              </div>`;
          }).join('')}
          ${rest ? `<div class="di-rank-more">+ ${rest} operador(es)</div>` : ''}
        </div>
      </section>
    `;
  }

  function aplicarFiltros() {
    filterApplied.companies = filterDraft.companies.slice();
    filterApplied.centers = filterDraft.centers.slice();
    filterApplied.cities = filterDraft.cities.slice();
    filterApplied.operators = filterDraft.operators.slice();
    filterApplied.aging = (filterDraft.aging || []).slice();
    filterUi.openEmp = filterUi.openCc = filterUi.openCid = filterUi.openOp = filterUi.openAging = false;
    paint();
  }

  function limparFiltros() {
    filterDraft.companies = [];
    filterDraft.centers = [];
    filterDraft.cities = [];
    filterDraft.operators = [];
    filterDraft.aging = [];
    filterApplied.companies = [];
    filterApplied.centers = [];
    filterApplied.cities = [];
    filterApplied.operators = [];
    filterApplied.aging = [];
    filterUi.openEmp = filterUi.openCc = filterUi.openCid = filterUi.openOp = filterUi.openAging = false;
    filterUi.qEmp = filterUi.qCc = filterUi.qCid = filterUi.qOp = filterUi.qAging = "";
    paint();
  }

  function toggleAgingKey(key) {
    const k = String(key || "");
    if (!AGING_CHART_SERIES.some((s) => s.key === k)) return;
    const cur = (filterDraft.aging || []).map(String);
    filterDraft.aging = cur.includes(k) ? cur.filter((x) => x !== k) : cur.concat(k);
    filterApplied.aging = filterDraft.aging.slice();
    paint({ keepScroll: true });
  }

  function paint(opts) {
    try {
      const container = document.getElementById('inadimplencia-dashboard-root');
      if (!container) return;

      _opRatioCacheKey = '';
      _opRatioCacheVal = null;

      const scrollY = opts && opts.keepScroll ? window.scrollY : null;

      if (snapshots.length === 0 && getLiveClients().length === 0) {
        container.innerHTML = `
          <div style="padding: 16px 24px 32px;">
            <div style="background: #fff; padding: 40px; border-radius: 8px; border: 1px solid #e2e8f0; text-align: center;">
              <i data-lucide="inbox" style="width: 48px; height: 48px; color: #94a3b8; margin-bottom: 15px;"></i>
              <h3 style="margin: 0 0 10px 0; color: #1e293b;">Nenhum histórico disponível</h3>
              <p style="color: #64748b; margin: 0;">O dashboard passará a ter dados após a primeira atualização da Fila de Cobrança.</p>
            </div>
          </div>
        `;
        if (window.lucide) window.lucide.createIcons({ root: container });
        return;
      }

      travarOperadora();
      const optionsAll = buildFilterOptions();
      let options = cascadeFilterOptions(optionsAll);
      pruneDraftToVisible(options);
      options = cascadeFilterOptions(optionsAll);
      travarOperadora();

      const metrics = getCurrentMetrics();
      const fechSnap = getSnapshotFechamentoMes() || getSnapshotAnterior();
      const fechMetrics = fechSnap ? getCompareMetrics(fechSnap) : null;

      const html = `
        <div style="width: 100%; padding: 16px 24px 32px; box-sizing: border-box;">
          ${renderFilterBar(options)}

          ${usuarioTerceirizado() ? "" : `<div style="display: flex; justify-content: flex-end; gap: 10px; margin-bottom: 20px;">
            <button class="btn btn-primary" onclick="window.DashboardInadimplencia.gerarRelatorioDiarioPdf()">
              <i data-lucide="file-text" style="width: 16px;"></i> Gerar Sprint Diário (PDF)
            </button>
          </div>`}

          ${renderCards(metrics, fechMetrics)}

          <div style="background: white; border-radius: 8px; border: 1px solid #e2e8f0; overflow: hidden; box-shadow: 0 1px 3px rgba(0,0,0,0.05); margin-bottom: 25px;">
            <div style="padding: 15px 20px; border-bottom: 1px solid #e2e8f0; background: #f8fafc; display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; flex-wrap: wrap;">
              <h3 style="margin: 0; font-size: 1rem; color: #1e293b; display: flex; align-items: center; gap: 8px;">
                <i data-lucide="trending-up" style="width: 18px; color: #64748b;"></i> Evolução Diária da Inadimplência
              </h3>
              ${chartMetricToggleHtml()}
            </div>
            <div id="inadimplencia-chart-note" style="display:none;padding:10px 16px;background:#fff7ed;color:#9a3412;font-size:0.82rem;border-bottom:1px solid #ffedd5;align-items:center;gap:6px;"></div>
            <div style="padding: 20px; height: 350px;">
              <canvas id="inadimplencia-chart"></canvas>
            </div>
          </div>

          <div style="background: white; border-radius: 8px; border: 1px solid #e2e8f0; overflow: hidden; box-shadow: 0 1px 3px rgba(0,0,0,0.05); margin-bottom: 25px;">
            <div style="padding: 15px 20px; border-bottom: 1px solid #e2e8f0; background: #f8fafc; display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; flex-wrap: wrap;">
              <div>
                <h3 style="margin: 0; font-size: 1rem; color: #1e293b; display: flex; align-items: center; gap: 8px;">
                  <i data-lucide="bar-chart-3" style="width: 18px; color: #64748b;"></i> Inadimplência por faixa de atraso
                </h3>
                <p style="margin: 4px 0 0; font-size: 0.75rem; color: #64748b;">Colunas empilhadas por aging. O topo é o total do dia.</p>
              </div>
              ${chartMetricToggleHtml()}
            </div>
            <div style="padding: 16px 20px 20px; height: 380px;">
              <canvas id="inadimplencia-aging-chart"></canvas>
            </div>
          </div>

          <div class="di-panels-row">
            ${renderAging(metrics)}
            ${renderCentrosDeCusto(metrics)}
            ${renderOperadores(metrics)}
          </div>
        </div>
      `;

      container.innerHTML = html;

      if (window.lucide) {
        window.lucide.createIcons({ root: container });
      }

      setTimeout(() => {
        initChart();
        initAgingBarChart();
        if (scrollY != null) window.scrollTo(0, scrollY);
      }, 100);
    } catch (err) {
      console.error("Erro ao pintar dashboard de inadimplência:", err);
      alert("ERRO NO DASHBOARD DE INADIMPLÊNCIA:\n\n" + err.message + "\n\nStack:\n" + err.stack);
    }
  }

  async function render() {
    try {
      const container = document.getElementById('inadimplencia-dashboard-root');
      if (!container) return;

      container.innerHTML = `
        <div style="display: flex; justify-content: center; padding: 40px;">
          <div class="loader" style="width: 40px; height: 40px; border: 4px solid #f3f3f3; border-top: 4px solid var(--color-primary); border-radius: 50%; animation: spin 1s linear infinite;"></div>
        </div>
      `;

      await carregarDados();
      paint();
    } catch (err) {
      console.error("Erro ao renderizar dashboard de inadimplência:", err);
      alert("ERRO NO DASHBOARD DE INADIMPLÊNCIA:\n\n" + err.message + "\n\nStack:\n" + err.stack);
    }
  }

  const originalSwitchTab = window.switchTab;
  if (originalSwitchTab) {
    window.switchTab = function(tabId, title, fromSidebar) {
      originalSwitchTab(tabId, title, fromSidebar);
      if (tabId === 'inadimplencia_dashboard') {
        render();
      }
    };
  } else {
    setTimeout(() => {
      if (window.switchTab) {
        const os = window.switchTab;
        window.switchTab = function(tabId, title, fromSidebar) {
          os(tabId, title, fromSidebar);
          if (tabId === 'inadimplencia_dashboard') render();
        };
      }
    }, 1000);
  }

  async function salvarPosicaoHoje() {
    if (!window.AppState || !window.AppState.inadimplentes || window.AppState.inadimplentes.length === 0) {
      alert("Nenhum dado na fila de cobrança para salvar. Carregue os dados primeiro.");
      return;
    }
    if (confirm("Deseja salvar a posição atual da Fila de Cobrança como o snapshot de hoje?")) {
      try {
        await window.SiengeAPI.saveDefaultersSnapshot(window.AppState.inadimplentes);
        alert("Posição salva com sucesso!");
        await carregarDados();
        paint();
      } catch (e) {
        alert("Erro ao salvar posição: " + e.message);
      }
    }
  }

  /** Empresas que responderam na carga da fila de hoje (as que falharam ficam de fora). null se não souber. */
  async function empresasQueResponderam() {
    if (Array.isArray(window._filaEmpresasRespondidas) && window._filaEmpresasRespondidas.length) return window._filaEmpresasRespondidas;
    try {
      // Supabase: ficha do dia na sienge_defaulters_history (companyIds = empresas que responderam na carga).
      if (!window.DadosCobranca || typeof window.DadosCobranca.lerCacheDia !== "function") return null;
      const hoje = typeof window.localDateStr === "function" ? window.localDateStr(new Date()) : new Date().toISOString().slice(0, 10);
      const ficha = await window.DadosCobranca.lerCacheDia(hoje);
      const ids = ficha ? ficha.companyIds : null;
      return Array.isArray(ids) && ids.length ? ids.map(Number) : null;
    } catch (e) {
      return null;
    }
  }

  function filaCargaIncompleta(fila, respondidas) {
    const contagem = {};
    const valor = {};
    (fila || []).forEach((b) => {
      const id = Number(b && b.companyId);
      if (!Number.isFinite(id)) return;
      contagem[id] = (contagem[id] || 0) + 1;
      valor[id] = (valor[id] || 0) + (Number(b.overdueValue != null ? b.overdueValue : b.value) || 0);
    });
    let esperadas = [];
    try {
      if (typeof getConfiguredInternalCompanyIds === "function") esperadas = getConfiguredInternalCompanyIds();
    } catch (e) {}
    if (!esperadas.length) esperadas = [1, 2, 3, 6, 13, 20, 32, 36];
    if ((contagem[1] || 0) < 50 || (valor[1] || 0) < 100000) {
      return "A fila não carregou a empresa 1. Atualize a fila e espere todas as empresas entrarem antes de gerar o sprint.";
    }
    // Empresa que respondeu na carga sem título vencido está certa (ex.: 4 e 14 nunca têm título vencido).
    const ok = new Set((respondidas || []).map(Number));
    const faltando = esperadas.filter((id) => {
      if (ok.has(Number(id))) return false;
      const n = contagem[id] || 0;
      const v = valor[id] || 0;
      return n < 1 || (n < 5 && v < 1000);
    });
    if (faltando.length) {
      return "A fila não carregou todas as empresas (" + faltando.join(", ") + "). Atualize a fila e espere o fim da busca antes de gerar o sprint.";
    }
    return "";
  }

  async function listaDaFilaParaSprint() {
    if (Array.isArray(window.rawClientList) && window.rawClientList.length) return window.rawClientList;
    if (typeof window.carregarFilaProntaDoDia === "function") {
      try {
        const rows = await window.carregarFilaProntaDoDia();
        if (Array.isArray(rows) && rows.length) {
          window.rawClientList = rows;
          try { window.dispatchEvent(new Event("integra:fila-pronta")); } catch (e) {}
          return rows;
        }
      } catch (e) {}
    }
    if (Array.isArray(window.clientList) && window.clientList.length) return window.clientList;
    return [];
  }

  // opts.janela: aba já aberta no clique (lembrete do Sprint diário). Devolve o texto do Teams quando gera.
  /* 30/12/2026 (Israel): assim que o relatório da Webro sobe, o Sprint sai sozinho no chat Cobrança.
     Roda no navegador de quem subiu o relatório (os números são os mesmos do botão). Se a fila do dia ainda não
     estiver pronta, tenta de novo a cada 2 minutos por até 40 minutos. O servidor só aceita um envio automático por dia. */
  let _sprintAutoRodando = false;
  async function sprintAutomatico() {
    if (_sprintAutoRodando) return;
    // 30/12/2026: com o Sprint do servidor ligado, quem monta e posta é a rotina /api/sprint-servidor (não sai em dobro).
    try {
      const D = window.DadosNucleo;
      const cfg = D && typeof D.lerConfiguracao === "function" ? await D.lerConfiguracao("cobranca/sprint_teams_config") : null;
      if (cfg && cfg.servidor === "ligado") { console.log("[Sprint] envio feito pelo servidor"); return { erro: "servidor-ligado" }; }
    } catch (e) {}
    _sprintAutoRodando = true;
    try {
      for (let i = 0; i < 20; i++) {
        let r = null;
        try { r = await gerarRelatorioDiarioPdf({ auto: true }); } catch (e) { r = { erro: (e && e.message) || String(e) }; }
        if (r && (r.ok || r.jaEnviado)) { console.log("[Sprint] enviado ao Teams automaticamente", r); return r; }
        if (r && r.erro === "envio-desligado") return r;
        console.warn("[Sprint] envio automático, nova tentativa em 2 min", r);
        await new Promise((ok) => setTimeout(ok, 120000));
      }
    } finally { _sprintAutoRodando = false; }
  }

  async function gerarRelatorioDiarioPdf(opts) {
    opts = opts || {};
    let fila = await listaDaFilaParaSprint();
    if (!fila.length) {
      if (opts.auto || opts.servidor) return { erro: "fila-nao-carregada" };
      alert("A fila de cobrança de hoje ainda não está carregada. Abra a Fila de cobrança e espere ela terminar de montar.");
      return;
    }
    const avisoFila = filaCargaIncompleta(fila, await empresasQueResponderam());
    if (avisoFila) {
      if (opts.auto || opts.servidor) return { erro: "fila-incompleta", detalhe: avisoFila };
      alert(avisoFila);
      return;
    }
    // Baixas lançadas depois da carga da madrugada (mesmo com data de ontem) saem do Sprint.
    if (window.SiengeApiService && typeof SiengeApiService.refreshRecentPayments === "function") {
      try {
        await Promise.race([
          SiengeApiService.refreshRecentPayments(),
          new Promise((resolve) => setTimeout(resolve, 45000))
        ]);
      } catch (e) {}
    }
    if (typeof window.filaAplicarPagamentosRecentes === "function") {
      fila = window.filaAplicarPagamentosRecentes(fila);
      if (Array.isArray(window.rawClientList) && window.rawClientList.length) window.rawClientList = fila;
    }
    if (!Array.isArray(window.rawClientList) || !window.rawClientList.length) window.rawClientList = fila;
    if (typeof window.nexScheduleCumpridaCheck === "function") {
      try {
        await Promise.race([
          Promise.resolve(window.nexScheduleCumpridaCheck()),
          new Promise((resolve) => setTimeout(resolve, 25000))
        ]);
      } catch (e) {}
    }
    if (typeof window.rebuildNexCumpridaIndex === "function") window.rebuildNexCumpridaIndex();
    if (typeof window.refreshVistoriaSprintCounts === "function") {
      try { await window.refreshVistoriaSprintCounts(); } catch (e) {}
    }
    try { await carregarDados(); } catch (e) {}

    const bills = fila;
    
    let totalOverdue = 0;
    let totalBills = 0;
    const uniqueClients = new Set();
    let sumMaxDaysDelay = 0;
    const companyData = {};
    const operatorData = {};
    const zeroPaidClients = [];
    let above31Value = 0;
    let above31Titles = 0;
    
    const seenSprintTitles = new Set();
    bills.forEach(b => {
      const val = Number(b.overdueValue) || 0;
      const nTitulos = takeNewTitles(b, seenSprintTitles);
      if (nTitulos === 0 && val < 0.01) return;
      if (val >= 0.01) {
        totalOverdue += val;
        uniqueClients.add(b.customerId);
        sumMaxDaysDelay += (b.maxDaysDelay || 0);
      }
      totalBills += nTitulos;

      const delay = b.maxDaysDelay || 0;
      let delayBucket = '';
      if (delay <= 30) delayBucket = 'd30';
      else if (delay <= 60) delayBucket = 'd60';
      else if (delay <= 90) delayBucket = 'd90';
      else if (delay <= 120) delayBucket = 'd120';
      else delayBucket = 'd120p';

      // Empresa
      const compId = String(b.companyId || 'N/D');
      if (!companyData[compId]) {
         let compName = 'N/D';
         if (window.AppState && window.AppState.companies) {
             const cObj = window.AppState.companies.find(c => String(c.id) === compId);
             if (cObj) compName = cObj.tradeName || cObj.name || `EMPRESA ${compId}`;
         }
         if (compName === 'N/D' && typeof window.getCompanyName === 'function') compName = window.getCompanyName(compId);
         companyData[compId] = { id: compId, name: compName.toUpperCase(), totalBills: 0, totalValue: 0, d30_v: 0, d60_v: 0, d90_v: 0, d120_v: 0, d120p_v: 0, subjudice_v: 0 };
      }
      const comp = companyData[compId];
      comp.totalBills += nTitulos;
      comp.totalValue += (b.overdueValue || 0);
      if (b.subjudice === 'S') comp.subjudice_v += (b.overdueValue || 0);
      else comp[delayBucket + '_v'] += (b.overdueValue || 0);

      // Operador
      let opName = (b.assignedOperator || 'NÃO ATRIBUÍDO').toUpperCase().trim();
      if (!operatorData[opName]) {
          operatorData[opName] = { name: opName, d30_c:0,d30_v:0, d60_c:0,d60_v:0, d90_c:0,d90_v:0, d120_c:0,d120_v:0, d120p_c:0,d120p_v:0, total_c:0,total_v:0, customers:[] };
      }
        const op = operatorData[opName];
        const numTitulos = nTitulos;
        const bTitle = b.saleId || (b.billIds && b.billIds.length ? b.billIds[0] : '-');
        op.customers.push({ name: b.customerName || 'N/D', title: String(bTitle), value: b.overdueValue || 0, delay: b.maxDaysDelay || 0 });
        op.total_c += numTitulos; op.total_v += (b.overdueValue||0);
        op[delayBucket+'_c'] += numTitulos; op[delayBucket+'_v'] += (b.overdueValue||0);
        if (delay >= 31) {
          above31Value += (b.overdueValue || 0);
          above31Titles += numTitulos;
        }

      if (b.isZeroPaid) zeroPaidClients.push({ name: b.customerName || 'N/D', title: String(bTitle), delay: b.maxDaysDelay || 0, value: b.overdueValue || 0, billCount: Number(b.totalInstallmentsCount || b.billCount || (b.billIds && b.billIds.length) || 1), unitName: b.unitName, costCenterId: b.costCenterId });
    });

    const avgDelay = bills.length > 0 ? Math.round(sumMaxDaysDelay / bills.length) : 0;
    const dateStr = new Date().toLocaleDateString('pt-BR');

    const opSorted = Object.values(operatorData).sort((a,b) => b.total_v - a.total_v);

    const opTotals = { d30_c:0,d30_v:0,d60_c:0,d60_v:0,d90_c:0,d90_v:0,d120_c:0,d120_v:0,d120p_c:0,d120p_v:0,total_c:0,total_v:0 };
    opSorted.forEach(op => { ['d30','d60','d90','d120','d120p','total'].forEach(k => { opTotals[k+'_c'] += op[k+'_c']; opTotals[k+'_v'] += op[k+'_v']; }); });

    const fechSnapReal = snapshots.find(s => s.is_month_close) || snapshots[0];
    const dateSet = new Set();
    let chartSnaps = [];
    if (fechSnapReal) {
        chartSnaps.push(fechSnapReal);
        dateSet.add(fechSnapReal.date);
    }
    const lastSnaps = snapshots.slice(-30);
    lastSnaps.forEach(s => {
        if (!dateSet.has(s.date)) {
            dateSet.add(s.date);
            chartSnaps.push(s);
        } else {
            const idx = chartSnaps.findIndex(cs => cs.date === s.date && !cs.is_month_close);
            if (idx !== -1) chartSnaps[idx] = s;
        }
    });
    if (chartSnaps.length > 8) {
        chartSnaps = [chartSnaps[0], ...chartSnaps.slice(-7)];
    }
    const chartLabels = chartSnaps.map((s, i) => {
        if (i === 0 && s.is_month_close) return 'Fech.';
        if (s.date === snapshots[snapshots.length-1].date) return 'Hoje';
        if (s.date) {
            const parts = s.date.split('-');
            const months = ['jan','fev','mar','abr','mai','jun','jul','ago','set','out','nov','dez'];
            if (parts.length === 3) return `${parts[2]}/${months[parseInt(parts[1],10)-1]}`;
        }
        return `d-${chartSnaps.length - 1 - i}`;
    });
    const fechSnap = fechSnapReal;
    let hojeSnap = snapshots[snapshots.length-1];
    if (totalOverdue > 0 && (!hojeSnap || Number(hojeSnap.total_value) < totalOverdue * 0.85)) {
      hojeSnap = {
        date: hojeSnap && hojeSnap.date ? hojeSnap.date : todayIsoLocal(),
        total_value: totalOverdue,
        total_count: totalBills,
        data_json: {
          companies: Object.keys(companyData).map((id) => {
            const c = companyData[id];
            return {
              count: c.totalBills,
              value: c.totalValue,
              aging: {
                d0_30: { value: c.d30_v, count: 0 },
                d31_60: { value: c.d60_v, count: 0 },
                d61_90: { value: c.d90_v, count: 0 },
                d91_120: { value: c.d120_v, count: 0 },
                d120p: { value: c.d120p_v, count: 0 }
              }
            };
          })
        }
      };
      if (chartSnaps.length) chartSnaps[chartSnaps.length - 1] = hojeSnap;
    }

    function fmtK(v) { if(!v) return '0'; if(v>=1000000) return (v/1000000).toFixed(1)+'M'; if(v>=1000) return (v/1000).toFixed(0)+'K'; return formatMoney(v); }
    function fmtMoneyNoRs(v) { return Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: 0 }); }
    function fmtMoney(v) { return fmtMoneyNoRs(v); }
    function fmtInteiro(v) { return Math.floor(v).toLocaleString('pt-BR'); }
    function cellOp(c, v) { if(c===0) return '<span style="color:#cbd5e1;">—</span>'; return `<span style="font-weight:700;">${fmtMoneyNoRs(v)}</span><br><span style="font-size:7.5px;color:#64748b;">${c} tít.</span>`; }
    function cellOpTot(c, v, totC, totalValue, totalTitles) {
      if (c === 0) return '<span style="color:#cbd5e1;">—</span>';
      const pctValue = totalValue > 0 ? Math.round((v / totalValue) * 100) : 0;
      const pctTitles = totalTitles > 0 ? Math.round((c / totalTitles) * 100) : 0;
      return `<div style="display:flex; flex-direction:column; align-items:flex-end; gap:2px; white-space:nowrap;"><span style="font-weight:700; font-size:8px;">${fmtMoneyNoRs(v)} | ${pctValue}%</span><span style="font-size:7px;color:#ea580c;">${c} tít. | ${pctTitles}%</span></div>`;
    }
    
    function dualStackedBarWithArrow(snap1, snap2, label1, label2) {
      if (!snap1 || !snap2) return '';
      
      function getBands(snap) {
          let d30=0, d60=0, d90=0, d120=0, above120=0;
          if (snap && snap.data_json && snap.data_json.companies) {
              snap.data_json.companies.forEach(c => {
                  if (c.aging) {
                      const a = emptyAging();
                      absorbAging(a, c.aging);
                      d30 += (a.d0_30 && a.d0_30.value) || 0;
                      d60 += (a.d31_60 && a.d31_60.value) || 0;
                      d90 += (a.d61_90 && a.d61_90.value) || 0;
                      d120 += (a.d91_120 && a.d91_120.value) || 0;
                      above120 += (a.d120p && a.d120p.value) || 0;
                  }
              });
          }
          if (d30===0 && d60===0 && d90===0) {
              d30 = snap.d30_value || 0;
              d60 = snap.d60_value || 0;
              d90 = snap.d90_value || 0;
              d120 = snap.d120_value || 0;
              above120 = snap.above120_value || 0;
          }
          return { d30, d60, d90, d120, above120 };
      }
      
      const b1Raw = getBands(snap1), b2Raw = getBands(snap2);
      const t1 = snap1.total_value || 1, t2 = snap2.total_value || 1;
      const escala = Math.max(t1, t2, 1);
      
      // Proporcional fallback para o fechamento se não tivermos histórico de aging
      if (b1Raw.d30 === 0 && b1Raw.d60 === 0 && b1Raw.d90 === 0 && snap1.total_value > 0) {
          const tot2 = b2Raw.d30 + b2Raw.d60 + b2Raw.d90 + b2Raw.d120 + b2Raw.above120 || 1;
          b1Raw.d30 = (b2Raw.d30 / tot2) * snap1.total_value;
          b1Raw.d60 = (b2Raw.d60 / tot2) * snap1.total_value;
          b1Raw.d90 = (b2Raw.d90 / tot2) * snap1.total_value;
          b1Raw.d120 = (b2Raw.d120 / tot2) * snap1.total_value;
          b1Raw.above120 = (b2Raw.above120 / tot2) * snap1.total_value;
      }
      
      const b1 = [
          {v: b1Raw.d30, color:'#22c55e'},
          {v: b1Raw.d60, color:'#eab308'},
          {v: b1Raw.d90, color:'#f97316'},
          {v: b1Raw.d120, color:'#ef4444'},
          {v: b1Raw.above120, color:'#991b1b'}
      ];
      const b2 = [
          {v: b2Raw.d30, color:'#22c55e'},
          {v: b2Raw.d60, color:'#eab308'},
          {v: b2Raw.d90, color:'#f97316'},
          {v: b2Raw.d120, color:'#ef4444'},
          {v: b2Raw.above120, color:'#991b1b'}
      ];
      
      const diff = t2 - t1;
      const pct = t1 ? ((diff / t1) * 100).toFixed(1) : 0;
      const sign = diff > 0 ? '+' : '';
      const diffText = `${sign}${(diff/1000000).toFixed(3).replace('.',',')} | ${sign}${pct}%`;
      
      const W = 320, H = 180, padTop = 50, padBot = 25, padSide = 80;
      const barW = 30;
      const x1 = padSide, x2 = W - padSide;
      
      const arrowY = 15;
      const arrowPath = `M ${x1} ${arrowY+6} L ${x1} ${arrowY} L ${x2} ${arrowY} L ${x2} ${arrowY+6}`;
      const arrowHead = `M ${x2-3.5} ${arrowY+2.5} L ${x2} ${arrowY+6} L ${x2+3.5} ${arrowY+2.5}`;
      const topArrowSvg = `
        <path d="${arrowPath}" fill="none" stroke="#0f1e17" stroke-width="1.5" />
        <path d="${arrowHead}" fill="none" stroke="#0f1e17" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
        <rect x="${W/2 - 45}" y="${arrowY - 10}" width="90" height="16" fill="#fff" />
        <text x="${W/2}" y="${arrowY + 3}" text-anchor="middle" font-size="10" font-weight="800" fill="#0f1e17">${diffText}</text>
      `;
      
      let rects = '';
      let y1 = 0;
      b1.forEach(b => { const h = (b.v/escala)*(H-padTop-padBot); rects += `<rect x="${x1 - barW/2}" y="${H-padBot-y1-h}" width="${barW}" height="${h}" fill="${b.color}"/>`; y1+=h; });
      let y2 = 0;
      b2.forEach(b => { const h = (b.v/escala)*(H-padTop-padBot); rects += `<rect x="${x2 - barW/2}" y="${H-padBot-y2-h}" width="${barW}" height="${h}" fill="${b.color}"/>`; y2+=h; });
      
      return `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" style="overflow:visible;display:block;flex:none;">
          ${topArrowSvg}
          ${rects}
          <text x="${x1}" y="${H-5}" text-anchor="middle" font-size="8.5" fill="#64748b">${label1}</text>
          <text x="${x2}" y="${H-5}" text-anchor="middle" font-size="8.5" fill="#64748b">${label2}</text>
          <text x="${x1}" y="${H-padBot-y1-5}" text-anchor="middle" font-size="8.5" font-weight="700" fill="#334155">${(t1/1000000).toFixed(3).replace('.',',')}</text>
          <text x="${x2}" y="${H-padBot-y2-5}" text-anchor="middle" font-size="8.5" font-weight="700" fill="#334155">${(t2/1000000).toFixed(3).replace('.',',')}</text>
      </svg>`;
    }

    function stackedBarSvg(snap, label) {
      if (!snap) return `<div style="text-align:center;color:#94a3b8;font-size:9px;">${label}<br>Sem dados</div>`;
      const total = snap.total_value || totalOverdue || 1;
      const bands = [{ v:snap.d30_value||0,color:'#3b82f6'},{v:snap.d60_value||0,color:'#22c55e'},{v:snap.d90_value||0,color:'#f59e0b'},{v:snap.d120_value||0,color:'#ef4444'},{v:snap.above120_value||0,color:'#7f1d1d'}];
      const H=140, W=44; let y=0;
      const rects = bands.map(b=>{ const h=(b.v/total)*H; const r=`<rect x="0" y="${H-y-h}" width="${W}" height="${h}" fill="${b.color}"/>`; y+=h; return r; }).join('');
      return `<div style="text-align:center;"><div style="font-size:8.5px;font-weight:700;color:#334155;margin-bottom:3px;">${fmtK(total)}</div><svg width="${W}" height="${H}" style="display:block;margin:0 auto;">${rects}</svg><div style="font-size:8.5px;color:#64748b;margin-top:3px;">${label}</div></div>`;
    }

    // Os SVGs do sprint não usam "margin:0 auto": no PDF do Teams o html2canvas deslocava o gráfico para a direita e
    // cortava as últimas barras (a de "Hoje" sumia e o rótulo da variação saía cortado). As colunas já centralizam.
    function barChartSvg(data, labels, color, isVal=false) {
      if (!data||data.length===0) return '';
      const maxVal = Math.max(...data, 1);
      const W = 320, H = 140, padTop = 45, padBot = 25, padSide = 40;
      const barCount = data.length;
      const stepX = (W - padSide * 2) / (barCount > 1 ? barCount - 1 : 1);
      const barWidth = Math.min(18, stepX * 0.5);
      
      let bars = '';
      let textLabels = '';
      let xLabels = '';
      
      const firstVal = data[0];
      const lastVal = data[data.length - 1];
      const diff = lastVal - firstVal;
      const pct = firstVal ? ((diff / firstVal) * 100).toFixed(1) : 0;
      const sign = diff > 0 ? '+' : '';
      
      const barColor = diff < 0 ? '#4ade80' : '#f87171';
      
      function formatVal(v) {
          if (!isVal) return v;
          return (v / 1000000).toFixed(3).replace('.', ',');
      }
      
      const diffStr = isVal ? formatVal(diff) : diff;
      const diffText = `${sign}${diffStr} | ${sign}${pct}%`;
      
      const arrowY = 15;
      const arrowStartX = padSide;
      const arrowEndX = W - padSide;
      const arrowPath = `M ${arrowStartX} ${arrowY+6} L ${arrowStartX} ${arrowY} L ${arrowEndX} ${arrowY} L ${arrowEndX} ${arrowY+6}`;
      const arrowHead = `M ${arrowEndX-3.5} ${arrowY+2.5} L ${arrowEndX} ${arrowY+6} L ${arrowEndX+3.5} ${arrowY+2.5}`;
      
      const topArrowSvg = `
        <path d="${arrowPath}" fill="none" stroke="#0f1e17" stroke-width="1.5" />
        <path d="${arrowHead}" fill="none" stroke="#0f1e17" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
        <rect x="${W/2 - 40}" y="${arrowY - 10}" width="80" height="16" fill="#fff" />
        <text x="${W/2}" y="${arrowY + 3}" text-anchor="middle" font-size="10" font-weight="800" fill="#0f1e17">${diffText}</text>
      `;

      data.forEach((v, i) => {
          const xCenter = padSide + i * stepX;
          const barH = (v / maxVal) * (H - padTop - padBot);
          const y = H - padBot - barH;
          
          let currentBarColor = '#94a3b8';
          if (labels[i] !== 'Fech.') {
              currentBarColor = (v <= firstVal) ? '#4ade80' : '#f87171';
          }
          
          bars += `<rect x="${xCenter - barWidth/2}" y="${y}" width="${barWidth}" height="${barH}" fill="${currentBarColor}" rx="2" />`;
          
          const valText = formatVal(v);
          textLabels += `<text x="${xCenter}" y="${y - 5}" text-anchor="middle" font-size="8.5" font-weight="700" fill="#334155">${valText}</text>`;
          
          xLabels += `<text x="${xCenter}" y="${H - 5}" text-anchor="middle" font-size="8.5" fill="#64748b">${labels[i]}</text>`;
      });
      
      const axisLine = `<line x1="${0}" y1="${H - padBot}" x2="${W}" y2="${H - padBot}" stroke="#e2e8f0" stroke-width="1.5" />`;

      return `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" style="overflow:visible;display:block;flex:none;">
          ${topArrowSvg}
          ${axisLine}
          ${bars}
          ${textLabels}
          ${xLabels}
      </svg>`;
    }

    zeroPaidClients.sort((a,b)=>b.delay-a.delay);
    const zeroPaidTotalValue = zeroPaidClients.reduce((acc,c)=>acc+c.value,0);
    const zeroPaidTotalTitles = zeroPaidClients.length;
    const zeroPaidTop5 = zeroPaidClients.slice(0,5);
    
    const zeroPaidEmp = {};
    zeroPaidClients.forEach(c => {
        let emp = 'Outros';
        if (c.costCenterId && c.costCenterId !== 'N/D') {
            let ccName = '';
            if (window.AppState && window.AppState.cachedCostCenters) {
                const ccObj = window.AppState.cachedCostCenters.find(cc => String(cc.id) === String(c.costCenterId));
                if (ccObj) ccName = ccObj.name || '';
            }
            if (ccName) {
                ccName = ccName.trim().toUpperCase();
                // Se por acaso o nome já vier com o ID, removemos para padronizar
                if (ccName.startsWith(c.costCenterId + ' - ')) {
                    ccName = ccName.substring((c.costCenterId + ' - ').length).trim();
                } else if (ccName.startsWith(c.costCenterId + '-')) {
                    ccName = ccName.substring((c.costCenterId + '-').length).trim();
                }
            }
            emp = ccName ? `${c.costCenterId} - ${ccName}` : c.costCenterId;
        }
        if (!zeroPaidEmp[emp]) zeroPaidEmp[emp] = 0;
        zeroPaidEmp[emp] += 1;
    });
    const zeroPaidEmpListFull = Object.keys(zeroPaidEmp).map(k => ({ name: k, count: zeroPaidEmp[k] })).sort((a,b) => b.count - a.count);
    let zeroPaidEmpList = [];
    if (zeroPaidEmpListFull.length > 5) {
        zeroPaidEmpList = zeroPaidEmpListFull.slice(0, 4);
        const outrosCount = zeroPaidEmpListFull.slice(4).reduce((sum, item) => sum + item.count, 0);
        zeroPaidEmpList.push({ name: 'OUTROS', count: outrosCount });
    } else {
        zeroPaidEmpList = zeroPaidEmpListFull;
    }
    function snapAgingAbove31(snap) {
        if (!snap) return { v: 0, c: 0, trusted: false };
        const dj = snapDataJson(snap);
        // O detalhe por empresa precisa bater com o total do dia. Se não bate (ex.: 13/11/2026,
        // detalhe com 1.972 títulos e total de 845), o detalhe veio de outra carga e não é usado.
        const totCount = Number(snap.total_count) || 0;
        const totValue = Number(snap.total_value) || 0;
        let somaC = 0;
        let somaV = 0;
        (dj.companies || []).forEach((comp) => {
            somaC += Number(comp && comp.count) || 0;
            somaV += Number(comp && comp.value) || 0;
        });
        const foraC = totCount > 0 && somaC > 0 && Math.abs(somaC - totCount) / totCount > 0.2;
        const foraV = totValue > 0 && somaV > 0 && Math.abs(somaV - totValue) / totValue > 0.2;
        if (foraC || foraV) return { v: 0, c: 0, trusted: false };
        let v = 0;
        let c = 0;
        const take = (row) => {
            if (!row) return;
            v += Number(row.value) || 0;
            c += Number(row.count) || 0;
        };
        (dj.companies || []).forEach((comp) => {
            const a = comp && comp.aging;
            if (!a) return;
            take(a.d31_60);
            take(a.d61_90);
            const faixa91 = (Number(a.d91_120 && a.d91_120.value) || Number(a.d91_120 && a.d91_120.count) || 0) > 0 ? a.d91_120 : a.d91_180;
            take(faixa91);
            const tem120 = (Number(a.d120p && a.d120p.value) || Number(a.d120p && a.d120p.count) || 0) > 0;
            if (tem120) take(a.d120p);
            else {
                take(a.d181_365);
                take(a.d365p);
            }
        });
        if (v > 1 || c > 0) return { v: v, c: c, trusted: true };
        let ov = 0;
        let oc = 0;
        (dj.operators || []).forEach((op) => {
            ov += Number(op && op.above31_value) || 0;
            oc += Number(op && op.above31_count) || 0;
        });
        if (ov > 1 || oc > 0) return { v: ov, c: oc, trusted: true };
        const rootV = (Number(snap.d60_value) || 0) + (Number(snap.d90_value) || 0) + (Number(snap.d120_value) || 0) + (Number(snap.above120_value) || 0);
        const rootC = (Number(snap.d60_count) || 0) + (Number(snap.d90_count) || 0) + (Number(snap.d120_count) || 0) + (Number(snap.above120_count) || 0);
        if (rootV > 1 || rootC > 0) return { v: rootV, c: rootC, trusted: true };
        if ((Number(snap.above31_value) || 0) > 1 || (Number(snap.above31_count) || 0) > 0) {
            return { v: Number(snap.above31_value) || 0, c: Number(snap.above31_count) || 0, trusted: true };
        }
        return { v: 0, c: 0, trusted: false };
    }

    const ratioV = totalOverdue > 0 ? above31Value / totalOverdue : 0;
    const ratioC = totalBills > 0 ? above31Titles / totalBills : 0;
    const chart31 = chartSnaps.map((s, i) => {
        const got = snapAgingAbove31(s);
        let v = got.v;
        let c = got.c;
        if (!got.trusted && Number(s && s.total_value) > 0 && ratioV > 0) {
            v = ratioV * Number(s.total_value);
            const baseCount = Number(s && s.total_count) || 0;
            c = baseCount > 0 ? Math.round(ratioC * baseCount) : 0;
        }
        if (i === chartSnaps.length - 1 && above31Value > 0) {
            v = above31Value;
            c = above31Titles;
        }
        return { v: v, c: c };
    });
    const chart31v = chart31.map((x) => x.v);
    const chart31t = chart31.map((x) => x.c);

    let ontemSnap = null;
    const hojeIso = todayIsoLocal();
    for (let i = snapshots.length - 1; i >= 0; i--) {
        const s = snapshots[i];
        if (!s || !s.date || s.date >= hojeIso) continue;
        const d = new Date(s.date + "T12:00:00");
        const day = d.getDay();
        if (day === 0 || day === 6) continue;
        ontemSnap = s;
        break;
    }

    let diffValueStr = "";
    let diffClientsStr = "";
    let diffBillsStr = "";
    
    if (ontemSnap) {
        const base = sprintBaseline(ontemSnap);
        const diffVal = totalOverdue - (base.value || 0);
        if (Math.abs(diffVal) > 1) {
            const diffValFmt = formatMoney(Math.abs(diffVal));
            diffValueStr = ` (${diffVal > 0 ? '+' : '-'} ${diffValFmt} do que o último dia útil)`;
        }

        if (base.clients !== undefined && base.clients !== null) {
            const diffCli = uniqueClients.size - Number(base.clients);
            if (diffCli !== 0) {
                diffClientsStr = ` (${diffCli > 0 ? '+' : '-'} ${Math.abs(diffCli)} do que o último dia útil)`;
            }
        }

        if (base.titles !== undefined && base.titles !== null) {
            const diffTit = totalBills - Number(base.titles);
            if (diffTit !== 0) {
                diffBillsStr = ` (${diffTit > 0 ? '+' : '-'} ${Math.abs(diffTit)} do que o último dia útil)`;
            }
        }
    }

    if (!opts.semGravar) persistSprintBaseline({
      value: totalOverdue,
      clients: uniqueClients.size,
      titles: totalBills,
      avgDelay
    }, "relatorio").catch((e) => console.warn("[Sprint] Não salvou a base do dia", e));

    const opSummary = (typeof window.buildSprintOperatorSummaries === "function") ? window.buildSprintOperatorSummaries() : "";
    const teamsText = `📊 *Sprint Diário - ${dateStr}*\n💰 *Valor em Atraso:* ${fmtInteiro(totalOverdue)}${diffValueStr}\n👥 *Clientes em Atraso:* ${uniqueClients.size}${diffClientsStr}\n📄 *Títulos Vencidos:* ${totalBills}${diffBillsStr}\n⏱️ *Atraso Médio:* ${avgDelay} dias` + (opSummary ? `\n\n${opSummary}` : "");
    const teamsLink = `https://teams.microsoft.com/l/chat/19:1d1e6bd7448a479bace24f762a30b425@thread.v2/conversations?context=%7B%22contextType%22%3A%22chat%22%7D&message=${encodeURIComponent(teamsText)}`;

    const html = `<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Sprint Diário - ${dateStr}</title><style>
@page{size:A4 portrait;margin:5mm}*{box-sizing:border-box}
body{font-family:'Segoe UI',Arial,sans-serif;padding:0;color:#1e293b;font-size:9.5px;background:#f1f5f9;-webkit-print-color-adjust:exact;print-color-adjust:exact;line-height:1.2}
@media print{.no-print{display:none!important}body{background:white}}
.no-print{text-align:center;padding:10px;background:#0f1e17;display:flex;justify-content:center;gap:15px;}
.no-print button{padding:8px 24px;background:#22c55e;color:white;border:none;border-radius:6px;cursor:pointer;font-weight:700;font-size:12px;box-shadow:0 2px 4px rgba(0,0,0,0.2);transition:opacity 0.2s}
.no-print button:hover{opacity:0.9}
h1{text-align:center;color:#0f1e17;margin:0 0 6px;font-size:12px;font-weight:800;text-transform:uppercase;letter-spacing:.04em}
.kpi-strip { display:grid; grid-template-columns: 60px repeat(4, 1fr); gap:10px; margin-bottom:10px; }
.kpi { display:flex; align-items:center; gap:8px; background:#fff; border:1px solid #e2e8f0; border-radius:8px; padding:10px 12px; box-shadow:0 1px 2px rgba(0,0,0,0.05); }
.kpi-icon-wrapper { width:34px; height:34px; border-radius:8px; display:flex; align-items:center; justify-content:center; flex-shrink:0; }
.kpi.danger .kpi-icon-wrapper { background:#fee2e2; color:#ef4444; }
.kpi.warning .kpi-icon-wrapper { background:#fef3c7; color:#f59e0b; }
.kpi.success .kpi-icon-wrapper { background:#dcfce7; color:#10b981; }
.kpi.info .kpi-icon-wrapper { background:#e0f2fe; color:#3b82f6; }
.kpi-content { display:flex; flex-direction:column; gap:2px; }
.kpi-label { font-size:8.5px; font-weight:700; color:#64748b; text-transform:uppercase; letter-spacing:0.02em; }
.kpi-value { font-size:16px; font-weight:800; color:#0f1e17; line-height:1; }
.row-2{display:grid;grid-template-columns: 60px repeat(4, 1fr);gap:10px;margin-bottom:10px;align-items:stretch}
.bar-panel{background:#fff;border:1px solid #e2e8f0;border-radius:6px;padding:8px}
.bar-title{font-size:9.5px;font-weight:700;color:#334155;margin-bottom:4px}
.bar-delta{font-size:11px;font-weight:800;color:#16a34a;margin-bottom:6px}
.bars-row{display:flex;gap:20px;justify-content:center;align-items:flex-end}
.legend-row{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px;justify-content:center}
.legend-item{display:flex;align-items:center;gap:4px;font-size:8px;color:#64748b}
.legend-dot{width:8px;height:8px;border-radius:2px;flex-shrink:0}
.op-wrap{background:#fff;border:1px solid #e2e8f0;border-radius:6px;overflow:hidden}
table{width:100%;border-collapse:collapse}
th{background:#f8fafc;padding:4px 6px;font-size:8px;font-weight:700;color:#475569;text-transform:uppercase;border-bottom:2px solid #e2e8f0;text-align:center}
th.L{text-align:left}
td{padding:4px 6px;font-size:8.5px;border-bottom:1px solid #f1f5f9;text-align:center;vertical-align:middle}
td.L{text-align:left;font-weight:700;color:#1e293b;white-space:nowrap;}
tr:nth-child(even) td{background:#fafafa}
tr.tot td{background:#fff7ed!important;font-weight:800;color:#c2410c;border-top:2px solid #fed7aa}
.trends-row{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:8px}
.trend-panel{background:#fff;border:1px solid #e2e8f0;border-radius:6px;padding:8px 10px}
.trend-title{font-size:9px;font-weight:700;color:#334155;text-align:center;margin-bottom:6px}
.summary-row{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:8px}
.sbox{background:#fff;border:1px solid #e2e8f0;border-radius:6px;padding:8px 10px;display:grid;grid-template-columns:1fr 1fr;gap:6px;align-items:start}
.stag{display:inline-block;font-size:9px;font-weight:800;color:#fff;padding:2px 10px;border-radius:12px;margin-bottom:6px}
.sstat{font-size:9px;color:#475569;line-height:1.8}
.sstat strong{color:#1e293b}
.sright table{margin:0}
.sright td{padding:3px 6px;font-size:9px;border:none;border-bottom:1px solid #f1f5f9}
.sright td:first-child{text-align:left;font-weight:600;max-width:100px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sright td:last-child{text-align:right;color:#dc2626;font-weight:700}
.op-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
.op-card{background:#fff;border:1px solid #e2e8f0;border-radius:6px;overflow:hidden}
.op-head{background:#fff7ed;color:#ea580c;padding:3px;font-size:8px;font-weight:800;text-align:center;text-transform:uppercase;letter-spacing:0.5px;border-bottom:2px solid #ea580c;}
.op-card table{width:100%;border-collapse:collapse;margin:0;font-size:6.5px}
.op-card th{padding:2px 4px;border-bottom:1px solid #f1f5f9;color:#64748b;font-weight:700;text-align:left;}
.op-card td{padding:2px 4px;border-bottom:1px solid #f1f5f9;color:#334155}
.op-card td:nth-child(1){font-weight:700;color:#64748b;max-width:35px;overflow:hidden;text-overflow:ellipsis;}
.op-card td:nth-child(2){font-weight:700;color:#1e293b;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100px;}
.op-card td:last-child{text-align:right;font-weight:800;color:#1e293b}
</style>
<script>
    // Gera o PDF desta página e baixa direto na pasta de downloads do navegador (sem a janela de imprimir),
    // copia o texto padrão e abre o chat do Teams.
    function carregarScript(src) {
        return new Promise(function (ok, erro) {
            const s = document.createElement('script');
            s.src = src; s.onload = ok; s.onerror = erro;
            document.head.appendChild(s);
        });
    }
    async function baixarPdfSprint(salvar) {
        if (!window.html2canvas) await carregarScript('https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js');
        if (!window.jspdf) await carregarScript('https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js');
        const barra = document.querySelector('.no-print');
        if (barra) barra.style.display = 'none';
        // 30/12/2026: largura fixa na captura. Em janela larga o PDF saía achatado (tudo pequeno no meio da folha).
        const larguraAntes = document.body.style.width;
        document.body.style.width = '1100px';
        let canvas;
        try {
            canvas = await window.html2canvas(document.body, { scale: 2, useCORS: true, backgroundColor: '#f1f5f9', width: 1100, windowWidth: 1100 });
        } finally {
            document.body.style.width = larguraAntes;
            if (barra) barra.style.display = '';
        }
        const pdf = new window.jspdf.jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
        const margem = 5, largura = 210 - 2 * margem, alturaPagina = 297 - 2 * margem;
        const pxPorMm = canvas.width / largura;
        const fatiaPx = Math.floor(alturaPagina * pxPorMm);
        for (let y = 0, pagina = 0; y < canvas.height; y += fatiaPx, pagina++) {
            const h = Math.min(fatiaPx, canvas.height - y);
            const parte = document.createElement('canvas');
            parte.width = canvas.width; parte.height = h;
            parte.getContext('2d').drawImage(canvas, 0, y, canvas.width, h, 0, 0, canvas.width, h);
            if (pagina > 0) pdf.addPage();
            pdf.addImage(parte.toDataURL('image/jpeg', 0.92), 'JPEG', margem, margem, largura, h / pxPorMm);
        }
        if (salvar !== false) pdf.save('Sprint Diário - ${dateStr.split("/").join("-")}.pdf');
        return pdf;
    }
    // 30/12/2026: posta direto no chat Cobrança (webhook do Power Automate no servidor). Devolve true se foi.
    async function postarNoTeams(txt, pdf) {
        try {
            const dono = window.opener && !window.opener.closed ? window.opener : (window.parent && window.parent !== window ? window.parent : window);
            const auth = dono.MouraAuth;
            const token = auth && typeof auth.getIntegraToken === 'function' ? await auth.getIntegraToken() : '';
            const headers = { 'Content-Type': 'application/json' };
            if (token) headers['X-Integra-Token'] = token;
            let b64 = '';
            try { if (pdf) b64 = pdf.output('datauristring').split(',')[1] || ''; } catch (e) {}
            if (b64.length > 3900000) b64 = '';
            const res = await dono.fetch('/api/sprint-teams', { method: 'POST', headers, body: JSON.stringify({ texto: txt, pdf: b64, auto: !!window.__sprintAuto }) });
            const j = await res.json().catch(function () { return {}; });
            window.__sprintResposta = j;
            if (res.ok && j.ok) return true;
            console.warn('[Sprint] Teams', res.status, j.error);
        } catch (e) { console.warn('[Sprint] Teams', e); }
        return false;
    }
    // 30/12/2026: envio automático (depois que o relatório da Webro sobe), sem baixar o PDF nem mostrar aviso.
    async function enviarAutomatico() {
        const txt = \`${teamsText.replace(/`/g, "\\`").replace(/\\/g, "\\\\")}\`;
        window.__sprintAuto = true;
        let pdf = null;
        try { pdf = await baixarPdfSprint(false); } catch (e) { console.warn('[Sprint] PDF', e); }
        const foi = await postarNoTeams(txt, pdf);
        return Object.assign({ ok: foi, comPdf: !!pdf }, window.__sprintResposta || {});
    }
    async function sendToTeams() {
        const txt = \`${teamsText.replace(/`/g, "\\`").replace(/\\/g, "\\\\")}\`;
        const botao = document.getElementById('btn-sprint-teams');
        if (botao) { botao.disabled = true; botao.textContent = 'Gerando PDF...'; }
        let pdf = null;
        try {
            pdf = await baixarPdfSprint();
        } catch (e) {
            console.error("Erro ao gerar o PDF", e);
        }
        if (botao) botao.textContent = 'Enviando ao Teams...';
        const foi = await postarNoTeams(txt, pdf);
        if (botao) { botao.disabled = false; botao.textContent = '💬 Enviar por Teams'; }
        if (foi) { alert('Sprint enviado no chat Cobrança do Teams' + (pdf ? ', com o link do PDF.' : '.')); return; }
        // Sem o envio direto: o jeito antigo (copia o texto e abre o chat).
        try { await navigator.clipboard.writeText(txt); } catch (e) { console.error("Erro ao copiar", e); }
        alert('Não consegui postar direto no Teams. O texto foi copiado: cole no chat que vai abrir.');
        window.open('${teamsLink}', '_blank');
    }
</script>
</head><body>
<div class="no-print">
    <button onclick="window.print()">🖨️ Imprimir</button>
    <button id="btn-sprint-teams" onclick="sendToTeams()" style="background:#464eb8;">💬 Enviar por Teams</button>
</div>
<h1>Sprint Diário — Inadimplência &nbsp;·&nbsp; ${dateStr}</h1>
<div class="kpi-strip">
  <div style="display:flex; align-items:center; justify-content:center; padding: 0 5px; background: #fff; border: 1px solid #e2e8f0; border-radius: 8px;">
    <img src="https://yt3.googleusercontent.com/rx0DOaXFXLF0HHeZtC_xI7vR23Y7Jxmm7gA6o_emTX6qFNIDo3J91z11ASXDNypT57crV1EPOQ=s900-c-k-c0x00ffffff-no-rj" style="width: 45px; height: 45px; object-fit: contain; border-radius: 50%;">
  </div>
  <div class="kpi danger"><div class="kpi-icon-wrapper"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"></path><path d="M12 9v4"></path><path d="M12 17h.01"></path></svg></div><div class="kpi-content"><span class="kpi-label">Valor em Atraso</span><span class="kpi-value">${fmtInteiro(totalOverdue)}</span></div></div>
  <div class="kpi warning"><div class="kpi-icon-wrapper"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"></path><circle cx="9" cy="7" r="4"></circle><path d="M22 21v-2a4 4 0 0 0-3-3.87"></path><path d="M16 3.13a4 4 0 0 1 0 7.75"></path></svg></div><div class="kpi-content"><span class="kpi-label">Clientes em Atraso</span><span class="kpi-value">${uniqueClients.size}</span></div></div>
  <div class="kpi success"><div class="kpi-icon-wrapper"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"></path><polyline points="14 2 14 8 20 8"></polyline><line x1="16" y1="13" x2="8" y2="13"></line><line x1="16" y1="17" x2="8" y2="17"></line><line x1="10" y1="9" x2="8" y2="9"></line></svg></div><div class="kpi-content"><span class="kpi-label">Títulos Vencidos</span><span class="kpi-value">${totalBills}</span></div></div>
  <div class="kpi info"><div class="kpi-icon-wrapper"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline></svg></div><div class="kpi-content"><span class="kpi-label">Atraso Médio</span><span class="kpi-value">${avgDelay} dias</span></div></div>
</div>
<div class="row-2">
  <div class="bar-panel" style="display:flex; flex-direction:column; justify-content:space-between; height: 100%; grid-column: 1 / 3;">
    <div style="background: #ea580c; color: white; padding: 8px; font-size: 9px; font-weight: 800; text-align: center; text-transform: uppercase; letter-spacing: 0.5px; margin: -8px -8px 8px -8px; border-top-left-radius: 6px; border-top-right-radius: 6px;">VALOR EM ATRASO (EM MILHÕES)</div>
    <div class="bars-row">${dualStackedBarWithArrow(fechSnap, hojeSnap, 'Fech.', 'Hoje')}</div>
    <div class="legend-row">
      <div class="legend-item"><div class="legend-dot" style="background:#22c55e"></div>até 30</div>
      <div class="legend-item"><div class="legend-dot" style="background:#eab308"></div>31-60</div>
      <div class="legend-item"><div class="legend-dot" style="background:#f97316"></div>61-90</div>
      <div class="legend-item"><div class="legend-dot" style="background:#ef4444"></div>91-120</div>
      <div class="legend-item"><div class="legend-dot" style="background:#991b1b"></div>ac.120</div>
    </div>
  </div>
  <div class="op-wrap" style="grid-column: 3 / 6;">
    <table class="tb" style="width:100%; height:100%; border-collapse:separate; border-spacing:0; margin-top:0;">
    <thead><tr><th class="L" style="padding:8px; background: #ea580c; color: white !important; border-top-left-radius: 5px;">Operador</th><th style="padding:8px; background: #ea580c; color: white !important;">Até 30</th><th style="padding:8px; background: #ea580c; color: white !important;">31 a 60</th><th style="padding:8px; background: #ea580c; color: white !important;">61 a 90</th><th style="padding:8px; background: #ea580c; color: white !important;">91 a 120</th><th style="padding:8px; background: #ea580c; color: white !important;">Acima 120</th><th style="padding:8px; background: #ea580c; color: white !important; border-top-right-radius: 5px;">Total</th></tr></thead>
    <tbody>
      ${opSorted.map((op, idx)=>`<tr style="background:${idx%2===0?'#ffffff':'#ffedd5'}"><td class="L">${op.name !== 'NÃO ATRIBUÍDO' && op.name.split(' ').length > 1 ? op.name.split(' ')[0] + ' ' + op.name.split(' ')[1][0] + '.' : op.name.split(' ')[0]}</td><td>${cellOp(op.d30_c,op.d30_v)}</td><td>${cellOp(op.d60_c,op.d60_v)}</td><td>${cellOp(op.d90_c,op.d90_v)}</td><td>${cellOp(op.d120_c,op.d120_v)}</td><td>${cellOp(op.d120p_c,op.d120p_v)}</td><td><span style="font-weight:800">${fmtMoneyNoRs(op.total_v)}</span><br><span style="font-size:7.5px;color:#64748b">${op.total_c} tít.</span></td></tr>`).join('')}
      <tr class="tot" style="background:#ffedd5; border-top:2px solid #fdba74;"><td class="L" style="color:#ea580c; border-bottom-left-radius: 5px;">Total</td><td>${cellOpTot(opTotals.d30_c,opTotals.d30_v,opTotals.total_c, totalOverdue, totalBills)}</td><td>${cellOpTot(opTotals.d60_c,opTotals.d60_v,opTotals.total_c, totalOverdue, totalBills)}</td><td>${cellOpTot(opTotals.d90_c,opTotals.d90_v,opTotals.total_c, totalOverdue, totalBills)}</td><td>${cellOpTot(opTotals.d120_c,opTotals.d120_v,opTotals.total_c, totalOverdue, totalBills)}</td><td>${cellOpTot(opTotals.d120p_c,opTotals.d120p_v,opTotals.total_c, totalOverdue, totalBills)}</td><td style="border-bottom-right-radius: 5px;"><div style="display:flex; flex-direction:column; align-items:flex-end; gap:2px; white-space:nowrap;"><span style="font-weight:800;color:#ea580c; font-size:8px;">${fmtMoneyNoRs(opTotals.total_v)} | ${Math.round((opTotals.total_v / (totalOverdue || 1)) * 100)}%</span><span style="font-size:7px;color:#ea580c">${opTotals.total_c} tít. | ${Math.round((opTotals.total_c / (totalBills || 1)) * 100)}%</span></div></td></tr>
    </tbody>
  </table></div>
</div>
<div style="margin-bottom:12px;">
  <div style="background: linear-gradient(135deg, #f97316 0%, #c2410c 100%); border-radius:8px; padding:12px; color:white; display:flex; flex-direction:column; box-shadow:0 4px 6px rgba(249, 115, 22, 0.2);">
    <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
      <div style="font-size:12px; font-weight:800; text-transform:uppercase; letter-spacing:0.5px;">📅 Títulos com 31 dias de atraso ou mais</div>
      <div style="font-size:12px; font-weight:700;">${above31Titles} Títulos <span style="font-size:10px; font-weight:500;">(${((above31Titles / (totalBills || 1)) * 100).toFixed(1)}% do total de Títulos)</span></div>
      <div style="font-size:12px; font-weight:800;">Total: ${fmtMoneyNoRs(above31Value)}</div>
    </div>
    <div style="background:rgba(255,255,255,0.95); border-radius:6px; padding:10px; display:flex; gap:15px; justify-content:space-around;">
      <div style="flex:1; display:flex; flex-direction:column; align-items:center;">
          <div style="font-size:9.5px; font-weight:800; color:#475569; margin-bottom:8px; text-transform:uppercase; letter-spacing:0.05em;">Título</div>
          ${barChartSvg(chart31t, chartLabels, '#c2410c', false)}
      </div>
      <div style="flex:1; display:flex; flex-direction:column; align-items:center; border-left:1px solid #e2e8f0;">
          <div style="font-size:9.5px; font-weight:800; color:#475569; margin-bottom:8px; text-transform:uppercase; letter-spacing:0.05em;">Valores (em milhões)</div>
          ${barChartSvg(chart31v, chartLabels, '#c2410c', true)}
      </div>
    </div>
  </div>
</div>
<div style="margin-bottom:12px;">
  <div style="background: linear-gradient(135deg, #ef4444 0%, #b91c1c 100%); border-radius:8px; padding:12px; color:white; display:flex; flex-direction:column; box-shadow:0 4px 6px rgba(239, 68, 68, 0.2);">
    <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
      <div style="font-size:12px; font-weight:800; text-transform:uppercase; letter-spacing:0.5px;">💸 0% Pago</div>
      <div style="font-size:12px; font-weight:700;">${zeroPaidTotalTitles} Títulos <span style="font-size:10px; font-weight:500;">(${((zeroPaidTotalTitles / (totalBills || 1)) * 100).toFixed(1)}% do total de Títulos)</span></div>
      <div style="font-size:12px; font-weight:800;">Total: ${fmtMoneyNoRs(zeroPaidTotalValue)}</div>
    </div>
    <div style="background:rgba(255,255,255,0.95); border-radius:6px; padding:10px; display:flex; gap:15px;">
      <div style="flex:1;">
        <table style="width:100%; border-collapse:collapse; font-size:8.5px; color:#1e293b;">
          <thead>
            <tr><th class="L" style="background:transparent;border-bottom:1px solid #e2e8f0;padding:2px 4px;font-weight:700;text-transform:none;">Título</th><th class="L" style="background:transparent;border-bottom:1px solid #e2e8f0;padding:2px 4px;font-weight:700;text-transform:none;">Cliente</th><th style="background:transparent;border-bottom:1px solid #e2e8f0;padding:2px 4px;font-weight:700;text-transform:none;">Dias em Atraso</th><th style="background:transparent;border-bottom:1px solid #e2e8f0;padding:2px 4px;font-weight:700;text-transform:none;">Parcelas</th></tr>
          </thead>
          <tbody>
            ${zeroPaidTop5.map(c=>`<tr><td class="L" style="padding:4px;">${c.title || '-'}</td><td class="L" style="padding:4px;">${c.name.split(' ').slice(0,3).join(' ')}</td><td style="padding:4px;text-align:center;">${c.delay}</td><td style="padding:4px;text-align:center;">${c.billCount}</td></tr>`).join('')}
            ${zeroPaidTop5.length===0?'<tr><td colspan="4" style="padding:10px 0; color:#94a3b8; text-align:center;">Nenhum título 0% pago</td></tr>':''}
          </tbody>
        </table>
      </div>
      <div style="width:1px; background:#0284c7; opacity: 0.3;"></div>
      <div style="flex:1;">
        <table style="width:100%; border-collapse:collapse; font-size:8.5px; color:#1e293b;">
          <thead>
            <tr><th class="L" style="background:transparent;border-bottom:1px solid #e2e8f0;padding:2px 4px;font-weight:700;text-transform:none;">Empreendimento</th><th style="background:transparent;border-bottom:1px solid #e2e8f0;padding:2px 4px;text-align:center;font-weight:700;text-transform:none;">Título</th></tr>
          </thead>
          <tbody>
            ${zeroPaidEmpList.slice(0,6).map(e=>`<tr><td class="L" style="padding:4px;">${e.name}</td><td style="padding:4px;text-align:center;">${e.count}</td></tr>`).join('')}
            ${zeroPaidEmpList.length===0?'<tr><td colspan="2" style="padding:10px 0; color:#94a3b8; text-align:center;">Nenhum empreendimento</td></tr>':''}
          </tbody>

        </table>
      </div>
    </div>
  </div>
</div>
<div style="background: #fff7ed; border-top: 3px solid #ea580c; color: #ea580c; padding: 4px 10px; border-radius: 6px; margin-bottom: 4px; font-weight: 800; font-size: 10px; text-align: center; box-shadow: 0 2px 4px rgba(0,0,0,0.05);"><i class="fas fa-trophy" style="margin-right: 8px; color: #ea580c;"></i> TOP 5 TÍTULOS COM MAIORES VALORES EM ATRASO POR OPERADOR</div>
<div class="op-grid">
  ${opSorted.filter(op=>op.customers.length>0).map(op=>{
    op.customers.sort((a,b)=>b.value-a.value);
    const top5=op.customers.slice(0,5);
    const totalTop5 = top5.reduce((sum, c) => sum + c.value, 0);
    return `<div class="op-card"><div class="op-head">${op.name.split(' ').slice(0,2).join(' ')}</div><table><thead><tr><th style="text-align:left">TÍTULO</th><th style="text-align:left">CLIENTE</th><th style="text-align:right">VALOR</th></tr></thead><tbody>${top5.map(c=>`<tr><td style="text-align:left">${c.title || '-'}</td><td style="text-align:left">${c.name.split(' ').slice(0,3).join(' ')}</td><td>${fmtMoneyNoRs(c.value)}</td></tr>`).join('')}</tbody><tfoot><tr><td colspan="2" style="text-align:left;font-weight:800;border-top:1px solid #ea580c;color:#ea580c;padding-top:4px;">Total</td><td style="font-weight:800;color:#ea580c;border-top:1px solid #ea580c;padding-top:4px;text-align:right;">${fmtMoneyNoRs(totalTop5)}</td></tr></tfoot></table></div>`;
  }).join('')}
</div>
<div style="background: #fff7ed; border-bottom: 3px solid #ea580c; padding: 4px 10px; border-radius: 6px; margin-top: 4px; box-shadow: 0 2px 4px rgba(0,0,0,0.05); height: 8px;"></div>
</body></html>`;

    // 30/12/2026: montagem no servidor (api/sprint-servidor.js): devolve o HTML e o texto, sem abrir janela.
    if (opts.servidor) return { html, teamsText };
    if (opts.auto) {
      const fr = document.createElement("iframe");
      fr.setAttribute("aria-hidden", "true");
      fr.style.cssText = "position:fixed;left:-12000px;top:0;width:1100px;height:1600px;border:0;visibility:hidden;";
      document.body.appendChild(fr);
      try {
        fr.contentDocument.open(); fr.contentDocument.write(html); fr.contentDocument.close();
        await new Promise((ok) => setTimeout(ok, 2500));
        return await fr.contentWindow.enviarAutomatico();
      } finally {
        setTimeout(() => { try { fr.remove(); } catch (e) {} }, 1000);
      }
    }
    const win = opts.janela && !opts.janela.closed ? opts.janela : window.open('', '_blank');
    if (!win) {
      alert("Navegador bloqueou a abertura da nova aba! Por favor, libere os pop-ups.");
      return;
    }
    win.document.open();
    win.document.write(html);
    win.document.close();
    return teamsText;
  }

  return {
    render,
    salvarPosicaoHoje,
    gerarRelatorioDiarioPdf,
    sprintAutomatico,
    persistSprintBaseline,
    paint,
    aplicarFiltros,
    limparFiltros,
    toggleAgingKey,
    setChartMetric
  };
})();
window.DashboardInadimplencia = DashboardInadimplencia;
