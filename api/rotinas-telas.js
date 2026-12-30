/* Rotinas que rodam telas do Integra no servidor (18/12/2026).
   rotina=caixa: Fluxo de caixa diário de cada empresa gerida pelo grupo, às 7h, 11h e 15h (Brasília), com o MESMO
   cálculo da tela (js/financeiro/caixa-diario.js rodando em lib/telas-servidor.js). Para cada empresa grava a foto
   caixa_app_posicao/<empresa> ("por: Rotina automática"), que o app de gestão (Saldo caixa) e o aviso de caixa
   da tela usam. Sienge só com GET: o servidor nunca grava no Sienge.

   rotina=pagamento: Gerar pagamento pré-conferido, dias úteis às 7h09. Roda a tela Gerar pagamento com o período
   padrão (Consultar + conferência de boletos, PIX e notas, inclusive o PDF da nota) e grava em configuracoes
   "gp_preconferencia/atual" o que foi conferido sem falha. Na busca do operador, o título sem alteração desde as 7h
   usa essa conferência; só os novos ou alterados são conferidos na hora. Não monta lote no Sienge, não grava lote
   no Integra e não mexe em lote existente.

   Rotas:
     GET /api/rotinas-telas?rotina=caixa            agendador da Vercel (CRON_SECRET).
     GET /api/rotinas-telas?rotina=caixa&force=1    refaz mesmo as empresas já feitas neste horário.
     POST /api/rotinas-telas?rotina=caixa           administrador logado no Integra (rodar agora).
     GET|POST /api/rotinas-telas?rotina=pagamento   idem, para a pré-conferência do Gerar pagamento.
   Andamento em configuracoes "rotinas_telas/caixa": { turno, feitas, erros, inicio, fim }. Se o tempo acabar antes
   da última empresa, a rotina chama a si mesma para continuar de onde parou (no máximo 3 vezes por turno). */
"use strict";
process.env.TZ = "America/Sao_Paulo";

const { supabaseAdmin } = require("../lib/supabase-admin");
const { conferirAcesso } = require("../lib/integra-auth");

const CHAVE = "rotinas_telas/caixa";
const ORCAMENTO_MS = 230000;
const MAX_CONTINUACOES = 3;

const fold = (s) => String(s || "").toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const hojeSP = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
const horaSP = () => Number(new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo", hour: "2-digit", hour12: false })) % 24;
/** Turno do dia: 07, 11 ou 15 (o último que já começou). */
function turnoAgora() {
  const h = horaSP();
  const t = h >= 15 ? "15" : h >= 11 ? "11" : "07";
  return hojeSP() + "T" + t;
}

function cronAutorizado(req) {
  const secret = process.env.CRON_SECRET || process.env.WARMUP_SECRET;
  if (!secret) return false;
  const auth = String((req.headers && req.headers.authorization) || "");
  const q = req.query && (req.query.secret || req.query.token);
  return auth === "Bearer " + secret || String(q || "") === secret;
}

async function ehAdministrador(email) {
  const r = await supabaseAdmin().from("usuarios").select("perfil, status").or("email.eq." + email + ",login_email.eq." + email).limit(1);
  const u = r && r.data && r.data[0];
  return !!(u && fold(u.status) === "ATIVO" && /^ADMINISTRADOR( PRINCIPAL)?$/.test(fold(u.perfil)));
}

async function lerAndamento(sb) {
  const r = await sb.from("configuracoes").select("valor").eq("chave", CHAVE).maybeSingle();
  return (r && r.data && r.data.valor) || {};
}
async function gravarAndamento(sb, v) {
  const r = await sb.from("configuracoes").upsert({ chave: CHAVE, valor: v }, { onConflict: "chave" });
  if (r && r.error) console.warn("[rotinas-telas] andamento: " + r.error.message);
}

/** Chama a própria rota para continuar (sem esperar a resposta). */
function continuar(req, n) {
  const secret = process.env.CRON_SECRET || process.env.WARMUP_SECRET;
  const host = (req.headers && (req.headers["x-forwarded-host"] || req.headers.host)) || "";
  if (!secret || !host) return Promise.resolve();
  const url = "https://" + host + "/api/rotinas-telas?rotina=caixa&continuacao=" + n;
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 4000);
  return fetch(url, { headers: { Authorization: "Bearer " + secret }, signal: ctl.signal })
    .catch(() => {})
    .finally(() => clearTimeout(t));
}

