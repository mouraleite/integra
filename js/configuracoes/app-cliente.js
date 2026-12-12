/* Configurações gerais do app (11/12/2026): parâmetros da Área do cliente que antes ficavam fixos no código.
   Só administrador (menu e servidor). Lê e grava pela rota /api/cliente (config-ler / config-salvar / config-ouvir-voz);
   o servidor confere as faixas de cada número (api/_lib/cliente-config.js). */
(function () {
  "use strict";
  const ABAS = {
    "app-cli-assistente": "Assistente", "app-cli-voz": "Voz", "app-cli-tempos": "Tempos e notificações",
    "app-cli-seguranca": "Segurança e acesso", "app-cli-limites": "Limites", "app-cli-boletos": "Boletos e antecipação", "app-cli-simulador": "Simulador do App"
  };
  // 11/12/2026: um item só no menu; as telas viram abas. Os ids antigos (switchTab("app-cli-voz") etc.) continuam valendo.
  const ORDEM_ABAS = ["app-cli-assistente", "app-cli-voz", "app-cli-tempos", "app-cli-seguranca", "app-cli-limites", "app-cli-boletos", "app-cli-base-conhecimento", "app-cli-simulador"];
  const NOME_ABA = (id) => ABAS[id] || (id === "app-cli-base-conhecimento" ? "Base de conhecimento" : id);
  function barraAbas(atual) {
    return `<nav class="acfg-abas-barra" role="tablist">${ORDEM_ABAS.map((id) => `<button type="button" role="tab" class="${id === atual ? "on" : ""}" aria-selected="${id === atual}" data-acfg-ir="${id}">${esc(NOME_ABA(id))}</button>`).join("")}</nav>`;
  }
  function ligarAbas(el) {
    el.querySelectorAll("[data-acfg-ir]").forEach((b) => { b.onclick = () => window.switchTab && window.switchTab(b.getAttribute("data-acfg-ir"), "Configurações gerais do app · " + NOME_ABA(b.getAttribute("data-acfg-ir"))); });
  }
  function pintarBarraBase() {
    const b = document.querySelector('[data-acfg-abas="app-cli-base-conhecimento"]');
    if (b) { b.innerHTML = barraAbas("app-cli-base-conhecimento"); ligarAbas(b); }
  }
  const CAMPOS = {
    "app-cli-assistente": [
      { g: "assistente", k: "nome", rot: "Nome do assistente", tipo: "texto", max: 40, ajuda: "Aparece no topo da conversa e no balão. Ex.: Ana." },
      { g: "assistente", k: "apresentacao", rot: "Como se apresenta", tipo: "texto", max: 160, ajuda: "Frase que a IA usa para se apresentar, por escrito e na voz. Ex.: Eu sou a Ana, daqui da Moura Leite. Use {apresentacao} na boas-vindas para repetir esta frase." },
      { g: "assistente", k: "boasVindas", rot: "Mensagem de boas-vindas", tipo: "area", max: 400, ajuda: "{nome} vira o primeiro nome do cliente; {apresentacao} vira a frase de apresentação." },
      { g: "assistente", k: "sugestoes", rot: "Mostrar respostas sugeridas (botões abaixo da resposta)", tipo: "bool" },
      { g: "assistente", k: "mensagensDia", rot: "Mensagens por cliente por dia", tipo: "num", un: "mensagens", ajuda: "Passando do limite, o cliente é encaminhado para um atendente." }
    ],
    "app-cli-voz": [
      { g: "voz", k: "respostaEmAudio", rot: "Responder em áudio quando o cliente falar (e mostrar o botão Ouvir)", tipo: "bool" },
      { g: "voz", k: "maxAudioSeg", rot: "Tempo máximo do áudio do cliente", tipo: "num", un: "segundos" }
    ],
    "app-cli-tempos": [
      { g: "tempos", k: "chatInativoMin", rot: "Encerrar a conversa parada depois de", tipo: "num", un: "minutos sem interação" },
      { g: "tempos", k: "avisoAntesMin", rot: "Perguntar \"Ainda está por aí?\" antes de encerrar", tipo: "num", un: "minutos antes (0 = não pergunta)" },
      { g: "tempos", k: "notificarEncerramento", rot: "Mandar notificação do app quando encerrar por falta de interação", tipo: "bool" },
      { g: "tempos", k: "textoNotificacao", rot: "Texto da notificação", tipo: "area", max: 200 }
    ],
    "app-cli-seguranca": [
      { g: "seguranca", k: "sessaoInativaMin", rot: "Encerrar a sessão sem uso do app depois de", tipo: "num", un: "minutos", ajuda: "Por segurança, sem avisar o cliente. Ele entra de novo pela digital ou pelo código." },
      { g: "seguranca", k: "sessaoMaxMin", rot: "Duração máxima da sessão", tipo: "num", un: "minutos" },
      { g: "seguranca", k: "digital", rot: "Permitir entrar com a digital (ou o rosto) do celular", tipo: "bool" },
      { g: "seguranca", k: "selfie", rot: "Exigir selfie com documento no primeiro acesso", tipo: "bool", ajuda: "Só funciona depois que a tabela de verificação for criada no banco." },
      { g: "seguranca", k: "codigoMin", rot: "Validade do código enviado por e-mail", tipo: "num", un: "minutos" },
      { g: "seguranca", k: "previaMin", rot: "Duração do \"Ver como cliente\" e do Simulador", tipo: "num", un: "minutos" }
    ],
    "app-cli-boletos": [
      { sec: "Boleto das parcelas vencidas", ajuda: "Mínimo de parcelas no boleto (as mais antigas, em sequência) e prazo máximo de vencimento em dias úteis, pela quantidade de vencidas. O padrão do vencimento é o próximo dia útil." },
      { g: "boletos", k: "min1", rot: "1 vencida: mínimo de parcelas", tipo: "num", un: "parcela" },
      { g: "boletos", k: "prazo1", rot: "1 vencida: prazo máximo", tipo: "num", un: "dias úteis" },
      { g: "boletos", k: "min2", rot: "2 vencidas: mínimo de parcelas", tipo: "num", un: "parcelas" },
      { g: "boletos", k: "prazo2", rot: "2 vencidas: prazo máximo", tipo: "num", un: "dias úteis" },
      { g: "boletos", k: "min3", rot: "3 vencidas: mínimo de parcelas", tipo: "num", un: "parcelas" },
      { g: "boletos", k: "prazo3", rot: "3 vencidas: prazo máximo", tipo: "num", un: "dias úteis" },
      { g: "boletos", k: "prazo4", rot: "4 ou mais vencidas: prazo máximo", tipo: "num", un: "dias úteis", ajuda: "Com 4 ou mais, o mínimo é a metade, arredondando para cima (4 → 2, 5 → 3)." },
      { g: "boletos", k: "textoRegistro", rot: "Aviso do registro no banco", tipo: "area", max: 200 },
      { g: "boletos", k: "bloqueiaJuridico", rot: "Não gerar boleto de contrato no jurídico (sub judice no Sienge ou no Integra)", tipo: "bool" },
      { g: "boletos", k: "gerarAVencer", rot: "O cliente gera o boleto da parcela a vencer que ainda não foi emitida", tipo: "bool" },
      { sec: "Alerta de gravidade do atraso", ajuda: "Pela quantidade de vencidas (2 = atraso, 3 = grave, 4 ou mais = crítico) ou pelos dias da parcela mais antiga, o que for pior." },
      { g: "boletos", k: "gravAtrasoDias", rot: "Atraso a partir de", tipo: "num", un: "dias" },
      { g: "boletos", k: "gravGraveDias", rot: "Grave a partir de", tipo: "num", un: "dias" },
      { g: "boletos", k: "gravCriticoDias", rot: "Crítico a partir de", tipo: "num", un: "dias" },
      { sec: "Antecipação e quitação" },
      { g: "boletos", k: "antecipaBloqueia1oDiaUtil", rot: "Não calcular no 1º dia útil do mês (os contratos estão sendo atualizados)", tipo: "bool" },
      { g: "boletos", k: "antecipaBloqueiaUltimoDiaUtil", rot: "Não gerar antecipação nem quitação no último dia útil (o valor vale até o penúltimo)", tipo: "bool" }
    ],
    "app-cli-limites": [
      { g: "limites", k: "boletosDia", rot: "Boletos novos por cliente por dia", tipo: "num", un: "boletos" },
      { g: "limites", k: "pedidosDia", rot: "Pedidos por cliente por dia", tipo: "num", un: "pedidos" }
    ]
  };
  const esc = (v) => String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  let dados = null; // { config, padrao, faixas, vozes, vozAzure, alterado }
  let rascunho = null;
  let player = null;

  async function api(acao, corpo) {
    const r = await fetch("/api/cliente", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(Object.assign({ acao }, corpo || {})) });
    let j = {}; try { j = await r.json(); } catch (e) {}
    if (!r.ok) throw new Error(j.erro || "Não foi possível concluir agora.");
    return j;
  }
  const raiz = (aba) => document.getElementById("root-" + aba);
  const clonar = (o) => JSON.parse(JSON.stringify(o));
  const dataHora = (iso) => { try { return new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }); } catch (e) { return iso; } };

  async function abrir(aba) {
    const el = raiz(aba); if (!el) return;
    if (typeof window.isCrmSuperAdmin === "function" && !window.isCrmSuperAdmin()) { el.innerHTML = `<div class="acfg-aviso">Disponível só para administrador.</div>`; return; }
    if (!dados) {
      el.innerHTML = `<div class="acfg-carregando">Carregando…</div>`;
      try { dados = await api("config-ler"); rascunho = clonar(dados.config); }
      catch (e) { el.innerHTML = `<div class="acfg-aviso">${esc(e.message)}</div>`; dados = null; return; }
    }
    desenhar(aba);
  }

  function campoHtml(c) {
    if (c.sec) return `<div class="acfg-sec"><b>${esc(c.sec)}</b>${c.ajuda ? `<small>${esc(c.ajuda)}</small>` : ""}</div>`;
    const v = rascunho[c.g][c.k], pad = dados.padrao[c.g][c.k], id = "acfg-" + c.g + "-" + c.k;
    const fx = dados.faixas[c.g + "." + c.k];
    const mudou = JSON.stringify(v) !== JSON.stringify(pad);
    const volta = mudou ? `<button type="button" class="acfg-padrao" data-padrao="${c.g}.${c.k}" title="Voltar ao padrão">↺ padrão: ${esc(typeof pad === "boolean" ? (pad ? "ligado" : "desligado") : pad)}</button>` : "";
    if (c.tipo === "bool") return `<label class="acfg-linha acfg-bool"><input type="checkbox" id="${id}" data-c="${c.g}.${c.k}" ${v ? "checked" : ""}><span>${esc(c.rot)}${c.ajuda ? `<small>${esc(c.ajuda)}</small>` : ""}</span>${volta}</label>`;
    const ctrl = c.tipo === "num"
      ? `<div class="acfg-num"><input type="number" id="${id}" data-c="${c.g}.${c.k}" value="${esc(v)}" ${fx ? `min="${fx[0]}" max="${fx[1]}"` : ""}><span>${esc(c.un || "")}${fx ? ` <em>(de ${fx[0]} a ${fx[1]})</em>` : ""}</span></div>`
      : c.tipo === "area" ? `<textarea id="${id}" data-c="${c.g}.${c.k}" rows="3" maxlength="${c.max || 200}">${esc(v)}</textarea>`
      : `<input type="text" id="${id}" data-c="${c.g}.${c.k}" value="${esc(v)}" maxlength="${c.max || 200}">`;
    return `<div class="acfg-linha"><label for="${id}">${esc(c.rot)}</label>${ctrl}${c.ajuda ? `<small>${esc(c.ajuda)}</small>` : ""}${volta}</div>`;
  }

  function htmlAvatar() {
    const a = rascunho.assistente.avatar;
    return `<div class="acfg-linha"><label>Avatar do assistente</label>
      <div class="acfg-avatar">
        <div class="acfg-prev">
          <div class="acfg-balao ${a ? "com" : ""}">${a ? `<img src="${esc(a)}" alt="">` : "💬"}</div>
          <div class="acfg-cab">${a ? `<img src="${esc(a)}" alt="">` : ""}<b>${esc(rascunho.assistente.nome)}</b></div>
          <div class="acfg-msg">${esc(rascunho.assistente.boasVindas.replace(/\{nome\}/g, "Maria").replace(/\{apresentacao\}/g, rascunho.assistente.apresentacao || ""))}</div>
        </div>
        <div class="acfg-av-bts">
          <label class="btn btn-outline btn-sm acfg-arquivo">Escolher imagem<input type="file" accept="image/png,image/jpeg,image/webp" id="acfg-av-arq" hidden></label>
          ${a ? `<button type="button" class="btn btn-outline btn-sm" id="acfg-av-tirar">Tirar avatar</button>` : ""}
          <small>Quadrada de preferência. Ela é reduzida para 256 px antes de salvar.</small>
        </div>
      </div></div>`;
  }

  function htmlVozes() {
    const atual = rascunho.voz.padrao;
    const lista = dados.vozes.map((v) => `<div class="acfg-voz ${v.id === atual ? "on" : ""}">
        <label><input type="radio" name="acfg-voz" value="${esc(v.id)}" ${v.id === atual ? "checked" : ""}> <b>${esc(v.nome)}</b> <small>${esc(v.tipo)}</small></label>
        <button type="button" class="btn btn-outline btn-sm" data-ouvir="${esc(v.id)}" ${dados.vozAzure ? "" : "disabled"}>▶ Ouvir</button>
      </div>`).join("");
    return `<div class="acfg-linha"><label>Voz padrão</label>
      ${dados.vozAzure ? `<small>Toque em ▶ Ouvir para escutar cada voz antes de escolher.</small>` : `<div class="acfg-aviso">A voz da Azure ainda não está ligada (falta cadastrar AZURE_SPEECH_KEY e AZURE_SPEECH_REGION na Vercel). Enquanto isso, o app usa a voz do próprio celular.</div>`}
      <div class="acfg-vozes">${lista}</div></div>
      <div class="acfg-linha"><label for="acfg-vel">Velocidade da fala: <b id="acfg-vel-v">${rascunho.voz.velocidade > 0 ? "+" : ""}${rascunho.voz.velocidade}%</b></label>
      <input type="range" id="acfg-vel" min="-30" max="30" step="5" value="${rascunho.voz.velocidade}"></div>`;
  }

  function htmlSimulador() {
    return `<div class="acfg-linha"><p>O Simulador abre a tela do app de um cliente da base, sem entrar na conta dele, para testar o assistente.
      Ao lado aparecem os bastidores: o que a IA consultou, as respostas sugeridas e o que iria para a central.
      Nada é enviado ao cliente: boleto, pedidos e atendimento ficam só na simulação.</p>
      <p>Escolha o cliente em <b>Relacionamento › Buscar Cliente</b> e toque em <b>📱 App</b> nos dados do cliente.</p>
      <button type="button" class="btn btn-primary" id="acfg-ir-buscar">Ir para Buscar Cliente</button></div>
      <div class="acfg-linha" style="border-top:1px solid #e2e8f0;padding-top:16px">
        <label>👁 Ver o app como funcionário</label>
        <p>Abre o app do Integra (celular) com os menus e as telas que o perfil do funcionário escolhido vê, para testar as funcionalidades.
          Os dados vêm com o seu acesso de administrador, e uma faixa amarela no topo lembra que é simulação.</p>
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
          <select id="acfg-func" style="min-width:320px;border:1px solid #cbd5e1;border-radius:8px;padding:8px 10px;font:inherit"><option value="">Carregando funcionários…</option></select>
          <button type="button" class="btn btn-primary" id="acfg-func-abrir" disabled>Abrir o app como ele</button>
        </div>
        <small id="acfg-func-st">Abre numa janela do tamanho de um celular. Se pedir, entre com a sua conta da Microsoft.</small></div>`;
  }

  async function ligarFuncionarios(el) {
    const sel = el.querySelector("#acfg-func"), bt = el.querySelector("#acfg-func-abrir"), st = el.querySelector("#acfg-func-st");
    if (!sel) return;
    try {
      if (!window.sb) throw new Error("Banco não carregado.");
      const r = await window.sb.from("usuarios").select("nome, email, perfil, status").order("nome");
      if (r.error) throw new Error(r.error.message);
      const L = (r.data || []).filter((u) => u.email && String(u.status || "").toUpperCase() !== "INATIVO" && /@mouraleite\.com(\.br)?$/i.test(u.email));
      sel.innerHTML = `<option value="">Escolha o funcionário (${L.length})</option>` + L.map((u) => `<option value="${esc(String(u.email).toLowerCase())}">${esc(u.nome || u.email)} · ${esc(u.perfil || "sem perfil")}</option>`).join("");
    } catch (e) { sel.innerHTML = `<option value="">Não foi possível carregar: ${esc(e.message || e)}</option>`; }
    sel.onchange = () => { bt.disabled = !sel.value; };
    bt.onclick = () => {
      if (!sel.value) return;
      const w = window.open("/vistoria-app/?como=" + encodeURIComponent(sel.value), "integra-como-func", "width=420,height=880");
      if (!w) st.textContent = "O navegador bloqueou a janela: libere os pop-ups do Integra e toque de novo.";
    };
  }

  function desenhar(aba) {
    const el = raiz(aba); if (!el) return;
    if (aba === "app-cli-simulador") { el.innerHTML = `${barraAbas(aba)}<div class="crm-card acfg"><div class="acfg-corpo">${htmlSimulador()}</div></div>`; ligarAbas(el); ligar(el, aba); return; }
    const alt = dados.alterado;
    const campos = (CAMPOS[aba] || []).map(campoHtml).join("");
    const extra = aba === "app-cli-assistente" ? htmlAvatar() : aba === "app-cli-voz" ? htmlVozes() : "";
    el.innerHTML = `${barraAbas(aba)}<div class="crm-card acfg">
      <div class="acfg-topo"><div><h3>${esc(ABAS[aba])}</h3><small>Área do cliente (app). ${alt && alt.por ? "Última alteração: " + esc(alt.por) + " em " + esc(dataHora(alt.em)) + "." : "Usando os valores padrão."}</small></div>
        <div class="acfg-acoes"><button type="button" class="btn btn-outline" id="acfg-desfazer">Desfazer</button><button type="button" class="btn btn-primary" id="acfg-salvar">Salvar</button></div></div>
      <div class="acfg-corpo">${aba === "app-cli-voz" ? extra + campos : campos + extra}</div>
      <div class="acfg-msg-salvo" id="acfg-st"></div></div>`;
    ligarAbas(el);
    ligar(el, aba);
  }

  function ligar(el, aba) {
    const ir = el.querySelector("#acfg-ir-buscar"); if (ir) ir.onclick = () => window.switchTab && window.switchTab("relacionamento_gestao", "Buscar Cliente");
    if (aba === "app-cli-simulador") ligarFuncionarios(el);
    el.querySelectorAll("[data-c]").forEach((i) => {
      const [g, k] = i.getAttribute("data-c").split(".");
      i.oninput = i.onchange = () => {
        rascunho[g][k] = i.type === "checkbox" ? i.checked : i.type === "number" ? Number(i.value) : i.value;
        if (aba === "app-cli-assistente" && i.type !== "checkbox" && i.type !== "number") { const p = el.querySelector(".acfg-prev"); if (p) { p.querySelector(".acfg-cab b").textContent = rascunho.assistente.nome; p.querySelector(".acfg-msg").textContent = rascunho.assistente.boasVindas.replace(/\{nome\}/g, "Maria").replace(/\{apresentacao\}/g, rascunho.assistente.apresentacao || ""); } }
      };
    });
    el.querySelectorAll("[data-padrao]").forEach((b) => { b.onclick = () => { const [g, k] = b.getAttribute("data-padrao").split("."); rascunho[g][k] = clonar(dados.padrao[g][k]); desenhar(aba); }; });
    el.querySelectorAll("input[name=acfg-voz]").forEach((r) => { r.onchange = () => { rascunho.voz.padrao = r.value; el.querySelectorAll(".acfg-voz").forEach((d) => d.classList.toggle("on", d.querySelector("input").checked)); }; });
    const vel = el.querySelector("#acfg-vel"); if (vel) vel.oninput = () => { rascunho.voz.velocidade = Number(vel.value); el.querySelector("#acfg-vel-v").textContent = (vel.value > 0 ? "+" : "") + vel.value + "%"; };
    el.querySelectorAll("[data-ouvir]").forEach((b) => { b.onclick = () => ouvir(b); });
    const arq = el.querySelector("#acfg-av-arq"); if (arq) arq.onchange = () => { const f = arq.files && arq.files[0]; if (f) reduzirImagem(f).then((u) => { rascunho.assistente.avatar = u; desenhar(aba); }).catch((e) => alert(e.message)); };
    const tirar = el.querySelector("#acfg-av-tirar"); if (tirar) tirar.onclick = () => { rascunho.assistente.avatar = ""; desenhar(aba); };
    const des = el.querySelector("#acfg-desfazer"); if (des) des.onclick = () => { rascunho = clonar(dados.config); desenhar(aba); };
    const sal = el.querySelector("#acfg-salvar"); if (sal) sal.onclick = async () => {
      sal.disabled = true; sal.textContent = "Salvando…";
      const st = el.querySelector("#acfg-st");
      try {
        const o = await api("config-salvar", { config: rascunho });
        dados.config = o.config; dados.alterado = o.alterado; rascunho = clonar(o.config);
        desenhar(aba);
        const st2 = raiz(aba).querySelector("#acfg-st"); if (st2) { st2.textContent = "Salvo. O app dos clientes passa a usar em até 1 minuto."; st2.className = "acfg-msg-salvo ok"; }
      } catch (e) { sal.disabled = false; sal.textContent = "Salvar"; if (st) { st.textContent = e.message; st.className = "acfg-msg-salvo erro"; } }
    };
  }

  async function ouvir(b) {
    if (player) { try { player.pause(); } catch (e) {} }
    const txt = b.textContent; b.disabled = true; b.textContent = "…";
    try {
      const o = await api("config-ouvir-voz", { voz: b.getAttribute("data-ouvir"), velocidade: rascunho.voz.velocidade, nome: rascunho.assistente.nome, apresentacao: rascunho.assistente.apresentacao });
      if (o.indisponivel) throw new Error("A voz da Azure ainda não está ligada na Vercel.");
      player = new Audio("data:" + (o.tipo || "audio/mpeg") + ";base64," + o.audio);
      await player.play();
    } catch (e) { alert(e.message); }
    b.disabled = false; b.textContent = txt;
  }

  // Reduz para 256 px (quadrado, centralizado) e devolve data URL até ~300 KB.
  function reduzirImagem(f) {
    return new Promise((ok, falha) => {
      if (f.size > 8 * 1024 * 1024) return falha(new Error("Imagem muito grande (até 8 MB)."));
      const img = new Image();
      img.onload = () => {
        const L = 256, c = document.createElement("canvas"); c.width = c.height = L;
        const ctx = c.getContext("2d"), m = Math.min(img.width, img.height);
        ctx.drawImage(img, (img.width - m) / 2, (img.height - m) / 2, m, m, 0, 0, L, L);
        let u = c.toDataURL("image/png");
        if (u.length > 290 * 1024) u = c.toDataURL("image/jpeg", 0.85);
        URL.revokeObjectURL(img.src);
        u.length > 290 * 1024 ? falha(new Error("Não deu para reduzir a imagem. Tente outra.")) : ok(u);
      };
      img.onerror = () => falha(new Error("Não consegui abrir a imagem."));
      img.src = URL.createObjectURL(f);
    });
  }

  document.addEventListener("tabChanged", (e) => { if (ABAS[e.detail]) abrir(e.detail); else if (e.detail === "app-cli-base-conhecimento") pintarBarraBase(); });
  window.AppClienteConfig = { abrir, _recarregar: () => { dados = null; } };
})();
