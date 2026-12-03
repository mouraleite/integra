/* Central de e-mail: modelos visuais (HTML) da Moura Leite.
   O operador escreve o texto com as variáveis; o modelo só "veste" esse texto com cabeçalho, logo,
   resumo do título, botão da Central de Atendimento e rodapé. Usado no navegador (prévia do editor)
   e no servidor (api/_lib/central-email-enviar.js), para o e-mail sair igual à prévia.
   HTML de e-mail: tabelas de 600px e estilos inline (Outlook e Gmail ignoram CSS de <style>). */
(function (raiz) {
  const BASE = "https://integra-mouraleite.vercel.app/assets/marca/";
  const LOGO = BASE + "logo%20branca.png";
  const LOGO_COR = BASE + "logo%20moura%20leite%20loteamentos.png";
  const QR = BASE + "qr-central-atendimento.png";
  const WHATS = "https://wa.link/t5nrrb";
  const FONE = "4020-2109";
  const EMAIL = "recebimentos@mouraleite.com.br";
  const SITE = "https://www.mouraleite.com.br";
  const VERDE = "#105436";
  const VERDE_ESC = "#0c3d28";
  const LARANJA = "#f37021";
  const FONTE = "font-family:Arial,Helvetica,sans-serif;";

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[c]));
  }
  function val(v, k) {
    const x = v && v[k];
    return x == null || x === "" || x === "—" ? "" : String(x);
  }

  function pagina(fundo, miolo) {
    return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${fundo};${FONTE}"><tr><td align="center" style="padding:24px 12px;">`
      + `<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:100%;background:#ffffff;border-radius:10px;overflow:hidden;">${miolo}</table>`
      + `</td></tr></table>`;
  }
  function faixa(cor, altura) {
    return `<tr><td style="background:${cor};height:${altura}px;line-height:${altura}px;font-size:0;">&nbsp;</td></tr>`;
  }
  function cabecalho(v, extra) {
    const titulo = val(v, "titulo");
    return `<tr><td style="background:${VERDE};padding:22px 28px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>`
      + `<td style="vertical-align:middle;"><img src="${LOGO}" alt="Moura Leite" height="38" style="display:block;height:38px;border:0;"></td>`
      + `<td align="right" style="vertical-align:middle;color:#d6eadf;font-size:13px;${FONTE}">${extra || (titulo ? "Título " + esc(titulo) : "")}</td>`
      + `</tr></table></td></tr>` + faixa(LARANJA, 5);
  }
  function texto(corpo) {
    return `<tr><td style="padding:26px 28px 8px;color:#1f2937;font-size:15px;line-height:1.6;${FONTE}">${corpo}</td></tr>`;
  }
  function resumo(v) {
    const linhas = [["Cliente", val(v, "nome")], ["Empreendimento", val(v, "empreendimento")], ["Unidade", val(v, "unidade")],
      ["Título", val(v, "titulo")], ["Situação", val(v, "texto_abertas")]].filter((l) => l[1]);
    if (!linhas.length) return "";
    return `<tr><td style="padding:14px 28px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f4f7f5;border:1px solid #d6eadf;border-radius:8px;">`
      + linhas.map((l) => `<tr><td style="padding:7px 16px;color:#5b6b62;font-size:13px;${FONTE}">${esc(l[0])}</td><td align="right" style="padding:7px 16px;color:${VERDE};font-size:13px;font-weight:bold;${FONTE}">${esc(l[1])}</td></tr>`).join("")
      + `</table></td></tr>`;
  }
  function botao(rotulo) {
    return `<tr><td align="center" style="padding:18px 28px 6px;"><a href="${WHATS}" target="_blank" style="display:inline-block;background:${LARANJA};color:#ffffff;text-decoration:none;font-weight:bold;font-size:15px;padding:13px 30px;border-radius:6px;${FONTE}">${esc(rotulo || "Falar com a Central de Atendimento")}</a></td></tr>`;
  }
  function contatos(comQr) {
    const qr = comQr ? `<td width="120" style="padding-right:16px;vertical-align:middle;"><img src="${QR}" alt="QR Code da Central de Atendimento" width="110" height="110" style="display:block;width:110px;height:110px;border:0;"></td>` : "";
    return `<tr><td style="padding:16px 28px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid #e5ece8;border-radius:8px;"><tr><td style="padding:14px 16px;"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>${qr}`
      + `<td style="vertical-align:middle;color:#1f2937;font-size:13px;line-height:1.6;${FONTE}"><strong style="color:${VERDE};font-size:14px;">Central de Atendimento</strong><br>Telefone e WhatsApp: <strong>${FONE}</strong><br>E-mail: <a href="mailto:${EMAIL}" style="color:${VERDE};">${EMAIL}</a>${comQr ? "<br><span style=\"color:#5b6b62;\">Aponte a câmera do celular para o QR Code e fale conosco.</span>" : ""}</td>`
      + `</tr></table></td></tr></table></td></tr>`;
  }
  function aviso() {
    return `<tr><td style="padding:6px 28px 20px;color:#8a978f;font-size:11px;line-height:1.5;${FONTE}">Se o pagamento já foi feito, desconsidere esta mensagem. A Moura Leite nunca pede pagamento por links de terceiros: confirme sempre pelos canais oficiais acima.</td></tr>`;
  }
  function rodape() {
    return `<tr><td align="center" style="background:${VERDE_ESC};padding:16px 28px;color:#d6eadf;font-size:12px;${FONTE}">Moura Leite Loteamentos · <a href="${SITE}" target="_blank" style="color:#ffffff;text-decoration:none;">www.mouraleite.com.br</a></td></tr>` + faixa(LARANJA, 4);
  }

  const MODELOS = [
    {
      id: "classico",
      nome: "Clássico",
      descricao: "Cabeçalho verde com o logo, seu texto, resumo do título e botão da Central.",
      montar: (corpo, v) => pagina("#e9efeb", cabecalho(v) + texto(corpo) + resumo(v) + botao() + contatos(false) + aviso() + rodape())
    },
    {
      id: "destaque",
      nome: "Situação em destaque",
      descricao: "Faixa com a situação do título (parcelas em aberto) logo no topo, antes do texto.",
      montar: (corpo, v) => {
        const sit = val(v, "texto_abertas");
        const destaque = sit
          ? `<tr><td style="padding:22px 28px 0;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#fff4ec;border-left:5px solid ${LARANJA};border-radius:6px;"><tr><td style="padding:16px 18px;${FONTE}"><span style="color:#9a4a12;font-size:12px;text-transform:uppercase;letter-spacing:.5px;">Situação do título ${esc(val(v, "titulo"))}</span><br><span style="color:${VERDE};font-size:22px;font-weight:bold;">${esc(sit)}</span>${val(v, "vencimento") ? `<br><span style="color:#5b6b62;font-size:13px;">Vencimento mais antigo: ${esc(val(v, "vencimento"))}</span>` : ""}</td></tr></table></td></tr>`
          : "";
        return pagina("#e9efeb", cabecalho(v) + destaque + texto(corpo) + botao("Regularizar com a Central") + contatos(false) + aviso() + rodape());
      }
    },
    {
      id: "carta",
      nome: "Carta",
      descricao: "Visual de carta: logo colorido no topo, texto em destaque e assinatura da Moura Leite.",
      montar: (corpo, v) => {
        const topo = `<tr><td style="padding:26px 28px 10px;border-bottom:2px solid ${VERDE};"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td><img src="${LOGO_COR}" alt="Moura Leite" height="40" style="display:block;height:40px;border:0;"></td><td align="right" style="color:#5b6b62;font-size:12px;${FONTE}">${esc([val(v, "empreendimento"), val(v, "unidade")].filter(Boolean).join(" · "))}</td></tr></table></td></tr>`;
        const assinatura = `<tr><td style="padding:8px 28px 18px;color:#1f2937;font-size:14px;line-height:1.6;${FONTE}">Atenciosamente,<br><strong style="color:${VERDE};">Central de Atendimento Moura Leite</strong><br><span style="color:#5b6b62;">${FONE} · <a href="mailto:${EMAIL}" style="color:${VERDE};">${EMAIL}</a></span></td></tr>`;
        return pagina("#f3f4f2", faixa(VERDE, 6) + topo + texto(corpo) + assinatura + aviso() + rodape());
      }
    },
    {
      id: "qr",
      nome: "QR Code em destaque",
      descricao: "Seu texto com o QR Code da Central de Atendimento em destaque para falar pelo celular.",
      montar: (corpo, v) => pagina("#e9efeb", cabecalho(v) + texto(corpo) + contatos(true) + botao("Falar pelo WhatsApp") + aviso() + rodape())
    },
    {
      id: "passos",
      nome: "Passo a passo",
      descricao: "Seu texto seguido de 3 passos simples para regularizar, com o botão da Central.",
      montar: (corpo, v) => {
        const passos = [["1", "Fale com a Central", "Pelo WhatsApp ou telefone " + FONE + "."], ["2", "Escolha a melhor forma", "Boleto atualizado, Pix ou proposta de acordo."], ["3", "Pronto", "Com o pagamento, o título " + (val(v, "titulo") || "") + " volta a ficar em dia."]];
        const bloco = `<tr><td style="padding:10px 28px;">` + passos.map((p) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 8px;"><tr><td width="40" style="vertical-align:top;"><div style="width:30px;height:30px;line-height:30px;border-radius:15px;background:${VERDE};color:#ffffff;text-align:center;font-weight:bold;font-size:14px;${FONTE}">${p[0]}</div></td><td style="vertical-align:top;color:#1f2937;font-size:14px;line-height:1.5;${FONTE}"><strong style="color:${VERDE};">${esc(p[1])}</strong><br><span style="color:#5b6b62;">${esc(p[2])}</span></td></tr></table>`).join("") + `</td></tr>`;
        return pagina("#e9efeb", cabecalho(v) + texto(corpo) + bloco + botao() + contatos(false) + aviso() + rodape());
      }
    }
  ];

  function achar(id) {
    return MODELOS.find((m) => m.id === id) || null;
  }

  /** Veste o texto (HTML já com variáveis e quadro) com o modelo escolhido. Sem modelo, devolve o texto como veio. */
  function envolver(id, corpoHtml, v) {
    const m = achar(String(id || ""));
    return m ? m.montar(String(corpoHtml || ""), v || {}) : String(corpoHtml || "");
  }

  const api = { MODELOS, achar, envolver };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (raiz) raiz.CentralEmailModelos = api;
})(typeof window !== "undefined" ? window : null);
