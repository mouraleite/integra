/* Sienge × CV e Reservas CV (13/12/2026). Contas em lib/cv-sienge-core.js.

   /api/cv-estoque-rotina  (cron a cada 30 min nos dias úteis e sábado, CRON_SECRET)
     O CV limita as consultas por minuto: a leitura é feita em partes (até ~45 s por execução) e continua na seguinte.
       1) unidades (cvdw/unidades), uma vez por dia -> compara com estoque_comercial -> configuracoes
          comercial/cv_divergencias (avisa os administradores quando aparece divergência nova);
       2) reservas (cvdw/reservas), a cada 2 horas -> só as em andamento, sem dados do cliente -> comercial/cv_reservas.
     Progresso da leitura em comercial/cv_leitura.

   /api/cv-estoque  (login do Integra, conferido no gateway)
     GET ?acao=disponiveis                        -> unidades à venda no CV por empreendimento (foto gravada)
     GET ?acao=ao-vivo                            -> o mesmo, lido no CV agora (cadastros/empreendimentos; 60 s de cache)
     GET ?acao=divergencias | ?acao=reservas      -> documento gravado (reservas: em andamento em l; vendas do SDR em vsdr)
     GET ?acao=campos     (só administrador)      -> nomes dos campos do CV e valores das situações (sem dados pessoais)
     GET ?acao=campos-leads (só administrador)    -> campos de responsável dos leads das vendas SDR da planilha do RH
     POST { acao: "rodar" } (só administrador)    -> roda uma parte da leitura agora
     POST { acao: "atualizar" } (quem vê Reservas CV) -> lê as reservas agora (freio de 5 min e trava contra leitura dupla)
   Credenciais do CV só nas variáveis da Vercel (api/_lib/cvcrm-proxy.js). */
const Core = require("../../lib/cv-sienge-core");
const Cal = require("../../lib/br-calendar");
const VS = require("../../lib/vistoria-servidor");
const push = require("../../lib/push");
const { cvRequest } = require("./cvcrm-proxy");
const { supabaseAdmin } = require("../../lib/supabase-admin");
const { dados } = require("../../lib/dados-servidor");
const { adminDoPedido, cadastrosAtivos } = require("../../lib/integra-auth");

const COL = "comercial";
const LEITURA_UNIDADES_V = 2;
const DOC_LEITURA = "cv_leitura", DOC_DIV = "cv_divergencias", DOC_RES = "cv_reservas", DOC_DISP = "cv_disponiveis";
const ORCAMENTO_MS = 40000; // 24/12/2026: era 45 s; a leitura das reservas já usava quase tudo.
const RESERVAS_CADA_MS = 2 * 3600 * 1000;
const POR_PAGINA = 500;
const esperar = (ms) => new Promise((ok) => setTimeout(ok, ms));
const normal = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().trim();

function authorized(req) {
  const secret = process.env.CRON_SECRET || process.env.WARMUP_SECRET;
  if (!secret) return false; // 24/12/2026: sem a senha configurada, recusa (antes liberava).
  const auth = String(req.headers.authorization || "");
  const q = req.query && (req.query.secret || req.query.token);
  return auth === "Bearer " + secret || String(q || "") === secret;
}
function lerBody(req) {
  if (req.body && typeof req.body === "object") return Promise.resolve(req.body);
  return new Promise((ok, falha) => {
    let s = ""; req.on("data", (c) => { s += c; if (s.length > 8192) req.destroy(); });
    req.on("end", () => { try { ok(s ? JSON.parse(s) : {}); } catch (e) { falha(Object.assign(new Error("JSON inválido."), { status: 400 })); } });
    req.on("error", falha);
  });
}
async function lerDoc(doc) {
  const snap = await dados().DadosNucleo.lerConfig(doc, COL);
  return snap && snap.exists && snap.exists() ? snap.data() || null : null;
}
const gravarDoc = (doc, v) => dados().DadosNucleo.gravarConfig(doc, v, {}, COL);

