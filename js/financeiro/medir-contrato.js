/* Contas a Pagar > Título Via Medição > aba "Medir contrato".
   Mede um contrato de suprimentos no Sienge a partir dos documentos do fornecedor (NF, boleto, fatura):
   - lê os PDFs/XML no navegador (NotaFiscalCheck, BoletoCheck);
   - valor a medir = valor da NF. Se o boleto vier menor, a diferença é retenção que o Fiscal lança na validação;
   - vencimento = do boleto (linha digitável ou texto), senão o que a NF/fatura informa, senão digitado;
   - fornecedor pelo CNPJ (GET /creditors?cnpj=), contratos dele (GET /supply-contracts/all), obras e itens do contrato
     (GET /supply-contracts/buildings e /supply-contracts/items) e o que já foi medido (última medição, /measurements/items);
   - grava com POST /supply-contracts/measurements e anexa os documentos (POST /supply-contracts/measurements/attachments).
   Gravar exige o nível Editar da permissão Título Via Medição.
   22/12/2026:
   - a medição nasce autorizada só para quem tem o nível Editar de "Título Via Medição · autorizar medições";
     para os demais vai com makeUnauthorized (aguardando autorização do gestor);
   - cada medição lançada aqui fica registrada em configuracoes "medicoes_integra/<doc>_<contrato>_<obra>_<nº>"
     (valor da NF, nº da NF, forma de pagamento), usado no e-mail "NF para liberação" ao Fiscal (/api/titulo-medicao-email);
   - corrigir medição aguardando autorização: a tela carrega a medição (documentos, valor, vencimento) e, ao medir,
     reprova a antiga (PATCH /measurements/disapprove) e cria a nova. O Sienge não tem alteração nem exclusão de medição pela API. */
