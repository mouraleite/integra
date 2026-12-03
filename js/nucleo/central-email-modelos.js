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
    const itens = [["Empreendimento", val(v, "empreendimento")], ["Cidade", val(v, "cidade")], ["Unidade", val(v, "unidade")], ["Título", val(v, "titulo")]].filter((l) => l[1]);
    if (!itens.length) return "";
    const cel = (l) => `<td width="50%" style="padding:8px 10px;vertical-align:top;${FONTE}"><span style="color:#8a978f;font-size:11px;text-transform:uppercase;letter-spacing:.5px;">${esc(l[0])}</span><br><strong style="color:${VERDE};font-size:15px;">${esc(l[1])}</strong></td>`;
    let linhas = "";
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
      descricao: "Ficha com empreendimento, cidade, unidade e título em quadro, abaixo do texto.",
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
    }
  ];

  /* Código editado: o operador abre o código-fonte de um modelo e muda textos, cores etc. O código guarda
     {{corpo}} no lugar do texto do template e {{variavel}} no lugar dos dados do título; no envio, cada um
     é trocado pelo valor do cliente. Não entra na lista MODELOS (é sempre do próprio template). */
  const CODIGO = { id: "codigo", nome: "Código editado", descricao: "HTML editado à mão a partir de um modelo." };
  const CHAVES = ["saudacao", "primeiro_nome", "nome", "unidade", "empreendimento", "cidade", "vencimento", "texto_abertas",
    "ordinal_proxima", "vencimento_proxima", "ultimo_pagamento", "titulo"];

  function hojeBr() {
    try { return new Date().toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }); } catch (e) { return new Date().toLocaleDateString("pt-BR"); }
  }

  function achar(id) {
    if (id === CODIGO.id) return CODIGO;
    return MODELOS.find((m) => m.id === id) || null;
  }

  /** Código-fonte de um modelo, com {{corpo}} e {{variáveis}} no lugar dos dados (ponto de partida da edição). */
  function fonte(id) {
    const m = MODELOS.find((x) => x.id === id);
    if (!m) return "";
    const v = { __fonte: true };
    CHAVES.forEach((k) => { v[k] = "{{" + k + "}}"; });
    // Uma linha por bloco (<tr>) para ficar legível no editor; a quebra entre tags não muda o e-mail.
    return m.montar("{{corpo}}", v).replace(/(<tr[ >]|<\/table>)/g, "\n$1").trim();
  }

  /** Monta o código editado: {{corpo}} recebe o texto; {{variavel}} recebe o dado do cliente (com escape). */
  function montarCodigo(codigo, corpoHtml, v) {
    return String(codigo || "").replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (tudo, k) => {
      if (k === "corpo") return String(corpoHtml || "");
      if (k === "data_hoje") return hojeBr();
      return CHAVES.indexOf(k) >= 0 ? esc(val(v, k)) : tudo;
    });
  }

  /** Veste o texto (HTML já com variáveis e quadro) com o modelo escolhido. Sem modelo, devolve o texto como veio.
      codigo: HTML do modelo "Código editado" (campo layoutHtml do template). */
  function envolver(id, corpoHtml, v, codigo) {
    if (id === CODIGO.id) return codigo ? montarCodigo(codigo, corpoHtml, v || {}) : String(corpoHtml || "");
    const m = achar(String(id || ""));
    return m ? m.montar(String(corpoHtml || ""), v || {}) : String(corpoHtml || "");
  }

  const api = { MODELOS, CODIGO, achar, envolver, fonte };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (raiz) raiz.CentralEmailModelos = api;
})(typeof window !== "undefined" ? window : null);
