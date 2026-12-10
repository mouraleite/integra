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
      <img src="/vistoria-app/icone-192.png" alt="">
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
  }

  function pintar() {
    if (!est.token) return telaEntrar("cpf");
    const D = est.dados;
    let corpo = "";
    if (est.carregando) corpo = `<div class="giro"></div><p class="sub" style="text-align:center">Buscando os seus contratos…</p>`;
    else if (est.erro) corpo = `<div class="erro">${esc(est.erro)}</div><button type="button" class="btn sec" id="tentar">Tentar de novo</button>`;
    else if (D) {
      corpo = `<div class="geral">
          <button type="button" class="acao" id="g-informe"><span class="ic">📑</span><b>Informe de rendimentos</b><small>Para o Imposto de Renda</small></button>
          <button type="button" class="acao" id="g-pedidos"><span class="ic">📬</span><b>Meus pedidos</b><small>Antecipação e renegociação</small></button>
        </div>
        ${D.contratos.length ? D.contratos.map(htmlContrato).join("") : `<div class="card"><b>Nenhum contrato em aberto encontrado.</b><p class="sub">Se você tem um contrato com a Moura Leite e ele não aparece aqui, fale com a nossa equipe.</p></div>`}`;
    }
    app.innerHTML = `<header><img src="/vistoria-app/icone-192.png" alt=""><div class="tit"><b>Área do cliente</b><span>Moura Leite</span></div><button type="button" id="sair">${est.previa ? "Fechar" : "Sair"}</button></header>
      ${est.previa ? `<div class="faixa-previa">👁 <b>Visualização da equipe</b>: você está vendo o que o cliente vê. Boleto novo e envio de pedidos ficam desligados.</div>` : ""}
      <main><div class="ola">Olá, ${esc(primeiro(est.nome) || "cliente")}</div>${corpo}</main>`;
    document.getElementById("sair").onclick = () => sair();
    const t = document.getElementById("tentar"); if (t) t.onclick = carregar;
    const gi = document.getElementById("g-informe"); if (gi) gi.onclick = painelInforme;
    const gp = document.getElementById("g-pedidos"); if (gp) gp.onclick = painelPedidos;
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

  function htmlContrato(c) {
    const atraso = c.vencidas.length > 0;
    const prox = c.aVencer[0];
    const selo = c.situacao === "quitado" && !c.qtdAVencer && !atraso ? `<span class="selo qt">Quitado</span>`
      : atraso ? `<span class="selo atr">${c.vencidas.length} em atraso</span>` : `<span class="selo ok">Em dia</span>`;
    return `<div class="card">
      <div class="ct-cab"><div><div class="ct-emp">${esc(c.empreendimento || "Contrato")}</div><div class="ct-uni">${esc(c.unidades.join(", "))}${c.contrato ? " · contrato " + esc(c.contrato) : ""} · título ${esc(c.titulo)}</div></div>${selo}</div>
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

  function painelBoletos(c) {
    const linha = (p, venc) => `<div class="parc"><div class="dt">${data(p.venc)}<small>${p.n ? "parcela " + esc(p.n) : ""}</small></div>
      <div class="vl">${brl(p.valor)}${venc ? `<small>${p.dias} dias em atraso</small>` : ""}</div>
      <button type="button" class="btn ${venc ? "" : "sec"}" data-bol="${p.id}">${venc ? "Atualizar" : "2ª via"}</button></div>`;
    const bols = Array.isArray(c.boletos) ? c.boletos : [];
    const html = `${c.vencidas.length ? `<div class="grupo">Vencidas</div>${c.vencidas.map((p) => linha(p, true)).join("")}<p class="nota">O boleto da parcela vencida sai com vencimento no próximo dia útil, com multa e juros do contrato.</p>` : ""}
      ${bols.length ? `<div class="grupo">A vencer</div>${bols.map((p) => linha(p, false)).join("")}` : ""}
      ${c.aVencer.length && !bols.length ? `<p class="sub">Nenhum boleto a vencer disponível agora. O boleto aparece aqui quando já foi emitido e faltam até 28 dias para o vencimento${c.proxBoleto ? " (próxima parcela vence em " + data(c.proxBoleto) + ")" : ""}.</p>` : ""}
      ${!c.vencidas.length && !c.aVencer.length ? `<p class="sub">Não há parcelas em aberto.</p>` : ""}
      <div id="bol-res"></div>`;
    painel("Boletos · " + (c.empreendimento || "título " + c.titulo), html, (raiz) => {
      raiz.querySelectorAll("[data-bol]").forEach((b) => {
        b.onclick = async () => {
          const txt = b.textContent; b.disabled = true; b.textContent = "Gerando…";
          const res = raiz.querySelector("#bol-res");
          try {
            const o = await api("boleto", { titulo: c.titulo, parcela: b.getAttribute("data-bol") });
            res.innerHTML = `<div class="ok">${o.gerado ? "Boleto atualizado gerado" : "Boleto encontrado"}${o.vencimento ? " · vence em " + data(o.vencimento) : ""}.</div>
              ${o.linha ? `<div class="sub">Linha digitável</div><div class="linha-dig">${esc(o.linha)}</div>` : ""}
              <div class="acoes">${o.linha ? `<button type="button" class="btn sec" id="bol-copiar">Copiar linha</button>` : ""}<button type="button" class="btn" id="bol-pdf">Abrir PDF</button></div>`;
            const cp = res.querySelector("#bol-copiar");
            if (cp) cp.onclick = async () => { try { await navigator.clipboard.writeText(o.linha); cp.textContent = "Copiado ✓"; } catch (e) { cp.textContent = "Não copiou"; } };
            res.querySelector("#bol-pdf").onclick = () => abrirPdf(o);
            res.scrollIntoView({ behavior: "smooth", block: "nearest" });
          } catch (e) { res.innerHTML = `<div class="erro">${esc(e.message)}</div>`; }
          b.disabled = false; b.textContent = txt;
        };
      });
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

  function painelAntecipar(c) {
    const sel = new Set();
    const html = () => `<p class="sub">Escolha as parcelas que quer antecipar.${c.vencidas.length ? " As parcelas em atraso entram junto." : ""}</p>
      ${c.vencidas.map((p) => `<div class="parc"><div class="dt">${data(p.venc)}<small>em atraso</small></div><div class="vl">${brl(p.valor)}</div><input type="checkbox" checked disabled></div>`).join("")}
      <div class="chips" style="margin:8px 0"><button type="button" id="an-todas">Marcar todas</button><button type="button" id="an-ult">Próximas 6</button><button type="button" id="an-limpa">Limpar</button></div>
      ${c.aVencer.map((p) => `<div class="parc"><div class="dt">${data(p.venc)}<small>${p.n ? "parcela " + esc(p.n) : ""}</small></div><div class="vl">${brl(p.valor)}</div><input type="checkbox" data-p="${p.id}" ${sel.has(p.id) ? "checked" : ""}></div>`).join("")}
      ${c.qtdAVencer > c.aVencer.length ? `<p class="nota">Aparecem as próximas ${c.aVencer.length} parcelas. Para quitar o contrato inteiro, envie o pedido e a cobrança calcula.</p>` : ""}
      <button type="button" class="btn lg" id="an-sim" ${sel.size ? "" : "disabled"}>Simular ${sel.size} parcela${sel.size === 1 ? "" : "s"}</button>
      <div id="an-res"></div>`;
    const ligar = (raiz) => {
      raiz.querySelectorAll("[data-p]").forEach((i) => { i.onchange = () => { const id = Number(i.getAttribute("data-p")); i.checked ? sel.add(id) : sel.delete(id); corpoPainel(html(), ligar); }; });
      raiz.querySelector("#an-todas").onclick = () => { c.aVencer.forEach((p) => sel.add(p.id)); corpoPainel(html(), ligar); };
      raiz.querySelector("#an-ult").onclick = () => { sel.clear(); c.aVencer.slice(0, 6).forEach((p) => sel.add(p.id)); corpoPainel(html(), ligar); };
      raiz.querySelector("#an-limpa").onclick = () => { sel.clear(); corpoPainel(html(), ligar); };
      const b = raiz.querySelector("#an-sim");
      b.onclick = async () => {
        b.disabled = true; b.textContent = "Simulando…";
        const res = raiz.querySelector("#an-res");
        try {
          const o = await api("antecipacao", { titulo: c.titulo, parcelas: [...sel] });
          const total = o.final != null ? o.final : o.original;
          res.innerHTML = `<div class="resumo"><div><span>${o.parcelas.length} parcela${o.parcelas.length === 1 ? "" : "s"} (valor de hoje)</span><b>${brl(o.original)}</b></div>
              ${o.desconto ? `<div><span>Desconto pela antecipação</span><b>− ${brl(o.desconto)}</b></div>` : ""}
              <div class="tot"><span>Para pagar até ${data(o.vencimento)}</span><span>${brl(total)}</span></div></div>
            <p class="nota">Simulação feita agora no nosso sistema. O valor final e um eventual desconto são confirmados pela equipe de cobrança, que envia o boleto.</p>
            <div class="campo"><label>Mensagem (opcional)</label><textarea id="an-msg" rows="2" maxlength="500"></textarea></div>
            <button type="button" class="btn lg" id="an-pedir">Quero antecipar: enviar pedido</button>`;
          res.querySelector("#an-pedir").onclick = async (ev) => {
            const bt = ev.currentTarget; bt.disabled = true; bt.textContent = "Enviando…";
            try {
              await api("pedido", { tipo: "antecipacao", titulo: c.titulo, detalhe: o, mensagem: res.querySelector("#an-msg").value });
              res.innerHTML = `<div class="ok">Pedido enviado. A equipe de cobrança vai responder por aqui, em Meus pedidos.</div>`;
              est.pedidos = null;
            } catch (e) { bt.disabled = false; bt.textContent = "Quero antecipar: enviar pedido"; alert(e.message); }
          };
        } catch (e) { res.innerHTML = `<div class="erro">${esc(e.message)}</div>`; }
        b.disabled = false; b.textContent = "Simular de novo";
      };
    };
    painel("Antecipar parcelas", html(), ligar);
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
      corpoPainel(o.pedidos.length ? o.pedidos.map((p) => `<div class="pedido"><b>${p.tipo === "antecipacao" ? "⏩ Antecipação" : "🤝 Renegociação"}</b> · título ${esc(p.titulo)}
          <div class="sub">${data(String(p.criado_em).slice(0, 10))} · <b>${esc(ST[p.status] || p.status)}</b></div>
          ${p.resposta ? `<div class="resp">${esc(p.resposta)}</div>` : ""}</div>`).join("") : `<p class="sub">Você ainda não enviou pedidos.</p>`);
    } catch (e) { corpoPainel(`<div class="erro">${esc(e.message)}</div>`); }
  }

  if (est.token) carregar(); else telaEntrar("cpf");
})();