(function () {
  const MedirContratoApp = {
    st: null,
    contratosCache: null, // lista de todos os contratos (carregada uma vez por sessão)
    _seq: 0,

    novo() {
      return {
        arquivos: [], // { id, file, nome, tipo, lendo, erro, dados }
        cnpjFornecedor: "",
        cnpjTomador: "",
        credor: null, // { id, nome } | { erro }
        buscandoCredor: false,
        contratos: null,
        contratosErro: "",
        carregandoContratos: false,
        contratoKey: "",
        obras: null,
        obraId: "",
        itens: null,
        itensErro: "",
        carregandoItens: false,
        ultima: null, // última medição do contrato na obra
        itemKey: "",
        valor: "",
        valorOrigem: "",
        vencimento: "",
        vencOrigem: "",
        dataMedicao: this.hoje(),
        numeroNf: "",
        emissaoNf: "",
        valorBoleto: null,
        formaPagamento: "",
        formaEditada: false,
        substituir: null, // { documentId, contractNumber, buildingId, measurementNumber, reprovada } ao corrigir uma medição
        preferir: null, // { contratoKey, obraId } ao corrigir: escolhe o mesmo contrato e obra
        carregandoEdicao: "",
        gravando: false,
        resultado: null,
        erroGravar: ""
      };
    },

    hoje() {
      const d = new Date();
      return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
    },

    esc(v) {
      return String(v == null ? "" : v)
        .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    },

    digits(v) { return String(v == null ? "" : v).replace(/\D/g, ""); },

    num(v) {
      if (window.NotaFiscalCheck && typeof NotaFiscalCheck.num === "function") return NotaFiscalCheck.num(v);
      const n = Number(String(v || "").replace(/\./g, "").replace(",", "."));
      return Number.isFinite(n) ? n : null;
    },

    moeda(v) {
      const n = Number(v);
      if (v == null || v === "" || !Number.isFinite(n)) return "—";
      return n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
    },

    qtd(v) {
      const n = Number(v);
      return Number.isFinite(n) ? n.toLocaleString("pt-BR", { maximumFractionDigits: 4 }) : "—";
    },

    dataBr(v) {
      const m = String(v || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
      return m ? m[3] + "/" + m[2] + "/" + m[1] : "—";
    },

    isoDeBr(v) {
      const m = String(v || "").match(/(\d{2})\/(\d{2})\/(\d{4})/);
      return m ? m[3] + "-" + m[2] + "-" + m[1] : "";
    },

    docFmt(d) {
      d = this.digits(d);
      if (d.length === 14) return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");
      if (d.length === 11) return d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4");
      return d;
    },

    podeGravar() {
      return typeof window.hasCrmPerm !== "function" || window.hasCrmPerm("sub_fin_cp_titulo_medicao_editar") === true;
    },

    /* Medição já nasce autorizada (e pode autorizar as que aguardam): nível Editar de "Título Via Medição · autorizar medições". */
    podeAutorizar() {
      return typeof window.hasCrmPerm === "function" && window.hasCrmPerm("sub_fin_cp_titulo_medicao_autorizar_editar") === true;
    },

    FORMAS: ["Boleto", "PIX", "Transferência (TED)", "Débito em conta", "Outra"],

    chaveMedicao(k) {
      return [k.documentId, k.contractNumber, k.buildingId, k.measurementNumber].map((v) => String(v).replace(/[^\w-]/g, "")).join("_");
    },

    qsMedicao(k) {
      return "documentId=" + encodeURIComponent(k.documentId) + "&contractNumber=" + encodeURIComponent(k.contractNumber)
        + "&buildingId=" + encodeURIComponent(k.buildingId) + "&measurementNumber=" + encodeURIComponent(k.measurementNumber);
    },

    async patchJson(path, body) {
      const headers = { Accept: "application/json", "Content-Type": "application/json" };
      if (typeof window.getBasicAuthHeader === "function") headers.Authorization = window.getBasicAuthHeader();
      const res = await fetch(this.baseSienge() + path, { method: "PATCH", headers, body: JSON.stringify(body || {}) });
      if (!res.ok) throw new Error(await this.lerErro(res));
    },

    /* Configuração "Documentos que vão ao Fiscal" (config titulo_medicao_fiscal; tela em Título Via Medição › Configuração). */
    TIPOS_DOC: [["nf", "Nota fiscal"], ["fatura", "Fatura"], ["boleto", "Boleto"], ["outro", "Outros documentos"]],
    CONFIG_FISCAL_PADRAO: { vaiQuandoTiver: ["nf"], anexar: ["nf", "fatura", "boleto", "outro"] },

    async configFiscal(fresco) {
      if (this._cfgFiscal && !fresco) return this._cfgFiscal;
      let c = {};
      try {
        const snap = await DadosNucleo.lerConfig("titulo_medicao_fiscal", "config", { fresco: true });
        c = snap && snap.exists() ? (snap.data() || {}) : {};
      } catch (e) {}
      const ok = this.TIPOS_DOC.map(([t]) => t);
      const lista = (v, pad) => (Array.isArray(v) ? v.filter((t) => ok.includes(t)) : pad.slice());
      this._cfgFiscal = Object.assign({}, c, { vaiQuandoTiver: lista(c.vaiQuandoTiver, this.CONFIG_FISCAL_PADRAO.vaiQuandoTiver),
        anexar: lista(c.anexar, this.CONFIG_FISCAL_PADRAO.anexar) });
      return this._cfgFiscal;
    },

    vaiAoFiscal(cfg) {
      const tipos = this.st.arquivos.map((a) => a.tipo || "outro");
      return (cfg.vaiQuandoTiver || []).some((t) => tipos.includes(t));
    },

    rotulosTipos(lista) {
      const nomes = (lista || []).map((t) => (this.TIPOS_DOC.find((x) => x[0] === t) || [t, t])[1].toLowerCase());
      return nomes.length ? nomes.join(" ou ") : "nenhum documento marcado";
    },

    quem() {
      return window.currentUser || (window.AppState && AppState.currentUser && AppState.currentUser.name) || "";
    },

    /* Registro do Integra da medição (configuracoes medicoes_integra/<chave>): só acrescenta campos. */
    async gravarRegistro(k, campos) {
      if (!window.DadosNucleo || typeof DadosNucleo.gravarConfig !== "function") return false;
      try {
        await DadosNucleo.gravarConfig(this.chaveMedicao(k), Object.assign({
          documentId: k.documentId, contractNumber: String(k.contractNumber), buildingId: String(k.buildingId), measurementNumber: String(k.measurementNumber)
        }, campos), { merge: true }, "medicoes_integra");
        return true;
      } catch (e) { console.warn("[medir-contrato] registro", e); return false; }
    },

    async lerRegistro(k) {
      try {
        if (!window.DadosNucleo || typeof DadosNucleo.lerConfig !== "function") return null;
        const snap = await DadosNucleo.lerConfig(this.chaveMedicao(k), "medicoes_integra", { fresco: true });
        return snap && snap.exists() ? (snap.data() || {}) : null;
      } catch (e) { return null; }
    },

    /* E-mail "NF para liberação" ao Fiscal (ou teste para quem pediu). */
    async enviarEmailFiscal(k, teste) {
      // O login (X-Integra-Token) entra sozinho nas chamadas /api (app.js).
      const res = await fetch("/api/titulo-medicao-email", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(Object.assign({}, k, { teste: !!teste })) });
      let j = {};
      try { j = await res.json(); } catch (e) {}
      if (!res.ok) throw new Error(j.error || ("HTTP " + res.status));
      return j;
    },

    async get(path, tentativas) {
      if (typeof window.siengeFetchWithRetry !== "function") throw new Error("Conexão com o Sienge não carregada.");
      return window.siengeFetchWithRetry(path, tentativas || 2);
    },

    baseSienge() {
      return ((window.SIENGE_CONFIG && window.SIENGE_CONFIG.baseUrl) || "/api/sienge-proxy").replace(/\/$/, "");
    },

    async lerErro(res) {
      let det = "";
      try {
        const j = await res.json();
        det = (Array.isArray(j.userMessage) && j.userMessage.join(" ")) || j.clientMessage || j.developerMessage || j.message || j.error || "";
        if (!det && Array.isArray(j.errors)) det = j.errors.map((e) => e.message).join(" ");
      } catch (e) {}
      return det || ("HTTP " + res.status);
    },

    async postJson(path, body) {
      const headers = { Accept: "application/json", "Content-Type": "application/json" };
      if (typeof window.getBasicAuthHeader === "function") headers.Authorization = window.getBasicAuthHeader();
      const res = await fetch(this.baseSienge() + path, { method: "POST", headers, body: JSON.stringify(body) });
      if (!res.ok) throw new Error(await this.lerErro(res));
      try { return await res.json(); } catch (e) { return {}; }
    },

    async postArquivo(path, file) {
      const fd = new FormData();
      const nome = String(file.name || "documento.pdf");
      fd.append("file", file, nome.length > 100 ? nome.slice(-100) : nome);
      const headers = { Accept: "application/json" };
      if (typeof window.getBasicAuthHeader === "function") headers.Authorization = window.getBasicAuthHeader();
      const res = await fetch(this.baseSienge() + path, { method: "POST", headers, body: fd });
      if (!res.ok) throw new Error(await this.lerErro(res));
    },

    /* ---------- Leitura dos documentos ---------- */

    async adicionarArquivos(lista) {
      const s = this.st;
      s.resultado = null;
      s.erroGravar = "";
      Array.from(lista || []).forEach((file) => {
        s.arquivos.push({ id: "a" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), file, nome: file.name, tipo: "", lendo: true, erro: "", dados: null });
      });
      this.render();
      for (const a of s.arquivos.filter((x) => x.lendo)) {
        try {
          a.dados = await this.lerArquivo(a.file);
          a.tipo = a.dados.tipo;
        } catch (e) {
          a.erro = (e && e.message) || "não consegui ler o arquivo";
          a.tipo = a.tipo || "outro";
        }
        a.lendo = false;
        this.render();
      }
      this.consolidar();
    },

    async lerArquivo(file) {
      const nome = String(file.name || "").toLowerCase();
      const buf = await file.arrayBuffer();
      const inicio = new TextDecoder("latin1").decode(new Uint8Array(buf.slice(0, 64))).trim();
      if (/\.xml$/.test(nome) || /^<\?xml|^</.test(inicio)) {
        const xml = new TextDecoder("utf-8").decode(new Uint8Array(buf));
        const n = window.NotaFiscalCheck ? NotaFiscalCheck.lerXml(xml) : null;
        if (!n) throw new Error("XML sem nota fiscal reconhecida");
        const emissao = (xml.match(/<(?:\w+:)?(?:dhEmi|dEmi|DataEmissao|dhProc)>(\d{4}-\d{2}-\d{2})/) || [])[1] || "";
        return {
          tipo: "nf",
          valor: n.valorServico || n.liquido || null,
          numero: n.numero || "",
          retencoes: this.retencoesXml(xml),
          emissao,
          cnpjFornecedor: n.cnpjPrestador || "",
          cnpjTomador: n.cnpjTomador || "",
          vencimento: ""
        };
      }
      if (!/^%PDF/.test(inicio)) throw new Error("só leio PDF ou XML; o arquivo vai como anexo e os dados podem ser digitados");
      if (!window.NotaFiscalCheck) throw new Error("leitor de nota fiscal indisponível");
      const itens = await NotaFiscalCheck.itensDoPdf(buf);
      const texto = NotaFiscalCheck.textoPdf(itens);
      if (!texto.trim()) throw new Error("PDF sem texto (imagem digitalizada): informe os dados à mão");
      const tipo = this.tipoDoTexto(texto);
      if (tipo === "boleto") return this.lerBoleto(texto, itens);
      if (tipo === "nf") return this.lerNf(itens, texto);
      return this.lerFatura(texto, itens);
    },

    tipoDoTexto(t) {
      const temLinha = window.BoletoCheck && BoletoCheck.codigosNoTexto(t).some((c) => c.length === 47 || c.length === 44 && c[0] !== "8");
      const pareceBoleto = /nosso n[uú]mero/i.test(t) && /benefici[aá]rio|cedente/i.test(t) && /vencimento/i.test(t);
      if (temLinha || pareceBoleto) return "boleto";
      if (/nfs-?e|danfe|danfse|nota fiscal (eletr[oô]nica|de servi[cç])|chave de acesso/i.test(t)) return "nf";
      return "fatura";
    },

    /* Linha digitável (47) ou código de barras (44): fator de vencimento e valor. */
    lerLinha(texto) {
      if (!window.BoletoCheck) return null;
      for (const c of BoletoCheck.codigosNoTexto(texto)) {
        let fator = "";
        let valor = "";
        if (c.length === 47) { fator = c.slice(33, 37); valor = c.slice(37, 47); }
        else if (c.length === 44 && c[0] !== "8") { fator = c.slice(5, 9); valor = c.slice(9, 19); }
        else continue;
        const venc = Number(fator) ? BoletoCheck.dataDoFator(fator, this.hoje()) : "";
        return { vencimento: venc, valor: Number(valor) / 100 };
      }
      return null;
    },

    /* Data impressa embaixo do rótulo, na mesma coluna (boleto e DANFSe usam caixas com o rótulo em cima). */
    dataAbaixo(itens, rotulo) {
      const re = new RegExp("^(?:" + rotulo + ")", "i");
      let melhor = null;
      (itens || []).forEach((r) => {
        const txt = String(r.s || "").replace(/\s+/g, " ").trim();
        if (txt.length > 70 || !re.test(txt)) return;
        (itens || []).forEach((v) => {
          const m = String(v.s || "").match(/(\d{2}\/\d{2}\/\d{4})/);
          if (!m) return;
          const dy = v.y - r.y;
          if (dy < 2 || dy > 40) return;
          const xIni = r.x - 15;
          const xFim = r.x + Math.max(r.w || 0, 80) + 15;
          const xv = v.x + (v.w || 0);
          if (xv < xIni || v.x > xFim) return;
          const d = dy + Math.abs(v.x - r.x) * 0.1;
          if (!melhor || d < melhor.d) melhor = { d, iso: this.isoDeBr(m[1]) };
        });
      });
      return melhor ? melhor.iso : "";
    },

    dataPerto(texto, rotulo) {
      const t = String(texto || "");
      const depois = t.match(new RegExp("(?:" + rotulo + ")[^\\d]{0,40}(\\d{2}/\\d{2}/\\d{4})", "i"));
      if (depois) return this.isoDeBr(depois[1]);
      const antes = t.match(new RegExp("(\\d{2}/\\d{2}/\\d{4})\\s*\\n?\\s*(?:" + rotulo + ")", "i"));
      return antes ? this.isoDeBr(antes[1]) : "";
    },

    lerBoleto(texto, itens) {
      const linha = this.lerLinha(texto);
      const partes = NotaFiscalCheck.partesBoleto(texto);
      // "Valor do documento" ou "(=) Valor documento" (Itaú).
      const valorTexto = NotaFiscalCheck.valorAposRotulo(texto, /valor (?:do )?documento/i);
      // Boleto emitido por intermediador (Pagar.me, Stone...): o fornecedor aparece como sacador/avalista.
      const sacador = NotaFiscalCheck.cnpjApos(texto, /sacador\s*\/?\s*avalista/i);
      // Número do documento do boleto (vira o nº do documento da medição quando não há NF), sem zeros à esquerda.
      const docBoleto = this.textoAbaixoRotulo(itens, "n(?:[uú]mero|[oº°]\\.?)\\s*(?:do\\s*)?documento\\s*$", /^[A-Z0-9][\w.\/-]{0,19}$/i)
        || (texto.match(/n(?:[uú]mero|[oº°]\.?)\s*(?:do\s*)?documento\s*:?\s*\n?\s*([A-Z0-9][\w.\/-]{0,19})/i) || [])[1] || "";
      const nf = (texto.match(/nota\s*fiscal\s*:?\s*0*(\d{1,12})/i) || [])[1] || String(docBoleto).replace(/^0+(?=\w)/, "");
      return {
        tipo: "boleto",
        valor: (linha && linha.valor) || valorTexto || null,
        vencimento: (linha && linha.vencimento) || this.dataAbaixo(itens, "data\\s*de\\s*vencimento|vencimento")
          || this.dataPerto(texto, "data\\s*de\\s*vencimento|vencimento"),
        cnpjFornecedor: sacador || partes.beneficiario || this.cnpjSemPontos(texto, partes.pagador) || "",
        cnpjBeneficiario: partes.beneficiario || this.cnpjSemPontos(texto, partes.pagador) || "",
        cnpjTomador: partes.pagador || "",
        numero: nf
      };
    },

    /* Texto logo abaixo do rótulo, na mesma coluna (caixas de boleto). "formato" filtra o valor aceito. */
    textoAbaixoRotulo(itens, rotulo, formato) {
      const re = new RegExp("^(?:" + rotulo + ")", "i");
      let melhor = null;
      (itens || []).forEach((r) => {
        const txt = String(r.s || "").replace(/\s+/g, " ").trim();
        if (txt.length > 40 || !re.test(txt)) return;
        (itens || []).forEach((v) => {
          const val = String(v.s || "").trim();
          if (!val || v === r || (formato && !formato.test(val))) return;
          const dy = v.y - r.y;
          if (dy < 2 || dy > 25) return;
          if (v.x + (v.w || 0) < r.x - 15 || v.x > r.x + Math.max(r.w || 0, 80) + 15) return;
          const d = dy + Math.abs(v.x - r.x) * 0.1;
          if (!melhor || d < melhor.d) melhor = { d, val };
        });
      });
      return melhor ? melhor.val : "";
    },

    /* CNPJ impresso sem pontuação ("CNPJ: 45793981000100"), comum no beneficiário de boleto do Itaú.
       Prefere o que vem logo depois de Beneficiário/Cedente; confere os dígitos e ignora o do pagador. */
    cnpjSemPontos(texto, pagador) {
      const t = String(texto || "");
      const valido = (c) => {
        if (!/^\d{14}$/.test(c) || /^(\d)\1+$/.test(c)) return false;
        const dv = (base) => { let soma = 0, peso = base.length - 7; for (const ch of base) { soma += Number(ch) * peso--; if (peso < 2) peso = 9; } const r = soma % 11; return r < 2 ? 0 : 11 - r; };
        return dv(c.slice(0, 12)) === Number(c[12]) && dv(c.slice(0, 13)) === Number(c[13]);
      };
      const serve = (c) => valido(c) && c !== this.digits(pagador);
      const perto = t.match(/(?:benefici[aá]rio|cedente)[\s\S]{0,300}?CNPJ\s*:?\s*(\d{14})(?!\d)/i);
      if (perto && serve(perto[1])) return perto[1];
      const re = /CNPJ\s*:?\s*(\d{14})(?!\d)/gi;
      let m;
      while ((m = re.exec(t))) if (serve(m[1])) return m[1];
      return "";
    },

    lerNf(itens, texto) {
      const n = NotaFiscalCheck.lerPdfItens(itens) || {};
      let valor = n.valorServico;
      if (!(valor > 0.004)) valor = NotaFiscalCheck.valorDeclarado(texto, /valor total da nota|valor total dos produtos|valor total da nfs-?e/i);
      if (!(valor > 0.004)) valor = n.liquido;
      const numero = n.numero || (texto.match(/n[uú]mero(?: da nfs-?e| da nota)?\s*:?\s*\n?\s*(\d{1,12})\b/i) || [])[1] || "";
      return {
        tipo: "nf",
        valor: valor > 0.004 ? valor : null,
        numero: String(numero || "").replace(/^0+(?=\d)/, ""),
        retencoes: this.retencoesComLeitor(this.retencoesPdf(itens, texto), n),
        emissao: this.dataAbaixo(itens, "data\\s*(?:e\\s*hora\\s*)?d[ae]\\s*emiss[aã]o(?:\\s*da\\s*nfs-?e)?$|data\\s*(?:e\\s*hora\\s*)?d[ae]\\s*emiss[aã]o\\s*$")
          || this.dataPerto(texto, "data\\s*(?:e\\s*hora\\s*)?d[ae]\\s*emiss[aã]o(?:\\s*da\\s*nfs-?e)?|emiss[aã]o"),
        cnpjFornecedor: n.cnpjPrestador || NotaFiscalCheck.cnpjApos(texto, /emitente|prestador/i) || "",
        cnpjTomador: n.cnpjTomador || NotaFiscalCheck.cnpjApos(texto, /tomador|destinat[aá]rio/i) || "",
        vencimento: this.dataPerto(texto, "venc(?:imento|to)\\.?:?")
      };
    },

    /* ---------- Retenções da NF (pré-preenchem a aba Fiscal › Consultar Liberações) ----------
       { iss, irrf, inss, pis, cofins, csll, csrf, outras, total, liquido, issRetido, issAliquota, fonte }.
       csrf = PIS/COFINS/CSLL retidos juntos (a DANFSe nacional só traz o total). null = não achou o campo. */
    RET_CAMPOS: ["iss", "irrf", "inss", "pis", "cofins", "csll", "csrf", "outras"],

    moedaTxt(v) {
      const t = String(v == null ? "" : v).trim();
      if (/^[-–—]$/.test(t)) return 0;
      const m = t.match(/(?:R\$\s*)?(-?\d{1,3}(?:\.\d{3})*,\d{2}|-?\d+,\d{2}|-?\d+(?:\.\d+)?)/);
      if (!m) return null;
      const n = /,/.test(m[1]) ? Number(m[1].replace(/\./g, "").replace(",", ".")) : Number(m[1]);
      return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
    },

    /* Valor (R$ ou "-") embaixo do rótulo, na mesma coluna; senão, logo depois do rótulo no texto. */
    valorAbaixo(itens, texto, rotulo) {
      const re = new RegExp("^(?:" + rotulo + ")", "i");
      let melhor = null;
      (itens || []).forEach((r) => {
        const txt = String(r.s || "").replace(/\s+/g, " ").trim();
        if (txt.length > 80 || !re.test(txt)) return;
        // Valor na mesma linha do rótulo ("ISS Retido: R$ 10,00").
        const resto = txt.replace(re, "");
        if (/R\$\s*[\d.,]+/.test(resto)) { const v = this.moedaTxt(resto); if (v != null) { melhor = { d: 0, v }; return; } }
        (itens || []).forEach((v) => {
          const sv = String(v.s || "").trim();
          if (!/^(?:R\$\s*-?[\d.]+,\d{2}|[-–—]|-?[\d.]+,\d{2})$/.test(sv)) return;
          const dy = v.y - r.y;
          if (dy < 2 || dy > 30) return;
          const xIni = r.x - 15;
          const xFim = r.x + Math.max(r.w || 0, 80) + 15;
          if (v.x + (v.w || 0) < xIni || v.x > xFim) return;
          const d = dy + Math.abs(v.x - r.x) * 0.1;
          if (!melhor || d < melhor.d) melhor = { d, v: this.moedaTxt(sv) };
        });
      });
      if (melhor) return melhor.v;
      const m = String(texto || "").match(new RegExp("(?:" + rotulo + ")[^\\n\\d–—-]{0,30}\\n?\\s*(R\\$\\s*-?[\\d.]+,\\d{2}|[-–—](?=\\s|$)|-?[\\d.]+,\\d{2})", "i"));
      return m ? this.moedaTxt(m[1]) : null;
    },

    retencoesPdf(itens, texto) {
      const t = String(texto || "");
      const r = { fonte: "pdf" };
      const v = (rot) => this.valorAbaixo(itens, t, rot);
      if (/danfse|documento auxiliar da nfs-?e/i.test(t)) {
        // DANFSe (NFS-e nacional).
        r.fonte = "DANFSe";
        r.irrf = v("IRRF");
        r.inss = v("Contribui[cç][aã]o Previdenci[aá]ria\\s*-\\s*Retida");
        r.csrf = v("Contribui[cç][oõ]es Sociais\\s*-\\s*Retidas");
        const ret = (t.match(/Reten[cç][aã]o do ISSQN\s*\n?\s*(N[aã]o Retido|Retido)/i) || [])[1] || "";
        r.issRetido = /^retido$/i.test(ret.trim());
        const issApurado = v("ISSQN Apurado");
        r.iss = r.issRetido ? (issApurado || 0) : 0;
        const aliq = (t.match(/Al[ií]quota Aplicada\s*\n?\s*([\d.,]+)\s*%/i) || [])[1];
        r.issAliquota = aliq ? Number(aliq.replace(",", ".")) : null;
        r.total = v("Total das Reten[cç][oõ]es");
        r.liquido = v("VALOR L[IÍ]QUIDO DA NFS-?e(?!\\s*\\+)");
      } else {
        // Outros modelos: só linhas que dizem "retido".
        r.iss = v("(?:Valor do )?ISS(?:QN)?\\s*Retido");
        r.irrf = v("(?:Valor do )?(?:IRRF|IR)\\s*(?:Retido)?\\s*(?:\\(R\\$\\))?\\s*:");
        r.inss = v("(?:Valor do )?INSS\\s*(?:Retido)?\\s*(?:\\(R\\$\\))?\\s*:");
        r.pis = v("(?:Valor do )?PIS\\s*Retido");
        r.cofins = v("(?:Valor do )?COFINS\\s*Retid[oa]");
        r.csll = v("(?:Valor da )?CSLL\\s*Retida");
        r.issRetido = r.iss > 0;
        r.total = v("Total (?:das|de) Reten[cç][oõ]es");
        r.liquido = v("Valor L[ií]quido");
      }
      return r;
    },

    retencoesXml(xml) {
      const tag = (nomes) => {
        for (const n of nomes) {
          const m = xml.match(new RegExp("<(?:\\w+:)?" + n + ">\\s*([\\d.]+)\\s*<", "i"));
          if (m) return Math.round(Number(m[1]) * 100) / 100;
        }
        return null;
      };
      const r = { fonte: "XML" };
      // NFS-e nacional (DPS): tpRetISSQN 2/3 = retido; tpRetPisCofins 1 = retidos.
      if (/<(?:\w+:)?infDPS|<(?:\w+:)?NFSe\b/i.test(xml)) {
        const tpIss = (xml.match(/<(?:\w+:)?tpRetISSQN>\s*(\d)/i) || [])[1];
        r.issRetido = tpIss === "2" || tpIss === "3";
        r.iss = r.issRetido ? (tag(["vISSQN"]) || 0) : 0;
        r.irrf = tag(["vRetIRRF"]);
        r.inss = tag(["vRetCP"]);
        r.csll = tag(["vRetCSLL"]);
        const tpPc = (xml.match(/<(?:\w+:)?tpRetPisCofins>\s*(\d)/i) || [])[1];
        r.pis = tpPc === "1" ? tag(["vPis"]) : 0;
        r.cofins = tpPc === "1" ? tag(["vCofins"]) : 0;
        r.total = tag(["vTotalRet"]);
        r.liquido = tag(["vLiq"]);
      } else {
        // ABRASF (prefeituras): IssRetido 1 = sim.
        r.issRetido = /<(?:\w+:)?IssRetido>\s*1\s*</i.test(xml);
        r.iss = r.issRetido ? (tag(["ValorIssRetido", "ValorIss"]) || 0) : 0;
        r.irrf = tag(["ValorIr"]);
        r.inss = tag(["ValorInss"]);
        r.pis = tag(["ValorPis"]);
        r.cofins = tag(["ValorCofins"]);
        r.csll = tag(["ValorCsll"]);
        r.outras = tag(["OutrasRetencoes"]);
        r.liquido = tag(["ValorLiquidoNfse"]);
      }
      return r;
    },

    /* O leitor da Conferência fiscal (NotaFiscalCheck.lerPdfItens) entende mais modelos de NF: o que ele achar vale. */
    retencoesComLeitor(r, n) {
      if (!n) return r;
      const out = Object.assign({}, r);
      ["irrf", "inss", "pis", "cofins", "csll", "csrf"].forEach((k) => { if (n[k] != null) out[k] = n[k]; });
      if (n.issRetido != null) { out.issRetido = !!n.issRetido; out.iss = n.issRetido ? (n.valorIss || out.iss || 0) : 0; }
      if (n.aliquotaIss != null) out.issAliquota = n.aliquotaIss;
      if (n.totalRetencoes != null) out.total = n.totalRetencoes;
      if (n.liquido != null) out.liquido = n.liquido;
      return out;
    },

    totalRetencoes(r) {
      if (!r) return 0;
      return Math.round(this.RET_CAMPOS.reduce((t, k) => t + (Number(r[k]) || 0), 0) * 100) / 100;
    },

    lerFatura(texto, itens) {
      const valor = NotaFiscalCheck.valorDeclarado(texto, /valor total|total a pagar|valor da fatura|total da fatura|valor a pagar/i);
      const cnpjs = (texto.match(/\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}/g) || []).map((c) => this.digits(c));
      return {
        tipo: "fatura",
        valor: valor > 0.004 ? valor : null,
        numero: (texto.match(/fatura\s*(?:n[º°o.]*|n[uú]mero)?\s*:?\s*(\d{1,12})/i) || [])[1] || "",
        emissao: this.dataPerto(texto, "emiss[aã]o"),
        cnpjFornecedor: cnpjs[0] || "",
        cnpjTomador: cnpjs[1] || "",
        vencimento: this.dataAbaixo(itens, "(?:data\\s*de\\s*)?vencimento") || this.dataPerto(texto, "venc(?:imento|to)\\.?:?")
      };
    },

    setTipo(id, tipo) {
      const a = this.st.arquivos.find((x) => x.id === id);
      if (!a) return;
      a.tipo = tipo;
      if (a.dados) a.dados.tipo = tipo;
      this.consolidar();
    },

    removerArquivo(id) {
      this.st.arquivos = this.st.arquivos.filter((x) => x.id !== id);
      this.consolidar();
    },

    /* Junta o que foi lido: valor da NF (ou fatura), vencimento do boleto (ou da NF/fatura), fornecedor. */
    consolidar() {
      const s = this.st;
      const lidos = s.arquivos.filter((a) => a.dados && !a.lendo);
      const doTipo = (t) => lidos.filter((a) => a.tipo === t).map((a) => a.dados);
      const nf = doTipo("nf")[0];
      const fatura = doTipo("fatura")[0];
      const boleto = doTipo("boleto")[0];
      const fonteValor = nf || fatura;
      if (!s.valorEditado) {
        s.valor = fonteValor && fonteValor.valor ? fonteValor.valor.toFixed(2).replace(".", ",") : (boleto && boleto.valor ? boleto.valor.toFixed(2).replace(".", ",") : "");
        s.valorOrigem = fonteValor && fonteValor.valor ? (nf ? "da nota fiscal" : "da fatura") : (boleto && boleto.valor ? "do boleto (sem NF)" : "");
      }
      s.valorBoleto = boleto && boleto.valor ? boleto.valor : null;
      if (!s.formaEditada) s.formaPagamento = boleto ? "Boleto" : "";
      if (!s.vencEditado) {
        const v = (boleto && boleto.vencimento) || (nf && nf.vencimento) || (fatura && fatura.vencimento) || "";
        s.vencimento = v;
        s.vencOrigem = v ? (boleto && boleto.vencimento ? "do boleto" : (nf && nf.vencimento ? "da nota fiscal" : "da fatura")) : "";
      }
      s.numeroNf = (nf && nf.numero) || (boleto && boleto.numero) || (fatura && fatura.numero) || "";
      s.retencoes = (nf && nf.retencoes) || null;
      s.emissaoNf = (nf && nf.emissao) || (fatura && fatura.emissao) || "";
      const cnpj = (nf && nf.cnpjFornecedor) || (fatura && fatura.cnpjFornecedor) || (boleto && boleto.cnpjFornecedor) || "";
      s.cnpjTomador = (nf && nf.cnpjTomador) || (boleto && boleto.cnpjTomador) || (fatura && fatura.cnpjTomador) || "";
      if (cnpj && this.digits(cnpj) !== this.digits(s.cnpjFornecedor) && !s.cnpjEditado) {
        s.cnpjFornecedor = this.digits(cnpj);
        this.buscarCredor();
        return;
      }
      this.render();
    },

    /* ---------- Sienge: fornecedor, contratos, obras e itens ---------- */

    async buscarCredor() {
      const s = this.st;
      const cnpj = this.digits(s.cnpjFornecedor);
      s.credor = null;
      s.contratos = null;
      s.contratoKey = "";
      s.obras = null;
      s.itens = null;
      if (cnpj.length !== 14 && cnpj.length !== 11) { this.render(); return; }
      const seq = ++this._seq;
      s.buscandoCredor = true;
      this.render();
      try {
        const r = await this.get("/creditors?cnpj=" + cnpj + "&limit=5", 2);
        const lista = (r && r.results) || (Array.isArray(r) ? r : []);
        const c = lista.find((x) => this.digits(x.cnpj || x.cpf) === cnpj) || lista[0];
        if (seq !== this._seq) return;
        s.credor = c ? { id: c.id, nome: c.name || c.tradeName || "" } : { erro: "Nenhum credor com o CNPJ " + this.docFmt(cnpj) + " no Sienge." };
      } catch (e) {
        if (seq !== this._seq) return;
        s.credor = { erro: "Não consegui buscar o credor: " + ((e && e.message) || e) };
      }
      s.buscandoCredor = false;
      this.render();
      if (s.credor && s.credor.id != null) this.carregarContratos(seq);
    },

    /* O usuário da API não lê a lista geral de contratos nem as obras/itens do contrato (403).
       Os contratos do fornecedor saem das medições dele (contractSupplierId); a obra, o item, o preço e o
       já medido saem da última medição; os dados do contrato (situação, objeto, saldo) de GET /supply-contracts. */
    async medicoesPaginadas(filtro) {
      const todas = [];
      for (let p = 0; p < 15; p++) {
        const r = await this.get("/supply-contracts/measurements/all?" + filtro + "&limit=200&offset=" + todas.length, 2);
        const l = (r && r.results) || [];
        todas.push.apply(todas, l);
        const total = Number(r && r.resultSetMetadata && r.resultSetMetadata.count) || 0;
        if (!l.length || l.length < 200 || (total && todas.length >= total)) break;
      }
      return todas;
    },

    async detalheContrato(documentId, contractNumber) {
      try {
        return await this.get("/supply-contracts?documentId=" + encodeURIComponent(documentId) + "&contractNumber=" + encodeURIComponent(contractNumber), 2);
      } catch (e) { return null; }
    },

    montarContratos(meds, detalhes) {
      const mapa = {};
      meds.forEach((m) => {
        const k = m.documentId + "|" + m.contractNumber;
        if (!mapa[k]) mapa[k] = { documentId: m.documentId, contractNumber: m.contractNumber, medicoes: [], ultimaData: "" };
        mapa[k].medicoes.push(m);
        const d = String(m.measurementDate || "").slice(0, 10);
        if (d > mapa[k].ultimaData) mapa[k].ultimaData = d;
      });
      return Object.keys(mapa).map((k) => Object.assign(mapa[k], detalhes[k] || {}, { medicoes: mapa[k].medicoes, ultimaData: mapa[k].ultimaData }))
        .sort((a, b) => b.ultimaData.localeCompare(a.ultimaData));
    },

    async carregarContratos(seq) {
      const s = this.st;
      s.carregandoContratos = true;
      s.contratosErro = "";
      this.render();
      try {
        const meds = await this.medicoesPaginadas("contractSupplierId=" + encodeURIComponent(s.credor.id));
        if (seq !== this._seq) return;
        const chaves = Array.from(new Set(meds.map((m) => m.documentId + "|" + m.contractNumber)));
        const detalhes = {};
        for (const k of chaves) {
          const [doc, num] = k.split("|");
          const d = await this.detalheContrato(doc, num);
          if (d) detalhes[k] = d;
        }
        if (seq !== this._seq) return;
        // Só contratos ativos e com saldo a medir (totalmente medido ou concluído fica de fora).
        const todos = this.montarContratos(meds, detalhes);
        const comSaldo = todos.filter((c) => this.temSaldo(c));
        s.contratosForaSaldo = todos.length - comSaldo.length;
        s.contratos = await this.daEmpresaDoPagador(comSaldo);
        if (seq !== this._seq) return;
      } catch (e) {
        if (seq !== this._seq) return;
        s.contratosErro = "Não consegui listar os contratos: " + ((e && e.message) || e);
      }
      s.carregandoContratos = false;
      // Corrigindo uma medição: volta ao mesmo contrato (mesmo que ele não apareça na lista com saldo).
      if (s.preferir && !s.contratoKey) {
        const pk = s.preferir.contratoKey;
        if ((s.contratos || []).some((c) => this.chaveContrato(c) === pk)) { this.escolherContrato(pk); return; }
        this.adicionarContrato(pk.replace("|", " "));
        return;
      }
      // Um só contrato ativo do fornecedor: já escolhe.
      const ativos = (s.contratos || []).filter((c) => this.contratoUtil(c));
      if (!s.contratoKey && ativos.length === 1) { this.escolherContrato(this.chaveContrato(ativos[0])); return; }
      this.render();
    },

    /* Com o CNPJ do pagador/tomador do documento (a empresa do grupo que paga), deixa só os contratos dessa empresa.
       Se nenhum contrato for dela (ou não der para saber a empresa), mostra todos com um aviso. */
    async daEmpresaDoPagador(lista) {
      const s = this.st;
      s.contratosOutraEmpresa = 0;
      s.empresaPagador = null;
      const cnpj = this.digits(s.cnpjTomador);
      if (cnpj.length !== 14 || !window.NotaFiscalCheck || typeof NotaFiscalCheck.empresaDoSienge !== "function") return lista;
      const ids = Array.from(new Set(lista.map((c) => c.companyId).filter((v) => v != null).map(String)));
      const cnpjDe = {};
      // 1º: lista de empresas que o Integra já guarda no navegador (sem chamar o Sienge); 2º: Sienge, com nova tentativa.
      try {
        const cache = JSON.parse(localStorage.getItem("crm_companies_data") || "[]");
        (Array.isArray(cache) ? cache : []).forEach((c) => { if (c && c.id != null && c.cnpj) cnpjDe[String(c.id)] = this.digits(c.cnpj); });
      } catch (e) {}
      for (const id of ids) {
        if (cnpjDe[id]) continue;
        for (let t = 0; t < 3 && !cnpjDe[id]; t++) {
          try { const e = await NotaFiscalCheck.empresaDoSienge(id); cnpjDe[id] = e && e.cnpj; }
          catch (e) { await new Promise((r) => setTimeout(r, 1500 * (t + 1))); }
        }
      }
      const daEmpresa = lista.filter((c) => c.companyId != null && cnpjDe[String(c.companyId)] === cnpj);
      // Empresa do pagador conhecida: contrato de outra empresa nunca aparece (mesmo que a lista fique vazia).
      const empresa = Object.keys(cnpjDe).find((id) => cnpjDe[id] === cnpj);
      if (!daEmpresa.length && !empresa) return lista;
      s.empresaPagador = empresa || daEmpresa[0].companyId;
      s.contratosOutraEmpresa = lista.length - daEmpresa.length;
      return daEmpresa;
    },

    /* Contrato digitado (ex.: fornecedor com outro CNPJ ou contrato que não apareceu). */
    async adicionarContrato(texto) {
      const s = this.st;
      const m = String(texto || "").trim().toUpperCase().match(/^([A-Z]{1,4})?\s*\/?\s*(\d+)$/);
      if (!m) { s.contratosErro = "Digite o contrato como CT 1077 ou só 1077."; this.render(); return; }
      const doc = m[1] || "CT";
      const num = m[2];
      const k = doc + "|" + num;
      if ((s.contratos || []).some((c) => this.chaveContrato(c) === k)) { this.escolherContrato(k); return; }
      s.contratosErro = "";
      s.carregandoContratos = true;
      this.render();
      const [d, meds] = await Promise.all([
        this.detalheContrato(doc, num),
        this.medicoesPaginadas("documentId=" + encodeURIComponent(doc) + "&contractNumber=" + encodeURIComponent(num)).catch(() => [])
      ]);
      s.carregandoContratos = false;
      if (!d) { s.contratosErro = "Contrato " + doc + " " + num + " não encontrado no Sienge."; this.render(); return; }
      if (s.credor && s.credor.id != null && String(d.supplierId) !== String(s.credor.id)) {
        s.contratosErro = "Atenção: o " + doc + " " + num + " é do credor " + d.supplierId + ", não do fornecedor da nota (" + s.credor.id + ").";
      }
      const novo = meds.length ? this.montarContratos(meds, { [k]: d })[0] : Object.assign({ medicoes: [], ultimaData: "" }, d);
      if (!this.temSaldo(novo) && !(s.preferir && s.preferir.contratoKey === k)) {
        s.contratosErro = "O " + doc + " " + num + " não tem saldo a medir (" + (this.statusContrato(novo) || "sem saldo") + ").";
        this.render();
        return;
      }
      s.contratos = [novo].concat(s.contratos || []);
      this.escolherContrato(k);
    },

    chaveContrato(c) { return c.documentId + "|" + c.contractNumber; },

    /* Contrato que ainda pode ser medido: ativo e com saldo (mão de obra + material) maior que zero. */
    temSaldo(c) {
      if (!this.contratoUtil(c)) return false;
      if (c.laborBalance == null && c.materialBalance == null) return true; // sem o saldo na resposta: deixa escolher
      return (Number(c.laborBalance) || 0) + (Number(c.materialBalance) || 0) > 0.009;
    },

    contratoUtil(c) {
      return c && c.isAuthorized !== false && !String(c.statusApproval || "").toUpperCase().startsWith("D")
        && !/cancel|clos|encerr|rescind|fully|complet/i.test(String(c.status || ""));
    },

    statusContrato(c) {
      const st = String(c.status || "").toUpperCase();
      return ({ PARTIALLY_MEASURED: "parcialmente medido", NOT_MEASURED: "não medido", FULLY_MEASURED: "totalmente medido", COMPLETED: "concluído",
        CANCELED: "cancelado", CANCELLED: "cancelado", CLOSED: "encerrado", PENDING: "pendente" })[st] || (c.status ? String(c.status).toLowerCase() : "");
    },

    contratoAtual() {
      return (this.st.contratos || []).find((c) => this.chaveContrato(c) === this.st.contratoKey) || null;
    },

    async escolherContrato(key) {
      const s = this.st;
      s.contratoKey = key;
      s.obras = null;
      s.obraId = "";
      s.itens = null;
      s.ultima = null;
      s.itemKey = "";
      this.render();
      const c = this.contratoAtual();
      if (!c) return;
      // Obras = as que já têm medição neste contrato (o Sienge não deixa o usuário da API ler as obras do contrato).
      const ids = Array.from(new Set((c.medicoes || []).map((m) => String(m.buildingId))));
      s.obras = ids.map((id) => ({ buildingId: id, buildingName: this.nomeCentroCusto(id) }));
      if (!s.obras.length) {
        s.itensErro = "O " + c.documentId + " " + c.contractNumber + " ainda não tem nenhuma medição. A integração do Sienge não deixa o Integra ler as obras e os itens do contrato, então a primeira medição precisa ser feita no Sienge; as próximas podem ser lançadas aqui.";
        this.render();
        return;
      }
      s.itensErro = "";
      if (s.preferir && s.preferir.contratoKey === key && s.obras.some((o) => String(o.buildingId) === String(s.preferir.obraId))) {
        this.escolherObra(String(s.preferir.obraId));
        return;
      }
      if (s.obras.length === 1) { this.escolherObra(String(s.obras[0].buildingId)); return; }
      this.render();
    },

    nomeCentroCusto(id) {
      try {
        const lista = JSON.parse(localStorage.getItem("crm_cost_centers_data") || "[]");
        const hit = Array.isArray(lista) && lista.find((c) => c && String(c.id) === String(id));
        return (hit && hit.name) || "";
      } catch (e) { return ""; }
    },

    async escolherObra(id) {
      const s = this.st;
      s.obraId = id;
      s.itens = null;
      s.itensErro = "";
      s.ultima = null;
      s.itemKey = "";
      s.carregandoItens = true;
      this.render();
      const c = this.contratoAtual();
      const obra = (s.obras || []).find((o) => String(o.buildingId) === String(id));
      if (!c || !obra) { s.carregandoItens = false; this.render(); return; }
      if (!c.medicoes) c.medicoes = [];
      const seq = this._seq;
      const q = "documentId=" + encodeURIComponent(c.documentId) + "&contractNumber=" + encodeURIComponent(c.contractNumber)
        + "&buildingId=" + encodeURIComponent(obra.buildingId);
      try {
        // Itens, preço e já medido: da última medição desta obra (acumulado anterior + o medido nela).
        const meds = (c.medicoes || []).filter((m) => String(m.buildingId) === String(obra.buildingId));
        const validas = meds.filter((m) => !String(m.statusApproval || "").toUpperCase().startsWith("D"));
        const sub = this.substituindo(c, obra.buildingId);
        const ultima = (sub && validas.find((m) => String(m.measurementNumber) === String(sub.measurementNumber)))
          || validas.slice().sort((a, b) => (Number(b.measurementNumber) || 0) - (Number(a.measurementNumber) || 0))[0] || null;
        const itens = [];
        if (ultima) {
          const r = await this.get("/supply-contracts/measurements/items?" + q + "&measurementNumber=" + encodeURIComponent(ultima.measurementNumber) + "&limit=200", 2);
          ((r && r.results) || []).forEach((mi) => {
            // Corrigindo esta medição: o que ela mediu volta para o saldo.
            const jaMedido = (Number(mi.cumulativeMeasuredQuantity) || 0) + (sub ? 0 : (Number(mi.measuredQuantity) || 0));
            itens.push({
              id: mi.itemId,
              buildingUnitId: mi.buildingUnitId,
              description: "Item " + mi.itemId + (c.object ? " · " + c.object : ""),
              unidadeNome: "unidade construtiva " + mi.buildingUnitId,
              unitOfMeasure: "",
              quantity: Number(mi.quantity) || 0,
              laborPrice: Number(mi.laborPrice) || 0,
              materialPrice: Number(mi.materialPrice) || 0,
              preco: (Number(mi.laborPrice) || 0) + (Number(mi.materialPrice) || 0),
              jaMedido,
              saldo: (Number(mi.quantity) || 0) - jaMedido,
              ultimoMedido: Number(mi.measuredQuantity) || 0
            });
          });
        }
        if (seq !== this._seq || String(s.obraId) !== String(id)) return;
        if (!itens.length) s.itensErro = "Não achei os itens na última medição desta obra. Faça esta medição no Sienge.";
        s.itens = itens;
        s.ultima = sub ? null : ultima;
        s.medicoesObra = sub ? meds.filter((m) => String(m.measurementNumber) !== String(sub.measurementNumber)) : meds;
        const comSaldo = itens.filter((it) => it.saldo > 0.00005 && it.preco > 0);
        if (itens.length === 1) s.itemKey = this.chaveItem(itens[0]);
        else if (comSaldo.length === 1) s.itemKey = this.chaveItem(comSaldo[0]);
      } catch (e) {
        if (seq !== this._seq) return;
        s.itensErro = "Não consegui ler os itens do contrato: " + ((e && e.message) || e);
      }
      s.carregandoItens = false;
      this.render();
    },

    chaveItem(it) { return it.buildingUnitId + "|" + it.id; },

    /* Medição que está sendo corrigida, se for deste contrato e obra. */
    substituindo(c, buildingId) {
      const k = this.st.substituir;
      if (!k || !c) return null;
      return k.documentId === c.documentId && String(k.contractNumber) === String(c.contractNumber) && String(k.buildingId) === String(buildingId) ? k : null;
    },

    itemAtual() {
      return (this.st.itens || []).find((it) => this.chaveItem(it) === this.st.itemKey) || null;
    },

    /* Quantidade a medir = valor ÷ preço unitário do item, sem arredondar: o Sienge guarda a quantidade com
       todas as casas (as medições feitas por valor no Sienge têm 4,275710082795%), e com 4 casas o valor
       medido saía alguns centavos ou reais diferente da NF em item de preço alto (ex.: R$ 107.931,78). */
    calculo() {
      const s = this.st;
      const it = this.itemAtual();
      const valor = this.num(s.valor);
      if (!it || !(valor > 0) || !(it.preco > 0)) return null;
      const qtd = Number((valor / it.preco).toPrecision(15));
      const valorMedido = Math.round(qtd * it.preco * 100) / 100;
      return { it, valor, qtd, valorMedido, diferenca: Math.round((valorMedido - valor) * 100) / 100, passaSaldo: qtd > it.saldo + 0.00005 };
    },

    pendencias() {
      const s = this.st;
      const p = [];
      const valor = this.num(s.valor);
      if (!s.arquivos.length) p.push("Anexe a nota fiscal, o boleto ou a fatura.");
      if (s.arquivos.some((a) => a.lendo)) p.push("Aguarde a leitura dos documentos.");
      if (!s.credor || s.credor.id == null) p.push("Informe o CNPJ do fornecedor cadastrado no Sienge.");
      if (!this.contratoAtual()) p.push("Escolha o contrato.");
      else if (!s.obraId) p.push("Escolha a obra do contrato.");
      else if (!this.itemAtual()) p.push("Escolha o item a medir.");
      if (!(valor > 0)) p.push("Informe o valor a medir.");
      if (!s.vencimento) p.push("Informe a data de vencimento.");
      if (!s.dataMedicao) p.push("Informe a data da medição.");
      if (!s.formaPagamento) p.push("Escolha a forma de pagamento.");
      if (s.carregandoEdicao) p.push("Aguarde: carregando a medição a corrigir.");
      if (s.vencimento && s.dataMedicao && s.vencimento < s.dataMedicao) p.push("O vencimento não pode ser antes da data da medição.");
      const it = this.itemAtual();
      if (it && !(it.preco > 0)) p.push("O item escolhido não tem preço unitário no contrato.");
      return p;
    },

    avisos() {
      const s = this.st;
      const a = [];
      const valor = this.num(s.valor);
      if (s.valorBoleto != null && valor > 0 && Math.abs(s.valorBoleto - valor) >= 0.01) {
        const dif = Math.round((valor - s.valorBoleto) * 100) / 100;
        a.push(dif > 0
          ? "O boleto (" + this.moeda(s.valorBoleto) + ") é " + this.moeda(dif) + " menor que a NF. A medição vai pelo valor da NF; a diferença é retenção de imposto que o Fiscal lança na validação."
          : "O boleto (" + this.moeda(s.valorBoleto) + ") é " + this.moeda(-dif) + " maior que a NF. A medição vai pelo valor da NF; confira o boleto com o fornecedor.");
      }
      if (s.ultima) {
        if (s.ultima.measurementDate && s.dataMedicao && String(s.ultima.measurementDate).slice(0, 10) > s.dataMedicao) {
          a.push("A última medição desta obra (nº " + s.ultima.measurementNumber + ") é de " + this.dataBr(s.ultima.measurementDate) + ": o Sienge não aceita medição com data anterior.");
        }
        if (s.ultima.authorized === false) a.push("A medição nº " + s.ultima.measurementNumber + " ainda aguarda autorização. O Sienge pode recusar uma nova medição enquanto a anterior não for finalizada.");
      }
      const calc = this.calculo();
      const ct = this.contratoAtual();
      if (calc && ct && (ct.laborBalance != null || ct.materialBalance != null)) {
        const saldoCt = (Number(ct.laborBalance) || 0) + (Number(ct.materialBalance) || 0);
        if (calc.valorMedido > saldoCt + 0.009) a.push("O valor passa do saldo a medir do contrato (" + this.moeda(saldoCt) + "). Pode ser preciso um aditivo no Sienge.");
      }
      if (calc && calc.passaSaldo) a.push("O valor passa do saldo do item no contrato (" + this.qtd(calc.it.saldo) + " " + (calc.it.unitOfMeasure || "") + "). O Sienge só aceita se o contrato permitir medir acima do contratado.");
      if (calc && Math.abs(calc.diferenca) >= 0.01) a.push("Com o preço unitário do item, a quantidade " + this.qtd(calc.qtd) + " dá " + this.moeda(calc.valorMedido) + " (" + this.moeda(calc.diferenca) + " de arredondamento).");
      const dup = this.duplicada();
      if (dup) a.push("Já existe a medição nº " + dup.measurementNumber + " deste contrato com o mesmo vencimento (" + this.dataBr(dup.dueDate) + ") e o mesmo valor. Confira se esta NF já não foi medida.");
      return a;
    },

    duplicada() {
      const s = this.st;
      const calc = this.calculo();
      if (!calc || !s.medicoesObra) return null;
      return s.medicoesObra.find((m) => !String(m.statusApproval || "").toUpperCase().startsWith("D")
        && String(m.dueDate || "").slice(0, 10) === s.vencimento
        && Math.abs((Number(m.totalLaborValue) || 0) + (Number(m.totalMaterialValue) || 0) - calc.valorMedido) < 0.01) || null;
    },

    observacao() {
      const s = this.st;
      const partes = [];
      if (s.numeroNf) partes.push("NF " + s.numeroNf + (s.emissaoNf ? " de " + this.dataBr(s.emissaoNf) : ""));
      const valor = this.num(s.valor);
      if (s.valorBoleto != null && valor > 0 && s.valorBoleto < valor - 0.009) {
        partes.push("boleto " + this.moeda(s.valorBoleto) + " (diferença " + this.moeda(valor - s.valorBoleto) + " = retenção a lançar pelo Fiscal)");
      }
      const quem = this.quem();
      if (s.substituir) partes.push("corrige a medição nº " + s.substituir.measurementNumber);
      partes.push("medição lançada pelo Integra" + (quem ? " por " + quem : ""));
      const nossa = partes.join(" · ");
      // Observação interna do contrato (GET /supply-contracts, internalNotes) vem primeiro, como nas medições feitas no Sienge.
      const c = this.contratoAtual();
      const doContrato = String((c && c.internalNotes) || "").replace(/\s+/g, " ").trim();
      if (!doContrato) return nossa.slice(0, 480);
      const espaco = Math.max(0, 480 - nossa.length - 3);
      const cabe = doContrato.length > espaco ? doContrato.slice(0, Math.max(0, espaco - 1)).trim() + "…" : doContrato;
      return (cabe ? cabe + " · " : "") + nossa;
    },

    /* ---------- Gravação ---------- */

    async medir() {
      const s = this.st;
      if (s.gravando || !this.podeGravar()) return;
      const pend = this.pendencias();
      if (pend.length) return;
      const c = this.contratoAtual();
      const calc = this.calculo();
      const obra = (s.obras || []).find((o) => String(o.buildingId) === String(s.obraId));
      const cfg = await this.configFiscal();
      const vaiFiscal = this.vaiAoFiscal(cfg);
      const msg = "Criar a medição no Sienge?\n\n"
        + "Contrato: " + c.documentId + " " + c.contractNumber + " (" + (s.credor.nome || "") + ")\n"
        + "Obra: " + obra.buildingId + " - " + (obra.buildingName || obra.name || "") + "\n"
        + "Item: " + (calc.it.description || calc.it.id) + "\n"
        + "Quantidade: " + this.qtd(calc.qtd) + " " + (calc.it.unitOfMeasure || "") + " = " + this.moeda(calc.valorMedido) + "\n"
        + "Data da medição: " + this.dataBr(s.dataMedicao) + " · Vencimento: " + this.dataBr(s.vencimento) + "\n"
        + "Forma de pagamento: " + s.formaPagamento + "\n"
        + "Anexos: " + s.arquivos.length + " documento(s)\n"
        + (this.podeAutorizar() ? "A medição já nasce AUTORIZADA." : "A medição fica AGUARDANDO AUTORIZAÇÃO do gestor.")
        + (vaiFiscal ? " Autorizada, o e-mail vai para o Fiscal." : " Ela NÃO vai ao Fiscal: não tem " + this.rotulosTipos(cfg.vaiQuandoTiver) + " (configuração).")
        + (s.substituir && !s.substituir.reprovada ? "\n\nA medição nº " + s.substituir.measurementNumber + " será REPROVADA no Sienge e substituída por esta." : "")
        + (this.duplicada() ? "\n\nATENÇÃO: já existe medição com o mesmo valor e vencimento." : "");
      if (!window.confirm(msg)) return;
      s.gravando = true;
      s.erroGravar = "";
      this.render();
      const q = "documentId=" + encodeURIComponent(c.documentId) + "&contractNumber=" + encodeURIComponent(c.contractNumber)
        + "&buildingId=" + encodeURIComponent(obra.buildingId);
      // Corrigindo: reprova a medição antiga antes (o Sienge não aceita nova enquanto a anterior não for finalizada).
      const antiga = s.substituir;
      if (antiga && !antiga.reprovada) {
        try {
          await this.patchJson("/supply-contracts/measurements/disapprove?" + this.qsMedicao(antiga),
            { observation: ("Substituída por medição corrigida no Integra" + (this.quem() ? " por " + this.quem() : "")).slice(0, 300) });
          antiga.reprovada = true;
          await this.gravarRegistro(antiga, { reprovada: true, substituida: true, reprovadaEm: new Date().toISOString(), reprovadaPor: this.quem() });
        } catch (e) {
          s.gravando = false;
          s.erroGravar = "O Sienge não reprovou a medição nº " + antiga.measurementNumber + " (nada foi alterado): " + ((e && e.message) || e);
          this.render();
          return;
        }
      }
      const autorizada = this.podeAutorizar();
      let criada;
      try {
        criada = await this.postJson("/supply-contracts/measurements?" + q, {
          measurementDate: s.dataMedicao,
          dueDate: s.vencimento,
          notes: this.observacao(),
          // Sem a permissão de autorizar: nasce aguardando autorização do gestor.
          makeUnauthorized: !autorizada,
          items: [{ buildingUnitId: calc.it.buildingUnitId, itemId: calc.it.id, measuredQuantity: calc.qtd }]
        });
      } catch (e) {
        s.gravando = false;
        s.erroGravar = "O Sienge recusou a medição: " + ((e && e.message) || e)
          + (antiga && antiga.reprovada ? " A medição nº " + antiga.measurementNumber + " já foi reprovada; corrija e clique de novo em Medir no Sienge." : "");
        this.render();
        return;
      }
      let numero = criada && criada.measurementNumber;
      if (numero == null) {
        // Sem o número na resposta: procura a medição recém-criada.
        try {
          const r = await this.get("/supply-contracts/measurements/all?" + q + "&limit=200", 2);
          const l = ((r && r.results) || []).sort((a, b) => (Number(b.measurementNumber) || 0) - (Number(a.measurementNumber) || 0));
          numero = l[0] && l[0].measurementNumber;
        } catch (e) {}
      }
      const anexos = [];
      if (numero != null) {
        for (const a of s.arquivos) {
          const rot = { nf: "Nota fiscal", boleto: "Boleto", fatura: "Fatura" }[a.tipo] || "Documento";
          const desc = (rot + (a.tipo === "nf" && s.numeroNf ? " " + s.numeroNf : "") + " - " + a.nome).slice(0, 490);
          try {
            await this.postArquivo("/supply-contracts/measurements/attachments?" + q + "&measurementNumber=" + encodeURIComponent(numero)
              + "&description=" + encodeURIComponent(desc), a.file);
            anexos.push({ nome: a.nome, ok: true });
          } catch (e) {
            anexos.push({ nome: a.nome, ok: false, erro: (e && e.message) || "falhou" });
          }
        }
      }
      let situacao = "";
      let autorizou = false;
      if (numero != null) {
        try {
          const m = await this.get("/supply-contracts/measurements?" + q + "&measurementNumber=" + encodeURIComponent(numero), 2);
          const med = Array.isArray(m) ? m[0] : (m && m.results ? m.results[0] : m);
          if (med) { autorizou = !!med.authorized; situacao = med.authorized ? "Autorizada" : "Aguardando autorização"; }
        } catch (e) {}
      }
      const chave = { documentId: c.documentId, contractNumber: c.contractNumber, buildingId: obra.buildingId, measurementNumber: numero };
      let email = null;
      if (numero != null) {
        await this.gravarRegistro(chave, {
          valorNf: calc.valorMedido, numeroNf: s.numeroNf || "", emissaoNf: s.emissaoNf || "", valorBoleto: s.valorBoleto,
          formaPagamento: s.formaPagamento, credorId: s.credor.id, credorNome: s.credor.nome || "", credorCnpj: this.digits(s.cnpjFornecedor),
          retencoes: s.retencoes || null,
          tiposDocumentos: Array.from(new Set(s.arquivos.map((a) => a.tipo || "outro"))),
          vencimento: s.vencimento, criadoEm: new Date().toISOString(), criadoPor: this.quem(),
          criadoPorEmail: String((window.AppState && AppState.currentUser && AppState.currentUser.email) || "").toLowerCase(), nasceuAutorizada: autorizou,
          corrige: antiga ? antiga.measurementNumber : null,
          // Medição excluída no Sienge e feita de novo com o mesmo número: começa sem o envio da antiga.
          emailEnviadoEm: null, emailPara: null, emailCopia: null, emailRemetente: null, emailTesteEm: null, emailTestePara: null,
          liberacaoStatus: null, liberacaoDesde: null, fiscalDispensado: null, fiscalDispensadoMotivo: null, reprovada: false, substituida: false
        });
        // Autorizada: e-mail "NF para liberação" ao Fiscal (depois dos anexos, que vão no e-mail).
        if (autorizou) {
          try { email = await this.enviarEmailFiscal(chave); } catch (e) { email = { erro: (e && e.message) || String(e) }; }
        }
      }
      s.gravando = false;
      s.substituir = null;
      s.preferir = null;
      s.resultado = { vaiFiscal, numero, contrato: c.documentId + " " + c.contractNumber, contractNumber: c.contractNumber, obra: obra.buildingId, valor: calc.valorMedido, situacao, anexos, email,
        corrigiu: antiga ? antiga.measurementNumber : null };
      this.render();
    },

    /* Corrigir uma medição aguardando autorização: carrega documentos, valor e vencimento dela na aba Medir. */
    async corrigirMedicao(m) {
      const k = { documentId: m.documentId, contractNumber: String(m.contractNumber), buildingId: String(m.buildingId), measurementNumber: String(m.measurementNumber) };
      const s = this.st = this.novo();
      s.substituir = Object.assign({ reprovada: false }, k);
      s.preferir = { contratoKey: k.documentId + "|" + k.contractNumber, obraId: k.buildingId };
      s.carregandoEdicao = "Carregando a medição nº " + k.measurementNumber + " do " + k.documentId + " " + k.contractNumber + "…";
      s.cnpjEditado = true; // o fornecedor é o do contrato, não o lido nos documentos
      const valor = (Number(m.totalLaborValue) || 0) + (Number(m.totalMaterialValue) || 0);
      if (valor > 0) { s.valor = valor.toFixed(2).replace(".", ","); s.valorEditado = true; s.valorOrigem = "da medição nº " + k.measurementNumber; }
      if (m.dueDate) { s.vencimento = String(m.dueDate).slice(0, 10); s.vencEditado = true; s.vencOrigem = "da medição nº " + k.measurementNumber; }
      if (m.measurementDate) s.dataMedicao = String(m.measurementDate).slice(0, 10);
      if (window.TituloMedicaoApp) window.TituloMedicaoApp.setAba("medir"); else this.render();
      const reg = await this.lerRegistro(k);
      if (reg && reg.formaPagamento) { s.formaPagamento = reg.formaPagamento; s.formaEditada = true; }
      // Documentos anexados à medição no Sienge.
      const arquivos = [];
      try {
        const d = String(m.measurementDate || "").slice(0, 10);
        const r = await this.get("/supply-contracts/measurements/attachments/all?" + this.qsMedicao(k) + "&measurementStartDate=" + d + "&measurementEndDate=" + d + "&limit=50", 2);
        const lista = ((r && r.results) || []).filter((a) => String(a.measurementNumber) === k.measurementNumber);
        for (const a of lista) {
          const headers = {};
          if (typeof window.getBasicAuthHeader === "function") headers.Authorization = window.getBasicAuthHeader();
          const res = await fetch(this.baseSienge() + "/supply-contracts/measurements/attachments?" + this.qsMedicao(k) + "&attachmentNumber=" + encodeURIComponent(a.attachmentNumber), { headers });
          if (!res.ok) continue;
          const blob = await res.blob();
          const nome = String(a.name || ("anexo-" + a.attachmentNumber + ".pdf"));
          arquivos.push(new File([blob], nome, { type: /\.pdf$/i.test(nome) ? "application/pdf" : (/\.xml$/i.test(nome) ? "text/xml" : (blob.type || "application/octet-stream")) }));
        }
      } catch (e) { console.warn("[medir-contrato] anexos da medição", e); }
      if (this.st !== s) return;
      // Fornecedor do contrato.
      try {
        const id = m.contractSupplierId;
        const c = id != null ? await this.get("/creditors/" + encodeURIComponent(id), 2) : null;
        if (c) { s.credor = { id: c.id != null ? c.id : id, nome: c.name || c.tradeName || "" }; s.cnpjFornecedor = this.digits(c.cnpj || c.cpf || ""); }
      } catch (e) {}
      if (this.st !== s) return;
      s.carregandoEdicao = "";
      if (reg && reg.numeroNf) s.numeroNf = reg.numeroNf;
      if (arquivos.length) await this.adicionarArquivos(arquivos);
      if (this.st !== s) return;
      if (reg && reg.numeroNf && !s.numeroNf) s.numeroNf = reg.numeroNf;
      if (s.credor && s.credor.id != null) this.carregarContratos(this._seq);
      else { s.credor = { erro: "Não achei o fornecedor do contrato no Sienge." }; this.render(); }
    },

    cancelarCorrecao() {
      this.st = this.novo();
      this.render();
    },

    verNaLista() {
      const r = this.st.resultado;
      const app = window.TituloMedicaoApp;
      if (!app || !r) return;
      app.st.contrato = String(r.contractNumber || "");
      app.st.de = this.st.dataMedicao;
      app.st.ate = this.st.dataMedicao > app.st.ate ? this.st.dataMedicao : app.st.ate;
      app.st.autorizacao = "T";
      app.setAba("consultar");
      app.consultar();
    },

    recomecar() {
      this.st = this.novo();
      this.render();
    },

    /* ---------- Tela ---------- */

    arquivosHtml() {
      const s = this.st;
      const tipoSel = (a) => `<select class="form-control mdc-tipo" onchange="MedirContratoApp.setTipo('${a.id}', this.value)"${a.lendo ? " disabled" : ""}>
          ${[["nf", "Nota fiscal"], ["boleto", "Boleto"], ["fatura", "Fatura"], ["outro", "Outro documento"]]
            .map(([v, t]) => `<option value="${v}"${a.tipo === v ? " selected" : ""}>${t}</option>`).join("")}</select>`;
      const resumo = (a) => {
        if (a.lendo) return `<span class="tvm-sem">lendo…</span>`;
        if (a.erro) return `<span class="ctit-aviso">${this.esc(a.erro)}</span>`;
        const d = a.dados || {};
        const p = [];
        if (d.numero) p.push((a.tipo === "boleto" ? "NF citada " : "Nº ") + this.esc(d.numero));
        if (d.valor) p.push("Valor " + this.moeda(d.valor));
        if (d.vencimento) p.push("Vencimento " + this.dataBr(d.vencimento));
        if (d.cnpjFornecedor) p.push("Fornecedor " + this.docFmt(d.cnpjFornecedor));
        if (d.retencoes) { const tr = this.totalRetencoes(d.retencoes); p.push(tr > 0 ? "Retenções " + this.moeda(tr) : "sem retenções na NF"); }
        return p.join(" · ") || `<span class="tvm-sem">nada reconhecido; preencha abaixo</span>`;
      };
      const linhas = s.arquivos.map((a) => `<tr>
          <td title="${this.esc(a.nome)}">${this.esc(a.nome)}</td>
          <td class="mdc-col-tipo">${tipoSel(a)}</td>
          <td class="mdc-col-lido">${resumo(a)}</td>
          <td class="is-center mdc-col-acao"><button type="button" class="tvig-ico" title="Tirar este documento"
            onclick="MedirContratoApp.removerArquivo('${a.id}')"${s.gravando ? " disabled" : ""}><i data-lucide="trash-2"></i></button></td>
        </tr>`).join("");
      return `<section class="ctit-bloco">
        <h3>1. Documentos do fornecedor</h3>
        <label class="mdc-drop" id="mdc-drop">
          <input type="file" id="mdc-arquivos" multiple accept=".pdf,.xml,application/pdf,text/xml,image/*" hidden>
          <i data-lucide="upload"></i>
          <span><strong>Escolha ou arraste</strong> a nota fiscal, o boleto ou a fatura (PDF ou XML). O valor medido é sempre o da NF; o vencimento vem do boleto.</span>
        </label>
        ${s.arquivos.length ? `<div class="cc-scroll mdc-scroll"><table class="cc-table is-confortavel mdc-table">
          <colgroup><col style="width:28%"><col style="width:170px"><col><col style="width:60px"></colgroup>
          <thead><tr><th>Arquivo</th><th>Tipo</th><th>O que foi lido</th><th class="is-center"></th></tr></thead>
          <tbody>${linhas}</tbody></table></div>` : ""}
      </section>`;
    },

    dadosHtml() {
      const s = this.st;
      const credor = s.buscandoCredor ? `<span class="tvm-sem">procurando no Sienge…</span>`
        : (s.credor && s.credor.id != null ? `<strong>${this.esc(s.credor.id + " - " + s.credor.nome)}</strong>`
          : (s.credor && s.credor.erro ? `<span class="ctit-aviso">${this.esc(s.credor.erro)}</span>` : `<span class="tvm-sem">—</span>`));
      const origem = (t) => t ? `<small class="tvm-sem">${this.esc(t)}</small>` : "";
      return `<section class="ctit-bloco">
        <h3>2. Dados da medição</h3>
        <div class="mdc-grade">
          <label class="tvm-campo"><span class="ctit-label">CNPJ do fornecedor</span>
            <input id="mdc-cnpj" class="form-control" inputmode="numeric" autocomplete="off" placeholder="Só números"
              value="${this.esc(this.docFmt(s.cnpjFornecedor))}"></label>
          <div class="tvm-campo mdc-credor"><span class="ctit-label">Credor no Sienge</span>${credor}</div>
          <label class="tvm-campo"><span class="ctit-label">Valor a medir (R$)</span>
            <input id="mdc-valor" class="form-control" inputmode="decimal" autocomplete="off" placeholder="0,00" value="${this.esc(s.valor)}">
            ${origem(s.valorOrigem)}</label>
          <label class="tvm-campo"><span class="ctit-label">Vencimento</span>
            <input id="mdc-venc" type="date" class="form-control${!s.vencimento && s.arquivos.length && !s.arquivos.some((a) => a.lendo) ? " mdc-falta" : ""}" value="${this.esc(s.vencimento)}">
            ${origem(s.vencimento ? s.vencOrigem : (s.arquivos.length ? "não veio nos documentos: informe" : ""))}</label>
          <label class="tvm-campo"><span class="ctit-label">Data da medição</span>
            <input id="mdc-data" type="date" class="form-control" value="${this.esc(s.dataMedicao)}"></label>
          <label class="tvm-campo"><span class="ctit-label">Nº da NF</span>
            <input id="mdc-nf" class="form-control" autocomplete="off" value="${this.esc(s.numeroNf)}">
            ${origem(s.emissaoNf ? "emitida em " + this.dataBr(s.emissaoNf) : "")}</label>
          <label class="tvm-campo"><span class="ctit-label">Forma de pagamento</span>
            <select id="mdc-forma" class="form-control${!s.formaPagamento && s.arquivos.length ? " mdc-falta" : ""}">
              <option value="">Escolha…</option>
              ${this.FORMAS.map((f) => `<option${s.formaPagamento === f ? " selected" : ""}>${this.esc(f)}</option>`).join("")}
            </select>
            ${origem(s.formaPagamento && !s.formaEditada ? "tem boleto anexado" : "vai no e-mail ao Fiscal")}</label>
        </div>
      </section>`;
    },

    contratoHtml() {
      const s = this.st;
      let corpo;
      if (!s.credor || s.credor.id == null) corpo = `<p class="tvm-sem">Os contratos aparecem quando o fornecedor for encontrado no Sienge.</p>`;
      else if (s.carregandoContratos) corpo = `<p class="tvm-sem">Buscando os contratos do fornecedor no Sienge…</p>`;
      else if (s.contratosErro) corpo = `<p class="ctit-aviso">${this.esc(s.contratosErro)}</p>`;
      else if (!(s.contratos || []).length && s.contratosOutraEmpresa) corpo = `<p class="ctit-aviso">Nenhum contrato com saldo deste fornecedor na empresa ${this.esc(s.empresaPagador)} (a do CNPJ do pagador ${this.esc(this.docFmt(s.cnpjTomador))}). ${s.contratosOutraEmpresa} contrato(s) de outra empresa ficaram de fora. Se o contrato for novo (sem medição), digite o número em Outro contrato.</p>`;
      else if (!(s.contratos || []).length) corpo = `<p class="ctit-aviso">${s.contratosForaSaldo
        ? "Nenhum contrato deste fornecedor com saldo a medir (" + s.contratosForaSaldo + " totalmente medido(s) ou concluído(s))."
        : "Nenhum contrato deste fornecedor no Sienge."}</p>`;
      else {
        const opts = s.contratos.map((c) => {
          const k = this.chaveContrato(c);
          const rot = c.documentId + " " + c.contractNumber + (c.companyId != null ? " · empresa " + c.companyId : "") + (c.object ? " · " + c.object : "")
            + (c.ultimaData ? " · última medição " + this.dataBr(c.ultimaData) : "")
            + (this.contratoUtil(c) ? "" : " (" + (this.statusContrato(c) || (c.isAuthorized === false ? "não autorizado" : "inativo")) + ")");
          return `<option value="${this.esc(k)}"${s.contratoKey === k ? " selected" : ""}>${this.esc(rot.slice(0, 160))}</option>`;
        }).join("");
        const obras = (s.obras || []).map((o) => `<option value="${this.esc(o.buildingId)}"${String(s.obraId) === String(o.buildingId) ? " selected" : ""}>${this.esc(o.buildingId + " - " + (o.buildingName || o.name || ""))}</option>`).join("");
        corpo = `<div class="mdc-grade mdc-grade-2">
            <label class="tvm-campo"><span class="ctit-label">Contrato</span>
              <select id="mdc-contrato" class="form-control"><option value="">Escolha o contrato…</option>${opts}</select></label>
            <label class="tvm-campo"><span class="ctit-label">Obra</span>
              <select id="mdc-obra" class="form-control"${s.obras ? "" : " disabled"}><option value="">${s.contratoKey && !s.obras ? "carregando…" : "Escolha a obra…"}</option>${obras}</select></label>
          </div>${s.contratoKey && s.obras && !s.obras.length && s.itensErro ? `<p class="ctit-aviso">${this.esc(s.itensErro)}</p>` : ""}${s.contratosOutraEmpresa ? `<p class="tvm-sem">Só os contratos da empresa ${this.esc(s.empresaPagador)}, a do CNPJ do pagador no documento (${this.esc(this.docFmt(s.cnpjTomador))}). ${s.contratosOutraEmpresa} contrato(s) de outra empresa ficaram de fora; se precisar de um deles, use Outro contrato.</p>` : ""}${this.saldoContratoHtml()}${this.itensHtml()}`;
      }
      const outro = s.credor && s.credor.id != null && !s.carregandoContratos
        ? `<form class="mdc-outro" onsubmit="event.preventDefault(); MedirContratoApp.adicionarContrato(document.getElementById('mdc-outro').value);">
            <input id="mdc-outro" class="form-control" autocomplete="off" placeholder="Outro contrato (ex.: CT 1077)">
            <button type="submit" class="btn btn-secondary">Buscar contrato</button></form>` : "";
      return `<section class="ctit-bloco"><h3>3. Contrato e item</h3>${corpo}${outro}</section>`;
    },

    saldoContratoHtml() {
      const c = this.contratoAtual();
      if (!c) return "";
      const temSaldo = c.laborBalance != null || c.materialBalance != null;
      const saldo = (Number(c.laborBalance) || 0) + (Number(c.materialBalance) || 0);
      const total = (Number(c.totalLaborValue) || 0) + (Number(c.totalMaterialValue) || 0);
      const p = [];
      if (total) p.push("Valor do contrato " + this.moeda(total));
      if (temSaldo) p.push("saldo a medir " + this.moeda(saldo));
      if (c.endDate) p.push("vigência até " + this.dataBr(c.endDate));
      if (c.status) p.push(this.statusContrato(c));
      return p.length ? `<p class="tvm-sem mdc-ultima">${this.esc(p.join(" · "))}</p>` : "";
    },

    itensHtml() {
      const s = this.st;
      if (!s.obraId) return "";
      if (s.carregandoItens) return `<p class="tvm-sem">Lendo os itens do contrato e o que já foi medido…</p>`;
      if (s.itensErro) return `<p class="ctit-aviso">${this.esc(s.itensErro)}</p>`;
      if (!(s.itens || []).length) return `<p class="ctit-aviso">O contrato não tem itens nesta obra.</p>`;
      const valor = this.num(s.valor);
      const linhas = s.itens.map((it) => {
        const k = this.chaveItem(it);
        const sel = s.itemKey === k;
        const qtd = sel && valor > 0 && it.preco > 0 ? Math.round((valor / it.preco) * 10000) / 10000 : null;
        return `<tr class="is-clicavel${sel ? " mdc-sel" : ""}" tabindex="0" role="button" onclick="MedirContratoApp.escolherItem('${this.esc(k)}')"
            onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();MedirContratoApp.escolherItem('${this.esc(k)}')}">
          <td class="is-center"><input type="radio" name="mdc-item"${sel ? " checked" : ""} tabindex="-1"></td>
          <td title="${this.esc(it.description || "")}">${this.esc((it.wbsCode ? it.wbsCode + " · " : "") + (it.description || it.id))}${it.unidadeNome ? ` <small class="tvm-sem">(${this.esc(it.unidadeNome)})</small>` : ""}</td>
          <td class="is-right">${this.qtd(it.ultimoMedido)}</td>
          <td class="is-right">${this.moeda(it.preco)}</td>
          <td class="is-right">${this.qtd(it.quantity)}</td>
          <td class="is-right">${this.qtd(it.jaMedido)}</td>
          <td class="is-right">${this.qtd(it.saldo)}</td>
          <td class="is-right"><strong>${qtd != null ? this.qtd(qtd) : ""}</strong></td>
        </tr>`;
      }).join("");
      return `<div class="cc-scroll mdc-scroll"><table class="cc-table ctit-table mdc-itens">
        <colgroup><col style="width:40px"><col><col style="width:110px"><col style="width:110px"><col style="width:100px"><col style="width:100px"><col style="width:100px"><col style="width:110px"></colgroup>
        <thead><tr><th></th><th>Item do contrato</th><th class="is-right">Última medição</th><th class="is-right">Preço unit.</th><th class="is-right">Contratado</th>
          <th class="is-right">Já medido</th><th class="is-right">Saldo</th><th class="is-right">A medir</th></tr></thead>
        <tbody>${linhas}</tbody></table></div>
        ${s.ultima ? `<p class="tvm-sem mdc-ultima">Última medição desta obra: nº ${this.esc(s.ultima.measurementNumber)} de ${this.dataBr(s.ultima.measurementDate)}.</p>` : ""}`;
    },

    escolherItem(k) {
      this.st.itemKey = k;
      this.render();
    },

    rodapeHtml() {
      const s = this.st;
      if (s.resultado) {
        const r = s.resultado;
        const falhas = r.anexos.filter((a) => !a.ok);
        return `<section class="ctit-bloco mdc-ok">
          <h3><i data-lucide="check-circle-2"></i> Medição ${r.numero != null ? "nº " + this.esc(r.numero) + " " : ""}criada no ${this.esc(r.contrato)} (obra ${this.esc(r.obra)})</h3>
          <p>Valor medido: <strong>${this.moeda(r.valor)}</strong>${r.situacao ? " · Situação no Sienge: <strong>" + this.esc(r.situacao) + "</strong>" : ""}.
            ${r.anexos.length - falhas.length} de ${r.anexos.length} documento(s) anexado(s) à medição.</p>
          ${falhas.length ? `<p class="ctit-aviso">Não anexou: ${falhas.map((f) => this.esc(f.nome + " (" + f.erro + ")")).join("; ")}. Anexe no Sienge.</p>` : ""}
          ${r.corrigiu != null ? `<p>A medição nº ${this.esc(r.corrigiu)} foi reprovada no Sienge e substituída por esta.</p>` : ""}
          ${this.emailResultadoHtml(r)}
          <p class="tvm-sem">O título é gerado pelo Sienge quando a medição for autorizada e liberada; ele aparece na aba Consultar medições.</p>
          <div class="mdc-acoes">
            <button type="button" class="btn btn-primary cc-atualizar" onclick="MedirContratoApp.verNaLista()"><i data-lucide="list"></i> Ver na lista</button>
            <button type="button" class="btn btn-secondary" onclick="MedirContratoApp.recomecar()"><i data-lucide="plus"></i> Medir outro documento</button>
          </div>
        </section>`;
      }
      const pend = this.pendencias();
      const av = this.avisos();
      const calc = this.calculo();
      const pode = this.podeGravar();
      return `<section class="ctit-bloco">
        <h3>4. Conferir e medir</h3>
        ${calc ? `<p class="mdc-resumo">Medir <strong>${this.qtd(calc.qtd)} ${this.esc(calc.it.unitOfMeasure || "")}</strong> do item
          <strong>${this.esc(calc.it.description || calc.it.id)}</strong> = <strong>${this.moeda(calc.valorMedido)}</strong>,
          vencimento <strong>${this.dataBr(s.vencimento)}</strong>.</p>
          <p class="tvm-sem">Observação na medição: ${this.esc(this.observacao())}</p>` : ""}
        ${av.map((t) => `<p class="ctit-aviso">⚠ ${this.esc(t)}</p>`).join("")}
        ${pend.length ? `<ul class="mdc-pend">${pend.map((t) => `<li>${this.esc(t)}</li>`).join("")}</ul>` : ""}
        ${s.erroGravar ? `<p class="ctit-vazio is-erro mdc-erro">${this.esc(s.erroGravar)}</p>` : ""}
        <div class="mdc-acoes">
          <button type="button" class="btn btn-primary cc-atualizar" onclick="MedirContratoApp.medir()"
            ${pend.length || s.gravando || !pode ? "disabled" : ""}><i data-lucide="${s.gravando ? "loader" : "ruler"}"></i> ${s.gravando ? "Medindo no Sienge…" : (s.substituir ? "Corrigir no Sienge" : "Medir no Sienge")}</button>
          <button type="button" class="btn btn-secondary" onclick="MedirContratoApp.recomecar()"${s.gravando ? " disabled" : ""}>Limpar</button>
          ${pode ? `<span class="tvm-sem">${(this.podeAutorizar() ? "A medição já nasce autorizada." : "A medição fica aguardando a autorização do gestor.")
            + (!this._cfgFiscal || !s.arquivos.length ? "" : this.vaiAoFiscal(this._cfgFiscal) ? " Autorizada, vai ao Fiscal (e-mail e Consultar Liberações)."
              : " Não vai ao Fiscal: não tem " + this.rotulosTipos(this._cfgFiscal.vaiQuandoTiver) + " (aba Configuração).")}</span>`
            : `<span class="ctit-aviso">Você pode conferir, mas medir exige o nível Editar da permissão Título Via Medição.</span>`}
        </div>
      </section>`;
    },

    emailResultadoHtml(r) {
      if (r.situacao && r.situacao !== "Autorizada") {
        return `<p>A medição aguarda a autorização do gestor (no Sienge ou na aba Consultar medições).${r.vaiFiscal === false ? " Ela não vai ao Fiscal (sem documento marcado na configuração)." : " Quando for autorizada, o e-mail \"NF para liberação\" vai para o Fiscal."}</p>`;
      }
      const e = r.email;
      if (!e) return "";
      if (e.erro) return `<p class="ctit-aviso">O e-mail para o Fiscal não saiu agora (${this.esc(e.erro)}). O Integra tenta de novo sozinho em até 30 minutos.</p>`;
      if (e.ok && e.pausado) return `<p>Envio ao Fiscal pausado: o e-mail foi só como <strong>teste</strong> para <strong>${this.esc(e.para)}</strong>, com ${this.esc(e.anexos)} documento(s). Nada foi para o Fiscal.</p>`;
      if (e.ok) return `<p>E-mail "NF para liberação" enviado para <strong>${this.esc(e.para)}</strong>${e.cc ? " (cópia " + this.esc(e.cc) + ")" : ""}, com ${this.esc(e.anexos)} documento(s).</p>`;
      return e.pulou ? `<p class="tvm-sem">E-mail ao Fiscal: ${this.esc(e.pulou)}</p>` : "";
    },

    correcaoHtml() {
      const k = this.st.substituir;
      if (!k) return "";
      return `<section class="ctit-bloco mdc-corrige">
        <h3><i data-lucide="pencil"></i> Corrigindo a medição nº ${this.esc(k.measurementNumber)} do ${this.esc(k.documentId + " " + k.contractNumber)} (obra ${this.esc(k.buildingId)})</h3>
        <p>${this.st.carregandoEdicao ? this.esc(this.st.carregandoEdicao)
          : "Os documentos, o valor e o vencimento vieram da medição. Ajuste o que precisar: ao clicar em Medir no Sienge, a medição nº " + this.esc(k.measurementNumber) + " é reprovada e esta entra no lugar."}</p>
        <div class="mdc-acoes"><button type="button" class="btn btn-secondary" onclick="MedirContratoApp.cancelarCorrecao()"${this.st.gravando ? " disabled" : ""}>Cancelar correção</button></div>
      </section>`;
    },

    html() {
      if (!this.st) this.st = this.novo();
      return `<div class="mdc-page">${this.correcaoHtml()}${this.arquivosHtml()}${this.dadosHtml()}${this.contratoHtml()}${this.rodapeHtml()}</div>`;
    },

    render() {
      const app = window.TituloMedicaoApp;
      const alvo = document.getElementById("tvm-medir");
      if (!alvo) { if (app && app.st && app.st.aba === "medir") app.render(); return; }
      const foco = document.activeElement && document.activeElement.id;
      alvo.innerHTML = this.html();
      if (window.lucide && typeof window.lucide.createIcons === "function") window.lucide.createIcons();
      this.ligar();
      if (foco && /^mdc-/.test(foco)) { const el = document.getElementById(foco); if (el && el.focus) el.focus(); }
    },

    ligar() {
      const s = this.st;
      if (!this._cfgFiscal && !this._lendoCfg) { this._lendoCfg = true; this.configFiscal().then(() => { this._lendoCfg = false; this.render(); }, () => { this._lendoCfg = false; }); }
      const inp = document.getElementById("mdc-arquivos");
      if (inp) inp.addEventListener("change", () => { if (inp.files && inp.files.length) this.adicionarArquivos(inp.files); inp.value = ""; });
      const drop = document.getElementById("mdc-drop");
      if (drop) {
        drop.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("is-sobre"); });
        drop.addEventListener("dragleave", () => drop.classList.remove("is-sobre"));
        drop.addEventListener("drop", (e) => {
          e.preventDefault();
          drop.classList.remove("is-sobre");
          if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) this.adicionarArquivos(e.dataTransfer.files);
        });
      }
      const on = (id, ev, fn) => { const el = document.getElementById(id); if (el) el.addEventListener(ev, () => fn(el)); };
      on("mdc-cnpj", "change", (el) => { s.cnpjFornecedor = this.digits(el.value); s.cnpjEditado = true; this.buscarCredor(); });
      on("mdc-valor", "change", (el) => { s.valor = el.value.trim(); s.valorEditado = true; s.valorOrigem = "digitado"; this.render(); });
      on("mdc-venc", "change", (el) => { s.vencimento = el.value; s.vencEditado = true; s.vencOrigem = "digitado"; this.render(); });
      on("mdc-data", "change", (el) => { s.dataMedicao = el.value; this.render(); });
      on("mdc-nf", "change", (el) => { s.numeroNf = el.value.trim(); this.render(); });
      on("mdc-forma", "change", (el) => { s.formaPagamento = el.value; s.formaEditada = true; this.render(); });
      on("mdc-contrato", "change", (el) => this.escolherContrato(el.value));
      on("mdc-obra", "change", (el) => this.escolherObra(el.value));
    }
  };

  window.MedirContratoApp = MedirContratoApp;
})();