/** Uma página do CVDW, esperando quando o CV pede (429). */
// 24/12/2026: com o.fim (prazo da rodada), cada consulta e cada espera respeitam o prazo: antes, uma consulta parada
// ou as esperas do limite do CV (até 63 s) passavam do minuto da Vercel e a rodada morria sem gravar onde parou.
async function pagina(caminho, n, o) {
  const req = (o && o.cv) || cvRequest;
  const fim = Number(o && o.fim) || 0;
  for (let t = 0; t < 6; t++) {
    const resta = fim ? fim - Date.now() : 0;
    if (fim && resta < 2000) throw new Error("Sem tempo nesta rodada; continua na próxima.");
    const r = await req(caminho, { pagina: n, registros_por_pagina: POR_PAGINA }, fim ? { timeoutMs: Math.min(20000, resta + 5000) } : undefined);
    if (r.status >= 200 && r.status < 300 && r.json) return r.json;
    if (r.status !== 429 && r.status < 500) throw new Error("CV respondeu " + r.status + " em " + caminho);
    const espera = (o && o.espera) != null ? o.espera : 3000 * (t + 1);
    if (fim && Date.now() + espera > fim) throw new Error("O CV pediu para esperar e não há tempo nesta rodada; continua na próxima.");
    await esperar(espera);
  }
  throw new Error("O CV não respondeu (limite de consultas).");
}

async function lerLotes(sb) {
  const out = [];
  for (let de = 0; de < 60000; de += 1000) {
    const r = await sb.from("estoque_comercial").select("enterprise_id, enterprise_name, name, commercial_stock, area, rel_fin, quitado").order("id").range(de, de + 999);
    if (r.error) throw new Error(r.error.message);
    out.push(...(r.data || []));
    if (!r.data || r.data.length < 1000) break;
  }
  return out;
}
async function admins() {
  const lista = await VS.usuarios();
  // 13/12/2026: avisos só para o ADMINISTRADOR PRINCIPAL (sem nenhum, todos os administradores).
  return require("../../lib/integra-auth").emailsAvisoAdmin(lista);
}

/** Lê páginas de "caminho" a partir de est.pagina até acabar ou estourar o tempo. aoPagina(dados) junta o que serve. */
async function lerPaginas(caminho, est, aoPagina, fim, o) {
  while (Date.now() < fim) {
    const n = (est.pagina || 0) + 1;
    const j = await pagina(caminho, n, Object.assign({}, o, { fim }));
    aoPagina(j.dados || []);
    est.pagina = n;
    est.total = Number(j.total_de_paginas) || n;
    if (n >= est.total) { est.feito = true; return true; }
  }
  return false;
}

