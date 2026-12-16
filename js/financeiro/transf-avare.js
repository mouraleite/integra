/* Transferência Avaré x MLDU (Fluxo de caixa diário).
   Conta da parceria de Avaré paga pela conta da MLDU (final 1-6): a conta da fase devolve a soma dos centros da fase.
   Fase 1: 13700, 13701, 13800, 13801 → devolve a conta final 6-6. Fase 2: 13900, 13901, 14000, 14001 → final 6-2.
   Só entra título com o centro do parceiro da fase no rateio (13701/13801 ou 13901/14001): sem ele não há transferência.
   A conferência casa cada transferência (saída na conta da fase com entrada de mesmo valor na 1-6, no mesmo dia)
   com um título, com títulos do mesmo dia ou com tudo o que estava em aberto até ela, com tolerância de arredondamento.
   Passados 2 dias úteis sem acerto, a Analista de Pagadoria I recebe o pop-up. No último dia útil do mês tudo deve fechar. */
(function (root) {
  "use strict";

  const FASES = [
    { id: "f1", nome: "Fase 1", ccs: ["13700", "13701", "13800", "13801"], parceiro: ["13701", "13801"], rotuloConta: "6-6" },
    { id: "f2", nome: "Fase 2", ccs: ["13900", "13901", "14000", "14001"], parceiro: ["13901", "14001"], rotuloConta: "6-2" }
  ];
  const PADRAO = {
    empresa: "1",
    contaMldu: "99391-6",
    contas: { f1: "99466-6", f2: "98746-2" },
    tolerancia: 1,
    prazo: 2
  };

  const txt = (v) => (v == null || typeof v === "object") ? "" : String(v).trim();
  const dig = (v) => String(v || "").replace(/\D/g, "").replace(/^0+/, "");
  const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

  function conf(c) {
    const o = c && typeof c === "object" ? c : {};
    const tol = Number(o.tolerancia);
    const prazo = Number(o.prazo);
    return {
      empresa: txt(o.empresa) || PADRAO.empresa,
      contaMldu: txt(o.contaMldu) || PADRAO.contaMldu,
      contas: {
        f1: txt(o.contas && o.contas.f1) || PADRAO.contas.f1,
        f2: txt(o.contas && o.contas.f2) || PADRAO.contas.f2
      },
      tolerancia: Number.isFinite(tol) && tol >= 0 && tol <= 50 ? tol : PADRAO.tolerancia,
      prazo: Number.isFinite(prazo) && prazo >= 0 && prazo <= 10 ? Math.round(prazo) : PADRAO.prazo
    };
  }

  function naConta(m, numero) {
    const a = dig(m && m.accountNumber);
    const b = dig(numero);
    return !!a && !!b && a === b;
  }

  /** E = entrada, S = saída. O valor do Sienge vem positivo, com o tipo da operação. */
  function tipoMov(m) {
    const t = txt(m.bankMovementOperationType || m.operationType).toUpperCase();
    if (t === "S" || t === "D" || /DEBIT|SAIDA/.test(t)) return "S";
    if (t === "E" || t === "C" || /CREDIT|ENTRADA/.test(t)) return "E";
    return (Number(m.bankMovementAmount) || 0) < 0 ? "S" : "E";
  }

  function reapropriacao(m) {
    const conta = txt(m.accountNumber).toUpperCase();
    const hist = txt(m.bankMovementHistoricName).toUpperCase();
    return conta === "REAPROPFIN" || /REAPROP|ABATIMENTO\s+(DE\s+)?ADIANT/.test(hist);
  }

  function cats(m) {
    return Array.isArray(m && m.financialCategories) ? m.financialCategories.filter(Boolean) : [];
  }

  /** Mesma regra do FluxoCaixaApp.categoryShareEntries: percentuais normalizados pela soma (fração ou %). */
  function partes(lista) {
    const merged = new Map();
    lista.forEach((fc) => {
      const cat = txt(fc.financialCategoryId);
      const cc = txt(fc.costCenterId);
      if (!cat && !cc) return;
      const k = cat + "|" + cc;
      const rate = Number(fc.financialCategoryRate);
      const pts = Number.isFinite(rate) && rate > 0 ? rate : 0;
      const prev = merged.get(k);
      if (prev) prev.pts += pts;
      else merged.set(k, { fc, pts });
    });
    const arr = [...merged.values()];
    const soma = arr.reduce((s, e) => s + e.pts, 0);
    if (!arr.length) return [];
    if (!(soma > 0)) return arr.map((e) => ({ fc: e.fc, share: 1 / arr.length }));
    return arr.map((e) => ({ fc: e.fc, share: e.pts / soma }));
  }

  function diaUtilFn(opts) {
    if (opts && typeof opts.ehUtil === "function") return opts.ehUtil;
    return (iso) => {
      if (typeof root.isBusinessDayIso === "function") return root.isBusinessDayIso(iso);
      const d = new Date(iso + "T12:00:00");
      return d.getDay() !== 0 && d.getDay() !== 6;
    };
  }

  function somaDias(iso, n) {
    const d = new Date(iso + "T12:00:00");
    d.setDate(d.getDate() + n);
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }

  /** Dias úteis depois de "de" até "ate" (inclusive). */
  function diasUteisEntre(de, ate, ehUtil) {
    let n = 0;
    let d = de;
    for (let i = 0; i < 400 && d < ate; i++) {
      d = somaDias(d, 1);
      if (ehUtil(d)) n++;
    }
    return n;
  }

  function ultimoDiaUtilDoMes(iso, ehUtil) {
    const [y, m] = iso.split("-").map(Number);
    const fim = new Date(y, m, 0);
    let d = fim.getFullYear() + "-" + String(fim.getMonth() + 1).padStart(2, "0") + "-" + String(fim.getDate()).padStart(2, "0");
    for (let i = 0; i < 10 && !ehUtil(d); i++) d = somaDias(d, -1);
    return d;
  }

  /** Títulos pagos pela 1-6 com fatia na fase. Estorno (entrada do contas a pagar) abate o mesmo título no mesmo dia. */
  function pagamentos(movs, fase, c) {
    const grupos = new Map();
    const semParceiro = new Map();
    movs.forEach((m, idx) => {
      if (!naConta(m, c.contaMldu) || reapropriacao(m)) return;
      const lista = cats(m);
      if (!lista.length) return;
      const orig = txt(m.bankMovementOriginId).toUpperCase();
      if (/^CR/.test(orig)) return;
      const valor = Math.abs(Number(m.bankMovementAmount) || 0);
      if (!(valor > 0.004)) return;
      let fatia = 0;
      const porCc = {};
      const planos = [];
      partes(lista).forEach(({ fc, share }) => {
        const cc = txt(fc.costCenterId);
        if (fase.ccs.indexOf(cc) < 0) return;
        const v = valor * share;
        fatia += v;
        porCc[cc] = (porCc[cc] || 0) + v;
        const nome = txt(fc.financialCategoryName) || txt(fc.financialCategoryId);
        if (nome && planos.indexOf(nome) < 0) planos.push(nome);
      });
      if (!(fatia > 0.004)) return;
      const sinal = tipoMov(m) === "S" ? 1 : -1;
      const data = txt(m.bankMovementDate).slice(0, 10);
      const titulo = txt(m.billId);
      const k = data + "|" + (titulo || "mov" + idx);
      const comParceiro = Object.keys(porCc).some((cc) => fase.parceiro.indexOf(cc) >= 0);
      const alvo = comParceiro ? grupos : semParceiro;
      const g = alvo.get(k) || {
        id: fase.id + "-" + k,
        fase: fase.id,
        data,
        titulo,
        doc: [txt(m.documentIdentificationId), txt(m.documentNumber)].filter(Boolean).join(" "),
        credor: txt(m.creditorName),
        planos: [],
        porCc: {},
        valorMov: 0,
        valor: 0
      };
      g.valor += sinal * fatia;
      g.valorMov += sinal * valor;
      Object.keys(porCc).forEach((cc) => { g.porCc[cc] = (g.porCc[cc] || 0) + sinal * porCc[cc]; });
      planos.forEach((p) => { if (g.planos.indexOf(p) < 0) g.planos.push(p); });
      if (!g.credor) g.credor = txt(m.creditorName);
      alvo.set(k, g);
    });
    // Um estorno sem o centro do parceiro abate o título que tem o centro do parceiro (mesmo título, mesmo dia).
    semParceiro.forEach((g, k) => {
      if (g.valor < 0 && grupos.has(k)) {
        const alvo = grupos.get(k);
        alvo.valor += g.valor;
        semParceiro.delete(k);
      }
    });
    const limpar = (lista) => lista
      .map((g) => Object.assign(g, { valor: r2(g.valor), valorMov: r2(g.valorMov) }))
      .filter((g) => Math.abs(g.valor) > 0.004)
      .sort((a, b) => a.data.localeCompare(b.data) || String(a.titulo).localeCompare(String(b.titulo)));
    return { itens: limpar([...grupos.values()]), semParceiro: limpar([...semParceiro.values()]).filter((g) => g.valor > 0) };
  }

  /** Transferência: saída sem plano na conta da fase com entrada sem plano de mesmo valor na 1-6, no mesmo dia. */
  function transferencias(movs, fase, c) {
    const conta = c.contas[fase.id];
    const entradas = movs.filter((m) => naConta(m, c.contaMldu) && !cats(m).length && tipoMov(m) === "E");
    const usadas = new Set();
    const out = [];
    movs.forEach((m, idx) => {
      if (!naConta(m, conta) || cats(m).length || tipoMov(m) !== "S") return;
      const v = Math.abs(Number(m.bankMovementAmount) || 0);
      const data = txt(m.bankMovementDate).slice(0, 10);
      if (!(v > 0.004) || !data) return;
      const par = entradas.findIndex((e, i) => !usadas.has(i) && txt(e.bankMovementDate).slice(0, 10) === data
        && Math.abs(Math.abs(Number(e.bankMovementAmount) || 0) - v) < 0.005);
      if (par < 0) return;
      usadas.add(par);
      out.push({ id: fase.id + "-t" + idx, data, valor: r2(v), hist: txt(m.bankMovementHistoricName) });
    });
    return out.sort((a, b) => a.data.localeCompare(b.data) || a.valor - b.valor);
  }

  /** Subconjunto (até 4 títulos) cuja soma bate com o valor. Exato primeiro, depois dentro da tolerância. */
  function subconjunto(lista, alvo, tol) {
    const n = lista.length;
    if (n < 2 || n > 30) return null;
    let melhor = null;
    const tenta = (idxs) => {
      const s = idxs.reduce((a, i) => a + lista[i].valor, 0);
      const d = Math.abs(s - alvo);
      if (d <= tol + 1e-9 && (!melhor || d < melhor.d - 1e-9)) melhor = { idxs: idxs.slice(), d };
    };
    for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) {
      tenta([a, b]);
      if (n <= 20) for (let c2 = b + 1; c2 < n; c2++) {
        tenta([a, b, c2]);
        if (n <= 12) for (let d = c2 + 1; d < n; d++) tenta([a, b, c2, d]);
      }
    }
    return melhor ? melhor.idxs.map((i) => lista[i]) : null;
  }

  function casar(itens, transf, tol) {
    const abertos = () => itens.filter((i) => !i.transf && i.valor > 0);
    const outras = [];
    // Primeiro tudo exato (1 título, o dia inteiro, parte do dia, tudo em aberto); só depois com a tolerância.
    const procurar = (cand, valor, t) => {
      const perto = cand.filter((i) => Math.abs(i.valor - valor) <= t + 1e-9)
        .sort((a, b) => Math.abs(a.valor - valor) - Math.abs(b.valor - valor) || a.data.localeCompare(b.data));
      if (perto.length) return [perto[0]];
      const dias = [...new Set(cand.map((i) => i.data))].sort();
      for (const d of dias) {
        const doDia = cand.filter((i) => i.data === d);
        const soma = doDia.reduce((s, i) => s + i.valor, 0);
        if (doDia.length > 1 && Math.abs(soma - valor) <= t + 1e-9) return doDia;
      }
      for (const d of dias.slice().reverse()) {
        const sub = subconjunto(cand.filter((i) => i.data === d), valor, t);
        if (sub) return sub;
      }
      if (cand.length > 1) {
        const soma = cand.reduce((s, i) => s + i.valor, 0);
        if (Math.abs(soma - valor) <= t + 1e-9) return cand;
      }
      return null;
    };
    transf.forEach((t) => {
      const cand = abertos().filter((i) => i.data <= t.data);
      const hit = procurar(cand, t.valor, 0.005) || procurar(cand, t.valor, tol);
      if (!hit) { outras.push(t); return; }
      const soma = hit.reduce((s, i) => s + i.valor, 0);
      t.itens = hit.map((i) => i.id);
      t.diferenca = r2(t.valor - soma);
      hit.forEach((i) => { i.transf = t; });
    });
    return outras;
  }

  const PESO = { atrasado: 4, fechar_hoje: 3, aguardando: 2, fechado: 1 };
  const ROTULO = { atrasado: "Atrasado", fechar_hoje: "Fechar hoje", aguardando: "Aguardando", fechado: "Fechado" };

  function situacao(item, hoje, c, ehUtil) {
    if (item.transf) return "fechado";
    const uteis = diasUteisEntre(item.data, hoje, ehUtil);
    item.diasUteis = uteis;
    if (uteis > c.prazo || item.data.slice(0, 7) < hoje.slice(0, 7)) return "atrasado";
    if (hoje === ultimoDiaUtilDoMes(hoje, ehUtil)) return "fechar_hoje";
    return "aguardando";
  }

  /**
   * movs: movimentos de caixa e banco da empresa (Sienge). opts: { hoje, ehUtil, conf }.
   * Devolve, por fase: itens (títulos a devolver, com transf e situacao), transferências, outras (sem título),
   * semParceiro (títulos sem o centro do parceiro: não precisam de transferência) e dias (resumo por data).
   */
  function montar(movs, opts) {
    const o = opts || {};
    const c = conf(o.conf);
    const hoje = o.hoje || new Date().toISOString().slice(0, 10);
    const ehUtil = diaUtilFn(o);
    const lista = Array.isArray(movs) ? movs : [];
    const fases = FASES.map((fase) => {
      const p = pagamentos(lista, fase, c);
      const transf = transferencias(lista, fase, c);
      const outras = casar(p.itens, transf, c.tolerancia);
      p.itens.forEach((i) => { i.situacao = i.valor > 0 ? situacao(i, hoje, c, ehUtil) : "fechado"; });
      const porDia = new Map();
      p.itens.forEach((i) => {
        const d = porDia.get(i.data) || { data: i.data, fase: fase.id, itens: [], valor: 0, devolvido: 0, aberto: 0, situacao: "fechado", transf: [] };
        d.itens.push(i);
        d.valor += i.valor;
        if (i.transf) {
          d.devolvido += i.valor;
          if (d.transf.indexOf(i.transf) < 0) d.transf.push(i.transf);
        } else if (i.valor > 0) d.aberto += i.valor;
        if (PESO[i.situacao] > PESO[d.situacao]) d.situacao = i.situacao;
        porDia.set(i.data, d);
      });
      const dias = [...porDia.values()].map((d) => Object.assign(d, { valor: r2(d.valor), devolvido: r2(d.devolvido), aberto: r2(d.aberto) }))
        .sort((a, b) => a.data.localeCompare(b.data));
      return {
        id: fase.id,
        nome: fase.nome,
        ccs: fase.ccs,
        parceiro: fase.parceiro,
        rotuloConta: fase.rotuloConta,
        conta: c.contas[fase.id],
        itens: p.itens,
        semParceiro: p.semParceiro,
        transf,
        outras,
        dias
      };
    });
    return { conf: c, hoje, fases };
  }

  /** Títulos em aberto que pedem aviso: atrasados e, no último dia útil, os do mês. */
  function pendentes(r) {
    const out = [];
    (r && r.fases || []).forEach((f) => f.itens.forEach((i) => {
      if (i.situacao === "atrasado" || i.situacao === "fechar_hoje") out.push(Object.assign({ faseNome: f.nome, conta: f.conta, rotuloConta: f.rotuloConta }, i));
    }));
    return out.sort((a, b) => a.data.localeCompare(b.data));
  }

  const Core = { FASES, PADRAO, conf, montar, pendentes, diasUteisEntre, ultimoDiaUtilDoMes, ROTULO, PESO, _casar: casar, _partes: partes };
  root.TransfAvareCore = Core;
  if (typeof module !== "undefined" && module.exports) module.exports = Core;
})(typeof window !== "undefined" ? window : globalThis);

