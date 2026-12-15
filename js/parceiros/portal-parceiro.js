/* Parceiros e sócios › Portal do parceiro (09/12/2026). Uso interno nesta etapa.
   Cada parceria/sociedade (public.parcerias) tem a mesma biblioteca de 7 pastas, conforme o manual do Portal do
   Parceiro (piloto Shigueno, agora para todos os parceiros e sócios).
   Banco: public.portal_documentos (um registro por versão; nada é apagado nem substituído).
   Arquivo: bucket privado "arquivos", em portal-parceiro/<parceria>/<pasta>/<arquivo>.pdf, aberto por /arquivo?p=...
   Quem publica: a área dona da pasta (sub_parc_portal_pub_<area>_editar). Quem só vê: sub_parc_portal_biblioteca.
   Próxima etapa: login externo do parceiro, aviso por e-mail na publicação e registro de acessos. */
(function () {
  "use strict";
  const TABELA = "portal_documentos";

  const PASTAS = [
    { id: "01", nome: "Documentos cadastrais e contratuais", area: "novos_negocios", areaNome: "Novos Negócios e Jurídico", icone: "file-signature", quando: "Na assinatura e a cada alteração",
      docs: ["Contrato de parceria", "Aditamento", "Contrato coligado", "Contrato social da SPE", "Acordo de sócios", "Matrícula e certidões do imóvel", "Procuração", "Quadro-resumo do contrato"] },
    { id: "02", nome: "Projeto e aprovação", area: "projetos", areaNome: "Projetos", icone: "drafting-compass", quando: "Mensal e a cada marco", mensal: true,
      docs: ["Masterplan aprovado", "Relatório mensal de aprovação", "Marco: diretrizes", "Marco: GRAPROHAB", "Marco: aprovação", "Marco: registro", "Marco: TVO", "Marco: LO"] },
    { id: "03", nome: "Produto e comercial", area: "comercial", areaNome: "Comercial", icone: "palette", quando: "A cada entrega e a cada nova tabela",
      docs: ["Branding", "Concepção do produto", "Ponderação", "Tabela e políticas comercial e de crédito (com aceite)", "Plano de lançamento", "Kit pré-lançamento", "Campanha"] },
    { id: "04", nome: "Vendas", area: "comercial", areaNome: "Comercial, com o Financeiro", icone: "trending-up", quando: "Mensal e trimestral", mensal: true,
      docs: ["Relatório mensal de vendas", "Apresentação da reunião trimestral"] },
    { id: "05", nome: "Prestação de contas", area: "financeiro", areaNome: "Financeiro", icone: "receipt", quando: "Mensal, até o prazo do contrato", mensal: true,
      docs: ["Resumo mensal da prestação de contas", "Prestação de contas completa (anexo)", "Memória de cálculo do repasse", "Comunicado de distratos", "Comunicado de inadimplência"],
      individuais: ["Memória de cálculo do repasse"] },
    { id: "06", nome: "Obras", area: "engenharia", areaNome: "Engenharia", icone: "hard-hat", quando: "Sob demanda e na conclusão",
      docs: ["Informe de obra", "Termo de verificação de obras (TVO)"] },
    { id: "07", nome: "Reuniões e comunicados", area: "gerente", areaNome: "Gerente de conta", icone: "messages-square", quando: "A cada reunião ou comunicado",
      docs: ["Pauta de reunião", "Ata de reunião", "Calendário de comunicação", "Comunicado geral"] }
  ];

  const App = {
    PASTAS,
    state: { carregado: false, carregando: false, erro: "", parcerias: [], selId: "", aba: "painel", pasta: "", busca: "",
      docs: [], docsDe: "", docsCarregando: false, historico: "", form: null, enviando: false },

    esc(s) {
      return String(s == null ? "" : s).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
    },
    norm(s) {
      return String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
    },
    /** "Reserva Itapetininga" -> "ReservaItapetininga" (para o nome do arquivo). */
    compacto(s) {
      return String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "")
        .replace(/[^A-Za-z0-9]+/g, " ").trim().split(/\s+/).filter(Boolean)
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join("");
    },
    slug(s) { return this.norm(s).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, ""); },
    usuario() {
      try { return String((window.AppState && AppState.currentUser && (AppState.currentUser.email || AppState.currentUser.name)) || "").toLowerCase(); } catch (e) { return ""; }
    },
    pode(chave) {
      try { return typeof window.hasCrmPerm === "function" ? window.hasCrmPerm(chave) : false; } catch (e) { return false; }
    },
    podePublicar(area) { return this.pode("sub_parc_portal_pub_" + area + "_editar"); },
    pasta(id) { return PASTAS.find((p) => p.id === id) || null; },
    atual() { return this.state.parcerias.find((p) => String(p.id) === String(this.state.selId)) || null; },
    tipoLabel(k) { return k === "sociedade" ? "Sociedade" : (k === "mista" ? "Mista" : "Parceria"); },
    pessoas(p) {
      return (Array.isArray(p && p.socios) ? p.socios : []).filter((s) => s && s.id).map((s) => ({
        id: String(s.id), nome: String(s.name || s.nome || ("Credor " + s.id)), papel: s.papel || "", doc: String(s.cpfCnpj || "")
      }));
    },
    dataBr(iso) {
      if (!iso) return "";
      const d = new Date(iso);
      if (isNaN(d)) return "";
      return d.toLocaleDateString("pt-BR") + " " + d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
    },
    mesBr(c) {
      const m = String(c || "").match(/^(\d{4})-(\d{2})$/);
      if (!m) return "";
      const nomes = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
      return nomes[Number(m[2]) - 1] + "/" + m[1];
    },
    mesAtual() {
      const d = new Date();
      return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");
    },

    /* ---------- dados ---------- */
    async init() {
      if (!this.state.carregado && !this.state.carregando) await this.carregar();
      else this.render();
    },
    async carregar() {
      this.state.carregando = true;
      this.state.erro = "";
      this.render();
      try {
        if (!window.sb) throw new Error("Banco indisponível. Recarregue a página.");
        const r = await window.sb.from("parcerias").select("id,company_id,company_name,partner_name,kind,socios,obras,ordem").order("partner_name");
        if (r.error) throw r.error;
        this.state.parcerias = (r.data || []).map((x) => ({
          id: String(x.id), companyId: x.company_id, companyName: x.company_name || "", nome: x.partner_name || "(sem nome)",
          kind: x.kind || "parceria", socios: x.socios || [], obras: x.obras || []
        }));
        this.state.carregado = true;
        if (!this.state.selId && this.state.parcerias[0]) this.state.selId = this.state.parcerias[0].id;
      } catch (e) {
        this.state.erro = (e && e.message) || "Não consegui ler as parcerias.";
      }
      this.state.carregando = false;
      this.render();
      if (this.state.selId) this.carregarDocs();
    },
    async carregarDocs(forcar) {
      const id = this.state.selId;
      if (!id || !window.sb) return;
      if (!forcar && this.state.docsDe === id) return;
      this.state.docsCarregando = true;
      this.render();
      try {
        const r = await window.sb.from(TABELA).select("*").eq("parceria_id", id).order("publicado_em", { ascending: false });
        if (r.error) throw r.error;
        this.state.docs = r.data || [];
        this.state.docsDe = id;
      } catch (e) {
        this.state.docs = [];
        this.state.docsDe = "";
        this.state.erroDocs = (e && e.message) || "Não consegui ler os documentos.";
      }
      this.state.docsCarregando = false;
      this.render();
    },

    /** Só a versão mais recente de cada documento (chave_doc). */
    vigentes(lista) {
      const mapa = new Map();
      (lista || []).forEach((d) => {
        const atual = mapa.get(d.chave_doc);
        if (!atual || Number(d.versao) > Number(atual.versao)) mapa.set(d.chave_doc, d);
      });
      return Array.from(mapa.values());
    },
    docsDaPasta(pid) { return (this.state.docs || []).filter((d) => d.pasta === pid); },

    /* ---------- navegação ---------- */
    selecionar(id) {
      this.state.selId = String(id);
      this.state.pasta = "";
      this.state.historico = "";
      this.state.form = null;
      this.render();
      this.carregarDocs();
    },
    setAba(aba) { this.state.aba = aba; this.state.form = null; this.render(); },
    abrirPasta(pid) { this.state.pasta = pid; this.state.historico = ""; this.state.form = null; this.render(); },
    verHistorico(chave) { this.state.historico = this.state.historico === chave ? "" : chave; this.render(); },
    link(d, baixar) {
      return "/arquivo?p=" + encodeURIComponent(d.arquivo_path) + (baixar ? "&download=1" : "");
    },

    /* ---------- publicação ---------- */
    abrirForm(pid, chaveBase) {
      const pasta = this.pasta(pid);
      if (!pasta || !this.podePublicar(pasta.area)) return;
      const base = chaveBase ? this.vigentes(this.state.docs).find((d) => d.chave_doc === chaveBase) : null;
      this.state.form = base
        ? { pasta: pid, novaVersao: true, chave: base.chave_doc, documento: base.documento, outro: "", competencia: base.competencia || "",
          visibilidade: base.visibilidade, socioId: base.socio_id || "", observacao: "" }
        : { pasta: pid, novaVersao: false, documento: pasta.docs[0], outro: "", competencia: pasta.mensal ? this.mesAtual() : "",
          visibilidade: (pasta.individuais || []).includes(pasta.docs[0]) ? "individual" : "comum", socioId: "", observacao: "" };
      this.render();
    },
    fecharForm() { this.state.form = null; this.render(); },
    lerForm() {
      const f = this.state.form;
      if (!f) return null;
      const v = (id) => { const el = document.getElementById(id); return el ? el.value : ""; };
      if (!f.novaVersao) {
        f.documento = v("pp2-f-doc") || f.documento;
        f.outro = v("pp2-f-outro");
        f.competencia = v("pp2-f-comp");
        const vis = document.querySelector('input[name="pp2-f-vis"]:checked');
        f.visibilidade = vis ? vis.value : f.visibilidade;
        f.socioId = v("pp2-f-socio");
      }
      f.observacao = v("pp2-f-obs");
      return f;
    },
    mudouForm() {
      const f = this.lerForm();
      if (!f) return;
      const pasta = this.pasta(f.pasta);
      // Documento individual por natureza (ex.: memória de cálculo do repasse) já vem marcado como individual.
      if (pasta && (pasta.individuais || []).includes(f.documento) && f.visibilidade !== "individual" && !f._visTocada) f.visibilidade = "individual";
      this.render();
    },
    tocarVisibilidade() { const f = this.lerForm(); if (f) f._visTocada = true; this.render(); },

    /** Monta a chave do documento, o nome do arquivo e o caminho no bucket. */
    montar(p, f, versao) {
      const pasta = this.pasta(f.pasta);
      const documento = f.documento === "__outro__" ? String(f.outro || "").trim() : f.documento;
      const socio = f.visibilidade === "individual" ? this.pessoas(p).find((s) => s.id === String(f.socioId)) : null;
      const comp = String(f.competencia || "").trim();
      const chave = f.novaVersao && f.chave
        ? f.chave
        : [p.id, pasta.id, this.slug(documento), comp, socio ? socio.id : ""].join("|");
      // Padrão do manual: AAAA-MM_Empreendimento_PrestacaoContas_vNN.pdf para o resumo mensal da prestação.
      const rotuloArq = /^resumo mensal da presta/i.test(this.norm(documento)) ? "PrestacaoContas" : this.compacto(documento);
      const partes = [comp || this.mesAtual(), this.compacto(p.nome), rotuloArq];
      if (socio) partes.push(this.compacto(socio.nome).slice(0, 40));
      const nome = partes.join("_") + "_v" + String(versao).padStart(2, "0") + ".pdf";
      return { pasta, documento, socio, comp, chave, nome, caminho: "portal-parceiro/" + p.id + "/" + pasta.id + "/" + nome };
    },
    async proximaVersao(chave) {
      const r = await window.sb.from(TABELA).select("versao").eq("chave_doc", chave).order("versao", { ascending: false }).limit(1);
      if (r.error) throw r.error;
      return ((r.data && r.data[0] && Number(r.data[0].versao)) || 0) + 1;
    },
    /** Sobe o PDF e grava a versão seguinte (nada é apagado nem substituído). Usado também pela Prestação de contas. */
    async gravarArquivo(p, f, arquivo) {
      const pasta = this.pasta(f.pasta);
      const fx = window.firebaseCollections, st = window.firebaseStorage;
      if (!fx || !fx.ref || !fx.uploadBytes || !st) throw new Error("Armazenamento de arquivos indisponível. Recarregue a página.");
      let tentativa = 0, gravado = null;
      while (!gravado && tentativa < 2) {
        tentativa++;
        const chaveTmp = this.montar(p, f, 1).chave;
        const versao = await this.proximaVersao(chaveTmp);
        const m = this.montar(p, f, versao);
        await fx.uploadBytes(fx.ref(st, m.caminho), arquivo, { contentType: "application/pdf" });
        const linha = {
          id: m.chave + "|v" + versao, parceria_id: p.id, pasta: pasta.id, area: pasta.area, documento: m.documento,
          competencia: m.comp || null, versao, chave_doc: m.chave, visibilidade: m.socio ? "individual" : "comum",
          socio_id: m.socio ? m.socio.id : null, socio_nome: m.socio ? m.socio.nome : null,
          arquivo_nome: m.nome, arquivo_path: m.caminho, tamanho: arquivo.size || null,
          publicado_por: this.usuario() || null, observacao: String(f.observacao || "").trim() || null,
          extra: Object.assign({ original: arquivo.name || m.nome, empresa: p.companyName || "" }, f.extra || {})
        };
        const r = await window.sb.from(TABELA).insert(linha);
        if (r.error) {
          // Outra pessoa publicou a mesma versão ao mesmo tempo: tenta a próxima.
          if (String(r.error.code) === "23505" && tentativa < 2) continue;
          throw r.error;
        }
        gravado = linha;
      }
      return gravado;
    },
    /** Parceria/sociedade da empresa (company_id), no formato da tela. */
    async parceriaDaEmpresa(companyId) {
      if (!window.sb) throw new Error("Banco indisponível. Recarregue a página.");
      const r = await window.sb.from("parcerias").select("id,company_id,company_name,partner_name,kind,socios,obras").eq("company_id", companyId);
      if (r.error) throw r.error;
      return (r.data || []).map((x) => ({ id: String(x.id), companyId: x.company_id, companyName: x.company_name || "", nome: x.partner_name || "(sem nome)",
        kind: x.kind || "parceria", socios: x.socios || [], obras: x.obras || [] }));
    },
    async publicar() {
      if (this.state.enviando) return;
      const p = this.atual();
      const f = this.lerForm();
      if (!p || !f) return;
      const pasta = this.pasta(f.pasta);
      if (!this.podePublicar(pasta.area)) return alert("Você não tem permissão para publicar na pasta " + pasta.id + ".");
      const input = document.getElementById("pp2-f-arquivo");
      const arquivo = input && input.files && input.files[0];
      if (!arquivo) return alert("Escolha o arquivo PDF.");
      if (!/\.pdf$/i.test(arquivo.name) && arquivo.type !== "application/pdf") return alert("Ao parceiro vai somente PDF.");
      if (f.documento === "__outro__" && !String(f.outro || "").trim()) return alert("Informe o nome do documento.");
      if (f.competencia && !/^\d{4}-\d{2}$/.test(f.competencia)) return alert("Competência inválida. Use mês e ano.");
      if (pasta.mensal && !f.competencia) return alert("Informe a competência (mês e ano) deste documento.");
      if (f.visibilidade === "individual" && !f.socioId) return alert("Escolha de quem é este documento individual.");
      this.state.enviando = true;
      this.render();
      try {
        const gravado = await this.gravarArquivo(p, f, arquivo);
        this.state.form = null;
        this.state.enviando = false;
        await this.carregarDocs(true);
        alert("Publicado: " + gravado.arquivo_nome + ".\nO aviso ao parceiro por e-mail entra na próxima etapa do portal.");
      } catch (e) {
        this.state.enviando = false;
        this.render();
        const msg = (e && e.message) || String(e);
        alert(/row-level security|permission/i.test(msg)
          ? "O banco recusou a publicação: seu perfil não pode publicar na pasta " + pasta.id + "."
          : "Não consegui publicar. " + msg);
      }
    },

    /* ---------- tela ---------- */
    render() {
      const root = document.getElementById("portal-parceiro-root");
      if (!root) return;
      const st = this.state;
      if (st.carregando && !st.carregado) {
        root.innerHTML = `<div class="crm-card" style="padding:24px;color:#64748b;">Carregando parceiros e sócios…</div>`;
        return;
      }
      if (st.erro) {
        root.innerHTML = `<div class="crm-card" style="padding:24px;color:#b91c1c;">${this.esc(st.erro)}
          <div style="margin-top:10px;"><button class="btn btn-secondary" onclick="PortalParceiroApp.carregar()">Tentar de novo</button></div></div>`;
        return;
      }
      const p = this.atual();
      // O formulário é redesenhado ao trocar campos: o arquivo já escolhido é mantido.
      const arqAntes = document.getElementById("pp2-f-arquivo");
      const arquivos = arqAntes && arqAntes.files && arqAntes.files.length ? arqAntes.files : null;
      root.innerHTML = `<div class="pp2-tela"><div class="pp2-shell">
        <div class="pp2-lado">
          <div class="pp2-lado-topo">
            <div class="pp2-lado-tit">Parceiros e sócios</div>
            <div class="pp2-busca"><i data-lucide="search"></i>
              <input id="pp2-busca" placeholder="Buscar parceiro ou empresa" value="${this.esc(st.busca)}"
                oninput="PortalParceiroApp.state.busca=this.value;PortalParceiroApp.pintarLista()"></div>
          </div>
          <div id="pp2-lista">${this.listaHtml()}</div>
        </div>
        <div class="pp2-detalhe">${p ? this.detalheHtml(p) : `<div class="crm-card" style="padding:30px;color:#64748b;">Nenhuma parceria cadastrada. Cadastre em Parceiros e sócios › Gestão interna › Configurações.</div>`}</div>
      </div></div>${st.form && p ? this.formHtml(p) : ""}`;
      if (arquivos) { const novo = document.getElementById("pp2-f-arquivo"); if (novo) { try { novo.files = arquivos; } catch (e) {} } }
      // 15/12/2026: aba Painel do parceiro (o mesmo painel do app), desenhada por js/parceiros/portal-painel.js.
      const host = document.getElementById("ppn-host");
      if (host && p && window.PortalPainelApp) window.PortalPainelApp.render(host, p.id);
      if (window.lucide) lucide.createIcons();
    },
    pintarLista() {
      const el = document.getElementById("pp2-lista");
      if (el) el.innerHTML = this.listaHtml();
      if (window.lucide) lucide.createIcons();
    },
    listaHtml() {
      const q = this.norm(this.state.busca);
      const grupos = { parceria: [], sociedade: [], mista: [] };
      this.state.parcerias.forEach((p) => {
        if (q && !this.norm(p.nome + " " + p.companyName + " " + p.companyId).includes(q)) return;
        (grupos[p.kind] || grupos.parceria).push(p);
      });
      const nomes = { parceria: "Parcerias", sociedade: "Sociedades", mista: "Mistas" };
      const html = ["parceria", "sociedade", "mista"].filter((k) => grupos[k].length).map((k) =>
        `<div class="pp2-grupo">${nomes[k]} <span>${grupos[k].length}</span></div>` + grupos[k].map((p) => {
          const on = String(p.id) === String(this.state.selId);
          const n = this.pessoas(p).length;
          return `<button type="button" class="pp2-item${on ? " is-on" : ""}" onclick="PortalParceiroApp.selecionar('${this.esc(p.id)}')">
            <span class="pp2-item-nome">${this.esc(p.nome)}</span>
            <span class="pp2-item-meta">${this.esc(p.companyName || ("Empresa " + p.companyId))} · ${n} ${n === 1 ? "pessoa" : "pessoas"}</span>
          </button>`;
        }).join("")).join("");
      return html || `<div class="pp2-vazio">Nada encontrado.</div>`;
    },
    detalheHtml(p) {
      const st = this.state;
      const aba = (id, label, icone, prox) => `<button type="button" class="ml-tab${st.aba === id ? " is-active" : ""}" onclick="PortalParceiroApp.setAba('${id}')"><i data-lucide="${icone}"></i> ${label}${prox ? ` <span class="pp2-prox">próxima etapa</span>` : ""}</button>`;
      let corpo = "";
      if (st.aba === "painel") corpo = window.PortalPainelApp ? `<div id="ppn-host"></div>` : `<div class="crm-card" style="padding:20px;color:#64748b;">Painel indisponível. Recarregue a página.</div>`;
      else if (st.aba === "usuarios") corpo = this.usuariosHtml(p);
      else if (st.aba === "acessos") corpo = this.acessosHtml(p);
      else corpo = st.pasta ? this.pastaHtml(p, this.pasta(st.pasta)) : this.bibliotecaHtml(p);
      return `<div class="pp2-cab">
          <div>
            <div class="pp2-cab-emp">Empresa ${this.esc(p.companyId)} · ${this.esc(p.companyName)}</div>
            <div class="pp2-cab-nome">${this.esc(p.nome)}</div>
            <div class="pp2-cab-meta"><span class="pp2-tag">${this.tipoLabel(p.kind)}</span> ${this.pessoas(p).length} pessoas com acesso previsto · ${(p.obras || []).length} obras</div>
          </div>
          <div class="pp2-aviso-int"><i data-lucide="lock"></i> Uso interno. O parceiro ainda não acessa.</div>
        </div>
        <div class="ml-tabs" role="tablist" style="margin-bottom:14px;">
          ${aba("painel", "Painel do parceiro", "layout-dashboard")}
          ${aba("biblioteca", "Biblioteca", "library")}
          ${aba("usuarios", "Parceiros e usuários", "users", true)}
          ${aba("acessos", "Acessos", "activity", true)}
        </div>
        ${corpo}`;
    },
    bibliotecaHtml(p) {
      const st = this.state;
      if (st.docsCarregando && st.docsDe !== p.id) return `<div class="crm-card" style="padding:20px;color:#64748b;">Carregando a biblioteca…</div>`;
      const vig = this.vigentes(st.docs);
      const cards = PASTAS.map((pa) => {
        const docs = vig.filter((d) => d.pasta === pa.id);
        const feitos = pa.docs.filter((nome) => docs.some((d) => d.documento === nome)).length;
        const ultimo = docs.slice().sort((a, b) => String(b.publicado_em).localeCompare(String(a.publicado_em)))[0];
        const pode = this.podePublicar(pa.area);
        return `<button type="button" class="pp2-pasta" onclick="PortalParceiroApp.abrirPasta('${pa.id}')">
          <span class="pp2-pasta-topo"><span class="pp2-pasta-ico"><i data-lucide="${pa.icone}"></i></span><span class="pp2-pasta-n">${pa.id}</span></span>
          <span class="pp2-pasta-nome">${this.esc(pa.nome)}</span>
          <span class="pp2-pasta-area">${this.esc(pa.areaNome)}${pode ? ` · <b>você publica</b>` : ""}</span>
          <span class="pp2-barra"><span style="width:${Math.round(feitos / pa.docs.length * 100)}%"></span></span>
          <span class="pp2-pasta-rodape">${docs.length} ${docs.length === 1 ? "documento" : "documentos"} · ${feitos}/${pa.docs.length} do checklist${ultimo ? " · último " + this.esc(this.dataBr(ultimo.publicado_em).split(" ")[0]) : ""}</span>
        </button>`;
      }).join("");
      return `<p class="pp2-intro">As mesmas sete pastas para todos os parceiros e sócios. Ao parceiro vai somente PDF; correção sai como nova versão e a anterior fica no histórico.</p>
        <div class="pp2-pastas">${cards}</div>`;
    },
    pastaHtml(p, pa) {
      const st = this.state;
      const todos = this.docsDaPasta(pa.id);
      const vig = this.vigentes(todos).sort((a, b) =>
        String(b.competencia || "").localeCompare(String(a.competencia || "")) || String(b.publicado_em).localeCompare(String(a.publicado_em)));
      const pode = this.podePublicar(pa.area);
      const check = pa.docs.map((nome) => {
        const ok = vig.some((d) => d.documento === nome);
        return `<span class="pp2-check${ok ? " is-ok" : ""}">${ok ? "✓" : "○"} ${this.esc(nome)}</span>`;
      }).join("");
      const linha = (d) => {
        const hist = todos.filter((x) => x.chave_doc === d.chave_doc && x.id !== d.id).sort((a, b) => b.versao - a.versao);
        const aberto = st.historico === d.chave_doc;
        return `<tr>
            <td><strong>${this.esc(d.documento)}</strong><span class="pp2-arq">${this.esc(d.arquivo_nome)}</span>${d.observacao ? `<span class="pp2-arq">${this.esc(d.observacao)}</span>` : ""}</td>
            <td>${this.esc(this.mesBr(d.competencia) || "—")}</td>
            <td><span class="pp2-tag">v${String(d.versao).padStart(2, "0")}</span></td>
            <td>${d.visibilidade === "individual" ? `<span class="pp2-tag is-ind">Individual</span> ${this.esc(d.socio_nome || "")}` : `<span class="pp2-tag">Comum</span>`}</td>
            <td><span class="pp2-arq" style="margin:0">${this.esc(d.publicado_por || "—")}</span><span class="pp2-arq">${this.esc(this.dataBr(d.publicado_em))}</span></td>
            <td class="pp2-acoes">
              <a class="btn btn-outline" href="${this.link(d)}" target="_blank" rel="noopener" title="Abrir"><i data-lucide="eye"></i></a>
              <a class="btn btn-outline" href="${this.link(d, true)}" title="Baixar"><i data-lucide="download"></i></a>
              ${pode ? `<button type="button" class="btn btn-outline" title="Publicar uma nova versão deste documento" onclick="PortalParceiroApp.abrirForm('${pa.id}','${this.esc(d.chave_doc)}')"><i data-lucide="file-up"></i></button>` : ""}
              ${hist.length ? `<button type="button" class="btn btn-outline" title="Versões anteriores" onclick="PortalParceiroApp.verHistorico('${this.esc(d.chave_doc)}')"><i data-lucide="history"></i> ${hist.length}</button>` : ""}
            </td>
          </tr>${aberto ? hist.map((h) => `<tr class="pp2-hist">
            <td colspan="2"><span class="pp2-arq" style="margin:0">Histórico · ${this.esc(h.arquivo_nome)}</span></td>
            <td><span class="pp2-tag">v${String(h.versao).padStart(2, "0")}</span></td>
            <td colspan="2"><span class="pp2-arq" style="margin:0">${this.esc(h.publicado_por || "")} · ${this.esc(this.dataBr(h.publicado_em))}</span></td>
            <td class="pp2-acoes"><a class="btn btn-outline" href="${this.link(h)}" target="_blank" rel="noopener" title="Abrir"><i data-lucide="eye"></i></a></td>
          </tr>`).join("") : ""}`;
      };
      let corpo = "";
      if (!vig.length) {
        corpo = `<tr><td colspan="6" class="pp2-vazio">Nenhum documento nesta pasta ainda.</td></tr>`;
      } else if (pa.mensal) {
        const porMes = new Map();
        vig.forEach((d) => { const k = d.competencia || ""; if (!porMes.has(k)) porMes.set(k, []); porMes.get(k).push(d); });
        corpo = Array.from(porMes.entries()).map(([k, lista]) =>
          `<tr class="pp2-mes"><td colspan="6">${k ? this.esc(this.mesBr(k)) : "Sem competência"}</td></tr>` + lista.map(linha).join("")).join("");
      } else {
        corpo = vig.map(linha).join("");
      }
      return `<div class="crm-card pp2-pasta-det">
        <div class="pp2-pasta-cab">
          <button type="button" class="btn btn-secondary" onclick="PortalParceiroApp.abrirPasta('')"><i data-lucide="arrow-left"></i> Pastas</button>
          <div style="flex:1;min-width:200px;">
            <div class="pp2-pasta-tit">${pa.id} · ${this.esc(pa.nome)}</div>
            <div class="pp2-pasta-sub">Publica: ${this.esc(pa.areaNome)} · ${this.esc(pa.quando)}</div>
          </div>
          ${pode ? `<button type="button" class="btn btn-primary" onclick="PortalParceiroApp.abrirForm('${pa.id}')"><i data-lucide="upload"></i> Publicar documento</button>`
            : `<span class="pp2-sem-perm">Só a área ${this.esc(pa.areaNome)} publica aqui.</span>`}
        </div>
        <div class="pp2-checks"><span class="pp2-checks-tit">Documentos esperados</span>${check}</div>
        <div class="pp2-tabela-wrap"><table class="pp2-tabela">
          <thead><tr><th>Documento</th><th>Competência</th><th>Versão</th><th>Para quem</th><th>Publicado</th><th></th></tr></thead>
          <tbody>${corpo}</tbody>
        </table></div>
      </div>`;
    },
    formHtml(p) {
      const f = this.state.form;
      const pa = this.pasta(f.pasta);
      const pessoas = this.pessoas(p);
      const prev = this.montar(p, f, "NN");
      const opts = pa.docs.map((d) => `<option value="${this.esc(d)}"${f.documento === d ? " selected" : ""}>${this.esc(d)}</option>`).join("")
        + `<option value="__outro__"${f.documento === "__outro__" ? " selected" : ""}>Outro documento…</option>`;
      return `<div class="pp2-modal-fundo" onclick="if(event.target===this)PortalParceiroApp.fecharForm()">
        <div class="pp2-modal">
          <div class="pp2-modal-cab"><strong>${f.novaVersao ? "Nova versão" : "Publicar documento"} · pasta ${pa.id}</strong>
            <button type="button" class="btn btn-fechar" onclick="PortalParceiroApp.fecharForm()">Fechar</button></div>
          <div class="pp2-modal-corpo">
            <div class="pp2-campo"><span>Parceiro</span><b>${this.esc(p.nome)}</b></div>
            ${f.novaVersao ? `<div class="pp2-campo"><span>Documento</span><b>${this.esc(f.documento)}${f.competencia ? " · " + this.esc(this.mesBr(f.competencia)) : ""}${f.socioId ? " · " + this.esc((pessoas.find((s) => s.id === f.socioId) || {}).nome || "") : ""}</b></div>` : `
            <label class="pp2-campo"><span>Documento</span><select id="pp2-f-doc" onchange="PortalParceiroApp.mudouForm()">${opts}</select></label>
            ${f.documento === "__outro__" ? `<label class="pp2-campo"><span>Nome do documento</span><input id="pp2-f-outro" value="${this.esc(f.outro)}" oninput="PortalParceiroApp.lerForm()" placeholder="Ex.: Certidão de diretrizes"></label>` : ""}
            <label class="pp2-campo"><span>Competência${pa.mensal ? "" : " (opcional)"}</span><input id="pp2-f-comp" type="month" value="${this.esc(f.competencia)}" onchange="PortalParceiroApp.mudouForm()"></label>
            <div class="pp2-campo"><span>Para quem</span>
              <div class="pp2-vis">
                <label><input type="radio" name="pp2-f-vis" value="comum" ${f.visibilidade !== "individual" ? "checked" : ""} onchange="PortalParceiroApp.tocarVisibilidade()"> Comum a todos do empreendimento</label>
                <label><input type="radio" name="pp2-f-vis" value="individual" ${f.visibilidade === "individual" ? "checked" : ""} onchange="PortalParceiroApp.tocarVisibilidade()"> Individual</label>
              </div>
            </div>
            ${f.visibilidade === "individual" ? `<label class="pp2-campo"><span>De quem</span><select id="pp2-f-socio" onchange="PortalParceiroApp.mudouForm()">
              <option value="">Escolha…</option>${pessoas.map((s) => `<option value="${this.esc(s.id)}"${f.socioId === s.id ? " selected" : ""}>${this.esc(s.nome)}</option>`).join("")}</select></label>` : ""}`}
            <label class="pp2-campo"><span>Arquivo (PDF)</span><input id="pp2-f-arquivo" type="file" accept="application/pdf,.pdf"></label>
            <label class="pp2-campo"><span>Observação (opcional)</span><input id="pp2-f-obs" value="${this.esc(f.observacao)}" placeholder="Ex.: corrige o valor do repasse"></label>
            <div class="pp2-nome">Nome no portal: <code>${this.esc(prev.nome)}</code></div>
          </div>
          <div class="pp2-modal-rod">
            <button type="button" class="btn btn-outline" onclick="PortalParceiroApp.fecharForm()">Cancelar</button>
            <button type="button" class="btn btn-primary" ${this.state.enviando ? "disabled" : ""} onclick="PortalParceiroApp.publicar()">${this.state.enviando ? "Publicando…" : "Publicar"}</button>
          </div>
        </div>
      </div>`;
    },
    usuariosHtml(p) {
      const pessoas = this.pessoas(p);
      return `<div class="crm-card" style="padding:16px;">
        <h3 style="margin:0 0 4px;font-size:0.95rem;color:var(--color-primary);">Parceiros e usuários</h3>
        <p class="pp2-intro" style="margin:0 0 12px;">Na próxima etapa cada pessoa terá o próprio login (e-mail ou CPF, senha e código no celular), liberado só para este empreendimento. Estas são as pessoas cadastradas na prestação de contas:</p>
        <div class="pp2-tabela-wrap"><table class="pp2-tabela"><thead><tr><th>Pessoa</th><th>Papel</th><th>E-mail</th><th>Celular</th><th>Acesso</th></tr></thead><tbody>
        ${pessoas.map((s) => `<tr><td><strong>${this.esc(s.nome)}</strong><span class="pp2-arq">Credor ${this.esc(s.id)}${s.doc ? " · " + this.esc(s.doc) : ""}</span></td>
          <td>${this.esc(s.papel === "terrenista" ? "Terrenista" : (s.papel === "empreendedor" ? "Empreendedor" : (p.kind === "sociedade" ? "Sócio" : "Parceiro")))}</td>
          <td><span class="pp2-falta">a cadastrar</span></td><td><span class="pp2-falta">a cadastrar</span></td><td><span class="pp2-tag">Próxima etapa</span></td></tr>`).join("")
          || `<tr><td colspan="5" class="pp2-vazio">Nenhuma pessoa na configuração desta prestação de contas.</td></tr>`}
        </tbody></table></div>
      </div>`;
    },
    acessosHtml() {
      return `<div class="crm-card" style="padding:24px;color:#64748b;line-height:1.5;">
        <h3 style="margin:0 0 6px;font-size:0.95rem;color:var(--color-primary);">Acessos</h3>
        Quando o parceiro tiver login, aqui aparecem os acessos, os códigos enviados e os documentos abertos e baixados, por pessoa e por empreendimento.
        O gerente de conta acompanha, e o administrador revê quem está sem acesso há mais de 12 meses.
      </div>`;
    }
  };

  window.PortalParceiroApp = App;
})();
