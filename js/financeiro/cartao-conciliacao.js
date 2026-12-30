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
 * boleto = a fatura é paga por boleto (Clara): o boleto anexado grava código de barras e beneficiário nos títulos.
 * Os Itaú estão em débito automático, sem boleto.
 * As empresas de cada cartão e o departamento de cada colaborador são trocados na tela Contas a Pagar ›
 * Cartão de crédito › Configurações (js/financeiro/cartao-config.js), gravados em CONFIG_CARTOES.
 */
const CARTOES_CONCILIACAO = {
  clara: { rotulo: "Clara", dia: 9, empresas: ["1", "28", "32", "36"], app: "CartaoConciliacaoApp", boleto: true },
  itau_ml: { rotulo: "Itaú Moura Leite", banco: "itau", conta: "99391", dia: 17, empresas: ["1"], app: "CartaoItauMlApp" },
  itau_terras: { rotulo: "Itaú Terras de Itu", banco: "itau", conta: "99248", dia: 9, empresas: ["4"], app: "CartaoItauTerrasApp" }
};

/**
 * Configurações gravadas para a equipe:
 *  - cartoes[k].empresas: empresas que podem ter títulos no cartão k;
 *  - colaboradores[chave do nome]: { nome, departamentos: [{ id, nome }] }, vale para todos os cartões da pessoa
 *    (formato antigo, com um só: departamento: { id, nome });
 *  - cartoes[k].departamentos: formato antigo (departamento por cartão físico), usado só se o colaborador não tiver.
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

  /**
   * Nomes diferentes da mesma empresa (fatura × Sienge), em mais de uma palavra: viram uma palavra só antes da comparação.
   * RD Station (fatura) = RD Gestão e Sistemas (Sienge).
   */
  MESMA_EMPRESA: [
    [/\brd (station|gestao)\b/g, "rdstation"],
    [/\b(maravilhas do lar|centerlar|center lar)\b/g, "centerlar"]
  ],

  estadoInicial() {
    return {
      carregado: false,
      carregando: false,
      lendo: false,
      erro: "",
      aviso: "",
      fatura: null,
      manual: {},
      // Fechamentos (faturas anteriores guardadas) e o que a fatura anterior já usou do Sienge.
      fechamentos: [],
      anterior: null,
      vendo: "",
      vendoMeta: null,
      atualGuardada: null,
      sienge: { titulos: null, buscando: false, progresso: "", erro: "", lidoEm: "", vencimento: "" },
      filtro: { situacao: "", portador: "", busca: "" },
      ordem: { campo: "data", dir: 1 },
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
    if (this.CONSULTA) return;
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

  /** Chave do colaborador nas Configurações: nome sem acento e minúsculo (Clara e Itaú escrevem diferente). */
  chaveColaborador(nome) {
    const k = this.chave(nome);
    const cols = (window.CONFIG_CARTOES && CONFIG_CARTOES.dados && CONFIG_CARTOES.dados.colaboradores) || {};
    if (!k || cols[k]) return k;
    // Mesmo colaborador com o nome escrito de outro jeito (ex.: Clara "Paulo Moura Leite", Itaú "PAULO JOSE FONSECA MOURA L").
    return Object.keys(cols).find((x) => this.mesmaPessoa(x, k)) || k;
  },

  /**
   * Compras "Sem título" da fatura atual, para o lembrete semanal por e-mail (api/_lib/cartao-lembrete.js).
   * Grava em cartao_clara/lembrete_pendentes_<cartão> só quando a lista muda. Fica de fora: compra marcada
   * "sem título (confirmado)", reembolso do Alisson (o Financeiro gera o REEM) e compra que não veio no último
   * arquivo. Só grava com a busca no Sienge feita para o vencimento da fatura e sem as previsões ligadas.
   */
  gravarPendencias(u) {
    if (this.CONSULTA) return;
    const s = this.state;
    const f = s.fatura;
    if (!u || !f || s.vendo || s.mostrarPrevisoes || !f.vencimento || s.sienge.vencimento !== f.vencimento) return;
    // Notas recebidas: a compra com NF leva o número e a chave (o lembrete anexa o PDF da nota).
    const g = this.notasEstado();
    if (!g.lido) { this.carregarNotas().then(() => { if (this.notasEstado().lista.length) this.render(); }); }
    this.cruzarNotas(u);
    const compras = u.compras.filter((l) => {
      const r = u.res[l.id];
      return r && r.situacao === "sem" && r.como !== "semTitulo" && r.como !== "reembolsoFalta" && !l.ausente;
    }).map((l) => ({
      chave: this.chaveColaborador(l.portador), portador: l.portador, email: l.email || "", final: l.final || "",
      data: l.data, estabelecimento: l.estabelecimento, valor: l.valor + (l.iof || 0),
      nf: this.notaDaCompra(l) ? { chave: this.notaDaCompra(l).chave, numero: this.notaDaCompra(l).numero } : null
    }));
    const assinatura = f.vencimento + "|" + JSON.stringify(compras);
    if (this._pendAssinatura === assinatura) return;
    this._pendAssinatura = assinatura;
    const base = { cartao: this.CARTAO, rotulo: this.cfg().rotulo, vencimento: f.vencimento, compras, atualizadoEm: new Date().toISOString(), por: this.usuario() };
    clearTimeout(this._pendTimer);
    this._pendTimer = setTimeout(() => {
      if (!window.DadosNucleo) return;
      window.DadosNucleo.gravarConfig("lembrete_pendentes_" + this.CARTAO, base, {}, this.DOC[0])
        .catch((e) => { this._pendAssinatura = ""; console.warn("[Cartão] pendências do lembrete", e); });
    }, 1500);
  },

  /**
   * Portador sem cadastro em Cartão de crédito › Configurações (nem departamento nem cartão gravados, nem o
   * departamento antigo por cartão físico): a compra mostra "Usuário novo, atualizar configurações".
   */
  usuarioNovo(l) {
    if (!l || !l.portador) return false;
    const cols = (CONFIG_CARTOES.dados && CONFIG_CARTOES.dados.colaboradores) || {};
    if (cols[this.chaveColaborador(l.portador)]) return false;
    const antigo = (this.cfg().departamentos || {})[this.chaveCartao(l)];
    return !(antigo && antigo.id);
  },

  /**
   * Dois nomes da mesma pessoa: mesmo primeiro nome, os nomes do meio do mais curto aparecem no mais longo
   * e o último sobrenome de um começa com o do outro (o Itaú corta o nome: "MOURA L").
   */
  mesmaPessoa(a, b) {
    const wa = this.chave(a).split(" ").filter(Boolean);
    const wb = this.chave(b).split(" ").filter(Boolean);
    if (wa.length < 2 || wb.length < 2 || wa[0] !== wb[0]) return wa.join(" ") === wb.join(" ");
    const [curto, longo] = wa.length <= wb.length ? [wa, wb] : [wb, wa];
    const meio = curto.slice(1, -1);
    if (!meio.every((w) => longo.slice(1, -1).indexOf(w) >= 0)) return false;
    const u1 = curto[curto.length - 1];
    const u2 = longo[longo.length - 1];
    return u1.indexOf(u2) === 0 || u2.indexOf(u1) === 0;
  },

  /**
   * Tela de consulta com FILTRO_DEP (Marketing › Cartão de crédito): só as compras e estornos de quem tem esse
   * departamento em Contas a Pagar › Cartão de crédito › Configurações. Tarifas e anuidade não são de ninguém: ficam de fora.
   */
  linhaVisivel(l) {
    if (!this.FILTRO_DEP) return true;
    if (!l || (l.tipo !== "compra" && l.tipo !== "estorno")) return false;
    return this.doDepartamento(l, this.FILTRO_DEP);
  },

  /** O portador da compra tem um departamento com esse nome nas Configurações? (vale para Clara e Itaú) */
  doDepartamento(l, nome) {
    const col = (CONFIG_CARTOES.dados.colaboradores || {})[this.chaveColaborador(l.portador)];
    let deps = this.depsDoColaborador(col);
    if (!deps.length) { const d = (this.cfg().departamentos || {})[this.chaveCartao(l)]; deps = d && d.id ? [d] : []; }
    const alvo = this.chave(nome);
    return deps.some((d) => this.chave(d.nome).indexOf(alvo) >= 0);
  },

  /** Departamentos do colaborador gravados nas Configurações (lista; aceita o formato antigo, com um só). */
  depsDoColaborador(col) {
    if (!col) return [];
    if (Array.isArray(col.departamentos)) return col.departamentos.filter((d) => d && d.id);
    return col.departamento && col.departamento.id ? [col.departamento] : [];
  },

  /**
   * Departamentos de quem fez a compra: os do colaborador, em Contas a Pagar › Cartão de crédito › Configurações.
   * Sem colaborador cadastrado, vale o departamento antigo gravado por cartão físico. Lista vazia = qualquer um.
   * Nos cartões Itaú a lista é sempre vazia.
   */
  depsDaCompra(l) {
    // Itaú: um cartão só para a empresa (não é por colaborador), então o departamento não filtra.
    if (this.cfg().banco === "itau") return [];
    const col = (CONFIG_CARTOES.dados.colaboradores || {})[this.chaveColaborador(l.portador)];
    const deps = this.depsDoColaborador(col);
    if (deps.length) return deps;
    const d = (this.cfg().departamentos || {})[this.chaveCartao(l)];
    return d && d.id ? [d] : [];
  },

  /**
   * Nome dado ao cartão nas Configurações (ex.: final 7130 = "Anúncios Avaré"). Procura primeiro nos cartões do
   * portador; se não achar, em qualquer colaborador com esse final.
   */
  nomeCartao(l) {
    const final = String((l && l.final) || "");
    if (!final) return "";
    const cols = CONFIG_CARTOES.dados.colaboradores || {};
    const achar = (c) => ((c && Array.isArray(c.cartoes) ? c.cartoes : []).find((x) => String(x.final) === final) || {}).nome || "";
    return achar(cols[this.chaveColaborador(l.portador)]) || Object.keys(cols).map((k) => achar(cols[k])).find(Boolean) || "";
  },

  /**
   * Continuação de compra parcelada: a fatura anterior deste cartão usou outra parcela do mesmo título e tinha a mesma
   * compra (loja parecida e mesmo valor, com até 5 centavos de arredondamento). O título já é conhecido desta compra,
   * então departamento e centro de custo não travam (Dani, 30/12/2026).
   */
  continuaParcelada(l, t) {
    const ant = this.state.anterior;
    if (!ant || !t || !t.titulo || Math.abs(l.valor - t.valor) > 5) return false;
    const outra = (ant.usados || []).some((k) => String(k).split("|")[0] === String(t.titulo) && k !== t.chave);
    return outra && (ant.compras || []).some((c) => Math.abs(c.v - l.valor) <= 5 && this.parecido(c.e, l.estabelecimento) >= 0.5
      && this.parecido(c.e, t.credor) >= 0.34);
  },

  /**
   * Centro de custo: se o título é de um centro de custo marcado em outro cartão (Configurações) e não no cartão
   * desta compra, não casa automaticamente (ex.: nota de Taguaí não vai para compra do cartão de Avaré).
   */
  ccBate(l, t) {
    // Itaú: um cartão só (do Paulo) usado por todos os departamentos e centros de custo, então não trava.
    if (this.cfg().banco === "itau") return true;
    const tIds = ((t && t.centrosCusto) || []).map((c) => String(c.id)).filter(Boolean);
    if (!tIds.length) return true;
    const cartoes = this._cartoesCc || this.cartoesComCentros();
    const toca = (c) => c.ids.some((id) => tIds.indexOf(id) >= 0);
    const meus = cartoes.filter((c) => c.final === String(l.final));
    if (meus.some(toca)) return true;
    return !cartoes.some((c) => c.final !== String(l.final) && toca(c)) || this.continuaParcelada(l, t);
  },

  /** O título pode ser desta compra pelo departamento? (sem departamento no colaborador ou no título, pode) */
  depBate(l, t) {
    const deps = this.depsDaCompra(l);
    if (!deps.length || !Array.isArray(t.departamentos) || !t.departamentos.length) return true;
    return t.departamentos.some((x) => deps.some((d) => String(d.id) === String(x.id))) || this.continuaParcelada(l, t);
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
      usuario: achar((x) => x.indexOf("usu") === 0 || x.indexOf("portador") === 0 || x === "titular"),
      estabelecimento: (() => {
        const i = achar((x) => x.indexOf("estabelec") === 0 || x === "comercio");
        return i >= 0 ? i : achar((x) => /^(lancamento|descricao|historico|local|nome do estab)/.test(x));
      })(),
      tipo: achar((x) => x.indexOf("tipo") === 0),
      autorizacao: (() => {
        const i = achar((x) => x.indexOf("codigo de autoriz") === 0);
        return i >= 0 ? i : achar((x) => x.indexOf("autoriz") >= 0 && x.indexOf("data") !== 0);
      })(),
      valorMoeda: achar((x) => x.indexOf("valor") === 0 && (x.indexOf("estrang") >= 0 || x === "valor original")),
      moeda: achar((x) => (x.indexOf("da moeda") >= 0 || x === "moeda original") && x.indexOf("valor") !== 0),
      periodo: achar((x) => x.indexOf("periodo de fat") === 0),
      // CSV da Clara: e-mail de quem tem o cartão (só serve de sugestão para o lembrete de despesas sem título).
      email: achar((x) => x.indexOf("email do titular") === 0 || x === "email"),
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
    if (tem(/^data da trans/) && tem(/^(estabelec|comercio$)/)) return true;
    return tem(/^data( |$)/) && tem(/^(estabelec|lancamento|descricao|historico)/) && tem(/^valor/);
  },

  /** Fatura em Excel do Itaú Empresas: cabeçalho com agência/conta, blocos por portador ("NOME - FINAL 1234"). */
  ehItau(rows) {
    return rows.slice(0, 15).some((r) => r.some((c) => typeof c === "string" && (/ag.{0,3}ncia\s*\/\s*conta/i.test(c) || /^logotipo ita/i.test(c))));
  },

  /**
   * IOF que vem em linha própria (Itaú e CSV da Clara: "IOF COMPRA INTERNACIONAL", no dia da compra ou até
   * alguns dias depois). Liga cada um à compra do mesmo cartão cujo valor dá o IOF mais próximo de 3,5%
   * (aceita de 3% a 7%). A compra passa a mostrar o IOF na coluna própria; a linha do IOF continua na fatura
   * (marcada com iofDe) e não é somada de novo nos totais.
   */
  ligarIof(linhas) {
    const dia = (d) => Date.parse(String(d).slice(0, 10) + "T00:00:00Z") / 86400000;
    linhas.filter((l) => l.tipo === "outro" && !l.iofDe && /^iof/.test(this.chave(l.estabelecimento)) && l.valor > 0).forEach((io) => {
      let melhor = null;
      linhas.forEach((c) => {
        if (c.tipo !== "compra" || c.iof > 0 || c.final !== io.final) return;
        const dd = dia(io.data) - dia(c.data);
        if (!(dd >= 0 && dd <= 5)) return;
        const taxa = io.valor / c.valor;
        if (taxa < 0.03 || taxa > 0.07) return;
        const nota = Math.abs(taxa - 0.035) + dd * 0.001;
        if (!melhor || nota < melhor.nota) melhor = { c, nota };
      });
      if (melhor) { melhor.c.iof = io.valor; melhor.c.iofSeparado = true; io.iofDe = melhor.c.id; }
    });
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
    this.ligarIof(linhas);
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
      texto = texto.replace(/^\uFEFF/, "");
      // CSV de transações da Clara: cada linha inteira vem entre aspas ("ID,""Data""," …): tira a casca.
      if (/^"[^"\r\n]*,""/.test(texto)) {
        texto = texto.split(/\r?\n/).map((l) => (/^".*"$/.test(l) ? l.slice(1, -1).replace(/""/g, '"') : l)).join("\n");
      }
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
    const periodos = {};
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
      // CSV da Clara: o IOF de compra internacional vem como lançamento próprio.
      else if (/^iof\b/.test(this.chave(estab))) tipo = "outro";
      const per = String(pegar(r, c.periodo) || "").split(/\s+-\s+/);
      if (per.length === 2) {
        const ini = this.dataIso(per[0]);
        const fim = this.dataIso(per[1]);
        if (ini && fim) periodos[ini + "|" + fim] = (periodos[ini + "|" + fim] || 0) + 1;
      }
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
        email: String(pegar(r, c.email) || "").trim().toLowerCase(),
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
    this.ligarIof(linhas);
    // Sem capa (CSV parcial): o período de faturamento ("03 Dec 2026 - 02 Jan 2027") dá o corte e o vencimento.
    const per = Object.keys(periodos).sort((a, b) => periodos[b] - periodos[a])[0];
    if (per && !capa.vencimento) {
      const [ini, fim] = per.split("|");
      if (!capa.inicio) capa.inicio = ini;
      if (!capa.corte) capa.corte = fim;
      const v = this.vencimentoAposCorte(fim);
      if (v) { capa.vencimento = v; capa.vencimentoPeloPeriodo = true; }
    }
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

  /** Primeiro dia de vencimento do cartão depois da data de corte. */
  vencimentoAposCorte(corte) {
    const dia = this.cfg().dia;
    if (!dia || !corte) return "";
    const d = new Date(corte + "T12:00:00");
    let x = new Date(d.getFullYear(), d.getMonth(), dia, 12);
    if (x <= d) x = new Date(d.getFullYear(), d.getMonth() + 1, dia, 12);
    return x.getFullYear() + "-" + String(x.getMonth() + 1).padStart(2, "0") + "-" + String(x.getDate()).padStart(2, "0");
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

  /** Título do vencimento da fatura anterior com valor e nome de alguma compra desta fatura. */
  lembraCompraAnterior(b, compras) {
    const valor = this.cent(b.originalAmount) - this.cent(b.discountAmount);
    if (valor <= 0 || this.ehPrevisao(b)) return false;
    const credor = String(b.creditorName || "");
    return compras.some((l) => this.bateValor(l, valor) && this.parecido(l.estabelecimento, credor) >= 0.34);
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
      let anteriores = [];
      try {
        s.sienge.progresso = "Procurando títulos parecidos com outro vencimento em " + this.dataBr(venc).slice(3) + "…";
        this.pintarProgresso();
        const antes = ini > mes.ini ? await this.lerOutcome(mes.ini, this.somarDias(ini, -1)) : [];
        if (gen !== this._gen) return;
        const depois = fim < mes.fim ? await this.lerOutcome(this.somarDias(fim, 1), mes.fim) : [];
        if (gen !== this._gen) return;
        outros = antes.concat(depois).filter((b) => this.empresaDoCartao(b.companyId) && (this.lembraCompra(b, compras, venc) || this.ehReembolso(b, reemb)));
        // Fatura anterior (Dani, 11/12/2026): compra desta fatura lançada no Sienge com o vencimento da fatura passada.
        const jAnt = this.outrasFaturas(venc)[0];
        s.sienge.progresso = "Procurando compras desta fatura lançadas no vencimento de " + this.dataBr(jAnt.ini) + "…";
        this.pintarProgresso();
        const doAnt = await this.lerOutcome(jAnt.ini, jAnt.fim);
        if (gen !== this._gen) return;
        anteriores = doAnt.filter((b) => this.empresaDoCartao(b.companyId) && this.lembraCompraAnterior(b, compras));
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
      const todos = bills.filter((b) => this.empresaDoCartao(b.companyId)).map((b) => ({ b, fora: false })).concat(outros.map((b) => ({ b, fora: true })))
        .concat(anteriores.map((b) => ({ b, fora: true, ant: true })));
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
      const tAnteriores = [];
      const vistos = new Set();
      todos.forEach(({ b, fora, ant }) => {
        const k = String(b.billId) + "|" + String(b.installmentId);
        if (vistos.has(k)) return;
        vistos.add(k);
        const f = formas[k] || null;
        const cartao = !!(f && this.ehCartao(f.id, f.nome));
        if (ant && !cartao) return;
        const previsao = !cartao && this.ehPrevisao(b) && !(f && f.id != null && String(f.id) !== "");
        const reembolso = this.ehReembolso(b, reemb);
        if (!cartao && !previsao && !reembolso) return;
        const valor = this.cent(b.originalAmount) - this.cent(b.discountAmount);
        const saldo = this.cent(b.balanceAmount);
        (ant ? tAnteriores : titulos).push({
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
          // Centro de custo das apropriações do título (pode ter mais de um).
          centrosCusto: (Array.isArray(b.paymentsCategories) ? b.paymentsCategories : [])
            .filter((c) => c && (c.costCenterId != null || c.costCenterName))
            .map((c) => ({ id: c.costCenterId != null ? String(c.costCenterId) : "", nome: String(c.costCenterName || "").trim() }))
            .filter((c, i, a) => a.findIndex((x) => x.id === c.id && x.nome === c.nome) === i),
          tipo: cartao ? "cartao" : (previsao ? "previsao" : "reembolso"),
          // Documento de previsão (mesmo com forma de pagamento cartão): nunca sai como Conciliada.
          docPrevisao: this.ehPrevisao(b),
          reembolso,
          forma: f ? String(f.nome || "") : "",
          formaId: f && f.id != null ? String(f.id) : "",
          faturaAnterior: !!ant
        });
      });
      if (falhas) avisos.unshift(falhas + " título(s) não responderam na consulta da forma de pagamento e ficaram de fora. Atualize para tentar de novo.");
      s.sienge = {
        titulos,
        anteriores: tAnteriores,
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
    this.MESMA_EMPRESA.forEach(([re, nome]) => { t = t.replace(re, nome); });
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

  /**
   * Combinações de títulos que somam o valor da compra (compra com vários fornecedores).
   * tol = diferença aceita, em centavos (padrão: 1 centavo).
   */
  combinacoes(alvo, pool, tol = 1) {
    const itens = pool.slice().sort((a, b) => b.valor - a.valor);
    const out = [];
    const escolha = [];
    let passos = 0;
    const sufixo = new Array(itens.length + 1).fill(0);
    for (let i = itens.length - 1; i >= 0; i--) sufixo[i] = sufixo[i + 1] + itens[i].valor;
    const dfs = (i, resto) => {
      if (out.length >= 30 || ++passos > 250000) return;
      if (Math.abs(resto) <= tol && escolha.length >= 2) { out.push(escolha.slice()); return; }
      if (escolha.length >= 8 || i >= itens.length || resto < -tol || sufixo[i] < resto - tol) return;
      for (let j = i; j < itens.length; j++) {
        if (itens[j].valor > resto + tol) continue;
        escolha.push(itens[j]);
        dfs(j + 1, resto - itens[j].valor);
        escolha.pop();
        if (out.length >= 30 || passos > 250000) return;
      }
    };
    dfs(0, alvo);
    return out;
  },

  /** Título de previsão (documento de previsão no Sienge): nunca pode ser confirmado. */
  temPrevisao(titulos) {
    return (titulos || []).some((t) => t && (t.tipo === "previsao" || t.docPrevisao));
  },

  motivoData(t) {
    return "No Sienge vence em " + this.dataBr(t.vencimento) + ", não no vencimento da fatura";
  },

  conciliar() {
    const s = this.state;
    const fatura = s.fatura;
    const titulos = ((s.sienge && s.sienge.titulos) || []).filter((t) => this.empresaDoCartao(t.empresaId));
    this._cartoesCc = this.cartoesComCentros();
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
      // Vínculo com título de previsão não vale como confirmado: volta para a conciliação automática (Conferir).
      if (this.temPrevisao(lista)) return;
      lista.forEach((t) => { usados.add(t.chave); dono.set(t.chave, l.portador); });
      res[l.id] = { situacao: lista.length ? "confirmado" : "sem", titulos: lista, como: lista.length ? "manual" : "semTitulo", por: m.por, em: m.em };
    });
    // Mesma nota vinculada à mão em mais de uma compra (ex.: uma NF do Facebook para várias cobranças do cartão).
    const porNota = new Map();
    compras.forEach((l) => { const r = res[l.id]; if (r && r.como === "manual") r.titulos.forEach((t) => porNota.set(t.chave, (porNota.get(t.chave) || []).concat([l]))); });
    compras.forEach((l) => {
      const r = res[l.id];
      if (!r || r.como !== "manual") return;
      const grupo = new Map();
      r.titulos.forEach((t) => (porNota.get(t.chave) || []).forEach((x) => grupo.set(x.id, x)));
      if (grupo.size < 2) return;
      const somaCompras = [...grupo.values()].reduce((n, x) => n + x.valor, 0);
      const notas = new Map();
      [...grupo.values()].forEach((x) => res[x.id].titulos.forEach((t) => notas.set(t.chave, t)));
      const somaNotas = [...notas.values()].reduce((n, t) => n + t.valor, 0);
      r.compartilhada = grupo.size;
      r.divisao = { compras: somaCompras, notas: somaNotas };
      r.motivo = "Nota dividida entre " + grupo.size + " compras";
    });
    // Previsão só entra nos vínculos automáticos com "Mostrar também previsões" marcado.
    const livres = () => titulos.filter((t) => !usados.has(t.chave) && (s.mostrarPrevisoes || !(t.tipo === "previsao" || t.docPrevisao)));
    // 1b) reembolso de viagem: todas as compras do portador (ex.: Alisson) contra um título REEM no nome dele
    const reembolsos = [];
    this.reembolsosDaFatura(fatura).forEach((rb) => {
      // Fora do REEM: compra que já tem nota no Sienge (vinculada à mão a um título que não é o REEM,
      // ou com título do cartão de mesmo valor e fornecedor parecido). Ela segue a conciliação normal.
      const temNota = (l) => {
        const r = res[l.id];
        if (r && r.como === "manual") return r.titulos.some((t) => !t.reembolso);
        return livres().some((t) => !t.reembolso && t.tipo === "cartao" && this.bateValor(l, t.valor) && this.parecido(l.estabelecimento, t.credor) >= 0.34);
      };
      const linhas = compras.filter((l) => l.portador === rb.portador && !temNota(l));
      if (!linhas.length) return;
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
        if (!this.bateValor(l, t.valor) || !this.depBate(l, t) || !this.ccBate(l, t)) return;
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
    // 2b) uma nota para várias compras (ex.: Google Cloud cobra em partes no cartão e manda uma fatura só). Vem antes
    // do valor próximo: soma exata vale mais que valor parecido.
    // compras sem título do mesmo portador, com estabelecimento parecido com o credor, que somam o valor do título.
    livres().filter((t) => t.tipo === "cartao" && !t.foraData && !t.outroCartao && t.valor > 0)
      .sort((a, b) => b.valor - a.valor)
      .forEach((t) => {
        if (usados.has(t.chave)) return;
        const cand = compras.filter((l) => !res[l.id] && this.parecido(l.estabelecimento, t.credor) >= 0.5 && this.depBate(l, t) && this.ccBate(l, t)
          && l.valor < t.valor && (!t.emissao || this.difDias(l.data, t.emissao) <= 45));
        const porPortador = {};
        cand.forEach((l) => { (porPortador[l.portador] = porPortador[l.portador] || []).push(l); });
        let achou = null;
        Object.keys(porPortador).some((p) => {
          const pool = porPortador[p].slice(0, 30);
          if (pool.length < 2) return false;
          const exato = this.combinacoes(t.valor, pool, 1);
          const comIof = exato.length ? [] : this.combinacoes(t.valor, pool.map((l) => ({ l, valor: l.valor + (l.iof || 0) })), 1).map((c) => c.map((x) => x.l));
          const lista = exato.length ? exato : comIof;
          if (lista.length) achou = { grupo: lista[0], varias: lista.length > 1 };
          return !!achou;
        });
        if (!achou) return;
        usados.add(t.chave);
        const ids = achou.grupo.map((l) => l.id);
        const somaCompras = achou.grupo.reduce((n, l) => n + l.valor, 0);
        achou.grupo.forEach((l) => {
          res[l.id] = {
            situacao: "conferir", titulos: [t], como: "somaCompras", grupo: ids, compartilhada: ids.length,
            divisao: { compras: somaCompras, notas: t.valor },
            motivo: ids.length + " compras somam o título " + t.titulo + "/" + t.parcela + (achou.varias ? " (há outras combinações)" : "")
          };
        });
      });
    // 3) valor próximo com fornecedor parecido: cartão até 5% (mín. R$ 1,00), previsão até 25%
    const proximos = [];
    compras.forEach((l) => {
      if (res[l.id]) return;
      livres().forEach((t) => {
        const sim = this.parecido(l.estabelecimento, t.credor);
        if (sim < 0.5 || !this.depBate(l, t) || !this.ccBate(l, t)) return;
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
    // Primeiro as somas exatas; depois, nas compras que sobraram, diferença pequena (1% da compra, mín. R$ 0,10),
    // começando pela menor diferença para uma soma "quase igual" não tomar os títulos de outra melhor.
    const somaDe = (c) => c.reduce((n, t) => n + t.valor, 0);
    const difDe = (l, c) => Math.min(Math.abs(l.valor - somaDe(c)), l.iof > 0 ? Math.abs(l.valor + l.iof - somaDe(c)) : Infinity);
    const nota = (l, c) => c.reduce((n, t) => n + this.parecido(l.estabelecimento, t.credor) * 3 + (t.emissao ? Math.max(0, 2 - this.difDias(l.data, t.emissao) / 3) : 0), 0) / c.length - c.length * 0.1;
    const combosDe = (l, tol) => {
      const base = livres().filter((t) => t.tipo === "cartao" && !t.foraData && !t.outroCartao && t.valor > 0 && t.valor < l.valor + tol
        && (!t.emissao || this.difDias(l.data, t.emissao) <= 15) && !lembraOutra(t, l) && this.depBate(l, t) && this.ccBate(l, t));
      const porEmpresa = {};
      // Itaú (cartão único, sem departamento do portador): os títulos de uma soma têm de ser do mesmo departamento entre si.
      const porDep = this.cfg().banco === "itau";
      const grupo = (t) => t.empresaId + (porDep ? "|" + (t.departamentos || []).map((d) => String(d.id)).sort().join(",") : "");
      base.forEach((t) => { (porEmpresa[grupo(t)] = porEmpresa[grupo(t)] || []).push(t); });
      let lista = [];
      Object.keys(porEmpresa).forEach((emp) => {
        const pool = porEmpresa[emp].slice(0, 40);
        if (pool.length < 2) return;
        lista = lista.concat(this.combinacoes(l.valor, pool, tol));
        if (l.iof > 0) lista = lista.concat(this.combinacoes(l.valor + l.iof, pool, tol));
      });
      lista.sort((a, b) => (difDe(l, a) - difDe(l, b)) || (nota(l, b) - nota(l, a)));
      return lista;
    };
    const gravarSoma = (l, combos) => {
      const melhor = combos[0];
      const dif = difDe(l, melhor);
      melhor.forEach((t) => usados.add(t.chave));
      res[l.id] = {
        situacao: "conferir", titulos: melhor, como: "soma",
        motivo: "Soma de " + melhor.length + " títulos" + (dif > 1 ? " com diferença de " + this.brl(dif) : "")
          + (combos.length > 1 ? " (há outras combinações" + (dif > 1 ? " parecidas" : " com a mesma soma") + ")" : "")
      };
    };
    const comprasMkt = () => compras.filter((l) => !res[l.id] && this.ehMarketplace(l.estabelecimento)).sort((a, b) => a.valor - b.valor);
    comprasMkt().forEach((l) => {
      const combos = combosDe(l, 1);
      if (combos.length) gravarSoma(l, combos);
    });
    const tolDe = (l) => Math.max(10, Math.round(l.valor * 0.01));
    const quase = comprasMkt().map((l) => ({ l, combos: combosDe(l, tolDe(l)) })).filter((x) => x.combos.length);
    quase.sort((a, b) => difDe(a.l, a.combos[0]) / a.l.valor - difDe(b.l, b.combos[0]) / b.l.valor);
    quase.forEach((x) => {
      // Títulos tomados por uma soma anterior: refaz a busca só com os que sobraram.
      const combos = x.combos[0].some((t) => usados.has(t.chave)) ? combosDe(x.l, tolDe(x.l)) : x.combos;
      if (combos.length) gravarSoma(x.l, combos);
    });
    // 5) Compra sem título que bate com um título do vencimento da fatura anterior que a fatura anterior não usou
    //    (nem com uma compra dela de mesmo valor e nome): foi lançada no Sienge na fatura errada (Dani, 11/12/2026).
    const ant = s.anterior || {};
    const usadosAnt = new Set(ant.usados || []);
    const comprasAnt = ant.compras || [];
    const daAnterior = (t) => usadosAnt.has(t.chave)
      || comprasAnt.some((c) => this.bateValor({ valor: c.v, iof: c.i }, t.valor) && this.parecido(c.e, t.credor) >= 0.34);
    const anteriores = ((s.sienge && s.sienge.anteriores) || []).filter((t) => this.empresaDoCartao(t.empresaId) && !usados.has(t.chave) && !daAnterior(t));
    compras.forEach((l) => {
      if (res[l.id]) return;
      const t = anteriores.filter((x) => !usados.has(x.chave) && this.bateValor(l, x.valor) && this.parecido(l.estabelecimento, x.credor) >= 0.34)
        .sort((a, b) => this.parecido(l.estabelecimento, b.credor) - this.parecido(l.estabelecimento, a.credor))[0];
      if (!t) return;
      usados.add(t.chave);
      res[l.id] = { situacao: "anterior", titulos: [t], como: "anterior",
        motivo: "Lançada no Sienge na fatura de " + this.dataBr(t.vencimento) + (t.pago ? " (já paga)" : "") + ", mas a compra é desta fatura" };
    });
    compras.forEach((l) => { if (!res[l.id]) res[l.id] = { situacao: "sem", titulos: [], como: "" }; });
    // Título de outra data que não casou com nenhuma compra não é desta fatura: não entra na sobra.
    const sobra = titulos.filter((t) => !usados.has(t.chave) && !t.foraData);
    // Títulos guardados nos vínculos feitos à mão: alerta recalculado para mostrar na tela.
    Object.keys(res).forEach((id) => res[id].titulos.forEach((t) => { if (!porChave.has(t.chave)) t.outroCartao = this.alertaOutroCartao(t); }));
    // Conciliada só com título de pagamento: com previsão no meio, vira Conferir.
    const ehPrev = (t) => t.tipo === "previsao" || t.docPrevisao;
    const avisoPrev = "Título de previsão: lance o título de pagamento no Sienge";
    Object.keys(res).forEach((id) => {
      const r = res[id];
      if ((r.situacao === "ok" || (r.situacao === "conferir" && !r.motivo)) && r.titulos.some(ehPrev)) {
        res[id] = Object.assign({}, r, { situacao: "conferir", motivo: r.motivo ? r.motivo + " · " + avisoPrev : avisoPrev });
      }
    });
    reembolsos.forEach((rb) => {
      if (rb.situacao === "ok" && (rb.titulos || []).some(ehPrev)) { rb.situacao = "conferir"; rb.motivo = rb.motivo + " · " + avisoPrev; }
    });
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
    this.state.fechamentos = (base && Array.isArray(base.fechamentos)) ? base.fechamentos : [];
    this.state.anterior = (base && base.anterior) || null;
    await this.completarFechamentos();
    this.state.carregado = true;
    this.state.carregando = false;
  },

  /**
   * Fechamentos lidos dos próprios registros (<doc>_fech_<vencimento>), não só da lista guardada com a fatura atual:
   * se outro computador gravou a fatura atual com a tela aberta numa versão antiga, a lista podia sumir.
   * Sem o resumo da fatura anterior, refaz pelo fechamento mais recente antes do vencimento atual.
   */
  async completarFechamentos() {
    const s = this.state;
    if (!window.DadosNucleo || typeof window.DadosNucleo.listarDocs !== "function") return;
    let docs = [];
    try {
      const snap = await window.DadosNucleo.listarDocs(this.DOC[0]);
      const prefixo = this.DOC[1] + "_fech_";
      snap.forEach((d) => { if (String(d.id).indexOf(prefixo) === 0) docs.push(d.data() || {}); });
    } catch (e) {
      console.warn("[Conciliação cartão] fechamentos", e);
      return;
    }
    const atual = s.fatura && s.fatura.vencimento;
    const lista = (s.fechamentos || []).slice();
    docs.forEach((d) => {
      const venc = d.vencimento || (d.fatura && d.fatura.vencimento);
      if (!venc || venc === atual || lista.some((x) => x.vencimento === venc)) return;
      lista.push({ vencimento: venc, arquivo: d.arquivo || (d.fatura && d.fatura.arquivo) || "", compras: d.compras || 0, fechadoEm: d.fechadoEm || "", fechadoPor: d.fechadoPor || "" });
    });
    s.fechamentos = lista.sort((a, b) => b.vencimento.localeCompare(a.vencimento));
    if (!s.anterior && atual) {
      const d = docs.filter((x) => (x.vencimento || "") < atual && x.fatura).sort((a, b) => b.vencimento.localeCompare(a.vencimento))[0];
      if (d) s.anterior = { vencimento: d.vencimento, usados: d.usados || [], compras: this.comprasResumo(d.fatura) };
    }
  },

  async gravar() {
    const s = this.state;
    // Vendo um fechamento: grava nele (confirmações feitas depois também ficam guardadas).
    if (s.vendo) return this.gravarDoc(this.docFechamento(s.vendo), Object.assign({}, s.vendoMeta || {}, { fatura: s.fatura, manual: s.manual, anterior: s.anterior || null, gravadoEm: new Date().toISOString() }));
    const base = { fatura: s.fatura, manual: s.manual, fechamentos: s.fechamentos || [], anterior: s.anterior || null, gravadoEm: new Date().toISOString() };
    return this.gravarDoc(this.DOC[1], base);
  },

  docFechamento(venc) {
    return this.DOC[1] + "_fech_" + venc;
  },

  async gravarDoc(docId, base) {
    // Marketing › Cartão de crédito é só consulta: nada é gravado (nem no banco nem no navegador).
    if (this.CONSULTA) return false;
    let nuvem = false;
    try {
      if (window.DadosNucleo && JSON.stringify(base).length < 900000) {
        await window.DadosNucleo.gravarConfig(docId, base, {}, this.DOC[0]);
        nuvem = true;
      }
    } catch (e) {
      console.warn("[Conciliação cartão] gravação", e);
    }
    const chaveLocal = docId === this.DOC[1] ? this.LOCAL_KEY : this.LOCAL_KEY + "_" + docId;
    try { localStorage.setItem(chaveLocal, JSON.stringify(base)); } catch (e) {}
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
    // Arquivo novo: começa sem filtro, para mostrar todas as compras importadas.
    s.filtro = { situacao: "", portador: "", busca: "" };
    this.render();
    try {
      const fatura = this.lerPlanilha(await file.arrayBuffer(), file.name);
      this.validarArquivo(fatura);
      if (s.vendo) await this.verFechamento("");
      const mesmaFatura = s.fatura && s.fatura.vencimento && s.fatura.vencimento === fatura.vencimento;
      if (mesmaFatura) {
        // Atualização semanal: as conferências continuam; compra que não veio no arquivo novo fica com aviso.
        this.juntarAtualizacao(fatura, s.fatura, s.manual);
      } else {
        // Fatura de outro vencimento: a atual vira fechamento (guardado para consulta). Se a nova já tinha
        // sido fechada antes, ela volta a ser a atual com as conferências que tinha.
        const reaberta = fatura.vencimento ? await this.lerFechamento(fatura.vencimento) : null;
        if (s.fatura && s.fatura.vencimento) await this.fecharFatura();
        s.manual = {};
        if (reaberta && reaberta.fatura) {
          s.manual = reaberta.manual || {};
          this.juntarAtualizacao(fatura, reaberta.fatura, s.manual);
          s.anterior = reaberta.anterior || null;
          s.fechamentos = (s.fechamentos || []).filter((x) => x.vencimento !== fatura.vencimento);
        } else {
          const ult = (s.fechamentos || []).filter((x) => x.vencimento < fatura.vencimento).sort((a, b) => b.vencimento.localeCompare(a.vencimento))[0];
          s.anterior = ult ? (await this.resumoAnterior(ult.vencimento)) : null;
        }
      }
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

  /**
   * Junta o arquivo novo com a versão anterior da mesma fatura: compras que sumiram ficam (marcadas "não veio no
   * último arquivo") e a conferência de uma compra cujo código mudou passa para a mesma compra no arquivo novo
   * (mesma data, cartão e valor).
   */
  juntarAtualizacao(nova, velha, manual) {
    const ids = new Set(nova.linhas.map((l) => l.id));
    const livres = nova.linhas.filter((l) => !(velha.linhas || []).some((v) => v.id === l.id));
    (velha.linhas || []).forEach((v) => {
      if (ids.has(v.id)) return;
      const i = livres.findIndex((l) => l.data === v.data && l.final === v.final && l.valor === v.valor && l.tipo === v.tipo);
      if (i >= 0) {
        const l = livres.splice(i, 1)[0];
        if (manual[v.id] && !manual[l.id]) { manual[l.id] = manual[v.id]; delete manual[v.id]; }
        return;
      }
      nova.linhas.push(Object.assign({}, v, { ausente: true }));
    });
    nova.linhas.forEach((l) => { if (ids.has(l.id)) delete l.ausente; });
  },

  async lerDoc(docId) {
    try {
      if (window.DadosNucleo) {
        const snap = await window.DadosNucleo.lerConfig(docId, this.DOC[0]);
        if (snap && snap.exists()) return snap.data() || null;
      }
    } catch (e) {
      console.warn("[Conciliação cartão] leitura", e);
    }
    try { return JSON.parse(localStorage.getItem(this.LOCAL_KEY + "_" + docId) || "null"); } catch (e) { return null; }
  },

  async lerFechamento(venc) {
    if (!(this.state.fechamentos || []).some((x) => x.vencimento === venc)) return null;
    return this.lerDoc(this.docFechamento(venc));
  },

  /** O que a fatura anterior usou: títulos vinculados e compras (para não confundir com compra desta fatura). */
  async resumoAnterior(venc) {
    const d = await this.lerDoc(this.docFechamento(venc));
    if (!d || !d.fatura) return null;
    return { vencimento: venc, usados: d.usados || [], compras: this.comprasResumo(d.fatura) };
  },

  comprasResumo(fatura) {
    return ((fatura && fatura.linhas) || []).filter((l) => l.tipo === "compra" && !l.ausente).map((l) => ({ e: l.estabelecimento, v: l.valor, i: l.iof || 0 }));
  },

  /** Guarda a fatura atual como fechamento (com as conferências e os títulos que ela usou). */
  async fecharFatura() {
    if (this.CONSULTA) return;
    const s = this.state;
    const f = s.fatura;
    const usados = new Set();
    Object.keys(s.manual || {}).forEach((id) => ((s.manual[id] && s.manual[id].titulos) || []).forEach((k) => usados.add(k)));
    const u = this._ultimo;
    if (u && s.sienge && s.sienge.vencimento === f.vencimento) Object.keys(u.res).forEach((id) => u.res[id].titulos.forEach((t) => usados.add(t.chave)));
    const meta = { vencimento: f.vencimento, arquivo: f.arquivo, compras: f.linhas.filter((l) => l.tipo === "compra").length, fechadoEm: new Date().toISOString(), fechadoPor: this.usuario() };
    await this.gravarDoc(this.docFechamento(f.vencimento), Object.assign({}, meta, { fatura: f, manual: s.manual, anterior: s.anterior || null, usados: [...usados], gravadoEm: meta.fechadoEm }));
    s.fechamentos = [meta].concat((s.fechamentos || []).filter((x) => x.vencimento !== f.vencimento)).sort((a, b) => b.vencimento.localeCompare(a.vencimento));
    this.auditar("CARTAO_FATURA_FECHADA", "vencimento " + this.dataBr(f.vencimento) + " · " + meta.compras + " compra(s)");
    s.anterior = { vencimento: f.vencimento, usados: [...usados], compras: this.comprasResumo(f) };
  },

  /** Abre um fechamento para consulta (venc vazio = volta para a fatura atual). */
  async verFechamento(venc) {
    const s = this.state;
    if ((venc || "") === (s.vendo || "")) return;
    if (!s.vendo) s.atualGuardada = { fatura: s.fatura, manual: s.manual, anterior: s.anterior };
    s.aberto = null;
    s.erro = "";
    if (!venc) {
      const a = s.atualGuardada || {};
      s.fatura = a.fatura || null;
      s.manual = a.manual || {};
      s.anterior = a.anterior || null;
      s.vendo = "";
      s.vendoMeta = null;
      s.atualGuardada = null;
    } else {
      const d = await this.lerDoc(this.docFechamento(venc));
      if (!d || !d.fatura) { s.erro = "Não achei o fechamento de " + this.dataBr(venc) + "."; this.render(); return; }
      s.vendo = venc;
      s.vendoMeta = { vencimento: d.vencimento || venc, arquivo: d.arquivo || "", compras: d.compras || 0, fechadoEm: d.fechadoEm || "", fechadoPor: d.fechadoPor || "", usados: d.usados || [] };
      s.fatura = d.fatura;
      s.manual = d.manual || {};
      s.anterior = d.anterior || null;
    }
    s.sienge = { titulos: null, buscando: false, progresso: "", erro: "", lidoEm: "", vencimento: "" };
    if (s.fatura && s.fatura.vencimento) { this.buscarSienge(); return; }
    this.render();
  },

  async setVencimento(v) {
    const s = this.state;
    if (!s.fatura) return;
    s.fatura.vencimento = this.dataIso(v);
    await this.gravar();
    if (s.fatura.vencimento) this.buscarSienge(); else this.render();
  },

  /** Ordena a tabela de compras por data ou valor; clicar de novo inverte. */
  setOrdem(campo) {
    const o = this.state.ordem || { campo: "data", dir: 1 };
    this.state.ordem = o.campo === campo ? { campo, dir: -o.dir } : { campo, dir: campo === "valor" ? -1 : 1 };
    this.render();
  },

  thOrdem(campo, rotulo, cls) {
    const o = this.state.ordem || { campo: "data", dir: 1 };
    const on = o.campo === campo;
    const ico = !on ? "chevrons-up-down" : (o.dir > 0 ? "arrow-up" : "arrow-down");
    const dica = on ? (o.dir > 0 ? (campo === "valor" ? "menor para o maior" : "mais antiga primeiro") : (campo === "valor" ? "maior para o menor" : "mais recente primeiro")) : "";
    return `<th class="${cls} ccon-th-sort${on ? " is-sorted" : ""}" onclick="${this.NOME}.setOrdem('${campo}')" title="Ordenar por ${rotulo.toLowerCase()}${dica ? " (agora: " + dica + ")" : ""}">${rotulo}<i data-lucide="${ico}" class="ccon-sort-ico"></i></th>`;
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
    if (this.temPrevisao(Object.values(cache))) { alert(this.AVISO_PREVISAO); return; }
    s.manual[id] = { titulos: s.painel.marcados.slice(), cache, por: this.usuario(), em: new Date().toISOString() };
    s.aberto = null;
    await this.gravar();
    this.auditar("CARTAO_CONCILIACAO_VINCULO", id + " → " + (s.painel.marcados.join(", ") || "sem título"));
    this.render();
  },

  /**
   * A linha "NF … recebida em …" só aparece enquanto falta lançar o título: compra sem título
   * ou ligada só a previsão. Com o título já lançado no Sienge, a nota não precisa mais de aviso.
   */
  nfAindaPendente(r) {
    if (!r) return false;
    if (r.situacao === "sem") return r.como !== "semTitulo";
    if (r.situacao === "conferir") return !!(r.titulos && r.titulos.length && this.temPrevisao(r.titulos));
    return false;
  },

  async confirmar(id) {
    const r = this._ultimo && this._ultimo.res[id];
    if (!r || !r.titulos.length) return;
    if (this.temPrevisao(r.titulos)) { alert(this.AVISO_PREVISAO); return; }
    await this.ajustarVencimento(r.titulos);
    const cache = {};
    r.titulos.forEach((t) => { cache[t.chave] = t; });
    // Várias compras de uma nota só: confirma todas juntas (senão as outras perdem o título).
    (r.grupo || [id]).forEach((x) => {
      this.state.manual[x] = { titulos: r.titulos.map((t) => t.chave), cache, por: this.usuario(), em: new Date().toISOString() };
    });
    await this.gravar();
    this.render();
  },

  /**
   * Títulos com vencimento diferente da fatura: pergunta se altera o vencimento no Sienge para a data da fatura.
   * Se a pessoa não quiser (ou o Sienge recusar), o vínculo é confirmado do mesmo jeito.
   */
  async ajustarVencimento(titulos) {
    if (this.CONSULTA) return;
    const f = this.state.fatura;
    const venc = f && f.vencimento;
    if (!venc) return;
    const alvos = titulos.filter((t) => t.vencimento && t.vencimento !== venc && !t.pago && !this.temPrevisao([t]));
    if (!alvos.length) return;
    const lista = alvos.map((t) => "• " + t.titulo + "/" + t.parcela + " " + t.credor + ": vence " + this.dataBr(t.vencimento)).join("\n");
    if (!confirm("O vencimento no Sienge é diferente da data do cartão (" + this.dataBr(venc) + "):\n\n" + lista
      + "\n\nDeseja alterar o vencimento no Sienge para " + this.dataBr(venc) + "?")) return;
    if (typeof window.siengePatch !== "function") { alert("Não foi possível falar com o Sienge. Recarregue a página."); return; }
    const erros = [];
    for (const t of alvos) {
      try {
        await window.siengePatch("/bills/" + encodeURIComponent(t.titulo) + "/installments/" + encodeURIComponent(t.parcela), { dueDate: venc });
        const antes = t.vencimento;
        // Atualiza o título na tela (e na lista lida do Sienge) para não aparecer mais com outra data.
        const daLista = (this.state.sienge.titulos || []).find((x) => x.chave === t.chave);
        [t, daLista].forEach((x) => { if (x) { x.vencimento = venc; x.foraData = false; } });
        this.auditar("CARTAO_VENCIMENTO_ALTERADO", t.titulo + "/" + t.parcela + " · " + this.dataBr(antes) + " → " + this.dataBr(venc));
      } catch (e) {
        erros.push(t.titulo + "/" + t.parcela + ": " + ((e && e.message) || "o Sienge não respondeu"));
      }
    }
    if (erros.length) alert("Não foi possível alterar o vencimento de:\n\n" + erros.join("\n") + "\n\nO vínculo foi confirmado mesmo assim.");
  },

  AVISO_PREVISAO: "Este título é uma previsão no Sienge e não pode ser confirmado.\n\nLance o título de pagamento no Sienge e depois clique em Buscar no Sienge.",

  async confirmarCertos() {
    const u = this._ultimo;
    if (!u) return;
    let n = 0;
    // Só as compras que aparecem com os filtros atuais (o botão mostra esse mesmo número).
    const visivel = new Set(u.compras.filter((l) => this.passaFiltro(l, u.res[l.id])).map((l) => l.id));
    Object.keys(u.res).forEach((id) => {
      const r = u.res[id];
      if (r.situacao !== "ok" || !visivel.has(id)) return;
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
      { header: "IOF (R$)", key: "i", width: 11 }, { header: "Diferença cartão − título (R$)", key: "df", width: 16 }, { header: "Ajuste no pagamento", key: "aj", width: 14 },
      { header: "Situação", key: "s", width: 16 }, { header: "Título/parcela", key: "t", width: 14 },
      { header: "Credor no Sienge", key: "c", width: 36 }, { header: "Documento", key: "doc", width: 16 }, { header: "Empresa", key: "emp", width: 8 },
      { header: "Valor do título (R$)", key: "vt", width: 16 }, { header: "Vencimento do título", key: "vv", width: 14 }, { header: "Tipo", key: "ti", width: 12 }, { header: "Observação", key: "o", width: 50 }
    ];
    cab(ws);
    u.compras.forEach((l) => {
      const r = u.res[l.id];
      const dif = this.diferenca(l, r);
      const base = { d: this.dataBr(l.data), e: l.estabelecimento, p: l.portador, f: l.final, pa: l.parcela, v: l.valor / 100, i: l.iof / 100, s: this.rotuloSituacao(r.situacao), o: r.motivo || "",
        df: dif ? dif / 100 : null, aj: dif ? (dif > 0 ? "Acréscimo" : "Desconto") : "" };
      if (!r.titulos.length) { const row = ws.addRow(base); row.getCell("v").numFmt = moeda; row.getCell("i").numFmt = moeda; return; }
      r.titulos.forEach((t, i) => {
        const row = ws.addRow(Object.assign({}, i === 0 ? base : { s: "", o: "", df: null, aj: "" }, {
          t: t.titulo + "/" + t.parcela, c: t.credor, doc: t.documento, emp: t.empresaId, vt: t.valor / 100, vv: this.dataBr(t.vencimento), ti: t.docPrevisao || t.tipo === "previsao" ? "Previsão" : (t.tipo === "cartao" ? "Cartão" : "Reembolso")
        }));
        ["v", "i", "vt", "df"].forEach((k) => { row.getCell(k).numFmt = moeda; });
        if (i === 0 && dif) row.getCell("df").font = { bold: true, color: { argb: dif > 0 ? "FFB45309" : "FFB91C1C" } };
      });
    });
    // Na consulta do Marketing a planilha leva só as compras do departamento (sem a aba de títulos sem compra).
    const ws2 = this.CONSULTA ? { addRow() {}, getRow() { return {}; }, columns: [] } : wb.addWorksheet("Títulos sem compra");
    ws2.columns = [
      { header: "Título/parcela", key: "t", width: 14 }, { header: "Credor", key: "c", width: 40 }, { header: "Documento", key: "doc", width: 16 },
      { header: "Empresa", key: "emp", width: 8 }, { header: "Emissão", key: "em", width: 12 }, { header: "Vencimento", key: "ve", width: 12 },
      { header: "Valor (R$)", key: "v", width: 14 }, { header: "Tipo", key: "ti", width: 12 }, { header: "Alerta", key: "al", width: 40 }
    ];
    cab(ws2);
    (this.CONSULTA ? [] : u.sobra).forEach((t) => {
      const row = ws2.addRow({ t: t.titulo + "/" + t.parcela, c: t.credor, doc: t.documento, emp: t.empresaId, em: this.dataBr(t.emissao), ve: this.dataBr(t.vencimento), v: t.valor / 100, ti: t.docPrevisao || t.tipo === "previsao" ? "Previsão" : (t.tipo === "cartao" ? "Cartão" : "Reembolso"), al: t.outroCartao || "" });
      row.getCell("v").numFmt = moeda;
    });
    const buf = await wb.xlsx.writeBuffer();
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
    a.download = "conciliacao-cartao-" + this.CARTAO + (this.CONSULTA ? "-marketing" : "") + "_" + (f && f.vencimento || "fatura") + ".xlsx";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  },

  /**
   * Diferença entre o que o cartão debitou e a soma dos títulos vinculados (centavos), ou null quando não se aplica
   * (sem título, ou reembolso, em que um título junta várias compras). Positivo: o cartão debitou mais que o título
   * (acréscimo ao pagar o título); negativo: debitou menos (desconto). Com IOF, vale a comparação mais próxima.
   */
  diferenca(l, r) {
    if (!r || !r.titulos || !r.titulos.length || r.compartilhada || /^reembolso/.test(String(r.como || "")) || r.titulos.some((t) => t.reembolso)) return null;
    const soma = r.titulos.reduce((n, t) => n + t.valor, 0);
    const semIof = l.valor - soma;
    const comIof = l.valor + (l.iof || 0) - soma;
    const d = l.iof && Math.abs(comIof) < Math.abs(semIof) ? comIof : semIof;
    return Math.abs(d) <= 1 ? 0 : d;
  },

  /** Nota dividida entre várias compras: soma das compras, valor da nota e quanto sobra ou falta. */
  divisaoHtml(dv) {
    const d = dv.notas - dv.compras;
    const txt = Math.abs(d) <= 1 ? "fecha certinho" : (d > 0 ? "sobra de nota " + this.brl(d) : "falta nota " + this.brl(-d));
    return `<div class="ccon-divisao${Math.abs(d) <= 1 ? " is-ok" : d > 0 ? " is-sobra" : " is-falta"}">Compras ${this.esc(this.brl(dv.compras))} · nota ${this.esc(this.brl(dv.notas))} · <strong>${this.esc(txt)}</strong></div>`;
  },

  difHtml(d) {
    if (d == null) return "";
    if (!d) return `<span class="ccla-fx">—</span>`;
    const tipo = d > 0 ? "acréscimo" : "desconto";
    return `<span class="ccon-dif ${d > 0 ? "is-mais" : "is-menos"}" title="${this.esc("O cartão debitou " + (d > 0 ? "mais" : "menos") + " que o título: informe " + tipo + " de " + this.brl(Math.abs(d)) + " ao gerar o pagamento")}">${d > 0 ? "+" : "−"} ${this.esc(this.brl(Math.abs(d)))}</span><small class="ccon-dif-tipo">${tipo}</small>`;
  },

  /* ---------- tela ---------- */
  rotuloSituacao(s) {
    return { ok: "Conciliada", confirmado: "Confirmada", conferir: "Conferir", sem: "Sem título", anterior: "Lançada na fatura anterior" }[s] || s;
  },

  seloSituacao(r) {
    if (r.situacao === "estorno") return `<span class="ccom-sit" title="Valor devolvido no cartão">Estorno</span>`;
    if (r.situacao === "tarifa") return `<span class="ccom-sit" title="Cobrança do próprio cartão (anuidade, tarifa, encargo ou IOF sem compra ligada)">Tarifa</span>`;
    if (r.situacao === "confirmado") return `<span class="ccom-sit ccom-sit-pago" title="${this.esc("Confirmada por " + (r.por || "—"))}">Confirmada</span>`;
    if (r.situacao === "ok") return `<span class="ccom-sit ccom-sit-pago">Conciliada</span>`;
    if (r.situacao === "conferir") return `<span class="ccom-sit ccom-sit-prog" title="${this.esc(r.motivo || "")}">Conferir</span>`;
    if (r.situacao === "anterior") return `<span class="cc-selo-alerta" title="${this.esc(r.motivo || "")}">Fatura anterior</span>`;
    if (r.como === "semTitulo") return `<span class="ccon-sem" title="${this.esc("Marcada sem título por " + (r.por || "—"))}">Sem título (confirmado)</span>`;
    return `<span class="cc-selo-alerta">Sem título</span>`;
  },

  tituloCurto(t) {
    const deps = (t.departamentos || []).map((d) => d.nome || d.id).join(", ");
    return `<div class="ccon-tit" title="${this.esc(t.credor + " · " + t.documento + " · empresa " + t.empresaId + (deps ? " · departamento " + deps : "") + (t.pago ? " · pago" : ""))}">`
      + `<strong class="ccon-tit-num">${this.esc(t.titulo)}/${this.esc(t.parcela)}</strong>`
      + `<span class="ccon-tit-cred">${this.esc(t.credor)} <small class="ccla-fx">${this.esc(t.documento)}${t.tipo === "previsao" || t.docPrevisao ? " · previsão" : ""}${t.tipo === "reembolso" ? " · reembolso" : ""}</small>`
      + (t.foraData ? ` <small class="ccon-outra-data">vence ${this.esc(this.dataBr(t.vencimento))}</small>` : "")
      + (t.outroCartao ? ` <small class="ccon-outra-data">${this.esc(t.outroCartao)}</small>` : "") + `</span>`
      + `<span class="ccon-tit-valor">${this.esc(this.brl(t.valor))}</span></div>`;
  },

  painelHtml(l, u) {
    const s = this.state;
    const marcados = new Set(s.painel.marcados);
    const q = this.chave(s.painel.busca);
    // Títulos já usados em outras compras continuam na lista (a mesma nota pode cobrir várias compras), com aviso.
    const dosOutros = new Map();
    const porId = new Map(u.compras.map((x) => [x.id, x]));
    Object.keys(u.res).forEach((id) => {
      if (id === l.id || !porId.has(id)) return;
      u.res[id].titulos.forEach((t) => dosOutros.set(t.chave, (dosOutros.get(t.chave) || []).concat([porId.get(id)])));
    });
    const ondeMais = (t) => (dosOutros.get(t.chave) || []).map((x) => this.dataBr(x.data).slice(0, 5) + " " + x.estabelecimento + " " + this.brl(x.valor)).join("; ");
    // Previsões só aparecem para vincular quando "Mostrar também previsões" está marcado.
    const titulos = ((s.sienge && s.sienge.titulos) || [])
      .filter((t) => marcados.has(t.chave) || s.mostrarPrevisoes || !(t.tipo === "previsao" || t.docPrevisao))
      .filter((t) => marcados.has(t.chave) || !q || this.chave([t.titulo, t.credor, t.documento, (t.valor / 100).toFixed(2).replace(".", ",")].join(" ")).indexOf(q) >= 0)
      .sort((a, b) => (marcados.has(b.chave) - marcados.has(a.chave)) || (this.depBate(l, b) - this.depBate(l, a)) || (this.parecido(l.estabelecimento, b.credor) - this.parecido(l.estabelecimento, a.credor)) || (Math.abs(a.valor - l.valor) - Math.abs(b.valor - l.valor)));
    const soma = ((s.sienge && s.sienge.titulos) || []).filter((t) => marcados.has(t.chave)).reduce((n, t) => n + t.valor, 0);
    const dif = soma - l.valor;
    const linhas = titulos.slice(0, 80).map((t) => `<label class="ccon-op">
        <input type="checkbox" ${marcados.has(t.chave) ? "checked" : ""} onchange="${this.NOME}.marcar('${this.esc(t.chave)}', this.checked)">
        <span class="ccon-op-tit">${this.esc(t.titulo)}/${this.esc(t.parcela)}</span>
        <span class="ccon-op-cred" title="${this.esc(t.credor)}">${this.esc(t.credor)}</span>
        <span class="ccla-fx">${this.esc(t.documento)} · emp. ${this.esc(t.empresaId)}${(t.departamentos || []).length ? " · " + this.esc(t.departamentos.map((d) => d.nome || d.id).join(", ")) : ""}${this.depBate(l, t) ? "" : ` · <b class="ccon-outra-data">outro departamento</b>`}${this.ccBate(l, t) ? "" : ` · <b class="ccon-outra-data">centro de custo de outro cartão</b>`} · emissão ${this.esc(this.dataBr(t.emissao))}${t.tipo === "previsao" || t.docPrevisao ? " · previsão" : ""}${t.foraData ? ` · <b class="ccon-outra-data">vence ${this.esc(this.dataBr(t.vencimento))}</b>` : ""}${t.outroCartao ? ` · <b class="ccon-outra-data">${this.esc(t.outroCartao)}</b>` : ""}${dosOutros.has(t.chave) ? ` · <b class="ccon-outra-data" title="${this.esc(ondeMais(t))}">já vinculado a: ${this.esc(ondeMais(t))}</b>` : ""}</span>
        <span class="ccon-op-val">${this.esc(this.brl(t.valor))}</span>
      </label>`).join("");
    return `<tr class="ccon-painel-tr"><td colspan="9">
      <div class="ccon-painel">
        <div class="ccon-painel-topo">
          <input type="search" class="ccla-campo" id="ccon-busca-painel" placeholder="Buscar título, credor, documento ou valor…" value="${this.esc(s.painel.busca)}" oninput="${this.NOME}.setBuscaPainel(this.value)">
          <span class="ccon-soma${Math.abs(dif) <= 1 ? " is-ok" : ""}">Marcados: <strong>${this.esc(this.brl(soma))}</strong> · compra ${this.esc(this.brl(l.valor))}${Math.abs(dif) > 1 && marcados.size ? " · diferença " + this.esc(this.brl(dif)) : ""}</span>
        </div>
        <div class="ccon-ops">${linhas || `<p class="ccla-vazio">Nenhum título com essa busca.</p>`}</div>
        <div class="ccon-painel-acoes">
          <button type="button" class="btn btn-primary" onclick="${this.NOME}.salvarVinculo('${this.esc(l.id)}')"><i data-lucide="check"></i> ${marcados.size ? "Salvar vínculo" : "Marcar sem título"}</button>
          ${s.manual[l.id] ? `<button type="button" class="btn btn-secondary" onclick="${this.NOME}.desfazer('${this.esc(l.id)}')"><i data-lucide="rotate-ccw"></i> Voltar ao automático</button>` : ""}
          <button type="button" class="btn btn-secondary" onclick="${this.NOME}.abrir('${this.esc(l.id)}')">Fechar</button>
        </div>
      </div></td></tr>`;
  },

  /** Filtros de situação, portador e busca: valem para a lista e para os cards do topo. */
  passaFiltro(l, r, semSituacao) {
    const f = this.state.filtro;
    const q = this.chave(f.busca);
    r = r || { situacao: "", titulos: [] };
    if (f.situacao && !semSituacao && !this.bateSituacao(r, f.situacao, l)) return false;
    if (f.portador && this.chave(l.portador) !== f.portador) return false;
    if (q && this.chave([l.estabelecimento, l.portador, l.final, this.nomeCartao(l), (l.valor / 100).toFixed(2).replace(".", ",")].concat((r.titulos || []).map((t) => t.titulo + " " + t.credor)).join(" ")).indexOf(q) < 0) return false;
    return true;
  },

  /**
   * Situação do filtro (e do card clicado): "ok" = conciliadas e confirmadas; "sem" = sem título pendente (fora as
   * marcadas "sem título (confirmado)", que têm a opção própria).
   */
  bateSituacao(r, sit, l) {
    if (sit === "nf") return !!(l && this.notaDaCompra(l)) && this.nfAindaPendente(r);
    if (sit === "ok") return r.situacao === "ok" || r.situacao === "confirmado";
    if (sit === "sem") return r.situacao === "sem" && r.como !== "semTitulo";
    if (sit === "semConfirmado") return r.como === "semTitulo";
    return r.situacao === sit;
  },

  /** Anuidade, tarifa, encargo ou IOF que não ficou na coluna IOF de uma compra. */
  ehTarifa(l) {
    return l.tipo === "outro" && !l.iofDe && l.valor > 0;
  },

  /** Card clicado: filtra a lista por aquela situação (clicar de novo tira o filtro). */
  filtrarCard(sit) {
    const s = this.state;
    s.aba = "conciliar";
    s.filtro.situacao = s.filtro.situacao === sit ? "" : sit;
    this.render();
  },

  /* ---------- notas fiscais recebidas (XML da NF-e) ---------- */
  // Formas de pagamento da NF-e (campo tPag).
  PAG_NFE: { "01": "Dinheiro", "02": "Cheque", "03": "Cartão de crédito", "04": "Cartão de débito", "05": "Crédito loja",
    "10": "Vale alimentação", "11": "Vale refeição", "12": "Vale presente", "13": "Vale combustível", "14": "Duplicata",
    "15": "Boleto", "16": "Depósito", "17": "PIX", "18": "Transferência", "19": "Fidelidade", "20": "PIX", "90": "Sem pagamento",
    "91": "Pagamento posterior", "99": "Outros" },
  NOTAS_DOC: "notas_recebidas",
  NOTAS_DIAS: 150,

  /**
   * Notas guardadas (um documento só para todos os cartões). Cada nota leva em "cartoes" os cartões em cuja aba foi
   * importada, e só aparece neles (Dani, 18/12/2026). Notas importadas antes dessa marca seguem a regra do CNPJ
   * (notaDoCartao).
   */
  notasEstado() {
    if (!window._cartaoNotas) window._cartaoNotas = { lido: false, carregando: false, lista: [], meta: {} };
    return window._cartaoNotas;
  },

  carregarNotas() {
    const g = this.notasEstado();
    if (g.lido) return Promise.resolve();
    // Leitura em andamento: devolve a mesma (quem pediu espera ela terminar). Antes devolvia na hora e a tela,
    // ao se redesenhar, pedia de novo sem parar: a página travava ("Página sem resposta") se a leitura demorasse.
    if (!g.promessa) g.promessa = this.lerNotasBanco().finally(() => { g.promessa = null; });
    return g.promessa;
  },

  async lerNotasBanco() {
    const g = this.notasEstado();
    g.carregando = true;
    try {
      if (window.DadosNucleo) {
        const snap = await window.DadosNucleo.lerConfig(this.NOTAS_DOC, this.DOC[0]);
        const d = snap && snap.exists() ? snap.data() || {} : {};
        g.lista = Object.values(d.notas || {});
        g.meta = { atualizadoEm: d.atualizadoEm || "", por: d.por || "", porCartao: d.porCartao || {} };
      }
    } catch (e) {
      console.warn("[Conciliação cartão] notas", e);
      g.falhou = true;
    }
    g.carregando = false;
    g.lido = true;
  },

  /** Lê uma NF-e (XML de nota recebida). Devolve null se não for NF-e. */
  lerNotaXml(texto) {
    const doc = new DOMParser().parseFromString(String(texto).replace(/^﻿?\s*<\?xml[^>]*\?>/, ""), "application/xml");
    const um = (raiz, tag) => { const e = raiz && raiz.getElementsByTagName(tag)[0]; return e ? String(e.textContent || "").trim() : ""; };
    const inf = doc.getElementsByTagName("infNFe")[0];
    if (!inf) return null;
    const emit = inf.getElementsByTagName("emit")[0];
    const dest = inf.getElementsByTagName("dest")[0];
    const tot = inf.getElementsByTagName("ICMSTot")[0];
    const pag = [...inf.getElementsByTagName("detPag")].map((p) => um(p, "tPag")).filter(Boolean);
    const chave = String(inf.getAttribute("Id") || "").replace(/^NFe/, "");
    const valor = this.cent(um(tot, "vNF"));
    if (!chave || !valor) return null;
    // Dados completos para o DANFE que vai anexo ao lembrete semanal (guardados à parte, por mês: _det).
    const tag = (raiz, t) => (raiz ? raiz.getElementsByTagName(t)[0] || null : null);
    const ende = (e) => (e ? { lgr: um(e, "xLgr"), nro: um(e, "nro"), cpl: um(e, "xCpl"), bairro: um(e, "xBairro"), mun: um(e, "xMun"),
      uf: um(e, "UF"), cep: um(e, "CEP"), fone: um(e, "fone") } : {});
    const ide = tag(inf, "ide");
    const transp = tag(inf, "transp");
    const transporta = tag(transp, "transporta");
    const veic = tag(transp, "veicTransp");
    const vol = tag(transp, "vol");
    const fat = tag(inf, "fat");
    const prot = doc.getElementsByTagName("infProt")[0];
    const infAdic = tag(inf, "infAdic");
    const campos = (raiz, lista) => { const o = {}; lista.forEach((k) => { const v = um(raiz, k); if (v !== "") o[k] = v; }); return o; };
    const det = {
      ide: campos(ide, ["tpNF", "dhEmi", "dEmi", "dhSaiEnt", "dSaiEnt", "hSaiEnt", "natOp", "serie", "nNF", "mod"]),
      emit: { nome: um(emit, "xNome"), fant: um(emit, "xFant"), doc: um(emit, "CNPJ") || um(emit, "CPF"), ie: um(emit, "IE"), iest: um(emit, "IEST"), im: um(emit, "IM"),
        end: ende(tag(emit, "enderEmit")) },
      dest: { nome: um(dest, "xNome"), doc: um(dest, "CNPJ") || um(dest, "CPF") || um(dest, "idEstrangeiro"), ie: um(dest, "IE"), end: ende(tag(dest, "enderDest")) },
      tot: campos(tot, ["vBC", "vICMS", "vICMSDeson", "vFCP", "vBCST", "vST", "vFCPST", "vProd", "vFrete", "vSeg", "vDesc", "vII", "vIPI", "vIPIDevol",
        "vPIS", "vCOFINS", "vOutro", "vNF", "vTotTrib", "vICMSUFDest", "vICMSUFRemet", "vFCPUFDest"]),
      transp: { mod: um(transp, "modFrete"), nome: um(transporta, "xNome"), doc: um(transporta, "CNPJ") || um(transporta, "CPF"), ie: um(transporta, "IE"),
        ender: um(transporta, "xEnder"), mun: um(transporta, "xMun"), uf: um(transporta, "UF"), placa: um(veic, "placa"), placaUF: um(veic, "UF"), rntc: um(veic, "RNTC"),
        vol: campos(vol, ["qVol", "esp", "marca", "nVol", "pesoL", "pesoB"]) },
      fat: campos(fat, ["nFat", "vOrig", "vDesc", "vLiq"]),
      dup: [...inf.getElementsByTagName("dup")].slice(0, 24).map((d) => ({ n: um(d, "nDup"), venc: um(d, "dVenc"), v: um(d, "vDup") })),
      pag: [...inf.getElementsByTagName("detPag")].map((p) => ({ tipo: um(p, "tPag"), v: um(p, "vPag") })),
      itens: [...inf.getElementsByTagName("det")].slice(0, 300).map((d) => {
        const pr = tag(d, "prod");
        const icms = tag(tag(d, "ICMS"), "*") || tag(d, "ICMS");
        const ipi = tag(d, "IPITrib");
        const orig = um(icms, "orig");
        return { cod: um(pr, "cProd"), desc: um(pr, "xProd").slice(0, 160), ncm: um(pr, "NCM"), cst: orig + (um(icms, "CST") || um(icms, "CSOSN")), cfop: um(pr, "CFOP"),
          un: um(pr, "uCom"), q: um(pr, "qCom"), vUn: um(pr, "vUnCom"), vTot: um(pr, "vProd"),
          vBC: um(icms, "vBC"), vICMS: um(icms, "vICMS"), pICMS: um(icms, "pICMS"), vIPI: um(ipi, "vIPI"), pIPI: um(ipi, "pIPI") };
      }),
      infCpl: um(infAdic, "infCpl").slice(0, 3000),
      infFisco: um(infAdic, "infAdFisco").slice(0, 1000),
      prot: { n: um(prot, "nProt"), dh: um(prot, "dhRecbto") }
    };
    return {
      chave,
      numero: um(inf, "nNF"),
      serie: um(inf, "serie"),
      data: (um(inf, "dhEmi") || um(inf, "dEmi")).slice(0, 10),
      emitente: um(emit, "xNome"),
      razao: um(emit, "xFant"),
      cnpj: um(emit, "CNPJ") || um(emit, "CPF"),
      destino: um(dest, "CNPJ") || um(dest, "CPF"),
      valor,
      pag: [...new Set(pag)],
      produto: um(inf, "xProd"),
      itens: inf.getElementsByTagName("det").length,
      // Parcelas do boleto (duplicatas): o Follow-up de previsões cruza cada parcela com a previsão de mesmo valor.
      dup: det.dup.map((d) => ({ n: d.n, venc: d.venc, v: this.cent(d.v) })).filter((d) => d.v > 0),
      _det: det
    };
  },

  textoArquivo(bytes) {
    try { return new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch (e) { return new TextDecoder("iso-8859-1").decode(bytes); }
  },

  /** Importa XML soltos ou um ZIP com os XML das notas recebidas. Junta com as já guardadas (pela chave da nota). */
  async aoNotas(input) {
    const arquivos = input && input.files ? [...input.files] : [];
    if (input) input.value = "";
    if (!arquivos.length) return;
    const g = this.notasEstado();
    g.lendo = true;
    g.msg = null;
    this.render();
    g.msg = await this.importarNotas(arquivos);
    g.lendo = false;
    this.state.aba = "notas";
    this.render();
  },

  /**
   * Lê e guarda as notas (sem mexer na tela). Usado aqui e no Follow-up de previsões: as notas são as mesmas.
   * Devolve { erro, texto } para mostrar a quem importou.
   */
  async importarNotas(arquivos) {
    if (this.CONSULTA) return null;
    const g = this.notasEstado();
    const novas = [];
    let ignorados = 0;
    try {
      await this.carregarNotas();
      for (const arq of arquivos) {
        if (/\.zip$/i.test(arq.name)) {
          if (!window.JSZip) throw new Error("O leitor de ZIP não carregou. Recarregue a página.");
          const zip = await window.JSZip.loadAsync(await arq.arrayBuffer());
          const xmls = Object.values(zip.files).filter((z) => !z.dir && /\.xml$/i.test(z.name));
          for (const z of xmls) {
            const n = this.lerNotaXml(this.textoArquivo(await z.async("uint8array")));
            if (n) novas.push(n); else ignorados++;
          }
        } else if (/\.xml$/i.test(arq.name)) {
          const n = this.lerNotaXml(this.textoArquivo(new Uint8Array(await arq.arrayBuffer())));
          if (n) novas.push(n); else ignorados++;
        } else ignorados++;
      }
      if (!novas.length) throw new Error("Não achei nenhuma NF-e nos arquivos (envie o ZIP ou os XML das notas).");
      return await this.guardarNotas(novas, ignorados, [this.CARTAO]);
    } catch (e) {
      return { erro: true, texto: (e && e.message) || String(e) };
    }
  },

  /** Junta as notas lidas com as guardadas, marca os cartões em que aparecem e grava. */
  async guardarNotas(novas, ignorados, cartoes) {
    const g = this.notasEstado();
    if (this.CONSULTA) return null;
    try {
      // Grava o documento inteiro: sem ter lido as notas já guardadas, apagaria todas.
      if (g.falhou) throw new Error("Não consegui ler as notas já guardadas. Recarregue a página e tente de novo.");
      const mapa = {};
      g.lista.forEach((n) => { mapa[n.chave] = n; });
      // "Nova" = ainda não estava na aba deste cartão (a mesma nota pode ter sido importada em outro cartão).
      const antes = Object.values(mapa).filter((n) => this.notaDoCartao(n)).length;
      const detalhes = {};
      novas.forEach((n) => {
        const det = n._det;
        delete n._det;
        // A nota fica marcada com o cartão em cuja aba foi importada (mantém os cartões em que já estava).
        const ja = mapa[n.chave];
        n.cartoes = Object.assign({}, (ja && ja.cartoes) || {});
        cartoes.forEach((k) => { n.cartoes[k] = 1; });
        mapa[n.chave] = n;
        const mes = String(n.data || "").slice(0, 7).replace("-", "");
        if (det && mes) { (detalhes[mes] = detalhes[mes] || {})[n.chave] = det; n.det = 1; }
      });
      // Guarda só os últimos meses: notas antigas já não cruzam com fatura aberta.
      const corte = this.somarDias(new Date().toISOString().slice(0, 10), -this.NOTAS_DIAS);
      Object.keys(mapa).forEach((k) => { if (mapa[k].data && mapa[k].data < corte) delete mapa[k]; });
      const quando = new Date().toISOString();
      const por = this.usuario();
      const porCartao = Object.assign({}, g.meta.porCartao || {});
      cartoes.forEach((k) => { porCartao[k] = { atualizadoEm: quando, por }; });
      let nuvem = false;
      try {
        if (window.DadosNucleo) {
          await window.DadosNucleo.gravarConfig(this.NOTAS_DOC, { notas: mapa, atualizadoEm: quando, por, porCartao }, {}, this.DOC[0]);
          // Detalhes (itens, impostos, transporte) por mês de emissão: o lembrete monta o DANFE a partir deles.
          for (const mes of Object.keys(detalhes)) {
            const id = this.NOTAS_DOC + "_det_" + mes;
            let atual = {};
            try {
              const snap = await window.DadosNucleo.lerConfig(id, this.DOC[0]);
              atual = (snap && snap.exists() && (snap.data() || {}).notas) || {};
            } catch (e) { atual = {}; }
            await window.DadosNucleo.gravarConfig(id, { notas: Object.assign({}, atual, detalhes[mes]), atualizadoEm: quando, por }, {}, this.DOC[0]);
          }
          nuvem = true;
        }
      } catch (e) {
        console.warn("[Conciliação cartão] gravar notas", e);
      }
      g.lista = Object.values(mapa);
      g.meta = { atualizadoEm: quando, por, porCartao };
      const acresc = Object.values(mapa).filter((n) => this.notaDoCartao(n)).length - antes;
      this.auditar("CARTAO_NOTAS_IMPORTADAS", novas.length + " nota(s) lida(s), " + Math.max(acresc, 0) + " nova(s)");
      return { erro: !nuvem, texto: novas.length + " nota(s) lida(s), " + Math.max(acresc, 0) + " nova(s)" + (ignorados ? " · " + ignorados + " arquivo(s) que não são NF-e ficaram de fora" : "") + "."
        + (nuvem ? "" : " Não consegui gravar no banco do Integra: as notas ficam só nesta tela até recarregar.") };
    } catch (e) {
      return { erro: true, texto: (e && e.message) || String(e) };
    }
  },

  /* ---------- busca automática das notas com o certificado A1 (api/_lib/notas-recebidas-busca.js) ---------- */
  // Fase de teste: só a Moura Leite (empresa 1) tem certificado cadastrado.
  A1_EMPRESA: "1",
  A1_TIPOS: { nfse: "notas de serviço", nfe: "notas de produto" },

  a1Atende() {
    return !this.CONSULTA && this.empresaDoCartao(this.A1_EMPRESA);
  },

  async a1Pedir(corpo) {
    const auth = window.MouraAuth;
    const token = auth && typeof auth.getIntegraToken === "function" ? await auth.getIntegraToken() : "";
    const headers = { "Content-Type": "application/json" };
    if (token) headers["X-Integra-Token"] = token;
    const res = await fetch("/api/notas-recebidas-busca", { method: "POST", headers, body: JSON.stringify(corpo) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok || j.error) throw new Error(j.error || "HTTP " + res.status);
    return j;
  },

  /** Situação do certificado e das últimas buscas (uma leitura por abertura da tela). */
  async a1Status() {
    const g = this.notasEstado();
    if (g.a1 || g.a1Lendo) return;
    g.a1Lendo = true;
    try { g.a1 = await this.a1Pedir({ acao: "status" }); } catch (e) { g.a1 = { erro: (e && e.message) || String(e) }; }
    g.a1Lendo = false;
    this.render();
  },

  /** Lê uma NFS-e do padrão nacional (nota de serviço). Devolve null se não for NFS-e. */
  lerNfseXml(texto) {
    const doc = new DOMParser().parseFromString(String(texto).replace(/^\uFEFF?\s*<\?xml[^>]*\?>/, ""), "application/xml");
    const no = (raiz, tag) => (raiz ? raiz.getElementsByTagName(tag)[0] || null : null);
    const um = (raiz, tag) => { const e = no(raiz, tag); return e ? String(e.textContent || "").trim() : ""; };
    const inf = no(doc, "infNFSe");
    if (!inf) return null;
    const dps = no(inf, "infDPS");
    const emit = no(inf, "emit") || no(dps, "prest");
    const toma = no(dps, "toma");
    const chave = String(inf.getAttribute("Id") || "").replace(/^NFS/, "");
    // O cartão paga o valor líquido da nota (igual ao do serviço quando não há retenção).
    const valor = this.cent(um(inf, "vLiq")) || this.cent(um(dps, "vServ"));
    if (!chave || !valor) return null;
    return {
      tipo: "nfse",
      chave,
      numero: um(inf, "nNFSe"),
      serie: um(dps, "serie"),
      data: (um(dps, "dhEmi") || um(inf, "dhProc")).slice(0, 10),
      emitente: um(emit, "xNome"),
      razao: um(emit, "xFant"),
      cnpj: um(emit, "CNPJ") || um(emit, "CPF"),
      destino: um(toma, "CNPJ") || um(toma, "CPF"),
      valor,
      pag: [],
      produto: um(dps, "xDescServ").slice(0, 160),
      itens: 1,
      dup: [],
      // Não tem DANFE: marca como completa para não pedir nova importação.
      det: 1
    };
  },

  async a1Abrir(b64) {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).text();
  },

  async a1Buscar(tipo) {
    const g = this.notasEstado();
    if (!this.a1Atende() || g.a1Buscando) return;
    g.a1Buscando = tipo;
    g.msg = null;
    this.render();
    g.msg = await this.a1Trazer(tipo);
    g.a1Buscando = "";
    g.a1 = null;
    this.render();
  },

  async a1Trazer(tipo) {
    const nome = this.A1_TIPOS[tipo];
    const hora = (iso) => { const d = new Date(iso); return isNaN(d) ? "" : d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }); };
    try {
      // Sem as notas guardadas em mãos não dá para juntar: grava-se o documento inteiro.
      await this.carregarNotas();
      const r = await this.a1Pedir({ acao: "buscar", tipo });
      if (r.pulou === "hoje") return { erro: false, texto: "A busca de " + nome + " de hoje já foi feita" + (r.em ? " às " + hora(r.em) : "") + ". A próxima é amanhã." };
      if (r.pulou === "bloqueio") {
        return { erro: true, texto: "O serviço do governo bloqueou por enquanto a busca de " + nome + " (volta sozinho por volta das " + hora(r.ate) + "). "
          + (tipo === "nfe" ? "O Sienge consulta o mesmo CNPJ e pode ficar sem receber notas nesse intervalo. " : "") + (r.motivo ? "Resposta: " + r.motivo : "") };
      }
      const canceladas = new Set(r.canceladas || []);
      const novas = [];
      let fora = 0;
      let ilegiveis = r.ilegiveis || 0;
      for (const z of r.notas || []) {
        const texto = await this.a1Abrir(z);
        const n = tipo === "nfse" ? this.lerNfseXml(texto) : this.lerNotaXml(texto);
        if (!n) { ilegiveis++; continue; }
        // Só as recebidas: o serviço também devolve as que a própria empresa emitiu e as de terceiros.
        if (String(n.destino).replace(/\D/g, "") !== r.cnpj || canceladas.has(n.chave)) { fora++; continue; }
        novas.push(n);
      }
      const resto = (r.resumos ? " " + r.resumos + " ainda sem o XML completo (chegam depois da ciência)." : "") + (fora ? " " + fora + " canceladas ou que não são contra a empresa ficaram de fora." : "")
        + (ilegiveis ? " " + ilegiveis + " não puderam ser lidas." : "") + (r.falta ? " Ainda há mais: clique de novo para continuar." : "") + (r.aviso ? " Parou antes do fim: " + r.aviso : "");
      if (novas.length) {
        // A nota aparece em todos os cartões que atendem a empresa do certificado.
        const cartoes = Object.keys(CARTOES_CONCILIACAO).filter((k) => this.atendeEmpresa(this.cfgDe(k), r.empresa));
        const m = await this.guardarNotas(novas, 0, cartoes);
        if (!m || m.erro) return m;
        await this.a1Pedir({ acao: "confirmar", tipo, nsu: r.nsu });
        return { erro: false, texto: "Busca de " + nome + ": " + m.texto + resto };
      }
      await this.a1Pedir({ acao: "confirmar", tipo, nsu: r.nsu });
      return { erro: false, texto: "Busca de " + nome + ": nenhuma nota nova." + resto };
    } catch (e) {
      return { erro: true, texto: "Não consegui buscar as " + nome + ": " + ((e && e.message) || e) };
    }
  },

  a1Html() {
    if (!this.a1Atende()) return "";
    const g = this.notasEstado();
    if (!g.a1) { this.a1Status(); return ""; }
    const a = g.a1;
    if (a.erro) return "";
    const bt = (tipo) => {
      const c = a[tipo] || {};
      const feita = c.dia === a.hoje && !c.falta;
      const lendo = g.a1Buscando === tipo;
      const dica = !a.certificado ? "O certificado A1 da Moura Leite ainda não foi cadastrado" : feita ? "Já feita hoje. A próxima é amanhã."
        : tipo === "nfe" ? "Consulta a SEFAZ (1 vez por dia). O Sienge usa a mesma consulta." : "Consulta a NFS-e Nacional (1 vez por dia)";
      return `<button type="button" class="btn btn-secondary" title="${this.esc(dica)}" ${!a.certificado || feita || g.a1Buscando ? "disabled" : ""} onclick="${this.NOME}.a1Buscar('${tipo}')">
        <i data-lucide="${lendo ? "loader-2" : "download-cloud"}"></i> ${lendo ? "Buscando..." : c.falta ? "Continuar busca: " + this.A1_TIPOS[tipo] : "Buscar " + this.A1_TIPOS[tipo]}</button>`;
    };
    return bt("nfse") + bt("nfe");
  },

  /** Compras da fatura anterior (fechamento), para cruzar notas do começo do mês. */
  async carregarFaturaAnterior() {
    const s = this.state;
    const venc = s.anterior && s.anterior.vencimento;
    if (!venc || (s.antFatura && s.antFatura.vencimento === venc) || this._lendoAnt) return;
    this._lendoAnt = true;
    const d = await this.lerDoc(this.docFechamento(venc));
    this._lendoAnt = false;
    const fa = (d && d.fatura) || {};
    s.antFatura = { vencimento: venc, inicio: fa.inicio || "", corte: fa.corte || "", linhas: ((d && d.fatura && d.fatura.linhas) || []).filter((l) => l.tipo === "compra" && !l.ausente), manual: (d && d.manual) || {}, usados: new Set((d && d.usados) || []) };
    this.render();
  },

  empresaDoCnpj(cnpj) {
    const dig = String(cnpj || "").replace(/\D/g, "");
    if (!dig) return "";
    const lista = (window.AppState && (AppState.companies || AppState.cachedCompanies)) || (window.EmpresasState && EmpresasState.companies) || [];
    const c = lista.find((x) => String(x.cnpj || x.cnpjCpf || "").replace(/\D/g, "") === dig);
    return c ? String(c.id) : "";
  },

  /** Nota de uma empresa de outro cartão (quando dá para saber pelo CNPJ) fica fora deste cartão. */
  notaDoCartao(n) {
    if (n && n.cartoes) return !!n.cartoes[this.CARTAO];
    const emp = this.empresaDoCnpj(n.destino);
    return !emp || this.empresaDoCartao(emp);
  },

  /**
   * Liga cada nota a: compra desta fatura (mesmo valor, até 5 dias), compra da fatura anterior, título ou previsão do
   * Sienge (mesmo valor e credor parecido ou número da nota no documento). O que sobra: paga com cartão sem compra, ou
   * outra forma de pagamento.
   */
  cruzarNotas(u) {
    const s = this.state;
    const g = this.notasEstado();
    const notas = g.lista.filter((n) => this.notaDoCartao(n));
    const porNota = {};
    const porCompra = {};
    const casar = (compras, onde) => {
      const pares = [];
      notas.forEach((n) => {
        if (porNota[n.chave]) return;
        compras.forEach((l) => {
          if (l.valor !== n.valor && l.valor + (l.iof || 0) !== n.valor) return;
          const dias = this.difDias(l.data, n.data);
          if (dias > 5) return;
          pares.push({ n, l, nota: dias + (1 - this.parecido(l.estabelecimento, n.emitente + " " + n.razao)) * 2 });
        });
      });
      pares.sort((a, b) => a.nota - b.nota);
      const usadas = new Set();
      pares.forEach((p) => {
        if (porNota[p.n.chave] || usadas.has(p.l.id)) return;
        usadas.add(p.l.id);
        porNota[p.n.chave] = { onde, l: p.l };
        if (onde === "atual") porCompra[p.l.id] = p.n;
      });
    };
    if (u) casar(u.compras, "atual");
    if (s.antFatura) casar(s.antFatura.linhas, "anterior");
    const titulos = (s.sienge && s.sienge.titulos) || [];
    notas.forEach((n) => {
      if (porNota[n.chave]) return;
      const cands = titulos.filter((t) => t.valor === n.valor && (this.parecido(n.emitente + " " + n.razao, t.credor) >= 0.34
        || (n.numero && new RegExp("(^|\\D)0*" + n.numero + "(\\D|$)").test(t.documento || ""))));
      const t = cands.find((x) => x.tipo === "previsao" || x.docPrevisao) || cands[0];
      if (t) porNota[n.chave] = { onde: t.tipo === "previsao" || t.docPrevisao ? "previsao" : "titulo", t };
      else porNota[n.chave] = { onde: n.pag.indexOf("03") >= 0 ? "cartao" : "outra" };
    });
    this._cruz = { notas, porNota, porCompra };
    return this._cruz;
  },

  /** Previsão do Sienge da compra que já tem nota: a ligada à compra, ou uma de mesmo valor e fornecedor parecido. */
  previsaoDaCompra(l, r, n) {
    const ehPrev = (t) => t && (t.tipo === "previsao" || t.docPrevisao);
    const lig = ((r && r.titulos) || []).find(ehPrev);
    if (lig) return lig;
    const nome = l.estabelecimento + " " + (n ? n.emitente + " " + (n.razao || "") : "");
    return ((this.state.sienge && this.state.sienge.titulos) || []).find((t) => ehPrev(t) && this.bateValor(l, t.valor) && this.parecido(nome, t.credor) >= 0.34) || null;
  },

  tituloNf(l, r) {
    const n = this.notaDaCompra(l);
    const p = this.previsaoDaCompra(l, r, n);
    const nf = "NF " + n.numero + " · " + n.emitente + " · CNPJ " + n.cnpj;
    return nf + "\n" + (p ? "Previsão " + p.titulo + "/" + p.parcela + " · " + p.credor + " · venc. " + this.dataBr(p.vencimento) : "Compra sem previsão financeira");
  },

  notaDaCompra(l) {
    return this._cruz && this._cruz.porCompra[l.id];
  },

  /** Situação da nota no cruzamento (texto, classe do selo e se ainda falta lançar o título). */
  situacaoNota(n, x, u) {
    if (x.onde === "atual") {
      const r = (u && u.res[x.l.id]) || {};
      if (r.situacao === "ok" || r.situacao === "confirmado") return { grupo: "ok", rot: "Compra conciliada", cls: "ccom-sit ccom-sit-pago" };
      if (r.como === "semTitulo") return { grupo: "ok", rot: "Compra marcada sem título", cls: "ccom-sit" };
      if (r.situacao === "anterior") return { grupo: "ok", rot: "Compra lançada na fatura anterior", cls: "ccom-sit" };
      if (r.situacao === "conferir") return { grupo: "pend", rot: "Compra a conferir", cls: "ccom-sit ccom-sit-prog" };
      return { grupo: "pend", rot: "Compra sem título: lançar", cls: "cc-selo-alerta" };
    }
    if (x.onde === "anterior") {
      const a = this.state.antFatura || {};
      const m = a.manual && a.manual[x.l.id];
      const tem = m && ((m.titulos && m.titulos.length) || m.semTitulo || m.confirmado);
      return tem ? { grupo: "ok", rot: "Compra da fatura anterior, com título", cls: "ccom-sit ccom-sit-pago" }
        : { grupo: "pend", rot: "Compra da fatura anterior (venc. " + this.dataBr(a.vencimento) + ")", cls: "ccom-sit ccom-sit-prog" };
    }
    if (x.onde === "previsao") return { grupo: "pend", rot: "Previsão no Sienge: trocar por título", cls: "cc-selo-alerta" };
    if (x.onde === "titulo") return { grupo: "ok", rot: "Título no Sienge", cls: "ccom-sit ccom-sit-pago" };
    if (x.onde === "cartao") return { grupo: "pend", rot: "Paga com cartão, sem compra nas faturas", cls: "ccom-sit ccom-sit-prog" };
    // A nota de serviço não diz como foi paga.
    if (n.tipo === "nfse") return { grupo: "outra", rot: "Nota de serviço sem compra nem título", cls: "ccom-sit" };
    return { grupo: "outra", rot: "Outra forma de pagamento", cls: "ccom-sit" };
  },

  setNotasFiltro(v) {
    this.state.notasFiltro = v === "__todos" ? "todas" : v;
    this.render();
  },

  notasHtml(u) {
    const s = this.state;
    const g = this.notasEstado();
    if (!g.lido) { this.carregarNotas().then(() => this.render()); }
    if (s.anterior && s.anterior.vencimento && !(s.antFatura && s.antFatura.vencimento === s.anterior.vencimento)) this.carregarFaturaAnterior();
    const botao = `<label class="btn btn-primary" style="cursor:pointer;">
        <i data-lucide="${g.lendo ? "loader-2" : "file-up"}"></i> ${g.lendo ? "Lendo as notas..." : "Importar notas recebidas (ZIP ou XML)"}
        <input type="file" accept=".zip,.xml" multiple hidden ${g.lendo ? "disabled" : ""} onchange="${this.NOME}.aoNotas(this)">
      </label>`;
    const c = this.cruzarNotas(u);
    // Notas ligadas a uma compra do cartão já aparecem na aba Conciliar fatura: aqui só as que não acharam compra.
    const comCompra = c.notas.filter((n) => c.porNota[n.chave].l).length;
    // Notas sem o detalhe do DANFE (importadas antes de 16/12/2026): pedir nova importação.
    const minhas = g.lista.filter((n) => this.notaDoCartao(n));
    const semDet = minhas.filter((n) => !n.det).length;
    const linhasN = c.notas.filter((n) => !c.porNota[n.chave].l).map((n) => ({ n, x: c.porNota[n.chave] })).map((o) => Object.assign(o, { sit: this.situacaoNota(o.n, o.x, u) }));
    const filtro = s.notasFiltro || "pend";
    const conta = (gr) => linhasN.filter((o) => o.sit.grupo === gr).length;
    const lista = linhasN.filter((o) => filtro === "todas" || o.sit.grupo === filtro)
      .sort((a, b) => a.n.data.localeCompare(b.n.data) || a.n.emitente.localeCompare(b.n.emitente));
    const datas = minhas.map((n) => n.data).filter(Boolean).sort();
    const metaCartao = (g.meta.porCartao || {})[this.CARTAO] || {};
    const pagTxt = (n) => n.pag.map((p) => this.PAG_NFE[p] || p).join(", ") || "—";
    const detalhe = (o) => {
      const x = o.x;
      if (x.l) return `${this.esc(x.l.estabelecimento)} · ${this.esc(x.l.portador)} <small class="ccla-fx">•••• ${this.esc(x.l.final)} · ${this.esc(this.dataBr(x.l.data))}</small>`;
      if (x.t) return `${this.esc(x.t.titulo)}/${this.esc(x.t.parcela)} · ${this.esc(x.t.credor)} <small class="ccla-fx">venc. ${this.esc(this.dataBr(x.t.vencimento))}</small>`;
      return `<span class="ccla-fx">—</span>`;
    };
    const sel = window.MlSelectUnico ? MlSelectUnico.html({ id: this.ROOT + "-nf-filtro", label: "Mostrar", largura: "300px",
      items: [{ id: "pend", label: "Pendentes de título (" + conta("pend") + ")" }, { id: "ok", label: "Já com título ou conciliadas (" + conta("ok") + ")" }, { id: "outra", label: "Outra forma de pagamento (" + conta("outra") + ")" }],
      selectedId: filtro === "todas" ? "__todos" : filtro, todos: { id: "__todos", label: "Todas as notas (" + linhasN.length + ")" }, semId: true, semSeta: true }) : "";
    // Separa as notas pelo período (corte) de cada fatura: anterior, atual e depois do corte.
    const f = s.fatura || {};
    const a = s.antFatura || null;
    const atualCorte = f.corte || (f.vencimento ? this.somarDias(f.vencimento, -7) : "");
    const antCorte = a ? (a.corte || (f.inicio ? this.somarDias(f.inicio, -1) : this.somarDias(a.vencimento, -7))) : "";
    const atualIni = f.inicio || (antCorte ? this.somarDias(antCorte, 1) : "");
    const antIni = a ? (a.inicio || "") : "";
    const grupos = [];
    const grupo = (id, titulo) => { grupos.push({ id, titulo, itens: [] }); return grupos[grupos.length - 1]; };
    const gAntes = grupo("antes", "Antes da fatura anterior");
    const gAnt = a ? grupo("ant", "Fatura anterior · venc. " + this.dataBr(a.vencimento) + (antIni ? " · compras de " + this.dataBr(antIni) + " a " + this.dataBr(antCorte) : " · compras até " + this.dataBr(antCorte))) : null;
    const gAtual = f.vencimento ? grupo("atual", "Fatura atual · venc. " + this.dataBr(f.vencimento) + (atualIni ? " · compras de " + this.dataBr(atualIni) + " a " + this.dataBr(atualCorte) : "")) : null;
    const gDepois = grupo("depois", "Depois do corte da fatura atual (próxima fatura)");
    const gSem = grupo("sem", "Notas");
    lista.forEach((o) => {
      let g;
      if (o.x.onde === "atual" && gAtual) g = gAtual;
      else if (o.x.onde === "anterior" && gAnt) g = gAnt;
      else if (gAtual && atualCorte && o.n.data > atualCorte) g = gDepois;
      else if (gAtual && (!atualIni || o.n.data >= atualIni)) g = gAtual;
      else if (gAnt && (!antIni || o.n.data >= antIni)) g = gAnt;
      else if (gAtual || gAnt) g = gAntes;
      else g = gSem;
      g.itens.push(o);
    });
    const linhaNota = (o) => `<tr class="${o.sit.grupo === "pend" ? "is-alerta" : ""}">
        <td class="is-center">${this.esc(this.dataBr(o.n.data))}</td>
        <td class="is-center">${this.esc(o.n.numero)}</td>
        <td style="white-space:normal;" title="${this.esc((o.n.razao ? o.n.razao + " · " : "") + "CNPJ " + o.n.cnpj + (o.n.produto ? " · " + o.n.produto : ""))}">${this.esc(o.n.emitente)}${o.n.produto ? ` <small class="ccla-fx">${this.esc(o.n.produto)}${o.n.itens > 1 ? " e mais " + (o.n.itens - 1) : ""}</small>` : ""}</td>
        <td class="is-right">${this.esc(this.brl(o.n.valor))}</td>
        <td>${this.esc(pagTxt(o.n))}</td>
        <td style="white-space:normal;"><span class="${o.sit.cls}" style="white-space:normal;">${this.esc(o.sit.rot)}</span></td>
        <td style="white-space:normal;">${detalhe(o)}</td>
      </tr>`;
    const soma = (itens) => itens.reduce((n, o) => n + o.n.valor, 0);
    const corpo = grupos.filter((g) => g.itens.length).map((g) => `<tr class="ccon-nf-grupo"><td colspan="7">${this.esc(g.titulo)} · ${g.itens.length} nota(s) · ${this.esc(this.brl(soma(g.itens)))}</td></tr>`
      + g.itens.map(linhaNota).join("")).join("");
    return `<section class="ccon-sobra">
        <div class="ccon-topo">${botao}${this.a1Html()}<div class="ccla-f-sel">${sel}</div></div>
        ${g.msg ? `<p class="${g.msg.erro ? "ccla-erro" : "ccla-info"}">${this.esc(g.msg.texto)}</p>` : ""}
        ${semDet ? `<p class="ccla-erro">${semDet} nota(s) foram importadas antes do DANFE completo e sairiam no lembrete sem os dados da nota (endereço, impostos, itens). Importe o ZIP das notas de novo para completar.</p>` : ""}
        <p class="ccla-info">${minhas.length ? minhas.length + " nota(s) guardada(s) neste cartão, emitidas de " + this.esc(this.dataBr(datas[0])) + " a " + this.esc(this.dataBr(datas[datas.length - 1])) + (metaCartao.atualizadoEm ? " · última importação em " + this.esc(this.dataBr(String(metaCartao.atualizadoEm).slice(0, 10))) + (metaCartao.por ? " por " + this.esc(metaCartao.por) : "") : "") + ". "
          : ""}Cada nota é ligada à compra do cartão de mesmo valor (até 5 dias de diferença), desta fatura ou da anterior${s.antFatura ? " (venc. " + this.esc(this.dataBr(s.antFatura.vencimento)) + ")" : ""}, ou a um título/previsão do Sienge de mesmo valor e fornecedor. Aqui ficam só as notas <strong>sem compra no cartão</strong>${comCompra ? " (" + comCompra + " nota(s) com compra aparecem na aba Conciliar fatura, na própria compra)" : ""}.${u ? "" : " Busque no Sienge para cruzar com a fatura atual."}</p>
        ${minhas.length ? `<div class="cc-scroll"><table class="cc-table">
          <thead><tr><th class="is-center">Emissão</th><th class="is-center">NF</th><th>Emitente</th><th class="is-right">Valor</th><th>Pagamento na nota</th><th>Cruzamento</th><th>Compra ou título</th></tr></thead>
          <tbody>${corpo || `<tr><td colspan="7" style="text-align:center;padding:30px;white-space:normal;">Nenhuma nota nesse filtro.</td></tr>`}</tbody>
        </table></div>` : `<div class="tvig-empty">Importe o ZIP com os XML das notas recebidas (emitidas contra a empresa).</div>`}
      </section>`;
  },

  setAba(aba) {
    this.state.aba = aba;
    this.render();
  },

  tabelaHtml(u) {
    const s = this.state;
    const f = s.filtro;
    // Estornos entram na lista com a situação "Estorno" (sem título no Sienge).
    const resEstorno = { situacao: "estorno", titulos: [], como: "estorno" };
    const estornos = ((s.fatura && s.fatura.linhas) || []).filter((l) => l.tipo === "estorno" && this.linhaVisivel(l));
    // Anuidade, tarifas e IOF que não ficou ligado a uma compra também aparecem na lista (situação "Tarifa").
    const resTarifa = { situacao: "tarifa", titulos: [], como: "tarifa" };
    const tarifas = ((s.fatura && s.fatura.linhas) || []).filter((l) => this.ehTarifa(l) && this.linhaVisivel(l));
    const resDe = (l) => (l.tipo === "estorno" ? resEstorno : (l.tipo === "outro" ? resTarifa : u.res[l.id]));
    const lista = u.compras.concat(estornos, tarifas).filter((l) => this.passaFiltro(l, resDe(l)));
    const o = s.ordem || { campo: "data", dir: 1 };
    lista.sort((a, b) => (o.campo === "valor" ? (a.valor - b.valor) * o.dir : a.data.localeCompare(b.data) * o.dir)
      || a.data.localeCompare(b.data) || a.estabelecimento.localeCompare(b.estabelecimento));
    const linhas = lista.map((l) => {
      const r = resDe(l);
      const extra = [l.parcela ? "parcela " + l.parcela : "", l.moeda ? l.moeda + " " + l.valorMoeda : ""].filter(Boolean).join(" · ");
      const acoes = [];
      if (this.CONSULTA) { /* só consulta: sem confirmar nem editar */ }
      else if ((r.situacao === "conferir" || r.situacao === "ok" || r.situacao === "anterior") && !this.temPrevisao(r.titulos)) acoes.push({ icone: "check", title: "Confirmar este vínculo", onclick: `${this.NOME}.confirmar('${this.esc(l.id)}')` });
      if (!this.CONSULTA && r.situacao !== "estorno" && r.situacao !== "tarifa") acoes.push({ tipo: "editar", title: "Escolher os títulos desta compra", onclick: `${this.NOME}.abrir('${this.esc(l.id)}')` });
      const botoes = typeof window.botoesAcaoHtml === "function" ? window.botoesAcaoHtml(acoes) : "";
      const tr = `<tr class="${(r.situacao === "sem" && r.como !== "semTitulo") || r.situacao === "anterior" ? "is-alerta" : ""}">
        <td class="is-center">${this.esc(this.dataBr(l.data))}</td>
        <td title="${this.esc(l.estabelecimento + (extra ? " · " + extra : ""))}">${this.esc(l.estabelecimento)}${extra ? ` <small class="ccla-fx">${this.esc(extra)}</small>` : ""}${l.ausente ? ` <small class="ccon-outra-data" title="Estava no arquivo anterior desta fatura e não veio no último importado (cancelada ou estornada?)">não veio no último arquivo</small>` : ""}</td>
        <td title="${this.esc(l.portador + (this.nomeCartao(l) ? " · " + this.nomeCartao(l) : ""))}">${this.esc(l.portador)} <small class="ccla-fx">•••• ${this.esc(l.final)}</small>${this.nomeCartao(l) ? ` <small class="ccon-nome-cartao">${this.esc(this.nomeCartao(l))}</small>` : ""}</td>
        <td class="is-right">${this.esc(this.brl(l.valor))}</td>
        <td class="is-right">${l.iof ? this.esc(this.brl(l.iof)) : `<span class="ccla-fx">—</span>`}</td>
        <td class="is-right ccon-dif-td">${this.difHtml(this.diferenca(l, r))}</td>
        <td>${this.seloSituacao(r)}${r.motivo ? `<small class="ccon-motivo" title="${this.esc(r.motivo)}">${this.esc(r.motivo)}</small>` : ""}${l.tipo === "compra" && this.notaDaCompra(l) && this.nfAindaPendente(r) ? `<small class="ccon-motivo ccon-nf" title="${this.esc(this.tituloNf(l, r))}">NF ${this.esc(this.notaDaCompra(l).numero)} recebida em ${this.esc(this.dataBr(this.notaDaCompra(l).data))}</small>` : ""}${l.tipo === "compra" && this.usuarioNovo(l) ? `<span class="cc-selo-alerta ccon-usuario-novo" title="${this.esc(l.portador)} não está em Cartão de crédito › Configurações">Usuário novo, atualizar configurações</span>` : ""}</td>
        <td class="ccon-tits">${r.titulos.map((t) => this.tituloCurto(t)).join("") || `<span class="ccla-fx">—</span>`}${r.divisao ? this.divisaoHtml(r.divisao) : ""}</td>
        ${this.CONSULTA ? "" : `<td class="is-right tvig-acoes">${botoes}</td>`}
      </tr>`;
      return tr + (s.aberto === l.id ? this.painelHtml(l, u) : "");
    }).join("");
    return `<div class="cc-scroll ccon-scroll">
        <table class="cc-table ccon-table">
          <colgroup><col style="width:84px"><col style="width:20%"><col style="width:14%"><col style="width:96px"><col style="width:84px"><col style="width:104px"><col style="width:150px"><col>${this.CONSULTA ? "" : `<col style="width:84px">`}</colgroup>
          <thead><tr>${this.thOrdem("data", "Data", "is-center")}<th>Estabelecimento</th><th>Portador</th>${this.thOrdem("valor", "Valor", "is-right")}<th class="is-right" title="IOF cobrado à parte na fatura (compra no exterior)">IOF</th><th class="is-right" title="Cartão menos título: acréscimo ou desconto a informar no pagamento do título">Diferença</th><th>Situação</th><th>Título(s) no Sienge</th>${this.CONSULTA ? "" : `<th class="is-right">Ações</th>`}</tr></thead>
          <tbody>${linhas || `<tr><td colspan="${this.CONSULTA ? 8 : 9}" style="text-align:center;padding:30px;white-space:normal;">Nenhuma compra para exibir com esses filtros.</td></tr>`}</tbody>
        </table>
      </div>`;
  },

  /* ---------- abatimento de adiantamento (anúncios) ---------- */
  /**
   * Regra (Dani, 08/12/2026), por cartão com centros de custo marcados nas Configurações (ex.: 7130 Avaré):
   *  - Débitos de anúncio do cartão sem título (Facebook e Google) são cobertos pelas notas do Sienge sem compra
   *    na fatura, da mesma plataforma, com centro de custo do cartão. O valor do cartão é dividido entre as notas
   *    na proporção do valor de cada uma.
   *  - O que sobra de cada nota é abatido do saldo de adiantamento (tela Adiantamentos) da mesma plataforma e com o
   *    mesmo centro de custo, sempre do pedido/contrato mais antigo primeiro.
   *  - Adyen e Dlocal são intermediadoras do Facebook; Google abate do adiantamento do próprio Google.
   * O Integra só calcula e mostra; o abatimento é feito à mão no Sienge (e o saldo muda na próxima importação).
   */
  plataformaAnuncio(nome) {
    const n = this.chave(nome);
    if (/\b(facebk|facebook|meta platforms|adyen|dlocal)\b/.test(n)) return "facebook";
    if (/\bgoogle\b/.test(n) && !/\b(cloud|workspace|gsuite)\b/.test(n)) return "google";
    if (/\btik ?tok\b|\bbytedance\b/.test(n)) return "tiktok";
    if (/\blinkedin\b/.test(n)) return "linkedin";
    return "";
  },

  /** Fornecedores de mídia, na ordem em que aparecem no abatimento. */
  PLATAFORMAS: { facebook: "Facebook (Adyen / Dlocal)", google: "Google", tiktok: "TikTok", linkedin: "LinkedIn" },

  /**
   * Cartões do abatimento. Clara: os cartões com centros de custo nas Configurações. Itaú (Dani, 10/12/2026): um
   * cartão só para a empresa, então entra a fatura inteira (todos os portadores e centros de custo), separada por
   * fornecedor de mídia.
   */
  cartoesAbatimento() {
    const c = this.cfg();
    if (c.banco === "itau") return [{ chave: "", portador: c.rotulo, final: "", nome: c.conta ? "conta " + c.conta : "", centros: [], ids: [], todos: true }];
    return this.cartoesComCentros();
  },

  /** Cartões com centros de custo marcados nas Configurações. */
  cartoesComCentros() {
    const cols = CONFIG_CARTOES.dados.colaboradores || {};
    const out = [];
    Object.keys(cols).forEach((k) => ((cols[k] && cols[k].cartoes) || []).forEach((x) => {
      const ids = (x.centros || []).map((c) => String(c.id)).filter(Boolean);
      if (x.final && ids.length) out.push({ chave: k, portador: cols[k].nome || k, final: String(x.final), nome: x.nome || "", centros: x.centros, ids });
    }));
    return out;
  },

  idsCentro(texto) {
    return String(texto || "").split(" · ").map((x) => (x.trim().match(/^(\d+)/) || [])[1]).filter(Boolean);
  },

  /** Relatório de adiantamentos importado (tela Adiantamentos), lido uma vez e guardado para todos os cartões. */
  async carregarAdiantamentos(forcar) {
    const g = window._cartaoAdto = window._cartaoAdto || { dados: null, carregando: false, lido: false, erro: "" };
    if (g.carregando || (g.lido && !forcar)) return g;
    g.carregando = true;
    try {
      const viva = window.AdiantamentosApp && AdiantamentosApp.state && AdiantamentosApp.state.dados;
      let dados = viva || null;
      if (!dados && window.DadosNucleo && typeof DadosNucleo.lerConfig === "function") {
        const snap = await DadosNucleo.lerConfig("relatorio_atual", "adiantamentos");
        dados = snap && snap.exists && snap.exists() ? snap.data() : null;
      }
      g.dados = dados && Array.isArray(dados.docs) ? dados : null;
      g.erro = "";
    } catch (e) {
      g.erro = (e && e.message) || "falha ao ler";
    }
    g.carregando = false;
    g.lido = true;
    return g;
  },

  abatimentos(u) {
    const cartoes = this.cartoesAbatimento();
    if (!cartoes.length || !this.state.fatura) return [];
    const g = window._cartaoAdto || {};
    const adto = ((g.dados && g.dados.docs) || []).filter((d) => d && d.saldo > 0.005 && this.plataformaAnuncio(d.credor))
      .map((d) => ({ d, plat: this.plataformaAnuncio(d.credor), ids: this.idsCentro(d.centroCusto), resto: Math.round(d.saldo * 100) }))
      .sort((a, b) => String(a.d.abertoDesde || "9999").localeCompare(String(b.d.abertoDesde || "9999")));
    const notasUsadas = new Set();
    return cartoes.map((c) => {
      const doCartao = u.compras.filter((l) => (c.todos || String(l.final) === c.final) && u.res[l.id] && this.plataformaAnuncio(l.estabelecimento));
      const compras = doCartao.filter((l) => u.res[l.id].situacao === "sem");
      // Compras já vinculadas a nota da mesma plataforma (inclusive uma nota dividida entre várias compras): a nota
      // pode ter sobrado (abate do adiantamento) ou faltado (adiantamento para fechar a fatura). Dani, 10/12/2026.
      const vinculadas = doCartao.filter((l) => { const r = u.res[l.id]; return r.situacao !== "sem" && r.titulos.length && !/^reembolso/.test(String(r.como || "")); });
      if (!compras.length && !vinculadas.length && !u.sobra.length) return null;
      const plats = Object.keys(this.PLATAFORMAS).map((plat) => {
        const deb = compras.filter((l) => this.plataformaAnuncio(l.estabelecimento) === plat);
        const debSem = deb.reduce((n, l) => n + l.valor, 0);
        const vinc = vinculadas.filter((l) => this.plataformaAnuncio(l.estabelecimento) === plat);
        const notasVinc = new Map();
        vinc.forEach((l) => u.res[l.id].titulos.forEach((t) => {
          // Nota vinculada entra mesmo se o Sienge já a mostra como paga: o que importa é o valor da nota contra o cartão.
          if (this.plataformaAnuncio(t.credor) === plat && !notasUsadas.has(t.chave)) notasVinc.set(t.chave, t);
        }));
        const vincOk = vinc.filter((l) => u.res[l.id].titulos.some((t) => notasVinc.has(t.chave)));
        const livres = u.sobra.filter((t) => t.tipo === "cartao" && !t.pago && !notasUsadas.has(t.chave) && !notasVinc.has(t.chave)
          && this.plataformaAnuncio(t.credor) === plat && !/^ADTO\b/i.test(String(t.documento || ""))
          && (c.todos || (t.centrosCusto || []).some((cc) => c.ids.indexOf(String(cc.id)) >= 0)));
        if (!deb.length && !livres.length && !notasVinc.size) return null;
        const notas = [...notasVinc.values()].concat(livres);
        notas.forEach((t) => notasUsadas.add(t.chave));
        const debVinc = vincOk.reduce((n, l) => n + l.valor, 0);
        const debito = debSem + debVinc;
        const totalNotas = notas.reduce((n, t) => n + t.valor, 0);
        const cobre = Math.min(debito, totalNotas);
        // 1º cada nota vinculada é coberta pelas compras dela (nota dividida: na proporção do valor das notas do grupo);
        // 2º o que sobrar de compra (sem título ou vinculada a mais que a nota) cobre o saldo das notas, na proporção.
        const linhas = notas.map((t) => ({ t, cartao: 0, sobra: 0, abates: [], semSaldo: 0, vinculada: notasVinc.has(t.chave) }));
        const porChave = new Map(linhas.map((ln) => [ln.t.chave, ln]));
        let restoCompras = debSem;
        vincOk.forEach((l) => {
          const dela = u.res[l.id].titulos.map((t) => porChave.get(t.chave)).filter(Boolean);
          const tot = dela.reduce((n, ln) => n + ln.t.valor, 0);
          let falta = l.valor;
          dela.forEach((ln, i) => {
            const livre = ln.t.valor - ln.cartao;
            const quer = i === dela.length - 1 ? falta : Math.round(l.valor * ln.t.valor / (tot || 1));
            const v = Math.max(0, Math.min(livre, quer, falta));
            ln.cartao += v;
            falta -= v;
          });
          restoCompras += falta;
        });
        const saldoNotas = linhas.reduce((n, ln) => n + (ln.t.valor - ln.cartao), 0);
        const usar = Math.min(restoCompras, saldoNotas);
        let distribuido = 0;
        const comSaldo = linhas.filter((ln) => ln.t.valor - ln.cartao > 0);
        comSaldo.forEach((ln, i) => {
          const livre = ln.t.valor - ln.cartao;
          const v = i === comSaldo.length - 1 ? usar - distribuido : Math.min(livre, Math.round(usar * livre / (saldoNotas || 1)));
          ln.cartao += v;
          distribuido += v;
        });
        linhas.forEach((ln) => { ln.sobra = ln.t.valor - ln.cartao; });
        // Sobra de cada nota: abate do adiantamento mais antigo da mesma plataforma e do mesmo centro de custo.
        // O que não couber vai para o mais antigo da mesma plataforma e da mesma empresa, em outro centro de
        // custo (Dani, 09/12/2026), marcado na tela como "outro centro de custo".
        const abater = (ln, cabe, outroCc) => {
          adto.forEach((a) => {
            if (ln.semSaldo <= 0 || a.resto <= 0 || a.plat !== plat || !cabe(a)) return;
            const v = Math.min(ln.semSaldo, a.resto);
            a.resto -= v;
            ln.semSaldo -= v;
            ln.abates.push({ a, valor: v, outroCc });
          });
        };
        linhas.forEach((ln) => {
          ln.semSaldo = ln.sobra;
          const ids = (ln.t.centrosCusto || []).map((cc) => String(cc.id));
          abater(ln, (a) => a.ids.some((id) => ids.indexOf(id) >= 0), false);
        });
        linhas.forEach((ln) => {
          const ids = (ln.t.centrosCusto || []).map((cc) => String(cc.id));
          // Só adiantamento do mesmo departamento da nota (anúncio é do Marketing; contrato do Comercial/vendas não serve).
          const depsNota = (ln.t.departamentos || []).map((d) => this.depChave(d.nome || d.id)).filter(Boolean);
          const depOk = (a) => {
            const dep = this.depChave(a.d.depManual || a.d.departamento);
            if (!dep) return false;
            return depsNota.length ? depsNota.indexOf(dep) >= 0 : dep.indexOf("marketing") >= 0;
          };
          abater(ln, (a) => String(a.d.empresaId || "") === String(ln.t.empresaId || "") && !a.ids.some((id) => ids.indexOf(id) >= 0) && depOk(a), true);
        });
        const porDoc = new Map();
        linhas.forEach((ln) => ln.abates.forEach((x) => {
          const atual = porDoc.get(x.a.d.chave) || { d: x.a.d, valor: 0, outroCc: false };
          atual.valor += x.valor;
          atual.outroCc = atual.outroCc || x.outroCc;
          porDoc.set(x.a.d.chave, atual);
        }));
        const outroCc = linhas.reduce((n, ln) => n + ln.abates.filter((x) => x.outroCc).reduce((m, x) => m + x.valor, 0), 0);
        return {
          plat, deb, vinc: vincOk, debSem, debVinc, debito, notas: linhas, totalNotas, cobre,
          faltaNota: debito - cobre,
          sobra: linhas.reduce((n, ln) => n + ln.sobra, 0),
          semSaldo: linhas.reduce((n, ln) => n + ln.semSaldo, 0),
          outroCc,
          contratos: [...porDoc.values()]
        };
      }).filter(Boolean);
      return plats.length ? { c, plats } : null;
    }).filter(Boolean);
  },

  abatimentoHtml(u) {
    if (!this.cartoesAbatimento().length) return "";
    const g = window._cartaoAdto;
    if (!g || (!g.lido && !g.carregando)) {
      this.carregarAdiantamentos().then(() => this.render());
      return "";
    }
    if (g.carregando) return `<section class="ccon-sobra"><h4>Abatimento de adiantamento</h4><p class="ccla-info">Lendo o relatório de adiantamentos…</p></section>`;
    const blocos = this.abatimentos(u);
    if (!blocos.length) return "";
    const nomePlat = this.PLATAFORMAS;
    const real = (v) => this.brl(v);
    const corpo = blocos.map(({ c, plats }) => {
      const tit = c.todos ? `${this.esc(c.portador)}${c.nome ? " · " + this.esc(c.nome) : ""}`
        : `${this.esc(c.portador)} •••• ${this.esc(c.final)}${c.nome ? " · " + this.esc(c.nome) : ""}`;
      const ccs = c.centros.map((x) => x.id + (x.nome ? " - " + x.nome : "")).join(" · ");
      return `<div class="ccon-abt-cartao">
        <h5>${tit} ${c.todos ? `<small>fatura inteira, por fornecedor de mídia · cada nota abate o adiantamento do centro de custo dela</small>` : `<small title="${this.esc(ccs)}">CC ${this.esc(c.ids.join(", "))}</small>`}</h5>
        ${plats.map((pl) => {
          const notas = pl.notas.map((ln) => `<tr>
              <td class="is-center">${this.esc(ln.t.titulo)}/${this.esc(ln.t.parcela)}</td>
              <td title="${this.esc(ln.t.credor)}">${this.esc(ln.t.credor)} <small class="ccla-fx">${this.esc(ln.t.documento)}</small>${ln.vinculada ? ` <span class="ccon-abt-outro" title="Nota já vinculada a compra(s) do cartão">vinculada</span>` : ""}</td>
              <td title="${this.esc(this.centroCustoTexto(ln.t))}">${this.esc(this.centroCustoTexto(ln.t))}</td>
              <td class="is-right">${this.esc(real(ln.t.valor))}</td>
              <td class="is-right">${this.esc(real(ln.cartao))}</td>
              <td class="is-right"><strong>${this.esc(real(ln.sobra))}</strong></td>
            </tr>`).join("");
          const contratos = pl.contratos.map((x) => `<tr>
              <td><strong>${this.esc(x.d.rotulo)}</strong>${x.outroCc ? ` <span class="ccon-abt-outro" title="Sem saldo no centro de custo da nota: contrato mais antigo da mesma empresa">outro centro de custo</span>` : ""}</td>
              <td title="${this.esc(x.d.credor)}">${this.esc(x.d.credor)}</td>
              <td title="${this.esc(x.d.centroCusto || "")}">${this.esc(x.d.centroCusto || "—")}</td>
              <td class="is-center">${this.esc(x.d.abertoDesde ? this.dataBr(x.d.abertoDesde) : "—")}</td>
              <td class="is-right">${this.esc(real(Math.round(x.d.saldo * 100)))}</td>
              <td class="is-right"><strong>${this.esc(real(x.valor))}</strong></td>
              <td class="is-right">${this.esc(real(Math.round(x.d.saldo * 100) - x.valor))}</td>
            </tr>`).join("");
          return `<div class="ccon-abt-plat">
            <p class="ccon-abt-plat-nome">${nomePlat[pl.plat]}</p>
            <div class="ccon-kpis ccon-abt-kpis">
              <div class="ccom-kpi"><span>Débitos do cartão</span><strong>${this.esc(real(pl.debito))}</strong><small>${pl.deb.length + pl.vinc.length} compra(s)${pl.vinc.length ? " · " + pl.vinc.length + " já vinculada(s)" : ""}${pl.deb.length ? " · " + pl.deb.length + " sem título" : ""}</small></div>
              <div class="ccom-kpi"><span>Notas no Sienge</span><strong>${this.esc(real(pl.totalNotas))}</strong><small>${pl.notas.length} nota(s)${pl.notas.some((n) => n.vinculada) ? " · " + pl.notas.filter((n) => n.vinculada).length + " vinculada(s)" : ""}</small></div>
              <div class="ccom-kpi${pl.sobra - pl.semSaldo > 0 ? " ccla-kpi-alerta" : ""}"><span>Sobra a abater do adiantamento</span><strong>${this.esc(real(pl.sobra - pl.semSaldo))}</strong><small>${pl.contratos.length ? pl.contratos.length + " contrato(s) para abater" : "nada a abater"}</small></div>
              <div class="ccom-kpi${pl.faltaNota > 0 ? " ccon-kpi-erro" : ""}"><span>Falta nota (fazer adiantamento)</span><strong>${this.esc(real(Math.max(0, pl.faltaNota)))}</strong><small>${pl.faltaNota > 0 ? "a nota da diferença vem no próximo mês" : "as notas cobrem o cartão"}</small></div>
              <div class="ccom-kpi"><span>Vai para a próxima fatura</span><strong>${this.esc(real(pl.semSaldo))}</strong><small>${pl.semSaldo > 0 ? "nota sem débito no cartão nem saldo de adiantamento" : "nada fica para o próximo mês"}</small></div>
            </div>
            ${pl.faltaNota > 0 ? `<p class="ccla-aviso">Faltam notas para ${this.esc(real(pl.faltaNota))} dos débitos do cartão: faça um adiantamento desse valor para fechar a fatura; a nota da diferença vem no próximo mês.</p>` : ""}
            ${pl.outroCc > 0 ? `<p class="ccla-aviso">${this.esc(real(pl.outroCc))} da sobra não tinha saldo de adiantamento no mesmo centro de custo: o Integra aponta o contrato mais antigo da mesma empresa e do mesmo departamento com saldo (marcado "outro centro de custo").</p>` : ""}
            ${pl.semSaldo > 0 ? `<p class="ccla-aviso">${this.esc(real(pl.semSaldo))} da nota não tem débito no cartão nem saldo de adiantamento (mesmo centro de custo, ou outro da mesma empresa e departamento): é consumo dos dias depois do fechamento e vai para a próxima fatura.</p>` : ""}
            ${notas ? `<div class="cc-scroll"><table class="cc-table ccon-table">
              <colgroup><col style="width:90px"><col><col style="width:28%"><col style="width:110px"><col style="width:130px"><col style="width:130px"></colgroup>
              <thead><tr><th class="is-center">Título</th><th>Nota</th><th>Centro de custo</th><th class="is-right">Valor</th><th class="is-right">Coberto pelo cartão</th><th class="is-right">Sobra</th></tr></thead>
              <tbody>${notas}</tbody></table></div>` : `<p class="ccla-info">Nenhuma nota no Sienge com esse centro de custo para cobrir os débitos do cartão.</p>`}
            ${contratos ? `<p class="ccon-abt-rot">Abater no Sienge (mais antigo primeiro):</p>
              <div class="cc-scroll"><table class="cc-table ccon-table">
              <colgroup><col style="width:100px"><col><col style="width:28%"><col style="width:100px"><col style="width:120px"><col style="width:120px"><col style="width:120px"></colgroup>
              <thead><tr><th>Pedido / contrato</th><th>Credor</th><th>Centro de custo</th><th class="is-center">Aberto desde</th><th class="is-right">Saldo atual</th><th class="is-right">Abater</th><th class="is-right">Saldo depois</th></tr></thead>
              <tbody>${contratos}</tbody></table></div>` : ""}
          </div>`;
        }).join("")}
      </div>`;
    }).join("");
    const d = g.dados;
    return `<section class="ccon-sobra ccon-abt">
        <div class="ccon-sobra-topo"><h4>Abatimento de adiantamento <small>anúncios pagos com cartão e adiantamento</small></h4>
          <button type="button" class="btn btn-secondary" onclick="${this.NOME}.carregarAdiantamentos(true).then(()=>${this.NOME}.render())"><i data-lucide="refresh-cw"></i> Reler adiantamentos</button></div>
        <p class="ccla-nota">As notas cobrem primeiro os débitos do cartão (para a fatura fechar), divididos na proporção do valor de cada nota; o que sobra é abatido do adiantamento do mesmo centro de custo, do mais antigo para o mais novo. O abatimento é feito à mão no Sienge; o saldo atualiza na próxima importação do relatório em Adiantamentos.
        ${d ? ` Saldos do relatório importado em ${this.esc(d.importadoEm ? this.dataBr(String(d.importadoEm).slice(0, 10)) : "—")}.` : ""}</p>
        ${!d ? `<p class="ccla-aviso">Nenhum relatório de adiantamentos importado${g.erro ? " (" + this.esc(g.erro) + ")" : ""}. Importe na tela Contas a Pagar › Adiantamentos.</p>` : ""}
        ${corpo}
      </section>`;
  },

  /** Nome do departamento comparável: sem o número na frente ("12 - Marketing" → "marketing"). */
  depChave(v) {
    return this.chave(String(v || "").replace(/^\s*\d+\s*-\s*/, ""));
  },

  /** "14201 - Nome do centro de custo" (vários separados por " · "). */
  centroCustoTexto(t) {
    return ((t && t.centrosCusto) || []).map((c) => [c.id, c.nome].filter(Boolean).join(" - ")).join(" · ");
  },

  sobraFiltroAtual() {
    const f = this.state.sobraFiltro || {};
    return { credor: Array.isArray(f.credor) ? f.credor : [], cc: Array.isArray(f.cc) ? f.cc : [] };
  },

  /** Nomes que aparecem nas listas de filtro (credores e centros de custo dos títulos listados). */
  sobraOpcoes(base) {
    const cred = new Map();
    const cc = new Map();
    base.forEach((t) => {
      if (t.credor) cred.set(t.credor, t.credor);
      const lista = t.centrosCusto || [];
      if (!lista.length) cc.set("__sem", "Sem centro de custo");
      lista.forEach((c) => cc.set(String(c.id), [c.id, c.nome].filter(Boolean).join(" - ")));
    });
    const ord = (m) => [...m.entries()].map(([id, label]) => ({ id, label })).sort((a, b) => a.label.localeCompare(b.label, "pt-BR"));
    return { credor: ord(cred), cc: ord(cc) };
  },

  sobraPassa(t, fs) {
    if (fs.credor.length && fs.credor.indexOf(t.credor) < 0) return false;
    if (fs.cc.length) {
      const ids = (t.centrosCusto || []).map((c) => String(c.id));
      if (!ids.length ? fs.cc.indexOf("__sem") < 0 : !ids.some((id) => fs.cc.indexOf(id) >= 0)) return false;
    }
    return true;
  },

  setSobraFiltro(campo, ids) {
    const s = this.state;
    s.sobraFiltro = Object.assign(this.sobraFiltroAtual(), { [campo]: (ids || []).map(String) });
    this.render();
  },

  /** Liga as listas de filtro do cabeçalho e abre o painel por cima da tabela (a tabela rola e cortaria a lista). */
  ligarSobraFiltros() {
    const s = this.state;
    if (!window.MlEmpresaFilter) return;
    ["credor", "cc"].forEach((campo) => {
      const id = "ccon-sobra-f-" + campo;
      const el = document.getElementById(id);
      if (!el) return;
      const opcoes = (this._sobraOpcoes && this._sobraOpcoes[campo]) || [];
      MlEmpresaFilter.bind(id, {
        toggleOpen: () => { s.sobraAberto = s.sobraAberto === campo ? "" : campo; s.sobraConsulta = ""; this.render(); },
        close: () => { if (s.sobraAberto !== campo) return; s.sobraAberto = ""; this.render(); },
        setQuery: (q) => { s.sobraConsulta = String(q || ""); this.render(); },
        toggleId: (v, on) => { const set = new Set(this.sobraFiltroAtual()[campo]); if (on) set.add(String(v)); else set.delete(String(v)); this.setSobraFiltro(campo, [...set]); },
        selectAll: () => this.setSobraFiltro(campo, opcoes.map((o) => o.id)),
        selectNone: () => this.setSobraFiltro(campo, [])
      });
      if (s.sobraAberto === campo) {
        const btn = el.querySelector(".ml-emp-filter-btn");
        const painel = document.getElementById(id + "-panel");
        if (btn && painel) {
          const r = btn.getBoundingClientRect();
          const larg = Math.max(r.width, 320);
          Object.assign(painel.style, { position: "fixed", top: (r.bottom + 4) + "px", left: Math.min(r.left, window.innerWidth - larg - 8) + "px", width: larg + "px", maxWidth: "none", right: "auto" });
        }
        const busca = document.getElementById(id + "-search");
        if (busca && document.activeElement !== busca) { const n = busca.value.length; busca.focus(); busca.setSelectionRange(n, n); }
      }
    });
  },

  /** Texto da coluna Tipo (e da ordenação por ela). */
  tipoSobra(t) {
    return (t.tipo === "cartao" ? "Cartão" : "Previsão") + (t.pago ? " · pago" : "");
  },

  setSobraOrdem(campo) {
    const o = this.state.sobraOrdem || { campo: "", dir: 1 };
    this.state.sobraOrdem = o.campo === campo ? { campo, dir: -o.dir } : { campo, dir: campo === "valor" ? -1 : 1 };
    this.render();
  },

  sobraHtml(u) {
    const s = this.state;
    const cartao = u.sobra.filter((t) => t.tipo === "cartao");
    const prev = u.sobra.filter((t) => t.tipo === "previsao");
    const fs = this.sobraFiltroAtual();
    const os = s.sobraOrdem || { campo: "", dir: 1 };
    const base = s.mostrarPrevisoes ? cartao.concat(prev) : cartao;
    this._sobraOpcoes = this.sobraOpcoes(base);
    const lista = base.filter((t) => this.sobraPassa(t, fs));
    lista.sort((a, b) => (os.campo === "valor" ? (a.valor - b.valor) * os.dir
      : os.campo === "empresa" ? (Number(a.empresaId) - Number(b.empresaId)) * os.dir
      : os.campo === "tipo" ? this.tipoSobra(a).localeCompare(this.tipoSobra(b), "pt-BR") * os.dir : 0) || a.credor.localeCompare(b.credor));
    const filtrando = !!(fs.credor.length || fs.cc.length);
    const thFiltro = (campo, rotulo) => `<th class="ccon-th-filtro-th"><span class="ccon-th-filtro-box"><span style="white-space:nowrap;">${rotulo}</span>${window.MlEmpresaFilter ? MlEmpresaFilter.html({
      id: "ccon-sobra-f-" + campo, label: rotulo, items: this._sobraOpcoes[campo], selectedIds: fs[campo],
      open: s.sobraAberto === campo, query: s.sobraAberto === campo ? (s.sobraConsulta || "") : "",
      emptyMeansAll: true, emptyLabel: "Todos", literalAll: true, extraClass: "ccon-th-filtro",
      nouns: { singular: campo === "cc" ? "centro de custo" : "credor", plural: campo === "cc" ? "centros de custo" : "credores", none: "Nada para filtrar" }
    }) : ""}</span></th>`;
    const thOrd = (campo, rotulo, cls) => {
      const on = os.campo === campo;
      const ico = !on ? "chevrons-up-down" : (os.dir > 0 ? "arrow-up" : "arrow-down");
      return `<th class="${cls} ccon-th-sort${on ? " is-sorted" : ""}" onclick="${this.NOME}.setSobraOrdem('${campo}')" title="Ordenar por ${rotulo.toLowerCase()}">${rotulo}<i data-lucide="${ico}" class="ccon-sort-ico"></i></th>`;
    };
    const linhas = lista.map((t) => `<tr>
        <td class="is-center">${this.esc(t.titulo)}/${this.esc(t.parcela)}</td>
        <td title="${this.esc(t.credor)}">${this.esc(t.credor)}</td>
        <td>${this.esc(t.documento)}</td>
        <td class="is-center">${this.esc(t.empresaId)}</td>
        <td title="${this.esc(this.centroCustoTexto(t))}">${this.esc(this.centroCustoTexto(t)) || `<span class="ccla-fx">—</span>`}</td>
        <td class="is-center">${this.esc(this.dataBr(t.emissao))}</td>
        <td class="is-center">${this.esc(this.dataBr(t.vencimento))}</td>
        <td class="is-right">${this.esc(this.brl(t.valor))}</td>
        <td style="white-space:normal;">${this.tipoSobra(t)}${t.outroCartao ? ` <small class="ccon-outra-data" title="${this.esc(t.outroCartao)}">${this.esc(t.outroCartao.replace(/, que vence dia \d+/g, ""))}</small>` : ""}</td>
      </tr>`).join("");
    return `<section class="ccon-sobra">
        <div class="ccon-sobra-topo">
          <h4>Títulos do Sienge sem compra na fatura <small>${cartao.length} com forma cartão · ${this.esc(this.brl(cartao.reduce((n, t) => n + t.valor, 0)))}${filtrando ? ` · filtro: ${lista.length} título(s) · ${this.esc(this.brl(lista.reduce((n, t) => n + t.valor, 0)))}` : ""}</small></h4>
          <label class="ccla-chip"><input type="checkbox" ${s.mostrarPrevisoes ? "checked" : ""} onchange="${this.NOME}.state.mostrarPrevisoes=this.checked;${this.NOME}.render()"> Mostrar também ${prev.length} previsão(ões) livres</label>
        </div>
        <p class="ccla-nota">Títulos com forma 19 (cartão de crédito) que vencem no dia da fatura${this.cfg().empresas.length ? " (empresas " + this.esc(this.cfg().empresas.join(", ")) + ")" : ""} e não bateram com nenhuma compra. Podem ser de outro cartão, de outra fatura ou estar com valor diferente.</p>
        <div class="cc-scroll" style="max-height:340px;">
          <table class="cc-table ccon-table">
            <colgroup><col style="width:100px"><col><col style="width:120px"><col style="width:64px"><col style="width:22%"><col style="width:90px"><col style="width:90px"><col style="width:110px"><col style="width:110px"></colgroup>
            <thead><tr><th class="is-center">Título</th>${thFiltro("credor", "Credor")}<th>Documento</th>${thOrd("empresa", "Emp.", "is-center")}${thFiltro("cc", "Centro de custo")}<th class="is-center">Emissão</th><th class="is-center">Vencimento</th>${thOrd("valor", "Valor", "is-right")}${thOrd("tipo", "Tipo", "")}</tr></thead>
            <tbody>${linhas || `<tr><td colspan="9" style="text-align:center;padding:30px;white-space:normal;">${filtrando ? "Nenhum título com esse filtro." : "Nenhum título sobrando."}</td></tr>`}</tbody>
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
      .ccon-boleto{display:grid;grid-template-columns:minmax(0,2.2fr) minmax(0,1.6fr) minmax(0,1fr);gap:10px;margin-top:10px;}
      .ccon-boleto .ccla-campo{height:40px;box-sizing:border-box;}
      .ccon-boleto-texto{display:flex;align-items:center;background:#f8fafc;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
      .ccon-boleto label.ccon-rot{display:block;font-size:.72rem;font-weight:700;color:#475569;text-transform:uppercase;margin:0 0 4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
      @media (max-width:900px){.ccon-boleto{grid-template-columns:1fr;}}
      .ccon-codbar-info{margin:6px 0 0;font-size:.78rem;color:#64748b;}
      .ccon-codbar-info.is-ok{color:#105436;}
      .ccon-codbar-info.is-alerta{color:#b45309;}
      .ccon-codbar-info.is-erro{color:#b91c1c;font-weight:600;}
      .ccon-th-filtro-box{display:flex;align-items:center;gap:6px;}
      .ccon-th-filtro.ml-emp-filter{flex:1 1 auto;min-width:60px;max-width:200px;position:static;}
      .ccon-th-filtro .ml-emp-filter-label{display:none;}
      .ccon-sobra:has(.ccon-th-filtro.is-open){position:relative;z-index:60;}
      .ccon-sobra thead:has(.ccon-th-filtro.is-open), .ccon-th-filtro-th:has(.ccon-th-filtro.is-open){z-index:61 !important;}
      .ccon-th-filtro .ml-emp-filter-btn{height:24px;min-height:24px;padding:0 6px;font-size:.72rem;font-weight:500;border:none;border-radius:4px;background:rgba(255,255,255,.92);color:#0f172a;}
      .ccon-th-filtro .ml-emp-filter-panel{text-transform:none;font-weight:400;}
      .ccon-th-filtro .ml-emp-filter-item span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
      .ccon-divisao{margin-top:3px;font-size:.72rem;color:#475569;white-space:normal;}
      .ccon-divisao.is-sobra strong{color:#b45309;}
      .ccon-divisao.is-falta strong{color:#b91c1c;}
      .ccon-divisao.is-ok strong{color:#105436;}
      .ccon-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px;margin:0 0 10px;}
      .ccon-kpis .ccom-kpi{padding:10px 12px;border-left:4px solid #1b8253;}
      .ccon-kpis .ccom-kpi strong{font-size:1.1rem;margin-top:4px;}
      .ccon-kpis .ccom-kpi small{display:block;margin-top:2px;font-size:.7rem;color:#64748b;}
      .ccon-kpis .ccla-kpi-alerta{border-left-color:#d97706;background:#fffbeb;}
      .ccon-kpis .ccla-kpi-alerta strong{color:#b45309;}
      .ccon-nome-cartao{display:block;font-size:.7rem;font-weight:600;color:#1b8253;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
      .ccon-abt h5{margin:14px 0 6px;font-size:.88rem;color:#105436;}
      .ccon-abt h5 small{font-weight:500;color:#64748b;margin-left:6px;}
      .ccon-abt-plat{margin:0 0 12px;}
      .ccon-abt-plat-nome{margin:6px 0 4px;font-size:.82rem;font-weight:700;color:#105436;}
      .ccon-abt-kpis{margin:0 0 6px;}
      .ccon-abt-resumo{display:flex;flex-wrap:wrap;gap:6px 18px;align-items:baseline;font-size:.8rem;color:#334155;margin:4px 0 6px;}
      .ccon-abt-destaque{color:#b45309;}
      .ccon-abt-outro{display:inline-block;margin-left:4px;padding:1px 7px;border-radius:999px;font-size:.66rem;font-weight:700;background:#fff7ed;color:#9a3412;white-space:nowrap;}
      .ccon-abt-rot{margin:8px 0 4px;font-size:.78rem;font-weight:700;color:#334155;}
      .ccon-sobra-topo .btn{height:34px;display:inline-flex;align-items:center;gap:6px;margin:0;}
      .ccon-kpis .ccon-kpi-estorno{border-left-color:#64748b;}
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
      .ccon-tit{display:flex;align-items:center;gap:12px;white-space:nowrap;line-height:1.7;min-width:0;}
      .ccon-tit-num{flex:0 0 auto;}
      .ccon-tit-cred{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;}
      .ccon-tit-valor{flex:0 0 auto;font-weight:700;color:#105436;background:#eef8f2;border-radius:4px;padding:0 8px;font-variant-numeric:tabular-nums;}
      .ccon-th-sort{cursor:pointer;user-select:none;white-space:nowrap;}
      .ccon-th-sort:hover{background:#146b42;}
      .ccon-sort-ico{width:12px;height:12px;margin-left:4px;vertical-align:-1px;opacity:.6;}
      .ccon-th-sort.is-sorted .ccon-sort-ico{opacity:1;}
      .ccon-dif{font-weight:700;white-space:nowrap;font-variant-numeric:tabular-nums;}
      .ccon-dif.is-mais{color:#b45309;}
      .ccon-dif.is-menos{color:#b91c1c;}
      .ccon-dif-tipo{display:block;font-size:.68rem;color:#64748b;}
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
      .ccon-abas{margin:0 0 14px;}
      .ccon-nf{color:#105436;font-weight:600;}
      .ccon-sobra .cc-table tr.ccon-nf-grupo td{background:#e8f1ec;color:#105436;font-weight:700;white-space:normal;}
      .ccon-kpi-clic{cursor:pointer;transition:box-shadow .15s ease;}
      .ccon-kpi-clic:hover{box-shadow:0 0 0 2px rgba(16,84,54,.25);}
      .ccon-kpi-clic.is-ativo{box-shadow:0 0 0 2px #105436;}
      .ccon-usuario-novo{display:table;margin-top:3px;white-space:normal;}
      .ccon-capa.is-alerta{color:#b45309;}
      @media (max-width:1200px){.ccon-kpis{grid-template-columns:repeat(3,minmax(0,1fr));}}
      @media (max-width:900px){.ccon-kpis{grid-template-columns:repeat(2,minmax(0,1fr));}}
    </style>`;
  },

  /** Abas da tela: Conciliar fatura · Títulos do Sienge sem compra na fatura · Abatimento de adiantamento. */
  abasHtml() {
    if (this.CONSULTA) return "";
    const aba = this.state.aba || "conciliar";
    const u = this._pre || this._ultimo;
    const nSobra = u && this.state.sienge.titulos ? u.sobra.filter((t) => t.tipo === "cartao").length : null;
    const item = (id, rotulo, icone) => `<button type="button" class="ml-tab${aba === id ? " is-active" : ""}" role="tab" onclick="${this.NOME}.setAba('${id}')"><i data-lucide="${icone}"></i> ${rotulo}</button>`;
    return `<div class="ml-tabs ccon-abas" role="tablist">
      ${item("conciliar", "Conciliar fatura", "list-checks")}
      ${item("sobra", "Títulos do Sienge sem compra na fatura" + (nSobra != null ? " (" + nSobra + ")" : ""), "file-question")}
      ${item("abatimento", "Abatimento de adiantamento", "wallet")}
      ${item("notas", "Notas fiscais recebidas", "file-text")}
    </div>`;
  },

  render() {
    const root = document.getElementById(this.ROOT);
    if (!root) return;
    const s = this.state;
    const f = s.fatura;
    const foco = document.activeElement && document.activeElement.id;
    // Faturas importadas antes: liga também o IOF que veio em linha própria.
    if (f && f.linhas) this.ligarIof(f.linhas);
    // Cruzamento feito uma vez por desenho: o topo (código de barras) e o corpo usam o mesmo resultado.
    this._pre = f && s.sienge.titulos && !s.sienge.buscando && s.carregado && !s.carregando ? this.conciliar() : null;
    if (this._pre) this._ultimo = this._pre;
    if (this._pre) this.gravarPendencias(this._pre);
    const upload = `<label class="btn btn-primary" style="cursor:pointer;">
        <i data-lucide="${s.lendo ? "loader-2" : "upload"}"></i> ${s.lendo ? "Lendo a fatura..." : "Importar fatura " + this.esc(this.cfg().rotulo) + " (Excel ou CSV)"}
        <input type="file" accept=".xlsx,.xls,.csv,.txt" hidden ${s.lendo ? "disabled" : ""} onchange="${this.NOME}.aoArquivo(this)">
      </label>`;
    const fechs = s.fechamentos || [];
    const selFech = fechs.length && window.MlSelectUnico
      ? `${MlSelectUnico.html({ id: this.ROOT + "-fech", largura: "250px", items: [{ id: "__atual", label: "Fatura atual" + ((s.vendo ? (s.atualGuardada && s.atualGuardada.fatura) : f) ? " · venc. " + this.dataBr(((s.vendo ? s.atualGuardada.fatura : f) || {}).vencimento) : "") }]
        .concat(fechs.map((x) => ({ id: x.vencimento, label: "Fechamento · venc. " + this.dataBr(x.vencimento) }))), selectedId: s.vendo || "__atual", semId: true, semSeta: true })}`
      : "";
    // O filtro da fatura fica no topo da tela, ao lado do seletor do cartão.
    const slotFech = this.CONSULTA ? null : document.getElementById("topbar-cartao-fatura");
    if (slotFech) slotFech.innerHTML = selFech;
    const topo = `<div class="ccon-topo">
        ${slotFech ? "" : (selFech ? `<div class="ccla-f-sel ccon-fech-sel">${selFech}</div>` : "")}
        ${s.vendo || this.CONSULTA ? "" : upload}
        ${f ? `<div class="ccon-venc"><label class="ccon-rot">Vencimento da fatura</label><input type="date" class="ccla-campo" value="${this.esc(f.vencimento)}" ${s.vendo || this.CONSULTA ? "disabled" : ""} onchange="${this.NOME}.setVencimento(this.value)"></div>
        <button type="button" class="btn btn-primary cc-atualizar" ${s.sienge.buscando || !f.vencimento ? "disabled" : ""} onclick="${this.NOME}.buscarSienge()"><i data-lucide="refresh-cw"></i> Buscar no Sienge</button>
        <button type="button" class="btn btn-excel" ${s.sienge.titulos ? "" : "disabled"} onclick="${this.NOME}.exportarExcel()"><i data-lucide="download"></i> Excel</button>
        ${this.CONSULTA ? "" : this.codigoBarrasTopoHtml()}` : ""}
      </div>
      ${f && !this.CONSULTA ? this.codigoBarrasInfoHtml() : ""}`;
    let info;
    const c = this.cfg();
    const quais = c.empresas.length ? " das empresas " + c.empresas.join(", ") : "";
    if (!f && this.CONSULTA) info = `<p class="ccla-info">O Financeiro ainda não importou a fatura deste cartão.</p>`;
    else if (!f) info = this.CARTAO === "clara"
      ? `<p class="ccla-info">Importe a fatura baixada da Clara (Excel com as abas Capa e Transações, ou CSV). O Integra procura no Sienge os títulos com forma de pagamento 19 (cartão de crédito) e as previsões que vencem no dia da fatura, e cruza com cada compra.</p>`
      : `<p class="ccla-info">Importe o Excel da fatura baixado no Itaú Empresas (conta ${this.esc(c.conta || "")}). O Integra procura no Sienge os títulos${this.esc(quais)} com forma de pagamento 19 (cartão de crédito) e as previsões que vencem no dia da fatura, e cruza com cada compra.</p>`;
    else {
      const capa = f.capa || {};
      const somaCompras = f.linhas.filter((l) => l.tipo === "compra").reduce((n, l) => n + l.valor, 0);
      const somaLanc = f.linhas.filter((l) => l.tipo !== "pagamento").reduce((n, l) => n + l.valor, 0);
      const bate = capa.compras == null || Math.abs(capa.compras - somaCompras) <= 1;
      const bateItau = capa.totalLancamentos == null || Math.abs(capa.totalLancamentos - somaLanc) <= 1;
      info = `<p class="ccla-info">${this.esc(f.arquivo)}${f.empresa ? " · " + this.esc(f.empresa) : ""}${f.conta ? " · conta " + this.esc(f.agencia + "/" + f.conta) : ""}${f.cartaoNome ? " · " + this.esc(f.cartaoNome) : ""}${f.inicio || f.corte ? " · período " + this.esc(this.dataBr(f.inicio)) + " a " + this.esc(this.dataBr(f.corte)) : ""} · importado em ${this.esc(this.dataBr(String(f.importadoEm).slice(0, 10)))}${f.importadoPor ? " por " + this.esc(f.importadoPor) : ""}</p>
        ${!bateItau && !this.CONSULTA ? `<p class="ccon-capa is-alerta">A soma dos lançamentos lidos (${this.esc(this.brl(somaLanc))}) é diferente do total de lançamentos da fatura (${this.esc(this.brl(capa.totalLancamentos))}).</p>` : ""}
        ${!bate && !this.CONSULTA ? `<p class="ccon-capa is-alerta">A soma das compras da lista (${this.esc(this.brl(somaCompras))}) é diferente do total de compras da capa da fatura (${this.esc(this.brl(capa.compras))}).</p>` : ""}
        ${s.vendo ? `<p class="ccla-aviso">Você está vendo o fechamento da fatura de ${this.esc(this.dataBr(s.vendo))}${s.vendoMeta && s.vendoMeta.fechadoEm ? ", fechado em " + this.esc(this.dataBr(String(s.vendoMeta.fechadoEm).slice(0, 10))) + (s.vendoMeta.fechadoPor ? " por " + this.esc(s.vendoMeta.fechadoPor) : "") : ""}.${this.CONSULTA ? "" : " O que for confirmado aqui fica gravado nesse fechamento. Para importar, volte para a fatura atual."}</p>` : ""}
        ${!f.vencimento ? `<p class="ccla-erro">A planilha não trouxe o vencimento da fatura. Informe a data acima para buscar no Sienge.</p>` : ""}
        ${f.vencimento && f.vencimentoSugerido ? `<p class="ccon-capa is-alerta">A planilha não trouxe o vencimento: usei o dia ${c.dia} depois da última compra (${this.esc(this.dataBr(f.vencimento))}). Se estiver errado, troque a data acima.</p>` : ""}`;
    }
    let corpo = "";
    if (!s.carregado || s.carregando) corpo = `<div class="tvig-empty">Carregando...</div>`;
    else if (!f) corpo = this.CONSULTA ? "" : `<div class="tvig-empty">Nenhuma fatura importada ainda.</div>`;
    else if (this.CONSULTA && !s.sienge.titulos && !s.sienge.buscando && !s.sienge.erro) corpo = `<div class="tvig-empty">Buscando no Sienge…</div>`;
    else if (s.sienge.buscando) corpo = `<div class="tvig-empty"><span id="${this.ROOT}-progresso">${this.esc(s.sienge.progresso)}</span></div>`;
    else if (!s.sienge.titulos) corpo = `<div class="tvig-empty">${s.sienge.erro ? this.esc(s.sienge.erro) : "Clique em Buscar no Sienge para cruzar a fatura com os títulos."}</div>`;
    else corpo = this.corpoHtml();
    if (s.aba === "notas" && s.carregado && !s.carregando && !(f && s.sienge.buscando)) corpo = this.notasHtml(f && s.sienge.titulos ? (this._pre || this._ultimo) : null);
    // Redesenhar troca o conteúdo da tela: guarda onde a pessoa estava (página e listas) para voltar ao mesmo ponto.
    const rolagem = this.guardarRolagem(root);
    root.innerHTML = `${this.estilos()}
      <div class="search-filter-panel tvig-params ccom-params">
        ${this.abasHtml()}
        ${topo}
        ${info}
        ${s.aviso ? `<p class="ccla-aviso">${this.esc(s.aviso)}</p>` : ""}
        ${s.erro ? `<p class="ccla-erro">${this.esc(s.erro)}</p>` : ""}
        ${s.sienge.titulos && s.sienge.erro ? `<p class="ccla-aviso">${this.esc(s.sienge.erro)}</p>` : ""}
      </div>
      ${corpo}`;
    if (window.lucide) lucide.createIcons();
    if (window.MlSelectUnico) {
      if (document.getElementById("ccon-f-sit")) MlSelectUnico.bind("ccon-f-sit", { onSelect: (v) => this.setFiltro("situacao", v === "__todos" ? "" : v) });
      if (document.getElementById("ccon-f-port")) MlSelectUnico.bind("ccon-f-port", { onSelect: (v) => this.setFiltro("portador", v === "__todos" ? "" : v) });
      if (document.getElementById(this.ROOT + "-fech")) MlSelectUnico.bind(this.ROOT + "-fech", { onSelect: (v) => this.verFechamento(v === "__atual" ? "" : v) });
    }
    this.ligarSobraFiltros();
    this.voltarRolagem(root, rolagem);
    if (foco === "ccon-busca" || foco === "ccon-busca-painel") {
      const el = document.getElementById(foco);
      if (el) { const n = el.value.length; el.focus(); el.setSelectionRange(n, n); }
    }
  },

  /** Posição de rolagem da página (e de quem a contém) e das listas com rolagem própria dentro da tela. */
  guardarRolagem(root) {
    const pais = [];
    for (let el = root.parentElement; el; el = el.parentElement) {
      if (el.scrollTop) pais.push([el, el.scrollTop]);
    }
    const se = document.scrollingElement || document.documentElement;
    const listas = Array.from(root.querySelectorAll(".cc-scroll")).map((el) => [el.scrollTop, el.scrollLeft]);
    return { pais, janela: [window.scrollX, window.scrollY], se: se ? se.scrollTop : 0, listas };
  },

  voltarRolagem(root, r) {
    if (!r) return;
    const novas = root.querySelectorAll(".cc-scroll");
    r.listas.forEach((p, i) => { const el = novas[i]; if (el) { el.scrollTop = p[0]; el.scrollLeft = p[1]; } });
    r.pais.forEach(([el, top]) => { el.scrollTop = top; });
    if (r.janela[1] || r.janela[0]) window.scrollTo(r.janela[0], r.janela[1]);
  },

  /* ---------- código de barras da fatura ---------- */
  /**
   * Linha digitável (47 números) ou código de barras (44) do boleto da fatura.
   * Devolve { ok, linha, codigo, valor (centavos), erro }. Confere os dígitos verificadores.
   */
  lerCodigoBarras(v) {
    const d = String(v || "").replace(/\D/g, "");
    if (!d) return { ok: false, vazio: true };
    const mod10 = (n) => {
      let soma = 0;
      let peso = 2;
      for (let i = n.length - 1; i >= 0; i--) {
        let x = Number(n[i]) * peso;
        if (x > 9) x = Math.floor(x / 10) + (x % 10);
        soma += x;
        peso = peso === 2 ? 1 : 2;
      }
      return (10 - (soma % 10)) % 10;
    };
    const dvCodigo = (c) => {
      const n = c.slice(0, 4) + c.slice(5);
      let soma = 0;
      let peso = 2;
      for (let i = n.length - 1; i >= 0; i--) { soma += Number(n[i]) * peso; peso = peso === 9 ? 2 : peso + 1; }
      const dv = 11 - (soma % 11);
      return dv === 0 || dv === 10 || dv === 11 ? 1 : dv;
    };
    let linha;
    let codigo;
    if (d.length === 47) {
      linha = d;
      codigo = d.slice(0, 4) + d[32] + d.slice(33, 47) + d.slice(4, 9) + d.slice(10, 20) + d.slice(21, 31);
      const campos = [[0, 9], [10, 20], [21, 31]];
      const dvs = [9, 20, 31];
      if (campos.some((c, i) => mod10(d.slice(c[0], c[1])) !== Number(d[dvs[i]]))) {
        return { ok: false, erro: "A linha digitável não confere (algum número foi digitado errado). Copie de novo do boleto da fatura." };
      }
    } else if (d.length === 44) {
      codigo = d;
      const c1 = d.slice(0, 4) + d.slice(19, 24);
      const c2 = d.slice(24, 34);
      const c3 = d.slice(34, 44);
      linha = c1 + mod10(c1) + c2 + mod10(c2) + c3 + mod10(c3) + d[4] + d.slice(5, 19);
    } else if (d.length === 48) {
      return { ok: false, erro: "Esse código é de conta de consumo ou imposto (48 números). O boleto da fatura do cartão tem 47 números." };
    } else {
      return { ok: false, erro: "A linha digitável do boleto tem 47 números (foram colados " + d.length + ")." };
    }
    if (dvCodigo(codigo) !== Number(codigo[4])) {
      return { ok: false, erro: "O código de barras não confere (dígito verificador errado). Copie de novo do boleto da fatura." };
    }
    return { ok: true, linha, codigo, valor: Number(codigo.slice(9, 19)) };
  },

  setCodigoBarras(v) {
    const f = this.state.fatura;
    if (!f) return;
    const atual = f.codigoBarras || { linha: "", gravados: {} };
    const lido = this.lerCodigoBarras(v);
    // Guarda os números como foram colados; se ficar válido, guarda a linha digitável.
    f.codigoBarras = Object.assign({}, atual, { linha: lido.ok ? lido.linha : String(v || "").trim() });
    if (lido.ok && window.BoletoCheck && BoletoCheck.dataDoFator) f.codigoBarras.vencimentoBoleto = BoletoCheck.dataDoFator(lido.codigo.slice(5, 9), f.vencimento);
    this.state.codBarMsg = "";
    this.render();
    if (lido.ok || lido.vazio) this.gravar();
  },

  /** Títulos do cartão das compras confirmadas que ainda não receberam este código de barras. */
  alvosCodigoBarras(u) {
    const f = this.state.fatura;
    const cb = (f && f.codigoBarras) || { gravados: {} };
    const lido = this.lerCodigoBarras(cb.linha);
    const vistos = new Set();
    const alvos = [];
    const jaTem = [];
    let naoConfirmadas = 0;
    (u ? u.compras : []).forEach((l) => {
      const r = u.res[l.id];
      if (!r) return;
      if (r.situacao === "ok") { naoConfirmadas += 1; return; }
      if (r.situacao !== "confirmado") return;
      r.titulos.forEach((t) => {
        // Entram os títulos do cartão e o REEM do Alisson (as despesas dele foram pagas com o cartão, a fatura paga o título).
        if ((t.tipo !== "cartao" && !t.reembolso) || t.pago || vistos.has(t.chave)) return;
        vistos.add(t.chave);
        const g = (cb.gravados || {})[t.chave];
        const credor = String((cb.beneficiario && cb.beneficiario.credorId) || "");
        if (lido.ok && g && g.linha === lido.linha && String(g.credorId || "") === credor && g.anexado) jaTem.push(t);
        else alvos.push(t);
      });
    });
    return { alvos, jaTem, naoConfirmadas };
  },

  /** CNPJ com dígitos verificadores válidos. */
  cnpjValido(c) {
    const d = String(c || "").replace(/\D/g, "");
    if (d.length !== 14 || /^(\d)\1+$/.test(d)) return false;
    const calc = (n) => {
      const pesos = n === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
      const r = pesos.reduce((s, p, i) => s + Number(d[i]) * p, 0) % 11;
      return r < 2 ? 0 : 11 - r;
    };
    return calc(12) === Number(d[12]) && calc(13) === Number(d[13]);
  },

  cnpjFmt(c) {
    const d = String(c || "").replace(/\D/g, "");
    return d.length === 14 ? `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}` : String(c || "");
  },

  /** Texto do PDF (até 3 páginas). PDF só com imagem não tem texto: aí a linha precisa ser colada. */
  async textoDoPdf(file) {
    const lib = window["pdfjs-dist/build/pdf"] || window.pdfjsLib;
    if (!lib) throw new Error("O leitor de PDF não carregou. Atualize a página e tente de novo.");
    const pdf = await lib.getDocument({ data: await file.arrayBuffer() }).promise;
    let texto = "";
    for (let p = 1; p <= Math.min(pdf.numPages, 3); p++) {
      const page = await pdf.getPage(p);
      const tc = await page.getTextContent();
      texto += tc.items.map((it) => it.str).join(" ") + "\n";
    }
    return texto;
  },

  /**
   * Lê o boleto: linha digitável (a primeira que confere), beneficiário (nome e CNPJ logo depois da palavra
   * Beneficiário/Cedente, que não seja o CNPJ do pagador) e vencimento (pelo código de barras).
   */
  lerBoleto(texto) {
    const t = String(texto || "").replace(/\s+/g, " ");
    let lido = null;
    // Linha digitável com pontos e espaços (00000.00000 00000.000000 00000.000000 0 00000000000000).
    const re = /\d{5}\.?\s?\d{5}\s+\d{5}\.?\s?\d{6}\s+\d{5}\.?\s?\d{6}\s+\d\s+\d{14}/g;
    let m;
    while (!lido && (m = re.exec(t))) { const r = this.lerCodigoBarras(m[0]); if (r.ok) lido = r; }
    if (!lido) {
      // Sem a formatação: qualquer sequência de 47 (ou 44) números que confira.
      const so = t.replace(/[.\s-]/g, "");
      const re2 = /\d{44,}/g;
      while (!lido && (m = re2.exec(so))) {
        const run = m[0];
        for (const tam of [47, 44]) {
          for (let i = 0; !lido && i + tam <= run.length; i++) { const r = this.lerCodigoBarras(run.slice(i, i + tam)); if (r.ok) lido = r; }
        }
      }
    }
    const cnpjs = (s) => (s.match(/\d{2}\.?\d{3}\.?\d{3}\s?\/?\s?\d{4}\s?-?\s?\d{2}/g) || []).map((x) => x.replace(/\D/g, "")).filter((x) => this.cnpjValido(x));
    // CNPJ do pagador (a empresa) não pode ser o beneficiário.
    const pag = t.search(/pagador|sacado/i);
    const docPagador = pag >= 0 ? cnpjs(t.slice(pag, pag + 250))[0] || "" : "";
    // Beneficiário: o CNPJ é o primeiro válido depois da palavra Beneficiário/Cedente que não é do pagador;
    // o nome é a razão social logo depois da palavra, tirando os rótulos do boleto (Agência, Carteira, Endereço...).
    let cnpj = "";
    let nome = "";
    const reB = /benefici[aá]rio(?!\s*final)|cedente/gi;
    const rotulos = /\b(ag[eê]ncia\s*\/\s*c[oó]digo\s*(do\s*)?(benefici[aá]rio|cedente)|endere[cç]o\s*do\s*(benefici[aá]rio|cedente)|esp[eé]cie(\s*doc\.?)?|quantidade|carteira\s*\/\s*nosso\s*n[uú]mero|nosso\s*n[uú]mero|cpf\s*\/\s*cnpj|cnpj\s*\/\s*cpf|cnpj|cpf|raz[aã]o\s*social|nome|benefici[aá]rio|cedente)\b\s*[:/-]?/gi;
    const empresa = /([A-ZÀ-Ý0-9][A-ZÀ-Ý0-9&.,'\- ]{2,80}?\b(?:LTDA|S\.?\/?A|EIRELI|EPP|ME)\b\.?)/;
    const palavras = /([A-ZÀ-Ý][A-ZÀ-Ý&.\-]+(?:\s+[A-ZÀ-Ý&.\-]+){1,8})/;
    while ((m = reB.exec(t)) && (!cnpj || !nome)) {
      const trecho = t.slice(m.index + m[0].length, m.index + m[0].length + 220);
      if (!cnpj) cnpj = cnpjs(trecho).find((c) => c !== docPagador) || "";
      if (!nome) {
        const limpo = trecho.replace(rotulos, " ").replace(/\s+/g, " ").trim();
        const x = limpo.match(empresa) || limpo.match(palavras);
        if (x && !/^(RUA|AV|AVENIDA|ALAMEDA|PRA[CÇ]A|RODOVIA|ESTRADA)\b/i.test(x[1]) && !/\d{2}\/\d{2}\/\d{4}/.test(x[1])) nome = x[1].replace(/\s+/g, " ").trim();
      }
    }
    const beneficiario = cnpj || nome ? { nome: nome.slice(0, 80), cnpj } : null;
    const fator = lido ? lido.codigo.slice(5, 9) : "";
    const vencimento = lido && window.BoletoCheck && BoletoCheck.dataDoFator ? BoletoCheck.dataDoFator(fator, this.state.fatura && this.state.fatura.vencimento) : "";
    return { lido, beneficiario, vencimento };
  },

  /** Anexo do boleto da fatura (PDF): lê a linha digitável e o beneficiário e guarda com a fatura. */
  async aoBoleto(input) {
    const file = input && input.files && input.files[0];
    if (input) input.value = "";
    const s = this.state;
    const f = s.fatura;
    if (!file || !f) return;
    s.lendoBoleto = true;
    s.codBarMsg = "";
    this.render();
    let r = { lido: null, beneficiario: null, vencimento: "" };
    let erro = "";
    try {
      r = this.lerBoleto(await this.textoDoPdf(file));
    } catch (e) {
      erro = (e && e.message) || "Não consegui abrir o PDF.";
    }
    const atual = f.codigoBarras || { gravados: {} };
    const benef = Object.assign({ nome: "", cnpj: "", credorId: "" },
      r.beneficiario || (atual.beneficiario && atual.beneficiario.cnpj ? atual.beneficiario : {}));
    // O Sienge grava o beneficiário do boleto pelo código do credor: procura pelo CNPJ lido no boleto.
    if (benef.cnpj && !benef.credorId) Object.assign(benef, await this.credorDoBeneficiario(benef.cnpj));
    f.codigoBarras = Object.assign({}, atual, {
      arquivo: file.name,
      linha: r.lido ? r.lido.linha : "",
      vencimentoBoleto: r.vencimento || "",
      beneficiario: benef,
      lidoEm: new Date().toISOString()
    });
    s.lendoBoleto = false;
    // O PDF fica só na memória da tela (vai anexado nos títulos ao gravar).
    s.boletoArquivo = erro ? null : file;
    if (erro) s.codBarMsg = { erro: true, texto: erro };
    else if (!r.lido) s.codBarMsg = { erro: true, texto: "Não achei a linha digitável no PDF (pode ser um boleto escaneado). Cole a linha digitável no campo abaixo." };
    this.render();
    if (r.lido) this.gravar();
  },

  /**
   * Credor do Sienge com o CNPJ do beneficiário: { credorId, credorNome }. Sem achar, usa o último código
   * gravado para esse CNPJ neste cartão (Configurações).
   */
  async credorDoBeneficiario(cnpj) {
    const doc = String(cnpj || "").replace(/\D/g, "");
    const salvo = ((CONFIG_CARTOES.dados.cartoes || {})[this.CARTAO] || {}).beneficiario || {};
    const doSalvo = salvo.cnpj === doc && salvo.credorId ? { credorId: String(salvo.credorId), credorNome: salvo.credorNome || "" } : {};
    if (!doc || typeof window.siengeFetchWithRetry !== "function") return doSalvo;
    try {
      const r = await window.siengeFetchWithRetry("/creditors?cnpj=" + doc + "&limit=5", 2);
      const lista = (r && (r.results || r.data)) || (Array.isArray(r) ? r : []);
      const c = lista.find((x) => String(x.cnpj || x.cnpjNumber || "").replace(/\D/g, "") === doc) || lista[0];
      if (c && c.id != null) return { credorId: String(c.id), credorNome: String(c.name || c.tradeName || "").trim() };
    } catch (e) {
      console.warn("[Conciliação cartão] credor do beneficiário", e);
    }
    return doSalvo;
  },

  /** Limpa o boleto da fatura (anexo, linha digitável, beneficiário e mensagens). O histórico do que já foi gravado fica. */
  limparBoleto() {
    const s = this.state;
    const f = s.fatura;
    if (!f || s.gravandoCodBar || s.lendoBoleto) return;
    const gravados = (f.codigoBarras && f.codigoBarras.gravados) || {};
    f.codigoBarras = { gravados };
    s.boletoArquivo = null;
    s.codBarMsg = "";
    this.render();
    this.gravar();
  },

  setBeneficiario(campo, v) {
    const f = this.state.fatura;
    if (!f) return;
    const cb = f.codigoBarras || { gravados: {} };
    const b = Object.assign({ nome: "", cnpj: "", credorId: "" }, cb.beneficiario || {});
    if (campo === "credorId") { b.credorId = String(v || "").replace(/\D/g, ""); b.credorNome = ""; }
    else b[campo] = String(v || "").trim();
    f.codigoBarras = Object.assign({}, cb, { beneficiario: b });
    this.render();
    this.gravar();
  },

  /** O que falta para gravar (texto) ou "" quando está tudo certo. */
  faltaBoleto(cb) {
    const lido = this.lerCodigoBarras(cb && cb.linha);
    if (!lido.ok) return "a linha digitável";
    const b = (cb && cb.beneficiario) || {};
    if (!/^\d+$/.test(String(b.credorId || ""))) return "o código do credor beneficiário no Sienge";
    if (!this.state.boletoArquivo) return cb && cb.arquivo ? "anexar o PDF do boleto de novo (a página foi recarregada)" : "anexar o PDF do boleto";
    return "";
  },

  codigoBarrasTopoHtml() {
    const s = this.state;
    if (!this.cfg().boleto) return "";
    const cb = s.fatura.codigoBarras || {};
    const a = s.sienge.titulos && this._ultimo ? this.alvosCodigoBarras(this._ultimo) : { alvos: [] };
    const pode = !this.faltaBoleto(cb) && a.alvos.length && !s.gravandoCodBar && !s.lendoBoleto;
    const txt = s.gravandoCodBar ? "Gravando..." : (a.alvos.length === 1 ? "Gravar no 1 título" : a.alvos.length ? "Gravar nos " + a.alvos.length + " títulos" : "Gravar nos títulos");
    return `<label class="btn btn-secondary" style="cursor:pointer;" title="PDF do boleto da fatura: o Integra lê a linha digitável e o beneficiário">
        <i data-lucide="${s.lendoBoleto ? "loader-2" : "paperclip"}"></i> ${s.lendoBoleto ? "Lendo o boleto..." : (cb.arquivo ? "Trocar boleto" : "Anexar boleto da fatura")}
        <input type="file" accept="application/pdf,.pdf" hidden ${s.lendoBoleto ? "disabled" : ""} onchange="${this.NOME}.aoBoleto(this)">
      </label>
      <button type="button" class="btn btn-primary" ${pode ? "" : "disabled"} onclick="${this.NOME}.gravarCodigoBarras()"
        title="Grava o código de barras e o beneficiário nos títulos das compras confirmadas. A forma de pagamento continua Cartão de crédito."><i data-lucide="${s.gravandoCodBar ? "loader-2" : "barcode"}"></i> ${txt}</button>
      ${cb.arquivo || cb.linha || s.codBarMsg ? `<button type="button" class="btn btn-cancel" ${s.gravandoCodBar || s.lendoBoleto ? "disabled" : ""} onclick="${this.NOME}.limparBoleto()"
        title="Tira o boleto anexado, a linha digitável e o beneficiário desta fatura (não mexe no que já foi gravado no Sienge)"><i data-lucide="eraser"></i> Limpar</button>` : ""}`;
  },

  codigoBarrasInfoHtml() {
    const s = this.state;
    if (!this.cfg().boleto) return "";
    const f = s.fatura;
    const cb = f.codigoBarras || {};
    const msg = s.codBarMsg ? `<p class="ccon-codbar-info ${s.codBarMsg.erro ? "is-erro" : "is-ok"}">${this.esc(s.codBarMsg.texto)}</p>` : "";
    if (!cb.arquivo && !cb.linha) return msg;
    const lido = this.lerCodigoBarras(cb.linha);
    const b = cb.beneficiario || {};
    const linhaFmt = lido.ok && window.BoletoCheck && BoletoCheck.formatarLinha ? BoletoCheck.formatarLinha(lido.linha) : (cb.linha || "");
    const partes = [];
    let cls = "";
    if (lido.ok) {
      // Total a pagar da capa da fatura; sem capa, a soma dos lançamentos (com IOF).
      const capa = f.capa || {};
      const total = capa.totalPagar != null ? capa.totalPagar
        : f.linhas.filter((l) => l.tipo !== "pagamento").reduce((n, l) => n + l.valor + (l.iofSeparado ? 0 : (l.iof || 0)), 0);
      if (lido.valor && Math.abs(lido.valor - total) > 1) { cls = "is-alerta"; partes.push("Boleto de " + this.brl(lido.valor) + ", diferente do total da fatura (" + this.brl(total) + "). Confira se é o boleto desta fatura."); }
      else if (lido.valor) partes.push("Boleto de " + this.brl(lido.valor) + ".");
      if (cb.vencimentoBoleto && f.vencimento && cb.vencimentoBoleto !== f.vencimento) { cls = "is-alerta"; partes.push("O boleto vence em " + this.dataBr(cb.vencimentoBoleto) + " e a fatura em " + this.dataBr(f.vencimento) + "."); }
    } else if (cb.linha) {
      cls = "is-erro";
      partes.push(lido.erro || "");
    }
    const falta = this.faltaBoleto(cb);
    if (falta) partes.push("Falta " + falta + " para gravar.");
    else if (!s.sienge.titulos) partes.push("Busque no Sienge para ver em quais títulos gravar.");
    else if (this._ultimo) {
      const a = this.alvosCodigoBarras(this._ultimo);
      if (a.alvos.length) partes.push(a.alvos.length + " título(s) de compras confirmadas vão receber o código de barras, o beneficiário e o boleto anexado.");
      if (a.jaTem.length) partes.push(a.jaTem.length + " já estão com este boleto.");
      if (a.naoConfirmadas) partes.push(a.naoConfirmadas + " compra(s) conciliada(s) ainda não confirmada(s) ficam de fora: confirme antes de gravar.");
      if (!a.alvos.length && !a.jaTem.length) partes.push("Nenhuma compra confirmada ainda.");
    }
    const id = this.ROOT + "-bol";
    return `<div class="ccon-boleto">
        <div class="ccon-boleto-campo ccon-boleto-linha"><label class="ccon-rot" for="${id}-linha">Linha digitável${cb.arquivo ? " · " + this.esc(cb.arquivo) : ""}</label>
          <input type="text" id="${id}-linha" class="ccla-campo" inputmode="numeric" autocomplete="off" placeholder="Cole a linha digitável do boleto" value="${this.esc(linhaFmt)}" onchange="${this.NOME}.setCodigoBarras(this.value)"></div>
        <div class="ccon-boleto-campo ccon-boleto-nome"><label class="ccon-rot">Beneficiário no boleto</label>
          <div class="ccla-campo ccon-boleto-texto" title="${this.esc((b.nome || "") + (b.cnpj ? " · " + this.cnpjFmt(b.cnpj) : ""))}">${this.esc(b.nome || "—")}${b.cnpj ? " · " + this.esc(this.cnpjFmt(b.cnpj)) : ""}</div></div>
        <div class="ccon-boleto-campo ccon-boleto-cnpj"><label class="ccon-rot" for="${id}-credor" title="Código do credor no Sienge que vai como beneficiário do boleto">Credor beneficiário (Sienge)</label>
          <input type="text" id="${id}-credor" class="ccla-campo" inputmode="numeric" autocomplete="off" placeholder="Código do credor" value="${this.esc(b.credorId || "")}" title="${this.esc(b.credorNome || "")}" onchange="${this.NOME}.setBeneficiario('credorId', this.value)"></div>
      </div>

      ${msg}
      <p class="ccon-codbar-info ${cls}">${this.esc(partes.join(" "))}</p>`;
  },

  /** Anexa um arquivo no título do Sienge (POST /bills/{id}/attachments), como na tela Inserir nota fiscal. */
  async anexarNoTitulo(billId, file, descricao) {
    const base = ((window.SIENGE_CONFIG && SIENGE_CONFIG.baseUrl) || "/api/sienge-proxy").replace(/\/$/, "");
    const fd = new FormData();
    const nome = String(file.name || "boleto.pdf").slice(-100);
    fd.append("file", file, nome);
    const q = encodeURIComponent(String(descricao || nome).slice(0, 499));
    const headers = { Accept: "application/json" };
    if (typeof window.getBasicAuthHeader === "function") headers.Authorization = window.getBasicAuthHeader();
    const res = await fetch(base + "/bills/" + encodeURIComponent(billId) + "/attachments?description=" + q, { method: "POST", headers, body: fd });
    if (!res.ok) {
      let det = "";
      try { const j = await res.json(); det = j.clientMessage || j.developerMessage || j.message || ""; } catch (e) {}
      throw new Error("anexo recusado: " + (det || "HTTP " + res.status));
    }
  },

  /**
   * Grava a linha digitável e o código de barras em cada título (PATCH payment-information/boleto-bancario),
   * mantendo a forma de pagamento do título (19, Cartão de crédito). Um título por vez, por causa do limite do Sienge.
   */
  async gravarCodigoBarras() {
    if (this.CONSULTA) return;
    const s = this.state;
    const f = s.fatura;
    if (!f || s.gravandoCodBar) return;
    const lido = this.lerCodigoBarras(f.codigoBarras && f.codigoBarras.linha);
    if (!lido.ok || this.faltaBoleto(f.codigoBarras)) return;
    const benef = f.codigoBarras.beneficiario;
    const { alvos } = this.alvosCodigoBarras(this.conciliar());
    if (!alvos.length) return;
    if (!window.confirm("Gravar o boleto da fatura em " + alvos.length + " título(s) no Sienge?\n\nCódigo de barras: " + lido.linha
      + "\nBeneficiário: credor " + benef.credorId + (benef.credorNome || benef.nome ? " - " + (benef.credorNome || benef.nome) : "") + "\nAnexo: " + s.boletoArquivo.name
      + "\n\nA forma de pagamento dos títulos continua Cartão de crédito.")) return;
    if (typeof window.siengePatch !== "function") {
      s.codBarMsg = { erro: true, texto: "Não consegui falar com o Sienge nesta tela. Atualize a página e tente de novo." };
      this.render();
      return;
    }
    s.gravandoCodBar = true;
    s.codBarMsg = { texto: "Gravando o código de barras: 0 de " + alvos.length + " títulos…" };
    this.render();
    const gravados = Object.assign({}, (f.codigoBarras && f.codigoBarras.gravados) || {});
    const falhas = [];
    let ok = 0;
    for (let i = 0; i < alvos.length; i++) {
      const t = alvos[i];
      const ep = "/bills/" + encodeURIComponent(t.titulo) + "/installments/" + encodeURIComponent(t.parcela) + "/payment-information/boleto-bancario";
      const antes = gravados[t.chave] || {};
      const mesmoBoleto = antes.linha === lido.linha && String(antes.credorId || "") === String(benef.credorId);
      try {
        if (!mesmoBoleto) {
          // Observação é obrigatória no Sienge: mantém a que a parcela já tem.
          let notas = "";
          try {
            const atual = await window.siengeFetchWithRetry(ep, 2);
            notas = String((atual && atual.notes) || "").trim();
          } catch (e) { notas = ""; }
          await window.siengePatch(ep, {
            // Título do cartão mantém a forma dele; o REEM passa a Cartão de crédito (19), como os demais.
            paymentTypeId: t.tipo === "cartao" ? (Number(t.formaId) || 19) : 19,
            notes: (notas || "Fatura Clara venc. " + this.dataBr(f.vencimento)).slice(0, 500),
            boletoBancarioManualBarCodeNumber: lido.linha,
            boletoBancarioBarCodeNumber: lido.codigo,
            boletoBancarioBeneficiaryId: Number(benef.credorId)
          });
        }
        // O anexo vale para o boleto (linha), mesmo que o credor tenha mudado.
        gravados[t.chave] = { linha: lido.linha, credorId: String(benef.credorId), anexado: antes.linha === lido.linha && !!antes.anexado, em: new Date().toISOString(), por: this.usuario() };
        if (!gravados[t.chave].anexado) {
          await this.anexarNoTitulo(t.titulo, s.boletoArquivo, "Boleto fatura Clara venc. " + this.dataBr(f.vencimento));
          gravados[t.chave].anexado = true;
        }
        ok += 1;
      } catch (e) {
        const msg = String((e && e.message) || e).replace(/^Erro na requisição Sienge ERP:\s*/, "").slice(0, 200);
        falhas.push({ t, msg });
        console.warn("[Conciliação cartão] código de barras", t.titulo, e);
        // Se o primeiro já foi recusado, os outros também seriam: para e mostra o motivo.
        if (i === 0) break;
      }
      s.codBarMsg = { texto: "Gravando o código de barras: " + (i + 1) + " de " + alvos.length + " títulos…" };
      const el = document.querySelector("#" + this.ROOT + " .ccon-codbar-info");
      if (el) el.textContent = s.codBarMsg.texto;
    }
    f.codigoBarras = Object.assign({}, f.codigoBarras, { linha: lido.linha, gravados });
    s.gravandoCodBar = false;
    await this.gravar();
    if (ok && benef.cnpj) {
      // Guarda o credor do beneficiário deste cartão para as próximas faturas.
      CONFIG_CARTOES.dados.cartoes = CONFIG_CARTOES.dados.cartoes || {};
      CONFIG_CARTOES.dados.cartoes[this.CARTAO] = Object.assign({}, CONFIG_CARTOES.dados.cartoes[this.CARTAO] || {},
        { beneficiario: { cnpj: benef.cnpj, credorId: String(benef.credorId), credorNome: benef.credorNome || benef.nome || "" } });
      this.gravarConfig();
    }
    const feitos = alvos.filter((t) => !falhas.some((x) => x.t === t)).map((t) => t.titulo + "/" + t.parcela);
    this.auditar("CARTAO_CODIGO_BARRAS", "código de barras " + lido.linha + " e beneficiário (credor " + benef.credorId + (benef.credorNome ? " - " + benef.credorNome : "") + "), com o boleto anexado, gravados em " + ok + " título(s)" + (ok ? ": " + feitos.join(", ") : "")
      + (falhas.length ? " · falharam: " + falhas.map((x) => x.t.titulo + "/" + x.t.parcela + " (" + x.msg + ")").join("; ") : ""));
    s.codBarMsg = falhas.length && !ok
      ? { erro: true, texto: "O Sienge recusou a gravação no título " + falhas[0].t.titulo + "/" + falhas[0].t.parcela + ": " + falhas[0].msg + ". Nenhum título foi alterado." }
      : falhas.length
      ? { erro: true, texto: "Gravei em " + ok + " de " + alvos.length + " títulos. Não consegui gravar em: " + falhas.map((x) => x.t.titulo + "/" + x.t.parcela + " (" + x.msg + ")").join("; ") + "." }
      : { texto: "Código de barras, beneficiário e boleto anexado em " + ok + " título(s) no Sienge. A forma de pagamento continua Cartão de crédito." };
    this.render();
  },

  corpoHtml() {
    const s = this.state;
    const u = this._pre || this.conciliar();
    this._pre = null;
    this._ultimo = u;
    // Os cards seguem o portador e a busca; a situação é escolhida clicando no card (ou no filtro Situação).
    const f = s.filtro;
    if (f.situacao === "pendentes" || f.situacao === "semConfirmado") f.situacao = "";
    // Portador escolhido que não tem compra nesta fatura (ex.: veio de outra fatura) deixaria a lista vazia.
    // O filtro guarda o nome sem acento, maiúsculas e espaços a mais (a fatura às vezes escreve o mesmo nome de dois jeitos).
    if (f.portador && !u.compras.some((l) => this.chave(l.portador) === f.portador)) f.portador = "";
    const filtrado = !!(f.portador || String(f.busca || "").trim());
    const compras = u.compras.filter((l) => this.passaFiltro(l, u.res[l.id], true));
    const conta = (pred) => compras.filter((l) => pred(u.res[l.id]));
    const soma = (lista) => lista.reduce((n, l) => n + l.valor, 0);
    const ok = conta((r) => r.situacao === "ok" || r.situacao === "confirmado");
    const conferir = conta((r) => r.situacao === "conferir");
    const sem = conta((r) => r.situacao === "sem" && r.como !== "semTitulo");
    const naAnterior = conta((r) => r.situacao === "anterior");
    const ausentes = compras.filter((l) => l.ausente);
    const qSobra = this.chave(f.busca);
    // Títulos sem compra não têm portador nem situação: só a busca filtra este card.
    const sobraCartao = u.sobra.filter((t) => t.tipo === "cartao"
      && (!qSobra || this.chave([t.titulo, t.credor, t.documento, (t.valor / 100).toFixed(2).replace(".", ","), this.centroCustoTexto ? this.centroCustoTexto(t) : ""].join(" ")).indexOf(qSobra) >= 0));
    const outros = s.fatura.linhas.filter((l) => l.tipo !== "compra" && this.linhaVisivel(l));
    const estornos = outros.filter((l) => l.tipo === "estorno" && this.passaFiltro(l, { situacao: "estorno", titulos: [], como: "estorno" }, true));
    const tarifas = outros.filter((l) => this.ehTarifa(l) && this.passaFiltro(l, { situacao: "tarifa", titulos: [], como: "tarifa" }, true));
    const reembolsosHtml = (u.reembolsos || []).filter((rb) => this.linhaVisivel({ tipo: "compra", portador: rb.portador })).map((rb) => {
      if (rb.como === "reembolsoFalta") return `<p class="ccla-erro"><strong>${this.esc(rb.motivo)}</strong> (${rb.compras} compra(s) de ${this.esc(rb.portador)} nesta fatura, despesas de viagem sem nota).</p>`;
      if (rb.situacao === "conferir") return `<p class="ccla-aviso">${this.esc(rb.motivo)}</p>`;
      return `<p class="ccla-info">${this.esc(rb.motivo)} ${this.esc(rb.titulos.map((t) => t.titulo + "/" + t.parcela).join(", "))}.</p>`;
    }).join("");
    const certos = conta((r) => r.situacao === "ok").length;
    const sel = (id, label, itens, valor, todos) => window.MlSelectUnico
      ? MlSelectUnico.html({ id, label, items: itens, selectedId: valor || "__todos", todos: { id: "__todos", label: todos }, semId: true, semSeta: true })
      : "";
    if (this.notasEstado().lista.length) this.cruzarNotas(u);
    else if (!this.notasEstado().lido) this.carregarNotas().then(() => { if (this.notasEstado().lista.length) this.render(); });
    if (s.anterior && s.anterior.vencimento && this.notasEstado().lista.length && !(s.antFatura && s.antFatura.vencimento === s.anterior.vencimento)) this.carregarFaturaAnterior();
    const comNf = this.notasEstado().lista.length ? compras.filter((l) => this.bateSituacao(u.res[l.id] || {}, "nf", l)) : [];
    // Um portador só por pessoa, mesmo com o nome escrito de jeitos diferentes; o rótulo é o jeito mais usado.
    const porChave = {};
    u.compras.forEach((l) => {
      const k = this.chave(l.portador);
      const nome = String(l.portador || "").replace(/\s+/g, " ").trim();
      const g = (porChave[k] = porChave[k] || {});
      g[nome] = (g[nome] || 0) + 1;
    });
    const portadores = Object.keys(porChave).map((k) => {
      const nomes = porChave[k];
      const label = Object.keys(nomes).sort((a, b) => nomes[b] - nomes[a] || a.localeCompare(b, "pt-BR"))[0];
      return { id: k, label };
    }).sort((a, b) => a.label.localeCompare(b.label, "pt-BR"));
    const aba = s.aba || "conciliar";
    if (aba === "sobra") return this.sobraHtml(u);
    if (aba === "abatimento") return this.abatimentoHtml(u) || `<div class="tvig-empty">${this.cartoesAbatimento().length
      ? (window._cartaoAdto && window._cartaoAdto.lido ? "Nenhum anúncio desta fatura para abater de adiantamento." : "Lendo o relatório de adiantamentos…")
      : "Nenhum cartão com centros de custo marcados em Cartão de crédito › Configurações."}</div>`;
    const card = (sit, cls) => `class="ccom-kpi ccon-kpi-clic${cls ? " " + cls : ""}${f.situacao === sit ? " is-ativo" : ""}" onclick="${this.NOME}.filtrarCard('${sit}')" title="${f.situacao === sit ? "Tirar o filtro" : "Mostrar só estas compras"}"`;
    return `
      ${reembolsosHtml ? `<div class="ccon-reemb">${reembolsosHtml}</div>` : ""}
      ${ausentes.length ? `<p class="ccla-aviso">${ausentes.length} compra(s) estavam no arquivo anterior desta fatura e não vieram no último importado (marcadas "não veio no último arquivo").</p>` : ""}
      <div class="ccon-kpis">
        <div ${card("")}><span>Compras na fatura${filtrado ? " (filtro)" : ""}</span><strong>${compras.length}</strong><small>${this.esc(this.brl(soma(compras)))}</small></div>
        ${estornos.length ? `<div ${card("estorno", "ccon-kpi-estorno")}><span>Estornos</span><strong>${estornos.length}</strong><small>${this.esc(this.brl(-soma(estornos)))} devolvido(s) no cartão</small></div>` : ""}
        ${tarifas.length ? `<div ${card("tarifa", "ccon-kpi-estorno")}><span>Tarifas e anuidade</span><strong>${tarifas.length}</strong><small>${this.esc(this.brl(soma(tarifas)))} cobrado(s) pelo cartão</small></div>` : ""}
        <div ${card("ok")}><span>Conciliadas</span><strong>${ok.length}</strong><small>${this.esc(this.brl(soma(ok)))}</small></div>
        <div ${card("conferir", "ccla-kpi-alerta")}><span>Conferir</span><strong>${conferir.length}</strong><small>${this.esc(this.brl(soma(conferir)))} · soma de títulos, previsão ou valor próximo</small></div>
        <div ${card("sem", "ccon-kpi-erro")}><span>Sem título no Sienge</span><strong>${sem.length}</strong><small>${this.esc(this.brl(soma(sem)))}</small></div>
        ${naAnterior.length ? `<div ${card("anterior", "ccon-kpi-erro")}><span>Lançadas na fatura anterior</span><strong>${naAnterior.length}</strong><small>${this.esc(this.brl(soma(naAnterior)))} · no Sienge com o vencimento de ${this.esc(this.dataBr(naAnterior.map((l) => u.res[l.id].titulos[0].vencimento)[0]))}</small></div>` : ""}
        ${comNf.length ? `<div ${card("nf", "ccla-kpi-alerta")}><span>Sem título com NF recebida</span><strong>${comNf.length}</strong><small>${this.esc(this.brl(soma(comNf)))} · nota já emitida contra a empresa</small></div>` : ""}
        ${this.CONSULTA ? "" : `<div class="ccom-kpi ccon-kpi-clic" onclick="${this.NOME}.setAba('sobra')" title="Abrir a aba Títulos do Sienge sem compra"><span>Títulos cartão sem compra</span><strong>${sobraCartao.length}</strong><small>${this.esc(this.brl(sobraCartao.reduce((n, t) => n + t.valor, 0)))} vencendo em ${this.esc(this.dataBr(s.sienge.vencimento))}</small></div>`}
      </div>
      <div class="ccon-filtros">
        <div class="ccla-f-sel">${sel("ccon-f-sit", "Situação", [
          { id: "sem", label: "Sem título" }, { id: "conferir", label: "Conferir" }, { id: "anterior", label: "Lançadas na fatura anterior" },
          { id: "ok", label: "Conciliadas" }, { id: "confirmado", label: "Confirmadas" }, { id: "estorno", label: "Estornos" }, { id: "tarifa", label: "Tarifas e anuidade" }].concat(this.notasEstado().lista.length ? [{ id: "nf", label: "Sem título com NF recebida" }] : []), s.filtro.situacao, "Todas as situações")}</div>
        <div class="ccla-f-sel">${sel("ccon-f-port", "Portador", portadores, s.filtro.portador, "Todos os portadores")}</div>
        <div class="ccon-f-busca"><label>Buscar</label><input type="search" id="ccon-busca" class="ccla-campo" placeholder="Estabelecimento, portador, valor, título ou credor..." value="${this.esc(s.filtro.busca)}" oninput="${this.NOME}.setFiltro('busca', this.value)"></div>
        ${certos && !this.CONSULTA ? `<button type="button" class="btn btn-secondary" onclick="${this.NOME}.confirmarCertos()" title="Grava as ${certos} compras conciliadas automaticamente (valor igual e fornecedor parecido)"><i data-lucide="check-check"></i> Confirmar as ${certos} conciliadas</button>` : ""}
      </div>
      ${this.tabelaHtml(u)}`;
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

/**
 * Marketing › Cartão de crédito (pedido da Dani, 18/12/2026): a mesma conciliação, só para consulta.
 *  - Lê a fatura e as confirmações gravadas pelo Financeiro e busca os títulos no Sienge (só leitura).
 *  - Mostra só as compras e estornos de quem tem o departamento Marketing em Cartão de crédito › Configurações.
 *  - Não importa fatura, não confirma, não edita vínculos, não grava boleto nem notas, não fecha fatura.
 * Cada cartão tem o seu app de consulta (estado próprio, sem mexer na tela do Financeiro).
 */
function criarConsultaCartao(base, cfg) {
  const app = criarConciliacaoCartao(Object.assign({ CONSULTA: true, FILTRO_DEP: "marketing" }, cfg, {
    CARTAO: base.CARTAO, DOC: base.DOC, LOCAL_KEY: base.LOCAL_KEY
  }));
  // O cruzamento é o mesmo do Financeiro (todas as compras); a tela mostra só as do departamento.
  app.conciliar = function () {
    const u = CartaoConciliacaoBase.conciliar.call(this);
    u.compras = u.compras.filter((l) => this.linhaVisivel(l));
    return u;
  };
  return app;
}
window.MktCartaoClaraApp = criarConsultaCartao(window.CartaoConciliacaoApp, { NOME: "MktCartaoClaraApp", ROOT: "mkt-ccon-clara" });
window.MktCartaoItauTerrasApp = criarConsultaCartao(window.CartaoItauTerrasApp, { NOME: "MktCartaoItauTerrasApp", ROOT: "mkt-ccon-itau_terras" });

const MktCartaoApp = {
  ROOT: "mkt-cartao-root",
  // Do Itaú, o Marketing vê só o cartão da Terras de Itu (Dani, 18/12/2026).
  APPS: { clara: "MktCartaoClaraApp", itau_terras: "MktCartaoItauTerrasApp" },
  cartao: "clara",

  app() { return window[this.APPS[this.cartao]]; },

  setCartao(k) {
    if (!this.APPS[k] || k === this.cartao) return;
    this.cartao = k;
    this.montar();
  },

  montar() {
    const root = document.getElementById(this.ROOT);
    if (!root) return;
    // A tela do Financeiro usa os mesmos ids nos filtros: limpa a que estiver escondida para não confundir os filtros.
    const fin = document.getElementById("cartao-credito-root");
    if (fin) fin.innerHTML = "";
    const app = this.app();
    const esc = (t) => app.esc(t);
    const aba = (k) => `<button type="button" role="tab" class="ml-tab${this.cartao === k ? " is-active" : ""}" aria-selected="${this.cartao === k}" onclick="MktCartaoApp.setCartao('${k}')"><i data-lucide="credit-card"></i> ${esc(CARTOES_CONCILIACAO[k].rotulo)}</button>`;
    root.innerHTML = `${window.CartaoClaraApp && CartaoClaraApp.estilos ? CartaoClaraApp.estilos() : ""}
      <div class="ccom-page">
        <div class="ml-tabs" role="tablist" style="margin:0 0 10px;">${Object.keys(this.APPS).map(aba).join("")}</div>
        <p class="ccla-info" style="margin:0 0 10px;">Só consulta. Aparecem as compras de quem está no departamento Marketing em Contas a Pagar › Cartão de crédito › Configurações. A fatura é importada e conferida pelo Financeiro.</p>
        <div id="${app.ROOT}"></div>
      </div>`;
    if (window.lucide) lucide.createIcons();
    this.abrirCartao(app);
  },

  async abrirCartao(app) {
    await app.init();
    // Busca os títulos no Sienge sozinha (só leitura), para a consulta já abrir com a situação de cada compra.
    const s = app.state;
    if (app === this.app() && s.fatura && s.fatura.vencimento && !s.sienge.titulos && !s.sienge.buscando && !s.sienge.erro) app.buscarSienge();
  }
};
window.MktCartaoApp = MktCartaoApp;

document.addEventListener("tabChanged", function (e) {
  if (e && e.detail === "marketing-cartao") MktCartaoApp.montar();
  // Voltando para a tela do Financeiro: tira a consulta do Marketing (mesmos ids nos filtros).
  else if (e && e.detail === "cartao-credito") { const m = document.getElementById(MktCartaoApp.ROOT); if (m) m.innerHTML = ""; }
});
