/**
 * Contas a Pagar · Cartão de crédito · Conciliação da fatura com o Sienge
 *
 * Um app por cartão, criados por criarConciliacaoCartao(): Clara (vence dia 9), Itaú Moura Leite (conta 99391, dia 17,
 * empresa 1) e Itaú Terras de Itu (conta 99248, dia 9, empresa 4).
 * Lê a fatura (Excel ou CSV) e procura no Sienge os títulos a pagar que correspondem a cada compra.
 *  - Os títulos do cartão vencem no dia do vencimento da fatura. A busca pega esse dia (em fim de semana, até a segunda).
 *    Também procura nos outros dias do mesmo mês, caso o título tenha sido lançado com outro vencimento; desses,
 *    só entram os que lembram alguma compra (valor e nome), e nunca saem como "Conciliada" sem conferência.
 *  - Título que vence no dia de outro cartão da mesma empresa ganha alerta: se a fatura desse cartão já foi importada,
 *    só quando o valor bate com uma compra dela ("bate com compra do cartão X"); se não, "pode ser do cartão X".
 *  - Reembolso de viagem (Alisson): as compras dele no cartão viram um título com documento REEM no nome dele.
 *    A soma das compras é comparada com esse título; sem título, avisa que o financeiro precisa gerá-lo.
 *  - Entram como candidatos os títulos com forma de pagamento 19 (Cartão de crédito) e as previsões
 *    (documento de previsão, que não tem a opção de forma de pagamento).
 *  - Ordem do cruzamento: vínculos feitos à mão; valor igual (1 compra = 1 título); valor próximo com nome parecido;
 *    soma de vários títulos (compra com vários fornecedores, como Mercado Livre).
 * Os valores são comparados em centavos.
 */
/**
 * Cartões conciliados. dia = dia do vencimento da fatura; empresas = códigos no Sienge (vazio = todas);
 * Empresas e departamento de cada cartão podem ser trocados na tela (Configurações), gravados em CONFIG_CARTOES.
 */
const CARTOES_CONCILIACAO = {
  clara: { rotulo: "Clara", dia: 9, empresas: ["1", "28", "32", "36"], app: "CartaoConciliacaoApp" },
  itau_ml: { rotulo: "Itaú Moura Leite", banco: "itau", conta: "99391", dia: 17, empresas: ["1"], app: "CartaoItauMlApp" },
  itau_terras: { rotulo: "Itaú Terras de Itu", banco: "itau", conta: "99248", dia: 9, empresas: ["4"], app: "CartaoItauTerrasApp" }
};

/**
 * Configurações gravadas para a equipe: por cartão, as empresas que podem ter títulos e o departamento
 * de cada cartão físico (chave = final do cartão, ou "p:" + portador quando não há final).
 */
const CONFIG_CARTOES = {
  DOC: ["cartao_clara", "config_cartoes"],
  LOCAL_KEY: "crm_cartao_config_v1",
  carregado: false,
  carregando: null,
  dados: { cartoes: {} }
};

