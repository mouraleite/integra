/* Uma única função da Vercel. /api/sienge-proxy, /api/scod-proxy e as demais
   continuam no mesmo endereço; o rewrite manda tudo para cá. O código fica em api/_lib. */
const rotas = {
  "sienge-proxy": require("./_lib/sienge-proxy"),
  "sienge-upload": require("./_lib/sienge-upload"),
  "github-leitura": require("./_lib/github-leitura"),
  "central-email-enviar": require("./_lib/central-email-enviar"),
  "remessa-avulsa-email": require("./_lib/remessa-avulsa-email"),
  "compromissario-prefeitura-email": require("./_lib/compromissario-prefeitura-email"),
  "tag-aprovada-email": require("./_lib/tag-aprovada-email"),
  "reneg-liberacao-email": require("./_lib/reneg-liberacao-email"),
  "reneg-liberacao-conversa": require("./_lib/reneg-liberacao-conversa"),
  "central-email-confirmacoes": require("./_lib/central-email-confirmacoes"),
  // Público adimplentes/quitados da Central de e-mail (Posição de Estoque do Comercial).
  "central-email-publico": require("./_lib/central-email-publico"),
  // Rotina automática (cron a cada 30 min): lê confirmações e respostas dos clientes. Fora do ROTAS_COM_LOGIN:
  // protegida pelo CRON_SECRET dentro da própria rota.
  "central-email-respostas": require("./_lib/central-email-confirmacoes"),
  // Caixa recebimentos@: respostas de clientes na home do operador (login) e rotina de leitura (cron, CRON_SECRET).
  "caixa-recebimentos": require("./_lib/caixa-recebimentos"),
  "caixa-recebimentos-rotina": require("./_lib/caixa-recebimentos"),
  // Dommus Conecta (WhatsApp oficial): envio pela Central e pela Agenda (login) e rotina das respostas (cron).
  "dommus": require("./_lib/dommus"),
  "dommus-rotina": require("./_lib/dommus"),
  // Imagem de rastreio de abertura: pública (leitor de e-mail do cliente), protegida pela assinatura do id.
  "email-aberto": require("./_lib/email-aberto"),
  "sienge-builder-proxy": require("./_lib/sienge-builder-proxy"),
  "sync-customers": require("./_lib/sync-customers"),
  "sync-creditors": require("./_lib/sync-creditors"),
  "cvcrm-proxy": require("./_lib/cvcrm-proxy"),
  "scod-proxy": require("./_lib/scod-proxy"),
  "clicksign": require("./_lib/clicksign"),
  // Notificações da Clicksign: fora do ROTAS_COM_LOGIN, protegidas pela assinatura HMAC (CLICKSIGN_WEBHOOK_SECRET).
  "clicksign-webhook": require("./_lib/clicksign-webhook"),
  "wesend-webhook": require("./_lib/wesend-webhook"),
  "clicksign-rotina": require("./_lib/clicksign-rotina"),
  "proxy-download": require("./_lib/proxy-download"),
  "bcb-sgs": require("./_lib/bcb-sgs"),
  "cnpj": require("./_lib/bcb-sgs"),
  "controle-comissao": require("./_lib/controle-comissao"),
  "participacoes": require("./_lib/participacoes"),
  "morning-warmup": require("./_lib/morning-warmup"),
  "caucao-batimento": require("./_lib/morning-warmup"),
  "distrato-followup": require("./_lib/morning-warmup"),
  "valor-receber": require("./_lib/morning-warmup"),
  "titulos-incompletos-batimento": require("./_lib/morning-warmup"),
  "reembolso-batimento": require("./_lib/morning-warmup"),
  "antecipacoes-batimento": require("./_lib/morning-warmup"),
  "remessa-avulsa-batimento": require("./_lib/morning-warmup"),
  "remessa-avulsa-auto": require("./_lib/morning-warmup"),
  "relatorio-inicio-semanal": require("./_lib/morning-warmup"),
  "relatorio-envio-teste": require("./_lib/morning-warmup"),
  // Risco de distrato do Integra no celular: rotina das 7h (CRON_SECRET) e botão Atualizar do app (login).
  "risco-cancelamento": require("./_lib/morning-warmup"),
  "marketing-budget-celular": require("./_lib/morning-warmup"),
  // 10/12/2026: batimento de vendas e distratos (comercial_batimento): rotina das 7h e pedido do app (login).
  "comercial-batimento": require("./_lib/morning-warmup"),
  // Cartão de crédito: lembrete semanal de despesas sem título (o semanal pelo batimento das 7h; o teste com login).
  "cartao-lembrete-semanal": require("./_lib/cartao-lembrete"),
  "cartao-lembrete-teste": require("./_lib/cartao-lembrete"),
  "estoque-batimento": require("./_lib/estoque-batimento"),
  "rydoo-email": require("./_lib/rydoo-email"),
  // 17/12/2026: Honorários externos: e-mail de faturamento ao financeiro (login).
  "honorarios-email": require("./_lib/honorarios-email"),
  // 17/12/2026: Anexos: classificar o documento (TAG, pessoa e data) pela 1ª página (login).
  "anexos-classificar": require("./_lib/anexos-classificar"),
  "webro-print-conferir": require("./_lib/webro-print-conferir"),
  // Login Microsoft -> token do Supabase. Confere o login dentro da própria rota (sempre bloqueia).
  "supabase-token": require("./_lib/supabase-token"),
  "orion-parecer": require("./_lib/orion-parecer"),
  "orion-urbanistico-email": require("./_lib/orion-urbanistico-email"),
  // Publicar na produção: confere login + perfil ADMINISTRADOR dentro da própria rota.
  "publicar": require("./_lib/publicar"),
  // Blocos interligados do pedido de envio: confere o login dentro da própria rota (e responde ao CORS das bolhas).
  "envio-blocos": require("./_lib/envio-blocos"),
  // Resumo do pedido de envio por módulo e item do menu (IA): login do Integra; administrador ou quem pediu.
  "resumo-envio": require("./_lib/resumo-envio"),
  "central-email-ia": require("./_lib/central-email-ia"),
  // Book de resultados: PowerPoint → PDF pelo Microsoft 365 (confere o login dentro da própria rota).
  "book-pdf": require("./_lib/book-pdf"),
  // Anotações dos parceiros (lista InformacoesParceiros do SharePoint) para o relatório de Parceiro do Resumo (Projetos).
  "parceiros-anotacoes": require("./_lib/parceiros-anotacoes"),
  // Link público da vistoria (cliente sem login): fica FORA do ROTAS_COM_LOGIN de propósito.
  // Protegido pelo id da vistoria + conferências na própria rota (status, caminho das fotos, limite por IP).
  "vistoria-publica": require("./_lib/vistoria-publica"),
  // Arquivos do bucket privado (link /arquivo?p=...): confere o token do Supabase (cookie) dentro da própria rota.
  "arquivo": require("./_lib/arquivo"),
  // Portal do parceiro no celular: fica FORA do ROTAS_COM_LOGIN de propósito (lá só entra @mouraleite).
  // Confere o login Microsoft dentro da própria rota e só libera e-mail cadastrado em parceiros_acesso.
  "parceiro": require("./_lib/parceiro"),
  // Área do cliente (comprador): fica FORA do ROTAS_COM_LOGIN de propósito. Login por CPF + código enviado ao
  // e-mail do Sienge, sessão própria e conferência do dono de cada título dentro da própria rota.
  "cliente": require("./_lib/cliente"),
  "cliente-confirmar": require("./_lib/cliente-cadastro-fluxo"),
  "cliente-autorizar": require("./_lib/cliente-cadastro-bot"),
  // Envios automáticos e lembretes que o cliente agenda: rotina diária (cron, CRON_SECRET).
  "cliente-agenda-rotina": require("./_lib/cliente-agenda"),
  // 13/12/2026: Relacionamento › Solicitações pelo app (login do Integra) e a rotina que confere assinaturas e o
  // Sienge (cron, CRON_SECRET dentro da própria rota; fora do ROTAS_COM_LOGIN).
  "solicitacoes-app": require("./_lib/solicitacoes-app"),
  "solicitacoes-app-rotina": require("./_lib/solicitacoes-app"),
  // 14/12/2026: Compras › Dashboard: batimento diário das notas (cron às 7h + rede de segurança; CRON_SECRET na rota).
  "compras-dashboard-rotina": require("./_lib/compras-dashboard-rotina"),
  "carteira-rotina": require("./_lib/carteira-rotina"),
  "carteira-recalcular": require("./_lib/carteira-rotina").recalcular,
  "carteira-repactuacao": require("./_lib/carteira-repactuacao"),
  "webro-diagnostico": require("./_lib/webro-diagnostico"),
  "distrato-cnd": require("./_lib/distrato-cnd"),
  "carteira-repactuacao-refazer": require("./_lib/carteira-repactuacao").refazer,
  // Estimativa de repasse aos parceiros: rotina (cron, CRON_SECRET) e consulta/rodar pelo administrador (login).
  "repasse-estimativa-rotina": require("./_lib/repasse-estimativa"),
  "repasse-estimativa": require("./_lib/repasse-estimativa"),
  "painel-pagamentos": require("./_lib/painel-pagamentos"),
  "painel-pagamentos-rotina": require("./_lib/painel-pagamentos"),
  // Base de conhecimento do assistente (roteiro): login do Integra.
  "ia-base": require("./_lib/ia-base"),
  // Monitor do Conecta (Claude lê as conversas do dia): rotina (cron, CRON_SECRET) e "Rodar agora" (só administrador,
  // conferido dentro da rota com o login do gateway).
  "conecta-monitor": require("./_lib/conecta-monitor"),
  "conecta-monitor-rotina": require("./_lib/conecta-monitor"),
  // Pergunte ao Integra (app de gestão): Claude responde com as telas e os números que o perfil da pessoa libera.
  "pergunte": require("./_lib/pergunte"),
  "bc-montar": require("./_lib/bc-montar"),
  "gp-analise": require("./_lib/gp-analise"),
  "reneg-final": require("./_lib/reneg-final"),
  // Financiamento › Financiamentos em potencial (lotes sem construção pelo satélite): login do Integra, permissão na rota.
  "financiamento-potencial": require("./_lib/financiamento-potencial"),
  // 13/12/2026: rotina diária do satélite (foto nova da Esri, a validar, aviso ao administrador principal); cron, CRON_SECRET.
  "financiamento-potencial-rotina": require("./_lib/financiamento-potencial-rotina"),
  // Regra do app de vistoria: rotina diária (cron, CRON_SECRET) e push do app (login).
  "vistoria-ciclo": require("./_lib/vistoria-ciclo"),
  "vistoria-app": require("./_lib/vistoria-ciclo"),
  // Check list de lotes do estoque: rotina diária (cron, CRON_SECRET) e tela do app (login).
  "checklist-estoque-rotina": require("./_lib/checklist-estoque"),
  "checklist-estoque": require("./_lib/checklist-estoque"),
  // Sienge × CV e Reservas CV: rotina (cron, CRON_SECRET) e leitura no app/Integra (login).
  "cv-estoque-rotina": require("./_lib/cv-estoque"),
  "cv-estoque": require("./_lib/cv-estoque"),
  "estoque-situacao": require("./_lib/estoque-situacao"),
  // SDR no app de gestão: buscar cliente por nome ou CPF/CNPJ e ver o score (login + menu SDR).
  "sdr-cliente": require("./_lib/sdr-cliente"),
  // 22/12/2026: reserva do lote no Integra (separado / interesse) e aviso quando o lote volta (login + permissão da Fila).
  "sdr-lote-reserva": require("./_lib/sdr-lote-reserva"),
  "aprovacoes": require("./_lib/aprovacoes"),
  // 15/12/2026: relatório em PDF avisado pelo push do app. "aviso-pdf" abre pelo token do link (sem login);
  // "aviso-pdf-rotina" (cron, CRON_SECRET) manda o push e prepara os dados do Sienge pedidos.
  "aviso-pdf": require("./_lib/aviso-pdf"),
  "aviso-pdf-rotina": require("./_lib/aviso-pdf"),
  "rotinas-saude": require("./_lib/rotinas-saude"),
  // 23/12/2026: respostas dos parceiros aos e-mails de relatório (pop-up do administrador principal).
  "parceiro-respostas": require("./_lib/parceiro-respostas"),
  "meta-previa": require("./_lib/meta-previa"),
  // 23/12/2026: rotas de lucro entre empresas do grupo (Contábil › Operações intercompany), só administrador.
  "intercompany-rotas": require("./_lib/intercompany-rotas"),
  // 23/12/2026: sugestão do de-para do parceiro pelos lançamentos contábeis do Sienge (só leitura lá).
  "depara-sugestao": require("./_lib/depara-sugestao"),
  // 23/12/2026: menu Gamificação do app (Sou colaborador): banco do portal de gamificação, mesmo login do app.
  "gamificacao": require("./_lib/gamificacao"),
  "sprint-teams": require("./_lib/sprint-teams"),
  // 30/12/2026: aviso interno de distrato por cláusula suspensiva (Teams Comunicação Distratos + e-mail).
  "distrato-aviso": require("./_lib/distrato-aviso")
};

