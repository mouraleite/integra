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
      const ferr = (d.ferramentas || []).map((f) => `<span class="sim-tag">${esc(NOMES_FERR[f] || f)}</span>`).join("") || `<span class="sim-tag sim-tag-n">sem consulta</span>`;
      const acoes = (d.acoes || []).length ? `<div class="sim-lin"><b>Botões na tela:</b> ${d.acoes.map((a) => esc(a)).join(", ")}</div>` : "";
      const sug = (d.sugestoes || []).length ? `<div class="sim-lin"><b>Respostas sugeridas:</b> ${d.sugestoes.map((s) => `<span class="sim-sug">${esc(s)}</span>`).join("")}</div>` : "";
      registrar(`<div class="sim-item">
        <div class="sim-top"><span>${hora()}</span><span>${d.voz ? "🎤 por voz" : "⌨️ escrito"} · ${((d.ms || 0) / 1000).toFixed(1)} s${d.restantes != null ? " · restam " + esc(d.restantes) + " hoje" : ""}</span></div>
        <div class="sim-cli">👤 ${esc(d.pergunta)}</div>
        ${d.erro ? `<div class="sim-erro">⚠️ ${esc(d.erro)}</div>` : `<div class="sim-ia">🤖 ${esc(d.resposta)}</div>
        <div class="sim-lin"><b>Consultou:</b> ${ferr}</div>${acoes}${sug}`}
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

  window.abrirSimuladorApp = function (customerId, nome) {
    if (typeof window.isCrmSuperAdmin === "function" && !window.isCrmSuperAdmin()) { alert("Simulador disponível só para administrador."); return; }
    if (!customerId) { alert("Escolha um cliente primeiro."); return; }
    fechar();
    atual = { customerId: String(customerId), nome: String(nome || "") };
    const m = document.createElement("div");
    m.id = "sim-app"; m.className = "sim-fundo";
    m.innerHTML = `<div class="sim-janela" role="dialog" aria-label="Simulador do App">
      <div class="sim-cab"><div><b>📱 Simulador do App</b><small>${esc(atual.nome || "Cliente " + atual.customerId)} · <span id="sim-st"></span></small></div>
        <div class="sim-bts"><button type="button" class="btn btn-outline btn-sm" id="sim-reiniciar">Reiniciar conversa</button><button type="button" class="btn btn-outline btn-sm" id="sim-fechar">Fechar</button></div></div>
      <div class="sim-aviso">🧪 Simulação: nada é enviado ao cliente. Boleto, pedidos e atendimento ficam só aqui. O chat usa a IA de verdade (com custo), sem gastar o limite diário do cliente.</div>
      <div class="sim-corpo">
        <div class="sim-cel" id="sim-cel"><div class="sim-zoom"><button type="button" data-simzoom="-1" title="Diminuir">−</button><span id="sim-zoom-v"></span><button type="button" data-simzoom="1" title="Aumentar">+</button><button type="button" data-simzoom="0" title="Ajustar à tela" style="padding:0 10px">Ajustar</button></div><div class="sim-cel-moldura" id="sim-moldura"><div class="sim-cel-notch"></div><iframe id="sim-frame" title="App do cliente" allow="microphone; autoplay"></iframe></div></div>
        <div class="sim-bast"><div class="sim-bast-tit">Bastidores do assistente</div>
          <div class="sim-log" id="sim-log"><div class="sim-vazio">Abra o assistente (balão verde) no celular ao lado e faça uma pergunta. Aqui aparece o que a IA consultou, quanto tempo levou, as respostas sugeridas e o que iria para a central.</div></div></div>
      </div></div>`;
    document.body.appendChild(m);
    m.onclick = (e) => { if (e.target === m) fechar(); };
    document.getElementById("sim-fechar").onclick = fechar;
    document.getElementById("sim-reiniciar").onclick = () => { document.getElementById("sim-log").innerHTML = `<div class="sim-vazio">Conversa reiniciada.</div>`; iniciar(); };
    window.addEventListener("message", aoMensagem);
    // Tamanho do celular: o app roda na largura de um celular (390 px) ampliado em 120% (letras maiores), na altura
    // toda da janela. A pessoa ajusta com − / + (fica gravado neste navegador); "Ajustar" volta para 120%.
    const CH = "integra-sim-zoom";
    const ajustar = () => {
      const cel = document.getElementById("sim-cel"), mol = document.getElementById("sim-moldura"); if (!cel || !mol) return;
      const z = Number(localStorage.getItem(CH)) || 1.2;
      mol.style.zoom = z.toFixed(2);
      // A altura acompanha a janela: o celular ocupa toda a altura disponível no tamanho escolhido.
      mol.style.height = Math.max(480, Math.floor((cel.clientHeight - 44) / z)) + "px";
      document.getElementById("sim-zoom-v").textContent = Math.round(z * 100) + "%";
    };
    m.querySelectorAll("[data-simzoom]").forEach((b) => { b.onclick = () => {
      const d = Number(b.getAttribute("data-simzoom")), mol = document.getElementById("sim-moldura");
      if (!d) localStorage.removeItem(CH);
      else localStorage.setItem(CH, String(Math.max(0.8, Math.min(1.8, (Number(mol.style.zoom) || 1) + d * 0.1))));
      ajustar();
    }; });
    window.addEventListener("resize", ajustar);
    requestAnimationFrame(ajustar);
    iniciar();
  };
})();
