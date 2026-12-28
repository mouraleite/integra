/* 15/12/2026: SDR › Fila de espera. Chamado pelo batimento do estoque (api/_lib/estoque-batimento.js) com as unidades
   que voltaram a ficar Disponíveis (lib/sdr-eventos.voltaramDisponivel). Casa cada unidade com a fila ativa:
   - o empreendimento está na lista do cliente; ou
   - o cliente pediu um raio e a cidade do empreendimento (trecho do nome antes de " - ") fica a até raio_km da cidade
     dele (centros das cidades em configuracoes "settings/sdr_cidades_geo", os mesmos da Reativação de carteira).
   Grava o aviso em sdr_fila_alertas (um por cliente e unidade) e tira da fila quem passou do "interesse até".
   Quem vê o aviso (pop-up) é a tela: primeiro quem cadastrou; depois de 7 dias sem ver, todos do SDR. */
"use strict";

const norm = (x) => String(x || "").toUpperCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim();
const km = (a, b) => {
  const R = 6371, rad = (g) => g * Math.PI / 180;
  const dLa = rad(b[0] - a[0]), dLo = rad(b[1] - a[1]);
  const h = Math.sin(dLa / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLo / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};
const cidadeDoEmp = (nome) => { const c = String(nome || "").split(/\s+-\s+/)[0]; return norm(c); };

/** Puro: quais (fila, unidade) casam. geo = { "CIDADE|UF": [lat, lon] }. */
function casar(fila, unidades, geo) {
  const G = geo || {};
  const out = [];
  (unidades || []).forEach((u) => {
    const empId = String(u.enterpriseId == null ? "" : u.enterpriseId);
    const cEmp = cidadeDoEmp(u.enterpriseName);
    const pEmp = G[cEmp + "|SP"] || Object.keys(G).filter((k) => k.split("|")[0] === cEmp).map((k) => G[k])[0] || null;
    (fila || []).forEach((f) => {
      const emps = Array.isArray(f.empreendimentos) ? f.empreendimentos.map(String) : [];
      const porEmp = emps.length > 0 && emps.indexOf(empId) >= 0;
      let dist = null;
      const pCli = G[norm(f.cidade) + "|" + norm(f.uf || "SP")] || null;
      if (pEmp && pCli) dist = Math.round(km(pCli, pEmp) * 10) / 10;
      const porRaio = Number(f.raio_km) > 0 && dist != null && dist <= Number(f.raio_km);
      if (!porEmp && !porRaio) return;
      out.push({ fila_id: f.id, unidade: String(u.id), enterprise_id: empId || null, empreendimento: String(u.enterpriseName || "").slice(0, 160) || null,
        lote: String(u.name || "").slice(0, 60) || null, km: dist });
    });
  });
  return out;
}

async function cruzar(sb, unidades, hoje) {
  const dia = String(hoje || new Date().toISOString()).slice(0, 10);
  // Quem passou do "interesse até" sai da fila.
  const v = await sb.from("sdr_fila_espera").update({ status: "removido", atualizado_em: new Date().toISOString() }).eq("status", "ativo").lt("ate", dia);
  if (v && v.error) console.warn("[sdr-fila] validade: " + v.error.message);
  if (!unidades || !unidades.length) return { alertas: 0 };
  const r = await sb.from("sdr_fila_espera").select("id, cidade, uf, empreendimentos, raio_km, ate").eq("status", "ativo");
  if (r.error) throw new Error(r.error.message);
  const fila = (r.data || []).filter((f) => !f.ate || String(f.ate) >= dia);
  if (!fila.length) return { alertas: 0 };
  let geo = {};
  try {
    const g = await sb.from("configuracoes").select("valor").eq("chave", "settings/sdr_cidades_geo").maybeSingle();
    geo = (g && g.data && g.data.valor && g.data.valor.cidades) || {};
  } catch (e) { geo = {}; }
  const novos = casar(fila, unidades, geo);
  for (let i = 0; i < novos.length; i += 200) {
    const w = await sb.from("sdr_fila_alertas").upsert(novos.slice(i, i + 200), { onConflict: "fila_id,unidade", ignoreDuplicates: true });
    if (w && w.error) throw new Error(w.error.message);
  }
  return { alertas: novos.length };
}

module.exports = { casar, cruzar, cidadeDoEmp };
