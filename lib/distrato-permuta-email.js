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
  const copia = [cs.porEmail].map((e) => String(e || "").trim().toLowerCase()).filter((e) => EMAIL_OK.test(e));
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
          ? "E-mail de conclusão enviado ao cliente pela caixa " + CAIXA() + (copia.length ? ", com cópia para " + copia[0] : "") + ", com " + anexos.length + " extrato(s) em anexo."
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
    const texto = "MOVIMENTAÇÃO DE VALORES DO DISTRATO PERMUTA FEITA POR " + String(quem.nome || quem.email || "").toUpperCase()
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

module.exports = { concluir, htmlEmail };
