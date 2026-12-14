/*
 * Regra do app de vistoria (11/12/2026). Funções puras, usadas pela rotina do servidor (api/_lib/vistoria-ciclo.js),
 * pelo Integra (Engenharia › Vistoria, pedido da ficha) e pelo app (prazo e etiquetas).
 *
 * Fica DESLIGADA até o administrador ligar (configuracoes, coleção "engenharia", doc "vistoria_app_regra").
 * Regras combinadas (11/12/2026):
 *  - toda vistoria atribuída ao app tem prazo de 7 dias úteis; avisos quando faltam 3 e 2 dias úteis;
 *  - o sistema gera as vistorias dos lotes sem construção de clientes com atraso ≥ gatilho (91 dias, régua) e
 *    última vistoria mais antiga que a recorrência (90 dias); lote com construção constatada sai do ciclo;
 *  - disparo agrupado: só quando há `loteMinimo` lotes no gatilho (ou o mais antigo espera há 7 dias úteis); junto
 *    vão os que chegam ao gatilho em até `janelaDias` e têm PMP ≥ `pmpMinimo` (costumam pagar atrasado);
 *  - vistoria automática de cliente que ficou em dia é dispensada; a pedida por alguém só ganha a etiqueta;
 *  - com a regra ligada a vistoria enviada vai direto ao Sienge, sem OK do back-office; só quem pediu
 *    manualmente recebe o aviso de vistoria realizada.
 * As mesmas chaves de lote de js/engenharia/verificar-construcao.js (_vcDocIdentityKeys / _vcClientLookupKeys).
 */
