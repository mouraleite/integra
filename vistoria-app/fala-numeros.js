// 13/12/2026: números grandes na fala, resumidos ("pouco mais de 193 milhões", "quase 33 milhões", "1,2 bilhão").
// O texto da tela não muda; isto vale só para o que é falado (voz da Azure e voz do celular).
(function (raiz) {
  const num = (s) => Number(String(s).replace(/\./g, "").replace(",", "."));
  const dec1 = (v) => (Math.floor(v * 10) / 10).toLocaleString("pt-BR", { maximumFractionDigits: 1 });

  function escala(v, unidade, sing, plur, proxima) {
    const x = v / unidade, i = Math.floor(x), f = x - i;
    const nome = (n) => (n === 1 ? sing : plur);
    if (f < 0.1) return `${i} ${nome(i)}`;
    if (f < 0.6) return `pouco mais de ${i} ${nome(i)}`;
    if (i + 1 >= 1000 && proxima) return `quase 1 ${proxima}`;
    return `quase ${i + 1} ${nome(i + 1)}`;
  }

  function resumir(v, dinheiro) {
    if (!Number.isFinite(v)) return null;
    if (v >= 1e9) { const b = v / 1e9; return `${dec1(b)} ${b < 2 ? "bilhão" : "bilhões"}`; }
    if (v >= 1e6) return escala(v, 1e6, "milhão", "milhões", "bilhão");
    if (v >= 1e3 && dinheiro) return escala(v, 1e3, "mil", "mil", "milhão");
    if (dinheiro) {
      const r = Math.floor(v), c = Math.round((v - r) * 100);
      const t = `${r} ${r === 1 ? "real" : "reais"}`;
      if (!r && c) return `${c} ${c === 1 ? "centavo" : "centavos"}`;
      return c ? `${t} e ${c} ${c === 1 ? "centavo" : "centavos"}` : t;
    }
    return null;
  }

  function falaNumeros(texto) {
    let t = String(texto || "");
    // "R$ 220 mil", "R$ 1,5 mi": já resumido, só tira o símbolo.
    t = t.replace(/R\$\s*(-?\d[\d.,]*)(?=\s*(?:mil|mi\b|milh|bi\b|bilh))/gi, "$1");
    // Valores em reais.
    t = t.replace(/(-?)R\$\s*(-?)(\d{1,3}(?:\.\d{3})+|\d+)(,\d{1,2})?/g, (m, s1, s2, int, dec) => {
      const v = num(int + (dec || ""));
      const r = resumir(v, true);
      return r ? (s1 || s2 ? "menos " : "") + r : m;
    });
    // Outros números com separador de milhar a partir de 1 milhão (ex.: VGV 193.411.076,30).
    t = t.replace(/\b\d{1,3}(?:\.\d{3}){2,}(?:,\d+)?\b/g, (m) => resumir(num(m), false) || m);
    return t;
  }

  // 13/12/2026 (Z67): Área do cliente: o valor exato, como está escrito ("R$ 50.809,07" → "50809 reais e 7 centavos").
  // Sem o ponto de milhar, que a voz pode ler como "ponto". O resumo (falaNumeros) fica só no Pergunte ao Integra.
  function falaExata(texto) {
    return String(texto || "").replace(/(-?)R\$\s*(-?)(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?/g, (m, s1, s2, int, dec) => {
      const r = Number(int.replace(/\./g, "")), c = dec ? Math.round(Number(dec.length === 1 ? dec + "0" : dec)) : 0;
      let t = r || !c ? `${r} ${r === 1 ? "real" : "reais"}` : "";
      if (c) t += (t ? " e " : "") + `${c} ${c === 1 ? "centavo" : "centavos"}`;
      return (s1 || s2 ? "menos " : "") + t;
    });
  }

  const api = { falaNumeros, falaExata };
  if (typeof module === "object" && module.exports) module.exports = api;
  else raiz.FalaNumeros = api;
})(typeof window !== "undefined" ? window : globalThis);
