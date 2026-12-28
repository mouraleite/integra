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
  // Rodapé com código próprio (visualmente igual ao verde escuro) para a troca de cor acertar só a faixa de baixo.
  const RODAPE = "#0c3d29";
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
    return `<tr><td align="center" style="background:${RODAPE};padding:16px 28px;color:#d6eadf;font-size:12px;${FONTE}">Moura Leite Loteamentos · <a href="${SITE}" target="_blank" style="color:#ffffff;text-decoration:none;">www.mouraleite.com.br</a></td></tr>` + faixa(LARANJA, 4);
  }
  /* Peças usadas pelos modelos 6 a 20. */
  function topoCor(fundo, logo, direita, corDireita) {
    return `<tr><td style="background:${fundo};padding:20px 28px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>`
      + `<td style="vertical-align:middle;"><img src="${logo}" alt="Moura Leite" height="36" style="display:block;height:36px;border:0;"></td>`
      + `<td align="right" style="vertical-align:middle;color:${corDireita || "#ffffff"};font-size:13px;${FONTE}">${direita || ""}</td>`
      + `</tr></table></td></tr>`;
  }
  function faixaAviso(fundo, borda, corRot, rotulo, corTexto, textoGrande, sub) {
    return `<tr><td style="padding:22px 28px 0;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${fundo};border-left:5px solid ${borda};border-radius:6px;"><tr><td style="padding:14px 18px;${FONTE}">`
      + `<span style="color:${corRot};font-size:12px;text-transform:uppercase;letter-spacing:.5px;font-weight:bold;">${rotulo}</span>`
      + (textoGrande ? `<br><span style="color:${corTexto};font-size:20px;font-weight:bold;">${textoGrande}</span>` : "")
      + (sub ? `<br><span style="color:#5b6b62;font-size:13px;">${sub}</span>` : "")
      + `</td></tr></table></td></tr>`;
  }
  function tituloGrande(txt, cor, alinhar) {
    return txt ? `<tr><td align="${alinhar || "left"}" style="padding:26px 28px 0;color:${cor || VERDE};font-size:22px;font-weight:bold;line-height:1.3;${FONTE}">${txt}</td></tr>` : "";
  }
  function divisor() {
    return `<tr><td style="padding:6px 28px;"><div style="border-top:1px solid #e5ece8;height:1px;line-height:1px;font-size:0;">&nbsp;</div></td></tr>`;
  }
  function canais() {
    const tile = (rot, sub, href, cor) => `<td width="33%" align="center" style="padding:0 4px;"><a href="${href}" target="_blank" style="display:block;background:${cor};color:#ffffff;text-decoration:none;border-radius:8px;padding:14px 6px;${FONTE}"><strong style="font-size:14px;">${rot}</strong><br><span style="font-size:12px;color:#eef7f2;">${sub}</span></a></td>`;
    return `<tr><td style="padding:14px 24px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>`
      + tile("WhatsApp", FONE, WHATS, VERDE) + tile("Telefone", FONE, "tel:" + FONE.replace(/\D/g, ""), VERDE_ESC) + tile("E-mail", "Central", "mailto:" + EMAIL, LARANJA)
      + `</tr></table></td></tr>`;
  }
  function linhaTempo(v) {
    const pts = [["Parcela mais antiga em aberto", val(v, "vencimento")], ["Último pagamento", val(v, "ultimo_pagamento")],
      ["Próxima parcela", [val(v, "ordinal_proxima"), val(v, "vencimento_proxima")].filter(Boolean).join(" · ")]].filter((p) => p[1]);
    if (!pts.length) return "";
    return `<tr><td style="padding:12px 28px;">` + pts.map((p, i) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>`
      + `<td width="28" style="vertical-align:top;"><div style="width:14px;height:14px;border-radius:7px;background:${i === 0 ? LARANJA : VERDE};margin-top:3px;font-size:0;line-height:0;">&nbsp;</div>${i < pts.length - 1 ? `<div style="width:2px;height:26px;background:#d6eadf;margin-left:6px;font-size:0;line-height:0;">&nbsp;</div>` : ""}</td>`
      + `<td style="vertical-align:top;padding-bottom:6px;${FONTE}"><span style="color:#5b6b62;font-size:12px;">${esc(p[0])}</span><br><strong style="color:${VERDE};font-size:14px;">${esc(p[1])}</strong></td></tr></table>`).join("") + `</td></tr>`;
  }
  function fichaImovel(v) {
    // 28/12/2026 (pedido do Israel): sem a cidade, que já vem no nome do empreendimento. Empreendimento na linha inteira.
    const emp = val(v, "empreendimento");
    const itens = [["Unidade", val(v, "unidade")], ["Título", val(v, "titulo")]].filter((l) => l[1]);
    if (!itens.length && !emp) return "";
    const cel = (l, span) => `<td ${span ? 'colspan="2"' : 'width="50%"'} style="padding:8px 10px;vertical-align:top;${FONTE}"><span style="color:#8a978f;font-size:11px;text-transform:uppercase;letter-spacing:.5px;">${esc(l[0])}</span><br><strong style="color:${VERDE};font-size:15px;">${esc(l[1])}</strong></td>`;
    let linhas = emp ? `<tr>${cel(["Empreendimento", emp], true)}</tr>` : "";
    for (let i = 0; i < itens.length; i += 2) linhas += `<tr>${cel(itens[i])}${itens[i + 1] ? cel(itens[i + 1]) : "<td></td>"}</tr>`;
    return `<tr><td style="padding:18px 28px 4px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid #d6eadf;border-radius:8px;background:#fbfdfc;">${linhas}</table></td></tr>`;
  }
  function opcoes() {
    const it = [["Boleto atualizado", "Enviamos o boleto com o valor corrigido até a data combinada."], ["Pix", "Pagamento na hora, com confirmação rápida."], ["Proposta de acordo", "Avaliamos com você uma condição que caiba no seu orçamento."]];
    return `<tr><td style="padding:8px 28px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">`
      + it.map((x) => `<tr><td style="padding:8px 12px;border:1px solid #e5ece8;border-radius:6px;background:#ffffff;${FONTE}"><strong style="color:${VERDE};font-size:14px;">${esc(x[0])}</strong><br><span style="color:#5b6b62;font-size:13px;">${esc(x[1])}</span></td></tr><tr><td style="height:6px;line-height:6px;font-size:0;">&nbsp;</td></tr>`).join("")
      + `</table></td></tr>`;
  }
  function assinatura(fecho) {
    return `<tr><td style="padding:8px 28px 18px;color:#1f2937;font-size:14px;line-height:1.6;${FONTE}">${fecho || "Atenciosamente,"}<br><strong style="color:${VERDE};">Central de Atendimento Moura Leite</strong><br><span style="color:#5b6b62;">${FONE} · <a href="mailto:${EMAIL}" style="color:${VERDE};">${EMAIL}</a></span></td></tr>`;
  }
  function rodapeClaro() {
    return `<tr><td align="center" style="padding:14px 28px;border-top:1px solid #e5ece8;color:#8a978f;font-size:11px;${FONTE}">Moura Leite Loteamentos · <a href="${SITE}" target="_blank" style="color:${VERDE};text-decoration:none;">www.mouraleite.com.br</a> · ${FONE}</td></tr>`;
  }
  function tituloDe(v) {
    const t = val(v, "titulo");
    return t ? "Título " + esc(t) : "";
  }
  /* Peças usadas pelos modelos 21 a 50. */
  function mk(id, nome, descricao, montar) { return { id, nome, descricao, montar }; }
  function cabecalhoCentro(fundo, logo, sub) {
    return `<tr><td align="center" style="background:${fundo};padding:22px 28px;${FONTE}"><img src="${logo}" alt="Moura Leite" height="40" style="display:inline-block;height:40px;border:0;">${sub ? `<br><span style="color:${fundo === "#ffffff" ? "#5b6b62" : "#d6eadf"};font-size:12px;">${sub}</span>` : ""}</td></tr>`;
  }
  function botaoCor(rotulo, cor, href) {
    return `<tr><td align="center" style="padding:18px 28px 6px;"><a href="${href || WHATS}" target="_blank" style="display:inline-block;background:${cor};color:#ffffff;text-decoration:none;font-weight:bold;font-size:15px;padding:13px 30px;border-radius:6px;${FONTE}">${esc(rotulo)}</a></td></tr>`;
  }
  function botaoDuplo() {
    const b = (rot, cor, href) => `<td align="center" width="50%" style="padding:0 6px;"><a href="${href}" target="_blank" style="display:block;background:${cor};color:#ffffff;text-decoration:none;font-weight:bold;font-size:14px;padding:13px 8px;border-radius:6px;${FONTE}">${rot}</a></td>`;
    return `<tr><td style="padding:16px 22px 6px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>`
      + b("Chamar no WhatsApp", LARANJA, WHATS) + b("Ligar " + FONE, VERDE, "tel:" + FONE.replace(/\D/g, "")) + `</tr></table></td></tr>`;
  }
  function destaques(itens) {
    const it = itens.filter((x) => x[1]);
    if (!it.length) return "";
    const w = Math.floor(100 / it.length);
    return `<tr><td style="padding:20px 22px 4px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>`
      + it.map((x) => `<td width="${w}%" style="padding:0 6px;vertical-align:top;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f4f7f5;border:1px solid #d6eadf;border-radius:8px;"><tr><td align="center" style="padding:12px 6px;${FONTE}"><span style="color:#8a978f;font-size:11px;text-transform:uppercase;letter-spacing:.5px;">${esc(x[0])}</span><br><strong style="color:${VERDE};font-size:15px;">${esc(x[1])}</strong></td></tr></table></td>`).join("")
      + `</tr></table></td></tr>`;
  }
  function faixaTitulo(v) {
    const partes = [tituloDe(v), val(v, "unidade") ? "Unidade " + esc(val(v, "unidade")) : "", esc(val(v, "empreendimento"))].filter(Boolean);
    return partes.length ? `<tr><td align="center" style="background:#e7f6ee;padding:12px 28px;color:${VERDE};font-size:14px;font-weight:bold;${FONTE}">${partes.join(" · ")}</td></tr>` : "";
  }
  function qrRodape() {
    return `<tr><td style="padding:14px 28px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f4f7f5;border-radius:8px;"><tr>`
      + `<td width="96" style="padding:12px;"><img src="${QR}" alt="QR Code da Central de Atendimento" width="80" height="80" style="display:block;width:80px;height:80px;border:0;"></td>`
      + `<td style="padding:12px 12px 12px 0;color:#1f2937;font-size:13px;line-height:1.5;${FONTE}"><strong style="color:${VERDE};">Prefere pelo celular?</strong><br>Aponte a câmera para o QR Code e fale com a Central de Atendimento pelo WhatsApp.</td>`
      + `</tr></table></td></tr>`;
  }
  function destaqueData(rotulo, valor, sub) {
    return valor ? `<tr><td align="center" style="padding:22px 28px 0;"><table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border:2px solid ${LARANJA};border-radius:10px;"><tr><td align="center" style="padding:12px 28px;${FONTE}"><span style="color:#9a4a12;font-size:12px;text-transform:uppercase;letter-spacing:.5px;">${rotulo}</span><br><strong style="color:${VERDE};font-size:24px;">${esc(valor)}</strong>${sub ? `<br><span style="color:#5b6b62;font-size:12px;">${sub}</span>` : ""}</td></tr></table></td></tr>` : "";
  }
  function paginaBorda(fundo, borda, miolo) {
    return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${fundo};${FONTE}"><tr><td align="center" style="padding:24px 12px;">`
      + `<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:100%;background:#ffffff;border:3px solid ${borda};border-radius:12px;overflow:hidden;">${miolo}</table>`
      + `</td></tr></table>`;
  }
  function compacto(miolo) {
    return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#e9efeb;${FONTE}"><tr><td align="center" style="padding:16px 8px;">`
      + `<table role="presentation" width="440" cellpadding="0" cellspacing="0" border="0" style="width:440px;max-width:100%;background:#ffffff;border-radius:10px;overflow:hidden;">${miolo}</table></td></tr></table>`;
  }
  function textoEstreito(corpo) {
    return `<tr><td style="padding:20px 20px 6px;color:#1f2937;font-size:15px;line-height:1.6;${FONTE}">${corpo}</td></tr>`;
  }
  function situacaoDe(v) {
    return [["Situação", val(v, "texto_abertas")], ["Em aberto desde", val(v, "vencimento")], ["Último pagamento", val(v, "ultimo_pagamento")]];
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
    },
    {
      id: "minimalista",
      nome: "Minimalista",
      descricao: "Fundo branco, logo colorido, sem caixas: só o texto e um link para a Central.",
      montar: (corpo, v) => pagina("#ffffff", topoCor("#ffffff", LOGO_COR, tituloDe(v), "#5b6b62") + divisor() + texto(corpo)
        + `<tr><td style="padding:6px 28px 18px;${FONTE}font-size:14px;"><a href="${WHATS}" target="_blank" style="color:${LARANJA};font-weight:bold;text-decoration:none;">Falar com a Central de Atendimento &rarr;</a></td></tr>` + aviso() + rodapeClaro())
    },
    {
      id: "laranja",
      nome: "Cabeçalho laranja",
      descricao: "Cabeçalho laranja com o logo branco, seu texto, resumo do título e botão verde.",
      montar: (corpo, v) => pagina("#fbf1ea", topoCor(LARANJA, LOGO, tituloDe(v)) + faixa(VERDE, 5) + texto(corpo) + resumo(v)
        + `<tr><td align="center" style="padding:18px 28px 6px;"><a href="${WHATS}" target="_blank" style="display:inline-block;background:${VERDE};color:#ffffff;text-decoration:none;font-weight:bold;font-size:15px;padding:13px 30px;border-radius:6px;${FONTE}">Falar com a Central de Atendimento</a></td></tr>`
        + contatos(false) + aviso() + rodape())
    },
    {
      id: "resumo-topo",
      nome: "Resumo no topo",
      descricao: "Resumo do título (cliente, imóvel e situação) antes do texto, para o cliente ver tudo de cara.",
      montar: (corpo, v) => pagina("#e9efeb", cabecalho(v) + resumo(v).replace("padding:14px 28px;", "padding:22px 28px 4px;") + texto(corpo) + botao() + contatos(false) + aviso() + rodape())
    },
    {
      id: "linha-tempo",
      nome: "Linha do tempo",
      descricao: "Mostra parcela mais antiga em aberto, último pagamento e próxima parcela em linha do tempo.",
      montar: (corpo, v) => pagina("#e9efeb", cabecalho(v) + texto(corpo) + tituloGrande("Seu título em datas", VERDE).replace("font-size:22px", "font-size:16px") + linhaTempo(v) + botao() + contatos(false) + aviso() + rodape())
    },
    {
      id: "duas-colunas",
      nome: "Duas colunas",
      descricao: "Texto à esquerda e, à direita, coluna com o imóvel e os contatos da Central.",
      montar: (corpo, v) => {
        const lado = [["Empreendimento", val(v, "empreendimento")], ["Unidade", val(v, "unidade")], ["Título", val(v, "titulo")], ["Situação", val(v, "texto_abertas")]].filter((l) => l[1])
          .map((l) => `<span style="color:#8a978f;font-size:11px;text-transform:uppercase;">${esc(l[0])}</span><br><strong style="color:${VERDE};font-size:13px;">${esc(l[1])}</strong><br><br>`).join("");
        const miolo = `<tr><td style="padding:22px 20px 8px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>`
          + `<td style="vertical-align:top;padding:0 14px 0 8px;color:#1f2937;font-size:14px;line-height:1.6;${FONTE}">${corpo}</td>`
          + `<td width="170" style="vertical-align:top;background:#f4f7f5;border-radius:8px;padding:14px;${FONTE}">${lado}<strong style="color:${VERDE};font-size:13px;">Central de Atendimento</strong><br><span style="color:#1f2937;font-size:12px;">${FONE}<br><a href="mailto:${EMAIL}" style="color:${VERDE};">${EMAIL}</a></span></td>`
          + `</tr></table></td></tr>`;
        return pagina("#e9efeb", cabecalho(v) + miolo + botao() + aviso() + rodape());
      }
    },
    {
      id: "lembrete",
      nome: "Lembrete amigável",
      descricao: "Faixa verde-clara \"Lembrete\" no topo, tom leve, para atrasos curtos.",
      montar: (corpo, v) => pagina("#eef6f1", cabecalho(v) + faixaAviso("#eaf6ef", VERDE, VERDE, "Lembrete", VERDE, val(v, "texto_abertas") ? esc(val(v, "texto_abertas")) : "", val(v, "vencimento") ? "Vencimento: " + esc(val(v, "vencimento")) : "")
        + texto(corpo) + botao("Falar com a Central") + aviso() + rodape())
    },
    {
      id: "atencao",
      nome: "Atenção",
      descricao: "Faixa vermelha \"Atenção: pendência no título\" no topo, para atrasos longos.",
      montar: (corpo, v) => pagina("#f6eceb", cabecalho(v) + faixaAviso("#fdecea", "#c0392b", "#a12a1f", "Atenção: pendência no " + (tituloDe(v) ? tituloDe(v).toLowerCase() : "título"), "#a12a1f", val(v, "texto_abertas") ? esc(val(v, "texto_abertas")) : "", val(v, "vencimento") ? "Em aberto desde " + esc(val(v, "vencimento")) : "")
        + texto(corpo) + resumo(v) + botao("Regularizar agora") + contatos(false) + aviso() + rodape())
    },
    {
      id: "opcoes",
      nome: "Formas de regularizar",
      descricao: "Seu texto e três caminhos para regularizar: boleto atualizado, Pix ou proposta de acordo.",
      montar: (corpo, v) => pagina("#e9efeb", cabecalho(v) + texto(corpo) + tituloGrande("Como regularizar", VERDE).replace("font-size:22px", "font-size:16px") + opcoes() + botao("Escolher com a Central") + aviso() + rodape())
    },
    {
      id: "empreendimento",
      nome: "Empreendimento em destaque",
      descricao: "Nome do empreendimento e da unidade em letras grandes no topo, depois o texto.",
      montar: (corpo, v) => {
        const emp = val(v, "empreendimento");
        const sub = [val(v, "unidade") ? "Unidade " + val(v, "unidade") : "", val(v, "cidade")].filter(Boolean).join(" · ");
        const hero = emp ? `<tr><td align="center" style="background:${VERDE_ESC};padding:26px 28px;${FONTE}"><span style="color:#9fd1b6;font-size:12px;letter-spacing:1px;text-transform:uppercase;">Seu imóvel</span><br><span style="color:#ffffff;font-size:24px;font-weight:bold;">${esc(emp)}</span>${sub ? `<br><span style="color:#d6eadf;font-size:14px;">${esc(sub)}</span>` : ""}</td></tr>` : "";
        return pagina("#e9efeb", cabecalho(v) + hero + faixa(LARANJA, 3) + texto(corpo) + botao() + contatos(false) + aviso() + rodape());
      }
    },
    {
      id: "compacto",
      nome: "Compacto (celular)",
      descricao: "Versão curta e estreita, boa para leitura no celular: logo, texto e botão.",
      montar: (corpo, v) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#e9efeb;${FONTE}"><tr><td align="center" style="padding:16px 8px;">`
        + `<table role="presentation" width="440" cellpadding="0" cellspacing="0" border="0" style="width:440px;max-width:100%;background:#ffffff;border-radius:10px;overflow:hidden;">`
        + `<tr><td align="center" style="background:${VERDE};padding:14px;"><img src="${LOGO}" alt="Moura Leite" height="30" style="display:inline-block;height:30px;border:0;"></td></tr>` + faixa(LARANJA, 4)
        + `<tr><td style="padding:20px 20px 6px;color:#1f2937;font-size:15px;line-height:1.6;${FONTE}">${corpo}</td></tr>`
        + `<tr><td align="center" style="padding:14px 20px 18px;"><a href="${WHATS}" target="_blank" style="display:block;background:${LARANJA};color:#ffffff;text-decoration:none;font-weight:bold;font-size:15px;padding:13px 10px;border-radius:6px;${FONTE}">Falar com a Central · ${FONE}</a></td></tr>`
        + rodapeClaro() + `</table></td></tr></table>`
    },
    {
      id: "canais",
      nome: "Canais de atendimento",
      descricao: "Seu texto e três botões grandes: WhatsApp, Telefone e E-mail da Central.",
      montar: (corpo, v) => pagina("#e9efeb", cabecalho(v) + texto(corpo) + tituloGrande("Fale com a gente pelo canal que preferir", VERDE, "center").replace("font-size:22px", "font-size:15px") + canais() + aviso() + rodape())
    },
    {
      id: "ficha",
      nome: "Ficha do imóvel",
      descricao: "Ficha com empreendimento, unidade e título em quadro, abaixo do texto.",
      montar: (corpo, v) => pagina("#e9efeb", cabecalho(v) + texto(corpo) + fichaImovel(v) + (val(v, "texto_abertas") ? faixaAviso("#fff4ec", LARANJA, "#9a4a12", "Situação", VERDE, esc(val(v, "texto_abertas")), "") : "") + botao() + contatos(false) + aviso() + rodape())
    },
    {
      id: "carta-formal",
      nome: "Carta formal",
      descricao: "Carta com logo colorido, cidade e data no topo, referência do título e assinatura.",
      montar: (corpo, v) => {
        const data = v.__fonte ? "{{data_hoje}}" : hojeBr();
        const ref = [val(v, "empreendimento"), val(v, "unidade") ? "Unidade " + val(v, "unidade") : "", tituloDe(v)].filter(Boolean).join(" · ");
        const topo = `<tr><td style="padding:26px 28px 12px;"><img src="${LOGO_COR}" alt="Moura Leite" height="40" style="display:block;height:40px;border:0;"></td></tr>`
          + `<tr><td align="right" style="padding:0 28px;color:#5b6b62;font-size:13px;${FONTE}">${esc(data)}</td></tr>`
          + (ref ? `<tr><td style="padding:12px 28px 0;color:#1f2937;font-size:13px;${FONTE}"><strong>Ref.:</strong> ${ref}</td></tr>` : "");
        return pagina("#f3f4f2", faixa(VERDE, 6) + topo + texto(corpo) + assinatura("Cordialmente,") + aviso() + rodapeClaro() + faixa(VERDE, 6));
      }
    },
    {
      id: "escuro",
      nome: "Verde escuro",
      descricao: "Fundo verde-escuro em volta do e-mail, cartão branco e botão laranja em destaque.",
      montar: (corpo, v) => pagina(VERDE_ESC, topoCor(VERDE, LOGO, tituloDe(v), "#d6eadf") + faixa(LARANJA, 5) + texto(corpo) + resumo(v) + botao() + aviso() + rodape())
    },
    {
      id: "agradecimento",
      nome: "Agradecimento",
      descricao: "Tom de parceria: \"Obrigado por fazer parte da Moura Leite\", seu texto e convite para conversar.",
      montar: (corpo, v) => {
        const nome = val(v, "primeiro_nome");
        const topo = `<tr><td align="center" style="padding:26px 28px 0;${FONTE}"><span style="color:${VERDE};font-size:20px;font-weight:bold;">${nome ? esc(nome) + ", obrigado" : "Obrigado"} por fazer parte da Moura Leite</span>${val(v, "empreendimento") ? `<br><span style="color:#5b6b62;font-size:13px;">Cliente ${esc(val(v, "empreendimento"))}</span>` : ""}</td></tr>`;
        return pagina("#eef6f1", cabecalho(v) + topo + texto(corpo) + botao("Conversar com a Central") + assinatura("Conte com a gente,") + aviso() + rodape());
      }
    },
    mk("centralizado", "Centralizado", "Logo centralizado no cabeçalho verde, texto e botão da Central.",
      (c, v) => pagina("#e9efeb", cabecalhoCentro(VERDE, LOGO, tituloDe(v)) + faixa(LARANJA, 5) + texto(c) + botao() + aviso() + rodape())),
    mk("centralizado-resumo", "Centralizado com resumo", "Logo centralizado, texto, resumo do título e contatos.",
      (c, v) => pagina("#e9efeb", cabecalhoCentro(VERDE, LOGO, tituloDe(v)) + faixa(LARANJA, 5) + texto(c) + resumo(v) + botao() + contatos(false) + aviso() + rodape())),
    mk("topo-branco", "Topo branco", "Cabeçalho branco com logo colorido e linha laranja, resumo e botão verde.",
      (c, v) => pagina("#f3f4f2", topoCor("#ffffff", LOGO_COR, tituloDe(v), "#5b6b62") + faixa(LARANJA, 3) + texto(c) + resumo(v) + botaoCor("Falar com a Central de Atendimento", VERDE) + aviso() + rodapeClaro())),
    mk("faixa-dupla", "Faixa dupla", "Faixas verde e laranja no topo, logo colorido centralizado e texto.",
      (c, v) => pagina("#e9efeb", faixa(VERDE, 10) + faixa(LARANJA, 4) + cabecalhoCentro("#ffffff", LOGO_COR, tituloDe(v)) + divisor() + texto(c) + botao() + contatos(false) + aviso() + rodape())),
    mk("mensagem-para", "Mensagem para o cliente", "Título grande \"Mensagem para (primeiro nome)\" antes do texto.",
      (c, v) => pagina("#e9efeb", cabecalho(v) + tituloGrande(val(v, "primeiro_nome") ? "Mensagem para " + esc(val(v, "primeiro_nome")) : "Mensagem da Moura Leite", VERDE) + texto(c) + botao() + contatos(false) + aviso() + rodape())),
    mk("aviso-vencimento", "Aviso de vencimento", "Quadro laranja com a data da parcela mais antiga em aberto.",
      (c, v) => pagina("#e9efeb", cabecalho(v) + destaqueData("Parcela em aberto desde", val(v, "vencimento"), val(v, "texto_abertas") ? esc(val(v, "texto_abertas")) : "") + texto(c) + botao() + contatos(false) + aviso() + rodape())),
    mk("proxima-parcela", "Próxima parcela", "Destaque para a próxima parcela e o vencimento dela.",
      (c, v) => pagina("#e9efeb", cabecalho(v) + destaqueData("Próxima parcela" + (val(v, "ordinal_proxima") ? " (" + esc(val(v, "ordinal_proxima")) + ")" : ""), val(v, "vencimento_proxima"), "") + texto(c) + botao() + contatos(false) + aviso() + rodape())),
    mk("ultimo-pagamento", "Último pagamento", "Destaque para a data do último pagamento registrado.",
      (c, v) => pagina("#e9efeb", cabecalho(v) + destaqueData("Seu último pagamento", val(v, "ultimo_pagamento"), "") + texto(c) + resumo(v) + botao() + aviso() + rodape())),
    mk("tempo-qr", "Linha do tempo com QR Code", "Linha do tempo das datas do título e QR Code para falar pelo celular.",
      (c, v) => pagina("#e9efeb", cabecalho(v) + texto(c) + linhaTempo(v) + qrRodape() + botao() + aviso() + rodape())),
    mk("passos-canais", "Passos e canais", "Três passos para regularizar e os botões de WhatsApp, telefone e e-mail.",
      (c, v) => {
        const passos = [["1", "Fale com a Central"], ["2", "Escolha a melhor forma"], ["3", "Título em dia"]];
        const linha = `<tr><td style="padding:12px 22px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>` + passos.map((p) => `<td align="center" width="33%" style="padding:0 4px;${FONTE}"><div style="width:34px;height:34px;line-height:34px;border-radius:17px;background:${LARANJA};color:#ffffff;font-weight:bold;font-size:15px;margin:0 auto;">${p[0]}</div><span style="color:${VERDE};font-size:13px;font-weight:bold;">${p[1]}</span></td>`).join("") + `</tr></table></td></tr>`;
        return pagina("#e9efeb", cabecalho(v) + texto(c) + linha + canais() + aviso() + rodape());
      }),
    mk("opcoes-resumo", "Formas de regularizar com resumo", "Resumo do título e as três formas de regularizar.",
      (c, v) => pagina("#e9efeb", cabecalho(v) + texto(c) + resumo(v) + opcoes() + botao("Escolher com a Central") + aviso() + rodape())),
    mk("atencao-canais", "Atenção com canais", "Faixa vermelha de pendência e botões de WhatsApp, telefone e e-mail.",
      (c, v) => pagina("#f6eceb", cabecalho(v) + faixaAviso("#fdecea", "#c0392b", "#a12a1f", "Atenção: pendência no " + (tituloDe(v) ? tituloDe(v).toLowerCase() : "título"), "#a12a1f", esc(val(v, "texto_abertas")), "") + texto(c) + canais() + aviso() + rodape())),
    mk("lembrete-qr", "Lembrete com QR Code", "Faixa \"Lembrete\" em tom leve e QR Code da Central.",
      (c, v) => pagina("#eef6f1", cabecalho(v) + faixaAviso("#eaf6ef", VERDE, VERDE, "Lembrete", VERDE, esc(val(v, "texto_abertas")), "") + texto(c) + contatos(true) + aviso() + rodape())),
    mk("escuro-ficha", "Verde escuro com ficha", "Fundo verde-escuro, ficha do imóvel e botão laranja.",
      (c, v) => pagina(VERDE_ESC, topoCor(VERDE, LOGO, tituloDe(v), "#d6eadf") + faixa(LARANJA, 5) + texto(c) + fichaImovel(v) + botao() + aviso() + rodape())),
    mk("laranja-passos", "Laranja com passo a passo", "Cabeçalho laranja, texto e três passos numerados.",
      (c, v) => {
        const passos = [["1", "Fale com a Central", "WhatsApp ou telefone " + FONE + "."], ["2", "Escolha a melhor forma", "Boleto atualizado, Pix ou acordo."], ["3", "Pronto", "Seu título volta a ficar em dia."]];
        const bloco = `<tr><td style="padding:10px 28px;">` + passos.map((p) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 8px;"><tr><td width="40" style="vertical-align:top;"><div style="width:30px;height:30px;line-height:30px;border-radius:15px;background:${LARANJA};color:#ffffff;text-align:center;font-weight:bold;font-size:14px;${FONTE}">${p[0]}</div></td><td style="vertical-align:top;color:#1f2937;font-size:14px;line-height:1.5;${FONTE}"><strong style="color:${VERDE};">${esc(p[1])}</strong><br><span style="color:#5b6b62;">${esc(p[2])}</span></td></tr></table>`).join("") + `</td></tr>`;
        return pagina("#fbf1ea", topoCor(LARANJA, LOGO, tituloDe(v)) + faixa(VERDE, 5) + texto(c) + bloco + botaoCor("Falar com a Central", VERDE) + aviso() + rodape());
      }),
    mk("minimalista-resumo", "Minimalista com resumo", "Fundo branco, logo colorido, texto e resumo do título, sem cabeçalho de cor.",
      (c, v) => pagina("#ffffff", topoCor("#ffffff", LOGO_COR, tituloDe(v), "#5b6b62") + divisor() + texto(c) + resumo(v)
        + `<tr><td style="padding:6px 28px 18px;${FONTE}font-size:14px;"><a href="${WHATS}" target="_blank" style="color:${LARANJA};font-weight:bold;text-decoration:none;">Falar com a Central de Atendimento &rarr;</a></td></tr>` + aviso() + rodapeClaro())),
    mk("carta-qr", "Carta com QR Code", "Visual de carta, assinatura da Central e QR Code para o celular.",
      (c, v) => pagina("#f3f4f2", faixa(VERDE, 6) + topoCor("#ffffff", LOGO_COR, esc([val(v, "empreendimento"), val(v, "unidade")].filter(Boolean).join(" · ")), "#5b6b62") + texto(c) + assinatura() + qrRodape() + aviso() + rodapeClaro())),
    mk("carta-resumo", "Carta com resumo", "Visual de carta com o resumo do título antes da assinatura.",
      (c, v) => pagina("#f3f4f2", faixa(VERDE, 6) + topoCor("#ffffff", LOGO_COR, tituloDe(v), "#5b6b62") + texto(c) + resumo(v) + assinatura() + aviso() + rodapeClaro())),
    mk("compacto-resumo", "Compacto com resumo", "Versão estreita para celular, com o resumo do título.",
      (c, v) => compacto(`<tr><td align="center" style="background:${VERDE};padding:14px;"><img src="${LOGO}" alt="Moura Leite" height="30" style="display:inline-block;height:30px;border:0;"></td></tr>` + faixa(LARANJA, 4)
        + textoEstreito(c) + resumo(v).replace("padding:14px 28px;", "padding:10px 20px;")
        + `<tr><td align="center" style="padding:14px 20px 18px;"><a href="${WHATS}" target="_blank" style="display:block;background:${LARANJA};color:#ffffff;text-decoration:none;font-weight:bold;font-size:15px;padding:13px 10px;border-radius:6px;${FONTE}">Falar com a Central · ${FONE}</a></td></tr>` + rodapeClaro())),
    mk("compacto-verde", "Compacto verde", "Versão estreita para celular, com botão verde e topo branco.",
      (c, v) => compacto(`<tr><td align="center" style="padding:16px;"><img src="${LOGO_COR}" alt="Moura Leite" height="34" style="display:inline-block;height:34px;border:0;"></td></tr>` + faixa(VERDE, 4)
        + textoEstreito(c)
        + `<tr><td align="center" style="padding:14px 20px 18px;"><a href="${WHATS}" target="_blank" style="display:block;background:${VERDE};color:#ffffff;text-decoration:none;font-weight:bold;font-size:15px;padding:13px 10px;border-radius:6px;${FONTE}">Falar com a Central · ${FONE}</a></td></tr>` + rodapeClaro())),
    mk("cartoes-situacao", "Cartões de situação", "Três cartões: situação, em aberto desde e último pagamento.",
      (c, v) => pagina("#e9efeb", cabecalho(v) + destaques(situacaoDe(v)) + texto(c) + botao() + contatos(false) + aviso() + rodape())),
    mk("tres-destaques", "Três destaques do imóvel", "Cartões com unidade, título e situação logo abaixo do cabeçalho.",
      (c, v) => pagina("#e9efeb", cabecalho(v) + destaques([["Unidade", val(v, "unidade")], ["Título", val(v, "titulo")], ["Situação", val(v, "texto_abertas")]]) + texto(c) + botao() + aviso() + rodape())),
    mk("faixa-titulo", "Faixa do título", "Faixa verde-clara com título, unidade e empreendimento sob o cabeçalho.",
      (c, v) => pagina("#e9efeb", cabecalho(v, " ") + faixaTitulo(v) + texto(c) + botao() + contatos(false) + aviso() + rodape())),
    mk("rodape-qr", "QR Code no rodapé", "Texto, botão e um bloco de QR Code discreto antes do rodapé.",
      (c, v) => pagina("#e9efeb", cabecalho(v) + texto(c) + botao() + qrRodape() + aviso() + rodape())),
    mk("botao-duplo", "Dois botões", "Botões lado a lado: chamar no WhatsApp e ligar para a Central.",
      (c, v) => pagina("#e9efeb", cabecalho(v) + texto(c) + resumo(v) + botaoDuplo() + aviso() + rodape())),
    mk("selo-30", "Selo 30 anos", "Cabeçalho com \"Moura Leite · 30 anos\", texto e assinatura da Central.",
      (c, v) => pagina("#e9efeb", cabecalho(v, "Moura Leite · 30 anos realizando sonhos") + texto(c) + resumo(v) + botao() + assinatura("Conte com a gente,") + aviso() + rodape())),
    mk("sobrio", "Sóbrio cinza", "Tons de cinza com detalhes verdes, para um visual mais discreto.",
      (c, v) => pagina("#eef0f2", topoCor("#374151", LOGO, tituloDe(v), "#e5e7eb") + faixa(VERDE, 4) + texto(c) + resumo(v) + botaoCor("Falar com a Central de Atendimento", "#374151") + contatos(false) + aviso() + rodapeClaro())),
    mk("borda-verde", "Borda verde", "Cartão com borda verde grossa, logo colorido e texto limpo.",
      (c, v) => paginaBorda("#f3f4f2", VERDE, topoCor("#ffffff", LOGO_COR, tituloDe(v), "#5b6b62") + faixa(LARANJA, 3) + texto(c) + resumo(v) + botao() + aviso() + rodapeClaro())),
    mk("empreendimento-tempo", "Empreendimento e linha do tempo", "Nome do empreendimento em destaque e as datas do título em linha do tempo.",
      (c, v) => {
        const emp = val(v, "empreendimento");
        const hero = emp ? `<tr><td align="center" style="background:${VERDE_ESC};padding:22px 28px;${FONTE}"><span style="color:#9fd1b6;font-size:12px;letter-spacing:1px;text-transform:uppercase;">Seu imóvel</span><br><span style="color:#ffffff;font-size:22px;font-weight:bold;">${esc(emp)}</span>${val(v, "unidade") ? `<br><span style="color:#d6eadf;font-size:14px;">Unidade ${esc(val(v, "unidade"))}</span>` : ""}</td></tr>` : "";
        return pagina("#e9efeb", cabecalho(v) + hero + faixa(LARANJA, 3) + texto(c) + linhaTempo(v) + botao() + aviso() + rodape());
      }),
    mk("completo", "Completo", "Tudo junto: situação, texto, resumo, linha do tempo, formas de regularizar, canais e QR Code.",
      (c, v) => pagina("#e9efeb", cabecalho(v) + destaques(situacaoDe(v)) + texto(c) + resumo(v) + linhaTempo(v) + opcoes() + canais() + qrRodape() + aviso() + rodape())),
    // 18/12/2026: eventos da jornada do cliente (régua Eventos): compra e quitação em linha do tempo.
    mk("jornada-compra", "Jornada: boas-vindas na compra", "Linha do tempo da aquisição (contrato, parcelas, obras e escritura) com orientações de cada etapa.",
      (c, v) => pagina("#eef6f1", cabecalho(v) + jornadaTopo(v, "Bem-vindo à Moura Leite", "Seu lote " + [val(v, "unidade"), val(v, "empreendimento")].filter(Boolean).join(" · ")) + texto(c) + jornada(v, 0) + botao("Falar com a Central") + contatos(false) + rodape())),
    mk("jornada-quitacao", "Jornada: parabéns pela quitação", "A mesma linha do tempo, completa, com o passo \"Quitado\" e os próximos passos (termo de quitação e escritura).",
      (c, v) => pagina("#eef6f1", cabecalho(v) + jornadaTopo(v, "Parabéns" + (val(v, "primeiro_nome") ? ", " + val(v, "primeiro_nome") : "") + "! Seu lote está quitado", [val(v, "unidade"), val(v, "empreendimento")].filter(Boolean).join(" · ")) + texto(c) + jornada(v, 4) + botao("Pedir o termo de quitação") + contatos(false) + rodape()))
  ];

  /* 28/12/2026 (pedido do Israel): dez modelos só da CEC (Comunicação de Efetivação de Cancelamento). Mostram o atraso,
     quando o cliente recebeu a notificação e quando terminou o prazo de 30 dias (cláusula de suspensão cumprida).
     Tom formal e sem botão de "regularizar": a CEC informa um cancelamento já efetivado. */
  const VERMELHO = "#a12a1f";
  function avisoCec() {
    return `<tr><td style="padding:6px 28px 20px;color:#8a978f;font-size:11px;line-height:1.5;${FONTE}">Se você tem comprovante de pagamento feito dentro do prazo, fale com a Central de Atendimento pelos canais acima. A Moura Leite nunca pede pagamento por links de terceiros.</td></tr>`;
  }
  function etapasCec(v) {
    return [["Notificação extrajudicial recebida", val(v, "data_entrega_nex")], ["Prazo de 30 dias encerrado sem pagamento", val(v, "data_fim_prazo")],
      ["Cancelamento efetivado", val(v, "data_cancelamento")]].filter((p) => p[1]);
  }
  function linhaTempoCec(v) {
    const pts = etapasCec(v);
    if (!pts.length) return "";
    return `<tr><td style="padding:16px 28px 6px;">` + pts.map((p, i) => {
      const ultimo = i === pts.length - 1;
      const cor = ultimo ? VERMELHO : VERDE;
      return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>`
        + `<td width="34" style="vertical-align:top;"><div style="width:22px;height:22px;line-height:22px;border-radius:11px;background:${cor};color:#ffffff;text-align:center;font-size:12px;font-weight:bold;${FONTE}">${i + 1}</div>${ultimo ? "" : `<div style="width:2px;height:30px;background:#d6eadf;margin-left:10px;font-size:0;line-height:0;">&nbsp;</div>`}</td>`
        + `<td style="vertical-align:top;padding:1px 0 8px;${FONTE}"><span style="color:#5b6b62;font-size:12px;">${esc(p[0])}</span><br><strong style="color:${cor};font-size:15px;">${esc(p[1])}</strong></td>`
        + `</tr></table>`;
    }).join("") + `</td></tr>`;
  }
  function listaCec(v, extra) {
    // 28/12/2026 (pedido do Israel): a faixa "Cancelamento efetivado" sai das listas (a data já vai no texto/título).
    const it = (extra || []).concat(etapasCec(v).filter((x) => x[0] !== "Cancelamento efetivado")).filter((x) => x[1]);
    if (!it.length) return "";
    return `<tr><td style="padding:14px 28px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f4f7f5;border:1px solid #d6eadf;border-radius:8px;">`
      + it.map((l) => `<tr><td style="padding:7px 16px;color:#5b6b62;font-size:13px;${FONTE}">${esc(l[0])}</td><td align="right" style="padding:7px 16px;color:${VERDE};font-size:13px;font-weight:bold;${FONTE}">${esc(l[1])}</td></tr>`).join("")
      + `</table></td></tr>`;
  }
  function imovelCec(v) {
    return [["Unidade", val(v, "unidade")], ["Empreendimento", val(v, "empreendimento")], ["Título", val(v, "titulo")]];
  }
  function diasTxt(v) {
    const d = val(v, "dias_atraso");
    return d ? d + " dias" : "";
  }
  function anexoCec() {
    return `<tr><td style="padding:14px 28px 4px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px dashed ${VERDE};border-radius:8px;"><tr><td style="padding:12px 16px;color:#1f2937;font-size:13px;line-height:1.5;${FONTE}"><strong style="color:${VERDE};">Documento anexo</strong><br>A Comunicação de Efetivação de Cancelamento segue anexa em PDF, com as parcelas pendentes e os fundamentos do cancelamento.</td></tr></table></td></tr>`;
  }
  const MODELOS_CEC = [
    mk("cec-linha-tempo", "CEC: linha do tempo do cancelamento", "Notificação recebida, prazo de 30 dias encerrado e cancelamento efetivado, com as datas.",
      (c, v) => pagina("#e9efeb", cabecalho(v) + tituloGrande("Comunicação de Efetivação de Cancelamento", VERDE) + texto(c) + linhaTempoCec(v) + anexoCec() + contatos(false) + avisoCec() + rodape())),
    mk("cec-prazo", "CEC: prazo encerrado em destaque", "Quadro com a data em que terminou o prazo de 30 dias e, embaixo, quando a notificação foi recebida.",
      (c, v) => pagina("#e9efeb", cabecalho(v) + destaqueData("Prazo de 30 dias encerrado em", val(v, "data_fim_prazo"), val(v, "data_entrega_nex") ? "Notificação recebida em " + esc(val(v, "data_entrega_nex")) : "") + texto(c) + listaCec(v, imovelCec(v)) + contatos(false) + avisoCec() + rodape())),
    mk("cec-atraso", "CEC: atraso em destaque", "Dias de atraso em número grande, parcelas em aberto e o vencimento mais antigo.",
      (c, v) => {
        const d = val(v, "dias_atraso");
        const hero = d ? `<tr><td align="center" style="padding:24px 28px 0;${FONTE}"><span style="color:#5b6b62;font-size:12px;text-transform:uppercase;letter-spacing:.5px;">Atraso do título ${esc(val(v, "titulo"))}</span><br><span style="color:${VERMELHO};font-size:44px;font-weight:bold;line-height:1.1;">${esc(d)}</span><span style="color:${VERMELHO};font-size:18px;font-weight:bold;"> dias</span>${val(v, "texto_abertas") ? `<br><span style="color:#5b6b62;font-size:13px;">${esc(val(v, "texto_abertas"))}${val(v, "vencimento") ? " · vencimento mais antigo " + esc(val(v, "vencimento")) : ""}</span>` : ""}</td></tr>` : "";
        return pagina("#f6eceb", cabecalho(v) + hero + texto(c) + listaCec(v) + anexoCec() + contatos(false) + avisoCec() + rodape());
      }),
    mk("cec-cartoes", "CEC: cartões de atraso e prazo", "Três cartões: dias em atraso, notificação recebida e prazo encerrado.",
      (c, v) => pagina("#e9efeb", cabecalho(v) + destaques([["Em atraso", diasTxt(v)], ["Notificação recebida", val(v, "data_entrega_nex")], ["Prazo encerrado", val(v, "data_fim_prazo")]]) + texto(c) + anexoCec() + contatos(false) + avisoCec() + rodape())),
    mk("cec-carta", "CEC: carta formal", "Visual de carta com logo colorido, quadro do imóvel com a data do cancelamento e assinatura da Central.",
      (c, v) => pagina("#f3f4f2", faixa(VERDE, 6) + topoCor("#ffffff", LOGO_COR, val(v, "data_cancelamento") ? "Botucatu, " + esc(val(v, "data_cancelamento")) : "", "#5b6b62") + divisor() + texto(c) + listaCec(v, imovelCec(v)) + assinatura() + avisoCec() + rodapeClaro())),
    mk("cec-oficial", "CEC: comunicado oficial", "Faixa vermelha \"Comunicação de efetivação de cancelamento\" e resumo do imóvel.",
      (c, v) => pagina("#f6eceb", cabecalho(v) + faixaAviso("#fdecea", "#c0392b", VERMELHO, "Comunicação de efetivação de cancelamento", VERMELHO, esc([val(v, "unidade") ? "Unidade " + val(v, "unidade") : "", val(v, "empreendimento")].filter(Boolean).join(" · ")), val(v, "data_cancelamento") ? "Cancelamento efetivado em " + esc(val(v, "data_cancelamento")) : "") + texto(c) + resumo(v) + contatos(false) + avisoCec() + rodape())),
    mk("cec-ficha", "CEC: ficha do contrato cancelado", "Ficha do imóvel com data da compra, da notificação e do cancelamento.",
      (c, v) => pagina("#e9efeb", cabecalho(v) + tituloGrande("Contrato cancelado", VERMELHO) + fichaImovel(v) + listaCec(v, [["Data da compra", val(v, "data_compra")]]) + texto(c) + contatos(false) + avisoCec() + rodape())),
    mk("cec-clausula", "CEC: prazo da notificação cumprido", "Bloco explicando que o prazo de 30 dias da notificação terminou sem pagamento, com as datas.",
      (c, v) => {
        const ent = val(v, "data_entrega_nex"), fim = val(v, "data_fim_prazo");
        const frase = ent && fim ? `A notificação extrajudicial foi recebida em <strong>${esc(ent)}</strong>. O prazo de 30 dias para regularização terminou em <strong>${esc(fim)}</strong> sem o pagamento das parcelas.` : "O prazo de 30 dias da notificação extrajudicial terminou sem o pagamento das parcelas.";
        const bloco = `<tr><td style="padding:22px 28px 0;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#fff4ec;border-left:5px solid ${LARANJA};border-radius:6px;"><tr><td style="padding:14px 18px;color:#1f2937;font-size:14px;line-height:1.6;${FONTE}"><span style="color:#9a4a12;font-size:12px;text-transform:uppercase;letter-spacing:.5px;font-weight:bold;">Cláusula de suspensão cumprida</span><br>${frase}</td></tr></table></td></tr>`;
        return pagina("#e9efeb", cabecalho(v) + bloco + texto(c) + listaCec(v, [["Em atraso", diasTxt(v)]].concat(imovelCec(v))) + contatos(false) + avisoCec() + rodape());
      }),
    mk("cec-anexo", "CEC: documento anexo", "Destaque para a CEC anexa em PDF e as datas em lista.",
      (c, v) => pagina("#e9efeb", cabecalho(v) + anexoCec() + texto(c) + listaCec(v, [["Em atraso", diasTxt(v)], ["Parcela mais antiga", val(v, "vencimento")]]) + contatos(true) + avisoCec() + rodape())),
    mk("cec-compacto", "CEC: compacto (celular)", "Versão estreita para celular, com as datas principais.",
      (c, v) => compacto(`<tr><td align="center" style="background:${VERDE};padding:14px;"><img src="${LOGO}" alt="Moura Leite" height="30" style="display:inline-block;height:30px;border:0;"></td></tr>` + faixa(LARANJA, 4)
        + `<tr><td align="center" style="padding:16px 20px 0;color:${VERMELHO};font-size:16px;font-weight:bold;${FONTE}">Cancelamento efetivado${val(v, "data_cancelamento") ? " em " + esc(val(v, "data_cancelamento")) : ""}</td></tr>`
        + textoEstreito(c) + listaCec(v, [["Em atraso", diasTxt(v)]]).replace("padding:14px 28px;", "padding:10px 20px;")
        + `<tr><td align="center" style="padding:10px 20px 16px;color:#1f2937;font-size:13px;${FONTE}">Central de Atendimento: <strong>${FONE}</strong></td></tr>` + rodapeClaro()))
  ];
  MODELOS_CEC.forEach((m) => { m.grupo = "cec"; MODELOS.push(m); });

  /* 28/12/2026 (pedido do Israel): CEC da cláusula suspensiva (evento "Ao efetivar a suspensão").
     Não cita NEX nem prazo de notificação, nem o número da cláusula ou do item (muda de empreendimento para
     empreendimento): só que a condição suspensiva prevista em contrato não foi cumprida. */
  function avisoSusp() {
    return `<tr><td style="padding:6px 28px 20px;color:#8a978f;font-size:11px;line-height:1.5;${FONTE}">Se você tem comprovante de pagamento feito dentro do prazo previsto em contrato, fale com a Central de Atendimento pelos canais acima. A Moura Leite nunca pede pagamento por links de terceiros.</td></tr>`;
  }
  function blocoSusp() {
    return `<tr><td style="padding:22px 28px 0;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#fff4ec;border-left:5px solid ${LARANJA};border-radius:6px;"><tr><td style="padding:14px 18px;color:#1f2937;font-size:14px;line-height:1.6;${FONTE}">O contrato previa uma <strong>condição suspensiva</strong>: a validade dependia do pagamento no prazo estabelecido no próprio contrato. Como esse pagamento não foi feito, o contrato não produziu efeitos e o cancelamento foi efetivado.</td></tr></table></td></tr>`;
  }
  function anexoSusp() {
    return anexoCec().replace(/A Comunicação de Efetivação de Cancelamento segue anexa em PDF[^<]*/, "A comunicação do cancelamento segue anexa em PDF.");
  }
  const MODELOS_SUSP = [
    mk("susp-condicao", "Suspensiva: condição não cumprida", "Bloco explicando que a condição suspensiva prevista em contrato não foi cumprida, com os dados do imóvel.",
      (c, v) => pagina("#e9efeb", cabecalho(v) + blocoSusp() + texto(c) + listaCec({}, imovelCec(v)) + contatos(false) + avisoSusp() + rodape())),
    mk("susp-oficial", "Suspensiva: comunicado oficial", "Faixa vermelha \"Cancelamento por condição suspensiva\" e resumo do imóvel.",
      (c, v) => pagina("#f6eceb", cabecalho(v) + faixaAviso("#fdecea", "#c0392b", VERMELHO, "Cancelamento por condição suspensiva", VERMELHO, esc([val(v, "unidade") ? "Unidade " + val(v, "unidade") : "", val(v, "empreendimento")].filter(Boolean).join(" · ")), val(v, "data_cancelamento") ? "Efetivado em " + esc(val(v, "data_cancelamento")) : "") + texto(c) + anexoSusp() + contatos(false) + avisoSusp() + rodape())),
    mk("susp-carta", "Suspensiva: carta formal", "Visual de carta com logo colorido, quadro do imóvel e assinatura da Central.",
      (c, v) => pagina("#f3f4f2", faixa(VERDE, 6) + topoCor("#ffffff", LOGO_COR, val(v, "data_cancelamento") ? "Botucatu, " + esc(val(v, "data_cancelamento")) : "", "#5b6b62") + divisor() + texto(c) + listaCec({}, imovelCec(v)) + assinatura() + avisoSusp() + rodapeClaro())),
    mk("susp-ficha", "Suspensiva: ficha do contrato cancelado", "Ficha do imóvel com a data da compra e a data do cancelamento.",
      (c, v) => pagina("#e9efeb", cabecalho(v) + tituloGrande("Contrato cancelado", VERMELHO) + fichaImovel(v) + listaCec({}, [["Data da compra", val(v, "data_compra")], ["Cancelamento efetivado em", val(v, "data_cancelamento")]]) + texto(c) + contatos(false) + avisoSusp() + rodape())),
    mk("susp-compacto", "Suspensiva: compacto (celular)", "Versão estreita para celular.",
      (c, v) => compacto(`<tr><td align="center" style="background:${VERDE};padding:14px;"><img src="${LOGO}" alt="Moura Leite" height="30" style="display:inline-block;height:30px;border:0;"></td></tr>` + faixa(LARANJA, 4)
        + `<tr><td align="center" style="padding:16px 20px 0;color:${VERMELHO};font-size:16px;font-weight:bold;${FONTE}">Contrato cancelado: condição suspensiva não cumprida</td></tr>`
        + textoEstreito(c)
        + `<tr><td align="center" style="padding:10px 20px 16px;color:#1f2937;font-size:13px;${FONTE}">Central de Atendimento: <strong>${FONE}</strong></td></tr>` + rodapeClaro()))
  ];
  MODELOS_SUSP.forEach((m) => { m.grupo = "suspensao"; MODELOS.push(m); });

  /* Linha do tempo da jornada do cliente. feitas = quantas etapas já foram (0 = só a compra; 4 = tudo, quitado). */
  function jornadaTopo(v, titulo, sub) {
    return `<tr><td align="center" style="padding:26px 28px 4px;${FONTE}"><span style="color:${VERDE};font-size:22px;font-weight:bold;">${esc(titulo)}</span>${sub ? `<br><span style="color:#5b6b62;font-size:14px;">${esc(sub)}</span>` : ""}</td></tr>`;
  }
  function jornada(v, feitas) {
    const etapas = [
      ["Compra", val(v, "data_compra") ? "Contrato emitido em " + val(v, "data_compra") : "Contrato assinado", "Guarde o contrato e confira seus dados. O boleto das parcelas chega por e-mail e fica no app do cliente."],
      ["Parcelas", "Pagamento em dia", "Pague até o vencimento para evitar juros. Pelo app você vê o extrato, tira a 2ª via e antecipa parcelas com desconto."],
      ["Obras e infraestrutura", "Acompanhe o empreendimento", "Novidades das obras chegam pelos nossos canais. A vistoria do lote é agendada pela Central."],
      ["Escritura", "Documentação do lote", "Com o lote quitado, a Central orienta o termo de quitação e a escritura em seu nome."],
      ["Quitado", val(v, "data_quitacao") ? "Última parcela paga em " + val(v, "data_quitacao") : "Lote quitado", "Parabéns pela conquista! Conte com a Moura Leite nos próximos passos."]
    ];
    return `<tr><td style="padding:14px 28px 6px;">` + etapas.map((e, i) => {
      const feito = i === 0 || i <= feitas;
      const atual = feitas === 0 ? i === 0 : i === etapas.length - 1;
      const cor = atual ? LARANJA : feito ? VERDE : "#c9d6ce";
      const ultimo = i === etapas.length - 1;
      return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>`
        + `<td width="34" style="vertical-align:top;"><div style="width:22px;height:22px;line-height:22px;border-radius:11px;background:${cor};color:#ffffff;text-align:center;font-size:12px;font-weight:bold;${FONTE}">${feito ? "&#10003;" : i + 1}</div>${ultimo ? "" : `<div style="width:2px;height:44px;background:${i < feitas ? VERDE : "#d6eadf"};margin-left:10px;font-size:0;line-height:0;">&nbsp;</div>`}</td>`
        + `<td style="vertical-align:top;padding:1px 0 10px;${FONTE}"><strong style="color:${atual ? "#9a4a12" : VERDE};font-size:15px;">${esc(e[0])}</strong> <span style="color:#5b6b62;font-size:12px;">· ${esc(e[1])}</span><br><span style="color:#1f2937;font-size:13px;line-height:1.5;">${esc(e[2])}</span></td>`
        + `</tr></table>`;
    }).join("") + `</td></tr>`;
  }

  /* Textos editados: o operador gosta do modelo, mas quer mudar ou tirar algum texto fixo dele (botão, título,
     aviso...). O template guarda { textoOriginal: textoNovo } (campo layoutTextos). O texto original é o trecho
     do HTML do modelo com {{variavel}} no lugar dos dados; o novo é texto puro (vazio = some) e também aceita
     {{variavel}}. A troca vale só para o trecho inteiro igual ao original e nunca mexe no texto do template. */
  const MARCA = "\u0001CORPO\u0001";
  const CHAVES = ["saudacao", "primeiro_nome", "nome", "unidade", "empreendimento", "cidade", "vencimento", "texto_abertas",
    "ordinal_proxima", "vencimento_proxima", "ultimo_pagamento", "titulo", "data_compra", "data_quitacao",
    "dias_atraso", "data_entrega_nex", "data_fim_prazo", "data_cancelamento"];

  function hojeBr() {
    try { return new Date().toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }); } catch (e) { return new Date().toLocaleDateString("pt-BR"); }
  }

  function achar(id) {
    return MODELOS.find((m) => m.id === id) || null;
  }

  const TEXTO_NO = />([^<>]+)</g;
  // Trecho que não vale editar: espaço, separador, só uma variável ou o lugar do texto do template.
  function textoIgnorado(t) {
    return !t || t.indexOf(MARCA) >= 0 || /^(?:&nbsp;|\s|·|&rarr;)*$/.test(t) || /^\{\{[a-z_]+\}\}$/.test(t);
  }

  /** Textos fixos do modelo (HTML, com {{variavel}} no lugar dos dados), na ordem em que aparecem. */
  function textos(id) {
    const m = achar(id);
    if (!m) return [];
    const v = { __fonte: true };
    CHAVES.forEach((k) => { v[k] = "{{" + k + "}}"; });
    const lista = [];
    String(m.montar(MARCA, v)).replace(TEXTO_NO, (tudo, t) => {
      const x = t.trim();
      if (!textoIgnorado(x) && lista.indexOf(x) < 0) lista.push(x);
      return tudo;
    });
    return lista;
  }

  function preencher(s, v, escapar) {
    return (escapar ? esc(s) : String(s)).replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (tudo, k) => {
      if (k === "data_hoje") return hojeBr();
      return CHAVES.indexOf(k) >= 0 ? esc(val(v, k)) : tudo;
    });
  }

  function aplicarTextos(html, trocas, v) {
    const pares = Object.keys(trocas).map((k) => [preencher(k, v, false), preencher(String(trocas[k] == null ? "" : trocas[k]), v, true)]);
    return html.replace(TEXTO_NO, (tudo, t) => {
      const x = t.trim();
      const par = x && pares.find((p) => p[0] === x);
      return par ? ">" + t.replace(x, () => par[1]) + "<" : tudo;
    });
  }

  /** Veste o texto (HTML já com variáveis e quadro) com o modelo escolhido. Sem modelo, devolve o texto como veio.
      trocas: textos do modelo mudados no template (campo layoutTextos). */
  /* Cores por template, só da paleta oficial da Moura Leite. Os modelos são desenhados com três cores
     (principal, escura e destaque); o template pode trocar cada uma por uma cor da PALETA. */
  const PALETA = [
    { cor: "#F5883A", nome: "Laranja" },
    { cor: "#2E864D", nome: "Verde" },
    { cor: "#255742", nome: "Verde escuro" },
    { cor: "#FF5144", nome: "Vermelho" },
    { cor: "#F9C094", nome: "Laranja claro" },
    { cor: "#94BD9B", nome: "Verde claro" },
    { cor: "#91A89C", nome: "Verde acinzentado" },
    { cor: "#FFABA4", nome: "Vermelho claro" }
  ];
  const PAPEIS = [
    { id: "principal", nome: "Cor principal", padrao: VERDE, dica: "Títulos, valores e textos em destaque" },
    { id: "escura", nome: "Cor escura", padrao: VERDE_ESC, dica: "Fundos escuros, faixa do imóvel e botão de telefone" },
    { id: "destaque", nome: "Cor de destaque", padrao: LARANJA, dica: "Botão, faixas e moldura do valor" },
    { id: "rodape", nome: "Cor do rodapé", padrao: RODAPE, dica: "Faixa de baixo com o site" },
    // 07/12/2026: o quadro de parcelas vencidas entra no texto do operador; só o cabeçalho dele troca de cor.
    { id: "tabela", nome: "Cor da tabela de parcelas", padrao: VERDE, dica: "Cabeçalho do quadro de parcelas vencidas", soCorpo: true }
  ];
  // Só cores da PALETA e papéis conhecidos; o resto é ignorado (fica a cor padrão do modelo).
  function coresValidas(c) {
    const out = {};
    if (!c || typeof c !== "object") return out;
    PAPEIS.forEach((p) => {
      const x = String(c[p.id] || "").trim().toUpperCase();
      if (PALETA.some((q) => q.cor === x)) out[p.id] = x;
    });
    return out;
  }
  function aplicarCores(html, cores) {
    const c = coresValidas(cores);
    let s = String(html || "");
    PAPEIS.forEach((p) => {
      if (c[p.id] && !p.soCorpo) s = s.replace(new RegExp(p.padrao.replace("#", "#"), "gi"), c[p.id]);
    });
    return s;
  }

  // Cabeçalho do quadro de parcelas (mesmo estilo no navegador e no servidor: background:#105436;color:#ffffff;).
  function corDaTabela(corpo, cores) {
    const c = coresValidas(cores).tabela;
    const s = String(corpo || "");
    return c ? s.replace(/background:#105436;color:#ffffff;/gi, "background:" + c + ";color:#ffffff;") : s;
  }

  function envolver(id, corpoHtml, v, trocas, cores) {
    corpoHtml = corDaTabela(corpoHtml, cores);
    const m = achar(String(id || ""));
    if (!m) return String(corpoHtml || "");
    const dados = v || {};
    // As cores trocam só o que o modelo desenhou: o texto do operador entra depois, sem ser tocado.
    if (!trocas || typeof trocas !== "object" || !Object.keys(trocas).length) {
      return paraOutlook(aplicarCores(m.montar(MARCA, dados), cores).split(MARCA).join(String(corpoHtml || "")));
    }
    return paraOutlook(aplicarCores(aplicarTextos(m.montar(MARCA, dados), trocas, dados), cores).split(MARCA).join(String(corpoHtml || "")));
  }

  /** Ajustes para o Outlook do Windows (motor do Word), sem mudar o visual no Gmail/celular/prévia:
      - botão (<a> com fundo e padding) vira tabela: o Outlook ignora padding e fundo em link, só respeita na célula;
      - cor de fundo também como atributo bgcolor (o Outlook às vezes perde o background do style e deixa frestas brancas);
      - altura de linha sem unidade (1.6) vira porcentagem, que o Outlook entende;
      - faixas finas (laranja) com altura exata. */
  function paraOutlook(html) {
    let s = String(html || "");
    s = s.replace(/<a href="([^"]*)" target="_blank" style="display:(inline-block|block);background:([^;"]+);([^"]*)">([\s\S]*?)<\/a>/g,
      (tudo, href, disp, cor, resto, rotulo) => {
        const pad = (/padding:([^;"]+);?/.exec(resto) || [])[1] || "12px 24px";
        const raio = (/border-radius:([^;"]+);?/.exec(resto) || [])[1] || "6px";
        const estiloA = resto.replace(/padding:[^;"]+;?/g, "").replace(/border-radius:[^;"]+;?/g, "");
        const larg = disp === "block" ? ` width="100%"` : ` align="center"`;
        return `<table role="presentation" cellpadding="0" cellspacing="0" border="0"${larg} style="border-collapse:separate;"><tr>`
          + `<td align="center" bgcolor="${cor}" style="background:${cor};border-radius:${raio};padding:${pad};mso-padding-alt:${pad};">`
          + `<a href="${href}" target="_blank" style="display:block;${estiloA}">${rotulo}</a></td></tr></table>`;
      });
    s = s.replace(/<(td|table)((?:(?!bgcolor)[^>])*?) style="background:(#[0-9a-fA-F]{3,6});/g, `<$1$2 bgcolor="$3" style="background:$3;`);
    s = s.replace(/line-height:1\.([0-9]);/g, (t, d) => `line-height:1${d}0%;`);
    s = s.replace(/height:(\d+)px;line-height:(\d+)px;font-size:0;">&nbsp;/g, `height:$1px;line-height:$2px;font-size:1px;mso-line-height-rule:exactly;">&nbsp;`);
    return s;
  }

  /* Blocos que o operador coloca no meio do texto pelas variáveis {{botao_whatsapp}} e {{qr_code}}.
     Já no formato que o Outlook do Windows respeita (cor e espaçamento na célula da tabela). */
  function blocoWhats() {
    return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:12px 0;border-collapse:separate;"><tr>`
      + `<td align="center" bgcolor="${LARANJA}" style="background:${LARANJA};border-radius:6px;padding:12px 26px;mso-padding-alt:12px 26px;">`
      + `<a href="${WHATS}" target="_blank" style="display:block;color:#ffffff;text-decoration:none;font-weight:bold;font-size:15px;${FONTE}">Fale com a Moura Leite</a>`
      + `</td></tr></table>`;
  }
  function blocoQr() {
    return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:12px 0;border:1px solid #e5ece8;border-radius:8px;border-collapse:separate;"><tr>`
      + `<td style="padding:12px;vertical-align:middle;"><a href="${WHATS}" target="_blank"><img src="${QR}" alt="QR Code da Central de Atendimento" width="110" height="110" style="display:block;width:110px;height:110px;border:0;"></a></td>`
      + `<td style="padding:12px 16px 12px 4px;vertical-align:middle;color:#1f2937;font-size:13px;line-height:150%;${FONTE}"><strong style="color:${VERDE};font-size:14px;">Central de Atendimento</strong><br>`
      + `Aponte a câmera do celular para o QR Code e fale conosco pelo WhatsApp.<br>Telefone e WhatsApp: <strong>${FONE}</strong></td>`
      + `</tr></table>`;
  }
  /** Troca {{botao_whatsapp}} e {{qr_code}} no HTML do texto (já escapado) pelos blocos. */
  function blocosContato(html) {
    return String(html || "").split("{{botao_whatsapp}}").join(blocoWhats()).split("{{qr_code}}").join(blocoQr());
  }
  /** No título do e-mail esses blocos não cabem: saem. */
  function semBlocos(texto) {
    return String(texto || "").split("{{botao_whatsapp}}").join("").split("{{qr_code}}").join("");
  }

  /* 18/12/2026: HTML livre (criado com a IA na Central). Limpo de script, iframe, formulário, eventos (on...) e
     links javascript:, e preenchido com as variáveis {{...}} (valores escapados). */
  function limparHtml(html) {
    let s = String(html || "").slice(0, 120000);
    s = s.replace(/<!--[\s\S]*?-->/g, "");
    s = s.replace(/<(script|style|iframe|object|embed|form|input|button|textarea|select|link|meta|base|svg|math)\b[\s\S]*?<\/\1\s*>/gi, "");
    s = s.replace(/<\/?(script|style|iframe|object|embed|form|input|button|textarea|select|link|meta|base|svg|math|html|head|body)\b[^>]*>/gi, "");
    s = s.replace(/\s+on[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "");
    s = s.replace(/(href|src)\s*=\s*("|')\s*(javascript|vbscript|data):[^"']*\2/gi, '$1="#"');
    s = s.replace(/expression\s*\(/gi, "(");
    return s.trim();
  }
  function htmlLivre(html, v) {
    const dados = v || {};
    const limpo = limparHtml(html).replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (tudo, k) => {
      if (k === "data_hoje") return hojeBr();
      if (k === "saudacao") return esc(val(dados, "saudacao"));
      return CHAVES.indexOf(k) >= 0 ? esc(val(dados, k)) : tudo;
    });
    return paraOutlook(blocosContato(limpo));
  }

  const api = { MODELOS, achar, envolver, textos, blocosContato, semBlocos, PALETA, PAPEIS, coresValidas, limparHtml, htmlLivre };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (raiz) raiz.CentralEmailModelos = api;
})(typeof window !== "undefined" ? window : null);
