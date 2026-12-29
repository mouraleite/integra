/**
 * 29/12/2026: valor de face de cada parcela em aberto por centro de custo e dia (lib/carteira-core parcelasAbertas),
 * no Storage "arquivos/carteira-snap/<AAAA-MM-DD>/<cc>.json". Sem nome nem CPF. Base do batimento da repactuação
 * (api/_lib/carteira-repactuacao.js). Guarda 7 dias.
 */
const PASTA = "carteira-snap";
const DIAS_GUARDA = 7;
const caminho = (dia, cc) => PASTA + "/" + dia + "/" + String(cc).replace(/[^\w-]/g, "_") + ".json";

async function gravar(D, dia, cc, mapa) {
  const r = await D.storage.from("arquivos").upload(caminho(dia, cc), Buffer.from(JSON.stringify(mapa || {})), { contentType: "application/json", upsert: true });
  if (r.error) throw new Error(r.error.message);
}
async function ler(D, dia, cc) {
  const r = await D.storage.from("arquivos").download(caminho(dia, cc));
  if (r.error || !r.data) return null;
  try { return JSON.parse(Buffer.from(await r.data.arrayBuffer()).toString("utf8")); } catch (e) { return null; }
}
/** Apaga as pastas de dias com mais de 7 dias antes de hoje. */
async function limpar(D, hoje) {
  const lim = new Date(Date.parse(hoje + "T12:00:00Z") - DIAS_GUARDA * 864e5).toISOString().slice(0, 10);
  const r = await D.storage.from("arquivos").list(PASTA, { limit: 100 });
  const velhas = ((r && r.data) || []).map((x) => x.name).filter((n) => /^\d{4}-\d{2}-\d{2}$/.test(n) && n < lim);
  for (const dia of velhas) {
    const f = await D.storage.from("arquivos").list(PASTA + "/" + dia, { limit: 1000 });
    const nomes = ((f && f.data) || []).map((x) => PASTA + "/" + dia + "/" + x.name);
    if (nomes.length) await D.storage.from("arquivos").remove(nomes);
  }
  return velhas.length;
}
module.exports = { gravar, ler, limpar, caminho };
