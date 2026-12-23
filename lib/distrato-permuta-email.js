/* 15/12/2026: distrato permuta com transferência de valores entre contratos.
   Quando clientes e cônjuges (grupo 1) assinam na Clicksign, o ADMINISTRADOR PRINCIPAL lança a restituição na conta de
   adiantamento a cliente e baixa as parcelas do outro contrato (no Sienge, na mão). Ao marcar "Baixas feitas":
   - grava permuta.movimentadoEm na linha de relacionamento_docs_assinatura;
   - registra a ocorrência no cliente (Ocorrências e promessas);
   - e-mail ao cliente pela caixa recebimentos@, com cópia para quem gerou o distrato, e os extratos em PDF. */
const COL = "relacionamento_docs_assinatura";
const CAIXA = () => String(process.env.CAIXA_RECEBIMENTOS || "recebimentos@mouraleite.com.br").trim().toLowerCase();
const EMAIL_OK = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

const brl = (v) => (Number(v) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const dataBr = (iso) => { const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? m[3] + "/" + m[2] + "/" + m[1] : ""; };
const esc = (v) => String(v == null ? "" : v).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const primeiroNome = (n) => String(n || "").trim().split(/\s+/)[0] || "";

function htmlEmail(row, p) {
  const nome = primeiroNome(row.cliente);
  const linhas = (p.parcelas || []).map((x) => `<tr>
      <td style="padding:4px 10px;border-bottom:1px solid #e2e8f0">${esc(x.titulo)}</td>
      <td style="padding:4px 10px;border-bottom:1px solid #e2e8f0;text-align:center">${esc(x.parcela)}</td>
      <td style="padding:4px 10px;border-bottom:1px solid #e2e8f0;text-align:center">${esc(dataBr(x.vencimento))}</td>
      <td style="padding:4px 10px;border-bottom:1px solid #e2e8f0;text-align:right">${esc(brl(x.abatido))}${x.parcial ? "<br><span style=\"color:#64748b;font-size:12px\">parcela passa a " + esc(brl(x.novoValor)) + "</span>" : ""}</td>
    </tr>`).join("");
  return `<div style="font-family:Arial,sans-serif;font-size:14px;color:#0f172a">
    <p>Olá${nome ? ", " + esc(nome) : ""}.</p>
    <p>Informamos que a <b>transferência de valores entre contratos</b> prevista no distrato${row.unidade ? " da unidade " + esc(String(row.unidade).replace(/^Quadra-Lote:\s*/i, "")) : ""} foi <b>concluída</b>.</p>
    <p>O valor de <b>${esc(brl(p.valorTotal))}</b> foi usado para quitar as parcelas abaixo:</p>
    <table style="border-collapse:collapse;font-size:13px">
      <tr style="background:#14532d;color:#fff"><th style="padding:6px 10px;text-align:left">Título</th><th style="padding:6px 10px">Parcela</th><th style="padding:6px 10px">Vencimento</th><th style="padding:6px 10px;text-align:right">Valor baixado</th></tr>
      ${linhas}
    </table>
    ${Number(p.sobraDinheiro) > 0.009 ? "<p>O saldo de " + esc(brl(p.sobraDinheiro)) + " segue as condições do distrato.</p>" : ""}
    <p>Seguem em anexo os extratos atualizados para a sua conferência. Qualquer dúvida, é só responder este e-mail.</p>
    <p>Atenciosamente,<br>Moura Leite · Recebimentos</p>
  </div>`;
}

/** Marca a transferência como feita, registra a ocorrência e manda o e-mail ao cliente. */
async function concluir(rowId, quem, o) {
  o = o || {};
  const T = o.tabela || require("./dados-servidor").tabela(COL);
  const row = await T.obter(String(rowId));
  if (!row || row.tipo !== "distrato" || !row.permuta) return { ok: false, status: 404, erro: "Distrato permuta não encontrado." };
  const p = row.permuta;
  if (p.movimentadoEm && p.emailEnviadoEm) return { ok: true, jaFeito: true, movimentadoEm: p.movimentadoEm };
  const agora = new Date().toISOString();
  const cs = row.clicksign || {};
  const customerId = String(p.customerId || row.titularId || "");
  const mov = Object.assign({}, p, { movimentadoEm: p.movimentadoEm || agora, movimentadoPor: p.movimentadoPor || quem.nome || quem.email });

  // E-mail ao cliente: recebimentos@, cópia para quem gerou o distrato, extratos dos contratos em anexo.
  const R = o.remessa || require("../api/_lib/remessa-avulsa-email");
  const GM = o.graphMail || require("./graph-mail");
  let para = [];
  try { para = customerId ? await R.emailsDoCliente(customerId) : []; } catch (e) { para = []; }
  // 20/12/2026: cópia para quem gerou o distrato e para quem enviou à Clicksign (sem repetir).
  const copia = [...new Set([row.userEmail, cs.porEmail].map((e) => String(e || "").trim().toLowerCase()).filter((e) => EMAIL_OK.test(e)))];
  mov.origemBaixa = p.origemBaixa || (o.origem === "sienge" ? "sienge" : "adm");
  mov.copiaPara = copia;
  const titulos = [...new Set([p.tituloDistratado || row.titulo].concat(p.titulos || []).map((t) => String(t || "").trim()).filter(Boolean))];
  const anexos = [];
  for (const t of titulos) {
    try {
      const buf = await R.extratoPdf(customerId, t);
      if (buf) anexos.push({ name: "Extrato " + t + ".pdf", contentType: "application/pdf", contentBytes: buf.toString("base64") });
    } catch (e) { /* segue sem esse extrato */ }
  }
  let emailInfo = "";
  if (!GM.graphMailConfigured()) {
    mov.emailErro = "E-mail não configurado no servidor.";
  } else {
    const to = para.length ? para : copia;
    if (!to.length) {
      mov.emailErro = "Cliente sem e-mail no Sienge e documento sem e-mail de quem gerou.";
    } else {
      try {
        await GM.sendMail({
          from: CAIXA(), to: to.join(","), cc: para.length && copia.length ? copia.join(",") : undefined,
          subject: (para.length ? "" : "[Cliente sem e-mail no Sienge] ") + "Transferência de valores entre contratos concluída" + (row.unidade ? " · " + String(row.unidade).replace(/^Quadra-Lote:\s*/i, "") : ""),
          html: htmlEmail(row, p),
          attachments: anexos
        });
        mov.emailEnviadoEm = new Date().toISOString();
        mov.emailPara = para.length ? "cliente" : "operador";
        mov.extratosAnexados = anexos.length;
        delete mov.emailErro;
        emailInfo = para.length
          ? "E-mail de conclusão enviado ao cliente pela caixa " + CAIXA() + (copia.length ? ", com cópia para " + copia.join(" e ") : "") + ", com " + anexos.length + " extrato(s) em anexo."
          : "Cliente sem e-mail no Sienge: o e-mail com " + anexos.length + " extrato(s) foi para " + copia[0] + " repassar ao cliente.";
      } catch (e) {
        mov.emailErro = String((e && e.message) || e).slice(0, 200);
      }
    }
  }
  if (mov.emailErro) emailInfo = "O e-mail ao cliente não saiu: " + mov.emailErro;

  await T.gravar(row.id, { permuta: mov }, { merge: true });

  // Ocorrência no cliente (uma por marcação).
  if (customerId && !p.ocorrenciaMovimentoEm) {
    const lista = (p.parcelas || []).map((x) => "título " + x.titulo + " parcela " + x.parcela + " (" + brl(x.abatido) + (x.parcial ? ", resíduo " + brl(x.novoValor) : "") + ")").join("; ");
    const texto = (mov.origemBaixa === "sienge"
      ? "MOVIMENTAÇÃO DE VALORES DO DISTRATO PERMUTA CONFIRMADA NA CONFERÊNCIA AUTOMÁTICA DO SIENGE"
      : "MOVIMENTAÇÃO DE VALORES DO DISTRATO PERMUTA FEITA POR " + String(quem.nome || quem.email || "").toUpperCase())
      + ": RESTITUIÇÃO DE " + brl(p.valorTotal) + " LANÇADA NA CONTA DE ADIANTAMENTO A CLIENTE E PARCELAS BAIXADAS: " + lista + ". " + emailInfo;
    try {
      const sb = (o.sb || (() => require("./supabase-admin").supabaseAdmin()))();
      await sb.from("customer_notes").upsert({
        id: "distrato-permuta-" + customerId + "-" + Date.now(), customer_id: customerId, date: agora,
        author: quem.nome || quem.email || "", canal: "Integra", iniciativa: "Ativo", reminder: "", promise_status: null,
        text: texto, sale_id: String(p.tituloDistratado || row.titulo || "") || null, receivable_bill_id: String(p.tituloDistratado || row.titulo || "") || null,
        pinned: false, origem: "distrato-permuta", updated_at: agora
      }, { onConflict: "id" });
      mov.ocorrenciaMovimentoEm = agora;
      await T.gravar(row.id, { permuta: mov }, { merge: true });
    } catch (e) { console.warn("[distrato-permuta] ocorrência", String((e && e.message) || e).slice(0, 160)); }
  }
  return { ok: true, movimentadoEm: mov.movimentadoEm, emailEnviado: !!mov.emailEnviadoEm, emailPara: mov.emailPara || "", extratos: anexos.length, emailErro: mov.emailErro || "" };
}

/* 20/12/2026: conferência no Sienge (só leitura). A transferência conta como feita quando o título distratado já
   está baixado (status "lancado" do batimento ou título cancelado/baixado no Sienge) e cada parcela do resumo,
   no título destino, ficou com saldo até o "fica" (resíduo da parcial) + R$ 0,01. */
function saldoParcela(i) {
  const v = i && (i.currentBalance != null ? i.currentBalance : (i.balanceDue != null ? i.balanceDue : null));
  return v == null ? null : Number(v) || 0;
}
async function conferirSienge(row, siengeFetch, o) {
  o = o || {};
  const p = (row && row.permuta) || {};
  const parcelas = Array.isArray(p.parcelas) ? p.parcelas : [];
  if (!row || row.tipo !== "distrato" || !parcelas.length || p.movimentadoEm) return { ok: false, motivo: "fora" };
  const dig = (v) => String(v || "").replace(/\D/g, "");
  let distratado = row.status === "lancado";
  if (!distratado) {
    const core = o.core || require("./distrato-followup-core");
    try { distratado = await core.tituloBaixado(siengeFetch, p.tituloDistratado || row.titulo); } catch (e) { distratado = false; }
  }
  if (!distratado) return { ok: false, motivo: "titulo-distratado-aberto" };
  const porTitulo = {};
  parcelas.forEach((x) => { const t = dig(x.titulo); if (t) (porTitulo[t] = porTitulo[t] || []).push(x); });
  for (const t of Object.keys(porTitulo)) {
    let lista = [];
    try {
      const res = await siengeFetch("/accounts-receivable/receivable-bills/" + encodeURIComponent(t) + "/installments?limit=500");
      lista = (res && res.results) || (Array.isArray(res) ? res : []);
    } catch (e) { return { ok: false, motivo: "erro-sienge", titulo: t }; }
    for (const x of porTitulo[t]) {
      const inst = lista.find((i) => String(i.installmentNumber != null ? i.installmentNumber : i.installmentId) === String(x.parcela));
      const saldo = saldoParcela(inst);
      const fica = x.parcial ? (Number(x.novoValor) || 0) : 0;
      if (saldo == null || saldo > fica + 0.01) return { ok: false, motivo: "parcela-aberta", titulo: t, parcela: x.parcela };
    }
  }
  return { ok: true };
}

/** Leitura no Sienge (só GET), com o usuário da API das variáveis da Vercel. */
async function siengeGetPadrao(path) {
  const user = process.env.SIENGE_API_USER || "", pass = process.env.SIENGE_API_PASSWORD || "";
  if (!user || !pass) throw new Error("Sienge sem credenciais no servidor.");
  const url = "https://api.sienge.com.br/mouraleite/public/api/v1" + path;
  const r = await fetch(url, { method: "GET", headers: { Authorization: "Basic " + Buffer.from(user + ":" + pass).toString("base64"), Accept: "application/json" } });
  if (!r.ok) throw new Error("Sienge " + r.status);
  return r.json();
}

/** Confere no Sienge os distratos permuta com resumo ainda não movimentados e conclui os que já foram baixados. */
async function conferirPendentes(o) {
  o = o || {};
  const T = o.tabela || require("./dados-servidor").tabela(COL);
  const rows = o.rows || await T.listar({ filtros: [["tipo", "eq", "distrato"], ["created_at", "gte", new Date(Date.now() - 180 * 864e5).toISOString()]] });
  const out = { olhados: 0, concluidos: 0, ids: [] };
  for (const row of rows || []) {
    const p = row && row.permuta;
    if (!p || !Array.isArray(p.parcelas) || !p.parcelas.length || p.movimentadoEm || row.status === "baixado") continue;
    if (o.ids && o.ids.indexOf(String(row.id)) < 0) continue;
    out.olhados += 1;
    const c = await conferirSienge(row, o.siengeFetch || siengeGetPadrao, o);
    if (!c.ok) continue;
    const r = await concluir(row.id, { nome: "Conferência no Sienge", email: "" }, Object.assign({}, o, { tabela: T, origem: "sienge" }));
    if (r && r.ok) { out.concluidos += 1; out.ids.push(String(row.id)); }
  }
  return out;
}

/** 20/12/2026: quem gerou o distrato permuta avisou o cliente: grava a ciência e a ocorrência no cliente. */
async function ciente(rowId, quem, o) {
  o = o || {};
  const T = o.tabela || require("./dados-servidor").tabela(COL);
  const row = await T.obter(String(rowId));
  if (!row || row.tipo !== "distrato" || !row.permuta || !row.permuta.movimentadoEm) return { ok: false, status: 404, erro: "Distrato permuta não encontrado." };
  const p = row.permuta;
  if (p.geradorCienteEm) return { ok: true, jaFeito: true };
  const agora = new Date().toISOString();
  const mov = Object.assign({}, p, { geradorCienteEm: agora, geradorCientePor: quem.nome || quem.email || "" });
  await T.gravar(row.id, { permuta: mov }, { merge: true });
  const customerId = String(p.customerId || row.titularId || "");
  if (customerId) {
    try {
      const sb = (o.sb || (() => require("./supabase-admin").supabaseAdmin()))();
      await sb.from("customer_notes").upsert({
        id: "distrato-permuta-ciente-" + customerId + "-" + Date.now(), customer_id: customerId, date: agora,
        author: quem.nome || quem.email || "", canal: "Integra", iniciativa: "Ativo", reminder: "", promise_status: null,
        text: "CLIENTE AVISADO POR " + String(quem.nome || quem.email || "").toUpperCase() + " DE QUE AS BAIXAS DO DISTRATO PERMUTA FORAM CONCLUÍDAS"
          + (p.emailEnviadoEm ? " (E-MAIL COM OS EXTRATOS ENVIADO EM " + dataBr(p.emailEnviadoEm) + ")." : "."),
        sale_id: String(p.tituloDistratado || row.titulo || "") || null, receivable_bill_id: String(p.tituloDistratado || row.titulo || "") || null,
        pinned: false, origem: "distrato-permuta", updated_at: agora
      }, { onConflict: "id" });
    } catch (e) { console.warn("[distrato-permuta] ocorrência ciente", String((e && e.message) || e).slice(0, 160)); }
  }
  return { ok: true, geradorCienteEm: agora };
}

module.exports = { concluir, htmlEmail, conferirSienge, conferirPendentes, ciente };