async function rodarCaixa(o) {
  const t0 = Date.now();
  const sb = supabaseAdmin();
  const turno = turnoAgora();
  const and = await lerAndamento(sb).catch(() => ({}));
  const mesmoTurno = and.turno === turno && !o.force;
  const feitas = new Set(mesmoTurno ? and.feitas || [] : []);
  const erros = Object.assign({}, mesmoTurno ? and.erros || {} : {});
  const continuacao = Number(o.continuacao) || 0;

  const T = require("../lib/telas-servidor");
  const w = await T.criar({ scripts: T.SCRIPTS_CAIXA });
  const App = w.FluxoCaixaDiarioApp;
  // A rotina publica as fotos ela mesma: a projeção não dispara o aviso nem o radar da tela.
  App._avisoDisparado = true;
  await App.ensureCompanies();
  const empresas = App.empresasGeridas().map((c) => ({ id: String(c.id), nome: c.name || c.nome || "" }));
  const pendentes = empresas.filter((e) => !feitas.has(e.id));
  const estado = { turno, feitas: Array.from(feitas), erros, total: empresas.length, inicio: mesmoTurno && and.inicio ? and.inicio : new Date().toISOString(), fim: null, por: o.por || "Rotina automática" };
  await gravarAndamento(sb, estado);

  let cursor = 0;
  let parou = false;
  const worker = async () => {
    while (cursor < pendentes.length) {
      if (Date.now() - t0 > ORCAMENTO_MS) { parou = true; return; }
      const e = pendentes[cursor++];
      try {
        const r = await App.projetarEmpresa(e.id);
        if (!r || r.erro) throw new Error((r && r.erro) || "sem resultado");
        const ok = await App.publicarFoto(r, true);
        if (!ok) throw new Error("não gravou a foto");
        feitas.add(e.id);
        delete erros[e.id];
      } catch (err) {
        erros[e.id] = String((err && err.message) || err).slice(0, 200);
      }
    }
  };
  await Promise.all([worker(), worker()]);

  estado.feitas = Array.from(feitas);
  estado.erros = erros;
  estado.chamadasSienge = (w._telasServidor && w._telasServidor.chamadas) || 0;
  const faltam = empresas.filter((e) => !feitas.has(e.id) && !erros[e.id]).length;
  if (!faltam) estado.fim = new Date().toISOString();
  await gravarAndamento(sb, estado);
  return { ok: true, turno, total: empresas.length, feitas: estado.feitas.length, erros, faltam, parou, continuacao, ms: Date.now() - t0 };
}

const ORCAMENTO_PAG_MS = 270000;

async function rodarPagamento() {
  const t0 = Date.now();
  const sb = supabaseAdmin();
  const T = require("../lib/telas-servidor");
  const w = await T.criar({ scripts: T.SCRIPTS_PAGAMENTO, pdf: true });
  const G = w.GerarPagamentoApp;
  G._servidor = true;
  // Na rotina nada é gravado em lote: a conferência de lote excluído no Sienge fica para a tela do operador.
  G.conferirLotesExcluidosNoSienge = async () => {};
  await G.load();
  if (G.state.error) throw new Error(G.state.error);
  const p = G.periodoPadrao();
  G.state.startDate = p.start;
  G.state.endDate = p.end;
  await G.consultarTitulos();
  if (G.state.erroTitulos) throw new Error(G.state.erroTitulos);
  // A conferência roda em segundo plano (validarPagamentos): espera terminar ou o tempo acabar.
  await new Promise((r) => setTimeout(r, 500));
  while (G.state.validacao && G.state.validacao.rodando && Date.now() - t0 < ORCAMENTO_PAG_MS) await new Promise((r) => setTimeout(r, 1000));
  const parcial = !!(G.state.validacao && G.state.validacao.rodando);
  G.state.gen += 1; // para a conferência que ainda estiver rodando
  const doc = G.montarPreconferencia();
  doc.parcial = parcial;
  doc.titulos = G.state.titulos.length;
  await w.DadosNucleo.gravarConfig(G.PRE_ID, doc, {}, G.PRE_COLECAO);
  const v = G.state.validacao || {};
  const resumo = { ok: true, dia: doc.dia, periodo: doc.periodo, titulos: doc.titulos, conferidos: Object.keys(doc.itens).length,
    falhas: v.falhas || 0, parcial, chamadasSienge: (w._telasServidor && w._telasServidor.chamadas) || 0, ms: Date.now() - t0 };
  await sb.from("configuracoes").upsert({ chave: "rotinas_telas/pagamento", valor: Object.assign({ em: new Date().toISOString() }, resumo) }, { onConflict: "chave" });
  return resumo;
}

