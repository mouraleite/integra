/*
 * Regra única de "lote com construção" (13/12/2026). Funções puras, usadas no servidor
 * (api/_lib/financiamento-potencial.js, api/_lib/vistoria-ciclo.js) e no navegador (fila de cobrança,
 * Buscar cliente, ficha do cliente, Enviar links de vistoria).
 * Ordem (regra única do Integra): vistoria de campo > marcação manual > satélite > verificação da cobrança (construction_checks).
 */
(function (raiz, fabrica) {
  const api = fabrica();
  if (typeof module === "object" && module.exports) module.exports = api;
  else raiz.ConstrucaoRegra = api;
})(typeof self !== "undefined" ? self : this, function () {
  const GRUPO_DA_CLASSE = {
    vegetacao: "sem_construcao", solo_arenoso: "sem_construcao", terraplanagem: "quente", terra_revolvida: "confirmar",
    telhado_ceramica: "construcao", cobertura_laje_metalica: "construcao", construcao_em_andamento: "construcao", indefinido: "confirmar"
  };
  const NOME_GRUPO = { construcao: "Com construção", sem_construcao: "Sem construção", quente: "Terraplanagem", confirmar: "A confirmar", pendente: "Sem análise" };

  // "12400-A-01" (KMZ) e "A-001" (estoque) viram "A-1": sem o código do empreendimento e sem zeros à esquerda.
  function chaveLote(nome, cc) {
    let s = String(nome || "").trim().toUpperCase();
    if (cc) s = s.replace(new RegExp("^" + String(cc).replace(/\D/g, "") + "[^A-Z0-9]*"), "");
    s = s.replace(/[^A-Z0-9]+/g, "-").replace(/^-+|-+$/g, "");
    return s.replace(/(^|-)0+(\d)/g, "$1$2");
  }
  function chave(cc, unidade) {
    const c = String(cc || "").split(",")[0].trim();
    const u = String(unidade || "").replace(/^Quadra-Lote:\s*/i, "").trim();
    return c && u ? c + "|" + chaveLote(u, c) : "";
  }
  // Estágio da vistoria de campo (vistoria.html) para o grupo.
  function grupoDaVistoria(estagio) {
    const e = String(estagio || "").trim().toLowerCase();
    if (!e) return "";
    if (e === "sem construção" || e === "sem construcao") return "sem_construcao";
    if (e === "terraplanagem") return "quente";
    return "construcao";
  }
  function grupoFinal(analise, vistoria, maxFalhas) {
    const gv = vistoria ? grupoDaVistoria(vistoria.estagio) : "";
    if (gv) return { grupo: gv, fonte: "vistoria" };
    if (analise && analise.manual && analise.manual.grupo) return { grupo: analise.manual.grupo, fonte: "manual" };
    if (analise && analise.classe) return { grupo: GRUPO_DA_CLASSE[analise.classe] || "confirmar", fonte: "satelite" };
    if (analise && analise.falha && analise.falha.n >= (maxFalhas || 3)) return { grupo: "confirmar", fonte: "sem_imagem" };
    return { grupo: "pendente", fonte: "" };
  }
  // classif = [grupo, fonte, por, em] (formato compacto da ação "grupos"); check = estágio da verificação da cobrança.
  function temConstrucao(o) {
    o = o || {};
    const c = o.classif;
    const gv = grupoDaVistoria(o.vistoria);
    if (gv) return { tem: gv === "construcao", fonte: "vistoria", texto: "vistoria de campo" };
    if (c && c[0] && c[1] === "manual") return { tem: c[0] === "construcao", fonte: "manual", texto: textoFonte(c) };
    if (c && c[0] === "construcao") return { tem: true, fonte: c[1] || "satelite", texto: textoFonte(c) };
    const gc = grupoDaVistoria(o.check);
    if (gc === "construcao") return { tem: true, fonte: "check", texto: "verificação da cobrança" };
    return { tem: false, fonte: c ? c[1] || "" : "", texto: c ? textoFonte(c) : "" };
  }
  function textoFonte(c) {
    if (!c) return "";
    const data = String(c[3] || "").slice(0, 10).split("-").reverse().join("/");
    if (c[1] === "manual") return "marcado" + (c[2] ? " por " + String(c[2]).split("@")[0] : "") + (data ? " em " + data : "");
    if (c[1] === "vistoria") return "vistoria de campo";
    if (c[1] === "satelite") return "satélite" + (data ? " (" + data + ")" : "");
    return "";
  }
  return { GRUPO_DA_CLASSE, NOME_GRUPO, chaveLote, chave, grupoDaVistoria, grupoFinal, temConstrucao, textoFonte };
});