async function rodar(opcoes) {
  const o = opcoes || {};
  const agora = o.agora || new Date();
  const fim = Date.now() + (o.orcamentoMs || ORCAMENTO_MS);
  const hoje = Cal.todayIsoSP(agora);
  const L = (o.leitura !== undefined ? o.leitura : await lerDoc(DOC_LEITURA)) || {};
  const log = { hoje };
  let soltar = false;
  const salvar = () => { if (soltar) delete L.trava; return (o.gravar || gravarDoc)(DOC_LEITURA, L); };
  // 13/12/2026: trava contra duas leituras ao mesmo tempo (rotina e botão Atualizar do app), que duplicariam reservas.
  if (!o.semTrava && L.trava && Date.parse(L.trava.ate || 0) > agora.getTime()) return { hoje, travado: true, pagina: (L.reservas && L.reservas.pagina) || 0, total: (L.reservas && L.reservas.total) || null };
  if (!o.semTrava) { L.trava = { ate: new Date(agora.getTime() + (o.orcamentoMs || ORCAMENTO_MS) + 10000).toISOString() }; await salvar(); soltar = true; }

  // 13/12/2026: reservas primeiro (leitura curta, a tela do app depende dela); depois as unidades do dia.
  const R0 = L.reservas;
  const reservasDevidas = o.parte === "reservas" || !R0 || !R0.feito || agora - new Date(R0.em || 0) >= RESERVAS_CADA_MS || (o.forcar && o.parte !== "unidades");
  if (reservasDevidas && o.parte !== "unidades") {
    if (!R0 || R0.feito) L.reservas = { em: agora.toISOString(), pagina: 0, total: null, l: [], v: [], feito: false };
    const R = L.reservas;
    try {
      // 12/12/2026: cada reserva leva o detalhe (campos do CV sem dados pessoais) e as cores de situação que vierem nela.
      await lerPaginas("/v1/cvdw/reservas", R, (lista) => {
        R.cores = Object.assign(R.cores || {}, Core.coresDasReservas(lista));
        // 24/12/2026: tabela de preço em uso por empreendimento (Painel do SDR › clique no lote).
        R.t = Core.juntarTabelas(lista, R.t || {});
        // 15/12/2026: vendas do SDR dos últimos 24 meses (tela SDR › Vendas SDR), na mesma leitura.
        const desdeSdr = (Number(hoje.slice(0, 4)) - 2) + hoje.slice(4, 7) + "-01";
        lista.forEach((x) => { const v = Core.compactarVendaSdr(x, desdeSdr); if (v) (R.v = R.v || []).push(v); });
        lista.forEach((x) => { if (Core.emAndamento(x)) R.l.push(Core.compactarReserva(x).concat([Core.detalheReserva(x), String(x.tipovenda || "").slice(0, 60), String(x.midia || "").slice(0, 60)])); });
      }, fim, o);
    } catch (e) { log.erro = e.message; }
    log.reservas = R.pagina + " de " + (R.total || "?");
    log.pagina = R.pagina; log.total = R.total; log.feito = !!R.feito;
    if (R.feito) {
      // 24/12/2026: as situações do workflow só são lidas se sobrar tempo; senão ficam para a próxima rodada.
      if ((!L.workflow || L.workflow.dia !== hoje) && Date.now() < fim - 8000) { try { L.workflow = Object.assign({ dia: hoje }, await workflow(o)); } catch (e) { L.workflow = { dia: hoje, erro: e.message }; } }
      const tabelasRes = Core.fecharTabelas(R.t || {});
      await (o.gravar || gravarDoc)(DOC_RES, { em: agora.toISOString(), l: R.l, vsdr: R.v || [], cores: R.cores || {}, tabelas: tabelasRes, workflow: (L.workflow && L.workflow.lista) || null, workflowFonte: (L.workflow && L.workflow.endpoint) || "" });
      log.emAndamento = R.l.length; log.em = agora.toISOString();
      // 24/12/2026: descoberta (só leitura) de onde o CV guarda as séries de pagamento de uma tabela; uma vez por dia.
      if ((!L.seriesDiag || L.seriesDiag !== hoje) && Date.now() < fim - 12000) {
        try { await diagnosticoSeries(tabelasRes, fim, o); L.seriesDiag = hoje; } catch (e) { log.erroSeries = e.message; }
      }
      R.l = []; R.v = []; R.t = {};
    }
    log.etapa = "reservas";
    if (!R.feito || o.parte === "reservas" || Date.now() > fim - 10000) { await salvar(); return log; }
  }

  // 2) unidades, uma vez por dia
  // 22/12/2026: "v" muda quando a leitura das situações muda; a leitura do dia é refeita (a de hoje veio sem nenhum
  // lote à venda porque o CV passou a mandar a situação como código).
  if (!L.unidades || L.unidades.dia !== hoje || L.unidades.v !== LEITURA_UNIDADES_V) L.unidades = { dia: hoje, v: LEITURA_UNIDADES_V, pagina: 0, total: null, m: {}, feito: false };
  const U = L.unidades;
  if (U.feito) { await salvar(); return Object.assign(log, log.etapa ? {} : { nada: "Tudo lido." }); }
  try {
    await lerPaginas("/v1/cvdw/unidades", U, (lista) => lista.forEach((u) => { const [k, v] = Core.compactarUnidade(u); U.m[k] = v; }), fim, o);
  } catch (e) { log.erro = e.message; }
  log.unidades = U.pagina + " de " + (U.total || "?");
  if (U.feito) {
    const lotes = o.lotes || (await lerLotes(o.sb || supabaseAdmin()));
    const r = Core.comparar(lotes, U.m);
    const antes = (o.divAnterior !== undefined ? o.divAnterior : await lerDoc(DOC_DIV)) || {};
    const idsAntes = new Set(antes.ids || []);
    const ids = r.itens.map(Core.idDiv);
    const novos = r.itens.filter((i) => !idsAntes.has(Core.idDiv(i)) && (i.tipo === "cv_vendida" || i.tipo === "sienge_vendida"));
    await (o.gravar || gravarDoc)(DOC_DIV, { em: agora.toISOString(), dia: hoje, totais: r.totais, porEmp: r.porEmp, empsComparados: r.empsComparados, itens: r.itens.slice(0, 2000), ids, novos: novos.length });
    log.divergencias = r.totais; log.novos = novos.length;
    if (novos.length && antes.ids) {
      for (const email of (o.admins || (await admins()))) {
        await (o.push || push).enviar(email, { titulo: novos.length + (novos.length === 1 ? " divergência nova" : " divergências novas") + " Sienge × CV", corpo: novos.slice(0, 3).map((i) => i.unidade + " (" + (i.tipo === "cv_vendida" ? "vendida no CV" : "vendida no Sienge") + ")").join(", "), url: "/gestao#estoque", tag: "cv-divergencia" });
      }
    }
    // 15/12/2026: unidades à venda no CV (fonte do estoque do Painel do SDR).
    try { await (o.gravar || gravarDoc)(DOC_DISP, { em: agora.toISOString(), dia: hoje, e: Core.disponiveisCv(U.m) }); } catch (e) { log.erroDisp = e.message; }
    U.m = {}; // o mapa não precisa ficar guardado depois da comparação
  }
  await salvar();
  return Object.assign(log, { etapa: "unidades" });
}

