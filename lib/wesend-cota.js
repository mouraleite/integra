/* Cota mensal da WeSend (padrão 400 disparos por mês em cada canal: e-mail e WhatsApp).
   Configuração em configuracoes, chave "wesend_cota":
     { email: { limiteMensal, alertaPct }, whatsapp: { limiteMensal, alertaPct }, emailsAlerta: [..], alertas: { "AAAA-MM:canal:80": iso } }
   O contador é a própria tabela central_email_envios (fonte da verdade, nunca fica fora de sincronia):
   - e-mail: envios com status "enviado" e canal "wesend" no mês (cada envio conta 1, com quantos CCs tiver);
   - WhatsApp: envios do mês com o WhatsApp da WeSend emitido (extra.whats.status diferente de vazio/erro/cota).
   Só o servidor grava (rota central-email-enviar, administrador). */
const { supabaseAdmin } = require("./supabase-admin");

const PADRAO = { limiteMensal: 400, alertaPct: 80 };
const CANAIS = ["email", "whatsapp"];

function mesBrasil() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit" }).format(new Date()).slice(0, 7);
}

function normalizar(cfg) {
  const c = cfg && typeof cfg === "object" ? cfg : {};
  const canal = (x, legado) => {
    const o = Object.assign({}, legado || {}, x || {});
    const lim = Math.round(Number(o.limiteMensal));
    const pct = Math.round(Number(o.alertaPct));
    return {
      limiteMensal: Number.isFinite(lim) && lim >= 0 ? Math.min(100000, lim) : PADRAO.limiteMensal,
      alertaPct: Number.isFinite(pct) && pct >= 1 && pct <= 100 ? pct : PADRAO.alertaPct
    };
  };
  // Formato antigo { limiteMensal, alertaPct } vale para o e-mail.
  const legado = c.limiteMensal != null ? { limiteMensal: c.limiteMensal, alertaPct: c.alertaPct } : null;
  return {
    email: canal(c.email, legado),
    whatsapp: canal(c.whatsapp),
    emailsAlerta: (Array.isArray(c.emailsAlerta) ? c.emailsAlerta : []).map((e) => String(e).trim().toLowerCase())
      .filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)).slice(0, 10),
    alertas: c.alertas && typeof c.alertas === "object" ? c.alertas : {}
  };
}

async function lerConfig() {
  const r = await supabaseAdmin().from("configuracoes").select("valor").eq("chave", "wesend_cota").maybeSingle();
  if (r && r.error) throw new Error("Não consegui ler a cota da WeSend: " + r.error.message);
  let v = r && r.data ? r.data.valor : null;
  if (typeof v === "string") { try { v = JSON.parse(v); } catch (e) { v = null; } }
  return normalizar(v);
}

async function gravarConfig(cfg) {
  const valor = normalizar(cfg);
  const r = await supabaseAdmin().from("configuracoes").upsert({ chave: "wesend_cota", valor }, { onConflict: "chave" });
  if (r && r.error) throw new Error("Não consegui gravar a cota da WeSend: " + r.error.message);
  return valor;
}

async function contar(canal, mes) {
  const ini = (mes || mesBrasil()) + "-01";
  const d = new Date(ini + "T12:00:00Z");
  d.setUTCMonth(d.getUTCMonth() + 1);
  const fim = d.toISOString().slice(0, 10);
  let q = supabaseAdmin().from("central_email_envios").select("id", { count: "exact", head: true }).gte("dia", ini).lt("dia", fim);
  if (canal === "whatsapp") q = q.not("extra->whats->>enviadoEm", "is", null);
  else q = q.eq("status", "enviado").eq("extra->>canal", "wesend");
  const r = await q;
  if (r && r.error) throw new Error("Não consegui contar os disparos da WeSend: " + r.error.message);
  return Number(r.count) || 0;
}

function nivel(usados, c) {
  if (c.limiteMensal > 0 && usados >= c.limiteMensal) return "esgotada";
  if (c.limiteMensal > 0 && usados * 100 >= c.limiteMensal * c.alertaPct) return "alerta";
  return "ok";
}

// Estado dos dois canais no mês: { mes, email: { limiteMensal, alertaPct, usados, restante, nivel }, whatsapp: {...}, emailsAlerta }
async function estado() {
  const cfg = await lerConfig();
  const mes = mesBrasil();
  const saida = { mes, emailsAlerta: cfg.emailsAlerta };
  for (const canal of CANAIS) {
    const c = cfg[canal];
    const usados = await contar(canal, mes);
    saida[canal] = Object.assign({}, c, { usados, restante: Math.max(0, c.limiteMensal - usados), nivel: nivel(usados, c) });
  }
  return saida;
}

/* Contador de um pedido de envio: lê uma vez e soma localmente a cada disparo, para o lote não passar do limite.
   reservar(canal) -> { ok, usados, limite, cruzouAlerta } */
async function contador() {
  const cfg = await lerConfig();
  const mes = mesBrasil();
  const usados = {};
  const reservar = async (canal) => {
    const c = cfg[canal] || PADRAO;
    if (usados[canal] == null) usados[canal] = await contar(canal, mes);
    if (c.limiteMensal > 0 && usados[canal] + 1 > c.limiteMensal) return { ok: false, usados: usados[canal], limite: c.limiteMensal };
    const antes = usados[canal];
    usados[canal] += 1;
    const lim = c.limiteMensal * c.alertaPct;
    return { ok: true, usados: usados[canal], limite: c.limiteMensal, cruzouAlerta: c.limiteMensal > 0 && antes * 100 < lim && usados[canal] * 100 >= lim };
  };
  // Disparo que falhou depois de reservado não conta.
  const devolver = (canal) => { if (usados[canal] > 0) usados[canal] -= 1; };
  return { cfg, mes, reservar, devolver };
}

// Aviso por e-mail ao cruzar o alerta ou esgotar (uma vez por mês, canal e nível), para emailsAlerta.
async function avisar(canal, tipo, usados, limite) {
  const cfg = await lerConfig();
  const chave = mesBrasil() + ":" + canal + ":" + tipo;
  if (cfg.alertas[chave] || !cfg.emailsAlerta.length) return false;
  cfg.alertas[chave] = new Date().toISOString();
  await gravarConfig(cfg);
  try {
    const { graphMailConfigured, sendMail } = require("./graph-mail");
    if (!graphMailConfigured()) return false;
    const nome = canal === "whatsapp" ? "WhatsApp da WeSend" : "e-mail da WeSend";
    await sendMail({
      to: cfg.emailsAlerta.join(","),
      subject: tipo === "esgotada" ? "Cota da " + nome + " esgotada (" + usados + " de " + limite + ")" : "Cota da " + nome + " perto do limite (" + usados + " de " + limite + ")",
      html: "<p>A cota mensal do " + nome + " está em <b>" + usados + " de " + limite + "</b> disparos neste mês.</p>"
        + (tipo === "esgotada" ? "<p>Os envios por este canal ficam parados até a virada do mês ou até o administrador subir o limite na Central de e-mail (aba WeSend).</p>" : "")
    });
    return true;
  } catch (e) {
    console.warn("[wesend-cota] aviso " + String((e && e.message) || e).slice(0, 160));
    return false;
  }
}

module.exports = { PADRAO, CANAIS, mesBrasil, normalizar, lerConfig, gravarConfig, contar, estado, contador, avisar, nivel };
