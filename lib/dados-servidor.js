/* Camadas de dados das telas (js/<area>/dados-<area>.js) rodando no servidor (api/_lib, lib/, rotinas automáticas).
   As camadas foram escritas para o navegador (window.sb, window.DadosBase...). Aqui cada arquivo é compilado uma vez
   como função que recebe um "window" próprio (sem criar window global no Node, que confundiria outras bibliotecas),
   cujo sb é o cliente com a service role (lib/supabase-admin.js). A service role ignora a RLS: só usar no servidor.
   Assim as rotinas leem e gravam com os mesmos mapas e funções das telas.

   const { dados, tabela } = require("../lib/dados-servidor");
   const D = dados();   // { sb, DadosBase, DadosNucleo, DadosCobranca, DadosEngenharia, DadosFinanceiro, Mapas* }
   await tabela("sienge_customers").gravar(id, obj, { merge: true });

   Os arquivos lidos com fs entram na função da Vercel pelo includeFiles do vercel.json. */
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { supabaseAdmin } = require("./supabase-admin");

const RAIZ = path.join(__dirname, "..");
let carregado = null;

function rodarCamada(janela, relativo) {
  const arquivo = path.join(RAIZ, relativo);
  const codigo = fs.readFileSync(arquivo, "utf8");
  const fn = vm.compileFunction(codigo, ["window"], { filename: arquivo });
  fn.call(janela, janela);
}

function dados() {
  if (carregado) return carregado;
  carregado = montar(supabaseAdmin());
  return carregado;
}

/* 30/12/2026: camadas novas (sem cache) com outro cliente, por exemplo o somenteLeitura abaixo.
   Usado quando muitos scripts de tela rodam no servidor (Sprint diário): nada grava sem estar liberado. */
function montar(sbCliente) {
  const eventos = new EventTarget();
  const janela = {
    sb: sbCliente,
    addEventListener: eventos.addEventListener.bind(eventos),
    removeEventListener: eventos.removeEventListener.bind(eventos),
    dispatchEvent: eventos.dispatchEvent.bind(eventos),
    // O servidor não tem usuário logado: a service role já vale para tudo.
    sbToken: async () => null,
    sbUsuario: () => null,
  };
  // UMD (module.exports no Node).
  janela.DadosBase = require("../js/nucleo/dados-base.js");
  janela.MapasNucleo = require("../js/nucleo/mapas-nucleo.js");
  janela.MapasCobranca = require("../js/cobranca/mapas-cobranca.js");
  janela.MapasEngenharia = require("../js/engenharia/mapas-engenharia.js");
  janela.MapasFinanceiro = require("../js/financeiro/mapas-financeiro.js");
  // Só navegador (usam window.*): compiladas com o window acima.
  rodarCamada(janela, "js/nucleo/dados-nucleo.js");
  rodarCamada(janela, "js/cobranca/dados-cobranca.js");
  rodarCamada(janela, "js/engenharia/dados-engenharia.js");
  rodarCamada(janela, "js/financeiro/dados-financeiro.js");
  return {
    sb: janela.sb,
    DadosBase: janela.DadosBase,
    MapasNucleo: janela.MapasNucleo,
    MapasCobranca: janela.MapasCobranca,
    MapasEngenharia: janela.MapasEngenharia,
    MapasFinanceiro: janela.MapasFinanceiro,
    DadosNucleo: janela.DadosNucleo,
    DadosCobranca: janela.DadosCobranca,
    DadosEngenharia: janela.DadosEngenharia,
    DadosFinanceiro: janela.DadosFinanceiro,
  };
}

/* Cliente Supabase que só lê. Gravações (insert, upsert, update, delete), rpc e envio ao Storage voltam com erro,
   menos nas tabelas de opcoes.tabelas. opcoes.bloqueios recebe a lista do que foi recusado (para o log). */
function somenteLeitura(sbReal, opcoes) {
  const o = opcoes || {};
  const liberadas = new Set(o.tabelas || []);
  const bloqueios = o.bloqueios || [];
  const recusado = (onde) => {
    bloqueios.push(onde);
    const resp = { data: null, error: { message: "Somente leitura no servidor: " + onde } };
    const p = new Proxy(function () {}, {
      get: (t, k) => (k === "then" ? (ok, fail) => Promise.resolve(resp).then(ok, fail) : () => p),
      apply: () => p
    });
    return p;
  };
  const GRAVA = new Set(["insert", "upsert", "update", "delete"]);
  return new Proxy(sbReal, {
    get(alvo, k) {
      if (k === "from") {
        return (tabela) => {
          const q = alvo.from(tabela);
          if (liberadas.has(tabela)) return q;
          return new Proxy(q, { get: (t, m) => (GRAVA.has(m) ? () => recusado(m + " " + tabela) : (typeof t[m] === "function" ? t[m].bind(t) : t[m])) });
        };
      }
      if (k === "rpc") return (nome) => recusado("rpc " + nome);
      if (k === "storage") {
        return {
          from: (balde) => {
            const b = alvo.storage.from(balde);
            return new Proxy(b, { get: (t, m) => (/^(upload|update|remove|move|copy|uploadToSignedUrl)$/.test(String(m)) ? () => recusado("storage " + m) : (typeof t[m] === "function" ? t[m].bind(t) : t[m])) });
          }
        };
      }
      const v = alvo[k];
      return typeof v === "function" ? v.bind(alvo) : v;
    }
  });
}

// Atalho: tabela("sienge_customers") procura o mapa nas quatro áreas e devolve o DadosNucleo.tabela dele.
function tabela(nome) {
  const D = dados();
  const mapa = D.MapasNucleo[nome] || D.MapasCobranca[nome] || D.MapasEngenharia[nome] || D.MapasFinanceiro[nome];
  if (!mapa || typeof mapa !== "object" || !mapa.tabela) throw new Error("Tabela sem mapa: " + nome);
  return D.DadosNucleo.tabela(mapa);
}

// Erro do supabase-js vira exceção; devolve data.
function checar(r) {
  if (r && r.error) throw new Error(r.error.message || String(r.error));
  return r ? r.data : null;
}

module.exports = { dados, montar, somenteLeitura, tabela, checar };
