/* Controle de comissão × relatório diário da Webro (12/12/2026).
   Cruza as comissões da Moura Leite no CV (por contrato) com as linhas "Moura Leite" do relatório detalhado da Webro,
   que a cobrança sobe todo dia em Contas a receber › Recebimentos Webro (configuracoes "webro_relatorio_detalhado").

   No relatório da Webro, uma linha com corretor Moura Leite pode ser:
   - a COMISSÃO: o valor bate (±R$ 0,05) com a comissão da Moura no CV (total ou uma parcela da programação);
   - a PARCELA DO CLIENTE baixada: qualquer outro valor (ex.: a parcela inteira que o cliente pagou).
   Situação de cada contrato:
   - recebida: comissão com status "pago" na Webro (já repassada);
   - disponivel: comissão "disponível" na Webro (o dinheiro está lá, falta o repasse);
   - a_receber: comissão do CV ainda sem linha na Webro;
   - nao_devida: contrato cancelado no CV (a comissão deixa de ser devida);
   - divergencia: cancelado no CV, mas a comissão aparece disponível/paga na Webro.
   Funções puras: sem rede e sem banco. */
(function (raiz) {
  "use strict";

  const TOL = 0.05;
  const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
  const perto = (a, b) => Math.abs((Number(a) || 0) - (Number(b) || 0)) <= TOL;

  function fold(s) {
    return String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/[^A-Z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
  }

  /** Mesmo nome: igual sem acento, ou mesmo primeiro e último nome. */
  function mesmoNome(a, b) {
    const fa = fold(a), fb = fold(b);
    if (!fa || !fb) return false;
    if (fa === fb) return true;
    const ta = fa.replace(/[0-9]/g, " ").split(" ").filter(Boolean), tb = fb.replace(/[0-9]/g, " ").split(" ").filter(Boolean);
    return ta.length > 1 && tb.length > 1 && ta[0] === tb[0] && ta[ta.length - 1] === tb[tb.length - 1];
  }

  function chaveNome(nome) {
    const t = fold(nome).replace(/[0-9]/g, " ").split(" ").filter(Boolean);
    return t.length ? t[0] + "|" + t[t.length - 1] : "";
  }

  /** Chaves da unidade: inteira e só o último pedaço ("BLOCO 01 - P-06" -> P6), sem zero à esquerda. */
  function chavesUnidade(u) {
    const norm = (s) => fold(s).split(" ").filter(Boolean).map((t) => t.replace(/^0+(?=\d)/, "")).join("");
    const partes = String(u || "").split(/\s+-\s+/).map((p) => p.trim()).filter(Boolean);
    const out = new Set();
    if (u) out.add(norm(u));
    if (partes.length > 1) {
      out.add(norm(partes[partes.length - 1]));
      if (/^BLOCO/i.test(partes[0])) out.add(norm(partes.slice(1).join(" ")));
    }
    out.delete("");
    return out;
  }

  function mesmaUnidade(a, b) {
    const ka = chavesUnidade(a);
    if (!ka.size) return false;
    for (const k of chavesUnidade(b)) if (ka.has(k)) return true;
    return false;
  }

  /** Valor da linha da Webro que conta como comissão: Comissão_disponível quando houver, senão Comissão_original. */
  function valorWebro(w) {
    const d = Number(w && w.disponivel);
    return d > 0 ? d : Number(w && w.comissao) || 0;
  }

  function statusWebro(w) {
    if (w && w.repassado) return "pago";
    const s = fold(w && w.status);
    if (!s || s === "DISPONIVEL") return "disponivel";
    return s.toLowerCase();
  }

  /**
   * contratos: [{ contrato, empreendimento, unidade, pagador, mouraValor, cancelada, programacao:[{valor, vencimento, beneficiario}] }]
   * rel: { quando, arquivo, por, linhas:[{ repassado, dataRepasse, empreendimento, unidade, parcela, comissao, disponivel, pagador, status }] }
   */
  /** Mesmo empreendimento: mesmo código (ex.: 17701) quando os dois têm, senão um nome contém o outro. */
  function mesmoEmp(a, b) {
    const cod = (x) => { const m = String(x || "").match(/\b(\d{4,6})\b/); return m ? m[1] : ""; };
    const ca = cod(a), cb = cod(b);
    if (ca && cb) return ca === cb;
    const na = fold(a).replace(/[0-9]/g, " ").replace(/\s+/g, " ").trim(), nb = fold(b).replace(/[0-9]/g, " ").replace(/\s+/g, " ").trim();
    return !!na && !!nb && ((" " + na + " ").indexOf(" " + nb + " ") >= 0 || (" " + nb + " ").indexOf(" " + na + " ") >= 0);
  }

  function cruzar(contratos, rel) {
    const linhas = (rel && Array.isArray(rel.linhas) ? rel.linhas : []).map((w, i) => Object.assign({ _i: i }, w));
    const porNome = new Map();
    linhas.forEach((w) => {
      const k = chaveNome(w.pagador);
      if (!k) return;
      if (!porNome.has(k)) porNome.set(k, []);
      porNome.get(k).push(w);
    });
    const usadas = new Set();
    const vistas = new Set();
    const alvoDe = (c) => [r2(c.mouraValor)].concat((c.programacao || []).map((p) => r2(p.valor))).filter((v) => v > 0);
    // 1ª passada: mesmo cliente e mesma unidade.
    const cands = (contratos || []).map((c) => {
      const cand = (porNome.get(chaveNome(c.pagador)) || []).filter((w) => mesmoNome(w.pagador, c.pagador) && mesmaUnidade(w.unidade, c.unidade));
      cand.forEach((w) => vistas.add(w._i));
      return cand;
    });
    // 29/12/2026 (Israel, título 18440): contrato aditado/trocado de cliente: a Webro traz o cliente novo e o CV o
    // anterior. Linha que sobrou liga ao contrato do mesmo empreendimento e unidade se o valor for a comissão da Moura.
    const porUnidade = new Set();
    linhas.forEach((w) => {
      if (vistas.has(w._i)) return;
      const ok = (contratos || []).map((c, i) => ({ c, i })).filter(({ c }) => mesmaUnidade(w.unidade, c.unidade) && mesmoEmp(w.empreendimento, c.empreendimento)
        && alvoDe(c).some((a) => perto(a, valorWebro(w)) || perto(a, w.comissao)));
      if (!ok.length) return;
      const esc = ok.find(({ c }) => !c.cancelada) || ok[0];
      cands[esc.i].push(w); vistas.add(w._i); porUnidade.add(esc.i);
    });
    const out = (contratos || []).map((c, iC) => {
      const moura = r2(c.mouraValor);
      const alvo = alvoDe(c);
      const cand = cands[iC];
      const comissao = [], parcelasCliente = [];
      cand.forEach((w) => {
        const v = valorWebro(w);
        const ehComissao = !usadas.has(w._i) && (alvo.some((a) => perto(a, v)) || alvo.some((a) => perto(a, w.comissao)));
        if (ehComissao) { usadas.add(w._i); comissao.push(w); } else parcelasCliente.push(w);
      });
      const soma = (st) => r2(comissao.filter((w) => statusWebro(w) === st).reduce((t, w) => t + valorWebro(w), 0));
      const recebido = Math.min(moura || Infinity, soma("pago"));
      const disponivel = soma("disponivel");
      const aReceber = Math.max(0, r2(moura - recebido - disponivel));
      let situacao, motivo = "";
      if (c.cancelada) {
        if (comissao.length) {
          situacao = "divergencia";
          motivo = "Cancelado no CV, mas a comissão está " + (disponivel ? "disponível" : "paga") + " na Webro";
        } else {
          situacao = "nao_devida";
          motivo = "Contrato cancelado no CV: a comissão não é mais devida";
        }
      } else if (disponivel > 0) {
        situacao = "disponivel";
      } else if (recebido > 0 && aReceber <= TOL) {
        situacao = "recebida";
      } else {
        situacao = "a_receber";
        if (recebido > 0) motivo = "Parte já repassada pela Webro";
      }
      if (porUnidade.has(iC) && !motivo) motivo = "Cliente diferente no CV (contrato aditado?): ligado pela unidade";
      const repasses = comissao.map((w) => w.dataRepasse).filter(Boolean).sort();
      return {
        contrato: c.contrato, empreendimento: c.empreendimento, unidade: c.unidade, pagador: c.pagador,
        mouraValor: moura, cancelada: !!c.cancelada, situacao, motivo,
        recebido: r2(recebido), disponivel, aReceber: c.cancelada ? 0 : aReceber,
        webroValor: r2(comissao.reduce((t, w) => t + valorWebro(w), 0)),
        dataRepasse: repasses.length ? repasses[repasses.length - 1] : "",
        comissaoWebro: comissao.map(resumoLinha),
        parcelasCliente: parcelasCliente.map(resumoLinha),
        programacao: c.programacao || [],
        beneficiariosDetalhe: c.beneficiariosDetalhe || []
      };
    });
    // Linhas Moura Leite da Webro sem nenhum contrato do mesmo cliente e unidade no CV.
    const soWebro = linhas.filter((w) => !vistas.has(w._i)).map(resumoLinha);
    const tot = (st) => {
      const l = out.filter((x) => x.situacao === st);
      const campo = st === "recebida" ? "recebido" : st === "disponivel" ? "disponivel" : st === "a_receber" ? "aReceber" : "mouraValor";
      return { n: l.length, valor: r2(l.reduce((t, x) => t + (Number(x[campo]) || 0), 0)) };
    };
    return {
      contratos: out,
      soWebro,
      totais: {
        recebida: tot("recebida"), disponivel: tot("disponivel"), a_receber: tot("a_receber"),
        nao_devida: tot("nao_devida"), divergencia: tot("divergencia"),
        soWebro: { n: soWebro.length, valor: r2(soWebro.reduce((t, w) => t + (Number(w.valor) || 0), 0)) }
      }
    };
  }

  function resumoLinha(w) {
    return {
      status: statusWebro(w), valor: r2(valorWebro(w)), comissaoOriginal: r2(w.comissao),
      dataRepasse: w.dataRepasse || "", pagamento: w.pagamento || "", vencimento: w.vencimento || "",
      parcela: w.parcela || "", unidade: w.unidade || "", empreendimento: w.empreendimento || "", pagador: w.pagador || ""
    };
  }

  const api = { cruzar, mesmoEmp, mesmoNome, chaveNome, chavesUnidade, mesmaUnidade, valorWebro, statusWebro, TOL };
  if (typeof module === "object" && module.exports) module.exports = api;
  else raiz.ComissaoWebroCore = api;
})(typeof window !== "undefined" ? window : this);
