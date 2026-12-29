/*
 * 28/12/2026: parceiro de demonstração (só dados fictícios) para o gerente de novos negócios mostrar o portal do
 * parceiro a quem está conhecendo a Moura Leite, sem expor nenhuma parceria real.
 * - A parceria "demo" não existe no banco: é montada aqui e entra pela rota /api/parceiro como se fosse do banco.
 * - Os números saem de um gerador com semente fixa (sempre os mesmos para o mesmo dia), no formato das tabelas
 *   reais (estoque_comercial, comercial_batimento, engenharia_*, configuracoes, portal_documentos), e passam pelas
 *   mesmas contas de lib/parceiro-core.js: todas as telas fecham entre si.
 * - Nenhum nome, CPF, contato ou empresa real: compradores "Cliente Exemplo 0001", fornecedores "... Exemplo".
 */
"use strict";

const ID = "demo";
const CC = "99901";
const NOME_EMP = "RESIDENCIAL JARDIM EXEMPLO";
const MARCA = "DEMONSTRAÇÃO · DADOS FICTÍCIOS";

const r2 = (v) => Math.round((Number(v) || 0) * 100) / 100;
function addMes(ym, n) {
  let [y, m] = ym.split("-").map(Number);
  m += n; y += Math.floor((m - 1) / 12); m = ((m - 1) % 12 + 12) % 12 + 1;
  return y + "-" + String(m).padStart(2, "0");
}
const dia = (ym, d) => ym + "-" + String(d).padStart(2, "0");
function rng(semente) {
  let a = semente >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/* 29/12/2026 (pedido do Israel): cenários de demonstração. "demo" é o Jardim Exemplo (um produto, números de
   sempre); "demo-reserva" tem dois produtos (fase 1 e fase 2), para mostrar a parceiros com mais de um empreendimento
   ou fase. Os centros têm prefixos de 3 dígitos diferentes (o filtro de obras da rota compara o prefixo). */
const ETAPAS = [["Terraplenagem", 100], ["Demarcação dos lotes", 100], ["Drenagem (galeria pluvial)", 92], ["Rede de esgoto", 84], ["Rede de água", 88],
  ["Guias e sarjetas", 71], ["Pavimentação e sistema viário", 48], ["Rede elétrica e iluminação", 55], ["Ambiental e paisagismo", 30], ["Lazer e complementares", 18]];
const ETAPAS_F2 = [["Terraplenagem", 78], ["Demarcação dos lotes", 60], ["Drenagem (galeria pluvial)", 22], ["Rede de esgoto", 8], ["Rede de água", 5],
  ["Guias e sarjetas", 0], ["Pavimentação e sistema viário", 0], ["Rede elétrica e iluminação", 0], ["Ambiental e paisagismo", 6], ["Lazer e complementares", 0]];
const CENARIOS = {
  demo: {
    id: "demo", parceiro: "Demonstração · Jardim Exemplo", empresa: "Jardim Exemplo SPE Ltda (fictícia)", local: "Cidade Modelo/SP",
    semVerba: { mkt: 4242, com: 5353 }, semDfc: 777, semDesp: 9090, escalaDfc: 1,
    fases: [{ cc: CC, nome: NOME_EMP, curto: "Residencial Jardim Exemplo", k: 0, sem: 20261228, quadras: 16, lanc: 30, etapas: ETAPAS, curva: 1, entregaMes: 8 }]
  },
  "demo-reserva": {
    id: "demo-reserva", parceiro: "Demonstração · Reserva Exemplo", empresa: "Reserva Exemplo SPE Ltda (fictícia)", local: "Vila Modelo/SP",
    semVerba: { mkt: 6161, com: 7272 }, semDfc: 888, semDesp: 8080, escalaDfc: 1.35,
    fases: [
      { cc: "88810", nome: "RESERVA EXEMPLO - FASE 1", curto: "Reserva Exemplo · Fase 1", k: 1, sem: 31415926, quadras: 14, lanc: 30, etapas: ETAPAS, curva: 1.04, entregaMes: 6 },
      { cc: "88910", nome: "RESERVA EXEMPLO - FASE 2", curto: "Reserva Exemplo · Fase 2", k: 2, sem: 27182818, quadras: 10, lanc: 10, etapas: ETAPAS_F2, curva: 0.3, entregaMes: 20,
        pVenda: (qi) => (qi < 4 ? 0.7 : qi < 7 ? 0.42 : 0.2), mesVenda: (rnd, lanc) => (rnd() < 0.45 ? Math.floor(rnd() * 3) : 3 + Math.floor(rnd() * (lanc - 2))), distMeses: 8, distAntes: 3 }
    ]
  }
};
const TODAS_FASES = [].concat(...Object.values(CENARIOS).map((c) => c.fases.map((f) => Object.assign({ cen: c.id }, f))));
const ehDemo = (id) => Object.prototype.hasOwnProperty.call(CENARIOS, String(id || ""));
const cenarioDe = (id) => CENARIOS[String(id || "")] || CENARIOS.demo;
const ccsDemo = () => TODAS_FASES.map((f) => f.cc);
/** Fases pedidas: id de parceria fictícia, lista de centros ou nada (Jardim). */
function fasesDe(alvo) {
  if (Array.isArray(alvo)) { const set = new Set(alvo.map(String)); return TODAS_FASES.filter((f) => set.has(f.cc)); }
  return cenarioDe(alvo).fases;
}
const cenarioDoCc = (cc) => { const f = TODAS_FASES.find((x) => x.cc === String(cc)); return f ? CENARIOS[f.cen] : CENARIOS.demo; };

function parceria(id) {
  const c = cenarioDe(id);
  return {
    id: c.id, company_id: null, company_name: c.empresa, partner_name: c.parceiro,
    kind: "parceria", obra_code: "", obras: [], ordem: c.id === "demo" ? 99999 : 99998, demo: true,
    cost_centers: c.fases.map((f) => ({ id: f.cc, name: f.nome })),
    socios: [
      { id: "D1", name: "Terrenista Exemplo", sharePct: 100, papel: "terrenista" },
      { id: "D2", name: "Empreendedor Exemplo", sharePct: 100, papel: "empreendedor" }
    ]
  };
}
const parcerias = () => Object.keys(CENARIOS).map(parceria);
const ccRows = (id) => cenarioDe(id).fases.map((f) => ({ id: f.cc, perc_ml: 60, perc_terrenista: 40, tipo_cc: "" }));
/** Os centros pedidos são só os da demonstração? (os leitores da rota desviam para cá). */
const soDemo = (ids) => { const set = new Set(ccsDemo()); return Array.isArray(ids) && ids.length > 0 && ids.every((x) => set.has(String(x))); };

/* ---------------- base: lotes, contratos, distratos e carteira ---------------- */
const cacheBase = new Map();
function baseFase(h, F) {
  const chave = h + "|" + F.cc;
  if (cacheBase.has(chave)) return cacheBase.get(chave);
  const rnd = rng(F.sem);
  const mesHoje = h.slice(0, 7);
  const lancamento = addMes(mesHoje, -F.lanc);
  const CCf = F.cc, NOMEf = F.nome, off = F.k * 1000;
  const numC = (i) => (F.k ? 60000 + off + i : 97000 + i);
  const lotes = [], contratos = [], carteiraMes = {}, carteiraTit = {};
  const QUADRAS = "ABCDEFGHIJKLMNOP".split("").slice(0, F.quadras);
  let i = 0;
  QUADRAS.forEach((q, qi) => {
    for (let n = 1; n <= 25; n++) {
      i++;
      const area = r2(250 + Math.floor(rnd() * 170) + (n === 1 || n === 25 ? 60 : 0));
      const preco = r2(area * (430 + qi * 6 + Math.floor(rnd() * 40)));
      const l = { id: 990000 + off + i, name: q + "-" + String(n).padStart(2, "0"), enterprise_id: CCf, enterprise_name: NOMEf, area, date: h,
        commercial_stock: "D", rel_fin: null, quitado: false, kpi_vencidas: null, kpi_a_vencer: null, open_parcelas: [],
        receivable_bill_id: null, contract_number: null, contract_id: null, contract_value: null, received_amount: null };
      const s = rnd();
      // Quadras do fundo vendem menos (o estoque disponível fica concentrado lá, como num loteamento de verdade).
      const pVenda = F.pVenda ? F.pVenda(qi) : qi < 10 ? 0.86 : qi < 13 ? 0.6 : 0.35;
      if (s < pVenda) {
        // Venda: mais vendas no lançamento, depois um ritmo mensal.
        const mVenda = F.mesVenda ? F.mesVenda(rnd, F.lanc) : rnd() < 0.35 ? Math.floor(rnd() * 4) : 4 + Math.floor(rnd() * 27);
        const ymV = addMes(lancamento, Math.min(mVenda, F.lanc));
        const dataV = dia(ymV, 1 + Math.floor(rnd() * (ymV === mesHoje ? Math.max(1, Number(h.slice(8, 10)) - 1) : 27)));
        const tp = rnd();
        const prazo = tp < 0.1 ? 1 : tp < 0.35 ? [24, 36][Math.floor(rnd() * 2)] : [120, 150, 180][Math.floor(rnd() * 3)];
        const entrada = prazo === 1 ? preco : r2(preco * 0.1);
        const fin = r2(preco - entrada);
        const taxa = prazo > 36 ? 1.42 : prazo > 1 ? 1.08 : 1;
        const parcela = prazo === 1 ? 0 : r2(fin * taxa / prazo);
        const cid = 970000 + off + i, num = numC(i);
        const conds = prazo === 1 ? [{ installmentsNumber: 1, totalValue: preco, totalValueInterest: preco }]
          : [{ installmentsNumber: 1, totalValue: entrada, totalValueInterest: entrada }, { installmentsNumber: prazo, totalValue: fin, totalValueInterest: r2(parcela * prazo) }];
        contratos.push({ id: cid, number: num, contractDate: dataV, issueDate: dataV, value: preco, totalSellingValue: preco,
          enterpriseId: CCf, enterpriseName: NOMEf, paymentConditions: conds, salesContractUnits: [{ id: l.id, name: l.name }] });
        Object.assign(l, { commercial_stock: "V", contract_id: cid, contract_number: num, receivable_bill_id: 960000 + off + i, contract_value: preco,
          customer_name: "Cliente Exemplo " + String(i).padStart(4, "0"), customer_doc: "", customer_id: null });
        // Parcelas desde o mês seguinte à venda.
        const pagas = Math.max(0, (Number(mesHoje.slice(0, 4)) - Number(ymV.slice(0, 4))) * 12 + Number(mesHoje.slice(5, 7)) - Number(ymV.slice(5, 7)) - (Number(h.slice(8, 10)) < 10 ? 1 : 0));
        const quita = prazo === 1 || (prazo <= 36 && pagas >= prazo) || rnd() < 0.04;
        if (quita) {
          Object.assign(l, { rel_fin: "quitado", quitado: true, kpi_vencidas: 0, kpi_a_vencer: 0, received_amount: prazo > 1 && pagas >= prazo ? r2(entrada + parcela * prazo) : preco });
        } else {
          const atraso = rnd() < 0.09 ? 1 + Math.floor(rnd() * (rnd() < 0.5 ? 2 : 9)) : 0;
          const venc = Math.min(pagas, prazo);
          const emDiaPagas = Math.max(0, venc - atraso);
          const ps = [];
          for (let k = emDiaPagas + 1; k <= prazo; k++) {
            const ym = addMes(ymV, k);
            const due = dia(ym, 10);
            const vencida = due < h;
            if (vencida) ps.push({ due, val: parcela, overdue: true });
            else {
              ps.push({ due, val: parcela });
              carteiraMes[ym] = r2((carteiraMes[ym] || 0) + parcela);
              carteiraTit[ym] = (carteiraTit[ym] || 0) + 1;
            }
          }
          const vencidas = ps.filter((p) => p.overdue);
          const futuras = ps.filter((p) => !p.overdue);
          Object.assign(l, { rel_fin: vencidas.length ? "inadimplente" : "adimplente",
            kpi_vencidas: r2(vencidas.reduce((t, p) => t + p.val, 0)), kpi_a_vencer: r2(futuras.reduce((t, p) => t + p.val, 0)),
            open_parcelas: vencidas.concat(futuras.slice(0, 24)), received_amount: r2(entrada + parcela * emDiaPagas) });
        }
      } else if (s < pVenda + 0.035) l.commercial_stock = "R";
      else if (s < pVenda + 0.07) l.commercial_stock = "C";
      lotes.push(l);
    }
  });
  // Distratos: contratos cancelados (os lotes voltaram ao estoque), uns por mês nos últimos 24 meses.
  const distratos = [];
  for (let m = -(F.distMeses || 23); m <= 0; m++) {
    const ym = addMes(mesHoje, m);
    const qt = rnd() < 0.45 ? 1 : rnd() < 0.15 ? 2 : 0;
    for (let k = 0; k < qt; k++) {
      const d = dia(ym, 2 + Math.floor(rnd() * 25));
      if (d >= h) continue;
      const valor = r2(120000 + Math.floor(rnd() * 60000));
      const nd = distratos.length + 1;
      distratos.push({ id: 980000 + off + nd, number: F.k ? 66000 + off + nd : 98000 + nd, contractDate: dia(addMes(ym, -(F.distAntes || 8)), 15), cancellationDate: d,
        value: valor, totalSellingValue: valor, enterpriseId: CCf, enterpriseName: NOMEf, salesContractUnits: [{ id: 0 }] });
    }
  }
  const out = { hoje: h, lotes, contratos, distratos, carteira: { [CCf]: { meses: carteiraMes, titulos: carteiraTit, em: h } } };
  if (cacheBase.size > 20) cacheBase.clear();
  cacheBase.set(chave, out);
  return out;
}
/** Junta as fases pedidas (id de parceria fictícia, lista de centros ou nada = Jardim). */
function base(hoje, alvo) {
  const h = String(hoje || new Date().toISOString()).slice(0, 10);
  const partes = fasesDe(alvo).map((F) => baseFase(h, F));
  return { hoje: h, lotes: [].concat(...partes.map((p) => p.lotes)), contratos: [].concat(...partes.map((p) => p.contratos)),
    distratos: [].concat(...partes.map((p) => p.distratos)), carteira: Object.assign({}, ...partes.map((p) => p.carteira)) };
}

const SEM_COMPRADOR = ["customer_name", "customer_doc", "customer_id"];
/** Lotes como o estoque_comercial (sem o comprador: só o relatório de unidades recebe o nome, e mascarado). */
function lotes(hoje, alvo) { return base(hoje, alvo).lotes.map((l) => { const c = Object.assign({}, l); SEM_COMPRADOR.forEach((k) => delete c[k]); return c; }); }
function lotesRel(hoje, alvo) { return base(hoje, alvo).lotes.map((l) => Object.assign({}, l)); }
function contratosVenda(hoje, alvo) { return base(hoje, alvo).contratos.map((c) => Object.assign({}, c)); }
/** Vendas (24 meses, sem o dia de hoje, como o batimento) e distratos, no formato de lerVendasDistratos. */
function vendasDistratos(hoje, alvo) {
  const b = base(hoje, alvo);
  const ini = addMes(b.hoje.slice(0, 7), -24);
  const vendas = b.contratos.filter((c) => c.contractDate.slice(0, 7) >= ini && c.contractDate < b.hoje).map((c) => Object.assign({}, c));
  return { vendas, distratos: b.distratos.map((c) => Object.assign({}, c)), aviso: "" };
}
const carteira = (hoje, alvo) => JSON.parse(JSON.stringify(base(hoje, alvo).carteira));

/* ---------------- obra ---------------- */
function obraLinhas(hoje, alvo) {
  const h = String(hoje).slice(0, 10), ym = h.slice(0, 7), ref = addMes(ym, -1);
  const acomps = [], raos = [];
  fasesDe(alvo).forEach((F) => {
    const n = Math.min(17, F.lanc + 2);
    const meses = [], real = [], plan = [];
    for (let k = n; k >= 0; k--) {
      const m = addMes(ref, -k);
      meses.push(m);
      const t = (n - k) / n;
      real.push(Math.round((t * t * 0.3 * 1000 + t * 0.424 * 1000) * F.curva) / 10);
      plan.push(Math.round(Math.min(1, (t * t * 0.32 + t * 0.44) * F.curva) * 1000) / 10);
    }
    const e = F.entregaMes;
    acomps.push({ id: F.cc, nome: F.curto, infra: dia(addMes(ym, e - 4), 30), lazer: dia(addMes(ym, e - 2), 15), cliente: dia(addMes(ym, e), 28), lo: dia(addMes(ym, e + 3), 20) });
    // Custo fictício: ~R$ 31 mil por lote, realizado conforme o avanço físico.
    const orc = Math.round(F.quadras * 25 * 31200 * (F.k === 2 ? 1.06 : 1)), fr = real[real.length - 1] / 100;
    const total = { lb0: Math.round(orc * 0.97), sienge: orc, realizado: Math.round(orc * fr * 0.98), projetado: Math.round(orc * (1 - fr) * 1.01) };
    raos.push({ obra_cc: F.cc, obra_nome: F.cc + " - " + F.curto, ref_mes: ref, dados: { meses, fisico: { real, sienge: plan }, economico: { total } } });
  });
  return { acomps, raos };
}
function etapas(cc) {
  const F = TODAS_FASES.find((x) => x.cc === String(cc || CC)) || TODAS_FASES[0];
  return F.etapas.map(([nome, pct]) => ({ nome, pct, sit: pct >= 99.95 ? "ok" : pct > 0 ? "and" : "nao" }));
}

/* ---------------- verbas de marketing e comercial ---------------- */
const FORN = {
  mkt: [["Agência Exemplo Comunicação", "Agência e criação"], ["Mídia Digital Exemplo", "Mídia digital"], ["Gráfica Modelo", "Material impresso"], ["Eventos Exemplo", "Eventos e ações"]],
  com: [["Imobiliária Parceira Exemplo", "Comissões e premiações"], ["Stand de Vendas Exemplo", "Stand de vendas"], ["Treinamentos Exemplo", "Treinamento de corretores"]]
};
function verba(hoje, tipo, id) {
  const C = cenarioDe(id);
  const h = String(hoje).slice(0, 10);
  const rnd = rng(C.semVerba[tipo === "mkt" ? "mkt" : "com"]);
  return { empreendimentos: C.fases.map((F) => verbaFase(h, tipo, F, rnd)), calculadoEm: h + "T07:00:00.000Z" };
}
function verbaFase(h, tipo, F, rnd) {
  const b = baseFase(h, F);
  const vgv = r2(b.contratos.reduce((t, c) => t + c.value, 0) + b.lotes.filter((l) => l.commercial_stock !== "V").reduce((t, l) => t + l.area * 470, 0));
  const pct = tipo === "mkt" ? 3 : 2;
  const verbaV = Math.round(vgv * pct / 100);
  let titulo = tipo === "mkt" ? 71000 : 72000;
  const categorias = FORN[tipo].map(([forn, conta]) => ({ nome: conta, realizado: 0, comprometido: 0, pagamentos: [] }));
  const pendentes = [];
  for (let m = -Math.min(20, F.lanc); m <= 0; m++) {
    const ym = addMes(h.slice(0, 7), m);
    categorias.forEach((c, ci) => {
      if (rnd() < 0.35) return;
      const valor = r2(1500 + rnd() * (ci === 0 ? 18000 : 9000));
      const d = dia(ym, 5 + Math.floor(rnd() * 20));
      titulo++;
      if (d < h) { c.pagamentos.push([String(titulo), "1/1", d, FORN[tipo][ci][0], "NFS", String(3000 + titulo % 1000), valor]); c.realizado += valor; }
    });
  }
  categorias.forEach((c, ci) => {
    for (let k = 1; k <= 2; k++) {
      const valor = r2(2000 + rnd() * 8000);
      titulo++;
      pendentes.push([String(titulo), "1/1", dia(addMes(h.slice(0, 7), k), 15), FORN[tipo][ci][0], "PED", String(500 + k), valor, c.nome, 0]);
      c.comprometido += valor;
    }
    c.realizado = Math.round(c.realizado); c.comprometido = Math.round(c.comprometido);
  });
  const realizado = categorias.reduce((t, c) => t + c.realizado, 0), comprometido = categorias.reduce((t, c) => t + c.comprometido, 0);
  return { cc: F.cc, nome: F.nome, pct, vgv: Math.round(vgv), verba: verbaV, realizado, comprometido, categorias, pendentes };
}
const verbaMkt = (hoje, id) => verba(hoje, "mkt", id);
const verbaCom = (hoje, id) => verba(hoje, "com", id);

/* ---------------- DFC publicado (prestação de contas) ---------------- */
function dfc(hoje, id) {
  const C = cenarioDe(id), E = C.escalaDfc;
  const h = String(hoje).slice(0, 10);
  const rnd = rng(C.semDfc);
  const out = [];
  let saldo = 180000 * E;
  for (let k = 6; k >= 1; k--) {
    const mes = addMes(h.slice(0, 7), -k);
    const receb = r2((520000 + rnd() * 120000) * E);
    const entradas = [{ grupo: "Recebimentos de clientes", valor: receb }, { grupo: "Rendimentos de aplicação", valor: r2(3000 + rnd() * 2000) }];
    const saidas = [
      { grupo: "Obras e infraestrutura", valor: r2(-(210000 + rnd() * 60000) * E) }, { grupo: "Marketing", valor: r2(-(14000 + rnd() * 9000)) },
      { grupo: "Comercial (comissões)", valor: r2(-(22000 + rnd() * 12000)) }, { grupo: "Impostos", valor: r2(-receb * 0.0593) },
      { grupo: "Administrativas", valor: r2(-(9000 + rnd() * 4000)) }
    ];
    const entrada = r2(entradas.reduce((t, g) => t + g.valor, 0)), saida = r2(saidas.reduce((t, g) => t + g.valor, 0));
    const resultado = r2(entrada + saida);
    const aDistribuir = r2(Math.max(0, resultado * 0.9));
    const saldoFinal = r2(saldo + resultado - aDistribuir);
    out.push({ mes, versao: 1, publicadoEm: dia(addMes(mes, 1), 12) + "T15:00:00.000Z", entradas, saidas, entrada, saida, resultado,
      saldoAnterior: r2(saldo), saldoFinal, aDistribuir, dataRepasse: dia(addMes(mes, 1), 15),
      repasses: [{ socioId: "D1", nome: "Terrenista Exemplo", pct: 40, valor: r2(aDistribuir * 0.4) }, { socioId: "D2", nome: "Empreendedor Exemplo", pct: 60, valor: r2(aDistribuir * 0.6), empresa: true }] });
    saldo = saldoFinal;
  }
  return out;
}

/* ---------------- despesas pagas (relatório) ---------------- */
function visoesDfc() {
  return [{ id: "dfc_default", name: "DFC (demonstração)", groups: [
    { id: "g_05", name: "05 DESPESAS" },
    { id: "g_05_01", name: "05.01 Despesas comerciais", parentId: "g_05", accounts: ["2010101"] },
    { id: "g_05_02", name: "05.02 Marketing", parentId: "g_05", accounts: ["2010201"] },
    { id: "g_05_03", name: "05.03 Despesas administrativas", parentId: "g_05", accounts: ["2010301"] },
    { id: "g_05_05", name: "05.05 Obras e infraestrutura", parentId: "g_05", accounts: ["2010501"] }
  ] }];
}
const CONTAS = [["2010101", "Comissões sobre vendas", "Imobiliária Parceira Exemplo"], ["2010201", "Mídia e publicidade", "Agência Exemplo Comunicação"],
  ["2010301", "Serviços contábeis e jurídicos", "Escritório Exemplo Assessoria"], ["2010501", "Medição de obra", "Construtora Exemplo Ltda"]];
function despesas(hoje, alvo) {
  const h = String(hoje).slice(0, 10);
  const fases = fasesDe(alvo);
  const bills = [];
  const porCen = {};
  fases.forEach((F) => { (porCen[F.cen || cenarioDoCc(F.cc).id] = porCen[F.cen || cenarioDoCc(F.cc).id] || []).push(F); });
  Object.keys(porCen).forEach((cid) => {
    const C = CENARIOS[cid];
    const rnd = rng(C.semDesp);
    C.fases.forEach((F) => {
      const out = despesasFase(h, F, rnd);
      if (porCen[cid].some((x) => x.cc === F.cc)) bills.push(...out);
    });
  });
  return bills;
}
function despesasFase(h, F, rnd) {
  const bills = [];
  let id = 880000 + F.k * 5000;
  for (let m = -Math.min(14, F.lanc); m <= -1; m++) {
    const ym = addMes(h.slice(0, 7), m);
    CONTAS.forEach(([conta, nome, forn], ci) => {
      const n = ci === 3 ? 2 : 1 + Math.floor(rnd() * 2);
      for (let k = 0; k < n; k++) {
        id++;
        const valor = r2(ci === 3 ? 60000 + rnd() * 50000 : 2500 + rnd() * 15000);
        const pag = dia(ym, 5 + Math.floor(rnd() * 22));
        const juros = rnd() < 0.08 ? r2(valor * 0.01) : 0;
        bills.push({ billId: id, installmentId: 1, issueDate: dia(ym, 2), creditorName: forn, documentIdentificationId: "NF", documentNumber: String(id % 10000),
          paymentsCategories: [{ costCenterId: Number(F.cc), costCenterName: F.nome, financialCategoryId: conta, financialCategoryName: nome, financialCategoryRate: 100 }],
          payments: [{ id: "p" + id, operationTypeId: 1, paymentDate: pag, netAmount: r2(valor + juros), interestAmount: juros }] });
      }
    });
  }
  return bills;
}

/* ---------------- biblioteca (7 pastas) ----------------
   29/12/2026 (pedido do Israel): todos os documentos esperados de cada pasta publicados (nenhum "ainda não publicado"
   na demonstração); os mensais nos últimos meses. Cada um abre um PDF de exemplo do seu tipo (lib/parceiro-demo-pdfs). */
function documentos(hoje, id) {
  const h = String(hoje).slice(0, 10);
  const C = cenarioDe(id);
  const { PASTAS } = require("./portal-pastas");
  const out = [];
  PASTAS.forEach((p) => p.docs.forEach((documento, j) => {
    const mensal = /mensal|Resumo mensal|Prestação de contas completa|Memória de cálculo|Informe de obra/i.test(documento);
    const trimestral = /trimestral/i.test(documento);
    const comps = mensal ? [1, 2, 3] : trimestral ? [2] : [0];
    comps.forEach((k) => {
      const competencia = k ? addMes(h.slice(0, 7), -k) : "";
      const individual = (p.individuais || []).indexOf(documento) >= 0;
      const i = out.length;
      const pub = competencia ? dia(addMes(competencia, 1), 8) : dia(addMes(h.slice(0, 7), -(2 + ((j * 3 + Number(p.id)) % 20))), 12);
      if (pub > h) return;
      out.push({ id: "demo-" + p.id + "-" + String(j + 1).padStart(2, "0") + (k ? "-" + k : ""), pasta: p.id, documento, competencia, versao: 1,
        chave_doc: p.id + "|" + documento + "|" + competencia + (individual ? "|D1" : ""),
        visibilidade: individual ? "individual" : "geral", socio_id: individual ? "D1" : null, socio_nome: individual ? "Terrenista Exemplo" : null,
        arquivo_nome: (documento + (competencia ? " " + competencia : "") + " (exemplo).pdf").replace(/[:()]/g, "").replace(/\s+/g, " "),
        tamanho: 42000 + ((i * 7919) % 60000), publicado_em: pub + "T14:00:00.000Z", observacao: "Exemplo · " + C.parceiro.replace("Demonstração · ", "") });
    });
  }));
  return out;
}
const documentoPorId = (docId, hoje, id) => documentos(hoje, id).find((d) => d.id === String(docId || "")) || null;
/** PDF de verdade, com dados fictícios, do documento da biblioteca. */
function pdfDocumento(docRow, hoje, id) { return require("./parceiro-demo-pdfs").gerar(docRow, cenarioDe(id), module.exports, hoje, MARCA); }

/** PDF de uma página com a marca "DEMONSTRAÇÃO · DADOS FICTÍCIOS" (documentos da biblioteca e notas das verbas). */
function pdfExemplo(titulo, sub) {
  const { pdf } = require("./pdf-simples");
  const d = pdf();
  d.pagina();
  d.ret(0, 0, d.W, 64, "#2b5d49");
  d.texto(32, 28, "MOURA LEITE · PORTAL DO PARCEIRO", { tam: 8, negrito: true, cor: "#cfe6da" });
  d.texto(32, 48, String(titulo || "Documento de exemplo"), { tam: 15, negrito: true, cor: "#ffffff", max: d.W - 64 });
  d.texto(32, 86, String(sub || "Residencial Jardim Exemplo · Cidade Modelo/SP"), { tam: 9, cor: "#475569", max: d.W - 64 });
  d.ret(32, 110, d.W - 64, 56, "#fef3c7", "#f59e0b");
  d.texto(48, 134, MARCA, { tam: 14, negrito: true, cor: "#92400e" });
  d.texto(48, 154, "Este arquivo serve só para demonstrar o portal. Nenhum dado aqui é real.", { tam: 9, cor: "#92400e" });
  ["Empreendimento: Residencial Jardim Exemplo (fictício)", "Local: Cidade Modelo/SP", "Parceria: Demonstração · Jardim Exemplo",
    "No portal de verdade, aqui fica o documento publicado pela área responsável."].forEach((t, i) => d.texto(32, 200 + i * 18, t, { tam: 10, cor: "#334155" }));
  for (let y = 320; y < d.H - 60; y += 90) d.texto(60, y, MARCA, { tam: 26, negrito: true, cor: "#e2e8f0" });
  return d.gerar();
}

module.exports = { ID, CC, NOME_EMP, MARCA, CENARIOS, ehDemo, cenarioDe, ccsDemo, parceria, parcerias, ccRows, soDemo, lotes, lotesRel, contratosVenda, vendasDistratos, carteira,
  obraLinhas, etapas, verbaMkt, verbaCom, dfc, visoesDfc, despesas, documentos, documentoPorId, pdfDocumento, pdfExemplo };
