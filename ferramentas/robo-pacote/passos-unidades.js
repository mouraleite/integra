// Comercial > Gestão de Unidades > Unidades > Cadastro de Unidades (05/12/2026).
// Copia o que está em "Localização" para "Inscrição imobiliária", unidade por unidade. A Localização não é alterada.
// A tela de unidades ainda não foi gravada: na primeira vez o robô pede para a pessoa abrir a tela pelo menu na
// janela do robô e guarda o endereço em unidades-tela.json. Os campos são achados pelos rótulos visíveis.
// Quando algo não bate, o robô salva um retrato da tela (sem valores ocultos nem senhas) em logs/ e devolve o resumo
// para o Integra, para o passo ser ajustado.

const fs = require("fs");
const path = require("path");
const cfg = require("./config");
const sessao = require("./sessao");

const ARQ_TELA = path.join(__dirname, "unidades-tela.json");

const norm = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
const mesmo = (a, b) => norm(a).replace(/[^a-z0-9]/g, "") === norm(b).replace(/[^a-z0-9]/g, "");

function lerTelaSalva() {
  try {
    const j = JSON.parse(fs.readFileSync(ARQ_TELA, "utf8"));
    if (j && /^#\//.test(String(j.hash || ""))) return j;
  } catch (e) {}
  return null;
}

function salvarTela(dados) {
  try { fs.writeFileSync(ARQ_TELA, JSON.stringify(dados, null, 2)); } catch (e) {}
}

// Roda dentro do quadro: acha o campo pelo texto do rótulo (célula anterior, <label for>, ou texto logo antes).
function acharCampoNoQuadro(rotulos) {
  const norm = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").replace(/[:*]/g, "").trim();
  const visivel = (el) => !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length);
  const quer = rotulos.map(norm);
  const bate = (t) => {
    const x = norm(t);
    return !!x && quer.some((q) => x === q || x.indexOf(q + " ") === 0);
  };
  const campos = [...document.querySelectorAll("input, textarea, select")]
    .filter((e) => e.type !== "hidden" && e.type !== "button" && e.type !== "submit" && e.type !== "image" && visivel(e));
  const rotuloDe = (el) => {
    const out = [];
    if (el.id) {
      let l = null;
      try { l = document.querySelector(`label[for="${(window.CSS && CSS.escape) ? CSS.escape(el.id) : el.id}"]`); } catch (e) {}
      if (l) out.push(l.innerText);
    }
    const lab = el.closest("label");
    if (lab) out.push(lab.innerText);
    const td = el.closest("td");
    let prev = td && td.previousElementSibling;
    while (prev && !String(prev.innerText || "").trim()) prev = prev.previousElementSibling;
    if (prev) out.push(prev.innerText);
    if (el.getAttribute("aria-label")) out.push(el.getAttribute("aria-label"));
    if (el.getAttribute("placeholder")) out.push(el.getAttribute("placeholder"));
    if (el.title) out.push(el.title);
    // Layout em blocos: o rótulo costuma ser o texto anterior dentro do mesmo contêiner.
    let p = el.parentElement;
    for (let i = 0; p && i < 3; i++, p = p.parentElement) {
      const t = [...p.childNodes].filter((n) => n !== el && !(n.contains && n.contains(el))).map((n) => n.textContent || "").join(" ");
      if (String(t).trim()) { out.push(t); break; }
    }
    return out;
  };
  // 1º: rótulo exatamente igual ("Localização:"), para não confundir com o título "Localização e registro"
  // nem com "Tipo localização"; 2º: rótulo que começa com o nome procurado.
  const exato = (t) => { const x = norm(t); return !!x && quer.includes(x); };
  const achado = campos.find((el) => rotuloDe(el).some(exato)) || campos.find((el) => rotuloDe(el).some(bate));
  for (const el of achado ? [achado] : []) {
    {
      if (!el.dataset.roboCampo) el.dataset.roboCampo = "c" + Math.random().toString(36).slice(2, 9);
      return { marca: el.dataset.roboCampo, valor: String(el.value || ""), soLeitura: !!(el.readOnly || el.disabled), velho: el.dataset.roboVelho === "1" };
    }
  }
  return null;
}

// Rótulo como expressão: sem diferença de acento e maiúscula, aceitando "*" e ":" no fim ("Unidade*:").
function regexRotulo(rotulo) {
  const cls = { a: "[aáàâã]", e: "[eéê]", i: "[ií]", o: "[oóôõ]", u: "[uúü]", c: "[cç]" };
  const base = String(rotulo).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
  const corpo = base.split("").map((ch) => (/\s/.test(ch) ? "\\s+" : cls[ch] || ch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))).join("");
  return new RegExp("^\\s*" + corpo + "\\s*\\*?\\s*:?\\s*$", "i");
}

