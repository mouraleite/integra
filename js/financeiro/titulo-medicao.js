/* Contas a Pagar > Título Via Medição: medições de contrato do Sienge e os títulos que cada uma gerou.
   A aba "Medir contrato" (lançar medição a partir da NF/boleto) fica em js/financeiro/medir-contrato.js.
   Só leitura. API "Medição de Contrato" do Sienge:
   - GET /supply-contracts/measurements/all (lista por data da medição, autorização e contrato);
   - GET /supply-contracts/measurements/clearing (liberação da medição: números dos títulos gerados,
     título da caução e da permuta), consultada só para as medições autorizadas.
   O nome do fornecedor vem de GET /creditors/{id}. Clicar no número do título abre o Consultar título.
   Ações por linha (22/12/2026):
   - Autorizar (PATCH /measurements/authorize): quem tem o nível Editar de "Título Via Medição · autorizar medições";
     depois de autorizar sai o e-mail "NF para liberação" ao Fiscal;
   - Corrigir e Excluir só para medição aguardando autorização: o Sienge não altera nem exclui medição pela API.
     Excluir = reprovar (PATCH /measurements/disapprove); Corrigir = abre a medição na aba Medir e, ao gravar, reprova e cria outra;
   - E-mail de teste: o mesmo e-mail do Fiscal, só para quem clicou. */
