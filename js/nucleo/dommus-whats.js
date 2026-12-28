/* WhatsApp oficial (Conecta Dommus) pela Agenda do operador e pela ficha do cliente (05/12/2026).
   Abre um modal com os templates aprovados, as variáveis já preenchidas com os dados do cliente, a data de retorno
   e um PDF opcional. O envio sai em nome do operador logado (atendente no Conecta) e o servidor grava a ocorrência
   em Ocorrências e Promessas (canal WhatsApp Dommus, iniciativa Ativo, retorno na data escolhida). */
window.DommusWhats = {
  templates: null,
  // Liberado para teste em 09/12/2026 (Dommus informou que a API está ok). Para desligar de novo: true.
  EM_BREVE: false,

  avisarEmBreve() {
    const txt = "WhatsApp oficial pelo Conecta Dommus: recurso em breve. Estamos aguardando a Dommus liberar o acesso da API.";
    if (typeof window.showToast === "function") window.showToast(txt, "info");
    else alert(txt);
  },

  esc(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  },

  async chamar(corpo) {
    const auth = window.MouraAuth;
    const token = auth && typeof auth.getIntegraToken === "function" ? await auth.getIntegraToken() : "";
    const headers = { "Content-Type": "application/json" };
    if (token) headers["X-Integra-Token"] = token;
    let res;
    try {
      res = await fetch("/api/dommus", { method: "POST", headers, body: JSON.stringify(corpo || {}) });
    } catch (e) {
      // 10/12/2026: "Failed to fetch" = o pedido nem chegou ao Integra (conexão caiu ou página desatualizada).
      throw new Error("Não foi possível falar com o Integra (conexão ou página desatualizada). Recarregue a página com Ctrl+Shift+R e tente de novo. Nada foi enviado.");
    }
    const body = await res.json().catch(() => null);
    if (!res.ok) throw new Error((body && body.error) || ("HTTP " + res.status));
    return body || {};
  },

  titulo(s) {
    return String(s || "").toLowerCase().replace(/(^|\s)\S/g, (m) => m.toUpperCase());
  },

  // Dados do cliente para as variáveis: fila carregada (rawClientList) ou o que veio no botão.
  dadosCliente(o) {
    const lista = Array.isArray(window.rawClientList) ? window.rawClientList : [];
    const c = lista.find((x) => String(x.customerId) === String(o.customerId) && (!o.saleId || String(x.saleId) === String(o.saleId)))
      || lista.find((x) => String(x.customerId) === String(o.customerId)) || {};
    const nome = String(o.nome || c.customerName || "").trim();
    return {
      primeiro_nome: this.titulo(nome.split(/\s+/)[0] || ""),
      nome: this.titulo(nome),
      unidade: String(o.unidade || c.unitName || c.unitId || "").trim(),
      empreendimento: this.nomeEmpreendimento(c.enterpriseName || c.costCenterName
        || this.nomeDoCentro(c.costCenterId || (window.AppState && window.AppState.currentCostCenterId))),
      cidade: String(c.city || "").trim(),
      titulo: String(o.saleId || c.saleId || "").trim(),
      vencimento: (o.daFicha && this.vencimentoDaFicha()) || this.vencimentoMaisAntigo(c)
    };
  },

  // 10/12/2026: na ficha, a data vem da parcela vencida em aberto mais antiga do contrato aberto (dd/mm/aaaa).
  vencimentoDaFicha() {
    const lista = (window.AppState && window.AppState.currentContractInstallments) || [];
    const hoje = this.isoMais(0);
    const venc = lista.filter((i) => Number(i.installmentSituation) === 1 && i.dueDate && String(i.dueDate).slice(0, 10) < hoje)
      .map((i) => String(i.dueDate).slice(0, 10)).sort()[0];
    return venc ? venc.slice(8, 10) + "/" + venc.slice(5, 7) + "/" + venc.slice(0, 4) : "";
  },

  /* 10/12/2026: a lista de templates do Dommus não traz o texto, então as variáveis nem sempre vêm do servidor.
     Usa as que o Dommus já cobrou antes neste navegador (guardadas quando ele recusa) e, para os templates
     de atraso, a data da parcela vencida ([[data_generica]]). */
  tagsSalvas(id) {
    try { return JSON.parse(localStorage.getItem("dmw-tags-" + id) || "[]"); } catch (e) { return []; }
  },
  salvarTags(id, tags) {
    try { localStorage.setItem("dmw-tags-" + id, JSON.stringify(tags)); } catch (e) {}
  },
  tagsDoTemplate(t) {
    if (!t) return [];
    if (Array.isArray(t.tags) && t.tags.length) return t.tags;
    const out = this.tagsSalvas(t.id).slice();
    if (/atras|vencid|em aberto/i.test(String(t.nome || "")) && out.indexOf("data_generica") < 0) out.push("data_generica");
    return out;
  },
  // "...as tags: [data_generica, outra] não foram preenchidas" → ["data_generica", "outra"]
  tagsFaltando(texto) {
    const m = String(texto || "").match(/tags?\s*:?\s*\[([^\]]+)\]\s*n[ãa]o\s+foram\s+preenchid/i);
    return m ? m[1].split(/[,;\s]+/).map((x) => x.trim()).filter(Boolean) : [];
  },

  // Vencimento da parcela em aberto mais antiga: hoje menos os dias de atraso do cliente na fila (dd/mm/aaaa).
  vencimentoMaisAntigo(c) {
    const dias = Number(c && c.maxDaysDelay) || 0;
    if (!(dias > 0)) return "";
    const d = new Date();
    d.setDate(d.getDate() - dias);
    return String(d.getDate()).padStart(2, "0") + "/" + String(d.getMonth() + 1).padStart(2, "0") + "/" + d.getFullYear();
  },

  // Valor de uma variável do template pelo nome dela no Conecta.
  valorDaTag(k, dados) {
    const n = String(k || "").toLowerCase();
    if (/^(nome|primeiro_nome|primeiro_nome_cliente|nome_primeiro)$/.test(n)) return dados.primeiro_nome;
    if (/^(nome_cliente|nome_completo|cliente)$/.test(n)) return dados.nome;
    if (/^(empreendimento|loteamento)$/.test(n)) return dados.empreendimento;
    if (/^(unidade|lote)$/.test(n)) return dados.unidade;
    if (/^(titulo|contrato)$/.test(n)) return dados.titulo;
    if (/^(cidade)$/.test(n)) return dados.cidade;
    if (/^(data_generica|data|data_vencimento|vencimento)$/.test(n)) return dados.vencimento;
    return "";
  },

  /* 10/12/2026: a fila (rawClientList) só traz o código do centro de custo; o nome vem do cache do Sienge ou da tabela fixa. */
  nomeDoCentro(id) {
    const cc = id && typeof window.findCachedCostCenter === "function" ? window.findCachedCostCenter(id) : null;
    const nome = String((cc && cc.name) || "").trim();
    if (nome && !/^C\.C\.\s/i.test(nome)) return nome;
    return (id && typeof window.knownCostCenterName === "function" && window.knownCostCenterName(id)) || "";
  },

  // "14704 - TATUÍ - RESERVA DOS RAMOS - RESIDENCIAL" → "Reserva dos Ramos" (sem código, cidade e tipo do centro de custo).
  nomeEmpreendimento(bruto) {
    let p = String(bruto || "").replace(/^(?:\d+\s*-\s*)+/, "").replace(/^C\.C\.\s*\d*\s*/i, "").split(/\s+-\s+/).map((x) => x.trim()).filter(Boolean);
    while (p.length > 1 && /^(RESIDENCIAL|COMERCIAL|PARCERIA|PROJETOS|SPA|LOTEAMENTO)$/i.test(p[p.length - 1])) p.pop();
    if (p.length > 1) p = p.slice(1);
    return p.join(" - ").toLowerCase().replace(/(^|\s)(\S)/g, (m, e, l) => e + l.toUpperCase())
      .replace(/\s(De|Da|Do|Das|Dos|E)(?=\s)/g, (m) => m.toLowerCase());
  },

  abrirDe(el) {
    const d = el && el.dataset ? el.dataset : {};
    this.abrir({ customerId: d.dmCid, saleId: d.dmTitulo, nome: d.dmNome, unidade: d.dmUnidade });
  },

  abrirDaFicha() {
    const st = window.AppState || {};
    if (!st.selectedCustomerId) return;
    this.abrir({ customerId: st.selectedCustomerId, saleId: st.selectedSaleId || st.selectedTitulo || "", daFicha: true });
  },

  isoMais(dias) {
    const d = new Date();
    d.setDate(d.getDate() + dias);
    return typeof window.crmIsoLocal === "function" ? window.crmIsoLocal(d) : d.toISOString().slice(0, 10);
  },

  async abrir(o) {
    if (this.EM_BREVE) return this.avisarEmBreve();
    if (!o || !o.customerId) return;
    const DW = this;
    const dados = this.dadosCliente(o);
    const antigo = document.getElementById("dmw-modal");
    if (antigo) antigo.remove();
    const ov = document.createElement("div");
    ov.id = "dmw-modal";
    ov.className = "cxr-overlay";
    const retornoPadrao = typeof window.addBusinessDaysIso === "function" ? window.addBusinessDaysIso(this.isoMais(0), 2) : this.isoMais(2);
    ov.innerHTML = `<div class="cxr-modal">
      <div class="cxr-head"><b>WhatsApp oficial (Conecta Dommus)</b><span class="cxr-sub">${this.esc(dados.nome || ("Cliente " + o.customerId))}${dados.titulo ? " · título " + this.esc(dados.titulo) : ""}</span>
        <button type="button" class="btn btn-fechar" style="margin-left:auto" data-x>Fechar</button></div>
      <div class="cxr-mcorpo dmw-corpo">
        <label class="dmw-rot">Template aprovado<select id="dmw-tpl" class="cem-campo"><option value="">Carregando…</option></select></label>
        <p class="cxr-sub" style="margin:4px 0 0">📱 Sai do número fixo da central: <b>4020-2109</b> · template aprovado no Conecta Dommus.</p>
        <p id="dmw-previa" class="cxr-sub" style="margin:6px 0 0;white-space:pre-wrap;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:6px 8px" hidden></p>
        <div id="dmw-vars"></div>
        <label class="dmw-rot">Retorno na agenda<input id="dmw-retorno" class="cem-campo" type="date" value="${this.esc(retornoPadrao)}"></label>
        <label class="dmw-rot">PDF para mandar depois do template (opcional)<input id="dmw-pdf" type="file" accept="application/pdf"></label>
        <p class="cxr-sub" style="margin:4px 0 0">Vai para o primeiro celular válido do cadastro. O atendimento abre no Conecta em seu nome. Fora da janela de 24h da Meta o PDF fica pendente e vai sozinho quando o cliente responder. Tudo fica registrado em Ocorrências e Promessas.</p>
        <p id="dmw-msg" class="cxr-sub" style="color:#b91c1c"></p>
      </div>
      <div class="cxr-acoes" style="justify-content:flex-end"><button type="button" class="btn btn-outline btn-sm" data-x>Cancelar</button><button type="button" class="btn btn-primary btn-sm" id="dmw-ok">Enviar WhatsApp</button></div>
    </div>`;
    document.body.appendChild(ov);
    ov.querySelectorAll("[data-x]").forEach((b) => b.addEventListener("click", () => ov.remove()));
    const msg = ov.querySelector("#dmw-msg");
    const sel = ov.querySelector("#dmw-tpl");
    const vars = { nome: dados.primeiro_nome, empreendimento: dados.empreendimento, unidade: dados.unidade };
    const pintarVars = () => {
      const box = ov.querySelector("#dmw-vars");
      box.innerHTML = `<div class="cxr-sub" style="margin:6px 0 4px">Variáveis do template (como estão entre colchetes no Conecta):</div>`
        + Object.entries(vars).map(([k, v]) => `<div class="dmw-var">[<input class="cem-campo" data-k value="${this.esc(k)}" style="width:130px">] = <input class="cem-campo" data-v value="${this.esc(v)}" style="flex:1"></div>`).join("")
        + `<button type="button" class="btn btn-secondary btn-sm" data-mais style="margin-top:4px">+ variável</button>`;
      box.querySelector("[data-mais]").onclick = () => { lerVars(); vars[""] = ""; pintarVars(); };
    };
    const lerVars = () => {
      Object.keys(vars).forEach((k) => delete vars[k]);
      ov.querySelectorAll(".dmw-var").forEach((d) => {
        const k = String(d.querySelector("[data-k]").value || "").replace(/[[\]\s]/g, "");
        if (k || d.querySelector("[data-v]").value) vars[k] = d.querySelector("[data-v]").value;
      });
    };
    pintarVars();
    // Ao escolher o template: as variáveis passam a ser as dele, já preenchidas com os dados do cliente.
    let tagsDoTemplate = [];
    sel.addEventListener("change", () => {
      const t = (this.templates || []).find((x) => String(x.id) === String(sel.value));
      const previa = ov.querySelector("#dmw-previa");
      previa.hidden = !(t && t.texto);
      previa.textContent = t && t.texto ? t.texto : "";
      const doServidor = !!(t && Array.isArray(t.tags) && t.tags.length);
      tagsDoTemplate = this.tagsDoTemplate(t);
      if (!tagsDoTemplate.length) return;
      lerVars();
      const antes = Object.assign({}, vars);
      // Com as tags do servidor, só elas; sem elas, mantém as variáveis padrão e acrescenta as conhecidas.
      if (doServidor) Object.keys(vars).forEach((k) => delete vars[k]);
      tagsDoTemplate.forEach((k) => { vars[k] = antes[k] || this.valorDaTag(k, dados) || ""; });
      pintarVars();
    });
    const carregar = async () => {
      try {
        if (!this.templates) this.templates = (await this.chamar({ acao: "templates" })).templates || [];
        sel.innerHTML = `<option value="">Escolha o template</option>` + this.templates.map((t) => `<option value="${this.esc(t.id)}">${this.esc(t.nome)}</option>`).join("");
        msg.textContent = "";
        const box = ov.querySelector("#dmw-ref");
        if (box) box.remove();
      } catch (e) {
        sel.innerHTML = `<option value="">—</option>`;
        const texto = (e && e.message) || String(e);
        msg.textContent = "Não consegui ler os templates: " + texto;
        // Sem permissão para listar atendimentos: o administrador informa aqui um atendimento do Conecta.
        const admin = typeof window.isCrmSuperAdmin === "function" && window.isCrmSuperAdmin();
        if (admin && /listar atendimentos|atendimento de referência|id de atendimento|não encontrado/i.test(texto) && !ov.querySelector("#dmw-ref")) {
          const box = document.createElement("div");
          box.id = "dmw-ref";
          box.style.cssText = "background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:8px 10px;margin-top:6px";
          box.innerHTML = `<div class="cxr-sub" style="margin-bottom:6px">Informe o <b>COD ATENDIMENTO</b> de um atendimento de WhatsApp do número da empresa: 1ª coluna do Filtro de pesquisa do Conecta (ex.: 146547). O COD PROCESSO não serve. Basta fazer uma vez.</div>
            <div style="display:flex;gap:6px"><input class="cem-campo" inputmode="numeric" placeholder="COD ATENDIMENTO (ex.: 146547)" style="flex:1">
            <button type="button" class="btn btn-primary btn-sm">Salvar e carregar templates</button></div>`;
          msg.after(box);
          box.querySelector("button").addEventListener("click", async (ev) => {
            const btnRef = ev.currentTarget;
            const num = String(box.querySelector("input").value || "").replace(/\D/g, "");
            if (!num) { box.querySelector("input").focus(); return; }
            btnRef.disabled = true;
            try {
              await this.chamar({ acao: "gravarConfig", config: { atendimentoRef: num } });
              msg.textContent = "Carregando os templates…";
              await carregar();
            } catch (x) {
              msg.textContent = "Não salvei: " + ((x && x.message) || x);
            }
            btnRef.disabled = false;
          });
        }
      }
    };
    await carregar();
    let tentouDeNovo = false;
    ov.querySelector("#dmw-ok").addEventListener("click", async function enviar(ev) {
      const btn = ov.querySelector("#dmw-ok");
      msg.textContent = "";
      if (!sel.value) { msg.textContent = "Escolha o template."; return; }
      lerVars();
      const tags = {};
      Object.entries(vars).forEach(([k, v]) => { if (k) tags[k] = v; });
      const vazias = tagsDoTemplate.filter((k) => !String(tags[k] == null ? "" : tags[k]).trim());
      if (vazias.length) { msg.textContent = "Preencha: " + vazias.join(", ") + "."; return; }
      let anexo = null;
      const f = ov.querySelector("#dmw-pdf").files[0];
      if (f) {
        if (f.size > 8 * 1024 * 1024) { msg.textContent = "PDF grande demais (máximo 8 MB)."; return; }
        const b64 = await new Promise((ok, erro) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(",")[1] || ""); r.onerror = erro; r.readAsDataURL(f); });
        anexo = { base64: b64, nome: f.name };
      }
      const user = (typeof window.crmUsuarioEfetivo === "function" && window.crmUsuarioEfetivo()) || (window.AppState && window.AppState.currentUser) || {};
      btn.disabled = true;
      btn.textContent = "Enviando…";
      try {
        const r = await DW.chamar({
          acao: "enviar", origem: "agenda", customerId: o.customerId, titulo: dados.titulo, templateId: sel.value,
          templateNome: sel.options[sel.selectedIndex].text, tags, anexo, promiseDate: ov.querySelector("#dmw-retorno").value,
          autor: String(user.name || "").replace(/ no usuário .+$/i, "")
        });
        ov.remove();
        const txt = "WhatsApp enviado para " + (r.telefone || "o cliente") + (r.anexo ? " · PDF " + (r.anexo.status === "enviado" ? "enviado" : "pendente até o cliente responder") : "")
          + ((r.avisos || []).length ? "\n" + r.avisos.join("\n") : "");
        if (typeof window.showToast === "function") window.showToast(txt, "success");
        else alert(txt);
      } catch (e) {
        const texto = (e && e.message) || String(e);
        btn.disabled = false;
        btn.textContent = "Enviar WhatsApp";
        // O Dommus disse quais variáveis faltaram: guarda para este template, preenche e tenta de novo uma vez.
        const faltam = DW.tagsFaltando(texto);
        if (faltam.length) {
          const salvas = DW.tagsSalvas(sel.value);
          faltam.forEach((k) => { if (salvas.indexOf(k) < 0) salvas.push(k); if (tagsDoTemplate.indexOf(k) < 0) tagsDoTemplate.push(k); });
          DW.salvarTags(sel.value, salvas);
          lerVars();
          faltam.forEach((k) => { if (!String(vars[k] || "").trim()) vars[k] = DW.valorDaTag(k, dados) || ""; });
          pintarVars();
          const vazias = faltam.filter((k) => !String(vars[k] || "").trim());
          if (!vazias.length && !tentouDeNovo) { tentouDeNovo = true; msg.textContent = "Preenchi " + faltam.join(", ") + " e estou enviando de novo…"; return enviar(); }
          msg.textContent = vazias.length ? "O template pede: " + vazias.join(", ") + ". Preencha e envie de novo." : texto;
          return;
        }
        msg.textContent = texto;
      }
    });
  }
};