// Segundo jeito: pelos localizadores do Playwright, que enxergam campos dentro de shadow DOM e não dependem
// dos scripts da página. Acha o texto do rótulo e o campo logo ao lado (célula seguinte ou próximo campo).
async function acharCampoPorTexto(frame, rotulos) {
  const vistos = new Set();
  for (const rot of rotulos) {
    const re = regexRotulo(rot);
    if (vistos.has(String(re))) continue;
    vistos.add(String(re));
    const achados = frame.getByText(re);
    const n = Math.min(await achados.count().catch(() => 0), 6);
    for (let i = 0; i < n; i++) {
      const r = await achados.nth(i).evaluate((el) => {
        const visivel = (x) => !!(x && (x.offsetWidth || x.offsetHeight || x.getClientRects().length));
        const ehCampo = (x) => x && /^(INPUT|TEXTAREA|SELECT)$/.test(x.tagName) && !/^(hidden|button|submit|image)$/i.test(x.type || "") && visivel(x);
        const dentro = (box) => box ? [...box.querySelectorAll("input, textarea, select")].find(ehCampo) : null;
        let campo = null;
        if (el.tagName === "LABEL" && el.htmlFor) {
          const raiz = el.getRootNode();
          campo = raiz.getElementById ? raiz.getElementById(el.htmlFor) : null;
          if (!ehCampo(campo)) campo = null;
        }
        const td = el.closest("td, th");
        if (!campo && td) {
          let sib = td.nextElementSibling;
          for (let k = 0; sib && k < 2 && !campo; k++, sib = sib.nextElementSibling) campo = dentro(sib);
        }
        if (!campo) {
          let p = el.parentElement;
          for (let k = 0; p && k < 3 && !campo; k++, p = p.parentElement) {
            campo = [...p.querySelectorAll("input, textarea, select")].find((x) => ehCampo(x) && (el.compareDocumentPosition(x) & 4));
          }
        }
        if (!campo) return null;
        if (!campo.dataset.roboCampo) campo.dataset.roboCampo = "t" + Math.random().toString(36).slice(2, 9);
        return { marca: campo.dataset.roboCampo, valor: String(campo.value || ""), soLeitura: !!(campo.readOnly || campo.disabled), velho: campo.dataset.roboVelho === "1" };
      }).catch(() => null);
      if (r) return r;
    }
  }
  return null;
}

// Terceiro jeito, pela posição na tela (como uma pessoa lê o formulário): acha o texto do rótulo
// ("Inscrição imobiliária:") e o campo que está na mesma linha, logo à direita. Não depende de como o
// Sienge montou o HTML. Só laços simples: telas antigas do Sienge trocam métodos de Array (Prototype.js).
function acharCampoPorPosicao(rotulos) {
  var semAcento = function (s) {
    s = String(s || "");
    if (s.normalize) s = s.normalize("NFD").replace(/[̀-ͯ]/g, "");
    return s.toLowerCase().replace(/[:*]/g, " ").replace(/\s+/g, " ").replace(/^\s+|\s+$/g, "");
  };
  var quer = [];
  for (var a = 0; a < rotulos.length; a++) quer.push(semAcento(rotulos[a]));
  var bate = function (t) {
    var x = semAcento(t);
    if (!x) return false;
    for (var q = 0; q < quer.length; q++) if (x === quer[q]) return true;
    return false;
  };
  var caixa = function (el) { var r = el.getBoundingClientRect(); return (r.width || r.height) ? r : null; };
  // Rótulos: elementos cujo texto inteiro é o rótulo procurado (td, label, span...).
  var rot = [];
  var todos = document.body ? document.body.getElementsByTagName("*") : [];
  for (var i = 0; i < todos.length; i++) {
    var el = todos[i];
    var tg = el.tagName;
    if (tg === "SCRIPT" || tg === "STYLE" || tg === "INPUT" || tg === "SELECT" || tg === "TEXTAREA" || tg === "OPTION") continue;
    if (el.getElementsByTagName("input").length || el.getElementsByTagName("select").length || el.getElementsByTagName("textarea").length) continue;
    var tx = el.innerText != null ? el.innerText : el.textContent;
    if (!tx || tx.length > 60 || !bate(tx)) continue;
    var r = caixa(el);
    if (r) rot.push(r);
  }
  if (!rot.length) return null;
  var campos = [];
  var lista = document.querySelectorAll("input, textarea, select");
  for (var j = 0; j < lista.length; j++) {
    var c = lista[j];
    var tp = String(c.type || "").toLowerCase();
    if (tp === "hidden" || tp === "button" || tp === "submit" || tp === "image" || tp === "checkbox" || tp === "radio") continue;
    var rc = caixa(c);
    if (rc) campos.push({ el: c, r: rc });
  }
  var melhor = null, dist = 1e9;
  for (var k = 0; k < rot.length; k++) {
    var R = rot[k], cy = R.top + R.height / 2;
    for (var m = 0; m < campos.length; m++) {
      var C = campos[m].r;
      if (cy < C.top - 4 || cy > C.bottom + 4) continue;
      var d = C.left - R.right;
      if (d < -8 || d > 260) continue;
      if (d < dist) { dist = d; melhor = campos[m].el; }
    }
  }
  if (!melhor) return null;
  var marca = melhor.getAttribute("data-robo-campo");
  if (!marca) { marca = "p" + Math.random().toString(36).slice(2, 9); melhor.setAttribute("data-robo-campo", marca); }
  return { marca: marca, valor: String(melhor.value || ""), soLeitura: !!(melhor.readOnly || melhor.disabled), velho: melhor.getAttribute("data-robo-velho") === "1" };
}