const { conferirAcesso, modoBloqueio, usuarioAtivoIntegra } = require("../lib/integra-auth");
const crypto = require("crypto");

// 24/12/2026: rotinas que também têm botão nas telas. Com a senha interna (Bearer CRON_SECRET: agendador da Vercel,
// chamada encadeada do morning-warmup, workflow do GitHub) passam direto; sem ela, exigem o login do Integra.
const ROTAS_LOGIN_OU_CRON = new Set(["caucao-batimento", "estoque-batimento"]);
function bearerCron(req) {
  const seg = String(process.env.CRON_SECRET || process.env.WARMUP_SECRET || "");
  if (!seg) return false;
  const a = Buffer.from(String((req.headers && req.headers.authorization) || ""));
  const b = Buffer.from("Bearer " + seg);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// Rotas usadas pelas telas do Integra que acessam sistemas com senha (Sienge, SCOD, CV, Clicksign...).
// As rotinas automáticas (morning-warmup, estoque-batimento...) seguem protegidas pelo CRON_SECRET.
// proxy-download fica fora: o boleto/extrato abre numa aba nova, que não leva o login. Ele só aceita
// links do próprio Sienge (que já trazem a chave do relatório), então não serve de passagem para outros sites.
const ROTAS_COM_LOGIN = new Set([
  "sienge-proxy", "sienge-upload", "github-leitura", "central-email-enviar", "central-email-confirmacoes", "central-email-publico", "caixa-recebimentos", "dommus", "remessa-avulsa-email", "compromissario-prefeitura-email", "sienge-builder-proxy", "sync-customers", "sync-creditors",
  "cvcrm-proxy", "scod-proxy", "clicksign", "estoque-situacao",
  "controle-comissao", "participacoes", "rydoo-email", "relatorio-envio-teste", "cartao-lembrete-teste", "risco-cancelamento", "marketing-budget-celular", "comercial-batimento", "tag-aprovada-email", "reneg-liberacao-email", "reneg-liberacao-conversa", "orion-parecer", "orion-urbanistico-email", "ia-base", "conecta-monitor", "pergunte", "bc-montar", "gp-analise", "reneg-final", "financiamento-potencial", "resumo-envio", "vistoria-app", "checklist-estoque", "cv-estoque", "solicitacoes-app", "sdr-cliente", "sdr-lote-reserva", "aprovacoes", "painel-pagamentos", "repasse-estimativa", "rotinas-saude", "depara-sugestao", "intercompany-rotas", "parceiro-respostas", "meta-previa", "carteira-recalcular", "carteira-repactuacao-refazer", "honorarios-email", "anexos-classificar", "central-email-ia", "parceiros-anotacoes", "sprint-teams", "distrato-aviso", "webro-print-conferir"
]);

module.exports.config = {
  api: { bodyParser: false }
};

function ler(req) {
  const raw = String(req.url || "");
  const q = raw.indexOf("?");
  const itens = q < 0 ? [] : raw.slice(q + 1).split("&").filter(Boolean);
  let caminho = "";
  const resto = [];
  itens.forEach((item) => {
    const eq = item.indexOf("=");
    const key = decodeURIComponent((eq < 0 ? item : item.slice(0, eq)).replace(/\+/g, " "));
    const val = eq < 0 ? "" : item.slice(eq + 1);
    if (key === "path" && !caminho) caminho = decodeURIComponent(val.replace(/\+/g, " "));
    else resto.push(item);
  });
  if (!caminho && req.query && req.query.path) {
    caminho = Array.isArray(req.query.path) ? req.query.path.join("/") : String(req.query.path);
  }
  return { caminho, busca: resto.length ? "?" + resto.join("&") : "" };
}

module.exports = async function handler(req, res) {
  const { caminho, busca } = ler(req);
  const pedacos = String(caminho || "").split("/").filter(Boolean);
  const nome = pedacos[0] || "";
  const fn = rotas[nome];
  if (!fn) {
    res.statusCode = 404;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(JSON.stringify({ error: "Rota não encontrada." }));
    return;
  }
  const sub = pedacos.slice(1).join("/");
  req.url = "/api/" + nome + (sub ? "/" + sub : "") + busca;

  const precisaLogin = ROTAS_COM_LOGIN.has(nome) || (ROTAS_LOGIN_OU_CRON.has(nome) && !bearerCron(req));
  if (precisaLogin && String(req.method || "").toUpperCase() !== "OPTIONS") {
    const acesso = await conferirAcesso(req);
    // Com o bloqueio ligado, não basta ser conta Microsoft da empresa: precisa estar cadastrado e ativo no Integra.
    if (acesso.ok && acesso.motivo === "ok" && modoBloqueio()) {
      const ativo = await usuarioAtivoIntegra(acesso.email);
      if (ativo === false) Object.assign(acesso, { ok: false, motivo: "nao-cadastrado-ou-inativo" });
    }
    try { res.setHeader("X-Integra-Auth", acesso.motivo); } catch (e) {}
    // Quem fez o pedido (para o registro de quem enviou); só vale quando o login foi confirmado.
    req.integraEmail = acesso.ok ? String(acesso.email || "") : "";
    if (!acesso.ok) {
      const bloquear = modoBloqueio();
      console.warn("[integra-auth] " + JSON.stringify({
        acao: bloquear ? "bloqueado" : "so-registro",
        motivo: acesso.motivo,
        email: acesso.email || "",
        rota: nome,
        metodo: req.method,
        caminho: ("/" + sub).slice(0, 120),
        origem: req.headers.origin || req.headers.referer || "",
        ip: String(req.headers["x-forwarded-for"] || "").split(",")[0].trim(),
        navegador: String(req.headers["user-agent"] || "").slice(0, 120)
      }));
      if (bloquear) {
        res.statusCode = acesso.motivo === "nao-cadastrado-ou-inativo" ? 403 : 401;
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.end(JSON.stringify({ error: acesso.motivo === "nao-cadastrado-ou-inativo"
          ? "Seu usuário não está cadastrado ou está inativo no Integra."
          : "Faça login no Integra para acessar este recurso." }));
        return;
      }
    }
  }
  // 16/12/2026: Saúde das rotinas: cada cron da Vercel registra início e fim (lib/rotinas-saude.js).
  const RS = require("../lib/rotinas-saude");
  // 24/12/2026: as rotinas disparadas pela rotina da manhã (senha interna, sem o agendador) também ficam registradas.
  const chaveRS = RS.chaveDe(nome, busca);
  if (RS.ehCron(req) || (RS.INTERNAS[chaveRS] && bearerCron(req))) return RS.rodarComRegistro(chaveRS, fn, req, res, { limiteMs: 60000 });
  return fn(req, res);
};