/* ---------- Tela (aba do Fluxo de caixa diário) e pop-up ---------- */
(function () {
  "use strict";
  if (typeof window === "undefined" || typeof document === "undefined") return;
  const Core = window.TransfAvareCore;
  const CHAVE_CONF = "caixa_transf_avare";
  const esc = (v) => String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const money = (n) => (Number(n) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  const br = (iso) => { const s = String(iso || ""); return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(8, 10) + "/" + s.slice(5, 7) + "/" + s.slice(0, 4) : "—"; };
  const pad = (n) => String(n).padStart(2, "0");
  const isoDe = (d) => d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  const hojeIso = () => (typeof window.localDateStr === "function" ? window.localDateStr(new Date()) : isoDe(new Date()));
  const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
  const nomeMes = (ym) => MESES[Number(ym.slice(5, 7)) - 1] + "/" + ym.slice(0, 4);

  async function lerConf() {
    try {
      if (window.DadosNucleo && typeof window.DadosNucleo.lerConfiguracao === "function") {
        const v = await window.DadosNucleo.lerConfiguracao(CHAVE_CONF);
        return Core.conf(v);
      }
    } catch (e) {
      console.warn("[Transferência Avaré] configuração", e);
    }
    return Core.conf(null);
  }

  /** Movimentos da empresa 1 do 1º dia do mês anterior ao escolhido até 20 dias depois do fim dele (nunca depois de hoje). */
  async function lerMovimentos(ym, c) {
    if (!window.SiengeApiService || typeof window.SiengeApiService.getBankMovements !== "function") {
      throw new Error("Consulta ao Sienge indisponível.");
    }
    const [y, m] = ym.split("-").map(Number);
    const ini = isoDe(new Date(y, m - 2, 1));
    const fimMes = new Date(y, m, 0);
    fimMes.setDate(fimMes.getDate() + 20);
    const hoje = hojeIso();
    const fim = isoDe(fimMes) < hoje ? isoDe(fimMes) : hoje;
    const movs = await window.SiengeApiService.getBankMovements(ini, fim, { selectionType: "M", companyId: c.empresa });
    return Array.isArray(movs) ? movs : [];
  }

  const App = {
    ym: "",
    fase: "todas",
    conf: null,
    res: null,
    carregando: false,
    erro: "",
    aberto: {},
    confAberta: false,
    verSem: false,
    _token: 0,

    mes() {
      return this.ym || hojeIso().slice(0, 7);
    },

    root() {
      return document.getElementById("txav-root");
    },

    atualizar() {
      const el = this.root();
      if (!el) return;
      el.innerHTML = this.html();
      if (window.lucide && typeof window.lucide.createIcons === "function") window.lucide.createIcons();
    },

    async carregar(forcar) {
      if (this.carregando || (this.res && !forcar && this.res._ym === this.mes())) { this.atualizar(); return; }
      const token = ++this._token;
      this.carregando = true;
      this.erro = "";
      this.atualizar();
      try {
        const c = await lerConf();
        const movs = await lerMovimentos(this.mes(), c);
        if (token !== this._token) return;
        this.conf = c;
        this.res = Core.montar(movs, { conf: c, hoje: hojeIso() });
        this.res._ym = this.mes();
      } catch (e) {
        if (token !== this._token) return;
        this.erro = "Não foi possível ler os movimentos do Sienge: " + (e && e.message ? e.message : e);
      } finally {
        if (token === this._token) {
          this.carregando = false;
          this.atualizar();
        }
      }
    },

    setMes(ym) {
      if (!/^\d{4}-\d{2}$/.test(String(ym || ""))) return;
      this.ym = ym;
      this.aberto = {};
      this.carregar(true);
    },

    setFase(f) {
      this.fase = ["f1", "f2"].indexOf(f) >= 0 ? f : "todas";
      this.atualizar();
    },

    toggleDia(k) {
      this.aberto[k] = !this.aberto[k];
      this.atualizar();
    },

    toggleSem() {
      this.verSem = !this.verSem;
      this.atualizar();
    },

    fasesVisiveis() {
      const lista = (this.res && this.res.fases) || [];
      return this.fase === "todas" ? lista : lista.filter((f) => f.id === this.fase);
    },

    chip(sit) {
      const cores = {
        fechado: "background:#e7f6ee;color:#105436;",
        aguardando: "background:#fef9c3;color:#854d0e;",
        fechar_hoje: "background:#ffedd5;color:#9a3412;",
        atrasado: "background:#fee2e2;color:#b91c1c;"
      };
      return `<span style="display:inline-block;font-size:.7rem;font-weight:700;border-radius:999px;padding:2px 9px;white-space:nowrap;${cores[sit] || ""}">${esc(Core.ROTULO[sit] || sit)}</span>`;
    },

    mesesOpcoes() {
      const atual = hojeIso().slice(0, 7);
      const out = [];
      const [y, m] = atual.split("-").map(Number);
      for (let i = 0; i < 12; i++) {
        const d = new Date(y, m - 1 - i, 1);
        out.push(d.getFullYear() + "-" + pad(d.getMonth() + 1));
      }
      return out;
    },

    html() {
      const ym = this.mes();
      const meses = this.mesesOpcoes().map((v) => `<option value="${v}" ${v === ym ? "selected" : ""}>${esc(nomeMes(v))}</option>`).join("");
      const fases = [["todas", "Ambas"], ["f1", "Fase 1"], ["f2", "Fase 2"]].map(([id, nome]) =>
        `<button type="button" class="cxd-radar-mes${this.fase === id ? " is-on" : ""}" onclick="TransfAvareApp.setFase('${id}')">${nome}</button>`).join("");
      const admin = typeof window.crmAdministradorReal === "function" && window.crmAdministradorReal();
      const c = this.conf || Core.conf(null);
      const topo = `<div style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin:0 0 10px;">
          <select onchange="TransfAvareApp.setMes(this.value)" style="height:34px;border:1px solid #cbd5e1;border-radius:8px;padding:0 10px;font-weight:600;">${meses}</select>
          <div class="cxd-radar-meses" style="margin:0;">${fases}</div>
          <button type="button" class="btn btn-outline btn-sm" style="height:34px;" onclick="TransfAvareApp.carregar(true)" ${this.carregando ? "disabled" : ""}><i data-lucide="refresh-cw"></i> Atualizar</button>
          ${admin ? `<button type="button" class="btn btn-outline btn-sm" style="height:34px;" title="Contas e tolerância" onclick="TransfAvareApp.abrirConf()"><i data-lucide="settings"></i></button>` : ""}
        </div>
        <p class="cxd-radar-nota">Contas da parceria de Avaré pagas pela conta ${esc(c.contaMldu)} (final 1-6) e devolvidas pela conta da fase: Fase 1 pela ${esc(c.contas.f1)} (final 6-6), centros 13700, 13701, 13800 e 13801; Fase 2 pela ${esc(c.contas.f2)} (final 6-2), centros 13900, 13901, 14000 e 14001. Só entra título com o centro do parceiro no rateio. Fecha com diferença de até ${money(c.tolerancia)}. Passados ${c.prazo} dias úteis sem a transferência, fica atrasado. No último dia útil do mês tudo deve estar fechado.</p>`;
      if (this.carregando) return topo + `<p style="color:#64748b;">Lendo os movimentos de caixa e banco no Sienge…</p>` + this.confHtml();
      if (this.erro) return topo + `<div style="padding:10px;background:#fff7ed;color:#9a3412;border-radius:8px;font-size:.82rem;">${esc(this.erro)}</div>` + this.confHtml();
      if (!this.res) return topo + this.confHtml();
      return topo + this.fasesVisiveis().map((f) => this.faseHtml(f, ym)).join("") + this.confHtml();
    },

    faseHtml(f, ym) {
      const doMes = f.dias.filter((d) => d.data.slice(0, 7) === ym);
      const antigos = f.dias.filter((d) => d.data.slice(0, 7) < ym && d.aberto > 0.004);
      const dias = antigos.concat(doMes);
      const pago = doMes.reduce((s, d) => s + d.valor, 0);
      const devolvido = doMes.reduce((s, d) => s + d.devolvido, 0);
      const aberto = dias.reduce((s, d) => s + d.aberto, 0);
      const atrasados = f.itens.filter((i) => i.situacao === "atrasado" && (i.data.slice(0, 7) === ym || i.data.slice(0, 7) < ym)).length;
      const card = (rot, val, cor) => `<div class="cxd-radar-card"><span>${rot}</span><strong style="${cor || ""}">${val}</strong></div>`;
      const linhas = dias.map((d) => {
        const k = f.id + d.data;
        const tr = d.transf.length
          ? d.transf.map((t) => `${br(t.data)} · ${money(t.valor)}${Math.abs(t.diferenca || 0) > 0.004 ? ` <span class="cxd-muted">(dif. ${money(t.diferenca)})</span>` : ""}`).join("<br>")
          : `<span class="cxd-muted">—</span>`;
        const det = this.aberto[k] ? `<tr><td colspan="6" style="background:#f8fafc;padding:8px 12px;">${this.itensHtml(d.itens)}</td></tr>` : "";
        return `<tr style="cursor:pointer;" onclick="TransfAvareApp.toggleDia('${k}')">
            <td>${br(d.data)} <span class="cxd-muted">· ${d.itens.length} título(s)</span></td>
            <td class="cxd-num">${money(d.valor)}</td>
            <td>${tr}</td>
            <td class="cxd-num">${money(d.devolvido)}</td>
            <td class="cxd-num" style="${d.aberto > 0.004 ? "color:#b91c1c;font-weight:700;" : ""}">${money(d.aberto)}</td>
            <td>${this.chip(d.situacao)}</td>
          </tr>${det}`;
      }).join("");
      const outras = f.outras.filter((t) => t.data.slice(0, 7) === ym);
      const semP = f.semParceiro.filter((i) => i.data.slice(0, 7) === ym);
      return `<section style="margin:0 0 22px;">
        <h3 style="margin:6px 0 8px;color:#105436;font-size:1rem;">${esc(f.nome)} · conta ${esc(f.conta)} (final ${esc(f.rotuloConta)}) → ${esc((this.conf || Core.conf(null)).contaMldu)}</h3>
        <div class="cxd-radar-cards">
          ${card("Pago pela 1-6 no mês", money(pago))}
          ${card("Devolvido", money(devolvido), "color:#105436;")}
          ${card("Em aberto", money(aberto), aberto > 0.004 ? "color:#b91c1c;" : "")}
          ${card("Títulos atrasados", String(atrasados), atrasados ? "color:#b91c1c;" : "")}
        </div>
        ${dias.length ? `<div class="cxd-wrap"><table class="cc-table">
          <thead><tr><th>Pagamento</th><th class="cxd-num">A devolver</th><th>Transferência</th><th class="cxd-num">Devolvido</th><th class="cxd-num">Em aberto</th><th>Situação</th></tr></thead>
          <tbody>${linhas}</tbody>
        </table></div>` : `<p class="cxd-muted" style="margin:4px 0;">Nenhum pagamento com o centro do parceiro neste mês.</p>`}
        ${outras.length ? `<p style="margin:10px 0 4px;font-size:.8rem;color:#475569;"><b>Transferências da ${esc(f.conta)} para a 1-6 sem título correspondente</b> (repasse ou acerto de outro tipo; confira):</p>
          <p style="margin:0;font-size:.8rem;color:#64748b;">${outras.map((t) => `${br(t.data)} · ${money(t.valor)}`).join(" &nbsp;|&nbsp; ")}</p>` : ""}
        ${semP.length ? `<p style="margin:10px 0 0;font-size:.8rem;"><button type="button" class="cxd-abre" style="padding:0;" onclick="TransfAvareApp.toggleSem()">${this.verSem ? "Esconder" : "Ver"} ${semP.length} título(s) só no centro base, sem o centro do parceiro (não precisam de transferência)</button></p>
          ${this.verSem ? `<div style="margin-top:6px;">${this.itensHtml(semP, true)}</div>` : ""}` : ""}
      </section>`;
    },

    itensHtml(itens, semSituacao) {
      return `<table class="cc-table" style="margin:0;">
        <thead><tr><th>Pagamento</th><th>Título</th><th>Credor</th><th>Plano financeiro</th><th>Centros</th><th class="cxd-num">Valor pago</th><th class="cxd-num">Fatia da fase</th>${semSituacao ? "" : "<th>Transferência</th><th>Situação</th>"}</tr></thead>
        <tbody>${itens.map((i) => `<tr>
          <td>${br(i.data)}</td>
          <td>${esc(i.titulo || "—")}${i.doc ? ` <span class="cxd-muted">${esc(i.doc)}</span>` : ""}</td>
          <td>${esc(i.credor || "—")}</td>
          <td style="white-space:normal;">${esc(i.planos.join(", ") || "—")}</td>
          <td>${esc(Object.keys(i.porCc).sort().join(", "))}</td>
          <td class="cxd-num">${money(i.valorMov)}</td>
          <td class="cxd-num">${money(i.valor)}</td>
          ${semSituacao ? "" : `<td>${i.transf ? `${br(i.transf.data)} · ${money(i.transf.valor)}${(i.transf.itens || []).length > 1 ? ` <span class="cxd-muted">(${i.transf.itens.length} títulos)</span>` : ""}` : `<span class="cxd-muted">—</span>`}</td>
          <td>${this.chip(i.situacao)}${!i.transf && i.diasUteis != null ? ` <span class="cxd-muted">${i.diasUteis} dia(s) útil(eis)</span>` : ""}</td>`}
        </tr>`).join("")}</tbody>
      </table>`;
    },

    abrirConf() {
      this.confAberta = true;
      this.atualizar();
    },

    fecharConf() {
      this.confAberta = false;
      this.atualizar();
    },

    confHtml() {
      if (!this.confAberta) return "";
      const c = this.conf || Core.conf(null);
      const campo = (id, rot, val, dica) => `<label style="display:block;margin-bottom:12px;font-size:.74rem;font-weight:700;color:#334155;">${rot}
          <input id="${id}" value="${esc(val)}" style="display:block;width:100%;height:36px;margin-top:4px;border:1px solid #cbd5e1;border-radius:8px;padding:0 10px;font-size:.9rem;box-sizing:border-box;">
          ${dica ? `<small style="display:block;margin-top:2px;font-weight:600;color:#64748b;">${dica}</small>` : ""}</label>`;
      return `<div style="position:fixed;inset:0;background:rgba(15,23,42,.45);z-index:80;display:flex;align-items:center;justify-content:center;padding:16px;">
        <div style="background:#fff;border-radius:12px;width:min(460px,96vw);max-height:86vh;overflow:auto;padding:18px 20px;">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:12px;">
            <h3 style="margin:0;color:#105436;">Transferência Avaré x MLDU</h3>
            <button type="button" class="btn btn-fechar" onclick="TransfAvareApp.fecharConf()">Fechar</button>
          </div>
          ${campo("txav-mldu", "Conta que paga (final 1-6)", c.contaMldu, "Empresa " + esc(c.empresa) + ".")}
          ${campo("txav-f1", "Conta da Fase 1 (final 6-6)", c.contas.f1)}
          ${campo("txav-f2", "Conta da Fase 2 (final 6-2)", c.contas.f2)}
          ${campo("txav-tol", "Tolerância de arredondamento (R$)", String(c.tolerancia).replace(".", ","))}
          ${campo("txav-prazo", "Prazo em dias úteis", String(c.prazo))}
          <p id="txav-conf-msg" style="margin:0 0 8px;font-size:.8rem;color:#b91c1c;"></p>
          <button type="button" class="btn btn-primary" onclick="TransfAvareApp.salvarConf()">Salvar</button>
        </div>
      </div>`;
    },

    async salvarConf() {
      const val = (id) => String((document.getElementById(id) || {}).value || "").trim();
      const novo = Core.conf({
        contaMldu: val("txav-mldu"),
        contas: { f1: val("txav-f1"), f2: val("txav-f2") },
        tolerancia: Number(val("txav-tol").replace(/\./g, "").replace(",", ".")),
        prazo: Number(val("txav-prazo"))
      });
      const msg = document.getElementById("txav-conf-msg");
      try {
        if (!window.DadosNucleo || typeof window.DadosNucleo.gravarConfiguracoes !== "function") throw new Error("Banco indisponível.");
        await window.DadosNucleo.gravarConfiguracoes({ [CHAVE_CONF]: novo });
        this.conf = novo;
        this.confAberta = false;
        this.carregar(true);
      } catch (e) {
        if (msg) msg.textContent = "Não foi possível salvar: " + (e && e.message ? e.message : e);
      }
    }
  };
  window.TransfAvareApp = App;

  /* ---------- Pop-up da Analista de Pagadoria I ---------- */
  const ID_POPUP = "transf-avare";
  const Aviso = {
    usuario() {
      const u = (typeof window.crmUsuarioAcesso === "function" && window.crmUsuarioAcesso()) || (window.AppState && window.AppState.currentUser) || null;
      return u && (u.email || u.name) ? u : null;
    },

    ehAnalistaPagadoriaI(u) {
      const n = String((u && (u.profile_name || u.profile || u.role)) || "")
        .normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim();
      if (!n.includes("ANALISTA") || !n.includes("PAGADORIA")) return false;
      if (/\bII\b/.test(n) || /\b2\b/.test(n)) return false;
      return /\bI\b/.test(n) || /\b1\b/.test(n);
    },

    chaveCiente(u) {
      return "crm_transf_avare_ciente_" + String(u.email || u.name).toLowerCase() + "_" + hojeIso();
    },

    async avisar() {
      const u = this.usuario();
      if (!u || !this.ehAnalistaPagadoriaI(u) || document.getElementById("transf-avare-aviso")) return;
      const hoje = hojeIso();
      if (typeof window.isBusinessDayIso === "function" && !window.isBusinessDayIso(hoje)) return;
      try { if (localStorage.getItem(this.chaveCiente(u)) === "1") return; } catch (e) {}
      let itens = [];
      try {
        const c = await lerConf();
        const movs = await lerMovimentos(hoje.slice(0, 7), c);
        itens = Core.pendentes(Core.montar(movs, { conf: c, hoje }));
      } catch (e) {
        console.warn("[Transferência Avaré] aviso", e);
        return;
      }
      if (itens.length) this.abrir(itens, u);
    },

    abrir(itens, u, previa) {
      if (!previa && typeof window.PopupAtivo === "function" && !window.PopupAtivo(ID_POPUP)) return;
      const antigo = document.getElementById("transf-avare-aviso");
      if (antigo) antigo.remove();
      const porConta = {};
      itens.forEach((i) => {
        const k = i.faseNome + "|" + i.conta + "|" + i.rotuloConta;
        porConta[k] = (porConta[k] || 0) + i.valor;
      });
      const resumo = Object.keys(porConta).map((k) => {
        const [fase, conta, rot] = k.split("|");
        return `<div class="apa-item"><strong>${esc(fase)}: a conta ${esc(conta)} (final ${esc(rot)}) precisa transferir ${money(porConta[k])} para a 1-6</strong></div>`;
      }).join("");
      const pop = document.createElement("div");
      pop.id = "transf-avare-aviso";
      pop.className = "apa-overlay";
      pop.setAttribute("role", "dialog");
      pop.innerHTML = `<div class="apa-preview-wrap" style="width:min(680px,100%);">
        <div class="apa-card">
          <div class="apa-card-head is-faixa"><h3>Transferência Avaré pendente</h3></div>
          <div class="apa-card-corpo">
            <p style="margin-top:12px;">Há pagamentos da parceria de Avaré feitos pela conta da MLDU (final 1-6) sem a transferência de acerto depois de 2 dias úteis${itens.some((i) => i.situacao === "fechar_hoje") ? ", ou que precisam fechar hoje, último dia útil do mês" : ""}.</p>
            ${resumo}
            ${itens.slice(0, 12).map((i) => `<div class="apa-item"><strong>${esc(i.faseNome)} · pago em ${esc(br(i.data))} · ${money(i.valor)}</strong><span>Título ${esc(i.titulo || "—")}${i.credor ? " · " + esc(i.credor) : ""} · ${esc(Core.ROTULO[i.situacao] || "")}</span></div>`).join("")}
            ${itens.length > 12 ? `<p style="color:#64748b;font-size:.82rem;">E mais ${itens.length - 12} título(s).</p>` : ""}
            <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:12px;">
              <button type="button" class="btn btn-secondary" id="transf-avare-ciente">Ciente</button>
              <button type="button" class="btn btn-primary" id="transf-avare-abrir">Abrir controle</button>
            </div>
          </div>
        </div>
      </div>`;
      document.body.appendChild(pop);
      const fechar = (marcar) => {
        if (marcar && !previa && u) { try { localStorage.setItem(this.chaveCiente(u), "1"); } catch (e) {} }
        pop.remove();
      };
      pop.querySelector("#transf-avare-ciente").onclick = () => fechar(true);
      pop.querySelector("#transf-avare-abrir").onclick = () => {
        fechar(true);
        if (previa) return;
        abrirControle();
      };
    }
  };
  window.TransfAvareAviso = Aviso;

  function abrirControle() {
    const app = window.FluxoCaixaDiarioApp;
    if (app) app.aba = "avare";
    if (typeof window.switchTab === "function") window.switchTab("fluxo-caixa-diario", "Fluxo de caixa diário");
    setTimeout(() => { if (app && typeof app.setAba === "function") app.setAba("avare"); }, 300);
  }

  window.PopupPrevias = window.PopupPrevias || {};
  window.PopupPrevias[ID_POPUP] = function () {
    Aviso.abrir([
      { faseNome: "Fase 2", conta: "98746-2", rotuloConta: "6-2", data: "2026-12-10", valor: 401.58, titulo: "90441", credor: "FORNECEDOR EXEMPLO", situacao: "atrasado" },
      { faseNome: "Fase 1", conta: "99466-6", rotuloConta: "6-6", data: "2026-12-11", valor: 72, titulo: "90502", credor: "GUIA DE IMPOSTOS", situacao: "atrasado" }
    ], null, true);
  };

  let tentativas = 0;
  const tentar = function () {
    tentativas += 1;
    if (!Aviso.usuario() || !window.SiengeApiService || !window.DadosNucleo) {
      if (tentativas < 40) setTimeout(tentar, 1500);
      return;
    }
    Aviso.avisar();
  };
  document.addEventListener("DOMContentLoaded", () => setTimeout(tentar, 6000));
  if (document.readyState !== "loading") setTimeout(tentar, 6000);
})();