// Rótulos que o robô enxerga ao lado dos campos de um quadro (para o diagnóstico quando nada bate).
function rotulosDoQuadro() {
  var out = [];
  var lista = document.querySelectorAll("input, textarea, select");
  for (var j = 0; j < lista.length && out.length < 14; j++) {
    var c = lista[j];
    var tp = String(c.type || "").toLowerCase();
    if (tp === "hidden" || tp === "button" || tp === "submit" || tp === "image") continue;
    var td = c.parentElement;
    while (td && td.tagName !== "TD" && td.tagName !== "BODY") td = td.parentElement;
    var prev = td && td.tagName === "TD" ? td.previousElementSibling : null;
    var t = prev ? String(prev.innerText || prev.textContent || "") : String(c.name || c.id || "");
    t = t.replace(/\s+/g, " ").replace(/^\s+|\s+$/g, "").slice(0, 30);
    if (t) out.push(t);
  }
  return out;
}

const errosQuadro = new Map();
async function acharCampo(frame, rotulos) {
  let r = await frame.evaluate(acharCampoNoQuadro, rotulos).catch((e) => { errosQuadro.set(frame, String(e && e.message || e).slice(0, 120)); return null; });
  if (!r) r = await frame.evaluate(acharCampoPorPosicao, rotulos).catch((e) => { errosQuadro.set(frame, String(e && e.message || e).slice(0, 120)); return null; });
  if (!r) r = await acharCampoPorTexto(frame, rotulos);
  if (!r) return null;
  return { ...r, loc: frame.locator(`[data-robo-campo="${r.marca}"]`).first() };
}

// Retrato da tela para ajustar o passo (rótulos, nomes de campos e botões; sem valores de campos ocultos).
async function retrato(page) {
  const quadros = [];
  for (const f of page.frames()) {
    const d = await f.evaluate(() => {
      const visivel = (el) => !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length);
      const txt = (el) => String((el && (el.innerText || el.value || el.title || el.alt)) || "").trim().replace(/\s+/g, " ").slice(0, 80);
      const campos = [...document.querySelectorAll("input, select, textarea")].filter((e) => e.type !== "hidden" && visivel(e)).slice(0, 120).map((e) => {
        const td = e.closest("td");
        let prev = td && td.previousElementSibling;
        while (prev && !txt(prev)) prev = prev.previousElementSibling;
        return { tag: e.tagName.toLowerCase(), type: e.type || "", name: e.name || "", id: e.id || "", rotulo: prev ? txt(prev) : "", valor: e.type === "password" ? "" : String(e.value || "").slice(0, 40) };
      });
      const botoes = [...document.querySelectorAll("button, input[type=button], input[type=submit], input[type=image], a[onclick], img[onclick], img[title], a[title]")]
        .filter(visivel).slice(0, 120).map((e) => ({ tag: e.tagName.toLowerCase(), name: e.name || "", id: e.id || "", texto: txt(e), title: e.title || e.alt || "" }));
      return { titulo: document.title, campos, botoes, texto: String(document.body ? document.body.innerText : "").replace(/\s+/g, " ").slice(0, 600) };
    }).catch(() => null);
    // Também pelos localizadores (enxergam shadow DOM): quantos campos há e os rótulos que interessam.
    const porLocalizador = { campos: await f.locator("input:visible, textarea:visible, select:visible").count().catch(() => -1) };
    for (const rot of ["Localização", "Inscrição imobiliária", "Unidade", "Empreendimento", "Código"]) {
      const c = await acharCampoPorTexto(f, [rot]).catch(() => null);
      porLocalizador[rot] = c ? c.valor : null;
    }
    if ((d && (d.campos.length || d.botoes.length)) || porLocalizador.campos > 0) quadros.push({ url: f.url().split("?")[0], ...(d || { avaliar: "falhou" }), porLocalizador });
  }
  return { url: page.url().split("?")[0], quadros };
}

async function guardarRetrato(page, motivo) {
  const quando = Date.now();
  const r = await retrato(page).catch(() => null);
  const arq = path.join(cfg.LOGS_DIR, `unidades-tela-${quando}.json`);
  try { fs.writeFileSync(arq, JSON.stringify({ motivo, ...r }, null, 2)); } catch (e) {}
  try { await page.screenshot({ path: arq.replace(/\.json$/, ".png"), fullPage: true }); } catch (e) {}
  return { arquivo: arq, retrato: r };
}

// Avisos (alert/confirm) do Sienge: aceita e guarda o texto. Liga uma vez por página.
function vigiar(page) {
  if (page.__roboAvisos) return page.__roboAvisos;
  const avisos = [];
  page.on("dialog", (d) => {
    avisos.push(d.message().replace(/\s+/g, " ").trim());
    d.accept().catch(() => {});
  });
  // O lápis pode abrir o cadastro numa aba nova: os avisos dela entram na mesma lista.
  page.context().on("page", (nova) => {
    nova.on("dialog", (d) => {
      avisos.push(d.message().replace(/\s+/g, " ").trim());
      d.accept().catch(() => {});
    });
  });
  page.__roboAvisos = avisos;
  return avisos;
}

// Quadro que tem algum campo com um destes rótulos. soNovos: só quadro carregado depois do clique.
async function quadroCom(page, rotulos, ms, soNovos) {
  const fim = Date.now() + ms;
  while (Date.now() < fim) {
    for (const f of page.frames()) {
      if (soNovos && (await f.evaluate(() => !!window.__roboVelho).catch(() => true))) continue;
      const c = await acharCampo(f, rotulos);
      if (c) return { frame: f, campo: c };
    }
    await page.waitForTimeout(500);
  }
  return null;
}

