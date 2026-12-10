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

  try { const s = JSON.parse(localStorage.getItem(CHAVE) || "null"); if (s && s.token && s.ate > Date.now()) { est.token = s.token; est.nome = s.nome || ""; est.previa = !!s.previa; } } catch (e) {}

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
  function telaEntrar(passo, msg, erro) {
    est.passo = passo || "cpf";
    app.innerHTML = `<div class="entrar">
      <img src="/vistoria-app/icone-192.png?v=2" alt="">
      <h1>Área do cliente</h1>
      ${est.passo === "cpf" ? `<p>Extrato, boletos, informe de rendimentos, antecipação e renegociação.</p>
        <label for="cpf">CPF do comprador</label>
        <input id="cpf" inputmode="numeric" autocomplete="username" placeholder="000.000.000-00" value="${esc(cpfFmt(est.cpf || ""))}">
        <button type="button" class="btn lg" id="enviar">Receber código por e-mail</button>`
      : `<p>${msg ? esc(msg) : "Enviamos um código de 6 dígitos para o seu e-mail."}</p>
        <label for="cod">Código</label>
        <input id="cod" class="codigo" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="••••••">
        <button type="button" class="btn lg" id="ok">Entrar</button>
        <button type="button" class="link" id="voltar">Trocar CPF ou pedir outro código</button>`}
      ${erro ? `<div class="erro">${esc(erro)}</div>` : ""}
      <div class="rod">Moura Leite · seus dados ficam protegidos e só você vê os seus contratos.</div>
    </div>`;
    if (est.passo === "cpf") {
      const i = document.getElementById("cpf");
      i.oninput = () => { i.value = cpfFmt(i.value); };
      i.onkeydown = (e) => { if (e.key === "Enter") pedir(); };
      document.getElementById("enviar").onclick = pedir;
      i.focus();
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
      if (!j.ok) return telaEntrar("cpf", "", j.msg || "Não foi possível enviar o código.");
      telaEntrar("codigo", "Enviamos um código de 6 dígitos para " + j.email + ". Ele vale por 10 minutos.");
    } catch (e) { telaEntrar("cpf", "", e.message); }
  }
  async function confirmar() {
    const codigo = so(document.getElementById("cod").value);
    if (codigo.length !== 6) return;
    const b = document.getElementById("ok"); b.disabled = true; b.textContent = "Entrando…";
    try {
      const j = await api("entrar", { cpf: est.cpf, codigo });
      est.token = j.token; est.nome = j.nome || "";
      try { localStorage.setItem(CHAVE, JSON.stringify({ token: j.token, nome: est.nome, ate: Date.now() + 115 * 60 * 1000 })); } catch (e) {}
      carregar();
    } catch (e) { telaEntrar("codigo", "", e.message); }
  }
  function sair(silencioso) {
    if (!silencioso && est.token) api("sair").catch(() => {});
    est.token = ""; est.dados = null; est.pedidos = null;
    try { localStorage.removeItem(CHAVE); } catch (e) {}
    // Visualização da equipe: volta para a Cobrança (a aba foi aberta por ela).
    if (est.previa) { est.previa = false; try { window.close(); } catch (e) {} setTimeout(() => { location.href = "/vistoria-app/#cobranca"; }, 150); return; }
    telaEntrar("cpf");
  }

  /* ---------------- principal ---------------- */
  async function carregar() {
    est.carregando = true; est.erro = "";
    pintar();
    try { est.dados = await api("contratos"); if (est.dados.nome) est.nome = est.dados.nome; }
    catch (e) { est.erro = e.message; }
    est.carregando = false;
    if (est.token) pintar();
    if (est.dados && est.dados.contratos && est.dados.contratos.length) { verQuitacoes(); carregarAlertas(); }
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
    const opc = { body: corpo, tag, icon: "/vistoria-app/icone-192.png?v=2", badge: "/vistoria-app/badge-96.png?v=2", data: { url: "/vistoria-app/cliente.html" } };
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
  function fecharQuitacao(t) {
    if (!est.previa) { const l = lidosQt(); if (l.indexOf(t) < 0) l.push(t); try { localStorage.setItem(CHAVE_QT, JSON.stringify(l)); } catch (e) {} }
    est.quitacoes = (est.quitacoes || []).filter((c) => c.titulo !== t);
    pintar();
  }
  function htmlQuitacoes() {
    const podeAtivar = "Notification" in window && Notification.permission === "default" && !est.previa;
    const ativar = podeAtivar && (est.dados.contratos || []).some((c) => !ehQuitado(c))
      ? `<button type="button" class="btn sec" id="g-notif">🔔 Receber avisos no celular</button>` : "";
    const cards = (est.quitacoes || []).map((c) => `<div class="quitado-card">
        <div class="qc-ic">🎉</div>
        <b>Parabéns! Seu lote está quitado.</b>
        <p>${esc(nomeLote(c))}${c.quitadoEm ? " · quitado em " + data(c.quitadoEm) : ""}</p>
        <small>Obrigado por confiar na Moura Leite. Para a escritura, fale com a nossa central pelos canais abaixo.</small>
        <button type="button" class="btn" data-qt-ok="${esc(c.titulo)}">Obrigado!</button>
      </div>`).join("");
    return cards + ativar;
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
  function htmlAlertas() {
    const A = est.alertas;
    if (!A) return "";
    if (A.lendo) return `<div class="alerta lendo"><span class="ic">🔔</span><span>Conferindo os próximos vencimentos…</span></div>`;
    return A.lista.map((a) => {
      const c = (est.dados.contratos || []).find((x) => x.titulo === a.titulo) || {};
      const quando = a.dias === 0 ? "vence hoje" : a.dias === 1 ? "vence amanhã" : "vence em " + a.dias + " dias";
      const txt = a.st === "pronto" ? "O boleto já está disponível." : a.st === "gerado" ? "Geramos o boleto para você agora." : a.st === "gerando" ? "Geramos o boleto; ele fica disponível em alguns minutos." : "O boleto ainda não está disponível. Fale com a nossa central pelos canais abaixo.";
      const ok = a.st === "pronto" || a.st === "gerado";
      return `<div class="alerta ${a.dias <= 2 ? "urg" : ""}"><span class="ic">🔔</span><span><b>Parcela de ${brl(a.valor)} ${quando}</b><small>${esc(c.empreendimento || "título " + a.titulo)} · ${esc(txt)}</small></span>
        ${ok ? `<button type="button" class="btn" data-al-bol="${esc(a.titulo)}|${esc(a.parcela)}">Boleto</button>` : ""}</div>`;
    }).join("");
  }

  function pintar() {
    if (!est.token) return telaEntrar("cpf");
    const D = est.dados;
    let corpo = "";
    if (est.carregando) corpo = `<div class="giro"></div><p class="sub" style="text-align:center">Buscando os seus contratos…</p>`;
    else if (est.erro) corpo = `<div class="erro">${esc(est.erro)}</div><button type="button" class="btn sec" id="tentar">Tentar de novo</button>`;
    else if (D) {
      corpo = `${htmlQuitacoes()}${htmlAlertas()}<div class="geral">
          <button type="button" class="acao" id="g-atend"><span class="ic">💬</span><b>Abrir atendimento</b><small>Central de relacionamento</small></button>
          <button type="button" class="acao" id="g-pedidos"><span class="ic">📬</span><b>Meus pedidos</b><small>Atendimentos e simulações</small></button>
          <button type="button" class="acao" id="g-informe"><span class="ic">📑</span><b>Informe de rendimentos</b><small>Para o Imposto de Renda</small></button>
          <button type="button" class="acao" id="g-canais"><span class="ic">📞</span><b>Canais de atendimento</b><small>Telefone, WhatsApp e e-mail</small></button>
        </div>
        ${D.contratos.length ? htmlContratos(D.contratos) : `<div class="card"><b>Nenhum contrato em aberto encontrado.</b><p class="sub">Se você tem um contrato com a Moura Leite e ele não aparece aqui, fale com a nossa equipe.</p></div>`}`;
    }
    app.innerHTML = `<header><img src="/vistoria-app/icone-192.png?v=2" alt=""><div class="tit"><b>Área do cliente</b><span>Moura Leite</span></div><button type="button" id="sair">${est.previa ? "Fechar" : "Sair"}</button></header>
      ${est.previa ? `<div class="faixa-previa">👁 <b>Visualização da equipe</b>: você está vendo o que o cliente vê. Boleto novo e envio de pedidos ficam desligados.</div>` : ""}
      <main><div class="ola">Olá, ${esc(primeiro(est.nome) || "cliente")}</div>${corpo}</main>`;
    document.getElementById("sair").onclick = () => sair();
    const t = document.getElementById("tentar"); if (t) t.onclick = carregar;
    const gi = document.getElementById("g-informe"); if (gi) gi.onclick = painelInforme;
    const gp = document.getElementById("g-pedidos"); if (gp) gp.onclick = painelPedidos;
    const ga = document.getElementById("g-atend"); if (ga) ga.onclick = () => painelAtendimento();
    const gc = document.getElementById("g-canais"); if (gc) gc.onclick = painelCanais;
    app.querySelectorAll("[data-qt-ok]").forEach((b) => { b.onclick = () => fecharQuitacao(b.getAttribute("data-qt-ok")); });
    const gn = document.getElementById("g-notif");
    if (gn) gn.onclick = async () => {
      try { await registrarSw(); await Notification.requestPermission(); } catch (e) {}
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
      };
    });
  }

  // Vários contratos (10/12/2026): resumo no topo + lista para escolher; abaixo só o contrato escolhido.
  // Ordem: em atraso primeiro, depois em dia, quitados no fim.
  const peso = (c) => (c.vencidas.length ? 0 : c.qtdAVencer ? 1 : 2);
  function htmlContratos(lista) {
    const ord = lista.slice().sort((a, b) => peso(a) - peso(b) || String(a.empreendimento).localeCompare(String(b.empreendimento)));
    if (ord.length === 1) return htmlContrato(ord[0]);
    if (!ord.some((c) => c.titulo === est.sel)) est.sel = ord[0].titulo;
    const atr = ord.filter((c) => c.vencidas.length).length;
    const lista2 = ord.map((c) => {
      const cor = c.vencidas.length ? "k-atr" : c.qtdAVencer ? "k-ok" : "k-qt";
      const txt = c.vencidas.length ? c.vencidas.length + " em atraso" : c.qtdAVencer ? "Em dia" : "Quitado";
      return `<button type="button" class="ct-item${c.titulo === est.sel ? " on" : ""}" data-sel="${esc(c.titulo)}">
        <span class="pt ${cor}"></span><span class="tx"><b>${esc(c.empreendimento || "Contrato " + c.titulo)}</b><small>${esc(c.unidades.join(", ") || "título " + c.titulo)}</small></span>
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
      <div class="ct-pago-nums">${c.valorContrato ? `<div><small>Valor do contrato</small><b>${brl(c.valorContrato)}</b></div>` : ""}<div><small>Já pago</small><b>${brl(pago)}</b></div><div><small>Em aberto</small><b>${brl(aberto)}</b></div></div></div>`;
  }

  // Evolução da obra, resumida e sem datas.
  function htmlObra(o) {
    if (!o) return "";
    if (o.concluida) return `<div class="obra"><div class="obra-cab"><b>🏗️ Obra do loteamento</b><span>Concluída</span></div></div>`;
    const ic = { ok: "✓", andamento: "●", proxima: "○" }, tx = { ok: "concluída", andamento: "em andamento", proxima: "próxima etapa" };
    return `<div class="obra"><div class="obra-cab"><b>🏗️ Obra do loteamento</b>${o.pct != null ? `<span>${o.pct}% concluída</span>` : ""}</div>
      ${o.pct != null ? `<div class="obra-barra"><i style="width:${o.pct}%"></i></div>` : ""}
      ${o.etapas.length ? `<div class="obra-etapas">${o.etapas.map((e) => `<div class="et k-${e.st}"><span>${ic[e.st]}</span><b>${esc(e.nome)}</b><small>${tx[e.st]}</small></div>`).join("")}</div>` : ""}
    </div>`;
  }

  function htmlContrato(c) {
    const atraso = c.vencidas.length > 0;
    const prox = c.aVencer[0];
    const selo = c.situacao === "quitado" && !c.qtdAVencer && !atraso ? `<span class="selo qt">Quitado</span>`
      : atraso ? `<span class="selo atr">${c.vencidas.length} em atraso</span>` : `<span class="selo ok">Em dia</span>`;
    return `<div class="card">
      <div class="ct-cab"><div><div class="ct-emp">${esc(c.empreendimento || "Contrato")}</div><div class="ct-uni">${esc(c.unidades.join(", "))}${c.contrato ? " · contrato " + esc(c.contrato) : ""} · título ${esc(c.titulo)}</div></div>${selo}</div>
      ${c.erro ? "" : htmlPago(c)}
      ${htmlObra(c.obra)}
      ${c.erro ? `<div class="erro">${esc(c.erro)}</div>` : `<div class="ct-nums">
        ${atraso ? `<div><small>Em atraso</small><b class="neg">${brl(c.totalVencido)}</b><em>+ ${brl(c.totalEncargos)} de multa e juros (estimado)</em></div>` : `<div><small>Próxima parcela</small><b>${prox ? brl(prox.valor) : "—"}</b><em>${prox ? "vence em " + data(prox.venc) : "sem parcelas a vencer"}</em></div>`}
        <div><small>A vencer</small><b>${brl(c.totalAVencer)}</b><em>${c.qtdAVencer} parcela${c.qtdAVencer === 1 ? "" : "s"}</em></div>
      </div>`}
      <div class="acoes">
        <button type="button" class="acao" data-ac="boletos" data-t="${esc(c.titulo)}"><span class="ic">🧾</span><b>Boletos</b><small>${atraso ? "Atualizar vencido" : "2ª via"}</small></button>
        <button type="button" class="acao" data-ac="extrato" data-t="${esc(c.titulo)}"><span class="ic">📄</span><b>Extrato</b><small>PDF do contrato</small></button>
        <button type="button" class="acao" data-ac="antecipar" data-t="${esc(c.titulo)}" ${c.qtdAVencer ? "" : "disabled"}><span class="ic">⏩</span><b>Antecipar</b><small>Simular parcelas</small></button>
        <button type="button" class="acao" data-ac="reneg" data-t="${esc(c.titulo)}" ${atraso ? "" : "disabled"}><span class="ic">🤝</span><b>Renegociar</b><small>${atraso ? "Simular acordo" : "Sem atraso"}</small></button>
      </div>
    </div>`;
  }

  async function baixarExtrato(c, b) {
    const txt = b.innerHTML; b.disabled = true; b.innerHTML = `<span class="ic">⏳</span><b>Gerando…</b><small>aguarde</small>`;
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
    f.onclick = (e) => { if (e.target === f) fecharPainel(); };
    document.getElementById("p-fechar").onclick = fecharPainel;
    if (ligar) ligar(document.getElementById("p-corpo"));
  }
  function fecharPainel() { const p = document.getElementById("painel"); if (p) p.remove(); }
  const corpoPainel = (html, ligar) => { const c = document.getElementById("p-corpo"); if (!c) return; c.innerHTML = html; if (ligar) ligar(c); };

  function htmlBoletoPronto(o) {
    return `<div class="ok">${o.gerado ? "Boleto gerado" + (o.parcelas > 1 ? " com " + o.parcelas + " parcelas" : "") : "Boleto encontrado"}${o.vencimento ? " · vence em " + data(o.vencimento) : ""}.</div>
      ${o.linha ? `<div class="sub">Linha digitável</div><div class="linha-dig">${esc(o.linha)}</div>` : ""}
      <div class="acoes">${o.linha ? `<button type="button" class="btn sec" id="bol-copiar">Copiar linha</button>` : ""}<button type="button" class="btn" id="bol-pdf">Abrir PDF</button></div>`;
  }
  function ligarBoletoPronto(res, o) {
    const cp = res.querySelector("#bol-copiar");
    if (cp) cp.onclick = async () => { try { await navigator.clipboard.writeText(o.linha); cp.textContent = "Copiado ✓"; } catch (e) { cp.textContent = "Não copiou"; } };
    res.querySelector("#bol-pdf").onclick = () => abrirPdf(o);
    res.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  // Boletos (10/12/2026): vencidas como na Simulação de vencidas da ficha: marca em sequência a partir da mais
  // antiga e gera um boleto só, com vencimento em 1 ou 2 dias úteis. A vencer: só as já emitidas, até 28 dias.
  function painelBoletos(c) {
    const bols = Array.isArray(c.boletos) ? c.boletos : [];
    const venc = c.vencidas || [];
    const st = { n: venc.length ? 1 : 0, dias: 1 };
    const atual = (p) => (p.valor || 0) + (p.multa || 0) + (p.juros || 0);
    const html = () => {
      const tot = venc.slice(0, st.n).reduce((t, p) => t + atual(p), 0);
      return `${venc.length ? `<div class="grupo">Vencidas</div>
        <p class="sub" style="margin:2px 0 4px">Marque em sequência, a partir da mais antiga. Sai um boleto só, com multa e juros do contrato.</p>
        ${venc.map((p, k) => `<label class="parc sel"><div class="dt">${data(p.venc)}<small>${p.n ? "parcela " + esc(p.n) + " · " : ""}${p.dias} dias em atraso</small></div>
          <div class="vl">${brl(atual(p))}<small>original ${brl(p.valor)}</small></div><input type="checkbox" data-vk="${k}" ${k < st.n ? "checked" : ""}></label>`).join("")}
        <div class="grupo">Vencimento do boleto</div>
        <div class="chips"><button type="button" data-dias="1" class="${st.dias === 1 ? "on" : ""}">Próximo dia útil</button><button type="button" data-dias="2" class="${st.dias === 2 ? "on" : ""}">Em 2 dias úteis</button></div>
        <div class="resumo"><div class="tot"><span>${st.n} parcela${st.n === 1 ? "" : "s"} (estimado)</span><span>${brl(tot)}</span></div></div>
        <button type="button" class="btn lg" id="bol-gerar" ${st.n ? "" : "disabled"}>Gerar boleto de ${st.n} parcela${st.n === 1 ? "" : "s"}</button>
        <p class="nota">Valor estimado com multa de 2% e juros de 1% ao mês. O valor exato vem no boleto.</p>` : ""}
      ${bols.length ? `<div class="grupo">A vencer</div>${bols.map((p) => `<div class="parc"><div class="dt">${data(p.venc)}<small>${p.n ? "parcela " + esc(p.n) : ""}</small></div>
        <div class="vl">${brl(p.valor)}</div><button type="button" class="btn sec" data-bol="${p.id}">2ª via</button></div>`).join("")}` : ""}
      ${c.aVencer.length && !bols.length ? `<p class="sub">Nenhum boleto a vencer disponível agora. O boleto aparece aqui quando já foi emitido e faltam até 28 dias para o vencimento${c.proxBoleto ? " (próxima parcela vence em " + data(c.proxBoleto) + ")" : ""}.</p>` : ""}
      ${!venc.length && !c.aVencer.length ? `<p class="sub">Não há parcelas em aberto.</p>` : ""}
      <div id="bol-res"></div>`;
    };
    const ligar = (raiz) => {
      raiz.querySelectorAll("[data-vk]").forEach((i) => {
        i.onchange = () => { const k = Number(i.getAttribute("data-vk")); st.n = i.checked ? k + 1 : k; corpoPainel(html(), ligar); };
      });
      raiz.querySelectorAll("[data-dias]").forEach((b) => { b.onclick = () => { st.dias = Number(b.getAttribute("data-dias")); corpoPainel(html(), ligar); }; });
      const g = raiz.querySelector("#bol-gerar");
      if (g) g.onclick = async () => {
        const txt = g.textContent; g.disabled = true; g.textContent = "Gerando no banco… (até 20 s)";
        const res = raiz.querySelector("#bol-res");
        try {
          const ids = venc.slice(0, st.n).map((p) => p.id);
          const o = await api("boleto", { titulo: c.titulo, parcela: ids[0], parcelas: ids, dias: st.dias });
          res.innerHTML = htmlBoletoPronto(o); ligarBoletoPronto(res, o);
        } catch (e) { res.innerHTML = `<div class="erro">${esc(e.message)}</div>`; res.scrollIntoView({ behavior: "smooth", block: "nearest" }); }
        g.disabled = false; g.textContent = txt;
      };
      raiz.querySelectorAll("[data-bol]").forEach((b) => {
        b.onclick = async () => {
          const txt = b.textContent; b.disabled = true; b.textContent = "Buscando…";
          const res = raiz.querySelector("#bol-res");
          try { const o = await api("boleto", { titulo: c.titulo, parcela: b.getAttribute("data-bol") }); res.innerHTML = htmlBoletoPronto(o); ligarBoletoPronto(res, o); }
          catch (e) { res.innerHTML = `<div class="erro">${esc(e.message)}</div>`; }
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
      <div class="canal canal-duplo"><span class="ic">🏢</span><span><b>Escritórios Moura Leite</b><small>Se preferir, procure um dos nossos escritórios. Veja como chegar:</small>
        <span class="canal-acoes"><a class="btn-canal" href="https://www.google.com/maps/search/?api=1&amp;query=Moura%20Leite%20Loteamentos" target="_blank" rel="noopener">🗺️ Google Maps</a><a class="btn-canal waze" href="https://waze.com/ul?q=Moura%20Leite%20Loteamentos&amp;navigate=yes" target="_blank" rel="noopener">🚗 Waze</a></span></span></div>
    </div>`;
  function painelCanais() { painel("Canais de atendimento", CANAIS); }

  const ASSUNTOS = ["Dúvida sobre pagamentos", "Contrato e documentos", "Obra do loteamento", "Escritura e registro", "Atualização de cadastro", "Outro assunto"];
  function painelAtendimento() {
    const L = (est.dados && est.dados.contratos) || [];
    painel("Abrir atendimento", `<p class="sub">Sua mensagem vai para a central de relacionamento. A resposta aparece em Meus pedidos e no seu e-mail.</p>
      <div class="campo"><label>Assunto</label><select id="at-ass">${ASSUNTOS.map((a) => `<option>${esc(a)}</option>`).join("")}</select></div>
      ${L.length ? `<div class="campo"><label>Contrato</label><select id="at-ct">${L.length > 1 ? `<option value="">Todos / não se aplica</option>` : ""}${L.map((c) => `<option value="${esc(c.titulo)}" ${c.titulo === est.sel ? "selected" : ""}>${esc((c.empreendimento || "Contrato") + (c.unidades.length ? " · " + c.unidades.join(", ") : ""))}</option>`).join("")}</select></div>` : ""}
      <div class="campo"><label>Mensagem</label><textarea id="at-msg" rows="4" maxlength="1500" placeholder="Conte o que você precisa"></textarea></div>
      <button type="button" class="btn lg" id="at-ok">Enviar para a central</button><div id="at-res"></div>
      <div class="grupo">Prefere falar agora?</div>${CANAIS}`, (raiz) => {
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
  function selValida(lista, sel) {
    const f = lista.map((p) => sel.has(p.id));
    const bl = [];
    for (let i = 0; i < f.length; i++) { if (!f[i]) continue; let k = i; while (k < f.length && f[k]) k++; bl.push([i, k - 1]); i = k - 1; }
    if (!bl.length) return true;
    if (bl.length === 1) return bl[0][0] === 0 || bl[0][1] === f.length - 1;
    return bl.length === 2 && bl[0][0] === 0 && bl[1][1] === f.length - 1;
  }
  function painelAntecipar(c) {
    painel("Antecipar parcelas", `<div class="giro"></div><p class="sub" style="text-align:center">Calculando o valor de quitação…</p>`);
    api("quitacao", { titulo: c.titulo }).then((q) => antecipar(c, q)).catch((e) => corpoPainel(`<div class="erro">${esc(e.message)}</div>`));
  }
  function antecipar(c, q) {
    const sel = new Set();
    const lista = q.aVencer || [];
    let aviso = "";
    const marcar = (ids) => { sel.clear(); ids.forEach((id) => sel.add(id)); aviso = ""; corpoPainel(html(), ligar); };
    const html = () => {
      const esc2 = lista.filter((p) => sel.has(p.id));
      const orig = q.totalVencidas + esc2.reduce((t, p) => t + p.valor, 0);
      const fin = q.totalVencidas + esc2.reduce((t, p) => t + p.vp, 0);
      return `<div class="resumo"><div><span>Valor para quitar o contrato hoje</span><b>${brl(q.quitacao)}</b></div>
          <div><span>${lista.length} parcela${lista.length === 1 ? "" : "s"} a vencer (sem desconto)</span><span>${brl(q.totalAVencer)}</span></div>
          ${q.vencidas.length ? `<div><span>${q.vencidas.length} em atraso, com multa e juros</span><span>${brl(q.totalVencidas)}</span></div>` : ""}</div>
        <p class="sub">Escolha as parcelas: as próximas e/ou as últimas, sem pular nenhuma.${q.vencidas.length ? " As parcelas em atraso entram junto." : ""}</p>
        <div class="chips" style="margin:8px 0"><button type="button" data-m="todas">Quitar tudo</button><button type="button" data-m="prox">Próximas 6</button><button type="button" data-m="ult">Últimas 6</button><button type="button" data-m="limpa">Limpar</button></div>
        ${aviso ? `<div class="erro">${esc(aviso)}</div>` : ""}
        ${q.vencidas.map((p) => `<div class="parc"><div class="dt">${data(p.venc)}<small>em atraso · ${p.dias} dias</small></div><div class="vl">${brl(p.vp)}</div><input type="checkbox" checked disabled></div>`).join("")}
        ${lista.map((p) => `<label class="parc sel"><div class="dt">${data(p.venc)}<small>${p.n ? "parcela " + esc(p.n) : ""}</small></div>
          <div class="vl an-vl"><small class="orig">parcela ${brl(p.valor)}</small>${p.valor - p.vp > 0.009 ? `<small class="desc">desconto − ${brl(p.valor - p.vp)} (${(Math.round((p.valor - p.vp) / p.valor * 1000) / 10).toLocaleString("pt-BR")}%)</small>` : `<small class="sem">sem desconto</small>`}<span>${brl(p.vp)}</span></div><input type="checkbox" data-p="${p.id}" ${sel.has(p.id) ? "checked" : ""}></label>`).join("")}
        <div class="barra-fixa"><div class="resumo"><div><span>Valor original de ${esc2.length} parcela${esc2.length === 1 ? "" : "s"}</span><span>${brl(orig - q.totalVencidas)}</span></div>
          ${q.vencidas.length ? `<div><span>Parcelas em atraso (com multa e juros)</span><span>${brl(q.totalVencidas)}</span></div>` : ""}
          <div class="dsc-lin"><span>Seu desconto pela antecipação${orig - q.totalVencidas > 0 && orig - fin > 0.009 ? " (" + (Math.round((orig - fin) / (orig - q.totalVencidas) * 1000) / 10).toLocaleString("pt-BR") + "%)" : ""}</span><b>− ${brl(Math.max(0, orig - fin))}</b></div>
          <div class="tot"><span>Total hoje</span><span>${brl(fin)}</span></div></div>
          <button type="button" class="btn lg" id="an-sim" ${esc2.length ? "" : "disabled"}>Quero antecipar ${esc2.length} parcela${esc2.length === 1 ? "" : "s"}</button></div>
        <div id="an-res"></div>`;
    };
    const ligar = (raiz) => {
      raiz.querySelectorAll("[data-p]").forEach((i) => {
        i.onchange = () => {
          const id = Number(i.getAttribute("data-p"));
          i.checked ? sel.add(id) : sel.delete(id);
          if (!selValida(lista, sel)) { i.checked ? sel.delete(id) : sel.add(id); aviso = "Escolha parcelas seguidas: as próximas e/ou as últimas, sem pular nenhuma."; }
          else aviso = "";
          corpoPainel(html(), ligar);
        };
      });
      raiz.querySelectorAll("[data-m]").forEach((b) => {
        b.onclick = () => {
          const m = b.getAttribute("data-m");
          marcar(m === "todas" ? lista.map((p) => p.id) : m === "prox" ? lista.slice(0, 6).map((p) => p.id) : m === "ult" ? lista.slice(-6).map((p) => p.id) : []);
        };
      });
      const b = raiz.querySelector("#an-sim");
      b.onclick = async () => {
        b.disabled = true; b.textContent = "Conferindo…";
        const res = raiz.querySelector("#an-res");
        try {
          const o = await api("antecipacao", { titulo: c.titulo, parcelas: [...sel] });
          res.innerHTML = `<div class="ok">Valor original: <b>${brl(o.original)}</b> · seu desconto: <b>${brl(o.desconto || 0)}</b> · total de hoje: <b>${brl(o.final)}</b>.</div>
            <p class="nota">Valor calculado hoje pelo valor presente das parcelas, o mesmo da quitação no nosso sistema. A equipe de cobrança confirma e envia o boleto.</p>
            <div class="campo"><label>Mensagem (opcional)</label><textarea id="an-msg" rows="2" maxlength="500"></textarea></div>
            <button type="button" class="btn lg" id="an-pedir">Enviar pedido de antecipação</button>`;
          res.scrollIntoView({ behavior: "smooth", block: "nearest" });
          res.querySelector("#an-pedir").onclick = async (ev) => {
            const bt = ev.currentTarget; bt.disabled = true; bt.textContent = "Enviando…";
            try {
              await api("pedido", { tipo: "antecipacao", titulo: c.titulo, detalhe: o, mensagem: res.querySelector("#an-msg").value });
              res.innerHTML = `<div class="ok">Pedido enviado. A equipe de cobrança vai responder por aqui, em Meus pedidos.</div>`;
              est.pedidos = null;
            } catch (e) { bt.disabled = false; bt.textContent = "Enviar pedido de antecipação"; alert(e.message); }
          };
        } catch (e) { res.innerHTML = `<div class="erro">${esc(e.message)}</div>`; }
        b.disabled = false; b.textContent = "Quero antecipar " + sel.size + " parcela" + (sel.size === 1 ? "" : "s");
      };
    };
    corpoPainel(html(), ligar);
  }

  // Simulação de acordo: atraso + multa 2% + juros 1% a.m. (estimado); entrada mínima 30%; saldo em até 12x
  // com juros de 0,9489% a.m. (tabela Price), mesma taxa do simulador do Integra quando o contrato não tem juros.
  const TAXA = 0.009489;
  function painelReneg(c) {
    const total = Math.round((c.totalVencido + c.totalEncargos) * 100) / 100;
    const st = { ent: 30, n: 6 };
    const calc = () => {
      const entrada = Math.round(total * st.ent / 100 * 100) / 100;
      const saldo = Math.max(0, total - entrada);
      const n = st.ent >= 100 ? 0 : st.n;
      const pmt = n ? saldo * TAXA / (1 - Math.pow(1 + TAXA, -n)) : 0;
      return { entrada, saldo, n, pmt: Math.round(pmt * 100) / 100, total };
    };
    const html = () => {
      const r = calc();
      return `<div class="resumo"><div><span>Parcelas em atraso (${c.vencidas.length})</span><b>${brl(c.totalVencido)}</b></div>
          <div><span>Multa e juros (estimado)</span><b>${brl(c.totalEncargos)}</b></div>
          <div class="tot"><span>Total em atraso</span><span>${brl(total)}</span></div></div>
        <div class="campo"><label><span>Entrada</span><b>${st.ent}% · ${brl(r.entrada)}</b></label><input type="range" id="rn-ent" min="30" max="100" step="5" value="${st.ent}"></div>
        ${st.ent < 100 ? `<div class="campo"><label><span>Saldo em</span><b>${st.n}x de ${brl(r.pmt)}</b></label><div class="chips">${[2, 3, 4, 6, 8, 10, 12].map((n) => `<button type="button" data-n="${n}" class="${n === st.n ? "on" : ""}">${n}x</button>`).join("")}</div></div>` : ""}
        <div class="resumo"><div><span>Entrada (vence em até 7 dias)</span><b>${brl(r.entrada)}</b></div>${r.n ? `<div><span>${r.n} parcelas mensais</span><b>${brl(r.pmt)}</b></div>` : ""}</div>
        <p class="nota">Simulação estimada. A proposta final (valores, prazo e eventual desconto) é feita pela equipe de cobrança, conforme as regras do seu contrato.</p>
        <div class="campo"><label>Mensagem (opcional)</label><textarea id="rn-msg" rows="2" maxlength="500" placeholder="Ex.: prefiro pagar todo dia 10"></textarea></div>
        <button type="button" class="btn lg" id="rn-pedir">Enviar pedido de renegociação</button><div id="rn-res"></div>`;
    };
    const ligar = (raiz) => {
      const ent = raiz.querySelector("#rn-ent");
      ent.oninput = () => { st.ent = Number(ent.value); const msg = raiz.querySelector("#rn-msg").value; corpoPainel(html(), ligar); document.getElementById("rn-msg").value = msg; };
      raiz.querySelectorAll("[data-n]").forEach((b) => { b.onclick = () => { st.n = Number(b.getAttribute("data-n")); const msg = raiz.querySelector("#rn-msg").value; corpoPainel(html(), ligar); document.getElementById("rn-msg").value = msg; }; });
      raiz.querySelector("#rn-pedir").onclick = async (ev) => {
        const bt = ev.currentTarget; bt.disabled = true; bt.textContent = "Enviando…";
        const r = calc();
        try {
          await api("pedido", { tipo: "renegociacao", titulo: c.titulo, mensagem: raiz.querySelector("#rn-msg").value,
            detalhe: { totalVencido: c.totalVencido, encargos: c.totalEncargos, total: r.total, entradaPct: st.ent, entrada: r.entrada, parcelas: r.n, valorParcela: r.pmt, taxaMes: TAXA, vencidas: c.vencidas.map((p) => ({ id: p.id, venc: p.venc, valor: p.valor })) } });
          raiz.querySelector("#rn-res").innerHTML = `<div class="ok">Pedido enviado. A equipe de cobrança vai responder por aqui, em Meus pedidos.</div>`;
          bt.textContent = "Pedido enviado ✓";
          est.pedidos = null;
        } catch (e) { bt.disabled = false; bt.textContent = "Enviar pedido de renegociação"; alert(e.message); }
      };
    };
    painel("Simular renegociação", html(), ligar);
  }

  async function painelPedidos() {
    painel("Meus pedidos", `<div class="giro"></div>`);
    try {
      const o = await api("pedidos");
      const ST = { novo: "Recebido", em_atendimento: "Em atendimento", concluido: "Concluído", recusado: "Não aprovado" };
      corpoPainel(o.pedidos.length ? o.pedidos.map((p) => `<div class="pedido"><b>${p.tipo === "antecipacao" ? "⏩ Antecipação" : p.tipo === "atendimento" ? "💬 Atendimento" + (p.detalhe && p.detalhe.assunto ? " · " + esc(p.detalhe.assunto) : "") : "🤝 Renegociação"}</b>${p.titulo ? " · título " + esc(p.titulo) : ""}
          <div class="sub">${data(String(p.criado_em).slice(0, 10))} · <b>${esc(ST[p.status] || p.status)}</b></div>
          ${p.resposta ? `<div class="resp">${esc(p.resposta)}</div>` : ""}</div>`).join("") : `<p class="sub">Você ainda não enviou pedidos.</p>`);
    } catch (e) { corpoPainel(`<div class="erro">${esc(e.message)}</div>`); }
  }

  if (est.token) carregar(); else telaEntrar("cpf");
})();
