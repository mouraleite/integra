/* Fiscal › Liberar Medição (22/12/2026).
   Fila das medições de contrato lançadas pelo Integra (Contas a Pagar › Título Via Medição) que já foram autorizadas
   e cujo e-mail "NF para liberação" saiu para o Fiscal. Cada medição chega com os dados do e-mail, os documentos
   anexados à medição no Sienge e as retenções lidas da NF, para o Fiscal conferir e concluir.
   Dados: configuracoes "medicoes_integra/<doc>_<contrato>_<obra>_<nº>" (liberacaoStatus pendente → concluida; só acrescenta campos).
   A API do Sienge não libera medição (só consulta a liberação): a liberação, que gera o título, é feita no Sienge com
   os dados desta tela; "Concluir" confere no Sienge (GET /supply-contracts/measurements/clearing) o título gerado,
   compara o valor dele com o líquido esperado e fecha o item com as retenções conferidas.
   Conferir e concluir exigem o nível Editar da permissão Fiscal › Liberar medição. */
(function () {
  const COLECAO = "medicoes_integra";
  const RET = [["iss", "ISS"], ["irrf", "IRRF"], ["inss", "INSS"], ["pis", "PIS"], ["cofins", "COFINS"], ["csll", "CSLL"], ["csrf", "PIS/COFINS/CSLL (juntos)"], ["outras", "Outras retenções"]];

  const LiberarMedicaoApp = {
    ROOT: "liberar-medicao-root",
    st: null,

    novo() {
      return { aba: "pendente", estado: "inicio", erro: "", itens: [], abertoId: "", busca: "", sienge: {}, salvando: "", msg: {} };
    },

    esc(v) {
      return String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    },
    num(v) {
      if (v == null || v === "") return null;
      if (typeof v === "number") return Number.isFinite(v) ? v : null;
      const t = String(v).trim();
      const n = /,/.test(t) ? Number(t.replace(/\./g, "").replace(",", ".")) : Number(t);
      return Number.isFinite(n) ? n : null;
    },
    moeda(v) {
      const n = this.num(v);
      return n == null ? "—" : n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
    },
    dataBr(v) {
      const m = String(v || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
      return m ? m[3] + "/" + m[2] + "/" + m[1] : "—";
    },
    docFmt(d) {
      d = String(d || "").replace(/\D/g, "");
      if (d.length === 14) return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");
      if (d.length === 11) return d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4");
      return d;
    },
    fold(v) { return String(v || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase(); },
    quem() { return window.currentUser || (window.AppState && AppState.currentUser && AppState.currentUser.name) || ""; },

    podeEditar() {
      return typeof window.hasCrmPerm !== "function" || window.hasCrmPerm("sub_fiscal_geral_liberar_medicao_editar") === true;
    },

    avisar(msg) { return typeof window.mouraAlert === "function" ? window.mouraAlert(msg) : window.alert(msg); },
    async confirmar(msg) { return typeof window.mouraConfirm === "function" ? !!(await window.mouraConfirm(msg)) : window.confirm(msg); },

    baseSienge() { return ((window.SIENGE_CONFIG && window.SIENGE_CONFIG.baseUrl) || "/api/sienge-proxy").replace(/\/$/, ""); },
    async get(path) {
      if (typeof window.siengeFetchWithRetry !== "function") throw new Error("Conexão com o Sienge não carregada.");
      return window.siengeFetchWithRetry(path, 3);
    },
    qs(it) {
      return "documentId=" + encodeURIComponent(it.documentId) + "&contractNumber=" + encodeURIComponent(it.contractNumber)
        + "&buildingId=" + encodeURIComponent(it.buildingId) + "&measurementNumber=" + encodeURIComponent(it.measurementNumber);
    },

    /* ---------- Dados ---------- */

    async carregar() {
      const s = this.st;
      s.estado = "carregando";
      s.erro = "";
      this.render();
      try {
        if (!window.DadosNucleo || typeof DadosNucleo.listarDocs !== "function") throw new Error("Banco do Integra não carregado.");
        const snap = await DadosNucleo.listarDocs(COLECAO);
        const lista = [];
        snap.forEach((d) => {
          const r = d.data() || {};
          if (!r.liberacaoStatus) return;
          lista.push(Object.assign({ id: d.id }, r));
        });
        lista.sort((a, b) => String(a.vencimento || "").localeCompare(String(b.vencimento || "")) || String(a.id).localeCompare(String(b.id)));
        s.itens = lista;
        s.estado = "ok";
      } catch (e) {
        s.estado = "erro";
        s.erro = "Não consegui ler a fila: " + ((e && e.message) || e);
      }
      this.render();
    },

    item(id) { return this.st.itens.find((x) => x.id === id) || null; },

    /* Retenções em uso: as conferidas pelo Fiscal; senão, as lidas da NF. */
    retencoes(it) {
      const base = (it.retencoesFiscal && typeof it.retencoesFiscal === "object") ? it.retencoesFiscal : (it.retencoes || {});
      return Object.assign({}, base);
    },
    totalRet(r) { return Math.round(RET.reduce((t, [k]) => t + (this.num(r[k]) || 0), 0) * 100) / 100; },
    valorNf(it) { return this.num(it.valorNf) || this.num(it.valorMedido) || 0; },

    async gravar(it, campos) {
      await DadosNucleo.gravarConfig(it.id, campos, { merge: true }, COLECAO);
      Object.assign(it, campos);
    },

    /* ---------- Sienge ---------- */

    /* Liberação da medição: título(s) gerado(s) e o valor de cada um. */
    async verificarSienge(id) {
      const it = this.item(id);
      if (!it) return null;
      const s = this.st;
      s.sienge[id] = { carregando: true };
      this.pintarDetalhe();
      let r;
      try {
        const lib = await this.get("/supply-contracts/measurements/clearing?" + this.qs(it));
        const bills = ((lib && lib.bills) || []).map((b) => b && b.billId).filter((v) => v != null);
        const titulos = [];
        for (const b of bills) {
          let valor = null;
          let doc = "";
          try {
            const t = await this.get("/bills/" + encodeURIComponent(b));
            valor = this.num(t && (t.totalInvoiceAmount != null ? t.totalInvoiceAmount : t.amount));
            doc = t ? [t.documentIdentificationId, t.documentNumber].filter(Boolean).join(" ") : "";
          } catch (e) {}
          titulos.push({ id: b, valor, doc });
        }
        r = { titulos, caucao: lib && lib.securityDepositBillId, finalizada: !!(lib && lib.isFinished) };
      } catch (e) {
        const msg = String((e && e.message) || e);
        r = /\b422\b|\b404\b/.test(msg) || Number(e && e.status) === 422 || Number(e && e.status) === 404
          ? { titulos: [], naoLiberada: true }
          : { erro: msg };
      }
      s.sienge[id] = r;
      this.pintarDetalhe();
      return r;
    },

    async abrirAnexo(id, numero) {
      const it = this.item(id);
      if (!it) return;
      const a = (it.anexos || []).find((x) => String(x.attachmentNumber) === String(numero));
      const janela = window.open("", "_blank");
      try {
        const headers = {};
        if (typeof window.getBasicAuthHeader === "function") headers.Authorization = window.getBasicAuthHeader();
        const res = await fetch(this.baseSienge() + "/supply-contracts/measurements/attachments?" + this.qs(it) + "&attachmentNumber=" + encodeURIComponent(numero), { headers });
        if (!res.ok) throw new Error("HTTP " + res.status);
        const blob = await res.blob();
        const nome = String((a && a.name) || "anexo");
        const tipo = /\.pdf$/i.test(nome) ? "application/pdf" : (/\.xml$/i.test(nome) ? "text/xml" : (blob.type || "application/octet-stream"));
        const url = URL.createObjectURL(new Blob([blob], { type: tipo }));
        if (janela) janela.location.href = url; else window.open(url, "_blank");
        setTimeout(() => URL.revokeObjectURL(url), 120000);
      } catch (e) {
        if (janela) janela.close();
        this.avisar("Não consegui abrir o documento: " + ((e && e.message) || e));
      }
    },

    /* ---------- Ações ---------- */

    abrir(id) {
      this.st.abertoId = this.st.abertoId === id ? "" : id;
      this.render();
      if (this.st.abertoId && !this.st.sienge[id]) this.verificarSienge(id);
      const el = document.getElementById("lbm-detalhe");
      if (el && el.scrollIntoView) el.scrollIntoView({ behavior: "smooth", block: "start" });
    },

    lerRetencoesTela() {
      const r = {};
      RET.forEach(([k]) => {
        const el = document.getElementById("lbm-ret-" + k);
        if (el) r[k] = Math.round((this.num(el.value) || 0) * 100) / 100;
      });
      const iss = document.getElementById("lbm-iss-retido");
      if (iss) r.issRetido = !!iss.checked;
      return r;
    },

    async salvarConferencia(id) {
      const it = this.item(id);
      if (!it || !this.podeEditar()) return;
      const r = Object.assign({}, this.lerRetencoesTela(), { conferidoPor: this.quem(), conferidoEm: new Date().toISOString() });
      this.st.salvando = id;
      this.pintarDetalhe();
      try {
        await this.gravar(it, { retencoesFiscal: r });
        this.st.msg[id] = "Retenções conferidas e salvas.";
      } catch (e) {
        this.st.msg[id] = "Não salvou: " + ((e && e.message) || e);
      }
      this.st.salvando = "";
      this.pintarDetalhe();
    },

    async concluir(id) {
      const it = this.item(id);
      if (!it || !this.podeEditar()) return;
      const ret = this.lerRetencoesTela();
      const liquido = Math.round((this.valorNf(it) - this.totalRet(ret)) * 100) / 100;
      this.st.salvando = id;
      this.st.msg[id] = "Conferindo a liberação no Sienge…";
      this.pintarDetalhe();
      const sg = await this.verificarSienge(id);
      this.st.salvando = "";
      if (!sg || sg.erro) { this.st.msg[id] = "Não consegui consultar o Sienge: " + ((sg && sg.erro) || "sem resposta") + ". Tente de novo."; this.pintarDetalhe(); return; }
      if (!sg.titulos.length) {
        this.st.msg[id] = "A medição ainda não foi liberada no Sienge. Faça a liberação no Sienge com os dados e as retenções desta tela e clique de novo em Concluir.";
        this.pintarDetalhe();
        return;
      }
      const somaTit = sg.titulos.reduce((t, x) => t + (this.num(x.valor) || 0), 0);
      const temValor = sg.titulos.some((x) => x.valor != null);
      const diverge = temValor && Math.abs(somaTit - liquido) >= 0.01;
      const msg = "Concluir a liberação da medição nº " + it.measurementNumber + " do " + it.documentId + " " + it.contractNumber + "?\n\n"
        + "Título(s) no Sienge: " + sg.titulos.map((t) => t.id + (t.valor != null ? " (" + this.moeda(t.valor) + ")" : "")).join(", ") + "\n"
        + "Líquido esperado: " + this.moeda(liquido) + " (NF " + this.moeda(this.valorNf(it)) + " − retenções " + this.moeda(this.totalRet(ret)) + ")"
        + (diverge ? "\n\nATENÇÃO: o valor do título é diferente do líquido esperado. Confira as retenções lançadas no Sienge." : "");
      if (!(await this.confirmar(msg))) { this.st.msg[id] = ""; this.pintarDetalhe(); return; }
      this.st.salvando = id;
      this.pintarDetalhe();
      try {
        await this.gravar(it, {
          liberacaoStatus: "concluida",
          retencoesFiscal: Object.assign({}, ret, { conferidoPor: this.quem(), conferidoEm: new Date().toISOString() }),
          liquidoEsperado: liquido,
          titulos: sg.titulos.map((t) => ({ id: t.id, valor: t.valor })),
          valorTitulos: temValor ? Math.round(somaTit * 100) / 100 : null,
          divergenciaTitulo: diverge,
          liberadoPor: this.quem(),
          liberadoEm: new Date().toISOString()
        });
        this.st.msg[id] = "";
        this.st.abertoId = "";
        this.st.salvando = "";
        this.render();
        this.avisar("Liberação concluída: título " + sg.titulos.map((t) => t.id).join(", ") + ".");
      } catch (e) {
        this.st.salvando = "";
        this.st.msg[id] = "Não salvou: " + ((e && e.message) || e);
        this.pintarDetalhe();
      }
    },

    async reabrir(id) {
      const it = this.item(id);
      if (!it || !this.podeEditar()) return;
      if (!(await this.confirmar("Voltar a medição nº " + it.measurementNumber + " do " + it.documentId + " " + it.contractNumber + " para A liberar? Nada muda no Sienge."))) return;
      await this.gravar(it, { liberacaoStatus: "pendente", reabertoPor: this.quem(), reabertoEm: new Date().toISOString() });
      this.render();
    },

    /* ---------- Tela ---------- */

    visiveis() {
      const s = this.st;
      const q = this.fold(s.busca).trim();
      return s.itens.filter((it) => (s.aba === "pendente" ? it.liberacaoStatus !== "concluida" : it.liberacaoStatus === "concluida"))
        .filter((it) => !q || q.split(/\s+/).every((p) => this.fold([it.credorNome, it.credorId, it.documentId, it.contractNumber, it.numeroNf,
          it.measurementNumber, it.buildingId].join(" ")).includes(p)));
    },

    abasHtml() {
      const s = this.st;
      const n = (st) => s.itens.filter((it) => (st === "pendente" ? it.liberacaoStatus !== "concluida" : it.liberacaoStatus === "concluida")).length;
      const aba = (id, rot, ic) => `<button type="button" role="tab" class="ml-tab${s.aba === id ? " is-active" : ""}" aria-selected="${s.aba === id}"
        onclick="LiberarMedicaoApp.setAba('${id}')"><i data-lucide="${ic}"></i> ${rot}${s.estado === "ok" ? " (" + n(id) + ")" : ""}</button>`;
      return `<div class="ml-tabs tvm-abas" role="tablist">${aba("pendente", "A liberar", "inbox")}${aba("concluida", "Liberadas", "check-check")}</div>`;
    },

    setAba(a) { this.st.aba = a; this.st.abertoId = ""; this.render(); },

    toolbarHtml() {
      return `<div class="cc-toolbar tvm-barra">
        <label class="tvm-campo tvm-busca"><span class="ctit-label">Filtrar</span>
          <input id="lbm-busca" class="form-control" autocomplete="off" placeholder="Credor, contrato ou NF" value="${this.esc(this.st.busca)}"></label>
        <button type="button" class="btn btn-primary cc-atualizar" onclick="LiberarMedicaoApp.carregar()"${this.st.estado === "carregando" ? " disabled" : ""}>
          <i data-lucide="refresh-cw"></i> Atualizar</button>
      </div>`;
    },

    tabelaHtml() {
      const lista = this.visiveis();
      const s = this.st;
      const linhas = lista.map((it) => {
        const r = this.retencoes(it);
        const tr = this.totalRet(r);
        const sel = s.abertoId === it.id;
        return `<tr class="is-clicavel${sel ? " mdc-sel" : ""}" tabindex="0" role="button" onclick="LiberarMedicaoApp.abrir('${this.esc(it.id)}')"
            onkeydown="if(event.key==='Enter'){event.preventDefault();LiberarMedicaoApp.abrir('${this.esc(it.id)}')}">
          <td title="${this.esc((it.credorId != null ? it.credorId + " - " : "") + (it.credorNome || ""))}">${this.esc((it.credorId != null ? it.credorId + " - " : "") + (it.credorNome || "—"))}</td>
          <td class="is-center">${this.esc(it.documentId + " " + it.contractNumber)}</td>
          <td class="is-center">${this.esc(it.measurementNumber)}</td>
          <td class="is-center">${this.esc(it.buildingId)}</td>
          <td class="is-center">${this.esc(it.numeroNf || "—")}</td>
          <td class="is-right">${this.moeda(this.valorNf(it))}</td>
          <td class="is-right">${tr > 0 ? this.moeda(tr) : `<span class="tvm-sem">nenhuma</span>`}</td>
          <td class="is-center">${this.dataBr(it.vencimento)}</td>
          <td>${this.esc(it.formaPagamento || "—")}</td>
          <td class="is-center">${s.aba === "pendente" ? this.dataBr(it.liberacaoDesde) : this.dataBr(it.liberadoEm)}</td>
          <td class="is-right tvig-acoes"><span onclick="event.stopPropagation()">${typeof window.botoesAcaoHtml === "function"
            ? window.botoesAcaoHtml([{ tipo: "ver", title: sel ? "Fechar" : "Abrir para liberar", onclick: "LiberarMedicaoApp.abrir('" + this.esc(it.id) + "')" }]) : ""}</span></td>
        </tr>`;
      }).join("");
      return `<div class="cc-scroll tvm-scroll"><table class="cc-table ctit-table lbm-table">
        <colgroup><col><col style="width:100px"><col style="width:80px"><col style="width:80px"><col style="width:90px"><col style="width:120px">
          <col style="width:120px"><col style="width:105px"><col style="width:130px"><col style="width:105px"><col style="width:52px"></colgroup>
        <thead><tr><th>Credor</th><th class="is-center">Contrato</th><th class="is-center">Medição</th><th class="is-center">Obra</th><th class="is-center">NF</th>
          <th class="is-right">Valor da NF</th><th class="is-right">Retenções</th><th class="is-center">Vencimento</th><th>Forma de pagamento</th>
          <th class="is-center">${s.aba === "pendente" ? "Chegou em" : "Liberada em"}</th><th class="is-right"></th></tr></thead>
        <tbody>${linhas || `<tr><td colspan="11" style="text-align:center;padding:30px;white-space:normal;">${s.aba === "pendente"
          ? "Nenhuma medição aguardando liberação." : "Nenhuma medição liberada pelo Integra ainda."}</td></tr>`}</tbody>
      </table></div>`;
    },

    campo(rot, val) {
      return `<div class="tvm-campo"><span class="ctit-label">${this.esc(rot)}</span><strong>${val}</strong></div>`;
    },

    detalheHtml() {
      const s = this.st;
      const it = s.abertoId && this.item(s.abertoId);
      if (!it) return "";
      const pode = this.podeEditar();
      const concluida = it.liberacaoStatus === "concluida";
      const r = this.retencoes(it);
      const tr = this.totalRet(r);
      const nf = this.valorNf(it);
      const liquido = Math.round((nf - tr) * 100) / 100;
      const travado = !pode || concluida ? " disabled" : "";
      const sg = s.sienge[it.id];
      const fonte = it.retencoesFiscal ? "conferidas por " + (it.retencoesFiscal.conferidoPor || "Fiscal") + " em " + this.dataBr(it.retencoesFiscal.conferidoEm)
        : (it.retencoes ? "lidas da NF (" + (it.retencoes.fonte || "documento") + "); confira" : "a NF não foi lida: informe");
      let situacao;
      if (!sg || sg.carregando) situacao = `<span class="tvm-sem">consultando o Sienge…</span>`;
      else if (sg.erro) situacao = `<span class="ctit-aviso">Não consegui consultar: ${this.esc(sg.erro)}</span>`;
      else if (!sg.titulos.length) situacao = `<span class="ctit-selo is-parcial">Aguardando liberação no Sienge</span>`;
      else situacao = `<span class="ctit-selo is-pago">Liberada no Sienge</span> título ${sg.titulos.map((t) =>
        this.esc(t.id) + (t.valor != null ? " (" + this.moeda(t.valor) + ")" : "")).join(", ")}${sg.caucao ? " · caução " + this.esc(sg.caucao) : ""}`;
      const boleto = this.num(it.valorBoleto);
      const retInputs = RET.map(([k, rot]) => `<label class="tvm-campo"><span class="ctit-label">${this.esc(rot)}</span>
          <input id="lbm-ret-${k}" class="form-control lbm-ret" inputmode="decimal" autocomplete="off"${travado}
            value="${this.esc((this.num(r[k]) || 0).toFixed(2).replace(".", ","))}"></label>`).join("");
      const anexos = (it.anexos || []).length
        ? (it.anexos || []).map((a) => `<button type="button" class="btn btn-secondary lbm-anexo" onclick="LiberarMedicaoApp.abrirAnexo('${this.esc(it.id)}','${this.esc(a.attachmentNumber)}')">
            <i data-lucide="paperclip"></i> ${this.esc(a.name)}</button>`).join("")
        : `<span class="ctit-aviso">A medição não tem documentos anexados no Sienge.</span>`;
      return `<div id="lbm-detalhe"><section class="ctit-bloco">
        <h3>Medição nº ${this.esc(it.measurementNumber)} · ${this.esc(it.documentId + " " + it.contractNumber)} · ${this.esc(it.credorNome || "")}</h3>
        <div class="mdc-grade">
          ${this.campo("Credor", this.esc((it.credorId != null ? it.credorId + " - " : "") + (it.credorNome || "—")))}
          ${this.campo("CNPJ do fornecedor", this.esc(this.docFmt(it.credorCnpj) || "—"))}
          ${this.campo("Contrato", this.esc(it.documentId + " " + it.contractNumber + (it.contratoObjeto ? " · " + it.contratoObjeto : "")))}
          ${this.campo("Obra / empresa", this.esc(it.buildingId + (it.empresaId != null ? " · empresa " + it.empresaId : "")))}
          ${this.campo("Medição", "nº " + this.esc(it.measurementNumber) + " de " + this.dataBr(it.medicaoData))}
          ${this.campo("Nota fiscal", this.esc(it.numeroNf ? "nº " + it.numeroNf + (it.emissaoNf ? " de " + this.dataBr(it.emissaoNf) : "") : "—"))}
          ${this.campo("Valor da NF", this.moeda(nf))}
          ${this.campo("Vencimento", this.dataBr(it.vencimento))}
          ${this.campo("Forma de pagamento", this.esc(it.formaPagamento || "—"))}
          ${this.campo("Boleto", boleto ? this.moeda(boleto) + (Math.abs(boleto - nf) >= 0.01 ? " (diferença " + this.moeda(nf - boleto) + ")" : "") : "—")}
        </div>
      </section>
      <section class="ctit-bloco">
        <h3>Documentos</h3>
        <div class="mdc-acoes">${anexos}</div>
      </section>
      <section class="ctit-bloco">
        <h3>Retenções <small class="tvm-sem">${this.esc(fonte)}</small></h3>
        <div class="mdc-grade">${retInputs}</div>
        <label class="lbm-check"><input type="checkbox" id="lbm-iss-retido"${r.issRetido ? " checked" : ""}${travado}>
          ISS retido na fonte${r.issAliquota ? " (alíquota da NF " + this.esc(String(r.issAliquota).replace(".", ",")) + "%)" : ""}</label>
        <p class="mdc-resumo" id="lbm-totais">Total de retenções <strong>${this.moeda(tr)}</strong> · Líquido a pagar <strong>${this.moeda(liquido)}</strong>
          ${this.avisoBoleto(boleto, liquido)}</p>
      </section>
      <section class="ctit-bloco">
        <h3>Sienge</h3>
        <div class="mdc-acoes"><span>${situacao}</span> <button type="button" class="btn btn-secondary" onclick="LiberarMedicaoApp.verificarSienge('${this.esc(it.id)}')"><i data-lucide="refresh-cw"></i> Verificar</button></div>
        ${concluida ? `<p>Liberação concluída por ${this.esc(it.liberadoPor || "—")} em ${this.dataBr(it.liberadoEm)}${it.divergenciaTitulo ? ` <span class="ctit-aviso">(valor do título diferente do líquido esperado: ${this.moeda(it.valorTitulos)} × ${this.moeda(it.liquidoEsperado)})</span>` : ""}.</p>`
          : `<p class="tvm-sem">A integração do Sienge não libera medição: faça a liberação no Sienge com os dados e as retenções acima (ela gera o título) e clique em Concluir. O Integra confere o título gerado e compara com o líquido.</p>`}
        ${s.msg[it.id] ? `<p class="ctit-aviso">${this.esc(s.msg[it.id])}</p>` : ""}
        <div class="mdc-acoes">
          ${concluida
            ? `<button type="button" class="btn btn-secondary" onclick="LiberarMedicaoApp.reabrir('${this.esc(it.id)}')"${pode ? "" : " disabled"}><i data-lucide="undo-2"></i> Voltar para A liberar</button>`
            : `<button type="button" class="btn btn-primary cc-atualizar" onclick="LiberarMedicaoApp.concluir('${this.esc(it.id)}')"${pode && !s.salvando ? "" : " disabled"}><i data-lucide="check-circle-2"></i> Concluir liberação</button>
               <button type="button" class="btn btn-secondary" onclick="LiberarMedicaoApp.salvarConferencia('${this.esc(it.id)}')"${pode && !s.salvando ? "" : " disabled"}>Salvar retenções</button>`}
          ${pode ? "" : `<span class="ctit-aviso">Conferir e concluir exigem o nível Editar da permissão Liberar medição.</span>`}
        </div>
      </section></div>`;
    },

    corpoHtml() {
      const s = this.st;
      if (s.estado === "carregando" || s.estado === "inicio") return `<p class="ctit-vazio">Carregando a fila…</p>`;
      if (s.estado === "erro") return `<p class="ctit-vazio is-erro">${this.esc(s.erro)}</p>`;
      return `<div id="lbm-tabela">${this.tabelaHtml()}</div><div id="lbm-det">${this.detalheHtml()}</div>`;
    },

    pintarDetalhe() {
      const el = document.getElementById("lbm-det");
      if (!el) return;
      // Mantém o que foi digitado nas retenções.
      const digitado = this.st.abertoId ? this.lerRetencoesTela() : null;
      el.innerHTML = this.detalheHtml();
      if (digitado) {
        RET.forEach(([k]) => { const i = document.getElementById("lbm-ret-" + k); if (i && digitado[k] != null) i.value = digitado[k].toFixed(2).replace(".", ","); });
        const c = document.getElementById("lbm-iss-retido");
        if (c && digitado.issRetido != null) c.checked = digitado.issRetido;
        this.atualizarTotais();
      }
      if (window.lucide && typeof window.lucide.createIcons === "function") window.lucide.createIcons();
      this.ligarDetalhe();
    },

    atualizarTotais() {
      const it = this.st.abertoId && this.item(this.st.abertoId);
      const el = document.getElementById("lbm-totais");
      if (!it || !el) return;
      const tr = this.totalRet(this.lerRetencoesTela());
      const nf = this.valorNf(it);
      const liquido = Math.round((nf - tr) * 100) / 100;
      const boleto = this.num(it.valorBoleto);
      el.innerHTML = `Total de retenções <strong>${this.moeda(tr)}</strong> · Líquido a pagar <strong>${this.moeda(liquido)}</strong>`
        + this.avisoBoleto(boleto, liquido);
    },

    avisoBoleto(boleto, liquido) {
      if (!boleto || Math.abs(boleto - liquido) < 0.01) return "";
      const dif = Math.round((boleto - liquido) * 100) / 100;
      return ` <span class="ctit-aviso">O boleto (${this.moeda(boleto)}) é ${this.moeda(Math.abs(dif))} ${dif < 0 ? "menor" : "maior"} que o líquido: confira as retenções.</span>`;
    },

    ligarDetalhe() {
      document.querySelectorAll(".lbm-ret").forEach((i) => i.addEventListener("input", () => this.atualizarTotais()));
    },

    render() {
      const root = document.getElementById(this.ROOT);
      if (!root) return;
      root.innerHTML = `<div class="cc-page tvm-page">${this.abasHtml()}${this.toolbarHtml()}<div id="lbm-corpo">${this.corpoHtml()}</div></div>`;
      if (window.lucide && typeof window.lucide.createIcons === "function") window.lucide.createIcons();
      const busca = document.getElementById("lbm-busca");
      if (busca) busca.addEventListener("input", () => {
        this.st.busca = busca.value;
        const t = document.getElementById("lbm-tabela");
        if (t) { t.innerHTML = this.tabelaHtml(); if (window.lucide) window.lucide.createIcons(); }
      });
      this.ligarDetalhe();
    },

    init() {
      if (!this.st) this.st = this.novo();
      this.render();
      this.carregar();
    }
  };

  window.LiberarMedicaoApp = LiberarMedicaoApp;
  document.addEventListener("tabChanged", (e) => {
    if (e.detail === "fiscal-liberar-medicao") LiberarMedicaoApp.init();
  });
})();