// Clique que não trava em dica (tooltip) do Sienge por cima do botão: tira o mouse, fecha a dica com Escape,
// tenta o clique normal; se algo continuar na frente, clica pelo próprio botão.
async function clicarSeguro(loc) {
  const page = loc.page();
  await page.mouse.move(2, 2).catch(() => {});
  await page.keyboard.press("Escape").catch(() => {});
  try { await loc.click({ timeout: 6000 }); return; } catch (e) {}
  // Algo continua na frente: clica pelo próprio botão (o clique forçado na posição iria para a dica).
  await loc.evaluate((el) => el.click());
}

async function clicarTexto(frame, textos) {
  const marca = await frame.evaluate((lista) => {
    const norm = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
    const visivel = (el) => !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length);
    const alvos = lista.map(norm);
    const el = [...document.querySelectorAll("button, input[type=button], input[type=submit], input[type=image], a, img[title], img[alt], [role=button]")].find((e) => {
      if (!visivel(e)) return false;
      const t = norm(e.value || e.innerText || e.title || e.alt);
      return alvos.some((a) => t === a || t.indexOf(a) === 0);
    });
    if (!el) return "";
    el.dataset.roboBotao = "b" + Math.random().toString(36).slice(2, 9);
    return el.dataset.roboBotao;
  }, textos).catch(() => "");
  if (!marca) {
    // Botão dentro de shadow DOM ou de tela que a busca acima não enxerga: pelo papel de botão.
    for (const t of textos) {
      const b = frame.getByRole("button", { name: regexRotulo(t) }).first();
      if (await b.isVisible().catch(() => false)) {
        await clicarSeguro(b);
        return true;
      }
    }
    return false;
  }
  await frame.evaluate(() => { window.__roboAntes = 1; }).catch(() => {});
  await clicarSeguro(frame.locator(`[data-robo-botao="${marca}"]`).first());
  return true;
}

// Espera o quadro recarregar (ou um aviso do Sienge) depois de um clique.
async function esperarResposta(page, frame, avisos, antes, ms) {
  const fim = Date.now() + (ms || 45000);
  while (Date.now() < fim) {
    await page.waitForTimeout(500);
    if (avisos.length > antes) return;
    const pronto = await frame.evaluate(() => !window.__roboAntes && document.readyState === "complete").catch(() => true);
    if (pronto) return;
  }
}

// Abre Cadastro de Unidades (página 598) e a aba "Consulta de Unidades", onde se filtra empreendimento e unidade.
async function abrirTelaUnidades(page, log, avisos) {
  for (const f of page.frames()) await f.evaluate(() => { window.__roboVelho = 1; }).catch(() => {});
  await irHash(page, PAGINA_CADASTRO);
  let aba = null;
  const fim = Date.now() + 25000;
  while (!aba && Date.now() < fim) {
    for (const f of page.frames()) {
      if (await f.evaluate(() => !!window.__roboVelho).catch(() => true)) continue;
      const tem = await f.evaluate(() => [...document.querySelectorAll("a, span, li, td, div")].some((e) => /^\s*consulta de unidades\s*$/i.test(e.innerText || "") && (e.offsetWidth || e.offsetHeight))).catch(() => false);
      if (tem) { aba = f; break; }
    }
    if (!aba) await page.waitForTimeout(600);
  }
  if (!aba) throw new Error("O Cadastro de Unidades (página 598) não abriu no Sienge ou não mostrou a aba Consulta de Unidades.");
  log("Abrindo a aba Consulta de Unidades");
  for (const f of page.frames()) await f.evaluate(() => { window.__roboVelho = 1; }).catch(() => {});
  const marca = await aba.evaluate(() => {
    const el = [...document.querySelectorAll("a, span, li, td, div")].filter((e) => /^\s*consulta de unidades\s*$/i.test(e.innerText || "") && (e.offsetWidth || e.offsetHeight)).pop();
    el.dataset.roboAba = "a" + Math.random().toString(36).slice(2, 9);
    return el.dataset.roboAba;
  });
  await aba.locator(`[data-robo-aba="${marca}"]`).first().click();
  const achou = await quadroCom(page, ["empreendimento"], 25000, true) || await quadroCom(page, ["empreendimento"], 5000);
  if (!achou) throw new Error("A Consulta de Unidades não abriu (não achei o filtro Empreendimento).");
  return achou;
}

async function preencher(page, campo, valor) {
  await campo.loc.fill(String(valor));
  await campo.loc.press("Tab").catch(() => {});
  await page.waitForTimeout(700);
}

