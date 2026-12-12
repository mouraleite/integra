/* Pop-up "Pergunta sem resposta no Pergunte ao Integra" (13/12/2026).
   Quando o assistente interno do app não sabe responder, a pergunta fica em settings/pergunte_lacunas. Ao entrar no
   Integra, quem responde (settings/pergunte_config.respondeLacunas; padrão israel@mouraleite.com.br) vê uma pergunta
   por vez e informa:
     - o print de onde a informação está no Integra (colar com Ctrl+V ou escolher, até 3 imagens);
     - o material de apoio (arquivo ou link);
     - como fazer a consulta (texto com o caminho da tela e os passos).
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
  async function subir(id, nome, blob) {
    const F = window.firebaseCollections;
    if (!F || !F.ref || !F.uploadBytes) throw new Error("Armazenamento de arquivos indisponível. Recarregue a página.");
    const caminho = "pergunte-lacunas/" + id + "/" + Date.now().toString(36) + "-" + String(nome || "arquivo").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9._-]+/g, "-").slice(-60);
    await F.uploadBytes(F.ref(window.firebaseStorage, caminho), blob, { contentType: blob.type || "application/octet-stream" });
    return caminho;
  }

  const App = {
    itens: [], pos: 0, prints: [], material: null,

    fechar() { const m = document.getElementById("pl-popup"); if (m) m.remove(); document.removeEventListener("paste", App._colar); },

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
          <label class="pl-rot">📸 Print de onde a informação está no Integra <span>cole com Ctrl+V ou escolha (até 3)</span></label>
          <div class="pl-prints" id="pl-prints"></div>
          <div class="pl-linha"><button type="button" class="btn btn-outline" data-plprint>Escolher imagem</button><input type="file" id="pl-fprint" accept="image/*" multiple hidden></div>
          <label class="pl-rot" for="pl-tela">🗂️ Tela no menu <span>opcional, ex.: Financeiro › Contas a pagar › Gerar pagamento</span></label>
          <input type="text" id="pl-tela" class="form-control" maxlength="200">
          <label class="pl-rot" for="pl-como">🧭 Como fazer essa consulta <span>passos para achar a informação</span></label>
          <textarea id="pl-como" class="form-control" rows="4" maxlength="2000" placeholder="Ex.: Abra Comercial › Estoque, filtre o empreendimento e veja a coluna Reserva técnica."></textarea>
          <label class="pl-rot">📎 Material de apoio <span>opcional: arquivo (PDF ou imagem) ou link</span></label>
          <div class="pl-linha"><button type="button" class="btn btn-outline" data-plmat>Escolher arquivo</button><input type="file" id="pl-fmat" accept="application/pdf,image/*" hidden>
            <input type="url" id="pl-link" class="form-control" placeholder="ou cole um link (https://…)" maxlength="500" style="flex:1"></div>
          <div id="pl-mat" class="pl-mat"></div>
          <div id="pl-erro" class="pl-erro" hidden></div>
        </div>
        <div class="pl-rod">
          <button type="button" class="btn btn-outline" data-pldepois>Depois</button>
          <button type="button" class="btn btn-outline" data-pldesc>Não é do Integra (descartar)</button>
          <span style="flex:1"></span>
          <button type="button" class="btn btn-primary" data-plsalvar>Salvar e ensinar o bot</button>
        </div>
      </div>`;
      document.body.appendChild(m);
      this.ligar(m, x);
    },

    pintarPrints() {
      const el = document.getElementById("pl-prints");
      if (!el) return;
      el.innerHTML = this.prints.length ? this.prints.map((p, i) => `<div class="pl-th"><img src="${p.url}" alt="Print ${i + 1}"><button type="button" data-plrm="${i}" aria-label="Remover">✕</button></div>`).join("")
        : `<div class="pl-vazio">Nenhum print ainda. Tire o print da tela (Win+Shift+S) e cole aqui com Ctrl+V.</div>`;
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
      App._colar = (ev) => {
        const fs = [...((ev.clipboardData && ev.clipboardData.files) || [])].filter((f) => /^image\//.test(f.type));
        if (fs.length) { ev.preventDefault(); this.addImagens(fs); }
      };
      document.addEventListener("paste", App._colar);
      m.addEventListener("click", async (ev) => {
        const t = ev.target.closest("button");
        if (!t) return;
        if (t.hasAttribute("data-plx")) return this.fechar();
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
          const como = $("#pl-como").value.trim();
          if (como.length < 10) { erro("Explique como fazer essa consulta (onde fica no Integra e os passos)."); $("#pl-como").focus(); return; }
          const link = $("#pl-link").value.trim();
          if (link && !/^https?:\/\/\S+$/i.test(link)) { erro("O link precisa começar com http:// ou https://"); return; }
          t.disabled = true; t.textContent = "Salvando…"; erro("");
          try {
            const prints = [];
            for (const p of this.prints) prints.push(await subir(x.id, p.nome, p.blob));
            let material = link ? { link, nome: "Material de apoio" } : null;
            if (this.material) material = { caminho: await subir(x.id, this.material.name, this.material), nome: this.material.name };
            await api({ acao: "lacuna-responder", id: x.id, como, tela: $("#pl-tela").value.trim(), prints, material });
            if (typeof window.showToast === "function") window.showToast("Pronto! O Pergunte ao Integra já aprendeu onde achar.", "success");
            this.proxima();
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
      if (this.itens.length) this.abrir(); else this.fechar();
    }
  };
  window.PergunteLacunas = App;

  // Espera o login e mostra uma vez ao abrir o Integra (só para quem responde; os demais recebem 403 e nada aparece).
  let tentativas = 0;
  const esperar = () => setTimeout(async () => {
    tentativas++;
    const u = window.AppState && AppState.currentUser;
    if (window.sb && u && u.email) { await App.verificar(false); return; }
    if (tentativas < 60) esperar();
  }, 6000);
  if (typeof window !== "undefined" && !window.PERGUNTE_LACUNAS_SEM_AUTO) esperar();
})();
