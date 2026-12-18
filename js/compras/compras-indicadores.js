/*
 * Compras · indicadores de prazo das notas (11/12/2026). Usado no Integra (Compras › Dashboard) e no app (Compras).
 * Cálculo puro, sem tela:
 *  - atraso de lançamento = data de lançamento no Sienge (registeredDate) − emissão (issueDate);
 *  - prazo de pagamento (PMP, 18/12/2026) = parcelas PAGAS no mês escolhido: dias da emissão da nota até o pagamento de
 *    cada parcela, em média ponderada pelo valor (pagasNoMes). O mês escolhido é o mês do pagamento;
 *  - mínimo permitido     = lançamento + mínimo de dias do dia da semana do lançamento, pulando a janela do mês
 *    sem pagamento (o calendário de Compras › Configurações, chave crm_compras_prazo_lancamento_v1);
 *  - "pago antes do mínimo" = 1º pagamento antes do mínimo permitido;
 *  - "dentro da política"   = prazo de pagamento ≥ prazo recomendado do tipo (NFE 30, NFS/NFJ 15, editável).
 * A política (tipos de documento, grupo, prazo e perfis que veem todos os departamentos) fica em
 * configuracoes, coleção "compras", doc "politica_documentos".
 */
(function (raiz) {
  "use strict";

  const PRAZO_PADRAO = { 0: 9, 1: 8, 2: 8, 3: 8, 4: 8, 5: 10, 6: 10, semDe: 1, semAte: 7 };
  const GRUPOS = ["NFE", "NFS", "NFJ"];
  const POLITICA_PADRAO = {
    grupos: { NFE: { prazo: 30 }, NFS: { prazo: 15 }, NFJ: { prazo: 15 } },
    tipos: {},
    perfisTodos: ["DIRETORIA", "DIRETOR", "DIRETORES"]
  };
  const COLECAO = "compras";
  const DOC = "politica_documentos";

  const fold = (s) => String(s == null ? "" : s).normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().trim();
  const iso = (v) => {
    const s = String(v == null ? "" : v).trim().slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : "";
  };
  const ymd = (d) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  const dataLocal = (s) => new Date(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10)), 12);
  function somarDias(s, n) {
    const d = dataLocal(s);
    d.setDate(d.getDate() + n);
    return ymd(d);
  }
  function dias(de, ate) {
    const a = iso(de), b = iso(ate);
    if (!a || !b) return null;
    return Math.round((dataLocal(b) - dataLocal(a)) / 864e5);
  }
  const codigo = (v) => fold(v).replace(/[^A-Z0-9]/g, "");

  /* ---------- calendário mínimo (mesma regra de ComprasPrevisoesApp) ---------- */
  function lerPrazo(raw) {
    let o = raw;
    if (typeof raw === "string") { try { o = JSON.parse(raw || "{}") || {}; } catch (e) { o = {}; } }
    if (!o || typeof o !== "object") o = {};
    const p = {};
    for (let i = 0; i <= 6; i++) {
      const n = Number(o[i] != null ? o[i] : PRAZO_PADRAO[i]);
      p[i] = Number.isFinite(n) && n >= 0 ? Math.round(n) : PRAZO_PADRAO[i];
    }
    const dia = (v, fb) => { const n = Number(v); return Number.isFinite(n) ? Math.max(0, Math.min(31, Math.round(n))) : fb; };
    p.semDe = dia(o.semDe != null ? o.semDe : PRAZO_PADRAO.semDe, PRAZO_PADRAO.semDe);
    p.semAte = dia(o.semAte != null ? o.semAte : PRAZO_PADRAO.semAte, PRAZO_PADRAO.semAte);
    return p;
  }

  function foraDaJanela(s, prazo) {
    const de = Number(prazo.semDe) || 0, ate = Number(prazo.semAte) || 0;
    if (!s || !(de >= 1 && ate >= de && ate <= 31)) return s;
    const dia = Number(s.slice(8, 10));
    if (dia < de || dia > ate) return s;
    const y = Number(s.slice(0, 4)), m = Number(s.slice(5, 7));
    const ultimo = new Date(y, m, 0).getDate();
    if (ate + 1 <= ultimo) return y + "-" + String(m).padStart(2, "0") + "-" + String(ate + 1).padStart(2, "0");
    return ymd(new Date(y, m, 1, 12));
  }

  /** Primeiro dia em que o pagamento pode sair, para uma nota lançada em `lancamento`. */
  function minimoPermitido(lancamento, prazo) {
    const s = iso(lancamento);
    if (!s) return "";
    const p = prazo || lerPrazo({});
    return foraDaJanela(somarDias(s, p[dataLocal(s).getDay()]), p);
  }

  /* ---------- política ---------- */
  function lerPolitica(raw) {
    let o = raw;
    if (typeof raw === "string") { try { o = JSON.parse(raw || "{}") || {}; } catch (e) { o = {}; } }
    if (!o || typeof o !== "object") o = {};
    const grupos = {};
    GRUPOS.forEach((g) => {
      const n = Number(o.grupos && o.grupos[g] && o.grupos[g].prazo);
      grupos[g] = { prazo: Number.isFinite(n) && n >= 0 ? Math.round(n) : POLITICA_PADRAO.grupos[g].prazo };
    });
    const tipos = {};
    Object.keys(o.tipos || {}).forEach((k) => {
      const t = o.tipos[k] || {};
      const cod = codigo(k);
      if (!cod) return;
      const prazo = Number(t.prazo);
      tipos[cod] = {
        nome: String(t.nome || "").slice(0, 80),
        grupo: GRUPOS.indexOf(t.grupo) >= 0 ? t.grupo : (t.grupo === "OUTRO" ? "OUTRO" : ""),
        incluir: t.incluir !== false,
        prazo: t.prazo === "" || t.prazo == null || !Number.isFinite(prazo) ? null : Math.max(0, Math.round(prazo))
      };
    });
    const perfis = Array.isArray(o.perfisTodos) ? o.perfisTodos : POLITICA_PADRAO.perfisTodos;
    return { grupos, tipos, perfisTodos: perfis.map(fold).filter(Boolean), atualizadoEm: o.atualizadoEm || "" };
  }

  /** Grupo pelo código/nome do documento do Sienge, sem a política. */
  function grupoAutomatico(cod, nome) {
    const c = codigo(cod), n = fold(nome);
    if (c.indexOf("NFJ") === 0 || n.indexOf("JURIDIC") >= 0) return "NFJ";
    if (c.indexOf("NFS") === 0 || n.indexOf("SERVIC") >= 0) return "NFS";
    if (c.indexOf("NFE") === 0 || c === "NF" || (n.indexOf("NOTA FISCAL") >= 0 && n.indexOf("SERVIC") < 0)) return "NFE";
    return "";
  }

  /** { grupo, prazo } do tipo de documento, ou grupo "" quando não entra no dashboard. */
  function regraDoTipo(cod, nome, politica) {
    const pol = politica || lerPolitica({});
    const t = pol.tipos[codigo(cod)];
    if (t) {
      if (!t.incluir) return { grupo: "", prazo: null };
      const g = t.grupo || grupoAutomatico(cod, nome);
      if (GRUPOS.indexOf(g) < 0) return { grupo: "", prazo: null };
      return { grupo: g, prazo: t.prazo != null ? t.prazo : pol.grupos[g].prazo };
    }
    const g = grupoAutomatico(cod, nome);
    return g ? { grupo: g, prazo: pol.grupos[g].prazo } : { grupo: "", prazo: null };
  }

  /* ---------- títulos do Sienge (/bulk-data/v1/outcome) ---------- */
  const comoLista = (x) => (Array.isArray(x) ? x : x == null ? [] : [x]);

  /** Data do 1º pagamento do título (as baixas por substituição não contam como pagamento). */
  function primeiroPagamento(bill) {
    let menor = "";
    comoLista(bill && bill.payments).forEach((pay) => {
      if (!pay) return;
      const texto = fold([pay.operationTypeName, pay.operationName, pay.notes, pay.observation].filter(Boolean).join(" "));
      if (/SUBSTITU|ESTORNO|CANCEL/.test(texto)) return;
      const movs = comoLista(pay.bankMovements);
      const datas = movs.map((bm) => iso(bm && bm.bankMovementDate)).filter(Boolean);
      const d = datas.sort()[0] || iso(pay.paymentDate || pay.date || pay.payOffDate || pay.bankMovementDate);
      if (d && (!menor || d < menor)) menor = d;
    });
    return menor;
  }

  function deptosDoTitulo(bill) {
    return comoLista(bill && bill.departamentsCosts).map((dep) => {
      const id = dep && (dep.id != null ? dep.id : dep.departmentId != null ? dep.departmentId : dep.departamentId);
      return { id: id != null ? String(id) : "", name: String((dep && (dep.name || dep.departmentName)) || "").trim() };
    }).filter((d) => d.id || d.name);
  }

  /** Uma linha por parcela do título, só com o que os indicadores usam. */
  function linhaDoTitulo(bill) {
    if (!bill || bill.billId == null) return null;
    const valor = Number(bill.originalAmount != null ? bill.originalAmount : bill.amount);
    const saldoBruto = bill.balanceAmount != null ? bill.balanceAmount : bill.outstandingBalance;
    const saldo = saldoBruto == null || saldoBruto === "" ? null : Number(saldoBruto);
    return {
      id: String(bill.billId),
      parcela: bill.installmentId != null ? String(bill.installmentId) : "",
      doc: String(bill.documentIdentificationId || "").trim().toUpperCase() || "—",
      docNome: String(bill.documentIdentificationName || "").trim(),
      numero: String(bill.documentNumber || "").trim(),
      credor: String(bill.creditorName || "").trim(),
      // 18/12/2026: empresa do título (Contas a pagar por empresa no app).
      empresa: bill.companyId != null ? String(bill.companyId) : "",
      empresaNome: String(bill.companyName || "").trim(),
      issue: iso(bill.issueDate),
      registered: iso(bill.registeredDate),
      due: iso(bill.dueDate),
      amount: Number.isFinite(valor) ? valor : 0,
      saldo: Number.isFinite(saldo) ? saldo : null,
      pago1: primeiroPagamento(bill),
      depts: deptosDoTitulo(bill)
    };
  }

  /** Junta as linhas repetidas (mesma parcela vinda de mais de uma consulta). */
  function juntarParcelas(linhas) {
    const mapa = new Map();
    (linhas || []).forEach((r) => {
      if (!r) return;
      const k = r.id + "|" + r.parcela + "|" + r.due;
      const a = mapa.get(k);
      if (!a) { mapa.set(k, Object.assign({}, r, { depts: (r.depts || []).slice() })); return; }
      if (!a.issue && r.issue) a.issue = r.issue;
      if (r.registered && (!a.registered || r.registered < a.registered)) a.registered = r.registered;
      if (r.pago1 && (!a.pago1 || r.pago1 < a.pago1)) a.pago1 = r.pago1;
      if (!a.credor && r.credor) a.credor = r.credor;
      if (!a.empresa && r.empresa) a.empresa = r.empresa;
      if (!a.empresaNome && r.empresaNome) a.empresaNome = r.empresaNome;
      if (!a.numero && r.numero) a.numero = r.numero;
      if (!a.docNome && r.docNome) a.docNome = r.docNome;
      if (!(a.amount > 0) && r.amount > 0) a.amount = r.amount;
      if (a.saldo == null && r.saldo != null) a.saldo = r.saldo;
      (r.depts || []).forEach((d) => {
        if (!a.depts.some((x) => x.id === d.id && fold(x.name) === fold(d.name))) a.depts.push(d);
      });
    });
    return [...mapa.values()];
  }

  /** Um registro por documento (billId) com os prazos calculados. */
  function documentos(parcelas, politica, prazo) {
    const pol = politica || lerPolitica({});
    const cal = prazo || lerPrazo({});
    const mapa = new Map();
    (parcelas || []).forEach((r) => {
      if (!r || !r.registered) return;
      let d = mapa.get(r.id);
      if (!d) {
        d = { id: r.id, doc: r.doc, docNome: r.docNome, numero: r.numero, credor: r.credor, issue: r.issue, registered: r.registered, pago1: "", valor: 0, depts: [], pagtos: {} };
        mapa.set(r.id, d);
      }
      if (r.issue && (!d.issue || r.issue < d.issue)) d.issue = r.issue;
      if (r.registered < d.registered) d.registered = r.registered;
      if (r.pago1 && (!d.pago1 || r.pago1 < d.pago1)) d.pago1 = r.pago1;
      const kp = r.parcela || r.due || String(Object.keys(d.pagtos).length);
      if (r.pago1 && (!d.pagtos[kp] || r.pago1 < d.pagtos[kp])) d.pagtos[kp] = r.pago1;
      if (!d.credor && r.credor) d.credor = r.credor;
      d.valor += Number(r.amount) || 0;
      (r.depts || []).forEach((x) => { if (!d.depts.some((y) => y.id === x.id && fold(y.name) === fold(x.name))) d.depts.push(x); });
    });
    const out = [];
    mapa.forEach((d) => {
      const regra = regraDoTipo(d.doc, d.docNome, pol);
      if (!regra.grupo) return;
      d.grupo = regra.grupo;
      d.politica = regra.prazo;
      d.mes = d.registered.slice(0, 7);
      const lanc = dias(d.issue, d.registered);
      d.lanc = lanc != null && lanc >= 0 ? lanc : null;
      d.minimo = minimoPermitido(d.registered, cal);
      // 12/12/2026: PMP (prazo médio de pagamento). 1ª parcela: emissão → 1º pagamento; as demais: pagamento da
      // parcela anterior → pagamento da parcela. Soma dos intervalos ÷ nº de parcelas pagas.
      const pgs = Object.values(d.pagtos).filter(Boolean).sort();
      delete d.pagtos;
      d.parcPagas = pgs.length;
      if (pgs.length && d.issue) {
        let ant = d.issue, tot = 0;
        pgs.forEach((dt) => { const x = dias(ant, dt); tot += x != null && x > 0 ? x : 0; ant = dt; });
        d.pag = tot / pgs.length;
      } else d.pag = null;
      if (d.pag != null && (d.pag < 0 || dias(d.issue, pgs[0]) < 0)) d.pag = null;
      d.antes = !!(d.pago1 && d.minimo && d.pago1 < d.minimo);
      d.diasAntes = d.antes ? dias(d.pago1, d.minimo) : 0;
      d.dentro = d.pag == null || d.politica == null ? null : d.pag >= d.politica;
      out.push(d);
    });
    return out;
  }

  /** 18/12/2026: um registro por documento com as parcelas PAGAS no mês `mes` (AAAA-MM).
   *  pag = média ponderada pelo valor dos dias da emissão até o pagamento de cada parcela paga no mês;
   *  valor = soma das parcelas pagas no mês; antes = alguma parcela paga no mês antes do mínimo do lançamento. */
  function pagasNoMes(parcelas, mes, politica, prazo) {
    const pol = politica || lerPolitica({});
    const cal = prazo || lerPrazo({});
    const mapa = new Map();
    (parcelas || []).forEach((r) => {
      if (!r || !r.pago1 || r.pago1.slice(0, 7) !== mes) return;
      let d = mapa.get(r.id);
      if (!d) {
        d = { id: r.id, doc: r.doc, docNome: r.docNome, numero: r.numero, credor: r.credor, issue: r.issue, registered: r.registered, pago1: "", valor: 0, depts: [], parc: [] };
        mapa.set(r.id, d);
      }
      if (r.issue && (!d.issue || r.issue < d.issue)) d.issue = r.issue;
      if (r.registered && (!d.registered || r.registered < d.registered)) d.registered = r.registered;
      if (!d.pago1 || r.pago1 < d.pago1) d.pago1 = r.pago1;
      if (!d.credor && r.credor) d.credor = r.credor;
      if (!d.numero && r.numero) d.numero = r.numero;
      d.parc.push({ pago: r.pago1, valor: Number(r.amount) || 0 });
      d.valor += Number(r.amount) || 0;
      (r.depts || []).forEach((x) => { if (!d.depts.some((y) => y.id === x.id && fold(y.name) === fold(x.name))) d.depts.push(x); });
    });
    const out = [];
    mapa.forEach((d) => {
      const regra = regraDoTipo(d.doc, d.docNome, pol);
      if (!regra.grupo) return;
      d.grupo = regra.grupo;
      d.politica = regra.prazo;
      d.mes = mes;
      const lanc = d.issue && d.registered ? dias(d.issue, d.registered) : null;
      d.lanc = lanc != null && lanc >= 0 ? lanc : null;
      d.minimo = d.registered ? minimoPermitido(d.registered, cal) : "";
      let peso = 0, soma = 0, n = 0, simples = 0;
      d.parc.forEach((p) => {
        const x = d.issue ? dias(d.issue, p.pago) : null;
        if (x == null || x < 0) return;
        n++; simples += x;
        if (p.valor > 0.009) { peso += p.valor; soma += p.valor * x; }
      });
      d.pag = n ? (peso > 0.009 ? soma / peso : simples / n) : null;
      d.parcPagas = d.parc.length;
      delete d.parc;
      d.antes = !!(d.pago1 && d.minimo && d.pago1 < d.minimo);
      d.diasAntes = d.antes ? dias(d.pago1, d.minimo) : 0;
      d.dentro = d.pag == null || d.politica == null ? null : d.pag >= d.politica;
      out.push(d);
    });
    return out;
  }

  function media(lista, campo) {
    let peso = 0, soma = 0, n = 0, simples = 0;
    lista.forEach((d) => {
      const v = d[campo];
      if (v == null || !Number.isFinite(v)) return;
      n++; simples += v;
      if (d.valor > 0.009) { peso += d.valor; soma += d.valor * v; }
    });
    if (!n) return null;
    return peso > 0.009 ? soma / peso : simples / n;
  }

  /** Indicadores de um conjunto de documentos. Médias ponderadas pelo valor. */
  function resumo(docs) {
    const lista = docs || [];
    const pagos = lista.filter((d) => d.pago1);
    const comPol = pagos.filter((d) => d.dentro != null);
    return {
      n: lista.length,
      valor: lista.reduce((s, d) => s + (d.valor || 0), 0),
      lanc: media(lista, "lanc"),
      pag: media(pagos, "pag"),
      pagos: pagos.length,
      antes: lista.filter((d) => d.antes).length,
      fora: comPol.filter((d) => !d.dentro).length,
      dentroPct: comPol.length ? comPol.filter((d) => d.dentro).length / comPol.length * 100 : null
    };
  }

  /* ---------- departamentos ---------- */
  /** null = vê todos (administrador, pagadoria ou perfil da lista de diretoria). Senão, os departamentos atuais. */
  function deptosVisiveis(usuario, politica) {
    const u = usuario || {};
    const perfil = fold(u.profile_name || u.perfil || u.profile || u.role || "");
    if (perfil === "ADMINISTRADOR" || perfil === "ADMINISTRADOR PRINCIPAL" || perfil.indexOf("PAGADORIA") >= 0) return null;
    const pol = politica || lerPolitica({});
    if (perfil && pol.perfisTodos.some((p) => p && (perfil === p || perfil.indexOf(p) >= 0))) return null;
    const hoje = ymd(new Date());
    const hist = Array.isArray(u.department_history) ? u.department_history : [];
    const vistos = new Set();
    const out = [];
    hist.forEach((h) => {
      const de = iso(h && h.from), ate = iso(h && h.to);
      if (!de || de > hoje) return;
      if (ate && ate < hoje && !(h && h.keep)) return;
      const id = String(h && h.id != null ? h.id : "");
      const nome = fold(h && h.name);
      const k = id || nome;
      if (!k || vistos.has(k)) return;
      vistos.add(k);
      out.push({ id, name: nome });
    });
    return out;
  }

  function noDepto(doc, deptos) {
    if (!deptos) return true;
    return (doc.depts || []).some((d) => deptos.some((x) => (x.id && x.id === d.id) || (x.name && x.name === fold(d.name))));
  }

  /** Separa por departamento (um documento rateado conta em cada departamento). */
  function porDepartamento(docs) {
    const mapa = new Map();
    (docs || []).forEach((d) => {
      const lista = d.depts && d.depts.length ? d.depts : [{ id: "", name: "Sem departamento" }];
      lista.forEach((x) => {
        const k = x.id || fold(x.name) || "sem";
        if (!mapa.has(k)) mapa.set(k, { id: k, nome: fold(x.name || x.id || "Sem departamento"), docs: [] });
        mapa.get(k).docs.push(d);
      });
    });
    return [...mapa.values()];
  }

  /* ---------- pendências (títulos em aberto) ---------- */
  /** Parcelas sem pagamento e com saldo, vencidas ou vencendo até `ate`. */
  function emAberto(parcelas, hoje, ate) {
    return (parcelas || []).filter((r) => r && r.due && r.due <= ate && !r.pago1 && (r.saldo == null || r.saldo > 0.009))
      .map((r) => Object.assign({}, r, { vencida: r.due < hoje, dias: dias(hoje, r.due) }))
      .sort((a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : 0));
  }

  /** Lista de meses AAAA-MM: o de referência e os `n` anteriores, do mais antigo ao mais novo. */
  function meses(ref, n) {
    const y = Number(ref.slice(0, 4)), m = Number(ref.slice(5, 7)) - 1;
    const out = [];
    for (let i = n; i >= 0; i--) {
      const d = new Date(y, m - i, 1);
      out.push(d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0"));
    }
    return out;
  }

  const api = {
    PRAZO_PADRAO, POLITICA_PADRAO, GRUPOS, COLECAO, DOC,
    fold, iso, dias, somarDias, codigo,
    lerPrazo, minimoPermitido, lerPolitica, grupoAutomatico, regraDoTipo,
    primeiroPagamento, linhaDoTitulo, juntarParcelas, documentos, pagasNoMes, resumo,
    deptosVisiveis, noDepto, porDepartamento, emAberto, meses
  };
  raiz.ComprasIndicadores = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