async function handler(req, res) {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  const q = req.query || {};
  try {
    const rotina = String(q.rotina || "caixa");
    if (rotina !== "caixa" && rotina !== "pagamento" && rotina !== "caucao" && rotina !== "central-email") return res.status(400).json({ error: "Rotina desconhecida." });
    // 26/12/2026: respostas da Central de comunicados neste servidor de 5 min. No de 60 s ela parava aos 45 s em toda
    // rodada e deixava conferência para a seguinte. Mesmo código (api/_lib/central-email-confirmacoes.js), prazo de 4 min.
    // Só pela senha da rotina (a conferência manual continua pelo botão da Central).
    if (rotina === "central-email") {
      if (!cronAutorizado(req)) return res.status(401).json({ error: "unauthorized" });
      req.prazoCentralEmailMs = 240000;
      // 30/12/2026: Teams recusado no aviso interno de distrato sai sozinho na rodada seguinte (sem depender de botão).
      try {
        const { supabaseAdmin } = require("../lib/supabase-admin");
        const rt = await require("./_lib/distrato-aviso").reenviarTeams({ sb: supabaseAdmin(), por: "rotina" });
        if (rt.tentados) console.log("[distrato-aviso] reenvio Teams " + JSON.stringify({ tentados: rt.tentados, enviados: rt.enviados, erros: rt.erros.length }));
      } catch (eT) { console.warn("[distrato-aviso] reenvio Teams: " + eT.message); }
      // 30/12/2026 (Israel): selos da WeSend sobem para a unidade no Sienge aqui no servidor (o que as rodadas
      // anteriores já confirmaram), sem depender de alguém abrir o Acompanhamento. Até 40 s; falha não derruba a rotina.
      const t0 = Date.now();
      try {
        const rs = await require("./_lib/selos-sienge").rodar({ prazoMs: 40000 });
        if (rs.candidatos || rs.erros.length) console.log("[selos-sienge] " + JSON.stringify({ candidatos: rs.candidatos, enviados: rs.enviados, erros: rs.erros }).slice(0, 1500));
      } catch (eS) { console.warn("[selos-sienge] " + String((eS && eS.message) || eS).slice(0, 300)); }
      req.prazoCentralEmailMs = Math.max(150000, 240000 - (Date.now() - t0));
      return require("./_lib/central-email-confirmacoes")(req, res);
    }
    let por = "Rotina automática";
    if (!cronAutorizado(req)) {
      if (req.method !== "POST") return res.status(401).json({ error: "unauthorized" });
      const acesso = await conferirAcesso(req);
      const email = acesso.ok ? String(acesso.email || "").trim().toLowerCase() : "";
      if (!email) return res.status(401).json({ error: "Faça login no Integra." });
      if (!(await ehAdministrador(email))) return res.status(403).json({ error: "Só o administrador roda esta rotina." });
      req.integraEmail = email;
    }
    // 24/12/2026: batimento da caução neste servidor de 5 min: a leitura em massa do Sienge passou de 60 s (78 s em
    // 18/12) e a rodada morria antes de prorrogar. Mesmo código (lib/caucao-batimento.js), mesma trava, mesmas regras;
    // só o prazo para as prorrogações sobe de 50 s para 4 min. Forçar ou simular continua exigindo a senha da rotina.
    if (rotina === "caucao") {
      req.caucaoLimiteMs = 240000;
      return require("../lib/caucao-batimento")(req, res);
    }
    if (rotina === "pagamento") return res.status(200).json(await rodarPagamento());
    const force = q.force === "1" || q.force === "true";
    const continuacao = Number(q.continuacao) || 0;
    const r = await rodarCaixa({ force, continuacao, por });
    if (r.parou && r.faltam && continuacao < MAX_CONTINUACOES) await continuar(req, continuacao + 1);
    // 24/12/2026: amostra diária dos últimos reparcelamentos do Sienge (só leitura), aqui no servidor de 5 min e com
    // limite rígido de 60 s (na rotina de 60 s da caixa de recebimentos ela estourava o tempo).
    else if (!r.parou) {
      // 26/12/2026: 60 s não bastavam (leu 8 de 13 empresas e esgotou). Usa o que sobra dos 5 min do servidor,
      // com folga de 25 s, até 2 min; com menos de 30 s livres, fica para a próxima rodada.
      const livre = Math.min(120000, 275000 - (Number(r.ms) || 0));
      if (livre >= 30000) {
        try { r.remade = await require("../lib/remade-amostra").comLimite({ orcamentoMs: livre - 15000 }, livre); } catch (e) { r.remade = { erro: String(e.message || e).slice(0, 200) }; }
      } else r.remade = { naoRodou: true, motivo: "sem tempo livre na rodada", livreMs: livre };
    }
    // 26/12/2026: registra o resultado da amostra (ou por que não rodou) para o diagnóstico diário.
    if (r && !(r.parou && r.faltam && continuacao < MAX_CONTINUACOES)) {
      await require("../lib/remade-amostra").registrar(r.remade || { naoRodou: true, parou: r.parou, faltam: r.faltam, continuacao });
      console.log("[remade] " + JSON.stringify(r.remade || { naoRodou: true, parou: r.parou }).slice(0, 500));
    }
    return res.status(200).json(r);
  } catch (e) {
    console.error("[rotinas-telas]", e);
    return res.status(500).json({ error: String((e && e.message) || e) });
  }
}

module.exports = function (req, res) {
  const RS = require("../lib/rotinas-saude");
  const rotina = String((req.query && req.query.rotina) || "caixa");
  if (RS.ehCron(req)) return RS.rodarComRegistro("rotinas-telas?rotina=" + rotina, handler, req, res, { limiteMs: 300000 });
  // A caução disparada pela rotina da manhã (senha interna) fica registrada na Saúde das rotinas; a simulação não.
  const q = req.query || {};
  if (rotina === "caucao" && cronAutorizado(req) && q.simular !== "1" && q.simular !== "true") {
    return RS.rodarComRegistro("caucao-batimento", handler, req, res, { limiteMs: 300000 });
  }
  return handler(req, res);
};
module.exports.config = { maxDuration: 300 };
module.exports._interno = { rodarCaixa, rodarPagamento, turnoAgora };
