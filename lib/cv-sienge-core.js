/* Sienge × CV (13/12/2026): contas puras, sem banco.
   Compara a situação de cada unidade no Sienge (estoque_comercial) com a do CV (cvdw/unidades), nos dois sentidos,
   e separa as reservas do CV que estão em andamento (cvdw/reservas), sem dados do cliente.
   Os nomes exatos dos campos de situação do CV são conferidos depois do deploy (acao=campos): estadoCv aceita os
   candidatos conhecidos. */
const Ck = require("./checklist-estoque-core");

const norm = (s) => String(s == null ? "" : s).normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().trim();
const chaveUnidade = (u) => String(u || "").replace(/^Quadra-Lote:\s*/i, "").replace(/[\s-]+/g, "").toUpperCase();
const chave = (emp, nome) => String(emp || "").trim() + "|" + chaveUnidade(nome);

// Campos do CV em que a situação comercial da unidade pode vir (ordem de preferência).
const CAMPOS_SITUACAO_CV = ["situacao_comercial", "situacao", "status", "situacao_unidade", "situacao_mapa_disponibilidade", "status_unidade"];

/** Texto da situação da unidade no CV (primeiro campo preenchido da lista). */
// 22/12/2026: o CVDW passou a mandar a situação como código em "situacao_mapa_disponibilidade" (texto vazio nos demais):
// 1 disponível, 3 vendida, 4 bloqueada, 5 reservada (conferido na base inteira). Objeto {id, nome} usa o nome.
const SITUACAO_MAPA_CV = { 1: "Disponível", 2: "Reservada", 3: "Vendida", 4: "Bloqueada", 5: "Reservada" };
function situacaoCv(u) {
  for (const k of CAMPOS_SITUACAO_CV) {
    const v = u && u[k];
    if (v == null || String(v).trim() === "") continue;
    if (typeof v === "object") { const n = String(v.nome || v.descricao || "").trim(); if (n) return n; continue; }
    const t = String(v).trim();
    if (/^\d+$/.test(t)) { if (k === "situacao_mapa_disponibilidade" && SITUACAO_MAPA_CV[t]) return SITUACAO_MAPA_CV[t]; continue; }
    return t;
  }
  return "";
}
/** "vendida" | "disponivel" | "reservada" | "bloqueada" | "outro" */
function estadoCv(u) {
  const s = norm(situacaoCv(u));
  if (/VENDID|ESCRITUR|CONTRATAD/.test(s)) return "vendida"; // "À venda" é disponível: não casa aqui
  if (/RESERV/.test(s)) return "reservada";
  if (/BLOQUE/.test(s) || (u && u.situacao_bloqueada_motivo)) return "bloqueada";
  if (/DISPON|LIVRE|A VENDA/.test(s)) return "disponivel";
  return "outro";
}
/** Sienge: "vendida" | "disponivel" | "reserva_tecnica" | "reservada" | "outro" (mesma regra do app › Estoque). */
function estadoSienge(l) {
  const c = Ck.codigo(l);
  return c === "V" ? "vendida" : c === "D" ? "disponivel" : c === "R" ? "reserva_tecnica" : c === "C" ? "reservada" : "outro";
}

const TIPOS = {
  cv_vendida: "Vendida no CV e disponível no Sienge",
  outro_emp: "Cadastrada em outro empreendimento",
  sienge_vendida: "Vendida no Sienge e disponível no CV",
  so_sienge: "Unidade só no Sienge",
  so_cv: "Unidade só no CV"
};

/**
 * lotes: estoque_comercial (enterprise_id, enterprise_name, name, commercial_stock, rel_fin, quitado, area);
 * unidadesCv: { "emp|UNIDADE": [estadoCv, situacaoTexto, nomeCv, nomeEmpCv] } (mapa compacto gravado pela leitura).
 * Só compara empreendimentos que existem nos dois sistemas. Devolve { itens, totais, porEmp }.
 */
/* 13/12/2026: centros de custo de incorporação: só os lotes próprios são vendidos pelo CV; as unidades da
   incorporação ficam só no Sienge e não são divergência (pedido). Compara apenas o que existe no CV. */