/* 24/12/2026: a documentação do CV não estava acessível. Testa (só GET) os endereços prováveis das séries de pagamento
   de uma tabela de preço e grava em comercial/cv_series_diag apenas o status e os NOMES dos campos de cada resposta. */
const CAMINHOS_SERIES = [
  ["/v1/comercial/seriestabeladepreco", (id) => ({ idtabela: id })],
  ["/v1/comercial/tabelasdepreco/{id}", null],
  ["/v1/cadastros/tabelasdepreco/{id}", null],
  ["/v1/comercial/tabelas-de-preco/{id}", null],
  ["/v1/comercial/tabelasdepreco/{id}/series", null],
  ["/v1/cvdw/tabelasdepreco", (id) => ({ idtabela: id })]
];
function camposDe(j, prof) {
  const out = new Set();
  const ver = (x, pre, n) => {
    if (n > (prof || 3) || x == null || typeof x !== "object") return;
    if (Array.isArray(x)) { if (x.length) ver(x[0], pre.replace(/\.$/, "") + "[].", n + 1); return; }
    Object.keys(x).slice(0, 80).forEach((k) => { out.add(pre + k); ver(x[k], pre + k + ".", n + 1); });
  };
  ver(j, "", 0);
  return Array.from(out).slice(0, 200);
}
async function diagnosticoSeries(tabelas, fim, o) {
  const req = (o && o.cv) || cvRequest;
  let id = "";
  Object.values(tabelas || {}).forEach((l) => { const t = (l || [])[0]; if (t && (!id || String(t.data) > id.split("|")[1])) id = t.id + "|" + t.data; });
  id = id.split("|")[0];
  if (!id) return;
  const res = [];
  for (const [c, q] of CAMINHOS_SERIES) {
    if (Date.now() > fim - 6000) break;
    const caminho = c.replace("{id}", encodeURIComponent(id));
    try {
      const r = await req(caminho, q ? q(id) : {}, { timeoutMs: 8000 });
      const lista = r.json && (Array.isArray(r.json) ? r.json : r.json.dados || r.json.data);
      res.push({ caminho: c, status: r.status, qtd: Array.isArray(lista) ? lista.length : null, campos: r.status < 300 ? camposDe(r.json) : [] });
    } catch (e) { res.push({ caminho: c, erro: String(e.message || e).slice(0, 120) }); }
  }
  await (o.gravar || gravarDoc)("cv_series_diag", { em: new Date().toISOString(), idtabela: id, res });
}

/* 12/12/2026: situações do workflow de reservas (ordem e cor). A documentação do CV não estava acessível: tenta os
   caminhos conhecidos e fica com o primeiro que devolver uma lista com id e nome. Sem nenhum, a tela usa o idsituacao. */
const CAMINHOS_WORKFLOW = ["/v1/cadastros/reservas/situacoes", "/v1/comercial/reservas/situacoes", "/v1/cvdw/reservas/situacoes", "/v1/cadastros/situacoes?tipo=reserva"];
async function workflow(o) {
  const req = (o && o.cv) || cvRequest, tentativas = [];
  for (const c of CAMINHOS_WORKFLOW) {
    const [caminho, qs] = c.split("?");
    try {
      const r = await req(caminho, qs ? Object.fromEntries(new URLSearchParams(qs)) : {});
      const lista = r.status >= 200 && r.status < 300 ? Core.lerWorkflow(r.json) : null;
      tentativas.push({ caminho: c, status: r.status, itens: lista ? lista.length : 0, campos: r.json && typeof r.json === "object" ? Object.keys(Array.isArray(r.json) ? r.json[0] || {} : r.json).slice(0, 20) : [] });
      if (lista) return { endpoint: c, lista, tentativas };
    } catch (e) { tentativas.push({ caminho: c, erro: String(e.message || e).slice(0, 120) }); }
  }
  return { endpoint: "", lista: null, tentativas };
}

