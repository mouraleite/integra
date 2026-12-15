/* Órion (transição) › Acompanhamento de empreendimentos › "Atualizar dados urbanísticos" (02/12/2026).
 * A área responsável escolhe a viabilidade (uma por empreendimento: o cenário aprovado, ou a original quando não há
 * aprovado), anexa o arquivo novo e envia. O pedido vira um chamado da Central de Suporte (suporte_chamados, tipo
 * "urbanistico"), com o arquivo guardado no armazenamento do Integra, e os administradores recebem um e-mail
 * (api/_lib/orion-urbanistico-email.js). Não altera a viabilidade: quem atualiza é o administrador. */
(function () {
  const A = window.OrionObrasApp;
  if (!A) return;
  const EXT = ["xlsx", "xls", "xlsm", "csv", "pdf", "doc", "docx", "dwg", "dxf", "kmz", "kml", "zip"];
  const MAX = 25 * 1024 * 1024;
  const OBRIG = "É obrigatório selecionar uma viabilidade e anexar o arquivo.";

  Object.assign(A, {
    /** Uma viabilidade por empreendimento: a aprovada mais recente da família; sem aprovada, a original. */
    urbLista() {
      const VA = window.OrionViabilidadesApp;
      const vivos = ((VA && VA.lista) || []).filter((d) => !d.excluido);
      const fam = new Map();
      vivos.forEach((d) => { const r = d.versao_de || d._id; if (!fam.has(r)) fam.set(r, []); fam.get(r).push(d); });
      const out = [];
      fam.forEach((docs) => {
        const raiz = docs.find((d) => !d.versao_de) || docs[0];
        const ap = docs.filter((d) => d.status === "Aprovado").sort((x, y) => String(y.atualizado_em || y.criado_em || "").localeCompare(String(x.atualizado_em || x.criado_em || "")));
        const d = ap[0] || raiz;
        let codigo = "";
        try { const f = (VA.fasesDe(d) || [])[0] || {}; codigo = String(((f.physical_data || {}).codigo_projeto) || ""); } catch (e) {}
        out.push({ id: d._id, nome: String(raiz.project_name || d.project_name || ""), cenario: d.versao_de ? String(d.project_name || "") : "", codigo, cidade: String(d.city || ""), status: d.status || "" });
      });
      return out.sort((x, y) => x.nome.localeCompare(y.nome, "pt-BR", { sensitivity: "base" }));
    },

    async urbAbrir() {
      const VA = window.OrionViabilidadesApp;
      if (VA && typeof VA.carregar === "function" && !VA.lista) { try { await VA.carregar(); } catch (e) {} }
      this.urb = { id: "", arquivo: null, obs: "", erro: "", enviando: false, ok: "" };
      this.urbDesenhar();
    },
    urbFechar() { const el = document.getElementById("oob-urb"); if (el) el.remove(); this.urb = null; },

    urbDesenhar() {
      const u = this.urb;
      if (!u) return;
      let el = document.getElementById("oob-urb");
      if (!el) { el = document.createElement("div"); el.id = "oob-urb"; document.body.appendChild(el); }
      const lista = this.urbLista();
      const sel = window.MlSelectUnico ? MlSelectUnico.html({ id: "oob-urb-sel", label: "Viabilidade *", items: lista.map((v) => ({ id: v.id, label: `${v.nome}${v.codigo ? " · " + v.codigo : ""}${v.cidade ? " · " + v.cidade : ""}` })), selectedId: u.id || "", largura: "100%", semId: true }) : "";
      const nomeArq = u.arquivo ? `${this.esc(u.arquivo.name)} (${(u.arquivo.size / 1024 / 1024).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} MB)` : "Nenhum arquivo escolhido";
      el.innerHTML = `<div style="position:fixed;inset:0;background:rgba(15,23,42,.45);z-index:9000;display:flex;align-items:flex-start;justify-content:center;padding:6vh 16px;overflow:auto" onclick="if(event.target===this)OrionObrasApp.urbFechar()">
        <div role="dialog" aria-modal="true" aria-labelledby="oob-urb-tit" style="background:#fff;border-radius:12px;width:min(620px,100%);box-shadow:0 20px 50px rgba(0,0,0,.25);overflow:visible">
          <div style="display:flex;justify-content:space-between;align-items:center;padding:16px 20px;border-bottom:1px solid #e7f0ea"><h3 id="oob-urb-tit" style="margin:0;font-size:1.05rem;color:#105436">Atualizar dados urbanísticos</h3><button type="button" class="btn oac-out" style="height:32px;padding:0 10px" onclick="OrionObrasApp.urbFechar()" aria-label="Fechar">✕</button></div>
          <div style="padding:16px 20px;display:flex;flex-direction:column;gap:14px">
            ${u.ok ? `<div style="padding:12px 14px;border:1px solid #bbf7d0;background:#f0fdf4;color:#105436;border-radius:8px">${this.esc(u.ok)}</div>` : `
            <p style="margin:0;font-size:0.8rem;color:#4a6355">Escolha a viabilidade, anexe o arquivo com os dados urbanísticos novos e envie. O pedido vai para os administradores do Integra pela Central de Suporte e por e-mail; a viabilidade só muda quando eles atualizarem.</p>
            <div>${sel}</div>
            <div><label class="ml-emp-filter-label">Arquivo com os dados urbanísticos *</label>
              <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap"><label class="btn btn-secondary" style="height:40px;display:inline-flex;align-items:center;cursor:pointer;margin:0">Escolher arquivo<input type="file" id="oob-urb-arq" accept="${EXT.map((x) => "." + x).join(",")}" style="display:none" onchange="OrionObrasApp.urbArquivo(this.files)"></label><span style="font-size:0.8rem;color:#1c2e24">${nomeArq}</span></div>
              <div style="font-size:0.7rem;color:#6b8474;margin-top:4px">Um arquivo, até 25 MB: Excel, CSV, PDF, Word, DWG/DXF, KMZ/KML ou ZIP.</div></div>
            <div><label class="ml-emp-filter-label" for="oob-urb-obs">Observação (opcional)</label><textarea id="oob-urb-obs" rows="3" maxlength="1000" style="width:100%;box-sizing:border-box;border:1px solid #cbd5e1;border-radius:8px;padding:8px 10px;font:inherit;font-size:0.85rem" placeholder="Ex.: lotes passaram de 582 para 590" oninput="OrionObrasApp.urb.obs=this.value">${this.esc(u.obs)}</textarea></div>
            ${u.erro ? `<div role="alert" style="padding:10px 12px;border:1px solid #fecaca;background:#fef2f2;color:#991b1b;border-radius:8px;font-size:0.85rem">${this.esc(u.erro)}</div>` : ""}`}
          </div>
          <div style="display:flex;justify-content:flex-end;gap:8px;padding:12px 20px;border-top:1px solid #e7f0ea">
            ${u.ok ? `<button type="button" class="btn btn-primary" style="height:40px" onclick="OrionObrasApp.urbFechar()">Fechar</button>` : `<button type="button" class="btn btn-secondary" style="height:40px" onclick="OrionObrasApp.urbFechar()" ${u.enviando ? "disabled" : ""}>Cancelar</button><button type="button" class="btn btn-primary" style="height:40px" onclick="OrionObrasApp.urbEnviar()" ${u.enviando ? "disabled" : ""}>${u.enviando ? "Enviando…" : "Enviar"}</button>`}
          </div></div></div>`;
      if (!u.ok && window.MlSelectUnico && document.getElementById("oob-urb-sel")) MlSelectUnico.bind("oob-urb-sel", { onSelect: (id) => { this.urb.id = id; this.urb.erro = ""; this.urbDesenhar(); } });
    },

    urbArquivo(files) {
      const f = files && files[0];
      if (!this.urb) return;
      this.urb.erro = "";
      if (!f) { this.urb.arquivo = null; return this.urbDesenhar(); }
      const ext = String(f.name || "").split(".").pop().toLowerCase();
      if (EXT.indexOf(ext) < 0) { this.urb.arquivo = null; this.urb.erro = "Tipo de arquivo não aceito. Use Excel, CSV, PDF, Word, DWG/DXF, KMZ/KML ou ZIP."; return this.urbDesenhar(); }
      if (f.size > MAX) { this.urb.arquivo = null; this.urb.erro = "O arquivo passa de 25 MB. Compacte (ZIP) ou divida antes de enviar."; return this.urbDesenhar(); }
      this.urb.arquivo = f;
      this.urbDesenhar();
    },

    async urbEnviar() {
      const u = this.urb;
      if (!u || u.enviando) return;
      if (!u.id || !u.arquivo) { u.erro = OBRIG; return this.urbDesenhar(); }
      const v = this.urbLista().find((x) => x.id === u.id);
      if (!v) { u.erro = OBRIG; return this.urbDesenhar(); }
      const D = window.DadosNucleo, ST = window.ArquivosIntegra || window.OrionBanco;
      if (!D || !ST || !ST.ref || !ST.uploadBytes || !ST.getDownloadURL || !window.firebaseStorage) { u.erro = "O armazenamento de arquivos do Integra não está disponível nesta página. Recarregue e tente de novo."; return this.urbDesenhar(); }
      u.enviando = true; u.erro = ""; this.urbDesenhar();
      try {
        const me = (window.AppState && AppState.currentUser) || {};
        const email = String(me.email || "").trim().toLowerCase();
        const agora = new Date().toISOString();
        const obs = String(u.obs || "").trim();
        // primeiro o arquivo (se o envio do arquivo falhar, nenhum chamado fica sem anexo)
        const seguro = String(u.arquivo.name || "arquivo").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z0-9._-]/g, "_");
        const pasta = "urb_" + Date.now() + "_" + Math.random().toString(36).slice(2, 8);
        const r = ST.ref(window.firebaseStorage, `suporte/${pasta}/${seguro}`);
        await ST.uploadBytes(r, u.arquivo, { contentType: u.arquivo.type || "application/octet-stream" });
        const url = await ST.getDownloadURL(r);
        const novoId = await D.tabela("suporte_chamados").criar({
          tipo: "urbanistico", status: "pendente", modulo: "orion", subitem: "orion-obras", aba: "",
          subitemLabel: "Acompanhamento de empreendimentos", abaLabel: "Atualizar dados urbanísticos",
          localPath: "Viabilidade › Acompanhamento de empreendimentos › Atualizar dados urbanísticos",
          descricao: `Atualização de dados urbanísticos da viabilidade ${v.nome}${v.codigo ? " (código " + v.codigo + ")" : ""}${v.cidade ? " · " + v.cidade : ""}.${obs ? "\n\nObservação: " + obs : ""}`,
          imagens: [{ url, name: u.arquivo.name, type: u.arquivo.type || "" }], mensagens: [], userId: email, userName: me.name || "", userEmail: email, createdByAdmin: false,
          createdAt: agora, updatedAt: agora,
          viabilidadeId: v.id, viabilidadeNome: v.nome, viabilidadeCenario: v.cenario, viabilidadeCodigo: v.codigo, viabilidadeCidade: v.cidade, observacao: obs
        });
        let aviso = "Os administradores foram avisados por e-mail.";
        try {
          const auth = window.MouraAuth;
          const token = auth && typeof auth.getIntegraToken === "function" ? await auth.getIntegraToken() : "";
          const headers = { "Content-Type": "application/json" };
          if (token) headers["X-Integra-Token"] = token;
          const j = await fetch("/api/orion-urbanistico-email", { method: "POST", headers, body: JSON.stringify({ id: novoId }) }).then((x) => x.json().catch(() => ({})));
          if (!j || !j.ok) aviso = "O e-mail aos administradores não saiu" + (j && (j.error || j.pulou) ? ` (${j.error || j.pulou})` : "") + "; o pedido está na Central de Suporte.";
        } catch (e) { aviso = "O e-mail aos administradores não saiu; o pedido está na Central de Suporte."; }
        u.ok = `Pedido enviado: ${v.nome}${v.codigo ? " (" + v.codigo + ")" : ""}, arquivo ${u.arquivo.name}. ${aviso} Você acompanha em Suporte › Acompanhar meus chamados.`;
      } catch (e) {
        console.error("[Dados urbanísticos]", e);
        u.erro = "Não foi possível enviar: " + String((e && e.message) || e).slice(0, 200);
      }
      u.enviando = false;
      this.urbDesenhar();
    },
    /* ---------- Etapa da negociação e Temperatura (15/12/2026, pedido do Marcelo) ----------
     * Mesmo racional do "Atualizar dados urbanísticos", sem anexo e sem pedido ao administrador (decisão do Marcelo):
     * a pessoa escolhe a viabilidade e o valor novo e salva; o campo muda na hora em todos os cenários do empreendimento
     * (o Book lê a versão mais recente, a tela da viabilidade lê o cenário aberto), com o histórico de quem mudou e quando
     * (historico_negociacao, o mesmo da tela da viabilidade). Não muda a aprovação nem os cálculos. */
    NEG_CAMPOS: { etapa_negociacao: "Etapa da negociação", temperatura: "Temperatura" },
    negFamilia(id) {
      const VA = window.OrionViabilidadesApp;
      const vivos = ((VA && VA.lista) || []).filter((d) => !d.excluido);
      const d = vivos.find((x) => x._id === id);
      if (!d) return [];
      const raiz = d.versao_de || d._id;
      return vivos.filter((x) => x._id === raiz || x.versao_de === raiz);
    },
    async negAbrir(campo) {
      if (!this.NEG_CAMPOS[campo]) return;
      const VA = window.OrionViabilidadesApp;
      if (VA && typeof VA.carregar === "function" && !VA.lista) { try { await VA.carregar(); } catch (e) {} }
      this.neg = { campo, id: "", valor: "", erro: "", enviando: false, ok: "" };
      this.negDesenhar();
    },
    negFechar() { const el = document.getElementById("oob-neg"); if (el) el.remove(); this.neg = null; },
    negOpcoes(campo) {
      const VA = window.OrionViabilidadesApp || {};
      return (campo === "temperatura" ? VA.TEMPERATURAS : VA.ETAPAS_NEGOCIACAO) || [];
    },
    negDesenhar() {
      const u = this.neg;
      if (!u) return;
      let el = document.getElementById("oob-neg");
      if (!el) { el = document.createElement("div"); el.id = "oob-neg"; document.body.appendChild(el); }
      const rot = this.NEG_CAMPOS[u.campo], e = (x) => this.esc(x);
      const lista = this.urbLista();
      const atualDe = (id) => { const f = this.negFamilia(id); const d = f.find((x) => x._id === id) || f[0] || {}; return d[u.campo] || ""; };
      const sel = window.MlSelectUnico ? MlSelectUnico.html({ id: "oob-neg-sel", label: "Viabilidade *", items: lista.map((v) => ({ id: v.id, label: `${v.nome}${v.codigo ? " · " + v.codigo : ""}${v.cidade ? " · " + v.cidade : ""}${atualDe(v.id) ? " · " + atualDe(v.id) : ""}` })), selectedId: u.id || "", largura: "100%", semId: true }) : "";
      const atual = u.id ? atualDe(u.id) : "";
      const ops = this.negOpcoes(u.campo);
      const botoes = ops.map((x) => `<button type="button" class="btn ${u.valor === x ? "btn-primary" : "btn-secondary"}" style="height:36px" onclick="OrionObrasApp.neg.valor='${e(x).replace(/'/g, "\\'")}';OrionObrasApp.neg.erro='';OrionObrasApp.negDesenhar()">${e(x)}</button>`).join("");
      el.innerHTML = `<div style="position:fixed;inset:0;background:rgba(15,23,42,.45);z-index:9000;display:flex;align-items:flex-start;justify-content:center;padding:6vh 16px;overflow:auto" onclick="if(event.target===this)OrionObrasApp.negFechar()">
        <div role="dialog" aria-modal="true" aria-labelledby="oob-neg-tit" style="background:#fff;border-radius:12px;width:min(620px,100%);box-shadow:0 20px 50px rgba(0,0,0,.25);overflow:visible">
          <div style="display:flex;justify-content:space-between;align-items:center;padding:16px 20px;border-bottom:1px solid #e7f0ea"><h3 id="oob-neg-tit" style="margin:0;font-size:1.05rem;color:#105436">Atualizar ${e(rot.toLowerCase())}</h3><button type="button" class="btn btn-fechar" onclick="OrionObrasApp.negFechar()">Fechar</button></div>
          <div style="padding:16px 20px;display:flex;flex-direction:column;gap:14px">
            ${u.ok ? `<div style="padding:12px 14px;border:1px solid #bbf7d0;background:#f0fdf4;color:#105436;border-radius:8px">${e(u.ok)}</div>` : `
            <p style="margin:0;font-size:0.8rem;color:#4a6355">Escolha a viabilidade e a ${e(rot.toLowerCase())} nova. Muda na hora, em todos os cenários do empreendimento, e fica guardado quem mudou e quando. Aparece no Book de resultados (pipeline de terrenos).</p>
            <div>${sel}</div>
            ${u.id ? `<div style="font-size:0.8rem;color:#4a6355">Hoje: <b>${e(atual || "—")}</b></div>` : ""}
            <div><label class="ml-emp-filter-label">${e(rot)} *</label><div style="display:flex;gap:8px;flex-wrap:wrap">${botoes}</div></div>
            ${u.erro ? `<div role="alert" style="padding:10px 12px;border:1px solid #fecaca;background:#fef2f2;color:#991b1b;border-radius:8px;font-size:0.85rem">${e(u.erro)}</div>` : ""}`}
          </div>
          ${u.ok ? "" : `<div style="display:flex;justify-content:flex-end;gap:8px;padding:12px 20px;border-top:1px solid #e7f0ea"><button type="button" class="btn btn-outline" style="height:40px" onclick="OrionObrasApp.negFechar()" ${u.enviando ? "disabled" : ""}>Cancelar</button><button type="button" class="btn btn-primary" style="height:40px" onclick="OrionObrasApp.negSalvar()" ${u.enviando ? "disabled" : ""}>${u.enviando ? "Salvando…" : "Salvar"}</button></div>`}
          </div></div>`;
      if (!u.ok && window.MlSelectUnico && document.getElementById("oob-neg-sel")) MlSelectUnico.bind("oob-neg-sel", { onSelect: (id) => { this.neg.id = id; this.neg.erro = ""; this.negDesenhar(); } });
    },
    async negSalvar() {
      const u = this.neg;
      if (!u || u.enviando) return;
      const rot = this.NEG_CAMPOS[u.campo];
      if (!u.id || !u.valor) { u.erro = `Escolha a viabilidade e a ${rot.toLowerCase()}.`; return this.negDesenhar(); }
      const v = this.urbLista().find((x) => x.id === u.id);
      const fam = this.negFamilia(u.id);
      const VA = window.OrionViabilidadesApp, B = window.OrionBanco;
      if (!v || !fam.length || !VA || !B || !B.db) { u.erro = "Não encontrei a viabilidade. Feche e abra de novo."; return this.negDesenhar(); }
      u.enviando = true; u.erro = ""; this.negDesenhar();
      const quem = window.OrionStore ? window.OrionStore.usuario() : "";
      const em = new Date().toISOString();
      let n = 0;
      try {
        for (const d of fam) {
          const ref = B.doc(B.db, VA.COL, d._id);
          let novo = null;
          await B.runTransaction(B.db, async (tx) => {
            const s = await tx.get(ref);
            if (!s.exists()) return;
            const at = s.data();
            if ((at[u.campo] || "") === u.valor) return;
            novo = Object.assign({}, at, { [u.campo]: u.valor, historico_negociacao: (at.historico_negociacao || []).concat([{ campo: u.campo, de: at[u.campo] || "", para: u.valor, por: quem, em, origem: "Acompanhamento de empreendimentos" }]), versao: (Number(at.versao) || 0) + 1, atualizado_por: quem, atualizado_em: em });
            tx.set(ref, novo);
          });
          if (novo) { n++; novo._id = d._id; const i = VA.lista.findIndex((x) => x._id === d._id); if (i >= 0) VA.lista[i] = novo; if (VA.aberto && VA.aberto.doc && VA.aberto.doc._id === d._id) VA.aberto.doc = novo; }
        }
        if (VA.cache) VA.cache = {};
        u.ok = n ? `${rot} de ${v.nome}${v.codigo ? " (" + v.codigo + ")" : ""}: ${u.valor}. Atualizado em ${n} ${n === 1 ? "cenário" : "cenários"}.` : `${v.nome} já estava com ${rot.toLowerCase()} ${u.valor}. Nada mudou.`;
      } catch (err) {
        console.error("[Negociação]", err);
        u.erro = "Não foi possível salvar: " + String((err && err.message) || err).slice(0, 200) + (n ? ` (${n} cenário(s) já tinham sido atualizados).` : "");
      }
      u.enviando = false;
      this.negDesenhar();
    },
  });
})();