(function () {
  const TituloMedicaoApp = {
    ROOT: "titulo-medicao-root",
    LIMITE_PAGINAS: 15, // 15 × 200 = até 3.000 medições por consulta
    st: null,
    _seq: 0,
    credores: {}, // id -> nome (ou Promise)

    novo() {
      const hoje = new Date();
      const ini = new Date(hoje.getFullYear(), hoje.getMonth(), 1);
      return {
        aba: "medir", // medir | consultar
        de: this.iso(ini),
        ate: this.iso(hoje),
        autorizacao: "T",
        contrato: "",
        busca: "",
        estado: "inicio", // inicio | carregando | ok | erro
        erro: "",
        aviso: "",
        medicoes: [],
        liberacoes: {}, // chave -> { carregando, erro, bills: [], caucao, permuta }
        progresso: ""
      };
    },

    iso(d) {
      return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
    },

    esc(v) {
      return String(v == null ? "" : v)
        .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    },

    num(v) {
      if (v == null || v === "") return null;
      const n = Number(v);
      return Number.isFinite(n) ? n : null;
    },

    moeda(v) {
      const n = this.num(v);
      if (n == null) return "—";
      return n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
    },

    dataBr(v) {
      const m = String(v || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
      return m ? m[3] + "/" + m[2] + "/" + m[1] : "—";
    },

    fold(v) {
      return String(v || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    },

    erroMsg(e) {
      const msg = String((e && e.message) || e || "");
      const st = Number(e && e.status);
      if (st === 404 || /\b404\b/.test(msg)) return "não encontrado";
      if (st === 422 || /\b422\b/.test(msg)) return "sem liberação";
      if (st === 403 || /\b403\b/.test(msg)) return "sem permissão no usuário da API";
      return msg || "falha na consulta";
    },

    async get(path, tentativas) {
      if (typeof window.siengeFetchWithRetry !== "function") throw new Error("Conexão com o Sienge não carregada.");
      return window.siengeFetchWithRetry(path, tentativas || 3);
    },

    chave(m) {
      return [m.documentId, m.contractNumber, m.buildingId, m.measurementNumber].join("|");
    },

    nomeCentroCusto(id) {
      if (id == null || id === "") return "";
      try {
        const lista = JSON.parse(localStorage.getItem("crm_cost_centers_data") || "[]");
        const hit = Array.isArray(lista) && lista.find((c) => c && String(c.id) === String(id));
        return (hit && hit.name) || "";
      } catch (e) { return ""; }
    },

    situacao(m) {
      if (String(m.statusApproval || "").toUpperCase().startsWith("D")) return { txt: "Reprovada", cls: "is-aberto" };
      if (!m.authorized) return { txt: "Aguardando autorização", cls: "is-parcial" };
      if (m.released) return { txt: "Liberada", cls: "is-pago" };
      return { txt: "Autorizada", cls: "is-pago" };
    },

    reprovada(m) { return String(m.statusApproval || "").toUpperCase().startsWith("D"); },

    medicaoDaChave(k) { return (this.st.medicoes || []).find((m) => this.chave(m) === k) || null; },

    chaveSienge(m) {
      return { documentId: m.documentId, contractNumber: String(m.contractNumber), buildingId: String(m.buildingId), measurementNumber: String(m.measurementNumber) };
    },

    avisar(msg) { return typeof window.mouraAlert === "function" ? window.mouraAlert(msg) : window.alert(msg); },

    async confirmar(msg) { return typeof window.mouraConfirm === "function" ? !!(await window.mouraConfirm(msg)) : window.confirm(msg); },

    acoesHtml(m) {
      const M = window.MedirContratoApp;
      if (!M || this.reprovada(m)) return "";
      const k = this.esc(this.chave(m)).replace(/'/g, "\\'");
      const pend = !m.authorized;
      // Editar e excluir medição não aparecem: a integração do Sienge não permite (22/12/2026, pedido da Dani).
      const b = [
        { tipo: "enviar", icone: "mail", title: "Enviar ao Fiscal o e-mail \u201cNF para liberação\u201d desta medição", onclick: "TituloMedicaoApp.enviarFiscal('" + k + "')" }
      ];
      if (pend) {
        b.push({ icone: "check-circle-2", title: M.podeAutorizar() ? "Autorizar esta medição (e enviar o e-mail ao Fiscal)" : "Autorizar exige a permissão Título Via Medição · autorizar medições",
          desabilitado: !M.podeAutorizar(), onclick: "TituloMedicaoApp.autorizar('" + k + "')" });
      }
      return typeof window.botoesAcaoHtml === "function" ? window.botoesAcaoHtml(b) : "";
    },

    async autorizar(k) {
      const m = this.medicaoDaChave(k);
      const M = window.MedirContratoApp;
      if (!m || !M || !M.podeAutorizar() || m.authorized) return;
      if (!(await this.confirmar("Autorizar a medição nº " + m.measurementNumber + " do " + this.contrato(m) + " (" + this.moeda((this.num(m.totalLaborValue) || 0) + (this.num(m.totalMaterialValue) || 0)) + ") no Sienge? Depois de autorizada, o e-mail \u201cNF para liberação\u201d vai para o Fiscal."))) return;
      const ks = this.chaveSienge(m);
      try {
        await M.patchJson("/supply-contracts/measurements/authorize?" + M.qsMedicao(ks), { observation: ("Autorizada no Integra" + (M.quem() ? " por " + M.quem() : "")).slice(0, 300) });
      } catch (e) {
        this.avisar("O Sienge não autorizou a medição: " + ((e && e.message) || e));
        return;
      }
      await M.gravarRegistro(ks, { autorizadaEm: new Date().toISOString(), autorizadaPor: M.quem() });
      let txt = "Medição nº " + m.measurementNumber + " autorizada.";
      try {
        const r = await M.enviarEmailFiscal(ks);
        txt += r.ok ? (r.jaEnviado ? " O e-mail ao Fiscal já tinha sido enviado." : " E-mail \u201cNF para liberação\u201d enviado para " + r.para + " com " + r.anexos + " documento(s).") : " E-mail ao Fiscal: " + (r.pulou || "não enviado") + ".";
      } catch (e) {
        txt += " O e-mail ao Fiscal não saiu agora (" + ((e && e.message) || e) + ").";
      }
      this.avisar(txt);
      this.consultar();
    },

    async excluir(k) {
      const m = this.medicaoDaChave(k);
      const M = window.MedirContratoApp;
      if (!m || !M || !M.podeGravar() || m.authorized) return;
      if (!(await this.confirmar("Excluir a medição nº " + m.measurementNumber + " do " + this.contrato(m) + "?\n\nO Sienge não apaga medição pela integração: ela fica REPROVADA no Sienge, não gera título e não conta no saldo do contrato. Não dá para desfazer."))) return;
      const ks = this.chaveSienge(m);
      try {
        await M.patchJson("/supply-contracts/measurements/disapprove?" + M.qsMedicao(ks), { observation: ("Excluída no Integra" + (M.quem() ? " por " + M.quem() : "")).slice(0, 300) });
      } catch (e) {
        this.avisar("O Sienge não reprovou a medição: " + ((e && e.message) || e));
        return;
      }
      await M.gravarRegistro(ks, { reprovada: true, reprovadaEm: new Date().toISOString(), reprovadaPor: M.quem() });
      this.avisar("Medição nº " + m.measurementNumber + " reprovada no Sienge.");
      this.consultar();
    },

    corrigir(k) {
      const m = this.medicaoDaChave(k);
      const M = window.MedirContratoApp;
      if (!m || !M || !M.podeGravar() || m.authorized) return;
      M.corrigirMedicao(m);
    },

    /* Envelope: envia ao Fiscal o e-mail "NF para liberação" (com cópia para quem mediu e para quem clicou).
       Só medição autorizada; a que já foi enviada não vai de novo. */
    async enviarFiscal(k) {
      const m = this.medicaoDaChave(k);
      const M = window.MedirContratoApp;
      if (!m || !M) return;
      if (!(await this.confirmar("Enviar ao Fiscal o e-mail \u201cNF para liberação\u201d da medição nº " + m.measurementNumber + " do " + this.contrato(m) + "? Você recebe uma cópia."))) return;
      try {
        const r = await M.enviarEmailFiscal(this.chaveSienge(m));
        this.avisar(r.ok
          ? (r.jaEnviado ? "O e-mail desta medição já tinha sido enviado ao Fiscal em " + new Date(r.em).toLocaleString("pt-BR") + "."
            : (r.pausado ? "O envio ao Fiscal está pausado: foi só um teste para " + r.para + "."
              : "E-mail enviado para " + r.para + (r.cc ? " (cópia " + r.cc + ")" : "") + ", com " + r.anexos + " documento(s)."))
            + (r.financeiroLiberada === false ? " Saiu pela caixa padrão do Integra: a financeiro@ ainda não está liberada para o Integra enviar." : "")
          : "O e-mail não saiu: " + (r.pulou || "motivo desconhecido") + ".");
      } catch (e) {
        this.avisar("O e-mail não saiu: " + ((e && e.message) || e));
      }
    },

    /* Roda as tarefas com no máximo "n" consultas ao mesmo tempo. */
    async emLotes(lista, n, fn) {
      let i = 0;
      const trabalhador = async () => {
        while (i < lista.length) {
          const item = lista[i++];
          await fn(item);
        }
      };
      await Promise.all(Array.from({ length: Math.min(n, lista.length) }, trabalhador));
    },

    async consultar() {
      const s = this.st;
      if (!s.de || !s.ate) { s.estado = "erro"; s.erro = "Informe o período da medição."; this.render(); return; }
      if (s.de > s.ate) { s.estado = "erro"; s.erro = "A data inicial é depois da data final."; this.render(); return; }
      const seq = ++this._seq;
      s.estado = "carregando";
      s.erro = "";
      s.aviso = "";
      s.medicoes = [];
      s.liberacoes = {};
      s.progresso = "Buscando as medições no Sienge…";
      this.render();

      const base = "/supply-contracts/measurements/all?measurementStartDate=" + encodeURIComponent(s.de)
        + "&measurementEndDate=" + encodeURIComponent(s.ate)
        + "&authorization=" + encodeURIComponent(s.autorizacao || "T")
        + (s.contrato.trim() ? "&contractNumber=" + encodeURIComponent(s.contrato.trim()) : "")
        + "&limit=200";
      const todas = [];
      let total = 0;
      try {
        for (let p = 0; p < this.LIMITE_PAGINAS; p++) {
          const r = await this.get(base + "&offset=" + todas.length);
          if (seq !== this._seq) return;
          const linhas = (r && r.results) || [];
          total = Number(r && r.resultSetMetadata && r.resultSetMetadata.count) || 0;
          todas.push.apply(todas, linhas);
          if (!linhas.length || linhas.length < 200 || (total && todas.length >= total)) break;
          s.progresso = "Buscando as medições no Sienge… " + todas.length + (total ? " de " + total : "");
          this.render();
        }
      } catch (e) {
        if (seq !== this._seq) return;
        const m = this.erroMsg(e);
        s.estado = "erro";
        s.erro = m === "não encontrado" ? "Nenhuma medição encontrada no período."
          : (m === "sem permissão no usuário da API"
            ? "O usuário da API do Sienge não tem permissão para consultar medições de contrato."
            : "Não consegui buscar as medições: " + m);
        this.render();
        return;
      }
      if (total && todas.length < total) {
        s.aviso = "Mostrando as primeiras " + todas.length + " de " + total + " medições. Diminua o período para ver todas.";
      }
      todas.sort((a, b) => String(b.measurementDate || "").localeCompare(String(a.measurementDate || ""))
        || String(a.contractNumber || "").localeCompare(String(b.contractNumber || ""), "pt-BR", { numeric: true })
        || (Number(a.measurementNumber) || 0) - (Number(b.measurementNumber) || 0));
      s.medicoes = todas;
      s.estado = "ok";
      this.render();
      this.carregarDetalhes(seq);
    },

    /* Depois da lista: nome dos fornecedores e títulos gerados (liberação) de cada medição autorizada. */
    async carregarDetalhes(seq) {
      const s = this.st;
      const ids = Array.from(new Set(s.medicoes.map((m) => m.contractSupplierId).filter((v) => v != null && v !== "")));
      const faltam = ids.filter((id) => this.credores[id] == null);
      const pCredores = this.emLotes(faltam, 4, async (id) => {
        try {
          const c = await this.get("/creditors/" + encodeURIComponent(id), 2);
          this.credores[id] = (c && (c.name || c.tradeName)) || "";
        } catch (e) { this.credores[id] = ""; }
      }).then(() => { if (seq === this._seq) this.pintarTabela(); });

      const autorizadas = s.medicoes.filter((m) => m.authorized && !String(m.statusApproval || "").toUpperCase().startsWith("D"));
      autorizadas.forEach((m) => { s.liberacoes[this.chave(m)] = { carregando: true }; });
      this.pintarTabela();
      const pLib = this.emLotes(autorizadas, 4, async (m) => {
        if (seq !== this._seq) return;
        const k = this.chave(m);
        const q = "/supply-contracts/measurements/clearing?documentId=" + encodeURIComponent(m.documentId)
          + "&contractNumber=" + encodeURIComponent(m.contractNumber)
          + "&buildingId=" + encodeURIComponent(m.buildingId)
          + "&measurementNumber=" + encodeURIComponent(m.measurementNumber);
        let lib;
        try {
          const r = await this.get(q, 2);
          lib = {
            bills: ((r && r.bills) || []).map((b) => b && b.billId).filter((v) => v != null),
            caucao: r && r.securityDepositBillId,
            permuta: r && r.exchangeBillId,
            finalizada: !!(r && r.isFinished)
          };
        } catch (e) {
          const msg = this.erroMsg(e);
          lib = msg === "não encontrado" ? { bills: [] } : (msg === "sem liberação" ? { semLiberacao: true } : { erro: msg });
        }
        if (seq !== this._seq) return;
        s.liberacoes[k] = lib;
        this.pintarCelulaTitulo(m);
      });
      await Promise.all([pCredores, pLib]);
      if (seq === this._seq) this.pintarTabela();
    },

    fornecedor(m) {
      const id = m.contractSupplierId != null ? m.contractSupplierId : m.contractCustomerId;
      if (id == null || id === "") return "—";
      const nome = typeof this.credores[id] === "string" ? this.credores[id] : "";
      return nome ? id + " - " + nome : String(id);
    },

    obra(m) {
      const nome = this.nomeCentroCusto(m.buildingId);
      return m.buildingId != null ? m.buildingId + (nome ? " - " + nome : "") : "—";
    },

    contrato(m) {
      return [m.documentId, m.contractNumber].filter((v) => v != null && v !== "").join(" ") || "—";
    },

    linhaTexto(m) {
      const lib = this.st.liberacoes[this.chave(m)] || {};
      return this.fold([this.contrato(m), this.obra(m), this.fornecedor(m), m.responsibleName, m.measurementNumber,
        (lib.bills || []).join(" "), lib.caucao, lib.permuta].join(" "));
    },

    visiveis() {
      const q = this.fold(this.st.busca).trim();
      if (!q) return this.st.medicoes;
      const partes = q.split(/\s+/);
      return this.st.medicoes.filter((m) => { const t = this.linhaTexto(m); return partes.every((p) => t.includes(p)); });
    },

    linkTitulo(id, rotulo) {
      const n = this.esc(id);
      return `<a href="#" class="tvm-titulo" title="Abrir o título ${n} no Consultar título"
        onclick="event.preventDefault(); event.stopPropagation(); TituloMedicaoApp.abrirTitulo('${n}')">${rotulo ? this.esc(rotulo) + " " : ""}${n}</a>`;
    },

    celulaTitulo(m) {
      const lib = this.st.liberacoes[this.chave(m)];
      if (!lib) return `<span class="tvm-sem">—</span>`;
      if (lib.carregando) return `<span class="tvm-sem">consultando…</span>`;
      if (lib.semLiberacao) return `<span class="tvm-sem" title="A medição está autorizada, mas ainda não foi liberada no Sienge.">aguardando liberação</span>`;
      if (lib.erro) return `<span class="tvm-sem" title="${this.esc(lib.erro)}">não consultado</span>`;
      const partes = (lib.bills || []).map((b) => this.linkTitulo(b));
      if (lib.caucao) partes.push(this.linkTitulo(lib.caucao, "Caução"));
      if (lib.permuta) partes.push(this.linkTitulo(lib.permuta, "Permuta"));
      return partes.length ? partes.join(", ") : `<span class="tvm-sem">sem título</span>`;
    },

    abrirTitulo(id) {
      if (typeof window.switchTab !== "function") return;
      window.switchTab("consultar-titulo", "Consultar título");
      const inicio = Date.now();
      const tentar = () => {
        const sec = document.getElementById("tab-consultar-titulo");
        const pronto = window.ConsultarTituloApp && sec && sec.style.display !== "none";
        if (pronto) { window.ConsultarTituloApp.buscar(id); return; }
        if (window._crmAbaPedida !== "consultar-titulo" || Date.now() - inicio > 15000) return;
        setTimeout(tentar, 150);
      };
      tentar();
    },

    toolbarHtml() {
      const s = this.st;
      const opt = (v, t) => `<option value="${v}"${s.autorizacao === v ? " selected" : ""}>${t}</option>`;
      const carregando = s.estado === "carregando";
      return `
        <form class="cc-toolbar tvm-barra" onsubmit="event.preventDefault(); TituloMedicaoApp.lerFiltros(); TituloMedicaoApp.consultar();">
          <label class="tvm-campo"><span class="ctit-label">Medição de</span>
            <input type="date" id="tvm-de" class="form-control" value="${this.esc(s.de)}"></label>
          <label class="tvm-campo"><span class="ctit-label">até</span>
            <input type="date" id="tvm-ate" class="form-control" value="${this.esc(s.ate)}"></label>
          <label class="tvm-campo"><span class="ctit-label">Autorização</span>
            <select id="tvm-aut" class="form-control">
              ${opt("T", "Todas")}${opt("A", "Autorizadas")}${opt("N", "Aguardando autorização")}${opt("S", "Reprovadas")}
            </select></label>
          <label class="tvm-campo"><span class="ctit-label">Contrato nº</span>
            <input id="tvm-contrato" class="form-control tvm-contrato" inputmode="numeric" autocomplete="off"
              placeholder="Opcional" value="${this.esc(s.contrato)}"></label>
          <button type="submit" class="btn btn-primary cc-atualizar"${carregando ? " disabled" : ""}>
            <i data-lucide="search"></i> Consultar
          </button>
          ${s.estado === "ok" ? `<label class="tvm-campo tvm-busca"><span class="ctit-label">Filtrar na lista</span>
            <input id="tvm-busca" class="form-control" autocomplete="off"
              placeholder="Contrato, obra, fornecedor ou título" value="${this.esc(s.busca)}"></label>` : ""}
        </form>`;
    },

    kpisHtml() {
      const lista = this.visiveis();
      const medido = lista.reduce((t, m) => t + (this.num(m.totalLaborValue) || 0) + (this.num(m.totalMaterialValue) || 0), 0);
      const liquido = lista.reduce((t, m) => t + (this.num(m.netValue) || 0), 0);
      let comTitulo = 0;
      let consultando = 0;
      lista.forEach((m) => {
        const lib = this.st.liberacoes[this.chave(m)];
        if (lib && lib.carregando) consultando++;
        else if (lib && ((lib.bills || []).length || lib.caucao || lib.permuta)) comTitulo++;
      });
      const kpi = (rot, val) => `<div class="ctit-kpi"><span>${this.esc(rot)}</span><strong>${val}</strong></div>`;
      return `<div class="ctit-kpis">
        ${kpi("Medições", lista.length.toLocaleString("pt-BR"))}
        ${kpi("Total medido", this.moeda(medido))}
        ${kpi("Total líquido", this.moeda(liquido))}
        ${kpi("Com título gerado", consultando ? comTitulo + " <small class=\"tvm-sem\">(consultando " + consultando + ")</small>" : comTitulo.toLocaleString("pt-BR"))}
      </div>`;
    },

    tabelaHtml() {
      const lista = this.visiveis();
      const linhas = lista.map((m) => {
        const sit = this.situacao(m);
        const obs = m.notes ? String(m.notes) : "";
        const medido = (this.num(m.totalLaborValue) || 0) + (this.num(m.totalMaterialValue) || 0);
        return `<tr${obs ? ` title="${this.esc("Observação: " + obs)}"` : ""}>
          <td class="is-center">${this.esc(this.contrato(m))}</td>
          <td title="${this.esc(this.obra(m))}">${this.esc(this.obra(m))}</td>
          <td class="is-center">${this.esc(m.measurementNumber != null ? m.measurementNumber : "—")}</td>
          <td class="is-center">${this.dataBr(m.measurementDate)}</td>
          <td class="is-center">${this.dataBr(m.dueDate)}</td>
          <td title="${this.esc(this.fornecedor(m))}">${this.esc(this.fornecedor(m))}</td>
          <td title="${this.esc(m.responsibleName || "")}">${this.esc(m.responsibleName || "—")}</td>
          <td class="is-right">${this.moeda(medido)}</td>
          <td class="is-right">${this.moeda(m.netValue)}</td>
          <td><span class="ctit-selo ${sit.cls}">${sit.txt}</span></td>
          <td class="tvm-col-titulo" id="tvm-tit-${this.esc(this.chave(m).replace(/[^A-Za-z0-9]/g, "_"))}">${this.celulaTitulo(m)}</td>
          <td class="is-right tvig-acoes">${this.acoesHtml(m)}</td>
        </tr>`;
      }).join("");
      return `<div class="cc-scroll tvm-scroll"><table class="cc-table ctit-table tvm-table">
        <colgroup><col style="width:90px"><col><col style="width:70px"><col style="width:90px"><col style="width:90px">
          <col><col style="width:140px"><col style="width:120px"><col style="width:120px"><col style="width:150px"><col style="width:170px"><col style="width:84px"></colgroup>
        <thead><tr>
          <th class="is-center">Contrato</th><th>Obra</th><th class="is-center">Medição</th><th class="is-center">Data</th>
          <th class="is-center">Vencimento</th><th>Fornecedor</th><th>Responsável</th><th class="is-right">Valor medido</th>
          <th class="is-right">Líquido</th><th>Situação</th><th>Título</th><th class="is-right">Ações</th>
        </tr></thead>
        <tbody>${linhas || `<tr><td colspan="12" style="text-align:center;padding:30px;white-space:normal;">${
          this.st.medicoes.length ? "Nenhuma medição com esse filtro." : "Nenhuma medição de contrato no período."}</td></tr>`}</tbody>
      </table></div>`;
    },

    corpoHtml() {
      const s = this.st;
      if (s.estado === "inicio") return `<p class="ctit-vazio">Escolha o período e clique em Consultar para ver as medições de contrato e os títulos que elas geraram.</p>`;
      if (s.estado === "carregando") {
        return `<div class="ml-load ctit-load" role="status" aria-live="polite">
          <div class="loading-spinner" aria-hidden="true"></div>
          <div class="loading-status-text">${this.esc(s.progresso)}</div>
          <div class="ml-load-track"><div class="loading-progress-bar"></div></div>
        </div>`;
      }
      if (s.estado === "erro") return `<p class="ctit-vazio is-erro">${this.esc(s.erro)}</p>`;
      return `${s.aviso ? `<p class="ctit-aviso tvm-aviso">${this.esc(s.aviso)}</p>` : ""}
        <div id="tvm-kpis">${this.kpisHtml()}</div>
        <div id="tvm-tabela">${this.tabelaHtml()}</div>`;
    },

    lerFiltros() {
      const v = (id) => { const el = document.getElementById(id); return el ? el.value : null; };
      const s = this.st;
      if (v("tvm-de") != null) s.de = v("tvm-de");
      if (v("tvm-ate") != null) s.ate = v("tvm-ate");
      if (v("tvm-aut") != null) s.autorizacao = v("tvm-aut");
      if (v("tvm-contrato") != null) s.contrato = v("tvm-contrato").replace(/[^\dA-Za-z./-]/g, "");
      s.busca = "";
    },

    pintarTabela() {
      if (this.st.estado !== "ok") return;
      const k = document.getElementById("tvm-kpis");
      const t = document.getElementById("tvm-tabela");
      if (k) k.innerHTML = this.kpisHtml();
      if (t) {
        const sc = t.querySelector(".cc-scroll");
        const topo = sc ? sc.scrollTop : 0;
        t.innerHTML = this.tabelaHtml();
        const novo = t.querySelector(".cc-scroll");
        if (novo) novo.scrollTop = topo;
        if (window.lucide && typeof window.lucide.createIcons === "function") window.lucide.createIcons();
      }
    },

    pintarCelulaTitulo(m) {
      const td = document.getElementById("tvm-tit-" + this.chave(m).replace(/[^A-Za-z0-9]/g, "_"));
      if (td) td.innerHTML = this.celulaTitulo(m);
      const k = document.getElementById("tvm-kpis");
      if (k) k.innerHTML = this.kpisHtml();
    },

    abasHtml() {
      const aba = (id, rot, ic) => `<button type="button" role="tab" class="ml-tab${this.st.aba === id ? " is-active" : ""}" aria-selected="${this.st.aba === id}"
        onclick="TituloMedicaoApp.setAba('${id}')"><i data-lucide="${ic}"></i> ${rot}</button>`;
      return `<div class="ml-tabs tvm-abas" role="tablist">${aba("medir", "Medir contrato", "ruler")}${aba("consultar", "Consultar medições", "list")}${aba("config", "Configuração", "settings")}</div>`;
    },

    setAba(aba) {
      this.st.aba = aba;
      this.render();
      if (aba === "config") this.carregarConfig();
    },

    /* ---------- Configuração: documentos que vão ao Fiscal (config titulo_medicao_fiscal) ---------- */

    podeConfigurar() {
      const M = window.MedirContratoApp;
      return !!(M && M.podeAutorizar());
    },

    async carregarConfig() {
      const M = window.MedirContratoApp;
      if (!M) return;
      this.st.cfg = null;
      this.st.cfgMsg = "";
      this.render();
      try { this.st.cfg = JSON.parse(JSON.stringify(await M.configFiscal(true))); } catch (e) { this.st.cfgMsg = "Não consegui ler a configuração: " + ((e && e.message) || e); }
      this.render();
    },

    configHtml() {
      const M = window.MedirContratoApp;
      const c = this.st.cfg;
      if (!M) return `<p class="ctit-vazio">Carregando…</p>`;
      if (!c) return `<section class="ctit-bloco"><p class="tvm-sem">${this.esc(this.st.cfgMsg || "Lendo a configuração…")}</p></section>`;
      const pode = this.podeConfigurar();
      const caixas = (campo) => M.TIPOS_DOC.map(([t, rot]) => `<label class="lbm-check"><input type="checkbox" data-cfg="${campo}" value="${t}"${(c[campo] || []).includes(t) ? " checked" : ""}${pode ? "" : " disabled"}> ${this.esc(rot)}</label>`).join("");
      return `<section class="ctit-bloco">
          <h3>Documentos que vão ao Fiscal</h3>
          <p class="tvm-sem">Quando a medição é autorizada, o Integra manda o e-mail "NF para liberação" ao Fiscal e coloca a medição em Fiscal › Consultar Liberações, mas só se ela tiver pelo menos um dos documentos marcados abaixo. Ex.: um boleto de contribuição, sem nota fiscal, não vai ao Fiscal.</p>
          <p><span class="ctit-label">A medição vai ao Fiscal quando tiver</span></p>
          <div class="mdc-acoes">${caixas("vaiQuandoTiver")}</div>
          <p style="margin-top:16px"><span class="ctit-label">Documentos anexados no e-mail ao Fiscal</span></p>
          <div class="mdc-acoes">${caixas("anexar")}</div>
          <div class="mdc-acoes">
            <button type="button" class="btn btn-primary cc-atualizar" onclick="TituloMedicaoApp.salvarConfig()"${pode && !this.st.cfgSalvando ? "" : " disabled"}><i data-lucide="save"></i> Salvar configuração</button>
            ${pode ? "" : `<span class="ctit-aviso">Alterar exige a permissão Título Via Medição · autorizar medições (Editar).</span>`}
          </div>
          ${this.st.cfgMsg ? `<p class="tvm-sem">${this.esc(this.st.cfgMsg)}</p>` : ""}
          ${c.atualizadoEm ? `<p class="tvm-sem">Última alteração: ${this.esc(c.atualizadoPor || "—")} em ${this.esc(new Date(c.atualizadoEm).toLocaleString("pt-BR"))}.</p>` : ""}
        </section>`;
    },

    async salvarConfig() {
      const M = window.MedirContratoApp;
      if (!M || !this.podeConfigurar() || !this.st.cfg) return;
      const marcados = (campo) => Array.from(document.querySelectorAll('input[data-cfg="' + campo + '"]:checked')).map((i) => i.value);
      const novo = { vaiQuandoTiver: marcados("vaiQuandoTiver"), anexar: marcados("anexar"), atualizadoPor: M.quem(), atualizadoEm: new Date().toISOString() };
      if (!novo.vaiQuandoTiver.length && !(await this.confirmar("Nenhum documento marcado em \u201cvai ao Fiscal quando tiver\u201d: nenhuma medição irá ao Fiscal. Salvar assim?"))) return;
      this.st.cfgSalvando = true;
      this.render();
      try {
        await DadosNucleo.gravarConfig("titulo_medicao_fiscal", novo, { merge: true }, "config");
        M._cfgFiscal = null;
        this.st.cfg = Object.assign({}, this.st.cfg, novo);
        this.st.cfgMsg = "Configuração salva.";
      } catch (e) {
        this.st.cfgMsg = "Não consegui salvar: " + ((e && e.message) || e);
      }
      this.st.cfgSalvando = false;
      this.render();
    },

    render() {
      const root = document.getElementById(this.ROOT);
      if (!root) return;
      if (this.st.aba === "medir" && window.MedirContratoApp) {
        root.innerHTML = `<div class="cc-page tvm-page">${this.abasHtml()}<div id="tvm-medir">${window.MedirContratoApp.html()}</div></div>`;
        if (window.lucide && typeof window.lucide.createIcons === "function") window.lucide.createIcons();
        window.MedirContratoApp.ligar();
        return;
      }
      if (this.st.aba === "config") {
        root.innerHTML = `<div class="cc-page tvm-page">${this.abasHtml()}${this.configHtml()}</div>`;
        if (window.lucide && typeof window.lucide.createIcons === "function") window.lucide.createIcons();
        return;
      }
      root.innerHTML = `<div class="cc-page tvm-page">${this.abasHtml()}${this.toolbarHtml()}<div id="tvm-corpo">${this.corpoHtml()}</div></div>`;
      if (window.lucide && typeof window.lucide.createIcons === "function") window.lucide.createIcons();
      const busca = document.getElementById("tvm-busca");
      if (busca) {
        busca.addEventListener("input", () => { this.st.busca = busca.value; this.pintarTabela(); });
      }
    },

    init() {
      if (!this.st) this.st = this.novo();
      this.render();
    }
  };

  window.TituloMedicaoApp = TituloMedicaoApp;
  document.addEventListener("tabChanged", (e) => {
    if (e.detail === "titulo-medicao") TituloMedicaoApp.init();
  });
})();
