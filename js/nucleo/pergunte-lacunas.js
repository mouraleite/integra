/* Janela "Pergunta sem resposta no Pergunte ao Integra" (13/12/2026). Desde 13/12/2026 não abre mais sozinha ao entrar:
   as perguntas ficam em Suporte › Suporte agente (js/nucleo/roadmap.js), que abre esta janela por PergunteLacunas.responder.
   Quando o assistente interno do app não sabe responder, a pergunta fica em settings/pergunte_lacunas. Ao entrar no
   Integra, quem responde (settings/pergunte_config.respondeLacunas; padrão israel@mouraleite.com.br) vê uma pergunta
   por vez e informa:
     - o print de onde a informação está no Integra (colar com Ctrl+V ou escolher, até 3 imagens);
     - o material de apoio (arquivo ou link);
     - como fazer a consulta (texto com o caminho da tela e os passos), escrito ou por áudio (13/12/2026);
     - sem nada mapeado: manda para a fila de melhorias (Suporte › Suporte agente) como urgente, importante ou irrelevante.
   Ao salvar, o Claude lê a explicação, o áudio e os prints e mostra o que aprendeu (e se ainda falta desenvolver).
   "Salvar e ensinar o bot" grava pelo /api/pergunte (acao lacuna-responder); o assistente passa a usar a resposta.
   Os arquivos vão para o armazenamento do Integra em pergunte-lacunas/<id>/ (bucket privado "arquivos").
   Respeita a chave do catálogo de pop-ups (window.PopupAtivo("pergunte-lacuna")). "Depois" adia por 1 dia. */