/* 15/12/2026: cadastro de corretores (acesso do corretor pelo app). Só nomes de campos, valores de situação e
   quantos registros têm CPF e e-mail preenchidos; nenhum valor pessoal sai daqui. */
async function camposCorretores(o) {
  const out = [];
  for (const caminho of ["/v1/cvdw/corretores", "/v1/cadastros/corretores", "/v1/comercial/corretores", "/v1/cvdw/imobiliarias"]) {
    try {
      const j = await pagina(caminho, 1, Object.assign({}, o, { espera: 500 }));
      const lista = Array.isArray(j) ? j : (j.dados || j.data || []);
      const chaves = lista.length ? Object.keys(lista[0]) : [];
      const valores = {};
      chaves.filter((k) => /situa|status|ativo|bloque|restri|inativ/i.test(k)).forEach((k) => {
        const vs = new Set(); lista.forEach((x) => { const v = x[k]; if (v != null && String(v).length <= 30) vs.add(String(v)); });
        valores[k] = [...vs].slice(0, 20);
      });
      const preenchidos = {};
      chaves.filter((k) => /cpf|documento|email|e_mail/i.test(k)).forEach((k) => { preenchidos[k] = lista.filter((x) => x[k] != null && String(x[k]).trim() !== "").length; });
      out.push({ caminho, registros: lista.length, paginas: j.total_de_paginas || null, campos: chaves, valoresSituacao: valores, preenchidos });
    } catch (e) { out.push({ caminho, erro: String(e.message || e).slice(0, 120) }); }
  }
  return out;
}

/* 15/12/2026: quem é a pessoa do SDR de cada venda. A reserva do CV não traz; o lead traz. Sondagem dos leads das vendas
   SDR da planilha do RH (novembro/2026, uma pessoa só): só nomes de campos e valores de campos de responsável
   (usuário, gestor, SDR, atendente, corretor...), nunca dados do cliente. Grava em comercial/cv_campos_leads. */
const RESERVAS_RH_SDR = ["16546", "16567", "16621", "16664", "16671", "16789", "16838"];
const CAMPO_RESPONSAVEL = /usuario|gestor|sdr|atend|respons|corretor|captad|dono|equipe|fila|imobili|origem|midia|canal|data_cad|data_atribu|data_venda|situac/i;
function resumoLead(x) {
  if (!x || typeof x !== "object") return null;
  const campos = Object.keys(x), valores = {};
  campos.forEach((k) => {
    const v = x[k];
    if (v == null || Core.PESSOAL.test(k) || /^(nome|cliente)/i.test(k) && !/corretor|gestor|usuario|sdr|imobili|respons|atend/i.test(k)) return;
    if (!CAMPO_RESPONSAVEL.test(k)) return;
    valores[k] = typeof v === "object" ? JSON.stringify(v).slice(0, 200) : String(v).slice(0, 80);
  });
  return { campos, valores };
}
async function sondarLeads(o) {
  o = o || {};
  const req = o.cv || cvRequest;
  const doc = (await lerDoc(DOC_RES)) || {};
  const vendas = (doc.vsdr || []).filter((v) => RESERVAS_RH_SDR.includes(String(v[0])));
  const out = { em: new Date().toISOString(), reservas: vendas.map((v) => ({ reserva: v[0], dataVenda: v[1], dataCadastro: v[11] || "", idlead: v[10] || "" })), caminhos: [], leads: [] };
  const ids = vendas.map((v) => v[10]).filter(Boolean);
  const pegaLista = (j) => (Array.isArray(j) ? j : j && (Array.isArray(j.dados) ? j.dados : Array.isArray(j.data) ? j.data : Array.isArray(j.leads) ? j.leads : null));
  const umLead = (j, id) => {
    const l = pegaLista(j);
    if (l) return l.find((x) => String(x.idlead || x.id || "") === String(id)) || null;
    if (j && typeof j === "object") { const d = j.dados || j.data || j.lead || j; return d && typeof d === "object" && !Array.isArray(d) ? d : null; }
    return null;
  };
  if (!ids.length) { out.aviso = "As vendas da planilha ainda não têm idlead; rode a leitura das reservas antes."; return out; }
  const tentativas = [
    (id) => ["/v1/comercial/leads/" + id, {}],
    (id) => ["/v1/comercial/leads", { idlead: id }],
    (id) => ["/v1/cvdw/leads", { idlead: id, pagina: 1, registros_por_pagina: 50 }],
    (id) => ["/v1/cadastros/leads/" + id, {}]
  ];
  let usar = null;
  for (const t of tentativas) {
    const [caminho, q] = t(ids[0]);
    try {
      const r = await req(caminho, q);
      const l = r.json ? umLead(r.json, ids[0]) : null;
      const lista = r.json ? pegaLista(r.json) : null;
      out.caminhos.push({ caminho, status: r.status, achou: !!(l && String(l.idlead || l.id || "") === String(ids[0])), itens: lista ? lista.length : null, campos: l ? Object.keys(l).slice(0, 120) : [] });
      if (!usar && l && String(l.idlead || l.id || "") === String(ids[0])) usar = t;
    } catch (e) { out.caminhos.push({ caminho, erro: String(e.message || e).slice(0, 120) }); }
    await esperar(1200);
  }
  if (usar) {
    for (const id of ids) {
      const [caminho, q] = usar(id);
      try { const r = await req(caminho, q); out.leads.push(Object.assign({ idlead: id, status: r.status }, resumoLead(umLead(r.json, id)) || {})); }
      catch (e) { out.leads.push({ idlead: id, erro: String(e.message || e).slice(0, 120) }); }
      await esperar(1200);
    }
  }
  return out;
}

