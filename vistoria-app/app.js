/*
 * Integra no celular (instalável no iPhone e no Android, sem loja). Começou como o app de vistorias.
 * - Entra com a conta Microsoft da Moura Leite (o mesmo aplicativo do Azure usado pelo Integra).
 * - Só libera quem está no cadastro de usuários do Integra e ativo. Cada aba segue o perfil do Integra
 *   (MODULOS abaixo): Vistoria (marcado como de construção ou menu Vistoria) e Vendas (Dashboard Comercial).
 * - Dados no Supabase (supabase-client.js + dados-nucleo/dados-engenharia), com o token Microsoft deste app.
 * - Mostra as vistorias atribuídas a essa pessoa em "Vistoria (app)" no Integra (campo app.responsavelEmail).
 * - "Fazer vistoria" abre a mesma página de fotos do link (vistoria.html?id=...&app=1): o Integra valida igual.
 */
(function () {
  "use strict";

  const AZURE = {
    clientId: "643259b4-6f72-4f25-8a2d-ac131a34f169",
    tenantId: "34bf99e3-12de-4814-ab19-0d0f90fab15b"
  };
  // 16/12/2026: o link do app é /gestao (apelido da pasta vistoria-app). O retorno do login Microsoft continua em
  // /vistoria-app/ (endereço liberado no Azure); depois do login o navegador volta a mostrar /gestao.
  const URL_APP = window.location.origin + "/gestao";
  const URL_LOGIN = window.location.origin + "/vistoria-app/";
  const mostrarGestao = () => { if (!instalado() && location.pathname.indexOf("/vistoria-app/") === 0) { try { history.replaceState(null, "", "/gestao" + location.search + location.hash); } catch (e) {} } };
  const raiz = document.getElementById("raiz");
  const estado = { parceiro: false, aba: "novas", tela: "inicio", conta: null, usuario: null, perms: {}, admin: false, vistorias: [], carregouVistorias: false };

  const AREA_RISCO = /COMERCIAL|FINANCEIR|DIRETOR|COBRANCA|TESOURARIA|FP&A/;
  /* Módulos do app. pode(): mesma regra do menu do Integra (perfil em public.perfis; administrador vê tudo).
     Para um módulo novo: incluir aqui e criar a tela (como vendas.js). */
  const temAcao = (perms, base) => ["_acessar", "_visualizar", "_editar"].some((a) => perms[base + a] === true);
  const MODULOS = [
    { id: "vistoria", nome: "Vistoria", icone: "📷", texto: "Vistorias de lotes atribuídas a você",
      pode: (u, perms) => !!u.check_construction || perms.mod_vistoria === true },
    { id: "vendas", nome: "Vendas", icone: "📈", texto: "Vendas e distratos do mês e do ano",
      pode: (u, perms) => temAcao(perms, "sub_com_geral_dashboard") },
    // 10/12/2026: lotes com risco de a venda cair (0% pago, entrada, NEX, cláusula suspensiva). Mesma permissão do Dashboard Comercial.
    { id: "risco", nome: "Risco distrato", icone: '<svg class="ic-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 2.5h10l4.5 4.5v13.5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-17a1 1 0 0 1 1-1z" fill="#fff" stroke="#475569" stroke-width="1.3" stroke-linejoin="round"/><path d="M14 2.5V7h4.5" fill="#e2e8f0" stroke="#475569" stroke-width="1.3" stroke-linejoin="round"/><path d="M6 9h7M6 12h8M6 15h5" stroke="#94a3b8" stroke-width="1.3" stroke-linecap="round"/><circle cx="17" cy="17" r="5.5" fill="#dc2626"/><path d="M14.8 14.8l4.4 4.4M19.2 14.8l-4.4 4.4" stroke="#fff" stroke-width="1.8" stroke-linecap="round"/></svg>', texto: "Lotes em risco de distrato: 0% pago, entrada, NEX e cláusula suspensiva",
      // 12/12/2026: tem dados de clientes: só comercial, financeiro (inclui cobrança, tesouraria e FP&A) e diretores.
      pode: (u, perms) => temAcao(perms, "sub_com_geral_dashboard") && AREA_RISCO.test(String(u.profile_name || u.perfil || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase()) },
    // 10/12/2026: custo, pagamentos, prazo e etapas das obras (RAO). Quem tem Custo da obra ou Acompanhamento de obra.
    { id: "obras", nome: "Obras", icone: '<svg class="ic-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M1.5 6.5l11 2.6V15H3.2z" fill="#f59e0b" stroke="#b45309" stroke-width="1" stroke-linejoin="round"/><path d="M4 9.2l7 1.6M3.6 12l7.6 1.3" stroke="#b45309" stroke-width=".7"/><path d="M13.5 9h4.6l3.4 4.2V17h-8z" fill="#facc15" stroke="#a16207" stroke-width="1" stroke-linejoin="round"/><path d="M14.7 10.2h3l2.2 2.8h-5.2z" fill="#bae6fd"/><rect x="1.8" y="15" width="20.2" height="2.2" rx=".6" fill="#475569"/><circle cx="6" cy="18.6" r="2.4" fill="#1f2937"/><circle cx="6" cy="18.6" r=".9" fill="#cbd5e1"/><circle cx="18" cy="18.6" r="2.4" fill="#1f2937"/><circle cx="18" cy="18.6" r=".9" fill="#cbd5e1"/></svg>', texto: "Custo da obra, quanto já foi pago, prazo e etapas",
      pode: (u, perms) => ["sub_eng_geral_custo_obra", "sub_eng_geral_acompanhamento", "sub_eng_geral_rao"].some((b) => temAcao(perms, b)) },
    // 10/12/2026: budget de marketing (verba = VGV × %), comprometido, custo no tempo e por venda. Mesma permissão do Budget.
    { id: "mkt", nome: "MKT", icone: "📣", texto: "Budget de marketing: verba disponível, comprometido e custo por venda",
      pode: (u, perms) => temAcao(perms, "sub_mkt_geral_budget") },
    // 10/12/2026: lotes disponíveis, em reserva técnica e reservados. Mesma permissão da Posição de estoque.
    { id: "estoque", nome: "Estoque", icone: "🗺️", texto: "Lotes disponíveis, em reserva técnica e reservados",
      pode: (u, perms) => temAcao(perms, "sub_com_geral_estoque") || temAcao(perms, "sub_com_geral_dashboard") },
    // 13/12/2026: reservas em andamento no CV, por etapa do workflow (sem dados do cliente). Permissão do Dashboard Comercial.
    { id: "reservas", nome: "Reservas CV", icone: "📝", texto: "Reservas em andamento no CV, por etapa",
      pode: (u, perms) => temAcao(perms, "sub_com_geral_dashboard") },
    // 14/12/2026: SDR: consultar um cliente por nome ou CPF/CNPJ e ver o score (mesma regra da Black list).
    { id: "sdr", nome: "SDR", icone: "🎯", texto: "Consultar cliente por nome ou CPF/CNPJ e ver o score",
      pode: (u, perms) => perms.mod_sdr === true || ["sub_sdr_geral_reativacao", "sub_sdr_geral_painel", "sub_com_geral_black_list"].some((b) => temAcao(perms, b)) },
    // 10/12/2026: follow-up de Compras: pedidos autorizados no Sienge ainda sem nota. Quem tem algum menu de Compras.
    { id: "compras", nome: "Compras", icone: "🛒", texto: "Pendências da área e prazos das notas fiscais",
      pode: (u, perms) => ["sub_compras_geral_dashboard", "sub_compras_geral_controle_financeiro", "sub_compras_geral_previsoes", "sub_compras_geral_aprovacoes"].some((b) => temAcao(perms, b)) },
    // 10/12/2026: processos de financiamento bancário: etapas vencidas, liberação dos recursos, parcelas do cliente.
    { id: "financiamento", nome: "Financiamento", icone: "🏦", texto: "Processos em andamento, etapas vencidas, liberação dos recursos e parcelas",
      pode: (u, perms) => perms.mod_financiamento === true || ["sub_fin_finan_financiamento", "sub_financiamento_geral_config", "sub_financiamento_geral"].some((b) => temAcao(perms, b)) },
    // 18/12/2026: saldo de cada conta (corrente × investimento), disponível por empresa pela parametrização do Fluxo de
    // caixa diário, risco de falta de caixa ou sobra para CDB/compromissada, e rendimentos das aplicações.
    { id: "caixa", nome: "Saldo caixa", icone: "💰", texto: "Saldo das contas, disponível por empresa, risco de caixa e aplicações",
      pode: (u, perms) => ["sub_fin_cb_fluxo_caixa_diario", "sub_fin_cb_investimento"].some((b) => temAcao(perms, b)) },
    // 10/12/2026: total em atraso, aging e % de atraso (atraso ÷ (recebido + atraso)) por empreendimento.
    { id: "cobranca", nome: "Cobrança", icone: "💸", texto: "Total em atraso, aging e % de atraso por empreendimento",
      pode: (u, perms) => ["sub_fin_cr_dashboard", "sub_fin_cr_fila_cobranca"].some((b) => temAcao(perms, b)) },
    // 10/12/2026: sub judice por fase, prazos vencidos, processos contra e custas judiciais.
    { id: "juridico", nome: "Jurídico", icone: "⚖️", texto: "Cobrança judicial por fase, prazos vencidos, processos e custas",
      pode: (u, perms) => perms.mod_juridico === true || ["sub_fin_cr_sub_judice", "sub_jur_geral_processo_contra", "sub_jur_geral_mapa_juridico", "sub_fin_cr_pagar_reembolso", "sub_jur_geral_reintegracao_posse"].some((b) => temAcao(perms, b)) },
    // 23/12/2026: gamificação (ML Coins, missões, loja, ranking e mural) para todo colaborador, pelo banco do portal.
    { id: "gamificacao", nome: "Gamificação", icone: "🏆", texto: "ML Coins, missões, loja de prêmios, ranking e mural",
      pode: () => true },
    // 10/12/2026: resumo da parceria (vendas, distratos, estoque, recebíveis, inadimplência). Interno: menu Parceiros.
    // O próprio parceiro (e-mail de fora) entra só aqui, pelo /api/parceiro (modo parceiro, abaixo).
    { id: "parceiros", nome: "Parceiros", icone: "🤝", texto: "Vendas, estoque, recebíveis e inadimplência de cada parceria",
      pode: (u, perms) => perms.mod_parceiros === true || Object.keys(perms || {}).some((k) => (k.indexOf("sub_parc_portal_") === 0 || k.indexOf("sub_parc_demo") === 0) && perms[k] === true) }
  ];
  // 10/12/2026: telas consultam permissões finas (ex.: liberar caução) e quem está usando.
  window.IntegraCelular = {
    pode: (base) => !!(estado.admin || temAcao(estado.perms || {}, base)),
    podeAcao: (chave) => !!(estado.admin || (estado.perms || {})[chave] === true),
    resumoVelho: () => { resumo.quando = 0; },
    usuario: () => estado.usuario || {},
    // 13/12/2026: avisos no celular para outras telas (ex.: Pergunte, resposta da equipe a uma dúvida).
    avisosAtivos: async () => { await conferirPush(); return estado.pushStatus === "inscrito"; },
    ativarAvisos: () => inscreverAvisos()
  };
  const liberados = () => (estado.parceiro ? MODULOS.filter((m) => m.id === "parceiros")
    : MODULOS.filter((m) => estado.admin || m.pode(estado.usuario, estado.perms)));
  let msalApp = null;

  const esc = (v) => String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const primeiroNome = (n) => {
    const p = String(n || "").trim().split(/\s+/)[0] || "";
    return p ? p.charAt(0).toUpperCase() + p.slice(1).toLowerCase() : "";
  };
  const dataDe = (v) => {
    if (!v) return null;
    if (typeof v.toDate === "function") return v.toDate();
    if (typeof v.seconds === "number") return new Date(v.seconds * 1000);
    const d = new Date(v);
    return isNaN(d) ? null : d;
  };
  const dataBr = (v) => {
    const d = dataDe(v);
    return d ? d.toLocaleDateString("pt-BR") : "";
  };

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("/vistoria-app/sw.js", { scope: "/vistoria-app/" }).catch(() => {});
  }

  /* Ponte para o supabase-client.js: ele pede window.MouraAuth.getIntegraToken() (ID token da Microsoft) e
     troca em /api/supabase-token por um token do banco. Aqui o login é o MSAL do próprio app. */
  const expiracao = (token) => {
    try {
      const parte = String(token).split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
      return Number(JSON.parse(atob(parte + "===".slice((parte.length + 3) % 4))).exp || 0) * 1000;
    } catch (e) { return 0; }
  };
  window.MouraAuth = {
    async getIntegraToken() {
      if (!msalApp || !estado.conta) return "";
      const pedir = async (renovar) => {
        const r = await msalApp.acquireTokenSilent({ scopes: ["User.Read"], account: estado.conta, forceRefresh: !!renovar });
        return (r && r.idToken) || "";
      };
      try {
        let token = await pedir(false);
        if (!token || expiracao(token) - Date.now() < 5 * 60 * 1000) token = await pedir(true);
        return token || "";
      } catch (e) {
        console.warn("[vistoria-app] token Microsoft: " + ((e && e.message) || e));
        return "";
      }
    },
    getCurrentUser() {
      return estado.conta ? { email: String(estado.conta.username || "").trim().toLowerCase() } : null;
    }
  };

  // Camada de dados do Supabase (dados-nucleo / dados-engenharia carregam com defer, antes deste arquivo).
  async function esperarDados() {
    // 29/12/2026: até 40 s (antes 10 s): no 4G, logo depois de uma versão nova, a biblioteca do banco vinda da CDN demora mais.
    for (let i = 0; i < 400 && !(window.DadosNucleo && window.DadosEngenharia && window.sb); i++) {
      await new Promise((r) => setTimeout(r, 100));
    }
    if (!(window.DadosNucleo && window.DadosEngenharia && window.sb)) {
      throw new Error("Não consegui conectar ao servidor. Verifique a internet e abra o app de novo.");
    }
  }

  // 11/12/2026: corretores e imobiliárias usam o portal do corretor do CV CRM (mesmo endereço do CVCRM_HOST do servidor).
  const PORTAL_CORRETOR = "https://mouraleite.cvcrm.com.br/corretor";
  // 11/12/2026: logo sem fundo branco e três entradas (funcionário, cliente, parceiro terrenista).
  function telaEntrar(erro) {
    if (window.fecharAbertura) window.fecharAbertura();
    const op = (id, ic, tit, sub, href) => `<${href ? `a href="${href}"` : `button type="button" id="${id}"`} class="entrar-op">
        <span class="ic">${ic}</span><span class="tx"><b>${tit}</b><small>${sub}</small></span><span class="seta">›</span></${href ? "a" : "button"}>`;
    raiz.innerHTML = `<div class="entrar">
      <img src="/vistoria-app/logo-ml.png?v=1" alt="Moura Leite">
      <h1>Moura Leite</h1>
      <div class="entrar-ass"><b>Transformando lugares</b> para que pessoas possam transformar suas vidas.</div>
      <p>Como você quer entrar?</p>
      <div class="entrar-ops">
        ${op("entrar", "💼", "Sou funcionário", "Conta Microsoft da Moura Leite")}
        ${op("", "🏡", "Sou cliente", "Boletos, extrato e atendimento", "/cliente?entrada=app")}
        ${op("entrar-parceiro", "🤝", "Sou parceiro terrenista", "Conta Microsoft do convite da parceria")}
        ${op("", "🔑", "Sou corretor ou imobiliária", "Portal do corretor: espelho de vendas, reservas e propostas", PORTAL_CORRETOR)}
      </div>
      ${erro ? `<div class="erro">${esc(erro)}</div>` : ""}
      ${dicaInstalar()}
    </div>`;
    // 12/12/2026: guarda a escolha "parceiro" na aba; com e-mail da Moura Leite, o ADM entra simulando a visão do parceiro.
    document.getElementById("entrar-parceiro").onclick = () => { try { sessionStorage.setItem("integra-entrada", "parceiro"); } catch (e) {} entrar(); };
    document.getElementById("entrar").onclick = () => { try { sessionStorage.removeItem("integra-entrada"); } catch (e) {} entrar(); };
    ligarInstalar();
  }

  function telaAviso(titulo, texto) {
    if (window.fecharAbertura) window.fecharAbertura();
    raiz.innerHTML = `<header>
        <img src="/vistoria-app/icone-192.png?v=2" alt="">
        <div class="tit"><b>Moura Leite</b><span>${esc(estado.conta ? estado.conta.username : "")}</span></div>
        <button type="button" id="sair">Sair</button>
      </header>
      <main><div class="aviso"><b>${esc(titulo)}</b>${esc(texto)}<button type="button" class="btn" id="aviso-tentar" style="margin-top:16px">↻ Tentar de novo</button></div></main>`;
    document.getElementById("sair").onclick = sair;
    document.getElementById("aviso-tentar").onclick = () => location.reload();
  }

  /* Instalar na tela inicial: Android usa o aviso do Chrome (beforeinstallprompt); iPhone só pelo Safari › Compartilhar. */
  let pedidoInstalar = null;
  window.addEventListener("beforeinstallprompt", (ev) => { ev.preventDefault(); pedidoInstalar = ev; ligarInstalar(); });
  const instalado = () => (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) || window.navigator.standalone === true;
  const ehIphone = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  function dicaInstalar() {
    if (instalado()) return "";
    if (ehIphone()) {
      return `<div class="instalar"><b>Instale na tela inicial</b>No Safari, toque em <span class="ic">Compartilhar</span> (quadrado com seta) e depois em <span class="ic">Adicionar à Tela de Início</span>.</div>`;
    }
    return `<div class="instalar" id="instalar-box"><b>Instale na tela inicial</b>
      <span id="instalar-txt">No Chrome, toque no menu ⋮ e em <span class="ic">Instalar app</span> (ou "Adicionar à tela inicial").</span>
      <button type="button" class="btn" id="instalar-btn" hidden>Instalar o Integra</button></div>`;
  }
  /* 09/12/2026: o texto do menu ⋮ fica sempre à vista; se o Chrome não abrir a janela, o botão explica o caminho manual. */
  window.addEventListener("appinstalled", () => {
    pedidoInstalar = null;
    const box = document.getElementById("instalar-box");
    if (box) box.remove();
  });
  function ligarInstalar() {
    const b = document.getElementById("instalar-btn");
    if (!b) return;
    b.hidden = false;
    b.onclick = async () => {
      const manual = "Para instalar: no Chrome, toque no menu ⋮ (canto de cima, à direita) e em \"Instalar app\" ou \"Adicionar à tela inicial\".";
      if (!pedidoInstalar) { alert(manual); return; }
      const pedido = pedidoInstalar;
      pedidoInstalar = null;
      try {
        await pedido.prompt();
        const escolha = await pedido.userChoice;
        if (escolha && escolha.outcome === "accepted") {
          const box = document.getElementById("instalar-box");
          if (box) box.remove();
        }
      } catch (e) {
        alert(manual);
      }
    };
  }

  /* 12/12/2026: quem volta da tela da Microsoft pelo "voltar" do celular deixa a marca de login em andamento
     (interaction_in_progress) e o próximo toque falhava. Limpa a marca e tenta de novo uma vez. */
  function limparLoginPendente() {
    [window.sessionStorage, window.localStorage].forEach((st) => {
      try { Object.keys(st).filter((k) => /interaction\.status|request\.params|request\.state|interaction_in_progress/i.test(k)).forEach((k) => st.removeItem(k)); } catch (e) {}
    });
    try { document.cookie.split(";").map((c) => c.split("=")[0].trim()).filter((k) => /^msal\./.test(k)).forEach((k) => { document.cookie = k + "=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/"; }); } catch (e) {}
  }
  async function entrar(tentou) {
    try {
      await msalApp.loginRedirect({ scopes: ["User.Read"], prompt: "select_account" });
    } catch (e) {
      const msg = String((e && (e.errorCode || e.message)) || e);
      if (!tentou && /interaction_in_progress/.test(msg)) { limparLoginPendente(); return entrar(true); }
      telaEntrar("Não foi possível abrir o login. Feche o app e abra de novo.");
    }
  }

  // 13/12/2026: "Sair" volta direto para a tela "Como você quer entrar?". Antes ia para a página de saída da
  // Microsoft, que às vezes ficava parada lá e não voltava ao app. Agora só limpa a conta deste aparelho
  // (onRedirectNavigate: false, sem abrir a Microsoft); o próximo login já pede para escolher a conta.
  async function sair() {
    try { if (typeof window.sbLimparToken === "function") window.sbLimparToken(); } catch (e) {}
    ["integra-entrada", "integra-como"].forEach((k) => { try { sessionStorage.removeItem(k); } catch (e) {} });
    try {
      if (msalApp) await msalApp.logoutRedirect({ account: estado.conta, onRedirectNavigate: () => false });
    } catch (e) { /* segue: a tela de entrada aparece de qualquer jeito */ }
    limparLoginPendente();
    estado.conta = null; estado.usuario = null; estado.parceiro = false; estado.simulando = null;
    try { history.replaceState(null, "", instalado() ? URL_LOGIN : URL_APP); } catch (e) {}
    telaEntrar();
  }

  /* 23/12/2026: sessão parada no app de gestão. Sem tocar no app pelo tempo configurado (Integra › Configurações ›
     App › Assistente interno › Segurança do app de gestão; padrão 30 min), a sessão termina por segurança e o app volta
     para a tela de entrada. Vale também ao reabrir o app depois desse tempo. Quem acaba de voltar do login não sai. */
  const CHAVE_USO_G = "integra-gestao-uso-v1", CHAVE_INAT_G = "integra-gestao-inativo-min";
  let inativoMin = 30;
  try { const n = Number(localStorage.getItem(CHAVE_INAT_G)); if (n >= 5 && n <= 480) inativoMin = n; } catch (e) {}
  let usoGravadoG = 0;
  function marcarUsoG(forcar) {
    const t = Date.now();
    if (!forcar && t - usoGravadoG < 5000) return;
    usoGravadoG = t;
    try { localStorage.setItem(CHAVE_USO_G, String(t)); } catch (e) {}
  }
  function sessaoParadaG() {
    let u = 0; try { u = Number(localStorage.getItem(CHAVE_USO_G)) || 0; } catch (e) {}
    return !!u && Date.now() - u > inativoMin * 60000;
  }
  async function lerInatividade() {
    try {
      const r = await window.sb.from("configuracoes").select("valor").eq("chave", "app_cliente_config").maybeSingle();
      const v = r && r.data && r.data.valor;
      const n = Number(v && v.interno && v.interno.sessaoInativaMin);
      if (n >= 5 && n <= 480) { inativoMin = n; try { localStorage.setItem(CHAVE_INAT_G, String(n)); } catch (e) {} }
      if (v && v.interno && typeof v.interno.digital === "boolean") { digitalLigada = v.interno.digital; try { localStorage.setItem(CHAVE_DIGON_G, digitalLigada ? "1" : "0"); } catch (e) {} }
    } catch (e) { /* fica o último valor lido ou o padrão */ }
  }
  async function sairPorInatividade() {
    // 24/12/2026: com a digital ativada neste celular, o app só trava (a conta Microsoft continua) e destrava com ela.
    if (podeTravar()) { travar(); return; }
    await sair();
    telaEntrar("Sua sessão terminou depois de " + inativoMin + " min sem uso, por segurança. Entre de novo.");
  }
  ["pointerdown", "keydown", "touchstart", "scroll", "input"].forEach((ev) => window.addEventListener(ev, () => { if (estado.usuario && !travado) marcarUsoG(); }, { passive: true, capture: true }));
  setInterval(() => { if (estado.usuario && !travado && sessaoParadaG()) sairPorInatividade(); }, 15000);

  /* ---------------- 24/12/2026: destravar com a digital (ou o rosto) ----------------
     Chave de acesso (WebAuthn) criada no próprio celular, ligada ao e-mail do funcionário. A digital nunca sai do
     aparelho e o Integra não guarda nada no servidor: o app só pede ao celular que confirme quem está com ele.
     Depois do tempo sem uso, quem ativou destrava com a digital em vez de refazer o login da Microsoft.
     Passadas 12 h paradas, ou em "Entrar com outra conta", volta o login da Microsoft. Desligável em Integra ›
     Configurações › App › Assistente interno › Segurança do app de gestão. */
  const CHAVE_DIG_G = "integra-gestao-digital-v1", CHAVE_DIGON_G = "integra-gestao-digital-on", CHAVE_DIGNAO_G = "integra-gestao-digital-nao";
  const TRAVA_MAX_MS = 12 * 3600000;
  let digitalLigada = true, travado = false;
  try { if (localStorage.getItem(CHAVE_DIGON_G) === "0") digitalLigada = false; } catch (e) {}
  const webauthnG = () => !!(window.PublicKeyCredential && navigator.credentials && window.isSecureContext);
  const b64u = (buf) => btoa(String.fromCharCode.apply(null, new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const deB64u = (s) => Uint8Array.from(atob(String(s).replace(/-/g, "+").replace(/_/g, "/") + "===".slice((String(s).length + 3) % 4)), (c) => c.charCodeAt(0));
  const aleatorio = (n) => { const a = new Uint8Array(n); crypto.getRandomValues(a); return a; };
  const emailConta = () => String((estado.conta && estado.conta.username) || "").trim().toLowerCase();
  function chaveDigital() {
    try { const d = JSON.parse(localStorage.getItem(CHAVE_DIG_G) || "null"); return d && d.id && d.email === emailConta() ? d : null; } catch (e) { return null; }
  }
  function usoAntigo() { let u = 0; try { u = Number(localStorage.getItem(CHAVE_USO_G)) || 0; } catch (e) {} return u; }
  function podeTravar() { return digitalLigada && webauthnG() && !!chaveDigital() && !estado.simulando && Date.now() - usoAntigo() < TRAVA_MAX_MS; }
  async function ativarDigital() {
    const email = emailConta();
    if (!email) throw new Error("Entre primeiro com a conta Microsoft.");
    let c;
    try {
      c = await navigator.credentials.create({ publicKey: {
        challenge: aleatorio(32), rp: { name: "Integra Moura Leite", id: location.hostname },
        user: { id: new TextEncoder().encode(("gestao:" + email).slice(0, 64)), name: email, displayName: (estado.usuario && estado.usuario.nome) || email },
        pubKeyCredParams: [{ type: "public-key", alg: -7 }, { type: "public-key", alg: -257 }],
        authenticatorSelection: { authenticatorAttachment: "platform", userVerification: "required", residentKey: "preferred" },
        timeout: 60000, attestation: "none"
      } });
    } catch (e) { throw new Error(e && e.name === "InvalidStateError" ? "Este celular já tem a digital ativada." : "A digital não foi confirmada."); }
    if (!c || !c.rawId) throw new Error("A digital não foi confirmada.");
    try { localStorage.setItem(CHAVE_DIG_G, JSON.stringify({ email, id: b64u(c.rawId), em: new Date().toISOString() })); localStorage.removeItem(CHAVE_DIGNAO_G); } catch (e) {}
  }
  async function confirmarDigital() {
    const d = chaveDigital();
    if (!d) throw new Error("A digital não está ativada neste celular.");
    let c;
    try {
      c = await navigator.credentials.get({ publicKey: { challenge: aleatorio(32), rpId: location.hostname, allowCredentials: [{ type: "public-key", id: deB64u(d.id), transports: ["internal"] }], userVerification: "required", timeout: 60000 } });
    } catch (e) { c = null; }
    // userVerification "required": o celular só devolve a assinatura depois de conferir a digital ou o rosto.
    if (!c || !c.response || !(new Uint8Array(c.response.authenticatorData)[32] & 4)) throw new Error("A digital não foi confirmada. Tente de novo ou entre com a conta Microsoft.");
  }
  function desativarDigital() { try { localStorage.removeItem(CHAVE_DIG_G); localStorage.setItem(CHAVE_DIGNAO_G, String(Date.now())); } catch (e) {} }
  function travar() {
    if (travado) return;
    travado = true;
    const t = document.createElement("div");
    t.id = "trava-digital"; t.className = "trava-digital";
    t.innerHTML = `<div class="trava-box">
        <img src="/vistoria-app/logo-ml.png?v=1" alt="Moura Leite">
        <button type="button" class="btn grande" id="trava-dig">👆 Entrar com a digital</button>
        <div class="trava-erro" id="trava-erro" hidden></div>
        <button type="button" class="trava-outra" id="trava-outra">Entrar com outra conta</button>
      </div>`;
    document.body.appendChild(t);
    const erroEl = t.querySelector("#trava-erro");
    const tentar = async () => {
      const b = t.querySelector("#trava-dig"); b.disabled = true; erroEl.hidden = true;
      try { await confirmarDigital(); destravar(); }
      catch (e) { erroEl.textContent = e.message; erroEl.hidden = false; b.disabled = false; }
    };
    t.querySelector("#trava-dig").onclick = tentar;
    t.querySelector("#trava-outra").onclick = async () => { t.remove(); travado = false; await sair(); };
    setTimeout(tentar, 300);
  }
  function destravar() {
    const t = document.getElementById("trava-digital");
    if (t) t.remove();
    travado = false;
    marcarUsoG(true);
  }
  /** Depois do login: oferece ativar a digital uma vez (o "Agora não" volta a perguntar em 30 dias). */
  async function oferecerDigital() {
    if (!digitalLigada || estado.simulando || estado.parceiro || !webauthnG() || chaveDigital()) return;
    let nao = 0; try { nao = Number(localStorage.getItem(CHAVE_DIGNAO_G)) || 0; } catch (e) {}
    if (nao && Date.now() - nao < 30 * 864e5) return;
    try { if (!(await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable())) return; } catch (e) { return; }
    if (document.getElementById("oferta-digital")) return;
    const o = document.createElement("div");
    o.id = "oferta-digital"; o.className = "oferta-digital";
    o.innerHTML = `<b>👆 Destravar com a digital?</b>
      <p>Depois de ${inativoMin} min sem uso, o app trava e você volta com a digital ou o rosto, sem refazer o login da Microsoft. A biometria fica só no celular.</p>
      <div class="oferta-acoes"><button type="button" class="btn" id="oferta-sim">Ativar</button><button type="button" class="oferta-nao" id="oferta-nao">Agora não</button></div>
      <div class="trava-erro" id="oferta-erro" hidden></div>`;
    document.body.appendChild(o);
    o.querySelector("#oferta-nao").onclick = () => { try { localStorage.setItem(CHAVE_DIGNAO_G, String(Date.now())); } catch (e) {} o.remove(); };
    o.querySelector("#oferta-sim").onclick = async () => {
      const er = o.querySelector("#oferta-erro");
      try { await ativarDigital(); o.innerHTML = "<b>✅ Digital ativada neste celular.</b>"; setTimeout(() => o.remove(), 2500); pintarBotaoDigital(); }
      catch (e) { er.textContent = e.message; er.hidden = false; }
    };
  }
  /** Botão no menu: ativar ou desativar a digital neste celular. */
  function htmlBotaoDigital() {
    if (!digitalLigada || estado.simulando || !webauthnG()) return "";
    return `<button type="button" class="gav-integra" id="gav-digital">${chaveDigital() ? "👆 Desativar a digital neste celular" : "👆 Destravar com a digital"}</button>`;
  }
  function pintarBotaoDigital() {
    const b = document.getElementById("gav-digital");
    if (!b) return;
    b.textContent = chaveDigital() ? "👆 Desativar a digital neste celular" : "👆 Destravar com a digital";
    b.onclick = async () => {
      if (chaveDigital()) { if (confirm("Desativar a digital neste celular? Depois do tempo sem uso, o app volta a pedir o login da Microsoft.")) { desativarDigital(); pintarBotaoDigital(); } return; }
      try { await ativarDigital(); alert("Digital ativada neste celular."); } catch (e) { alert(e.message); }
      pintarBotaoDigital();
    };
  }

  /** Cadastro de usuários do Integra (tabela usuarios no Supabase; antes config/crm_users).
      null = sem token do banco (não cadastrado/inativo); undefined = token ok, mas linha não encontrada. */
  async function lerUsuario(email) {
    // O token só sai para quem está cadastrado e ATIVO (api/_lib/supabase-token.js).
    const token = await window.sbToken();
    if (!token) return null;
    const usuarios = window.DadosNucleo.tabela("usuarios");
    const doToken = typeof window.sbUsuario === "function" ? window.sbUsuario() : null;
    // Pelo id que o servidor resolveu no token (cobre login compartilhado); senão pelo e-mail.
    let lista = doToken && doToken.id
      ? await usuarios.listar({ filtros: [["id", "eq", doToken.id]], limite: 1 })
      : await usuarios.listar({ filtros: [["email", "eq", email]], limite: 1 });
    if (!lista.length) lista = await usuarios.listar({ filtros: [["login_email", "eq", email]], limite: 1 });
    return lista[0];
  }

  async function carregarVistorias() {
    // where("app.responsavelEmail", "==", email) -> coluna achatada app_responsavel_email (mapas-engenharia.js).
    estado.vistorias = await window.DadosEngenharia.tabela("vistorias")
      .listar({ filtros: [["app_responsavel_email", "eq", estado.usuario.email]] });
    estado.carregouVistorias = true;
    try {
      const snap = VR() ? await window.DadosNucleo.lerConfig(VR().DOC, VR().COLECAO) : null;
      estado.regraLigada = !!(snap && snap.exists && snap.exists() && snap.data() && snap.data().ligada === true);
    } catch (e) { estado.regraLigada = false; }
    if (estado.regraLigada) await Promise.race([conferirPush(), new Promise((ok) => setTimeout(ok, 1500))]);
  }

  /** E-mail do funcionário simulado: ?como=email no endereço (guardado na aba para sobreviver ao login). */
  function lerComo() {
    try {
      const q = new URLSearchParams(window.location.search).get("como");
      if (q) sessionStorage.setItem("integra-como", q.trim().toLowerCase());
      return sessionStorage.getItem("integra-como") || "";
    } catch (e) { return ""; }
  }
  function sairDaSimulacao() {
    try { sessionStorage.removeItem("integra-como"); } catch (e) {}
    window.location.href = window.location.pathname;
  }
  async function lerUsuarioPorEmail(email) {
    const usuarios = window.DadosNucleo.tabela("usuarios");
    let l = await usuarios.listar({ filtros: [["email", "eq", email]], limite: 1 });
    if (!l.length) l = await usuarios.listar({ filtros: [["login_email", "eq", email]], limite: 1 });
    return l[0] || null;
  }

  /** Permissões do perfil do usuário (public.perfis.permissoes), as mesmas que montam o menu do Integra. */
  async function lerPermissoes(perfil) {
    const nome = String(perfil || "").trim();
    if (!nome) return {};
    const r = await window.sb.from("perfis").select("permissoes").eq("nome", nome).limit(1);
    const linha = r && r.data && r.data[0];
    return (linha && linha.permissoes && typeof linha.permissoes === "object") ? linha.permissoes : {};
  }

  function rotuloLote(v) {
    const unidade = String(v.unidade || "").replace(/^unidade\s+/i, "").trim();
    return unidade && !/^n\/d$/i.test(unidade) ? unidade : "Unidade não informada";
  }

  // Regra do app de vistoria (js/engenharia/vistoria-regra.js): prazo em dias úteis, dispensadas e push.
  const VR = () => window.VistoriaRegra;
  const hojeIso = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
  const ehDispensada = (v) => v.status === "concluida" && (v.closedBy === "cliente_adimplente" || !!v.dispensada);
  const novasDe = () => estado.vistorias.filter((v) => v.status === "aguardando_fotos");
  function restantes(v) {
    const p = v.app && v.app.prazo;
    return p && VR() ? VR().diasUteisRestantes(hojeIso(), p) : null;
  }
  const contarNovas = () => novasDe().length;
  const temUrgente = () => novasDe().some((v) => { const r = restantes(v); return r != null && r <= 2; });

  function htmlVistoria() {
    const novas = novasDe().sort((a, b) => String((a.app && a.app.prazo) || "9999").localeCompare(String((b.app && b.app.prazo) || "9999"))
      || String(a.cidade || "").localeCompare(String(b.cidade || ""), "pt")
      || String(a.empreendimento || "").localeCompare(String(b.empreendimento || ""), "pt")
      || String(a.unidade || "").localeCompare(String(b.unidade || ""), "pt", { numeric: true }));
    const feitas = estado.vistorias.filter((v) => (v.status === "aguardando_validacao" || v.status === "concluida") && !ehDispensada(v))
      .sort((a, b) => (dataDe(b.enviadoEm) || 0) - (dataDe(a.enviadoEm) || 0));
    const dispensadas = estado.vistorias.filter(ehDispensada)
      .sort((a, b) => (dataDe(b.closedAt) || 0) - (dataDe(a.closedAt) || 0));
    const lista = estado.aba === "novas" ? novas : estado.aba === "dispensadas" ? dispensadas : feitas;
    const vazio = { novas: "Nenhuma vistoria nova para você agora.", feitas: "Você ainda não enviou vistorias pelo app.", dispensadas: "Nenhuma vistoria dispensada." };

    let corpo = "";
    if (!lista.length) {
      corpo = `<div class="vazio">${vazio[estado.aba] || vazio.novas}</div>`;
    } else if (estado.aba === "novas") {
      lista.forEach((v) => {
        const r = restantes(v);
        const et = r != null && VR() ? VR().etiquetaPrazo(r) : null;
        const auto = v.origem === "auto" || (v.app && v.app.origemAuto);
        const origem = auto ? "Automática" : (v.requestedBy ? "Pedido de " + v.requestedBy : "");
        const quando = v.app && v.app.atribuidoEm ? "Recebida em " + dataBr(v.app.atribuidoEm) : "";
        corpo += `<div class="card">
          <div class="lote">${esc(rotuloLote(v))}${et ? `<span class="prazo prazo-${et.nivel}">${esc(et.texto)}</span>` : ""}</div>
          <div class="emp">${esc([v.cidade, [v.costCenterId, v.empreendimento].filter(Boolean).join(" - ")].filter(Boolean).join(" · "))}</div>
          ${origem || v.clienteEmDia ? `<div class="vs-tags">${origem ? `<span class="vs-tag">${esc(origem)}</span>` : ""}${v.clienteEmDia ? `<span class="vs-tag vs-tag-pago">Cliente já pagou tudo</span>` : ""}</div>` : ""}
          <div class="info">
            <span class="quando">${esc(quando)}${v.app && v.app.prazo ? " · prazo " + esc(dataBr(v.app.prazo + "T12:00:00")) : ""}</span>
            <a class="btn" href="/vistoria.html?id=${encodeURIComponent(v.id)}&app=1">Fazer vistoria</a>
          </div>
        </div>`;
      });
    } else if (estado.aba === "dispensadas") {
      lista.forEach((v) => {
        corpo += `<div class="card">
          <div class="lote">${esc(rotuloLote(v))}</div>
          <div class="emp">${esc([v.cidade, v.empreendimento].filter(Boolean).join(" · "))}</div>
          <div class="info">
            <span class="quando">O cliente pagou todas as parcelas, não precisa mais.</span>
            <span class="selo ok">Dispensada</span>
          </div>
        </div>`;
      });
    } else {
      lista.forEach((v) => {
        const ok = v.status === "concluida";
        corpo += `<div class="card">
          <div class="lote">${esc(rotuloLote(v))}</div>
          <div class="emp">${esc([v.cidade, v.empreendimento].filter(Boolean).join(" · "))}</div>
          <div class="info">
            <span class="quando">${esc(v.enviadoEm ? "Enviada em " + dataBr(v.enviadoEm) : "")}</span>
            <span class="selo ${ok ? "ok" : "validacao"}">${ok ? "Validada" : "Em validação"}</span>
          </div>
        </div>`;
      });
    }

    const pushOk = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
    const avisosBtn = pushOk && estado.regraLigada && estado.pushStatus !== "inscrito"
      ? `<button type="button" id="vs-avisos" class="vs-avisos">🔔 Receber avisos de vistoria</button>` : "";
    return `<div class="abas">
          <button type="button" data-aba="novas" class="${estado.aba === "novas" ? "on" : ""}">Novas<span class="qtd">${novas.length}</span></button>
          <button type="button" data-aba="feitas" class="${estado.aba === "feitas" ? "on" : ""}">Feitas<span class="qtd">${feitas.length}</span></button>
          ${dispensadas.length ? `<button type="button" data-aba="dispensadas" class="${estado.aba === "dispensadas" ? "on" : ""}">Dispensadas<span class="qtd">${dispensadas.length}</span></button>` : ""}
        </div>
        ${avisosBtn}
        <div class="barra"><span>Atualizado às ${new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</span><button type="button" id="atualizar">Atualizar</button></div>
        ${corpo}`;
  }

  /* Push no celular: pede a permissão, inscreve o aparelho e grava em /api/vistoria-app. */
  function chaveBytes(b64) {
    const pad = "=".repeat((4 - (b64.length % 4)) % 4);
    const bin = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
    return Uint8Array.from(bin, (c) => c.charCodeAt(0));
  }
  async function apiVistoriaApp(metodo, corpo) {
    const token = window.MouraAuth ? await window.MouraAuth.getIntegraToken() : "";
    const h = Object.assign({ "Content-Type": "application/json" }, token ? { "X-Integra-Token": token } : {});
    const r = await fetch("/api/vistoria-app", { method: metodo, headers: h, body: corpo ? JSON.stringify(corpo) : undefined });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || "Falha " + r.status);
    return j;
  }
  async function conferirPush() {
    try {
      if (!("serviceWorker" in navigator) || !("PushManager" in window)) return;
      const reg = await navigator.serviceWorker.getRegistration("/vistoria-app/");
      const sub = reg ? await reg.pushManager.getSubscription() : null;
      estado.pushStatus = sub && Notification.permission === "granted" ? "inscrito" : "";
    } catch (e) {}
  }
  async function ativarPush() {
    const btn = document.getElementById("vs-avisos");
    if (btn) { btn.disabled = true; btn.textContent = "Ativando…"; }
    try {
      await inscreverAvisos();
      pintar();
    } catch (e) {
      alert((e && e.message) || String(e));
      if (btn) { btn.disabled = false; btn.textContent = "🔔 Receber avisos de vistoria"; }
    }
  }
  async function inscreverAvisos() {
    {
      const cfg = await apiVistoriaApp("GET");
      if (!cfg.ativo || !cfg.chave) throw new Error("Os avisos no celular ainda não foram configurados no Integra.");
      const perm = await Notification.requestPermission();
      if (perm !== "granted") throw new Error("Permita as notificações do Integra nas configurações do celular.");
      const reg = await navigator.serviceWorker.getRegistration("/vistoria-app/");
      if (!reg) throw new Error("Feche e abra o app de novo para ativar os avisos.");
      let sub = await reg.pushManager.getSubscription();
      if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: chaveBytes(cfg.chave) });
      await apiVistoriaApp("POST", { acao: "inscrever", inscricao: sub.toJSON(), aparelho: navigator.userAgent.slice(0, 150) });
      estado.pushStatus = "inscrito";
    }
  }

  function htmlInicio() {
    // 12/12/2026: a versão fica no pé da tela (acima da barra de baixo), mesmo com os quadros fechados.
    return `<div class="ini"><div class="ola">Olá, ${esc(primeiroNome(estado.usuario.nome))}</div>
      ${htmlResumo()}
      ${liberados().length ? "" : `<p class="rodape-ini">Nenhum módulo liberado para o seu perfil ainda. Fale com o administrador.</p>`}
      ${dicaInstalar()}
      ${versaoIntegra ? htmlVersao(true) : `<span class="versao-integra curta" data-versao></span>`}</div>`;
  }

  /* 10/12/2026: na home, lotes vendidos e distratados hoje, na semana e no mês (Sienge, mesma conta do Dashboard Comercial: contratos
     ativos, cancelados e quitados, data da venda = contractDate) e a entrega das obras ao cliente (TVO cliente do
     Acompanhamento de obras). Cada cartão só aparece para quem tem o módulo. */
  const resumo = { vendas: null, obras: null, lendo: false, quando: 0 };
  const podeMod = (id) => liberados().some((m) => m.id === id);
  const iso = (d) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

  /* 10/12/2026: cartão de vendas da home. Escolhe o período (hoje, semana, mês); mostra vendidos, distratos e saldo
     com uma barra de proporção, o saldo dos três períodos e o ranking dos 3 empreendimentos que mais venderam e
     mais distrataram no período. Empreendimento nas duas listas ganha o selo "⇄ vende e distrata" com o saldo dele. */
  const PERIODOS = [["hoje", "Hoje"], ["semana", "Semana"], ["mes", "Mês"]];
  function htmlVendasHome() {
    const v = resumo.vendas, per = resumo.per || "mes";
    if (!v) return `<div class="ini-card ini-vd"><div class="ini-giro"></div></div>`;
    if (v.erro) return `<div class="ini-card ini-vd"><small class="ini-erro">Não foi possível ler o Sienge agora. Tento de novo em instantes.</small></div>`;
    const sinal = (n) => (n > 0 ? "+" + n : String(n));
    const cls = (n) => (n > 0 ? "pos" : n < 0 ? "neg" : "");
    const vend = v.vendas[per] || 0, dist = v.distratos[per] || 0, saldo = vend - dist, tot = vend + dist;
    const abas = PERIODOS.map(([id, rot]) => {
      const s = (v.vendas[id] || 0) - (v.distratos[id] || 0);
      return `<button type="button" class="ini-vd-aba${id === per ? " on" : ""}" data-per="${id}">${rot}<small class="${cls(s)}">${sinal(s)}</small></button>`;
    }).join("");
    const barra = tot ? `<div class="ini-vd-barra"><i class="v" style="width:${(vend / tot * 100).toFixed(1)}%"></i><i class="d" style="width:${(dist / tot * 100).toFixed(1)}%"></i></div>`
      : `<div class="ini-vd-barra vazia"></div>`;
    const emp = (v.emp && v.emp[per]) || {};
    const lista = (k) => Object.keys(emp).filter((id) => emp[id][k] > 0)
      .sort((a, b) => emp[b][k] - emp[a][k] || (k === "v" ? emp[a].d - emp[b].d : emp[a].v - emp[b].v) || emp[a].nome.localeCompare(emp[b].nome, "pt-BR"))
      .slice(0, 3);
    const topV = lista("v"), topD = lista("d");
    const nosDois = new Set(topV.filter((id) => topD.indexOf(id) >= 0));
    // 13/12/2026: ranking em lista simples (posição, empreendimento, número), alinhado à esquerda.
    const curtoEmp = (n) => String(n || "").replace(/^[A-ZÇÃÁÉÍÓÚÂÊÔÕ ]+ - /, "");
    const rank = (ids, k) => {
      if (!ids.length) return `<p class="ini-tp-vazio">${k === "v" ? "Nenhuma venda" : "Nenhum distrato"} no período.</p>`;
      return `<ol class="ini-tp-lista">${ids.map((id, i) => {
        const e = emp[id], dois = nosDois.has(id), s = e.v - e.d;
        return `<li><span class="ini-tp-n">${i + 1}</span><span class="ini-tp-nome">${esc(curtoEmp(e.nome))}${dois ? `<small>${k === "v" ? `${e.d} distrato${e.d === 1 ? "" : "s"}` : `${e.v} venda${e.v === 1 ? "" : "s"}`} · saldo <b class="${cls(s)}">${sinal(s)}</b></small>` : ""}</span><b class="ini-tp-q">${e[k]}</b></li>`;
      }).join("")}</ol>`;
    };
    const rk = resumo.rk === "d" ? "d" : "v";
    const nomePer = per === "hoje" ? "hoje" : per === "semana" ? "na semana (desde " + esc(v.desde) + ")" : "no mês";
    return `<div class="ini-card ini-vd">
      <div class="ini-vd-abas">${abas}</div>
      <div class="ini-vd-nums">
        <div class="v"><b>${vend}</b><span>vendidos</span></div>
        <div class="d"><b>${dist}</b><span>distratos</span></div>
        <div class="s ${cls(saldo)}"><b>${sinal(saldo)}</b><span>saldo</span></div>
      </div>
      ${barra}
      <div class="ini-tp ini-tp-${rk}">
        <div class="ini-tp-abas"><button type="button" class="${rk === "v" ? "on" : ""}" data-rk="v">Mais vendem</button><button type="button" class="${rk === "d" ? "on" : ""}" data-rk="d">Mais distratam</button></div>
        ${rank(rk === "v" ? topV : topD, rk)}
        <small class="ini-tp-per">Top 3 ${nomePer}</small>
      </div>
    </div>`;
  }

  /* 11/12/2026: a home em seções fechadas. Cada assunto mostra só o resumo numa linha; ao tocar, abre o detalhe e o
     botão "Ver mais detalhes" leva à página do assunto.
     12/12/2026: ao entrar no app, todos os assuntos começam fechados (o aberto vale só enquanto o app está aberto). */
  // 11/12/2026: sanfona — só um quadro aberto por vez (abrir um fecha os outros).
  const abertos = new Set();
  try { localStorage.removeItem("integra-celular-home-abertos-v1"); } catch (e) {}
  function alternarSecao(id) {
    if (abertos.has(id)) abertos.delete(id); else { abertos.clear(); abertos.add(id); }
  }
  // 12/12/2026: ordem dos assuntos escolhida pela pessoa (segurar e arrastar), guardada no aparelho por usuário.
  const chaveOrdem = () => "integra-celular-home-ordem:" + String((estado.usuario && estado.usuario.email) || "").toLowerCase();
  function ordemSecoes() { try { const o = JSON.parse(localStorage.getItem(chaveOrdem()) || "[]"); return Array.isArray(o) ? o : []; } catch (e) { return []; } }
  function guardarOrdem(ids) { try { localStorage.setItem(chaveOrdem(), JSON.stringify(ids)); } catch (e) {} salvarPrefServidor(); }
  /* 13/12/2026: preferências (ordem da Início e favoritos da barra) também no servidor, por usuário,
     para valerem em outro aparelho ou depois de limpar o navegador. O servidor vale mais que o aparelho. */
  const chavePref = () => "app_celular/pref:" + String((estado.usuario && estado.usuario.email) || "").toLowerCase();
  let prefTimer = null;
  function salvarPrefServidor() {
    if (estado.simulando || !estado.usuario || !window.DadosNucleo || !window.DadosNucleo.trocarConfiguracao) return;
    clearTimeout(prefTimer);
    prefTimer = setTimeout(() => {
      let favs = [];
      try { favs = JSON.parse(localStorage.getItem(chaveFav()) || "[]") || []; } catch (e) {}
      const pref = { ordem: ordemSecoes(), favs: Array.isArray(favs) ? favs : [], em: new Date().toISOString() };
      window.DadosNucleo.trocarConfiguracao(chavePref(), () => JSON.stringify(pref)).catch(() => {});
    }, 800);
  }
  async function carregarPrefServidor() {
    if (estado.simulando || !estado.usuario || !window.DadosNucleo || !window.DadosNucleo.lerConfiguracao) return false;
    try {
      let v = await window.DadosNucleo.lerConfiguracao(chavePref());
      if (!v) return false;
      if (typeof v === "string") v = JSON.parse(v);
      if (Array.isArray(v.ordem)) localStorage.setItem(chaveOrdem(), JSON.stringify(v.ordem));
      if (Array.isArray(v.favs)) localStorage.setItem(chaveFav(), JSON.stringify(v.favs.slice(0, MAX_FAV)));
      return true;
    } catch (e) { return false; }
  }
  function secao(id, ic, tit, resumoTxt, corpo, ir, cls) {
    const ab = abertos.has(id);
    return `<section class="ini-sec${ab ? " aberta" : ""}${cls ? " " + cls : ""}" data-sec-id="${id}">
      <button type="button" class="ini-sec-cab" data-sec="${id}" aria-expanded="${ab}">
        <span class="ini-sec-ic">${ic}</span><span class="ini-sec-tx"><b>${tit}</b><small>${resumoTxt}</small></span><span class="ini-sec-seta" aria-hidden="true"></span>
      </button>
      ${ab ? `<div class="ini-sec-corpo">${corpo}${ir ? `<button type="button" class="ini-sec-mais" data-ir="${ir}">Ver mais detalhes <span>›</span></button>` : ""}</div>` : ""}
    </section>`;
  }
  const carregandoTxt = `<span class="ini-sec-lendo">Carregando…</span>`;
  const sinalN = (n) => (n > 0 ? "+" + n : String(n));
  const curtoR = (v) => { v = Number(v) || 0; const a = Math.abs(v); return a >= 1e6 ? "R$ " + (v / 1e6).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + " mi" : a >= 1e3 ? "R$ " + Math.round(v / 1e3).toLocaleString("pt-BR") + " mil" : "R$ " + Math.round(v).toLocaleString("pt-BR"); };

  function resumoVendas() {
    const v = resumo.vendas;
    if (!v) return carregandoTxt;
    if (v.erro) return "Sem leitura do Sienge agora";
    const vend = v.vendas.mes || 0, dist = v.distratos.mes || 0;
    return `No mês: <b>${vend}</b> ${vend === 1 ? "venda" : "vendas"} · <b>${dist}</b> ${dist === 1 ? "distrato" : "distratos"} · saldo <b class="${vend - dist > 0 ? "pos" : vend - dist < 0 ? "neg" : ""}">${sinalN(vend - dist)}</b>`;
  }
  function resumoCob() {
    const c = resumo.cob;
    if (!c) return carregandoTxt;
    if (c.erro) return "Sem leitura da carteira agora";
    const p = c.pct == null ? "—" : Number(c.pct).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + "%";
    const m = c.meta, p2 = (v) => (v == null ? "—" : Number(v).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + "%");
    const fm = (f) => (f === "fora" ? "neg" : f === "80" ? "" : "pos");
    const meta = m ? ` · Meta 2026: <b class="${fm(m.fv)}">${p2(m.valor)}</b> valor, <b class="${fm(m.fc)}">${p2(m.contratos)}</b> contratos` : "";
    return `Inadimplência <b class="${c.pct >= 5 ? "neg" : ""}">${p}</b> · ${Math.round(c.inad || 0).toLocaleString("pt-BR")} contratos em atraso · ${curtoR(c.atraso)}${meta}`;
  }
  function htmlObrasHome() {
    const o = resumo.obras;
    if (!o) return `<div class="ini-giro"></div>`;
    if (o.erro) return `<small class="ini-erro">Não foi possível ler as obras agora</small>`;
    if (!o.lista.length) return `<small class="ini-sub">Sem obras no Acompanhamento de obras</small>`;
    return `<div class="ini-obras-lista">${o.lista.map((x) => {
      const cls = x.dias == null ? "" : x.dias < 0 ? "pass" : x.dias <= 90 ? "perto" : "";
      const quando = x.dias == null ? "sem data de TVO" : x.dias < 0 ? `prazo passou há ${-x.dias} dias` : x.dias === 0 ? "é hoje" : x.dias <= 90 ? `faltam ${x.dias} dias` : `faltam ${Math.round(x.dias / 30.44)} meses`;
      const f = x.fis == null ? null : Math.max(0, Math.min(100, x.fis));
      return `<button type="button" class="ini-obra ${cls}" data-obra-ini="${esc(x.id)}">
        <span class="ini-obra-n">${esc(x.nome)}
          ${f == null ? `<small class="ini-obra-sem">sem RAO</small>` : `<span class="ini-obra-bar"><i style="width:${f.toFixed(1)}%"></i></span><small class="ini-obra-pc"><b>${f.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%</b> concluída</small>`}</span>
        <span class="ini-obra-d"><b>${x.data || "—"}</b><small>${quando}</small></span></button>`;
    }).join("")}</div>`;
  }
  function resumoObras() {
    const o = resumo.obras;
    if (!o) return carregandoTxt;
    if (o.erro) return "Sem leitura das obras agora";
    const n = o.lista.length, pass = o.lista.filter((x) => x.dias != null && x.dias < 0).length, perto = o.lista.filter((x) => x.dias != null && x.dias >= 0 && x.dias <= 90).length;
    const partes = [`<b>${n}</b> ${n === 1 ? "obra" : "obras"}`];
    if (pass) partes.push(`<b class="neg">${pass}</b> com prazo passado`);
    if (perto) partes.push(`<b>${perto}</b> entrega em até 90 dias`);
    return partes.join(" · ");
  }
  /* 13/12/2026: contratos com alto risco de distrato (já podem ser cancelados ou cancelam em até 30 dias), da mesma
     lista da tela Risco (configuracoes comercial/risco_cancelamento). Sem sub judice. Sem nome nem CPF na home. */
  // 13/12/2026: mesma conta e mesmas palavras da tela Risco de distrato (todos os lotes com atraso, sem sub judice),
  // separados por prazo: já podem cair, em até 30 dias e de 31 a 90 dias.
  function riscoAlto() {
    const D = resumo.risco;
    if (!D || D.erro) return null;
    const h = new Date(); h.setHours(12, 0, 0, 0);
    const dias = (iso) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || "")); return m ? Math.round((new Date(+m[1], +m[2] - 1, +m[3], 12) - h) / 864e5) : null; };
    const todos = (D.itens || []).filter((t) => !t.subj && t.tipo !== "n" && (Number(t.atraso) || 0) > 0).map((t) => Object.assign({}, t, { d: dias(t.cancela) }));
    const l = todos.slice().sort((a, b) => (a.d == null ? 9e9 : a.d) - (b.d == null ? 9e9 : b.d) || (Number(b.valor) || 0) - (Number(a.valor) || 0));
    const ja = l.filter((t) => t.d != null && t.d <= 0).length;
    const d30 = l.filter((t) => t.d != null && t.d > 0 && t.d <= 30).length;
    const d90 = l.filter((t) => t.d != null && t.d > 30 && t.d <= 90).length;
    return { l, ja, d30, d90, valor: l.reduce((s, t) => s + (Number(t.valor) || 0), 0) };
  }
  function resumoRisco() {
    if (!resumo.risco) return carregandoTxt;
    if (resumo.risco.erro) return "Sem leitura da lista de risco agora";
    const r = riscoAlto();
    if (!r.l.length) return "Nenhum lote em risco de distrato";
    return `<b class="neg">${r.l.length}</b> ${r.l.length === 1 ? "lote" : "lotes"} em risco · <b>${r.ja}</b> já ${r.ja === 1 ? "pode" : "podem"} cair · ${curtoR(r.valor)} em atraso`;
  }
  function htmlRiscoHome() {
    if (!resumo.risco) return `<div class="ini-giro"></div>`;
    if (resumo.risco.erro) return `<small class="ini-erro">Não foi possível ler a lista de risco agora</small>`;
    const r = riscoAlto();
    if (!r.l.length) return `<small class="ini-sub">Nenhum lote em risco de distrato.</small>`;
    const pc = (v) => v == null || v === "" ? "" : ` · ${Math.round(Number(v) || 0)}% pago`;
    const prox = r.l.slice(0, 5);
    return `<div class="ini-card ini-risco">
      <div class="ini-cob-grade ini-rk-grade">
        <div class="ini-cob-it"><small>Já podem cair</small><b class="neg">${r.ja}</b><em>prazo vencido</em></div>
        <div class="ini-cob-it"><small>Em até 30 dias</small><b>${r.d30}</b><em>vencem logo</em></div>
        <div class="ini-cob-it"><small>De 31 a 90 dias</small><b>${r.d90}</b><em>${curtoR(r.valor)} em atraso no total</em></div>
      </div>
      <div class="ini-rk-lista">${prox.map((t) => `<div class="ini-rk${t.d != null && t.d <= 0 ? " ja" : ""}">
        <span><b>${esc(t.unidade || "—")}</b><small>${esc(t.emp || "")}${pc(t.pctPago)}</small></span>
        <em>${t.d == null ? "sem data prevista" : t.d < 0 ? `pode cair há ${-t.d} dia${t.d === -1 ? "" : "s"}` : t.d === 0 ? "pode cair hoje" : `cai em ${t.d} dia${t.d === 1 ? "" : "s"}`}</em></div>`).join("")}</div>
      ${r.l.length > 5 ? `<small class="ini-sub">Os ${r.l.length} lotes estão na tela Risco de distrato.</small>` : ""}
    </div>`;
  }
  function resumoMacro() {
    const m = resumo.macro;
    if (!m) return carregandoTxt;
    if (m.erro) return "Sem leitura do Banco Central agora";
    return m.itens.slice(0, 3).map((x) => `${esc(String(x.nome).replace(/\s*\(.*\)/, ""))} <b>${x.valor == null ? "—" : esc(x.valor)}</b>`).join(" · ");
  }

  function resumoAprovarTxt() {
    const a = resumo.aprovar;
    if (!a) return carregandoTxt;
    if (a.erro) return "Não foi possível ler o Sienge agora";
    return a.n ? `<b>${a.n}</b> para aprovar · ${curtoR(a.valor)}` : "Nada aguardando aprovação";
  }
  function htmlAprovarHome() {
    const a = resumo.aprovar;
    if (!a || a.erro) return "";
    const lin = (t, x) => `<div class="ini-apr-l"><span>${t}</span><b>${x[0]}</b><em>${curtoR(x[1])}</em></div>`;
    return `<div class="ini-apr">${lin("Pedidos de compra", a.pedidos)}${lin("Medições de contrato", a.medicoes)}${lin("Contratos de suprimento", a.contratos)}</div>
      <button type="button" class="ini-sec-mais" data-ir="compras" data-apr-ir="1">Abrir aprovações <span>›</span></button>`;
  }

  function htmlResumo() {
    const L = [];
    if (podeMod("vendas")) L.push(["vendas", () => secao("vendas", "🏷️", "Vendas e distratos", resumoVendas(), htmlVendasHome(), "vendas")]);
    if (podeMod("cobranca")) L.push(["cobranca", () => secao("cobranca", "💸", "Contratos e inadimplência", resumoCob(), htmlCobrancaHome(), "cobranca")]);
    if (podeMod("risco")) L.push(["risco", () => secao("risco", "⚠️", "Risco de distrato", resumoRisco(), htmlRiscoHome(), "risco")]);
    if (podeMod("obras")) L.push(["obras", () => secao("obras", "🚜", "Obras e entrega ao cliente", resumoObras(), htmlObrasHome(), "obras")]);
    // 15/12/2026: aprovações do Sienge (pedidos, medições e contratos) — só para quem aprova.
    if (podeMod("compras") && resumo.aprovar) L.push(["aprovar", () => secao("aprovar", "✅", "Aprovações", resumoAprovarTxt(), htmlAprovarHome(), "")]);
    L.push(["macro", () => secao("macro", "📊", "Indicadores", resumoMacro(), htmlMacro(), "")]);
    // 12/12/2026: na ordem que a pessoa escolheu; assunto novo (ainda fora da ordem) vai para o fim, na ordem padrão.
    const ord = ordemSecoes(), pos = (id) => { const i = ord.indexOf(id); return i < 0 ? 999 : i; };
    L.sort((a, b) => pos(a[0]) - pos(b[0]));
    // 11/12/2026: a tela inicial mostra só os assuntos de cima; os demais módulos ficam no menu ☰ e na barra de baixo.
    return `<div class="ini-secs">${L.map((x) => x[1]()).join("")}</div>` +
      (L.length > 1 ? `<small class="ini-ordem-dica">Segure um assunto e arraste para mudar a ordem.</small>` : "");
  }

  /* 12/12/2026: segurar (0,45 s) o cabeçalho de um assunto e arrastar para cima ou para baixo muda a ordem.
     Enquanto arrasta, a página não rola; ao soltar, a ordem fica guardada. Toque curto continua abrindo/fechando. */
  const ordenandoHome = { ativo: false, pendente: false };
  function ligarOrdem(box) {
    if (!box || box.querySelectorAll(".ini-sec").length < 2) return;
    let timer = null, arr = null, inicioY = 0, ultimoY = 0, cancelouClique = false;
    const limpar = () => { clearTimeout(timer); timer = null; };
    const fim = () => {
      limpar();
      if (!arr) return;
      arr.el.classList.remove("arrastando"); arr.el.style.transform = "";
      box.classList.remove("ordenando");
      guardarOrdem([...box.querySelectorAll(".ini-sec")].map((s) => s.getAttribute("data-sec-id")));
      arr = null; ordenandoHome.ativo = false;
      if (ordenandoHome.pendente) { ordenandoHome.pendente = false; setTimeout(pintar, 50); }
    };
    box.querySelectorAll(".ini-sec-cab").forEach((cab) => {
      cab.addEventListener("contextmenu", (e) => e.preventDefault());
      cab.addEventListener("pointerdown", (e) => {
        if (e.button > 0) return;
        inicioY = ultimoY = e.clientY; cancelouClique = false;
        limpar();
        timer = setTimeout(() => {
          const el = cab.closest(".ini-sec");
          arr = { el, base: e.clientY, dy: 0 };
          cancelouClique = true; ordenandoHome.ativo = true;
          el.classList.add("arrastando"); box.classList.add("ordenando");
          try { if (navigator.vibrate) navigator.vibrate(25); } catch (er) {}
        }, 450);
      });
      cab.addEventListener("click", (e) => { if (cancelouClique) { e.stopImmediatePropagation(); e.preventDefault(); cancelouClique = false; } }, true);
    });
    const mover = (y) => {
      ultimoY = y;
      if (!arr) { if (Math.abs(y - inicioY) > 8) limpar(); return; }
      const el = arr.el;
      el.style.transform = `translateY(${y - arr.base}px)`;
      const meio = el.getBoundingClientRect().top + el.offsetHeight / 2;
      const ant = el.previousElementSibling, prox = el.nextElementSibling;
      if (ant && meio < ant.getBoundingClientRect().top + ant.offsetHeight / 2) {
        const h = ant.offsetHeight + 10; box.insertBefore(el, ant); arr.base -= h; el.style.transform = `translateY(${y - arr.base}px)`;
      } else if (prox && meio > prox.getBoundingClientRect().top + prox.offsetHeight / 2) {
        const h = prox.offsetHeight + 10; box.insertBefore(prox, el); arr.base += h; el.style.transform = `translateY(${y - arr.base}px)`;
      }
    };
    box.addEventListener("pointermove", (e) => mover(e.clientY));
    // No celular, depois de "pegar" o assunto, o dedo não rola a página.
    box.addEventListener("touchmove", (e) => { if (arr) { e.preventDefault(); mover(e.touches[0].clientY); } else if (timer && Math.abs(e.touches[0].clientY - inicioY) > 8) limpar(); }, { passive: false });
    ["pointerup", "pointercancel", "touchend", "touchcancel"].forEach((ev) => box.addEventListener(ev, fim));
    void ultimoY;
  }

  /* 10/12/2026: contratos ativos e inadimplência na home (mesma conta da tela de Cobrança). */
  function htmlCobrancaHome() {
    const c = resumo.cob;
    if (!c) return `<div class="ini-card ini-cob"><div class="ini-giro"></div></div>`;
    if (c.erro) return `<div class="ini-card ini-cob"><small class="ini-erro">Não foi possível ler a carteira agora.</small></div>`;
    const n = (v) => Math.round(Number(v) || 0).toLocaleString("pt-BR");
    const p = (v) => (v == null ? "—" : Number(v).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + "%");
    const curto = (v) => { v = Number(v) || 0; const a = Math.abs(v); return a >= 1e6 ? "R$ " + (v / 1e6).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + " mi" : a >= 1e3 ? "R$ " + Math.round(v / 1e3).toLocaleString("pt-BR") + " mil" : "R$ " + Math.round(v).toLocaleString("pt-BR"); };
    const cor = c.pct == null ? "" : c.pct >= 5 ? "ruim" : c.pct >= 2 ? "atencao" : "bom";
    const pc = c.contratos ? c.inad / c.contratos * 100 : null;
    return `<div class="ini-card ini-cob">
      <div class="ini-cob-grade">
        <div class="ini-cob-it"><small>Contratos ativos</small><b>${n(c.contratos)}</b><em>${n(c.contratos - c.inad)} em dia</em></div>
        <div class="ini-cob-it"><small>Em atraso</small><b class="neg">${n(c.inad)}</b><em>${p(pc)} dos contratos</em></div>
        <div class="ini-cob-it"><small>Valor em atraso</small><b>${curto(c.atraso)}</b><em>interna ${curto(c.int.v)} · ⚖ ${curto(c.sj.v)}</em></div>
        <div class="ini-cob-it pct ${cor}"><small>Inadimplência</small><b>${p(c.pct)}</b><em>da carteira</em></div>
      </div></div>`;
  }

  /* 10/12/2026: macro indicadores na home (Banco Central, pela rota /api/bcb-sgs dos Indexadores): dólar (PTAX venda),
     Selic meta e IPCA, IGP-M e IPC-DI acumulados em 12 meses. O olhinho mostra ou esconde (fica guardado no aparelho). */
  const CHAVE_MACRO = "integra-celular-macro-v1", CHAVE_MACRO_VER = "integra-celular-macro-ver";
  const macroVisivel = () => true; // 11/12/2026: a seção fechada já esconde; o resumo precisa dos números.
  function htmlMacro() {
    const m = resumo.macro;
    let corpo = `<div class="ini-giro"></div>`;
    if (m && m.erro) corpo = `<small class="ini-erro">Não foi possível ler o Banco Central agora.</small>`;
    else if (m) corpo = `<div class="ini-macro-grade">${m.itens.map((x) => `<div class="ini-macro-it${x.destaque ? " dest" : ""}"><small>${esc(x.nome)}</small><b>${x.valor == null ? "—" : esc(x.valor)}</b><em>${esc(x.ref || "")}</em></div>`).join("")}</div>
      <small class="ini-macro-fonte">Fonte: Banco Central (SGS). Índices de preço: acumulado dos últimos 12 meses publicados.</small>`;
    return `<div class="ini-card ini-macro">${corpo}</div>`;
  }

  async function lerMacro() {
    const D = window.IndexadoresDados;
    const serie = async (codigo, ini) => {
      if (D && D.serie) return D.serie(codigo, ini);
      const r = await fetch(`/api/bcb-sgs?code=${codigo}&dataInicial=${encodeURIComponent(ini)}`);
      if (!r.ok) return null;
      const j = await r.json();
      return Array.isArray(j) && j.length ? j : null;
    };
    const br = (d) => String(d.getDate()).padStart(2, "0") + "/" + String(d.getMonth() + 1).padStart(2, "0") + "/" + d.getFullYear();
    const hoje = new Date();
    const dDiario = new Date(hoje); dDiario.setDate(hoje.getDate() - 20);
    const dMensal = new Date(hoje.getFullYear(), hoje.getMonth() - 16, 1);
    const num = (v) => Number(String(v).replace(",", "."));
    const fmt = (v, c) => v.toLocaleString("pt-BR", { minimumFractionDigits: c, maximumFractionDigits: c });
    const mesRef = (d) => { const p = String(d).split("/"); return MESES[Number(p[1]) - 1] + "/" + String(p[2]).slice(2); };
    const diaRef = (d) => String(d).slice(0, 5);
    const [dol, selic, ipca, igpm, ipcdi] = await Promise.all([
      serie(1, br(dDiario)), serie(432, br(dDiario)), serie(433, br(dMensal)), serie(189, br(dMensal)), serie(191, br(dMensal))
    ].map((p) => p.catch(() => null)));
    const acum = (nome, l) => {
      const ok = (l || []).filter((r) => Number.isFinite(num(r.valor)));
      if (ok.length < 12) return { nome, valor: null, ref: "indisponível" };
      const u = ok.slice(-12);
      const v = (u.reduce((a, r) => a * (1 + num(r.valor) / 100), 1) - 1) * 100;
      return { nome, valor: fmt(v, 2) + "%", ref: "12m até " + mesRef(u[11].data) };
    };
    const ultimo = (l) => { const ok = (l || []).filter((r) => Number.isFinite(num(r.valor))); return ok.length ? ok[ok.length - 1] : null; };
    const d = ultimo(dol), s = ultimo(selic);
    const itens = [
      { nome: "Dólar (PTAX)", valor: d ? "R$ " + fmt(num(d.valor), 4) : null, ref: d ? "venda em " + diaRef(d.data) : "indisponível", destaque: true },
      { nome: "Selic", valor: s ? fmt(num(s.valor), 2) + "% a.a." : null, ref: s ? "meta em " + diaRef(s.data) : "indisponível", destaque: true },
      acum("IPCA", ipca), acum("IGP-M", igpm), acum("IPC-DI", ipcdi)
    ];
    if (itens.every((x) => x.valor == null)) throw new Error("sem dados");
    return { itens };
  }

  async function lerVendasSemana() {
    const A = window.ComercialApp;
    if (!A || typeof window.siengeFetchWithRetry !== "function") throw new Error("sem Sienge");
    const hoje = new Date(); hoje.setHours(0, 0, 0, 0);
    const seg = new Date(hoje); seg.setDate(hoje.getDate() - ((hoje.getDay() + 6) % 7));
    const dia1 = new Date(hoje.getFullYear(), hoje.getMonth(), 1);
    const desde = seg < dia1 ? seg : dia1; // semana pode começar no mês anterior
    const busca = new Date(desde); busca.setDate(desde.getDate() - 15); // contrato pode ter data anterior à emissão
    const ini = iso(busca), fim = iso(hoje), dHoje = iso(hoje), dSeg = iso(seg), dMes = iso(dia1);
    // Uma consulta por vez e sem engolir erro (o paginasSienge troca erro por lista vazia e a home mostrava 0).
    const todas = async (base) => {
      let out = [], off = 0;
      for (;;) {
        const r = await window.siengeFetchWithRetry(base + "&limit=200&offset=" + off, 5);
        const l = (r && r.results) || [];
        out = out.concat(l);
        if (l.length < 200) return out;
        off += 200;
      }
    };
    // 10/12/2026: com o batimento de hoje no banco (comercial_batimento, 7h), do Sienge só o dia de hoje.
    let l2, l3 = [], l4 = [], canc;
    const V = window.IntegraCelularVendas;
    const meta = V && window.sb ? await V.metaBatimento().catch(() => null) : null;
    if (meta && meta.date === dHoje && meta.done) {
      const ids = [];
      for (let d = new Date(busca.getFullYear(), busca.getMonth(), 1); d <= hoje; d.setMonth(d.getMonth() + 1)) ids.push(d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0"));
      const r = await window.sb.from("comercial_batimento").select("vendas, distratos").in("id", ids);
      if (r.error) throw r.error;
      const doBanco = { v: [], d: [] };
      (r.data || []).forEach((x) => { doBanco.v.push(...(x.vendas || [])); doBanco.d.push(...(x.distratos || [])); });
      const [h2, h3, h4, hc] = await Promise.all([
        todas(`/sales-contracts?situation=2&initialIssueDate=${dHoje}&finalIssueDate=${dHoje}`),
        todas(`/sales-contracts?situation=3&initialIssueDate=${dHoje}&finalIssueDate=${dHoje}`),
        todas(`/sales-contracts?situation=4&initialIssueDate=${dHoje}&finalIssueDate=${dHoje}`),
        todas(`/sales-contracts?situation=3&initialCancelDate=${dHoje}&finalCancelDate=${dHoje}`)
      ]);
      // Hoje vem do Sienge (o batimento é das 7h); o resto, do banco.
      l2 = h2.concat(h3, h4, doBanco.v.filter((c) => A.diaDaVenda(c) !== dHoje));
      canc = hc.concat(doBanco.d.filter((c) => A.diaDoDistrato(c) !== dHoje));
    } else {
      if (V) V.pedirBatimento();
      l2 = await todas(`/sales-contracts?situation=2&initialIssueDate=${ini}&finalIssueDate=${fim}`);
      l3 = await todas(`/sales-contracts?situation=3&initialIssueDate=${ini}&finalIssueDate=${fim}`);
      l4 = await todas(`/sales-contracts?situation=4&initialIssueDate=${ini}&finalIssueDate=${fim}`);
      canc = await todas(`/sales-contracts?situation=3&initialCancelDate=${iso(desde)}&finalCancelDate=${fim}`);
    }
    const contar = (lista, diaDe) => {
      const vistos = new Set(), r = { hoje: 0, semana: 0, mes: 0, emp: { hoje: {}, semana: {}, mes: {} } };
      const soma = (p, c, q) => {
        const e = A.resolveEnterprise(c), id = String(e.enterpriseId || e.name || "?");
        const o = r.emp[p][id] || (r.emp[p][id] = { nome: e.name && e.name !== id ? e.name : (A.prodLabel ? A.prodLabel(id, e.name) : id), n: 0 });
        o.n += q;
      };
      lista.forEach((c) => {
        const id = String(c && c.id != null ? c.id : "");
        if (!id || vistos.has(id)) return;
        vistos.add(id);
        const d = diaDe(c);
        if (!d || d > dHoje) return;
        const q = A.contractQty(c);
        if (d === dHoje) { r.hoje += q; soma("hoje", c, q); }
        if (d >= dSeg) { r.semana += q; soma("semana", c, q); }
        if (d >= dMes) { r.mes += q; soma("mes", c, q); }
      });
      return r;
    };
    const vendas = contar(l2.concat(l3, l4), (c) => A.diaDaVenda(c)), distratos = contar(canc, (c) => A.diaDoDistrato(c));
    // Por empreendimento e período: { id: { nome, v, d } }.
    const emp = {};
    ["hoje", "semana", "mes"].forEach((p) => {
      const o = emp[p] = {};
      [[vendas, "v"], [distratos, "d"]].forEach(([r, k]) => Object.keys(r.emp[p]).forEach((id) => {
        const x = o[id] || (o[id] = { nome: r.emp[p][id].nome, v: 0, d: 0 });
        x[k] += r.emp[p][id].n;
      }));
    });
    return {
      vendas, distratos, emp,
      desde: String(seg.getDate()).padStart(2, "0") + "/" + String(seg.getMonth() + 1).padStart(2, "0")
    };
  }

  async function lerEntregas() {
    if (!window.IntegraCelularObras || !window.IntegraCelularObras.dadosHome) throw new Error("sem obras");
    const hoje = new Date(); hoje.setHours(0, 0, 0, 0);
    const lista = (await window.IntegraCelularObras.dadosHome()).map((x) => {
      let data = "", dias = null;
      if (/^\d{4}-\d{2}-\d{2}/.test(String(x.tvo || ""))) {
        const [a, m, d] = String(x.tvo).slice(0, 10).split("-").map(Number);
        data = String(d).padStart(2, "0") + "/" + MESES[m - 1] + "/" + a;
        dias = Math.round((new Date(a, m - 1, d) - hoje) / 864e5);
      }
      return Object.assign({}, x, { data, dias });
    }).filter((x) => x.fis != null || (x.dias != null && x.dias > -180))
      // da obra mais avançada para a mais recente; sem RAO no fim
      .sort((a, b) => (b.fis == null ? -1 : b.fis) - (a.fis == null ? -1 : a.fis) || (a.dias == null ? 9e9 : a.dias) - (b.dias == null ? 9e9 : b.dias));
    return { lista };
  }

  async function carregarResumo(forcar) {
    if (resumo.lendo || (!forcar && Date.now() - resumo.quando < 5 * 60e3)) return;
    resumo.lendo = true; resumo.quando = Date.now();
    const pinta = () => { if (estado.tela !== "inicio") return; if (ordenandoHome.ativo) ordenandoHome.pendente = true; else pintar(); };
    const tarefas = [];
    // 10/12/2026: mostra na hora o último resultado do dia guardado no aparelho e atualiza por trás.
    const CHAVE_HOME = "integra-celular-home-vendas-v1";
    if (podeMod("vendas") && !resumo.vendas) {
      try { const c = JSON.parse(localStorage.getItem(CHAVE_HOME) || "null"); if (c && c.dia === iso(new Date()) && c.v) { resumo.vendas = c.v; pinta(); } } catch (e) {}
    }
    if (podeMod("vendas")) tarefas.push((async () => {
      for (let i = 0; i < 3; i++) {
        try {
          resumo.vendas = await lerVendasSemana();
          try { localStorage.setItem(CHAVE_HOME, JSON.stringify({ dia: iso(new Date()), v: resumo.vendas })); } catch (e) {}
          return;
        }
        catch (e) { console.warn("[home] vendas: " + ((e && e.message) || e)); if (i < 2) await new Promise((ok) => setTimeout(ok, 4000 * (i + 1))); }
      }
      if (!resumo.vendas || resumo.vendas.erro) resumo.vendas = { erro: true };
      resumo.quando = Date.now() - 4 * 60e3; // tenta de novo em 1 minuto
    })().then(pinta));
    if (podeMod("cobranca") && window.IntegraCelularCobranca && window.IntegraCelularCobranca.resumoHome) {
      const CHAVE_COB = "integra-celular-home-cob-v1";
      if (!resumo.cob) { try { const c = JSON.parse(localStorage.getItem(CHAVE_COB) || "null"); if (c && c.dia === iso(new Date()) && c.c) { resumo.cob = c.c; pinta(); } } catch (e) {} }
      tarefas.push(window.IntegraCelularCobranca.resumoHome().then((c) => {
        resumo.cob = c;
        try { localStorage.setItem(CHAVE_COB, JSON.stringify({ dia: iso(new Date()), c })); } catch (e) {}
      }, (e) => { console.warn("[home] cobrança: " + ((e && e.message) || e)); if (!resumo.cob) resumo.cob = { erro: true }; }).then(pinta));
    }
    if (macroVisivel() && !resumo.macro) {
      try { const c = JSON.parse(localStorage.getItem(CHAVE_MACRO) || "null"); if (c && c.dia === iso(new Date()) && c.m) { resumo.macro = c.m; pinta(); } } catch (e) {}
    }
    if (macroVisivel()) tarefas.push(lerMacro().then((m) => {
      resumo.macro = m;
      try { localStorage.setItem(CHAVE_MACRO, JSON.stringify({ dia: iso(new Date()), m })); } catch (e) {}
    }, () => { if (!resumo.macro) resumo.macro = { erro: true }; }).then(pinta));
    if (podeMod("risco") && window.DadosNucleo) tarefas.push((async () => {
      if (!window.sb) await new Promise((ok) => window.addEventListener("supabase-pronto", ok, { once: true }));
      const d = await window.DadosNucleo.lerConfig("risco_cancelamento", "comercial");
      return d && d.exists() ? d.data() : { itens: [] };
    })().then((d) => { resumo.risco = d; const R = window.IntegraCelularRisco; if (R && R._est && d && !d.erro) { R._est.dados = d; R._est.lidoEm = Date.now(); } }, () => { if (!resumo.risco) resumo.risco = { erro: true }; }).then(pinta));
    if (podeMod("compras") && window.IntegraCelularCompras && window.IntegraCelularCompras.resumoAprovar) {
      if (resumo.aprovar === undefined) resumo.aprovar = false;
      tarefas.push(window.IntegraCelularCompras.resumoAprovar().then((a) => { resumo.aprovar = a; }, () => { resumo.aprovar = { erro: true }; }).then(pinta));
    }
    if (podeMod("obras")) tarefas.push((async () => {
      if (!window.sb) await new Promise((ok) => window.addEventListener("supabase-pronto", ok, { once: true }));
      return lerEntregas();
    })().then((o) => { resumo.obras = o; }, () => { resumo.obras = { erro: true }; }).then(pinta));
    await Promise.all(tarefas);
    resumo.lendo = false;
  }

  const TITULOS = { gamificacao: "Gamificação", inicio: "Moura Leite", vistoria: "Minhas vistorias", vendas: "Vendas", risco: "Risco de distrato", obras: "Obras", mkt: "Marketing", estoque: "Estoque de lotes", reservas: "Reservas CV", sdr: "SDR · consultar cliente", compras: "Compras", parceiros: "Parceiros", financiamento: "Financiamento", caixa: "Saldo caixa", cobranca: "Cobrança", juridico: "Jurídico" };

  /* 10/12/2026: a barra de baixo tem sempre 4 módulos (além do Início), ou todos se a pessoa tiver menos.
     Primeiro os que ela marcou com ★ no menu ☰ (na ordem do "Organizar"); as vagas que sobram são preenchidas
     sozinhas com os módulos em que ela passa mais tempo (medido neste aparelho, por usuário). */
  const MAX_FAV = 4;
  const email = () => String((estado.usuario && estado.usuario.email) || "").toLowerCase();
  const chaveFav = () => "integra-celular-favoritos:" + email();
  const chaveUso = () => "integra-celular-uso:" + email();
  function favoritos() {
    const ids = liberados().map((m) => m.id);
    let lista = null;
    try { lista = JSON.parse(localStorage.getItem(chaveFav()) || "null"); } catch (e) { lista = null; }
    if (!Array.isArray(lista)) lista = [];
    return lista.filter((id, i) => ids.includes(id) && lista.indexOf(id) === i).slice(0, MAX_FAV);
  }

  // Tempo de uso por módulo (ms), só com o app aberto na tela; cada trecho conta no máximo 30 min.
  function lerUso() { try { return JSON.parse(localStorage.getItem(chaveUso()) || "{}") || {}; } catch (e) { return {}; } }
  const uso = { tela: null, desde: 0, rank: null };
  function marcarUso() {
    if (uso.tela && uso.tela !== "inicio" && uso.desde && estado.usuario) {
      const ms = Math.min(Date.now() - uso.desde, 30 * 60000);
      if (ms > 1000) { const u = lerUso(); u[uso.tela] = (u[uso.tela] || 0) + ms; try { localStorage.setItem(chaveUso(), JSON.stringify(u)); } catch (e) {} }
    }
    uso.tela = document.hidden || !estado.usuario || estado.parceiro ? null : estado.tela;
    uso.desde = Date.now();
  }
  document.addEventListener("visibilitychange", marcarUso);
  window.addEventListener("pagehide", marcarUso);
  // A ordem automática é calculada uma vez por abertura do app, para a barra não mudar enquanto a pessoa usa.
  function rankUso() {
    if (!uso.rank) {
      const u = lerUso(), ids = MODULOS.map((m) => m.id);
      uso.rank = ids.slice().sort((a, b) => (u[b] || 0) - (u[a] || 0) || ids.indexOf(a) - ids.indexOf(b));
    }
    return uso.rank;
  }
  /** A barra de baixo: favoritos + os mais usados até completar 4. auto = ids preenchidos sozinhos. */
  // 12/12/2026: adianta os dados das telas da barra de baixo (só as liberadas), sem pintar nada. Erro é silencioso:
  // a tela, ao abrir, busca de novo. Cobrança fica pronta pelo resumoHome; Risco pelo carregarResumo.
  function aquecer() {
    try {
      const ids = barra().todos;
      const V = window.IntegraCelularVendas;
      if (ids.includes("vendas") && podeMod("vendas") && V && V.preparar) {
        const vai = () => V.preparar().catch(() => {});
        if (window.sb) vai(); else window.addEventListener("supabase-pronto", vai, { once: true });
      }
    } catch (e) {}
  }

  function barra() {
    const favs = favoritos(), ids = liberados().map((m) => m.id);
    const auto = rankUso().filter((id) => ids.includes(id) && !favs.includes(id)).slice(0, Math.max(0, MAX_FAV - favs.length));
    return { favs, auto, todos: favs.concat(auto) };
  }
  function guardarFav(lista) { try { localStorage.setItem(chaveFav(), JSON.stringify(lista.slice(0, MAX_FAV))); } catch (e) {} salvarPrefServidor(); }
  const INICIO = { id: "inicio", nome: "Início", icone: "🏠" };

  function htmlNav() {
    const novas = estado.carregouVistorias ? contarNovas() : 0;
    const porId = {}; liberados().forEach((m) => { porId[m.id] = m; });
    return [INICIO].concat(barra().todos.map((id) => porId[id])).map((m) => `<button type="button" data-ir="${m.id}" class="${estado.tela === m.id ? "on" : ""}">
        <span class="nav-ic">${m.icone}</span>${esc(m.nome)}${m.id === "vistoria" && novas ? `<span class="nav-qtd${temUrgente() ? "" : " nav-qtd-calma"}">${novas}</span>` : ""}
      </button>`).join("");
  }

  /* 10/12/2026: menu limpo (ícone, nome e ★). A ordem da barra de baixo muda no modo "Organizar": setas discretas
     em cada favorito; "Pronto" volta ao menu normal. */
  let organizando = false;
  const SETA = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d < 0 ? "M6 15l6-6 6 6" : "M6 9l6 6 6-6"}" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  function htmlGaveta() {
    const novas = estado.carregouVistorias ? contarNovas() : 0;
    const favs = favoritos();
    if (favs.length < 2) organizando = false;
    const porId = {}; liberados().forEach((m) => { porId[m.id] = m; });
    const item = (m, fav, auto) => `<div class="gav-linha" data-mod="${m.id}">
        <button type="button" data-ir="${m.id}" class="gav-item${estado.tela === m.id ? " on" : ""}">
          <span class="gav-ic">${m.icone}</span><span class="gav-tx">${esc(m.nome)}${auto ? `<small class="gav-auto">mais usado</small>` : ""}</span>${m.id === "vistoria" && novas ? `<span class="nav-qtd gav-qtd${temUrgente() ? "" : " nav-qtd-calma"}">${novas}</span>` : ""}
        </button>
        ${m.id === "inicio" ? "" : `<button type="button" class="gav-estrela${fav ? " on" : ""}" data-fav="${m.id}" aria-label="${fav ? "Tirar dos favoritos" : "Pôr nos favoritos"}">${fav ? "★" : "☆"}</button>`}
      </div>`;
    const ordem = (m, pos) => `<div class="gav-ord">
        <span class="gav-pos">${pos + 1}</span><span class="gav-ic">${m.icone}</span><span class="gav-tx">${esc(m.nome)}</span>
        <button type="button" class="gav-seta" data-mover="${m.id}" data-dir="-1" aria-label="Subir ${esc(m.nome)}"${pos === 0 ? " disabled" : ""}>${SETA(-1)}</button>
        <button type="button" class="gav-seta" data-mover="${m.id}" data-dir="1" aria-label="Descer ${esc(m.nome)}"${pos === favs.length - 1 ? " disabled" : ""}>${SETA(1)}</button>
      </div>`;
    const B = barra();
    const outros = liberados().filter((m) => !B.todos.includes(m.id));
    const cab = `<div class="gav-sec gav-sec-fav"><span>Barra de baixo <small>${favs.length ? favs.length + " escolhido" + (favs.length > 1 ? "s" : "") : "automática"}</small></span>${favs.length >= 2 ? `<button type="button" class="gav-org${organizando ? " on" : ""}" id="gav-org">${organizando ? "Pronto" : "Organizar"}</button>` : ""}</div>`;
    const corpoFav = organizando ? `<div class="gav-ordem">${favs.map((id, i) => ordem(porId[id], i)).join("")}</div><p class="gav-vazio">As setas mudam a ordem na barra de baixo.</p>`
      : favs.map((id) => item(porId[id], true)).join("") + B.auto.map((id) => item(porId[id], false, true)).join("") +
        (B.auto.length ? `<p class="gav-vazio">Sem ★, a barra completa sozinha com os módulos que você mais usa. Toque na ☆ para fixar.</p>` : "");
    return item(INICIO, false) + cab + `<div class="gav-favs" id="gav-favs">${corpoFav}</div>` +
      (outros.length && !organizando ? `<div class="gav-sec">Outros módulos</div>` + outros.map((m) => item(m, false)).join("") : "") +
      `<p class="gav-aviso" id="gav-aviso" hidden></p>` + htmlVersao();
  }

  /* 10/12/2026: versão do Integra (a mesma do rodapé do sistema), lida de /versao.json, que sobe a cada versão. */
  let versaoIntegra = null;
  // 13/12/2026: na tela inicial só "v1.0.xxxx", centralizado no pé; na gaveta segue com a data.
  const htmlVersao = (curta) => !versaoIntegra ? "" : curta ? `<p class="versao-integra curta">v${esc(versaoIntegra.versao)}</p>`
    : `<p class="versao-integra">Integra v${esc(versaoIntegra.versao)}${versaoIntegra.data ? " · " + esc(versaoIntegra.data) : ""}</p>`;
  fetch("/versao.json", { cache: "no-store" }).then((r) => r.ok ? r.json() : null).then((v) => {
    if (!v || !v.versao) return;
    versaoIntegra = v;
    document.querySelectorAll("[data-versao]").forEach((el) => { el.outerHTML = htmlVersao(true); });
    const g = document.querySelector(".versao-integra:not(.curta)"); if (!g) { const gv = document.getElementById("gav-aviso"); if (gv) gv.insertAdjacentHTML("afterend", htmlVersao()); }
  }).catch(() => {});

  /** Repinta só o menu e a barra de baixo (sem recarregar a tela aberta). */
  function pintarMenus() {
    const lista = document.getElementById("gav-lista"), nav = raiz.querySelector(".nav-inf");
    if (lista) lista.innerHTML = htmlGaveta();
    if (nav) nav.innerHTML = htmlNav();
    ligarMenus();
  }

  function ligarMenus() {
    raiz.querySelectorAll("#gav-lista [data-ir], .nav-inf [data-ir]").forEach((b) => { b.onclick = () => irPara(b.getAttribute("data-ir")); });
    raiz.querySelectorAll("[data-fav]").forEach((b) => {
      b.onclick = () => {
        const id = b.getAttribute("data-fav"), favs = favoritos();
        if (favs.includes(id)) { guardarFav(favs.filter((x) => x !== id)); uso.rank = null; }
        else if (favs.length >= MAX_FAV) {
          const av = document.getElementById("gav-aviso");
          if (av) { av.textContent = `A barra tem até ${MAX_FAV} favoritos. Tire a ★ de um para pôr outro.`; av.hidden = false; }
          return;
        } else guardarFav(favs.concat(id));
        pintarMenus();
      };
    });
    const org = document.getElementById("gav-org");
    if (org) org.onclick = () => { organizando = !organizando; pintarMenus(); };
    raiz.querySelectorAll("[data-mover]").forEach((b) => {
      b.onclick = () => {
        const favs = favoritos(), i = favs.indexOf(b.getAttribute("data-mover")), j = i + Number(b.getAttribute("data-dir"));
        if (i < 0 || j < 0 || j >= favs.length) return;
        [favs[i], favs[j]] = [favs[j], favs[i]];
        guardarFav(favs);
        pintarMenus();
      };
    });
  }

  /** Monta a tela atual: cabeçalho, conteúdo e o menu inferior (Início + módulos liberados). */
  /** Modo parceiro (e-mail de fora da empresa): só o portal da parceria, sem menu, sem Sienge e sem banco. */
  function pintarParceiro(simular) {
    estado.tela = "parceiros";
    raiz.innerHTML = `<header>
        <img src="/vistoria-app/icone-192.png?v=2" alt="">
        <div class="tit"><b>Portal do parceiro${simular ? " · simulação" : ""}</b><span>${esc(estado.usuario.email)}</span></div>
        <button type="button" id="sair">${simular ? "Voltar" : "Sair"}</button>
      </header>
      <main><div id="pc-root"></div></main>`;
    document.getElementById("sair").onclick = simular ? sairSimulacaoParceiro : sair;
    if (window.IntegraCelularParceiros) window.IntegraCelularParceiros.abrir(document.getElementById("pc-root"), { parceiro: true, simular: !!simular, aoSairSimulacao: sairSimulacaoParceiro });
  }
  /** 12/12/2026: ADM vendo como parceiro (entrada "Sou parceiro terrenista" ou "Ver como parceiro" em Parceiros). */
  function entradaParceiro() {
    try {
      // 14/12/2026: ?entrada=parceiro (Configurações gerais do app › Simular abre o portal no celular embutido).
      if (new URLSearchParams(window.location.search).get("entrada") === "parceiro") sessionStorage.setItem("integra-entrada", "parceiro");
      return sessionStorage.getItem("integra-entrada") === "parceiro";
    } catch (e) { return false; }
  }
  function sairSimulacaoParceiro() {
    try { sessionStorage.removeItem("integra-entrada"); } catch (e) {}
    window.location.href = window.location.pathname;
  }
  window.IntegraCelularSimularParceiro = () => {
    try { sessionStorage.setItem("integra-entrada", "parceiro"); } catch (e) {}
    window.location.href = window.location.pathname;
  };

  function pintar() {
    if (estado.parceiro) { pintarParceiro(); return; }
    const mods = liberados();
    if (estado.tela !== "inicio" && !mods.some((m) => m.id === estado.tela)) estado.tela = "inicio";
    let conteudo = "";
    if (estado.tela === "vistoria") conteudo = htmlVistoria();
    else if (estado.tela === "vendas") conteudo = `<div id="vd-root"></div>`;
    else if (estado.tela === "risco") conteudo = `<div id="rk-root"></div>`;
    else if (estado.tela === "obras") conteudo = `<div id="ob-root"></div>`;
    else if (estado.tela === "mkt") conteudo = `<div id="mk-root"></div>`;
    else if (estado.tela === "estoque") conteudo = `<div id="es-root"></div>`;
    else if (estado.tela === "reservas") conteudo = `<div id="rc-root"></div>`;
    else if (estado.tela === "sdr") conteudo = `<div id="sd-root"></div>`;
    else if (estado.tela === "compras") conteudo = `<div id="cp-root"></div>`;
    else if (estado.tela === "parceiros") conteudo = `<div id="pc-root"></div>`;
    else if (estado.tela === "financiamento") conteudo = `<div id="fi-root"></div>`;
    else if (estado.tela === "caixa") conteudo = `<div id="cx2-root"></div>`;
    else if (estado.tela === "cobranca") conteudo = `<div id="cb-root"></div>`;
    else if (estado.tela === "juridico") conteudo = `<div id="jr-root"></div>`;
    else if (estado.tela === "gamificacao") conteudo = `<div id="gm-root"></div>`;
    else conteudo = htmlInicio();
    raiz.innerHTML = `<header>
        <button type="button" class="menu-btn" id="menu-abrir" aria-label="Abrir menu">☰</button>
        <img src="/vistoria-app/icone-192.png?v=2" alt="">
        <div class="tit"><b>${esc(TITULOS[estado.tela] || "Moura Leite")}</b><span>${esc(estado.usuario.email)}</span></div>
      </header>
      <div class="gav-fundo" id="gav-fundo" hidden></div>
      <aside class="gaveta" id="gaveta" aria-hidden="true">
        <div class="gav-topo">
          <img src="/vistoria-app/icone-192.png?v=2" alt="">
          <div><b>${esc(estado.usuario.nome || "Integra")}</b><span>${esc(estado.usuario.email)}</span></div>
          <button type="button" class="gav-fechar" id="gav-fechar" aria-label="Fechar menu">✕</button>
        </div>
        <div class="gav-lista" id="gav-lista">${htmlGaveta()}</div>
        ${estado.admin && !estado.simulando ? `<button type="button" class="gav-integra" id="gav-integra">🖥️ Ver o Integra como no computador</button>` : ""}
        ${htmlBotaoDigital()}
        <button type="button" class="gav-sair" id="sair">Sair</button>
      </aside>
      ${estado.simulando ? `<div class="sim-func">👁 Vendo como <b>${esc(estado.usuario.nome)}</b> (${esc(estado.simulando.perfil || "sem perfil")}). Os dados vêm com o seu acesso de administrador. <button type="button" id="sim-func-sair">Sair da simulação</button></div>` : ""}
      <main class="com-nav">${conteudo}</main>
      <nav class="nav-inf">${htmlNav()}</nav>
      <button type="button" class="pg-fab" id="pg-fab" aria-label="Pergunte ao Integra">✨<span>Pergunte</span></button>`;
    document.getElementById("sair").onclick = sair;
    pintarBotaoDigital();
    // 17/12/2026: abre o Integra no navegador (fora do app), desenhado como no computador.
    const gavIntegra = document.getElementById("gav-integra");
    if (gavIntegra) gavIntegra.onclick = () => { window.open(location.origin + "/?tela=computador", "_blank", "noopener"); };
    const simSair = document.getElementById("sim-func-sair"); if (simSair) simSair.onclick = sairDaSimulacao;
    // 11/12/2026: Pergunte ao Integra (vistoria-app/pergunte.js): dúvida respondida pelo Claude com as permissões do perfil.
    document.getElementById("pg-fab").onclick = () => { if (window.IntegraCelularPergunte) window.IntegraCelularPergunte.abrir(); };
    const gav = document.getElementById("gaveta"), fundo = document.getElementById("gav-fundo");
    const menu = (abrir) => { gav.classList.toggle("aberta", abrir); gav.setAttribute("aria-hidden", abrir ? "false" : "true"); fundo.hidden = !abrir; };
    document.getElementById("menu-abrir").onclick = () => menu(true);
    document.getElementById("gav-fechar").onclick = () => menu(false);
    fundo.onclick = () => menu(false);
    raiz.querySelectorAll("[data-ir]").forEach((b) => { b.onclick = () => {
      if (b.hasAttribute("data-apr-ir") && window.IntegraCelularCompras) window.IntegraCelularCompras.abrirAprovar();
      irPara(b.getAttribute("data-ir"));
    }; });
    ligarMenus();
    const ini = raiz.querySelector(".ini"); if (ini) ini.style.setProperty("--ini-topo", Math.round(ini.getBoundingClientRect().top + window.scrollY) + "px");
    if (estado.tela === "inicio") carregarResumo();
    raiz.querySelectorAll("[data-sec]").forEach((b) => { b.onclick = () => {
      const id = b.getAttribute("data-sec");
      alternarSecao(id); pintar();
      // Leva o quadro aberto para o topo, logo abaixo do cabeçalho do app.
      const cab = abertos.has(id) && raiz.querySelector(`[data-sec="${id}"]`);
      if (cab) { const topo = (document.querySelector(".topo, header") || {}).offsetHeight || 0; window.scrollTo({ top: cab.getBoundingClientRect().top + window.scrollY - topo - 8, behavior: "smooth" }); }
    }; });
    ligarOrdem(raiz.querySelector(".ini-secs"));
    raiz.querySelectorAll("[data-per]").forEach((b) => { b.onclick = () => { resumo.per = b.getAttribute("data-per"); pintar(); }; });
    raiz.querySelectorAll("[data-rk]").forEach((b) => { b.onclick = () => { resumo.rk = b.getAttribute("data-rk"); pintar(); }; });
    raiz.querySelectorAll("[data-obra-ini]").forEach((b) => {
      b.onclick = () => { if (window.IntegraCelularObras) window.IntegraCelularObras.abrirObra(b.getAttribute("data-obra-ini")); irPara("obras"); };
    });
    if (estado.tela === "vistoria") {
      document.getElementById("atualizar").onclick = recarregar;
      const av = document.getElementById("vs-avisos");
      if (av) av.onclick = ativarPush;
      raiz.querySelectorAll("[data-aba]").forEach((b) => { b.onclick = () => { estado.aba = b.getAttribute("data-aba"); pintar(); }; });
    }
    if (estado.tela === "vendas" && window.IntegraCelularVendas) {
      window.IntegraCelularVendas.abrir(document.getElementById("vd-root"));
    }
    if (estado.tela === "sdr" && window.IntegraCelularSdr) {
      window.IntegraCelularSdr.abrir(document.getElementById("sd-root"));
    }
    if (estado.tela === "reservas" && window.IntegraCelularReservasCv) {
      window.IntegraCelularReservasCv.abrir(document.getElementById("rc-root"));
    }
    if (estado.tela === "risco" && window.IntegraCelularRisco) {
      window.IntegraCelularRisco.abrir(document.getElementById("rk-root"));
    }
    if (estado.tela === "obras" && window.IntegraCelularObras) {
      window.IntegraCelularObras.abrir(document.getElementById("ob-root"));
    }
    if (estado.tela === "mkt" && window.IntegraCelularMkt) {
      window.IntegraCelularMkt.abrir(document.getElementById("mk-root"));
    }
    if (estado.tela === "estoque" && window.IntegraCelularEstoque) {
      window.IntegraCelularEstoque.abrir(document.getElementById("es-root"));
    }
    if (estado.tela === "compras" && window.IntegraCelularCompras) {
      window.IntegraCelularCompras.abrir(document.getElementById("cp-root"));
    }
    if (estado.tela === "financiamento" && window.IntegraCelularFinanciamento) {
      window.IntegraCelularFinanciamento.abrir(document.getElementById("fi-root"));
    }
    if (estado.tela === "caixa" && window.IntegraCelularCaixa) {
      window.IntegraCelularCaixa.abrir(document.getElementById("cx2-root"));
    }
    if (estado.tela === "cobranca" && window.IntegraCelularCobranca) {
      window.IntegraCelularCobranca.abrir(document.getElementById("cb-root"));
    }
    if (estado.tela === "juridico" && window.IntegraCelularJuridico) {
      window.IntegraCelularJuridico.abrir(document.getElementById("jr-root"));
    }
    if (estado.tela === "parceiros" && window.IntegraCelularParceiros) {
      window.IntegraCelularParceiros.abrir(document.getElementById("pc-root"), { parceiro: false, admin: estado.admin });
    }
    if (estado.tela === "gamificacao" && window.IntegraCelularGamificacao) {
      window.IntegraCelularGamificacao.abrir(document.getElementById("gm-root"));
    }
  }

  /** Troca de aba pelo endereço (#vistoria, #vendas): o botão Voltar do celular também funciona. */
  function irPara(tela) {
    const alvo = tela && tela !== "inicio" ? "#" + tela : "#";
    if (window.location.hash === alvo || (alvo === "#" && !window.location.hash)) { estado.tela = tela || "inicio"; abrirTela(); return; }
    window.location.hash = alvo === "#" ? "" : alvo;
  }
  window.addEventListener("hashchange", () => {
    if (!estado.usuario || estado.parceiro) return;
    estado.tela = String(window.location.hash || "").replace(/^#/, "") || "inicio";
    abrirTela();
  });

  async function abrirTela() {
    marcarUso();
    if (estado.tela === "vistoria" && !estado.carregouVistorias) {
      raiz.querySelector("main") && (raiz.querySelector("main").innerHTML = `<div class="carregando"><div class="giro"></div>Carregando vistorias…</div>`);
      try { await carregarVistorias(); } catch (e) { telaAviso("Não foi possível carregar as vistorias", (e && e.message) || String(e)); return; }
    }
    pintar();
    window.scrollTo(0, 0);
  }

  async function recarregar() {
    if (estado.tela !== "vistoria") { try { await carregarVistorias(); } catch (e) {} pintar(); return; }
    const b = document.getElementById("atualizar");
    if (b) { b.disabled = true; b.textContent = "Atualizando…"; }
    try {
      await carregarVistorias();
      pintar();
    } catch (e) {
      telaAviso("Não foi possível carregar as vistorias", (e && e.message) || String(e));
    }
  }

  async function iniciar() {
    if (!window.msal) {
      telaEntrar("O login da Microsoft não carregou. Verifique a internet e abra o app de novo.");
      return;
    }
    msalApp = new msal.PublicClientApplication({
      auth: {
        clientId: AZURE.clientId,
        authority: "https://login.microsoftonline.com/" + AZURE.tenantId,
        redirectUri: URL_LOGIN
      },
      cache: { cacheLocation: "localStorage", storeAuthStateInCookie: true }
    });
    try {
      if (typeof msalApp.initialize === "function") await msalApp.initialize();
      const resp = await msalApp.handleRedirectPromise();
      estado.conta = (resp && resp.account) || msalApp.getAllAccounts()[0] || null;
      // Voltou agora do login: começa a contar a inatividade do zero. Reabriu o app depois do tempo: entra de novo.
      if (resp && resp.account) marcarUsoG(true);
      else if (estado.conta && sessaoParadaG()) {
        // 24/12/2026: com a digital ativada, o app abre travado e destrava com ela; sem, volta ao login.
        if (podeTravar()) travar(); else { await sairPorInatividade(); return; }
      }
      else if (estado.conta) marcarUsoG(true);
      mostrarGestao();
    } catch (e) {
      const msg = String((e && (e.errorMessage || e.message)) || e);
      telaEntrar(/AADSTS50011/.test(msg)
        ? "O endereço do app ainda não foi liberado no Azure. Avise o administrador do Integra."
        : "Não foi possível entrar: " + msg);
      return;
    }
    if (!estado.conta) { telaEntrar(); return; }
    const email = String(estado.conta.username || "").trim().toLowerCase();
    // 10/12/2026: parceiro (convidado no Entra ID, e-mail de fora): só o portal da parceria, pelo /api/parceiro.
    if (!/@mouraleite\.com(\.br)?$/.test(email)) {
      estado.parceiro = true;
      estado.usuario = { email, nome: estado.conta.name || email };
      pintarParceiro();
      return;
    }
    if (entradaParceiro()) {
      estado.parceiro = true;
      estado.usuario = { email, nome: estado.conta.name || email };
      pintarParceiro(true);
      return;
    }
    try {
      await esperarDados();
      const u = await lerUsuario(email);
      const ativo = u && (!u.status || String(u.status).toUpperCase() !== "INATIVO");
      if (!u || !ativo) {
        telaAviso("Acesso não liberado", "Seu usuário não está ativo no Integra. Peça ao administrador para liberar o seu cadastro.");
        return;
      }
      estado.usuario = Object.assign({}, u, { email: String(u.email || email).toLowerCase(), nome: u.name || estado.conta.name || email });
      const perfil = u.profile_name || u.perfil || "";
      estado.admin = /^ADMINISTRADOR( PRINCIPAL)?$/.test(String(perfil).trim().toUpperCase().replace(/\s+/g, " "));
      try { estado.perms = await lerPermissoes(perfil); } catch (e) { estado.perms = {}; }
      // 11/12/2026: "Ver como funcionário" (só administrador): menus e telas com o perfil de outro usuário.
      const como = lerComo();
      if (como && estado.admin) {
        const alvo = await lerUsuarioPorEmail(como).catch(() => null);
        if (alvo) {
          const perfilAlvo = alvo.profile_name || alvo.perfil || "";
          estado.simulando = { por: estado.usuario.email, perfil: perfilAlvo };
          estado.usuario = Object.assign({}, alvo, { email: String(alvo.email || como).toLowerCase(), nome: alvo.name || alvo.nome || como });
          estado.admin = /^ADMINISTRADOR( PRINCIPAL)?$/.test(String(perfilAlvo).trim().toUpperCase().replace(/\s+/g, " "));
          try { estado.perms = await lerPermissoes(perfilAlvo); } catch (e) { estado.perms = {}; }
        } else { try { sessionStorage.removeItem("integra-como"); } catch (e) {} }
      }
      lerInatividade().then(() => setTimeout(oferecerDigital, 4000));
      try { await Promise.race([carregarPrefServidor(), new Promise((r) => setTimeout(r, 2500))]); } catch (e) {}
      const mods = liberados();
      if (!mods.length) {
        telaAviso("Acesso não liberado", "Seu perfil no Integra ainda não tem nenhum menu liberado para o celular (Vistoria ou Dashboard Comercial). Peça ao administrador.");
        return;
      }
      // Só um módulo (ex.: vistoriador): abre direto nele, como o app de vistorias fazia.
      const pedido = String(window.location.hash || "").replace(/^#/, "");
      estado.tela = mods.some((m) => m.id === pedido) ? pedido : (mods.length === 1 ? mods[0].id : "inicio");
      // 12/12/2026: enquanto a abertura (5 s) está na tela, já busca a Home e as telas da barra de baixo.
      if (estado.tela !== "inicio") carregarResumo();
      aquecer();
      if (mods.some((m) => m.id === "vistoria")) { try { await carregarVistorias(); } catch (e) {} }
      await abrirTela();
    } catch (e) {
      telaAviso("Não foi possível abrir o Integra", (e && e.message) || String(e));
    }
  }

  // Volta para o app (por exemplo, depois de enviar uma vistoria): atualiza a lista.
  window.addEventListener("pageshow", (ev) => {
    if (ev.persisted && estado.usuario && liberados().some((m) => m.id === "vistoria")) recarregar();
  });

  iniciar();
})();
