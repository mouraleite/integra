/* Área do cliente (10/12/2026): extrato, 2ª via de boleto, boleto atualizado de parcela vencida, informe de
   rendimentos, simulação de antecipação e de renegociação (com pedido para a cobrança).
   Entrada por CPF + código enviado ao e-mail cadastrado. Tudo passa pela rota /api/cliente. */
(function () {
  "use strict";
  const app = document.getElementById("app");
  const CHAVE = "integra-cliente-sessao-v1";
  const est = { token: "", nome: "", dados: null, erro: "", carregando: false, pedidos: null };

  const esc = (v) => String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const brl = (n) => (Number(n) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  const data = (iso) => (iso && iso.length >= 10 ? iso.slice(8, 10) + "/" + iso.slice(5, 7) + "/" + iso.slice(0, 4) : "—");
  const so = (v) => String(v || "").replace(/\D/g, "");
  const cpfFmt = (v) => { const d = so(v).slice(0, 11); return d.replace(/^(\d{3})(\d)/, "$1.$2").replace(/^(\d{3})\.(\d{3})(\d)/, "$1.$2.$3").replace(/\.(\d{3})(\d{1,2})$/, ".$1-$2"); };
  const primeiro = (n) => { const p = String(n || "").trim().split(/\s+/)[0] || ""; return p.charAt(0) + p.slice(1).toLowerCase(); };

  /* 11/12/2026: Simulador do App (Integra › Relacionamento › Buscar Cliente, só administrador). O Integra abre esta
     página num iframe com #sim=<token>: a sessão vigiada da equipe (sem boleto, pedido nem atendimento de verdade) vive
     só nesta página, nada vai para o localStorage, e as respostas do assistente vão para os "bastidores" do Integra. */
  const SIM = (() => { const m = /[#&]sim=([A-Za-z0-9_-]{20,})/.exec(location.hash || ""); return m ? m[1] : ""; })();
  // 13/12/2026: no teste do assunto (Base de conhecimento), o celular já abre o chat com o cliente pedindo o assunto.
  const SIM_CHAT = SIM ? String(new URLSearchParams(location.search).get("chat") || "").slice(0, 200) : "";
  // 16/12/2026: o link do app do cliente é /cliente; aberto pelo endereço antigo no navegador, mostra o novo.
  try { if (!SIM && location.pathname.indexOf("/vistoria-app/cliente.html") === 0 && !(window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) && !window.navigator.standalone) history.replaceState(null, "", "/cliente" + location.search + location.hash); } catch (e) {}
  if (SIM) {
    est.token = SIM; est.previa = true; est.sim = true;
    try { history.replaceState(null, "", location.pathname + location.search); } catch (e) {}
  } else {
    try { const s = JSON.parse(localStorage.getItem(CHAVE) || "null"); if (s && s.token && s.ate > Date.now()) { est.token = s.token; est.nome = s.nome || ""; est.previa = !!s.previa; est.teste = !!s.teste; } } catch (e) {}
  }
  const avisarIntegra = (msg) => { if (est.sim && window.parent !== window) try { window.parent.postMessage(msg, location.origin); } catch (e) {} };

  /* 11/12/2026: Configurações gerais do app (Integra, só administrador): nome e avatar do assistente, tempos, voz e
     digital. Começa com o padrão (ou a última cópia deste aparelho) e atualiza pelo servidor. */
  const CHAVE_CONF = "integra-cliente-config-v1";
  const CONF = {
    assistente: { nome: "Assistente Moura Leite", avatar: "", boasVindas: "Olá, {nome}! Sou o assistente virtual da Moura Leite. Posso ajudar com boletos, parcelas, quitação e o andamento do seu loteamento. Como posso ajudar?" },
    voz: { respostaEmAudio: true, maxAudioSeg: 60 },
    tempos: { chatInativoMin: 10, avisoAntesMin: 2, notificarEncerramento: true, textoNotificacao: "Encerramos o seu atendimento por falta de interação. Se precisar, é só chamar o assistente de novo." },
    seguranca: { sessaoInativaMin: 15, sessaoMaxMin: 120, codigoMin: 10, digital: true },
    boletos: { textoRegistro: "O banco leva pelo menos 2 horas para registrar o boleto. Pague depois desse prazo.", gerarAVencer: true }
  };
  const juntarConf = (o) => { if (!o || typeof o !== "object") return; Object.keys(CONF).forEach((g) => { if (o[g] && typeof o[g] === "object") Object.keys(CONF[g]).forEach((k) => { if (o[g][k] != null && typeof o[g][k] === typeof CONF[g][k]) CONF[g][k] = o[g][k]; }); }); };
  try { juntarConf(JSON.parse(localStorage.getItem(CHAVE_CONF) || "null")); } catch (e) {}
  const confPronta = fetch("/api/cliente", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ acao: "app-config" }) })
    .then((r) => (r.ok ? r.json() : null)).then((o) => { if (o) { juntarConf(o); try { localStorage.setItem(CHAVE_CONF, JSON.stringify(o)); } catch (e) {} } }).catch(() => {});

  /* 11/12/2026: sessão parada. Sem tocar no app pelo tempo configurado (15 min), a sessão termina por segurança, sem
     aviso. O servidor confere o mesmo (cliente_sessoes.ultimo_uso). A prévia e o simulador seguem o próprio prazo. */
  const CHAVE_USO = "integra-cliente-uso-v1";
  let usoGravado = 0;
  const marcarUso = () => { const t = Date.now(); if (t - usoGravado < 5000) return; usoGravado = t; try { localStorage.setItem(CHAVE_USO, String(t)); } catch (e) {} };
  const sessaoParada = () => {
    if (!est.token || est.previa) return false;
    let u = 0; try { u = Number(localStorage.getItem(CHAVE_USO)) || 0; } catch (e) {}
    return !!u && Date.now() - u > CONF.seguranca.sessaoInativaMin * 60000;
  };
  ["pointerdown", "keydown", "touchstart", "scroll", "input"].forEach((ev) => window.addEventListener(ev, marcarUso, { passive: true, capture: true }));

  async function api(acao, corpo) {
    const r = await fetch("/api/cliente", {
      method: "POST",
      headers: Object.assign({ "Content-Type": "application/json" }, est.token ? { "X-Cliente-Token": est.token } : {}),
      body: JSON.stringify(Object.assign({ acao }, corpo || {}))
    });
    let j = {};
    try { j = await r.json(); } catch (e) {}
    if (r.status === 401 && j.sair) { sair(true); throw new Error(j.erro || "Sua sessão terminou."); }
    if (!r.ok) throw new Error(j.erro || "Não foi possível concluir agora.");
    return j;
  }

  function abrirPdf(o) {
    if (o.pdf) {
      const bin = atob(o.pdf), buf = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
      const u = URL.createObjectURL(new Blob([buf], { type: "application/pdf" }));
      const a = document.createElement("a"); a.href = u; a.download = o.arquivo || "documento.pdf"; a.click();
      return;
    }
    const href = "/api/proxy-download?url=" + encodeURIComponent(o.url) + "&filename=" + encodeURIComponent(o.arquivo || "documento.pdf");
    const w = window.open(href, "_blank");
    if (!w) location.href = href;
  }

  /* ---------------- entrada ---------------- */
  // 13/12/2026: na entrada, a parte clara é um branco só e a barra de status usa o verde da faixa da marca.
  function modoEntrada(on) {
    document.body.classList.toggle("tela-entrar", !!on);
    document.documentElement.classList.toggle("tela-entrar", !!on);
    const m = document.querySelector('meta[name="theme-color"]');
    if (m) m.setAttribute("content", on ? "#2b5d49" : "#105436");
  }
  function telaEntrar(passo, msg, erro) {
    est.passo = passo || "cpf";
    modoEntrada(true);
    // 12/12/2026: entrada no padrão da marca (faixa verde com nome, assinatura e os ícones, cartão branco com o formulário).
    app.innerHTML = `<div class="ml-topo">
      <div class="ml-icons" aria-hidden="true"><i class="a"></i><i class="b"></i><i class="c"></i></div>
      <img src="/vistoria-app/icone-192.png?v=2" alt="">
      <div class="ml-nome">MOURA LEITE</div><div class="ml-sub">LOTEAMENTOS</div><div class="ml-linha"></div>
      <div class="ml-frase"><b>Transformando lugares</b> para que pessoas possam transformar suas vidas.</div>
    </div>
    <div class="entrar marca">
      <h1>Área do cliente</h1>
      ${est.passo === "cpf" ? `<p>Extrato, boletos, informe de rendimentos, antecipação e renegociação.</p>
        ${temDigitalAqui() ? `<button type="button" class="btn lg bt-digital" id="digital">👆 Entrar com a digital</button><div class="ou"><span>ou receba um código por e-mail</span></div>` : ""}
        <label for="cpf">CPF do comprador</label>
        <input id="cpf" inputmode="numeric" autocomplete="username" placeholder="000.000.000-00" value="${esc(cpfFmt(est.cpf || ""))}">
        <button type="button" class="btn lg" id="enviar">Receber código por e-mail</button>`
      : `<p>${msg ? esc(msg) : "Enviamos um código de 6 dígitos para o seu e-mail."}</p>
        <label for="cod">Código</label>
        <input id="cod" class="codigo" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="••••••">
        <button type="button" class="btn lg" id="ok">Entrar</button>
        <button type="button" class="link" id="voltar">Trocar CPF ou pedir outro código</button>`}
      ${erro ? `<div class="erro">${esc(erro)}</div>` : ""}
      <div class="rod">🔒 Seus dados ficam protegidos e só você vê os seus contratos.</div>
    </div><div class="ml-barra" aria-hidden="true"><i></i><i></i><i></i></div>`;
    if (est.passo === "cpf") {
      const i = document.getElementById("cpf");
      i.oninput = () => { i.value = cpfFmt(i.value); };
      i.onkeydown = (e) => { if (e.key === "Enter") pedir(); };
      document.getElementById("enviar").onclick = pedir;
      const bd = document.getElementById("digital");
      if (bd) bd.onclick = entrarComDigital; else i.focus();
    } else {
      const c = document.getElementById("cod");
      c.oninput = () => { c.value = so(c.value).slice(0, 6); if (c.value.length === 6) confirmar(); };
      document.getElementById("ok").onclick = confirmar;
      document.getElementById("voltar").onclick = () => telaEntrar("cpf");
      c.focus();
    }
  }
  async function pedir() {
    const cpf = so(document.getElementById("cpf").value);
    est.cpf = cpf;
    if (cpf.length !== 11) return telaEntrar("cpf", "", "Digite os 11 números do CPF.");
    const b = document.getElementById("enviar"); b.disabled = true; b.textContent = "Enviando…";
    try {
      const j = await api("codigo", { cpf });
      // 10/12/2026: CPF de teste (lista na Vercel) entra direto, sem o código por e-mail.
      if (j.ok && j.semCodigo) { guardarSessao(await api("entrar", { cpf })); return carregar(); }
      if (!j.ok) return telaEntrar("cpf", "", j.msg || "Não foi possível enviar o código.");
      telaEntrar("codigo", "Enviamos um código de 6 dígitos para " + j.email + ". Ele vale por " + CONF.seguranca.codigoMin + " minutos.");
    } catch (e) { telaEntrar("cpf", "", e.message); }
  }
  async function confirmar() {
    const codigo = so(document.getElementById("cod").value);
    if (codigo.length !== 6) return;
    const b = document.getElementById("ok"); b.disabled = true; b.textContent = "Entrando…";
    try {
      guardarSessao(await api("entrar", { cpf: est.cpf, codigo }));
      if (await ofereceDigital()) return telaOfertaDigital();
      carregar();
    } catch (e) { telaEntrar("codigo", "", e.message); }
  }
  function guardarSessao(j) {
    est.token = j.token; est.nome = j.nome || ""; est.teste = !!j.teste;
    try { localStorage.setItem(CHAVE, JSON.stringify({ token: j.token, nome: est.nome, teste: est.teste, ate: Date.now() + Math.max(5, CONF.seguranca.sessaoMaxMin - 5) * 60 * 1000 })); } catch (e) {}
    usoGravado = 0; marcarUso();
  }
  function sair(silencioso) {
    if (est.sim) { pararFala(); avisarIntegra({ tipo: "integra-sim-fechar" }); return; }
    if (!silencioso && est.token) api("sair").catch(() => {});
    try { sessionStorage.removeItem(CHAT_CHAVE); } catch (e) {}
    fecharPainel();
    est.token = ""; est.dados = null; est.pedidos = null; est.senhaOk = false; est.aba = "inicio"; try { sessionStorage.removeItem("ml-cliente-aba"); } catch (e) {}
    try { localStorage.removeItem(CHAVE); } catch (e) {}
    // Visualização da equipe: volta para a Cobrança (a aba foi aberta por ela).
    if (est.previa) { est.previa = false; try { window.close(); } catch (e) {} setTimeout(() => { location.href = "/gestao#cobranca"; }, 150); return; }
    telaEntrar("cpf");
  }

  /* ---------------- digital (11/12/2026) ----------------
     Chave de acesso (WebAuthn) do próprio celular: a digital ou o rosto nunca saem do aparelho; o servidor guarda só a
     chave pública (api/_lib/cliente-identidade.js). Este aparelho fica marcado depois do primeiro cadastro. */
  const CHAVE_DIG = "integra-cliente-digital-v1";
  const marcaDigital = () => { try { return JSON.parse(localStorage.getItem(CHAVE_DIG) || "null") || {}; } catch (e) { return {}; } };
  const gravarMarca = (o) => { try { localStorage.setItem(CHAVE_DIG, JSON.stringify(Object.assign(marcaDigital(), o))); } catch (e) {} };
  const webauthn = () => !!(window.PublicKeyCredential && navigator.credentials && window.isSecureContext);
  const temDigitalAqui = () => CONF.seguranca.digital && webauthn() && !!marcaDigital().ok;
  async function ofereceDigital() {
    if (!CONF.seguranca.digital || est.teste || est.previa || !webauthn() || marcaDigital().ok) return false;
    if ((marcaDigital().recusouAte || 0) > Date.now()) return false;
    try { return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable(); } catch (e) { return false; }
  }
  // Opções do servidor (JSON, base64url) → objetos do navegador, e a resposta do navegador → JSON.
  const bin = (v) => (typeof v === "string" ? deB64u(v) : v);
  function opcoesCriar(o) {
    return Object.assign({}, o, { challenge: bin(o.challenge), user: Object.assign({}, o.user, { id: bin(o.user.id) }),
      excludeCredentials: (o.excludeCredentials || []).map((c) => Object.assign({}, c, { id: bin(c.id) })) });
  }
  function opcoesEntrar(o) {
    return Object.assign({}, o, { challenge: bin(o.challenge), allowCredentials: (o.allowCredentials || []).map((c) => Object.assign({}, c, { id: bin(c.id) })) });
  }
  function credJson(c) {
    const r = c.response, out = { id: c.id, rawId: b64u(c.rawId), type: c.type, clientExtensionResults: c.getClientExtensionResults ? c.getClientExtensionResults() : {}, response: { clientDataJSON: b64u(r.clientDataJSON) } };
    if (c.authenticatorAttachment) out.authenticatorAttachment = c.authenticatorAttachment;
    if (r.attestationObject) { out.response.attestationObject = b64u(r.attestationObject); if (r.getTransports) out.response.transports = r.getTransports(); }
    if (r.authenticatorData) { out.response.authenticatorData = b64u(r.authenticatorData); out.response.signature = b64u(r.signature); if (r.userHandle) out.response.userHandle = b64u(r.userHandle); }
    return out;
  }
  /* 11/12/2026 (pedido do Israel): consentimento LGPD antes de cadastrar a digital ou o rosto. O servidor exige
     consentiu:true e grava o consentimento (versão do texto, método, aparelho, data e IP) no histórico do cliente. */
  const LGPD_BIO = "lgpd-biometria-v1";
  const textoLgpd = () => `<div class="lgpd-bio"><p>A sua digital ou a imagem do seu rosto são usadas <b>somente para identificar você</b> ao entrar no app e não serão usadas para nenhuma outra finalidade. A leitura é feita pelo próprio celular: a Moura Leite não recebe nem guarda a sua digital nem a foto do seu rosto, apenas uma chave de segurança.</p>
    <p>Esse tratamento segue a Lei Geral de Proteção de Dados (Lei nº 13.709/2018), que considera o dado biométrico um dado pessoal sensível (art. 5º, II, e art. 11). Você pode retirar o consentimento quando quiser em Minha conta › Entrar com a digital ou o rosto, removendo o aparelho.</p>
    <label class="lgpd-ok"><input type="checkbox" id="lgpd-ok"> <span>Li e consinto com o uso da minha biometria apenas para a minha identificação, nos termos da LGPD.</span></label></div>`;
  async function cadastrarDigital(metodo) {
    const o = await api("passkey-opcoes-registro");
    let c;
    try { c = await navigator.credentials.create({ publicKey: opcoesCriar(o.opcoes) }); }
    catch (e) { throw new Error(e && e.name === "InvalidStateError" ? "Este celular já tem a digital cadastrada." : "A digital não foi confirmada."); }
    await api("passkey-registrar", { desafioId: o.desafioId, resposta: credJson(c), consentiu: true, termo: LGPD_BIO, metodo: metodo === "facial" ? "facial" : "digital" });
    gravarMarca({ ok: true, recusouAte: 0 });
  }
  async function entrarComDigital() {
    const b = document.getElementById("digital"); if (b) { b.disabled = true; b.textContent = "Confirme com a digital…"; }
    try {
      const o = await api("passkey-opcoes-entrada");
      let c;
      try { c = await navigator.credentials.get({ publicKey: opcoesEntrar(o.opcoes) }); }
      catch (e) { throw new Error("A digital não foi confirmada. Tente de novo ou entre com o código por e-mail."); }
      const j = await api("passkey-entrar", { desafioId: o.desafioId, resposta: credJson(c) });
      guardarSessao(j); gravarMarca({ ok: true });
      carregar();
    } catch (e) {
      if (/não está cadastrada/.test(e.message || "")) gravarMarca({ ok: false });
      telaEntrar("cpf", "", e.message);
    }
  }
  function telaOfertaDigital() {
    app.innerHTML = `<div class="entrar">
      <img src="/vistoria-app/logo-ml.png?v=1" alt="">
      <h1>Como você quer entrar nas próximas vezes?</h1>
      <p>Escolha como confirmar que é você neste celular, sem precisar do código por e-mail.</p>
      <div class="bio-opcoes">
        <button type="button" class="btn lg bio-op" data-bio="digital" disabled>👆 Digital</button>
        <button type="button" class="btn lg bio-op" data-bio="facial" disabled>🙂 Reconhecimento facial</button>
      </div>
      ${textoLgpd()}
      <button type="button" class="link" id="dg-nao">Agora não</button>
      <div class="erro" id="dg-erro" hidden></div>
    </div>`;
    const ops = [...app.querySelectorAll("[data-bio]")];
    const ok = document.getElementById("lgpd-ok");
    ok.onchange = () => ops.forEach((b) => { b.disabled = !ok.checked; });
    document.getElementById("dg-nao").onclick = () => { gravarMarca({ recusouAte: Date.now() + 30 * 864e5 }); carregar(); };
    ops.forEach((b) => { b.onclick = async () => {
      if (!ok.checked) return;
      const metodo = b.getAttribute("data-bio"), rot = b.textContent;
      ops.forEach((x) => { x.disabled = true; });
      b.textContent = metodo === "facial" ? "Olhe para a câmera do celular…" : "Encoste o dedo no sensor…";
      try { await cadastrarDigital(metodo); carregar(); }
      catch (e) { const er = document.getElementById("dg-erro"); er.hidden = false; er.textContent = e.message + " Você pode tentar depois em Minha conta."; ops.forEach((x) => { x.disabled = !ok.checked; }); b.textContent = rot; document.getElementById("dg-nao").textContent = "Continuar sem a biometria"; }
    }; });
  }
  async function painelDigital() {
    painel("Entrar com a digital ou o rosto", `<div class="giro"></div>`);
    const desenhar = async (msg) => {
      let o = { itens: [] };
      try { o = await api("passkeys"); } catch (e) { return corpoPainel(`<div class="erro">${esc(e.message)}</div>`); }
      const L = o.itens || [];
      corpoPainel(`<p class="sub">Com a digital ou o rosto do celular você entra sem pedir código por e-mail. A leitura fica só no seu aparelho.</p>
        ${msg ? `<div class="ok">${esc(msg)}</div>` : ""}
        ${L.length ? L.map((x) => `<div class="pedido"><b>📱 ${esc(x.aparelho || "Aparelho")}</b><div class="sub">Cadastrado em ${data(String(x.criado_em).slice(0, 10))}${x.ultimo_uso ? " · último uso " + data(String(x.ultimo_uso).slice(0, 10)) : ""}</div>
          <button type="button" class="btn sec" data-dgrem="${esc(x.id)}">Remover</button></div>`).join("") : `<p class="sub">Nenhum aparelho cadastrado.</p>`}
        ${webauthn() && !est.previa ? textoLgpd() + `<button type="button" class="btn lg" id="dg-add" disabled>👆 Cadastrar este celular</button>` : ""}`, (raiz) => {
        const ck = raiz.querySelector("#lgpd-ok"), ad = raiz.querySelector("#dg-add");
        if (ck && ad) ck.onchange = () => { ad.disabled = !ck.checked; };
        raiz.querySelectorAll("[data-dgrem]").forEach((b) => { b.onclick = async () => {
          if (!confirm("Remover a digital deste aparelho? Para entrar nele, você vai usar o código por e-mail.")) return;
          b.disabled = true;
          try { await api("passkey-remover", { id: b.getAttribute("data-dgrem") }); gravarMarca({ ok: false }); desenhar("Aparelho removido."); }
          catch (e) { b.disabled = false; alert(e.message); }
        }; });
        const add = raiz.querySelector("#dg-add");
        if (add) add.onclick = async () => { if (!ck || !ck.checked) return; add.disabled = true; add.textContent = "Confirme no celular…"; try { await cadastrarDigital(); desenhar("Digital cadastrada neste celular. ✅"); } catch (e) { add.disabled = false; add.textContent = "👆 Cadastrar este celular"; alert(e.message); } };
      });
    };
    desenhar();
  }

  /* ---------------- principal ---------------- */
  async function carregar() {
    est.carregando = true; est.erro = "";
    pintar();
    try { est.dados = await api("contratos"); if (est.dados.nome) est.nome = est.dados.nome; }
    catch (e) { est.erro = e.message; }
    est.carregando = false;
    if (est.token) pintar();
    if (est.dados && est.dados.contratos && est.dados.contratos.length) { verQuitacoes(); verPuladas(); carregarAlertas(); }
    // 11/12/2026: o cadastro já vem para Minha conta e para a confirmação anual dos dados no assistente.
    if (est.dados && !est.cadastro) api("cadastro").then((d) => { est.cadastro = d; }).catch(() => {});
  }

  /* ---------------- aviso de quitação (10/12/2026) ----------------
     Quando um contrato passa a quitado, o cliente recebe uma notificação no celular (se permitiu) e um cartão
     de parabéns na tela inicial. Cada título é avisado uma vez só neste aparelho. */
  const CHAVE_QT = "integra-cliente-quitados-v1";
  const lidosQt = () => { try { return JSON.parse(localStorage.getItem(CHAVE_QT) || "[]"); } catch (e) { return []; } };
  const ehQuitado = (c) => c.situacao === "quitado" && !c.qtdAVencer && !(c.vencidas || []).length;
  const nomeLote = (c) => (c.empreendimento || "seu loteamento") + (c.unidades && c.unidades.length ? " · " + c.unidades.join(", ") : "");
  let regSw = null;
  function registrarSw() {
    if (!("serviceWorker" in navigator)) return Promise.resolve(null);
    if (!regSw) regSw = navigator.serviceWorker.register("/vistoria-app/sw.js", { scope: "/vistoria-app/" })
      .then(() => navigator.serviceWorker.ready).catch(() => null);
    return regSw;
  }
  async function notificar(titulo, corpo, tag) {
    if (!("Notification" in window) || Notification.permission !== "granted") return false;
    const opc = { body: corpo, tag, icon: "/vistoria-app/icone-192.png?v=2", badge: "/vistoria-app/badge-96.png?v=2", data: { url: "/cliente" } };
    try { const r = await registrarSw(); if (r && r.showNotification) { await r.showNotification(titulo, opc); return true; } } catch (e) {}
    try { new Notification(titulo, opc); return true; } catch (e) { return false; }
  }
  function verQuitacoes() {
    const lidos = lidosQt();
    const novos = est.dados.contratos.filter((c) => ehQuitado(c) && lidos.indexOf(c.titulo) < 0);
    est.quitacoes = novos;
    if (!novos.length || est.previa) return;
    let avisados = []; try { avisados = JSON.parse(localStorage.getItem(CHAVE_QT + "-notif") || "[]"); } catch (e) {}
    novos.filter((c) => avisados.indexOf(c.titulo) < 0).forEach(async (c) => {
      if (await notificar("Parabéns! Seu lote está quitado 🎉", "Você quitou " + nomeLote(c) + ". Obrigado por confiar na Moura Leite!", "quitado-" + c.titulo)) {
        avisados.push(c.titulo); try { localStorage.setItem(CHAVE_QT + "-notif", JSON.stringify(avisados)); } catch (e) {}
      }
    });
  }
  // 10/12/2026: WhatsApp da central com a mensagem pronta sobre a escritura do lote quitado.
  function linkEscritura(c) {
    // 13/12/2026: mensagem com os dados que o atendente precisa (cliente, CPF, empreendimento, cidade, unidade, título e quitação).
    const nome = titulo(String(est.nome || "").trim());
    const d = String((est.dados && est.dados.documento) || est.cpf || "").replace(/\D/g, "");
    const doc = d.length === 11 ? d.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4") : d.length === 14 ? d.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, "$1.$2.$3/$4-$5") : "";
    const partes = String(c.empreendimento || "").split(/\s+[-–]\s+/);
    const cidade = partes.length > 1 ? titulo(partes[0]) : "";
    const emp = titulo(partes.length > 1 ? partes.slice(1).join(" - ") : partes[0]);
    const linhas = ["Olá! 👋 Meu lote está quitado e preciso de ajuda com a *escritura e o registro*.", ""];
    if (nome) linhas.push("👤 *Cliente:* " + nome);
    if (doc) linhas.push("🪪 *CPF/CNPJ:* " + doc);
    if (emp) linhas.push("🏘️ *Empreendimento:* " + emp);
    if (cidade) linhas.push("📍 *Cidade:* " + cidade);
    linhas.push("🏠 *Unidade:* " + unidsTxt(c));
    linhas.push("📄 *Título:* " + c.titulo + (c.contrato ? " · contrato " + c.contrato : ""));
    if (c.quitadoEm) linhas.push("✅ *Quitado em:* " + data(c.quitadoEm));
    linhas.push("", "📱 Enviado pela Área do cliente");
    const msg = linhas.join("\n");
    return "https://wa.me/5540202109?text=" + encodeURIComponent(msg);
  }
  // 10/12/2026: convite para quitar o lote e financiar a casa própria (só para quem tem lote em aberto).
  // 11/12/2026: o botão "Realize seu sonho da casa própria" abre o assistente (iniciarSonho), não mais o WhatsApp direto.
  // 11/12/2026: em atraso, o convite vira "Regularize…"; com a obra em andamento e sem o TVO do cliente entregue,
  // "em breve você poderá financiar" com a evolução da obra. Sempre: sujeito à aprovação de crédito.
  // 12/12/2026: lote com construção (confirmada pela vistoria/verificação ou estimada pelo satélite no ponto do KMZ,
  // servidor: construcaoDoLote) não recebe o convite de financiar a casa.
  const semConstrucao = (c) => !(c.construcao && c.construcao.tem);
  function htmlCasaPropria() {
    const abertos = (est.dados.contratos || []).filter((c) => !ehQuitado(c) && !c.erro && semConstrucao(c) && !c.juridico);
    if (!abertos.length) return "";
    const credito = `<small class="cc-cred">Sujeito à aprovação de crédito pelas instituições financeiras.</small>`;
    const atr = abertos.find((c) => (c.vencidas || []).length);
    if (atr) return `<div class="casa-card cc-atr"><div class="cc-ic">🏡</div><div class="cc-txt"><b>Regularize seu contrato para realizar seu sonho da casa própria</b>
      <small>Com as parcelas em dia, você pode financiar a construção da sua casa. Comece regularizando o que está em atraso.</small>
      </div><button type="button" class="btn cc-wa" data-regularizar="${esc(atr.titulo)}">Regularizar agora</button>${credito}</div>`;
    const prontos = abertos.filter((c) => !c.obra || c.obra.concluida || (c.obra.tvo && c.obra.tvo.entregue));
    if (!prontos.length) {
      const c = abertos.find((x) => x.obra) || abertos[0];
      return `<div class="casa-card cc-breve"><div class="cc-ic">🏗️</div><div class="cc-txt"><b>Você sabia que em breve você poderá financiar sua casa própria?</b>
        <small>Assim que o TVO do loteamento for emitido${c.obra && c.obra.tvo && c.obra.tvo.data ? " (previsão: " + data(c.obra.tvo.data) + ")" : ""}, você já pode financiar a construção. Acompanhe a obra:</small>
        ${c.obra ? htmlLinhaObra(c.obra, true) : ""}
        ${c.obra ? `<button type="button" class="btn sec cc-ob" data-ac="obra" data-t="${esc(c.titulo)}">Ver o status da obra</button>` : ""}${credito}</div></div>`;
    }
    return `<div class="casa-card"><div class="cc-ic">🏡</div><div class="cc-txt"><b>Quite seu lote e financie sua casa própria</b>
      <small>Você sabia que pode quitar o seu lote e fazer o financiamento da sua casa própria? A gente te orienta em cada passo.</small>
      </div><button type="button" class="btn cc-wa" id="g-sonho">🏡 Realize seu sonho da casa própria</button>${credito}</div>`;
  }
  // 10/12/2026: convite de recompra para quem quitou (WhatsApp da Morada IA). O valor é o ORIGINAL da última parcela
  // (c.ultimaParcela, do servidor), não o valor pago: quem quitou várias parcelas de uma vez distorceria a conta.
  const titulo = (t) => String(t || "").toLowerCase().replace(/(^|[\s\-/(])(\p{L})/gu, (m, a, b) => a + b.toUpperCase()).replace(/\b(D[aeo]s?|E)\b/g, (m) => m.toLowerCase()).replace(/\b[IVX][ivx]+\b/g, (m) => m.toUpperCase());
  function linkRecompra(c, qtdQuitados) {
    const partes = String(c.empreendimento || "").split(/\s+[-–]\s+/);
    const cidade = partes.length > 1 ? titulo(partes[0]) : "";
    const emp = titulo(partes.length > 1 ? partes.slice(1).join(" - ") : partes[0]);
    const lote = (c.unidades || []).join(", ");
    const nome = titulo(String(est.nome || "").trim());
    // 11/12/2026: quem já quitou 2 ou mais lotes volta a investir (cliente recorrente).
    const msg = qtdQuitados >= 2
      ? (nome ? "Sou " + nome + ", " : "") + "já quitei " + qtdQuitados + " lotes com a Moura Leite (o mais recente" + (lote ? " é o " + lote : "") + (emp ? " do " + emp : "") + (cidade ? ", em " + cidade : "") + ")" +
        " e quero voltar a investir. Gostaria de conhecer as oportunidades atuais. oportunidade_recompra"
      : (nome ? "Sou " + nome + ", " : "") + "quitei meu lote" + (lote ? " " + lote : "") + (emp ? " do empreendimento " + emp : "") + (cidade ? ", em " + cidade : "") + (c.quitadoEm ? ", no dia " + data(c.quitadoEm) : "") + "," +
      " e gostaria de avaliar uma nova aquisição." + (c.ultimaParcela > 0 ? " O valor da minha última parcela foi de " + brl(c.ultimaParcela) + "." : "") + " oportunidade_recompra";
    return "https://wa.me/5514999007571?text=" + encodeURIComponent(msg);
  }
  /* 10/12/2026: financiamento da casa própria pelo WhatsApp da central (4020-2109): nome, lote, empreendimento,
     parcelas pagas e quanto falta para quitar a valor presente, sem juros (parcelas vencidas pelo valor original,
     sem multa e juros, e as a vencer trazidas a valor presente, como na simulação de quitação). */
  async function linkFinanciamento(c, protocolo) {
    const partes = String(c.empreendimento || "").split(/\s+[-–]\s+/);
    const cidade = partes.length > 1 ? titulo(partes[0]) : "";
    const emp = titulo(partes.length > 1 ? partes.slice(1).join(" - ") : partes[0]);
    const lote = (c.unidades || []).join(", ");
    const nome = titulo(String(est.nome || "").trim());
    let falta = "";
    if (ehQuitado(c)) falta = " Meu lote já está quitado.";
    else {
      try {
        const q = await api("quitacao", { titulo: c.titulo });
        const v = (q.vencidas || []).reduce((t, p) => t + (Number(p.valor) || 0), 0) + (q.aVencer || []).reduce((t, p) => t + (Number(p.vp != null ? p.vp : p.valor) || 0), 0);
        if (v > 0.009) falta = " Faltam " + brl(v) + " para a quitação (valor presente, sem juros).";
      } catch (e) { /* sem o valor, a mensagem vai sem ele */ }
    }
    const pagas = Number(c.qtdPagas) || 0;
    const msg = "Olá!" + (nome ? " Sou " + nome + "." : "") + " Tenho o lote" + (lote ? " " + lote : "") + (emp ? " no empreendimento " + emp : "") + (cidade ? ", em " + cidade : "") + "." +
      (pagas && !ehQuitado(c) ? " Já paguei " + pagas + " parcela" + (pagas === 1 ? "" : "s") + "." : "") + falta + " Quero realizar o sonho da casa própria e financiar a construção da minha casa." + (protocolo ? " Já conversei com o assistente da Área do cliente (protocolo " + protocolo + ")." : "");
    return "https://wa.me/5540202109?text=" + encodeURIComponent(msg);
  }
  function htmlQuitacoes() {
    // 10/12/2026: sem o botão "Obrigado!": o cartão fica para todo lote quitado, com a escritura e o convite de recompra.
    // 11/12/2026: com 1 lote quitado, o convite é virar investidor; com 2 ou mais, voltar a investir (já conhece a
    // qualidade Moura Leite). O convite aparece uma vez só, no lote quitado mais recente.
    const quitados = (est.dados.contratos || []).filter(ehQuitado).sort((a, b) => String(b.quitadoEm || "").localeCompare(String(a.quitadoEm || "")));
    const nq = quitados.length;
    // 12/12/2026: um cartão só de parabéns; tocando, abre todos os lotes quitados. Em cada lote o cliente diz se já
    // tem a escritura e o registro (fica marcado no aparelho) ou se precisa de ajuda (WhatsApp da central).
    if (!nq) return "";
    // 12/12/2026 (Z39): a situação do registro vem do servidor (Relacionamento › Registro, financiamento concluído ou
    // matrícula enviada). Registrado ou financiado: só a linha de ok. "Já possuo" pede a matrícula (fotos ou PDF).
    const REG_OK = ["registrado", "financiado", "enviado"];
    // 13/12/2026 (Z65): cartão compacto. Lote resolvido = só o selo; pendente = pergunta e dois botões pequenos.
    const SELO = { registrado: "✅ Registro ok", financiado: "🏦 Financiado", enviado: "📄 Matrícula em análise" };
    const linha = (c) => {
      const r = c.registro || {};
      const cab = `<div class="qc2-lt"><b>${esc(unidsTxt(c))}</b>${SELO[r.situacao] ? `<span class="qc2-selo">${SELO[r.situacao]}</span>` : ""}</div><small>${esc(c.empreendimento || "")}${c.quitadoEm ? ` · quitado em ${data(c.quitadoEm)}` : ""}</small>`;
      if (REG_OK.includes(r.situacao)) return `<li>${cab}</li>`;
      return `<li>${cab}${r.refazer ? `<div class="qc2-refazer">⚠️ Envie de novo: ${esc(r.refazer)}</div>` : ""}
        <div class="qc2-esc"><span>🏠 Já tem a escritura e o registro?</span><div><button type="button" class="qc2-bt sim" data-qc-reg="${esc(c.titulo)}">Sim, enviar matrícula</button><a class="qc2-bt" href="${esc(linkEscritura(c))}" target="_blank" rel="noopener">Ainda não</a></div></div></li>`;
    };
    const lista = `<ul class="qc2-lista">${quitados.map(linha).join("")}</ul>`;
    return `<div class="qc2">
        <div class="qc2-cab">🎉 <b>${nq > 1 ? `Você já quitou ${nq} lotes` : "Lote quitado"}</b><span>Obrigado por confiar na Moura Leite!</span></div>
        ${nq <= 2 ? lista : `<details class="qc-mais qc2-mais"${est.qcAberto ? " open" : ""}><summary>Ver meus ${nq} lotes quitados${(() => { const f = quitados.filter((c) => !REG_OK.includes((c.registro || {}).situacao)).length; return f ? ` · ${f} sem escritura` : ""; })()}</summary>${lista}</details>`}
      </div>`;
  }
  // 13/12/2026: o convite para virar investidor fica num cartão próprio, logo abaixo do "Realize seu sonho da casa própria".
  function htmlInvestidor() {
    const quitados = (est.dados.contratos || []).filter(ehQuitado).sort((a, b) => String(b.quitadoEm || "").localeCompare(String(a.quitadoEm || "")));
    const nq = quitados.length;
    if (!nq) return "";
    return `<div class="inv-card"><b>${nq >= 2 ? "🌟 Hora de voltar a investir com a Moura Leite" : "💼 Que tal virar um investidor?"}</b>
      <small>${nq >= 2 ? "Você conhece de perto a qualidade Moura Leite. Temos novas oportunidades para o seu próximo investimento." : "Agora que você quitou o seu lote, que tal adquirir outro? Fale com o nosso time de especialistas."}</small>
      <a class="btn inv-bt" href="${esc(linkRecompra(quitados[0], nq))}" target="_blank" rel="noopener">💬 ${nq >= 2 ? "Ver as novas oportunidades" : "Falar com um especialista"}</a></div>`;
  }

  // Monitor de vencimento: parcelas dos próximos dias; sem boleto, o servidor gera e avisa.
  async function carregarAlertas() {
    est.alertas = { lendo: true, lista: [] }; pintar();
    try {
      const t = est.dados.contratos.filter((c) => c.qtdAVencer).map((c) => c.titulo);
      const o = t.length ? await api("alertas", { titulos: t }) : { alertas: [] };
      est.alertas = { lista: o.alertas || [] };
    } catch (e) { est.alertas = { lista: [] }; }
    if (est.token) pintar();
  }
  // 11/12/2026: com parcela vencida, o alerta do contrato é de gravidade (quantidade de vencidas e dias da mais
  // antiga), com o botão Regularizar. Sem vencidas, o alerta de vencimento; sem boleto emitido, o botão Gerar boleto.
  // 12/12/2026: tom mais leve, mesmo nos casos graves (a cor ainda diferencia a gravidade, em tons claros).
  const GRAV = { atencao: ["Parcela em aberto", "📌"], atraso: ["Parcelas em aberto", "🗓️"], grave: ["Vamos colocar seu contrato em dia?", "💬"], critico: ["Vamos colocar seu contrato em dia?", "💬"] };
  // 13/12/2026: contrato sub judice (com o jurídico) recebe aviso formal, pedindo contato com a central com a maior
  // brevidade possível (o boleto desse contrato não é gerado pelo app).
  function htmlJuridico(c) {
    const n = (c.vencidas || []).length;
    return `<div class="alerta jur-formal"><span class="ic">⚖️</span><span><b>Aviso importante sobre o seu contrato</b>
      <small>O contrato ${esc(unidsTxt(c))} (${esc(c.empreendimento || "título " + c.titulo)}) encontra-se sob acompanhamento do nosso Departamento Jurídico${n ? ", com " + n + " parcela" + (n === 1 ? "" : "s") + " em aberto, no total de " + brl(c.totalVencido) : ""}. Solicitamos que entre em contato com a nossa central com a maior brevidade possível, para tratarmos da regularização.</small></span>
      <button type="button" class="btn" data-regularizar="${esc(c.titulo)}">Entrar em contato</button></div>`;
  }
  function htmlGravidade(c, a) {
    if (c.juridico) return htmlJuridico(c);
    const g = c.gravidade || "atencao", n = c.vencidas.length, [tit, ic] = GRAV[g] || GRAV.atencao;
    const prox = a || null;
    const soma = prox ? ` A parcela de ${brl(prox.valor)} que ${prox.dias === 0 ? "vence hoje" : prox.dias === 1 ? "vence amanhã" : "vence em " + prox.dias + " dias"} soma ${n + 1}.` : "";
    return `<div class="alerta grav g-${g}"><span class="ic">${ic}</span><span><b>${tit}</b>
      <small>${esc(c.empreendimento || "título " + c.titulo)} · ${n} parcela${n === 1 ? "" : "s"} em aberto · ${(() => { const d = c.maxDiasAtraso || Math.max(0, ...c.vencidas.map((v) => v.dias || 0)); return d > 0 ? (n === 1 ? "venceu" : "a mais antiga venceu") + " há " + d + (d === 1 ? " dia" : " dias") + " · " : ""; })()}${brl(c.totalVencido)}.${soma}</small></span>
      <button type="button" class="btn" data-regularizar="${esc(c.titulo)}">${c.juridico ? "Falar" : "Regularizar"}</button></div>`;
  }
  function htmlPuladas() {
    return (est.dados.contratos || []).filter((c) => (c.puladas || []).length).map((c) => {
      const p = c.puladas[0];
      return `<div class="alerta grav g-grave pulada"><span class="ic">⏮️</span><span><b>Parcela de ${data(p.venc)} ficou para trás</b>
        <small>Você pagou a de ${data(p.pagaDepois)}, mas a de ${MESES[Number(p.venc.slice(5, 7)) - 1]} continua em aberto (${brl(p.valor)}). ${esc(c.empreendimento || "")}</small></span>
        <button type="button" class="btn" data-regularizar="${esc(c.titulo)}">Pagar</button></div>`;
    }).join("");
  }
  function verPuladas() {
    if (est.previa) return;
    let av = []; try { av = JSON.parse(localStorage.getItem("ml-cliente-puladas") || "[]"); } catch (e) {}
    (est.dados.contratos || []).forEach((c) => (c.puladas || []).forEach(async (p) => {
      const k = c.titulo + "-" + p.id; if (av.indexOf(k) >= 0) return;
      if (await notificar("Uma parcela ficou para trás", "A parcela de " + data(p.venc) + " de " + nomeLote(c) + " continua em aberto, mas a de " + data(p.pagaDepois) + " já foi paga. Toque para regularizar.", "pulada-" + k)) {
        av.push(k); try { localStorage.setItem("ml-cliente-puladas", JSON.stringify(av)); } catch (e) {}
      }
    }));
  }
  function htmlAlertas() {
    const A = est.alertas;
    const contratos = est.dados.contratos || [];
    const comAtraso = contratos.filter((c) => (c.vencidas || []).length);
    const lista = (A && A.lista) || [];
    const grav = comAtraso.map((c) => htmlGravidade(c, lista.find((a) => a.titulo === c.titulo))).join("") + htmlPuladas();
    if (!A) return grav;
    if (A.lendo) return grav + `<div class="alerta lendo"><span class="ic">🔔</span><span>Conferindo os próximos vencimentos…</span></div>`;
    return grav + lista.filter((a) => !comAtraso.some((c) => c.titulo === a.titulo)).map((a) => {
      const c = contratos.find((x) => x.titulo === a.titulo) || {};
      const quando = a.dias === 0 ? "vence hoje" : a.dias === 1 ? "vence amanhã" : "vence em " + a.dias + " dias";
      const ok = a.st === "pronto" || a.st === "gerado";
      const txt = a.st === "pronto" ? "O boleto já está disponível." : a.st === "gerado" ? "Geramos o boleto para você agora." : a.st === "gerando" ? "Geramos o boleto; ele fica disponível em alguns minutos."
        : a.juridico ? "Contrato com o jurídico: fale com a nossa central." : a.atraso ? "Pague antes as parcelas em atraso." : a.podeGerar ? "O boleto ainda não foi emitido. Toque em Gerar boleto." : "O boleto ainda não está disponível.";
      return `<div class="alerta ${a.dias <= 2 ? "urg" : ""}"><span class="ic">🔔</span><span><b>Parcela de ${brl(a.valor)} ${quando}</b><small class="al-1l">${esc(c.titulo ? unidsTxt(c) : "título " + a.titulo)} · ${esc(txt)}</small></span>
        ${ok ? `<button type="button" class="btn" data-al-bol="${esc(a.titulo)}|${esc(a.parcela)}">Boleto</button>` : a.st === "sem_boleto" && a.podeGerar ? `<button type="button" class="btn" data-al-gerar="${esc(a.titulo)}|${esc(a.parcela)}">Gerar boleto</button>` : ""}</div>`;
    }).join("");
  }

  /* 10/12/2026: a Área do cliente em abas (barra fixa no rodapé): Início, Contratos, Atendimento e Minha conta. */
  const ABAS = [
    { id: "inicio", tit: "Início", ic: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/>' },
    { id: "contratos", tit: "Contratos", ic: '<path d="M7 3h7l5 5v12a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z"/><path d="M14 3v5h5M9 13h7M9 17h5"/>' },
    { id: "atendimento", tit: "Atendimento", ic: '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v8a2.5 2.5 0 0 1-2.5 2.5H10l-4.2 3.6c-.5.4-1.3.1-1.3-.6V16A2.5 2.5 0 0 1 4 13.5z"/>' },
    { id: "conta", tit: "Minha conta", ic: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-7 8-7s8 3 8 7"/>' }
  ];
  try { est.aba = sessionStorage.getItem("ml-cliente-aba") || "inicio"; } catch (e) { est.aba = "inicio"; }
  function irAba(aba, titulo) {
    if (!ABAS.some((a) => a.id === aba)) return;
    est.aba = aba; if (titulo) est.sel = titulo;
    try { sessionStorage.setItem("ml-cliente-aba", aba); } catch (e) {}
    pintar(); window.scrollTo({ top: 0 });
  }
  function htmlNav(D) {
    const atr = (D.contratos || []).filter((c) => (c.vencidas || []).length).length;
    return `<nav class="abas" aria-label="Seções">${ABAS.map((a) => `<button type="button" class="aba${est.aba === a.id ? " on" : ""}" data-aba="${a.id}"${est.aba === a.id ? ' aria-current="page"' : ""}>
      <span class="aba-ic"><svg viewBox="0 0 24 24" aria-hidden="true">${a.ic}</svg>${a.id === "contratos" && atr ? `<i class="aba-bad">${atr}</i>` : ""}</span><span>${a.tit}</span></button>`).join("")}<p class="versao-integra abas-ver" id="versao">${est.versao ? "Versão " + esc(est.versao) : ""}</p></nav>`;
  }
  function htmlAba(D) {
    const semContrato = `<div class="card"><b>Nenhum contrato em aberto encontrado.</b><p class="sub">Se você tem um contrato com a Moura Leite e ele não aparece aqui, fale com a nossa equipe.</p></div>`;
    const atalho = (id, ic, tit, sub, extra) => `<button type="button" class="acao${extra || ""}" ${id}><span class="ic">${ic}</span><b>${tit}</b><small>${sub}</small></button>`;
    if (est.aba === "contratos") return D.contratos.length ? htmlContratos(D.contratos) : semContrato;
    // 10/12/2026: sem o cartão do assistente (já tem o balão) e sem o da casa própria (já está no Início); lista compacta.
    const linha = (id, ic, tit, sub) => `<button type="button" class="acao-linha" ${id}><span class="al-ic">${ic}</span><span class="al-tx"><b>${tit}</b><small>${sub}</small></span><span class="al-seta">›</span></button>`;
    if (est.aba === "atendimento") return `<div class="lista-acoes">
        ${linha('id="g-atend"', "💬", "Abrir atendimento", "Central de relacionamento")}
        ${linha('id="g-venc"', "📅", "Alterar vencimento", "Escolha o dia 10, 15 ou 20")}
        ${linha('id="g-cessao"', "🔁", "Transferir titularidade", "Passar o lote para outra pessoa")}
        ${podeTransferir() ? linha('id="g-transf"', "🔄", "Transferir saldo entre contratos", "Devolver um lote e abater no outro") : ""}
        ${linha('id="g-pedidos"', "📬", "Meus pedidos", "Atendimentos e simulações")}
        ${linha('id="g-canais"', "📞", "Canais de atendimento", "Telefone, WhatsApp e e-mail")}
        ${linha('id="g-informe"', "📑", "Informe de rendimentos", "Para o Imposto de Renda")}
      </div>`;
    if (est.aba === "conta") {
      const podeAtivar = "Notification" in window && Notification.permission === "default" && !est.previa;
      // 11/12/2026: cartão de dados em largura total (antes ficava na grade de 2 colunas, pela metade).
      return `<div class="card conta-dados" id="conta-dados">${est.cadastro ? htmlBlocosDados(est.cadastro) : `<div class="giro"></div><p class="sub" style="text-align:center">Buscando o seu cadastro…</p>`}</div>
        <div class="lista-acoes">${linha('id="g-agenda"', "📬", "Envios automáticos", "Boleto e extrato no seu e-mail, todo mês")}</div>
        ${CONF.seguranca.digital && !est.sim ? `<div class="lista-acoes">${linha('id="g-digital"', "👆", "Entrar com a digital", "Cadastre ou remova os seus aparelhos")}</div>` : ""}
      ${podeAtivar ? `<button type="button" class="btn sec larga-bt" id="g-notif">🔔 Receber avisos no celular</button>` : ""}
      <button type="button" class="btn sec larga-bt sair-bt" id="sair2">${est.previa ? "Fechar visualização" : "Sair da Área do cliente"}</button>`;
    }
    // Início: avisos, resumo de cada contrato (toque abre na aba Contratos) e atalhos.
    const ord = D.contratos.slice().sort((a, b) => peso(a) - peso(b));
    const resumo = ord.map((c) => {
      const atr = (c.vencidas || []).length, prox = (c.aVencer || [])[0];
      const st = c.juridico ? `<span class="st k-jur">⚖️ Jurídico</span>` : atr ? `<span class="st k-atr">${atr} em atraso</span>` : c.qtdAVencer ? `<span class="st k-ok">Em dia</span>` : `<span class="st k-qt">Quitado</span>`;
      const linha = atr ? `<b class="neg">${brl(c.totalVencido)}</b> em atraso` : prox ? `Próxima: <b>${brl(prox.valor)}</b> em ${data(prox.venc)}` : "Sem parcelas a vencer";
      return `<button type="button" class="res-ct" data-aba="contratos" data-t="${esc(c.titulo)}"><span class="res-tx"><b>${esc(unidsTxt(c))}</b><small class="res-emp">${esc(c.empreendimento || "Contrato " + c.titulo)}</small><small>${linha}</small></span>${st}</button>`;
    }).join("");
    return `${htmlAlertas()}
      ${D.contratos.length ? `<div class="sec-tit">Seus contratos</div><div class="res-lista">${resumo}</div>` : semContrato}
      <div class="sec-tit">Acesso rápido</div>
      <div class="geral">
        ${atalho('id="g-boleto"', "🧾", "Boleto", "2ª via ou atualizado")}
        ${atalho('id="g-extrato"', "📄", "Extrato", "PDF do contrato")}
      </div>
      ${htmlQuitacoes()}${htmlCasaPropria()}${htmlInvestidor()}`;
  }

  function pintar() {
    if (!est.token) return telaEntrar("cpf");
    const D = est.dados;
    let corpo = "";
    if (est.carregando) corpo = `<div class="giro"></div><p class="sub" style="text-align:center">Buscando os seus contratos…</p>`;
    else if (est.erro) corpo = `<div class="erro">${esc(est.erro)}</div><button type="button" class="btn sec" id="tentar">Tentar de novo</button>`;
    else if (D) {
      corpo = htmlAba(D);
    }
    modoEntrada(false);
    app.innerHTML = `<header><img src="/vistoria-app/icone-192.png?v=2" alt=""><div class="tit"><b>Área do cliente</b><span>Moura Leite</span></div><button type="button" id="sair">${est.previa ? "Fechar" : "Sair"}</button></header>
      ${est.teste && !est.previa ? `<div class="faixa-previa">🧪 <b>Modo de teste</b>: este CPF entrou sem o código por e-mail.</div>` : ""}
      ${est.sim ? `<div class="faixa-previa">🧪 <b>Simulador do administrador</b>: o cliente não vê esta conversa. Boleto, pedidos e atendimento ficam só na simulação.</div>`
        : est.previa ? `<div class="faixa-previa">👁 <b>Visualização da equipe</b>: você está vendo o que o cliente vê. Boleto novo e envio de pedidos ficam desligados.</div>` : ""}
      ${D && !est.carregando && !est.erro ? `<button type="button" class="ia-flutua${CONF.assistente.avatar ? " com-avatar" : ""}" id="g-ia" aria-label="Falar com ${esc(CONF.assistente.nome)}" title="Falar com ${esc(CONF.assistente.nome)}">${CONF.assistente.avatar ? `<img src="${esc(CONF.assistente.avatar)}" alt="">` : ""}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v8a2.5 2.5 0 0 1-2.5 2.5H10l-4.2 3.6c-.5.4-1.3.1-1.3-.6V16A2.5 2.5 0 0 1 4 13.5z" fill="currentColor"/><circle cx="8.5" cy="9.5" r="1.1" fill="#105436"/><circle cx="12" cy="9.5" r="1.1" fill="#105436"/><circle cx="15.5" cy="9.5" r="1.1" fill="#105436"/></svg></button>` : ""}
      <main class="${D && !est.carregando && !est.erro ? "com-nav" : ""}">${!D || est.aba === "inicio" ? `<div class="ola">Olá, ${esc(primeiro(est.nome) || "cliente")}</div>` : `<h2 class="aba-tit">${esc(ABAS.find((a) => a.id === est.aba).tit)}</h2>`}${corpo}${D && !est.carregando && !est.erro ? "" : `<p class="versao-integra" id="versao">${est.versao ? "Versão " + esc(est.versao) : ""}</p>`}</main>
      ${D && !est.carregando && !est.erro ? htmlNav(D) : ""}`;
    if (!est.versao) fetch("/versao.json", { cache: "no-store" }).then((r) => r.ok ? r.json() : null).then((v) => { if (v && v.versao) { est.versao = v.versao; const el = document.getElementById("versao"); if (el) el.textContent = "Versão " + v.versao; } }).catch(() => {});
    document.getElementById("sair").onclick = () => sair();
    const s2 = document.getElementById("sair2"); if (s2) s2.onclick = () => sair();
    const t = document.getElementById("tentar"); if (t) t.onclick = carregar;
    const gi = document.getElementById("g-informe"); if (gi) gi.onclick = painelInforme;
    const gdg = document.getElementById("g-digital"); if (gdg) gdg.onclick = painelDigital;
    const gp = document.getElementById("g-pedidos"); if (gp) gp.onclick = painelPedidos;
    const gcs = document.getElementById("g-cessao"); if (gcs) gcs.onclick = () => {
      const L = ((est.dados && est.dados.contratos) || []).filter((c) => !c.erro);
      if (L.length === 1) return painelCessao(L[0]);
      if (L.length) escolherLote("Transferir titularidade", L, (c) => painelCessao(c));
    };
    const gv = document.getElementById("g-venc"); if (gv) gv.onclick = () => {
      const L = ((est.dados && est.dados.contratos) || []).filter((c) => !c.erro && !ehQuitado(c));
      if (!L.length) return painel("Alterar vencimento", `<p class="sub">Você não tem contrato com parcelas em aberto para trocar o vencimento. 😊</p>`);
      if (L.length === 1) return painelVencimento(L[0]);
      escolherLote("Alterar vencimento", L, (c) => painelVencimento(c));
    };
    const gtr = document.getElementById("g-transf"); if (gtr) gtr.onclick = () => painelTransferencia();
    const ga = document.getElementById("g-atend"); if (ga) ga.onclick = () => painelAtendimento();
    const gc = document.getElementById("g-canais"); if (gc) gc.onclick = painelCanais;
    const gd = document.getElementById("g-dados"); if (gd) gd.onclick = painelDados;
    if (document.getElementById("conta-dados")) contaDados();
    const gb = document.getElementById("g-boleto"); if (gb) gb.onclick = () => rapidoBoleto();
    const ge = document.getElementById("g-extrato"); if (ge) ge.onclick = () => rapidoExtrato(ge);
    const gia = document.getElementById("g-ia"); if (gia) gia.onclick = () => painelChat();
    if (SIM_CHAT && est.sim && D && !est.simChatFeito) {
      est.simChatFeito = true;
      setTimeout(() => { painelChat(); const t = document.getElementById("ch-txt"), f = document.getElementById("ch-form"); if (t && f) { t.value = SIM_CHAT; if (f.requestSubmit) f.requestSubmit(); else f.dispatchEvent(new Event("submit", { cancelable: true })); } }, 500);
    }
    const gso = document.getElementById("g-sonho"); if (gso) gso.onclick = () => iniciarSonho();
    app.querySelectorAll("[data-ia]").forEach((b) => { b.onclick = painelChat; });
    app.querySelectorAll("[data-aba]").forEach((b) => { b.onclick = () => irAba(b.getAttribute("data-aba"), b.getAttribute("data-t")); });
    const gag = document.getElementById("g-agenda"); if (gag) gag.onclick = painelAgenda;
    const gn = document.getElementById("g-notif");
    if (gn) gn.onclick = async () => {
      await ativarPush();
      if (Notification.permission === "granted") notificar("Avisos ligados", "Vamos avisar você por aqui sobre vencimentos e quando o seu lote for quitado.", "avisos-ligados");
      pintar();
    };
    app.querySelectorAll("[data-al-bol]").forEach((b) => {
      b.onclick = async () => {
        const [t, p] = b.getAttribute("data-al-bol").split("|");
        const txt = b.textContent; b.disabled = true; b.textContent = "…";
        try { const o = await api("boleto", { titulo: t, parcela: p }); painel("Boleto", `<div id="bol-res">${htmlBoletoPronto(o)}</div>`, (r) => ligarBoletoPronto(r.querySelector("#bol-res"), o)); }
        catch (e) { alert(e.message); }
        b.disabled = false; b.textContent = txt;
      };
    });
    app.querySelectorAll("[data-al-gerar]").forEach((b) => {
      b.onclick = async () => {
        const [t, p] = b.getAttribute("data-al-gerar").split("|");
        const txt = b.textContent; b.disabled = true; b.textContent = "Gerando…";
        try { const o = await api("boleto-a-vencer", { titulo: t, parcela: p }); painel("Boleto", `<div id="bol-res">${htmlBoletoPronto(o)}</div>`, (r) => ligarBoletoPronto(r.querySelector("#bol-res"), o)); }
        catch (e) { alert(e.message); }
        b.disabled = false; b.textContent = txt;
      };
    });
    const qcd = app.querySelector(".qc2 .qc-mais"); if (qcd) qcd.ontoggle = () => { est.qcAberto = qcd.open; };
    app.querySelectorAll("[data-qc-reg]").forEach((b) => {
      b.onclick = () => { const c = D.contratos.find((x) => x.titulo === b.getAttribute("data-qc-reg")); if (c) { est.qcAberto = true; painelMatricula(c); } };
    });
    app.querySelectorAll("[data-regularizar]").forEach((b) => {
      b.onclick = () => {
        const c = D.contratos.find((x) => x.titulo === b.getAttribute("data-regularizar"));
        if (!c) return;
        if (c.juridico) return painelCanais();
        painelBoletos(c);
      };
    });
    app.querySelectorAll("[data-sel]").forEach((b) => {
      b.onclick = () => { est.sel = b.getAttribute("data-sel"); pintar(); const c = document.getElementById("ct-atual"); if (c) c.scrollIntoView({ behavior: "smooth", block: "start" }); };
    });
    app.querySelectorAll("[data-ac]").forEach((b) => {
      b.onclick = () => {
        const c = D.contratos.find((x) => x.titulo === b.getAttribute("data-t"));
        const ac = b.getAttribute("data-ac");
        if (ac === "extrato") baixarExtrato(c, b);
        else if (ac === "boletos") painelBoletos(c);
        else if (ac === "antecipar") painelAntecipar(c);
        else if (ac === "reneg") painelReneg(c);
        else if (ac === "mapa") painelMapas(c);
        else if (ac === "obra") painelObra(c);
        else if (ac === "transf") painelTransferencia(c);
        else if (ac === "docs") painelDocs(c);
      };
    });
  }

  // Vários contratos (10/12/2026): resumo no topo + lista para escolher; abaixo só o contrato escolhido.
  // Ordem: em atraso primeiro, depois em dia, quitados no fim.
  const peso = (c) => (c.vencidas.length ? 0 : c.qtdAVencer ? 1 : 2);
  // 13/12/2026: quadra e lote em primeiro lugar ("05-16" -> "Quadra 05 · Lote 16"); o empreendimento vem embaixo, menor.
  function unidTxt(u) {
    const t = String(u || "").trim();
    let m = /^(?:Q(?:D|UADRA)?\s*)?([A-Z0-9]{1,4})\s*[-\/.\s]\s*(?:L(?:T|OTE)?\s*)?(\d{1,4}[A-Z]?)$/i.exec(t);
    return m ? `Quadra ${m[1].toUpperCase()} · Lote ${m[2].toUpperCase()}` : t;
  }
  const unidsTxt = (c) => ((c.unidades || []).map(unidTxt).join(", ") || "Título " + c.titulo);
  function htmlContratos(lista) {
    const ord = lista.slice().sort((a, b) => peso(a) - peso(b) || String(a.empreendimento).localeCompare(String(b.empreendimento)));
    if (ord.length === 1) return htmlContrato(ord[0]);
    if (!ord.some((c) => c.titulo === est.sel)) est.sel = ord[0].titulo;
    const atr = ord.filter((c) => c.vencidas.length).length;
    const lista2 = ord.map((c) => {
      const cor = c.vencidas.length ? "k-atr" : c.qtdAVencer ? "k-ok" : "k-qt";
      const txt = c.vencidas.length ? c.vencidas.length + " em atraso" : c.qtdAVencer ? "Em dia" : "Quitado";
      return `<button type="button" class="ct-item${c.titulo === est.sel ? " on" : ""}" data-sel="${esc(c.titulo)}">
        <span class="pt ${cor}"></span><span class="tx"><b>${esc(unidsTxt(c))}</b><small>${esc(c.empreendimento || "Contrato " + c.titulo)}</small></span>
        <span class="st ${cor}">${txt}</span></button>`;
    }).join("");
    return `<div class="card ct-lista"><div class="ct-lista-cab"><b>Seus contratos (${ord.length})</b><span>${atr ? `<em class="neg">${atr} com parcela em atraso</em>` : "todos em dia"}</span></div>${lista2}</div>
      <div id="ct-atual">${htmlContrato(ord.find((c) => c.titulo === est.sel))}</div>`;
  }

  // Velocímetro do quanto já foi pago do contrato (mesmo desenho do MKT).
  function htmlPago(c) {
    const aberto = (c.totalVencido || 0) + (c.totalAVencer || 0);
    const pago = Number(c.pago) || 0;
    if (!(pago > 0) && !(aberto > 0)) return "";
    // 10/12/2026: % igual ao da ficha do cliente (pago ÷ valor do contrato), quando o servidor manda.
    const pct = c.pct != null ? Number(c.pct) : pago + aberto > 0 ? pago / (pago + aberto) * 100 : 0;
    const G = window.IntegraCelularGraf;
    if (!G) return "";
    return `<div class="ct-pago">${G.velocimetro(pct, { cor: "#1b8253", texto: pct.toLocaleString("pt-BR", { maximumFractionDigits: pct >= 10 ? 0 : 1 }) + "% pago", extremos: ["0%", "100%"] })}
      <div class="ct-pago-nums">${c.valorContrato ? `<div><small>Valor do contrato${qtd(c.qtdParcelas)}</small><b>${brl(c.valorContrato)}</b></div>` : ""}<div><small>Já pago${qtd(c.qtdPagas)}</small><b>${brl(pago)}</b></div><div><small>Em aberto${qtd(c.qtdParcelas != null ? (c.vencidas || []).length + (c.qtdAVencer || 0) : null)}</small><b>${brl(aberto)}</b></div></div>
      ${htmlReajuste(c.reajuste)}</div>`;
  }
  // 10/12/2026: número de parcelas ao lado de cada valor e o próximo reajuste do contrato.
  function qtd(n) { return n != null && n >= 0 ? `<em class="ct-qtd">${n} ${n === 1 ? "parcela" : "parcelas"}</em>` : ""; }
  const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
  function htmlReajuste(r) {
    if (!r) return "";
    if (r.sem) return `<div class="ct-reaj"><span>📌</span><div><b>Parcelas sem reajuste</b><small>O valor das parcelas não é corrigido por índice.</small></div></div>`;
    const quando = MESES[r.mes - 1] + " de " + r.ano;
    return `<div class="ct-reaj"><span>📈</span><div><b>Próximo reajuste: ${esc(quando)}</b><small>As parcelas são corrigidas uma vez por ano${r.indice ? " pelo " + esc(r.indice) : ""}, sempre em ${MESES[r.mes - 1]}.</small></div></div>`;
  }

  // 11/12/2026: Status da obra: cabeçalho com anel de progresso, linha do tempo das etapas (com o TVO como último
  // marco), cartão do TVO com a data desenhada (sem o emoji de calendário, que no Android mostra outra data).
  const ICO_ETAPA = { "Infraestrutura": "🛣️", "Área de lazer": "🌳", "Liberação dos lotes": "🏡" };
  const TX_ETAPA = { ok: "Concluída", andamento: "Em andamento", proxima: "Próxima etapa" };
  const MES_ABR = ["JAN", "FEV", "MAR", "ABR", "MAI", "JUN", "JUL", "AGO", "SET", "OUT", "NOV", "DEZ"];
  function mesesAte(iso) {
    const h = new Date(), a = new Date(iso + "T12:00:00");
    return (a.getFullYear() - h.getFullYear()) * 12 + (a.getMonth() - h.getMonth());
  }
  function anelObra(pct, rotulo) {
    const r = 34, L = 2 * Math.PI * r, v = pct == null ? 0 : Math.max(0, Math.min(100, pct));
    return `<div class="ob-anel"><svg viewBox="0 0 84 84" aria-hidden="true"><circle cx="42" cy="42" r="${r}" class="fundo"/>
      <circle cx="42" cy="42" r="${r}" class="valor${pct == null ? " ind" : ""}" stroke-dasharray="${pct == null ? (L * 0.22).toFixed(1) + " " + L.toFixed(1) : (L * v / 100).toFixed(1) + " " + L.toFixed(1)}"/></svg>
      <span>${pct == null ? "🏗️" : `<b>${v}%</b>`}<small>${esc(rotulo)}</small></span></div>`;
  }
  // Linha do tempo (painel e card da casa própria). compacta = sem o marco do TVO e menor.
  function htmlLinhaObra(o, compacta) {
    if (!o) return "";
    const et = (o.etapas || []).slice();
    const itens = et.map((e) => ({ ic: ICO_ETAPA[e.nome] || "📍", nome: e.nome, st: e.st, sub: TX_ETAPA[e.st] }));
    if (!compacta && o.tvo && (o.tvo.data || o.tvo.entregue))
      itens.push({ ic: "📜", nome: "TVO emitido", st: o.tvo.entregue ? "ok" : "proxima", sub: o.tvo.entregue ? (o.tvo.data ? "em " + data(o.tvo.data) : "Concluído") : o.tvo.data ? "previsto para " + data(o.tvo.data) : "Próxima etapa" });
    if (!itens.length) return "";
    return `<ol class="ob-linha${compacta ? " compacta" : ""}">${itens.map((x) => `<li class="k-${x.st}"><span class="ob-pt">${x.st === "ok" ? "✓" : x.ic}</span>
      <span class="ob-et"><b>${esc(x.nome)}</b><small>${esc(x.sub)}</small></span></li>`).join("")}</ol>`;
  }
  function painelObra(c) {
    const o = c.obra; if (!o) return;
    const pct = o.concluida ? 100 : o.pct;
    const tvo = o.tvo || null;
    let cartaoTvo = "";
    if (tvo && (tvo.data || tvo.entregue)) {
      const d = tvo.data ? new Date(tvo.data + "T12:00:00") : null;
      const m = tvo.data && !tvo.entregue ? mesesAte(tvo.data) : null;
      cartaoTvo = `<div class="ob-tvo${tvo.entregue ? " ok-t" : ""}">
        <div class="ob-cal">${d ? `<i>${MES_ABR[d.getMonth()]}</i><b>${d.getFullYear()}</b>` : `<b>✓</b>`}</div>
        <div class="ob-tvo-tx"><small>TVO · Termo de Verificação de Obras <a href="#ob-tvo-info" class="ob-i" aria-label="O que é o TVO?">ⓘ</a></small>
          <b>${tvo.entregue ? (tvo.data ? "Emitido em " + data(tvo.data) : "Emitido") : "Previsão: " + data(tvo.data)}</b>
          ${m != null ? `<em>${m <= 0 ? "Previsto para este mês" : m === 1 ? "Falta cerca de 1 mês" : "Faltam cerca de " + m + " meses"}</em>` : ""}</div></div>`;
    }
    painel("Status da obra", `<div class="ob-cab">
        <div class="ob-cab-tx"><small>${esc(c.empreendimento || "Loteamento")}</small><b>${esc((c.unidades || []).join(", ") || "Seu lote")}</b>
          <span class="ob-selo${o.concluida ? " ok" : ""}">${o.concluida ? "✓ Obra concluída" : "Em obras"}</span></div>
        ${anelObra(pct, pct == null ? "em obras" : "concluída")}</div>
      ${cartaoTvo}
      ${(o.etapas || []).length || tvo ? `<div class="ob-sec">Etapas da obra</div>${htmlLinhaObra(o, false)}` : ""}
      ${tvo ? `<div class="ob-info" id="ob-tvo-info"><span>💡</span><div><b>O que é o TVO?</b><small>É o documento em que a Prefeitura confirma que as obras do loteamento (ruas, água, esgoto, energia e drenagem) foram feitas e aprovadas.</small><small>Com ele emitido, você já pode protocolar o projeto da sua casa na Prefeitura e começar a construir.</small><small>Até lá, o lote ainda não pode receber construção.</small></div></div>` : ""}
      <button type="button" class="btn sec larga-bt" id="ob-fale">💬 Falar sobre a obra</button>`, (r) => {
      r.querySelector("#ob-fale").onclick = () => painelAtendimento("Obra do loteamento");
    });
  }

  function htmlContrato(c) {
    const atraso = c.vencidas.length > 0;
    const prox = c.aVencer[0];
    const selo = c.situacao === "quitado" && !c.qtdAVencer && !atraso ? `<span class="selo qt">Quitado</span>`
      : atraso ? `<span class="selo atr">${c.vencidas.length} em atraso</span>` : `<span class="selo ok">Em dia</span>`;
    return `<div class="card">
      <div class="ct-cab"><div><div class="ct-emp">${esc(unidsTxt(c))}</div><div class="ct-empn">${esc(c.empreendimento || "")}</div><div class="ct-uni">${c.contrato ? "contrato " + esc(c.contrato) + " · " : ""}título ${esc(c.titulo)}</div></div>${selo}</div>
      ${c.erro ? "" : htmlPago(c)}
      ${c.obra ? `<button type="button" class="obra-bt" data-ac="obra" data-t="${esc(c.titulo)}"><span class="ob-ic">🏗️</span><span class="ob-tx"><b>Status da obra</b><small>${c.obra.concluida ? "Obra concluída" : c.obra.pct != null ? c.obra.pct + "% concluída" : "Etapas da obra"}${c.obra.tvo && c.obra.tvo.data ? " · TVO " + (c.obra.tvo.entregue ? "emitido " : "previsto ") + esc(data(c.obra.tvo.data)) : ""}</small>${(() => { const et = c.obra.etapas || []; const v = c.obra.concluida ? 100 : c.obra.pct != null ? c.obra.pct : et.length ? Math.round(et.filter((e) => e.st === "ok").length / et.length * 100 + 100 / et.length / 2) : null; return v != null ? `<span class="ob-mini"><i style="width:${v}%"></i></span>` : ""; })()}</span><span class="al-seta">›</span></button>` : ""}
      ${(c.puladas || []).map((p) => `<div class="ct-pulada">⏮️ <span>A parcela de <b>${data(p.venc)}</b> ficou para trás: você pagou a de ${data(p.pagaDepois)}, mas a de ${MESES[Number(p.venc.slice(5, 7)) - 1]} continua em aberto.</span></div>`).join("")}
      ${c.erro ? `<div class="erro">${esc(c.erro)}</div>` : `<div class="ct-nums">
        ${atraso ? `<div><small>Em atraso</small><b class="neg">${brl(c.totalVencido)}</b><em>+ ${brl(c.totalEncargos)} de multa e juros (estimado)</em></div>` : `<div><small>Próxima parcela</small><b>${prox ? brl(prox.valor) : "—"}</b><em>${prox ? "vence em " + data(prox.venc) : "sem parcelas a vencer"}</em></div>`}
        <div><small>A vencer</small><b>${brl(c.totalAVencer)}</b><em>${c.qtdAVencer} parcela${c.qtdAVencer === 1 ? "" : "s"}</em></div>
      </div>`}
      <div class="acoes">
        <button type="button" class="acao" data-ac="boletos" data-t="${esc(c.titulo)}"><span class="ic">🧾</span><b>Boletos</b><small>${atraso ? "Atualizar vencido" : "2ª via"}</small></button>
        <button type="button" class="acao" data-ac="extrato" data-t="${esc(c.titulo)}"><span class="ic">📄</span><b>Extrato</b><small>PDF do contrato</small></button>
        <button type="button" class="acao" data-ac="antecipar" data-t="${esc(c.titulo)}" ${c.qtdAVencer ? "" : "disabled"}><span class="ic">⏩</span><b>Antecipar</b><small>Simular parcelas</small></button>
        <button type="button" class="acao" data-ac="reneg" data-t="${esc(c.titulo)}" ${atraso ? "" : "disabled"}><span class="ic">🤝</span><b>Renegociar</b><small>${atraso ? "Simular acordo" : "Sem atraso"}</small></button>
        ${c.temMapa !== false ? `<button type="button" class="acao" data-ac="mapa" data-t="${esc(c.titulo)}" ${podeTransferir() && !ehQuitado(c) ? "" : 'style="grid-column:1/-1"'}><span class="ic">🗺️</span><b>Mapa</b><small>Ver o loteamento e a sua quadra</small></button>` : ""}
        ${podeTransferir() && !ehQuitado(c) ? `<button type="button" class="acao" data-ac="transf" data-t="${esc(c.titulo)}" ${c.temMapa !== false ? "" : 'style="grid-column:1/-1"'}><span class="ic">🔄</span><b>Transferir saldo</b><small>De outro lote para este</small></button>` : ""}
      </div>
      <button type="button" class="obra-bt doc-bt" data-ac="docs" data-t="${esc(c.titulo)}"><span class="ob-ic">📂</span><span class="ob-tx"><b>Documentos do contrato</b><small>Contrato, cessão, confissão de dívida e aditamentos</small></span><span class="al-seta">›</span></button>
    </div>`;
  }

  /* 10/12/2026: Acesso rápido do Início. Boleto e extrato sem sair da tela: com um contrato vai direto; com mais de
     um, pergunta de qual lote num painel e gera ali mesmo. */
  function escolherLote(titulo, lista, fazer) {
    painel(titulo, `<p class="sub" style="margin:0 0 10px">De qual lote?</p><div class="lista-acoes">${lista.map((c) => `<button type="button" class="acao-linha" data-lote="${esc(c.titulo)}">
        <span class="al-ic">🏡</span><span class="al-tx"><b>${esc((c.unidades || []).join(", ") || "Título " + c.titulo)}</b><small>${esc(c.empreendimento || "")}${ehQuitado(c) ? " · quitado" : ""}</small></span><span class="al-seta">›</span></button>`).join("")}</div>`,
      (r) => r.querySelectorAll("[data-lote]").forEach((b) => { b.onclick = () => fazer(est.dados.contratos.find((x) => x.titulo === b.getAttribute("data-lote")), b); }));
  }
  function rapidoBoleto() {
    const lista = (est.dados.contratos || []).filter((c) => !c.erro && ((c.vencidas || []).length || c.qtdAVencer));
    if (!lista.length) return painel("Boleto", `<p class="sub">Você não tem parcelas em aberto. 🎉</p>`);
    if (lista.length === 1) return painelBoletos(lista[0]);
    escolherLote("Boleto", lista, (c) => painelBoletos(c));
  }
  function rapidoExtrato(btn) {
    const lista = (est.dados.contratos || []).filter((c) => !c.erro);
    if (!lista.length) return;
    if (lista.length === 1) return baixarExtrato(lista[0], btn);
    escolherLote("Extrato", lista, (c, b) => baixarExtrato(c, b));
  }

  // 11/12/2026: mapa do empreendimento e da quadra do lote (Configurações › Projeto Urbanístico do Integra).
  async function painelMapas(c) {
    if (!c) return;
    painel("Mapa · " + (c.empreendimento || "seu loteamento"), `<div class="giro"></div><p class="sub" style="text-align:center">Buscando os mapas…</p>`);
    let m = null, erro = "";
    try { m = await api("mapas", { titulo: c.titulo }); } catch (e) { erro = e.message || "Não foi possível buscar o mapa agora."; }
    const corpo = document.getElementById("p-corpo"); if (!corpo) return;
    if (erro) { corpo.innerHTML = `<div class="erro">${esc(erro)}</div>`; return; }
    const itens = (m.geral || []).map((g) => ({ ic: "🗺️", nome: g.nome, url: g.url, sub: "O loteamento inteiro" }));
    if (m.quadra) itens.push({ ic: "🧩", nome: m.quadra.nome, url: m.quadra.url, sub: "A quadra do seu lote" + (m.unidade ? " (" + m.unidade + ")" : "") });
    corpo.innerHTML = itens.length
      ? `<p class="sub">Toque para abrir. O mapa abre numa nova aba e você pode ampliar com os dedos.</p><div class="acoes" style="grid-template-columns:1fr">${itens.map((x) => `<a class="acao" href="${esc(x.url)}" target="_blank" rel="noopener"><span class="ic">${x.ic}</span><b>${esc(x.nome)}</b><small>${esc(x.sub)}</small></a>`).join("")}</div>`
      : `<p class="sub" style="text-align:center">O mapa deste loteamento ainda não está disponível. Se precisar, fale com a gente pelo Atendimento.</p>`;
  }

  async function baixarExtrato(c, b) {
    const txt = b.innerHTML; b.disabled = true;
    const sm = b.classList.contains("acao-linha") && b.querySelector(".al-tx small");
    if (sm) sm.textContent = "⏳ Gerando o extrato…"; else b.innerHTML = `<span class="ic">⏳</span><b>Gerando…</b><small>aguarde</small>`;
    try { abrirPdf(await api("extrato", { titulo: c.titulo })); }
    catch (e) { alert(e.message); }
    b.disabled = false; b.innerHTML = txt;
  }

  /* ---------------- painéis ---------------- */
  function painel(titulo, html, ligar) {
    fecharPainel();
    const f = document.createElement("div");
    f.className = "painel-fundo"; f.id = "painel";
    f.innerHTML = `<div class="painel"><div class="painel-cab"><b>${esc(titulo)}</b><button type="button" class="fechar" id="p-fechar" aria-label="Fechar">✕</button></div><div id="p-corpo">${html}</div></div>`;
    document.body.appendChild(f);
    f.onclick = (e) => { if (e.target === f) fecharPeloUsuario(); };
    document.getElementById("p-fechar").onclick = fecharPeloUsuario;
    if (ligar) ligar(document.getElementById("p-corpo"));
  }
  function fecharPainel() { pararFala(); const p = document.getElementById("painel"); if (p) p.remove(); }
  // 10/12/2026: painel aberto por um botão do assistente (antecipar, boletos, canais...): ao fechar, volta para o
  // chat e o assistente pergunta se o cliente conseguiu e se precisa de mais alguma coisa.
  function fecharPeloUsuario() {
    const p = document.getElementById("painel");
    const eraChat = !!(p && p.classList.contains("chat"));
    fecharPainel();
    const v = est.voltarChat; est.voltarChat = null;
    if (!v || eraChat) return;
    const C = lerChat();
    C.msgs.push({ papel: "assistant", texto: PERGUNTA_VOLTA[v] || PERGUNTA_VOLTA.outro, acoes: [] });
    guardarChat(C); painelChat();
  }
  const corpoPainel = (html, ligar) => { const c = document.getElementById("p-corpo"); if (!c) return; c.innerHTML = html; if (ligar) ligar(c); };

  function htmlBoletoPronto(o) {
    return `<div class="ok">${o.gerado ? "Boleto gerado" + (o.parcelas > 1 ? " com " + o.parcelas + " parcelas" : "") : "Boleto encontrado"}${o.vencimento ? " · vence em " + data(o.vencimento) : ""}.</div>
      ${o.linha ? `<div class="sub">Linha digitável</div><div class="linha-dig">${esc(o.linha)}</div>` : ""}
      <div class="acoes">${o.linha ? `<button type="button" class="btn sec" id="bol-copiar">Copiar linha</button>` : ""}<button type="button" class="btn" id="bol-pdf">Abrir PDF</button></div>
      ${htmlSenhaBoleto()}`;
  }
  // 10/12/2026: o PDF do boleto pede senha: o CPF ou CNPJ do titular, só números. Botão copia sem pontos e traços.
  const docSo = () => String((est.dados && est.dados.documento) || est.cpf || "").replace(/\D/g, "");
  function htmlSenhaBoleto() {
    return `<div class="senha-bol"><span>🔑 <b>Senha para abrir o boleto:</b> seu ${docSo().length === 14 ? "CNPJ" : "CPF"}, só os números (sem pontos e traços).</span>${docSo() ? `<button type="button" class="btn sec" data-copiar-senha>Copiar senha</button>` : ""}</div>`;
  }
  /* 10/12/2026: "Copiar senha" pede a digital (ou o rosto / bloqueio de tela) do celular. Na primeira vez o aparelho
     cria uma chave só deste site, guardada no próprio celular (o Integra não recebe a digital). Se não tiver, falhar
     ou a pessoa cancelar, ela confirma digitando o CPF/CNPJ. Confirmado uma vez, vale até sair. */
  const CHAVE_UV = "ml-cliente-uv";
  const b64u = (buf) => btoa(String.fromCharCode.apply(null, Array.from(new Uint8Array(buf)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const deB64u = (t) => Uint8Array.from(atob(t.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((t.length + 3) % 4)), (c) => c.charCodeAt(0));
  async function confirmarDigital() {
    if (!window.PublicKeyCredential || !navigator.credentials || !window.isSecureContext) return false;
    try { if (!(await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable())) return false; } catch (e) { return false; }
    const challenge = crypto.getRandomValues(new Uint8Array(32));
    let id = ""; try { id = localStorage.getItem(CHAVE_UV) || ""; } catch (e) {}
    try {
      if (id) {
        await navigator.credentials.get({ publicKey: { challenge, allowCredentials: [{ type: "public-key", id: deB64u(id), transports: ["internal"] }], userVerification: "required", timeout: 60000 } });
        return true;
      }
      const c = await navigator.credentials.create({ publicKey: {
        challenge, rp: { name: "Moura Leite" },
        user: { id: crypto.getRandomValues(new Uint8Array(16)), name: "Área do cliente", displayName: "Área do cliente Moura Leite" },
        pubKeyCredParams: [{ type: "public-key", alg: -7 }, { type: "public-key", alg: -257 }],
        authenticatorSelection: { authenticatorAttachment: "platform", userVerification: "required", residentKey: "discouraged" },
        attestation: "none", timeout: 60000 } });
      try { localStorage.setItem(CHAVE_UV, b64u(c.rawId)); } catch (e) {}
      return true;
    } catch (e) { return false; }
  }
  async function copiarSenha(b) {
    try { await navigator.clipboard.writeText(docSo()); b.textContent = "Senha copiada ✓"; }
    catch (e) { b.textContent = "Toque de novo para copiar"; }
  }
  function ligarSenhaBoleto(raiz) {
    raiz.querySelectorAll("[data-copiar-senha]").forEach((b) => {
      b.onclick = async () => {
        if (est.senhaOk) return copiarSenha(b);
        b.disabled = true; b.textContent = "Confirme com a digital…";
        const ok = await confirmarDigital();
        b.disabled = false;
        if (ok) { est.senhaOk = true; return copiarSenha(b); }
        const caixa = b.closest(".senha-bol");
        if (caixa.querySelector(".senha-cpf")) return;
        const nome = docSo().length === 14 ? "CNPJ" : "CPF";
        b.style.display = "none";
        caixa.insertAdjacentHTML("beforeend", `<div class="senha-cpf"><small>Não deu para confirmar com a digital. Digite o seu ${nome} para copiar a senha:</small>
          <div class="senha-cpf-l"><input type="tel" inputmode="numeric" autocomplete="off" placeholder="Só os números" maxlength="18"><button type="button" class="btn">Copiar</button></div><small class="senha-cpf-err"></small></div>`);
        const inp = caixa.querySelector(".senha-cpf input"), ok2 = caixa.querySelector(".senha-cpf .btn"), err = caixa.querySelector(".senha-cpf-err");
        inp.focus();
        const conferir = async () => {
          if (so(inp.value) !== docSo()) { err.textContent = "O " + nome + " não confere. Confira e tente de novo."; return; }
          est.senhaOk = true; err.textContent = "";
          try { await navigator.clipboard.writeText(docSo()); ok2.textContent = "Senha copiada ✓"; } catch (e) { ok2.textContent = "Não copiou"; }
        };
        ok2.onclick = conferir;
        inp.onkeydown = (ev) => { if (ev.key === "Enter") conferir(); };
      };
    });
  }
  function ligarBoletoPronto(res, o) {
    const cp = res.querySelector("#bol-copiar");
    if (cp) cp.onclick = async () => { try { await navigator.clipboard.writeText(o.linha); cp.textContent = "Copiado ✓"; } catch (e) { cp.textContent = "Não copiou"; } };
    res.querySelector("#bol-pdf").onclick = () => abrirPdf(o);
    ligarSenhaBoleto(res);
    res.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  // Boletos (10/12/2026; regras 11/12/2026): vencidas em sequência a partir da mais antiga, num boleto só. Mínimo a
  // pagar e prazo máximo (dias úteis) vêm das Configurações gerais do app (c.regra, do servidor). Um boleto de vencidas
  // aberto por vez. A vencer: 2ª via das já emitidas e, se ainda não emitido, o cliente gera (fora do jurídico).
  const DSEM = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
  const diaSem = (iso) => DSEM[new Date(iso + "T12:00:00Z").getUTCDay()];
  function painelBoletos(c) {
    const bols = Array.isArray(c.boletos) ? c.boletos : [];
    const semBol = Array.isArray(c.semBoleto) ? c.semBoleto : [];
    const venc = c.vencidas || [];
    const regra = c.regra || { min: venc.length ? 1 : 0, prazo: 2 };
    const minimo = Math.min(venc.length, Math.max(1, regra.min || 1));
    const dias = (c.diasUteis && c.diasUteis.length ? c.diasUteis : []).slice(0, regra.prazo || 2);
    const st = { n: venc.length ? minimo : 0, dia: 0 };
    const jm = (p) => (p.multa || 0) + (p.juros || 0);
    const corr = (p) => (p.valor || 0) + jm(p);
    const txtReg = (CONF.boletos && CONF.boletos.textoRegistro) || "";
    const html = () => {
      const sel = venc.slice(0, st.n);
      const tOrig = sel.reduce((t, p) => t + (p.valor || 0), 0), tJm = sel.reduce((t, p) => t + jm(p), 0);
      let blocoVenc = "";
      if (venc.length && c.juridico) blocoVenc = `<div class="grupo">Vencidas</div><div class="aviso-jur">⚖️ Este contrato está com o nosso jurídico, por isso o boleto não pode ser gerado pelo app. Fale com a nossa central: <b>4020-2109</b> (telefone e WhatsApp).</div>`;
      else if (venc.length && c.boletoAberto) blocoVenc = `<div class="grupo">Vencidas</div>
        <div class="bol-aberto"><b>Você já tem um boleto das parcelas vencidas</b><small>${c.boletoAberto.parcelas.length} parcela${c.boletoAberto.parcelas.length === 1 ? "" : "s"} · vence em ${data(c.boletoAberto.vencimento)}. Pague este boleto: não é possível gerar outro para as mesmas parcelas.</small>
        <button type="button" class="btn" id="bol-aberto">Ver o boleto</button></div>`;
      else if (venc.length) blocoVenc = `<div class="bo-topo"><b>Você tem ${venc.length === 1 ? "1 parcela em atraso" : venc.length + " parcelas em atraso"}</b>
          <small>${brl(venc.reduce((t, p) => t + corr(p), 0))} com juros e multa</small></div>
        <div class="bo-sec"><span>Escolha as parcelas</span>${venc.length > minimo && st.n < venc.length ? `<button type="button" class="bo-todas" id="bol-todas">Pagar todas (${venc.length})</button>` : ""}</div>
        ${venc.length > 1 ? `<p class="bo-dica">${minimo > 1 ? `As <b>${minimo}</b> mais antigas são obrigatórias.` : "A mais antiga é obrigatória."} Marque em sequência, sem pular: sai um boleto só.</p>` : ""}
        <div class="bo-lista">${venc.map((p, k) => `<label class="bo-p${k < st.n ? " on" : ""}${k < minimo ? " obrig" : ""}">
          <div class="bo-p-dt"><b>${data(p.venc)}</b><small>${p.dias} dias em atraso</small></div>
          <div class="bo-p-vl"><b>${brl(corr(p))}</b><small>${brl(p.valor)} + ${brl(jm(p))} de juros e multa</small></div>
          ${k < minimo ? `<span class="bo-obr">obrigatória</span>` : `<input type="checkbox" data-vk="${k}" ${k < st.n ? "checked" : ""}><span class="bo-circ" aria-hidden="true"></span>`}</label>`).join("")}</div>
        <div class="bo-sec"><span>Quando você vai pagar?</span></div>
        <div class="chips dias-uteis">${dias.map((d, k) => `<button type="button" data-dia="${k}" class="${st.dia === k ? "on" : ""}"><small>${diaSem(d)}</small>${data(d).slice(0, 5)}</button>`).join("")}</div>
        <div class="barra-fixa bo-barra"><div class="bo-tot"><span>${st.n} parcela${st.n === 1 ? "" : "s"}</span><b>${brl(tOrig + tJm)}</b></div>
          <button type="button" class="btn lg" id="bol-gerar" ${st.n ? "" : "disabled"}>Gerar boleto · vence ${dias[st.dia] ? data(dias[st.dia]).slice(0, 5) : ""}</button>
          ${txtReg ? `<p class="nota-reg">⏱️ ${esc(txtReg)}</p>` : ""}</div>`;
      // 13/12/2026: contrato em atraso não gera boleto de parcela a vencer; só a 2ª via do que já foi emitido.
      const bloqAV = venc.length > 0 || c.aVencerBloqueado;
      const gerar = bloqAV ? [] : semBol;
      return `${blocoVenc}
      ${bols.length || gerar.length || (bloqAV && (c.aVencer || []).length) ? `<div class="grupo">A vencer</div>` : ""}
      ${bols.map((p) => `<div class="parc"><div class="dt">${data(p.venc)}<small>${p.n ? "parcela " + esc(p.n) : "boleto já emitido"}</small></div>
        <div class="vl">${brl(p.valor)}</div><button type="button" class="btn sec" data-bol="${p.id}">2ª via</button></div>`).join("")}
      ${gerar.map((p) => `<div class="parc"><div class="dt">${data(p.venc)}<small>boleto ainda não emitido</small></div>
        <div class="vl">${brl(p.valor)}</div><button type="button" class="btn" data-bol-av="${p.id}">Gerar boleto</button></div>`).join("")}
      ${bloqAV && (c.aVencer || []).length && !bols.length ? `<p class="bo-nota">📌 As próximas parcelas ficam disponíveis depois que as vencidas forem pagas.</p>` : ""}
      ${!venc.length && !(c.aVencer || []).length ? `<p class="sub">Não há parcelas em aberto.</p>` : ""}
      <div id="bol-res"></div>`;
    };
    const mostrar = (raiz, o) => { const res = raiz.querySelector("#bol-res"); res.innerHTML = (o.aviso ? `<div class="aviso-jur">${esc(o.aviso)}</div>` : "") + htmlBoletoPronto(o); ligarBoletoPronto(res, o); };
    const erro = (raiz, e) => { const res = raiz.querySelector("#bol-res"); res.innerHTML = `<div class="erro">${esc(e.message)}</div>`; res.scrollIntoView({ behavior: "smooth", block: "nearest" }); };
    const ligar = (raiz) => {
      raiz.querySelectorAll("[data-vk]").forEach((i) => {
        i.onchange = () => { const k = Number(i.getAttribute("data-vk")); st.n = Math.max(minimo, i.checked ? k + 1 : k); corpoPainel(html(), ligar); };
      });
      const td = raiz.querySelector("#bol-todas");
      if (td) td.onclick = () => { st.n = venc.length; corpoPainel(html(), ligar); };
      raiz.querySelectorAll("[data-dia]").forEach((b) => { b.onclick = () => { st.dia = Number(b.getAttribute("data-dia")); corpoPainel(html(), ligar); }; });
      const ab = raiz.querySelector("#bol-aberto");
      if (ab) ab.onclick = async () => {
        ab.disabled = true; ab.textContent = "Buscando…";
        try { const ps = c.boletoAberto.parcelas; mostrar(raiz, await api("boleto", { titulo: c.titulo, parcela: ps[0], parcelas: ps, dias: 1 })); } catch (e) { erro(raiz, e); }
        ab.disabled = false; ab.textContent = "Ver o boleto";
      };
      const g = raiz.querySelector("#bol-gerar");
      if (g) g.onclick = async () => {
        const txt = g.textContent; g.disabled = true; g.textContent = "Gerando no banco… (até 20 s)";
        try {
          const ids = venc.slice(0, st.n).map((p) => p.id);
          mostrar(raiz, await api("boleto", { titulo: c.titulo, parcela: ids[0], parcelas: ids, dias: st.dia + 1 }));
        } catch (e) { erro(raiz, e); }
        g.disabled = false; g.textContent = txt;
      };
      raiz.querySelectorAll("[data-bol]").forEach((b) => {
        b.onclick = async () => {
          const txt = b.textContent; b.disabled = true; b.textContent = "Buscando…";
          try { mostrar(raiz, await api("boleto", { titulo: c.titulo, parcela: b.getAttribute("data-bol") })); } catch (e) { erro(raiz, e); }
          b.disabled = false; b.textContent = txt;
        };
      });
      raiz.querySelectorAll("[data-bol-av]").forEach((b) => {
        b.onclick = async () => {
          const txt = b.textContent; b.disabled = true; b.textContent = "Gerando…";
          try { mostrar(raiz, await api("boleto-a-vencer", { titulo: c.titulo, parcela: b.getAttribute("data-bol-av") })); } catch (e) { erro(raiz, e); }
          b.disabled = false; b.textContent = txt;
        };
      });
    };
    painel("Boletos · " + (c.empreendimento || "título " + c.titulo), html(), ligar);
  }

  const CANAIS = `<div class="canais">
      <div class="canal canal-duplo"><span class="ic">📞</span><span><b>4020-2109</b><small>Telefone e WhatsApp · central de relacionamento</small>
        <span class="canal-acoes"><a class="btn-canal" href="tel:40202109">📞 Ligar</a><a class="btn-canal wa" href="https://wa.me/5540202109" target="_blank" rel="noopener">💬 WhatsApp</a></span></span></div>
      <a class="canal" href="mailto:relacionamento@mouraleite.com.br"><span class="ic">✉️</span><span><b>relacionamento@mouraleite.com.br</b><small>E-mail</small></span></a>
      <a class="canal" href="https://www.mouraleite.com.br/portaldocliente/" target="_blank" rel="noopener"><span class="ic">🌐</span><span><b>Portal do Cliente</b><small>mouraleite.com.br</small></span></a>
      <div class="canal canal-duplo"><span class="ic">🏢</span><span><b>Escritórios Moura Leite</b><small class="esc-end">Se preferir, venha ao nosso escritório. Veja como chegar:</small>
        <span class="canal-acoes"><a class="btn-canal esc-maps" href="https://www.google.com/maps/search/?api=1&amp;query=Moura%20Leite%20Loteamentos" target="_blank" rel="noopener">🗺️ Google Maps</a><a class="btn-canal waze esc-waze" href="https://waze.com/ul?q=Moura%20Leite%20Loteamentos&amp;navigate=yes" target="_blank" rel="noopener">🚗 Waze</a></span></span></div>
    </div>`;
  // 10/12/2026: o endereço do escritório vem do site oficial (rota "escritorio"); sem ele, os botões buscam no mapa.
  function escritorio(raiz) {
    const pinta = (o) => {
      if (!o || !raiz.isConnected) return;
      raiz.querySelectorAll(".esc-maps").forEach((a) => { if (o.maps) a.href = o.maps; });
      raiz.querySelectorAll(".esc-waze").forEach((a) => { if (o.waze) a.href = o.waze; });
      if (o.endereco) raiz.querySelectorAll(".esc-end").forEach((x) => { x.innerHTML = `<b class="esc-txt">${esc(o.endereco)}</b>Veja como chegar:`; });
    };
    if (est.escritorio) return pinta(est.escritorio);
    api("escritorio").then((o) => { est.escritorio = o; pinta(o); }).catch(() => {});
  }
  /* 10/12/2026: Meus dados. Lê o cadastro do Sienge; salvar grava direto (quando liberado) ou vira pedido para a equipe.
     E-mail novo só depois do código enviado a ele. */
  const UFS = "AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO".split(" ");
  // 13/12/2026: formata pelo número inteiro (DDD + número), porque o cadastro às vezes guarda o DDD partido.
  const foneFmt = (p) => {
    const d = so(String(p.ddd || "") + String(p.numero || "")).replace(/^0+/, "");
    if (d.length < 10) return d;
    const n = d.slice(2);
    return "(" + d.slice(0, 2) + ") " + (n.length === 9 ? n.replace(/(\d{5})(\d{4})/, "$1-$2") : n.replace(/(\d{4})(\d{4})/, "$1-$2"));
  };
  const cepFmt = (v) => so(v).slice(0, 8).replace(/(\d{5})(\d{1,3})/, "$1-$2");
  function endTxt(a) {
    if (!a || !a.rua) return "";
    return [a.rua + (a.numero ? ", " + a.numero : ""), a.complemento, a.bairro, [a.cidade, a.uf].filter(Boolean).join("/"), a.cep ? "CEP " + cepFmt(a.cep) : ""].filter(Boolean).join(" · ");
  }
  function painelDados() {
    painel("Meus dados", `<div class="giro"></div><p class="sub" style="text-align:center">Buscando o seu cadastro…</p>`);
    api("cadastro").then((d) => dadosVer(d)).catch((e) => corpoPainel(`<div class="erro">${esc(e.message)}</div>`));
  }
  // 11/12/2026: Minha conta mostra os dados direto (sem "Atualizar meus dados"); tocar num bloco abre a edição.
  // 16/12/2026: e-mail, telefone e endereço aparecem com *** ; o olho mostra o dado inteiro.
  const mascEmail = (e) => { const m = /^(.)(.*)(@.*)$/.exec(String(e || "")); return m ? m[1] + "***" + m[3] : ""; };
  const mascFone = (p) => { const t = foneFmt(p); return t.replace(/\d(?=[\d-]{4})/g, "*"); };
  const mascEnd = (a) => (a && a.rua ? "*** " + [[a.cidade, a.uf].filter(Boolean).join("/")].filter(Boolean).join("") : "");
  const comOlho = (oculto, aberto) => oculto ? `<span class="cad-m" data-aberto="${esc(aberto)}">${esc(oculto)}</span> <span role="button" tabindex="0" class="cad-olho" data-olho aria-label="Mostrar">👁️</span>` : "";
  function ligarOlhos(raiz) {
    raiz.querySelectorAll("[data-olho]").forEach((o) => { o.onclick = (ev) => {
      ev.stopPropagation(); ev.preventDefault();
      const m = o.previousElementSibling; if (!m) return;
      const ab = m.getAttribute("data-aberto"), oc = m.getAttribute("data-oculto");
      if (oc == null) { m.setAttribute("data-oculto", m.textContent); m.textContent = ab; o.textContent = "🙈"; }
      else { m.textContent = oc; m.removeAttribute("data-oculto"); o.textContent = "👁️"; }
    }; });
  }
  function htmlBlocosDados(d) {
    const bloco = (id, ic, tit, val) => est.previa
      ? `<div class="cd-linha"><span class="cd-ic">${ic}</span><span class="cd-tx"><small>${tit}</small><span class="cd-val">${val || `<span class="sub">Não informado</span>`}</span></span></div>`
      : `<button type="button" class="cd-linha" data-edc="${id}"><span class="cd-ic">${ic}</span><span class="cd-tx"><small>${tit}</small><span class="cd-val">${val || `<span class="sub">Não informado · toque para incluir</span>`}</span></span><span class="cd-alt">Alterar</span></button>`;
    // 11/12/2026: sem faixa "Está tudo certo" em Minha conta; a conferência anual fica só no chat (12 meses sem atualizar).
    return `<div class="cd-tit">Meus dados</div>
      ${bloco("email", "✉️", "E-mail", comOlho(mascEmail(d.email), d.email))}
      ${bloco("telefones", "📱", "Telefones", (d.telefones || []).map((p) => `<div>${comOlho(mascFone(p), foneFmt(p))} <small class="sub">${esc(p.tipo)}${p.principal ? " · principal" : ""}</small></div>`).join(""))}
      ${bloco("endereco", "🏠", "Endereço", comOlho(mascEnd(d.endereco), endTxt(d.endereco)))}`;
  }
  // 11/12/2026: confirmação anual (servidor: cadastro.confirmar; no simulador, uma vez por sessão para testar).
  function precisaConfirmar() {
    const d = est.cadastro;
    if (!d || est.previa && !est.sim) return false;
    return est.sim ? !est.confirmouSim : !!d.confirmar;
  }
  async function confirmarDados() {
    const o = await api("cadastro-confirmar", {});
    if (est.sim) est.confirmouSim = true;
    if (est.cadastro) { est.cadastro.confirmar = false; est.cadastro.confirmadoEm = o.confirmadoEm || new Date().toISOString(); }
    return o;
  }
  async function contaDados(forcar) {
    const box = document.getElementById("conta-dados"); if (!box) return;
    if (!est.cadastro || forcar) {
      try { est.cadastro = await api("cadastro"); }
      catch (e) { box.innerHTML = `<div class="erro">${esc(e.message)}</div>`; return; }
    }
    const b2 = document.getElementById("conta-dados"); if (!b2) return;
    b2.innerHTML = htmlBlocosDados(est.cadastro); ligarOlhos(b2);
    b2.querySelectorAll("[data-edc]").forEach((b) => { b.onclick = () => { painel("Meus dados", ""); dadosEditar(est.cadastro, b.getAttribute("data-edc")); }; });
  }
  function dadosVer(d, aviso) {
    // 10/12/2026: o bloco inteiro abre a edição (mais fácil de tocar no celular).
    const bloco = (id, ic, tit, val) => est.previa
      ? `<div class="dd-bloco"><div class="dd-cab"><span>${ic}</span><b>${tit}</b></div><div class="dd-val">${val || `<span class="sub">Não informado</span>`}</div></div>`
      : `<button type="button" class="dd-bloco dd-toque" data-ed="${id}"><div class="dd-cab"><span>${ic}</span><b>${tit}</b><span class="dd-alt">Alterar ›</span></div><div class="dd-val">${val || `<span class="sub">Não informado · toque para incluir</span>`}</div></button>`;
    corpoPainel(`${aviso || ""}<p class="sub">Mantenha seus dados em dia para receber boletos, avisos e o contato da nossa equipe. Toque no que quer alterar.</p>
      ${bloco("email", "✉️", "E-mail", comOlho(mascEmail(d.email), d.email))}
      ${bloco("telefones", "📱", "Telefones", d.telefones.map((p) => `<div>${comOlho(mascFone(p), foneFmt(p))} <small class="sub">${esc(p.tipo)}${p.principal ? " · principal" : ""}</small></div>`).join(""))}
      ${bloco("endereco", "🏠", "Endereço", comOlho(mascEnd(d.endereco), endTxt(d.endereco)))}
      ${est.previa ? `<p class="nota">Visualização da equipe: aqui não se altera o cadastro.</p>` : ""}`, (raiz) => {
      ligarOlhos(raiz);
      raiz.querySelectorAll("[data-ed]").forEach((b) => { b.onclick = () => dadosEditar(d, b.getAttribute("data-ed")); });
    });
  }
  function resultadoDados(d, o) {
    // 14/12/2026 (Z128): confirmação no e-mail atual → termo pela Clicksign → cadastro atualizado.
    if (o.confirmarEmail) {
      est.pedidos = null;
      return dadosVer(d, `<div class="ok">✉️ <b>Confirme no seu e-mail.</b> Enviamos um link para <b>${esc(o.email)}</b> (vale 30 minutos).
        <ol class="dd-passos"><li class="on">Confirmar no e-mail</li><li>Assinar o termo (chega no mesmo e-mail)</li><li>Cadastro atualizado</li></ol>
        <small>Por segurança, a alteração só vale depois que você confirmar e assinar.</small></div>`);
    }
    const aviso = o.gravado ? `<div class="ok">✓ Pronto! Seu cadastro foi atualizado.</div>` : `<div class="ok">✓ Pedido enviado. A equipe confere e atualiza o seu cadastro; a resposta aparece em <b>Meus pedidos</b>.</div>`;
    if (est.sim) est.confirmouSim = true;
    if (o.gravado) return api("cadastro").then((n) => { est.cadastro = n; contaDados(); dadosVer(n, aviso); }).catch(() => dadosVer(d, aviso));
    if (est.cadastro) { est.cadastro.confirmar = false; est.cadastro.confirmadoEm = new Date().toISOString(); }
    est.pedidos = null;
    dadosVer(d, aviso);
  }
  function dadosEditar(d, bloco) {
    let fones = d.telefones.length ? d.telefones.map((p) => Object.assign({}, p)) : [{ ddd: "", numero: "", tipo: "Celular", principal: true }];
    const a = Object.assign({ cep: "", rua: "", numero: "", complemento: "", bairro: "", cidade: "", uf: "" }, d.endereco);
    // 11/12/2026: endereço novo só com a foto do comprovante de endereço (vai para o cadastro no Sienge).
    let comprov = null;
    const htmlComprov = () => `<div class="dd-comp"><b>📷 Comprovante de endereço</b><small class="sub">Obrigatório: conta de luz, água, telefone ou internet dos últimos 3 meses, no seu nome. Tire uma foto ou escolha o arquivo (foto ou PDF de até 3,4 MB).</small>
        ${comprov ? `<div class="ok" style="margin:6px 0">✓ ${esc(comprov.nome)}</div>` : ""}
        <div class="dd-2"><label class="btn sec" style="text-align:center">📷 ${comprov ? "Tirar outra" : "Tirar foto"}<input type="file" id="dd-foto" accept="image/*" capture="environment" hidden></label>
        <label class="btn sec" style="text-align:center">📎 Escolher arquivo<input type="file" id="dd-arq" accept="image/*,application/pdf" hidden></label></div></div>`;
    const campo = (id, rot, val, extra) => `<div class="campo"><label for="${id}">${rot}</label><input id="${id}" value="${esc(val || "")}" ${extra || ""}></div>`;
    // 10/12/2026: um campo só por telefone, com máscara "(14) 99888-7766"; principal e remover com texto claro.
    const mascara = (v) => { const d = so(v).slice(0, 11); if (d.length <= 2) return d ? "(" + d : ""; const n = d.slice(2); return "(" + d.slice(0, 2) + ") " + (n.length > 8 ? n.slice(0, 5) + "-" + n.slice(5) : n.length > 4 ? n.slice(0, 4) + "-" + n.slice(4) : n); };
    // 13/12/2026: cartão por telefone mais visual: ícone do tipo, ⭐ escolhe o principal, 🗑️ remove; aviso de número repetido.
    const ICT = { Celular: "📱", Residencial: "🏠", Comercial: "💼" };
    const chave = (p) => so(String(p.ddd || "") + String(p.numero || "")).replace(/^0+/, "");
    const htmlFones = () => `<p class="dd-dica">Toque na <b>★</b> para escolher o telefone principal: é o primeiro que usamos para falar com você.</p>` + fones.map((p, i) => {
      const dup = chave(p).length >= 10 && fones.findIndex((q) => chave(q) === chave(p)) < i;
      return `<div class="dd-fone${p.principal ? " pri" : ""}">
        <div class="dd-fone-l1"><span class="dd-fone-ic">${ICT[p.tipo] || "📱"}</span>
          <input class="dd-tel" data-i="${i}" data-k="fone" type="tel" inputmode="tel" autocomplete="tel-national" placeholder="(DDD) número" value="${esc(mascara(String(p.ddd || "") + String(p.numero || "")))}">
          <button type="button" class="dd-star${p.principal ? " on" : ""}" data-pri="${i}" aria-label="${p.principal ? "Telefone principal" : "Tornar principal"}">★</button>
          ${fones.length > 1 ? `<button type="button" class="dd-lixo" data-rem="${i}" aria-label="Remover este telefone">🗑️</button>` : ""}</div>
        <div class="dd-tipos">${["Celular", "Residencial", "Comercial"].map((t) => `<button type="button" class="dd-tipo${(p.tipo || "Celular") === t ? " on" : ""}" data-i="${i}" data-tipo="${t}">${ICT[t]} ${t}</button>`).join("")}</div>
        ${p.principal ? `<small class="dd-pri-tx">★ Telefone principal</small>` : ""}${dup ? `<small class="dd-dup">⚠️ Este número já está na lista. Você pode remover.</small>` : ""}</div>`;
    }).join("");
    const form = () => bloco === "email"
      ? `${d.email ? `<p class="sub">E-mail atual: <b>${esc(d.email)}</b></p>` : ""}${campo("dd-email", "E-mail novo", "", 'type="email" inputmode="email" autocomplete="email" placeholder="seuemail@exemplo.com"')}<label class="cad-chk"><input type="checkbox" id="dd-telok"> <span>Meus telefones de cadastro continuam os mesmos${(d.telefones || []).length ? ": " + esc(d.telefones.map(foneFmt).join(", ")) : ""}.</span></label><p class="nota">Vamos mandar um e-mail de teste com um código para o e-mail novo, para confirmar que ele é seu. O e-mail confirmado também vale para avisos e notificações importantes.</p>`
      : bloco === "telefones"
      ? `<div id="dd-fones">${htmlFones()}</div>${fones.length < 3 ? `<button type="button" class="dd-add" id="dd-mais">＋ Adicionar outro telefone</button>` : ""}`
      : `${campo("dd-cep", "CEP", cepFmt(a.cep), 'inputmode="numeric" maxlength="9" placeholder="00000-000"')}<p class="nota" id="dd-cep-st"></p>
        ${campo("dd-rua", "Rua", a.rua)}<div class="dd-2">${campo("dd-numero", "Número", a.numero)}${campo("dd-compl", "Complemento", a.complemento)}</div>
        ${campo("dd-bairro", "Bairro", a.bairro)}<div class="dd-2">${campo("dd-cidade", "Cidade", a.cidade)}<div class="campo"><label for="dd-uf">UF</label><select id="dd-uf"><option value=""></option>${UFS.map((u) => `<option${a.uf === u ? " selected" : ""}>${u}</option>`).join("")}</select></div></div>
        <div id="dd-comp-box">${htmlComprov()}</div><div id="dd-par-box"></div>`;
    const titulos = { email: "Alterar e-mail", telefones: "Alterar telefones", endereco: "Alterar endereço" };
    const render = () => corpoPainel(`<div class="an-passo">${titulos[bloco]}</div>${form()}<div id="dd-erro"></div>
      <div class="acoes an-acoes"><button type="button" class="btn sec" id="dd-voltar">Voltar</button><button type="button" class="btn" id="dd-salvar">${bloco === "email" ? "Enviar código" : "Salvar"}</button></div>`, ligar);
    const lerFones = (raiz) => raiz.querySelectorAll(".dd-tel").forEach((el) => { const i = Number(el.getAttribute("data-i")), d = so(el.value); fones[i].ddd = d.slice(0, 2); fones[i].numero = d.slice(2); });
    const dados = (raiz) => {
      if (bloco === "email") return { email: raiz.querySelector("#dd-email").value.trim() };
      if (bloco === "telefones") { lerFones(raiz); return { telefones: fones }; }
      const v = (id) => raiz.querySelector(id).value.trim();
      return { comprovante: comprov ? { base64: comprov.base64 } : null, endereco: { cep: so(v("#dd-cep")), rua: v("#dd-rua"), numero: v("#dd-numero"), complemento: v("#dd-compl"), bairro: v("#dd-bairro"), cidade: v("#dd-cidade"), uf: v("#dd-uf") } };
    };
    const mostraErro = (raiz, m) => { raiz.querySelector("#dd-erro").innerHTML = `<div class="erro">${esc(m)}</div>`; };
    function ligar(raiz) {
      raiz.querySelector("#dd-voltar").onclick = () => dadosVer(d);
      if (bloco === "telefones") {
        raiz.querySelectorAll(".dd-tel").forEach((el) => { el.oninput = () => { el.value = mascara(el.value); }; });
        raiz.querySelectorAll("[data-tipo]").forEach((b) => { b.onclick = () => { lerFones(raiz); fones[Number(b.getAttribute("data-i"))].tipo = b.getAttribute("data-tipo"); render(); }; });
        raiz.querySelectorAll("[data-pri]").forEach((b) => { b.onclick = () => { lerFones(raiz); fones.forEach((p, i) => { p.principal = i === Number(b.getAttribute("data-pri")); }); render(); }; });
        raiz.querySelectorAll("[data-rem]").forEach((b) => { b.onclick = () => { lerFones(raiz); const i = Number(b.getAttribute("data-rem")); const eraPri = fones[i].principal; fones.splice(i, 1); if (eraPri && fones[0]) fones[0].principal = true; render(); }; });
        const mais = raiz.querySelector("#dd-mais"); if (mais) mais.onclick = () => { lerFones(raiz); fones.push({ ddd: "", numero: "", tipo: "Celular", principal: false }); render(); };
      }
      if (bloco === "endereco") {
        const ligarComp = () => raiz.querySelectorAll("#dd-foto, #dd-arq").forEach((inp) => { inp.onchange = async () => {
          const f = inp.files && inp.files[0]; if (!f) return;
          const box = raiz.querySelector("#dd-comp-box");
          box.innerHTML = `<div class="dd-comp"><div class="giro"></div><p class="sub" style="text-align:center">Preparando a foto…</p></div>`;
          try { comprov = { base64: await reduzirArquivo(f), nome: f.type === "application/pdf" ? f.name : "Foto do comprovante pronta" }; raiz.querySelector("#dd-erro").innerHTML = ""; }
          catch (e) { comprov = null; mostraErro(raiz, e.message); }
          box.innerHTML = htmlComprov(); ligarComp();
        }; });
        ligarComp();
        const cep = raiz.querySelector("#dd-cep"), st = raiz.querySelector("#dd-cep-st");
        cep.oninput = async () => {
          cep.value = cepFmt(cep.value);
          if (so(cep.value).length !== 8) return;
          st.textContent = "Buscando o endereço do CEP…";
          try {
            const r = await fetch("https://viacep.com.br/ws/" + so(cep.value) + "/json/");
            const j = await r.json();
            if (j.erro) { st.textContent = "CEP não encontrado. Preencha o endereço."; return; }
            const pos = (id, v) => { if (v) raiz.querySelector(id).value = v; };
            pos("#dd-rua", j.logradouro); pos("#dd-bairro", j.bairro); pos("#dd-cidade", j.localidade); pos("#dd-uf", j.uf);
            st.textContent = "Confira e complete com o número.";
            raiz.querySelector("#dd-numero").focus();
          } catch (e) { st.textContent = "Não consegui buscar o CEP agora. Preencha o endereço."; }
        };
      }
      raiz.querySelector("#dd-salvar").onclick = async (ev) => {
        const b = ev.currentTarget, rot = b.textContent; b.disabled = true; b.textContent = "Enviando…";
        const dd = dados(raiz);
        if (bloco === "endereco" && !dd.comprovante) { b.disabled = false; b.textContent = rot; return mostraErro(raiz, "Tire uma foto do comprovante de endereço para continuar."); }
        const comp = dd.comprovante; delete dd.comprovante;
        // 16/12/2026: troca pelo fluxo registrado (comprovante conferido, código, termo na Clicksign e etapas em Meus pedidos).
        if (!est.previa) {
          try {
            const par = raiz.querySelector("#dd-par");
            const r = await trocaCadastro(d, bloco, dd, comp, { parentesco: par ? par.value.trim() : "", telefonesOk: !!(raiz.querySelector("#dd-telok") || {}).checked });
            if (r && r.parentesco) raiz.querySelector("#dd-par-box").innerHTML = `<div class="campo cad-par"><label for="dd-par">Não tem comprovante no seu nome? Diga o seu parentesco com ${esc(r.titular || "o titular")}</label><input id="dd-par" placeholder="Ex.: mãe, pai, cônjuge, filho"></div>`;
            if (r && r.erro) { b.disabled = false; b.textContent = rot; mostraErro(raiz, r.erro); }
          } catch (e) { b.disabled = false; b.textContent = rot; mostraErro(raiz, e.message); }
          return;
        }
        try {
          const o = await api("cadastro-salvar", Object.assign({ bloco, dados: dd }, comp ? { comprovante: comp } : {}));
          if (o.confirmar) return confirmarEmail(d, dd, o);
          resultadoDados(d, o);
        } catch (e) { b.disabled = false; b.textContent = rot; mostraErro(raiz, e.message); }
      };
    }
    render();
  }
  function confirmarEmail(d, dd, o) {
    corpoPainel(`<div class="an-passo">Confirme o e-mail novo</div>
      <p class="sub">Enviamos um código de 6 dígitos para <b>${esc(o.email)}</b>. Ele vale por 10 minutos.</p>
      <div class="campo"><label for="dd-cod">Código</label><input id="dd-cod" inputmode="numeric" maxlength="6" autocomplete="one-time-code" class="dd-cod"></div><div id="dd-erro"></div>
      <div class="acoes an-acoes"><button type="button" class="btn sec" id="dd-voltar">Voltar</button><button type="button" class="btn" id="dd-ok">Confirmar</button></div>`, (raiz) => {
      const c = raiz.querySelector("#dd-cod"); c.oninput = () => { c.value = so(c.value).slice(0, 6); };
      raiz.querySelector("#dd-voltar").onclick = () => dadosEditar(d, "email");
      raiz.querySelector("#dd-ok").onclick = async (ev) => {
        const b = ev.currentTarget; b.disabled = true; b.textContent = "Confirmando…";
        try { resultadoDados(d, await api("cadastro-salvar", { bloco: "email", dados: dd, codigo: c.value, prova: o.prova })); }
        catch (e) { b.disabled = false; b.textContent = "Confirmar"; raiz.querySelector("#dd-erro").innerHTML = `<div class="erro">${esc(e.message)}</div>`; }
      };
      c.focus();
    });
  }
  /* 16/12/2026: troca de endereço, telefone e e-mail pelo fluxo registrado (api/_lib/cliente-cadastro-bot.js).
     Volta {erro} para mostrar no formulário ou segue para a próxima tela. */
  const FLUXO_DO_BLOCO = { endereco: "endereco", telefones: "telefone", email: "email" };
  const conversaRecente = () => { try { return (lerChat().msgs || []).slice(-30).map((m) => ({ papel: m.papel, texto: m.texto || "" })); } catch (e) { return []; } };
  async function trocaCadastro(d, bloco, dd, comp, extra) {
    const fluxo = FLUXO_DO_BLOCO[bloco], conversa = conversaRecente();
    if (fluxo === "endereco" && !comp) return { erro: "Tire uma foto do comprovante de endereço para continuar." };
    const ini = await api("cad-iniciar", { fluxo, conversa });
    if (!ini.ok) return { erro: ini.motivo || "Não foi possível pedir a troca agora." };
    const pedido = ini.pedido, et = ini.etapa;
    const podeSeguir = et === "pedido" || (fluxo === "endereco" && et === "comprovante");
    if (!podeSeguir) return trocaAndamento(d, bloco, fluxo, pedido, et);
    if (fluxo === "endereco") {
      const o = await api("cad-end-comprovante", { pedido, endereco: dd.endereco, arquivo: { base64: comp.base64 }, parentesco: extra.parentesco || "", conversa });
      if (!o.ok) return o.motivo === "titular" ? { erro: o.texto, parentesco: true, titular: o.titular } : { erro: o.texto || "Não foi possível conferir o comprovante." };
      return trocaCanais(d, pedido, o.texto);
    }
    if (fluxo === "telefone") {
      const o = await api("cad-tel-codigo", { pedido, telefones: dd.telefones, conversa });
      if (!o.ok) return { erro: o.texto || "Não foi possível enviar o código." };
      return trocaCodigo(d, bloco, pedido, "cad-tel-confirmar", `Enviamos um código de 6 dígitos para o seu e-mail <b>${esc(o.enviadoPara)}</b>. Ele vale por ${esc(o.validadeMin)} minutos.`);
    }
    const o = await api("cad-email-teste", { pedido, email: dd.email, telefonesOk: !!extra.telefonesOk, conversa });
    if (!o.ok) return { erro: o.texto || "Não foi possível enviar o e-mail de teste." };
    return trocaCodigo(d, bloco, pedido, "cad-email-confirmar", `Enviamos um <b>e-mail de teste</b> com um código de 6 dígitos para <b>${esc(o.enviadoPara)}</b>. Ele vale por ${esc(o.validadeMin)} minutos. Veja também a caixa de spam.`);
  }
  function trocaFim(texto, ok) {
    est.pedidos = null;
    corpoPainel(`<div class="${ok ? "ok" : "nota"}">${esc(texto)}</div>
      <div class="acoes an-acoes"><button type="button" class="btn" id="cad-ped">Ver em Meus pedidos</button></div>`, (raiz) => { raiz.querySelector("#cad-ped").onclick = painelPedidos; });
  }
  function trocaAndamento(d, bloco, fluxo, pedido, et) {
    corpoPainel(`<div class="nota">Você já tem um pedido desta troca em andamento. Acompanhe as etapas em <b>Meus pedidos</b>.</div><div id="dd-erro"></div>
      <div class="acoes an-acoes"><button type="button" class="btn sec" id="cad-canc">Cancelar e pedir de novo</button><button type="button" class="btn" id="cad-ped">Ver em Meus pedidos</button></div>`, (raiz) => {
      raiz.querySelector("#cad-ped").onclick = painelPedidos;
      raiz.querySelector("#cad-canc").onclick = async (ev) => {
        const b = ev.currentTarget; b.disabled = true;
        try { await api("cad-cancelar", { pedido }); est.pedidos = null; dadosEditar(d, bloco); }
        catch (e) { b.disabled = false; raiz.querySelector("#dd-erro").innerHTML = `<div class="erro">${esc(e.message)}</div>`; }
      };
    });
    return {};
  }
  function trocaCanais(d, pedido, texto) {
    const fones = (d.telefones || []).map(foneFmt).join(", ");
    corpoPainel(`<div class="ok">${esc(texto)}</div>
      <label class="cad-chk"><input type="checkbox" id="cad-em"> <span>Meu e-mail <b>${esc(d.email || "(não cadastrado)")}</b> está certo.</span></label>
      <label class="cad-chk"><input type="checkbox" id="cad-tel"> <span>Meus telefones <b>${esc(fones || "(não cadastrados)")}</b> estão certos.</span></label>
      <div id="dd-erro"></div>
      <div class="acoes an-acoes"><button type="button" class="btn sec" id="cad-mudar">Preciso corrigir</button><button type="button" class="btn" id="cad-ok">Confirmar e receber o termo</button></div>`, (raiz) => {
      const enviar = async (b, emailOk, telefonesOk) => {
        b.disabled = true; const rot = b.textContent; b.textContent = "Enviando…";
        try {
          const o = await api("cad-end-canais", { pedido, emailOk, telefonesOk });
          if (o.ok) return trocaFim(o.texto, true);
          if (o.corrigir) return corpoPainel(`<div class="nota">${esc(o.texto)}</div><div class="acoes an-acoes">${o.corrigir.map((c) => `<button type="button" class="btn" data-cor="${c === "email" ? "email" : "telefones"}">${c === "email" ? "✉️ Alterar e-mail" : "📱 Alterar telefone"}</button>`).join("")}</div>`,
            (r2) => r2.querySelectorAll("[data-cor]").forEach((x) => { x.onclick = () => dadosEditar(d, x.getAttribute("data-cor")); }));
          trocaFim(o.texto, false);
        } catch (e) { b.disabled = false; b.textContent = rot; raiz.querySelector("#dd-erro").innerHTML = `<div class="erro">${esc(e.message)}</div>`; }
      };
      raiz.querySelector("#cad-ok").onclick = (ev) => {
        const em = raiz.querySelector("#cad-em").checked, tel = raiz.querySelector("#cad-tel").checked;
        if (!em || !tel) { raiz.querySelector("#dd-erro").innerHTML = `<div class="erro">Marque as duas confirmações ou toque em "Preciso corrigir".</div>`; return; }
        enviar(ev.currentTarget, true, true);
      };
      raiz.querySelector("#cad-mudar").onclick = (ev) => enviar(ev.currentTarget, raiz.querySelector("#cad-em").checked, raiz.querySelector("#cad-tel").checked);
    });
    return {};
  }
  function trocaCodigo(d, bloco, pedido, acao, texto) {
    corpoPainel(`<div class="an-passo">Digite o código</div><p class="sub">${texto}</p>
      <div class="campo"><label for="dd-cod">Código</label><input id="dd-cod" inputmode="numeric" maxlength="6" autocomplete="one-time-code" class="dd-cod"></div><div id="dd-erro"></div>
      <div class="acoes an-acoes"><button type="button" class="btn sec" id="dd-voltar">Voltar</button><button type="button" class="btn" id="dd-ok">Confirmar</button></div>`, (raiz) => {
      const c = raiz.querySelector("#dd-cod"); c.oninput = () => { c.value = so(c.value).slice(0, 6); };
      raiz.querySelector("#dd-voltar").onclick = () => dadosEditar(d, bloco);
      raiz.querySelector("#dd-ok").onclick = async (ev) => {
        const b = ev.currentTarget; b.disabled = true; b.textContent = "Confirmando…";
        const erro = (m) => { b.disabled = false; b.textContent = "Confirmar"; raiz.querySelector("#dd-erro").innerHTML = `<div class="erro">${esc(m)}</div>`; };
        try {
          const o = await api(acao, { pedido, codigo: c.value, conversa: conversaRecente() });
          if (o.codigoErrado) return erro(o.texto);
          trocaFim(o.texto || "Recebido.", !!o.ok);
        } catch (e) { erro(e.message); }
      };
      c.focus();
    });
    return {};
  }
  /* 13/12/2026: Minha conta › Envios e lembretes. Lista o que está agendado (pausar, retomar, excluir) e cria um novo. */
  async function painelAgenda() {
    painel("Envios automáticos", `<div id="ag-corpo"><div class="giro"></div></div>`);
    let lista = est.agenda || [];
    try { const o = await api("agendamentos"); lista = est.agenda = o.agendamentos || []; est.pushAtivo = !!o.pushAtivo; }
    catch (e) { const c = document.getElementById("ag-corpo"); if (c) c.innerHTML = `<div class="erro">${esc(e.message)}</div>`; return; }
    const corpo = document.getElementById("ag-corpo"); if (!corpo) return;
    const L = ((est.dados && est.dados.contratos) || []).filter((c) => !c.erro && !ehQuitado(c));
    const novo = { tipo: "", modo: "mes", dia: 5, data: "", titulo: L.length === 1 ? String(L[0].titulo) : "", assunto: "", email: true, push: false };
    const temPush = "Notification" in window && "PushManager" in window;
    const OPS = [["boleto", "🧾", "Boleto", "O boleto da próxima parcela no seu e-mail"], ["extrato", "📄", "Extrato", "O extrato do contrato em PDF"]];
    let recem = "";
    // Uma vez: só de hoje até 12 meses (o calendário não volta para meses passados).
    const isoLocal = (d) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
    const hojeIso = isoLocal(new Date()), limIso = isoLocal(new Date(Date.now() + 365 * 864e5));
    const falta = () => !novo.tipo ? "Escolha o que receber" : (L.length > 1 && !novo.titulo) ? "Escolha o contrato"
      : (novo.modo === "data" && !novo.data) ? "Escolha a data" : (novo.modo === "data" && (novo.data < hojeIso || novo.data > limIso)) ? "Escolha uma data de hoje até 12 meses"
      : (!novo.email && !novo.push) ? "Escolha como avisar" : "";
    const resumoBt = () => (novo.modo === "mes" ? "todo dia " + novo.dia : novo.data ? "em " + data(novo.data) : "") + " por " + [novo.email ? "e-mail" : "", novo.push ? "celular" : ""].filter(Boolean).join(" e ");
    const pinta = () => {
      const ativos = lista.filter((a) => a.ativo).length;
      const f = ativos >= 5 ? "Limite de 5 envios ativos" : falta();
      corpo.innerHTML = `${lista.length ? `<div class="grupo">Seus envios</div><div class="ag-lista">${lista.map((a) => `<div class="ag-item${a.ativo ? "" : " pausado"}${a.id === recem ? " novo" : ""}">
          <div class="ag-it-tx"><b>${a.id === recem ? "✓ " : ""}${esc(a.descricao)}</b><small>${a.titulo && loteDe(a.titulo) ? esc(loteDe(a.titulo)) + " · " : ""}${a.ativo ? (a.proximo ? "próximo em " + data(a.proximo) : "") : "pausado"}</small></div>
          <div class="ag-it-bts"><button type="button" class="btn sec" data-agpaus="${esc(a.id)}">${a.ativo ? "Pausar" : "Retomar"}</button><button type="button" class="btn sec ag-del" data-agdel="${esc(a.id)}" aria-label="Excluir">🗑️</button></div></div>`).join("")}</div>` : ""}
        <div class="grupo">Agendar um envio</div>
        <div class="ag-passo"><i>1</i>O que você quer receber</div>
        <div class="ag-ops">${OPS.map(([k, ic, t, d]) => `<button type="button" class="ag-op${novo.tipo === k ? " on" : ""}" data-agt="${k}"><span class="ag-op-ic">${ic}</span><span><b>${t}</b><small>${d}</small></span></button>`).join("")}</div>
        ${novo.tipo && L.length > 1 ? `<div class="campo"><label>Contrato</label><select id="ag-ct"><option value="">Escolha</option>${L.map((c) => `<option value="${esc(c.titulo)}"${String(c.titulo) === novo.titulo ? " selected" : ""}>${esc(loteDe(c.titulo))}</option>`).join("")}</select></div>` : ""}
        <div class="ag-passo"><i>2</i>Quando</div>
        <div class="ag-seg"><button type="button" data-agm="mes" class="${novo.modo === "mes" ? "on" : ""}">Todo mês</button><button type="button" data-agm="data" class="${novo.modo === "data" ? "on" : ""}">Uma vez</button></div>
        ${novo.modo === "mes" ? `<p class="ag-q">Escolha o dia do mês:</p><div class="chips ag-dias">${AG_DIAS.map((d) => `<button type="button" data-agd="${d}" class="${d === novo.dia ? "on" : ""}" aria-label="dia ${d}">${d}</button>`).join("")}</div><small class="ag-nota">Dias de 1 a 28, para o envio chegar em todos os meses.</small>${novo.tipo === "boleto" ? AG_NOTA_BOLETO : ""}`
          : `<div class="campo"><input type="date" id="ag-data" aria-label="Data" min="${hojeIso}" max="${limIso}" value="${esc(novo.data)}"></div>${novo.tipo === "boleto" ? AG_NOTA_BOLETO : ""}`}
        <div class="ag-passo"><i>3</i>Como avisar</div>
        <div class="chips ag-canais"><button type="button" data-agc="email" class="${novo.email ? "on" : ""}">✉️ E-mail</button>${temPush ? `<button type="button" data-agc="push" class="${novo.push ? "on" : ""}">📱 Celular</button>` : ""}</div>
        <button type="button" class="btn lg ag-salvar" id="ag-salvar"${f ? " disabled" : ""}>${f ? esc(f) : "Agendar · " + esc(resumoBt())}</button>`;
      const atualizaBt = () => { ler(); const bt = corpo.querySelector("#ag-salvar"), ff = ativos >= 5 ? "Limite de 5 envios ativos" : falta(); bt.disabled = !!ff; bt.textContent = ff || "Agendar · " + resumoBt(); };
      ["#ag-ass", "#ag-data", "#ag-ct"].forEach((q) => { const x = corpo.querySelector(q); if (x) x.oninput = x.onchange = atualizaBt; });
      corpo.querySelectorAll("[data-agd]").forEach((b) => { b.onclick = () => { ler(); novo.dia = Number(b.getAttribute("data-agd")); pinta(); }; });
      corpo.querySelectorAll("[data-agc]").forEach((b) => { b.onclick = () => { ler(); const k = b.getAttribute("data-agc"); novo[k] = !novo[k]; pinta(); }; });
      const ler = () => {
        const ct = corpo.querySelector("#ag-ct"); if (ct) novo.titulo = ct.value;
        const as = corpo.querySelector("#ag-ass"); if (as) novo.assunto = as.value;
        const dt = corpo.querySelector("#ag-data"); if (dt) novo.data = dt.value;
      };
      corpo.querySelectorAll("[data-agt]").forEach((b) => { b.onclick = () => { ler(); novo.tipo = b.getAttribute("data-agt"); pinta(); }; });
      corpo.querySelectorAll("[data-agm]").forEach((b) => { b.onclick = () => { ler(); novo.modo = b.getAttribute("data-agm"); pinta(); }; });
      corpo.querySelectorAll("[data-agpaus]").forEach((b) => { b.onclick = async () => {
        const id = b.getAttribute("data-agpaus"), a = lista.find((x) => x.id === id); b.disabled = true;
        try { lista = est.agenda = (await api("agendamento-pausar", { id, ativo: !a.ativo })).agendamentos || []; ler(); pinta(); } catch (e) { b.disabled = false; alert(e.message); }
      }; });
      corpo.querySelectorAll("[data-agdel]").forEach((b) => { b.onclick = async () => {
        if (!confirm("Excluir este envio?")) return; b.disabled = true;
        try { lista = est.agenda = (await api("agendamento-excluir", { id: b.getAttribute("data-agdel") })).agendamentos || []; ler(); pinta(); } catch (e) { b.disabled = false; alert(e.message); }
      }; });
      corpo.querySelector("#ag-salvar").onclick = async (ev) => {
        ler(); const bt = ev.currentTarget;
        if (est.previa) return alert("Na visão da equipe dá só para ver. O agendamento é feito pelo próprio cliente.");
        bt.disabled = true; bt.textContent = "Agendando…";
        try {
          if (novo.push) await ativarPush();
          const o = await api("agendar", { tipo: novo.tipo, titulo: novo.titulo, dia: novo.modo === "mes" ? novo.dia : 0, data: novo.modo === "data" ? novo.data : "", assunto: novo.assunto, email: novo.email, push: novo.push });
          const antes = new Set(lista.map((a) => a.id));
          lista = est.agenda = o.agendamentos || [];
          const n = lista.find((a) => !antes.has(a.id)); recem = n ? n.id : "";
          if (n) lista = [n].concat(lista.filter((a) => a !== n));
          Object.assign(novo, { tipo: "", modo: "mes", dia: 5, data: "", assunto: "", email: true, push: false }); pinta();
          const pr = corpo.querySelector(".ag-item.novo"); if (pr && pr.scrollIntoView) pr.scrollIntoView({ block: "center", behavior: "smooth" });
        } catch (e) { bt.disabled = false; bt.textContent = "Agendar · " + resumoBt(); alert(e.message); }
      };
    };
    pinta();
  }
  function painelCanais() { painel("Canais de atendimento", CANAIS, escritorio); }

  /* ---------------- voz no assistente (11/12/2026) ----------------
     O cliente toca no microfone e fala; o reconhecimento de voz do próprio celular (pt-BR) vira texto, que vai ao
     assistente com voz: true (o servidor avisa a IA que pode haver erro de transcrição e pede resposta boa de ouvir).
     A resposta é lida em voz alta pela síntese de voz do aparelho; toda resposta tem o botão "Ouvir". Sem custo e sem
     chave: tudo roda no celular. Onde o navegador não tem reconhecimento de voz, o microfone não aparece. */
  const Reconhecimento = window.SpeechRecognition || window.webkitSpeechRecognition || null;
  const temFala = () => typeof window.speechSynthesis !== "undefined" && typeof window.SpeechSynthesisUtterance !== "undefined";
  let falandoIdx = null, aoMudarFala = null;
  function vozPortugues() {
    if (!temFala()) return null;
    const vs = speechSynthesis.getVoices().filter((v) => /^pt(-|_)?BR/i.test(v.lang) || /portugu[eê]s.*brasil/i.test(v.name));
    const todas = vs.length ? vs : speechSynthesis.getVoices().filter((v) => /^pt/i.test(v.lang));
    return todas.find((v) => /natural|neural|premium|enhanced|luciana|francisca|google/i.test(v.name)) || todas[0] || null;
  }
  if (temFala()) { try { speechSynthesis.getVoices(); speechSynthesis.onvoiceschanged = () => speechSynthesis.getVoices(); } catch (e) {} }
  // Texto para ouvir: sem emojis, negrito, links e símbolos que a voz lê errado.
  function textoParaFala(t) {
    // 13/12/2026 (Z67): valores em reais falados exatos (fala-numeros.js).
    return (window.FalaNumeros ? window.FalaNumeros.falaExata(String(t || "")) : String(t || ""))
      .replace(/https?:\/\/\S+/g, "")
      .replace(/\*\*([^*]+)\*\*/g, "$1")
      .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}]/gu, "")
      .replace(/(\d)ª/g, "$1ª ").replace(/\bnº\s*/gi, "número ")
      .replace(/[•·]/g, ", ").replace(/\s*\n+\s*/g, ". ").replace(/\.\s*\./g, ".").replace(/\s{2,}/g, " ").trim();
  }
  /* 11/12/2026: voz humana pela Azure (servidor: acao "voz"). Sem chave na Vercel ou com erro, usa a voz do celular.
     O mesmo <audio> é usado sempre: destravado no toque (iPhone), ele pode tocar depois da resposta chegar. */
  let player = null, vozNuvem = null, pedidoFala = 0;
  const audiosFala = new Map();
  function silencioWav() {
    const n = 800, b = new Uint8Array(44 + n), v = new DataView(b.buffer), w = (o, t) => { for (let k = 0; k < t.length; k++) b[o + k] = t.charCodeAt(k); };
    w(0, "RIFF"); v.setUint32(4, 36 + n, true); w(8, "WAVEfmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, 8000, true); v.setUint32(28, 8000, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true); w(36, "data"); v.setUint32(40, n, true); b.fill(128, 44);
    let bin = ""; b.forEach((x) => { bin += String.fromCharCode(x); }); return "data:audio/wav;base64," + btoa(bin);
  }
  function destravarAudio() {
    try {
      if (!player) { player = new Audio(); player.preload = "auto"; }
      if (player.paused) { player.src = silencioWav(); const p = player.play(); if (p && p.catch) p.catch(() => {}); }
    } catch (e) {}
  }
  function pararFala() {
    pedidoFala++;
    if (player) { try { player.pause(); } catch (e) {} }
    if (temFala()) { try { speechSynthesis.cancel(); } catch (e) {} }
    if (falandoIdx !== null) { falandoIdx = null; if (aoMudarFala) aoMudarFala(); }
  }
  // 12/12/2026: a resposta falada aparece junto com o áudio: o áudio é preparado antes de mostrar o texto.
  async function prepararAudio(texto) {
    if (vozNuvem === false) return;
    try {
      const limpo = textoParaFala(texto); if (audiosFala.get(limpo)) return;
      const o = await api("voz", { texto: limpo });
      if (o.indisponivel || !o.audio) { vozNuvem = false; return; }
      const bin = atob(o.audio), buf = new Uint8Array(bin.length);
      for (let k = 0; k < bin.length; k++) buf[k] = bin.charCodeAt(k);
      audiosFala.set(limpo, URL.createObjectURL(new Blob([buf], { type: o.tipo || "audio/mpeg" })));
    } catch (e) { /* toca pelo caminho normal */ }
  }
  async function falar(texto, idx) {
    pararFala();
    const meu = ++pedidoFala;
    falandoIdx = idx; if (aoMudarFala) aoMudarFala();
    if (vozNuvem !== false) {
      try {
        const limpo = textoParaFala(texto);
        let url = audiosFala.get(limpo);
        if (!url) {
          const o = await api("voz", { texto: limpo });
          if (o.indisponivel || !o.audio) { vozNuvem = false; throw new Error("sem voz na nuvem"); }
          const bin = atob(o.audio), buf = new Uint8Array(bin.length);
          for (let k = 0; k < bin.length; k++) buf[k] = bin.charCodeAt(k);
          url = URL.createObjectURL(new Blob([buf], { type: o.tipo || "audio/mpeg" }));
          audiosFala.set(limpo, url);
        }
        if (meu !== pedidoFala) return;
        if (!player) player = new Audio();
        player.onended = player.onerror = () => { if (falandoIdx === idx && meu === pedidoFala) { falandoIdx = null; if (aoMudarFala) aoMudarFala(); } };
        player.src = url;
        await player.play();
        vozNuvem = true;
        return;
      } catch (e) {
        if (meu !== pedidoFala) return;
      }
    }
    falarCelular(texto, idx, meu);
  }
  // Voz do próprio celular, em frases curtas (o Chrome corta falas longas no meio).
  function falarCelular(texto, idx, meu) {
    if (!temFala() || meu !== pedidoFala) { if (falandoIdx === idx) { falandoIdx = null; if (aoMudarFala) aoMudarFala(); } return; }
    try { speechSynthesis.cancel(); } catch (e) {}
    const frases = (textoParaFala(texto).match(/[^.!?]+[.!?]*/g) || []).map((x) => x.trim()).filter(Boolean);
    if (!frases.length) return;
    const voz = vozPortugues();
    frases.forEach((f, k) => {
      const u = new SpeechSynthesisUtterance(f);
      u.lang = "pt-BR"; if (voz) u.voice = voz; u.rate = 1.05;
      if (k === frases.length - 1) u.onend = u.onerror = () => { if (falandoIdx === idx && meu === pedidoFala) { falandoIdx = null; if (aoMudarFala) aoMudarFala(); } };
      speechSynthesis.speak(u);
    });
  }
  /* 11/12/2026: a fala do cliente vai até 1 minuto. O botão mostra o tempo que falta e, aos 60 s, para sozinho
     (o que foi dito até ali é enviado). Devolve a função que desliga o relógio. */
  // 15/12/2026: o reconhecimento do celular parou de devolver texto em alguns aparelhos ("falo e nada volta").
  // Agora o app grava (WAV 16 kHz) e o Integra transcreve pela Azure (/api/cliente, acao transcrever); o áudio não fica guardado.
  const podeGravarCli = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && (window.AudioContext || window.webkitAudioContext));
  const temMicCli = podeGravarCli || !!Reconhecimento;
  function wavCli(pedacos, taxa, maxS) {
    const total = pedacos.reduce((t, p) => t + p.length, 0);
    const bruto = new Float32Array(total); let o = 0; pedacos.forEach((p) => { bruto.set(p, o); o += p.length; });
    const alvo = 16000, passo = taxa / alvo;
    const n = Math.min(Math.floor(bruto.length / passo), alvo * maxS);
    const buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
    const str = (i, t) => { for (let k = 0; k < t.length; k++) v.setUint8(i + k, t.charCodeAt(k)); };
    str(0, "RIFF"); v.setUint32(4, 36 + n * 2, true); str(8, "WAVE"); str(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, alvo, true); v.setUint32(28, alvo * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, "data"); v.setUint32(40, n * 2, true);
    for (let i = 0; i < n; i++) {
      const a = Math.floor(i * passo), b = Math.max(a + 1, Math.floor((i + 1) * passo)); let sm = 0; for (let k = a; k < b && k < bruto.length; k++) sm += bruto[k];
      const x = Math.max(-1, Math.min(1, sm / (b - a)));
      v.setInt16(44 + i * 2, x < 0 ? x * 0x8000 : x * 0x7fff, true);
    }
    return new Uint8Array(buf);
  }
  function b64Cli(bytes) { let b = ""; for (let i = 0; i < bytes.length; i += 0x8000) b += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(b); }
  /** Grava até CONF.voz.maxAudioSeg. Devolve { stop() } (para o relógio) e chama aoTexto(texto) ou aoErro(msg). */
  async function gravarCli(aoTexto, aoErro, aoTranscrever) {
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } }); }
    catch (e) { aoErro("Para falar com o assistente, permita o uso do microfone para este app nas configurações do celular."); return null; }
    const AC = window.AudioContext || window.webkitAudioContext;
    const ctx = new AC(), fonte = ctx.createMediaStreamSource(stream), proc = ctx.createScriptProcessor(4096, 1, 1), pedacos = [];
    proc.onaudioprocess = (ev) => { pedacos.push(new Float32Array(ev.inputBuffer.getChannelData(0))); };
    fonte.connect(proc); proc.connect(ctx.destination);
    let parado = false;
    return { stop: async () => {
      if (parado) return; parado = true;
      try { proc.disconnect(); fonte.disconnect(); } catch (e) {}
      stream.getTracks().forEach((t) => t.stop());
      const taxa = ctx.sampleRate; ctx.close().catch(() => {});
      if (aoTranscrever) aoTranscrever();
      try {
        const o = await api("transcrever", { audio: "data:audio/wav;base64," + b64Cli(wavCli(pedacos, taxa, Math.min(60, CONF.voz.maxAudioSeg || 60))) });
        aoTexto(String((o && o.texto) || "").trim());
      } catch (e) { aoErro((e && e.message) || "Não foi possível transcrever agora. Escreva a sua mensagem."); }
    } };
  }
  function limitarFala(rec, bt) {
    const MAX_FALA_S = CONF.voz.maxAudioSeg; // 11/12/2026: das Configurações gerais do app
    const ini = Date.now();
    const mostrar = () => { const f = Math.max(0, MAX_FALA_S - Math.floor((Date.now() - ini) / 1000)); bt.textContent = "⏹ " + Math.floor(f / 60) + ":" + String(f % 60).padStart(2, "0"); };
    mostrar();
    const t = setInterval(() => { mostrar(); if (Date.now() - ini >= MAX_FALA_S * 1000) { clearInterval(t); try { rec.stop(); } catch (e) {} } }, 250);
    return () => clearInterval(t);
  }
  // No iPhone a fala só sai depois de um toque: o toque no microfone "destrava" a síntese.
  function destravarFala() { destravarAudio(); if (!temFala()) return; try { const u = new SpeechSynthesisUtterance(" "); u.volume = 0; speechSynthesis.speak(u); } catch (e) {} }

  /* ---------------- assistente (10/12/2026) ----------------
     Conversa com o assistente de IA da Moura Leite (servidor: acao "chat"). Ele só lê os dados do cliente; o que muda
     algo (gerar boleto de vencidas, antecipar, abrir atendimento) aparece como botão e quem confirma é o cliente. */
  const CHAT_CHAVE = "ml-cliente-chat";
  const PERGUNTA_VOLTA = {
    antecipar: "Conseguiu simular? Se ficou alguma dúvida ou não deu certo, me conte. Precisa de mais alguma coisa?",
    boletos_vencidos: "Conseguiu gerar o boleto? Se não deu certo, me conte. Precisa de mais alguma coisa?",
    cessao: "Conseguiu enviar o pedido de transferência? Se ficou alguma dúvida, me conte. Precisa de mais alguma coisa?",
    vencimento: "Deu certo a troca do vencimento? Se ficou alguma dúvida, me conte. Precisa de mais alguma coisa?",
    canais: "Encontrou o contato que precisava? Posso ajudar em mais alguma coisa?",
    informe: "Conseguiu baixar o informe? Posso ajudar em mais alguma coisa?",
    dados: "Conseguiu atualizar os seus dados? Obrigado por manter o cadastro em dia! 💚 Posso ajudar em mais alguma coisa?",
    outro: "Conseguiu o que precisava? Posso ajudar em mais alguma coisa?"
  };
  const SUGESTOES = ["🧾 2ª via do boleto", "📄 Extrato", "💰 Quanto falta para quitar?", "🏡 Realize seu sonho da casa própria", "⏰ Tenho parcela vencida?", "📈 Reajuste da parcela", "📅 Trocar vencimento", "🔁 Transferir titularidade", "🤝 Renegociar dívida"];
  /* 11/12/2026: atalhos do assistente. Todos com ícone; aparecem os 5 mais pedidos e o resto em "Mais assuntos".
     Começa com 2ª via, extrato, quitar, sonho da casa própria e parcela vencida (bônus de partida); cada toque conta no
     servidor (acao "chat-atalho") e a ordem passa a seguir os mais pedidos dos últimos 90 dias (uso em "chat-assuntos"). */
  const ATALHOS = [
    { k: "boleto", t: "🧾 2ª via do boleto", msg: "2ª via do boleto" },
    { k: "extrato", t: "📄 Extrato" },
    { k: "quitar", t: "💰 Quanto falta para quitar?", msg: "Quanto falta para quitar?" },
    { k: "sonho", t: "🏡 Realize seu sonho da casa própria" },
    { k: "vencida", t: "⏰ Tenho parcela vencida?", msg: "Tenho parcela vencida?" },
    { k: "reajuste", t: "📈 Reajuste da parcela" },
    { k: "vencimento", t: "📅 Trocar vencimento" },
    { k: "cessao", t: "🔁 Transferir titularidade" },
    { k: "reneg", t: "🤝 Renegociar dívida" }
  ];
  const ATALHOS_TOPO = 5;
  const BONUS_PARTIDA = 15;
  const SUG_EXT = "📄 Extrato";
  const SUG_VENC = "📅 Trocar vencimento";
  const SUG_CESSAO = "🔁 Transferir titularidade";
  const SUG_REAJ = "📈 Reajuste da parcela";
  const SUG_RENEG = "🤝 Renegociar dívida";
  /* 11/12/2026: "Realize seu sonho da casa própria" (card da home e sugestão do chat).
     - Com parcela vencida: primeiro regularizar o débito com a Moura Leite (botões de renegociação).
     - Em dia: o assistente entra no modo "financiamento" (servidor: cliente-ia.js, ROTEIRO_FIN), recebe com entusiasmo,
       colhe os dados uma pergunta por vez e prepara "Falar com nosso time" (pedido com o resumo + WhatsApp da central).
     - Sem lote em aberto (tudo quitado), o card e a sugestão não aparecem. */
  const SUG_FIN = "🏡 Realize seu sonho da casa própria";
  const ASSUNTO_FIN = "Financiamento da casa própria";
  const temLoteAberto = () => ((est.dados && est.dados.contratos) || []).some((c) => !c.erro && !ehQuitado(c) && semConstrucao(c));
  function msgsSonho(C) {
    const L = ((est.dados && est.dados.contratos) || []).filter((c) => !c.erro && !ehQuitado(c) && semConstrucao(c));
    const atr = L.filter((c) => (c.vencidas || []).length);
    C.msgs.push({ papel: "user", texto: "Quero realizar o sonho da casa própria" });
    if (atr.length) {
      C.modo = null;
      C.msgs.push({ papel: "assistant", texto: "Que bom que você quer construir a sua casa! 🏡 Para seguirmos com o financiamento, primeiro precisamos regularizar o seu débito com a Moura Leite. Vamos resolver isso agora? Toque abaixo para ver as propostas liberadas para você.",
        acoes: atr.map((c) => ({ tipo: "reneg", titulo: c.titulo, lote: atr.length > 1 ? (c.unidades || []).join(", ") || "título " + c.titulo : "" })) });
      return;
    }
    C.modo = "financiamento";
    const nome = primeiro(est.nome);
    C.msgs.push({ papel: "assistant", texto: "Vamos juntos construir esse sonho! 🏡✨ " + (nome ? nome + ", que" : "Que") + " alegria saber que você quer construir a sua casa. Vou te fazer algumas perguntas rápidas para o nosso time preparar o melhor caminho para você.\n\nPara começar: você já fez alguma simulação de financiamento em um correspondente bancário ou banco?", acoes: [], sugestoes: ["Sim, já fiz uma simulação", "Ainda não fiz", "Não sei como fazer"] });
  }
  function iniciarSonho() {
    const C = lerChat();
    msgsSonho(C); guardarChat(C);
    painelChat();
  }
  /* 11/12/2026: conversa parada. Sem interação pelo tempo configurado (10 min), o assistente encerra o atendimento,
     avisa antes ("Ainda está por aí?") e manda a notificação do app. O cliente pode chamar de novo quando quiser. */
  const inativoMs = () => CONF.tempos.chatInativoMin * 60000;
  const chatVencido = (o) => !!(o && o.msgs && o.msgs.length && o.ultimo && Date.now() - o.ultimo >= inativoMs());
  const MSG_ENCERRADO = "Encerrei este atendimento por falta de interação. Se precisar, é só escrever aqui ou tocar no balão de novo. 💚";
  let chatAberto = null; // painel do chat aberto: { conferir() }
  /* 11/12/2026: conversas anteriores. Ao encerrar (Finalizar ou inatividade), a conversa fica guardada neste aparelho
     (as 10 últimas, por 90 dias), separada por cliente (títulos dos contratos). O cliente pode reler e continuar de onde
     parou: as mensagens voltam para o chat e vão no histórico da próxima pergunta, sem precisar explicar tudo de novo. */
  const chaveAnt = () => "ml-cliente-chats-" + (est.sim || est.previa ? "sim-" : "") + ((((est.dados && est.dados.contratos) || []).map((c) => String(c.titulo || "")).filter(Boolean).sort().join("-")) || "x");
  function chatsAnteriores() {
    try { const L = JSON.parse(localStorage.getItem(chaveAnt()) || "[]"); const lim = Date.now() - 90 * 864e5; return Array.isArray(L) ? L.filter((x) => x && x.em > lim && Array.isArray(x.msgs)) : []; } catch (e) { return []; }
  }
  const gravarAnteriores = (L) => { try { localStorage.setItem(chaveAnt(), JSON.stringify(L.slice(0, 10))); } catch (e) {} };
  function arquivarChat(msgs) {
    const m = (msgs || []).filter((x) => x && !x.erro && !x.aviso && x.texto && !x.retomada).map((x) => ({ papel: x.papel === "user" ? "user" : "assistant", texto: String(x.texto).slice(0, 1500) }));
    const p = m.find((x) => x.papel === "user"); if (!p) return;
    gravarAnteriores([{ id: Date.now().toString(36), em: Date.now(), titulo: p.texto.slice(0, 80), msgs: m.slice(-40) }].concat(chatsAnteriores()));
  }
  function lerChat() {
    try {
      const o = JSON.parse(sessionStorage.getItem(CHAT_CHAVE) || "null");
      if (o && o.dia === new Date().toDateString() && Array.isArray(o.msgs)) {
        if (!chatVencido(o)) return o;
        arquivarChat(o.msgs);
        est.chatEncerrado = true; sessionStorage.removeItem(CHAT_CHAVE);
        return { dia: o.dia, msgs: [], restantes: o.restantes, modo: null };
      }
    } catch (e) {}
    return { dia: new Date().toDateString(), msgs: [], restantes: null, modo: null };
  }
  function guardarChat(c) { try { sessionStorage.setItem(CHAT_CHAVE, JSON.stringify({ dia: c.dia, msgs: c.msgs.slice(-40), restantes: c.restantes, modo: c.modo || null, ultimo: c.ultimo || Date.now(), avisado: !!c.avisado })); } catch (e) {} }
  const tocar = (c) => { c.ultimo = Date.now(); c.avisado = false; };
  function avisarEncerramento() {
    if (!CONF.tempos.notificarEncerramento || est.previa) return;
    notificar("Atendimento encerrado", CONF.tempos.textoNotificacao, "chat-inativo");
  }
  // Chamado pelo relógio de 15 s do app.
  function verChatParado() {
    if (!est.token) return;
    if (chatAberto) return chatAberto.conferir();
    let o = null; try { o = JSON.parse(sessionStorage.getItem(CHAT_CHAVE) || "null"); } catch (e) {}
    if (!chatVencido(o)) return;
    arquivarChat(o.msgs);
    try { sessionStorage.removeItem(CHAT_CHAVE); } catch (e) {}
    est.chatEncerrado = true; est.voltarChat = null;
    avisarEncerramento();
  }
  const ctDe = (t) => ((est.dados && est.dados.contratos) || []).find((c) => String(c.titulo) === String(t)) || ((est.dados && est.dados.contratos) || [])[0];
  /* 13/12/2026: envios automáticos e lembretes (api/_lib/cliente-agenda.js). O cartão aparece pelo assistente
     (ferramenta agendar_envio) ou como oferta depois do 3º pedido do mesmo assunto; nada é gravado sem o toque. */
  // 13/12/2026: qualquer dia de 1 a 28 (vale em todos os meses), numa grade de calendário.
  const AG_DIAS = Array.from({ length: 28 }, (_, i) => i + 1);
  // Boleto (14/12): é gerado no 1º dia útil do mês e só pode ser enviado depois dele (o servidor ajusta a data).
  const AG_NOTA_BOLETO = `<small class="ag-nota ag-nota-bol">O boleto é gerado no 1º dia útil do mês. Se o dia escolhido cair até ele, o envio vai no dia útil seguinte (ex.: dia 1 num sábado → 1º dia útil na segunda, dia 3 → envio no dia 4).</small>`;
  const agTitulo = (a) => a.tipoEnvio === "lembrete" ? "⏰ Lembrete: " + (a.assunto || "") : a.tipoEnvio === "extrato" ? "📄 Extrato por e-mail" : "🧾 Boleto por e-mail";
  const loteDe = (t) => { const c = ((est.dados && est.dados.contratos) || []).find((x) => String(x.titulo) === String(t)); return c ? ((c.empreendimento || "Contrato") + (c.unidades && c.unidades.length ? " · " + c.unidades.join(", ") : "")) : ""; };
  const podePush = () => "Notification" in window && "PushManager" in window && est.pushAtivo && !est.previa;
  function htmlAgendar(a, i, j) {
    if (a.feito) return `<div class="ok">✓ Agendado: ${esc(a.desc || agTitulo(a))}. Muda ou para em Minha conta › Envios automáticos.</div>`;
    if (a.recusado) return "";
    const k = i + "|" + j;
    const quando = a.data ? `<p class="ag-q">Em <b>${data(a.data)}</b></p>`
      : `<p class="ag-q">${a.tipoEnvio === "lembrete" ? "Todo mês, no dia:" : "Todo mês, no dia:"}</p><div class="chips ag-dias">${AG_DIAS.concat(a.dia && !AG_DIAS.includes(a.dia) ? [a.dia] : []).sort((x, y) => x - y).map((d) => `<button type="button" data-agdia="${k}|${d}" class="${a.dia === d ? "on" : ""}">${d}</button>`).join("")}</div>${a.tipoEnvio === "boleto" ? AG_NOTA_BOLETO : ""}`;
    return `<div class="ag-card"><b>${esc(agTitulo(a))}</b>${a.titulo && loteDe(a.titulo) ? `<small>${esc(loteDe(a.titulo))}</small>` : ""}
      ${quando}
      ${podePush() ? `<label class="ag-push"><input type="checkbox" data-agpush="${k}"${a.push ? " checked" : ""}> Avisar também no celular</label>` : ""}
      <div class="ag-bts"><button type="button" class="btn" data-agok="${k}"${a.data || a.dia ? "" : " disabled"}>✓ Quero receber</button><button type="button" class="btn sec" data-agnao="${k}">Agora não</button></div></div>`;
  }
  // Push no celular: permissão + inscrição (chave pública do servidor). Sem as chaves VAPID, só a permissão local.
  function chaveB64(b64) { const p = "=".repeat((4 - (b64.length % 4)) % 4); const r = atob((b64 + p).replace(/-/g, "+").replace(/_/g, "/")); return Uint8Array.from(r, (c) => c.charCodeAt(0)); }
  async function ativarPush() {
    if (!("Notification" in window) || est.previa) return false;
    try { await registrarSw(); if (Notification.permission === "default") await Notification.requestPermission(); } catch (e) {}
    if (Notification.permission !== "granted") return false;
    try {
      const k = await api("push-chave");
      if (!k.ativo || !k.chave || !("PushManager" in window)) return true;
      const reg = await registrarSw(); if (!reg || !reg.pushManager) return true;
      const sub = (await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: chaveB64(k.chave) });
      await api("push-inscrever", { sub: sub.toJSON(), aparelho: navigator.userAgent.slice(0, 120) });
    } catch (e) { /* segue só com o e-mail */ }
    return true;
  }
  // 12/12/2026: situação do contrato em uma mensagem curta, para depois do extrato.
  async function situacaoNoChat(c) {
    const lote = nomeLote(c);
    if (ehQuitado(c)) return { papel: "assistant", texto: "✅ Este contrato (" + lote + ") está **quitado**: não há nenhuma parcela em aberto.", acoes: [] };
    const venc = c.vencidas || [];
    if (venc.length) {
      const tot = venc.reduce((t, p) => t + (p.valor || 0) + (p.multa || 0) + (p.juros || 0), 0);
      const cab = "⚠️ Este contrato (" + lote + ") tem **" + venc.length + (venc.length === 1 ? " parcela vencida" : " parcelas vencidas") + "**, " + brl(tot) + " com juros e multa.";
      if (c.juridico) return { papel: "assistant", texto: cab + " Ele está com o nosso jurídico, então o boleto é feito pela nossa central.", acoes: [{ tipo: "canais" }] };
      if (c.boletoAberto) {
        try { const o = await api("boleto", { titulo: c.titulo, parcela: c.boletoAberto.parcelas[0], parcelas: c.boletoAberto.parcelas, dias: 1 });
          return { papel: "assistant", texto: cab + " Você já tem um boleto delas, com vencimento em " + data(c.boletoAberto.vencimento) + ". Aqui está a 2ª via:", acoes: [Object.assign({ tipo: "boleto" }, o, { titulo: c.titulo })] };
        } catch (e) { return { papel: "assistant", texto: cab + " Você já tem um boleto delas, com vencimento em " + data(c.boletoAberto.vencimento) + ".", acoes: [{ tipo: "boletos_vencidos", titulo: c.titulo }] }; }
      }
      const regra = c.regra || { min: 1, prazo: 2 };
      const dias = (c.diasUteis || []).slice(0, regra.prazo || 2);
      if (!dias.length) return { papel: "assistant", texto: cab, acoes: [{ tipo: "boletos_vencidos", titulo: c.titulo }] };
      const ids = venc.map((p) => p.id);
      return { papel: "assistant", texto: cab + " Para qual dia você quer o boleto" + (venc.length > 1 ? " de todas elas" : "") + "?",
        acoes: dias.map((d, k) => ({ tipo: "bol_dia", titulo: c.titulo, dia: k, k, parcelas: ids, rot: (d === new Date(Date.now() - 3 * 36e5).toISOString().slice(0, 10) ? "Hoje, " : "") + diaSem(d) + " " + data(d).slice(0, 5) }))
          .concat(venc.length > 1 ? [{ tipo: "boletos_vencidos", titulo: c.titulo }] : []) };
    }
    const prox = (c.aVencer || [])[0];
    if (!prox) return null;
    const cab = "📅 Este contrato (" + lote + ") está **em dia**. A próxima parcela, de " + brl(prox.valor) + ", vence em **" + data(prox.venc) + "**.";
    const bol = (c.boletos || []).find((x) => String(x.id) === String(prox.id) || x.venc === prox.venc);
    if (bol) {
      try { const o = await api("boleto", { titulo: c.titulo, parcela: bol.id });
        return { papel: "assistant", texto: cab + " O boleto já está emitido; aqui está a 2ª via:", acoes: [Object.assign({ tipo: "boleto" }, o, { titulo: c.titulo })] };
      } catch (e) { return { papel: "assistant", texto: cab + " O boleto já está emitido.", acoes: [{ tipo: "boletos_vencidos", titulo: c.titulo }] }; }
    }
    const pode = (c.semBoleto || []).find((x) => String(x.id) === String(prox.id));
    if (pode && !c.aVencerBloqueado) return { papel: "assistant", texto: cab + " O boleto dela ainda não foi emitido. Quer que eu gere agora?", acoes: [{ tipo: "bol_av", titulo: c.titulo, parcela: prox.id, venc: prox.venc }] };
    return { papel: "assistant", texto: cab + " O boleto dela ainda não foi emitido; ele fica disponível perto do vencimento.", acoes: [] };
  }
  function htmlAcao(a, i, j) {
    const b = (txt, cls) => `<button type="button" class="btn ${cls || "sec"} ch-ac" data-chac="${i}|${j}">${txt}</button>`;
    if (a.tipo === "boleto") return b("📄 Abrir boleto" + (a.vencimento ? " · vence " + data(a.vencimento) : ""), "") + htmlSenhaBoleto();
    if (a.tipo === "boletos_vencidos") return b("Gerar boleto das vencidas", "");
    if (a.tipo === "antecipar") return b("Antecipar ou quitar");
    if (a.tipo === "documentos") return b("📂 Ver documentos do contrato" + (a.lote ? " · " + esc(a.lote) : ""), "");
    if (a.tipo === "extrato") return b("📄 Baixar extrato" + (a.lote ? " · " + esc(a.lote) : ""), "");
    if (a.tipo === "bol_dia") return b("📅 " + esc(a.rot), a.k === 0 ? "" : "sec");
    if (a.tipo === "bol_av") return b("📄 Gerar o boleto · vence " + data(a.venc), "");
    if (a.tipo === "canais") return b("📞 Canais de atendimento");
    if (a.tipo === "informe") return b("📑 Informe de rendimentos");
    if (a.tipo === "cessao") return b("🔁 Transferir titularidade" + (a.lote ? " · " + esc(a.lote) : ""), "");
    if (a.tipo === "vencimento") return b("📅 Trocar vencimento" + (a.lote ? " · " + esc(a.lote) : ""), "");
    // 13/12/2026 (Z64): documento padrão gerado pelo assistente (Documentos padrões › Pelo assistente do app).
    if (a.tipo === "docpadrao") return htmlDocPadrao(a, i, j, b);
    // 13/12/2026: pergunta "Conseguiu…?" com Sim (finaliza o atendimento) e Não (o assistente ajuda).
    if (a.tipo === "fim_sim") return b("👍 Sim", "");
    if (a.tipo === "fim_nao") return b("Não");
    if (a.tipo === "fim_ok") return b("Não, obrigado. Pode finalizar", "sec");
    if (a.tipo === "agendar") return htmlAgendar(a, i, j);
    if (a.tipo === "dados_ok") return a.feito ? `<div class="ok">✓ Dados confirmados</div>` : b("✓ Está tudo certo", "");
    if (a.tipo === "dados_mudou") return b("✏️ Mudou algo");
    if (a.tipo === "cadastro_fluxo") return b({ email: "✉️ Trocar o e-mail", telefone: "📱 Trocar telefone", endereco: "🏠 Trocar o endereço" }[a.fluxo] || "✏️ Trocar dados", "");
    if (a.tipo === "dados_bloco") return b({ email: "✉️ E-mail", telefones: "📱 Telefone", endereco: "🏠 Endereço" }[a.bloco] || "Alterar");
    if (a.tipo === "reneg") return b("🤝 Ver propostas" + (a.lote ? " · " + esc(a.lote) : ""), "");
    if (a.simulado) return `<div class="ok">🧪 Simulação: num atendimento de verdade, isto iria para a central com o resumo${a.complemento ? " e o complemento" : ""}. Veja nos bastidores do Integra.</div>`;
    if (a.tipo === "financiamento_time") return a.feito
      ? `<div class="ok">Enviado para o nosso time${a.protocolo ? " · protocolo <b>" + esc(a.protocolo) + "</b>" : ""}.${a.wa ? ` <a href="${esc(a.wa)}" target="_blank" rel="noopener">Abrir o WhatsApp de novo</a>` : ""}</div>`
      : b("💬 Falar com nosso time", "");
    // 13/12/2026: só o botão de enviar; o resumo vai na mensagem para o atendente, sem repetir na tela.
    if (a.tipo === "atendimento") return a.feito ? `<div class="ok">Enviado para um atendente${a.protocolo ? " · protocolo <b>" + esc(a.protocolo) + "</b>" : ""}. ${a.retorno ? " Nossa equipe retorna " + esc(a.retorno) + "." : ""} A resposta chega em Meus pedidos e no seu e-mail.</div>`
      : `<div class="ch-at">${b("💬 Enviar para um atendente", "")}<small>A central recebe o resumo da conversa.${a.retorno ? ` <b>Nossa equipe retorna ${esc(a.retorno)}.</b>` : ""}</small></div>`;
    return "";
  }
  const rotDocPadrao = (a) => (a.modo === "assinatura" ? "✍️ Gerar e enviar para assinar" : "📄 Gerar e baixar");
  function htmlDocPadrao(a, i, j, b) {
    if (a.feito) {
      if (a.status === "concluido") return `<div class="ch-dp">${b("📄 Baixar " + esc(a.nome || "documento"), "")}<small>Fica também em Meus pedidos.</small></div>`;
      return `<div class="ok">${esc(a.msg || "Pedido recebido.")}</div>`;
    }
    const campo = (k, rot, tipo, ph) => `<label><span>${rot}</span><input data-dpt="${i}|${j}|${k}" type="${tipo || "text"}" ${tipo === "tel" ? 'inputmode="numeric"' : ""} placeholder="${ph || ""}" autocomplete="off"></label>`;
    const form = a.doc === "terceiros" ? `<div class="ch-dp-form"><b>Pessoa que você autoriza</b>${campo("nome", "Nome completo")}${campo("cpf", "CPF", "tel", "000.000.000-00")}${campo("rg", "RG")}${campo("telefone", "Telefone com DDD", "tel", "(14) 99999-9999")}</div>` : "";
    return `<div class="ch-dp">${form}${b(rotDocPadrao(a), "")}<small><b>${esc(a.nome || "Documento")}${a.lote ? " · " + esc(a.lote) : ""}</b> · ${a.conferir ? "Nossa equipe confere antes de liberar para você." : a.modo === "assinatura" ? "Você recebe o link para assinar pelo celular no seu e-mail." : "O PDF abre na hora."}</small></div>`;
  }
  function abrirLink(o) { const w = window.open(o.url, "_blank"); if (!w) location.href = o.url; }
  const textoIa = (t) => esc(t).replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>").replace(/\n/g, "<br>");
  // 11/12/2026: assuntos criados pela equipe na Base de conhecimento viram botões no início da conversa.
  let assuntosChat = null;
  let usoAtalhos = {};
  let agendaChat = null; // { meus: {boleto: 4, …}, oferta: {tipo, vezes} } do próprio cliente (13/12/2026)
  const FRASE_FAV = { boleto: "a 2ª via do boleto", extrato: "o extrato", quitar: "ver quanto falta para quitar", reajuste: "ver o reajuste da parcela", vencida: "ver as parcelas vencidas" };
  function favorito() {
    const m = (agendaChat && agendaChat.meus) || {};
    const k = Object.keys(m).filter((x) => FRASE_FAV[x] && m[x] >= 2).sort((a, b) => m[b] - m[a])[0];
    return k ? { k, frase: FRASE_FAV[k] } : null;
  }
  let maisAberto = false;
  const slug = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 50);
  /** Atalhos na ordem dos mais pedidos: { k, t (texto enviado), rotulo (com ícone), msg }. */
  function listaAtalhos() {
    const base = ATALHOS.filter((a) => a.k !== "sonho" || temLoteAberto()).map((a, i) => Object.assign({ rotulo: a.t, ordem: i }, a));
    (assuntosChat || []).forEach((a, i) => {
      const t = (a.icone ? a.icone + " " : "") + a.titulo;
      if (base.some((x) => x.t === t || x.rotulo.replace(/^\S+\s/, "") === a.titulo)) return;
      base.push({ k: "a:" + slug(a.titulo), t, rotulo: (a.icone || "💬") + " " + a.titulo, ordem: 100 + i });
    });
    // 13/12/2026: os assuntos que o próprio cliente mais pede vêm primeiro; depois, os mais pedidos no geral.
    const meus = (agendaChat && agendaChat.meus) || {};
    const nota = (a) => (Number(meus[a.k]) || 0) * 1e6 + (Number(usoAtalhos[a.k]) || 0) + (a.ordem < ATALHOS_TOPO ? BONUS_PARTIDA : 0);
    return base.sort((a, b) => nota(b) - nota(a) || a.ordem - b.ordem);
  }
  // 13/12/2026 (Z66): a conversa abre só com a saudação. Os assuntos não viram botões na abertura (o cliente perguntava
  // muita coisa desnecessária de cara); fica só o acesso às conversas anteriores, quando houver.
  const htmlSug = () => chatsAnteriores().length ? `<button type="button" class="ch-ant-bt" data-chant>🕘 Conversas anteriores (${chatsAnteriores().length})</button>` : "";
  const htmlSugAssuntos = () => {
    const L = listaAtalhos();
    const bt = (a) => `<button type="button" data-sug="${esc(a.t)}" data-sugk="${esc(a.k)}">${esc(a.rotulo)}</button>`;
    const resto = L.slice(ATALHOS_TOPO);
    return L.slice(0, ATALHOS_TOPO).map(bt).join("")
      + (resto.length ? (maisAberto ? resto.map(bt).join("") + `<button type="button" class="ch-mais" data-chmais>➖ Menos assuntos</button>` : `<button type="button" class="ch-mais" data-chmais>➕ Mais assuntos (${resto.length})</button>`) : "")
      + (chatsAnteriores().length ? `<button type="button" class="ch-ant-bt" data-chant>🕘 Conversas anteriores (${chatsAnteriores().length})</button>` : "");
  };
  // Saudação configurada, sem pontuação dobrada (a apresentação já termina em ponto: "Moura Leite.." → "Moura Leite.").
  const saudacaoChat = () => CONF.assistente.boasVindas.replace(/\{nome\}/g, primeiro(est.nome) || "tudo bem").replace(/\s+([.!?,])/g, "$1").replace(/([.!?])\.+/g, "$1");
  function msgConfirmarDados() {
    const d = est.cadastro || {};
    const fones = (d.telefones || []).map((p) => foneFmt(p)).join(", ");
    return { papel: "assistant", confDados: true,
      texto: saudacaoChat() + "\n\nAntes de começarmos, seus dados de contato continuam certos? Assim você recebe sempre as novidades e os comunicados importantes.\n\n"
        + "**E-mail:** " + (d.email || "não informado") + "\n**Telefone:** " + (fones || "não informado") + "\n**Endereço:** " + (endTxt(d.endereco) || "não informado"),
      acoes: [{ tipo: "dados_ok" }, { tipo: "dados_mudou" }] };
  }
  function painelChat() {
    const C = lerChat();
    if (!C.msgs.length && !est.confPerguntado && precisaConfirmar()) { est.confPerguntado = true; C.msgs.push(msgConfirmarDados()); guardarChat(C); }
    const encerrado = est.chatEncerrado && !C.msgs.length; est.chatEncerrado = false;
    let ocupado = false;
    const btOuvir = (m, i) => CONF.voz.respostaEmAudio && temFala() && !m.erro && m.texto ? `<button type="button" class="ch-ouvir${falandoIdx === i ? " on" : ""}" data-chouvir="${i}">${falandoIdx === i ? "⏹ Parar" : "🔊 Ouvir"}</button>` : "";
    const htmlMsgs = () => C.msgs.length ? C.msgs.map((m, i) => m.papel === "user"
      ? `<div class="ch-msg eu">${m.voz ? `<span class="ch-voz" title="Mensagem por voz">🎤</span> ` : ""}${esc(m.texto)}</div>`
      : `<div class="ch-msg ia${m.erro ? " ch-erro" : ""}">${textoIa(m.texto)}${(m.acoes || []).length ? `<div class="ch-acoes">${m.acoes.map((a, j) => htmlAcao(a, i, j)).join("")}</div>` : ""}${btOuvir(m, i)}</div>`
        + (i === C.msgs.length - 1 && (m.sugestoes || []).length && !(m.acoes || []).some((a) => a.tipo === "atendimento" && !a.feito) ? `<div class="ch-sug ch-sug-ia">${m.sugestoes.map((t) => `<button type="button" data-sugia="${esc(t)}">${esc(t)}</button>`).join("")}</div>` : "")).join("")
      : (encerrado ? `<div class="ch-msg ia ch-enc">${esc(MSG_ENCERRADO)}</div>` : "") + `<div class="ch-msg ia" id="ch-ola">${textoIa(saudacaoChat())}</div>`;
    painel(CONF.assistente.nome, `<div class="ch-lista" id="ch-lista">${htmlMsgs()}</div>
      <div class="ch-sug" id="ch-sug">${C.msgs.length ? "" : htmlSug()}</div>
      <div class="ch-fim" id="ch-fim"${C.msgs.length ? "" : " hidden"}><button type="button" class="ch-fim-bt" id="ch-fim-bt">✓ Finalizar atendimento</button></div>
      <form class="ch-form" id="ch-form"><textarea id="ch-txt" rows="1" maxlength="1500" placeholder="${temMicCli ? "Escreva ou fale 🎤" : "Escreva a sua dúvida"}"></textarea>${temMicCli ? `<button type="button" class="btn sec ch-mic" id="ch-mic" aria-label="Falar">🎤</button>` : ""}<button type="submit" class="btn" id="ch-env" aria-label="Enviar">➤</button></form>
      <p class="ch-nota">Assistente com inteligência artificial: pode errar. Valores são simulações do dia; para fechar, fale com a central.<span id="ch-rest"></span></p>`, (raiz) => {
      document.getElementById("painel").classList.add("chat");
      if (CONF.assistente.avatar) { const cab = document.querySelector("#painel .painel-cab b"); if (cab) cab.insertAdjacentHTML("afterbegin", `<img class="ch-avatar" src="${esc(CONF.assistente.avatar)}" alt="">`); }
      const lista = raiz.querySelector("#ch-lista"), txt = raiz.querySelector("#ch-txt");
      const rest = () => { raiz.querySelector("#ch-rest").textContent = C.restantes != null && C.restantes <= 5 ? ` Restam ${C.restantes} mensagens hoje.` : ""; };
      const rolar = () => { lista.scrollTop = lista.scrollHeight; };
      const fim = raiz.querySelector("#ch-fim");
      // 10/12/2026: "Finalizar atendimento" agradece, limpa a conversa (o limite do dia continua) e fecha o chat.
      raiz.querySelector("#ch-fim-bt").onclick = () => {
        if (ocupado) return;
        ocupado = true; est.voltarChat = null;
        // Uma avaliação só, do atendimento inteiro (antes era em cada resposta). Vai para a Base de conhecimento.
        let ultIa = -1; C.msgs.forEach((m, k) => { if (m.papel !== "user" && m.ref && !m.erro) ultIa = k; });
        const ia = ultIa >= 0 ? C.msgs[ultIa] : null;
        const perg = ia ? C.msgs.slice(0, ultIa).reverse().find((x) => x.papel === "user") : null;
        lista.innerHTML += `<div class="ch-msg ia">Atendimento finalizado. Obrigado por falar com a Moura Leite${primeiro(est.nome) ? ", " + esc(primeiro(est.nome)) : ""}! Se precisar, é só tocar no balão de novo. 💚</div>`
          + (ia ? `<div class="ch-fav" id="ch-fav"><span>Como foi o atendimento?</span><span class="ch-ests">${[1, 2, 3, 4, 5].map((k) => `<button type="button" class="ch-est" data-chfav="${k}" aria-label="${k} estrela${k > 1 ? "s" : ""}">☆</button>`).join("")}</span></div>` : "");
        fim.hidden = true; raiz.querySelector("#ch-form").hidden = true; rolar();
        arquivarChat(C.msgs);
        C.msgs = []; C.modo = null; C.avisado = false; guardarChat(C); pararFala(); chatAberto = null;
        const fechar = (ms) => setTimeout(() => { const p = document.getElementById("painel"); if (p && p.classList.contains("chat")) fecharPainel(); }, ms);
        if (!ia) return fechar(2500);
        let mexeu = false;
        setTimeout(() => { if (!mexeu) fechar(0); }, 8000);
        const fav = lista.querySelector("#ch-fav");
        const mandar = (nota, comentario) => {
          fav.innerHTML = `<span class="ok">${nota >= 4 ? "Obrigado pela avaliação! 💚" : "Obrigado! Vamos usar a sua opinião para melhorar. 💚"}</span>`;
          api("chat-avaliar", { ref: ia.ref, nota, comentario: comentario || "", pergunta: perg ? perg.texto : "", resposta: ia.texto, ferramentas: ia.ferramentas || [] }).catch(() => {});
          fechar(1800);
        };
        fav.querySelectorAll("[data-chfav]").forEach((b) => { b.onclick = () => {
          mexeu = true; const k = Number(b.getAttribute("data-chfav"));
          fav.querySelectorAll("[data-chfav]").forEach((x) => { const on = Number(x.getAttribute("data-chfav")) <= k; x.classList.toggle("on", on); x.textContent = on ? "★" : "☆"; });
          if (k >= 4) return mandar(k, "");
          if (!fav.querySelector("textarea")) {
            fav.insertAdjacentHTML("beforeend", `<div class="ch-av-falta"><textarea rows="2" maxlength="1000" placeholder="O que faltou? (opcional)"></textarea><button type="button" class="btn">Enviar</button></div>`);
            fav.querySelector(".ch-av-falta .btn").onclick = () => mandar(k, fav.querySelector("textarea").value.trim());
            fav.querySelector("textarea").focus(); rolar();
          }
        }; });
      };
      // 11/12/2026: chat parado com o painel aberto: aviso antes e encerramento (o relógio é o do app, a cada 15 s).
      const micLigado = () => !!raiz.querySelector(".ch-mic.on, [data-chcmic].on");
      chatAberto = { conferir() {
        if (!lista.isConnected) { chatAberto = null; return verChatParado(); }
        if (!C.msgs.length || ocupado || falandoIdx !== null || micLigado()) return;
        if (!C.ultimo) { tocar(C); guardarChat(C); return; }
        const parado = Date.now() - C.ultimo, aviso = CONF.tempos.avisoAntesMin * 60000;
        if (parado >= inativoMs()) {
          pararFala(); est.voltarChat = null;
          arquivarChat(C.msgs);
          C.msgs = []; C.modo = null; C.avisado = false; guardarChat(C);
          lista.innerHTML = `<div class="ch-msg ia ch-enc">${esc(MSG_ENCERRADO)}</div>`;
          if (fim) fim.hidden = true;
          const sg = raiz.querySelector("#ch-sug"); if (sg) { sg.innerHTML = htmlSug(); ligarSug(); }
          rolar(); avisarEncerramento();
          return;
        }
        if (aviso > 0 && !C.avisado && parado >= inativoMs() - aviso) {
          const min = CONF.tempos.avisoAntesMin;
          C.msgs.push({ papel: "assistant", texto: "Ainda está por aí? 😊 Se não houver resposta, encerro este atendimento em " + min + (min === 1 ? " minuto." : " minutos."), acoes: [], aviso: true });
          C.avisado = true; guardarChat(C); redesenhar();
        }
      } };
      let digitandoAgora = false;
      const acaoDe = (k) => { const [i, j] = k.split("|").map(Number); return C.msgs[i] && C.msgs[i].acoes && C.msgs[i].acoes[j]; };
      const ligarAgenda = () => {
        lista.querySelectorAll("[data-agdia]").forEach((bt) => { bt.onclick = () => { const p = bt.getAttribute("data-agdia").split("|"); const a = acaoDe(p[0] + "|" + p[1]); if (!a) return; a.dia = Number(p[2]); guardarChat(C); redesenhar(); }; });
        lista.querySelectorAll("[data-agpush]").forEach((cb) => { cb.onchange = () => { const a = acaoDe(cb.getAttribute("data-agpush")); if (a) { a.push = cb.checked; guardarChat(C); } }; });
        lista.querySelectorAll("[data-agnao]").forEach((bt) => { bt.onclick = () => {
          const a = acaoDe(bt.getAttribute("data-agnao")); if (!a) return;
          a.recusado = true;
          if (a.oferta && !est.previa) api("recorrencia-recusar", { tipo: a.tipoEnvio }).catch(() => {});
          C.msgs.push({ papel: "assistant", texto: "Tudo bem! 😊 Se mudar de ideia, é só pedir aqui ou em Minha conta › Envios automáticos.", acoes: [] });
          guardarChat(C); redesenhar();
        }; });
        lista.querySelectorAll("[data-agok]").forEach((bt) => { bt.onclick = async () => {
          const a = acaoDe(bt.getAttribute("data-agok")); if (!a) return;
          if (est.previa) return alert("Na visão da equipe dá só para ver. O agendamento é feito pelo próprio cliente.");
          bt.disabled = true; bt.textContent = "Agendando…";
          try {
            if (a.push) await ativarPush();
            const o = await api("agendar", { tipo: a.tipoEnvio, titulo: a.titulo || "", dia: a.dia || 0, data: a.data || "", assunto: a.assunto || "", email: true, push: !!a.push });
            a.feito = true; a.desc = o.agendamento && o.agendamento.descricao; est.agenda = o.agendamentos || est.agenda;
            guardarChat(C); redesenhar();
          } catch (e) { bt.disabled = false; bt.textContent = "✓ Quero receber"; alert(e.message); }
        }; });
      };
      const redesenhar = (digitando) => { digitandoAgora = !!digitando; if (fim) fim.hidden = !C.msgs.length; lista.innerHTML = htmlMsgs() + (digitando ? `<div class="ch-msg ia ch-dig"><i></i><i></i><i></i></div>` : ""); ligarAcoes(); rest(); rolar(); };
      // Botão Ouvir/Parar acompanha a fala sem rolar a conversa.
      aoMudarFala = () => { if (!lista.isConnected) return; lista.querySelectorAll("[data-chouvir]").forEach((b) => { const i = Number(b.getAttribute("data-chouvir")); b.classList.toggle("on", falandoIdx === i); b.textContent = falandoIdx === i ? "⏹ Parar" : "🔊 Ouvir"; }); };
      const ligarAcoes = () => { ligarSenhaBoleto(lista); ligarAgenda();
        lista.querySelectorAll("[data-chouvir]").forEach((b) => { b.onclick = () => { const i = Number(b.getAttribute("data-chouvir")); if (falandoIdx === i) return pararFala(); destravarAudio(); const m = C.msgs[i]; if (m) falar(m.texto, i); }; });
        lista.querySelectorAll("[data-sugia]").forEach((b) => { b.onclick = () => enviar(b.getAttribute("data-sugia")); });
        lista.querySelectorAll("[data-chcompl]").forEach((ta) => {
          const [i, j] = ta.getAttribute("data-chcompl").split("|").map(Number);
          const a = C.msgs[i] && C.msgs[i].acoes && C.msgs[i].acoes[j]; if (!a) return;
          ta.oninput = () => { a.complemento = ta.value; tocar(C); guardarChat(C); };
        });
        lista.querySelectorAll("[data-chcmic]").forEach((bt) => {
          const [i, j] = bt.getAttribute("data-chcmic").split("|").map(Number);
          const a = C.msgs[i] && C.msgs[i].acoes && C.msgs[i].acoes[j]; if (!a) return;
          const ta = lista.querySelector(`[data-chcompl="${i}|${j}"]`);
          bt.onclick = () => {
            tocar(C);
            if (bt._rec) { try { bt._rec.stop(); } catch (e) {} return; }
            pararFala();
            const base = ta.value.trim(); let final = "";
            const rec = new Reconhecimento(); bt._rec = rec;
            rec.lang = "pt-BR"; rec.interimResults = true; rec.continuous = true;
            rec.onresult = (ev) => {
              let parcial = "";
              for (let k = ev.resultIndex; k < ev.results.length; k++) { const r = ev.results[k]; if (r.isFinal) final += r[0].transcript + " "; else parcial += r[0].transcript; }
              ta.value = (base ? base + " " : "") + (final + parcial).trim();
            };
            rec.onerror = (ev) => { if (ev && (ev.error === "not-allowed" || ev.error === "service-not-allowed")) alert("Para falar, permita o uso do microfone para este app nas configurações do celular."); };
            rec.onend = () => {
              if (bt._relogio) bt._relogio(); bt._relogio = null;
              bt._rec = null; bt.classList.remove("on"); bt.textContent = "🎤";
              a.complemento = ta.value.trim(); if (final.trim()) a.complementoVoz = true; guardarChat(C);
            };
            try { rec.start(); bt.classList.add("on"); bt._relogio = limitarFala(rec, bt); } catch (e) { bt._rec = null; alert("Não foi possível usar o microfone agora. Escreva o complemento."); }
          };
        }); lista.querySelectorAll("[data-chac]").forEach((b) => {
        const [i, j] = b.getAttribute("data-chac").split("|").map(Number);
        const a = C.msgs[i] && C.msgs[i].acoes && C.msgs[i].acoes[j]; if (!a) return;
        b.onclick = async () => {
          tocar(C); guardarChat(C);
          const depois = (txt, simNao) => {
            if (C.msgs.some((m, k) => k > i && m.papel === "user")) return;
            if (C.msgs.some((m, k) => k > i && (m.acoes || []).some((x) => x.tipo === "fim_sim"))) return;
            C.msgs.push({ papel: "assistant", texto: txt, acoes: simNao ? [{ tipo: "fim_sim" }, { tipo: "fim_nao", msg: simNao }] : [] });
            const of = agendaChat && agendaChat.oferta;
            if (simNao && of && of.tipo === a.tipo && a.titulo && !est.ofertaFeita) {
              est.ofertaFeita = true;
              C.msgs.push({ papel: "assistant", texto: "📬 Você pede o " + (a.tipo === "boleto" ? "boleto" : "extrato") + " com frequência. Quer receber automaticamente todo mês por e-mail? Escolha o dia:",
                acoes: [{ tipo: "agendar", tipoEnvio: a.tipo, titulo: a.titulo, dia: 0, data: "", oferta: true }] });
            }
            guardarChat(C); redesenhar();
          };
          // 12/12/2026: "Sim" não encerra mais na hora: pergunta se quer mais alguma coisa; "Não, obrigado" encerra.
          if (a.tipo === "fim_sim") {
            C.msgs[i].acoes = (C.msgs[i].acoes || []).filter((x) => x.tipo !== "fim_sim" && x.tipo !== "fim_nao");
            C.msgs.push({ papel: "user", texto: "Sim" }, { papel: "assistant", texto: "Que bom! 😊 Posso ajudar em mais alguma coisa?", acoes: [{ tipo: "fim_ok" }], sugestoes: listaAtalhos().slice(0, 4).map((x) => x.t) });
            guardarChat(C); return redesenhar();
          }
          if (a.tipo === "fim_ok") { const fb = raiz.querySelector("#ch-fim-bt"); if (fb) fb.click(); return; }
          if (a.tipo === "fim_nao") { C.msgs[i].acoes = []; guardarChat(C); return enviar(a.msg || "Não consegui"); }
          if (a.tipo === "boleto") { abrirPdf(a); return depois("Conseguiu abrir o boleto? A senha é o seu CPF ou CNPJ, só os números.", "Não consegui abrir o boleto"); }
          // 12/12/2026: depois do extrato, a situação do contrato: quitado, vencidas (boleto no dia que o cliente escolher,
          // pelas regras do boleto) ou a próxima parcela com a 2ª via já emitida (ou o boleto para gerar).
          if (a.tipo === "documentos") { const c = ctDe(a.titulo); if (c) painelDocs(c); return; }
          if (a.tipo === "extrato") {
            const c = ctDe(a.titulo); if (!c) return; await baixarExtrato(c, b);
            if (C.msgs.some((m, k) => k > i && m.papel === "user")) return;
            const sit = await situacaoNoChat(c);
            if (sit) { C.msgs.push(sit); guardarChat(C); redesenhar(); if (sit.acoes && sit.acoes.length) return; }
            return depois("Conseguiu baixar o extrato?", "Não consegui baixar o extrato");
          }
          if (a.tipo === "bol_dia" || a.tipo === "bol_av") {
            const c = ctDe(a.titulo); if (!c || a.feito) return;
            b.disabled = true; const txt = b.textContent; b.textContent = "Gerando o boleto…";
            try {
              const o = a.tipo === "bol_dia"
                ? await api("boleto", { titulo: c.titulo, parcela: a.parcelas[0], parcelas: a.parcelas, dias: a.dia + 1 })
                : await api("boleto-a-vencer", { titulo: c.titulo, parcela: a.parcela });
              C.msgs[i].acoes = C.msgs[i].acoes.filter((x) => x.tipo !== "bol_dia" && x.tipo !== "bol_av" && x.tipo !== "boletos_vencidos");
              C.msgs.push({ papel: "assistant", texto: "Pronto! ✅ Aqui está o seu boleto" + (o.vencimento ? ", com vencimento em " + data(o.vencimento) : "") + ".", acoes: [Object.assign({ tipo: "boleto" }, o, { titulo: c.titulo })] });
              guardarChat(C); return redesenhar();
            } catch (e) { b.disabled = false; b.textContent = txt; return alert(e.message); }
          }
          if (est.sim && (a.tipo === "financiamento_time" || a.tipo === "atendimento")) {
            if (a.feito) return;
            const ta = lista.querySelector(`[data-chcompl="${i}|${j}"]`); if (ta) a.complemento = ta.value.trim();
            a.feito = true; a.simulado = true; guardarChat(C); redesenhar();
            avisarIntegra({ tipo: "integra-sim-atendimento", cartao: a.tipo, assunto: a.assunto || ASSUNTO_FIN, mensagem: a.mensagem || "", complemento: a.complemento || "", complementoVoz: !!a.complementoVoz });
            return;
          }
          if (a.tipo === "financiamento_time") {
            if (a.feito) return;
            const L = ((est.dados && est.dados.contratos) || []).filter((x) => !x.erro);
            const c = (a.titulo && L.find((x) => String(x.titulo) === String(a.titulo))) || L.find((x) => !ehQuitado(x)) || L[0];
            if (!c) return;
            const w = window.open("", "_blank"); // abre já no toque (o celular bloqueia janela aberta depois do await)
            b.disabled = true; b.textContent = "Enviando para o nosso time…";
            try {
              const o = await api("atendimento", { assunto: ASSUNTO_FIN, mensagem: a.mensagem || "Cliente quer financiar a construção da casa própria.", titulo: c.titulo, financiamento: a.dados || {} });
              a.feito = true; a.protocolo = o.protocolo || ""; est.pedidos = null; C.modo = null;
              const url = await linkFinanciamento(c, a.protocolo);
              a.wa = url; guardarChat(C);
              if (w) w.location.href = url; else location.href = url;
              redesenhar();
              return depois("Prontinho! 🎉 Enviei o resumo da nossa conversa para o nosso time" + (a.protocolo ? " (protocolo " + a.protocolo + ")" : "") + " e abri o WhatsApp da central com a sua mensagem pronta, é só enviar. Vamos juntos nessa! 💚");
            } catch (e) {
              if (w) w.close();
              b.disabled = false; b.textContent = "💬 Falar com nosso time"; alert(e.message);
            }
            return;
          }
          // 11/12/2026: confirmação anual dos dados de contato.
          if (a.tipo === "dados_ok") {
            if (a.feito) return;
            b.disabled = true; b.textContent = "Confirmando…";
            try { await confirmarDados(); } catch (e) { b.disabled = false; b.textContent = "✓ Está tudo certo"; return alert(e.message); }
            C.msgs[i].acoes = [{ tipo: "dados_ok", feito: true }];
            C.msgs.push({ papel: "assistant", texto: "Obrigado por confirmar! ✅ Em que posso ajudar hoje?", acoes: [], sugestoes: listaAtalhos().slice(0, 4).map((x) => x.t) });
            guardarChat(C); return redesenhar();
          }
          if (a.tipo === "dados_mudou") {
            C.msgs[i].acoes = C.msgs[i].acoes.filter((x) => x.tipo !== "dados_mudou");
            C.msgs.push({ papel: "user", texto: "Mudou algo" }, { papel: "assistant", texto: "Sem problema! O que mudou? Toque abaixo e atualize. 😊", acoes: [{ tipo: "dados_bloco", bloco: "email" }, { tipo: "dados_bloco", bloco: "telefones" }, { tipo: "dados_bloco", bloco: "endereco" }] });
            guardarChat(C); return redesenhar();
          }
          if (a.tipo === "dados_bloco" || a.tipo === "cadastro_fluxo") {
            if (a.tipo === "cadastro_fluxo") a.bloco = { email: "email", telefone: "telefones", endereco: "endereco" }[a.fluxo] || "endereco";
            if (!est.cadastro) { try { est.cadastro = await api("cadastro"); } catch (e) { return alert(e.message); } }
            est.voltarChat = "dados"; painel("Meus dados", ""); return dadosEditar(est.cadastro, a.bloco);
          }
          if (a.tipo === "reneg") { const c = ctDe(a.titulo); if (!c) return; est.voltarChat = "boletos_vencidos"; return painelReneg(c); }
          if (a.tipo === "cessao") { const c = ctDe(a.titulo); if (!c) return; est.voltarChat = "cessao"; return painelCessao(c); }
          if (a.tipo === "vencimento") { const c = ctDe(a.titulo); if (!c) return; est.voltarChat = "vencimento"; return painelVencimento(c); }
          if (a.tipo === "docpadrao") {
            if (a.feito) {
              if (a.status !== "concluido" || !a.pedido) return;
              try { abrirLink(await api("docpadrao-baixar", { id: a.pedido })); } catch (e) { alert(e.message); }
              return;
            }
            let terceiro;
            if (a.doc === "terceiros") { const v = (k) => ((lista.querySelector(`[data-dpt="${i}|${j}|${k}"]`) || {}).value || "").trim(); terceiro = { nome: v("nome"), cpf: v("cpf"), rg: v("rg"), telefone: v("telefone") }; }
            b.disabled = true; b.textContent = "Gerando…";
            try {
              const o = await api("docpadrao-gerar", { tipo: a.doc, titulo: a.titulo, terceiro, assunto: a.assunto || "" });
              Object.assign(a, { feito: true, status: o.status, pedido: o.pedido || null, msg: o.mensagem || "" });
              est.pedidos = null; guardarChat(C); redesenhar();
              if (o.url) abrirLink(o);
            } catch (e) { b.disabled = false; b.innerHTML = rotDocPadrao(a); alert(e.message); }
            return;
          }
          if (["boletos_vencidos", "antecipar", "canais", "informe"].includes(a.tipo)) est.voltarChat = a.tipo;
          if (a.tipo === "boletos_vencidos") { const c = ctDe(a.titulo); return c && painelBoletos(c); }
          if (a.tipo === "antecipar") { const c = ctDe(a.titulo); return c && painelAntecipar(c); }
          if (a.tipo === "canais") return painelCanais();
          if (a.tipo === "informe") return painelInforme();
          if (a.tipo === "atendimento") {
            const ta = lista.querySelector(`[data-chcompl="${i}|${j}"]`);
            if (ta) a.complemento = ta.value.trim();
            b.disabled = true; b.textContent = "Enviando…";
            try {
              const o = await api("atendimento", { assunto: a.assunto, mensagem: a.mensagem, titulo: a.titulo || "", complemento: a.complemento || "", complementoVoz: !!a.complementoVoz });
              a.feito = true; a.protocolo = o.protocolo || ""; est.pedidos = null; guardarChat(C); redesenhar();
            } catch (e) { b.disabled = false; b.textContent = "Enviar para um atendente"; alert(e.message); }
          }
        };
      }); };
      const enviar = async (t, opc) => {
        const porVoz = !!(opc && opc.voz);
        t = String(t || "").trim(); if (!t || ocupado) return;
        pararFala();
        ocupado = true; raiz.querySelector("#ch-sug").innerHTML = ""; txt.value = ""; txt.style.height = "";
        if (t === SUG_RENEG) {
          const atr = ((est.dados && est.dados.contratos) || []).filter((c) => !c.erro && (c.vencidas || []).length);
          C.msgs.push({ papel: "user", texto: "Quero renegociar a minha dívida" }, atr.length
            ? { papel: "assistant", texto: "Vou olhar as condições do seu contrato e mostrar as propostas que estão liberadas para você. Você escolhe a entrada e as parcelas, e a nossa equipe de cobrança confirma.", acoes: atr.map((c) => ({ tipo: "reneg", titulo: c.titulo, lote: atr.length > 1 ? (c.unidades || []).join(", ") || "título " + c.titulo : "" })) }
            : { papel: "assistant", texto: "Boa notícia: você não tem parcelas em atraso, então não há dívida para renegociar. 🎉 Posso ajudar em mais alguma coisa?", acoes: [], sugestoes: ["2ª via do boleto", "Quanto falta para quitar?", "Não, obrigado"] });
          guardarChat(C); ocupado = false; redesenhar(); return;
        }
        if (t === SUG_CESSAO) {
          const L = ((est.dados && est.dados.contratos) || []).filter((c) => !c.erro);
          C.msgs.push({ papel: "user", texto: "Quero transferir a titularidade do meu lote" }, L.length
            ? { papel: "assistant", texto: "Claro! 🔁 A transferência de titularidade é feita por cessão de direitos. Para pedir, o contrato precisa estar em dia, inclusive com a parcela deste mês. Pelo botão abaixo você envia os dados e os documentos do novo titular para a análise de crédito: CNH (ou RG e CPF), comprovante de endereço e certidão de casamento ou de nascimento.", acoes: L.map((c) => ({ tipo: "cessao", titulo: c.titulo, lote: L.length > 1 ? (c.unidades || []).join(", ") || "título " + c.titulo : "" })) }
            : { papel: "assistant", texto: "Não encontrei contrato para transferir. 😊 Posso ajudar em mais alguma coisa?", acoes: [] });
          guardarChat(C); ocupado = false; redesenhar(); return;
        }
        if (t === SUG_VENC) {
          const L = ((est.dados && est.dados.contratos) || []).filter((c) => !c.erro && !ehQuitado(c));
          C.msgs.push({ papel: "user", texto: "Quero trocar a data de vencimento" }, L.length
            ? { papel: "assistant", texto: "Claro! 📅 Você pode escolher o dia 10, 15 ou 20. A troca vale a partir da parcela do mês que vem (a deste mês não muda) e o contrato precisa estar em dia. Depois é só assinar o documento pelo celular.", acoes: L.map((c) => ({ tipo: "vencimento", titulo: c.titulo, lote: L.length > 1 ? (c.unidades || []).join(", ") || "título " + c.titulo : "" })) }
            : { papel: "assistant", texto: "Não encontrei contrato em aberto para trocar o vencimento. 😊 Posso ajudar em mais alguma coisa?", acoes: [] });
          guardarChat(C); ocupado = false; redesenhar(); return;
        }
        if (t === SUG_EXT) {
          const L = ((est.dados && est.dados.contratos) || []).filter((c) => !c.erro);
          C.msgs.push({ papel: "user", texto: "Quero o extrato do meu contrato" }, L.length
            ? { papel: "assistant", texto: "Claro! 📄 O extrato traz todas as parcelas do contrato: as pagas, as em aberto e as vencidas. Toque abaixo para baixar o PDF.", acoes: L.map((c) => ({ tipo: "extrato", titulo: c.titulo, lote: L.length > 1 ? (c.unidades || []).join(", ") || "título " + c.titulo : "" })) }
            : { papel: "assistant", texto: "Não encontrei contrato para gerar o extrato. 😊 Posso ajudar em mais alguma coisa?", acoes: [] });
          guardarChat(C); ocupado = false; redesenhar(); return;
        }
        { const at = ATALHOS.find((a) => a.t === t && a.msg); if (at) t = at.msg; }
        if (t === SUG_REAJ) t = "Tenho uma dúvida sobre o reajuste da minha parcela. Como funciona?";
        if (t === SUG_FIN) { msgsSonho(C); guardarChat(C); ocupado = false; redesenhar(); return; }
        const hist = C.msgs.filter((m) => !m.erro && !m.aviso).slice(-20).map((m) => ({ papel: m.papel, texto: m.texto }));
        C.msgs.push(Object.assign({ papel: "user", texto: t }, porVoz ? { voz: true } : {})); tocar(C); redesenhar(true);
        const t0 = Date.now();
        try {
          const o = await api("chat", Object.assign({ mensagem: t, historico: hist }, C.modo === "financiamento" ? { modo: "financiamento" } : {}, porVoz ? { voz: true } : {}));
          if (porVoz && CONF.voz.respostaEmAudio && o.resposta) await Promise.race([prepararAudio(o.resposta), new Promise((ok) => setTimeout(ok, 8000))]);
          C.msgs.push({ papel: "assistant", texto: o.resposta || "", acoes: o.acoes || [], sugestoes: Array.isArray(o.sugestoes) ? o.sugestoes.slice(0, 4) : [], ref: o.ref || "", ferramentas: o.ferramentas || [] });
          if (o.restantes != null) C.restantes = o.restantes;
          avisarIntegra({ tipo: "integra-sim", pergunta: t, voz: porVoz, resposta: o.resposta || "", ferramentas: o.ferramentas || [], sugestoes: o.sugestoes || [], acoes: (o.acoes || []).map((a) => a.tipo), restantes: o.restantes, ms: Date.now() - t0, etapa: o.etapa != null ? o.etapa : null });
        } catch (e) {
          C.msgs.push({ papel: "assistant", texto: e.message || "Não consegui responder agora.", erro: true, acoes: [{ tipo: "canais" }] });
          avisarIntegra({ tipo: "integra-sim", pergunta: t, voz: porVoz, erro: e.message || "Erro", ms: Date.now() - t0 });
        }
        tocar(C); guardarChat(C); ocupado = false; redesenhar();
        // Perguntou falando: a resposta sai em voz alta.
        const ult = C.msgs.length - 1;
        if (porVoz && CONF.voz.respostaEmAudio && C.msgs[ult] && !C.msgs[ult].erro) falar(C.msgs[ult].texto, ult);
        if (!porVoz) txt.focus();
      };
      raiz.querySelector("#ch-form").onsubmit = (e) => { e.preventDefault(); enviar(txt.value); };
      // Microfone: toca para falar, toca de novo para parar. O texto aparece enquanto fala e vai sozinho no fim.
      const mic = raiz.querySelector("#ch-mic");
      if (mic && temMicCli) {
        let rec = null, final = "", parcial = "";
        let relogio = null;
        const fimMic = () => { if (relogio) relogio(); relogio = null; rec = null; mic.classList.remove("on"); mic.textContent = "🎤"; txt.placeholder = "Escreva ou fale 🎤"; };
        mic.onclick = async () => {
          tocar(C);
          if (rec) { try { rec.stop(); } catch (e) {} return; }
          if (ocupado) return;
          pararFala(); destravarFala();
          // 15/12/2026: grava e o Integra transcreve (o reconhecimento do celular fica só de reserva).
          if (podeGravarCli) {
            txt.value = "";
            const g = await gravarCli(
              (dito) => { fimMic(); txt.placeholder = "Escreva ou fale 🎤"; if (dito) enviar(dito, { voz: true }); else alert("Não entendi o áudio. Tente falar mais perto do celular ou escreva a sua mensagem."); },
              (msg) => { fimMic(); alert(msg); },
              () => { if (relogio) relogio(); relogio = null; mic.textContent = "…"; txt.placeholder = "Transcrevendo…"; }
            );
            if (!g) return fimMic();
            rec = g; mic.classList.add("on"); relogio = limitarFala(g, mic);
            txt.placeholder = "Gravando… toque em ⏹ para enviar";
            return;
          }
          final = ""; parcial = ""; txt.value = "";
          rec = new Reconhecimento();
          rec.lang = "pt-BR"; rec.interimResults = true; rec.continuous = true; rec.maxAlternatives = 1;
          rec.onresult = (ev) => {
            parcial = "";
            for (let k = ev.resultIndex; k < ev.results.length; k++) {
              const r = ev.results[k];
              if (r.isFinal) final += r[0].transcript + " "; else parcial += r[0].transcript;
            }
            txt.value = (final + parcial).trim(); txt.oninput();
          };
          rec.onerror = (ev) => {
            const e = ev && ev.error;
            if (e === "not-allowed" || e === "service-not-allowed") alert("Para falar com o assistente, permita o uso do microfone para este app nas configurações do celular.");
            else if (e === "network") alert("O reconhecimento de voz precisa de internet. Tente de novo ou escreva a sua dúvida.");
          };
          rec.onend = () => {
            const dito = (final || parcial || txt.value).trim();
            fimMic();
            if (dito) enviar(dito, { voz: true });
            else alert("Não entendi o áudio. Tente falar mais perto do celular ou escreva a sua mensagem.");
          };
          try { rec.start(); mic.classList.add("on"); relogio = limitarFala(rec, mic); txt.placeholder = "Ouvindo… toque em ⏹ para enviar (até " + (CONF.voz.maxAudioSeg % 60 ? CONF.voz.maxAudioSeg + " segundos" : CONF.voz.maxAudioSeg / 60 + (CONF.voz.maxAudioSeg === 60 ? " minuto" : " minutos")) + ")"; }
          catch (e) { fimMic(); alert("Não foi possível usar o microfone agora. Escreva a sua dúvida."); }
        };
      }
      txt.onkeydown = (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); enviar(txt.value); } };
      txt.oninput = () => { if (C.msgs.length) { tocar(C); guardarChat(C); } txt.style.height = ""; txt.style.height = Math.min(txt.scrollHeight, 120) + "px"; };
      const dataHoraCurta = (ms) => new Date(ms).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
      const telaAnteriores = () => {
        const L = chatsAnteriores();
        if (!L.length) { lista.innerHTML = htmlMsgs(); ligarAcoes(); const sg = raiz.querySelector("#ch-sug"); if (sg) { sg.innerHTML = htmlSug(); ligarSug(); } return; }
        raiz.querySelector("#ch-sug").innerHTML = "";
        lista.innerHTML = `<div class="ch-ant"><div class="ch-ant-tit"><b>🕘 Conversas anteriores</b><button type="button" class="ch-ant-volta" data-chantvolta>‹ Voltar</button></div>
          ${L.map((x) => `<button type="button" class="ch-ant-item" data-chantver="${esc(x.id)}"><small>${esc(dataHoraCurta(x.em))}</small><b>${esc(x.titulo)}</b><span>${x.msgs.length} mensagens</span></button>`).join("")}</div>`;
        lista.scrollTop = 0;
        lista.querySelector("[data-chantvolta]").onclick = () => { lista.innerHTML = htmlMsgs(); ligarAcoes(); raiz.querySelector("#ch-sug").innerHTML = htmlSug(); ligarSug(); };
        lista.querySelectorAll("[data-chantver]").forEach((b) => { b.onclick = () => verAnterior(b.getAttribute("data-chantver")); });
      };
      const verAnterior = (id) => {
        const x = chatsAnteriores().find((c) => c.id === id); if (!x) return telaAnteriores();
        lista.innerHTML = `<div class="ch-ant-tit"><b>${esc(dataHoraCurta(x.em))}</b><button type="button" class="ch-ant-volta" data-chantlista>‹ Conversas</button></div>`
          + x.msgs.map((m) => m.papel === "user" ? `<div class="ch-msg eu">${esc(m.texto)}</div>` : `<div class="ch-msg ia">${textoIa(m.texto)}</div>`).join("")
          + `<div class="ch-ant-acoes"><button type="button" class="btn" data-chantcont>Continuar esta conversa</button><button type="button" class="btn sec" data-chantdel>Apagar</button></div>`;
        lista.scrollTop = lista.scrollHeight;
        lista.querySelector("[data-chantlista]").onclick = telaAnteriores;
        lista.querySelector("[data-chantdel]").onclick = () => { if (!confirm("Apagar esta conversa deste celular?")) return; gravarAnteriores(chatsAnteriores().filter((c) => c.id !== id)); telaAnteriores(); };
        lista.querySelector("[data-chantcont]").onclick = () => {
          // As mensagens voltam para o chat e seguem no histórico da próxima pergunta; sai da lista (volta a ela ao encerrar).
          gravarAnteriores(chatsAnteriores().filter((c) => c.id !== id));
          C.msgs = x.msgs.map((m) => ({ papel: m.papel, texto: m.texto, acoes: [] }));
          C.msgs.push({ papel: "assistant", texto: "Retomando a nossa conversa de " + dataHoraCurta(x.em) + ". 😊 Como posso continuar ajudando?", acoes: [], retomada: true });
          tocar(C); guardarChat(C); redesenhar(); txt.focus();
        };
      };
      const ligarSug = () => {
        raiz.querySelectorAll("[data-sug]").forEach((b) => { b.onclick = () => {
          const k = b.getAttribute("data-sugk");
          if (k && !est.previa) api("chat-atalho", { chave: k }).catch(() => {});
          enviar(b.getAttribute("data-sug"));
        }; });
        raiz.querySelectorAll("[data-chmais]").forEach((b) => { b.onclick = () => { maisAberto = !maisAberto; const sug = raiz.querySelector("#ch-sug"); if (sug) { sug.innerHTML = htmlSug(); ligarSug(); } }; });
        raiz.querySelectorAll("[data-chant]").forEach((b) => { b.onclick = telaAnteriores; });
      };
      ligarSug();
      if (assuntosChat === null) {
        assuntosChat = [];
        api("chat-assuntos").then((o) => {
          assuntosChat = Array.isArray(o.assuntos) ? o.assuntos : [];
          usoAtalhos = o.uso && typeof o.uso === "object" ? o.uso : {};
          agendaChat = { meus: o.meus || {}, oferta: o.oferta || null }; est.pushAtivo = !!o.pushAtivo;
          if (Array.isArray(o.agendamentos)) est.agenda = o.agendamentos;
          const ola = raiz.querySelector("#ch-ola"), fav = favorito();
          void ola; void fav;
          const sug = raiz.querySelector("#ch-sug");
          if (sug && !C.msgs.length && sug.isConnected) { sug.innerHTML = htmlSug(); ligarSug(); }
        }).catch(() => { assuntosChat = null; });
      }
      ligarAcoes(); rest(); rolar();
    });
  }

  const ASSUNTOS = ["Dúvida sobre pagamentos", "Contrato e documentos", "Obra do loteamento", "Escritura e registro", "Atualização de cadastro", "Outro assunto"];
  function painelAtendimento(assunto) {
    const L = (est.dados && est.dados.contratos) || [];
    painel("Abrir atendimento", `<p class="sub">Sua mensagem vai para a central de relacionamento. A resposta aparece em Meus pedidos e no seu e-mail.</p>
      <div class="campo"><label>Assunto</label><select id="at-ass">${ASSUNTOS.map((a) => `<option${typeof assunto === "string" && a === assunto ? " selected" : ""}>${esc(a)}</option>`).join("")}</select></div>
      ${L.length ? `<div class="campo"><label>Contrato</label><select id="at-ct">${L.length > 1 ? `<option value="">Todos / não se aplica</option>` : ""}${L.map((c) => `<option value="${esc(c.titulo)}" ${c.titulo === est.sel ? "selected" : ""}>${esc((c.empreendimento || "Contrato") + (c.unidades.length ? " · " + c.unidades.join(", ") : ""))}</option>`).join("")}</select></div>` : ""}
      <div class="campo"><label>Mensagem</label><textarea id="at-msg" rows="4" maxlength="1500" placeholder="Conte o que você precisa"></textarea></div>
      <button type="button" class="btn lg" id="at-ok">Enviar para a central</button><div id="at-res"></div>
      <div class="grupo">Prefere falar agora?</div>${CANAIS}`, (raiz) => {
      escritorio(raiz);
      const ok = raiz.querySelector("#at-ok");
      ok.onclick = async () => {
        ok.disabled = true; ok.textContent = "Enviando…";
        const res = raiz.querySelector("#at-res");
        try {
          const ct = raiz.querySelector("#at-ct");
          const o = await api("atendimento", { assunto: raiz.querySelector("#at-ass").value, titulo: ct ? ct.value : "", mensagem: raiz.querySelector("#at-msg").value });
          res.innerHTML = `<div class="ok">Atendimento aberto${o.protocolo ? " · protocolo <b>" + esc(o.protocolo) + "</b>" : ""}. A central vai responder por aqui e no seu e-mail.</div>`;
          raiz.querySelector("#at-msg").value = ""; est.pedidos = null;
        } catch (e) { res.innerHTML = `<div class="erro">${esc(e.message)}</div>`; }
        ok.disabled = false; ok.textContent = "Enviar para a central";
      };
    });
  }

  function painelInforme() {
    const ano = new Date().getFullYear();
    const anos = [ano - 1, ano - 2, ano - 3];
    painel("Informe de rendimentos", `<p class="sub">Escolha o ano-calendário (o ano dos pagamentos).</p>
      <div class="chips">${anos.map((a, i) => `<button type="button" data-ano="${a}" class="${i === 0 ? "on" : ""}">${a}</button>`).join("")}</div>
      <div style="margin-top:14px"><button type="button" class="btn lg" id="inf-ok">Baixar informe de ${anos[0]}</button></div><div id="inf-res"></div>`, (raiz) => {
      let sel = anos[0];
      raiz.querySelectorAll("[data-ano]").forEach((b) => {
        b.onclick = () => { sel = Number(b.getAttribute("data-ano")); raiz.querySelectorAll("[data-ano]").forEach((x) => x.classList.toggle("on", x === b)); raiz.querySelector("#inf-ok").textContent = "Baixar informe de " + sel; };
      });
      const ok = raiz.querySelector("#inf-ok");
      ok.onclick = async () => {
        const txt = ok.textContent; ok.disabled = true; ok.textContent = "Gerando…";
        const res = raiz.querySelector("#inf-res");
        try {
          const o = await api("informe", { ano: sel });
          if (o.arquivos.length === 1) { abrirPdf(o.arquivos[0]); res.innerHTML = `<div class="ok">Informe de ${o.ano} aberto.</div>`; }
          else {
            res.innerHTML = `<div class="ok">Você tem ${o.arquivos.length} informes de ${o.ano} (um por empresa).</div>${o.arquivos.map((a, i) => `<button type="button" class="btn sec" style="margin:4px 4px 0 0" data-arq="${i}">Informe ${i + 1}</button>`).join("")}`;
            res.querySelectorAll("[data-arq]").forEach((b) => { b.onclick = () => abrirPdf(o.arquivos[Number(b.getAttribute("data-arq"))]); });
          }
        } catch (e) { res.innerHTML = `<div class="erro">${esc(e.message)}</div>`; }
        ok.disabled = false; ok.textContent = txt;
      };
    });
  }

  // Antecipação (10/12/2026): mesmos números da aba Quitação da ficha do cliente. Vencidas entram atualizadas;
  // a vencer pelo valor presente (VP) do Sienge. Escolha em bloco: as próximas e/ou as últimas, sem pular nenhuma.
  function painelAntecipar(c) {
    painel("Antecipar parcelas", `<div class="giro"></div><p class="sub" style="text-align:center">Calculando o seu desconto…</p>`);
    api("quitacao", { titulo: c.titulo }).then((q) => {
      // 11/12/2026: no 1º dia útil os contratos estão sendo atualizados: não calcula.
      if (q.bloqueado && q.janela) return corpoPainel(`<div class="an-janela bloq">📅 ${esc(q.janela.mensagem)}</div>`);
      antecipar(c, q);
    }).catch((e) => corpoPainel(`<div class="erro">${esc(e.message)}</div>`));
  }
  // 10/12/2026: tela em passos (escolher → conferir → enviado). O cliente escolhe "últimas", "próximas" ou "todas" e
  // quantas parcelas; a seleção é sempre seguida, como a regra da quitação no Sienge pede.
  function antecipar(c, q) {
    const lista = q.aVencer || [];
    const vencidas = q.vencidas || [];
    const janela = q.janela || null;
    const pct = (a, b) => (b > 0 ? (Math.round(a / b * 1000) / 10).toLocaleString("pt-BR") : "0") + "%";
    const s1 = (n, a, b) => n + " " + (n === 1 ? a : b);
    let modo = lista.length > 6 ? "ult" : "todas";
    let n = Math.min(6, lista.length);
    const escolhidas = () => (modo === "todas" ? lista : modo === "prox" ? lista.slice(0, n) : lista.slice(-n));
    const contas = () => {
      const e = escolhidas();
      const orig = e.reduce((t, p) => t + p.valor, 0);
      const fin = e.reduce((t, p) => t + p.vp, 0);
      return { e, orig, desc: Math.max(0, orig - fin), total: q.totalVencidas + fin };
    };
    if (!lista.length) {
      corpoPainel(`<div class="an-vazio">Não há parcelas a vencer para antecipar neste contrato.</div>`);
      return;
    }
    const opcao = (m, t, sub) => `<button type="button" class="an-op ${modo === m ? "on" : ""}" data-m="${m}"><b>${t}</b><small>${sub}</small></button>`;
    const htmlDin = () => {
      const k = contas();
      return `<div class="an-card">
          <small>Você paga hoje</small>
          <div class="an-total">${brl(k.total)}</div>
          ${k.desc > 0.009 ? `<div class="an-eco">🎉 Você economiza <b>${brl(k.desc)}</b> (${pct(k.desc, k.orig)})</div>` : (c.semJuros === true ? `<div class="an-eco sem">Seu contrato é sem juros: você já comprou com o benefício de pagar parcelado o valor à vista.</div>` : `<div class="an-eco sem">Essas parcelas ainda não têm desconto.</div>`)}
          <div class="an-detalhe">${s1(k.e.length, "parcela", "parcelas")} de ${data(k.e[0].venc)}${k.e.length > 1 ? " a " + data(k.e[k.e.length - 1].venc) : ""}<br>
            sem desconto seria <s>${brl(k.orig + q.totalVencidas)}</s>${vencidas.length ? ` · inclui ${brl(q.totalVencidas)} em atraso` : ""}</div>
        </div>
        <details class="an-lista"><summary>Ver as ${s1(k.e.length, "parcela escolhida", "parcelas escolhidas")}</summary>
          ${k.e.map((p) => `<div class="an-lin"><div><b>${data(p.venc)}</b><small>${p.n ? "parcela " + esc(p.n) : ""}</small></div>
            <div class="an-lin-v">${p.valor - p.vp > 0.009 ? `<s>${brl(p.valor)}</s> <em>−${pct(p.valor - p.vp, p.valor)}</em>` : ""}<b>${brl(p.vp)}</b></div></div>`).join("")}
        </details>
        ${vencidas.length ? `<div class="an-janela bloq">🧾 Por uma limitação do Sienge, primeiro pague as parcelas vencidas; depois volte para antecipar.</div>
        <div class="an-rodape"><button type="button" class="btn lg" id="an-vencidas">Pagar as vencidas primeiro</button></div>`
        : janela && !janela.ok ? `<div class="an-janela bloq">📅 ${esc(janela.mensagem)}</div>`
        : `${janela && janela.mensagem ? `<div class="an-janela">📅 ${esc(janela.mensagem)}</div>` : ""}<div class="an-rodape"><button type="button" class="btn lg" id="an-seguir">Continuar · ${brl(k.total)}</button></div>`}`;
    };
    const htmlEscolher = () => {
      return `<p class="an-intro">${c.semJuros === true ? "Seu contrato é sem juros: você já comprou com o benefício de pagar parcelado o valor à vista. Você pode antecipar suas parcelas sem problemas. Simule abaixo." : "Pague antes do vencimento e ganhe desconto. Escolha abaixo e veja na hora quanto você economiza."}</p>
        ${vencidas.length ? `<div class="an-alerta">⚠️ ${s1(vencidas.length, "parcela em atraso entra", "parcelas em atraso entram")} junto: <b>${brl(q.totalVencidas)}</b> com multa e juros.</div>` : ""}
        <div class="an-passo">1. Quais parcelas?</div>
        <div class="an-ops">
          ${opcao("ult", "Últimas", c.semJuros === true ? "do fim do contrato" : "mais desconto")}
          ${opcao("prox", "Próximas", "alivia os próximos meses")}
          ${opcao("todas", "Todas", "quita o contrato")}
        </div>
        ${modo === "todas" ? "" : `<div class="an-passo">2. Quantas?</div>
        <div class="an-qtd">
          <button type="button" class="an-mm" data-d="-1" ${n <= 1 ? "disabled" : ""} aria-label="Menos uma">−</button>
          <div class="an-n"><b>${n}</b><small>${n === 1 ? "parcela" : "parcelas"} de ${lista.length}</small></div>
          <button type="button" class="an-mm" data-d="1" ${n >= lista.length ? "disabled" : ""} aria-label="Mais uma">+</button>
        </div>
        <input type="range" class="an-range" min="1" max="${lista.length}" value="${n}" aria-label="Quantidade de parcelas">`}
        <div id="an-din">${htmlDin()}</div>`;
    };
    const ligarEscolher = (raiz) => {
      raiz.querySelectorAll("[data-m]").forEach((b) => { b.onclick = () => { modo = b.getAttribute("data-m"); if (modo !== "todas" && n > lista.length) n = lista.length; render(); }; });
      raiz.querySelectorAll("[data-d]").forEach((b) => { b.onclick = () => { n = Math.max(1, Math.min(lista.length, n + Number(b.getAttribute("data-d")))); render(); }; });
      const r = raiz.querySelector(".an-range");
      if (r) r.oninput = () => {
        // Só a parte dos valores muda: redesenhar tudo soltaria o controle no meio do arrasto.
        n = Number(r.value) || 1;
        raiz.querySelector(".an-n b").textContent = n;
        raiz.querySelector(".an-n small").textContent = (n === 1 ? "parcela" : "parcelas") + " de " + lista.length;
        raiz.querySelectorAll("[data-d]").forEach((b) => { b.disabled = Number(b.getAttribute("data-d")) < 0 ? n <= 1 : n >= lista.length; });
        const din = raiz.querySelector("#an-din"), det = din.querySelector(".an-lista"), aberta = det && det.open;
        din.innerHTML = htmlDin();
        if (aberta) din.querySelector(".an-lista").open = true;
        ligarRodape(din);
      };
      ligarRodape(raiz);
    };
    const ligarRodape = (r) => {
      const sg = r.querySelector("#an-seguir"); if (sg) sg.onclick = conferir;
      const pv = r.querySelector("#an-vencidas"); if (pv) pv.onclick = () => painelBoletos(c);
    };
    const render = () => {
      const d0 = document.querySelector("#p-corpo .an-lista"), aberta = d0 && d0.open;
      corpoPainel(htmlEscolher(), ligarEscolher);
      if (aberta) { const d = document.querySelector("#p-corpo .an-lista"); if (d) d.open = true; }
    };
    const conferir = async (ev) => {
      const bt = ev.currentTarget; bt.disabled = true; bt.textContent = "Conferindo o valor…";
      const k = contas();
      try {
        const o = await api("antecipacao", { titulo: c.titulo, parcelas: k.e.map((p) => p.id) });
        corpoPainel(`<div class="an-passo">Confira o seu pedido</div>
          <div class="an-card">
            <small>Total a pagar</small>
            <div class="an-total">${brl(o.final)}</div>
            ${(o.desconto || 0) > 0.009 ? `<div class="an-eco">🎉 Desconto de <b>${brl(o.desconto)}</b></div>` : ""}
          </div>
          <div class="an-conf">
            <div><span>Contrato</span><b>${esc(c.empreendimento || "título " + c.titulo)}${c.unidades && c.unidades.length ? " · " + esc(c.unidades.join(", ")) : ""}</b></div>
            <div><span>Parcelas antecipadas</span><b>${k.e.length} · ${data(k.e[0].venc)}${k.e.length > 1 ? " a " + data(k.e[k.e.length - 1].venc) : ""}</b></div>
            ${vencidas.length ? `<div><span>Parcelas em atraso</span><b>${vencidas.length} · ${brl(q.totalVencidas)}</b></div>` : ""}
            <div><span>Valor sem desconto</span><b>${brl(o.original)}</b></div>
          </div>
          <div class="campo"><label>Quer deixar um recado? (opcional)</label><textarea id="an-msg" rows="2" maxlength="500" placeholder="Ex.: prefiro pagar até sexta-feira"></textarea></div>
          <p class="nota">O valor é de hoje, calculado pelo valor presente das parcelas. A equipe de cobrança confere e envia o boleto para você.</p>
          <div class="acoes an-acoes"><button type="button" class="btn sec" id="an-voltar">Voltar</button><button type="button" class="btn" id="an-pedir">Enviar pedido</button></div>`, (raiz) => {
          raiz.querySelector("#an-voltar").onclick = () => render();
          raiz.querySelector("#an-pedir").onclick = async (e2) => {
            const b2 = e2.currentTarget; b2.disabled = true; b2.textContent = "Enviando…";
            try {
              await api("pedido", { tipo: "antecipacao", titulo: c.titulo, detalhe: o, mensagem: raiz.querySelector("#an-msg").value });
              est.pedidos = null;
              corpoPainel(`<div class="an-fim"><div class="an-check">✓</div><b>Pedido enviado!</b>
                <p>A equipe de cobrança vai conferir e mandar o boleto de <b>${brl(o.final)}</b>. A resposta aparece em <b>Meus pedidos</b>.</p>
                <div class="acoes an-acoes"><button type="button" class="btn sec" id="an-fechar">Fechar</button><button type="button" class="btn" id="an-ped">Ver meus pedidos</button></div></div>`, (r3) => {
                r3.querySelector("#an-fechar").onclick = fecharPainel;
                r3.querySelector("#an-ped").onclick = painelPedidos;
              });
            } catch (e) { b2.disabled = false; b2.textContent = "Enviar pedido"; alert(e.message); }
          };
        });
        const pn = document.querySelector("#painel .painel"); if (pn) pn.scrollTop = 0;
      } catch (e) {
        bt.disabled = false; bt.textContent = "Continuar · " + brl(k.total);
        const box = document.createElement("div"); box.className = "erro"; box.textContent = e.message;
        bt.parentNode.insertBefore(box, bt);
      }
    };
    render();
  }

  /* 10/12/2026: renegociação com as regras do Integra (servidor: reneg-propostas). O cliente vê só as modalidades
     liberadas para o contrato dele, simula o sinal e as parcelas e manda o pedido; a cobrança confirma. */
  const RENEG_NOMES = {
    somar: ["Somar às próximas parcelas", "Depois do sinal, o saldo vira algumas parcelas, cada uma somada a uma das próximas que vão vencer. As outras parcelas continuam iguais."],
    diluir: ["Diluir nas parcelas que faltam", "Depois do sinal, o saldo é repartido entre todas as parcelas que ainda vão vencer. Cada uma fica um pouco maior."],
    deslocar: ["Acordo separado", "Depois do sinal, o saldo vira um acordo com parcelas próprias, e as parcelas do contrato passam para depois dele."],
    cartao: ["Cartão de crédito", "O valor em atraso no cartão, em até 12 vezes, sem entrada. A central manda o link de pagamento."]
  };
  const pmtR = (v, t, n) => { n = Math.max(0, Math.round(n || 0)); if (!(v > 0) || n < 1) return 0; if (!(t > 0) || n === 1) return v / n; const f = Math.pow(1 + t, n); return v * (t * f) / (f - 1); };
  const r2c = (v) => Math.round(v * 100) / 100;
  // 10/12/2026: transferência de titularidade (cessão de direitos). Documentos do novo titular para a análise de crédito:
  // CNH (ou RG + CPF), comprovante de endereço e certidão. Foto reduzida no celular antes de enviar.
  function reduzirArquivo(file) {
    return new Promise((ok, falha) => {
      const rd = new FileReader();
      rd.onerror = () => falha(new Error("Não consegui ler o arquivo."));
      if (!/^image\/(jpe?g|png|webp|heic|heif)/i.test(file.type)) {
        if (file.type !== "application/pdf") return falha(new Error("Envie uma foto ou um PDF."));
        if (file.size > 3.4 * 1024 * 1024) return falha(new Error("PDF grande demais (máximo 3,4 MB). Tire uma foto do documento."));
        rd.onload = () => ok(String(rd.result)); return rd.readAsDataURL(file);
      }
      rd.onload = () => {
        const img = new Image();
        img.onerror = () => falha(new Error("Não consegui abrir a foto. Tente outra."));
        img.onload = () => {
          const k = Math.min(1, 1600 / Math.max(img.width, img.height));
          const cv = document.createElement("canvas"); cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
          cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height);
          ok(cv.toDataURL("image/jpeg", 0.8));
        };
        img.src = String(rd.result);
      };
      rd.readAsDataURL(file);
    });
  }
  /* 12/12/2026 (Z39): documentos do contrato que já passaram pelo Integra (anexos do Sienge e termos lançados). */
  const DOC_IC = { contrato: "📜", cessao: "🔁", confissao: "🤝", aditamento: "✍️" };
  async function painelDocs(c) {
    painel("Documentos do contrato", `<div class="giro"></div><p class="sub" style="text-align:center">Procurando os documentos…</p>`);
    let o;
    try { o = await api("documentos", { titulo: c.titulo }); }
    catch (e) { return corpoPainel(`<div class="erro">${esc(e.message)}</div>`); }
    const L = o.documentos || [];
    const podeComp = !!(navigator.share && navigator.canShare);
    const html = `<p class="sub">${esc(unidsTxt(c))}${c.empreendimento ? " · " + esc(c.empreendimento) : ""}</p>
      ${L.length ? L.map((d) => `<div class="cs-doc dc-doc" data-doc="${esc(d.id)}"><span>${DOC_IC[d.tipo] || "📄"}</span><span class="cs-tx"><b>${esc(d.nome)}</b><small>${d.data ? "de " + data(d.data) : "PDF"}</small></span>
        <button type="button" class="btn sec cs-bt" data-baixar="${esc(d.id)}">Baixar</button>${podeComp ? `<button type="button" class="btn sec cs-bt" data-comp="${esc(d.id)}" aria-label="Compartilhar">↗</button>` : ""}</div>`).join("")
      : `<div class="vazio-doc">📂 Ainda não há documentos digitais deste contrato. Peça ao nosso time pelo Atendimento.</div>`}
      <div id="dc-res"></div>`;
    const pegar = async (id, bt) => {
      const txt = bt.textContent; bt.disabled = true; bt.textContent = "…";
      try { return await api("documento-baixar", { titulo: c.titulo, id }); }
      catch (e) { const r = document.getElementById("dc-res"); if (r) r.innerHTML = `<div class="erro">${esc(e.message)}</div>`; return null; }
      finally { bt.disabled = false; bt.textContent = txt; }
    };
    const blobDe = (x) => { const bin = atob(x.base64), u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i); return new Blob([u8], { type: x.tipo || "application/pdf" }); };
    corpoPainel(html, (raiz) => {
      raiz.querySelectorAll("[data-baixar]").forEach((b) => { b.onclick = async () => {
        const x = await pegar(b.getAttribute("data-baixar"), b); if (!x) return;
        if (x.url) { const w = window.open(x.url, "_blank"); if (!w) location.href = x.url; return; }
        const u = URL.createObjectURL(blobDe(x)); const a = document.createElement("a"); a.href = u; a.download = x.nome || "documento.pdf"; a.click();
      }; });
      raiz.querySelectorAll("[data-comp]").forEach((b) => { b.onclick = async () => {
        const x = await pegar(b.getAttribute("data-comp"), b); if (!x) return;
        try {
          const blob = x.base64 ? blobDe(x) : await (await fetch(x.url)).blob();
          const f = new File([blob], x.nome || "documento.pdf", { type: blob.type || "application/pdf" });
          if (navigator.canShare({ files: [f] })) await navigator.share({ files: [f], title: x.nome });
          else { const u = URL.createObjectURL(blob); const a = document.createElement("a"); a.href = u; a.download = f.name; a.click(); }
        } catch (e) { /* compartilhamento cancelado */ }
      }; });
    });
  }
  /* 12/12/2026 (Z39): lote quitado com registro: o cliente envia fotos ou o PDF da matrícula para o Relacionamento. */
  async function painelMatricula(c) {
    painel("Envie a matrícula", `<div class="giro"></div>`);
    let R;
    try { R = await api("registro-rascunho", {}); } catch (e) { return corpoPainel(`<div class="erro">${esc(e.message)}</div>`); }
    const st = { n: 0, arqs: [], msg: "" };
    const html = () => `<p class="sub">Que bom que o lote <b>${esc(nomeLote(c))}</b> já está registrado! Para atualizarmos o seu cadastro, envie <b>fotos de todas as páginas da matrícula</b> ou o <b>PDF</b> da matrícula.</p>
      ${st.arqs.map((a, k) => `<div class="cs-doc ok"><span>✅</span><span class="cs-tx"><b>Arquivo ${k + 1}</b><small>${esc(a)}</small></span></div>`).join("")}
      ${st.arqs.length < 5 ? `<div class="mt-add"><label class="btn sec">📷 Tirar foto<input type="file" accept="image/*" capture="environment" data-mt hidden></label>
        <label class="btn sec">📎 Escolher arquivo<input type="file" accept="image/*,application/pdf" data-mt hidden></label></div>
        <p class="sub" style="font-size:.8rem;margin-top:6px">Até 5 arquivos (fotos ou PDF de até 3,4 MB).</p>` : ""}
      <div id="mt-st"></div>
      <div class="campo"><label for="mt-msg">Recado (opcional)</label><textarea id="mt-msg" rows="2" maxlength="500">${esc(st.msg)}</textarea></div>
      <button type="button" class="btn lg" id="mt-env" ${st.arqs.length ? "" : "disabled"}>Enviar para o Relacionamento</button><div id="mt-res"></div>`;
    const ligar = (raiz) => {
      raiz.querySelectorAll("[data-mt]").forEach((inp) => { inp.onchange = async () => {
        const f = inp.files && inp.files[0]; if (!f) return;
        const box = raiz.querySelector("#mt-st"); box.innerHTML = `<p class="sub">Enviando…</p>`;
        st.msg = (raiz.querySelector("#mt-msg") || {}).value || "";
        try { const b64 = await reduzirArquivo(f); await api("registro-arquivo", { rascunho: R.rascunho, n: st.arqs.length + 1, base64: b64 }); st.arqs.push(f.name || "foto"); corpoPainel(html(), ligar); }
        catch (e) { box.innerHTML = `<div class="erro">${esc(e.message || "Não foi possível enviar.")}</div>`; }
      }; });
      raiz.querySelector("#mt-env").onclick = async (ev) => {
        const bt = ev.currentTarget; bt.disabled = true; bt.textContent = "Enviando…";
        try {
          const o = await api("registro-enviar", { titulo: c.titulo, rascunho: R.rascunho, mensagem: (raiz.querySelector("#mt-msg") || {}).value || "" });
          c.registro = { situacao: "enviado" }; est.pedidos = null; pintar();
          corpoPainel(`<div class="ok">Recebemos a matrícula! ✅ Protocolo <b>${esc(o.protocolo)}</b>.</div><p class="sub">O Relacionamento confere e atualiza o seu cadastro. Você acompanha em <b>Meus pedidos</b>.</p>`);
        } catch (e) { bt.disabled = false; bt.textContent = "Enviar para o Relacionamento"; raiz.querySelector("#mt-res").innerHTML = `<div class="erro">${esc(e.message)}</div>`; }
      };
    };
    corpoPainel(html(), ligar);
  }
  async function painelCessao(c) {
    painel("Transferir titularidade", `<div class="giro"></div><p class="sub" style="text-align:center">Vendo as condições do seu contrato…</p>`);
    let R;
    try { R = await api("cessao-opcoes", { titulo: c.titulo }); }
    catch (e) { return corpoPainel(`<div class="erro">${esc(e.message)}</div>${CANAIS}`, escritorio); }
    const txTaxa = R.taxa ? `Há uma taxa de cessão de <b>${brl(R.taxa.valor).replace(/,00$/, "")}</b> (valor de ${esc(R.taxa.ano)}), cobrada pela equipe depois da análise.` : "Há uma taxa de cessão, que a equipe informa depois da análise.";
    if (!R.pode) {
      return corpoPainel(`<div class="${R.andamento ? "ok" : "erro"}">${esc(R.motivo)}</div>
        ${R.andamento ? "" : `<div class="lista-acoes"><button type="button" class="acao-linha" id="cs-bol"><span class="al-ic">📄</span><span class="al-tx"><b>${R.atraso ? "Gerar boleto das vencidas" : "Ver o boleto deste mês"}</b></span><span class="al-seta">›</span></button></div>`}`, (raiz) => {
        const b1 = raiz.querySelector("#cs-bol"); if (b1) b1.onclick = () => painelBoletos(c);
      });
    }
    const st = { doc: "cnh", ec: "", feitos: {}, dados: { nome: "", cpf: "", email: "", celular: "" } };
    const item = (tipo, nome, dica) => `<div class="cs-doc${st.feitos[tipo] ? " ok" : ""}" data-doc="${tipo}"><span>${st.feitos[tipo] ? "✅" : "📎"}</span><span class="cs-tx"><b>${nome}</b><small>${st.feitos[tipo] ? "Enviado · toque para trocar" : dica}</small></span>
      <label class="btn sec cs-bt">${st.feitos[tipo] ? "Trocar" : "Enviar"}<input type="file" accept="image/*,application/pdf" data-up="${tipo}" hidden></label></div>`;
    const html = () => `<p class="sub">A transferência de titularidade é feita por <b>cessão de direitos</b>: o lote passa para outra pessoa, que vira o novo titular do contrato. A equipe faz a análise de crédito do novo titular. ${txTaxa}</p>
      <div class="grupo">Dados do novo titular</div>
      <div class="campo"><label for="cs-nome">Nome completo</label><input id="cs-nome" autocomplete="off" value="${esc(st.dados.nome)}"></div>
      <div class="campo"><label for="cs-cpf">CPF</label><input id="cs-cpf" inputmode="numeric" maxlength="14" value="${esc(st.dados.cpf)}"></div>
      <div class="campo"><label for="cs-email">E-mail</label><input id="cs-email" type="email" autocomplete="off" value="${esc(st.dados.email)}"></div>
      <div class="campo"><label for="cs-cel">Celular com DDD</label><input id="cs-cel" inputmode="tel" maxlength="15" value="${esc(st.dados.celular)}"></div>
      <div class="campo"><label>Estado civil</label><div class="chips">${[["solteiro", "Solteiro(a)"], ["casado", "Casado(a)"], ["uniao_estavel", "União estável"], ["divorciado", "Divorciado(a)"], ["viuvo", "Viúvo(a)"]].map(([k, t]) => `<button type="button" data-ec="${k}" class="${st.ec === k ? "on" : ""}">${t}</button>`).join("")}</div></div>
      <div class="grupo">Documentos do novo titular</div>
      <div class="chips" style="margin-bottom:8px"><button type="button" data-dc="cnh" class="${st.doc === "cnh" ? "on" : ""}">Tenho a CNH</button><button type="button" data-dc="rgcpf" class="${st.doc === "rgcpf" ? "on" : ""}">RG e CPF</button></div>
      ${st.doc === "cnh" ? item("cnh", "CNH", "Foto da CNH aberta (frente e verso) ou o PDF da CNH digital") : item("rg", "RG", "Foto do RG (frente e verso)") + item("cpf", "CPF", "Foto do CPF")}
      ${item("endereco", "Comprovante de endereço", "Conta de luz, água ou telefone recente")}
      ${item("certidao", st.ec === "casado" ? "Certidão de casamento" : st.ec ? "Certidão de nascimento" : "Certidão de casamento ou nascimento", st.ec === "casado" ? "Foto ou PDF da certidão de casamento" : "Foto ou PDF da certidão")}
      <button type="button" class="btn lg" id="cs-env">Enviar para análise</button><div id="cs-res"></div>
      <p class="sub" style="font-size:.8rem">Seus documentos ficam guardados com segurança e são usados só para a análise da transferência.</p>`;
    const guardar = (raiz) => { const v = (id) => (raiz.querySelector(id) || {}).value || ""; st.dados = { nome: v("#cs-nome"), cpf: v("#cs-cpf"), email: v("#cs-email"), celular: v("#cs-cel") }; };
    const ligar = (raiz) => {
      raiz.querySelectorAll("[data-ec]").forEach((b) => { b.onclick = () => { guardar(raiz); st.ec = b.getAttribute("data-ec"); corpoPainel(html(), ligar); }; });
      raiz.querySelectorAll("[data-dc]").forEach((b) => { b.onclick = () => { guardar(raiz); st.doc = b.getAttribute("data-dc"); corpoPainel(html(), ligar); }; });
      raiz.querySelectorAll("[data-up]").forEach((inp) => {
        inp.onchange = async () => {
          const f = inp.files && inp.files[0]; if (!f) return;
          const tipo = inp.getAttribute("data-up"), box = inp.closest(".cs-doc"), sm = box.querySelector("small");
          sm.textContent = "Enviando…";
          try {
            const b64 = await reduzirArquivo(f);
            await api("cessao-arquivo", { rascunho: R.rascunho, tipo, nome: f.name, base64: b64 });
            st.feitos[tipo] = true; guardar(raiz); corpoPainel(html(), ligar);
          } catch (e) { sm.textContent = e.message || "Não foi possível enviar."; sm.style.color = "#b91c1c"; }
        };
      });
      raiz.querySelector("#cs-env").onclick = async (ev) => {
        guardar(raiz);
        const bt = ev.currentTarget, res = raiz.querySelector("#cs-res");
        const falta = !st.ec ? "Escolha o estado civil do novo titular." : st.doc === "cnh" ? (!st.feitos.cnh ? "Envie a CNH do novo titular." : "") : (!st.feitos.rg || !st.feitos.cpf ? "Envie o RG e o CPF do novo titular." : "");
        const falta2 = falta || (!st.feitos.endereco ? "Envie o comprovante de endereço." : !st.feitos.certidao ? "Envie a certidão." : "");
        if (falta2) { res.innerHTML = `<div class="erro">${esc(falta2)}</div>`; return; }
        bt.disabled = true; bt.textContent = "Enviando…";
        try {
          const o = await api("cessao-enviar", { titulo: c.titulo, rascunho: R.rascunho, cessionario: Object.assign({ estadoCivil: st.ec }, st.dados) });
          est.pedidos = null;
          corpoPainel(`<div class="ok">Recebemos o seu pedido! ✅ Protocolo <b>${esc(o.protocolo)}</b>.</div>
            <p class="sub">A nossa equipe vai fazer a análise de crédito do novo titular e responder em <b>Meus pedidos</b>. Se faltar alguma coisa, a gente avisa.</p>`);
        } catch (e) { bt.disabled = false; bt.textContent = "Enviar para análise"; res.innerHTML = `<div class="erro">${esc(e.message)}</div>`; }
      };
    };
    corpoPainel(html(), ligar);
  }

  // 10/12/2026: troca de vencimento com as regras do Integra (10, 15 ou 20; em dia; vale a partir do mês que vem).
  async function painelVencimento(c) {
    painel("Trocar vencimento", `<div class="giro"></div><p class="sub" style="text-align:center">Vendo as regras do seu contrato…</p>`);
    let R;
    try { R = await api("vencimento-opcoes", { titulo: c.titulo }); }
    catch (e) { return corpoPainel(`<div class="erro">${esc(e.message)}</div>${CANAIS}`, escritorio); }
    if (!R.pode) {
      return corpoPainel(`<div class="${R.andamento ? "ok" : "erro"}">${esc(R.motivo)}</div>
        ${R.atraso ? `<div class="lista-acoes"><button type="button" class="acao-linha" id="vc-bol"><span class="al-ic">📄</span><span class="al-tx"><b>Gerar boleto das vencidas</b></span><span class="al-seta">›</span></button>
        <button type="button" class="acao-linha" id="vc-ren"><span class="al-ic">🤝</span><span class="al-tx"><b>Renegociar</b></span><span class="al-seta">›</span></button></div>` : R.andamento ? "" : CANAIS}`, (raiz) => {
        escritorio(raiz);
        const b1 = raiz.querySelector("#vc-bol"), b2 = raiz.querySelector("#vc-ren");
        if (b1) b1.onclick = () => painelBoletos(c);
        if (b2) b2.onclick = () => painelReneg(c);
      });
    }
    let dia = R.dias[0];
    // 13/12/2026: de/para em dois blocos, sem a frase do lançamento; linha do tempo depois de confirmar.
    const mesAno = (iso) => { const m = String(iso).slice(5, 7), a = String(iso).slice(0, 4); return (R.mes || "") + "/" + a; };
    const du = (n) => n + (n === 1 ? " dia útil" : " dias úteis");
    const passos = (o) => `<ol class="vc-passos">
        <li class="ok"><b>Pedido registrado</b></li>
        <li class="agora"><b>Assinar o termo</b><small>${o.assinatura === "clicksign" ? "pelo e-mail da Clicksign, até " + data(o.ateAssinar) : "a equipe envia o termo para você"}</small></li>
        <li><b>Análise da equipe</b><small>até ${du(o.prazoResolucao || 3)} depois da assinatura</small></li>
        <li><b>Troca concluída</b><small>você recebe o aviso aqui e no e-mail</small></li></ol>`;
    const html = () => `<p class="sub">Escolha o novo dia de vencimento:</p>
      <div class="chips">${R.dias.map((d) => `<button type="button" data-dia="${d}" class="${d === dia ? "on" : ""}">Dia ${d}</button>`).join("")}</div>
      <div class="vc-de-para">
        <div class="vc-dia"><span>Hoje</span><b>${R.diaAtual}</b><small>todo mês</small></div>
        <i aria-hidden="true">→</i>
        <div class="vc-dia novo"><span>Novo</span><b>${dia}</b><small>todo mês</small></div>
      </div>
      <p class="vc-frase">A partir de <b>${esc(mesAno(R.original))}</b>: a parcela de ${data(R.original)} passa para <b>${data(R.novoPor[dia])}</b>. A parcela deste mês não muda.</p>
      <p class="sub">${R.assinatura === "clicksign" ? "Você recebe o termo no e-mail <b>" + esc(R.email) + "</b> para assinar pelo celular, em até " + du(R.prazoAssinatura || 2) + "." : "A nossa equipe vai te enviar o termo para assinar."}</p>
      <button type="button" class="btn lg" id="vc-ok">Confirmar e assinar</button><div id="vc-res"></div>`;
    const ligar = (raiz) => {
      raiz.querySelectorAll("[data-dia]").forEach((b) => { b.onclick = () => { dia = Number(b.getAttribute("data-dia")); corpoPainel(html(), ligar); }; });
      raiz.querySelector("#vc-ok").onclick = async (ev) => {
        const bt = ev.currentTarget; bt.disabled = true; bt.textContent = "Preparando o termo…";
        try {
          const o = await api("vencimento-pedir", { titulo: c.titulo, dia });
          est.pedidos = null;
          corpoPainel(`<div class="ok">Pronto! ✅ Pedido de troca para o dia <b>${dia}</b> registrado.</div>
            ${o.assinatura === "clicksign" ? `<p class="sub">Enviamos o termo para o e-mail <b>${esc(o.email)}</b>. Abra o e-mail da Clicksign e assine pelo celular até <b>${data(o.ateAssinar)}</b>.</p>` : ""}
            ${passos(o)}<p class="sub">Acompanhe em Meus pedidos.</p>`);
        } catch (e) { bt.disabled = false; bt.textContent = "Confirmar e assinar"; raiz.querySelector("#vc-res").innerHTML = `<div class="erro">${esc(e.message)}</div>`; }
      };
    };
    corpoPainel(html(), ligar);
  }

  async function painelReneg(c) {
    painel("Renegociar dívida", `<div class="giro"></div><p class="sub" style="text-align:center">Vendo as condições do seu contrato…</p>`);
    let R;
    try { R = await api("reneg-propostas", { titulo: c.titulo }); }
    catch (e) { return corpoPainel(`<div class="erro">${esc(e.message)}</div>${CANAIS}`, escritorio); }
    if (R.semAtraso) return corpoPainel(`<div class="ok">Você está em dia neste contrato. 🎉 Não há parcelas em atraso para renegociar.</div>`);
    // 12/12/2026: topo em uma frase, sem a lista repetida de números.
    const cab = `<div class="rn-topo"><span>Você tem</span><b>${brl(R.total)}</b><span>em atraso neste contrato</span>
        <small>${R.qtdVencidas} parcela${R.qtdVencidas === 1 ? "" : "s"} (${brl(R.totalVencido)}) + ${brl(R.encargos)} de multa e juros (estimado)</small></div>`;
    const enviar = async (raiz, bt, detalhe) => {
      bt.disabled = true; const t0 = bt.textContent; bt.textContent = "Enviando…";
      try {
        await api("pedido", { tipo: "renegociacao", titulo: c.titulo, mensagem: (raiz.querySelector("#rn-msg") || {}).value || "", detalhe });
        raiz.querySelector("#rn-res").innerHTML = `<div class="ok">Pedido enviado. A equipe de cobrança vai confirmar a proposta e responder por aqui, em Meus pedidos.</div>`;
        bt.textContent = "Pedido enviado ✓"; est.pedidos = null;
      } catch (e) { bt.disabled = false; bt.textContent = t0; alert(e.message); }
    };
    if (R.bloqueado || !R.propostas.length) {
      return corpoPainel(`${cab}<div class="rn-calmo"><span class="rn-calmo-ic">💬</span><div><b>Vamos conversar sobre este contrato</b>
          <p>${esc(R.motivoBloqueio || "Para este contrato, a renegociação é feita com a nossa equipe. Peça uma proposta e respondemos por aqui.")}</p></div></div>
        <div class="campo"><label>Recado (opcional)</label><textarea id="rn-msg" rows="2" maxlength="500" placeholder="Ex.: consigo pagar R$ 500 por mês"></textarea></div>
        <button type="button" class="btn lg" id="rn-pedir">Pedir uma proposta</button><div id="rn-res"></div>
        <p class="rn-fale"><span>Prefere falar agora?</span><a href="tel:40202109">📞 4020-2109</a> <a href="https://wa.me/5540202109" target="_blank" rel="noopener">💬 WhatsApp</a></p>`, (raiz) => {
        raiz.querySelector("#rn-pedir").onclick = (ev) => enviar(raiz, ev.currentTarget, { modalidade: "avaliacao", total: R.total, totalVencido: R.totalVencido, encargos: R.encargos, bloqueado: !!R.bloqueado });
      });
    }
    // 11/12/2026: entrada em R$ ligada à barrinha (passo de 1%), antes e depois ao vivo, cartão pelas regras do Integra
    // (até o nº de vencidas, no máximo 12x, taxa da maquininha por bandeira, repassada quando o produto repassa).
    const st = { mod: R.propostas[0].mod, sinal: {}, valor: {}, n: {}, bandeira: "masterVisa" };
    R.propostas.forEach((p) => { st.sinal[p.mod] = p.sinalMin || 0; });
    const calc = () => {
      const p = R.propostas.find((x) => x.mod === st.mod);
      if (p.mod === "cartao") {
        const n = Math.min(Math.max(st.n.cartao || p.maxParcelas, 1), p.maxParcelas);
        const t = (p.tabela || []).find((x) => x.n === n && x.bandeira === st.bandeira) || { cobrado: R.total, parcela: r2c(R.total / n), taxa: 0, repassa: false };
        return { p, pct: 0, sinal: 0, saldo: R.total, n, nMin: 1, nMax: p.maxParcelas, parcela: t.parcela, cartao: t };
      }
      const vMin = r2c(R.total * p.sinalMin / 100), vMax = r2c(R.total * (p.sinalMax || 100) / 100);
      const sinal = st.valor[p.mod] != null ? Math.min(vMax, Math.max(vMin, st.valor[p.mod])) : r2c(R.total * st.sinal[p.mod] / 100);
      const pct = R.total > 0 ? Math.round(sinal / R.total * 1000) / 10 : 0;
      const saldo = r2c(R.total - sinal);
      let n, nMin = 1, nMax = 1;
      if (p.mod === "somar") { nMax = p.maxParcelas; n = Math.min(Math.max(st.n.somar || nMax, 1), nMax); }
      else if (p.mod === "diluir") { n = p.parcelas; nMin = nMax = n; }
      else {
        const teto = R.parcelaAtual * (p.tetoPct || 110) / 100;
        nMin = teto > 0.009 ? Math.max(1, Math.ceil((saldo - 0.004) / teto)) : 1;
        let g = 0; while (g++ < 240 && pmtR(saldo, R.taxa, nMin) > teto + 0.009) nMin++;
        nMax = Math.max(nMin, 36); n = Math.min(Math.max(st.n.deslocar || nMin, nMin), nMax);
      }
      return { p, pct, sinal, vMin, vMax, saldo, n, nMin, nMax, parcela: r2c(pmtR(saldo, R.taxa, n)) };
    };
    const atual = R.parcelaFutura || R.parcelaAtual || 0, faltam = R.qtdFuturas || 0;
    // 12/12/2026: tela em 3 passos (como pagar → entrada → como fica), sem tabela de 3 colunas.
    const RN_IC = { somar: "➕", diluir: "🧩", deslocar: "📆", cartao: "💳" };
    const prazoEnt = (() => { const d = new Date(); d.setDate(d.getDate() + 7); return String(d.getDate()).padStart(2, "0") + "/" + String(d.getMonth() + 1).padStart(2, "0"); })();
    const calcDe = (mod) => { const m0 = st.mod; st.mod = mod; const r = calc(); st.mod = m0; return r; };
    const exemplo = (mod) => {
      const r = calcDe(mod);
      if (mod === "cartao") return `Sem entrada · até ${r.nMax}x de ${brl(r.parcela)}`;
      if (mod === "deslocar") return `Entrada ${brl(r.sinal)} + acordo de ${r.n}x ${brl(r.parcela)}`;
      return `Entrada ${brl(r.sinal)} + ${r.n} parcela${r.n === 1 ? "" : "s"} de ${brl(atual + r.parcela)}`;
    };
    const comoFica = (r) => {
      const p = r.p;
      const agora = p.mod === "cartao"
        ? `<b>${r.n}x de ${brl(r.parcela)}</b> no cartão<small>${r.cartao.repassa && r.cartao.taxa > 0 ? "total " + brl(r.cartao.cobrado) + ", com a taxa do cartão" : "sem acréscimo"} · a central manda o link</small>`
        : `entrada de <b>${brl(r.sinal)}</b><small>pague até ${prazoEnt}</small>`;
      const eram = atual ? ` <s>eram ${brl(atual)}</s>` : "";
      const depois = p.mod === "somar" ? `<b>${r.n} parcela${r.n === 1 ? "" : "s"} de ${brl(atual + r.parcela)}</b>${eram}<small>depois, voltam as de ${brl(atual)}</small>`
        : p.mod === "diluir" ? `<b>${r.n} parcelas de ${brl(atual + r.parcela)}</b>${eram}`
        : p.mod === "deslocar" ? `<b>acordo de ${r.n}x ${brl(r.parcela)}</b><small>depois, voltam as parcelas de ${brl(atual)}</small>`
        : `<b>${faltam ? "parcelas de " + brl(atual) : "parcelas iguais"}</b><small>o atraso vai inteiro para o cartão</small>`;
      return `<div class="rn-fica"><div class="rn-fica-l"><span>Agora</span><div>${agora}</div></div>
        <div class="rn-fica-l"><span>Depois</span><div>${depois}</div></div>
        <div class="rn-fica-ok">✓ Seu contrato fica em dia</div></div>`;
    };
    const linhaResumo = (r) => r.p.mod === "somar" ? `${r.n} parcela${r.n === 1 ? "" : "s"} de <b>${brl(r.parcela)}</b>, somada${r.n === 1 ? "" : "s"} às próximas ${r.n === 1 ? "parcela" : r.n + " parcelas"}`
      : r.p.mod === "diluir" ? `Cada uma das <b>${r.n}</b> parcelas que faltam fica <b>${brl(r.parcela)}</b> maior`
      : r.p.mod === "deslocar" ? `Acordo de <b>${r.n}x de ${brl(r.parcela)}</b>; depois dele, voltam as parcelas do contrato`
      : `<b>${r.n}x de ${brl(r.parcela)}</b> no cartão (${r.cartao.bandeira === "eloAmex" ? "Elo / Amex" : "Master / Visa"}) · total ${brl(r.cartao.cobrado)}${r.cartao.repassa && r.cartao.taxa > 0 ? ` · inclui a taxa do cartão de ${String(r.cartao.taxa).replace(".", ",")}%` : " · sem acréscimo"}`;
    const dinamico = (r) => comoFica(r);
    const rotBotao = (r) => r.p.mod === "cartao" ? `Quero esta proposta · ${r.n}x ${brl(r.parcela)}` : `Quero esta proposta · entrada ${brl(r.sinal)}`;
    const rapidos = (r) => {
      const p = r.p, max = p.sinalMax || 100;
      const op = [["Mínima", p.sinalMin]].concat([25, 50].filter((x) => x > p.sinalMin && x <= max).map((x) => [x + "%", x]));
      return op.length > 1 ? `<div class="rn-rap">${op.map(([t, v]) => `<button type="button" data-q="${v}" class="${Math.round(r.pct) === Math.round(v) ? "on" : ""}">${t}</button>`).join("")}</div>` : "";
    };
    const html = () => {
      const r = calc(), p = r.p;
      const um = R.propostas.length > 1;
      return `${cab}
        <div class="rn-passo"><i>1</i>Como você prefere pagar?</div>
        <div class="rn-mods">${R.propostas.map((x) => `<button type="button" data-mod="${x.mod}" class="rn-mod${x.mod === st.mod ? " on" : ""}"${um ? "" : " disabled"}>
          <span class="rn-mod-ic">${RN_IC[x.mod] || "🤝"}</span><span class="rn-mod-tx"><b>${esc(RENEG_NOMES[x.mod][0])}</b>
          <small>${esc(x.mod === "cartao" ? "O valor em atraso no cartão, sem entrada, em até " + x.maxParcelas + "x." : RENEG_NOMES[x.mod][1].replace(/^Depois do sinal, /, "Depois da entrada, "))}</small>
          <em>${exemplo(x.mod)}</em></span><span class="rn-mod-ck">${x.mod === st.mod ? "✓" : ""}</span></button>`).join("")}</div>
        ${p.mod !== "cartao" ? `<div class="rn-passo"><i>2</i>Quanto você pode dar de entrada?</div>
          <div class="campo rn-campo"><div class="rn-ent"><span>R$</span><input type="text" inputmode="decimal" id="rn-val" value="${r.sinal.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}" aria-label="Valor da entrada"><b id="rn-pct">${String(r.pct).replace(".", ",")}%</b></div>
          ${p.sinalMax > p.sinalMin ? `<input type="range" id="rn-ent" min="${p.sinalMin}" max="${p.sinalMax}" step="1" value="${Math.round(r.pct)}">` : ""}
          ${rapidos(r)}<small class="rn-dica" id="rn-dica">A entrada mínima é ${brl(r.vMin)}.</small></div>`
        : `<div class="rn-passo"><i>2</i>Qual a bandeira do seu cartão?</div>
          <div class="chips">${[["masterVisa", "Master / Visa"], ["eloAmex", "Elo / Amex"]].map(([k, t]) => `<button type="button" data-band="${k}" class="${st.bandeira === k ? "on" : ""}">${t}</button>`).join("")}</div>`}
        ${(p.mod === "somar" || p.mod === "deslocar" || p.mod === "cartao") && r.nMax > r.nMin ? `<div class="campo rn-campo"><label><span>Em quantas parcelas?</span><b id="rn-nx">${r.n}x</b></label><input type="range" id="rn-n" min="${r.nMin}" max="${r.nMax}" step="1" value="${r.n}"></div>` : ""}
        <div class="rn-passo"><i>3</i>Como fica</div>
        <div id="rn-din">${dinamico(r)}</div>
        <details class="rn-mais"><summary>Ver detalhes da simulação</summary>
          <p id="rn-lr">${linhaResumo(r)}</p>
          <p class="nota">${p.mod !== "cartao" ? `Simulação com ${R.taxaDoContrato ? "a taxa do seu contrato" : "taxa de"} ${(R.taxa * 100).toLocaleString("pt-BR", { maximumFractionDigits: 4 })}% ao mês. ` : ""}A proposta final é confirmada pela equipe de cobrança.</p></details>
        <details class="rn-mais"><summary>Adicionar um recado</summary>
          <textarea id="rn-msg" rows="2" maxlength="500" placeholder="Ex.: prefiro pagar todo dia 10"></textarea></details>
        <div class="barra-fixa rn-barra"><button type="button" class="btn lg" id="rn-pedir">${rotBotao(r)}</button></div><div id="rn-res"></div>`;
    };
    const ligar = (raiz) => {
      const redesenha = () => { const m = raiz.querySelector("#rn-msg").value; corpoPainel(html(), ligar); const t = document.getElementById("rn-msg"); t.value = m; if (m) t.closest("details").open = true; };
      // Só os números mudam (o campo e a barrinha não perdem o foco no meio da digitação ou do arrasto).
      const atualiza = (deOnde) => {
        const r = calc();
        raiz.querySelector("#rn-din").innerHTML = dinamico(r);
        const pc = raiz.querySelector("#rn-pct"); if (pc) pc.textContent = String(r.pct).replace(".", ",") + "%";
        const nx = raiz.querySelector("#rn-nx"); if (nx) nx.textContent = r.n + "x";
        const rg = raiz.querySelector("#rn-ent"); if (rg && deOnde !== "range") rg.value = Math.round(r.pct);
        const vl = raiz.querySelector("#rn-val"); if (vl && deOnde !== "valor") vl.value = r.sinal.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        const rn = raiz.querySelector("#rn-n"); if (rn && (Number(rn.min) !== r.nMin || Number(rn.max) !== r.nMax)) { rn.min = r.nMin; rn.max = r.nMax; rn.value = r.n; }
        const lr = raiz.querySelector("#rn-lr"); if (lr) lr.innerHTML = linhaResumo(r);
        const bp = raiz.querySelector("#rn-pedir"); if (bp && !bp.disabled) bp.textContent = rotBotao(r);
        raiz.querySelectorAll("[data-q]").forEach((q) => q.classList.toggle("on", Math.round(r.pct) === Math.round(Number(q.getAttribute("data-q")))));
        return r;
      };
      raiz.querySelectorAll("[data-mod]").forEach((b) => { b.onclick = () => { st.mod = b.getAttribute("data-mod"); redesenha(); }; });
      raiz.querySelectorAll("[data-band]").forEach((b) => { b.onclick = () => { st.bandeira = b.getAttribute("data-band"); redesenha(); }; });
      raiz.querySelectorAll("[data-q]").forEach((q) => { q.onclick = () => { st.sinal[st.mod] = Number(q.getAttribute("data-q")); st.valor[st.mod] = null; atualiza(); }; });
      const ent = raiz.querySelector("#rn-ent");
      if (ent) ent.oninput = () => { st.sinal[st.mod] = Number(ent.value); st.valor[st.mod] = null; atualiza("range"); };
      const val = raiz.querySelector("#rn-val");
      if (val) {
        val.oninput = () => {
          const v = Number(String(val.value).replace(/\./g, "").replace(",", ".").replace(/[^\d.]/g, ""));
          if (!Number.isFinite(v)) return;
          st.valor[st.mod] = v;
          const r = atualiza("valor");
          const dica = raiz.querySelector("#rn-dica");
          if (dica) { dica.classList.toggle("alerta-min", v < r.vMin - 0.004); dica.textContent = v > r.vMax + 0.004 ? "A entrada máxima é " + brl(r.vMax) + "." : "A entrada mínima é " + brl(r.vMin) + "."; }
        };
        val.onblur = () => { const r = calc(); val.value = r.sinal.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); st.valor[st.mod] = r.sinal; };
      }
      const rn = raiz.querySelector("#rn-n"); if (rn) rn.oninput = () => { st.n[st.mod] = Number(rn.value); atualiza("n"); };
      raiz.querySelector("#rn-pedir").onclick = (ev) => {
        const r = calc();
        enviar(raiz, ev.currentTarget, Object.assign({ modalidade: r.p.mod, modalidadeNome: RENEG_NOMES[r.p.mod][0], total: R.total, totalVencido: R.totalVencido, encargos: R.encargos,
          entradaPct: r.pct || 0, entrada: r.sinal, saldo: r.saldo, parcelas: r.n, valorParcela: r.parcela, taxaMes: r.p.mod === "cartao" ? 0 : R.taxa, pctPago: R.pctPago, pmp: R.pmp, acordos: R.acordos },
          r.cartao ? { bandeira: r.cartao.bandeira, taxaCartaoPct: r.cartao.taxa, taxaRepassada: r.cartao.repassa, valorCobrado: r.cartao.cobrado } : {}));
      };
    };
    corpoPainel(html(), ligar);
  }

  /* 11/12/2026: transferência de saldo. Com 2 ou mais contratos ativos e algum em atraso, o cliente devolve um lote
     e 90% do que pagou nele (menos as despesas em aberto, conferidas pela equipe) abate o saldo do contrato que fica:
     primeiro as vencidas, depois as últimas parcelas. Simulação no servidor; vira pedido para a cobrança. */
  const ativos = () => (est.dados.contratos || []).filter((c) => !c.erro && !ehQuitado(c) && ((c.vencidas || []).length || c.qtdAVencer));
  const podeTransferir = () => { const a = ativos(); return a.length >= 2 && a.some((c) => (c.vencidas || []).length); };
  function painelTransferencia(c0) {
    const L = ativos();
    const st = { destino: (c0 && L.some((x) => x.titulo === c0.titulo) ? c0 : L.find((x) => (x.vencidas || []).length) || L[0]).titulo, origem: "" };
    st.origem = (L.find((x) => x.titulo !== st.destino) || {}).titulo;
    const nomeC = (c) => esc((c.unidades || []).join(", ") || "título " + c.titulo) + `<small>${esc(c.empreendimento || "")}${(c.vencidas || []).length ? " · " + c.vencidas.length + " em atraso" : " · em dia"}</small>`;
    const escolha = () => `<p class="sub" style="margin:0 0 8px">Você devolve um lote e <b>90% do valor pago nele</b> (menos as despesas em aberto, como IPTU e taxa associativa) abate o saldo do contrato que continua com você.</p>
      <div class="grupo">Lote que você vai devolver</div>
      <div class="tr-ops">${L.map((c) => `<button type="button" class="tr-op${c.titulo === st.origem ? " on" : ""}" data-orig="${esc(c.titulo)}" ${c.titulo === st.destino ? "disabled" : ""}>↩️ ${nomeC(c)}</button>`).join("")}</div>
      <div class="grupo">Lote que continua com você</div>
      <div class="tr-ops">${L.map((c) => `<button type="button" class="tr-op${c.titulo === st.destino ? " on" : ""}" data-dest="${esc(c.titulo)}" ${c.titulo === st.origem ? "disabled" : ""}>🏡 ${nomeC(c)}</button>`).join("")}</div>
      <div id="tr-res"><div class="giro"></div></div>`;
    const resultado = (o) => {
      const D = o.destino, O = o.origem;
      const parcial = o.parcial ? `<p class="nota">A parcela de ${data(o.parcial.venc)} fica abatida em parte (${brl(o.parcial.abatido)} de ${brl(o.parcial.vp)}).</p>` : "";
      return `<div class="tr-fluxo"><div><small>Você pagou no lote devolvido</small><b>${brl(O.pago)}</b></div><span>→</span>
          <div><small>Devolução de ${o.pct}%</small><b class="pos">${brl(o.devolucao)}</b></div></div>
        <div class="aviso-jur">🧾 ${esc(o.despesas)}</div>
        <div class="rn-ad"><div class="rn-ad-cab"><span>${esc(D.unidade || "Contrato que fica")}</span><b>Hoje</b><b>Depois</b></div>
          <div class="rn-ad-l"><span>Em atraso</span><span class="${D.vencidas ? "neg" : ""}">${D.vencidas ? D.vencidas + " parc. · " + brl(D.totalVencidas) : "—"}</span><span class="pos">${D.vencidas ? (o.vencidasQuitadas >= D.vencidas ? "R$ 0,00 ✓" : (D.vencidas - o.vencidasQuitadas) + " parc.") : "—"}</span></div>
          <div class="rn-ad-l"><span>Parcelas a vencer</span><span>${D.aVencer}</span><span>${D.parcelasRestantes}</span></div>
          <div class="rn-ad-l"><span>Última parcela</span><span>${D.fimAtual ? data(D.fimAtual) : "—"}</span><span>${D.fimNovo ? data(D.fimNovo) : "quitado 🎉"}</span></div>
          <div class="rn-ad-l"><span>Saldo (valor presente)</span><span>${brl(D.saldoVp)}</span><span class="pos">${brl(o.saldoDepois)}</span></div></div>
        ${parcial}${o.sobra > 0.009 ? `<div class="ok">O valor cobre todo o saldo e ainda sobram ${brl(o.sobra)}, que são devolvidos a você.</div>` : ""}
        <p class="nota">O lote ${esc(O.unidade || "devolvido")} volta para a Moura Leite (distrato). Simulação de hoje: a equipe confere as despesas, confirma os valores e envia os documentos para assinar.</p>
        <div class="campo"><label>Mensagem (opcional)</label><textarea id="tr-msg" rows="2" maxlength="500"></textarea></div>
        <button type="button" class="btn lg" id="tr-pedir">Quero transferir o saldo</button><div id="tr-fim"></div>`;
    };
    const simular = async (raiz) => {
      const box = raiz.querySelector("#tr-res");
      try {
        const o = await api("transferencia-simular", { origem: st.origem, destino: st.destino });
        if (!box.isConnected) return;
        box.innerHTML = resultado(o);
        box.querySelector("#tr-pedir").onclick = async (ev) => {
          const b = ev.currentTarget; b.disabled = true; b.textContent = "Enviando…";
          try {
            await api("pedido", { tipo: "renegociacao", titulo: st.origem, mensagem: box.querySelector("#tr-msg").value, detalhe: { modalidade: "transferencia", destino: st.destino } });
            est.pedidos = null; b.textContent = "Pedido enviado ✓";
            box.querySelector("#tr-fim").innerHTML = `<div class="ok">Pedido enviado. A equipe de cobrança confere as despesas e responde por aqui, em Meus pedidos.</div>`;
          } catch (e) { b.disabled = false; b.textContent = "Quero transferir o saldo"; box.querySelector("#tr-fim").innerHTML = `<div class="erro">${esc(e.message)}</div>`; }
        };
      } catch (e) { if (box.isConnected) box.innerHTML = `<div class="erro">${esc(e.message)}</div>`; }
    };
    const ligar = (raiz) => {
      raiz.querySelectorAll("[data-orig]").forEach((b) => { b.onclick = () => { st.origem = b.getAttribute("data-orig"); corpoPainel(escolha(), ligar); }; });
      raiz.querySelectorAll("[data-dest]").forEach((b) => { b.onclick = () => { st.destino = b.getAttribute("data-dest"); if (st.origem === st.destino) st.origem = (L.find((x) => x.titulo !== st.destino) || {}).titulo; corpoPainel(escolha(), ligar); }; });
      simular(raiz);
    };
    painel("Transferir saldo entre contratos", escolha(), ligar);
  }

  // 16/12/2026: troca de endereço, telefone e e-mail: barra de etapas, datas de cada etapa e "Continuar" quando falta o cliente.
  function htmlFluxoCad(p) {
    const d = p.detalhe, et = d.etapas || [], n = Number(d.passo) || 0;
    const fim = ["cancelado", "expirado", "recusado"].includes(d.etapa);
    const bloco = { endereco: "endereco", telefone: "telefones", email: "email" }[d.fluxo];
    const falta = !fim && (d.etapa === "pedido" || (d.fluxo === "endereco" && d.etapa === "comprovante"));
    return `<div class="vc-barra cad-barra" style="grid-template-columns:repeat(${et.length || 1},1fr)" title="Etapa ${n} de ${et.length}">${et.map((t, i) => `<span class="${!fim && i < n ? "ok" : ""}">${esc(t)}</span>`).join("")}</div>
      ${(d.hist || []).length ? `<ul class="cad-hist">${d.hist.map((h) => `<li><b>${esc(h.etapa)}</b> · ${esc(new Date(h.em).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }))}</li>`).join("")}</ul>` : ""}
      ${falta && !est.previa ? `<button type="button" class="btn sec ped-baixar" data-cadcont="${bloco}">Continuar</button>` : ""}`;
  }
  async function painelPedidos() {
    painel("Meus pedidos", `<div class="giro"></div>`);
    try {
      const o = await api("pedidos");
      const ST = { novo: "Recebido", em_atendimento: "Em atendimento", concluido: "Concluído", recusado: "Não aprovado", refazer: "Envie de novo" };
      corpoPainel(o.pedidos.length ? o.pedidos.map((p) => `<div class="pedido"><b>${p.tipo === "antecipacao" ? "⏩ Antecipação" : p.tipo === "documento" ? "🤖 " + esc((p.detalhe && p.detalhe.nome) || "Documento") : p.tipo === "cessao" ? "🔁 Transferência de titularidade" : p.tipo === "registro" ? "📄 Matrícula do lote quitado" : p.tipo === "vencimento" ? "📅 Troca de vencimento" + (p.detalhe && p.detalhe.dia ? " · dia " + esc(p.detalhe.dia) : "") : p.detalhe && p.detalhe.fluxo ? ({ endereco: "🏠 Troca de endereço", telefone: "📱 Troca de telefone", email: "✉️ Troca de e-mail" }[p.detalhe.fluxo] || "✏️ Troca de dados") : p.tipo === "atendimento" ? "💬 Atendimento" + (p.detalhe && p.detalhe.assunto ? " · " + esc(p.detalhe.assunto) : "") : p.detalhe && p.detalhe.modalidade === "transferencia" ? "🔄 Transferência de saldo" : "🤝 Renegociação"}</b>${p.titulo ? " · título " + esc(p.titulo) : ""}
          <div class="sub">${data(String(p.criado_em).slice(0, 10))} · <b>${esc(ST[p.status] || p.status)}</b></div>
          ${p.tipo === "vencimento" && p.detalhe && p.detalhe.passo ? `<div class="vc-barra" title="Etapa ${p.detalhe.passo} de 4">${["Pedido", "Assinatura", "Análise", "Concluída"].map((t, i) => `<span class="${i < p.detalhe.passo ? "ok" : ""}">${t}</span>`).join("")}</div>` : ""}
          ${p.detalhe && p.detalhe.fluxo ? htmlFluxoCad(p) : ""}
          ${p.resposta ? `<div class="resp">${esc(p.resposta)}</div>` : ""}${p.tipo === "documento" && p.status === "concluido" && !(p.detalhe && p.detalhe.envelopeId) ? `<button type="button" class="btn sec ped-baixar" data-dpbaixar="${esc(p.id)}">📄 Baixar</button>` : ""}</div>`).join("") : `<p class="sub">Você ainda não enviou pedidos.</p>`);
      document.querySelectorAll("[data-cadcont]").forEach((bt) => (bt.onclick = async () => {
        bt.disabled = true;
        try { if (!est.cadastro) est.cadastro = await api("cadastro"); painel("Meus dados", ""); dadosEditar(est.cadastro, bt.getAttribute("data-cadcont")); }
        catch (e) { bt.disabled = false; alert(e.message); }
      }));
      document.querySelectorAll("[data-dpbaixar]").forEach((bt) => (bt.onclick = async () => {
        bt.disabled = true;
        try { abrirLink(await api("docpadrao-baixar", { id: Number(bt.getAttribute("data-dpbaixar")) || bt.getAttribute("data-dpbaixar") })); } catch (e) { alert(e.message); }
        bt.disabled = false;
      }));
    } catch (e) { corpoPainel(`<div class="erro">${esc(e.message)}</div>`); }
  }

  // 11/12/2026: relógio de 15 s: sessão parada e chat parado (veja verChatParado).
  if (est.sim) { try { sessionStorage.removeItem(CHAT_CHAVE); } catch (e) {} }
  if (sessaoParada()) sair(true);
  setInterval(() => { if (sessaoParada()) { sair(); return; } verChatParado(); }, 15000);
  if (est.token) { marcarUso(); carregar(); } else confPronta.then(() => { const c = document.getElementById("cpf"); if (!est.token && est.passo === "cpf" && c && !c.value && !document.getElementById("digital") && temDigitalAqui()) telaEntrar("cpf"); });
  if (!est.token) telaEntrar("cpf");
})();
