/* 23/12/2026: Assistente de Anexos: documento enviado antes, reconhecido pelo arquivo, pela leitura do texto e pela
   assinatura (não só pela TAG). Funções puras, usadas pela tela (js/cobranca/anexos.js) e pelos testes.
   Nada aqui apaga ou envia nada ao Sienge. */
(function (raiz) {
  "use strict";

  function normalizar(t) {
    return String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
      .replace(/[^a-z0-9]+/g, " ").replace(/\s+/g, " ").trim();
  }

  // FNV-1a 32 bits → base36
  function fnv(s) {
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return h >>> 0;
  }

  /** Impressão do texto: até 128 menores hashes dos trechos de 5 palavras. Vazia com menos de 15 palavras. */
  function amostraTexto(texto, k) {
    const pal = normalizar(texto).split(" ").filter((w) => w.length > 1);
    if (pal.length < 15) return [];
    const vistos = new Set();
    for (let i = 0; i + 5 <= pal.length; i++) vistos.add(fnv(pal.slice(i, i + 5).join(" ")));
    return [...vistos].sort((a, b) => a - b).slice(0, k || 128).map((n) => n.toString(36));
  }

  /** Quanto do documento menor está no maior (0 a 1). Compara só a faixa de hashes que as duas amostras cobrem,
      assim a página de log da assinatura (texto a mais) não derruba a semelhança. */
  function semelhanca(a, b) {
    if (!a || !b || !a.length || !b.length) return null;
    const na = a.map((x) => parseInt(x, 36)), nb = b.map((x) => parseInt(x, 36));
    const teto = Math.min(Math.max.apply(null, na), Math.max.apply(null, nb));
    const fa = new Set(na.filter((x) => x <= teto)), fb = new Set(nb.filter((x) => x <= teto));
    const menor = Math.min(fa.size, fb.size);
    if (menor < 5) return null;
    let comuns = 0;
    fa.forEach((x) => { if (fb.has(x)) comuns++; });
    return comuns / menor;
  }

  const MARCAS = /clicksign|assinado (digitalmente|eletronicamente)|assinatura (digital|eletronica) (realizada|registrada|valida)|icp[ -]?brasil|log de assinatura|docusign|d4sign|zapsign|autentique|certificado digital/;

  /** Assinado? true/false para PDF; para imagem só true quando o texto traz marca de assinatura (senão null). */
  function assinado(o) {
    const bytes = String((o && o.bytesLatin1) || "");
    const texto = normalizar(o && o.texto);
    const pdf = !!(o && o.pdf);
    if (pdf && /\/Type\s*\/Sig\b|\/ByteRange\s*\[/.test(bytes)) return true;
    if (texto && MARCAS.test(texto)) return true;
    return pdf ? false : null;
  }

  /**
   * novo / anterior: { hash, amostra, assinado }.
   * "igual" | "mesmo-texto" | "versao-assinada" | "versao-sem-assinatura" | "diferente" | "sem-leitura".
   */
  function comparar(novo, anterior) {
    if (!novo || !anterior) return "sem-leitura";
    if (novo.hash && anterior.hash && novo.hash === anterior.hash) return "igual";
    const sim = semelhanca(novo.amostra, anterior.amostra);
    if (sim == null) return "sem-leitura";
    if (sim < 0.85) return "diferente";
    const an = novo.assinado, aa = anterior.assinado;
    if (an === true && aa === false) return "versao-assinada";
    if (an === false && aa === true) return "versao-sem-assinatura";
    return "mesmo-texto";
  }

  /** TIME RELACIONAMENTO e SUPERVISOR RELACIONAMENTO: só alerta, não bloqueia. */
  function ehRelacionamento(perfil) {
    return normalizar(perfil).indexOf("relacionamento") >= 0;
  }

  /** Bloqueia só para quem não é do relacionamento, e só se o mesmo documento ainda está na unidade/cliente. */
  function decisao(o) {
    const r = o && o.resultado;
    const duplicado = r === "igual" || r === "mesmo-texto";
    if (!duplicado) return r === "diferente" || r === "sem-leitura" || r === "versao-sem-assinatura" ? "avisar" : (r === "versao-assinada" ? "informar" : "nada");
    if (o.relacionamento) return "avisar";
    return o.aindaNoSienge ? "bloquear" : "avisar";
  }

  const API = { normalizar, amostraTexto, semelhanca, assinado, comparar, ehRelacionamento, decisao };
  if (typeof module !== "undefined" && module.exports) module.exports = API;
  if (raiz) raiz.AnexosDup = API;
})(typeof window !== "undefined" ? window : null);
