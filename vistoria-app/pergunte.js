/*
 * Pergunte ao Integra (11/12/2026): botão ✨ em todas as telas do app de gestão. A pessoa escreve uma dúvida e o
 * Claude (rota /api/pergunte) procura nas telas do Integra e do app, na Base de conhecimento e nos números das áreas
 * que o perfil dela libera no Integra (conferido no servidor: sem permissão, o número não sai).
 * A resposta vem em texto curto e, quando faz sentido, num relatório com tabelas que vira PDF aqui no aparelho (jsPDF).
 */
(function () {
  "use strict";
  const CHAVE = "pergunte-integra";
  const esc = (v) => String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const EXEMPLOS = ["Quanto gastamos de energia elétrica no escritório de Botucatu em 2025 e 2026?", "Quantos lotes disponíveis temos por empreendimento?", "Quanto temos vencido na carteira hoje?", "Relatório em PDF das vendas deste ano"];
  const est = { aberto: false, ocupado: false, msgs: [], areas: null, restantes: null };
  try { const o = JSON.parse(sessionStorage.getItem(CHAVE) || "null"); if (o && Array.isArray(o.msgs)) est.msgs = o.msgs; } catch (e) {}
  const guardar = () => { try { sessionStorage.setItem(CHAVE, JSON.stringify({ msgs: est.msgs.slice(-30) })); } catch (e) {} };

  async function api(corpo) {
    const token = window.MouraAuth ? await window.MouraAuth.getIntegraToken() : "";
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 58000);
    try {
      const r = await fetch("/api/pergunte", { method: "POST", signal: ctl.signal, headers: Object.assign({ "Content-Type": "application/json" }, token ? { "X-Integra-Token": token } : {}), body: JSON.stringify(corpo) });
      let j = {}; try { j = await r.json(); } catch (e) {}
      if (!r.ok) throw new Error(j.erro || j.error || "Não consegui responder agora.");
      return j;
    } catch (e) {
      if (e && e.name === "AbortError") throw new Error("A resposta demorou demais. Tente uma pergunta mais simples.");
      throw e;
    } finally { clearTimeout(t); }
  }

  // Texto simples com listas "- " e **negrito**.
  const texto = (t) => esc(t).replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>").split("\n").map((l) => /^\s*[-•]\s+/.test(l) ? `<span class="pg-li">${l.replace(/^\s*[-•]\s+/, "")}</span>` : l).join("<br>").replace(/<\/span><br>/g, "</span>");
  const TOM = { bom: "bom", ruim: "ruim", destaque: "dest" };
  // 14/12/2026: na conversa só os 2 indicadores principais; o detalhe fica no PDF.
  function htmlKpis(r) {
    if (!r.kpis || !r.kpis.length) return "";
    return `<div class="pg-kpis">${r.kpis.slice(0, 2).map((k) => `<div class="pg-kpi ${TOM[k.tom] || ""}"><small>${esc(k.rotulo)}</small><b>${esc(k.valor)}</b>${k.sub ? `<i>${esc(k.sub)}</i>` : ""}</div>`).join("")}</div>`;
  }
  function htmlRel(r, i) {
    if (!r) return "";
    r.secoes = r.secoes || [];
    const nG = r.secoes.filter((x) => x.grafico).length, nT = r.secoes.filter((x) => x.colunas.length && x.linhas.length).length;
    const partes = [(r.kpis || []).length ? (r.kpis.length + " indicadores") : "", nG ? nG + (nG > 1 ? " gráficos" : " gráfico") : "", nT ? nT + (nT > 1 ? " tabelas" : " tabela") : ""].filter(Boolean).join(" · ");
    return `<div class="pg-rel">${htmlKpis(r)}<button type="button" class="btn pg-rel-pdf" data-pgpdf="${i}"><span>📄 Baixar relatório em PDF</span><small>${esc(r.titulo)}${partes ? " · " + partes : ""}</small></button></div>`;
  }
  // 13/12/2026: print e material de apoio ensinados pela equipe (perguntas que o assistente não sabia).
  function htmlApoio(m) {
    const L = (m && m.apoio) || [];
    // 13/12/2026: sem a resposta, pede para ativar as notificações; a resposta chega por aviso.
    const lac = m && m.lacuna ? `<div class="pg-lacuna">${est.avisos === true ? "🔔 Te aviso aqui no celular quando tiver a resposta." : `🔔 Ative as notificações para eu te avisar quando tiver a resposta. <button type="button" class="pg-avisos" data-pgavisos="1">${est.avisos === "ativando" ? "Ativando…" : "Ativar notificações"}</button>`}</div>` : "";
    return lac + L.map((a) => `<div class="pg-apoio"><small>Onde achar${a.tela ? " · " + esc(a.tela) : ""}</small>${(a.prints || []).map((u) => `<a href="${esc(u)}" target="_blank" rel="noopener"><img src="${esc(u)}" alt="Print de onde achar no Integra" loading="lazy"></a>`).join("")}${a.material ? `<a class="pg-apoio-mat" href="${esc(a.material.url)}" target="_blank" rel="noopener">📎 ${esc(a.material.nome)}</a>` : ""}</div>`).join("");
  }
  function saudacaoTexto() {
    if (est.interno && est.interno.saudacao) return est.interno.saudacao;
    const n = primeiroNomeUsuario();
    return (n ? "Oi, " + n + "! " : "") + "Em que posso te ajudar?";
  }
  // 16/12/2026: retornos das perguntas que o assistente não soube responder (o texto da equipe, organizado).
  function htmlRetornos() {
    return (est.retornos || []).map((x, k) => `<div class="pg-msg ia pg-ret"><small>📬 Sobre sua pergunta “${esc(String(x.pergunta || "").slice(0, 120))}”</small>${texto(x.texto)}<div class="pg-acoes">${est.falando === "r" + k ? `<button type="button" class="pg-ouvir on" data-pgouvir="r${k}">⏹ Parar a fala</button>` : `<button type="button" class="pg-ouvir" data-pgouvir="r${k}">🔊 Ouvir</button>`}<button type="button" data-pgret="${esc(x.id)}">Ok, entendi</button></div></div>`).join("");
  }
  function htmlMsgs() {
    if (!est.msgs.length) {
      // 12/12/2026: só a saudação do assistente interno (Configurações gerais do app › Assistente interno), pedindo para a pessoa falar.
      // 13/12/2026: a saudação também é falada ao abrir; o balão tem o Ouvir / Parar a fala.
      return htmlRetornos() + `<div class="pg-msg ia">${esc(saudacaoTexto())}<div class="pg-acoes">${est.falando === "s" ? `<button type="button" class="pg-ouvir on" data-pgouvir="s">⏹ Parar a fala</button>` : `<button type="button" class="pg-ouvir" data-pgouvir="s">🔊 ${est.saudOuvida ? "Ouvir de novo" : "Ouvir"}</button>`}</div></div>
        <!-- 12/12/2026: perguntas feitas ficam só no aprendizado (servidor), sem aparecer aqui. -->`;
    }
    // 13/12/2026: conversa por áudio: a mensagem falada aparece como áudio, e toda resposta pode ser ouvida.
    return est.msgs.map((m, i) => m.papel === "user" ? (m.voz ? `<div class="pg-msg eu pg-voz"><span class="pg-voz-cab">🎤 Mensagem de voz</span><small>${esc(m.texto)}</small></div>` : `<div class="pg-msg eu">${esc(m.texto)}</div>`)
      : `<div class="pg-msg ia${m.erro ? " erro" : ""}">${texto(m.texto)}${htmlApoio(m)}${htmlRel(m.relatorio, i)}${m.erro ? "" : `<div class="pg-acoes">${est.falando === i ? `<button type="button" class="pg-ouvir on" data-pgouvir="${i}">⏹ Parar a fala</button>` : (m.audioFalhou ? `<button type="button" class="pg-ouvir pg-ouvir-forte" data-pgouvir="${i}">🔊 Toque para ouvir a resposta</button>` : `<button type="button" class="pg-ouvir" data-pgouvir="${i}">🔊 ${m.ouvida ? "Ouvir de novo" : "Ouvir"}</button>`)}<button type="button" data-pgcopiar="${i}">Copiar</button></div>`}</div>`).join("") +
      (est.ocupado ? `<div class="pg-msg ia pg-dig" title="Procurando no Integra"><i></i><i></i><i></i></div>` : "");
  }

  function pintar() {
    const raiz = document.getElementById("pg-folha");
    if (!raiz) return;
    const lista = raiz.querySelector("#pg-lista");
    lista.innerHTML = htmlMsgs();
    lista.scrollTop = lista.scrollHeight;
    raiz.querySelector("#pg-rest").textContent = est.restantes != null && est.restantes <= 10 ? `Restam ${est.restantes} perguntas hoje.` : "";
    raiz.querySelector("#pg-env").disabled = est.ocupado;
    raiz.querySelector("#pg-limpar").hidden = !est.msgs.length;
    lista.querySelectorAll("[data-pgex]").forEach((b) => { b.onclick = () => enviar(b.getAttribute("data-pgex")); });
    lista.querySelectorAll("[data-pgpdf]").forEach((b) => { b.onclick = () => pdf(est.msgs[Number(b.getAttribute("data-pgpdf"))], b); });
    lista.querySelectorAll("[data-pgavisos]").forEach((b) => {
      b.onclick = async () => {
        const C = window.IntegraCelular;
        if (!C || !C.ativarAvisos || est.avisos === "ativando") return;
        est.avisos = "ativando"; pintar();
        try { await C.ativarAvisos(); est.avisos = true; } catch (e) { est.avisos = false; alert((e && e.message) || String(e)); }
        pintar();
      };
    });
    lista.querySelectorAll("[data-pgouvir]").forEach((b) => {
      b.onclick = () => { const v = b.getAttribute("data-pgouvir");
        if (/^r\d+$/.test(v)) { const x = (est.retornos || [])[Number(v.slice(1))]; if (est.falando === v) pararFala(); else if (x) falar(x.texto, v); return; }
        const i = v === "s" ? "s" : Number(v); if (est.falando === i) pararFala(); else if (i === "s") falar(saudacaoTexto(), "s", true); else { const m = est.msgs[i]; if (m) falar(m.texto, i); } };
    });
    lista.querySelectorAll("[data-pgret]").forEach((b) => {
      b.onclick = () => { const id = b.getAttribute("data-pgret"); est.retornos = (est.retornos || []).filter((x) => x.id !== id); pintar(); api({ acao: "lacuna-retorno-lido", id }).catch(() => {}); };
    });
    lista.querySelectorAll("[data-pgcopiar]").forEach((b) => {
      b.onclick = () => { const m = est.msgs[Number(b.getAttribute("data-pgcopiar"))]; if (navigator.clipboard) navigator.clipboard.writeText(m.texto).then(() => { b.textContent = "Copiado ✓"; }, () => {}); };
    });
  }

  async function enviar(t, voz) {
    t = String(t || "").trim();
    if (!t || est.ocupado) return;
    voz = voz === true || est.voz === true; est.voz = false;
    const hist = est.msgs.filter((m) => !m.erro).slice(-8).map((m) => ({ papel: m.papel, texto: m.texto }));
    est.msgs.push({ papel: "user", texto: t.slice(0, 3000), voz });
    est.ocupado = true; guardar(); pintar();
    const txt = document.getElementById("pg-txt"); if (txt) { txt.value = ""; txt.style.height = ""; }
    try {
      const o = await api({ pergunta: t, historico: hist, voz });
      est.msgs.push({ papel: "assistant", texto: o.resposta || "", relatorio: o.relatorio || null, apoio: o.apoio || [], lacuna: !!o.lacuna, pergunta: t, em: new Date().toISOString() });
      if (o.restantes != null) est.restantes = o.restantes;
      if (o.lacuna && est.avisos !== true && window.IntegraCelular && window.IntegraCelular.avisosAtivos) window.IntegraCelular.avisosAtivos().then((ok) => { if (ok) { est.avisos = true; pintar(); } }).catch(() => {});
    } catch (e) { est.msgs.push({ papel: "assistant", texto: (e && e.message) || "Não consegui responder agora.", erro: true }); }
    est.ocupado = false; guardar(); pintar();
    // Pergunta falada → resposta falada (o texto já aparece na tela enquanto fala).
    const ult = est.msgs.length - 1, r = est.msgs[ult];
    if (voz && r && !r.erro && r.texto && (!est.interno || est.interno.respostaEmAudio !== false)) falar(r.texto, ult, true);
  }

  // 13/12/2026: primeiro nome de quem está logado, para a abertura chamar pelo nome.
  function primeiroNomeUsuario() {
    const u = (window.IntegraCelular && window.IntegraCelular.usuario && window.IntegraCelular.usuario()) || {};
    const b = String(u.nome || u.name || u.displayName || "").trim().split(/\s+/)[0].split("@")[0].split(/[._-]/)[0] || "";
    return b ? b.charAt(0).toUpperCase() + b.slice(1).toLowerCase() : "";
  }
  // Resposta falada com a voz do assistente interno (Azure); sem a voz da Azure, usa a do celular.
  // 13/12/2026: mostra "Parar a fala" enquanto toca e, ao terminar uma resposta a uma pergunta falada, convida a responder pelo microfone.
  let tocando = null, falaId = 0, player = null;
  // 14/12/2026: o celular (sobretudo o iPhone) bloqueia som que toca sozinho depois de esperar a resposta.
  // No toque do microfone, "destrava" um player único e a voz do celular; a resposta usa esse mesmo player.
  const SILENCIO = "data:audio/wav;base64,UklGRmQGAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YUAGAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
  function destravarAudio() {
    try {
      if (!player) { player = new Audio(); player.preload = "auto"; }
      player.src = SILENCIO;
      const p = player.play(); if (p && p.then) p.then(() => { try { player.pause(); } catch (e) {} }).catch(() => {});
    } catch (e) {}
    try { if (window.speechSynthesis && !destravarAudio.fala) { const u = new SpeechSynthesisUtterance(" "); u.volume = 0; speechSynthesis.speak(u); destravarAudio.fala = true; } } catch (e) {}
  }
  function pararFala() {
    falaId++;
    try { if (tocando) tocando.pause(); } catch (e) {}
    tocando = null;
    try { if (window.speechSynthesis) speechSynthesis.cancel(); } catch (e) {}
    if (est.falando != null) { est.falando = null; pintar(); }
  }
  async function falar(texto, idx, conversa) {
    pararFala();
    const id = falaId;
    const m = idx != null && idx !== "s" ? est.msgs[idx] : null;
    if (m) { m.ouvida = true; m.audioFalhou = false; }
    // 14/12/2026: se o celular não deixar tocar sozinho, mostra "Toque para ouvir a resposta" em destaque.
    const falhou = () => { if (id !== falaId) return; if (m && conversa) m.audioFalhou = true; acabou(); };
    if (idx === "s") est.saudOuvida = true;
    if (m || idx === "s") { est.falando = idx; pintar(); }
    const acabou = () => {
      if (id !== falaId) return;
      tocando = null;
      if (est.falando != null) { est.falando = null; pintar(); }
      if (conversa && idx !== "s") convidar();
    };
    const curto = (window.FalaNumeros ? window.FalaNumeros.falaNumeros(String(texto)) : String(texto)).replace(/[*_#`>|]/g, " ").replace(/\s+/g, " ").trim().slice(0, 1100);
    try {
      // 13/12/2026: o áudio da saudação fica guardado na sessão, para não chamar a Azure a cada abertura.
      let o = idx === "s" ? audioSaudacao(curto) : null;
      if (!o) o = await Promise.race([api({ acao: "voz", texto: curto }), new Promise((ok) => setTimeout(() => ok(null), 20000))]);
      if (idx === "s" && o && o.audio) audioSaudacao(curto, o);
      if (id !== falaId) return;
      if (o && o.audio) {
        const a = player || new Audio();
        a.src = "data:" + (o.tipo || "audio/mpeg") + ";base64," + o.audio;
        tocando = a; a.onended = acabou; a.onerror = acabou;
        // Som bloqueado pelo celular: tenta a voz do próprio celular antes de desistir.
        a.play().catch(() => { if (id !== falaId) return; tocando = null; if (!falarCelular()) falhou(); }); return;
      }
    } catch (e) { if (id !== falaId) return; }
    if (!falarCelular()) falhou();
    function falarCelular() {
      try {
        if (window.speechSynthesis) { const u = new SpeechSynthesisUtterance(curto); u.lang = "pt-BR"; u.onend = acabou; u.onerror = (e) => ((e && e.error) === "not-allowed" ? falhou() : acabou()); speechSynthesis.cancel(); speechSynthesis.speak(u); return true; }
      } catch (e) {}
      return false;
    }
  }
  const CHAVE_SAUD = "integra-pergunte-saudacao-audio-v2";
  function audioSaudacao(texto, novo) {
    try {
      if (novo) { sessionStorage.setItem(CHAVE_SAUD, JSON.stringify({ texto, audio: novo.audio, tipo: novo.tipo })); return novo; }
      const c = JSON.parse(sessionStorage.getItem(CHAVE_SAUD) || "null");
      return c && c.texto === texto && c.audio ? c : null;
    } catch (e) { return null; }
  }
  // Ao abrir sem conversa em andamento, fala a saudação (se a resposta em áudio estiver ligada) e convida a responder pelo microfone.
  let saudouNaAbertura = false;
  // 15/12/2026: a saudação é falada ao abrir, mas sem convidar a pessoa a gravar (o microfone não pisca); espera ela digitar ou falar.
  function saudarFalando() {
    if (saudouNaAbertura || est.msgs.length || !document.getElementById("pg-folha")) return;
    if (est.interno && est.interno.respostaEmAudio === false) return;
    saudouNaAbertura = true;
    falar(saudacaoTexto(), "s", true);
  }
  function convidar() {
    const mic = document.getElementById("pg-mic"), txt = document.getElementById("pg-txt");
    if (!mic || grav || est.ocupado) return;
    mic.classList.add("convite");
    if (txt) txt.placeholder = "Digite ou fale no microfone";
  }

  /* ---------- PDF (jsPDF + autotable, os mesmos do Integra, carregados só quando pedir) ---------- */
  const carregar = (src) => new Promise((ok, erro) => { const s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = () => erro(new Error("Não consegui carregar o gerador de PDF. Verifique a internet.")); document.head.appendChild(s); });
  async function jsPdf() {
    if (!(window.jspdf && window.jspdf.jsPDF)) await carregar("https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js");
    const J = window.jspdf.jsPDF;
    if (!(J.API && J.API.autoTable)) await carregar("https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.5.31/jspdf.plugin.autotable.min.js");
    return J;
  }
  /* PDF em formato de dashboard (13/12/2026): faixa, indicadores, gráficos e tabelas curtas; tenta caber numa página. */
  const VERDE = [16, 84, 54], CORES = [[16, 84, 54], [220, 38, 38], [37, 99, 235]];
  const TONS_PDF = { bom: { f: [236, 253, 245], t: [4, 120, 87] }, ruim: { f: [254, 242, 242], t: [185, 28, 28] }, destaque: { f: [16, 84, 54], t: [255, 255, 255] }, neutro: { f: [241, 245, 249], t: [71, 85, 105] } };
  function abrev(v) {
    const a = Math.abs(v), sinal = v < 0 ? "-" : "";
    const f = (n, d) => n.toLocaleString("pt-BR", { maximumFractionDigits: d });
    if (a >= 1e6) return sinal + f(a / 1e6, 1) + " mi";
    if (a >= 1e4) return sinal + f(a / 1e3, 0) + " mil";
    if (a >= 1e3) return sinal + f(a / 1e3, 1) + " mil";
    return sinal + f(a, a < 10 ? 1 : 0);
  }
  function grafico(doc, g, x, y, w, h) {
    const n = g.rotulos.length, todos = g.series.flatMap((s) => s.valores);
    let max = Math.max(0, ...todos), min = Math.min(0, ...todos);
    if (max === min) max = min + 1;
    doc.setLineWidth(0.4);
    if (g.series.length > 1) {
      let lx = x + w;
      doc.setFontSize(7);
      g.series.slice().reverse().forEach((s, k) => {
        const i = g.series.length - 1 - k, tw = doc.getTextWidth(s.nome) + 14;
        lx -= tw; doc.setFillColor(...CORES[i]); doc.rect(lx, y + 1, 7, 7, "F"); doc.setTextColor(71, 85, 105); doc.text(s.nome, lx + 10, y + 7.5);
      });
      y += 12; h -= 12;
    }
    if (g.tipo === "barras_horizontais") {
      const rotW = Math.min(150, w * 0.36), area = w - rotW - 40, linha = Math.min(16, h / n), bh = linha * 0.68 / g.series.length;
      const zero = x + rotW + area * (-min / (max - min));
      g.rotulos.forEach((r, i) => {
        const cy = y + i * linha;
        doc.setFontSize(7); doc.setTextColor(51, 65, 85);
        doc.text(doc.splitTextToSize(r, rotW - 6)[0], x + rotW - 4, cy + linha / 2 + 2.5, { align: "right" });
        g.series.forEach((s, k) => {
          const v = s.valores[i] || 0, len = area * Math.abs(v) / (max - min);
          doc.setFillColor(...CORES[k]);
          doc.rect(v >= 0 ? zero : zero - len, cy + linha * 0.16 + k * bh, Math.max(len, 0.5), bh, "F");
          doc.setFontSize(6.5); doc.setTextColor(71, 85, 105);
          doc.text(abrev(v), (v >= 0 ? zero + len : zero) + 3, cy + linha * 0.16 + k * bh + bh / 2 + 2.2);
        });
      });
      return;
    }
    const base = y + h - 14, alto = h - 26, esc_ = (v) => base - alto * (v - min) / (max - min), zeroY = esc_(0);
    doc.setDrawColor(226, 232, 240);
    [0, 0.5, 1].forEach((t) => { const v = min + (max - min) * t, yy = esc_(v); doc.line(x + 30, yy, x + w, yy); doc.setFontSize(6.5); doc.setTextColor(148, 163, 184); doc.text(abrev(v), x + 27, yy + 2, { align: "right" }); });
    const x0 = x + 34, larg = (w - 36) / n;
    const passo = Math.ceil(n / Math.max(1, Math.floor((w - 36) / 34)));
    g.rotulos.forEach((r, i) => { if (i % passo === 0) { doc.setFontSize(6.5); doc.setTextColor(100, 116, 139); doc.text(String(r).slice(0, 10), x0 + larg * i + larg / 2, base + 9, { align: "center" }); } });
    if (g.tipo === "linha") {
      g.series.forEach((s, k) => {
        doc.setDrawColor(...CORES[k]); doc.setLineWidth(1.4);
        s.valores.forEach((v, i) => { if (i) doc.line(x0 + larg * (i - 0.5), esc_(s.valores[i - 1]), x0 + larg * (i + 0.5), esc_(v)); });
        doc.setFillColor(...CORES[k]);
        s.valores.forEach((v, i) => doc.circle(x0 + larg * (i + 0.5), esc_(v), 1.6, "F"));
        if (g.series.length === 1 && n <= 14) s.valores.forEach((v, i) => { doc.setFontSize(6.3); doc.setTextColor(51, 65, 85); doc.text(abrev(v), x0 + larg * (i + 0.5), esc_(v) - 4, { align: "center" }); });
      });
      doc.setLineWidth(0.4);
      return;
    }
    const bw = larg * 0.72 / g.series.length;
    g.series.forEach((s, k) => s.valores.forEach((v, i) => {
      const bx = x0 + larg * i + larg * 0.14 + k * bw, yy = esc_(v);
      doc.setFillColor(...CORES[k]); doc.rect(bx, Math.min(yy, zeroY), bw, Math.max(Math.abs(zeroY - yy), 0.5), "F");
      if (n * g.series.length <= 16) { doc.setFontSize(6.3); doc.setTextColor(51, 65, 85); doc.text(abrev(v), bx + bw / 2, (v >= 0 ? yy - 3 : yy + 8), { align: "center" }); }
    }));
  }
  // 13/12/2026: logo da Moura Leite no topo do PDF (se carregar; sem ele, segue só com texto).
  let logoPdf;
  async function logoDataUrl() {
    if (logoPdf !== undefined) return logoPdf;
    try {
      const bl = await (await fetch("/vistoria-app/logo-ml.png?v=1")).blob();
      logoPdf = await new Promise((ok) => { const fr = new FileReader(); fr.onload = () => ok(fr.result); fr.onerror = () => ok(null); fr.readAsDataURL(bl); });
    } catch (e) { logoPdf = null; }
    return logoPdf;
  }
  // 14/12/2026: relatório organizado: indicadores em grade única, seções numeradas, gráfico e tabela na mesma largura,
  // números alinhados à direita, linhas zebradas e total em destaque; texto que só repete um indicador sai.
  const numerico = (v) => /^[-+−]?\s*(R\$\s*)?[-+−]?\d[\d.,]*\s*(%|mi|mil|m²|d|dias)?$/i.test(String(v || "").trim());
  function montarPdf(J, m, orient, z, logo) {
    const R = m.relatorio, kpis = R.kpis || [], pais = orient === "landscape";
    const valoresKpi = kpis.map((k) => String(k.valor || "").trim()).filter((v) => /\d/.test(v));
    const secoes = (R.secoes || []).map((x) => (x.texto && valoresKpi.some((v) => x.texto.indexOf(v) >= 0) ? Object.assign({}, x, { texto: "" }) : x));
    const doc = new J({ unit: "pt", format: "a4", orientation: orient });
    const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight(), M = 30, CW = W - 2 * M, GAP = Math.round(14 * Math.max(z, 0.8));
    const u = (window.IntegraCelular && window.IntegraCelular.usuario && window.IntegraCelular.usuario()) || {};
    const quando = new Date(m.em || Date.now()).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
    const CINZA = [100, 116, 139], ESCURO = [15, 23, 42], LINHA = [226, 232, 240];
    // Faixa do topo
    const hTopo = 48;
    doc.setFillColor(...VERDE); doc.rect(0, 0, W, hTopo, "F");
    doc.setFillColor(243, 112, 33); doc.rect(0, hTopo, W, 2.5, "F");
    let tx = M;
    if (logo) { try { doc.setFillColor(255, 255, 255); doc.circle(M + 15, hTopo / 2, 16, "F"); doc.addImage(logo, "PNG", M + 3, hTopo / 2 - 12, 24, 24); tx = M + 40; } catch (e) {} }
    doc.setTextColor(255); doc.setFont("helvetica", "bold");
    let ft = 14; doc.setFontSize(ft);
    while (ft > 10 && doc.getTextWidth(R.titulo) > W - M - tx - 120) { ft -= 0.5; doc.setFontSize(ft); }
    doc.text(doc.splitTextToSize(R.titulo, W - M - tx - 120)[0], tx, 22);
    doc.setFont("helvetica", "normal"); doc.setFontSize(7.5); doc.text("Moura Leite · Pergunte ao Integra", tx, 35);
    doc.text(quando, W - M, 22, { align: "right" });
    if (u.email) doc.text(u.email, W - M, 35, { align: "right" });
    let y = hTopo + 16;
    const novaPagina = (precisa) => { if (y + precisa > H - 28) { doc.addPage(); y = 36; return true; } return false; };
    if (m.pergunta) { doc.setFont("helvetica", "italic"); doc.setFontSize(8); doc.setTextColor(...CINZA); doc.text(doc.splitTextToSize("“" + m.pergunta + "”", CW)[0], M, y); doc.setFont("helvetica", "normal"); y += 14; }
    // Indicadores: grade única, cartões do mesmo tamanho, alinhados às margens.
    if (kpis.length) {
      const por = pais ? Math.min(kpis.length, 6) : (kpis.length <= 4 ? kpis.length : 3), gap = 10, kw = (CW - gap * (por - 1)) / por, kh = Math.round(54 * Math.max(z, 0.8));
      const linhasK = Math.ceil(kpis.length / por), naUltima = kpis.length - (linhasK - 1) * por;
      kpis.forEach((k, i) => {
        const l = Math.floor(i / por), c = i % por, ult = l === linhasK - 1, nl = ult ? naUltima : por;
        // A última linha ocupa a largura toda (cartões mais largos), para a grade fechar nas duas margens.
        const kw2 = ult ? (CW - gap * (nl - 1)) / nl : kw;
        const kx = M + c * (kw2 + gap), ky = y + l * (kh + gap), t = TONS_PDF[k.tom] || TONS_PDF.neutro, claro = k.tom === "destaque";
        if (claro) { doc.setFillColor(...VERDE); doc.roundedRect(kx, ky, kw2, kh, 6, 6, "F"); }
        else { doc.setFillColor(248, 250, 252); doc.setDrawColor(...LINHA); doc.setLineWidth(0.6); doc.roundedRect(kx, ky, kw2, kh, 6, 6, "FD"); doc.setFillColor(...(k.tom === "bom" ? [16, 185, 129] : k.tom === "ruim" ? [220, 38, 38] : [148, 163, 184])); doc.rect(kx, ky + 8, 2.5, kh - 16, "F"); }
        doc.setFontSize(6.8); doc.setFont("helvetica", "bold"); doc.setTextColor(...(claro ? [209, 250, 229] : CINZA)); doc.text(doc.splitTextToSize(String(k.rotulo).toUpperCase(), kw2 - 18)[0], kx + 10, ky + 14);
        doc.setFontSize(kw2 < 130 ? 12.5 : 15); doc.setTextColor(...(claro ? [255, 255, 255] : ESCURO)); doc.text(doc.splitTextToSize(String(k.valor), kw2 - 18)[0], kx + 10, ky + kh * 0.62);
        if (k.sub) { doc.setFont("helvetica", "normal"); doc.setFontSize(6.8); doc.setTextColor(...(claro ? [209, 250, 229] : t.t)); doc.text(doc.splitTextToSize(String(k.sub), kw2 - 18)[0], kx + 10, ky + kh - 8); }
      });
      doc.setFont("helvetica", "normal");
      y += linhasK * (kh + gap) - gap + GAP + 4;
    }
    let n = 0;
    const altG = (g) => g.tipo === "barras_horizontais" ? Math.max(70, Math.min(210, 24 + g.rotulos.length * 15) * z) : Math.max(90, 140 * z);
    // Cabeçalho da seção: número num quadrado verde, título e linha fina até a margem.
    const titulo = (t, x, w) => {
      n++;
      doc.setFillColor(...VERDE); doc.roundedRect(x, y, 13, 13, 2.5, 2.5, "F");
      doc.setFont("helvetica", "bold"); doc.setFontSize(7.5); doc.setTextColor(255); doc.text(String(n), x + 6.5, y + 9.3, { align: "center" });
      doc.setFontSize(10); doc.setTextColor(...ESCURO);
      const tt = doc.splitTextToSize(t || "", w - 30)[0] || "";
      doc.text(tt, x + 19, y + 10);
      const fim = x + 19 + doc.getTextWidth(tt) + 8;
      if (fim < x + w) { doc.setDrawColor(...LINHA); doc.setLineWidth(0.6); doc.line(fim, y + 6.5, x + w, y + 6.5); }
      doc.setFont("helvetica", "normal");
    };
    const tabela = (s, startY, left, right) => {
      const ultima = s.linhas.length && /^total/i.test(String(s.linhas[s.linhas.length - 1][0] || ""));
      const pad = Math.max(1.6, 2.6 * z);
      const direita = s.colunas.map((c, k) => k > 0 && s.linhas.filter((l) => String(l[k] || "").trim()).every((l) => numerico(l[k])));
      doc.autoTable({ startY, head: [s.colunas], body: s.linhas, margin: { left, right, top: 36, bottom: 30 }, theme: "plain",
        styles: { font: "helvetica", fontSize: Math.max(6.2, 7.6 * z), cellPadding: { top: pad, bottom: pad, left: 6, right: 6 }, textColor: [30, 41, 59], lineWidth: 0, valign: "middle" },
        headStyles: { fillColor: VERDE, textColor: 255, fontStyle: "bold", fontSize: Math.max(6.2, 7.2 * z) },
        alternateRowStyles: { fillColor: [248, 250, 252] },
        columnStyles: Object.fromEntries(s.colunas.map((c, k) => [k, direita[k] ? { halign: "right" } : (k ? {} : { fontStyle: "bold" })])),
        didParseCell: (d) => {
          if (d.section === "head" && direita[d.column.index]) d.cell.styles.halign = "right";
          if (ultima && d.section === "body" && d.row.index === s.linhas.length - 1) { d.cell.styles.fontStyle = "bold"; d.cell.styles.fillColor = [236, 253, 245]; d.cell.styles.textColor = VERDE; }
        },
        // Separador fino entre as linhas (e verde acima do total), desenhado à mão para ficar igual em todo leitor de PDF.
        didDrawCell: (d) => {
          if (d.section !== "body") return;
          const tot = ultima && d.row.index === s.linhas.length - 1;
          doc.setDrawColor(...(tot ? VERDE : LINHA)); doc.setLineWidth(tot ? 0.8 : 0.4);
          if (tot) doc.line(d.cell.x, d.cell.y, d.cell.x + d.cell.width, d.cell.y);
          else doc.line(d.cell.x, d.cell.y + d.cell.height, d.cell.x + d.cell.width, d.cell.y + d.cell.height);
        } });
      return doc.lastAutoTable.finalY;
    };
    const temTab = (x) => x && x.colunas.length && x.linhas.length;
    const soGraf = (x) => x && x.grafico && !temTab(x) && !x.texto;
    const nota = (t, x, w) => { doc.setFontSize(7.8); doc.setTextColor(...CINZA); doc.splitTextToSize(t, w).slice(0, 2).forEach((l) => { doc.text(l, x, y + 6); y += 10; }); };
    for (let i = 0; i < secoes.length; i++) {
      const s = secoes[i], prox = secoes[i + 1];
      // Dois gráficos sem tabela, um seguido do outro, lado a lado com a mesma altura.
      const pareia = soGraf(s) && soGraf(prox) && (pais || (s.grafico.tipo !== "barras_horizontais" && prox.grafico.tipo !== "barras_horizontais"));
      if (pareia) {
        const hG = Math.max(altG(s.grafico), altG(prox.grafico));
        novaPagina(hG + 26);
        const w2 = (CW - 16) / 2, y0 = y;
        [s, prox].forEach((x, k) => { y = y0; const gx = M + k * (w2 + 16); titulo(x.titulo, gx, w2); grafico(doc, x.grafico, gx, y0 + 20, w2, hG); });
        y = y0 + hG + 20 + GAP; i++; continue;
      }
      // Paisagem: gráfico à esquerda e tabela curta à direita, começando na mesma linha.
      if (pais && s.grafico && temTab(s) && s.linhas.length <= 16 && s.colunas.length <= 5) {
        const hG = altG(s.grafico), gw = CW * 0.46;
        novaPagina(Math.max(hG, 20 + s.linhas.length * 12) + 26);
        titulo(s.titulo, M, CW); y += 20;
        if (s.texto) nota(s.texto, M, CW);
        const y0 = y;
        grafico(doc, s.grafico, M, y0, gw, hG);
        const fimTab = tabela(s, y0, M + gw + 18, M);
        y = Math.max(y0 + hG, fimTab) + GAP; continue;
      }
      const hG = s.grafico ? altG(s.grafico) : 0;
      novaPagina(26 + hG + (temTab(s) ? 40 : 0));
      titulo(s.titulo, M, CW); y += 20;
      if (s.texto) nota(s.texto, M, CW);
      if (s.grafico) { grafico(doc, s.grafico, M, y, CW, hG); y += hG + 6; }
      if (temTab(s)) y = tabela(s, y + 2, M, M);
      y += GAP;
    }
    // Rodapé em todas as páginas.
    const np = doc.internal.getNumberOfPages();
    for (let p = 1; p <= np; p++) {
      doc.setPage(p);
      doc.setDrawColor(...LINHA); doc.setLineWidth(0.5); doc.line(M, H - 20, W - M, H - 20);
      doc.setFontSize(6.6); doc.setTextColor(148, 163, 184);
      doc.text("Gerado no Pergunte ao Integra em " + quando + (u.email ? " por " + u.email : "") + " · dados do Integra. Confira antes de repassar.", M, H - 11);
      if (np > 1) doc.text("Página " + p + " de " + np, W - M, H - 11, { align: "right" });
    }
    return doc;
  }
  async function pdf(m, b) {
    if (!m || !m.relatorio) return;
    const alvo = b.querySelector("span") || b, rot = alvo.textContent; b.disabled = true; alvo.textContent = "Gerando PDF…";
    try {
      const J = await jsPdf();
      const logo = await logoDataUrl();
      const R = m.relatorio, secoes = R.secoes || [];
      const larga = secoes.some((s) => s.colunas.length >= 6 || s.linhas.some((l) => l.join(" ").length > 80));
      const ordem = larga
        ? [["landscape", 1], ["portrait", 1], ["landscape", 0.85], ["portrait", 0.85], ["landscape", 0.7], ["portrait", 0.7]]
        : [["portrait", 1], ["landscape", 1], ["portrait", 0.85], ["landscape", 0.85], ["portrait", 0.7], ["landscape", 0.7]];
      let doc = null;
      for (const [o, z] of ordem) { doc = montarPdf(J, m, o, z, logo); if (doc.internal.getNumberOfPages() === 1) break; }
      if (doc.internal.getNumberOfPages() > 1) doc = montarPdf(J, m, "landscape", 0.7, logo);
      const nome = "relatorio-" + R.titulo.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 50) + ".pdf";
      doc.save(nome || "relatorio.pdf");
      alvo.textContent = "📄 PDF baixado ✓ · baixar de novo";
    } catch (e) { alert((e && e.message) || "Não consegui gerar o PDF."); alvo.textContent = rot; }
    b.disabled = false;
  }


  function abrir() {
    if (document.getElementById("pg-folha")) return;
    const el = document.createElement("div");
    el.id = "pg-folha"; el.className = "pg-folha";
    el.innerHTML = `<div class="pg-cab"><b>✨ <span id="pg-nome">${esc((est.interno && est.interno.nome) || "Pergunte ao Integra")}</span></b><button type="button" id="pg-limpar" class="pg-limpar">Nova conversa</button><button type="button" id="pg-fechar" class="pg-fechar" aria-label="Fechar">✕</button></div>
      <div class="pg-lista" id="pg-lista"></div>
      <form class="pg-form" id="pg-form"><button type="button" class="pg-mic" id="pg-mic" aria-label="Falar a dúvida (até 1 minuto)">🎤</button><textarea id="pg-txt" rows="1" maxlength="3000" placeholder="Digite ou fale no microfone"></textarea><button type="submit" class="btn" id="pg-env" aria-label="Enviar">➤</button></form>
      <p class="pg-nota">Resposta por IA (Claude), com os dados que o seu perfil do Integra libera. Pode errar: confira antes de repassar. <span id="pg-rest"></span></p>`;
    document.body.appendChild(el);
    document.body.classList.add("pg-aberto");
    const txt = el.querySelector("#pg-txt");
    el.querySelector("#pg-fechar").onclick = fechar;
    el.querySelector("#pg-limpar").onclick = () => { if (est.ocupado) return; est.msgs = []; guardar(); pintar(); };
    el.querySelector("#pg-form").onsubmit = (e) => { e.preventDefault(); pararGravacao(); enviar(txt.value); };
    ligarMic(el, txt);
    txt.onkeydown = (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); enviar(txt.value); } };
    txt.oninput = () => { txt.style.height = ""; txt.style.height = Math.min(txt.scrollHeight, 120) + "px"; };
    pintar();
    saudouNaAbertura = false;
    if (!est.areas) api({ acao: "areas" }).then((o) => { est.areas = o.areas || []; est.interno = o.interno || null; const nb = document.querySelector("#pg-nome"); if (nb && est.interno && est.interno.nome) nb.textContent = est.interno.nome; est.sugestoes = o.sugestoes || []; est.lacunas = o.lacunas || []; est.retornos = o.retornos || []; if (o.limite != null) est.restantes = Math.max(0, o.limite - (o.usadas || 0)); pintar(); saudarFalando(); }).catch(() => saudarFalando());
    else saudarFalando();
  }
  function fechar() { pararGravacao(true); pararFala(); const el = document.getElementById("pg-folha"); if (el) el.remove(); document.body.classList.remove("pg-aberto"); }

  /* ---------- Dúvida falada (11/12/2026): até 1 minuto ----------
     A pessoa fala a dúvida; ao parar, a mensagem de voz é enviada sozinha e a resposta volta falada (13/12/2026).
     15/12/2026: o reconhecimento do próprio celular parou de devolver texto em alguns aparelhos ("falo e nada volta").
     Agora a ordem é: 1) grava (WAV 16 kHz) e o Integra transcreve pela Azure (/api/pergunte, acao transcrever; o áudio
     não fica guardado); 2) só sem gravação, o reconhecimento do celular. Sem texto, avisa em vez de ficar calado. */
  const MAX_S = 60;
  const Reconhecimento = window.SpeechRecognition || window.webkitSpeechRecognition;
  let grav = null; // { parar(cancelar), relogio }
  function pararGravacao(cancelar) { if (grav) { const g = grav; grav = null; if (g.relogio) g.relogio(); g.parar(!!cancelar); } }
  function relogio(bt, aoFim) {
    const ini = Date.now();
    const mostrar = () => { const f = Math.max(0, MAX_S - Math.floor((Date.now() - ini) / 1000)); bt.textContent = "⏹ " + Math.floor(f / 60) + ":" + String(f % 60).padStart(2, "0"); };
    mostrar();
    const t = setInterval(() => { mostrar(); if (Date.now() - ini >= MAX_S * 1000) { clearInterval(t); aoFim(); } }, 250);
    return () => clearInterval(t);
  }
  function ligarMic(el, txt) {
    const mic = el.querySelector("#pg-mic");
    const podeGravar = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && (window.AudioContext || window.webkitAudioContext));
    if (!Reconhecimento && !podeGravar) { mic.hidden = true; return; }
    const nota = (t) => { txt.placeholder = t; };
    const fim = () => { mic.classList.remove("on"); mic.textContent = "🎤"; nota("Digite ou fale no microfone"); };
    // 13/12/2026: ao parar a gravação, a mensagem de voz já vai (conversa por áudio); o que estava escrito vai junto.
    const pronto = (dito) => {
      fim();
      dito = String(dito || "").trim();
      if (!dito) { alert("Não entendi o áudio. Tente falar mais perto do celular ou escreva a sua dúvida."); return; }
      const tudo = (txt.value.trim() ? txt.value.trim() + " " : "") + dito;
      txt.value = ""; txt.oninput();
      enviar(tudo, true);
    };
    mic.onclick = async () => {
      destravarAudio();
      if (grav) return pararGravacao();
      if (est.ocupado) return;
      mic.classList.remove("convite");
      pararFala();
      if (Reconhecimento && !podeGravar) {
        let final = "", parcial = "", parou = false, cancelado = false;
        const base = txt.value.trim();
        const rec = new Reconhecimento();
        rec.lang = "pt-BR"; rec.interimResults = true; rec.continuous = true; rec.maxAlternatives = 1;
        rec.onresult = (ev) => {
          parcial = "";
          for (let k = ev.resultIndex; k < ev.results.length; k++) { const r = ev.results[k]; if (r.isFinal) final += r[0].transcript + " "; else parcial += r[0].transcript; }
          txt.value = ((base ? base + " " : "") + final + parcial).trim(); txt.oninput();
        };
        rec.onerror = (ev) => {
          const e = ev && ev.error;
          if (e === "not-allowed" || e === "service-not-allowed") alert("Para falar a dúvida, permita o uso do microfone para este app nas configurações do celular.");
          else if (e === "network") alert("O reconhecimento de voz precisa de internet. Tente de novo ou escreva a sua dúvida.");
        };
        rec.onend = () => { if (parou) return; parou = true; const g = grav; grav = null; if (g && g.relogio) g.relogio(); txt.value = base; if (!cancelado) pronto((final + parcial).trim() || " "); else fim(); };
        try { rec.start(); } catch (e) { alert("Não foi possível usar o microfone agora. Escreva a sua dúvida."); return; }
        mic.classList.add("on"); nota("Ouvindo… toque em ⏹ para enviar");
        const gr = { parar: (c) => { cancelado = c; try { rec.stop(); } catch (e) {} }, relogio: null };
        grav = gr; gr.relogio = relogio(mic, () => { if (grav === gr) pararGravacao(); });
        return;
      }
      // Grava e transcreve no servidor (Azure).
      let stream;
      try { stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } }); }
      catch (e) { alert("Para falar a dúvida, permita o uso do microfone para este app nas configurações do celular."); return; }
      const AC = window.AudioContext || window.webkitAudioContext;
      const ctx = new AC();
      const fonte = ctx.createMediaStreamSource(stream);
      const proc = ctx.createScriptProcessor(4096, 1, 1);
      const pedacos = [];
      proc.onaudioprocess = (ev) => { pedacos.push(new Float32Array(ev.inputBuffer.getChannelData(0))); };
      fonte.connect(proc); proc.connect(ctx.destination);
      mic.classList.add("on"); nota("Gravando… toque em ⏹ para enviar");
      const desligar = () => { try { proc.disconnect(); fonte.disconnect(); } catch (e) {} stream.getTracks().forEach((t) => t.stop()); const taxa = ctx.sampleRate; ctx.close().catch(() => {}); return taxa; };
      grav = {
        relogio: null,
        parar: async (cancelar) => {
          const taxa = desligar();
          if (cancelar) return fim();
          mic.textContent = "…"; nota("Transcrevendo…");
          try {
            const wav = paraWav(pedacos, taxa);
            const o = await api({ acao: "transcrever", audio: "data:audio/wav;base64," + base64(wav) });
            if (!o.texto) { fim(); alert("Não entendi o áudio. Tente falar mais perto do celular ou escreva a sua dúvida."); return; }
            pronto(o.texto);
          } catch (e) { fim(); alert((e && e.message) || "Não foi possível transcrever agora."); }
        }
      };
      const g = grav; g.relogio = relogio(mic, () => { if (grav === g) pararGravacao(); });
    };
  }
  // Áudio do microfone → WAV PCM 16 bits, 16 kHz, mono (formato que a Azure aceita), cortado em 60 s.
  function paraWav(pedacos, taxa) {
    const total = pedacos.reduce((t, p) => t + p.length, 0);
    const bruto = new Float32Array(total); let o = 0; pedacos.forEach((p) => { bruto.set(p, o); o += p.length; });
    const alvo = 16000, passo = taxa / alvo;
    const n = Math.min(Math.floor(bruto.length / passo), alvo * MAX_S);
    const buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
    const str = (i, t) => { for (let k = 0; k < t.length; k++) v.setUint8(i + k, t.charCodeAt(k)); };
    str(0, "RIFF"); v.setUint32(4, 36 + n * 2, true); str(8, "WAVE"); str(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, alvo, true); v.setUint32(28, alvo * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, "data"); v.setUint32(40, n * 2, true);
    for (let i = 0; i < n; i++) {
      // média simples da janela (reduz o chiado ao baixar a taxa)
      const a = Math.floor(i * passo), b = Math.max(a + 1, Math.floor((i + 1) * passo)); let s = 0; for (let k = a; k < b && k < bruto.length; k++) s += bruto[k];
      const x = Math.max(-1, Math.min(1, s / (b - a)));
      v.setInt16(44 + i * 2, x < 0 ? x * 0x8000 : x * 0x7fff, true);
    }
    return new Uint8Array(buf);
  }
  function base64(u8) { let s = ""; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); }

  window.IntegraCelularPergunte = { abrir, fechar };
})();
