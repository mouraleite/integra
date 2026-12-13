/**
 * 13/12/2026: prorrogação da suspensão (cláusula suspensiva) por 7 dias úteis, pelo app de gestão › Risco distrato.
 * Quem pode: perfil ADMINISTRADOR, perfil com GERENTE e COMERCIAL no nome, ou perfil com a permissão
 * sub_com_prorrogar_suspensao. Grava em customer_notes (aparece em Ocorrências e Promessas) e atualiza o item no
 * documento comercial/risco_cancelamento. GET ?acao=pode → { pode }.
 */
const { dados } = require("../../lib/dados-servidor");
const { cadastrosAtivos } = require("../../lib/integra-auth");
const { addBusinessDaysIso, todayIsoSP } = require("../../lib/br-calendar");
const core = require("../../lib/risco-cancelamento-core");

const DOC = "comercial/risco_cancelamento";
const normal = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().trim();
const dataBr = (iso) => { const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[3]}/${m[2]}/${m[1]}` : String(iso || ""); };
const somaUm = (iso) => { const d = new Date(iso + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); };
const diasEntre = (a, b) => Math.round((Date.parse(b + "T12:00:00Z") - Date.parse(a + "T12:00:00Z")) / 86400000);

function lerCorpo(req) {
  if (req.body && typeof req.body === "object") return Promise.resolve(req.body);
  return new Promise((resolve, reject) => {
    const partes = [];
    let total = 0;
    req.on("data", (c) => { total += c.length; if (total > 64 * 1024) { reject(new Error("Pedido grande demais.")); req.destroy(); return; } partes.push(c); });
    req.on("end", () => { try { resolve(JSON.parse(Buffer.concat(partes).toString("utf8") || "{}")); } catch (e) { reject(new Error("JSON inválido.")); } });
    req.on("error", reject);
  });
}

/** { pode, nome } para o e-mail do login. */
async function quemProrroga(email, sb) {
  const cad = await cadastrosAtivos(email);
  if (!Array.isArray(cad) || !cad.length) return { pode: false, nome: "" };
  let nome = email;
  try {
    const u = await sb.from("usuarios").select("nome").or(`email.eq.${email},login_email.eq.${email}`).limit(1);
    if (u.data && u.data[0] && u.data[0].nome) nome = String(u.data[0].nome).trim();
  } catch (e) {}
  const perfis = [...new Set(cad.map((x) => String(x.perfil || x.profile_name || "").trim()).filter(Boolean))];
  if (perfis.some((p) => /^ADMINISTRADOR( PRINCIPAL)?$/.test(normal(p)) || (normal(p).includes("GERENTE") && normal(p).includes("COMERCIAL")))) return { pode: true, nome };
  if (!perfis.length) return { pode: false, nome };
  const r = await sb.from("perfis").select("permissoes").in("nome", perfis);
  if (r.error) throw new Error(r.error.message);
  const pode = (r.data || []).some((p) => p && p.permissoes && p.permissoes.sub_com_prorrogar_suspensao === true);
  return { pode, nome };
}

async function handler(req, res, acao, deps) {
  const sb = (deps && deps.sb) || dados().sb;
  const hoje = (deps && deps.hoje) || todayIsoSP();
  const email = String(req.integraEmail || "").toLowerCase().trim();
  if (!email) return res.status(401).json({ error: "Faça login no Integra." });
  try {
    const quem = await ((deps && deps.quemProrroga) || quemProrroga)(email, sb);
    if (acao === "pode") return res.status(200).json({ pode: !!quem.pode });
    if (req.method !== "POST") return res.status(405).json({ error: "Use POST." });
    if (!quem.pode) return res.status(403).json({ error: "Só o gerente comercial ou o administrador prorroga a suspensão." });

    const b = await lerCorpo(req);
    const customerId = String(b.customerId || "").trim();
    const titulo = core.tituloId(b.titulo);
    const motivo = String(b.motivo || "").trim();
    const detalhe = String(b.detalhe || "").trim().slice(0, 500);
    if (!customerId || !titulo) return res.status(400).json({ error: "Cliente ou título não informado." });
    if (!core.MOTIVOS_PRORROGACAO[motivo]) return res.status(400).json({ error: "Escolha o motivo da prorrogação." });
    if (motivo === "outro" && detalhe.length < 5) return res.status(400).json({ error: "Descreva o motivo." });

    const g = await sb.from("configuracoes").select("valor").eq("chave", DOC).maybeSingle();
    if (g.error) throw new Error(g.error.message);
    const doc = (g.data && g.data.valor) || {};
    const itens = Array.isArray(doc.itens) ? doc.itens : [];
    const item = itens.find((t) => String(t.customerId) === customerId && String(t.titulo) === titulo);
    if (!item) return res.status(400).json({ error: "Contrato não está na lista de risco de hoje." });
    if (!item.susp) return res.status(400).json({ error: "Só contratos com cláusula suspensiva podem ser prorrogados." });

    const agora = new Date().toISOString();
    const ativa = item.prorrog && item.prorrog.ate && item.prorrog.ate >= hoje ? item.prorrog.ate : "";
    const ate = addBusinessDaysIso(ativa || hoje, 7);
    const motivoTxt = core.MOTIVOS_PRORROGACAO[motivo];
    const textoMotivo = motivo === "outro" ? detalhe : (motivoTxt + (detalhe ? " - " + detalhe : ""));
    const linha = {
      id: `prorrog-susp-${customerId}-${titulo}-${Date.now()}`,
      customer_id: customerId,
      date: agora,
      author: quem.nome || email,
      text: `SUSPENSÃO PRORROGADA ATÉ ${dataBr(ate)} POR ${String(quem.nome || email).toUpperCase()}. MOTIVO: ${textoMotivo.toUpperCase()}`,
      canal: core.CANAL_PRORROGACAO,
      iniciativa: null,
      reminder: "",
      promise_status: "Pendente",
      promise_date: ate,
      sale_id: titulo,
      receivable_bill_id: titulo,
      pinned: false,
      origem: "app-risco",
      updated_at: agora,
      extra: { prorrogacaoSuspensao: { motivo, detalhe, por: quem.nome || email, email, ate, em: agora } }
    };
    const up = await sb.from("customer_notes").upsert(linha, { onConflict: "id" });
    if (up.error) throw new Error(up.error.message);

    const n = ((item.prorrog && item.prorrog.n) || 0) + 1;
    item.prorrog = { ate, motivo, motivoTxt, detalhe, por: quem.nome || email, em: agora, n };
    if (!item.cancela || ate >= item.cancela) item.cancela = somaUm(ate);
    item.dias = diasEntre(hoje, item.cancela);
    doc.totais = Object.assign({}, doc.totais, { prorrogados: itens.filter((t) => !t.subj && t.prorrog).length });
    const w = await sb.rpc("gravar_configuracoes", { p_valores: { [DOC]: doc } });
    if (w.error) throw new Error(w.error.message);
    console.log("[risco-prorrogar]", JSON.stringify({ por: email, titulo, ate, motivo }));
    return res.status(200).json({ ok: true, item });
  } catch (e) {
    console.error("[risco-prorrogar]", e);
    return res.status(500).json({ error: String((e && e.message) || e) });
  }
}

module.exports = handler;
module.exports.quemProrroga = quemProrroga;
