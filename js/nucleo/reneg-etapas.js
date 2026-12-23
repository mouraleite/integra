/* 14/12/2026 (Z89): a renegociação em 9 etapas.
   - renegEtapaAtual(p, tcd) / renegEtapasHtml(info): a barra de etapas (feitas com ✓ e data, atual em destaque);
   - renegModalGravar(results, ctx): pop-up da etapa 1 (no lugar do confirm de "Gravar a proposta");
   - a barra no aviso da proposta (tela da renegociação), com o botão das etapas 8 e 9 quando o TCD está assinado;
   - Ocorrências e Promessas › "Status da renegociação": uma janela com cada proposta do cliente, a barra e o botão
     do próximo passo quando ele depende de uma pessoa.
   O fim (Sienge + boleto + e-mail) roda no servidor: /api/reneg-final (estado / concluir). */
(function () {
  "use strict";

  const ETAPAS = [
    "Gravar a proposta",
    "Aceite do cliente e proposta com QR Code",
    "Pagamento do sinal confirmado",
    "Termo de confissão de dívida (TCD) gerado",
    "TCD enviado para a Clicksign",
    "Assinado por todos",
    "TCD assinado salvo na unidade do Sienge",
    "Renegociação lançada no Sienge",
    "Boleto da 1ª parcela do acordo enviado ao cliente"
  ];
  const HUMANAS = { 2: true, 3: true, 4: true, 5: true, 6: true, 8: true, 9: true };

  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const brl = (v) => (Number(v) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  const br = (iso) => { const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? m[3] + "/" + m[2] + "/" + m[1] : ""; };
  const billDe = (v) => String(v || "").replace(/^B-/i, "").split("-")[0].replace(/\D/g, "");
  const tcdFechado = (t) => !!(t && (t.status === "closed" || t.concluidoEm || ((t.pessoas || []).length > 0 && t.pessoas.every((x) => x.situacao === "assinou"))));

  /* Etapa atual (1 a 9; 10 = tudo feito) e as datas de cada etapa feita. */
  function renegEtapaAtual(p, tcd) {
    p = p || {};
    const feito = {};
    const ok = (n, data) => { feito[n] = data || "ok"; };
    if (p.id || p.customerId) ok(1, p.gravadaEm || p.dataBase || p.createdAt);
    if (p.status === "ativa" || p.status === "concluida" || p.aceitaEm) ok(2, p.aceitaEm || p.createdAt);
    if (p.sinalPago) ok(3, p.sinalPagoEm);
    if (p.status === "concluida") ok(4, p.concluidaEm);
    if (tcd && tcd.envelopeId) ok(5, tcd.enviadoEm);
    if (tcdFechado(tcd)) ok(6, tcd.concluidoEm);
    if (tcd && tcd.siengeSalvoEm) ok(7, tcd.siengeSalvoEm);
    if (p.siengeRenegEm || p.reparcelamentoEnviado) ok(8, p.siengeRenegEm || p.reparcelamentoEnviadoEm);
    if (p.boletoEnviadoEm) ok(9, p.boletoEnviadoEm);
    let atual = 10;
    for (let n = 1; n <= 9; n++) if (!feito[n]) { atual = n; break; }
    return { atual, feito, expirada: p.status === "expirada", cancelada: p.status === "cancelada" };
  }

  function renegEtapasHtml(info, titulo) {
    info = info || { atual: 1, feito: {} };
    const tit = billDe(titulo || info.titulo || "");
    const itens = ETAPAS.map((nome, i) => {
      const n = i + 1;
      const f = info.feito && info.feito[n];
      const cls = f ? "ok" : (n === info.atual ? (info.expirada || info.cancelada ? "exp" : "atual") : "");
      const data = f && f !== "ok" ? br(f) : "";
      return '<li class="rg-et ' + cls + '" data-et="' + n + '" title="' + esc(nome) + '"><span class="rg-et-n">' + (f ? "✓" : n) + '</span>'
        + '<span class="rg-et-t">' + esc(nome) + "</span>" + (data ? '<span class="rg-et-d">' + data + "</span>" : "") + "</li>";
    }).join("");
    const topo = info.atual > 9 ? "Renegociação concluída" : info.cancelada ? "Proposta cancelada na etapa " + info.atual : (info.expirada ? "Proposta expirada na etapa " + info.atual : "Estamos na etapa " + info.atual + " de 9: " + ETAPAS[info.atual - 1]);
    return '<div class="rg-etapas"><div class="rg-etapas-topo">' + esc(topo) + "" + '</div><ol class="rg-etapas-lista"' + (tit ? ' data-rg-tit="' + tit + '"' : "") + ">" + itens + "</ol></div>";
  }

  async function api(acao, corpo) {
    const r = await fetch("/api/reneg-final", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(Object.assign({ acao }, corpo || {})) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok && !(j && j.etapa)) throw new Error((j && j.error) || ("Erro " + r.status));
    return j;
  }
  const estadoTitulo = (titulo) => api("estado", { titulo });

  /* Janela padrão: um "Fechar" laranja no cabeçalho. Devolve { el, fechar }. */
  function abrirJanela(titulo, corpo, rodape, aoFechar) {
    const ov = document.createElement("div");
    ov.className = "rg-modal-fundo";
    ov.innerHTML = '<div class="rg-modal" role="dialog" aria-modal="true"><div class="rg-modal-cab"><h3>' + esc(titulo) + '</h3>'
      + '<button type="button" class="btn btn-fechar" data-rg-fechar>Fechar</button></div><div class="rg-modal-corpo">' + corpo + "</div>"
      + (rodape ? '<div class="rg-modal-rod">' + rodape + "</div>" : "") + "</div>";
    document.body.appendChild(ov);
    const fechar = (v) => { ov.remove(); if (aoFechar) aoFechar(v); };
    ov.querySelector("[data-rg-fechar]").onclick = () => fechar(false);
    ov.addEventListener("keydown", (e) => { if (e.key === "Escape") fechar(false); });
    return { el: ov, fechar };
  }

  /* Etapa 1: pop-up de gravar a proposta. ctx = { aceiteAte, validaAte, hoje }. */
  function renegModalGravar(results, ctx) {
    results = results || {};
    ctx = ctx || {};
    const qtd = Number(results.instQty) || 0;
    const parc = Number(results.installmentValue) || 0;
    const sinal = Number(results.sinalValue) || 0;
    const forma = results.cenario === "somar" ? "Somar às próximas parcelas" : (results.cenario === "diluir" ? "Diluir nas parcelas a vencer" : (results.cenario === "cartao" ? "Cartão de crédito" : "Acordo separado"));
    const prim = String(results.firstDueDate || results.firstDueDateStr || "").slice(0, 10);
    let ult = "";
    if (prim && qtd > 0) { const d = new Date(prim + "T12:00:00"); d.setMonth(d.getMonth() + qtd - 1); ult = d.toISOString().slice(0, 10); }
    const sinalDue = String(results.sinalDueStr || "").slice(0, 10);
    const total = results.grossDebt != null ? Number(results.grossDebt) : null;
    const linha = (r, v, forte) => '<div class="rg-l"><span>' + esc(r) + "</span><b" + (forte ? ' class="rg-forte"' : "") + ">" + v + "</b></div>";
    const corpo = renegEtapasHtml({ atual: 1, feito: {} })
      + '<div class="rg-cards"><div class="rg-card"><h4>A proposta</h4>'
      + linha("Forma", esc(forma))
      + (total != null && total > 0 ? linha("Valor renegociado", brl(total)) : "")
      + linha("Sinal", brl(sinal) + (sinalDue ? " · vence " + br(sinalDue) : ""))
      + linha("Parcelas", qtd + "× de " + brl(parc))
      + (prim ? linha("1º vencimento", br(prim)) : "")
      + (ult ? linha("Último vencimento", br(ult)) : "")
      + linha("Total do acordo", brl(sinal + qtd * parc), true)
      + '</div><div class="rg-card"><h4>Prazos</h4>'
      + linha("Multa e juros", "congelados em " + br(ctx.hoje))
      + linha("Aceite do cliente até", br(ctx.aceiteAte) + " (2 dias úteis)")
      + linha("Proposta vale até", br(ctx.validaAte))
      + (sinalDue ? linha("Sinal pago até", br(sinalDue)) : "")
      + "</div></div>"
      + '<div class="rg-prox">➡️ <b>Próximo passo:</b> com o aceite do cliente, gere a proposta com QR Code (etapa 2).</div>';
    return new Promise((resolve) => {
      const j = abrirJanela("Renegociação · Etapa 1 de 9: gravar a proposta", corpo,
        '<button type="button" class="btn btn-primary" data-rg-gravar>Gravar proposta</button>', resolve);
      j.el.querySelector("[data-rg-gravar]").onclick = () => j.fechar(true);
      j.el.querySelector("[data-rg-gravar]").focus();
    });
  }

  /* ---------- barra no aviso da proposta (tela da renegociação) ---------- */
  async function pintarNoAviso(box, p) {
    if (!box || !p) return;
    let barra = box.querySelector(".rg-etapas-aviso");
    if (!barra) { barra = document.createElement("div"); barra.className = "rg-etapas-aviso"; box.insertBefore(barra, box.firstChild); }
    barra.innerHTML = renegEtapasHtml(renegEtapaAtual(p, null));
    if (p.status !== "concluida") return;
    const titulo = billDe(p.saleId);
    try {
      const e = await estadoTitulo(titulo);
      const pp = Object.assign({}, p, (e && e.proposta) || {});
      const info = renegEtapaAtual(pp, e && e.tcd);
      barra.innerHTML = renegEtapasHtml(info, titulo);
      // 14/12/2026: TCD já enviado e ainda em assinatura: a tela mostra o quadro da Clicksign (quem assinou, quem falta)
      // e o botão de baixo deixa de ser "Gerar termo".
      const temTcd = !!(e && e.tcd && e.tcd.envelopeId);
      window._renegTcdAberto = (temTcd && info.atual <= 9) ? { id: p.id, tcd: e.tcd, fechado: tcdFechado(e.tcd) } : null;
      if (temTcd && info.atual <= 9) pintarClicksign(barra, pp, e.tcd, () => pintarNoAviso(box, p), info, () => concluir(pp, () => pintarNoAviso(box, p)));
      if (typeof window.atualizarBotaoReneg === "function") window.atualizarBotaoReneg();
      // 14/12/2026 (Z92): enquanto o quadro está na tela, relê o estado a cada 60 s (o servidor lê a Clicksign de 10 em 10 min).
      clearTimeout(box._rgTimer);
      if (temTcd && info.atual <= 9) box._rgTimer = setTimeout(() => { if (box.isConnected && box.offsetParent) pintarNoAviso(box, p); }, 60000);
    } catch (err) { /* sem a rota, fica a barra das etapas 1 a 4 */ }
  }

  /* Quadro da assinatura na Clicksign, dentro da tela da renegociação (etapas 5 e 6). */
  function pintarClicksign(barra, p, tcd, repintar, info, lancar) {
    const pes = (tcd.pessoas || []).slice().sort((a, b) => (Number(a.etapa) || 0) - (Number(b.etapa) || 0));
    const feitos = pes.filter((x) => x.situacao === "assinou").length;
    const ico = (x) => x.situacao === "assinou" ? "✅" : x.situacao === "recusou" ? "⛔" : x.atrasado ? "⏰" : "⏳";
    const sit = (x) => x.situacao === "assinou" ? "assinou" + (x.assinouEm ? " em " + br(x.assinouEm) : "") : x.situacao === "recusou" ? "recusou" : (x.prazo ? "aguardando · prazo " + br(x.prazo) : "aguardando");
    const host = tcd.host || (tcd.teste ? "sandbox.clicksign.com" : "app.clicksign.com");
    const fechado = tcdFechado(tcd);
    const div = document.createElement("div");
    div.className = "rg-cs" + (fechado ? " fechado" : "");
    div.id = "rg-cs";
    const at = tcd.atualizadoEm ? new Date(tcd.atualizadoEm).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) : "";
    const proximo = fechado ? '<div class="rg-cs-prox"><b>Próximo passo</b><ol>'
      + '<li class="' + (tcd.siengeSalvoEm ? "ok" : "") + '"><b>Etapa 7 · TCD assinado na unidade do Sienge.</b> ' + (tcd.siengeSalvoEm ? "✅ Salvo em " + br(tcd.siengeSalvoEm) + "." : (tcd.siengeErro ? "⚠️ Ainda não salvou: " + esc(tcd.siengeErro) + " O botão abaixo tenta de novo." : "Vai sozinho; o botão abaixo também salva.")) + "</li>"
      + "<li><b>Etapas 8 e 9 · Lançar no Sienge e enviar o boleto.</b> Lança o reparcelamento no título, gera o boleto da 1ª parcela do acordo e envia para o e-mail do cliente." + (tcd.teste || (typeof window.renegTituloEmTeste === "function" && window.renegTituloEmTeste(billDe(p.saleId))) ? " <em>Título de teste: pede uma confirmação extra.</em>" : "") + "</li></ol>"
      + '<button type="button" class="btn btn-primary rg-btn-final">Lançar renegociação no Sienge e enviar o boleto (etapas 8 e 9)</button></div>' : "";
    div.innerHTML = '<div class="rg-cs-cab"><b>' + (fechado ? "✅ Assinado por todos na Clicksign" : "✍️ Assinatura na Clicksign") + "</b><span>" + feitos + " de " + pes.length + " assinaram"
      + (at ? " · lido às " + at + " (atualiza sozinho)" : "")
      + (tcd.enviadoEm ? " · enviado em " + br(tcd.enviadoEm) : "") + (tcd.teste ? ' · <em>conta de teste</em>' : "") + "</span></div>"
      + (pes.length ? '<div class="rg-cs-barra"><u style="width:' + (pes.length ? Math.round(feitos / pes.length * 100) : 0) + '%"></u></div>'
        + '<table class="rg-cs-tab"><tbody>' + pes.map((x) => '<tr class="' + (x.situacao === "assinou" ? "ok" : x.atrasado ? "atr" : "") + '"><td>' + ico(x) + '</td><td><b>' + esc(x.nome) + "</b></td><td>" + esc(x.papel)
          + '</td><td>passo ' + esc(x.etapa || "-") + "</td><td>" + esc(sit(x)) + "</td></tr>").join("") + "</tbody></table>" : '<p class="rg-prox">Toque em Atualizar situação para ler os assinantes na Clicksign.</p>')
      + proximo + '<div class="rg-cs-acoes"><button type="button" class="btn ' + (fechado ? "btn-outline" : "btn-primary") + '" data-cs="atualizar">Atualizar situação</button>'
      + (fechado ? "" : '<button type="button" class="btn btn-outline" data-cs="lembrar">Reenviar lembrete</button>')
      + '<a class="btn btn-outline" href="https://' + esc(host) + '" target="_blank" rel="noopener">Abrir a Clicksign ↗</a>'
      + '<button type="button" class="btn btn-outline" data-cs="gerar">Gerar o termo de novo</button></div>';
    barra.appendChild(div);
    const bf = div.querySelector(".rg-btn-final");
    if (bf && lancar) bf.onclick = () => lancar();
    div.querySelectorAll("[data-cs]").forEach((b) => b.onclick = async () => {
      const acao = b.getAttribute("data-cs");
      if (acao === "gerar") { window._renegGerarDeNovo = true; try { window.handleRenegGenerateAction(); } finally { window._renegGerarDeNovo = false; } return; }
      b.disabled = true;
      try {
        await clicksign(acao, tcd.envelopeId);
        if (acao === "lembrar") { registrarOcorrencia(p, "lembrete da Clicksign reenviado", 6); alert("Lembrete reenviado pela Clicksign."); }
        if (repintar) await repintar();
      } catch (err) { alert((err && err.message) || err); b.disabled = false; }
    });
  }

  /* Motivo do cancelamento da proposta gravada (só administrador; app.js renegCancelarPropostaGravada).
     22/12/2026: também o pedido de baixa do operador (op.baixa) e o motivo já preenchido (op.motivo). */
  function renegPedirMotivoCancelamento(p, op) {
    op = op || {};
    return new Promise((resolve) => {
      const resumo = "A proposta gravada em " + esc(br(p.dataBase)) + " (sinal de " + brl(p.sinalValue) + " + " + (Number(p.instQty) || 0) + "× de " + brl(p.installmentValue) + ")";
      const corpo = (op.baixa
        ? '<div class="rg-alerta-vermelho">' + resumo + " vai para o administrador dar a baixa. Depois da baixa, você pode gravar uma proposta nova. Nada é apagado: fica registrado nas ocorrências do cliente.</div>"
        : '<div class="rg-alerta-vermelho">' + resumo + " será CANCELADA. Ela não pode ser excluída nem alterada: fica registrada nas ocorrências do cliente.</div>")
        + '<label class="pa-rot" for="rg-motivo" style="display:block;margin-top:12px;font-weight:700;">' + (op.baixa ? "Motivo do pedido de baixa" : "Motivo do cancelamento") + '</label><textarea id="rg-motivo" class="form-control" rows="3" maxlength="300" style="width:100%">' + esc(op.motivo || "") + "</textarea>"
        + '<div id="rg-motivo-erro" style="color:#b91c1c;margin-top:6px;" hidden>Escreva o motivo (pelo menos 5 letras).</div>';
      let motivo = null;
      const j = abrirJanela(op.baixa ? "Pedir baixa do acordo" : "Cancelar proposta gravada", corpo, '<button type="button" class="btn btn-primary" style="background:#dc2626" data-rg-cancelar>' + (op.baixa ? "Pedir a baixa" : "Cancelar a proposta") + "</button>", () => resolve(motivo));
      j.el.querySelector("[data-rg-cancelar]").onclick = () => {
        const v = String(j.el.querySelector("#rg-motivo").value || "").trim();
        if (v.length < 5) { j.el.querySelector("#rg-motivo-erro").hidden = false; return; }
        motivo = v; j.fechar(true);
      };
      j.el.querySelector("#rg-motivo").focus();
    });
  }

  async function renegConfirmarLancamentoTeste() {
    const msg = "Título de TESTE: isto lança a renegociação DE VERDADE no Sienge e envia o boleto ao e-mail do cliente. Confirmar?";
    return new Promise((resolve) => {
      const j = abrirJanela("Confirmar lançamento real", '<div class="rg-alerta-vermelho">' + esc(msg) + "</div>",
        '<button type="button" class="btn btn-primary" style="background:#dc2626" data-rg-sim>Sim, lançar de verdade</button>', resolve);
      j.el.querySelector("[data-rg-sim]").onclick = () => j.fechar(true);
    });
  }

  async function concluir(p, depois) {
    const titulo = billDe(p.saleId);
    const u = (window.AppState && AppState.currentUser) || {};
    const nomeUsuario = u.name || u.nome || "";
    let r;
    try {
      r = await api("concluir", { titulo, nomeUsuario });
      if (r && r.teste) {
        if (!(await renegConfirmarLancamentoTeste())) return;
        r = await api("concluir", { titulo, nomeUsuario, confirmoTeste: true });
      }
    } catch (e) { alert("Não consegui concluir: " + ((e && e.message) || e)); return; }
    if (r && r.ok) alert("Renegociação lançada no Sienge e boleto da 1ª parcela enviado ao cliente.");
    else if (r) {
      alert("Parou na etapa " + r.etapa + ": " + (r.motivo || ""));
      if (r.boletoUrl) window.open(r.boletoUrl, "_blank");
    }
    if (window.carregarRenegPropostas) { try { await window.carregarRenegPropostas(true); } catch (e) {} }
    if (depois) depois();
  }

  /* ---------- Ocorrências e Promessas › Status da renegociação ---------- */
  function propostasDoCliente(cid) {
    const out = [];
    const map = window._renegPropostasMap;
    if (!map || !cid) return out;
    map.forEach((p) => { if (p && String(p.customerId || "") === String(cid)) out.push(p); });
    out.sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")));
    return out;
  }

  function atualizarBotaoStatus() {
    const btn = document.getElementById("btn-reneg-status");
    if (!btn) return;
    const cid = window.AppState && AppState.selectedCustomerId;
    btn.style.display = propostasDoCliente(cid).length ? "inline-flex" : "none";
  }

  function registrarOcorrencia(p, texto, etapa) {
    try {
      if (!window.AppState || !p.customerId) return;
      const cid = String(p.customerId);
      AppState.notes = AppState.notes || {};
      const lista = AppState.notes[cid] || (AppState.notes[cid] = []);
      const u = AppState.currentUser || {};
      lista.unshift({ id: "reneg-etapa-" + p.id + "-" + etapa + "-" + Date.now(), date: new Date().toISOString(), author: u.name || u.nome || u.email || "",
        canal: "Integra", iniciativa: "Ativo", text: "Renegociação título " + billDe(p.saleId) + ": " + texto + " (etapa " + etapa + ").", saleId: billDe(p.saleId), promiseStatus: null });
      if (window.saveNotesToFirebase) window.saveNotesToFirebase(cid);
      if (typeof window.renderCustomerOccurrences === "function") window.renderCustomerOccurrences();
    } catch (e) {}
  }

  async function abrirReneg(p) {
    const saleId = billDe(p.saleId);
    const cid = p.customerId;
    const atual = window.AppState && String(AppState.selectedSaleId || "");
    if (billDe(atual) !== saleId && typeof window.viewCustomerCard === "function") await window.viewCustomerCard(cid, saleId);
    const b = document.getElementById("btn-renegotiate-page");
    if (b) b.click();
  }

  async function confirmarSinalTesteDe(p) {
    const ok = typeof window.mouraConfirm === "function"
      ? await window.mouraConfirm("TESTE: confirmar que o sinal de " + brl(p.sinalValue) + " foi pago?")
      : confirm("TESTE: confirmar que o sinal foi pago?");
    if (!ok) return false;
    const em = new Date().toISOString();
    const tab = window.DadosCobranca && window.DadosCobranca.tabela("reneg_propostas");
    if (tab) await tab.gravar(p.id, { sinalPago: true, sinalPagoEm: em, sinalSimulado: true }, { merge: true });
    Object.assign(p, { sinalPago: true, sinalPagoEm: em, sinalSimulado: true });
    registrarOcorrencia(p, "sinal confirmado (teste)", 3);
    return true;
  }

  async function clicksign(acao, envelopeId) {
    const r = await fetch("/api/clicksign", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ acao, envelopeId }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error((j && j.error) || ("Erro " + r.status));
    return j;
  }

  function blocoProposta(p, e) {
    const pp = Object.assign({}, p, (e && e.proposta) || {});
    const tcd = e && e.tcd;
    const info = renegEtapaAtual(pp, tcd);
    const titulo = billDe(p.saleId);
    const resumo = "Sinal de " + brl(p.sinalValue) + (p.sinalDue ? " até " + br(p.sinalDue) : "") + " · " + (Number(p.instQty) || 0) + "× de " + brl(p.installmentValue)
      + (p.aceiteAte && info.atual <= 2 ? " · aceite até " + br(p.aceiteAte) : "") + (p.validaAte ? " · vale até " + br(p.validaAte) : "");
    let prox = "";
    const a = info.atual;
    const teste = typeof window.renegTituloEmTeste === "function" && window.renegTituloEmTeste(titulo);
    if (info.cancelada) prox = '<div class="rg-prox">Cancelada' + (p.canceladaEm ? " em " + br(p.canceladaEm) : "") + (p.canceladaPor ? " por " + esc(p.canceladaPor) : "") + (p.motivoCancelamento ? ". Motivo: " + esc(p.motivoCancelamento) : "") + '.</div><button class="btn btn-outline" data-rg="abrir">Abrir a renegociação para uma proposta nova</button>';
    else if (info.expirada) prox = '<div class="rg-prox">Proposta expirada. Para seguir, faça uma proposta nova na tela da renegociação.</div><button class="btn btn-outline" data-rg="abrir">Abrir a renegociação</button>';
    else if (a === 2) prox = '<button class="btn btn-primary" data-rg="abrir">Abrir a renegociação para gerar a proposta com QR Code</button>';
    else if (a === 3) prox = '<div class="rg-prox">O sinal ainda não aparece como pago.</div>' + (teste ? '<button class="btn btn-primary" data-rg="sinal-teste">🧪 Confirmar pagamento do sinal (teste)</button> ' : "") + '<button class="btn btn-outline" data-rg="abrir">Conferir o pagamento agora</button>';
    else if (a === 4) prox = '<button class="btn btn-primary" data-rg="abrir">Abrir a renegociação para gerar o termo</button>';
    else if (a === 5) prox = '<button class="btn btn-primary" data-rg="abrir">Abrir a renegociação para enviar o TCD à Clicksign</button>';
    else if (a === 6) {
      const pes = (tcd && tcd.pessoas) || [];
      prox = (pes.length ? '<ul class="rg-pessoas">' + pes.map((x) => "<li>" + (x.situacao === "assinou" ? "✅" : (x.atrasado ? "⏰" : "⏳")) + " " + esc(x.nome) + ' <small>' + esc(x.papel) + (x.assinouEm ? " · assinou " + br(x.assinouEm) : (x.prazo ? " · prazo " + br(x.prazo) : "")) + "</small></li>").join("") + "</ul>" : "")
        + '<button class="btn btn-outline" data-rg="cs-atualizar">Atualizar situação</button> <button class="btn btn-outline" data-rg="cs-lembrar">Reenviar lembrete</button>';
    } else if (a === 7) prox = '<div class="rg-prox">Salvando o TCD assinado na unidade do Sienge (automático).' + (tcd && tcd.siengeErro ? " Último erro: " + esc(tcd.siengeErro) : "") + '</div><button class="btn btn-primary" data-rg="final">Lançar renegociação no Sienge e enviar o boleto</button>';
    else if (a === 8 || a === 9) prox = (pp.boletoPendente ? '<div class="rg-prox">' + esc(pp.boletoPendente) + "</div>" : "") + '<button class="btn btn-primary" data-rg="final">Lançar renegociação no Sienge e enviar o boleto</button>';
    else if (a > 9) prox = '<div class="rg-prox ok">✅ Concluída. Boleto da 1ª parcela enviado' + (pp.boletoEmail ? " para " + esc(pp.boletoEmail) : "") + (pp.boletoVenc ? " (vence " + br(pp.boletoVenc) + ")" : "") + ".</div>";
    return '<section class="rg-bloco" data-rg-id="' + esc(p.id) + '"><h4>Título ' + esc(titulo) + (teste ? ' <span class="rg-selo-teste">teste</span>' : "") + '</h4><div class="rg-resumo">' + esc(resumo) + "</div>"
      + renegEtapasHtml(info, titulo) + (prox ? '<div class="rg-acoes">' + prox + "</div>" : "") + "</section>";
  }

  async function abrirStatus() {
    const cid = window.AppState && AppState.selectedCustomerId;
    try { if (window.carregarRenegPropostas) await window.carregarRenegPropostas(true); } catch (e) {}
    const lista = propostasDoCliente(cid);
    const j = abrirJanela("Status da renegociação", '<div class="ml-load"><div class="loading-spinner"></div><span>Lendo as etapas…</span></div>');
    const corpo = j.el.querySelector(".rg-modal-corpo");
    const pintar = async () => {
      const ests = await Promise.all(lista.map((p) => (p.status === "concluida" ? estadoTitulo(billDe(p.saleId)).catch(() => null) : Promise.resolve(null))));
      corpo.innerHTML = lista.length ? lista.map((p, i) => blocoProposta(p, ests[i])).join("") : "<p>Este cliente não tem proposta de renegociação.</p>";
      corpo.querySelectorAll("[data-rg]").forEach((b) => {
        const sec = b.closest(".rg-bloco");
        const p = lista.find((x) => String(x.id) === sec.getAttribute("data-rg-id"));
        const e = ests[lista.indexOf(p)];
        b.onclick = async () => {
          const acao = b.getAttribute("data-rg");
          b.disabled = true;
          try {
            if (acao === "abrir") { j.fechar(); await abrirReneg(p); return; }
            if (acao === "sinal-teste") { await confirmarSinalTesteDe(p); }
            if (acao === "cs-atualizar") { await clicksign("atualizar", e.tcd.envelopeId); }
            if (acao === "cs-lembrar") { await clicksign("lembrar", e.tcd.envelopeId); registrarOcorrencia(p, "lembrete da Clicksign reenviado", 6); alert("Lembrete reenviado pela Clicksign."); }
            if (acao === "final") { await concluir(p); }
          } catch (err) { alert((err && err.message) || err); }
          await pintar();
        };
      });
    };
    await pintar();
  }

  /* Liga o botão e repinta a barra quando a ficha troca de ocorrências. */
  function ligar() {
    const btn = document.getElementById("btn-reneg-status");
    if (btn && !btn._rg) { btn._rg = true; btn.onclick = abrirStatus; }
    const orig = window.renderCustomerOccurrences;
    if (typeof orig === "function" && !orig._rg) {
      const novo = function () { const r = orig.apply(this, arguments); try { atualizarBotaoStatus(); } catch (e) {} return r; };
      novo._rg = true;
      window.renderCustomerOccurrences = novo;
    }
  }

  /* ---------- Fila: tag "Em renegociação" e quadro com a etapa ao passar o mouse ---------- */
  function propostaEmProcesso(p) {
    if (!p || p.status === "cancelada" || p.status === "expirada") return false;
    if (p.status === "concluida") return !p.boletoEnviadoEm;
    return typeof window.renegPropostaVale === "function" ? window.renegPropostaVale(p) : true;
  }
  function renegTagFilaHtml(client) {
    const p = typeof window.renegPropostaDeCliente === "function" ? window.renegPropostaDeCliente(client) : null;
    if (!propostaEmProcesso(p)) return "";
    const info = renegEtapaAtual(p, null);
    return '<span class="rg-tag-fila" data-reneg-tag="' + esc(p.id) + '" tabindex="0" aria-label="Em renegociação: etapa ' + info.atual + ' de 9">🤝 Reneg · ' + (p.status === "concluida" ? "TCD" : Math.min(info.atual, 9) + "/9") + "</span>";
  }
  const cacheEstado = {};
  async function estadoCache(titulo) {
    const c = cacheEstado[titulo];
    if (c && Date.now() - c.em < 300000) return c.v;
    const v = await estadoTitulo(titulo).catch(() => null);
    cacheEstado[titulo] = { em: Date.now(), v };
    return v;
  }
  let pop = null;
  function fecharPop() { if (pop) { pop.remove(); pop = null; } }
  async function abrirPop(el) {
    const id = el.getAttribute("data-reneg-tag");
    const p = window._renegPropostasMap && window._renegPropostasMap.get(id);
    if (!p) return;
    fecharPop();
    pop = document.createElement("div");
    pop.className = "rg-pop";
    const r = el.getBoundingClientRect();
    pop.style.top = Math.max(8, Math.min(window.innerHeight - 440, r.bottom + 6)) + "px";
    pop.style.left = Math.max(8, Math.min(window.innerWidth - 640, r.left - 260)) + "px";
    const titulo = billDe(p.saleId);
    const pinta = (e) => {
      if (!pop) return;
      const pp = Object.assign({}, p, (e && e.proposta) || {});
      const info = renegEtapaAtual(pp, e && e.tcd);
      const feitas = Math.min(9, Math.max(0, info.atual - 1));
      const pes = (e && e.tcd && e.tcd.pessoas) || [];
      const ass = pes.filter((x) => x.situacao === "assinou").length;
      pop.innerHTML = '<div class="rg-pop-cab">🤝 Renegociação em andamento · título ' + esc(titulo) + "</div>"
        + '<div class="rg-pop-res">Sinal de <b>' + brl(p.sinalValue) + "</b>" + (p.sinalDue ? " até " + br(p.sinalDue) : "") + " · <b>" + (Number(p.instQty) || 0) + "× de " + brl(p.installmentValue) + "</b></div>"
        + '<div class="rg-pop-prog"><i><u style="width:' + Math.round(feitas / 9 * 100) + '%"></u></i><span>' + feitas + " de 9 etapas</span></div>"
        + renegEtapasHtml(info)
        + (pes.length ? '<div class="rg-pop-cs">✍️ Clicksign: ' + ass + " de " + pes.length + " assinaram"
          + '<ul>' + pes.map((x) => "<li>" + (x.situacao === "assinou" ? "✅" : x.atrasado ? "⏰" : "⏳") + " " + esc(x.nome) + " <small>· " + esc(x.papel) + "</small></li>").join("") + "</ul></div>" : "");
    };
    pinta(null);
    document.body.appendChild(pop);
    if (p.status === "concluida") { const e = await estadoCache(titulo); if (pop && pop._id === id) pinta(e); }
    if (pop) pop._id = id;
  }
  document.addEventListener("mouseover", (ev) => {
    const el = ev.target && ev.target.closest && ev.target.closest("[data-reneg-tag]");
    if (el) { if (!pop || pop._id !== el.getAttribute("data-reneg-tag")) { abrirPop(el); if (pop) pop._id = el.getAttribute("data-reneg-tag"); } }
    else if (pop && !(ev.target.closest && ev.target.closest(".rg-pop"))) fecharPop();
  });
  document.addEventListener("focusin", (ev) => { const el = ev.target && ev.target.closest && ev.target.closest("[data-reneg-tag]"); if (el) abrirPop(el); });
  window.addEventListener("scroll", fecharPop, true);
  /* ---------- 14/12/2026: documentos de cada etapa (toque na etapa ou em "Documentos das etapas") ---------- */
  async function abrirPdf(url, btn) {
    if (!/^\/api\//.test(url)) { window.open(url, "_blank", "noopener"); return; }
    // Rotas do Integra pedem o login no cabeçalho: baixa aqui e abre o PDF numa aba nova.
    const aba = window.open("", "_blank");
    if (btn) btn.disabled = true;
    try {
      const r = await fetch(url);
      if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error((j && j.error) || ("Erro " + r.status)); }
      const blob = await r.blob();
      const link = URL.createObjectURL(blob);
      if (aba) aba.location.href = link; else window.open(link, "_blank");
      setTimeout(() => URL.revokeObjectURL(link), 120000);
    } catch (e) { if (aba) aba.close(); alert((e && e.message) || e); }
    finally { if (btn) btn.disabled = false; }
  }
  async function abrirDocumentos(titulo, etapa) {
    const j = abrirJanela("Documentos da renegociação · título " + titulo, '<div class="ml-load"><div class="loading-spinner"></div><span>Buscando os documentos…</span></div>');
    const corpo = j.el.querySelector(".rg-modal-corpo");
    let d;
    try { d = await api("documentos", { titulo }); } catch (e) { corpo.innerHTML = '<p class="rg-prox">' + esc((e && e.message) || e) + "</p>"; return; }
    const et = (d && d.etapas) || {};
    corpo.innerHTML = '<div class="rg-docs">' + ETAPAS.map((nome, i) => {
      const n = i + 1;
      const itens = et[n] || [];
      return '<section class="rg-doc-et' + (n === etapa ? " sel" : "") + '" data-doc-et="' + n + '"><h4><span class="rg-et-n">' + n + "</span>" + esc(nome) + "</h4>"
        + (itens.length ? "<ul>" + itens.map((x) => "<li><div><b>" + esc(x.nome) + "</b>" + (x.texto ? "<small>" + esc(x.texto) + "</small>" : "") + "</div>"
          + (x.url ? '<button type="button" class="btn btn-outline" data-doc-url="' + esc(x.url) + '">📄 Abrir PDF</button>' : "") + "</li>").join("") + "</ul>"
          : '<p class="rg-doc-vazio">Nada gerado nesta etapa ainda.</p>') + "</section>";
    }).join("") + "</div>";
    corpo.querySelectorAll("[data-doc-url]").forEach((b) => { b.onclick = () => abrirPdf(b.getAttribute("data-doc-url"), b); });
    const sel = etapa && corpo.querySelector('[data-doc-et="' + etapa + '"]');
    if (sel) sel.scrollIntoView({ block: "center" });
  }
  /* 14/12/2026: ícone 📄 em cada etapa que tem documento gerado; o toque abre o documento daquela etapa. */
  const cacheDocs = {};
  function docsDoTitulo(titulo) {
    const c = cacheDocs[titulo];
    if (c && Date.now() - c.em < 60000) return c.p;
    const pr = api("documentos", { titulo }).then((d) => (d && d.etapas) || {}).catch(() => ({}));
    cacheDocs[titulo] = { em: Date.now(), p: pr };
    return pr;
  }
  async function decorarDocs(ol) {
    if (!ol || ol._rgDocs) return;
    ol._rgDocs = true;
    const et = await docsDoTitulo(ol.getAttribute("data-rg-tit"));
    ol.querySelectorAll(".rg-et[data-et]").forEach((li) => {
      const itens = et[li.getAttribute("data-et")] || [];
      const textos = itens.filter((x) => x.texto).map((x) => x.nome + ": " + x.texto);
      if (textos.length) li.title = li.title + "\n" + textos.join("\n");
      const pdfs = itens.filter((x) => x.url);
      if (!pdfs.length || li.querySelector(".rg-et-doc")) return;
      const b = document.createElement("button");
      b.type = "button";
      b.className = "rg-et-doc";
      b.title = "Abrir: " + pdfs.map((x) => x.nome).join(" · ");
      b.innerHTML = "📄" + (pdfs.length > 1 ? "<sup>" + pdfs.length + "</sup>" : "");
      b.onclick = (ev) => {
        ev.stopPropagation();
        document.querySelectorAll(".rg-et-menu").forEach((m) => m.remove());
        if (pdfs.length === 1) { abrirPdf(pdfs[0].url, b); return; }
        const m = document.createElement("div");
        m.className = "rg-et-menu";
        m.innerHTML = pdfs.map((x, k) => '<button type="button" data-k="' + k + '">📄 ' + esc(x.nome) + "</button>").join("");
        m.querySelectorAll("button").forEach((mb) => { mb.onclick = (e2) => { e2.stopPropagation(); m.remove(); abrirPdf(pdfs[Number(mb.getAttribute("data-k"))].url); }; });
        const rc = b.getBoundingClientRect();
        m.style.top = (rc.bottom + 4) + "px";
        m.style.left = Math.max(8, Math.min(window.innerWidth - 260, rc.left - 100)) + "px";
        document.body.appendChild(m);
      };
      li.classList.add("tem-doc");
      li.appendChild(b);
    });
  }
  new MutationObserver(() => document.querySelectorAll(".rg-etapas-lista[data-rg-tit]").forEach((ol) => { if (!ol._rgDocs) decorarDocs(ol); }))
    .observe(document.documentElement, { childList: true, subtree: true });
  document.addEventListener("click", (ev) => { if (!(ev.target.closest && ev.target.closest(".rg-et-menu"))) document.querySelectorAll(".rg-et-menu").forEach((m) => m.remove()); });

  window.renegTagFilaHtml = renegTagFilaHtml;
  // 23/12/2026: filtro rápido "Em renegociação" usa a mesma regra da tag 🤝 Reneg da fila.
  window.renegClienteEmRenegociacao = function (client) {
    const p = typeof window.renegPropostaDeCliente === "function" ? window.renegPropostaDeCliente(client) : null;
    return propostaEmProcesso(p);
  };

  window.renegEtapaAtual = renegEtapaAtual;
  window.renegEtapasHtml = renegEtapasHtml;
  window.renegModalGravar = renegModalGravar;
  window.renegConfirmarLancamentoTeste = renegConfirmarLancamentoTeste;
  window.renegPedirMotivoCancelamento = renegPedirMotivoCancelamento;

  /* 22/12/2026: pop-up do ADMINISTRADOR PRINCIPAL com os pedidos de baixa do acordo (extra.baixaPedida). */
  const BaixaPopup = {
    adiados: new Set(),
    async verificar(daTela) {
      if (!window.sb || typeof window.crmAdminPrincipal !== "function" || !window.crmAdminPrincipal()) return;
      if (!daTela && typeof window.PopupAtivo === "function" && window.PopupAtivo("reneg-baixa-acordo") === false) return;
      if (document.getElementById("rg-baixa-pop")) return;
      let r;
      try { r = await window.sb.from("reneg_propostas").select("id, customer_id, customer_name, sale_id, status, sinal_pago, extra").in("status", ["aguardando_aceite", "ativa"]).eq("sinal_pago", false).not("extra->baixaPedida", "is", null).limit(100); }
      catch (e) { return; }
      if (!r || r.error) return;
      const lista = (r.data || []).filter((x) => x.extra && x.extra.baixaPedida && !this.adiados.has(x.id));
      if (lista.length) this.abrir(lista);
    },
    abrir(lista) {
      const linhas = lista.map((x) => { const b = x.extra.baixaPedida || {}; return '<div class="apa-item" style="display:flex;flex-direction:column;gap:3px;border:1px solid #e2e8f0;border-radius:8px;padding:8px 10px;margin-bottom:8px;"><strong>' + esc(x.customer_name || x.customer_id) + " · título " + esc(billDe(x.sale_id)) + "</strong>"
        + "<span>Pedido por " + esc(b.por || b.email || "—") + " em " + esc(br(b.em)) + " " + esc(String(b.em || "").slice(11, 16)) + "</span><span>Motivo: " + esc(b.motivo || "—") + "</span>"
        + '<span style="display:flex;gap:6px;margin-top:4px;"><button type="button" class="btn btn-primary" data-rgb-abrir="' + esc(x.customer_id) + '" data-rgb-sale="' + esc(x.sale_id) + '">Abrir a ficha</button><button type="button" class="btn btn-outline" style="color:#b91c1c;border-color:#fecaca" data-rgb-recusar="' + esc(x.id) + '">Recusar</button></span></div>'; }).join("");
      const j = abrirJanela("Pedidos de baixa do acordo", "<p>O operador pediu a baixa da proposta para recomeçar a simulação. Abra a ficha, entre na renegociação e use Cancelar proposta (o motivo já vem preenchido). Nada é apagado.</p>" + linhas,
        '<button type="button" class="btn btn-outline" data-rgb-depois>Decidir depois</button>');
      j.el.id = "rg-baixa-pop";
      j.el.onclick = async (ev) => {
        const b = ev.target.closest("button"); if (!b) return;
        if (b.hasAttribute("data-rgb-depois")) { lista.forEach((x) => this.adiados.add(x.id)); j.fechar(false); return; }
        if (b.dataset.rgbAbrir) { lista.forEach((x) => this.adiados.add(x.id)); j.fechar(false); if (typeof window.openCustomerFromRelacionamento === "function") window.openCustomerFromRelacionamento(b.dataset.rgbAbrir, null, billDe(b.dataset.rgbSale)); return; }
        if (b.dataset.rgbRecusar) {
          const x = lista.find((y) => y.id === b.dataset.rgbRecusar); if (!x) return;
          b.disabled = true;
          try {
            const tab = window.DadosCobranca && window.DadosCobranca.tabela("reneg_propostas");
            if (!tab) throw new Error("Supabase indisponível");
            const u = (window.AppState && AppState.currentUser) || {};
            await tab.gravar(x.id, { baixaPedida: null, baixaRecusada: { em: new Date().toISOString(), por: u.name || u.nome || u.email || "", pedido: x.extra.baixaPedida } }, { merge: true });
            if (typeof window.renegRegistrarOcorrenciaBaixa === "function") window.renegRegistrarOcorrenciaBaixa({ id: x.id, customerId: x.customer_id, saleId: x.sale_id }, "recusada", (x.extra.baixaPedida || {}).motivo);
            b.closest(".apa-item").remove();
            if (!j.el.querySelector("[data-rgb-recusar]")) j.fechar(false);
          } catch (e) { b.disabled = false; alert("Não consegui recusar: " + ((e && e.message) || e)); }
        }
      };
    },
    iniciar() {
      if (this._ini) return; this._ini = true;
      let n = 0;
      const tentar = () => { n++; if (!(window.AppState && AppState.currentUser && window.sb)) { if (n < 30) setTimeout(tentar, 1000); return; } this.verificar(); setInterval(() => this.verificar(), 15 * 60 * 1000); };
      setTimeout(tentar, 6000);
    }
  };
  window.RenegBaixaPopup = BaixaPopup;
  window.PopupPrevias = window.PopupPrevias || {};
  window.PopupPrevias["reneg-baixa-acordo"] = function () {
    BaixaPopup.abrir([{ id: "previa", customer_id: "0", customer_name: "CLIENTE EXEMPLO", sale_id: "9044", extra: { baixaPedida: { em: new Date().toISOString(), por: "OPERADOR EXEMPLO", motivo: "refazer a simulação com o sinal por boleto" } } }]);
  };
  BaixaPopup.iniciar();
  window.RenegEtapas = { ETAPAS, HUMANAS, abrirDocumentos, pintarNoAviso, abrirStatus, atualizarBotaoStatus, concluir, ligar };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", ligar); else ligar();
})();