(function (raiz, fabrica) {
  const Cal = typeof module === "object" && module.exports ? require("../nucleo/br-calendar.js") : raiz.BrCalendar;
  const api = fabrica(Cal);
  if (typeof module === "object" && module.exports) module.exports = api;
  else raiz.VistoriaRegra = api;
})(typeof self !== "undefined" ? self : this, function (Cal) {
  "use strict";

  const COLECAO = "engenharia";
  const DOC = "vistoria_app_regra";
  const PADRAO = {
    ligada: false, prazoDiasUteis: 7, avisosDiasUteis: [3, 2], loteMinimo: 10, janelaDias: 15, pmpMinimo: 15,
    esperaMaxDiasUteis: 7, gatilhoDias: 91, recorrenciaDias: 90, ccs: {}
  };
  const SEM_CONSTRUCAO = new Set(["SEM CONSTRUÇÃO", "SEM CONSTRUCAO", "TERRAPLANAGEM"]);
  const ABERTOS = new Set(["solicitada", "aguardando_fotos", "aguardando_validacao"]);

  const num = (v, fb, min, max) => {
    const n = Number(v);
    if (!Number.isFinite(n)) return fb;
    return Math.max(min, Math.min(max, Math.round(n)));
  };

  function lerRegra(raw) {
    const o = raw && typeof raw === "object" ? raw : {};
    const avisos = Array.isArray(o.avisosDiasUteis) ? o.avisosDiasUteis.map((x) => num(x, -1, 0, 30)).filter((x) => x >= 0) : PADRAO.avisosDiasUteis;
    return {
      ligada: o.ligada === true,
      prazoDiasUteis: num(o.prazoDiasUteis, PADRAO.prazoDiasUteis, 1, 60),
      avisosDiasUteis: [...new Set(avisos)].sort((a, b) => b - a),
      loteMinimo: num(o.loteMinimo, PADRAO.loteMinimo, 1, 500),
      janelaDias: num(o.janelaDias, PADRAO.janelaDias, 0, 90),
      pmpMinimo: num(o.pmpMinimo, PADRAO.pmpMinimo, 0, 365),
      esperaMaxDiasUteis: num(o.esperaMaxDiasUteis, PADRAO.esperaMaxDiasUteis, 1, 60),
      gatilhoDias: num(o.gatilhoDias, PADRAO.gatilhoDias, 1, 3650),
      recorrenciaDias: num(o.recorrenciaDias, PADRAO.recorrenciaDias, 1, 3650),
      ccs: o.ccs && typeof o.ccs === "object" ? o.ccs : {},
      atualizadoEm: o.atualizadoEm || "",
      atualizadoPor: o.atualizadoPor || ""
    };
  }

  /* ---------- datas ---------- */
  function dataIso(v) {
    if (!v) return "";
    if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v)) return v.slice(0, 10);
    let d = null;
    if (v instanceof Date) d = v;
    else if (typeof v === "number") d = new Date(v);
    else if (typeof v === "string") d = new Date(v);
    else if (v && typeof v.seconds === "number") d = new Date(v.seconds * 1000);
    if (!d || Number.isNaN(d.getTime())) return "";
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }
  function diasCorridos(de, ate) {
    const a = dataIso(de), b = dataIso(ate);
    if (!a || !b) return null;
    return Math.round((Date.parse(b + "T12:00:00Z") - Date.parse(a + "T12:00:00Z")) / 864e5);
  }
  /** Prazo = data + n dias úteis (feriados nacionais). */
  function prazoDe(dataAtribuicao, regra) {
    const d = dataIso(dataAtribuicao);
    return d ? Cal.addBusinessDaysIso(d, (regra || PADRAO).prazoDiasUteis) : "";
  }
  /** Dias úteis de hoje até o prazo (0 = vence hoje; negativo = atrasada). */
  function diasUteisRestantes(hoje, prazo) {
    const h = dataIso(hoje), p = dataIso(prazo);
    if (!h || !p) return null;
    if (p === h) return 0;
    let n = 0, cur = h;
    if (p > h) {
      while (cur < p && n < 400) { cur = Cal.addBusinessDaysIso(cur, 1); n++; }
      return n;
    }
    // Atrasada: conta os dias úteis depois do prazo.
    cur = p;
    while (cur < h && n < 400) { cur = Cal.addBusinessDaysIso(cur, 1); if (cur <= h) n++; }
    return -n;
  }
  /** Etiqueta do prazo no app: { texto, nivel: "ok" | "atencao" | "urgente" | "atrasada" }. */
  function etiquetaPrazo(restantes) {
    if (restantes == null) return null;
    const dias = (n) => n + (n === 1 ? " dia útil" : " dias úteis");
    if (restantes < 0) return { texto: "Atrasada " + dias(-restantes), nivel: "atrasada" };
    if (restantes === 0) return { texto: "Vence hoje", nivel: "urgente" };
    const t = (restantes === 1 ? "Falta " : "Faltam ") + dias(restantes);
    return { texto: t, nivel: restantes <= 2 ? "urgente" : restantes <= 3 ? "atencao" : "ok" };
  }

  /* ---------- chaves do lote (iguais às do back-office) ---------- */
  const normal = (v) => { const k = String(v == null ? "" : v).trim(); return !k || k === "undefined" || k === "null" ? "" : k; };
  function chaveUnidade(cc, unidade) {
    const c = normal(cc);
    const u = String(unidade || "").replace(/^Quadra-Lote:\s*/i, "").trim().toUpperCase();
    return c && u ? "unit:" + c + ":" + u : "";
  }
  function ccDoCliente(c) {
    if (!c) return "";
    let id = c.costCenterId;
    if ((!id || id === "N/D") && c.costCentersId) id = Array.isArray(c.costCentersId) ? c.costCentersId[0] : c.costCentersId;
    if ((!id || id === "N/D") && c.unitId) { const p = String(c.unitId).split("-"); if (p.length >= 2 && p[1]) id = p[1]; }
    return !id || id === "N/D" ? "" : String(id);
  }
  function chavesDoc(d) {
    if (!d) return [];
    const k = [d.contractId, d.tituloKey, d.titulo, d.customerId, d.saleId, d.realSaleId, d.contractNumber, d.saleCode];
    if (Array.isArray(d.contractKeys)) k.push(...d.contractKeys);
    if (Array.isArray(d.billIds)) k.push(...d.billIds);
    const u = chaveUnidade(d.costCenterId, d.unidade || d.unitName || d.unit);
    if (u) k.push(u);
    return [...new Set(k.map(normal).filter(Boolean))];
  }
  function chavesCliente(c) {
    if (!c) return [];
    const contrato = c.saleId || c.contractId || c.id;
    const titulo = c.saleCode || c.contractCode || c.titulo || c.codigo || (c.billIds && c.billIds[0]) || contrato;
    const k = [contrato, titulo, c.contractNumber, c.realSaleId, c.customerId, c.saleCode, c.saleId];
    if (Array.isArray(c.billIds)) k.push(...c.billIds);
    const u = chaveUnidade(ccDoCliente(c), c.unitName || c.unit || c.unidade);
    if (u) k.push(u);
    return [...new Set(k.map(normal).filter(Boolean))];
  }
  const semConstrucao = (stage) => SEM_CONSTRUCAO.has(String(stage || "").trim().toUpperCase());

  /** Índices: última vistoria (construction_checks) por chave, se tem construção, e vistoria aberta por chave. */
  function indices(checks, vistorias) {
    const ultima = {}, construcao = {}, aberta = {};
    (checks || []).forEach((c) => {
      if (!c || !String(c.stage || "").trim()) return;
      const d = dataIso(c.date || c.createdAt) || "1970-01-01";
      let ks = chavesDoc(c);
      if (!ks.length && c.contractId) ks = [String(c.contractId)];
      ks.forEach((k) => {
        if (!ultima[k] || d >= ultima[k]) { ultima[k] = d; construcao[k] = !semConstrucao(c.stage); }
      });
    });
    (vistorias || []).forEach((v) => {
      if (!v || v.isTest || !ABERTOS.has(String(v.status || ""))) return;
      chavesDoc(v).forEach((k) => { if (!aberta[k]) aberta[k] = v; });
    });
    return { ultima, construcao, aberta };
  }
  const maisRecente = (ks, mapa) => ks.map((k) => mapa[k]).filter(Boolean).sort().pop() || null;

  /** Situação do lote do cliente frente à regra. */
  function situacao(c, idx, regra, hoje) {
    const ks = chavesCliente(c);
    const r = regra || PADRAO;
    const atraso = Number(c.maxDaysDelay) || 0;
    const aberta = ks.map((k) => idx.aberta[k]).find(Boolean) || null;
    const ultima = maisRecente(ks, idx.ultima);
    const comConstrucao = ks.some((k) => idx.construcao[k]);
    const desdeUltima = ultima ? diasCorridos(ultima, hoje) : null;
    const recente = desdeUltima != null && desdeUltima < r.recorrenciaDias;
    return { chaves: ks, atraso, aberta, ultima, comConstrucao, recente, faltaParaGatilho: Math.max(0, r.gatilhoDias - atraso) };
  }

  /**
   * Quem entra no ciclo hoje.
   * clientes: vistoria_batimento do dia; pmp: { contractId: pmp3m }.
   * Devolve { gatilho: [...], breve: [...] } (cada item = { cliente, chaves, atraso, pmp, cc, cidade }).
   */
  // 13/12/2026: comConstrucaoLote(c) opcional (marcação manual / satélite, js/engenharia/construcao-regra.js).
  function avaliar({ clientes, idx, regra, hoje, pmp, comConstrucaoLote }) {
    const r = regra || PADRAO;
    const gatilho = [], breve = [];
    (clientes || []).forEach((c) => {
      if (!c || c.subjudice) return;
      const s = situacao(c, idx, r, hoje);
      if (s.comConstrucao || s.aberta || s.recente) return;
      if (typeof comConstrucaoLote === "function" && comConstrucaoLote(c)) return;
      const cc = ccDoCliente(c);
      const info = r.ccs[cc] || {};
      const contrato = String(c.saleId || c.contractId || c.id || "");
      const item = { cliente: c, chaves: s.chaves, atraso: s.atraso, pmp: pmp && pmp[contrato] != null ? Number(pmp[contrato]) : null, cc, cidade: String(info.cidade || "").toUpperCase(), empreendimento: info.empreendimento || "" };
      if (s.atraso >= r.gatilhoDias) gatilho.push(item);
      else if (s.atraso > 0 && s.faltaParaGatilho <= r.janelaDias && item.pmp != null && item.pmp >= r.pmpMinimo) breve.push(item);
    });
    const ord = (a, b) => b.atraso - a.atraso;
    return { gatilho: gatilho.sort(ord), breve: breve.sort(ord) };
  }

  /**
   * Decide o disparo. fila = { chave: "AAAA-MM-DD" desde quando o lote está no gatilho } (estado guardado pela rotina).
   * Dispara quando há loteMinimo no gatilho ou o mais antigo espera há esperaMaxDiasUteis.
   * Os "breve" vão junto só para as cidades que têm algum lote no gatilho.
   */
  function decidirDisparo({ gatilho, breve, fila, regra, hoje }) {
    const r = regra || PADRAO;
    const novaFila = {};
    gatilho.forEach((g) => { const k = g.chaves[0]; novaFila[k] = (fila && fila[k]) || dataIso(hoje); });
    const desde = Object.values(novaFila).sort()[0] || "";
    const espera = desde ? diasUteisRestantes(desde, hoje) : 0;
    const disparar = gatilho.length > 0 && (gatilho.length >= r.loteMinimo || espera >= r.esperaMaxDiasUteis);
    if (!disparar) return { disparar: false, itens: [], fila: novaFila, espera };
    const cidades = new Set(gatilho.map((g) => g.cidade));
    const extras = breve.filter((b) => cidades.has(b.cidade));
    return { disparar: true, itens: gatilho.map((g) => Object.assign({ motivo: "gatilho" }, g)).concat(extras.map((b) => Object.assign({ motivo: "breve" }, b))), fila: {}, espera };
  }

  /** Vistoriador da cidade (check_construction + const_cities); com mais de um, o que tem menos vistorias abertas. */
  function escolherVistoriador(cidade, usuarios, carga) {
    const c = String(cidade || "").trim().toUpperCase();
    if (!c) return null;
    const lista = (usuarios || []).filter((u) => u && u.check_construction && u.email
      && (!u.status || String(u.status).toUpperCase() !== "INATIVO")
      && Array.isArray(u.const_cities) && u.const_cities.some((x) => String(x).trim().toUpperCase() === c));
    if (!lista.length) return null;
    const k = (u) => (carga && carga[String(u.email).toLowerCase()]) || 0;
    lista.sort((a, b) => k(a) - k(b) || String(a.name || a.email).localeCompare(String(b.name || b.email), "pt-BR"));
    const u = lista[0];
    return { email: String(u.email).trim().toLowerCase(), nome: String(u.name || u.email) };
  }

  /** Cliente sem nada vencido (para dispensar a vistoria automática). */
  function emDia(cliente) {
    return !cliente || (Number(cliente.maxDaysDelay) || 0) <= 0 || (Number(cliente.billCount) || 0) <= 0;
  }

  /** Vistoria pedida por uma pessoa (recebe o aviso de realizada). */
  function pedidaPorPessoa(v) {
    if (!v || (v.app && v.app.origemAuto) || v.origem === "auto") return false;
    return !!(v.requestedByEmail || v.origem === "ficha");
  }

  return {
    COLECAO, DOC, PADRAO, lerRegra, dataIso, diasCorridos, prazoDe, diasUteisRestantes, etiquetaPrazo,
    chaveUnidade, ccDoCliente, chavesDoc, chavesCliente, semConstrucao, indices, situacao, avaliar,
    decidirDisparo, escolherVistoriador, emDia, pedidaPorPessoa
  };
});