const CartaoConciliacaoBase = {
  NOME: "CartaoConciliacaoApp",
  ROOT: "ccon-root",
  CARTAO: "clara",
  DOC: ["cartao_clara", "conciliacao_atual"],
  LOCAL_KEY: "crm_cartao_conciliacao_v1",
  FOLGA_DIAS: 0,
  /** Títulos com vencimento errado: procura nos outros dias do mês do vencimento da fatura (no máximo 150). */
  OUTRAS_DATAS: { maximo: 150 },
  /** Portadores que lançam despesa de viagem no cartão e recebem um título de reembolso (documento REEM). */
  REEMBOLSOS: [{ nome: "Alisson", re: /alisson/i }],
  MESES: { jan: 1, fev: 2, feb: 2, mar: 3, abr: 4, apr: 4, mai: 5, may: 5, jun: 6, jul: 7, ago: 8, aug: 8, set: 9, sep: 9, out: 10, oct: 10, nov: 11, dez: 12, dec: 12 },
  DOC_PREVISAO: { PRCOMC: 1, PRDIST: 1, PFATDIR: 1, PFINBAN: 1, PRV: 1, PRVC: 1, PRVR: 1, PCT: 1, PPC: 1, PFPCC: 1, PFPC: 1 },
  PALAVRAS_VAZIAS: ["ltda", "ltd", "eireli", "epp", "me", "sa", "s/a", "inc", "llc", "com", "comercio", "servicos", "servico", "brasil", "brazil",
    "do", "da", "de", "dos", "das", "e", "the", "br", "online", "industria", "empreendimentos", "distribuidora", "distribuicao", "pagamentos", "assinatura", "subscr",
    "posto", "auto", "autoposto", "restaurante", "lanchonete", "supermercado", "farmacia", "drogaria", "loja", "shop", "store", "combustiveis", "combustivel"],
  APELIDOS: {
    facebk: "facebook meta", anthropic: "claude anthropic", mercadolivre: "mercado livre ebazar", mercadoli: "mercado livre ebazar",
    mercado: "mercado livre ebazar", magalu: "magazine luiza haus", uberrides: "uber", ifd: "ifood", openai: "openai open",
    chatgpt: "openai open", cursor: "cursor anysphere", bitly: "bitly", supabase: "supabase", vercel: "vercel", google: "google"
  },

  estadoInicial() {
    return {
      carregado: false,
      carregando: false,
      lendo: false,
      erro: "",
      aviso: "",
      fatura: null,
      manual: {},
      sienge: { titulos: null, buscando: false, progresso: "", erro: "", lidoEm: "", vencimento: "" },
      filtro: { situacao: "", portador: "", busca: "" },
      aberto: null,
      painel: { busca: "", marcados: [] },
      mostrarPrevisoes: false
    };
  },

  cfg() {
    return this.cfgDe(this.CARTAO);
  },

  /** Cartão com as configurações gravadas por cima do padrão (empresas e departamentos). */
  cfgDe(k) {
    const base = CARTOES_CONCILIACAO[k] || { rotulo: "", dia: 0, empresas: [] };
    const salvo = (CONFIG_CARTOES.dados.cartoes || {})[k] || {};
    return Object.assign({}, base, Array.isArray(salvo.empresas) ? { empresas: salvo.empresas.map(String) } : {},
      { departamentos: salvo.departamentos || {} });
  },

  async carregarConfig() {
    if (CONFIG_CARTOES.carregado) return;
    if (!CONFIG_CARTOES.carregando) {
      CONFIG_CARTOES.carregando = (async () => {
        let base = null;
        try {
          if (window.DadosNucleo) {
            const snap = await window.DadosNucleo.lerConfig(CONFIG_CARTOES.DOC[1], CONFIG_CARTOES.DOC[0]);
            if (snap && snap.exists()) base = snap.data() || null;
          }
        } catch (e) {
          console.warn("[Conciliação cartão] leitura das configurações", e);
        }
        if (!base) {
          try { base = JSON.parse(localStorage.getItem(CONFIG_CARTOES.LOCAL_KEY) || "null"); } catch (e) { base = null; }
        }
        if (base && base.cartoes) CONFIG_CARTOES.dados = base;
        CONFIG_CARTOES.carregado = true;
      })();
    }
    await CONFIG_CARTOES.carregando;
  },

  async gravarConfig() {
    const base = Object.assign({}, CONFIG_CARTOES.dados, { gravadoEm: new Date().toISOString() });
    let nuvem = false;
    try {
      if (window.DadosNucleo) {
        await window.DadosNucleo.gravarConfig(CONFIG_CARTOES.DOC[1], base, {}, CONFIG_CARTOES.DOC[0]);
        nuvem = true;
      }
    } catch (e) {
      console.warn("[Conciliação cartão] gravação das configurações", e);
    }
    try { localStorage.setItem(CONFIG_CARTOES.LOCAL_KEY, JSON.stringify(base)); } catch (e) {}
    return nuvem;
  },

  /** Chave do cartão físico de uma compra: final do cartão ou o nome do portador. */
  chaveCartao(l) {
    return l.final ? String(l.final) : "p:" + String(l.portador || "");
  },

  /** Departamento configurado para o cartão que fez a compra (ou null). */
  depDaCompra(l) {
    const d = this.cfg().departamentos || {};
    return d[this.chaveCartao(l)] || null;
  },

  /** O título pode ser desta compra pelo departamento? (sem departamento no cartão ou no título, pode) */
  depBate(l, t) {
    const d = this.depDaCompra(l);
    if (!d || !d.id || !Array.isArray(t.departamentos) || !t.departamentos.length) return true;
    return t.departamentos.some((x) => String(x.id) === String(d.id));
  },

  /** Empresa atendida pelo cartão c (Itaú Moura Leite só a 1, Terras de Itu só a 4, Clara todas menos a 4). */
  atendeEmpresa(c, empresaId) {
    const id = String(empresaId);
    return !c.empresas.length || c.empresas.indexOf(id) >= 0;
  },

  empresaDoCartao(empresaId) {
    return this.atendeEmpresa(this.cfg(), empresaId);
  },

  /**
   * Título que vence no dia de outro cartão da mesma empresa (ou na segunda, se cair no fim de semana).
   * Com a fatura desse cartão importada, só alerta se o valor bater com uma compra dela.
   */
  alertaOutroCartao(t) {
    const v = String(t.vencimento || "");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return "";
    const avisos = [];
    Object.keys(CARTOES_CONCILIACAO).forEach((k) => {
      if (k === this.CARTAO) return;
      const c = this.cfgDe(k);
      if (!this.atendeEmpresa(c, t.empresaId)) return;
      const j = this.janela(v.slice(0, 8) + String(c.dia).padStart(2, "0"));
      if (v < j.ini || v > j.fim) return;
      const app = window[c.app];
      const f = app && app.state && app.state.fatura;
      if (f && f.vencimento && f.vencimento.slice(0, 7) === v.slice(0, 7)) {
        const l = f.linhas.find((x) => x.tipo === "compra" && this.bateValor(x, t.valor));
        if (l) avisos.push("Bate com compra do cartão " + c.rotulo + " (" + this.dataBr(l.data).slice(0, 5) + " " + l.estabelecimento + ")");
        return;
      }
      avisos.push("Pode ser do cartão " + c.rotulo + ", que vence dia " + c.dia);
    });
    return avisos.join(" · ");
  },

  /** Portadores desta fatura com regra de reembolso (ex.: "Alisson Brandao" → título REEM do Alisson). */
  reembolsosDaFatura(fatura) {
    const out = [];
    if (!fatura) return out;
    this.REEMBOLSOS.forEach((rb) => {
      [...new Set(fatura.linhas.filter((l) => l.tipo === "compra" && rb.re.test(l.portador)).map((l) => l.portador))]
        .forEach((portador) => out.push({ nome: rb.nome, portador, re: rb.re }));
    });
    return out;
  },

  /** Título de reembolso (documento REEM) no nome de um portador com regra de reembolso. */
  ehReembolso(b, reemb) {
    const doc = String(b.documentIdentificationId || "").trim().toUpperCase();
    if (doc.indexOf("REEM") !== 0) return false;
    const credor = String(b.creditorName || "");
    return reemb.some((rb) => rb.re.test(credor) && this.parecido(rb.portador, credor) >= 0.5);
  },

  /** Confere se o arquivo é do cartão desta aba (conta do Itaú) e diz qual aba usar quando não for. */
  validarArquivo(fatura) {
    const c = this.cfg();
    if (c.banco === "itau") {
      if (fatura.banco !== "itau") throw new Error("Este arquivo não parece uma fatura do Itaú. Use o Excel baixado no Itaú Empresas.");
      if (c.conta && fatura.conta && fatura.conta !== c.conta) {
        const outro = Object.keys(CARTOES_CONCILIACAO).map((k) => CARTOES_CONCILIACAO[k]).find((x) => x.conta === fatura.conta);
        throw new Error("Este arquivo é da conta " + fatura.conta + (outro ? " (" + outro.rotulo + "). Importe na aba \"Conciliar " + outro.rotulo + "\"." : ", que não está cadastrada."));
      }
    } else if (fatura.banco === "itau") {
      throw new Error("Este arquivo é uma fatura do Itaú. Importe na aba do Itaú da conta " + (fatura.conta || "") + ".");
    }
  },

  /** Primeiro e último dia do mês do vencimento. */
  mesDe(venc) {
    const d = new Date(venc + "T12:00:00");
    const fim = new Date(d.getFullYear(), d.getMonth() + 1, 0, 12);
    return { ini: venc.slice(0, 8) + "01", fim: venc.slice(0, 8) + String(fim.getDate()).padStart(2, "0") };
  },

  /** Próximo dia de vencimento do cartão depois da última compra (quando a planilha não traz o vencimento). */
  vencimentoSugerido(linhas) {
    const dia = this.cfg().dia;
    const ult = linhas.map((l) => l.data).filter(Boolean).sort().pop();
    if (!dia || !ult) return "";
    const d = new Date(ult + "T12:00:00");
    let x = new Date(d.getFullYear(), d.getMonth(), dia, 12);
    if (x <= d) x = new Date(d.getFullYear(), d.getMonth() + 1, dia, 12);
    return x.getFullYear() + "-" + String(x.getMonth() + 1).padStart(2, "0") + "-" + String(x.getDate()).padStart(2, "0");
  },

  /* ---------- utilitários ---------- */
  esc(v) {
    return String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  },

  cent(v) {
    if (typeof v === "number") return Number.isFinite(v) ? Math.round(v * 100) : 0;
    let s = String(v == null ? "" : v).replace(/[R$\s]/g, "");
    if (!s) return 0;
    if (s.indexOf(",") >= 0) s = s.replace(/\./g, "").replace(",", ".");
    const n = Number(s);
    return Number.isFinite(n) ? Math.round(n * 100) : 0;
  },

  brl(c) {
    const v = (Number(c) || 0) / 100;
    const s = Math.abs(v).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return (v < 0 ? "-" : "") + "R$ " + s;
  },

  dataBr(iso) {
    const s = String(iso || "").slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s.slice(8, 10) + "/" + s.slice(5, 7) + "/" + s.slice(0, 4) : "—";
  },

  somarDias(iso, dias) {
    const d = new Date(String(iso).slice(0, 10) + "T12:00:00");
    if (isNaN(d.getTime())) return "";
    d.setDate(d.getDate() + dias);
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  },

  difDias(a, b) {
    const x = new Date(String(a).slice(0, 10) + "T12:00:00").getTime();
    const y = new Date(String(b).slice(0, 10) + "T12:00:00").getTime();
    return Number.isFinite(x) && Number.isFinite(y) ? Math.round(Math.abs(x - y) / 86400000) : 999;
  },

  /** Texto comparável: sem acento, minúsculo, só letras, números e espaço. Caractere estragado some. */
  chave(s) {
    return String(s == null ? "" : s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
      .replace(/[^a-z0-9$ ]/g, "").replace(/\s+/g, " ").trim();
  },

  /** Data da Clara: 17/Jun/2026, 17/06/2026, 2026-06-17 ou número de data do Excel. */
  dataIso(v) {
    if (v instanceof Date && !isNaN(v.getTime())) return v.toISOString().slice(0, 10);
    if (typeof v === "number" && v > 20000 && v < 80000) {
      const d = new Date(Math.round((v - 25569) * 86400000));
      return d.toISOString().slice(0, 10);
    }
    const s = String(v == null ? "" : v).trim();
    let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return m[1] + "-" + m[2] + "-" + m[3];
    m = s.match(/^(\d{1,2})[\/\-. ]([A-Za-zÀ-ú]{3})[A-Za-zÀ-ú]*\.?[\/\-. ](\d{2,4})/);
    if (m) {
      const mes = this.MESES[this.chave(m[2]).slice(0, 3)];
      const ano = m[3].length === 2 ? "20" + m[3] : m[3];
      if (mes) return ano + "-" + String(mes).padStart(2, "0") + "-" + m[1].padStart(2, "0");
    }
    m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
    if (m) return (m[3].length === 2 ? "20" + m[3] : m[3]) + "-" + m[2].padStart(2, "0") + "-" + m[1].padStart(2, "0");
    return "";
  },

  /* ---------- leitura da fatura ---------- */
  /** Coluna da aba Transações pelo começo do nome (aceita nome com acento estragado). */
  colunas(cab) {
    const k = cab.map((c) => this.chave(c));
    const achar = (teste) => k.findIndex((x) => x && teste(x));
    return {
      data: achar((x) => x.indexOf("data da trans") === 0 || x === "data"),
      aprovacao: achar((x) => x.indexOf("data de aprov") === 0),
      cartao: achar((x) => x.indexOf("cart") === 0),
      usuario: achar((x) => x.indexOf("usu") === 0 || x.indexOf("portador") === 0),
      estabelecimento: (() => {
        const i = achar((x) => x.indexOf("estabelec") === 0);
        return i >= 0 ? i : achar((x) => /^(lancamento|descricao|historico|local|nome do estab)/.test(x));
      })(),
      tipo: achar((x) => x.indexOf("tipo") === 0),
      autorizacao: achar((x) => x.indexOf("autoriz") >= 0),
      valorMoeda: achar((x) => x.indexOf("valor") === 0 && x.indexOf("estrang") >= 0),
      moeda: achar((x) => x.indexOf("da moeda") >= 0 && x.indexOf("valor") !== 0),
      cambio: achar((x) => x.indexOf("taxa de c") === 0),
      valor: (() => {
        const i = achar((x) => x.indexOf("valor em r") === 0 || x === "valor");
        return i >= 0 ? i : achar((x) => x.indexOf("valor") === 0 && !/estrang|dolar|us\$|usd|em us/.test(x));
      })(),
      parcela: achar((x) => x.indexOf("parcela") === 0),
      iof: achar((x) => x === "iof")
    };
  },

  /** Linha de cabeçalho da lista de compras: tem data, descrição/estabelecimento e valor. */
  ehCabecalho(cel) {
    const k = cel.map((c) => (typeof c === "string" ? this.chave(c) : ""));
    const tem = (re) => k.some((x) => re.test(x));
    if (tem(/^data da trans/) && tem(/^estabelec/)) return true;
    return tem(/^data( |$)/) && tem(/^(estabelec|lancamento|descricao|historico)/) && tem(/^valor/);
  },

  /** Fatura em Excel do Itaú Empresas: cabeçalho com agência/conta, blocos por portador ("NOME - FINAL 1234"). */
  ehItau(rows) {
    return rows.slice(0, 15).some((r) => r.some((c) => typeof c === "string" && (/ag.{0,3}ncia\s*\/\s*conta/i.test(c) || /^logotipo ita/i.test(c))));
  },

  lerItau(rows, nomeArquivo) {
    const capa = {};
    let conta = "", agencia = "", empresa = "", cnpj = "", cartaoNome = "", vencimento = "";
    let portador = "Não informado", final = "", secao = "", col = null;
    const vistos = {};
    const linhas = [];
    rows.forEach((r, i) => {
      const cel = r.map((c) => (typeof c === "string" ? c.trim() : c));
      const textos = cel.filter((c) => typeof c === "string" && c);
      textos.forEach((t) => {
        const m = t.match(/conta:?\s*(\d+)\s*\/\s*(\d+)/i);
        if (m && /ag/i.test(t)) {
          agencia = m[1]; conta = m[2];
          if (!empresa && typeof cel[0] === "string" && cel[0] !== t) empresa = cel[0];
        }
        if (/^\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}$/.test(t)) cnpj = t;
        if (!cartaoNome && /^ITAU /i.test(t) && /\d{4}\.X/i.test(t)) cartaoNome = t;
      });
      const iv = cel.findIndex((c) => typeof c === "string" && this.chave(c) === "vencimento");
      if (iv >= 0 && rows[i + 1]) { const d = this.dataIso(rows[i + 1][iv]); if (d) vencimento = d; }
      const prim = cel.find((c) => c !== "" && c != null);
      if (prim == null) return;
      const k = typeof prim === "string" ? this.chave(prim) : "";
      const ultimoNum = [...cel].reverse().find((c) => typeof c === "number");
      if (typeof prim === "string") {
        const mp = prim.match(/^(.*?)\s*-\s*FINAL\s*([\d*]+)/i);
        if (mp) { portador = mp[1].trim(); final = mp[2].replace(/\D/g, "").slice(-4); return; }
        if (/^lan.{0,3}amentos nacionais/.test(k)) { secao = "nacional"; if (ultimoNum != null && !linhas.length) capa.nacionais = this.cent(ultimoNum); return; }
        if (/^lan.{0,3}amentos internacionais/.test(k)) { secao = "internacional"; if (ultimoNum != null && !linhas.length) capa.internacionais = this.cent(ultimoNum); return; }
        if (/^produtos/.test(k)) { secao = "encargos"; return; }
        if (k.indexOf("total da fatura") === 0 && capa.totalFatura == null && ultimoNum != null) capa.totalFatura = this.cent(ultimoNum);
        if (/^total de lan.{0,3}amentos$/.test(k) && ultimoNum != null) capa.totalLancamentos = this.cent(ultimoNum);
        if (k === "data") {
          const ach = (re) => cel.findIndex((c) => typeof c === "string" && re.test(this.chave(c)));
          col = { desc: ach(/^descri/), valor: ach(/^valor/), local: ach(/^moeda local/), global: ach(/^moeda global/), cot: ach(/^cota/) };
          return;
        }
      }
      if (!col || col.valor < 0) return;
      const data = this.dataIso(prim);
      const desc0 = String(cel[col.desc] == null ? "" : cel[col.desc]).trim();
      const v = cel[col.valor];
      if (!data || !desc0 || v === "" || v == null) return;
      const valor = this.cent(v);
      const mpar = desc0.match(/\s*(\d{2})\/(\d{2})$/);
      const parcela = mpar ? mpar[1] + "/" + mpar[2] : "";
      const estab = mpar ? desc0.slice(0, desc0.length - mpar[0].length).trim() || desc0 : desc0;
      const kd = this.chave(estab);
      let tipo = "compra";
      let tipoTexto = secao === "internacional" ? "Compra internacional" : "Compra";
      if (/^pagamento/.test(kd)) { tipo = "pagamento"; tipoTexto = "Pagamento"; }
      else if (valor < 0 || /^estorno/.test(kd)) { tipo = "estorno"; tipoTexto = "Estorno"; }
      else if (/^iof/.test(kd)) { tipo = "outro"; tipoTexto = "IOF"; }
      else if (/^anuidade/.test(kd) || secao === "encargos") { tipo = "outro"; tipoTexto = "Tarifa/encargo"; }
      const base = [data, "", final, valor].join("|");
      vistos[base] = (vistos[base] || 0) + 1;
      linhas.push({
        id: base + "|" + vistos[base],
        data,
        aprovacao: "",
        final,
        portador,
        estabelecimento: estab,
        tipo,
        tipoTexto,
        autorizacao: "",
        valor,
        iof: 0,
        moeda: secao === "internacional" && col.global >= 0 ? "US$" : "",
        valorMoeda: secao === "internacional" && col.global >= 0 ? String(cel[col.global]) : "",
        parcela
      });
    });
    if (!linhas.length) throw new Error("Não achei lançamentos na fatura do Itaú.");
    const quem = (window.AppState && window.AppState.currentUser) || {};
    return {
      arquivo: String(nomeArquivo || "fatura"),
      importadoEm: new Date().toISOString(),
      importadoPor: String(quem.name || quem.email || ""),
      banco: "itau",
      agencia,
      conta,
      cnpj,
      cartaoNome,
      empresa: empresa || "",
      inicio: "",
      corte: "",
      vencimento: vencimento || this.vencimentoSugerido(linhas),
      vencimentoSugerido: !vencimento,
      capa,
      linhas
    };
  },

  lerPlanilha(buffer, nomeArquivo) {
    if (!window.XLSX) throw new Error("O leitor de planilhas não carregou. Recarregue a página.");
    const ehTexto = /\.(csv|txt)$/i.test(String(nomeArquivo || ""));
    let wb;
    if (ehTexto) {
      let texto = new TextDecoder("utf-8").decode(buffer);
      if (texto.indexOf("�") >= 0) texto = new TextDecoder("windows-1252").decode(buffer);
      wb = XLSX.read(texto.replace(/^﻿/, ""), { type: "string", raw: true });
    } else {
      wb = XLSX.read(buffer, { type: "array" });
    }
    if (wb.SheetNames.length) {
      const primeira = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: "" });
      if (this.ehItau(primeira)) return this.lerItau(primeira, nomeArquivo);
    }
    const capa = {};
    let linhasTx = null;
    let cab = null;
    let inicioDados = 0;
    wb.SheetNames.forEach((nome) => {
      const rows = XLSX.utils.sheet_to_json(wb.Sheets[nome], { header: 1, raw: true, defval: "" });
      rows.forEach((r, i) => {
        const cel = r.map((c) => (typeof c === "string" ? c.trim() : c));
        const rotIdx = cel.findIndex((c) => typeof c === "string" && c);
        if (rotIdx < 0) return;
        const rot = this.chave(cel[rotIdx]);
        const val = cel.slice(rotIdx + 1).find((c) => c !== "" && c != null);
        if (!linhasTx && this.ehCabecalho(cel)) {
          linhasTx = rows;
          cab = cel;
          inicioDados = i + 1;
          return;
        }
        if (val == null) return;
        if (rot === "empresa") capa.empresa = String(val);
        else if (rot.indexOf("vencimento") === 0) capa.vencimento = this.dataIso(val);
        else if (rot.indexOf("data de corte") === 0) capa.corte = this.dataIso(val);
        else if (rot.indexOf("data de in") === 0) capa.inicio = this.dataIso(val);
        else if (rot === "compras") capa.compras = this.cent(val);
        else if (rot.indexOf("total a pagar") === 0) capa.totalPagar = this.cent(val);
        else if (rot.indexOf("comiss") === 0) capa.comissoes = this.cent(val);
        else if (rot === "reembolso") capa.reembolso = this.cent(val);
      });
    });
    if (!linhasTx) throw new Error("Não achei a lista de compras. A planilha precisa ter colunas de data, estabelecimento (ou lançamento/descrição) e valor.");
    const c = this.colunas(cab);
    if (c.valor < 0) throw new Error("Não achei a coluna de valor na planilha.");
    const pegar = (r, i) => (i >= 0 ? r[i] : "");
    const vistos = {};
    const linhas = [];
    linhasTx.slice(inicioDados).forEach((r) => {
      const data = this.dataIso(pegar(r, c.data));
      const estab = String(pegar(r, c.estabelecimento) || "").trim();
      if (!data || !estab) return;
      const tipoTxt = this.chave(pegar(r, c.tipo));
      const valor = this.cent(pegar(r, c.valor));
      let tipo = "compra";
      if (tipoTxt.indexOf("pagamento") === 0 || (c.tipo < 0 && /^(pagamento|pagto|pag fatura|pgto)/.test(this.chave(estab)))) tipo = "pagamento";
      else if (tipoTxt.indexOf("reembolso") === 0 || tipoTxt.indexOf("estorno") === 0 || valor < 0) tipo = "estorno";
      else if (tipoTxt && tipoTxt.indexOf("compra") !== 0) tipo = "outro";
      const final = String(pegar(r, c.cartao) || "").replace(/\D/g, "").slice(-4);
      const aut = String(pegar(r, c.autorizacao) || "").trim();
      const base = [data, aut, final, valor].join("|");
      vistos[base] = (vistos[base] || 0) + 1;
      linhas.push({
        id: base + "|" + vistos[base],
        data,
        aprovacao: this.dataIso(pegar(r, c.aprovacao)),
        final,
        portador: String(pegar(r, c.usuario) || "").trim() || "Não informado",
        estabelecimento: estab,
        tipo,
        tipoTexto: String(pegar(r, c.tipo) || "").trim(),
        autorizacao: aut,
        valor,
        iof: this.cent(pegar(r, c.iof)),
        moeda: String(pegar(r, c.moeda) || "").trim(),
        valorMoeda: pegar(r, c.valorMoeda) === "" ? "" : String(pegar(r, c.valorMoeda)),
        parcela: String(pegar(r, c.parcela) || "").trim()
      });
    });
    if (!linhas.length) throw new Error("A planilha não tem transações.");
    const quem = (window.AppState && window.AppState.currentUser) || {};
    return {
      arquivo: String(nomeArquivo || "fatura"),
      importadoEm: new Date().toISOString(),
      importadoPor: String(quem.name || quem.email || ""),
      empresa: capa.empresa || "",
      inicio: capa.inicio || "",
      corte: capa.corte || "",
      vencimento: capa.vencimento || this.vencimentoSugerido(linhas),
      vencimentoSugerido: !capa.vencimento,
      capa,
      linhas
    };
  },

  /* ---------- Sienge ---------- */
  ehCartao(tipoId, tipoNome) {
    if (String(tipoId) === "19") return true;
    const t = String(tipoNome || "");
    return /cart[aã]o/i.test(t) && !/cr[eé]dito em conta/i.test(t);
  },

  ehPrevisao(bill) {
    const f = String(bill.forecastDocument == null ? "" : bill.forecastDocument).trim().toUpperCase();
    if (f === "S" || f === "TRUE") return true;
    const doc = String(bill.documentIdentificationId || "").trim().toUpperCase();
    return !!this.DOC_PREVISAO[doc] || /PREVIS/i.test(String(bill.documentIdentificationName || ""));
  },

  /** Dia do vencimento da fatura; em sábado ou domingo, vai até a segunda-feira seguinte. */
  janela(venc) {
    const d = new Date(venc + "T12:00:00").getDay();
    const extra = d === 6 ? 2 : (d === 0 ? 1 : 0);
    return { ini: this.somarDias(venc, -this.FOLGA_DIAS), fim: this.somarDias(venc, this.FOLGA_DIAS + extra) };
  },

  async lerParcelas(billId) {
    const res = await window.siengeFetchWithRetry("/bills/" + encodeURIComponent(billId) + "/installments?limit=200&offset=0", 4);
    const lista = (res && (res.results || res.data)) || (Array.isArray(res) ? res : []);
    return Array.isArray(lista) ? lista : [];
  },

  /** Lista de parcelas do outcome do Sienge num intervalo de vencimento. */
  async lerOutcome(ini, fim) {
    const ep = "/bulk-data/v1/outcome?startDate=" + ini + "&endDate=" + fim
      + "&selectionType=D&correctionIndexerId=0&correctionDate=" + fim;
    const res = await window.siengeFetchWithRetry(ep, 4);
    return ((res && res.data) || (Array.isArray(res) ? res : [])).filter((b) => b && b.billId != null);
  },

  /** Mesmo dia no mês anterior/seguinte: vencimento das outras faturas (em fim de semana, até a segunda). */
  outrasFaturas(venc) {
    const d = new Date(venc + "T12:00:00");
    return [-1, 1].map((m) => {
      const x = new Date(d.getFullYear(), d.getMonth() + m, d.getDate(), 12);
      const iso = x.getFullYear() + "-" + String(x.getMonth() + 1).padStart(2, "0") + "-" + String(x.getDate()).padStart(2, "0");
      return this.janela(iso);
    });
  },

  /**
   * Título com vencimento em outra data só interessa se lembrar alguma compra da fatura (nome parecido e
   * valor igual; título de cartão também com valor até 5% diferente). Títulos que vencem no dia da fatura
   * anterior ou da seguinte ficam de fora: são dessas faturas (assinaturas mensais repetem valor e nome).
   */
  lembraCompra(b, compras, venc) {
    const valor = this.cent(b.originalAmount) - this.cent(b.discountAmount);
    if (valor <= 0) return false;
    const vence = String(b.dueDate || "").slice(0, 10);
    if (this.outrasFaturas(venc).some((j) => vence >= j.ini && vence <= j.fim)) return false;
    const previsao = this.ehPrevisao(b);
    const credor = String(b.creditorName || "");
    return compras.some((l) => {
      if (this.bateValor(l, valor)) return this.parecido(l.estabelecimento, credor) >= 0.34;
      if (previsao) return false;
      const dif = Math.min(Math.abs(valor - l.valor), Math.abs(valor - l.valor - (l.iof || 0)));
      return dif <= Math.max(100, l.valor * 0.05) && this.parecido(l.estabelecimento, credor) >= 0.5;
    });
  },

  async buscarSienge() {
    const s = this.state;
    const venc = s.fatura && s.fatura.vencimento;
    if (!venc) { s.sienge.erro = "Informe o vencimento da fatura para buscar no Sienge."; this.render(); return; }
    if (typeof window.siengeFetchWithRetry !== "function") { s.sienge.erro = "A consulta ao Sienge não está disponível. Recarregue a página."; this.render(); return; }
    const gen = (this._gen = (this._gen || 0) + 1);
    s.sienge = { titulos: null, buscando: true, progresso: "Buscando os títulos que vencem em " + this.dataBr(venc) + "…", erro: "", lidoEm: "", vencimento: venc };
    this.render();
    try {
      const { ini, fim } = this.janela(venc);
      const bills = await this.lerOutcome(ini, fim);
      if (gen !== this._gen) return;
      // Outras datas: quem cadastrou pode ter posto outro vencimento. Só entram os que lembram alguma compra.
      const avisos = [];
      const compras = s.fatura.linhas.filter((l) => l.tipo === "compra");
      const reemb = this.reembolsosDaFatura(s.fatura);
      const od = this.OUTRAS_DATAS;
      const mes = this.mesDe(venc);
      let outros = [];
      try {
        s.sienge.progresso = "Procurando títulos parecidos com outro vencimento em " + this.dataBr(venc).slice(3) + "…";
        this.pintarProgresso();
        const antes = ini > mes.ini ? await this.lerOutcome(mes.ini, this.somarDias(ini, -1)) : [];
        if (gen !== this._gen) return;
        const depois = fim < mes.fim ? await this.lerOutcome(this.somarDias(fim, 1), mes.fim) : [];
        if (gen !== this._gen) return;
        outros = antes.concat(depois).filter((b) => this.empresaDoCartao(b.companyId) && (this.lembraCompra(b, compras, venc) || this.ehReembolso(b, reemb)));
        if (outros.length > od.maximo) {
          avisos.push("Muitos títulos parecidos em outras datas: só os " + od.maximo + " de vencimento mais próximo entraram.");
          outros.sort((a, b) => this.difDias(a.dueDate, venc) - this.difDias(b.dueDate, venc));
          outros = outros.slice(0, od.maximo);
        }
      } catch (e) {
        if (gen !== this._gen) return;
        avisos.push("Não foi possível procurar títulos com outro vencimento (" + ((e && e.message) || "o Sienge não respondeu") + ").");
        outros = [];
      }
      const todos = bills.filter((b) => this.empresaDoCartao(b.companyId)).map((b) => ({ b, fora: false })).concat(outros.map((b) => ({ b, fora: true })));
      // Previsão não tem forma de pagamento: entra direto, sem consultar as parcelas.
      const ids = [...new Set(todos.filter((x) => !this.ehPrevisao(x.b)).map((x) => String(x.b.billId)))];
      const formas = {};
      const fila = ids.slice();
      let feitos = 0;
      let falhas = 0;
      const worker = async () => {
        while (fila.length && gen === this._gen) {
          const id = fila.shift();
          try {
            (await this.lerParcelas(id)).forEach((p) => {
              const num = p.installmentNumber != null ? p.installmentNumber : p.installmentId;
              formas[id + "|" + num] = { id: p.paymentTypeId, nome: p.paymentType || "", situacao: p.situation || "" };
            });
          } catch (e) {
            falhas += 1;
          }
          feitos += 1;
          if (feitos % 5 === 0 || !fila.length) {
            s.sienge.progresso = "Conferindo a forma de pagamento: " + feitos + " de " + ids.length + " títulos…";
            this.pintarProgresso();
          }
        }
      };
      await Promise.all([worker(), worker(), worker()]);
      if (gen !== this._gen) return;
      const titulos = [];
      const vistos = new Set();
      todos.forEach(({ b, fora }) => {
        const k = String(b.billId) + "|" + String(b.installmentId);
        if (vistos.has(k)) return;
        vistos.add(k);
        const f = formas[k] || null;
        const cartao = !!(f && this.ehCartao(f.id, f.nome));
        const previsao = !cartao && this.ehPrevisao(b) && !(f && f.id != null && String(f.id) !== "");
        const reembolso = this.ehReembolso(b, reemb);
        if (!cartao && !previsao && !reembolso) return;
        const valor = this.cent(b.originalAmount) - this.cent(b.discountAmount);
        const saldo = this.cent(b.balanceAmount);
        titulos.push({
          chave: k,
          titulo: String(b.billId),
          parcela: String(b.installmentId),
          valor,
          pago: saldo <= 0 || (Array.isArray(b.payments) && b.payments.length > 0),
          vencimento: String(b.dueDate || "").slice(0, 10),
          foraData: fora,
          emissao: String(b.issueDate || "").slice(0, 10),
          credor: String(b.creditorName || "").trim(),
          credorId: String(b.creditorId || ""),
          documento: [String(b.documentIdentificationId || "").trim(), String(b.documentNumber || "").trim()].filter(Boolean).join(" "),
          departamentos: (Array.isArray(b.departamentsCosts) ? b.departamentsCosts : [])
            .map((d) => ({ id: String(d && d.id != null ? d.id : ""), nome: String((d && d.name) || "").trim() })).filter((d) => d.id),
          empresaId: String(b.companyId || ""),
          empresa: String(b.companyName || "").trim(),
          tipo: cartao ? "cartao" : (previsao ? "previsao" : "reembolso"),
          reembolso,
          forma: f ? String(f.nome || "") : ""
        });
      });
      if (falhas) avisos.unshift(falhas + " título(s) não responderam na consulta da forma de pagamento e ficaram de fora. Atualize para tentar de novo.");
      s.sienge = {
        titulos,
        buscando: false,
        progresso: "",
        erro: avisos.join(" "),
        lidoEm: new Date().toISOString(),
        vencimento: venc
      };
    } catch (e) {
      if (gen !== this._gen) return;
      s.sienge = { titulos: null, buscando: false, progresso: "", erro: (e && e.message) || "O Sienge não respondeu.", lidoEm: "", vencimento: venc };
    }
    this.render();
  },

  pintarProgresso() {
    const el = document.getElementById(this.ROOT + "-progresso");
    if (el) el.textContent = this.state.sienge.progresso || "";
  },

  /* ---------- cruzamento ---------- */
  tokens(s) {
    let t = this.chave(String(s || "").replace(/[*_.\-\/]/g, " "));
    t = t.split(" ").map((w) => this.APELIDOS[w] || w).join(" ");
    const vazias = this.PALAVRAS_VAZIAS;
    return [...new Set(t.split(" ").filter((w) => w.length >= 3 && vazias.indexOf(w) < 0 && !/^\d+$/.test(w)))];
  },

  /**
   * 0 a 1: quanto o estabelecimento da fatura lembra o credor do Sienge.
   * Palavra igual, começo igual (BIZUNGAO / BIZUNGA) ou palavra contida no nome todo junto
   * (MJPRESS em "M J PRESS ASSISTENCIA", AUTOPOSTOPANORAMA em "Auto Posto Panorama").
   */
  parecido(estab, credor) {
    const a = this.tokens(estab);
    const b = this.tokens(credor);
    if (!a.length || !b.length) return 0;
    const juntoA = this.chave(estab).replace(/ /g, "");
    const juntoB = this.chave(credor).replace(/ /g, "");
    const casa = (x, ys, junto) => ys.some((y) => x === y || (x.length >= 4 && y.length >= 4 && (x.indexOf(y) === 0 || y.indexOf(x) === 0)))
      || (x.length >= 5 && junto.indexOf(x) >= 0);
    let iguais = 0;
    a.forEach((x) => { if (casa(x, b, juntoB)) iguais += 1; });
    let iguaisB = 0;
    b.forEach((y) => { if (casa(y, a, juntoA)) iguaisB += 1; });
    return Math.min(1, Math.max(iguais, iguaisB) / Math.min(a.length, b.length));
  },

  /** Loja que vende produtos de vários fornecedores numa compra só (uma compra pode virar vários títulos). */
  ehMarketplace(estab) {
    return /mercado ?livre|mercadoli|mercado\*|meli|amazon|amzn|shopee|magalu|mlp\*|aliexpress|shein|americanas|kabum|casas ?bahia|carrefour|netshoes|submarino/i.test(String(estab || ""));
  },

  /** Valor da compra bate com o título: igual, ou igual somando o IOF. */
  bateValor(linha, valor) {
    if (Math.abs(linha.valor - valor) <= 1) return true;
    return linha.iof > 0 && Math.abs(linha.valor + linha.iof - valor) <= 1;
  },

  /** Combinações de títulos que somam o valor da compra (compra com vários fornecedores). */
  combinacoes(alvo, pool) {
    const itens = pool.slice().sort((a, b) => b.valor - a.valor);
    const out = [];
    const escolha = [];
    let passos = 0;
    const sufixo = new Array(itens.length + 1).fill(0);
    for (let i = itens.length - 1; i >= 0; i--) sufixo[i] = sufixo[i + 1] + itens[i].valor;
    const dfs = (i, resto) => {
      if (out.length >= 30 || ++passos > 250000) return;
      if (Math.abs(resto) <= 1 && escolha.length >= 2) { out.push(escolha.slice()); return; }
      if (escolha.length >= 8 || i >= itens.length || resto < -1 || sufixo[i] < resto - 1) return;
      for (let j = i; j < itens.length; j++) {
        if (itens[j].valor > resto + 1) continue;
        escolha.push(itens[j]);
        dfs(j + 1, resto - itens[j].valor);
        escolha.pop();
        if (out.length >= 30 || passos > 250000) return;
      }
    };
    dfs(0, alvo);
    return out;
  },

  motivoData(t) {
    return "No Sienge vence em " + this.dataBr(t.vencimento) + ", não no vencimento da fatura";
  },

  conciliar() {
    const s = this.state;
    const fatura = s.fatura;
    const titulos = ((s.sienge && s.sienge.titulos) || []).filter((t) => this.empresaDoCartao(t.empresaId));
    const porChave = new Map(titulos.map((t) => [t.chave, t]));
    const usados = new Set();
    const res = {};
    const compras = fatura ? fatura.linhas.filter((l) => l.tipo === "compra") : [];
    // Alerta de outro cartão: recalculado a cada vez (a fatura do outro cartão pode ter sido importada depois).
    titulos.forEach((t) => { t.outroCartao = this.alertaOutroCartao(t); });
    const dono = new Map();
    // 1) vínculos feitos à mão (inclusive "sem título")
    compras.forEach((l) => {
      const m = s.manual[l.id];
      if (!m) return;
      const lista = (m.titulos || []).map((k) => porChave.get(k) || (m.cache && m.cache[k]) || null).filter(Boolean);
      lista.forEach((t) => { usados.add(t.chave); dono.set(t.chave, l.portador); });
      res[l.id] = { situacao: lista.length ? "confirmado" : "sem", titulos: lista, como: lista.length ? "manual" : "semTitulo", por: m.por, em: m.em };
    });
    const livres = () => titulos.filter((t) => !usados.has(t.chave));
    // 1b) reembolso de viagem: todas as compras do portador (ex.: Alisson) contra um título REEM no nome dele
    const reembolsos = [];
    this.reembolsosDaFatura(fatura).forEach((rb) => {
      const linhas = compras.filter((l) => l.portador === rb.portador);
      const estornos = fatura.linhas.filter((l) => l.tipo === "estorno" && l.portador === rb.portador);
      const bruto = linhas.reduce((n, l) => n + l.valor + (l.iof || 0), 0);
      const liquido = bruto + estornos.reduce((n, l) => n + l.valor, 0);
      const alvos = [liquido, bruto];
      const cand = titulos.filter((t) => t.reembolso && this.parecido(rb.portador, t.credor) >= 0.5
        && (!usados.has(t.chave) || dono.get(t.chave) === rb.portador));
      const bate = (v) => alvos.some((a) => Math.abs(a - v) <= 1);
      let escolha = cand.filter((t) => bate(t.valor)).slice(0, 1);
      if (!escolha.length && cand.length > 1 && bate(cand.reduce((n, t) => n + t.valor, 0))) escolha = cand;
      const resumo = linhas.length + " compra(s) de " + rb.portador + " somam " + this.brl(liquido);
      let r;
      if (escolha.length) {
        const fora = escolha.find((t) => t.foraData);
        r = { situacao: fora ? "conferir" : "ok", titulos: escolha, como: "reembolso",
          motivo: "Reembolso: " + resumo + ", igual ao título REEM" + (fora ? " · " + this.motivoData(fora) : "") };
      } else if (cand.length) {
        const perto = cand.slice().sort((a, b) => Math.abs(a.valor - liquido) - Math.abs(b.valor - liquido))[0];
        escolha = [perto];
        r = { situacao: "conferir", titulos: escolha, como: "reembolso",
          motivo: "Reembolso: " + resumo + ", mas o título REEM " + perto.titulo + " é de " + this.brl(perto.valor) + " (diferença " + this.brl(perto.valor - liquido) + ")" };
      } else {
        r = { situacao: "sem", titulos: [], como: "reembolsoFalta",
          motivo: "Financeiro deve gerar um título REEM do " + rb.nome + " no valor de " + this.brl(liquido) };
      }
      escolha.forEach((t) => usados.add(t.chave));
      linhas.forEach((l) => { if (!res[l.id]) res[l.id] = Object.assign({}, r); });
      reembolsos.push({ nome: rb.nome, portador: rb.portador, compras: linhas.length, liquido, situacao: r.situacao, como: r.como, motivo: r.motivo, titulos: escolha });
    });
    // 2) valor igual, 1 para 1: melhor par primeiro (nome parecido, título de cartão, emissão perto da compra)
    const pares = [];
    compras.forEach((l) => {
      if (res[l.id]) return;
      livres().forEach((t) => {
        if (!this.bateValor(l, t.valor) || !this.depBate(l, t)) return;
        const sim = this.parecido(l.estabelecimento, t.credor);
        const pontos = sim * 10 + (t.tipo === "cartao" ? 3 : 0) + (t.foraData ? 0 : 4)
          + Math.max(0, 2 - this.difDias(l.data, t.emissao) / 5);
        pares.push({ l, t, sim, pontos });
      });
    });
    pares.sort((a, b) => b.pontos - a.pontos);
    pares.forEach((p) => {
      if (res[p.l.id] || usados.has(p.t.chave)) return;
      // Previsão é estimativa: valor igual só vale com fornecedor parecido.
      if (p.t.tipo === "previsao" && p.sim < 0.34) return;
      usados.add(p.t.chave);
      const firme = p.t.tipo === "cartao" && p.sim >= 0.34 && !p.t.foraData && !p.t.outroCartao;
      const motivos = [];
      if (p.sim < 0.34) motivos.push("Valor igual, nome do fornecedor diferente");
      else if (p.t.foraData) motivos.push("Valor igual");
      else if (p.t.outroCartao) motivos.push("Valor igual");
      if (p.t.foraData) motivos.push(this.motivoData(p.t));
      if (p.t.outroCartao) motivos.push(p.t.outroCartao);
      res[p.l.id] = { situacao: firme ? "ok" : "conferir", titulos: [p.t], como: "valor", motivo: firme ? "" : motivos.join(" · ") };
    });
    // 3) valor próximo com fornecedor parecido: cartão até 5% (mín. R$ 1,00), previsão até 25%
    const proximos = [];
    compras.forEach((l) => {
      if (res[l.id]) return;
      livres().forEach((t) => {
        const sim = this.parecido(l.estabelecimento, t.credor);
        if (sim < 0.5 || !this.depBate(l, t)) return;
        const alvo = Math.abs(t.valor - l.valor) <= Math.abs(t.valor - l.valor - l.iof) ? l.valor : l.valor + l.iof;
        const dif = Math.abs(t.valor - alvo);
        const limite = t.tipo === "previsao" ? alvo * 0.25 : Math.max(100, alvo * 0.05);
        if (dif > limite) return;
        proximos.push({ l, t, dif, pontos: sim * 10 - dif / Math.max(1, alvo) * 20 + (t.tipo === "cartao" ? 3 : 0) + (t.foraData ? 0 : 4) });
      });
    });
    proximos.sort((a, b) => b.pontos - a.pontos);
    proximos.forEach((p) => {
      if (res[p.l.id] || usados.has(p.t.chave)) return;
      usados.add(p.t.chave);
      res[p.l.id] = {
        situacao: "conferir", titulos: [p.t], como: "proximo",
        motivo: (p.t.tipo === "previsao" ? "Previsão com valor diferente em " : "Valor diferente em ") + this.brl(p.dif)
          + (p.t.foraData ? " · " + this.motivoData(p.t) : "") + (p.t.outroCartao ? " · " + p.t.outroCartao : "")
      };
    });
    // 4) soma de vários títulos de cartão, só em compra de marketplace (Mercado Livre, Amazon, Shopee...).
    // Só títulos da mesma empresa, emitidos perto da compra e que não lembram outro estabelecimento da fatura.
    const lembraOutra = (t, l) => compras.some((o) => o !== l && this.parecido(o.estabelecimento, t.credor) >= 0.5);
    compras.filter((l) => !res[l.id] && this.ehMarketplace(l.estabelecimento)).sort((a, b) => a.valor - b.valor).forEach((l) => {
      const base = livres().filter((t) => t.tipo === "cartao" && !t.foraData && !t.outroCartao && t.valor > 0 && t.valor < l.valor
        && (!t.emissao || this.difDias(l.data, t.emissao) <= 15) && !lembraOutra(t, l) && this.depBate(l, t));
      const porEmpresa = {};
      base.forEach((t) => { (porEmpresa[t.empresaId] = porEmpresa[t.empresaId] || []).push(t); });
      let combos = [];
      Object.keys(porEmpresa).forEach((emp) => {
        const pool = porEmpresa[emp].slice(0, 40);
        if (pool.length < 2) return;
        combos = combos.concat(this.combinacoes(l.valor, pool));
        if (l.iof > 0) combos = combos.concat(this.combinacoes(l.valor + l.iof, pool));
      });
      if (!combos.length) return;
      const nota = (c) => c.reduce((n, t) => n + this.parecido(l.estabelecimento, t.credor) * 3 + (t.emissao ? Math.max(0, 2 - this.difDias(l.data, t.emissao) / 3) : 0), 0) / c.length - c.length * 0.1;
      combos.sort((a, b) => nota(b) - nota(a));
      const melhor = combos[0];
      melhor.forEach((t) => usados.add(t.chave));
      res[l.id] = {
        situacao: "conferir", titulos: melhor, como: "soma",
        motivo: "Soma de " + melhor.length + " títulos" + (combos.length > 1 ? " (há outras combinações com a mesma soma)" : "")
      };
    });
    compras.forEach((l) => { if (!res[l.id]) res[l.id] = { situacao: "sem", titulos: [], como: "" }; });
    // Título de outra data que não casou com nenhuma compra não é desta fatura: não entra na sobra.
    const sobra = titulos.filter((t) => !usados.has(t.chave) && !t.foraData);
    // Títulos guardados nos vínculos feitos à mão: alerta recalculado para mostrar na tela.
    Object.keys(res).forEach((id) => res[id].titulos.forEach((t) => { if (!porChave.has(t.chave)) t.outroCartao = this.alertaOutroCartao(t); }));
    return { res, sobra, compras, reembolsos };
  },

  /* ---------- gravação ---------- */
  async carregar() {
    if (this.state.carregando) return;
    this.state.carregando = true;
    let base = null;
    try {
      if (window.DadosNucleo) {
        const snap = await window.DadosNucleo.lerConfig(this.DOC[1], this.DOC[0]);
        if (snap && snap.exists()) base = snap.data() || null;
      }
    } catch (e) {
      console.warn("[Conciliação cartão] leitura", e);
    }
    if (!base) {
      try { base = JSON.parse(localStorage.getItem(this.LOCAL_KEY) || "null"); } catch (e) { base = null; }
    }
    if (base && base.fatura && Array.isArray(base.fatura.linhas)) {
      this.state.fatura = base.fatura;
      this.state.manual = base.manual || {};
    }
    this.state.carregado = true;
    this.state.carregando = false;
  },

  async gravar() {
    const base = { fatura: this.state.fatura, manual: this.state.manual, gravadoEm: new Date().toISOString() };
    let nuvem = false;
    try {
      if (window.DadosNucleo && JSON.stringify(base).length < 900000) {
        await window.DadosNucleo.gravarConfig(this.DOC[1], base, {}, this.DOC[0]);
        nuvem = true;
      }
    } catch (e) {
      console.warn("[Conciliação cartão] gravação", e);
    }
    try { localStorage.setItem(this.LOCAL_KEY, JSON.stringify(base)); } catch (e) {}
    this.state.aviso = nuvem ? "" : "A conciliação ficou salva só neste navegador. A equipe não vê até a conexão com o banco do Integra voltar.";
    return nuvem;
  },

  auditar(acao, resumo) {
    if (typeof window.logCrmAudit === "function") {
      window.logCrmAudit({ action: acao, module: "Cartão de crédito", status: "ok", summary: "[" + this.cfg().rotulo + "] " + resumo });
    }
  },

  usuario() {
    const u = (window.AppState && window.AppState.currentUser) || {};
    return String(u.name || u.email || "");
  },

  /* ---------- ações ---------- */
  async aoArquivo(input) {
    const file = input && input.files && input.files[0];
    if (input) input.value = "";
    if (!file) return;
    const s = this.state;
    if (file.size > 20 * 1024 * 1024) { s.erro = "O arquivo passa de 20 MB."; this.render(); return; }
    s.lendo = true;
    s.erro = "";
    this.render();
    try {
      const fatura = this.lerPlanilha(await file.arrayBuffer(), file.name);
      this.validarArquivo(fatura);
      const mesmaFatura = s.fatura && s.fatura.vencimento && s.fatura.vencimento === fatura.vencimento;
      if (!mesmaFatura) s.manual = {};
      s.fatura = fatura;
      s.aberto = null;
      s.sienge = { titulos: null, buscando: false, progresso: "", erro: "", lidoEm: "", vencimento: "" };
      await this.gravar();
      this.auditar("CARTAO_FATURA_IMPORTADA", fatura.arquivo + " · vencimento " + this.dataBr(fatura.vencimento) + " · " + fatura.linhas.length + " lançamento(s)");
      s.lendo = false;
      if (fatura.vencimento) { this.buscarSienge(); return; }
    } catch (e) {
      s.erro = (e && e.message) || String(e);
    }
    s.lendo = false;
    this.render();
  },

  async setVencimento(v) {
    const s = this.state;
    if (!s.fatura) return;
    s.fatura.vencimento = this.dataIso(v);
    await this.gravar();
    if (s.fatura.vencimento) this.buscarSienge(); else this.render();
  },

  setFiltro(campo, valor) {
    this.state.filtro[campo] = String(valor || "");
    if (campo === "busca") {
      clearTimeout(this._tBusca);
      this._tBusca = setTimeout(() => this.render(), 300);
      return;
    }
    this.render();
  },

  abrir(id) {
    const s = this.state;
    if (s.aberto === id) { s.aberto = null; this.render(); return; }
    s.aberto = id;
    const atual = this._ultimo && this._ultimo.res[id];
    s.painel = { busca: "", marcados: atual ? atual.titulos.map((t) => t.chave) : [] };
    this.render();
  },

  marcar(chave, on) {
    const p = this.state.painel;
    const set = new Set(p.marcados);
    if (on) set.add(chave); else set.delete(chave);
    p.marcados = [...set];
    this.render();
  },

  setBuscaPainel(v) {
    this.state.painel.busca = String(v || "");
    clearTimeout(this._tPainel);
    this._tPainel = setTimeout(() => this.render(), 250);
  },

  async salvarVinculo(id) {
    const s = this.state;
    const porChave = new Map(((s.sienge && s.sienge.titulos) || []).map((t) => [t.chave, t]));
    const cache = {};
    s.painel.marcados.forEach((k) => { if (porChave.get(k)) cache[k] = porChave.get(k); });
    s.manual[id] = { titulos: s.painel.marcados.slice(), cache, por: this.usuario(), em: new Date().toISOString() };
    s.aberto = null;
    await this.gravar();
    this.auditar("CARTAO_CONCILIACAO_VINCULO", id + " → " + (s.painel.marcados.join(", ") || "sem título"));
    this.render();
  },

  async confirmar(id) {
    const r = this._ultimo && this._ultimo.res[id];
    if (!r || !r.titulos.length) return;
    const cache = {};
    r.titulos.forEach((t) => { cache[t.chave] = t; });
    this.state.manual[id] = { titulos: r.titulos.map((t) => t.chave), cache, por: this.usuario(), em: new Date().toISOString() };
    await this.gravar();
    this.render();
  },

  async confirmarCertos() {
    const u = this._ultimo;
    if (!u) return;
    let n = 0;
    Object.keys(u.res).forEach((id) => {
      const r = u.res[id];
      if (r.situacao !== "ok") return;
      const cache = {};
      r.titulos.forEach((t) => { cache[t.chave] = t; });
      this.state.manual[id] = { titulos: r.titulos.map((t) => t.chave), cache, por: this.usuario(), em: new Date().toISOString() };
      n += 1;
    });
    if (!n) return;
    await this.gravar();
    this.render();
  },

  async desfazer(id) {
    delete this.state.manual[id];
    this.state.aberto = null;
    await this.gravar();
    this.render();
  },

  /* ---------- exportação ---------- */
  async exportarExcel() {
    if (!window.ExcelJS) { alert("Não foi possível gerar o Excel. Recarregue a página."); return; }
    const u = this._ultimo || this.conciliar();
    const f = this.state.fatura;
    const wb = new ExcelJS.Workbook();
    const moeda = '"R$" #,##0.00;-"R$" #,##0.00';
    const cab = (ws) => {
      ws.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
      ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1B8253" } };
    };
    const ws = wb.addWorksheet("Conciliação");
    ws.columns = [
      { header: "Data", key: "d", width: 12 }, { header: "Estabelecimento", key: "e", width: 34 }, { header: "Portador", key: "p", width: 24 },
      { header: "Final", key: "f", width: 8 }, { header: "Parcela", key: "pa", width: 8 }, { header: "Valor (R$)", key: "v", width: 14 },
      { header: "IOF (R$)", key: "i", width: 11 }, { header: "Situação", key: "s", width: 16 }, { header: "Título/parcela", key: "t", width: 14 },
      { header: "Credor no Sienge", key: "c", width: 36 }, { header: "Documento", key: "doc", width: 16 }, { header: "Empresa", key: "emp", width: 8 },
      { header: "Valor do título (R$)", key: "vt", width: 16 }, { header: "Vencimento do título", key: "vv", width: 14 }, { header: "Tipo", key: "ti", width: 12 }, { header: "Observação", key: "o", width: 50 }
    ];
    cab(ws);
    u.compras.forEach((l) => {
      const r = u.res[l.id];
      const base = { d: this.dataBr(l.data), e: l.estabelecimento, p: l.portador, f: l.final, pa: l.parcela, v: l.valor / 100, i: l.iof / 100, s: this.rotuloSituacao(r.situacao), o: r.motivo || "" };
      if (!r.titulos.length) { const row = ws.addRow(base); row.getCell("v").numFmt = moeda; row.getCell("i").numFmt = moeda; return; }
      r.titulos.forEach((t, i) => {
        const row = ws.addRow(Object.assign({}, i === 0 ? base : { s: "", o: "" }, {
          t: t.titulo + "/" + t.parcela, c: t.credor, doc: t.documento, emp: t.empresaId, vt: t.valor / 100, vv: this.dataBr(t.vencimento), ti: t.tipo === "cartao" ? "Cartão" : "Previsão"
        }));
        ["v", "i", "vt"].forEach((k) => { row.getCell(k).numFmt = moeda; });
      });
    });
    const ws2 = wb.addWorksheet("Títulos sem compra");
    ws2.columns = [
      { header: "Título/parcela", key: "t", width: 14 }, { header: "Credor", key: "c", width: 40 }, { header: "Documento", key: "doc", width: 16 },
      { header: "Empresa", key: "emp", width: 8 }, { header: "Emissão", key: "em", width: 12 }, { header: "Vencimento", key: "ve", width: 12 },
      { header: "Valor (R$)", key: "v", width: 14 }, { header: "Tipo", key: "ti", width: 12 }, { header: "Alerta", key: "al", width: 40 }
    ];
    cab(ws2);
    u.sobra.forEach((t) => {
      const row = ws2.addRow({ t: t.titulo + "/" + t.parcela, c: t.credor, doc: t.documento, emp: t.empresaId, em: this.dataBr(t.emissao), ve: this.dataBr(t.vencimento), v: t.valor / 100, ti: t.tipo === "cartao" ? "Cartão" : "Previsão", al: t.outroCartao || "" });
      row.getCell("v").numFmt = moeda;
    });
    const buf = await wb.xlsx.writeBuffer();
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
    a.download = "conciliacao-cartao-" + this.CARTAO + "_" + (f && f.vencimento || "fatura") + ".xlsx";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  },

  /* ---------- tela ---------- */
  rotuloSituacao(s) {
    return { ok: "Conciliada", confirmado: "Confirmada", conferir: "Conferir", sem: "Sem título" }[s] || s;
  },

  seloSituacao(r) {
    if (r.situacao === "confirmado") return `<span class="ccom-sit ccom-sit-pago" title="${this.esc("Confirmada por " + (r.por || "—"))}">Confirmada</span>`;
    if (r.situacao === "ok") return `<span class="ccom-sit ccom-sit-pago">Conciliada</span>`;
    if (r.situacao === "conferir") return `<span class="ccom-sit ccom-sit-prog" title="${this.esc(r.motivo || "")}">Conferir</span>`;
    if (r.como === "semTitulo") return `<span class="ccon-sem" title="${this.esc("Marcada sem título por " + (r.por || "—"))}">Sem título (confirmado)</span>`;
    return `<span class="cc-selo-alerta">Sem título</span>`;
  },

  tituloCurto(t) {
    const deps = (t.departamentos || []).map((d) => d.nome || d.id).join(", ");
    return `<div class="ccon-tit" title="${this.esc(t.credor + " · " + t.documento + " · empresa " + t.empresaId + (deps ? " · departamento " + deps : "") + (t.pago ? " · pago" : ""))}">`
      + `<strong>${this.esc(t.titulo)}/${this.esc(t.parcela)}</strong> ${this.esc(t.credor)}`
      + ` <small class="ccla-fx">${this.esc(t.documento)} · ${this.esc(this.brl(t.valor))}${t.tipo === "previsao" ? " · previsão" : ""}${t.tipo === "reembolso" ? " · reembolso" : ""}</small>`
      + (t.foraData ? ` <small class="ccon-outra-data">vence ${this.esc(this.dataBr(t.vencimento))}</small>` : "")
      + (t.outroCartao ? ` <small class="ccon-outra-data">${this.esc(t.outroCartao)}</small>` : "") + `</div>`;
  },

  painelHtml(l, u) {
    const s = this.state;
    const marcados = new Set(s.painel.marcados);
    const q = this.chave(s.painel.busca);
    const dosOutros = new Set();
    Object.keys(u.res).forEach((id) => { if (id !== l.id) u.res[id].titulos.forEach((t) => dosOutros.add(t.chave)); });
    const titulos = ((s.sienge && s.sienge.titulos) || []).filter((t) => marcados.has(t.chave) || !dosOutros.has(t.chave))
      .filter((t) => marcados.has(t.chave) || !q || this.chave([t.titulo, t.credor, t.documento, (t.valor / 100).toFixed(2).replace(".", ",")].join(" ")).indexOf(q) >= 0)
      .sort((a, b) => (marcados.has(b.chave) - marcados.has(a.chave)) || (this.depBate(l, b) - this.depBate(l, a)) || (this.parecido(l.estabelecimento, b.credor) - this.parecido(l.estabelecimento, a.credor)) || (Math.abs(a.valor - l.valor) - Math.abs(b.valor - l.valor)));
    const soma = ((s.sienge && s.sienge.titulos) || []).filter((t) => marcados.has(t.chave)).reduce((n, t) => n + t.valor, 0);
    const dif = soma - l.valor;
    const linhas = titulos.slice(0, 80).map((t) => `<label class="ccon-op">
        <input type="checkbox" ${marcados.has(t.chave) ? "checked" : ""} onchange="${this.NOME}.marcar('${this.esc(t.chave)}', this.checked)">
        <span class="ccon-op-tit">${this.esc(t.titulo)}/${this.esc(t.parcela)}</span>
        <span class="ccon-op-cred" title="${this.esc(t.credor)}">${this.esc(t.credor)}</span>
        <span class="ccla-fx">${this.esc(t.documento)} · emp. ${this.esc(t.empresaId)}${(t.departamentos || []).length ? " · " + this.esc(t.departamentos.map((d) => d.nome || d.id).join(", ")) : ""}${this.depBate(l, t) ? "" : ` · <b class="ccon-outra-data">outro departamento</b>`} · emissão ${this.esc(this.dataBr(t.emissao))}${t.tipo === "previsao" ? " · previsão" : ""}${t.foraData ? ` · <b class="ccon-outra-data">vence ${this.esc(this.dataBr(t.vencimento))}</b>` : ""}${t.outroCartao ? ` · <b class="ccon-outra-data">${this.esc(t.outroCartao)}</b>` : ""}</span>
        <span class="ccon-op-val">${this.esc(this.brl(t.valor))}</span>
      </label>`).join("");
    return `<tr class="ccon-painel-tr"><td colspan="7">
      <div class="ccon-painel">
        <div class="ccon-painel-topo">
          <input type="search" class="ccla-campo" id="ccon-busca-painel" placeholder="Buscar título, credor, documento ou valor…" value="${this.esc(s.painel.busca)}" oninput="${this.NOME}.setBuscaPainel(this.value)">
          <span class="ccon-soma${Math.abs(dif) <= 1 ? " is-ok" : ""}">Marcados: <strong>${this.esc(this.brl(soma))}</strong> · compra ${this.esc(this.brl(l.valor))}${Math.abs(dif) > 1 && marcados.size ? " · diferença " + this.esc(this.brl(dif)) : ""}</span>
        </div>
        <div class="ccon-ops">${linhas || `<p class="ccla-vazio">Nenhum título livre com essa busca.</p>`}</div>
        <div class="ccon-painel-acoes">
          <button type="button" class="btn btn-primary" onclick="${this.NOME}.salvarVinculo('${this.esc(l.id)}')"><i data-lucide="check"></i> ${marcados.size ? "Salvar vínculo" : "Marcar sem título"}</button>
          ${s.manual[l.id] ? `<button type="button" class="btn btn-secondary" onclick="${this.NOME}.desfazer('${this.esc(l.id)}')"><i data-lucide="rotate-ccw"></i> Voltar ao automático</button>` : ""}
          <button type="button" class="btn btn-secondary" onclick="${this.NOME}.abrir('${this.esc(l.id)}')">Fechar</button>
        </div>
      </div></td></tr>`;
  },

  tabelaHtml(u) {
    const s = this.state;
    const f = s.filtro;
    const q = this.chave(f.busca);
    const lista = u.compras.filter((l) => {
      const r = u.res[l.id];
      if (f.situacao === "pendentes" && (r.situacao === "ok" || r.situacao === "confirmado" || r.como === "semTitulo")) return false;
      if (f.situacao && f.situacao !== "pendentes" && r.situacao !== f.situacao) return false;
      if (f.portador && l.portador !== f.portador) return false;
      if (q && this.chave([l.estabelecimento, l.portador, l.final, (l.valor / 100).toFixed(2).replace(".", ",")].concat(r.titulos.map((t) => t.titulo + " " + t.credor)).join(" ")).indexOf(q) < 0) return false;
      return true;
    }).sort((a, b) => a.data.localeCompare(b.data) || a.estabelecimento.localeCompare(b.estabelecimento));
    const linhas = lista.map((l) => {
      const r = u.res[l.id];
      const extra = [l.parcela ? "parcela " + l.parcela : "", l.moeda ? l.moeda + " " + l.valorMoeda : "", l.iof ? "IOF " + this.brl(l.iof) : ""].filter(Boolean).join(" · ");
      const acoes = [];
      if (r.situacao === "conferir" || r.situacao === "ok") acoes.push({ icone: "check", title: "Confirmar este vínculo", onclick: `${this.NOME}.confirmar('${this.esc(l.id)}')` });
      acoes.push({ tipo: "editar", title: "Escolher os títulos desta compra", onclick: `${this.NOME}.abrir('${this.esc(l.id)}')` });
      const botoes = typeof window.botoesAcaoHtml === "function" ? window.botoesAcaoHtml(acoes) : "";
      const tr = `<tr class="${r.situacao === "sem" && r.como !== "semTitulo" ? "is-alerta" : ""}">
        <td class="is-center">${this.esc(this.dataBr(l.data))}</td>
        <td title="${this.esc(l.estabelecimento + (extra ? " · " + extra : ""))}">${this.esc(l.estabelecimento)}${extra ? ` <small class="ccla-fx">${this.esc(extra)}</small>` : ""}</td>
        <td title="${this.esc(l.portador)}">${this.esc(l.portador)} <small class="ccla-fx">•••• ${this.esc(l.final)}</small></td>
        <td class="is-right">${this.esc(this.brl(l.valor))}</td>
        <td>${this.seloSituacao(r)}${r.motivo ? `<small class="ccon-motivo" title="${this.esc(r.motivo)}">${this.esc(r.motivo)}</small>` : ""}</td>
        <td class="ccon-tits">${r.titulos.map((t) => this.tituloCurto(t)).join("") || `<span class="ccla-fx">—</span>`}</td>
        <td class="is-right tvig-acoes">${botoes}</td>
      </tr>`;
      return tr + (s.aberto === l.id ? this.painelHtml(l, u) : "");
    }).join("");
    return `<div class="cc-scroll ccon-scroll">
        <table class="cc-table ccon-table">
          <colgroup><col style="width:84px"><col style="width:22%"><col style="width:15%"><col style="width:96px"><col style="width:150px"><col><col style="width:84px"></colgroup>
          <thead><tr><th class="is-center">Data</th><th>Estabelecimento</th><th>Portador</th><th class="is-right">Valor</th><th>Situação</th><th>Título(s) no Sienge</th><th class="is-right">Ações</th></tr></thead>
          <tbody>${linhas || `<tr><td colspan="7" style="text-align:center;padding:30px;white-space:normal;">Nenhuma compra para exibir com esses filtros.</td></tr>`}</tbody>
        </table>
      </div>`;
  },

  sobraHtml(u) {
    const s = this.state;
    const cartao = u.sobra.filter((t) => t.tipo === "cartao");
    const prev = u.sobra.filter((t) => t.tipo === "previsao");
    const lista = s.mostrarPrevisoes ? cartao.concat(prev) : cartao;
    const linhas = lista.sort((a, b) => a.credor.localeCompare(b.credor)).map((t) => `<tr>
        <td class="is-center">${this.esc(t.titulo)}/${this.esc(t.parcela)}</td>
        <td title="${this.esc(t.credor)}">${this.esc(t.credor)}</td>
        <td>${this.esc(t.documento)}</td>
        <td class="is-center">${this.esc(t.empresaId)}</td>
        <td class="is-center">${this.esc(this.dataBr(t.emissao))}</td>
        <td class="is-center">${this.esc(this.dataBr(t.vencimento))}</td>
        <td class="is-right">${this.esc(this.brl(t.valor))}</td>
        <td style="white-space:normal;">${t.tipo === "cartao" ? "Cartão" : "Previsão"}${t.pago ? " · pago" : ""}${t.outroCartao ? ` <small class="ccon-outra-data" title="${this.esc(t.outroCartao)}">${this.esc(t.outroCartao.replace(/, que vence dia \d+/g, ""))}</small>` : ""}</td>
      </tr>`).join("");
    return `<section class="ccon-sobra">
        <div class="ccon-sobra-topo">
          <h4>Títulos do Sienge sem compra na fatura <small>${cartao.length} com forma cartão · ${this.esc(this.brl(cartao.reduce((n, t) => n + t.valor, 0)))}</small></h4>
          <label class="ccla-chip"><input type="checkbox" ${s.mostrarPrevisoes ? "checked" : ""} onchange="${this.NOME}.state.mostrarPrevisoes=this.checked;${this.NOME}.render()"> Mostrar também ${prev.length} previsão(ões) livres</label>
        </div>
        <p class="ccla-nota">Títulos com forma 19 (cartão de crédito) que vencem no dia da fatura${this.cfg().empresas.length ? " (empresas " + this.esc(this.cfg().empresas.join(", ")) + ")" : ""} e não bateram com nenhuma compra. Podem ser de outro cartão, de outra fatura ou estar com valor diferente.</p>
        <div class="cc-scroll" style="max-height:340px;">
          <table class="cc-table ccon-table">
            <colgroup><col style="width:100px"><col><col style="width:120px"><col style="width:64px"><col style="width:90px"><col style="width:90px"><col style="width:110px"><col style="width:110px"></colgroup>
            <thead><tr><th class="is-center">Título</th><th>Credor</th><th>Documento</th><th class="is-center">Emp.</th><th class="is-center">Emissão</th><th class="is-center">Vencimento</th><th class="is-right">Valor</th><th>Tipo</th></tr></thead>
            <tbody>${linhas || `<tr><td colspan="8" style="text-align:center;padding:30px;white-space:normal;">Nenhum título sobrando.</td></tr>`}</tbody>
          </table>
        </div>
      </section>`;
  },

  estilos() {
    return `<style>
      .ccon-topo{display:flex;flex-wrap:wrap;align-items:flex-end;gap:10px;}
      .ccon-topo .btn{height:40px;display:inline-flex;align-items:center;gap:6px;white-space:nowrap;margin:0;box-sizing:border-box;}
      .ccon-topo .btn svg{width:16px;height:16px;}
      .ccon-topo label.ccon-rot{display:block;font-size:.72rem;font-weight:700;color:#475569;text-transform:uppercase;margin:0 0 4px;}
      .ccon-topo .ccla-campo{height:40px;box-sizing:border-box;}
      .ccon-venc{flex:0 0 170px;}
      .ccon-kpis{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:8px;margin:0 0 10px;}
      .ccon-kpis .ccom-kpi{padding:10px 12px;border-left:4px solid #1b8253;}
      .ccon-kpis .ccom-kpi strong{font-size:1.1rem;margin-top:4px;}
      .ccon-kpis .ccom-kpi small{display:block;margin-top:2px;font-size:.7rem;color:#64748b;}
      .ccon-kpis .ccla-kpi-alerta{border-left-color:#d97706;background:#fffbeb;}
      .ccon-kpis .ccla-kpi-alerta strong{color:#b45309;}
      .ccon-kpis .ccon-kpi-erro{border-left-color:#dc2626;background:#fef2f2;}
      .ccon-kpis .ccon-kpi-erro strong{color:#b91c1c;}
      .ccon-filtros{display:flex;flex-wrap:wrap;gap:10px;align-items:flex-end;margin:0 0 10px;}
      .ccon-filtros label{display:block;font-size:.72rem;font-weight:700;color:#475569;text-transform:uppercase;margin:0 0 4px;}
      .ccon-filtros .ccla-f-sel{flex:0 1 260px;min-width:220px;}
      .ccon-filtros .ccon-f-busca{flex:1 1 260px;}
      .ccon-filtros .btn{height:40px;display:inline-flex;align-items:center;gap:6px;margin:0;box-sizing:border-box;}
      .ccon-filtros .btn svg{width:16px;height:16px;}
      .ccon-scroll{max-height:62vh;}
      .ccon-table td.ccon-tits{white-space:normal;overflow:visible;}
      .ccon-table td.tvig-acoes{overflow:visible;}
      .ccon-tit{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;line-height:1.5;}
      .ccon-motivo{display:block;color:#92400e;font-size:.66rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
      .ccon-sem{font-size:.7rem;color:#64748b;}
      .ccon-painel-tr td{background:#f8fafc !important;white-space:normal !important;overflow:visible !important;}
      .ccon-painel{padding:8px 4px;}
      .ccon-painel-topo{display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin:0 0 8px;}
      .ccon-painel-topo .ccla-campo{flex:1 1 320px;}
      .ccon-soma{font-size:.78rem;color:#b45309;}
      .ccon-soma.is-ok{color:#105436;}
      .ccon-ops{max-height:260px;overflow:auto;border:1px solid #e2e8f0;border-radius:8px;background:#fff;}
      .ccon-op{display:grid;grid-template-columns:22px 92px minmax(0,1fr) minmax(0,1.1fr) 110px;gap:8px;align-items:center;padding:5px 8px;border-bottom:1px solid #f1f5f9;font-size:.74rem;cursor:pointer;margin:0;}
      .ccon-op:hover{background:#e7f6ee;}
      .ccon-op-tit{font-weight:700;color:#105436;}
      .ccon-op-cred{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
      .ccon-op-val{text-align:right;font-variant-numeric:tabular-nums;}
      .ccon-painel-acoes{display:flex;gap:8px;margin-top:8px;}
      .ccon-painel-acoes .btn{height:36px;display:inline-flex;align-items:center;gap:6px;margin:0;}
      .ccon-painel-acoes .btn svg{width:15px;height:15px;}
      .ccon-sobra{margin-top:14px;}
      .ccon-outra-data{color:#b45309;font-weight:600;}
      .ccon-reemb p{margin:0 0 8px;}
      .ccon-config{margin-top:12px;}
      .ccon-config-emp{max-width:520px;margin:8px 0 4px;}
      .ccon-config-sub{margin:14px 0 2px;font-size:.85rem;color:#105436;}
      .ccon-config .cc-table td{overflow:visible;}
      .ccon-sobra-topo{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;margin:0 0 4px;}
      .ccon-sobra h4{margin:0;font-size:.85rem;color:#105436;}
      .ccon-sobra h4 small{font-weight:500;color:#64748b;margin-left:6px;}
      .ccon-capa{margin:8px 0 0;font-size:.78rem;color:#64748b;}
      .ccon-capa.is-alerta{color:#b45309;}
      @media (max-width:1200px){.ccon-kpis{grid-template-columns:repeat(3,minmax(0,1fr));}}
      @media (max-width:900px){.ccon-kpis{grid-template-columns:repeat(2,minmax(0,1fr));}}
    </style>`;
  },

  render() {
    const root = document.getElementById(this.ROOT);
    if (!root) return;
    const s = this.state;
    const f = s.fatura;
    const foco = document.activeElement && document.activeElement.id;
    const upload = `<label class="btn btn-primary" style="cursor:pointer;">
        <i data-lucide="${s.lendo ? "loader-2" : "upload"}"></i> ${s.lendo ? "Lendo a fatura..." : "Importar fatura " + this.esc(this.cfg().rotulo) + " (Excel ou CSV)"}
        <input type="file" accept=".xlsx,.xls,.csv,.txt" hidden ${s.lendo ? "disabled" : ""} onchange="${this.NOME}.aoArquivo(this)">
      </label>`;
    const topo = `<div class="ccon-topo">
        ${upload}
        ${f ? `<div class="ccon-venc"><label class="ccon-rot">Vencimento da fatura</label><input type="date" class="ccla-campo" value="${this.esc(f.vencimento)}" onchange="${this.NOME}.setVencimento(this.value)"></div>
        <button type="button" class="btn btn-primary cc-atualizar" ${s.sienge.buscando || !f.vencimento ? "disabled" : ""} onclick="${this.NOME}.buscarSienge()"><i data-lucide="refresh-cw"></i> Buscar no Sienge</button>
        <button type="button" class="btn btn-excel" ${s.sienge.titulos ? "" : "disabled"} onclick="${this.NOME}.exportarExcel()"><i data-lucide="download"></i> Excel</button>` : ""}
        <button type="button" class="btn btn-secondary" onclick="${this.NOME}.abrirConfig()" title="Empresas e departamentos deste cartão"><i data-lucide="settings"></i> Configurações</button>
      </div>`;
    let info;
    const c = this.cfg();
    const quais = c.empresas.length ? " das empresas " + c.empresas.join(", ") : "";
    if (!f) info = this.CARTAO === "clara"
      ? `<p class="ccla-info">Importe a fatura baixada da Clara (Excel com as abas Capa e Transações, ou CSV). O Integra procura no Sienge os títulos com forma de pagamento 19 (cartão de crédito) e as previsões que vencem no dia da fatura, e cruza com cada compra.</p>`
      : `<p class="ccla-info">Importe o Excel da fatura baixado no Itaú Empresas (conta ${this.esc(c.conta || "")}). O Integra procura no Sienge os títulos${this.esc(quais)} com forma de pagamento 19 (cartão de crédito) e as previsões que vencem no dia da fatura, e cruza com cada compra.</p>`;
    else {
      const capa = f.capa || {};
      const somaCompras = f.linhas.filter((l) => l.tipo === "compra").reduce((n, l) => n + l.valor, 0);
      const somaLanc = f.linhas.filter((l) => l.tipo !== "pagamento").reduce((n, l) => n + l.valor, 0);
      const bate = capa.compras == null || Math.abs(capa.compras - somaCompras) <= 1;
      const bateItau = capa.totalLancamentos == null || Math.abs(capa.totalLancamentos - somaLanc) <= 1;
      info = `<p class="ccla-info">${this.esc(f.arquivo)}${f.empresa ? " · " + this.esc(f.empresa) : ""}${f.conta ? " · conta " + this.esc(f.agencia + "/" + f.conta) : ""}${f.cartaoNome ? " · " + this.esc(f.cartaoNome) : ""}${f.inicio || f.corte ? " · período " + this.esc(this.dataBr(f.inicio)) + " a " + this.esc(this.dataBr(f.corte)) : ""} · importado em ${this.esc(this.dataBr(String(f.importadoEm).slice(0, 10)))}${f.importadoPor ? " por " + this.esc(f.importadoPor) : ""}</p>
        ${!bateItau ? `<p class="ccon-capa is-alerta">A soma dos lançamentos lidos (${this.esc(this.brl(somaLanc))}) é diferente do total de lançamentos da fatura (${this.esc(this.brl(capa.totalLancamentos))}).</p>` : ""}
        ${!bate ? `<p class="ccon-capa is-alerta">A soma das compras da lista (${this.esc(this.brl(somaCompras))}) é diferente do total de compras da capa da fatura (${this.esc(this.brl(capa.compras))}).</p>` : ""}
        ${!f.vencimento ? `<p class="ccla-erro">A planilha não trouxe o vencimento da fatura. Informe a data acima para buscar no Sienge.</p>` : ""}
        ${f.vencimento && f.vencimentoSugerido ? `<p class="ccon-capa is-alerta">A planilha não trouxe o vencimento: usei o dia ${c.dia} depois da última compra (${this.esc(this.dataBr(f.vencimento))}). Se estiver errado, troque a data acima.</p>` : ""}`;
    }
    let corpo = "";
    if (!s.carregado || s.carregando) corpo = `<div class="tvig-empty">Carregando...</div>`;
    else if (!f) corpo = `<div class="tvig-empty">Nenhuma fatura importada ainda.</div>`;
    else if (s.sienge.buscando) corpo = `<div class="tvig-empty"><span id="${this.ROOT}-progresso">${this.esc(s.sienge.progresso)}</span></div>`;
    else if (!s.sienge.titulos) corpo = `<div class="tvig-empty">${s.sienge.erro ? this.esc(s.sienge.erro) : "Clique em Buscar no Sienge para cruzar a fatura com os títulos."}</div>`;
    else corpo = this.corpoHtml();
    root.innerHTML = `${this.estilos()}
      <div class="search-filter-panel tvig-params ccom-params">
        <h3 class="tvig-section-title">Conciliar fatura do cartão ${this.esc(c.rotulo)} com o Sienge</h3>
        ${topo}
        ${info}
        ${s.aviso ? `<p class="ccla-aviso">${this.esc(s.aviso)}</p>` : ""}
        ${s.erro ? `<p class="ccla-erro">${this.esc(s.erro)}</p>` : ""}
        ${s.sienge.titulos && s.sienge.erro ? `<p class="ccla-aviso">${this.esc(s.sienge.erro)}</p>` : ""}
      </div>
      ${s.config && s.config.aberto ? this.configHtml() : ""}
      ${corpo}`;
    if (window.lucide) lucide.createIcons();
    if (s.config && s.config.aberto) this.ligarConfig();
    if (window.MlSelectUnico) {
      if (document.getElementById("ccon-f-sit")) MlSelectUnico.bind("ccon-f-sit", { onSelect: (v) => this.setFiltro("situacao", v === "__todos" ? "" : v) });
      if (document.getElementById("ccon-f-port")) MlSelectUnico.bind("ccon-f-port", { onSelect: (v) => this.setFiltro("portador", v === "__todos" ? "" : v) });
    }
    if (foco === "ccon-busca" || foco === "ccon-busca-painel") {
      const el = document.getElementById(foco);
      if (el) { const n = el.value.length; el.focus(); el.setSelectionRange(n, n); }
    }
  },

  /** Cartões físicos para a configuração de departamento: os da fatura importada e os já configurados. */
  cartoesDaFatura() {
    const mapa = new Map();
    const f = this.state.fatura;
    (f ? f.linhas : []).forEach((l) => {
      if (l.tipo !== "compra") return;
      const k = this.chaveCartao(l);
      if (!mapa.has(k)) mapa.set(k, { chave: k, portador: l.portador, final: l.final });
    });
    const deps = (this.state.config && this.state.config.departamentos) || this.cfg().departamentos || {};
    Object.keys(deps).forEach((k) => {
      if (!mapa.has(k) && deps[k]) mapa.set(k, { chave: k, portador: deps[k].portador || "", final: deps[k].final || "" });
    });
    return [...mapa.values()].sort((a, b) => String(a.portador).localeCompare(String(b.portador), "pt-BR"));
  },

  async abrirConfig() {
    const s = this.state;
    if (s.config && s.config.aberto) { s.config = null; this.render(); return; }
    await this.carregarConfig();
    const c = this.cfg();
    s.config = {
      aberto: true, empresas: c.empresas.slice(), departamentos: JSON.parse(JSON.stringify(c.departamentos || {})),
      empOpen: false, empQuery: "", listaEmp: null, listaDep: null, carregandoListas: true, erro: ""
    };
    this.render();
    // Listas do Sienge (com cache no Integra); sem elas, usa o que veio nos títulos já buscados.
    const titulos = (s.sienge && s.sienge.titulos) || [];
    let emps = [];
    let deps = [];
    try {
      if (window.SiengeAPI && typeof SiengeAPI.getCompanies === "function") {
        emps = ((await SiengeAPI.getCompanies()) || []).map((e) => ({ id: String(e.id), name: String(e.name || e.tradeName || e.companyName || "").trim() }));
      }
    } catch (e) { console.warn("[Conciliação cartão] empresas", e); }
    try {
      if (window.SiengeAPI && typeof SiengeAPI.getDepartments === "function") {
        deps = ((await SiengeAPI.getDepartments()) || []).map((d) => ({ id: String(d.id), nome: String(d.name || "").trim() }));
      }
    } catch (e) { console.warn("[Conciliação cartão] departamentos", e); }
    if (!emps.length) {
      const m = new Map();
      titulos.forEach((t) => { if (t.empresaId && !m.has(t.empresaId)) m.set(t.empresaId, { id: t.empresaId, name: t.empresa || "" }); });
      emps = [...m.values()];
    }
    if (!deps.length) {
      const m = new Map();
      titulos.forEach((t) => (t.departamentos || []).forEach((d) => { if (!m.has(d.id)) m.set(d.id, d); }));
      deps = [...m.values()];
    }
    // Empresas já escolhidas que não vieram na lista continuam aparecendo.
    (s.config ? s.config.empresas : []).forEach((id) => { if (!emps.some((e) => e.id === id)) emps.push({ id, name: "" }); });
    if (!s.config) return;
    s.config.listaEmp = emps;
    s.config.listaDep = deps.sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
    s.config.carregandoListas = false;
    if (!emps.length && !deps.length) s.config.erro = "Não consegui carregar as empresas e os departamentos do Sienge. Tente de novo em alguns minutos.";
    this.render();
  },

  configHtml() {
    const cf = this.state.config;
    const c = this.cfg();
    const empItens = (cf.listaEmp || []).map((e) => ({ id: e.id, label: e.id + " - " + (e.name || "").toUpperCase() }));
    const emp = window.MlEmpresaFilter ? MlEmpresaFilter.html({
      id: this.ROOT + "-cfg-emp", label: "Empresas que podem ter títulos neste cartão", items: empItens, selectedIds: cf.empresas,
      open: cf.empOpen, query: cf.empQuery, emptyMeansAll: true, emptyLabel: "Todas as empresas", literalAll: true
    }) : "";
    const cartoes = this.cartoesDaFatura();
    const linhas = cartoes.map((k, i) => `<tr>
        <td>${this.esc(k.portador || "—")}</td>
        <td class="is-center">${k.final ? "•••• " + this.esc(k.final) : "—"}</td>
        <td style="overflow:visible;">${window.MlSelectUnico ? MlSelectUnico.html({
          id: this.ROOT + "-cfg-dep-" + i, items: (cf.listaDep || []).map((d) => ({ id: d.id, label: d.nome })),
          selectedId: (cf.departamentos[k.chave] && cf.departamentos[k.chave].id) || "__nenhum",
          todos: { id: "__nenhum", label: "Sem departamento" }
        }) : ""}</td>
      </tr>`).join("");
    return `<section class="search-filter-panel tvig-params ccon-config">
        <h3 class="tvig-section-title">Configurações do cartão ${this.esc(c.rotulo)}</h3>
        ${cf.carregandoListas ? `<p class="ccla-info">Carregando empresas e departamentos do Sienge…</p>` : ""}
        ${cf.erro ? `<p class="ccla-erro">${this.esc(cf.erro)}</p>` : ""}
        <div class="ccon-config-emp">${emp}</div>
        <p class="ccla-nota">Só os títulos dessas empresas entram na busca e nos alertas "pode ser do cartão". Nenhuma marcada = todas as empresas.</p>
        <h4 class="ccon-config-sub">Departamento de cada cartão</h4>
        <p class="ccla-nota">Com o departamento definido, a compra só casa com título do mesmo departamento no Sienge (título sem departamento continua valendo).${cartoes.length ? "" : " Importe a fatura para listar os cartões."}</p>
        ${cartoes.length ? `<div class="cc-scroll" style="max-height:none;overflow:visible;">
          <table class="cc-table ccon-table">
            <colgroup><col style="width:34%"><col style="width:110px"><col></colgroup>
            <thead><tr><th>Portador</th><th class="is-center">Cartão</th><th>Departamento</th></tr></thead>
            <tbody>${linhas}</tbody>
          </table>
        </div>` : ""}
        <div class="ccon-painel-acoes">
          <button type="button" class="btn btn-primary" onclick="${this.NOME}.salvarConfig()"><i data-lucide="check"></i> Salvar configurações</button>
          <button type="button" class="btn btn-secondary" onclick="${this.NOME}.abrirConfig()">Cancelar</button>
        </div>
      </section>`;
  },

  ligarConfig() {
    const cf = this.state.config;
    const idEmp = this.ROOT + "-cfg-emp";
    if (window.MlEmpresaFilter && document.getElementById(idEmp)) {
      const todos = () => (cf.listaEmp || []).map((e) => e.id);
      MlEmpresaFilter.bind(idEmp, {
        toggleOpen: () => { cf.empOpen = !cf.empOpen; this.render(); },
        close: () => { if (!cf.empOpen) return; cf.empOpen = false; this.render(); },
        setQuery: (q) => { cf.empQuery = String(q || ""); this.render(); },
        toggleId: (id, on) => { const set = new Set(cf.empresas); if (on) set.add(String(id)); else set.delete(String(id)); cf.empresas = [...set]; this.render(); },
        selectAll: () => { cf.empresas = todos(); this.render(); },
        selectNone: () => { cf.empresas = []; this.render(); }
      });
      if (cf.empOpen) {
        const busca = document.getElementById(idEmp + "-search");
        if (busca && document.activeElement !== busca) { const n = busca.value.length; busca.focus(); busca.setSelectionRange(n, n); }
      }
    }
    if (window.MlSelectUnico) {
      this.cartoesDaFatura().forEach((k, i) => {
        const id = this.ROOT + "-cfg-dep-" + i;
        if (!document.getElementById(id)) return;
        MlSelectUnico.bind(id, {
          onSelect: (v) => {
            if (!v || v === "__nenhum") { delete cf.departamentos[k.chave]; return; }
            const d = (cf.listaDep || []).find((x) => x.id === String(v));
            cf.departamentos[k.chave] = { id: String(v), nome: d ? d.nome : "", portador: k.portador, final: k.final };
          }
        });
      });
    }
  },

  async salvarConfig() {
    const s = this.state;
    const cf = s.config;
    if (!cf) return;
    await this.carregarConfig();
    const antes = this.cfg().empresas.slice().sort().join(",");
    CONFIG_CARTOES.dados.cartoes = CONFIG_CARTOES.dados.cartoes || {};
    CONFIG_CARTOES.dados.cartoes[this.CARTAO] = {
      empresas: cf.empresas.map(String),
      departamentos: cf.departamentos,
      por: this.usuario(),
      em: new Date().toISOString()
    };
    const nuvem = await this.gravarConfig();
    const deps = Object.keys(cf.departamentos).map((k) => (cf.departamentos[k].portador || k) + " = " + (cf.departamentos[k].nome || cf.departamentos[k].id)).join("; ");
    this.auditar("CARTAO_CONFIGURACOES", "empresas " + (cf.empresas.join(", ") || "todas") + (deps ? " · departamentos: " + deps : ""));
    s.config = null;
    s.aviso = nuvem ? "" : "As configurações ficaram salvas só neste navegador. A equipe não vê até a conexão com o banco do Integra voltar.";
    const mudouEmpresas = antes !== this.cfg().empresas.slice().sort().join(",");
    // Empresa nova precisa de busca nova no Sienge; departamento vale na hora.
    if (mudouEmpresas && s.fatura && s.fatura.vencimento && s.sienge.titulos) { this.buscarSienge(); return; }
    this.render();
  },

  corpoHtml() {
    const s = this.state;
    const u = this.conciliar();
    this._ultimo = u;
    const conta = (pred) => u.compras.filter((l) => pred(u.res[l.id]));
    const soma = (lista) => lista.reduce((n, l) => n + l.valor, 0);
    const ok = conta((r) => r.situacao === "ok" || r.situacao === "confirmado");
    const conferir = conta((r) => r.situacao === "conferir");
    const sem = conta((r) => r.situacao === "sem" && r.como !== "semTitulo");
    const sobraCartao = u.sobra.filter((t) => t.tipo === "cartao");
    const outros = s.fatura.linhas.filter((l) => l.tipo !== "compra");
    const estornos = outros.filter((l) => l.tipo === "estorno");
    const tarifas = outros.filter((l) => l.tipo === "outro");
    const reembolsosHtml = (u.reembolsos || []).map((rb) => {
      if (rb.como === "reembolsoFalta") return `<p class="ccla-erro"><strong>${this.esc(rb.motivo)}</strong> (${rb.compras} compra(s) de ${this.esc(rb.portador)} nesta fatura, despesas de viagem sem nota).</p>`;
      if (rb.situacao === "conferir") return `<p class="ccla-aviso">${this.esc(rb.motivo)}</p>`;
      return `<p class="ccla-info">${this.esc(rb.motivo)} ${this.esc(rb.titulos.map((t) => t.titulo + "/" + t.parcela).join(", "))}.</p>`;
    }).join("");
    const certos = conta((r) => r.situacao === "ok").length;
    const sel = (id, label, itens, valor, todos) => window.MlSelectUnico
      ? MlSelectUnico.html({ id, label, items: itens, selectedId: valor || "__todos", todos: { id: "__todos", label: todos }, semId: true })
      : "";
    const portadores = [...new Set(u.compras.map((l) => l.portador))].sort((a, b) => a.localeCompare(b, "pt-BR")).map((p) => ({ id: p, label: p }));
    return `
      ${reembolsosHtml ? `<div class="ccon-reemb">${reembolsosHtml}</div>` : ""}
      <div class="ccon-kpis">
        <div class="ccom-kpi"><span>Compras na fatura</span><strong>${u.compras.length}</strong><small>${this.esc(this.brl(soma(u.compras)))}${estornos.length ? " · " + estornos.length + " estorno(s) de " + this.esc(this.brl(-soma(estornos))) + " à parte" : ""}${tarifas.length ? " · " + tarifas.length + " IOF/tarifa(s) de " + this.esc(this.brl(soma(tarifas))) + " à parte" : ""}</small></div>
        <div class="ccom-kpi"><span>Conciliadas</span><strong>${ok.length}</strong><small>${this.esc(this.brl(soma(ok)))}</small></div>
        <div class="ccom-kpi ccla-kpi-alerta"><span>Conferir</span><strong>${conferir.length}</strong><small>${this.esc(this.brl(soma(conferir)))} · soma de títulos, previsão ou valor próximo</small></div>
        <div class="ccom-kpi ccon-kpi-erro"><span>Sem título no Sienge</span><strong>${sem.length}</strong><small>${this.esc(this.brl(soma(sem)))}</small></div>
        <div class="ccom-kpi"><span>Títulos cartão sem compra</span><strong>${sobraCartao.length}</strong><small>${this.esc(this.brl(sobraCartao.reduce((n, t) => n + t.valor, 0)))} vencendo em ${this.esc(this.dataBr(s.sienge.vencimento))}</small></div>
      </div>
      <div class="ccon-filtros">
        <div class="ccla-f-sel">${sel("ccon-f-sit", "Situação", [
          { id: "pendentes", label: "Pendentes (conferir e sem título)" }, { id: "conferir", label: "Conferir" }, { id: "sem", label: "Sem título" },
          { id: "ok", label: "Conciliadas" }, { id: "confirmado", label: "Confirmadas" }], s.filtro.situacao, "Todas as situações")}</div>
        <div class="ccla-f-sel">${sel("ccon-f-port", "Portador", portadores, s.filtro.portador, "Todos os portadores")}</div>
        <div class="ccon-f-busca"><label>Buscar</label><input type="search" id="ccon-busca" class="ccla-campo" placeholder="Estabelecimento, portador, valor, título ou credor..." value="${this.esc(s.filtro.busca)}" oninput="${this.NOME}.setFiltro('busca', this.value)"></div>
        ${certos ? `<button type="button" class="btn btn-secondary" onclick="${this.NOME}.confirmarCertos()" title="Grava as ${certos} compras conciliadas automaticamente (valor igual e fornecedor parecido)"><i data-lucide="check-check"></i> Confirmar as ${certos} conciliadas</button>` : ""}
      </div>
      ${this.tabelaHtml(u)}
      ${this.sobraHtml(u)}`;
  },

  async init() {
    this.render();
    if (!this.state.carregado || !CONFIG_CARTOES.carregado) {
      await Promise.all([this.state.carregado ? null : this.carregar(), this.carregarConfig()]);
      this.render();
    }
    // A fatura dos outros cartões entra no alerta "bate com compra do cartão X".
    const irmaos = Object.keys(CARTOES_CONCILIACAO).map((k) => window[CARTOES_CONCILIACAO[k].app])
      .filter((a) => a && a !== this && !a.state.carregado && !a.state.carregando);
    if (irmaos.length) {
      await Promise.all(irmaos.map((a) => a.carregar()));
      this.render();
    }
  }
};