// Cadastro de Unidades é a página 598 do Sienge. O endereço de cada unidade é #/common/page/598/<base64 de parâmetros>.
// O formato exato dos parâmetros é aprendido na primeira unidade aberta pela Consulta de Unidades
// (o palpite montado a partir de um print abriu o cadastro vazio com "Exceção" em 04/12/2026).
const PAGINA_CADASTRO = "#/common/page/598";
function modeloSalvo() {
  const t = lerTelaSalva();
  const m = String((t && t.modelo) || "");
  return /\{E\}/.test(m) && /\{[UC]\}/.test(m) ? m : "";
}
function hashDaUnidade(emp, unidade) {
  const m = modeloSalvo();
  if (!m) return "";
  if (m.indexOf("{C}") !== -1 && !/^\d+$/.test(String(unidade.id || ""))) return "";
  const p = m.split("{U}").join(unidade.nome).split("{C}").join(String(unidade.id || "")).split("{E}").join(emp.id);
  return PAGINA_CADASTRO + "/" + Buffer.from(p, "utf8").toString("base64");
}
// Depois de abrir a unidade pela consulta: guarda o formato do endereço trocando unidade e empreendimento por {U} e {E}.
function aprenderModelo(page, emp, unidade, log) {
  const url = page.url();
  const i = url.indexOf(PAGINA_CADASTRO + "/");
  if (i < 0) return;
  let txt = "";
  try { txt = Buffer.from(decodeURIComponent(url.slice(i + PAGINA_CADASTRO.length + 1).split(/[?#]/)[0]), "base64").toString("utf8"); } catch (e) { return; }
  const esc = (x) => String(x).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const reU = new RegExp("=" + esc(unidade.nome) + "(?=&|$)");
  const reE = new RegExp("=" + esc(emp.id) + "(?=&|$)");
  const reC = /^\d+$/.test(String(unidade.id || "")) ? new RegExp("=" + esc(unidade.id) + "(?=&|$)") : null;
  if (!reE.test(txt) || !(reU.test(txt) || (reC && reC.test(txt)))) {
    log("Não consegui aprender o endereço da unidade (cada unidade vai pela Consulta, mais devagar).");
    return;
  }
  let modelo = txt.replace(reE, "={E}");
  if (reU.test(modelo)) modelo = modelo.replace(reU, "={U}");
  if (reC && reC.test(modelo)) modelo = modelo.replace(reC, "={C}");
  salvarTela({ hash: PAGINA_CADASTRO, modelo, gravadoEm: new Date().toISOString() });
  log("Endereço das unidades aprendido: " + modelo);
}

// Quadro do cadastro já com a unidade e o empreendimento certos (não aceita a tela da unidade anterior).
// Marca a tela atual como antiga: a janela (telas em quadro próprio) e cada campo (o Sienge novo troca a
// tela dentro do mesmo quadro, sem recarregar a janela).
async function marcarVelhos(page) {
  for (const f of page.frames()) {
    await f.evaluate(() => {
      window.__roboVelho = 1;
      document.querySelectorAll("input, textarea, select").forEach((e) => { e.dataset.roboVelho = "1"; });
    }).catch(() => {});
  }
}

let ultimoDiagnostico = "";
let retratoLapis = null;
async function quadroDaUnidade(page, emp, unidade, ms) {
  const fim = Date.now() + ms;
  while (Date.now() < fim) {
    const diag = [];
    // Todas as abas do navegador do robô: o lápis pode abrir o cadastro numa aba nova.
    const quadros = [];
    for (const pg of page.context().pages()) for (const f of pg.frames()) quadros.push(f);
    for (const f of quadros) {
      const insc = await acharCampo(f, ["inscricao imobiliaria", "inscrição imobiliária"]);
      if (!insc) continue;
      const un = await acharCampo(f, ["unidade"]);
      const em = await acharCampo(f, ["empreendimento"]);
      const cod = await acharCampo(f, ["codigo", "código"]);
      const excecao = await f.evaluate(() => /exce[cç][aã]o|ocorreram erros/i.test(String(document.body ? document.body.innerText : "").slice(0, 3000))).catch(() => false);
      diag.push(`inscrição${insc.velho ? " (tela antiga)" : ""}; unidade="${un ? un.valor : "?"}"; empreendimento="${em ? em.valor : "?"}"; código="${cod ? cod.valor : "?"}"${excecao ? "; Exceção na tela" : ""}`);
      if (insc.velho || excecao) continue;
      // Só a unidade certa: o nome da unidade e o empreendimento, ou o código do Sienge, iguais aos pedidos.
      const nomeOk = un && mesmo(un.valor, unidade.nome);
      const empOk = em && mesmo(em.valor, emp.id);
      const codOk = cod && unidade.id && String(cod.valor).trim() === String(unidade.id).trim();
      if ((nomeOk && empOk) || (codOk && (nomeOk || !un))) {
        if (f.page() !== page) await f.page().bringToFront().catch(() => {});
        return f;
      }
    }
    if (!diag.length) {
      // Nada achado: diz que abas e quadros existem e quantos campos cada um tem (sem valores).
      const abas = [];
      for (const pg of page.context().pages()) {
        const partes = [];
        for (const f of pg.frames()) {
          const n = await f.locator("input:visible, textarea:visible").count().catch(() => -1);
          const u = f.url().replace(/^https?:\/\/[^/]+/, "").split("?")[0].slice(0, 70);
          let extra = "";
          if (n > 5) {
            const rots = await f.evaluate(rotulosDoQuadro).catch((e) => ["(erro: " + String(e && e.message || e).slice(0, 80) + ")"]);
            extra = ` (rótulos: ${rots.join(" / ")})`;
            if (errosQuadro.get(f)) extra += ` (erro ao ler: ${errosQuadro.get(f)})`;
          }
          partes.push(`${u || "(vazio)"}: ${n} campos${extra}`);
        }
        abas.push(partes.join(", "));
      }
      ultimoDiagnostico = `nenhum quadro com o campo Inscrição imobiliária; ${abas.length} aba(s): ` + abas.map((a, i) => `[${i + 1}] ${a}`).join(" ");
    } else ultimoDiagnostico = diag.join(" | ");
    await page.waitForTimeout(600);
  }
  return null;
}

// Troca só o hash, como o robô de pagamentos (recarregar o Sienge inteiro derruba o acesso).
async function irHash(page, h) {
  if (page.url().indexOf(h) !== -1 && page.url().split("#")[1] === h.slice(1)) {
    await page.evaluate(() => { window.location.hash = "#/common/home"; }).catch(() => {});
    await page.waitForTimeout(1500);
  }
  await page.evaluate((x) => { window.location.hash = x; }, h);
}

async function abrirDireto(page, emp, unidade, log) {
  const h = hashDaUnidade(emp, unidade);
  if (!h) return null;
  await marcarVelhos(page);
  await irHash(page, h);
  const f = await quadroDaUnidade(page, emp, unidade, 25000);
  if (!f) log(`${unidade.nome}: não abriu pelo endereço aprendido (${ultimoDiagnostico}); indo pela Consulta de Unidades`);
  return f;
}

// Consulta de Unidades nova do Sienge (visto em 04/12/2026): #/comercial/gestao-de-unidades/unidades.
// Caixas de escolha "Empreendimento" e "Unidade" (digita e escolhe a opção), CONSULTAR, e o lápis da linha
// abre o Cadastro (página 598) da unidade.
const TELA_CONSULTA = "#/comercial/gestao-de-unidades/unidades";

// Digita numa caixa de escolha do Sienge e clica na opção que passa no teste. Tenta cada texto da lista
// (ex.: o código da unidade e depois o nome). Se nenhuma servir, o erro mostra as opções vistas.
async function escolherOpcao(page, frame, rotulo, digitaveis, testeOpcao) {
  const campo = frame.getByLabel(rotulo, { exact: true }).first();
  await campo.waitFor({ state: "visible", timeout: 20000 });
  let vistas = [];
  for (const digitar of digitaveis.filter(Boolean)) {
    await campo.click();
    await campo.press("Control+A").catch(() => {});
    await campo.press("Backspace").catch(() => {});
    await campo.pressSequentially(String(digitar), { delay: 80 });
    const fim = Date.now() + 12000;
    while (Date.now() < fim) {
      await page.waitForTimeout(800);
      const ops = frame.getByRole("option");
      const n = Math.min(await ops.count().catch(() => 0), 200);
      const textos = [];
      for (let i = 0; i < n; i++) {
        const t = String(await ops.nth(i).innerText().catch(() => "")).replace(/\s+/g, " ").trim();
        textos.push(t);
        if (testeOpcao(t)) {
          // Clica pelo texto (a lista muda enquanto digita: pela posição podia pegar outra unidade) e confere.
          await frame.getByRole("option", { name: t, exact: true }).first().click().catch(() => ops.nth(i).click());
          await page.waitForTimeout(700);
          const v = String(await campo.inputValue().catch(() => "")).replace(/\s+/g, " ").trim();
          if (v && !testeOpcao(v)) {
            // Escolheu outra: limpa e digita de novo.
            await campo.click();
            await campo.press("Control+A").catch(() => {});
            await campo.press("Backspace").catch(() => {});
            await campo.pressSequentially(String(digitar), { delay: 80 });
            break;
          }
          return t;
        }
      }
      if (textos.length) vistas = textos;
    }
  }
  throw new Error(`Na Consulta de Unidades, "${rotulo}" não ofereceu ${digitaveis.filter(Boolean).join(" / ")}` + (vistas.length ? ` (opções vistas: ${vistas.slice(0, 6).join("; ")})` : " (nenhuma opção apareceu)") + ".");
}

async function abrirPelaConsultaNova(page, emp, unidade, log) {
  await irHash(page, TELA_CONSULTA);
  log("Abrindo a Consulta de Unidades");
  let frame = null;
  const fim = Date.now() + 25000;
  while (!frame && Date.now() < fim) {
    for (const f of page.frames()) {
      if (await f.getByLabel("Empreendimento", { exact: true }).first().isVisible().catch(() => false)) { frame = f; break; }
    }
    if (!frame) await page.waitForTimeout(700);
  }
  if (!frame) throw new Error("A Consulta de Unidades do Sienge não abriu (não achei o filtro Empreendimento).");
  await escolherOpcao(page, frame, "Empreendimento", [emp.id], (t) => t.indexOf(emp.id + " ") === 0 || t.indexOf(emp.id + "-") === 0);
  await page.waitForTimeout(1000);
  // Opções da Unidade vêm como "4540 - 01-01" (código Sienge + nome): digita o código e confere o nome.
  const codigo = /^\d+$/.test(String(unidade.id || "")) ? String(unidade.id) : "";
  await escolherOpcao(page, frame, "Unidade", [codigo, unidade.nome], (t) => {
    const m = t.match(/^(\d+)\s*-\s*(.+)$/);
    if (!m) return mesmo(t, unidade.nome);
    return mesmo(m[2], unidade.nome) && (!codigo || m[1] === codigo);
  });
  await clicarSeguro(frame.getByRole("button", { name: /consultar/i }).first());
  // Linha com a unidade (tabela do Sienge usa role=row e role=gridcell). Clica no lápis da coluna Ações,
  // nunca na lixeira: marca o botão certo dentro da página.
  const fimL = Date.now() + 30000;
  let marca = null;
  while (!marca && Date.now() < fimL) {
    await page.waitForTimeout(800);
    marca = await frame.evaluate((nome) => {
      const norm = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
      const quer = norm(nome);
      const linhas = [...document.querySelectorAll('[role="row"], tr')];
      const linha = linhas.find((r) => [...r.querySelectorAll('[role="gridcell"], [role="cell"], td')].some((c) => norm(c.innerText) === quer));
      if (!linha) return null;
      const botoes = [...linha.querySelectorAll('button, [role="button"], a')].filter((b) => b.offsetWidth || b.offsetHeight);
      const texto = (b) => [b.getAttribute("aria-label"), b.title, b.getAttribute("data-testid"), b.innerText, ...[...b.querySelectorAll("svg, [data-testid], title")].map((x) => (x.getAttribute && (x.getAttribute("data-testid") || x.getAttribute("aria-label"))) || x.textContent)].join(" ").toLowerCase();
      const perigo = (b) => /exclu|delet|remov|lixeira|trash/.test(texto(b));
      let alvo = botoes.find((b) => /edit|alter|lapis|pencil|create/.test(texto(b)) && !perigo(b));
      if (!alvo) {
        const seguros = botoes.filter((b) => !perigo(b));
        // Ações = [lápis, lixeira]: o lápis é o botão antes da lixeira.
        const lix = botoes.findIndex(perigo);
        alvo = lix > 0 ? botoes[lix - 1] : (botoes.length >= 2 ? botoes[botoes.length - 2] : seguros[0]);
        if (alvo && perigo(alvo)) alvo = null;
      }
      if (!alvo) return { semBotao: true };
      alvo.setAttribute("data-robo-lapis", "1");
      return { ok: true };
    }, unidade.nome).catch(() => null);
    if (marca && marca.semBotao) throw new Error(`Achei a unidade ${unidade.nome} na consulta, mas não o lápis de editar.`);
  }
  if (!marca) throw new Error(`A unidade ${unidade.nome} não apareceu na Consulta de Unidades.`);
  await marcarVelhos(page);
  await frame.locator('[data-robo-lapis="1"]').first().click();
  const f = await quadroDaUnidade(page, emp, unidade, 30000);
  if (!f) {
    retratoLapis = retratoLapis || (await guardarRetrato(page, `lápis de ${unidade.nome}: ${ultimoDiagnostico}`));
    throw new Error(`Cliquei no lápis da unidade ${unidade.nome}, mas não reconheci o cadastro dela (o que vi: ${ultimoDiagnostico}).`);
  }
  return f;
}

async function abrirUnidade(page, emp, unidade, log, avisos) {
  const direto = await abrirDireto(page, emp, unidade, log);
  if (direto) return direto;
  let f;
  try {
    f = await abrirPelaConsultaNova(page, emp, unidade, log);
  } catch (e) {
    log(`${unidade.nome}: ${e.message} Tentando pela aba antiga.`);
    f = await abrirPelaLista(page, emp, unidade, log, avisos);
  }
  aprenderModelo(page, emp, unidade, log);
  return f;
}

// Na lista: filtra o empreendimento e a unidade e abre a edição da unidade.
async function abrirPelaLista(page, emp, unidade, log, avisos) {
  const tela = await abrirTelaUnidades(page, log, avisos);
  const frame = tela.frame;
  await preencher(page, tela.campo, emp.id);
  // Campos de busca com descrição: espera o Sienge trazer o nome do empreendimento.
  await page.waitForTimeout(1200);
  const campoUnid = await acharCampo(frame, ["unidade", "nome da unidade", "identificacao", "identificação"]);
  if (campoUnid && !campoUnid.soLeitura) await preencher(page, campoUnid, unidade.nome);
  const antes = avisos.length;
  if (!(await clicarTexto(frame, ["consultar", "pesquisar", "filtrar", "buscar"]))) throw new Error("Não achei o botão Consultar na tela de unidades.");
  await esperarResposta(page, frame, avisos, antes, 45000);
  if (avisos.length > antes) throw new Error("O Sienge avisou: " + avisos.slice(antes).join(" | "));

  // Linha da unidade: célula com o nome exato; clica no ícone de alterar da linha (ou no próprio nome).
  const alvo = async () => {
    for (const f of page.frames()) {
      const marca = await f.evaluate((nome) => {
        const norm = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
        const visivel = (el) => !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length);
        const quer = norm(nome);
        const linha = [...document.querySelectorAll("tr")].filter(visivel).find((tr) => [...tr.cells].some((td) => norm(td.innerText) === quer));
        if (!linha) return "";
        const editar = [...linha.querySelectorAll("img, a, button, input[type=image], [onclick]")].filter(visivel).find((e) => /alter|edit/i.test(String(e.title || e.alt || e.innerText || e.getAttribute("onclick") || e.src || "")));
        const el = editar || [...linha.querySelectorAll("a, [onclick]")].filter(visivel)[0] || [...linha.cells].find((td) => norm(td.innerText) === quer);
        el.dataset.roboLinha = "l" + Math.random().toString(36).slice(2, 9);
        return { marca: el.dataset.roboLinha, editar: !!editar };
      }, unidade.nome).catch(() => "");
      if (marca) return { f, ...marca };
    }
    return null;
  };
  let achou = null;
  const fim = Date.now() + 15000;
  while (!achou && Date.now() < fim) {
    achou = await alvo();
    if (!achou) await page.waitForTimeout(700);
  }
  if (!achou) throw new Error(`A unidade ${unidade.nome} não apareceu na consulta do Sienge.`);
  const el = achou.f.locator(`[data-robo-linha="${achou.marca}"]`).first();
  for (const f of page.frames()) await f.evaluate(() => { window.__roboVelho = 1; }).catch(() => {});
  if (achou.editar) await el.click();
  else await el.dblclick().catch(() => el.click());
  // Edição em página nova (quadro recarregado); se abrir na mesma página, aceita o quadro que tiver Localização.
  const edicao = await quadroDaUnidade(page, emp, unidade, 25000);
  if (!edicao) throw new Error(`Cliquei na unidade ${unidade.nome} na consulta, mas o cadastro dela não abriu.`);
  return edicao;
}

async function voltarParaLista(page) {
  // Fecha abas extras que o lápis tenha aberto, para a próxima unidade começar limpa.
  for (const pg of page.context().pages()) {
    if (pg !== page) await pg.close().catch(() => {});
  }
  await page.bringToFront().catch(() => {});
  await page.waitForTimeout(400);
}

/**
 * dados: { empreendimento: { id, nome }, unidades: [{ id, nome }], gravar: bool }
 * aoAndar(item) recebe cada resultado: { id, nome, status, localizacao, inscricaoAntes, inscricaoDepois, erro }
 * status: alterada | ja_estava | conflito | sem_localizacao | lida (só leitura) | erro
 */
async function copiarInscricoes(ctx, page, email, dados, log, aoAndar, deveParar, aviso, opcoes) {
  const emp = dados.empreendimento || {};
  const gravar = !!dados.gravar;
  if (!(opcoes && opcoes.sessaoPronta)) {
    log(`Entrando no Sienge como ${email}`);
    await sessao.entrarComo(ctx, page, email, log);
  }
  const avisos = vigiar(page);
  const resultados = [];
  retratoLapis = null;
  let retratoErro = null;
  let errosSeguidos = 0;
  for (let i = 0; i < dados.unidades.length; i++) {
    if (deveParar()) { log("Parado a pedido do Integra"); break; }
    const u = dados.unidades[i];
    const item = { id: u.id, nome: u.nome, status: "", localizacao: "", inscricaoAntes: "", inscricaoDepois: "", erro: "" };
    aviso(`Unidade ${u.nome} (${i + 1} de ${dados.unidades.length})`);
    try {
      const frame = await abrirUnidade(page, emp, u, log, avisos);
      const loc = await acharCampo(frame, ["localizacao", "localização"]);
      const insc = await acharCampo(frame, ["inscricao imobiliaria", "inscrição imobiliária"]);
      if (!loc) throw new Error("Não achei o campo Localização na unidade.");
      if (!insc) throw new Error("Não achei o campo Inscrição imobiliária na unidade.");
      item.localizacao = loc.valor.trim();
      item.inscricaoAntes = insc.valor.trim();
      if (!item.localizacao) item.status = "sem_localizacao";
      else if (item.inscricaoAntes && mesmo(item.inscricaoAntes, item.localizacao)) item.status = "ja_estava";
      else if (item.inscricaoAntes) item.status = "conflito";
      else if (!gravar) item.status = "lida";
      else if (insc.soLeitura) throw new Error("O campo Inscrição imobiliária está bloqueado para edição.");
      else {
        await insc.loc.fill(item.localizacao);
        await insc.loc.press("Tab").catch(() => {});
        const antes = avisos.length;
        await marcarVelhos(page);
        if (!(await clicarTexto(frame, ["salvar", "gravar", "confirmar"]))) throw new Error("Não achei o botão Salvar na unidade.");
        await esperarResposta(page, frame, avisos, antes, 60000);
        const novos = avisos.slice(antes).join(" | ");
        const texto = await frame.evaluate(() => String(document.body ? document.body.innerText : "")).catch(() => "");
        if (novos && !/sucesso/i.test(novos) && /erro|nao|não|inválid|invalid|obrigat/i.test(novos)) throw new Error("O Sienge avisou: " + novos);
        if (/erro ao|não foi possível|nao foi possivel/i.test(texto) && !/sucesso/i.test(texto)) throw new Error("O Sienge não confirmou a gravação: " + texto.replace(/\s+/g, " ").slice(0, 200));
        // Confere: a tela que o Sienge devolve depois de salvar (ou a unidade aberta de novo) com a inscrição gravada.
        const conf = (await quadroDaUnidade(page, emp, u, 15000)) || (await abrirUnidade(page, emp, u, log, avisos));
        const depois = await acharCampo(conf, ["inscricao imobiliaria", "inscrição imobiliária"]);
        const gravado = depois ? depois.valor.trim() : "";
        if (!mesmo(gravado, item.localizacao)) throw new Error(`Salvei, mas ao abrir de novo a Inscrição imobiliária está "${gravado}". ` + (novos ? "Aviso do Sienge: " + novos : ""));
        item.inscricaoDepois = gravado;
        item.status = "alterada";
        log(`${u.nome}: Inscrição imobiliária = ${item.localizacao}`);
      }
      errosSeguidos = 0;
    } catch (e) {
      item.status = "erro";
      item.erro = e.message;
      log(`${u.nome}: ERRO ${e.message}`);
      if (!retratoErro) retratoErro = retratoLapis || (await guardarRetrato(page, `${u.nome}: ${e.message}`));
      errosSeguidos += 1;
    }
    resultados.push(item);
    aoAndar(item);
    await voltarParaLista(page);
    if (errosSeguidos >= 3) {
      log("Três erros seguidos; parando para ajustar o passo");
      break;
    }
  }
  return { resultados, retrato: retratoErro };
}

module.exports = { PRONTO: true, VERSAO: 14, copiarInscricoes, retrato, guardarRetrato, clicarSeguro };