/** Nomes dos campos do CV e valores dos campos de situação (listas fixas do CV, não são dados pessoais). */
async function campos(o) {
  const out = {};
  for (const [nome, caminho] of [["unidades", "/v1/cvdw/unidades"], ["reservas", "/v1/cvdw/reservas"]]) {
    const j = await pagina(caminho, 1, o);
    const lista = j.dados || [];
    const chaves = lista.length ? Object.keys(lista[0]) : [];
    const valores = {};
    chaves.filter((k) => /situa|status|etapa|aprovad|bloque/i.test(k)).forEach((k) => {
      const vs = new Set(); lista.forEach((x) => { const v = x[k]; if (v != null && String(v).length <= 40) vs.add(String(v)); });
      valores[k] = [...vs].slice(0, 30);
    });
    out[nome] = { campos: chaves, valoresSituacao: valores, paginas: j.total_de_paginas || null };
  }
  out.corretores = await camposCorretores(o);
  try { const w = await workflow(o); out.workflow = { endpoint: w.endpoint, itens: w.lista || [], tentativas: w.tentativas }; } catch (e) { out.workflow = { erro: e.message }; }
  return out;
}

/* 13/12/2026: botão Atualizar / atualização ao abrir a tela Reservas CV. Não chama o CV se a última leitura tem menos
   de 5 minutos; com outra leitura em andamento (trava), só informa o progresso; senão lê (ou continua) as reservas. */
const RECENTE_MS = 5 * 60 * 1000;
/* 22/12/2026: estoque do CV ao vivo (Painel do SDR). A lista de empreendimentos traz unidades_disponiveis (rápida);
   o detalhe de cada um com estoque traz as unidades e a situação (1 = disponível). Até 4 leituras ao mesmo tempo.
   Empreendimento cuja leitura falhou fica fora (a tela usa o Sienge para ele). Regrava a foto cv_disponiveis
   a cada 10 min no máximo (Fila de espera e celular). */
const AO_VIVO_MS = 60000, FOTO_MS = 10 * 60000;
let cacheVivo = null, fotoEm = 0;
async function lerCv(req, caminho, q, o) {
  for (let t = 0; t < 3; t++) {
    const r = await req(caminho, q);
    if (r.status >= 200 && r.status < 300 && r.json) return r.json;
    if (r.status !== 429 && r.status < 500) throw new Error("CV respondeu " + r.status);
    await esperar((o && o.espera) != null ? o.espera : 1500 * (t + 1));
  }
  throw new Error("O CV não respondeu (limite de consultas).");
}
async function aoVivo(o) {
  o = o || {};
  const req = o.cv || cvRequest, agora = Date.now();
  if (!o.forcar && cacheVivo && agora - cacheVivo.t < AO_VIVO_MS) return cacheVivo.v;
  const lista = await lerCv(req, "/v1/cadastros/empreendimentos", {}, o);
  if (!Array.isArray(lista)) throw new Error("Lista de empreendimentos do CV sem formato esperado.");
  const e = {}, falhas = [];
  lista.forEach((x) => { const id = String((x && x.idempreendimento_int) || "").trim(); if (id) e[id] = { d: [], t: 0 }; });
  const fila = lista.filter((x) => x && x.idempreendimento != null && Number(x.unidades_disponiveis) > 0 && String(x.idempreendimento_int || "").trim());
  let i = 0;
  const trabalhador = async () => {
    while (i < fila.length) {
      const x = fila[i++], id = String(x.idempreendimento_int).trim();
      try {
        const r = Core.disponiveisDoDetalhe(await lerCv(req, "/v1/cadastros/empreendimentos/" + encodeURIComponent(x.idempreendimento), { limite_dados_unidade: 5000 }, o));
        e[id] = { d: r.d, t: r.t };
      } catch (err) { delete e[id]; falhas.push(id); }
    }
  };
  await Promise.all([1, 2, 3, 4].map(trabalhador));
  const v = { em: new Date(agora).toISOString(), aoVivo: true, e, falhas };
  cacheVivo = { t: agora, v };
  if (!falhas.length && agora - fotoEm > FOTO_MS && fila.length) {
    fotoEm = agora;
    try { await (o.gravar || gravarDoc)(DOC_DISP, { em: v.em, dia: Cal.todayIsoSP(new Date(agora)), e, fonte: "ao-vivo" }); } catch (err) { console.warn("[cv-estoque] foto: " + err.message); }
  }
  return v;
}

