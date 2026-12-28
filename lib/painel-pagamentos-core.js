/**
 * 15/12/2026: Painel semanal de pagamentos por área (departamento do Sienge) — regras puras.
 * Notas: os "documentos" de js/compras/compras-indicadores.js (mês = lançamento; pag = PMP; antes = pago antes do
 * mínimo de processamento). Previsões: títulos PPC (pedido) e PCT (contrato) em aberto, com quem lançou.
 * Marca de cobrança: previsão que já estava na foto da semana anterior com a mesma data e o mesmo valor
 * vira "sem atualização"; se já estava "sem atualização" na semana anterior, vira "será cancelada".
 */
const I = require("../js/compras/compras-indicadores.js");

const fold = (s) => String(s == null ? "" : s).normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().trim();
const DOCS_PREV = { PPC: "Pedido de compra", PCT: "Contrato" };

function somaMeses(ym, n) { const [a, b] = ym.split("-").map(Number); return new Date(Date.UTC(a, b - 1 + n, 1)).toISOString().slice(0, 7); }
/** Segunda-feira da semana (AAAA-MM-DD). */
function inicioSemana(iso) { const d = new Date(iso + "T12:00:00Z"); const w = (d.getUTCDay() + 6) % 7; d.setUTCDate(d.getUTCDate() - w); return d.toISOString().slice(0, 10); }
/** Chave ISO da semana (AAAA-Www). */
function chaveSemana(iso) {
  const d = new Date(iso + "T12:00:00Z"); const dia = (d.getUTCDay() + 6) % 7; d.setUTCDate(d.getUTCDate() - dia + 3);
  const ano = d.getUTCFullYear(); const j4 = new Date(Date.UTC(ano, 0, 4));
  const sem = 1 + Math.round(((d - j4) / 86400000 - 3 + ((j4.getUTCDay() + 6) % 7)) / 7);
  return ano + "-W" + String(sem).padStart(2, "0");
}
const daArea = (doc, deptos) => !deptos || (doc.depts || []).some((d) => deptos.has(fold(d.name)));

/** Resumo de uma área (deptos = Set de nomes em fold, ou null = todas). */
function resumoArea(docs, deptos, hoje) {
  const meus = (docs || []).filter((d) => daArea(d, deptos));
  const mes = hoje.slice(0, 7);
  const doMes = meus.filter((d) => d.mes === mes);
  const sem0 = inicioSemana(hoje);
  // semanas do mês (pela data de lançamento), acumulando
  const semanas = [];
  let s = inicioSemana(mes + "-01");
  while (s <= hoje) {
    const fim = new Date(s + "T12:00:00Z"); fim.setUTCDate(fim.getUTCDate() + 6);
    const f = fim.toISOString().slice(0, 10);
    const daSem = doMes.filter((d) => d.registered >= s && d.registered <= f);
    const ate = doMes.filter((d) => d.registered <= f);
    semanas.push({ de: s < mes + "-01" ? mes + "-01" : s, ate: f > hoje ? hoje : f, semana: I.resumo(daSem), acumulado: I.resumo(ate) });
    const n = new Date(s + "T12:00:00Z"); n.setUTCDate(n.getUTCDate() + 7); s = n.toISOString().slice(0, 10);
  }
  const meses = [];
  for (let k = 11; k >= 0; k--) {
    const m = somaMeses(mes, -k);
    const L = meus.filter((d) => d.mes === m);
    const porTipo = {};
    I.GRUPOS.forEach((g) => { const r = I.resumo(L.filter((d) => d.grupo === g)); if (r.n) porTipo[g] = r; });
    meses.push(Object.assign({ mes: m, porTipo }, I.resumo(L)));
  }
  const antes = doMes.filter((d) => d.antes).sort((a, b) => b.valor - a.valor);
  return {
    semanaAtual: I.resumo(doMes.filter((d) => d.registered >= sem0)),
    mes: I.resumo(doMes),
    semanas, meses,
    antesDoMes: antes.slice(0, 10).map((d) => ({ doc: d.doc, numero: d.numero, credor: d.credor, valor: d.valor, lanc: d.registered, pago: d.pago1, minimo: d.minimo, diasAntes: d.diasAntes }))
  };
}

/** Previsões em aberto (PPC/PCT) a partir das parcelas do bulk outcome (linhas cruas do Sienge). */
function previsoes(bills, hoje, ateDias) {
  const lim = new Date(hoje + "T12:00:00Z"); lim.setUTCDate(lim.getUTCDate() + (ateDias == null ? 30 : ateDias));
  const limite = lim.toISOString().slice(0, 10);
  const por = new Map();
  for (const b of bills || []) {
    if (!b || b.billId == null) continue;
    const cod = String(b.documentIdentificationId || "").trim().toUpperCase();
    if (!DOCS_PREV[cod]) continue;
    const saldo = b.balanceAmount != null ? Number(b.balanceAmount) : (I.primeiroPagamento(b) ? 0 : Number(b.originalAmount) || 0);
    if (!(saldo > 0.009)) continue;
    const due = String(b.dueDate || "").slice(0, 10);
    if (!due || due > limite) continue;
    const k = String(b.billId);
    let p = por.get(k);
    if (!p) {
      const cc = ((b.paymentsCategories || [])[0] || {}).costCenterName || "";
      const obra = ((b.buildingsCosts || [])[0] || {}).buildingName || cc;
      p = { id: k, tipo: cod, tipoNome: DOCS_PREV[cod], numero: String(b.documentNumber || ""), credor: String(b.creditorName || ""), obra: String(obra || ""),
        criadoPor: String(b.registeredBy || ""), lancado: String(b.registeredDate || "").slice(0, 10), venc: due, valor: 0, parcelas: 0,
        depts: (b.departamentsCosts || []).map((d) => String(d.name || "").trim()).filter(Boolean) };
      por.set(k, p);
    }
    p.valor += saldo; p.parcelas++;
    if (due < p.venc) p.venc = due;
  }
  return [...por.values()].map((p) => Object.assign(p, { valor: Math.round(p.valor * 100) / 100, dias: Math.round((Date.parse(hoje + "T12:00:00Z") - Date.parse(p.venc + "T12:00:00Z")) / 86400000) }))
    .sort((a, b) => a.venc.localeCompare(b.venc));
}

/** Marca de cobrança comparando com a foto da semana anterior ({ id: { venc, valor, sit } }). */
function marcar(lista, anterior) {
  const ant = anterior || {};
  return lista.map((p) => {
    const a = ant[p.id];
    let sit = "nova";
    if (a) sit = a.venc === p.venc && Math.abs((a.valor || 0) - p.valor) < 0.01 ? (a.sit === "sem_atualizacao" || a.sit === "cancelar" ? "cancelar" : "sem_atualizacao") : "atualizada";
    return Object.assign({}, p, { sit });
  });
}
const SIT_TXT = { nova: "Nova na lista", atualizada: "Atualizada na semana", sem_atualizacao: "Sem atualização: resolver nesta semana", cancelar: "Será cancelada por falta de atualização" };
const foto = (lista) => { const o = {}; lista.forEach((p) => { o[p.id] = { venc: p.venc, valor: p.valor, sit: p.sit }; }); return o; };

module.exports = { resumoArea, previsoes, marcar, foto, SIT_TXT, chaveSemana, inicioSemana, fold, daArea, somaMeses };
