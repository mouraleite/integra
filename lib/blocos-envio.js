/* Blocos interligados de um pedido "Encaminhar para produção" (04/12/2026).
   - analisarBranch: lê as alterações (commits) da branch que ainda não estão na produção e junta num mesmo bloco
     as que dependem umas das outras:
       * mexem nas mesmas linhas (ou em linhas vizinhas) de um arquivo;
       * uma usa uma função / window.X / arquivo novo criado por outra;
       * arquivo sem detalhe linha a linha (imagem, PDF, diff grande demais): todas que mexem nele.
     A troca dos códigos ?v= no index.html (feita em quase toda alteração) não liga nada.
   - publicarBlocos: aplica só as alterações escolhidas em cima da produção (main) e cria um commit novo na main.
   Sem dependências: usa só a API do GitHub (função gh passada por quem chama) e os arquivos "raw" do repositório. */
"use strict";

const https = require("https");

const REPO = "mouraleite/integra";
const LIMITE_COMMITS = 1000; // acima disso o pedido vai inteiro
const MARGEM = 2; // linhas de folga: edições a até 2 linhas uma da outra ficam no mesmo bloco
const cacheCommit = new Map();
const cacheRaw = new Map();

// 24/12/2026: com chave do GitHub na Vercel, a leitura "raw" vai autenticada (funciona com o repositório privado).
// Sem chave, lê como antes (repositório público). A chave só vai para o próprio raw.githubusercontent.com.
function cabecalhosRaw(url) {
  const h = { "User-Agent": "integra-blocos" };
  const token = String(process.env.GITHUB_LEITURA_TOKEN || process.env.GITHUB_PUBLICAR_TOKEN || "").trim();
  if (token && /^https:\/\/raw\.githubusercontent\.com\//.test(String(url))) h.Authorization = "Bearer " + token;
  return h;
}

function baixar(url) {
  return new Promise((resolve, reject) => {
    const r = https.get(url, { timeout: 25000, headers: cabecalhosRaw(url) }, (resp) => {
      if (resp.statusCode >= 300 && resp.statusCode < 400 && resp.headers.location) {
        resp.resume();
        baixar(resp.headers.location).then(resolve, reject);
        return;
      }
      const partes = [];
      resp.on("data", (c) => partes.push(c));
      resp.on("end", () => resolve({ status: resp.statusCode, buf: Buffer.concat(partes) }));
    });
    r.on("timeout", () => r.destroy(new Error("Tempo esgotado ao ler " + url)));
    r.on("error", reject);
  });
}

/** Conteúdo de um arquivo numa versão (null se não existe). Texto em UTF-8. */
async function lerArquivoRaw(sha, caminho) {
  const chave = sha + ":" + caminho;
  if (cacheRaw.has(chave)) return cacheRaw.get(chave);
  const url = "https://raw.githubusercontent.com/" + REPO + "/" + sha + "/" + caminho.split("/").map(encodeURIComponent).join("/");
  const r = await baixar(url);
  let v;
  if (r.status === 404) v = null;
  else if (r.status !== 200) throw new Error("Não consegui ler " + caminho + " (" + r.status + ").");
  else v = r.buf.toString("utf8");
  if (cacheRaw.size > 200) cacheRaw.clear();
  cacheRaw.set(chave, v);
  return v;
}

// ---------- leitura dos patches ----------

function normal(arquivo, s) {
  let t = String(s || "").replace(/\r$/, "");
  if (/(^|\/)index\.html$/i.test(arquivo)) t = t.replace(/\?v=[0-9A-Za-z]+/g, "?v=");
  return t;
}

function lerHunks(patch) {
  const out = [];
  let h = null;
  String(patch || "").split("\n").forEach((l) => {
    const m = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(l);
    if (m) {
      h = { os: +m[1], ol: m[2] == null ? 1 : +m[2], ns: +m[3], nl: m[4] == null ? 1 : +m[4], linhas: [], semFimNovo: false };
      out.push(h);
      return;
    }
    if (!h) return;
    if (l[0] === "\\") {
      const ult = h.linhas[h.linhas.length - 1];
      if (ult && ult.t !== "-") h.semFimNovo = true;
      return;
    }
    const t = l[0];
    if (t !== " " && t !== "-" && t !== "+") return;
    h.linhas.push({ t, s: l.slice(1).replace(/\r$/, "") });
  });
  return out;
}

/** Alinha as linhas apagadas e as novas de um trecho: as que só mudaram o ?v= (index.html) viram contexto.
    Devolve a sequência de operações [{ t: " " | "-" | "+", s }]. */
function alinhar(arquivo, rem, add) {
  const nr = rem.map((s) => normal(arquivo, s));
  const na = add.map((s) => normal(arquivo, s));
  if (!rem.length || !add.length || rem.length * add.length > 250000) {
    if (rem.length === add.length && nr.every((s, k) => s === na[k])) return rem.map((s) => ({ t: " ", s }));
    return rem.map((s) => ({ t: "-", s })).concat(add.map((s) => ({ t: "+", s })));
  }
  const R = rem.length;
  const A = add.length;
  const tab = Array.from({ length: R + 1 }, () => new Uint32Array(A + 1));
  for (let i = R - 1; i >= 0; i--) for (let j = A - 1; j >= 0; j--) {
    tab[i][j] = nr[i] === na[j] ? tab[i + 1][j + 1] + 1 : Math.max(tab[i + 1][j], tab[i][j + 1]);
  }
  const ops = [];
  let i = 0;
  let j = 0;
  while (i < R || j < A) {
    if (i < R && j < A && nr[i] === na[j]) { ops.push({ t: " ", s: rem[i] }); i++; j++; }
    else if (j < A && (i >= R || tab[i][j + 1] >= tab[i + 1][j])) { ops.push({ t: "+", s: add[j] }); j++; }
    else { ops.push({ t: "-", s: rem[i] }); i++; }
  }
  return ops;
}

/** Percorre um hunk em pedaços: linhas de contexto e trechos alterados { a, b, n1, n2, rem, add }. */
function pedacos(arquivo, h, fn) {
  let o = h.ol === 0 ? h.os : h.os - 1;
  let n = h.nl === 0 ? h.ns : h.ns - 1;
  const L = h.linhas;
  let i = 0;
  const fechar = (run) => {
    if (run.rem.length || run.add.length) fn({ run: { a: run.a, b: o, n1: run.n1, n2: n, rem: run.rem, add: run.add } });
  };
  while (i < L.length) {
    if (L[i].t === " ") { fn({ ctx: L[i].s }); o++; n++; i++; continue; }
    const rem = [];
    const add = [];
    while (i < L.length && L[i].t !== " ") {
      if (L[i].t === "-") rem.push(L[i].s); else add.push(L[i].s);
      i++;
    }
    let run = { a: o, n1: n, rem: [], add: [] };
    alinhar(arquivo, rem, add).forEach((op) => {
      if (op.t === " ") {
        fechar(run);
        fn({ ctx: op.s });
        o++; n++;
        run = { a: o, n1: n, rem: [], add: [] };
      } else if (op.t === "-") { run.rem.push(op.s); o++; }
      else { run.add.push(op.s); n++; }
    });
    fechar(run);
  }
}

/** Trechos realmente alterados (sem as trocas que só mudam ?v=), em linhas do arquivo antes (a..b) e depois (n1..n2). */
function corridas(arquivo, patch) {
  const runs = [];
  lerHunks(patch).forEach((h) => pedacos(arquivo, h, (p) => { if (p.run) runs.push(p.run); }));
  return runs;
}

function mapear(runs, x, fim) {
  let novo = x;
  for (let i = 0; i < runs.length; i++) {
    const r = runs[i];
    if (x > r.a && x < r.b) return fim ? r.n2 : r.n1;
    if (r.b <= x) novo = x - r.b + r.n2;
  }
  return novo;
}

const RE_DEF = [/\bfunction\s+([A-Za-z_$][\w$]{3,})/g, /\bwindow\.([A-Za-z_$][\w$]{3,})\s*=(?!=)/g, /\bclass\s+([A-Z][\w$]{3,})/g];

function nomes(linhas, res) {
  const s = new Set();
  linhas.forEach((l) => res.forEach((re) => {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(l))) s.add(m[1]);
  }));
  return s;
}

