/* 10/12/2026: eventos para o SDR a partir do batimento da posição do estoque (api/_lib/estoque-batimento.js).
   Compara a unidade antes e depois da passada:
   - quitacao: passou a quitado;
   - nova_compra: passou de disponível/reserva para vendido;
   - saiu_atraso: relFin de inadimplente para adimplente (pagou o atraso);
   - entrou_atraso: relFin de adimplente para inadimplente.
   Por enquanto só vira pop-up para o administrador (tabela sdr_oportunidades); nada é enviado a ninguém. */
"use strict";
const { isSoldUnit } = require("./estoque-batimento-core");

const quit = (u) => !!(u && (u.quitado === true || u.relFin === "quitado"));
const foto = (u) => ({ quitado: quit(u), relFin: String((u && u.relFin) || ""), vendido: !!(u && isSoldUnit(u)), customerId: u && u.customerId ? String(u.customerId) : "" });

function eventosSdr(antes, depois, hoje) {
  const out = [];
  (depois || []).forEach((u) => {
    if (!u || u.id == null) return;
    const a = antes.get(String(u.id));
    if (!a) return; // unidade nova no estoque: sem "antes" para comparar
    const d = foto(u);
    const base = {
      data: hoje, unidade: String(u.id), empreendimento: String(u.enterpriseName || "").slice(0, 160) || null,
      cliente_id: u.customerId ? String(u.customerId) : null, cliente_nome: String(u.customerName || "").slice(0, 160) || null
    };
    const det = { lote: String(u.name || ""), titulo: u.receivableBillId ? String(u.receivableBillId) : "", enterpriseId: u.enterpriseId != null ? String(u.enterpriseId) : "" };
    if (!a.quitado && d.quitado) out.push(Object.assign({}, base, { evento: "quitacao", detalhe: Object.assign({}, det, { quitacaoDate: u.quitacaoDate || null }) }));
    if (!a.vendido && d.vendido && d.customerId) out.push(Object.assign({}, base, { evento: "nova_compra", detalhe: det }));
    if (!d.quitado && a.relFin === "inadimplente" && d.relFin === "adimplente" && a.customerId === d.customerId) out.push(Object.assign({}, base, { evento: "saiu_atraso", detalhe: det }));
    if (!d.quitado && a.relFin === "adimplente" && d.relFin === "inadimplente" && a.customerId === d.customerId) out.push(Object.assign({}, base, { evento: "entrou_atraso", detalhe: det }));
  });
  return out;
}

function fotografar(units) { return new Map((units || []).filter((u) => u && u.id != null).map((u) => [String(u.id), foto(u)])); }

module.exports = { eventosSdr, fotografar };
