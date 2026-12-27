/* 24/12/2026: amostra dos últimos reparcelamentos feitos no Sienge (só leitura), para conferir as regras do lançamento
   do Integra (lib/reneg-remade-core.js) com o que a equipe lança à mão. Uma vez por dia, grava em configuracoes
   "claude/remade_amostra" só códigos, quantidades, valores, datas e indexador: sem nome, CPF/CNPJ ou endereço. */
const { supabaseAdmin } = require("./supabase-admin");
const { todayIsoSP } = require("./br-calendar");

const CHAVE = "claude/remade_amostra";
const PESSOAL = /name|nome|cpf|cnpj|document|email|phone|fone|address|endereco|street|cliente|customer(?!Id)/i;

function limpo(o) {
  const out = {};
  Object.keys(o || {}).forEach((k) => {
    const v = o[k];
    if (PESSOAL.test(k) || v == null || typeof v === "object") return;
    out[k] = typeof v === "string" ? v.slice(0, /Description$/.test(k) ? 600 : 60) : v;
  });
  return out;
}
const lista = (j) => (j && (j.results || j.data)) || (Array.isArray(j) ? j : []);

async function parcelas(sienge, billId) {
  const todas = [];
  for (let off = 0; off < 2000; off += 200) {
    const rows = lista(await sienge("/accounts-receivable/receivable-bills/" + billId + "/installments?limit=200&offset=" + off).catch((e) => falha("parcelas", e)));
    todas.push(...rows);
    if (rows.length < 200) break;
  }
  return todas;
}

// 26/12/2026: andamento da última tentativa, para saber em que etapa parou quando o prazo esgota.
let andamento = { etapa: "inicio", empresas: 0, lidas: 0, linhas: 0, falhas: [] };
const falha = (onde, e) => { if (andamento.falhas.length < 5) andamento.falhas.push(onde + ": " + String((e && e.message) || e).slice(0, 160)); return null; };

async function rodar(o) {
  o = o || {};
  andamento = { etapa: "inicio", empresas: 0, lidas: 0, linhas: 0, falhas: [] };
  const sb = o.sb || supabaseAdmin();
  const sienge = o.sienge || require("./boleto-cobranca").sienge;
  const hoje = o.hoje || todayIsoSP();
  const fim = Date.now() + (o.orcamentoMs || 25000);
  const atual = await sb.from("configuracoes").select("valor").eq("chave", CHAVE).maybeSingle();
  if (!o.forcar && atual && atual.data && atual.data.valor && atual.data.valor.dia === hoje && atual.data.valor.completo) return { pulado: true };
  andamento.etapa = "empresas";
  const fotos = await sb.from("configuracoes").select("chave").like("chave", "caixa_app_posicao/%");
  const empresas = ((fotos && fotos.data) || []).map((x) => String(x.chave).split("/")[1]).filter(Boolean);
  const todos = [];
  andamento.empresas = empresas.length; andamento.etapa = "reparcelamentos";
  // 27/12/2026: uma empresa por vez levava ~13 s cada (8 de 13 no prazo). Agora 4 de cada vez.
  let fila = 0;
  const lerEmpresa = async () => {
    while (fila < empresas.length && Date.now() < fim) {
      const emp = empresas[fila++];
      const rows = lista(await sienge("/remade-installments?companyId=" + encodeURIComponent(emp) + "&limit=200").catch((e) => falha("remade-installments", e)));
      andamento.lidas++; andamento.linhas += rows.length;
      rows.forEach((r) => todos.push(Object.assign({ _empresa: emp }, r)));
    }
  };
  await Promise.all([lerEmpresa(), lerEmpresa(), lerEmpresa(), lerEmpresa()]);
  todos.sort((a, b) => String(b.remadeDate || "").localeCompare(String(a.remadeDate || "")));
  const itens = [];
  andamento.etapa = "parcelas";
  const ultimos = todos.slice(0, 10);
  const prontos = new Array(ultimos.length);
  let prox = 0;
  // 27/12/2026: 3 reparcelamentos de cada vez (a ordem final continua a do mais novo para o mais antigo).
  const lerItem = async () => { while (prox < ultimos.length) { const k = prox++; prontos[k] = await montar(ultimos[k]); } };
  const montar = async (r) => {
    const item = { reparcelamento: limpo(r), geradas: [], originais: [], contrato: null };
    if (Date.now() < fim && r.receivableBillId) {
      const ps = await parcelas(sienge, r.receivableBillId);
      const ger = new Set(String(r.generatedInstallmentsDescription || "").split(/[,/\s]+/).map(Number).filter((n) => n > 0));
      const ori = new Set(String(r.installmentsDescription || r.remadeInstallmentsDescription || r.installments || "").split(/[,/\s]+/).map(Number).filter((n) => n > 0));
      const campos = (p) => limpo(p);
      ps.forEach((p) => {
        const n = Number(p.installmentId != null ? p.installmentId : p.installmentNumber);
        if (ger.has(n) || ger.has(Number(p.installmentNumber))) item.geradas.push(campos(p));
        else if (ori.has(n) || ori.has(Number(p.installmentNumber))) item.originais.push(campos(p));
      });
      item.geradas = item.geradas.slice(0, 80); item.originais = item.originais.slice(0, 40);
      const sc = lista(await sienge("/sales-contracts?receivableBillId=" + r.receivableBillId + "&limit=5").catch(() => null));
      const ct = sc.find((c) => Number(c.receivableBillId) === Number(r.receivableBillId)) || sc[0];
      if (ct) item.contrato = { contractDate: ct.contractDate || ct.issueDate || "", condicoes: (ct.paymentConditions || []).map(limpo).slice(0, 10) };
    }
    return item;
  };
  await Promise.all([lerItem(), lerItem(), lerItem()]);
  prontos.forEach((x) => itens.push(x));
  andamento.etapa = "gravar";
  const completo = andamento.lidas >= empresas.length && itens.length > 0 && itens.every((i) => i.geradas.length || i.originais.length);
  const valor = { dia: hoje, em: new Date().toISOString(), empresas: empresas.length, lidas: andamento.lidas, completo, total: todos.length, itens };
  await sb.from("configuracoes").upsert({ chave: CHAVE, valor }, { onConflict: "chave" });
  andamento.etapa = "fim";
  return { ok: true, total: todos.length, gravados: itens.length, empresas: empresas.length, falhas: andamento.falhas };
}

/** rodar() com limite rígido: passa do prazo, desiste (a leitura é só consulta; nada fica pela metade no Sienge). */
function comLimite(o, ms) {
  let t;
  return Promise.race([rodar(o), new Promise((ok) => { t = setTimeout(() => ok({ tempoEsgotado: true, andamento: JSON.parse(JSON.stringify(andamento)) }), ms || 60000); })]).finally(() => clearTimeout(t));
}

/** Grava o resultado da tentativa (só contagens, etapa e mensagens de erro) para o diagnóstico. */
async function registrar(resultado, o) {
  const sb = (o && o.sb) || supabaseAdmin();
  const valor = { em: new Date().toISOString(), resultado: JSON.parse(JSON.stringify(resultado || null)) };
  try { await sb.from("configuracoes").upsert({ chave: "claude/remade_tentativa", valor }, { onConflict: "chave" }); } catch (e) { console.warn("[remade] registrar: " + e.message); }
}

module.exports = { rodar, comLimite, limpo, registrar };
