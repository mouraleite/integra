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
      const l = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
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
  for (const el of campos) {
    if (rotuloDe(el).some(bate)) {
      if (!el.dataset.roboCampo) el.dataset.roboCampo = "c" + Math.random().toString(36).slice(2, 9);
      return { marca: el.dataset.roboCampo, valor: String(el.value || ""), soLeitura: !!(el.readOnly || el.disabled) };
    }
  }
  return null;
}

async function acharCampo(frame, rotulos) {
  const r = await frame.evaluate(acharCampoNoQuadro, rotulos).catch(() => null);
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
    if (d && (d.campos.length || d.botoes.length)) quadros.push({ url: f.url().split("?")[0], ...d });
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
  if (!marca) return false;
  await frame.evaluate(() => { window.__roboAntes = 1; }).catch(() => {});
  await frame.locator(`[data-robo-botao="${marca}"]`).first().click();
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

// Abre a tela de unidades: pelo endereço guardado ou pedindo para a pessoa abrir pelo menu na janela do robô.
async function abrirTelaUnidades(page, log, aviso) {
  const salva = lerTelaSalva();
  if (salva) {
    await page.evaluate((h) => { window.location.hash = "#/"; setTimeout(() => { window.location.hash = h; }, 300); }, salva.hash);
    const achou = await quadroCom(page, ["empreendimento", "unidade"], 25000);
    if (achou) return achou;
    log("O endereço guardado da tela de unidades não abriu; pedindo para abrir pelo menu");
  }
  aviso("Abra no Sienge (janela do robô): Comercial > Gestão de Unidades > Unidades > Cadastro de Unidades. O robô continua sozinho quando a tela abrir.");
  await page.bringToFront().catch(() => {});
  const fim = Date.now() + 5 * 60000;
  while (Date.now() < fim) {
    for (const f of page.frames()) {
      if (!/unidade/i.test(f.url()) && !/unidade/i.test(await f.title().catch(() => ""))) continue;
      const c = await acharCampo(f, ["empreendimento"]);
      if (c) {
        const url = page.url();
        const hash = url.includes("#") ? url.slice(url.indexOf("#")) : "";
        if (/^#\//.test(hash)) salvarTela({ hash, quadro: f.url().split("?")[0], gravadoEm: new Date().toISOString() });
        log("Tela de unidades encontrada" + (hash ? " (" + hash + ")" : ""));
        return { frame: f, campo: c };
      }
    }
    await page.waitForTimeout(1000);
  }
  throw new Error("A tela Cadastro de Unidades não foi aberta na janela do robô em 5 minutos.");
}

async function preencher(page, campo, valor) {
  await campo.loc.fill(String(valor));
  await campo.loc.press("Tab").catch(() => {});
  await page.waitForTimeout(700);
}

// Cadastro de Unidades > Cadastro abre direto pelo endereço (visto em 04/12/2026):
// #/common/page/598/<base64 de "entity.unidadePK.nuUnidade=01-01&entity.unidadePK.cdEmpreendimento=10100">
const PAGINA_CADASTRO = "#/common/page/598/";
function hashDaUnidade(emp, unidade) {
  const p = "entity.unidadePK.nuUnidade=" + encodeURIComponent(unidade.nome) + "&entity.unidadePK.cdEmpreendimento=" + encodeURIComponent(emp.id);
  return PAGINA_CADASTRO + Buffer.from(p, "utf8").toString("base64");
}

// Quadro do cadastro já com a unidade e o empreendimento certos (não aceita a tela da unidade anterior).
async function quadroDaUnidade(page, emp, unidade, ms) {
  const fim = Date.now() + ms;
  while (Date.now() < fim) {
    for (const f of page.frames()) {
      if (await f.evaluate(() => !!window.__roboVelho).catch(() => true)) continue;
      const insc = await acharCampo(f, ["inscricao imobiliaria", "inscrição imobiliária"]);
      if (!insc) continue;
      const un = await acharCampo(f, ["unidade"]);
      const em = await acharCampo(f, ["empreendimento"]);
      if (un && mesmo(un.valor, unidade.nome) && (!em || mesmo(em.valor, emp.id))) return f;
    }
    await page.waitForTimeout(600);
  }
  return null;
}

// Troca só o hash, como o robô de pagamentos (recarregar o Sienge inteiro derruba o acesso).
// Se o hash já é o da unidade (reabrir para conferir), passa antes pela página inicial.
async function abrirDireto(page, emp, unidade, log) {
  for (const f of page.frames()) await f.evaluate(() => { window.__roboVelho = 1; }).catch(() => {});
  const h = hashDaUnidade(emp, unidade);
  for (let tentativa = 1; tentativa <= 2; tentativa++) {
    const atual = page.url();
    if (atual.indexOf(h) !== -1) {
      await page.evaluate(() => { window.location.hash = "#/common/home"; }).catch(() => {});
      await page.waitForTimeout(1500);
    }
    await page.evaluate((x) => { window.location.hash = x; }, h);
    const f = await quadroDaUnidade(page, emp, unidade, 25000);
    if (f) return f;
    log(`${unidade.nome}: a tela da unidade não abriu (tentativa ${tentativa}); endereço atual ${page.url().split("#")[1] || "(sem rota)"}`);
  }
  return null;
}

async function abrirUnidade(page, emp, unidade, log) {
  const direto = await abrirDireto(page, emp, unidade, log);
  if (direto) return direto;
  throw new Error(`A unidade ${unidade.nome} do empreendimento ${emp.id} não abriu no Cadastro de Unidades do Sienge (confira se o nome da unidade é igual ao do Sienge e se o usuário tem acesso à tela).`);
}

// Na lista: filtra o empreendimento e a unidade e abre a edição da unidade.
async function abrirPelaLista(page, emp, unidade, log, avisos) {
  const tela = await abrirTelaUnidades(page, log, log);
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
  const edicao = (await quadroCom(page, ["inscricao imobiliaria", "inscrição imobiliária", "inscricao municipal"], 15000, true))
    || (await quadroCom(page, ["localizacao", "localização"], 10000));
  if (!edicao) throw new Error("A edição da unidade não abriu (não achei o campo Inscrição imobiliária).");
  return edicao.frame;
}

async function voltarParaLista(page) {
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
  let retratoErro = null;
  let errosSeguidos = 0;
  for (let i = 0; i < dados.unidades.length; i++) {
    if (deveParar()) { log("Parado a pedido do Integra"); break; }
    const u = dados.unidades[i];
    const item = { id: u.id, nome: u.nome, status: "", localizacao: "", inscricaoAntes: "", inscricaoDepois: "", erro: "" };
    aviso(`Unidade ${u.nome} (${i + 1} de ${dados.unidades.length})`);
    try {
      const frame = await abrirUnidade(page, emp, u, log);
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
        for (const f of page.frames()) await f.evaluate(() => { window.__roboVelho = 1; }).catch(() => {});
        if (!(await clicarTexto(frame, ["salvar", "gravar", "confirmar"]))) throw new Error("Não achei o botão Salvar na unidade.");
        await esperarResposta(page, frame, avisos, antes, 60000);
        const novos = avisos.slice(antes).join(" | ");
        const texto = await frame.evaluate(() => String(document.body ? document.body.innerText : "")).catch(() => "");
        if (novos && !/sucesso/i.test(novos) && /erro|nao|não|inválid|invalid|obrigat/i.test(novos)) throw new Error("O Sienge avisou: " + novos);
        if (/erro ao|não foi possível|nao foi possivel/i.test(texto) && !/sucesso/i.test(texto)) throw new Error("O Sienge não confirmou a gravação: " + texto.replace(/\s+/g, " ").slice(0, 200));
        // Confere: a tela que o Sienge devolve depois de salvar (ou a unidade aberta de novo) com a inscrição gravada.
        const conf = (await quadroDaUnidade(page, emp, u, 15000)) || (await abrirUnidade(page, emp, u, log));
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
      if (!retratoErro) retratoErro = await guardarRetrato(page, `${u.nome}: ${e.message}`);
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

module.exports = { PRONTO: true, VERSAO: 3, copiarInscricoes, retrato, guardarRetrato };
