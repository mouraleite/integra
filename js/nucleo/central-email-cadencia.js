/* 30/12/2026 (Israel): cadência entre templates da mesma tag (ex.: Acordo Judicial 5 → 15 → 25 dias).
   Grupo = templates de régua (dias de atraso) da mesma tag, para inadimplentes, enviados ao cliente (não "fixo").
   - Forçar envio em lote: cada cliente recebe só o passo mais próximo do atraso dele (o maior passo com dias <= atraso);
     quem recebeu qualquer passo do grupo há menos de INTERVALO dias fica de fora.
   - Régua automática: entre um passo e o próximo, pelo menos INTERVALO dias. Quem recebeu um passo (forçado ou não)
     e ficou esperando recebe o passo seguinte assim que completar o intervalo, mesmo passado o dia exato
     (alcança o atraso de quem entrou pelo Forçar envio). Sem envio recente do grupo, vale o dia exato da régua.
   Usado no navegador (central-email.js) e nos testes. */
(function (raiz) {
  const INTERVALO = 10;
  const JANELA_HIST = 60; // dias de histórico considerados (o episódio de atraso em curso)

  function diasEntre(a, b) {
    const da = Date.parse(String(a).slice(0, 10) + "T12:00:00Z"), db = Date.parse(String(b).slice(0, 10) + "T12:00:00Z");
    if (!Number.isFinite(da) || !Number.isFinite(db)) return Infinity;
    return Math.round((db - da) / 864e5);
  }

  /** Templates do mesmo grupo de cadência de t (incluindo t), em ordem de dias. Menos de 2 = sem cadência. */
  function grupo(t, todos, gatilhoDe, situacaoDe) {
    if (!t || t.tag === "todas" || !Number.isFinite(Number(t.tag))) return [];
    const ok = (x) => x && String(x.tag) === String(t.tag) && x.destino !== "fixo" && gatilhoDe(x) === "dias_vencido"
      && situacaoDe(x) === "inadimplentes" && x.status === "aprovado" && Number.isFinite(Number(x.diasVencido));
    if (!ok(t)) return [];
    const g = (todos || []).filter(ok).sort((a, b) => Number(a.diasVencido) - Number(b.diasVencido));
    return g.length >= 2 ? g : [];
  }

  /** Passo mais próximo do atraso: o de maior dias que ainda é <= atraso. */
  function passoDoAtraso(g, atraso) {
    let r = null;
    g.forEach((x) => { if (Number(atraso) >= Number(x.diasVencido)) r = x; });
    return r;
  }

  /** Último envio do grupo para o cliente/título: { templateId, dia } ou null. hist = [{ templateId, dia }]. */
  function ultimoDoGrupo(g, hist) {
    const ids = new Set(g.map((x) => String(x.id)));
    let u = null;
    (hist || []).forEach((h) => { if (h && ids.has(String(h.templateId)) && (!u || String(h.dia) > String(u.dia))) u = h; });
    return u;
  }

  /** Forçar envio em lote: o cliente com este atraso recebe o template t agora? */
  function forcarPode(t, g, atraso, hist, hoje) {
    if (!g.length) return true;
    const p = passoDoAtraso(g, atraso);
    if (!p || String(p.id) !== String(t.id)) return false;
    const u = ultimoDoGrupo(g, hist);
    return !(u && diasEntre(u.dia, hoje) < INTERVALO);
  }

  /** Régua automática. exato = o cliente está no dia do template (regra normal).
      Devolve true quando deve receber t hoje. */
  function reguaPode(t, g, atraso, hist, hoje, exato) {
    if (!g.length) return !!exato;
    const u = ultimoDoGrupo(g, hist);
    const desde = u ? diasEntre(u.dia, hoje) : Infinity;
    const i = u ? g.findIndex((x) => String(x.id) === String(u.templateId)) : -1;
    // Sem envio recente do grupo, ou o cliente pagou depois do último (atraso menor do que teria em atraso contínuo):
    // episódio novo, vale a régua normal (dia exato).
    const novoEpisodio = !u || desde > JANELA_HIST || i < 0 || Number(atraso) < Number(g[i].diasVencido) + desde;
    if (novoEpisodio) return !!exato;
    if (desde < INTERVALO) return false; // espera o intervalo
    // Mesmo episódio: só o passo seguinte ao último enviado, assim que o atraso chega nele (não pula passo).
    const proximo = g[i + 1];
    return !!proximo && String(proximo.id) === String(t.id) && Number(atraso) >= Number(t.diasVencido);
  }

  const api = { INTERVALO, JANELA_HIST, diasEntre, grupo, passoDoAtraso, ultimoDoGrupo, forcarPode, reguaPode };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (raiz) raiz.CentralEmailCadencia = api;
})(typeof window !== "undefined" ? window : null);
