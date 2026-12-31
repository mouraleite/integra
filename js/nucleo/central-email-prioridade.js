/* 31/12/2026 (Israel): prioridade entre as réguas e intervalo mínimo entre comunicados de cobrança.
   - Intervalo: o cliente não recebe dois comunicados de cobrança (qualquer template para inadimplentes, enviado ao
     cliente) com menos de N dias entre eles (padrão 7). Teste e reenvio do administrador não entram.
   - Prioridade: lista ordenada dos templates de régua. Se no mesmo dia o cliente cai em mais de uma régua, vai só a
     de maior prioridade; as outras ficam adiadas.
   - Alcance: a régua adiada não se perde. Por até J dias depois do dia exato (padrão 10), ela ainda alcança o cliente
     que esteve bloqueado por outro comunicado recente (só ele: não manda para quem simplesmente passou do dia).
   Usado no navegador (central-email.js, aba Réguas), no servidor (central-email-enviar.js) e nos testes. */
(function (raiz) {
  const PADRAO = { intervaloMinimoDias: 7, janelaAlcanceDias: 10 };
  const CHAVE_CONFIG = "config/central_email_regua"; // configuracoes (DadosNucleo.lerConfig("central_email_regua"))

  function inteiro(v, min, max, padrao) {
    const n = Math.round(Number(v));
    return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : padrao;
  }

  /** Config salva → valores válidos (sem config: padrão). */
  function config(v) {
    const o = v && typeof v === "object" ? v : {};
    return {
      intervaloMinimoDias: inteiro(o.intervaloMinimoDias, 0, 60, PADRAO.intervaloMinimoDias),
      janelaAlcanceDias: inteiro(o.janelaAlcanceDias, 0, 30, PADRAO.janelaAlcanceDias),
      ordem: Array.isArray(o.ordem) ? o.ordem.map(String).filter(Boolean).slice(0, 200) : [],
      atualizadoPor: o.atualizadoPor ? String(o.atualizadoPor) : "",
      atualizadoEm: o.atualizadoEm ? String(o.atualizadoEm) : ""
    };
  }

  function diasEntre(a, b) {
    const da = Date.parse(String(a).slice(0, 10) + "T12:00:00Z"), db = Date.parse(String(b).slice(0, 10) + "T12:00:00Z");
    if (!Number.isFinite(da) || !Number.isFinite(db)) return Infinity;
    return Math.round((db - da) / 864e5);
  }

  function semAcento(s) {
    return String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  }

  /** Peso padrão (sem ordem salva): notificação extrajudicial, depois jurídico, depois o resto; dentro, mais dias primeiro. */
  function pesoPadrao(t) {
    const n = semAcento(t && t.nome);
    return /\bnex\b|notificacao extrajudicial/.test(n) ? 0 : /judicial|juridico/.test(n) ? 1 : 2;
  }

  /** Templates em ordem de prioridade: primeiro os da ordem salva, depois os novos pela regra padrão. */
  function ordenar(templates, ordem) {
    const pos = {};
    (ordem || []).forEach((id, i) => { if (!(String(id) in pos)) pos[String(id)] = i; });
    const dias = (t) => Number(t && t.diasVencido) || 0;
    return (templates || []).slice().sort((a, b) => {
      const pa = String(a.id) in pos ? pos[String(a.id)] : Infinity;
      const pb = String(b.id) in pos ? pos[String(b.id)] : Infinity;
      if (pa !== pb) return pa - pb;
      if (pesoPadrao(a) !== pesoPadrao(b)) return pesoPadrao(a) - pesoPadrao(b);
      if (dias(a) !== dias(b)) return dias(b) - dias(a);
      return String(a.nome || "").localeCompare(String(b.nome || ""));
    });
  }

  /** Último dia (ISO) de comunicado de cobrança no histórico do cliente, até hoje; "" se não houver. */
  function ultimoDia(hist, hoje) {
    let u = "";
    (hist || []).forEach((h) => {
      const d = String((h && h.dia) || "").slice(0, 10);
      if (d && (!hoje || d <= hoje) && d > u) u = d;
    });
    return u;
  }

  /** O cliente recebeu comunicado de cobrança há menos de `intervalo` dias (hoje conta). */
  function bloqueadoPorIntervalo(hist, hoje, intervalo) {
    if (!(Number(intervalo) > 0)) return false;
    const u = ultimoDia(hist, hoje);
    return !!u && diasEntre(u, hoje) < Number(intervalo);
  }

  /** Alcance de régua adiada: atraso passou do dia exato há no máximo `janela` dias e o cliente teve comunicado de
      outro template recente (dentro de intervalo + janela), ou seja, esteve bloqueado. */
  function alcancaAdiado(t, atraso, hist, hoje, cfg) {
    const c = config(cfg);
    const alvo = Number(t && t.diasVencido);
    const a = Number(atraso);
    if (!Number.isFinite(alvo) || !Number.isFinite(a) || !(c.janelaAlcanceDias > 0)) return false;
    if (!(a > alvo && a <= alvo + c.janelaAlcanceDias)) return false;
    const limite = c.intervaloMinimoDias + c.janelaAlcanceDias;
    const recente = (h) => h && diasEntre(h.dia, hoje) >= 0 && diasEntre(h.dia, hoje) <= limite;
    // Já recebeu este mesmo template no período: não era adiado, não repete.
    if ((hist || []).some((h) => recente(h) && String(h.templateId) === String(t.id))) return false;
    return (hist || []).some((h) => recente(h) && String(h.templateId) !== String(t.id));
  }

  /** pares: [{ t, c, ... }]; chave(par) = cliente. historico: { chave: [{ templateId, dia }] }.
      Devolve { enviar, adiados: [{ par, motivo: "intervalo" | "prioridade" }] }. */
  function escolher(pares, opts) {
    const o = opts || {};
    const cfg = config(o.config);
    const chave = o.chave || ((p) => String(p && p.c && p.c.customerId));
    const hist = o.historico || {};
    const pos = {};
    ordenar((pares || []).map((p) => p.t).filter((t, i, arr) => arr.findIndex((x) => String(x.id) === String(t.id)) === i), cfg.ordem)
      .forEach((t, i) => { pos[String(t.id)] = i; });
    const ordenados = (pares || []).map((p, i) => ({ p, i })).sort((a, b) => (pos[String(a.p.t.id)] - pos[String(b.p.t.id)]) || (a.i - b.i));
    const enviar = [], adiados = [], vistos = new Set();
    ordenados.forEach(({ p }) => {
      const k = chave(p);
      if (bloqueadoPorIntervalo(hist[k], o.hoje, cfg.intervaloMinimoDias)) { adiados.push({ par: p, motivo: "intervalo" }); return; }
      if (vistos.has(k)) { adiados.push({ par: p, motivo: "prioridade" }); return; }
      vistos.add(k);
      enviar.push(p);
    });
    return { enviar, adiados };
  }

  /** Clientes com 2 comunicados de cobrança a menos de `intervalo` dias, nos envios dados ([{ customerId, dia }]). */
  function clientesComConflito(envios, intervalo) {
    const por = {};
    (envios || []).forEach((v) => { if (v && v.customerId && v.dia) (por[String(v.customerId)] = por[String(v.customerId)] || []).push(String(v.dia).slice(0, 10)); });
    let n = 0;
    Object.values(por).forEach((dias) => {
      dias.sort();
      for (let i = 1; i < dias.length; i++) if (diasEntre(dias[i - 1], dias[i]) < Number(intervalo)) { n++; break; }
    });
    return n;
  }

  const api = { PADRAO, CHAVE_CONFIG, config, diasEntre, pesoPadrao, ordenar, ultimoDia, bloqueadoPorIntervalo, alcancaAdiado, escolher, clientesComConflito };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (raiz) raiz.CentralEmailPrioridade = api;
})(typeof window !== "undefined" ? window : null);
