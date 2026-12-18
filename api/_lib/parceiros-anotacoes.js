/* Anotações dos parceiros para o relatório de Parceiro do Resumo do projeto (Projetos › Aprovação), 18/12/2026.
   Lê a lista "InformacoesParceiros" do site Time | Projetos do SharePoint (campos Projeto, Data, Informação,
   Categoria, Mostrar e Prioridade) pelo mesmo aplicativo do Microsoft Graph do e-mail do Integra. Só leitura:
   nada é gravado no SharePoint nem no Integra.
   GET /api/parceiros-anotacoes?obra=15800&mes=2026-11 → { mes, itens: [{ categoria, informacao, prioridade, data }] }
   Vale o mês pedido; sem anotação nesse mês, as do último mês anterior que tiver anotação da obra.
   Segurança: precisa do login do Integra. Site e lista podem vir das variáveis PARCEIROS_SITE_ID e PARCEIROS_LISTA_ID
   do Vercel; sem elas, o site é achado pelo endereço e a lista pelo nome. Nenhuma chave no código. */
const https = require("https");
const { conferirAcesso } = require("../../lib/integra-auth");
const { graphToken } = require("../../lib/graph-mail");

const SITE_PADRAO = "mouraleite1.sharepoint.com:/sites/timeprojetos:";
const LISTA_PADRAO = "InformacoesParceiros";

function responder(res, status, data) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(data));
}

function graph(caminho, token) {
  return new Promise((resolve, reject) => {
    const u = new URL(caminho.startsWith("http") ? caminho : "https://graph.microsoft.com/v1.0" + caminho);
    const req = https.request({ hostname: u.hostname, path: u.pathname + u.search, method: "GET",
      headers: { Authorization: "Bearer " + token, Accept: "application/json",
        Prefer: "HonorNonIndexedQueriesWarningMayFailRandomly" } }, (r) => {
      const partes = [];
      r.on("data", (c) => partes.push(c));
      r.on("end", () => {
        let corpo = {};
        try { corpo = JSON.parse(Buffer.concat(partes).toString("utf8") || "{}"); } catch (e) { corpo = {}; }
        resolve({ status: r.statusCode, corpo });
      });
    });
    req.on("error", reject);
    req.setTimeout(25000, () => req.destroy(new Error("O Microsoft 365 demorou para responder.")));
    req.end();
  });
}

const sem = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

module.exports = async function handler(req, res) {
  if (String(req.method || "").toUpperCase() !== "GET") return responder(res, 405, { error: "Use GET." });
  // O gateway (ROTAS_COM_LOGIN) já conferiu o login e consumiu o token: vale o e-mail que ele deixou em req.integraEmail.
  let email = String(req.integraEmail || "");
  if (!email) {
    const acesso = await conferirAcesso(req);
    if (acesso.ok && acesso.motivo === "ok") email = String(acesso.email || "ok");
  }
  if (!email) return responder(res, 401, { error: "Faça login no Integra." });
  const q = new URL(req.url, "http://x").searchParams;
  const obra = String(q.get("obra") || "").trim();
  const mes = String(q.get("mes") || "").trim();
  if (!/^\d{3,6}$/.test(obra) || !/^\d{4}-\d{2}$/.test(mes)) return responder(res, 400, { error: "Informe obra e mês (AAAA-MM)." });
  if (!process.env.GRAPH_CLIENT_ID) return responder(res, 503, { error: "Microsoft 365 não configurado no Integra.", codigo: "nao-configurado" });

  let token;
  try { token = await graphToken(); } catch (e) { return responder(res, 502, { error: "Não consegui entrar no Microsoft 365." }); }

  const semAcesso = (r) => responder(res, 403, {
    error: "O Integra ainda não tem permissão de leitura na lista InformacoesParceiros do SharePoint (Time | Projetos).",
    codigo: "sem-permissao", detalhe: r && r.corpo && r.corpo.error && r.corpo.error.code
  });

  try {
    let site = String(process.env.PARCEIROS_SITE_ID || "").trim();
    if (!site) {
      const r = await graph("/sites/" + SITE_PADRAO + "?$select=id", token);
      if (r.status === 401 || r.status === 403 || r.status === 404) return semAcesso(r);
      if (r.status !== 200 || !r.corpo.id) return responder(res, 502, { error: "Não consegui achar o site Time | Projetos." });
      site = r.corpo.id;
    }
    let lista = String(process.env.PARCEIROS_LISTA_ID || "").trim();
    if (!lista) {
      const r = await graph("/sites/" + encodeURIComponent(site) + "/lists?$select=id,name,displayName&$top=200", token);
      if (r.status === 401 || r.status === 403) return semAcesso(r);
      const achada = (r.corpo.value || []).find((l) => sem(l.name) === sem(LISTA_PADRAO) || sem(l.displayName).replace(/\s+/g, "") === sem(LISTA_PADRAO));
      if (!achada) return responder(res, 404, { error: "Lista InformacoesParceiros não encontrada no site." });
      lista = achada.id;
    }
    // A lista é pequena (centenas de linhas): lê tudo e filtra aqui.
    const itens = [];
    let proximo = "/sites/" + encodeURIComponent(site) + "/lists/" + encodeURIComponent(lista) + "/items?$expand=fields&$top=500";
    for (let paginas = 0; proximo && paginas < 20; paginas++) {
      const r = await graph(proximo, token);
      if (r.status === 401 || r.status === 403) return semAcesso(r);
      if (r.status !== 200) return responder(res, 502, { error: "Falha ao ler a lista no SharePoint (" + r.status + ")." });
      for (const it of r.corpo.value || []) itens.push(it.fields || {});
      proximo = r.corpo["@odata.nextLink"] || "";
    }
    const campo = (f, ...nomes) => { for (const n of nomes) if (f[n] !== undefined && f[n] !== null) return f[n]; return null; };
    const daObra = itens.map((f) => ({
      projeto: String(campo(f, "Projeto") || "").trim(),
      // A data da lista é o fim do mês de referência (gravada em UTC, ex.: 30/11 às 03:00).
      data: String(campo(f, "Data") || "").slice(0, 10),
      informacao: String(campo(f, "Informa_x00e7__x00e3_o", "Informacao") || "").trim(),
      categoria: String(campo(f, "PlanodeA_x00e7__x00e3_o", "Categoria") || "").trim(),
      mostrar: campo(f, "MOSTRAR", "Mostrar"),
      prioridade: Number(campo(f, "Prioridade")) || 999,
      id: Number(campo(f, "id", "ID")) || 0
    })).filter((x) => x.projeto === obra && x.informacao && x.mostrar !== false && /^\d{4}-\d{2}/.test(x.data));
    const mesDe = (x) => x.data.slice(0, 7);
    const meses = [...new Set(daObra.map(mesDe))].filter((m) => m <= mes).sort();
    const usado = meses.includes(mes) ? mes : meses.at(-1) || null;
    const lista2 = usado ? daObra.filter((x) => mesDe(x) === usado)
      .sort((a, b) => a.prioridade - b.prioridade || a.id - b.id)
      .map(({ categoria, informacao, prioridade, data }) => ({ categoria, informacao, prioridade, data })) : [];
    return responder(res, 200, { obra, mes: usado, pedido: mes, itens: lista2 });
  } catch (e) {
    return responder(res, 502, { error: "Falha ao ler a lista no SharePoint." });
  }
};
