// Gravação do processo feito à mão no Sienge (05/12/2026): "Gravar como fazer" no Integra.
// Abre o navegador do robô com o perfil da pessoa (já logado), grava o vídeo da janela e anota cada passo
// (clique, campo preenchido, Ctrl+C, Ctrl+V, Enter/Tab) com o quadro, o rótulo ao lado do campo e o valor.
// Campo de senha nunca tem o valor anotado. Ao fechar a janela, salva o JSON e o vídeo em gravacoes/.

const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");
const cfg = require("./config");
const sessao = require("./sessao");

const TELA_CONSULTA = "#/comercial/gestao-de-unidades/unidades";
const MAX_PASSOS = 800;

// Roda dentro de cada tela e quadro do Sienge. Só laços simples (telas antigas trocam métodos de Array).
function gravadorNaPagina() {
  if (window.__roboGravando) return;
  window.__roboGravando = true;
  var enviar = function (ev) { try { window.__roboGravar(ev); } catch (e) {} };
  var limpo = function (s, n) { return String(s == null ? "" : s).replace(/\s+/g, " ").replace(/^\s+|\s+$/g, "").slice(0, n || 80); };
  var ehCampo = function (el) { return el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName); };
  var senha = function (el) { return el && String(el.type || "").toLowerCase() === "password"; };
  var rotuloDe = function (el) {
    if (!el) return "";
    try {
      if (el.id) {
        var ls = document.getElementsByTagName("label");
        for (var i = 0; i < ls.length; i++) if (ls[i].htmlFor === el.id) return limpo(ls[i].innerText || ls[i].textContent);
      }
    } catch (e) {}
    if (el.getAttribute && el.getAttribute("aria-label")) return limpo(el.getAttribute("aria-label"));
    var td = el.parentElement;
    while (td && td.tagName !== "TD" && td.tagName !== "BODY") td = td.parentElement;
    if (td && td.tagName === "TD") {
      var p = td.previousElementSibling;
      while (p && !limpo(p.innerText || p.textContent)) p = p.previousElementSibling;
      if (p) return limpo(p.innerText || p.textContent);
    }
    var lab = el.parentElement;
    for (var k = 0; lab && k < 3; k++, lab = lab.parentElement) {
      if (lab.tagName === "LABEL") return limpo(lab.innerText || lab.textContent);
    }
    return limpo(el.placeholder || el.title || "");
  };
  var caminho = function (el) {
    var partes = [];
    for (var i = 0; el && el.nodeType === 1 && i < 6; i++, el = el.parentElement) {
      var p = el.tagName.toLowerCase();
      if (el.id) { partes.unshift(p + "#" + el.id); break; }
      if (el.getAttribute("name")) p += '[name="' + el.getAttribute("name") + '"]';
      partes.unshift(p);
    }
    return partes.join(" > ");
  };
  var descrever = function (el) {
    if (!el || el.nodeType !== 1) return {};
    var r = el.getBoundingClientRect();
    return {
      tag: el.tagName.toLowerCase(), id: el.id || "", name: el.getAttribute("name") || "", type: el.type || "",
      role: el.getAttribute("role") || "", ariaLabel: el.getAttribute("aria-label") || "", title: el.title || "",
      texto: ehCampo(el) ? "" : limpo(el.innerText || el.textContent || el.value, 60),
      rotulo: ehCampo(el) ? rotuloDe(el) : "",
      valor: ehCampo(el) && !senha(el) ? limpo(el.value, 120) : "",
      caminho: caminho(el),
      onde: { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) }
    };
  };
  var alvoClique = function (el) {
    var x = el;
    for (var i = 0; x && i < 6; i++, x = x.parentElement) {
      if (/^(BUTTON|A|INPUT|SELECT|TEXTAREA|OPTION|LI|TD|IMG|LABEL)$/.test(x.tagName) || (x.getAttribute && /button|option|tab|menuitem|gridcell/.test(x.getAttribute("role") || ""))) return x;
    }
    return el;
  };
  var retratoEnviado = false;
  var retrato = function () {
    var campos = [];
    var lista = document.querySelectorAll("input, textarea, select");
    for (var j = 0; j < lista.length && campos.length < 80; j++) {
      var c = lista[j];
      var tp = String(c.type || "").toLowerCase();
      if (tp === "hidden") continue;
      if (!(c.offsetWidth || c.offsetHeight)) continue;
      campos.push({ tag: c.tagName.toLowerCase(), type: tp, id: c.id || "", name: c.getAttribute("name") || "", rotulo: rotuloDe(c), valor: senha(c) ? "" : limpo(c.value, 60), soLeitura: !!(c.readOnly || c.disabled) });
    }
    return campos;
  };
  var onde = function () { return location.pathname + location.hash; };
  document.addEventListener("click", function (e) {
    enviar({ acao: "clique", tela: onde(), alvo: descrever(alvoClique(e.target)) });
  }, true);
  document.addEventListener("focusin", function (e) {
    if (!ehCampo(e.target)) return;
    var ev = { acao: "entrou no campo", tela: onde(), alvo: descrever(e.target) };
    if (!retratoEnviado) { retratoEnviado = true; ev.campos = retrato(); }
    enviar(ev);
  }, true);
  document.addEventListener("change", function (e) {
    if (!ehCampo(e.target)) return;
    enviar({ acao: "mudou o campo", tela: onde(), alvo: descrever(e.target) });
  }, true);
  document.addEventListener("copy", function (e) {
    var t = "";
    try {
      var el = e.target && ehCampo(e.target) ? e.target : document.activeElement;
      if (ehCampo(el) && !senha(el) && el.selectionStart != null) t = String(el.value).slice(el.selectionStart, el.selectionEnd);
      if (!t && window.getSelection) t = String(window.getSelection());
    } catch (x) {}
    enviar({ acao: "copiou (Ctrl+C)", tela: onde(), texto: limpo(t, 120), alvo: descrever(document.activeElement) });
  }, true);
  document.addEventListener("paste", function (e) {
    var t = "";
    try { t = e.clipboardData ? e.clipboardData.getData("text") : ""; } catch (x) {}
    enviar({ acao: "colou (Ctrl+V)", tela: onde(), texto: senha(e.target) ? "" : limpo(t, 120), alvo: descrever(e.target) });
  }, true);
  document.addEventListener("keydown", function (e) {
    var k = e.key;
    if (k === "Enter" || k === "Tab" || k === "Escape" || ((e.ctrlKey || e.metaKey) && /^[acvxz]$/i.test(k))) {
      enviar({ acao: "tecla " + ((e.ctrlKey || e.metaKey) ? "Ctrl+" + k.toUpperCase() : k), tela: onde(), alvo: descrever(e.target) });
    }
  }, true);
  if (window.top === window) {
    var faixa = function () {
      if (!document.body || document.getElementById("robo-faixa-gravando")) return;
      var d = document.createElement("div");
      d.id = "robo-faixa-gravando";
      d.textContent = "GRAVANDO: faça o processo normalmente (copiar a Localização e colar na Inscrição imobiliária, depois Salvar). Ao terminar, feche esta janela.";
      d.setAttribute("style", "position:fixed;left:50%;top:6px;transform:translateX(-50%);z-index:2147483647;background:#dc2626;color:#fff;font:bold 13px Arial,sans-serif;padding:6px 14px;border-radius:20px;pointer-events:none;box-shadow:0 2px 8px rgba(0,0,0,.3)");
      document.body.appendChild(d);
    };
    if (document.body) faixa(); else document.addEventListener("DOMContentLoaded", faixa);
  }
}