const SO_LOTES_PROPRIOS_NO_CV = new Set(["14800"]);
function comparar(lotes, unidadesCv) {
  const cv = unidadesCv || {};
  const empsCv = new Set(Object.keys(cv).map((k) => k.split("|")[0]));
  const empsS = new Set();
  const vistos = new Set(), itens = [];
  (lotes || []).forEach((l) => {
    if ((Number(l.area) || 0) >= 20000) return; // área bruta (gleba), não é lote
    const emp = String(l.enterprise_id || "");
    if (!emp) return;
    empsS.add(emp);
    if (!empsCv.has(emp)) return;
    const k = chave(emp, l.name);
    vistos.add(k);
    const s = estadoSienge(l), c = cv[k];
    const base = { emp, empNome: String(l.enterprise_name || emp), unidade: String(l.name || "").trim(), sienge: s, cv: c ? c[0] : "", cvTexto: c ? c[1] : "" };
    if (!c) { if (!SO_LOTES_PROPRIOS_NO_CV.has(emp)) itens.push(Object.assign(base, { tipo: "so_sienge" })); return; }
    if (c[0] === "vendida" && s === "disponivel") itens.push(Object.assign(base, { tipo: "cv_vendida" }));
    else if (s === "vendida" && c[0] === "disponivel") itens.push(Object.assign(base, { tipo: "sienge_vendida" }));
  });
  Object.keys(cv).forEach((k) => {
    const emp = k.split("|")[0];
    if (vistos.has(k) || !empsS.has(emp)) return;
    const c = cv[k];
    itens.push({ emp, empNome: c[3] || emp, unidade: c[2] || k.split("|")[1], sienge: "", cv: c[0], cvTexto: c[1], tipo: "so_cv" });
  });
  juntarOutroEmp(itens);
  itens.sort((a, b) => a.tipo.localeCompare(b.tipo) || a.empNome.localeCompare(b.empNome, "pt") || a.unidade.localeCompare(b.unidade, "pt", { numeric: true }));
  const totais = {}; Object.keys(TIPOS).forEach((t) => { totais[t] = itens.filter((i) => i.tipo === t).length; });
  const porEmp = {};
  itens.forEach((i) => { const e = porEmp[i.emp] || (porEmp[i.emp] = { nome: i.empNome, n: 0 }); e.n++; });
  return { itens, totais, porEmp, empsComparados: [...empsS].filter((e) => empsCv.has(e)).length };
}
/** Mesma unidade "só no Sienge" num empreendimento e "só no CV" em outro: é um cadastro trocado, vira um item só. */
function juntarOutroEmp(itens) {
  const soCv = {};
  itens.forEach((i, n) => { if (i.tipo === "so_cv") (soCv[chaveUnidade(i.unidade)] = soCv[chaveUnidade(i.unidade)] || []).push(n); });
  const tirar = new Set();
  itens.forEach((i) => {
    if (i.tipo !== "so_sienge") return;
    const lista = soCv[chaveUnidade(i.unidade)] || [];
    const n = lista.find((k) => !tirar.has(k) && itens[k].emp !== i.emp);
    if (n == null) return;
    tirar.add(n);
    const c = itens[n];
    Object.assign(i, { tipo: "outro_emp", cv: c.cv, cvTexto: c.cvTexto, empCv: c.emp, empCvNome: c.empNome });
  });
  [...tirar].sort((a, b) => b - a).forEach((k) => itens.splice(k, 1));
  return itens;
}
const idDiv = (i) => i.tipo + "|" + i.emp + "|" + chaveUnidade(i.unidade);

/** Linha compacta de unidade do CV para o mapa: [estado, texto da situação, nome, nome do empreendimento]. */
function compactarUnidade(u) {
  return [chave(u.idempreendimento_int, u.nome), [estadoCv(u), situacaoCv(u).slice(0, 40), String(u.nome || "").trim(), String(u.empreendimento || "").trim()]];
}

/* ---------------- Reservas ---------------- */
// Campo com a data em que a reserva entrou na situação atual (candidatos; sem nenhum, conta desde o cadastro).
const CAMPOS_DATA_SITUACAO = ["data_ultima_alteracao_situacao", "data_situacao", "data_alteracao_situacao", "data_ultima_situacao", "data_ultima_alteracao", "data_alteracao"];
const dia = (x) => (x ? String(x).slice(0, 10) : "");
function emAndamento(r) {
  const s = norm(r.situacao);
  if (dia(r.data_venda) || dia(r.data_cancelamento)) return false;
  return !/VENDID|DISTRAT|CANCEL|PERDID|DESIST|EXPIRAD|VENCID/.test(s); // 12/12/2026: vencidas fora (pedido)
}
/** Reserva sem dados do cliente: [id, cadastro, desdeSituacao, fonteData, situacao, idsituacao, empCod, empNome, unidade, corretor, imobiliaria, valor, aprovada]. */
function compactarReserva(r) {
  let desde = "", fonte = "";
  for (const k of CAMPOS_DATA_SITUACAO) if (dia(r[k])) { desde = dia(r[k]); fonte = k; break; }
  return [String(r.idreserva || ""), dia(r.data_cad), desde || dia(r.data_cad), fonte ? "situacao" : "cadastro", String(r.situacao || "").slice(0, 60), Number(r.idsituacao) || 0,
    String(r.codigointerno_empreendimento || ""), String(r.empreendimento || "").slice(0, 80), String(r.unidade || "").slice(0, 30),
    String(r.corretor || "").toUpperCase().slice(0, 60), String(r.imobiliaria || "").toUpperCase().slice(0, 60), Number(r.valor_contrato) || 0, r.aprovada === "Sim" ? 1 : 0];
}
/* 15/12/2026: vendas do SDR (tipovenda com "SDR", como o app reconhece a origem) com data de venda a partir de "desde":
   [id, dataVenda, dataCancelamento, empCod, empNome, unidade, corretor, valor, tipoVenda, imobiliaria, idlead, dataCadastro].
   Sem dados do cliente. A pessoa do SDR (dona do lead) entra depois, na posição 12. */