// ---------- detalhes das alterações no GitHub ----------

async function emParalelo(itens, n, fn) {
  const out = new Array(itens.length);
  let prox = 0;
  const trabalhar = async () => {
    while (prox < itens.length) {
      const i = prox++;
      out[i] = await fn(itens[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(n, itens.length) }, trabalhar));
  return out;
}

function arquivosDe(lista) {
  return (lista || []).map((f) => ({
    nome: f.filename,
    antes: f.previous_filename || "",
    status: f.status,
    patch: typeof f.patch === "string" ? f.patch : null,
    blob: f.sha || "",
    mais: Number(f.additions) || 0,
    menos: Number(f.deletions) || 0
  }));
}

async function detalhe(gh, c) {
  if (cacheCommit.has(c.sha)) return cacheCommit.get(c.sha);
  const juncao = (c.parents || []).length > 1;
  let arquivos;
  let completo = true;
  if (juncao) {
    // Junção: diferença em relação ao primeiro pai (o que entrou na branch com ela).
    const r = await gh("GET", "/compare/" + c.parents[0].sha + "..." + c.sha);
    if (r.status !== 200 || !r.json) throw new Error("Não consegui ler a junção " + c.sha.slice(0, 7) + " no GitHub.");
    arquivos = arquivosDe(r.json.files);
    completo = arquivos.length < 300;
  } else {
    const r = await gh("GET", "/commits/" + c.sha + "?per_page=300");
    if (r.status !== 200 || !r.json) throw new Error("Não consegui ler a alteração " + c.sha.slice(0, 7) + " no GitHub.");
    arquivos = arquivosDe(r.json.files);
    completo = arquivos.length < 300;
  }
  const msg = String((c.commit && c.commit.message) || "");
  const d = {
    sha: c.sha,
    pai: (c.parents && c.parents[0] && c.parents[0].sha) || "",
    juncao,
    completo,
    titulo: msg.split("\n")[0].slice(0, 300),
    autor: (c.commit && c.commit.author && c.commit.author.name) || "",
    data: (c.commit && c.commit.author && c.commit.author.date) || "",
    arquivos
  };
  if (cacheCommit.size > 600) cacheCommit.clear();
  cacheCommit.set(c.sha, d);
  return d;
}

// ---------- aplicar um patch num texto ----------

function quebrar(texto) {
  const t = String(texto == null ? "" : texto);
  const eol = t.indexOf("\r\n") >= 0 ? "\r\n" : "\n";
  const fimComQuebra = /\n$/.test(t);
  const linhas = t.length ? t.replace(/\r?\n$/, "").split(/\r?\n/) : [];
  return { linhas, eol, fimComQuebra };
}

function confere(arquivo, L, p, alvo) {
  if (p < 0 || p + alvo.length > L.length) return false;
  for (let k = 0; k < alvo.length; k++) if (normal(arquivo, L[p + k]) !== normal(arquivo, alvo[k])) return false;
  return true;
}

function achar(arquivo, L, alvo, esperado) {
  if (!alvo.length) return Math.max(0, Math.min(L.length, esperado));
  const max = L.length - alvo.length;
  for (let d = 0; d <= L.length; d++) {
    const a = esperado - d;
    const b = esperado + d;
    if (a >= 0 && a <= max && confere(arquivo, L, a, alvo)) return a;
    if (d && b >= 0 && b <= max && confere(arquivo, L, b, alvo)) return b;
    if (a < 0 && b > max) break;
  }
  return -1;
}

/** Aplica o patch (com folga de contexto). Devolve { ok, texto } ou { ok:false, motivo }. inverso=true desfaz. */
function aplicar(arquivo, texto, patch, inverso) {
  const q = quebrar(texto);
  const L = q.linhas;
  let desloc = 0;
  let semFim = false;
  const hunks = lerHunks(patch);
  for (const h of hunks) {
    const antes = [];
    const depois = [];
    let ctxIni = 0;
    let ctxFim = 0;
    let viuMudanca = false;
    h.linhas.forEach((l) => {
      const t = inverso ? (l.t === "+" ? "-" : l.t === "-" ? "+" : " ") : l.t;
      if (t !== "+") antes.push(l.s);
      if (t !== "-") depois.push(l.s);
      if (t === " ") { if (!viuMudanca) ctxIni++; else ctxFim++; } else { viuMudanca = true; ctxFim = 0; }
    });
    if (h.semFimNovo && !inverso) semFim = true;
    const inicioOrig = (inverso ? (h.nl === 0 ? h.ns : h.ns - 1) : (h.ol === 0 ? h.os : h.os - 1)) + desloc;
    let pos = -1;
    let usado = 0;
    for (let fuzz = 0; fuzz <= 3 && pos < 0; fuzz++) {
      const ci = Math.min(fuzz, ctxIni);
      const cf = Math.min(fuzz, ctxFim);
      const alvo = antes.slice(ci, antes.length - cf);
      if (!alvo.length && antes.length) continue;
      const p = achar(arquivo, L, alvo, inicioOrig + ci);
      if (p >= 0) { pos = p - ci; usado = fuzz; }
    }
    if (pos < 0) return { ok: false, motivo: "não encaixou perto da linha " + (inicioOrig + 1) };
    const ci = Math.min(usado, ctxIni);
    const cf = Math.min(usado, ctxFim);
    const tiraIni = ci;
    const novo = depois.slice(ci, depois.length - cf);
    const velho = antes.length - ci - cf;
    L.splice(pos + tiraIni, velho, ...novo);
    desloc += novo.length - velho;
  }
  const fim = semFim ? "" : (q.fimComQuebra || !texto ? q.eol : "");
  return { ok: true, texto: L.join(q.eol) + (L.length ? fim : "") };
}

// ---------- análise ----------

/** Lista o que a branch (até "sha") tem fora da produção, com os blocos interligados. */
async function analisarBranch(gh, sha, opcoes) {
  const ler = (opcoes && opcoes.lerArquivo) || lerArquivoRaw;
  const cmp = await gh("GET", "/compare/main..." + sha + "?per_page=100&page=1");
  if (cmp.status !== 200 || !cmp.json) throw new Error("Não consegui comparar a branch com a produção no GitHub.");
  const lista = Array.isArray(cmp.json.commits) ? cmp.json.commits.slice() : [];
  // 07/12/2026: a comparação vem paginada (a 1ª página parava em 250 e a branch do Marcelo, com 270, não separava).
  const total = Number(cmp.json.total_commits) || lista.length;
  for (let pagina = 2; lista.length < total && lista.length < LIMITE_COMMITS && pagina <= 10; pagina++) {
    const mais = await gh("GET", "/compare/main..." + sha + "?per_page=100&page=" + pagina);
    const lote = (mais.status === 200 && mais.json && Array.isArray(mais.json.commits)) ? mais.json.commits : [];
    if (!lote.length) break;
    const ja = new Set(lista.map((c) => c.sha));
    lote.forEach((c) => { if (c && !ja.has(c.sha)) lista.push(c); });
  }
  const shaMain = (cmp.json.base_commit && cmp.json.base_commit.sha) || "";
  // A API devolve a main usada como base em base_commit; garante o sha atual da main.
  const ref = await gh("GET", "/git/ref/heads/main");
  const mainAgora = (ref.json && ref.json.object && ref.json.object.sha) || shaMain;
  if (Number(cmp.json.total_commits) > lista.length) {
    return { shaMain: mainAgora, sha, naoSeparavel: true, motivo: "A branch tem alterações demais (" + cmp.json.total_commits + ") para separar em blocos.", blocos: [], commits: [] };
  }
  // Só o caminho do primeiro pai (a história da própria branch). Junções da produção entram só como deslocamento.
  const porSha = new Map(lista.map((c) => [c.sha, c]));
  const cadeia = [];
  let atual = porSha.get(sha);
  while (atual) {
    cadeia.unshift(atual);
    const pai = atual.parents && atual.parents[0] && atual.parents[0].sha;
    atual = pai ? porSha.get(pai) : null;
  }
  const naCadeia = new Set(cadeia.map((c) => c.sha));
  // Junção que traz alterações que não estão na produção (ex.: o dev juntou a versão do GitHub com a do
  // computador): conta como uma alteração do dev, com as de dentro listadas nela.
  const ladoDe = new Map();
  const cobertos = new Set();
  cadeia.forEach((c) => {
    if (!c.parents || c.parents.length < 2) return;
    const lado = [];
    const fila = c.parents.slice(1).map((p) => p.sha);
    while (fila.length) {
      const s = fila.shift();
      if (!porSha.has(s) || naCadeia.has(s) || cobertos.has(s)) continue;
      cobertos.add(s);
      const x = porSha.get(s);
      lado.push(x);
      (x.parents || []).forEach((p) => fila.push(p.sha));
    }
    if (lado.length) ladoDe.set(c.sha, lado);
  });
  const fora = lista.filter((c) => !naCadeia.has(c.sha) && !cobertos.has(c.sha));
  if (fora.length) {
    return { shaMain: mainAgora, sha, naoSeparavel: true, motivo: "Não consegui ordenar as alterações desta branch. Esse pedido só pode ir inteiro.", blocos: [], commits: [] };
  }
  const detalhes = (await emParalelo(cadeia, 12, (c) => detalhe(gh, c))).map((d) => {
    const lado = ladoDe.get(d.sha);
    if (!lado) return d;
    const titulos = lado.filter((x) => !(x.parents && x.parents.length > 1)).map((x) => String((x.commit && x.commit.message) || "").split("\n")[0].slice(0, 200));
    const proprio = Object.assign({}, d, { juncao: false, inclui: titulos, incluiShas: lado.map((x) => x.sha) });
    cacheCommit.set("own:" + d.sha, proprio);
    return proprio;
  });

  // Já na produção (publicado antes, por bloco). 1) O commit de publicação na main registra cada alteração
  // publicada ("Integra-Publicado: <sha>"). 2) Reforço: o patch não entra mais e o inverso encaixa.
  const proprios = detalhes.filter((d) => !d.juncao);
  const jaNaProducao = new Set();
  try {
    const volta = await gh("GET", "/compare/" + sha + "...main");
    ((volta.json && volta.json.commits) || []).forEach((c) => {
      const msg = String((c.commit && c.commit.message) || "");
      const re = /^Integra-Publicado: ([0-9a-f]{40})\s*$/gm;
      let m;
      while ((m = re.exec(msg))) if (naCadeia.has(m[1])) jaNaProducao.add(m[1]);
    });
  } catch (e) {}
  await emParalelo(proprios.filter((d) => !jaNaProducao.has(d.sha)), 8, async (d) => {
    const textos = d.arquivos.filter((f) => f.patch != null && f.status !== "removed");
    if (!textos.length || !d.completo || d.arquivos.some((f) => f.patch == null)) return;
    for (const f of textos) {
      const atualMain = await ler(mainAgora, f.nome);
      if (atualMain == null) return;
      // O "depois" da alteração precisa estar na produção...
      const volta = aplicar(f.nome, atualMain, f.patch, true);
      if (!volta.ok) return;
      // ...e, se ela só apaga linhas, o "antes" não pode mais estar lá.
      const soApaga = corridas(f.nome, f.patch).every((r) => !r.add.length);
      if (soApaga && aplicar(f.nome, atualMain, f.patch, false).ok) return;
    }
    jaNaProducao.add(d.sha);
  });

  // Regiões de cada arquivo: [s, e) nas linhas atuais, com os donos (commits) que mexeram ali.
  const regioes = new Map();
  const pai = new Map();
  const achar1 = (x) => { while (pai.get(x) !== x) { pai.set(x, pai.get(pai.get(x))); x = pai.get(x); } return x; };
  const unir = (a, b) => { const ra = achar1(a); const rb = achar1(b); if (ra !== rb) pai.set(ra, rb); };
  const ligacoes = [];
  const ligar = (de, para, motivo) => {
    if (de === para || de[0] === "@" || para[0] === "@" || jaNaProducao.has(de) || jaNaProducao.has(para)) return;
    unir(de, para);
    if (ligacoes.length < 400 && !ligacoes.some((l) => l.de === de && l.para === para)) ligacoes.push({ de, para, motivo });
  };
  const definicoes = []; // { sha, nome }
  const vazios = new Set();
  const tocou = new Map(); // arquivo -> commits do dev que mexeram nele
  const marcarToque = (nome, dono) => { if (!tocou.has(nome)) tocou.set(nome, new Set()); tocou.get(nome).add(dono); };

  detalhes.forEach((d) => {
    if (!d.juncao) pai.set(d.sha, d.sha);
    const ehMeu = !d.juncao && !jaNaProducao.has(d.sha);
    // Dono das linhas: o commit do dev; "@prod" se ele já foi publicado (as linhas dele já estão na produção).
    const dono = d.juncao ? "" : (ehMeu ? d.sha : "@prod");
    let mudouAlgo = false;
    if (!d.completo) {
      // Lista de arquivos cortada: liga com tudo o que veio antes.
      if (ehMeu) proprios.forEach((p) => { if (p.sha !== d.sha && pai.has(p.sha)) ligar(d.sha, p.sha, "alteração grande demais para separar"); });
      mudouAlgo = true;
    }
    d.arquivos.forEach((f) => {
      if (f.antes && regioes.has(f.antes)) {
        regioes.set(f.nome, regioes.get(f.antes));
        regioes.delete(f.antes);
        if (tocou.has(f.antes)) tocou.set(f.nome, tocou.get(f.antes));
      }
      if (dono) marcarToque(f.nome, dono);
      const regs = regioes.get(f.nome) || [];
      const donosArquivo = new Set();
      regs.forEach((r) => r.donos.forEach((x) => donosArquivo.add(x)));
      if (f.patch == null || f.status === "removed") {
        if (ehMeu) {
          donosArquivo.forEach((x) => ligar(d.sha, x, "mesmo arquivo " + f.nome));
          regioes.set(f.nome, [{ s: 0, e: Infinity, donos: new Set([d.sha]) }]);
          mudouAlgo = true;
        } else {
          if (dono) donosArquivo.add(dono);
          regioes.set(f.nome, donosArquivo.size ? [{ s: 0, e: Infinity, donos: donosArquivo }] : []);
        }
        return;
      }
      const runs = corridas(f.nome, f.patch);
      // index.html: linhas que só incluem um script/estilo (<script src>, <link>) são independentes entre si,
      // mesmo uma ao lado da outra; e lá só conta quando mexe exatamente nas mesmas linhas.
      const ehIndex = /(^|\/)index\.html$/i.test(f.nome);
      const margem = ehIndex ? 0 : MARGEM;
      const soInclusao = (run) => ehIndex && run.rem.concat(run.add).every((l) => /^\s*(<script\b[^>]*>\s*(<\/script>)?|<link\b[^>]*>)\s*$/i.test(l));
      if (ehMeu && runs.length) {
        mudouAlgo = true;
        runs.forEach((run) => {
          if (soInclusao(run)) return;
          regs.forEach((r) => {
            if (r.fraca) return;
            const toca = margem ? (r.s < run.b + margem && r.e > run.a - margem) : (r.s < Math.max(run.b, run.a + 1) && r.e > run.a);
            if (toca) r.donos.forEach((x) => ligar(d.sha, x, "mesmas linhas de " + f.nome));
          });
        });
      }
      const novas = regs.map((r) => ({ s: mapear(runs, r.s, false), e: r.e === Infinity ? Infinity : mapear(runs, r.e, true), donos: r.donos, fraca: r.fraca, apaga: r.apaga }));
      // Linha de inclusão (<script>/<link>) fica marcada como "fraca": diz de quem é, mas não liga blocos.
      if (dono) runs.forEach((run) => novas.push({ s: run.n1, e: run.n2, donos: new Set([dono]), fraca: soInclusao(run), apaga: run.rem.length ? new Set(run.rem.map((l) => normal(f.nome, l))) : null }));
      regioes.set(f.nome, novas);
    });
    if (!ehMeu) return;
    if (!mudouAlgo) vazios.add(d.sha);
    // Funções / window.X / arquivos novos: quem usa depende de quem criou.
    const mais = [];
    const menos = [];
    d.arquivos.forEach((f) => lerHunks(f.patch).forEach((h) => h.linhas.forEach((l) => {
      if (l.t === "+") mais.push(l.s);
      if (l.t === "-") menos.push(l.s);
    })));
    const texto = mais.join("\n");
    definicoes.forEach((def) => {
      if (def.sha !== d.sha && new RegExp("(^|[^\\w$])" + def.nome.replace(/[$.]/g, "\\$&") + "([^\\w$]|$)").test(texto)) {
        ligar(d.sha, def.sha, def.arquivo ? "usa o arquivo novo " + def.nome : "usa " + def.nome);
      }
    });
    const novosNomes = nomes(mais, RE_DEF);
    const tirados = nomes(menos, RE_DEF);
    // Só nomes que identificam algo (minhaFuncao, minha_funcao, window.X): "soma", "erro", "calcular" ligariam tudo.
    novosNomes.forEach((n) => { if (!tirados.has(n) && /[a-z][A-Z]|_/.test(n) && n.length >= 6) definicoes.push({ sha: d.sha, nome: n }); });
    d.arquivos.forEach((f) => {
      if (f.status === "added") definicoes.push({ sha: d.sha, nome: f.nome.split("/").pop(), arquivo: true });
    });
  });

  // 08/12/2026: alteração "coberta": nenhuma linha dela sobrou na versão final da branch (alterações mais novas mexeram
  // de novo em tudo o que ela mudou). Continua no pedido (as mais novas partem dela); a tela só recolhe para ler melhor.
  const vivos = new Set();
  regioes.forEach((rs) => rs.forEach((r) => r.donos.forEach((x) => vivos.add(x))));
  const ordem = new Map(detalhes.map((d, i) => [d.sha, i]));
  const cobertoPor = (d) => {
    const meus = new Set(d.arquivos.map((f) => f.nome));
    let melhor = null;
    detalhes.forEach((x) => { if (x.juncao || jaNaProducao.has(x.sha) || ordem.get(x.sha) <= ordem.get(d.sha)) return; if (x.arquivos.some((f) => meus.has(f.nome))) melhor = x; });
    return melhor ? melhor.titulo : "";
  };
  const pendentes = proprios.filter((d) => !jaNaProducao.has(d.sha));
  const grupos = new Map();
  pendentes.forEach((d) => {
    const raiz = achar1(d.sha);
    if (!grupos.has(raiz)) grupos.set(raiz, []);
    grupos.get(raiz).push(d);
  });
  const blocos = Array.from(grupos.values()).map((cs, i) => {
    const shas = new Set(cs.map((c) => c.sha));
    const arquivos = Array.from(new Set([].concat(...cs.map((c) => c.arquivos.map((f) => f.nome)))));
    return {
      id: "b" + (i + 1),
      commits: cs.map((c) => { const cob = c.completo !== false && !vazios.has(c.sha) && !vivos.has(c.sha); return { sha: c.sha, titulo: c.titulo, autor: c.autor, data: c.data, soVersao: vazios.has(c.sha), coberto: cob, cobertoPor: cob ? cobertoPor(c) : '', inclui: c.inclui || [], incluiShas: c.incluiShas || [] }; }),
      arquivos: arquivos.slice(0, 60),
      ligacoes: ligacoes.filter((l) => shas.has(l.de)).map((l) => ({ de: l.de, para: l.para, motivo: l.motivo })).slice(0, 40)
    };
  });
  // Mais novo primeiro (como a lista do pedido).
  blocos.reverse().forEach((b, i) => { b.id = "b" + (i + 1); });
  const analise = {
    shaMain: mainAgora,
    sha,
    base: (cmp.json.merge_base_commit && cmp.json.merge_base_commit.sha) || "",
    naoSeparavel: false,
    blocos,
    jaNaProducao: Array.from(jaNaProducao),
    commits: pendentes.map((d) => d.sha)
  };
  // Estado interno (não vai no JSON): de quem é cada linha da versão final da branch.
  Object.defineProperty(analise, "_estado", { value: { regioes, tocou }, enumerable: false });
  if (opcoes && opcoes.testarEncaixe) {
    for (const b of blocos) {
      try {
        await prepararBlocos(gh, analise, b.commits.map((c) => c.sha), ler);
        b.encaixa = true;
      } catch (e) {
        b.encaixa = false;
        b.erroEncaixe = e.message;
      }
    }
  }
  return analise;
}

/** Confere se a escolha leva blocos inteiros. Devolve a lista de problemas (vazia = ok). */
function conferirEscolha(analise, shas) {
  const escolhidos = new Set(shas);
  const problemas = [];
  analise.blocos.forEach((b) => {
    const dentro = b.commits.filter((c) => escolhidos.has(c.sha)).length;
    if (dentro && dentro < b.commits.length) {
      problemas.push("O bloco de \"" + b.commits[b.commits.length - 1].titulo + "\" está incompleto: falta(m) " + (b.commits.length - dentro) + " alteração(ões) ligada(s).");
    }
  });
  const conhecidos = new Set(analise.commits);
  shas.forEach((s) => { if (!conhecidos.has(s)) problemas.push("A alteração " + String(s).slice(0, 7) + " não está pendente nesta branch."); });
  return problemas;
}

/** Diferença final da branch em relação à produção que ela já tem (ponto de junção), em cache por par de commits. */
const cacheDif = new Map();
async function diferencaFinal(gh, base, sha) {
  const chave = base + "..." + sha;
  if (cacheDif.has(chave)) return cacheDif.get(chave);
  const r = await gh("GET", "/compare/" + base + "..." + sha);
  if (r.status !== 200 || !r.json) throw new Error("Não consegui ler a diferença final da branch no GitHub.");
  const v = { arquivos: arquivosDe(r.json.files), completo: (r.json.files || []).length < 300 };
  if (cacheDif.size > 20) cacheDif.clear();
  cacheDif.set(chave, v);
  return v;
}

/** De quem são as linhas [n1, n2) da versão final de um arquivo. */
function donosDoTrecho(regs, n1, n2) {
  const exatos = new Set();
  const perto = new Set();
  regs.forEach((r) => {
    if (n1 === n2) {
      if (r.s === r.e && r.s === n1) r.donos.forEach((x) => exatos.add(x));
      else if (r.s <= n1 && r.e >= n1) r.donos.forEach((x) => perto.add(x));
    } else if (r.s === r.e ? (r.s >= n1 && r.s <= n2) : (r.s < n2 && r.e > n1)) {
      r.donos.forEach((x) => exatos.add(x));
    }
  });
  return exatos.size ? exatos : perto;
}

/** Monta um patch só com os trechos escolhidos (os outros viram contexto).
    decide(n1, n2) diz se vão as linhas apagadas do trecho; decideLinha(k, n1, n2) diz se vai a linha nova k
    (dois blocos podem ter acrescentado linhas coladas, que a diferença final junta num trecho só). */
function filtrarPatch(arquivo, patch, decide, decideLinha) {
  const saida = [];
  lerHunks(patch).forEach((h) => {
    const novas = [];
    let mexe = false;
    pedacos(arquivo, h, (p) => {
      if (p.ctx != null) { novas.push({ t: " ", s: p.ctx }); return; }
      const r = p.run;
      r.rem.forEach((s) => {
        const st = decide(r.n1, r.n2, s);
        if (st === "vai") { novas.push({ t: "-", s }); mexe = true; }
        else if (st === "fica") novas.push({ t: " ", s });
        // "ja": a linha já saiu da produção; não entra no patch.
      });
      r.add.forEach((s, k) => {
        const st = decideLinha(r.n1 + k, r.n1, r.n2);
        if (st === "vai") { novas.push({ t: "+", s }); mexe = true; }
        else if (st === "ja") novas.push({ t: " ", s });
      });
    });
    if (!mexe) return;
    const ol = novas.filter((l) => l.t !== "+").length;
    const nl = novas.filter((l) => l.t !== "-").length;
    const os = h.ol === 0 && ol > 0 ? h.os + 1 : h.os;
    saida.push("@@ -" + os + "," + ol + " +" + h.ns + "," + nl + " @@");
    novas.forEach((l) => saida.push(l.t + l.s));
    if (h.semFimNovo) saida.push("\\ No newline at end of file");
  });
  return saida.length ? saida.join("\n") : "";
}

/** Calcula como ficam os arquivos da produção com só os blocos escolhidos. Não grava nada. */
async function prepararBlocos(gh, analise, shas, lerArquivo) {
  const est = analise._estado;
  if (!est) throw new Error("Refaça a análise dos blocos e tente de novo.");
  const escolhidos = new Set(shas);
  const pendentes = new Set(analise.commits);
  const blocoDe = new Map();
  analise.blocos.forEach((b) => b.commits.forEach((c) => blocoDe.set(c.sha, b.id)));
  const base = analise.base;
  if (!/^[0-9a-f]{40}$/.test(base)) throw new Error("Não achei o ponto em que a branch se separou da produção.");
  const dif = await diferencaFinal(gh, base, analise.sha);
  if (!dif.completo) throw new Error("A branch mexe em arquivos demais para separar em blocos.");

  // Classifica um conjunto de donos: "vai", "fica" ou erro (mistura blocos escolhidos e não escolhidos).
  const classificar = (donos, onde) => {
    const lista = Array.from(donos);
    const meus = lista.filter((x) => x[0] !== "@" && pendentes.has(x));
    // Só de alterações já publicadas: o trecho já está na produção (o texto novo serve de contexto).
    if (!meus.length) return lista.some((x) => x === "@prod") ? "ja" : "fica";
    const vai = meus.filter((x) => escolhidos.has(x));
    if (!vai.length) return "fica";
    if (vai.length < meus.length) throw new Error("Um trecho de " + onde + " é de blocos diferentes. Envie os blocos juntos.");
    return "vai";
  };

  const resultado = new Map(); // caminho -> { texto } | { blob } | { apagar: true }
  for (const f of dif.arquivos) {
    const donosArq = est.tocou.get(f.nome) || new Set();
    const regs = est.regioes.get(f.nome) || [];
    const arquivoTodo = () => classificar(donosArq, f.nome);
    if (f.status === "removed" || f.patch == null || f.status === "renamed") {
      if (arquivoTodo() !== "vai") continue;
      if (f.status === "removed") { resultado.set(f.nome, { apagar: true }); continue; }
      if (f.status === "renamed" && f.patch != null) {
        const velho = await lerArquivo(analise.shaMain, f.antes);
        if (velho == null) throw new Error("O arquivo " + f.antes + " não existe mais na produção.");
        const r = aplicar(f.nome, velho, f.patch, false);
        if (!r.ok) throw new Error(f.nome + " não encaixa na produção (" + r.motivo + "). Junte a produção na branch e encaminhe de novo.");
        resultado.set(f.antes, { apagar: true });
        resultado.set(f.nome, { texto: r.texto });
        continue;
      }
      // Sem detalhe linha a linha: vai a versão da branch, desde que a produção não tenha mudado o arquivo.
      const naMain = await lerArquivo(analise.shaMain, f.antes || f.nome);
      const naBase = await lerArquivo(base, f.antes || f.nome);
      if (naMain !== naBase) throw new Error("A produção também mudou " + f.nome + ". Junte a produção na branch e encaminhe de novo.");
      if (f.antes) resultado.set(f.antes, { apagar: true });
      resultado.set(f.nome, { blob: f.blob });
      continue;
    }
    // Sem dono exato: dono do próprio trecho; depois, de linhas até 3 de distância (o git pode alinhar um bloco
    // repetido um pouco acima ou abaixo do que a alteração original registrou); por fim, quem mexeu no arquivo.
    const donosPerto = (n1, n2) => {
      let d = donosDoTrecho(regs, n1, n2);
      if (!d.size) d = donosDoTrecho(regs, Math.max(0, n1 - 3), n2 + 3);
      return d;
    };
    const decidir = (donos, linha) => (donos.size ? classificar(donos, f.nome + " (linha " + (linha + 1) + ")") : arquivoTodo());
    // Linhas apagadas/trocadas: dono é quem apagou ali (marca "apaga"); senão, o dono do trecho.
    const regsApaga = regs.filter((r) => r.apaga);
    const patch = filtrarPatch(f.nome, f.patch,
      (n1, n2, texto) => {
        // Quem apagou exatamente este texto ali perto; senão, quem apagou algo no trecho.
        const t = normal(f.nome, texto);
        const pertoApaga = regsApaga.filter((r) => r.s < n2 + 3 && r.e > n1 - 3);
        const deTexto = new Set();
        pertoApaga.forEach((r) => { if (r.apaga.has(t)) r.donos.forEach((x) => deTexto.add(x)); });
        const d = deTexto.size ? deTexto : donosDoTrecho(regsApaga, n1, n2);
        return decidir(d.size ? d : donosPerto(n1, n2), n1);
      },
      (k, n1, n2) => {
        let d = donosDoTrecho(regs, k, k + 1);
        // Sem dono: o da linha mais próxima (até 3 linhas), olhando primeiro a de cima.
        for (let dist = 1; !d.size && dist <= 3; dist++) {
          const cima = donosDoTrecho(regs, k - dist, k - dist + 1);
          d = cima.size ? cima : donosDoTrecho(regs, k + dist, k + dist + 1);
        }
        return decidir(d.size ? d : donosPerto(n1, n2), k);
      });
    if (!patch) continue;
    const atual = await lerArquivo(analise.shaMain, f.nome);
    if (atual == null && f.status !== "added") throw new Error("O arquivo " + f.nome + " não existe na produção. Junte a produção na branch e encaminhe de novo.");
    const r = aplicar(f.nome, atual == null ? "" : atual, patch, false);
    if (!r.ok) throw new Error(f.nome + " não encaixa na produção (" + r.motivo + "). Junte a produção na branch e encaminhe de novo.");
    if (r.texto !== atual) resultado.set(f.nome, { texto: r.texto });
  }
  return resultado;
}

/** Aplica os blocos escolhidos sobre a main e cria um commit na main. */
async function publicarBlocos(gh, analise, shas, mensagem, opcoes) {
  const lerArquivo = (opcoes && opcoes.lerArquivo) || lerArquivoRaw;
  const resultado = await prepararBlocos(gh, analise, shas, lerArquivo);
  const tree = [];
  for (const [nome, v] of resultado) {
    if (v.apagar) { tree.push({ path: nome, mode: "100644", type: "blob", sha: null }); continue; }
    if (v.blob) { tree.push({ path: nome, mode: "100644", type: "blob", sha: v.blob }); continue; }
    const b = await gh("POST", "/git/blobs", { content: v.texto, encoding: "utf-8" });
    if (b.status !== 201 || !b.json) throw new Error("O GitHub não aceitou gravar " + nome + " (" + b.status + ").");
    tree.push({ path: nome, mode: "100644", type: "blob", sha: b.json.sha });
  }
  if (!tree.length) throw new Error("As alterações escolhidas já estão na produção.");
  const base = analise.shaMain;
  const cm = await gh("GET", "/git/commits/" + base);
  if (cm.status !== 200 || !cm.json) throw new Error("Não consegui ler a produção no GitHub.");
  const tr = await gh("POST", "/git/trees", { base_tree: cm.json.tree.sha, tree });
  if (tr.status !== 201 || !tr.json) throw new Error("O GitHub não aceitou montar os arquivos (" + tr.status + ").");
  // Registra o que foi publicado: a próxima análise da branch reconhece essas alterações como já na produção.
  const registro = "\n\n" + shas.map((x) => "Integra-Publicado: " + x).join("\n");
  const novo = await gh("POST", "/git/commits", { message: mensagem + registro, tree: tr.json.sha, parents: [base] });
  if (novo.status !== 201 || !novo.json) throw new Error("O GitHub não aceitou criar a alteração (" + novo.status + ").");
  const up = await gh("PATCH", "/git/refs/heads/main", { sha: novo.json.sha, force: false });
  if (up.status !== 200) {
    const e = new Error("A produção mudou durante a publicação. Tente de novo.");
    e.corrida = true;
    throw e;
  }
  return { commit: novo.json.sha, arquivos: tree.length };
}

module.exports = { analisarBranch, conferirEscolha, publicarBlocos, prepararBlocos, _teste: { aplicar, corridas, lerHunks, mapear } };