/* 22/12/2026: só os empreendimentos pedidos (idempreendimento_int), lidos no CV agora (aviso da reserva de lote).
   Devolve { [id]: { d, t } }; empreendimento fora do CV ou com falha não entra. */
async function disponiveisDe(ids, o) {
  o = o || {};
  const quero = new Set((ids || []).map((x) => String(x).trim()).filter(Boolean));
  if (!quero.size) return {};
  const req = o.cv || cvRequest;
  const lista = await lerCv(req, "/v1/cadastros/empreendimentos", {}, o);
  const out = {};
  for (const x of (Array.isArray(lista) ? lista : [])) {
    const id = String((x && x.idempreendimento_int) || "").trim();
    if (!quero.has(id) || x.idempreendimento == null) continue;
    if (!(Number(x.unidades_disponiveis) > 0)) { out[id] = { d: [], t: 0 }; continue; }
    try { const r = Core.disponiveisDoDetalhe(await lerCv(req, "/v1/cadastros/empreendimentos/" + encodeURIComponent(x.idempreendimento), { limite_dados_unidade: 5000 }, o)); out[id] = { d: r.d, t: r.t }; }
    catch (e) { /* fica de fora */ }
  }
  return out;
}

async function atualizar(o) {
  o = o || {};
  const agora = o.agora || new Date();
  const doc = o.doc !== undefined ? o.doc : await lerDoc(DOC_RES);
  const L = (o.leitura !== undefined ? o.leitura : await lerDoc(DOC_LEITURA)) || {};
  const R = L.reservas || {};
  const lendo = R.pagina > 0 && !R.feito;
  if (!lendo && doc && doc.em && agora - new Date(doc.em) < RECENTE_MS) return { recente: true, feito: true, em: doc.em };
  if (L.trava && Date.parse(L.trava.ate || 0) > agora.getTime()) return { andamento: true, pagina: R.pagina || 0, total: R.total || null };
  const r = await rodar(Object.assign({}, o, { leitura: L, forcar: true, parte: "reservas", orcamentoMs: o.orcamentoMs || 40000 }));
  if (r.travado) return { andamento: true, pagina: r.pagina, total: r.total };
  return { feito: !!r.feito, pagina: r.pagina || 0, total: r.total || null, em: r.em || null, erro: r.erro || undefined };
}
/** Quem vê a tela Reservas CV: administrador ou perfil com o Dashboard Comercial. */
async function podeReservas(req, email, sb) {
  if (await adminDoPedido(req, email).catch(() => false)) return true;
  const cad = await cadastrosAtivos(email).catch(() => []);
  const perfis = [...new Set((cad || []).map((x) => String(x.perfil || x.profile_name || "").trim()).filter(Boolean))];
  if (!perfis.length) return false;
  const r = await (sb || supabaseAdmin()).from("perfis").select("permissoes").in("nome", perfis);
  if (r.error) throw new Error(r.error.message);
  return (r.data || []).some((p) => p && p.permissoes && ["_acessar", "_visualizar", "_editar"].some((a) => (p.permissoes["sub_com_geral_dashboard" + a] === true || p.permissoes["sub_sdr_geral_vendas" + a] === true)));
}