const diaOk = (x) => { const d = dia(x); return /^\d{4}-\d{2}-\d{2}$/.test(d) && !d.startsWith("0000") ? d : ""; };
function ehSdr(r) { return /SDR/i.test(String((r && r.tipovenda) || "")); }
function compactarVendaSdr(r, desde) {
  const dv = diaOk(r && r.data_venda);
  if (!dv || !ehSdr(r) || (desde && dv < desde)) return null;
  return [String(r.idreserva || ""), dv, diaOk(r.data_cancelamento), String(r.codigointerno_empreendimento || ""), String(r.empreendimento || "").slice(0, 80),
    String(r.unidade || "").slice(0, 30), String(r.corretor || "").toUpperCase().slice(0, 60), Number(r.valor_contrato) || 0,
    String(r.tipovenda || "").slice(0, 60), String(r.imobiliaria || "").toUpperCase().slice(0, 60), String(r.idlead || ""), diaOk(r.data_cad)];
}
/* 12/12/2026: detalhe da reserva para a tela (todos os campos do cvdw/reservas, menos os dados pessoais).
   Do cliente fica só o nome do titular (decisão do usuário). */
const PESSOAL = /cpf|cnpj|documento|(^|_)rg($|_)|email|e_mail|telefone|celular|fone|whats|endereco|logradouro|(^|_)cep($|_)|bairro|complemento|nascimento|renda|conjuge|estado_civil|profissao|nacionalidade|(^|_)mae($|_)|(^|_)pai($|_)|senha|token/i;
const CAMPOS_TITULAR = ["cliente", "nome_cliente", "titular", "nome_titular", "cliente_nome", "pessoa", "nome_pessoa"];
function detalheReserva(r) {
  const d = {};
  let titular = "";
  for (const k of CAMPOS_TITULAR) if (r && r[k] != null && typeof r[k] !== "object" && String(r[k]).trim()) { titular = String(r[k]).trim().slice(0, 80); break; }
  Object.keys(r || {}).forEach((k) => {
    const v = r[k];
    if (v == null || typeof v === "object" || PESSOAL.test(k) || CAMPOS_TITULAR.includes(k) || /^(nome|cliente|titular)/i.test(k) && !/corretor|imobili|empreend|gerente|unidade|bloco|etapa|situa/i.test(k)) return;
    const t = String(v).trim();
    if (!t || t === "0000-00-00" || t === "0000-00-00 00:00:00") return;
    d[k] = t.slice(0, 120);
  });
  if (titular) d._titular = titular;
  return d;
}
/* 24/12/2026: tabela de preço em uso por empreendimento, tirada das próprias reservas (o CV não tem endereço de
   tabelas na API; cada reserva traz idtabela, tipo_tabela e a data de referência). Junta em "acc" página a página:
   { empCod: { idtabela: [tipo, ultimaData, qtd, idtipoTabela] } }. Nada do cliente entra. */
