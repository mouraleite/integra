/* 14/12/2026 (Z85): envio do documento gerado para a assinatura digital (Clicksign).
   Aparece depois de gerar o PDF quando o modelo tem a assinatura ligada em Documentos padrões.
   Quem assina sai do próprio documento (window.legalDocAssinantes: compradores e cônjuges), na ordem e nos prazos do
   modelo (DocPadraoAssinatura.montarAssinantes). E-mail que faltar é digitado aqui. O envelope fica gravado em
   relacionamento_docs_assinatura.extra.clicksign e é acompanhado em Relacionamento › Documentos em assinatura. */
(function () {
  "use strict";
  const esc = (v) => String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const emailOk = (e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(e || "").trim());
  const PAPEL = { "Cliente": "Comprador", "Cônjuge": "Cônjuge" };

  function base64(bytes) {
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    let s = "";
    for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    return btoa(s);
  }

  // Testemunhas escolhidas na geração ({ id, nome } ou { email }): o e-mail vem do cadastro de usuários.
  function comEmail(ts) {
    let users = [];
    try { users = JSON.parse(localStorage.getItem("crm_users") || "[]") || []; } catch (e) {}
    if ((!users || !users.length) && window.ConfigUsersApp && Array.isArray(ConfigUsersApp.users)) users = ConfigUsersApp.users;
    return (ts || []).filter(Boolean).map((t) => {
      if (t.email) return { nome: t.nome || t.name || "", email: String(t.email).toLowerCase() };
      const u = users.find((x) => (t.id && String(x.id) === String(t.id)) || (t.nome && String(x.name || x.nome || "").toUpperCase() === String(t.nome).toUpperCase())) || {};
      return { nome: t.nome || u.name || u.nome || "", email: String(u.email || "").toLowerCase() };
    });
  }

  /* 28/12/2026 (pedido do Israel): o arquivo e o envelope na Clicksign levam o nome no padrão do extrato:
     "Distrato 17701 C-113 ｜ Título 17953 ｜ NOME DO CLIENTE". Sem os dados, fica o nome de antes. */
  function nomePadrao(o, tipoNome) {
    try {
      if (typeof window.buildFichaPdfFilename !== "function") return "";
      const D = window.DocAssinaturaApp;
      const rotulo = String(tipoNome || (D && typeof D.tipoLabel === "function" && o.tipo ? D.tipoLabel(o.tipo) : "") || o.nome || "Documento").trim();
      const unidade = String(o.unidade || "").replace(/^U-/i, "").replace(/\s*-\s*/g, "-").trim();
      const titulo = String(o.titulo || "").trim();
      const cliente = String(o.cliente || "").trim();
      if (!titulo && !unidade) return "";
      const cc = String(o.centroId || "").replace(/\D/g, "") || ((unidade.match(/^(\d{4,6})\b/) || [])[1] || "N/D");
      return window.buildFichaPdfFilename(rotulo, { contrato: unidade || "N/D", titulo: titulo || "-", nome: cliente || "Cliente", costCenterId: cc });
    } catch (e) { return ""; }
  }

  const App = {
    nomePadrao,
    disponivel(tipo) {
      return !!(window.DocPadraoAssinatura && DocPadraoAssinatura.ativo && DocPadraoAssinatura.ativo(tipo));
    },

    /** Representante da empresa fixo de algum modelo (nome e e-mail preenchidos), ou null. */
    representanteFixo() {
      const mapa = (window.DocPadraoAssinatura && window.DocPadraoAssinatura.mapa) || {};
      const ok = (a) => a && /^(Representante da empresa|Anuente)$/.test(a.papel || "") && String(a.nome || "").trim()
        && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(a.email || "").trim());
      const ordem = ["reneg", "aditamento", "distrato"].concat(Object.keys(mapa));
      for (const t of ordem) {
        const lista = mapa[t] && mapa[t].cfg && Array.isArray(mapa[t].cfg.assinantes) ? mapa[t].cfg.assinantes : [];
        const r = lista.find((a) => ok(a) && a.papel === "Representante da empresa") || lista.find(ok);
        if (r) return { nome: String(r.nome).trim(), email: String(r.email).trim().toLowerCase() };
      }
      return null;
    },

    /* o: { tipo, bytes, nomeArquivo, nome, cliente, titulo, unidade, centroId, centroNome, titularId, pessoas, testemunhas } */
    abrir(o) {
      o = o || {};
      // 21/12/2026: reenvio depois de cancelar na Clicksign: os assinantes do envio anterior já vêm prontos.
      const reenvio = Array.isArray(o.assinantesProntos) && o.assinantesProntos.length > 0;
      if (!reenvio && !this.disponivel(o.tipo)) return;
      let plano;
      if (reenvio) {
        plano = { assinantes: o.assinantesProntos.map((a) => ({ papel: a.papel, etapa: Number(a.etapa) || 1, prazoDias: Number(a.prazoDias) || 2, nome: a.nome || "", email: a.email || "", cpf: a.cpf || "" })),
          prazoDias: Number(o.prazoDias) || 15, lembrete: o.lembrete || null, tagSienge: o.tagSienge };
      } else {
        try { plano = DocPadraoAssinatura.montarAssinantes(o.tipo, { pessoas: o.pessoas || [], testemunhas: comEmail(o.testemunhas), permitirRepetido: !!o.teste }); }
        catch (e) { alert("Não dá para enviar para assinatura: " + ((e && e.message) || e)); return; }
      }
      // 14/12/2026: o modelo sem linha de testemunha (ex.: confissão de dívida) recebe as 2 escolhidas na geração
      // como último passo, para quem assina ver e receber o pedido.
      const tsGer = reenvio ? [] : comEmail(o.testemunhas).filter((t) => t.nome && emailOk(t.email));
      if (tsGer.length && !plano.assinantes.some((a) => a.papel === "Testemunha")) {
        const ult = Math.max(0, ...plano.assinantes.map((a) => Number(a.etapa) || 1)) + 1;
        tsGer.forEach((t) => plano.assinantes.push({ papel: "Testemunha", etapa: ult, prazoDias: 2, nome: t.nome, email: t.email, cpf: "" }));
      }
      // Representante sem nome no modelo: usa o representante da empresa já definido em outro modelo (24/12/2026: antes
      // entrava quem estava enviando, e o documento saía com o operador assinando pela empresa). Só sem nenhum
      // representante definido em modelo algum é que cai em quem está enviando (a Clicksign exige o nome).
      const euU = (window.AppState && AppState.currentUser) || {};
      const repFixo = this.representanteFixo();
      plano.assinantes.forEach((a) => {
        if (String(a.nome || "").trim() || !/representante/i.test(a.papel || "")) return;
        if (repFixo) { a.nome = repFixo.nome; if (!String(a.email || "").trim()) a.email = repFixo.email; }
        else a.nome = euU.name || euU.nome || "";
      });
      // 14/12/2026: documento de teste (título de teste da renegociação): todos assinam pelo e-mail de quem testa,
      // com um apelido por papel (fulano+cliente@...), para a Clicksign aceitar e tudo chegar na mesma caixa. Sem CPF.
      if (o.teste) {
        const eu = String(euU.email || (window.AppState && AppState.userEmail) || localStorage.getItem("crm_user_email") || plano.assinantes.map((a) => a.email).find(emailOk) || "").toLowerCase();
        const m = eu.match(/^([^@+]+)(?:\+[^@]*)?@(.+)$/);
        const vistos = {};
        if (m) plano.assinantes = plano.assinantes.map((a) => {
          let tag = String(PAPEL[a.papel] || a.papel || "assinante").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "");
          vistos[tag] = (vistos[tag] || 0) + 1;
          if (vistos[tag] > 1) tag += vistos[tag];
          return Object.assign({}, a, { email: m[1] + "+" + tag + "@" + m[2], cpf: "" });
        });
      }
      document.getElementById("dae-ov")?.remove();
      const ov = document.createElement("div");
      ov.id = "dae-ov";
      ov.className = "dae-ov";
      const etapas = [...new Set(plano.assinantes.map((a) => a.etapa))].sort((a, b) => a - b);
      const linhas = etapas.map((et, k) => `<div class="dae-passo"><div class="dae-passo-n">${k + 1}</div><div class="dae-passo-c">
          <div class="dae-passo-t">${k === 0 ? "Assinam primeiro" : k === etapas.length - 1 ? "Assinam por último" : "Depois assinam"}</div>
          ${plano.assinantes.map((a, i) => [a, i]).filter((x) => x[0].etapa === et).map(([a, i]) => `<div class="dae-pes">
            <span class="dae-papel">${esc(PAPEL[a.papel] || a.papel)}</span>
            ${String(a.nome || "").trim() ? `<b class="dae-nome" title="${esc(a.nome)}">${esc(a.nome)}${a.de ? `<small> · de ${esc(a.de)}</small>` : ""}</b>` : `<input type="text" class="dae-nome-in is-falta" data-i="${i}" placeholder="Nome de quem assina">`}
            <input type="email" autocomplete="off" name="dae-email-${i}" class="dae-email${emailOk(a.email) ? "" : " is-falta"}" data-i="${i}" value="${esc(a.email || "")}" placeholder="E-mail para a assinatura">
            <small class="dae-prazo">até ${Number(a.prazoDias) || "-"} dia(s) útil(eis)</small>
          </div>`).join("")}
        </div></div>`).join('<div class="dae-seta">↓ quando todos acima assinarem</div>');
      ov.innerHTML = `<div class="dae-jan" role="dialog" aria-modal="true" aria-label="Enviar para assinatura">
        <div class="dae-cab"><div><b>${o.pedirOk ? "Quem vai assinar (vai junto com o pedido de OK)" : reenvio ? "Reenviar para assinatura (Clicksign)" : "Enviar para assinatura (Clicksign)"}</b><small>${esc(o.nome || o.nomeArquivo || "Documento")}</small></div><button type="button" class="btn btn-fechar" data-f="fechar">Fechar</button></div>
        <div class="dae-corpo">
          ${o.teste ? '<p class="dae-dica" style="background:#fef3c7;color:#92400e;border-radius:8px;padding:8px 10px;font-weight:600;">🧪 Título de teste: todos os assinantes recebem no seu e-mail (um apelido por papel, ex.: +cliente, +testemunha). O CPF não é pedido.</p>' : ""}
          ${o.pedirOk ? '<p class="dae-dica" style="background:#fffbeb;color:#92400e;border-radius:8px;padding:8px 10px;font-weight:600;">Confira os e-mails. O termo vai para o administrador principal; quando ele aprovar, segue direto para a Clicksign em seu nome.</p>' : ""}
          <p class="dae-dica">Cada passo só recebe o pedido quando o anterior termina. Confira os e-mails: quem estiver sem e-mail precisa de um para assinar.</p>
          ${linhas}
          <p class="dae-rodape-info">Prazo total: ${plano.prazoDias} dias corridos · ${plano.lembrete ? "lembrete a cada " + plano.lembrete + " dia(s)" : "sem lembrete"}</p>
          ${reenvio ? '<p class="dae-dica" style="background:#fef3c7;color:#92400e;border-radius:8px;padding:8px 10px;font-weight:600;">O envio anterior foi cancelado na Clicksign. Corrija os e-mails e reenvie o mesmo documento.</p>' : ""}
          ${reenvio && o.avisoReenvio ? '<p class="dae-dica" style="background:' + (o.avisoReenvioOk ? '#dcfce7;color:#166534' : '#fee2e2;color:#991b1b') + ';border-radius:8px;padding:8px 10px;font-weight:600;">' + String(o.avisoReenvio).replace(/[<>&]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;" })[c]) + '</p>' : ""}
          <label class="dae-conferi" style="display:flex;gap:8px;align-items:flex-start;margin:10px 0 4px;padding:10px 12px;border:1.5px solid #255742;border-radius:8px;background:#f0fdf4;font-weight:600;cursor:pointer;"><input type="checkbox" data-f="conferi" style="margin-top:3px;"> <span>Conferi os e-mails de todos os assinantes (cliente, cônjuge, representante e testemunhas). O aceite fica registrado com o meu usuário e o horário.</span></label>
          <div class="dae-msg" role="status"></div>
        </div>
        <div class="dae-acoes"><button type="button" class="btn btn-primary" data-f="enviar">${o.pedirOk ? "Enviar pedido ao administrador" : "Enviar para assinatura"}</button></div>
      </div>`;
      document.body.appendChild(ov);
      const msg = ov.querySelector(".dae-msg");
      // 28/12/2026: envio obrigatório (distrato): fechar sem enviar pede confirmação e avisa quem abriu (descarta o documento).
      let enviado = false;
      const fechar = async () => {
        if (!enviado && o.obrigatorio && typeof o.aoFecharSemEnviar === "function") {
          const txt = "O documento ainda não foi enviado para a Clicksign. Se fechar agora, ele é descartado e não conta como gerado. Fechar mesmo assim?";
          const ok = typeof window.mouraConfirm === "function" ? await window.mouraConfirm(txt) : confirm(txt);
          if (!ok) return;
          ov.remove();
          try { await o.aoFecharSemEnviar(); } catch (e) { console.warn("[Clicksign] aoFecharSemEnviar", e); }
          return;
        }
        ov.remove();
      };
      ov.querySelector('[data-f="fechar"]').onclick = fechar;
      ov.querySelectorAll(".dae-email").forEach((inp) => { inp.oninput = () => inp.classList.toggle("is-falta", !emailOk(inp.value)); });
      ov.querySelectorAll(".dae-nome-in").forEach((inp) => { inp.oninput = () => inp.classList.toggle("is-falta", !inp.value.trim()); });
      const bt = ov.querySelector('[data-f="enviar"]');
      const conferi = ov.querySelector('[data-f="conferi"]');
      bt.disabled = true;
      bt.title = "Marque que conferiu os e-mails";
      conferi.onchange = () => { bt.disabled = !conferi.checked; bt.title = conferi.checked ? "" : "Marque que conferiu os e-mails"; };
      bt.onclick = async () => {
        if (!conferi.checked) { msg.className = "dae-msg is-erro"; msg.textContent = "Marque que conferiu os e-mails de todos os assinantes."; return; }
        const assinantes = plano.assinantes.map((a, i) => {
          const nomeIn = ov.querySelector(`.dae-nome-in[data-i="${i}"]`);
          return Object.assign({}, a, { nome: nomeIn ? String(nomeIn.value || "").trim() : a.nome,
            email: String((ov.querySelector(`.dae-email[data-i="${i}"]`) || {}).value || "").trim().toLowerCase() });
        });
        const semNome = assinantes.find((a) => !String(a.nome || "").trim());
        if (semNome) { msg.className = "dae-msg is-erro"; msg.textContent = "Informe o nome de quem assina como " + (PAPEL[semNome.papel] || semNome.papel) + "."; return; }
        const falta = assinantes.find((a) => !emailOk(a.email));
        if (falta) { msg.className = "dae-msg is-erro"; msg.textContent = "Informe o e-mail de " + falta.nome + "."; return; }
        if (o.teste) { // no teste, e-mail repetido ganha um apelido (+2, +3) em vez de travar o envio
          const ja = {};
          assinantes.forEach((a) => { let e = a.email, n = 1; while (ja[e]) { n++; e = a.email.replace("@", (a.email.includes("+") ? "" : "+") + "x" + n + "@"); } ja[e] = 1; a.email = e; });
        }
        const vistos = {};
        for (const a of assinantes) { if (vistos[a.email]) { msg.className = "dae-msg is-erro"; msg.textContent = "O e-mail " + a.email + " aparece duas vezes: cada pessoa precisa de um e-mail próprio."; return; } vistos[a.email] = 1; }
        bt.disabled = true; bt.textContent = "Enviando…"; msg.className = "dae-msg"; msg.textContent = "";
        const euC = (window.AppState && AppState.currentUser) || {};
        const emailsConferidos = { por: euC.name || euC.nome || "", porEmail: String(euC.email || (window.AppState && AppState.userEmail) || "").toLowerCase(),
          em: new Date().toISOString(), emails: assinantes.map((a) => a.email) };
        // 17/12/2026: aditamento só de vencimento: os assinantes vão junto com o pedido de OK; o envio é feito na aprovação.
        if (typeof o.pedirOk === "function") {
          try {
            await o.pedirOk({ assinantes: assinantes.map((a) => ({ nome: a.nome, email: a.email, papel: a.papel, etapa: a.etapa, prazoDias: a.prazoDias, cpf: a.cpf || "" })),
              prazoDias: plano.prazoDias, lembrete: plano.lembrete, tagSienge: plano.tagSienge, emailsConferidos });
            msg.className = "dae-msg is-ok";
            msg.textContent = "✓ Pedido enviado ao administrador principal. Quando ele aprovar, o documento vai para a Clicksign e você recebe o aviso.";
            bt.remove();
          } catch (e) {
            bt.disabled = false; bt.textContent = "Tentar de novo";
            msg.className = "dae-msg is-erro"; msg.textContent = (e && e.message) || "Falha ao gravar o pedido.";
          }
          return;
        }
        try {
          const r = await fetch("/api/clicksign", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({
            acao: "enviar", contentBase64: base64(o.bytes),
            nome: (nomePadrao(o) || "").replace(/\.pdf$/i, "") || o.nome || "Documento",
            filename: nomePadrao(o) || o.nomeArquivo || (o.nome || "Documento") + ".pdf",
            prazoDias: plano.prazoDias, lembrete: plano.lembrete,
            assinantes: assinantes.map((a) => ({ nome: a.nome, email: a.email, papel: a.papel, etapa: a.etapa, prazoDias: a.prazoDias, cpf: a.cpf || "" }))
          }) });
          const d = await r.json().catch(() => ({}));
          if (!r.ok || !d.ok) throw new Error(d.error || "A Clicksign não recebeu o documento.");
          const eu = (window.AppState && AppState.currentUser) || {};
          const clicksign = { envelopeId: d.envelopeId, documentId: d.documentId, host: d.host || "", teste: !!d.teste, tagSienge: plano.tagSienge,
            enviadoEm: new Date().toISOString(), por: eu.name || eu.nome || "", porEmail: String(eu.email || d.por || "").toLowerCase(), prazo: d.prazo || "",
            assinantes: assinantes.map((a) => ({ papel: a.papel, etapa: a.etapa, nome: a.nome, email: a.email, prazoDias: a.prazoDias })), status: "running",
            emailsConferidos, lembrete: plano.lembrete || null, prazoDias: plano.prazoDias };
          enviado = true;
          await this.registrar(o, clicksign);
          if (typeof o.aoEnviar === "function") { try { await o.aoEnviar(clicksign); } catch (eAo) { console.warn("[Clicksign] aoEnviar", eAo); } }
          msg.className = "dae-msg is-ok";
          msg.innerHTML = "✓ Enviado. Os compradores recebem o pedido por e-mail agora; o acompanhamento fica em Relacionamento › Documentos em assinatura." + (d.teste ? " <b>(conta de teste da Clicksign)</b>" : "");
          bt.remove();
          if (o.tipo === "reneg" && typeof window.renegRepintarAviso === "function") setTimeout(window.renegRepintarAviso, 600);
        } catch (e) {
          bt.disabled = false; bt.textContent = "Tentar de novo";
          msg.className = "dae-msg is-erro"; msg.textContent = (e && e.message) || "Falha no envio.";
        }
      };
    },

    /* 17/12/2026: envio feito pelo administrador principal na aprovação do aditamento. O PDF já está guardado no
       documento (docId) gerado pelo operador; o servidor lê o arquivo de lá. O acompanhamento fica no nome do operador. */
    async enviarGuardado(p) {
      const envio = p.envio || {};
      const r = await fetch("/api/clicksign", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({
        acao: "enviar", docId: p.docId,
        nome: (nomePadrao(p) || "").replace(/\.pdf$/i, "") || p.nome || "Documento",
        filename: nomePadrao(p) || p.filename || (p.nome || "Documento") + ".pdf",
        prazoDias: envio.prazoDias, lembrete: envio.lembrete, assinantes: envio.assinantes || []
      }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.ok) throw new Error(d.error || "A Clicksign não recebeu o documento.");
      const eu = (window.AppState && AppState.currentUser) || {};
      const clicksign = { envelopeId: d.envelopeId, documentId: d.documentId, host: d.host || "", teste: !!d.teste, tagSienge: envio.tagSienge,
        enviadoEm: new Date().toISOString(), por: p.por || "", porEmail: String(p.porEmail || "").toLowerCase(), prazo: d.prazo || "",
        aprovadoPor: eu.name || eu.nome || "", aprovadoPorEmail: String(eu.email || "").toLowerCase(),
        assinantes: (envio.assinantes || []).map((a) => ({ papel: a.papel, etapa: a.etapa, nome: a.nome, email: a.email, prazoDias: a.prazoDias })), status: "running",
        emailsConferidos: envio.emailsConferidos || null, lembrete: envio.lembrete || null, prazoDias: envio.prazoDias || null };
      try {
        if (window.DadosCobranca) await window.DadosCobranca.tabela("relacionamento_docs_assinatura").gravar(p.docId, { clicksign }, { merge: true });
      } catch (e) {
        clicksign.erroRegistro = "Enviado à Clicksign (envelope " + d.envelopeId + "), mas não consegui gravar o acompanhamento.";
      }
      return clicksign;
    },

    async registrar(o, clicksign) {
      const D = window.DocAssinaturaApp;
      let row = null;
      // 15/12/2026: a tela que já registrou o documento (ex.: aditamento) manda o registro; não duplica a linha.
      if (o.registro) { try { row = await o.registro; } catch (e) { row = null; } }
      if (!row && D && typeof D.registrar === "function") {
        row = await D.registrar({ tipo: o.tipo, cliente: o.cliente, titulo: o.titulo, unidade: o.unidade, arquivo: o.nomeArquivo,
          centroId: o.centroId, centroNome: o.centroNome, titularId: o.titularId, titularNome: o.cliente, bytes: o.bytes });
      }
      if (row && row.id && !String(row.id).startsWith("local-") && window.DadosCobranca) {
        // 15/12/2026: distrato permuta leva o que será baixado (pop-up do ADM) e a ocorrência do documento.
        // 21/12/2026: reenvio: o envio cancelado vai para o histórico e os campos dele não ficam na linha.
        let novoCs = clicksign;
        if (o.anterior && o.anterior.envelopeId) {
          const limpo = {};
          Object.keys(o.anterior).forEach((k) => { limpo[k] = null; });
          const ant = { envelopeId: o.anterior.envelopeId, enviadoEm: o.anterior.enviadoEm || "", canceladoEm: o.anterior.canceladoEm || "",
            canceladoPor: o.anterior.canceladoPor || "", motivo: o.anterior.motivoCancelamento || "",
            emails: (o.anterior.assinantes || []).map((a) => a.email) };
          novoCs = Object.assign(limpo, clicksign, { anteriores: (o.anterior.anteriores || []).concat([ant]) });
        }
        const extra = { clicksign: novoCs };
        if (o.permuta) extra.permuta = o.permuta;
        if (o.ocorrencia) extra.ocorrencia = o.ocorrencia;
        await window.DadosCobranca.tabela("relacionamento_docs_assinatura").gravar(row.id, extra, { merge: true });
        Object.assign(row, extra);
        if (D && D.pintar && document.getElementById("tab-relacionamento_assinaturas")) { try { D.pintar(); } catch (e) {} }
      } else {
        throw new Error("O documento foi para a Clicksign, mas não consegui registrar o acompanhamento no Integra (envelope " + clicksign.envelopeId + ").");
      }
    }
  };

  window.DocAssinaturaEnvio = App;
})();