/**
 * Abre a gravação. Devolve o estado (objeto vivo): { aberta, passos, inicio, arquivo, video, erro }.
 * aoFechar() é chamado quando a pessoa fecha a janela e tudo foi salvo.
 */
async function iniciar(email, log, aoFechar) {
  fs.mkdirSync(cfg.GRAVACOES_DIR, { recursive: true });
  const dois = (n) => String(n).padStart(2, "0");
  const d = new Date();
  const base = `unidades-${d.getFullYear()}${dois(d.getMonth() + 1)}${dois(d.getDate())}-${dois(d.getHours())}${dois(d.getMinutes())}${dois(d.getSeconds())}`;
  const estado = { aberta: true, ligado: false, passos: [], inicio: d.toISOString(), email, arquivo: path.join(cfg.GRAVACOES_DIR, base + ".json"), video: "", erro: "" };
  const opcoes = { channel: cfg.CANAL, headless: false, viewport: { width: 1600, height: 900 } };
  let ctx;
  try {
    ctx = await chromium.launchPersistentContext(cfg.perfilDoUsuario(email), { ...opcoes, recordVideo: { dir: cfg.GRAVACOES_DIR, size: { width: 1600, height: 900 } } });
  } catch (e) {
    // Sem o gravador de vídeo (ffmpeg) neste computador: grava só os passos, que é o que o ajuste do robô usa.
    if (!/ffmpeg/i.test(String(e && e.message))) throw e;
    log("Vídeo indisponível neste computador (falta o ffmpeg); gravando só os passos.");
    estado.semVideo = true;
    ctx = await chromium.launchPersistentContext(cfg.perfilDoUsuario(email), opcoes);
  }
  let n = 0;
  await ctx.exposeBinding("__roboGravar", (fonte, ev) => {
    if (!estado.aberta || !estado.ligado || estado.passos.length >= MAX_PASSOS) return;
    n += 1;
    let quadro = "";
    try { quadro = fonte.frame.url().replace(/^https?:\/\/[^/]+/, "").split("?")[0]; } catch (e) {}
    estado.passos.push({ n, quando: new Date().toISOString(), quadro, principal: !!(fonte.frame && !fonte.frame.parentFrame()), ...ev });
  });
  await ctx.addInitScript(gravadorNaPagina);
  const page = ctx.pages()[0] || (await ctx.newPage());

  const salvar = () => {
    try { fs.writeFileSync(estado.arquivo, JSON.stringify(estado, null, 2)); } catch (e) {}
  };
  let fechando = false;
  const fechar = async () => {
    if (fechando) return;
    fechando = true;
    estado.aberta = false;
    try {
      const v = page.video();
      if (v) {
        const origem = await v.path().catch(() => "");
        if (origem && fs.existsSync(origem)) {
          const destino = path.join(cfg.GRAVACOES_DIR, base + ".webm");
          try { fs.renameSync(origem, destino); estado.video = destino; } catch (e) { estado.video = origem; }
        }
      }
    } catch (e) {}
    salvar();
    log(`Gravação salva: ${estado.passos.length} passo(s) em ${estado.arquivo}`);
    if (aoFechar) aoFechar(estado);
  };
  ctx.on("close", () => { fechar(); });

  try {
    log(`Entrando no Sienge como ${email} para gravar`);
    await sessao.entrarComo(ctx, page, email, log);
    await page.evaluate((h) => { window.location.hash = h; }, TELA_CONSULTA).catch(() => {});
    // A tela principal já estava aberta antes do gravador: liga nela e nos quadros já carregados.
    for (const f of page.frames()) await f.evaluate(gravadorNaPagina).catch(() => {});
    estado.ligado = true; // só depois do login: a entrada no Sienge não vai para a gravação
    log("Gravando. Faça o processo na janela do Sienge e feche a janela ao terminar.");
  } catch (e) {
    estado.erro = e.message;
    log("Erro ao abrir a gravação: " + e.message);
  }
  return { estado, ctx };
}

module.exports = { iniciar, gravadorNaPagina };