function juntarTabelas(lista, acc) {
  const A = acc || {};
  (lista || []).forEach((r) => {
    const id = String((r && (r.idtabela != null ? r.idtabela : r.id_tabela)) || "").trim();
    const emp = String((r && (r.codigointerno_empreendimento || r.idempreendimento)) || "").trim();
    if (!id || id === "0" || !emp) return;
    const data = diaOk(r.referencia_data) || diaOk(r.data_cad) || diaOk(r.data_venda) || "";
    const e = A[emp] = A[emp] || {};
    const t = e[id] = e[id] || ["", "", 0, ""];
    if (r.tipo_tabela && (!t[0] || data >= t[1])) t[0] = String(r.tipo_tabela).slice(0, 60);
    if (r.idtipo_tabela != null && (!t[3] || data >= t[1])) t[3] = String(r.idtipo_tabela).slice(0, 10);
    if (data > t[1]) t[1] = data;
    t[2]++;
  });
  return A;
}
/** Fecha o acumulado: { empCod: [{ id, tipo, data, qtd }] } com as 3 tabelas mais recentes de cada empreendimento. */
function fecharTabelas(acc) {
  const out = {};
  Object.keys(acc || {}).forEach((emp) => {
    out[emp] = Object.keys(acc[emp]).map((id) => ({ id, tipo: acc[emp][id][0], data: acc[emp][id][1], qtd: acc[emp][id][2] }))
      .sort((a, b) => String(b.data).localeCompare(String(a.data)) || b.qtd - a.qtd).slice(0, 3);
  });
  return out;
}
/** Cores das situações que vierem dentro das próprias reservas (campos com "cor"). { idsituacao: "#rrggbb" } */
function coresDasReservas(lista) {
  const out = {};
  (lista || []).forEach((r) => {
    const id = Number(r && r.idsituacao) || 0;
    if (!id || out[id]) return;
    for (const k of Object.keys(r)) if (/cor/i.test(k) && /^#?[0-9a-f]{6}$/i.test(String(r[k] || "").trim())) { out[id] = "#" + String(r[k]).trim().replace(/^#/, ""); break; }
  });
  return out;
}
/** Lista de situações do workflow devolvida por um endpoint do CV -> [{ id, nome, ordem, cor }] ou null. */
function lerWorkflow(j) {
  const lista = Array.isArray(j) ? j : j && (Array.isArray(j.dados) ? j.dados : Array.isArray(j.data) ? j.data : Array.isArray(j.situacoes) ? j.situacoes : null);
  if (!lista || !lista.length) return null;
  const pega = (o, ks) => { for (const k of ks) if (o[k] != null && String(o[k]).trim() !== "") return o[k]; return null; };
  const out = lista.map((o, i) => {
    const id = Number(pega(o, ["idsituacao", "id_situacao", "id"])) || 0, nome = String(pega(o, ["situacao", "nome", "descricao", "titulo"]) || "").trim();
    const ordem = Number(pega(o, ["ordem", "posicao", "sequencia", "ordenacao"]));
    let cor = String(pega(o, ["cor", "cor_hex", "cor_situacao", "cor_fundo"]) || "").trim();
    cor = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.test(cor) ? "#" + cor.replace(/^#/, "") : "";
    return { id, nome, ordem: isFinite(ordem) ? ordem : i, cor };
  }).filter((x) => x.id && x.nome);
  return out.length ? out : null;
}

function diasEntre(a, b) { return a && b ? Math.round((Date.parse(b + "T12:00:00Z") - Date.parse(a + "T12:00:00Z")) / 864e5) : null; }

/* 15/12/2026: unidades à venda no CV, por empreendimento (Painel do SDR usa o CV como fonte do estoque):
   { emp: { d: [[chaveUnidade, nome]], t: total de unidades do empreendimento no CV } }. */
function disponiveisCv(m) {
  const out = {};
  Object.keys(m || {}).forEach((k) => {
    const emp = k.split("|")[0], v = m[k];
    if (!emp) return;
    const e = out[emp] || (out[emp] = { d: [], t: 0 });
    e.t++;
    if (v && v[0] === "disponivel") e.d.push([k.slice(emp.length + 1), String(v[2] || "").slice(0, 40)]);
  });
  return out;
}
/* 22/12/2026: detalhe de um empreendimento no CV (/v1/cadastros/empreendimentos/{id}?limite_dados_unidade=...) ->
   { emp, t, d: [[chaveUnidade, nome]] } com as unidades disponíveis (situacao_mapa_disponibilidade 1). Leitura ao vivo
   do Painel do SDR: a mesma forma de disponiveisCv. */
function disponiveisDoDetalhe(det) {
  const out = { emp: String((det && det.idempreendimento_int) || "").trim(), t: 0, d: [] };
  ((det && det.etapas) || []).forEach((et) => ((et && et.blocos) || []).forEach((b) => ((b && b.unidades) || []).forEach((u) => {
    if (!u) return;
    out.t++;
    const sit = u.situacao && typeof u.situacao === "object" ? u.situacao : {};
    const cod = sit.situacao_mapa_disponibilidade != null ? sit.situacao_mapa_disponibilidade : u.situacao_mapa_disponibilidade;
    if (String(cod) === "1") out.d.push([chaveUnidade(u.nome), String(u.nome || "").trim().slice(0, 40)]);
  })));
  return out;
}
module.exports = { juntarTabelas, fecharTabelas, PESSOAL, disponiveisCv, disponiveisDoDetalhe, ehSdr, compactarVendaSdr, TIPOS, SO_LOTES_PROPRIOS_NO_CV, juntarOutroEmp, CAMPOS_SITUACAO_CV, CAMPOS_DATA_SITUACAO, chave, chaveUnidade, situacaoCv, estadoCv, estadoSienge, comparar, idDiv, compactarUnidade, emAndamento, compactarReserva, detalheReserva, coresDasReservas, lerWorkflow, diasEntre };