module.exports = async function handler(req, res) {
  const nome = String(req.url || "").split("?")[0].split("/")[2] || "";
  try {
    if (nome !== "cv-estoque") {
      if (!authorized(req)) return res.status(401).json({ error: "unauthorized" });
      const t0 = Date.now();
      // 16/12/2026: a sondagem dos leads (pessoa do SDR) roda ANTES da leitura: depois dela nunca sobrava tempo
      // (a leitura das reservas usa quase todo o minuto). Só roda enquanto não achou e no máximo a cada 25 min.
      try {
        const s = await lerDoc("cv_campos_leads");
        if (!s || !(s.leads || []).length && Date.now() - Date.parse(s.em || 0) > 25 * 60000) await gravarDoc("cv_campos_leads", await sondarLeads({}));
      } catch (e) { console.warn("[cv-estoque] campos leads: " + e.message); }
      // 22/12/2026: reservas de lote do SDR: vence prazos e avisa (pop-up e e-mail) quando o lote do interesse volta.
      try { const lr = await require("./sdr-lote-reserva").checar({}); if (lr.avisos || lr.emails) console.log("[cv-estoque] reservas de lote: " + JSON.stringify(lr)); }
      catch (e) { console.warn("[cv-estoque] reservas de lote: " + e.message); }
      const r = await rodar({ orcamentoMs: Math.max(8000, ORCAMENTO_MS - (Date.now() - t0)) });
      // 15/12/2026: uma vez por semana grava os campos do cadastro de corretores (sem dados pessoais) para conferência.
      try {
        const c = await lerDoc("cv_campos_corretores");
        if (Date.now() - t0 < 35000 && (!c || Date.now() - Date.parse(c.em || 0) > 7 * 864e5)) await gravarDoc("cv_campos_corretores", { em: new Date().toISOString(), corretores: await camposCorretores({}) });
      } catch (e) { console.warn("[cv-estoque] campos corretores: " + e.message); }
      return res.status(200).json(r);
    }
    const email = String(req.integraEmail || "").trim().toLowerCase();
    if (!email) return res.status(401).json({ error: "Faça login no Integra." });
    const metodo = String(req.method || "").toUpperCase();
    const acao = String((req.query && req.query.acao) || "");
    if (metodo === "GET" && acao === "divergencias") return res.status(200).json((await lerDoc(DOC_DIV)) || { vazio: true });
    if (metodo === "GET" && acao === "ao-vivo") {
      try { return res.status(200).json(await aoVivo({ forcar: String((req.query && req.query.forcar) || "") === "1" })); }
      catch (e) { console.warn("[cv-estoque] ao vivo: " + e.message); return res.status(200).json(Object.assign({ aoVivo: false, erroAoVivo: true }, (await lerDoc(DOC_DISP)) || { vazio: true })); }
    }
    if (metodo === "GET" && acao === "disponiveis") return res.status(200).json((await lerDoc(DOC_DISP)) || { vazio: true });
    if (metodo === "GET" && acao === "reservas") return res.status(200).json((await lerDoc(DOC_RES)) || { vazio: true });
    const corpo = metodo === "POST" ? await lerBody(req) : {};
    if (metodo === "POST" && corpo.acao === "atualizar") {
      if (!(await podeReservas(req, email))) return res.status(403).json({ error: "Sem acesso às Reservas CV." });
      return res.status(200).json(await atualizar());
    }
    const admin = await adminDoPedido(req, email).catch(() => false);
    if (!admin) return res.status(403).json({ error: "Só o administrador." });
    if (metodo === "GET" && acao === "campos") return res.status(200).json(await campos());
    if (metodo === "GET" && acao === "campos-leads") { const r = await sondarLeads(); await gravarDoc("cv_campos_leads", r); return res.status(200).json(r); }
    if (metodo === "POST") { const b = corpo; if (b.acao === "rodar") return res.status(200).json(await rodar({ forcar: true, parte: b.parte === "reservas" || b.parte === "unidades" ? b.parte : undefined, orcamentoMs: 40000 })); }
    return res.status(400).json({ error: "Ação desconhecida." });
  } catch (e) {
    console.error("[cv-estoque] " + ((e && e.message) || e));
    return res.status(e.status || 500).json({ error: e.status ? e.message : "Não foi possível ler o CV agora." });
  }
};
module.exports.rodar = rodar;
module.exports.campos = campos;
module.exports.sondarLeads = sondarLeads;
module.exports.atualizar = atualizar;
module.exports.aoVivo = aoVivo;
module.exports.disponiveisDe = disponiveisDe;
module.exports.podeReservas = podeReservas;
module.exports.diagnosticoSeries = diagnosticoSeries;