/** Cria a conciliação de um cartão (estado e gravação próprios). */
function criarConciliacaoCartao(cfg) {
  const app = Object.assign(Object.create(CartaoConciliacaoBase), cfg);
  app.state = app.estadoInicial();
  return app;
}

window.CARTOES_CONCILIACAO = CARTOES_CONCILIACAO;
window.CONFIG_CARTOES = CONFIG_CARTOES;
window.CartaoConciliacaoApp = criarConciliacaoCartao({
  NOME: "CartaoConciliacaoApp", ROOT: "ccon-root", CARTAO: "clara",
  DOC: ["cartao_clara", "conciliacao_atual"], LOCAL_KEY: "crm_cartao_conciliacao_v1"
});
window.CartaoItauMlApp = criarConciliacaoCartao({
  NOME: "CartaoItauMlApp", ROOT: "citml-root", CARTAO: "itau_ml",
  DOC: ["cartao_clara", "conciliacao_itau_99391"], LOCAL_KEY: "crm_cartao_conciliacao_itau_99391_v1"
});
window.CartaoItauTerrasApp = criarConciliacaoCartao({
  NOME: "CartaoItauTerrasApp", ROOT: "citte-root", CARTAO: "itau_terras",
  DOC: ["cartao_clara", "conciliacao_itau_99248"], LOCAL_KEY: "crm_cartao_conciliacao_itau_99248_v1"
});
