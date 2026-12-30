/* 29/12/2026 (pedido do Israel): todo dia útil, confere se os distratos desde 01/12/2026 têm a CND do IPTU na unidade.
   Distratos: estoque_comercial.distrato_data (baixa de distrato/cancelamento lida pelo batimento do estoque).
   CND: anexos do Integra (anexos_mapa e auditoria ANEXO_ENVIADO) e, se não achar, os anexos da unidade no Sienge (GET).
   Depois de 2 dias úteis sem CND, avisa por push o responsável (cascata em lib/distrato-cnd-core.js), no máximo a cada
   2 dias úteis. Estado em configuracoes "juridico/distrato_cnd_estado". Só leitura no Sienge. */
const cal = require("../../lib/br-calendar");
const core = require("../../lib/distrato-cnd-core");
const base = require("./carteira-rotina")._t;

const CHAVE = "juridico/distrato_cnd_estado";
const INICIO = "2026-12-01";
const PRAZO = 2;
const SIENGE = "https://api.sienge.com.br/mouraleite/public/api/v1";

async function siengeAnexosUnidade(unitId, f) {
  const auth = "Basic " + Buffer.from((process.env.SIENGE_API_USER || "") + ":" + (process.env.SIENGE_API_PASSWORD || "")).toString("base64");
  const r = await (f || fetch)(SIENGE + "/units/" + encodeURIComponent(unitId) + "/attachments", { headers: { Authorization: auth, Accept: "application/json" }, signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw Object.assign(new Error("Sienge " + r.status), { status: r.status });
  const t = await r.text();
  const j = t ? JSON.parse(t) : {};
  return (j && (j.results || j.data)) || (Array.isArray(j) ? j : []);
}

async function lerTudo(q) {
  const out = [];
  for (let de = 0; ; de += 1000) {
    const r = await q().range(de, de + 999);
    if (r.error) throw new Error(r.error.message);
    out.push(...(r.data || []));
    if (!r.data || r.data.length < 1000) break;
  }
  return out;
}

async function rodar(o) {
  o = o || {};
  const { supabaseAdmin } = require("../../lib/supabase-admin");
  const D = o.db || supabaseAdmin();
  const hoje = o.hoje || cal.todayIsoSP(new Date());
  const est0 = await D.from("configuracoes").select("valor").eq("chave", CHAVE).maybeSingle();
  if (est0.error) throw new Error(est0.error.message);
  const estado = Object.assign({ itens: {} }, (est0.data && est0.data.valor) || {});

  const dist = await lerTudo(() => D.from("estoque_comercial").select("id, enterprise_id, enterprise_name, name, contract_id, customer_id, distrato_titulo, distrato_data").gte("distrato_data", INICIO));
  if (!dist.length) return { distratos: 0 };
  const unidades = dist.map((d) => String(d.id));
  const contratos = dist.map((d) => String(d.contract_id || "")).filter(Boolean);
  const titulos = dist.map((d) => String(d.distrato_titulo || "")).filter(Boolean);
  const mapa = await lerTudo(() => D.from("anexos_mapa").select("unit_id, contract_id, tag, description, file_name").or("unit_id.in.(" + unidades.join(",") + ")" + (contratos.length ? ",contract_id.in.(" + contratos.join(",") + ")" : "")));
  const aud = await lerTudo(() => D.from("auditoria_logs").select("timestamp, user_email, action, unit_id, title_id, details, summary").gte("timestamp", "2026-11-01")
    .or("and(action.eq.ANEXO_ENVIADO,unit_id.in.(" + unidades.join(",") + "))" + (titulos.length ? ",and(action.eq.Cancelar contrato,title_id.in.(" + titulos.join(",") + "))" : "")));
  const usuarios = await lerTudo(() => D.from("usuarios").select("nome, email, status"));
  const emailDoNome = (nome) => {
    const n = String(nome || "").trim().toLowerCase();
    if (!n) return "";
    const u = usuarios.find((x) => String(x.nome || "").trim().toLowerCase() === n) || usuarios.find((x) => String(x.nome || "").toLowerCase().startsWith(n + " "));
    return u ? String(u.email || "").toLowerCase() : "";
  };
  const textoAud = (a) => { let d = a.details; if (typeof d === "string") { try { d = JSON.parse(d); } catch (e) { d = {}; } } return [d && d.tag, d && d.description, d && d.fileName, a.summary].join(" "); };

  const itens = [];
  const falhasSienge = {};
  for (const d of dist) {
    const un = String(d.id), ct = String(d.contract_id || ""), tit = String(d.distrato_titulo || "");
    const anexos = mapa.filter((m) => String(m.unit_id) === un || (ct && String(m.contract_id) === ct));
    const audUn = aud.filter((a) => a.action === "ANEXO_ENVIADO" && String(a.unit_id) === un).sort((a, b) => String(a.timestamp).localeCompare(String(b.timestamp)));
    const cancel = aud.filter((a) => a.action === "Cancelar contrato" && tit && String(a.title_id) === tit).sort((a, b) => String(a.timestamp).localeCompare(String(b.timestamp)))[0];
    let naoConferida = false;
    let cnd = anexos.some((m) => core.ehCnd([m.tag, m.description, m.file_name].join(" "))) || audUn.some((a) => core.ehCnd(textoAud(a)));
    const anterior = estado.itens[un] || {};
    if (!cnd && !anterior.cnd && core.prazoVencido(d.distrato_data, hoje, PRAZO - 1) && !o.semSienge) {
      // 30/12/2026: sem ?limit/offset (com eles o Sienge respondia 405). Se o Sienge falhar, a unidade fica "não conferida" e não gera aviso.
      try { cnd = (await siengeAnexosUnidade(un, o.fetch)).some((a) => core.ehCnd([a.description, a.name, a.fileName].join(" "))); }
      catch (e) { naoConferida = true; const k = String((e && (e.status || e.name)) || "erro"); falhasSienge[k] = (falhasSienge[k] || 0) + 1; console.warn("[distrato-cnd] anexos Sienge", k); }
    }
    if (anterior.cnd) cnd = true;
    const docDistrato = audUn.find((a) => core.ehDistratoDoc(textoAud(a)));
    let operador = "";
    if (!cnd && !cancel && !docDistrato && d.customer_id) {
      const r = await D.from("customer_notes").select("extra").eq("customer_id", String(d.customer_id)).not("extra->>operadorRetorno", "is", null).order("date", { ascending: false }).limit(1);
      operador = emailDoNome(r && !r.error && r.data && r.data[0] && r.data[0].extra && r.data[0].extra.operadorRetorno);
    }
    const resp = core.escolherResponsavel({ cancelamento: cancel && String(cancel.user_email || "").toLowerCase(), anexoDistrato: docDistrato && String(docDistrato.user_email || "").toLowerCase(), operador });
    let sit = core.situacao({ data: d.distrato_data }, cnd, hoje, PRAZO);
    if (sit === "pendente" && naoConferida) sit = "não conferida";
    const item = { unidadeId: un, cc: String(d.enterprise_id || ""), empreendimento: String(d.enterprise_name || ""), unidade: String(d.name || ""), titulo: tit,
      data: String(d.distrato_data || "").slice(0, 10), tipo: cancel || anexos.some((m) => /\bCEC\b/i.test(m.tag || "")) ? "Cancelamento" : "Distrato",
      cnd, situacao: sit, responsavel: resp.email, origem: resp.origem, avisadoEm: anterior.avisadoEm || null, avisos: anterior.avisos || 0 };
    if (sit === "pendente" && resp.email && core.deveAvisar(item.avisadoEm, hoje, PRAZO)) {
      if (!o.simular) {
        const r = await (o.push || require("../../lib/push")).enviar(resp.email, { titulo: "Distrato sem CND: " + item.unidade,
          corpo: (item.empreendimento ? item.empreendimento + " · " : "") + "distrato de " + item.data.split("-").reverse().join("/") + ". Suba a CND do IPTU na unidade pelo Assistente de Anexos.", url: "/", tag: "distrato-cnd-" + un }, { db: D });
        item.push = r;
      }
      item.avisadoEm = hoje; item.avisos++;
    }
    itens.push(item);
  }
  const novo = { atualizadoEm: new Date().toISOString(), hoje, itens: {} };
  itens.forEach((i) => { novo.itens[i.unidadeId] = i; });
  if (o.simular && o.gravarPrevia) {
    await D.from("configuracoes").upsert({ chave: CHAVE + "_previa", valor: Object.assign({}, novo, { simulado: true }), atualizado_em: new Date().toISOString(), atualizado_por: "distrato-cnd" }, { onConflict: "chave" });
  }
  if (!o.simular) {
    const g = await D.from("configuracoes").upsert({ chave: CHAVE, valor: novo, atualizado_em: new Date().toISOString(), atualizado_por: "distrato-cnd" }, { onConflict: "chave" });
    if (g.error) throw new Error(g.error.message);
  }
  const cont = (s) => itens.filter((i) => i.situacao === s).length;
  return { distratos: itens.length, comCnd: cont("com CND"), noPrazo: cont("no prazo"), pendentes: cont("pendente"), naoConferidas: cont("não conferida"), falhasSienge, avisados: itens.filter((i) => i.avisadoEm === hoje).length,
    semResponsavel: itens.filter((i) => i.situacao === "pendente" && !i.responsavel).length, itens: o.simular ? itens : undefined };
}

async function handler(req, res) {
  if (!base.cronAutorizado(req)) return res.status(401).json({ error: "Rotina não autorizada." });
  try {
    const u = new URL(req.url, "http://localhost");
    // Avisos só depois de ligados em configuracoes "juridico/distrato_cnd_config" {ligado:true}; antes disso grava a prévia.
    const { supabaseAdmin } = require("../../lib/supabase-admin");
    const cfg = await supabaseAdmin().from("configuracoes").select("valor").eq("chave", "juridico/distrato_cnd_config").maybeSingle();
    const ligado = !!(cfg && cfg.data && cfg.data.valor && cfg.data.valor.ligado === true);
    const simular = u.searchParams.get("simular") === "1" || !ligado;
    if (!cal.isBusinessDaySP(new Date()) && u.searchParams.get("simular") !== "1") return res.status(200).json({ pulado: "não é dia útil" });
    const r = await rodar({ simular, gravarPrevia: simular });
    r.itens = undefined;
    console.log("[distrato-cnd]", JSON.stringify(Object.assign({}, r, { itens: undefined })));
    return res.status(200).json(r);
  } catch (e) {
    console.error("[distrato-cnd]", e);
    return res.status(500).json({ error: String((e && e.message) || e) });
  }
}

module.exports = handler;
module.exports._t = { rodar };