(function () {
  "use strict";
  const ID = "pergunte-lacuna";
  const ADIA = "crm_pergunte_lacuna_adiadas_v1";
  const esc = (v) => String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const dataBr = (iso) => { const d = new Date(iso); return isNaN(d) ? "" : d.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) + " " + d.toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" }); };

  async function api(corpo) {
    const r = await fetch("/api/pergunte", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(j.erro || "Falha " + r.status), { http: r.status });
    return j;
  }
  const adiadas = () => { try { return JSON.parse(localStorage.getItem(ADIA) || "{}") || {}; } catch (e) { return {}; } };
  function adiar(id) { const a = adiadas(); a[id] = Date.now() + 24 * 3600 * 1000; try { localStorage.setItem(ADIA, JSON.stringify(a)); } catch (e) {} }

  // Imagem reduzida para JPEG (até 1600 px), para o print não pesar.
  function reduzir(arquivo) {
    return new Promise((ok) => {
      if (!/^image\//.test(arquivo.type) || /gif|svg/.test(arquivo.type)) return ok(arquivo);
      const url = URL.createObjectURL(arquivo), img = new Image();
      img.onload = () => {
        const k = Math.min(1, 1600 / Math.max(img.width, img.height));
        const c = document.createElement("canvas");
        c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        c.toBlob((b) => ok(b || arquivo), "image/jpeg", 0.85);
      };
      img.onerror = () => { URL.revokeObjectURL(url); ok(arquivo); };
      img.src = url;
    });
  }
  // Áudio do microfone → WAV 16 kHz mono (formato da transcrição), em pedaços de até 55 s.
  function paraWav(pedacos, taxa) {
    const total = pedacos.reduce((t, p) => t + p.length, 0);
    const bruto = new Float32Array(total); let o = 0; pedacos.forEach((p) => { bruto.set(p, o); o += p.length; });
    const alvo = 16000, passo = taxa / alvo, n = Math.min(Math.floor(bruto.length / passo), alvo * 60);
    const buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
    const str = (i, t) => { for (let k = 0; k < t.length; k++) v.setUint8(i + k, t.charCodeAt(k)); };
    str(0, "RIFF"); v.setUint32(4, 36 + n * 2, true); str(8, "WAVE"); str(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, alvo, true); v.setUint32(28, alvo * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, "data"); v.setUint32(40, n * 2, true);
    for (let i = 0; i < n; i++) {
      const a = Math.floor(i * passo), b = Math.max(a + 1, Math.floor((i + 1) * passo)); let sm = 0; for (let k = a; k < b && k < bruto.length; k++) sm += bruto[k];
      const x = Math.max(-1, Math.min(1, sm / (b - a))); v.setInt16(44 + i * 2, x < 0 ? x * 0x8000 : x * 0x7fff, true);
    }
    return new Uint8Array(buf);
  }
  function base64(u8) { let t = ""; for (let i = 0; i < u8.length; i += 0x8000) t += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(t); }
  const PRIOS = [["urgente", "🔴 Urgente"], ["importante", "🟠 Importante"], ["irrelevante", "⚪ Irrelevante"]];

  async function subir(id, nome, blob) {
    const F = window.firebaseCollections;
    if (!F || !F.ref || !F.uploadBytes) throw new Error("Armazenamento de arquivos indisponível. Recarregue a página.");
    const caminho = "pergunte-lacunas/" + id + "/" + Date.now().toString(36) + "-" + String(nome || "arquivo").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9._-]+/g, "-").slice(-60);
    await F.uploadBytes(F.ref(window.firebaseStorage, caminho), blob, { contentType: blob.type || "application/octet-stream" });
    return caminho;
  }

  const App = {
    itens: [], pos: 0, prints: [], material: null,

    fechar() { if (App.grav) App.pararAudio(true); const m = document.getElementById("pl-popup"); if (m) m.remove(); document.removeEventListener("paste", App._colar, true); },

    // Grava a explicação falada; cada pedaço de 55 s vai para a transcrição e o texto aparece no campo.
    async gravarAudio(m) {
      const nota = m.querySelector("#pl-aud-st"), campo = m.querySelector("#pl-falado"), bt = m.querySelector("[data-plaudio]");
      let stream;
      try { stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } }); }
      catch (e) { nota.textContent = "Permita o uso do microfone para o Integra no navegador."; return; }
      const AC = window.AudioContext || window.webkitAudioContext, ctx = new AC();
      const fonte = ctx.createMediaStreamSource(stream), proc = ctx.createScriptProcessor(4096, 1, 1);
      let pedacos = [], amostras = 0, n = 0, feitos = 0, fila = Promise.resolve();
      const ini = Date.now(), textos = [], base = campo.value.trim();
      const escrever = () => { campo.value = [base].concat(textos.filter(Boolean)).filter(Boolean).join(" "); campo.hidden = !campo.value; };
      const mandar = (lista, taxa) => {
        const i = n++, wav = paraWav(lista, taxa);
        fila = fila.then(async () => {
          try { textos[i] = (await api({ acao: "transcrever", audio: "data:audio/wav;base64," + base64(wav) })).texto || ""; }
          catch (e) { textos[i] = ""; nota.textContent = "Um trecho não foi transcrito: " + e.message; }
          feitos++; escrever();
        });
      };
      proc.onaudioprocess = (ev) => { pedacos.push(new Float32Array(ev.inputBuffer.getChannelData(0))); amostras += ev.inputBuffer.length; if (amostras >= ctx.sampleRate * 55) { mandar(pedacos, ctx.sampleRate); pedacos = []; amostras = 0; } };
      fonte.connect(proc); proc.connect(ctx.destination);
      const rel = () => { const s = Math.floor((Date.now() - ini) / 1000); return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); };
      const tick = setInterval(() => { nota.textContent = "🔴 Gravando " + rel() + (n > feitos ? " · transcrevendo…" : "") + " · toque em ⏹ para terminar (até 5 min)."; if (Date.now() - ini > 300000) App.pararAudio(); }, 500);
      bt.textContent = "⏹ Parar"; bt.classList.add("pl-gravando");
      App.grav = { parar: async (cancelar) => {
        clearInterval(tick);
        try { proc.disconnect(); fonte.disconnect(); } catch (e) {}
        stream.getTracks().forEach((t) => t.stop());
        const taxa = ctx.sampleRate; ctx.close().catch(() => {});
        if (cancelar) return;
        if (amostras > taxa * 0.7) mandar(pedacos, taxa);
        nota.textContent = "Transcrevendo o áudio…";
        await fila;
        nota.textContent = campo.value ? "Confira o texto do áudio. Pode gravar de novo para acrescentar." : "Não entendi o áudio. Fale mais perto do microfone.";
        bt.textContent = "🎤 Explicar por áudio"; bt.classList.remove("pl-gravando");
      } };
    },
    async pararAudio(cancelar) { const g = App.grav; App.grav = null; if (g) await g.parar(cancelar); },

    // Depois de salvar: o que o Claude aprendeu e, se ainda falta desenvolver, a opção de mandar para o Roadmap.
    mostrarAprendido(x, o) {
      const m = document.getElementById("pl-popup"); if (!m) return this.proxima();
      const a = o.aprendido;
      m.querySelector(".pl-corpo").innerHTML = `<div class="pl-perg"><b>“${esc(x.pergunta)}”</b></div>
        ${a ? `<div class="pl-ok"><b>✅ O assistente aprendeu</b><p>${esc(a.receita)}</p>${a.outras && a.outras.length ? `<small>Também vai reconhecer: ${a.outras.map(esc).join(" · ")}</small>` : ""}</div>
          ${a.consegue === false ? `<div class="pl-falta"><b>⚠️ Para responder com os números, ainda falta desenvolver</b><p>${esc(a.falta || "acesso a esses dados")}</p><small>Até lá, o assistente indica a tela. Quer mandar para o Roadmap?</small></div>` + this.htmlRoadmap() : ""}`
          : `<div class="pl-ok"><b>✅ Resposta salva</b><p>O assistente já usa a sua explicação nas próximas perguntas.</p></div>`}
        ${o.retorno ? `<div class="pl-ret"><b>📬 Enviado para quem perguntou</b><p>${esc(o.retorno)}</p></div>` : ""}`;
      const rod = m.querySelector(".pl-rod");
      rod.innerHTML = `<span style="flex:1"></span><button type="button" class="btn btn-primary" data-plprox>${this.itens.length > 1 ? "Próxima pergunta" : "Concluir"}</button>`;
      rod.querySelector("[data-plprox]").onclick = () => this.proxima();
      this.ligarRoadmap(m, x);
    },
    htmlRoadmap() {
      return `<div class="pl-rm" id="pl-rm"><label class="pl-rot">🗺️ Prioridade no Roadmap</label>
        <div class="pl-prios">${PRIOS.map(([k, n]) => `<button type="button" class="pl-prio" data-plprio="${k}">${n}</button>`).join("")}</div>
        <textarea id="pl-rm-nota" class="form-control" rows="2" maxlength="2000" placeholder="Nota para o desenvolvimento (opcional): o que precisa, de onde vem o dado…"></textarea>
        <div class="pl-linha"><button type="button" class="btn btn-primary" data-plrmok disabled>Enviar para o Roadmap</button><span id="pl-rm-st" class="pl-sub"></span></div></div>`;
    },
    ligarRoadmap(m, x) {
      const box = m.querySelector("#pl-rm"); if (!box) return;
      let prio = "";
      box.querySelectorAll("[data-plprio]").forEach((b) => { b.onclick = () => { prio = b.getAttribute("data-plprio"); box.querySelectorAll("[data-plprio]").forEach((y) => y.classList.toggle("on", y === b)); box.querySelector("[data-plrmok]").disabled = false; }; });
      box.querySelector("[data-plrmok]").onclick = async (ev) => {
        const t = ev.target, st = box.querySelector("#pl-rm-st");
        t.disabled = true; st.textContent = "Enviando…";
        try {
          const o = await api({ acao: "lacuna-roadmap", id: x.id, prioridade: prio, nota: box.querySelector("#pl-rm-nota").value.trim() });
          if (typeof window.showToast === "function") window.showToast("Enviado para o Roadmap. Quem perguntou foi avisado.", "success");
          // 16/12/2026: mostra o retorno (texto organizado, sem termos técnicos) que foi para quem perguntou.
          const m2 = document.getElementById("pl-popup");
          if (!o || !o.retorno || !m2) return this.proxima();
          m2.querySelector(".pl-corpo").innerHTML = `<div class="pl-perg"><b>“${esc(x.pergunta)}”</b></div><div class="pl-ok"><b>🗺️ Enviado para o Roadmap</b></div><div class="pl-ret"><b>📬 Enviado para quem perguntou</b><p>${esc(o.retorno)}</p></div>`;
          const rod = m2.querySelector(".pl-rod");
          rod.innerHTML = `<span style="flex:1"></span><button type="button" class="btn btn-primary" data-plprox>${this.itens.length > 1 ? "Próxima pergunta" : "Concluir"}</button>`;
          rod.querySelector("[data-plprox]").onclick = () => this.proxima();
        } catch (e) { st.textContent = e.message; t.disabled = false; }
      };
    },

    async verificar(forcar) {
      if (!forcar && typeof window.PopupAtivo === "function" && !window.PopupAtivo(ID)) return false;
      let o;
      try { o = await api({ acao: "lacunas" }); } catch (e) { return false; } // 403 = não é quem responde
      const a = adiadas(), agora = Date.now();
      this.itens = (o.abertas || []).filter((x) => forcar || !(a[x.id] > agora));
      this.pos = 0;
      if (this.itens.length) this.abrir();
      return true;
    },

    abrir() {
      this.fechar();
      const x = this.itens[this.pos];
      if (!x) return;
      this.prints = []; this.material = null;
      const m = document.createElement("div");
      m.id = "pl-popup";
      m.className = "pl-ov";
      m.innerHTML = `<div class="pl-box" role="dialog" aria-modal="true" aria-labelledby="pl-tit">
        <div class="pl-cab">
          <div style="flex:1;min-width:0"><h3 id="pl-tit">🤔 O Pergunte ao Integra não soube responder</h3>
            <div class="pl-sub">Pergunta ${this.pos + 1} de ${this.itens.length} · ensine o assistente onde achar essa informação</div></div>
          <button type="button" class="btn btn-fechar" data-plx>Fechar</button>
        </div>
        <div class="pl-corpo">
          <div class="pl-perg"><b>“${esc(x.pergunta)}”</b>
            <small>${esc(x.nome || x.por)} · ${esc(dataBr(x.em))}${x.vezes > 1 ? ` · perguntada ${x.vezes} vezes por ${x.quem} pessoa(s)` : ""}</small></div>
          ${this.htmlContexto(x)}
          <div class="pl-cols"><div class="pl-col">
          <label class="pl-rot">📸 Print de onde a informação está no Integra <span>cole com Ctrl+V ou escolha (até 3)</span></label>
          <div class="pl-prints" id="pl-prints"></div>
          <div class="pl-linha"><button type="button" class="btn btn-outline" data-plprint>Escolher imagem</button><input type="file" id="pl-fprint" accept="image/*" multiple hidden></div>
          <label class="pl-rot">📎 Material de apoio <span>opcional: arquivo (PDF ou imagem) ou link</span></label>
          <div class="pl-linha"><button type="button" class="btn btn-outline" data-plmat>Escolher arquivo</button><input type="file" id="pl-fmat" accept="application/pdf,image/*" hidden>
            <input type="url" id="pl-link" class="form-control" placeholder="ou cole um link (https://…)" maxlength="500" style="flex:1"></div>
          <div id="pl-mat" class="pl-mat"></div>
          </div><div class="pl-col">
          <label class="pl-rot">🗂️ Tela no menu <span>opcional: vá escolhendo o menu até chegar na tela</span></label>
          <div class="pl-menu" id="pl-menu"></div>
          <input type="hidden" id="pl-tela">
          <label class="pl-rot" for="pl-como">🧭 Como fazer essa consulta <span>passos para achar a informação</span></label>
          <textarea id="pl-como" class="form-control" rows="4" maxlength="2000" placeholder="Ex.: Abra Comercial › Estoque, filtre o empreendimento e veja a coluna Reserva técnica."></textarea>
          <div class="pl-linha"><button type="button" class="btn btn-outline" data-plaudio>🎤 Explicar por áudio</button><span id="pl-aud-st" class="pl-sub">Prefere falar? Grave a explicação; o Claude transcreve e aprende junto com os prints.</span></div>
          <textarea id="pl-falado" class="form-control" rows="3" maxlength="6000" hidden placeholder="Texto do áudio"></textarea>
          </div></div>
          <div id="pl-erro" class="pl-erro" hidden></div>
          <div id="pl-rm-box" hidden><div class="pl-falta"><b>🗺️ Ainda não tem nada mapeado no Integra?</b><small>A pergunta vai para a fila de melhorias (Suporte › Suporte agente) com quem perguntou, e sai desta fila.</small></div>${this.htmlRoadmap()}</div>
        </div>
        <div class="pl-rod">
          <button type="button" class="btn btn-outline" data-pldepois>Depois</button>
          <button type="button" class="btn btn-outline" data-pldesc>Não é do Integra (descartar)</button>
          <button type="button" class="btn btn-outline" data-plmapa>🗺️ Nada mapeado: Roadmap</button>
          <span style="flex:1"></span>
          <button type="button" class="btn btn-primary" data-plsalvar>Salvar e ensinar o bot</button>
        </div>
      </div>`;
      document.body.appendChild(m);
      this.ligar(m, x);
      this.ligarRoadmap(m, x);
    },

    /* 15/12/2026: a conversa até a pergunta e o que o bot respondeu, para quem ensina entender o contexto. */
    htmlContexto(x) {
      const c = x.contexto;
      if (!c || (!(c.msgs || []).length && !c.resposta)) {
        return `<details class="pl-ctx"><summary>💬 Contexto da conversa</summary><div class="pl-ctx-vazio">Esta pergunta foi feita antes de o Integra guardar a conversa. As próximas já vêm com o que foi falado antes e a resposta do bot.</div></details>`;
      }
      const msg = (m) => `<div class="pl-msg ${m.papel === "assistant" ? "pl-msg-bot" : "pl-msg-user"}"><span>${m.papel === "assistant" ? "Bot" : "Pessoa"}</span>${esc(m.texto)}</div>`;
      return `<details class="pl-ctx" open><summary>💬 Contexto da conversa <small>${(c.msgs || []).length} mensagem(ns) antes da pergunta</small></summary>
        <div class="pl-ctx-lista">${(c.msgs || []).map(msg).join("")}
          ${msg({ papel: "user", texto: x.pergunta })}
          ${c.resposta ? msg({ papel: "assistant", texto: c.resposta }) : ""}</div></details>`;
    },

    /* 15/12/2026: a árvore do menu lateral (módulo › submenu › tela), lida do próprio menu do Integra. */
    arvoreMenu() {
      const nome = (a) => (a && ((a.querySelector("span") || a).textContent || "")).replace(/\s+/g, " ").trim();
      const ler = (ul) => [...ul.children].filter((li) => li.tagName === "LI").map((li) => {
        const a = li.querySelector(":scope > a");
        const sub = li.querySelector(":scope > ul.nav-submenu");
        const n = nome(a);
        if (!n) return null;
        return sub ? { nome: n, filhos: ler(sub).filter(Boolean) } : (li.dataset.tab ? { nome: n } : null);
      }).filter((x) => x && (!x.filhos || x.filhos.length));
      const um = document.querySelector("li.nav-item");
      return um && um.parentElement ? ler(um.parentElement) : [];
    },
    pintarMenu(m, esc_) {
      const caixa = m.querySelector("#pl-menu");
      if (!caixa) return;
      const raiz = this.arvoreMenu();
      const sel = this.menuSel || (this.menuSel = []);
      let nivel = raiz, html = "", caminho = [];
      for (let i = 0; nivel && nivel.length; i++) {
        const v = sel[i];
        html += `<select class="form-control pl-msel" data-plnivel="${i}"><option value="">${i ? "Escolha…" : "Escolha o módulo…"}</option>${nivel.map((n, k) => `<option value="${k}" ${String(v) === String(k) ? "selected" : ""}>${esc_(n.nome)}${n.filhos ? " ›" : ""}</option>`).join("")}</select>`;
        if (v === undefined || v === "" || !nivel[v]) break;
        caminho.push(nivel[v].nome);
        nivel = nivel[v].filhos;
      }
      const fim = caminho.length && !nivel;
      caixa.innerHTML = html + (caminho.length ? `<div class="pl-mcam ${fim ? "pl-mok" : ""}">${fim ? "✓ " : ""}${esc_(caminho.join(" › "))}</div>` : "");
      m.querySelector("#pl-tela").value = caminho.join(" › ");
    },

    pintarPrints() {
      const el = document.getElementById("pl-prints");
      if (!el) return;
      el.innerHTML = this.prints.length ? this.prints.map((p, i) => `<div class="pl-th"><img src="${p.url}" alt="Print ${i + 1}"><button type="button" data-plrm="${i}" aria-label="Remover">✕</button></div>`).join("")
        : `<div class="pl-vazio">Nenhum print ainda. Tire o print (Win+Shift+S) e aperte Ctrl+V aqui na janela.</div>`;
    },
    async addImagens(files) {
      for (const f of files) {
        if (this.prints.length >= 3) break;
        if (!/^image\//.test(f.type)) continue;
        const b = await reduzir(f);
        this.prints.push({ blob: b, nome: (f.name || "print") .replace(/\.[a-z]+$/i, "") + ".jpg", url: URL.createObjectURL(b) });
      }
      this.pintarPrints();
    },

    ligar(m, x) {
      const $ = (s) => m.querySelector(s);
      const erro = (t) => { const e = $("#pl-erro"); e.hidden = !t; e.textContent = t || ""; };
      this.pintarPrints();
      this.menuSel = [];
      this.pintarMenu(m, esc);
      m.addEventListener("change", (ev) => {
        const t = ev.target.closest("[data-plnivel]");
        if (!t) return;
        const i = +t.dataset.plnivel;
        this.menuSel = this.menuSel.slice(0, i);
        if (t.value !== "") this.menuSel[i] = t.value;
        this.pintarMenu(m, esc);
      });
      // Ctrl+V em qualquer ponto da janela (fora dos campos de texto, onde vale só se for imagem).
      App._colar = (ev) => {
        if (!document.getElementById("pl-popup")) return;
        const cd = ev.clipboardData;
        let fs = [...((cd && cd.files) || [])];
        if (!fs.length && cd && cd.items) fs = [...cd.items].filter((it) => it.kind === "file").map((it) => it.getAsFile()).filter(Boolean);
        fs = fs.filter((f) => /^image\//.test(f.type));
        if (!fs.length) return;
        ev.preventDefault(); ev.stopPropagation();
        if (this.prints.length >= 3) { erro("Já tem 3 prints. Remova um para colar outro."); return; }
        erro("");
        this.addImagens(fs);
        const z = document.getElementById("pl-prints"); if (z) { z.classList.add("pl-colou"); setTimeout(() => z.classList.remove("pl-colou"), 600); }
      };
      document.addEventListener("paste", App._colar, true);
      const zona = $("#pl-prints");
      if (zona) { zona.tabIndex = 0; zona.title = "Clique aqui e aperte Ctrl+V para colar o print"; }
      m.addEventListener("click", async (ev) => {
        const t = ev.target.closest("button");
        if (!t) return;
        if (t.hasAttribute("data-plx")) return this.fechar();
        if (t.hasAttribute("data-plaudio")) { if (App.grav) return this.pararAudio(); return this.gravarAudio(m); }
        if (t.hasAttribute("data-plmapa")) { const b = $("#pl-rm-box"); b.hidden = !b.hidden; if (!b.hidden) b.scrollIntoView({ block: "nearest" }); return; }
        if (t.hasAttribute("data-plprint")) return $("#pl-fprint").click();
        if (t.hasAttribute("data-plmat")) return $("#pl-fmat").click();
        if (t.hasAttribute("data-plrm")) { this.prints.splice(Number(t.getAttribute("data-plrm")), 1); return this.pintarPrints(); }
        if (t.hasAttribute("data-pldepois")) { adiar(x.id); return this.proxima(); }
        if (t.hasAttribute("data-pldesc")) {
          if (!confirm("Descartar esta pergunta? Ela não volta a aparecer.")) return;
          try { await api({ acao: "lacuna-descartar", id: x.id }); this.proxima(); } catch (e) { erro(e.message); }
          return;
        }
        if (t.hasAttribute("data-plsalvar")) {
          if (App.grav) await this.pararAudio();
          const como = $("#pl-como").value.trim(), falado = $("#pl-falado").value.trim();
          if (como.length < 10 && falado.length < 10) { erro("Explique como fazer essa consulta (escrevendo ou por áudio): onde fica no Integra e os passos."); $("#pl-como").focus(); return; }
          const link = $("#pl-link").value.trim();
          if (link && !/^https?:\/\/\S+$/i.test(link)) { erro("O link precisa começar com http:// ou https://"); return; }
          t.disabled = true; t.textContent = "Salvando e ensinando…"; erro("");
          try {
            const prints = [];
            for (const p of this.prints) prints.push(await subir(x.id, p.nome, p.blob));
            let material = link ? { link, nome: "Material de apoio" } : null;
            if (this.material) material = { caminho: await subir(x.id, this.material.name, this.material), nome: this.material.name };
            const o = await api({ acao: "lacuna-responder", id: x.id, como, falado, tela: $("#pl-tela").value.trim(), prints, material });
            document.removeEventListener("paste", App._colar, true);
            this.mostrarAprendido(x, o);
          } catch (e) { erro(e.message || String(e)); t.disabled = false; t.textContent = "Salvar e ensinar o bot"; }
        }
      });
      $("#pl-fprint").addEventListener("change", (ev) => { this.addImagens([...ev.target.files]); ev.target.value = ""; });
      $("#pl-fmat").addEventListener("change", (ev) => {
        const f = ev.target.files[0];
        if (f && f.size > 20 * 1024 * 1024) { erro("Arquivo acima de 20 MB."); return; }
        this.material = f || null;
        $("#pl-mat").innerHTML = f ? `📎 ${esc(f.name)} <button type="button" class="pl-mat-x" aria-label="Tirar">✕</button>` : "";
        const bx = $("#pl-mat").querySelector(".pl-mat-x");
        if (bx) bx.onclick = () => { this.material = null; $("#pl-mat").innerHTML = ""; };
      });
    },

    proxima() {
      this.itens.splice(this.pos, 1);
      if (this.pos >= this.itens.length) this.pos = 0;
      if (this.itens.length && !this.umaSo) this.abrir(); else this.fechar();
      if (typeof this.aoMudar === "function") this.aoMudar();
    },

    /* Suporte › Suporte agente (13/12/2026): a tela lista as perguntas e abre a janela de uma escolhida. */
    responder(item) {
      if (!item) return;
      this.itens = [item]; this.pos = 0; this.umaSo = true;
      this.abrir();
    },
    async listar() { return (await api({ acao: "lacunas" })).abertas || []; },
    async descartar(id) { await api({ acao: "lacuna-descartar", id }); },
    badge(n) {
      const b = document.getElementById("sup-agente-badge");
      if (!b) return;
      b.textContent = n > 99 ? "99+" : String(n || "");
      b.style.display = n > 0 ? "" : "none";
    }
  };
  window.PergunteLacunas = App;

  // Espera o login e mostra uma vez ao abrir o Integra (só para quem responde; os demais recebem 403 e nada aparece).
  let tentativas = 0;
  const esperar = () => setTimeout(async () => {
    tentativas++;
    const u = window.AppState && AppState.currentUser;
    if (window.sb && u && u.email) {
      // Sem pop-up (13/12/2026): só o contador no menu Suporte › Suporte agente (403 = não responde, nada aparece).
      try { App.badge((await App.listar()).length); } catch (e) { /* sem permissão */ }
      if (/[?&]tab=roadmap\b/.test(location.search) && typeof window.switchTab === "function") window.switchTab("roadmap", "Suporte agente");
      return;
    }
    if (tentativas < 60) esperar();
  }, 6000);
  if (typeof window !== "undefined" && !window.PERGUNTE_LACUNAS_SEM_AUTO) esperar();
})();
