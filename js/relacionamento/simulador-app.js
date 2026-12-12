/* Simulador do App (11/12/2026), só administrador: abre a Área do cliente de um cliente da base dentro do Integra,
   sem entrar na conta dele, para testar o assistente. À esquerda o celular (o app de verdade num iframe, com a sessão
   vigiada da equipe: nada de boleto, pedido ou atendimento real); à direita, os bastidores do que a IA fez.
   Botão "📱 App" em Relacionamento › Buscar Cliente (js/nucleo/app.js) e "📱 Simular no app" na Base de conhecimento
   (js/relacionamento/base-conhecimento.js). Servidor: /api/cliente acao "previa" com
   simulador: true (exige ADMINISTRADOR). */
(function () {
  "use strict";
  const esc = (v) => String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const NOMES_FERR = {
    consultar_contratos: "Contratos", consultar_parcelas: "Parcelas", gerar_boleto: "Boleto", segunda_via: "2ª via",
    abrir_atendimento: "Transferir para atendente", encaminhar_financiamento: "Financiamento", simular_antecipacao: "Antecipação"
  };
  let atual = null; // { customerId, nome }

  function fechar() {
    const m = document.getElementById("sim-app"); if (m) m.remove();
    document.body.classList.remove("sim-com-lateral");
    if (m) window.dispatchEvent(new CustomEvent("integra-sim-fechou"));
    window.removeEventListener("message", aoMensagem);
    atual = null;
  }
  function hora() { return new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", second: "2-digit" }); }
  function registrar(html) {
    const L = document.getElementById("sim-log"); if (!L) return;
    const vazio = L.querySelector(".sim-vazio"); if (vazio) vazio.remove();
    L.insertAdjacentHTML("beforeend", html); L.scrollTop = L.scrollHeight;
  }
  function aoMensagem(ev) {
    if (ev.origin !== location.origin || !ev.data || typeof ev.data !== "object") return;
    const fr = document.getElementById("sim-frame");
    if (!fr || ev.source !== fr.contentWindow) return;
    const d = ev.data;
    if (d.tipo === "integra-sim-fechar") return fechar();
    if (d.tipo === "integra-sim") {
      // 12/12/2026: no teste do assunto, a IA diz em que etapa do fluxo a conversa está; a Base de conhecimento acende a etapa.
      if (d.etapa != null) window.dispatchEvent(new CustomEvent("integra-sim-etapa", { detail: { n: Number(d.etapa) || 0 } }));
      const ferr = (d.ferramentas || []).map((f) => `<span class="sim-tag">${esc(NOMES_FERR[f] || f)}</span>`).join("") || `<span class="sim-tag sim-tag-n">sem consulta</span>`;
      const acoes = (d.acoes || []).length ? `<div class="sim-lin"><b>Botões na tela:</b> ${d.acoes.map((a) => esc(a)).join(", ")}</div>` : "";
      const sug = (d.sugestoes || []).length ? `<div class="sim-lin"><b>Respostas sugeridas:</b> ${d.sugestoes.map((s) => `<span class="sim-sug">${esc(s)}</span>`).join("")}</div>` : "";
      registrar(`<div class="sim-item">
        <div class="sim-top"><span>${hora()}</span><span>${d.voz ? "🎤 por voz" : "⌨️ escrito"} · ${((d.ms || 0) / 1000).toFixed(1)} s${d.restantes != null ? " · restam " + esc(d.restantes) + " hoje" : ""}</span></div>
        <div class="sim-cli">👤 ${esc(d.pergunta)}</div>
        ${d.erro ? `<div class="sim-erro">⚠️ ${esc(d.erro)}</div>` : `<div class="sim-ia">🤖 ${esc(d.resposta)}</div>
        <div class="sim-lin"><b>Consultou:</b> ${ferr}</div>${d.etapa != null ? `<div class="sim-lin"><b>Etapa do fluxo:</b> ${Number(d.etapa) > 0 ? "📍 " + esc(d.etapa) : "fora do assunto em teste"}</div>` : ""}${acoes}${sug}`}
      </div>`);
      return;
    }
    if (d.tipo === "integra-sim-atendimento") {
      registrar(`<div class="sim-item sim-at">
        <div class="sim-top"><span>${hora()}</span><span>📨 iria para a central (simulado)</span></div>
        <div class="sim-lin"><b>${esc(d.cartao === "financiamento_time" ? "Financiamento" : d.assunto || "Atendimento")}</b></div>
        <div class="sim-ia">${esc(d.mensagem)}</div>
        ${d.complemento ? `<div class="sim-lin"><b>Complemento do cliente (${d.complementoVoz ? "ditado por voz" : "escrito"}):</b> ${esc(d.complemento)}</div>` : ""}
      </div>`);
    }
  }

  async function iniciar() {
    const fr = document.getElementById("sim-frame"), st = document.getElementById("sim-st");
    if (!fr || !atual) return;
    st.textContent = "Abrindo a sessão de teste…";
    try {
      const r = await fetch("/api/cliente", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ acao: "previa", customerId: atual.customerId, simulador: true }) });
      let j = {}; try { j = await r.json(); } catch (e) {}
      if (!r.ok || !j.token) throw new Error(j.erro || "Não foi possível abrir o simulador.");
      fr.src = "/vistoria-app/cliente.html?sim=1#sim=" + encodeURIComponent(j.token);
      st.textContent = "Sessão de teste de " + (j.minutos || 30) + " minutos.";
    } catch (e) { st.textContent = ""; fr.removeAttribute("src"); document.getElementById("sim-log").innerHTML = `<div class="sim-erro">${esc(e.message)}</div>`; }
  }


  /* 12/12/2026: celular sempre na proporção de um celular de verdade (390 × 844), ampliado ou reduzido para caber
     na altura da janela, em monitor grande ou notebook. − / + reduz ou volta (até o tamanho que cabe); fica gravado. */
  const CEL_W = 390, CEL_H = 844, BORDA = 24, CH = "integra-sim-cel";
  function ligarCelular(m) {
    const ajustar = () => {
      const cel = m.querySelector(".sim-cel"), mol = m.querySelector(".sim-cel-moldura"); if (!cel || !mol || !document.body.contains(m)) return;
      const altura = cel.clientHeight - 44;
      const cabe = Math.max(0.4, Math.min(1.6, altura / (CEL_H + BORDA)));
      const fator = Math.max(0.6, Math.min(1, Number(localStorage.getItem(CH)) || 1));
      const z = cabe * fator;
      mol.style.width = CEL_W + "px"; mol.style.height = CEL_H + "px"; mol.style.zoom = z.toFixed(3);
      const v = m.querySelector(".sim-zoom span"); if (v) v.textContent = Math.round(fator * 100) + "%";
    };
    m.querySelectorAll("[data-simzoom]").forEach((b) => { b.onclick = () => {
      const d = Number(b.getAttribute("data-simzoom"));
      if (!d) localStorage.removeItem(CH);
      else localStorage.setItem(CH, String(Math.max(0.6, Math.min(1, (Number(localStorage.getItem(CH)) || 1) + d * 0.1))));
      ajustar();
    }; });
    const aoRedim = () => { if (!document.body.contains(m)) window.removeEventListener("resize", aoRedim); else ajustar(); };
    window.addEventListener("resize", aoRedim);
    requestAnimationFrame(ajustar);
  }
  const ZOOM_HTML = `<div class="sim-zoom"><button type="button" data-simzoom="-1" title="Diminuir">−</button><span></span><button type="button" data-simzoom="1" title="Aumentar">+</button><button type="button" data-simzoom="0" title="Tamanho que cabe na tela" style="padding:0 10px">Ajustar</button></div>`;

  /* 12/12/2026: "Ver o app como funcionário" (Configurações gerais do app › Simular) abre o app do Integra no mesmo
     celular simulado, e não numa janela do navegador. O login é o mesmo do Integra (mesma conta Microsoft guardada). */
  window.abrirAppFuncionario = function (email, nome) {
    if (!email) return;
    document.getElementById("sim-func")?.remove();
    const url = "/vistoria-app/?como=" + encodeURIComponent(email);
    const m = document.createElement("div");
    m.id = "sim-func"; m.className = "sim-fundo";
    m.innerHTML = `<div class="sim-janela sim-janela-cel" role="dialog" aria-label="App como funcionário">
      <div class="sim-cab"><div><b>📱 App do Integra como funcionário</b><small>${esc(nome || email)}</small></div>
        <div class="sim-bts"><button type="button" class="btn btn-outline btn-sm" data-f="janela" title="Se o login da Microsoft não abrir aqui">Abrir em janela</button><button type="button" class="btn btn-outline btn-sm" data-f="fechar">Fechar</button></div></div>
      <div class="sim-aviso">🧪 Menus e telas do perfil deste funcionário, com os dados do seu acesso de administrador.</div>
      <div class="sim-corpo"><div class="sim-cel">${ZOOM_HTML}<div class="sim-cel-moldura"><div class="sim-cel-notch"></div><iframe title="App do Integra" src="${esc(url)}" allow="microphone; autoplay; geolocation; camera"></iframe></div></div></div></div>`;
    document.body.appendChild(m);
    const fechar = () => { m.remove(); try { sessionStorage.removeItem("integra-como"); } catch (e) {} };
    m.onclick = (e) => { if (e.target === m) fechar(); };
    m.querySelector('[data-f="fechar"]').onclick = fechar;
    m.querySelector('[data-f="janela"]').onclick = () => { window.open(url, "integra-como-func", "width=420,height=880"); fechar(); };
    ligarCelular(m);
  };

  window.abrirSimuladorApp = function (customerId, nome, opts) {
    opts = opts || {};
    if (typeof window.isCrmSuperAdmin === "function" && !window.isCrmSuperAdmin()) { alert("Simulador disponível só para administrador."); return; }
    if (!customerId) { alert("Escolha um cliente primeiro."); return; }
    fechar();
    atual = { customerId: String(customerId), nome: String(nome || "") };
    const m = document.createElement("div");
    // 12/12/2026: lateral = encaixado à direita, sem cobrir a tela (teste do assunto em desenho na Base de conhecimento).
    m.id = "sim-app"; m.className = "sim-fundo" + (opts.lateral ? " sim-lateral" : "");
    m.innerHTML = `<div class="sim-janela" role="dialog" aria-label="Simulador do App">
      <div class="sim-cab"><div><b>📱 Simulador do App</b><small>${esc(atual.nome || "Cliente " + atual.customerId)} · <span id="sim-st"></span></small></div>
        <div class="sim-bts"><button type="button" class="btn btn-outline btn-sm" id="sim-reiniciar">Reiniciar conversa</button><button type="button" class="btn btn-outline btn-sm" id="sim-fechar">Fechar</button></div></div>
      ${opts.lateral ? `<div class="sim-aviso">🧪 Testando o assunto <b>${esc(opts.assunto || "em desenho")}</b> do jeito que está no editor. Mudou o fluxo? Toque em Reiniciar conversa.</div>` : ""}<div class="sim-aviso">🧪 Simulação: nada é enviado ao cliente. Boleto, pedidos e atendimento ficam só aqui. O chat usa a IA de verdade (com custo), sem gastar o limite diário do cliente.</div>
      <div class="sim-corpo">
        <div class="sim-cel" id="sim-cel">${ZOOM_HTML}<div class="sim-cel-moldura" id="sim-moldura"><div class="sim-cel-notch"></div><iframe id="sim-frame" title="App do cliente" allow="microphone; autoplay"></iframe></div></div>
        <div class="sim-bast"><div class="sim-bast-tit">Bastidores do assistente</div>
          <div class="sim-log" id="sim-log"><div class="sim-vazio">Abra o assistente (balão verde) no celular ao lado e faça uma pergunta. Aqui aparece o que a IA consultou, quanto tempo levou, as respostas sugeridas e o que iria para a central.</div></div></div>
      </div></div>`;
    document.body.appendChild(m);
    // 12/12/2026: na Base de conhecimento o simulador fica fixo no espaço livre à direita; a tela encolhe para não ficar por baixo.
    if (opts.lateral) document.body.classList.add("sim-com-lateral");
    m.onclick = (e) => { if (e.target === m) fechar(); };
    document.getElementById("sim-fechar").onclick = fechar;
    document.getElementById("sim-reiniciar").onclick = () => { document.getElementById("sim-log").innerHTML = `<div class="sim-vazio">Conversa reiniciada.</div>`; iniciar(); };
    window.addEventListener("message", aoMensagem);
    ligarCelular(m);
    iniciar();
  };
})();
