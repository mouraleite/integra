/* 10/12/2026: Base de conhecimento (11/12/2026: em Configurações gerais do app; o Monitor do Conecta é o MonitoriA do Relacionamento).
   - Avaliações: estrelas que o cliente dá às respostas do assistente da Área do cliente (cliente_ia_avaliacoes).
     1 a 3 estrelas = detrator, em destaque no topo, com "o que faltou". Daqui sai uma orientação para o assistente.
   - Roteiro do assistente: o que ele segue para falar com o cliente (api/_lib/cliente-ia.js, ROTEIRO, lido pela rota
     /api/ia-base) e, em cada seção, as dicas, orientações e correções da equipe (settings/ia_orientacoes). O assistente
     lê as orientações ativas em até 5 minutos.
   - Assuntos do chat (11/12/2026): a equipe cria um assunto (vira botão no chat da Área do cliente), escreve o contexto
     como se treinasse uma pessoa e desenha um fluxo simples (início, perguntar ao cliente, decisão, documento que o
     cliente envia, documento gerado, passo, fim). Fica em settings/ia_assuntos e o assistente segue em até 5 minutos.
   - Monitor do Conecta: conversas do dia no Dommus sem resposta ou com cliente irritado
     (conecta_monitor, preenchida pela rotina a cada 2 horas no horário comercial ou pelo botão "Rodar agora").
     11/12/2026: lido pela rota /api/conecta-monitor (acao listar). O administrador vê tudo; o supervisor, a sua área
     (cobrança ou relacionamento, pelo perfil do atendente no cadastro). Nota do atendimento (IA), nota do cliente
     (pesquisa) e rascunho de resposta da IA que o operador revisa e envia pelo Conecta.
   - 11/12/2026: botão "📱 Simular no app" (só administrador) ao lado das abas: busca o cliente por nome, CPF, código ou
     título e abre o Simulador do App (js/relacionamento/simulador-app.js) para testar assuntos e roteiro. */
(function () {
  const CHAVE_ORI = "ia_orientacoes";
  const CHAVE_ASS = "ia_assuntos";
  // Tipos de etapa do fluxo (o mesmo nome do texto que o assistente lê em api/_lib/cliente-ia.js, TIPO_ETAPA).
  const ETAPAS = {
    inicio: { nome: "Início", ic: "▶", dica: "Ex.: Cliente quer saber como emitir a certidão" },
    campo: { nome: "Perguntar ao cliente", ic: "✎", dica: "Ex.: Qual o loteamento e o número do lote?" },
    decisao: { nome: "Decisão", ic: "◆", dica: "Ex.: O contrato está quitado?" },
    doc_entrada: { nome: "Documento recebido (o cliente envia)", ic: "📥", dica: "Ex.: Comprovante de endereço atualizado" },
    doc_gerado: { nome: "Documento gerado (a empresa fornece)", ic: "📄", dica: "Ex.: Termo de quitação, enviado por e-mail em até 5 dias úteis" },
    passo: { nome: "Passo", ic: "▢", dica: "Ex.: Explicar que a análise leva até 2 dias úteis" },
    fim: { nome: "Fim", ic: "■", dica: "Ex.: Abrir atendimento para a central" }
  };
  // Tempo para processar a etapa (e.prazo = {n, un}). O mesmo texto vai para o assistente (api/_lib/cliente-ia.js).
  const UN_PRAZO = { min: ["minuto", "minutos"], h: ["hora", "horas"], du: ["dia útil", "dias úteis"], d: ["dia", "dias"] };
  const textoPrazo = (p) => { const n = p && Number(p.n); if (!(n > 0) || !UN_PRAZO[p.un]) return ""; return String(n).replace(".", ",") + " " + UN_PRAZO[p.un][n === 1 ? 0 : 1]; };
  const CSS_ESC = (v) => (window.CSS && CSS.escape ? CSS.escape(v) : String(v).replace(/"/g, '\\"'));
  // Documentos da Gestão de documentos (menu "O que deseja gerenciar?" da ficha, js/nucleo/app.js).
  const DOCS_GESTAO = ["Aditamento", "Alteração de vencimento", "Autorização de Escritura", "Autorização de terceiros", "Cessão de direitos", "Permuta de lote", "Termo de quitação", "Averbação de quitação em matrícula"];
  // 14/12/2026 (Z126): como o assistente entrega o documento gerado nesta etapa (Clicksign, anexo da unidade, validação humana).
  // Só Termo de quitação e Autorização de terceiros o assistente gera sozinho (api/_lib/cliente-docpadrao.js MODELOS).
  const DOCS_BOT = ["Termo de quitação", "Autorização de terceiros"];
  const entregaDe = (e) => { const x = (e && e.entrega) || {}; const cs = !!x.clicksign; return { clicksign: cs, salvarUnidade: cs && !!x.salvarUnidade, conferir: !!x.conferir }; };
  const selosEntrega = (e) => { const x = entregaDe(e); return [x.clicksign ? "✍️ Clicksign" : "", x.salvarUnidade ? "📎 Unidade" : "", x.conferir ? "👤 Validação" : ""].filter(Boolean); };
  const docDaEtapa = (e) => { if (e.doc && DOCS_GESTAO.indexOf(e.doc) >= 0) return e.doc; const t = String(e.texto || "").toLowerCase(); return DOCS_GESTAO.find((d) => t.indexOf(d.toLowerCase()) >= 0) || ""; };
  // 13/12/2026: Documento recebido: quais documentos o cliente envia nesta etapa (e.recebe + e.outro). O texto da etapa
  // (o que o assistente lê) é a lista montada daqui.
  const DOCS_CLIENTE = ["Documento com foto (RG ou CNH)", "CPF", "Comprovante de endereço", "Certidão de casamento ou nascimento", "Comprovante de renda", "Comprovante de pagamento", "Matrícula do imóvel", "Escritura", "CND da prefeitura (IPTU)", "CND da associação de moradores", "Procuração", "Contrato social (empresa)", "Foto do lote"];
  const recebeDaEtapa = (e) => { if (Array.isArray(e.recebe)) return e.recebe.filter((d) => DOCS_CLIENTE.indexOf(d) >= 0); const t = String(e.texto || "").toLowerCase(); return DOCS_CLIENTE.filter((d) => t.indexOf(d.toLowerCase()) >= 0); };
  const textoRecebe = (e) => recebeDaEtapa(e).concat(String(e.outro || "").trim() ? [String(e.outro).trim()] : []).join(", ");
  // 13/12/2026: Início sempre a 1ª etapa (uma só) e Fim sempre no final; nunca no meio do processo.
  const ordenarPontas = (L) => {
    const ini = L.filter((e) => e.tipo === "inicio"), fins = L.filter((e) => e.tipo === "fim"), meio = L.filter((e) => e.tipo !== "inicio" && e.tipo !== "fim");
    ini.slice(1).forEach((e) => { e.tipo = "passo"; meio.unshift(e); });
    const nova = ini.slice(0, 1).concat(meio, fins); let mudou = nova.some((e, i) => e !== L[i]);
    L.splice(0, L.length, ...nova); return mudou;
  };
  // 13/12/2026 (Z75): busca e semelhança de assuntos (sem acento, sem palavras vazias).
  const semAcento = (t) => String(t || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const textoAss = (a) => [a.titulo, a.contexto].concat((a.etapas || []).map((e) => [e.texto, e.doc].filter(Boolean).join(" "))).join(" ");
  const pals = (t) => new Set(semAcento(t).split(/[^a-z0-9]+/).filter((w) => w.length >= 4).map((w) => w.slice(0, 6)));
  const mudouMuito = (de, para) => { const A = pals(de), B = pals(para); if (!A.size) return !!B.size; let n = 0; A.forEach((w) => { if (B.has(w)) n++; }); return n / (A.size + B.size - n) < 0.6; };
  const novoId = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const TIPOS = { dica: "Dica", orientacao: "Orientação", correcao: "Correção" };
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const dataHora = (v) => { const d = new Date(v); return isNaN(d) ? "" : d.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }); };
  const estrelas = (n) => "★".repeat(n) + "☆".repeat(5 - n);
  const hojeIso = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const ehAdmin = () => { try { return typeof window.isCrmSuperAdmin === "function" && !!window.isCrmSuperAdmin(); } catch (e) { return false; } };
  const podeDesligar = () => typeof window.crmAdminCadastrado === "function" && window.crmAdminCadastrado();
  const usuario = () => { const u = (window.AppState && AppState.currentUser) || {}; return u.name || u.nome || u.email || ""; };
  const toast = (t, tipo) => { if (typeof window.showToast === "function") window.showToast(t, tipo || "success"); else alert(t); };
  // Áudio do microfone → WAV PCM 16 bits, 16 kHz, mono (o formato que a Azure aceita), até 60 s (igual ao app).
  function paraWav(pedacos, taxa) {
    const total = pedacos.reduce((t, p) => t + p.length, 0);
    const bruto = new Float32Array(total); let o = 0; pedacos.forEach((p) => { bruto.set(p, o); o += p.length; });
    const alvo = 16000, passo = taxa / alvo;
    const n = Math.min(Math.floor(bruto.length / passo), alvo * 60);
    const buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
    const str = (i, t) => { for (let k = 0; k < t.length; k++) v.setUint8(i + k, t.charCodeAt(k)); };
    str(0, "RIFF"); v.setUint32(4, 36 + n * 2, true); str(8, "WAVE"); str(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, alvo, true); v.setUint32(28, alvo * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, "data"); v.setUint32(40, n * 2, true);
    for (let i = 0; i < n; i++) {
      // média simples da janela (reduz o chiado ao baixar a taxa)
      const a = Math.floor(i * passo), b = Math.max(a + 1, Math.floor((i + 1) * passo)); let s = 0; for (let k = a; k < b && k < bruto.length; k++) s += bruto[k];
      const x = Math.max(-1, Math.min(1, s / (b - a)));
      v.setInt16(44 + i * 2, x < 0 ? x * 0x8000 : x * 0x7fff, true);
    }
    return new Uint8Array(buf);
  }  function base64(u8) { let s = ""; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); }

  const CSS = `
  #bc-root { max-width: 1180px; }
  /* 13/12/2026: editor do assunto com o celular de teste numa coluna fixa à direita (no espaço que sobrava) */
  #bc-root.bc-com-cel { max-width: none; display: grid; grid-template-columns: minmax(0, 1fr) clamp(380px, 27vw, 500px); gap: 16px; align-items: start; }
  #bc-root.bc-com-cel #bc-corpo { min-width: 0; }
  #bc-cel { position: sticky; top: 8px; height: calc(100vh - 24px); min-height: 560px; }
  @media (max-width: 1300px) { #bc-root.bc-com-cel { grid-template-columns: 1fr; } #bc-cel { position: static; height: 880px; width: 100%; max-width: 500px; margin: 0 auto; } }
  #bc-root .bc-tst-sel { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; background: #fff; border: 2px solid #22c55e; border-radius: 10px; padding: 8px 10px; }
  #bc-root .bc-tst-sel > div { flex: 1 1 160px; min-width: 0; }
  #bc-root .bc-tst-sel small { display: block; color: #64748b; font-size: .72rem; }
  #bc-root .bc-tst-sel b { display: block; font-size: .85rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  /* 12/12/2026: modo teste: some o editor, fica o fluxo; a etapa em que a conversa está pisca; melhorias por etapa */
  #bc-root.bc-testando .bc-ass-grid { grid-template-columns: 1fr; }
  #bc-root.bc-testando .bc-ass-grid > :first-child, #bc-root.bc-testando #bc-tst-box { display: none; }
  #bc-root.bc-testando .bc-fx { position: static; display: grid; grid-template-columns: minmax(280px, 380px) minmax(0, 1fr); column-gap: 18px; align-items: start; padding: 14px; }
  #bc-root.bc-testando #bc-tbar-box { grid-column: 1; grid-row: 1 / span 2; position: sticky; top: 8px; }
  #bc-root.bc-testando .bc-fx > h5, #bc-root.bc-testando #bc-fx-desenho { grid-column: 2; }
  @media (max-width: 900px) { #bc-root.bc-testando .bc-fx { grid-template-columns: 1fr; } #bc-root.bc-testando #bc-tbar-box, #bc-root.bc-testando .bc-fx > h5, #bc-root.bc-testando #bc-fx-desenho { grid-column: 1; grid-row: auto; position: static; } }
  #bc-root .bc-tbar { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; justify-content: space-between; background: #ecfdf5; border: 1px solid #a7f3d0; border-radius: 10px; padding: 8px 12px; margin-bottom: 10px; }
  #bc-root .bc-tbar small { color: #475569; display: block; }
  #bc-root .bc-fx-item.sim-aqui .bc-fx-forma { box-shadow: 0 0 0 4px #22c55e, 0 0 18px rgba(34,197,94,.55); animation: bcPulsa 1.6s ease-in-out infinite; }
  #bc-root .bc-fx-item.sim-aqui::after { content: "💬 a conversa está aqui"; position: absolute; left: calc(50% + 135px); top: 50%; transform: translateY(-50%); white-space: nowrap; font-size: .75rem; font-weight: 700; color: #15803d; background: #dcfce7; border-radius: 99px; padding: 2px 10px; }
  @keyframes bcPulsa { 50% { box-shadow: 0 0 0 7px #86efac, 0 0 24px rgba(34,197,94,.35); } }
  #bc-root .bc-fx-mel { display: inline-block; margin-top: 4px; font-size: .68rem; font-weight: 700; color: #92400e; background: #fef3c7; border-radius: 99px; padding: 1px 8px; }
  #bc-root .bc-mel { background: #fffbeb; border: 1px solid #fde68a; border-radius: 10px; padding: 10px 12px; margin: 0 0 12px; }
  #bc-root .bc-mel h6 { margin: 0 0 6px; font-size: .85rem; color: #92400e; }
  #bc-root .bc-mel textarea { width: 100%; box-sizing: border-box; min-height: 60px; border: 1px solid #cbd5e1; border-radius: 8px; padding: 8px; font: inherit; }
  #bc-root .bc-mel ul { margin: 6px 0 8px; padding-left: 18px; font-size: .8rem; color: #334155; }
  #bc-root .bc-mel li small { color: #64748b; }
  #bc-root .bc-abas { display: inline-flex; gap: 4px; background: #f1f5f9; border-radius: 12px; padding: 4px; margin-bottom: 14px; flex-wrap: wrap; }
  #bc-root .bc-aba { background: none; border: 0; padding: 8px 14px; font-weight: 600; color: #64748b; border-radius: 9px; cursor: pointer; font: inherit; font-size: .88rem; font-weight: 600; }
  #bc-root .bc-aba:hover { color: #0f172a; }
  #bc-root .bc-aba.on { color: #14532d; background: #fff; box-shadow: 0 1px 3px rgba(15,23,42,.12); }
  #bc-root .bc-kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; margin-bottom: 14px; }
  #bc-root .bc-kpi { background: #fff; border: 1px solid #e2e8f0; border-radius: 10px; padding: 10px 12px; }
  #bc-root .bc-kpi b { display: block; font-size: 1.4rem; color: #0f172a; }
  #bc-root .bc-kpi span { font-size: .78rem; color: #64748b; }
  #bc-root .bc-card { background: #fff; border: 1px solid #e2e8f0; border-radius: 10px; padding: 12px 14px; margin-bottom: 10px; }
  #bc-root .bc-card.detrator { border: 2px solid #ef4444; background: #fef2f2; }
  #bc-root .bc-card.tratado { opacity: .65; }
  #bc-root .bc-est { color: #f59e0b; letter-spacing: 1px; font-size: 1.05rem; }
  #bc-root .bc-meta { font-size: .78rem; color: #64748b; }
  #bc-root .bc-q { margin: 6px 0 4px; font-weight: 600; color: #0f172a; }
  #bc-root .bc-r { white-space: pre-wrap; font-size: .9rem; color: #334155; background: #f8fafc; border-radius: 8px; padding: 8px 10px; }
  #bc-root .bc-falta { margin-top: 6px; color: #b91c1c; font-weight: 600; }
  #bc-root .bc-bts { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 8px; }
  #bc-root .bc-bt { border: 1px solid #cbd5e1; background: #fff; border-radius: 8px; padding: 6px 10px; font-size: .82rem; cursor: pointer; }
  #bc-root .bc-bt.pri { background: #166534; border-color: #166534; color: #fff; }
  #bc-root .bc-bt.rem { color: #b91c1c; }
  #bc-root .bc-sec h4 { margin: 0 0 6px; color: #14532d; }
  #bc-root .bc-texto { font-size: .86rem; color: #334155; white-space: pre-wrap; background: #f8fafc; border-left: 3px solid #86efac; padding: 8px 10px; border-radius: 6px; }
  #bc-root .bc-ori { border: 1px dashed #cbd5e1; border-radius: 8px; padding: 8px 10px; margin-top: 6px; font-size: .86rem; display: flex; gap: 8px; justify-content: space-between; align-items: flex-start; }
  #bc-root .bc-ori.off { opacity: .5; }
  #bc-root .bc-tag { display: inline-block; font-size: .7rem; font-weight: 700; padding: 1px 7px; border-radius: 99px; background: #e0f2fe; color: #075985; margin-right: 6px; }
  #bc-root .bc-tag.correcao { background: #fee2e2; color: #991b1b; }
  #bc-root .bc-tag.dica { background: #dcfce7; color: #166534; }
  #bc-root .bc-form { display: grid; gap: 6px; margin-top: 8px; }
  #bc-root .bc-form textarea, #bc-root .bc-form select { font: inherit; font-size: .86rem; padding: 6px 8px; border: 1px solid #cbd5e1; border-radius: 8px; }
  #bc-root .bc-dir-topo { display: flex; align-items: flex-start; justify-content: space-between; gap: 14px; margin: 0 0 10px; }
  #bc-root .bc-dir-topo .bc-bt { white-space: nowrap; }
  #bc-root .bc-form input[type=text] { font: inherit; font-size: .9rem; font-weight: 600; padding: 7px 9px; border: 1px solid #cbd5e1; border-radius: 8px; }
  #bc-root .bc-tag.dir { background: #e0f2fe; color: #075985; font-size: .7rem; vertical-align: middle; }
  #bc-root .bc-texto.off { opacity: .55; }
  #bc-root .bc-fx, #bc-root .bc-tst, #bc-root .bc-tst-cli { min-width: 0; box-sizing: border-box; }
  #bc-root .bc-tst { border: 1px solid #bbf7d0; background: #f0fdf4; border-radius: 10px; padding: 10px 12px; margin-bottom: 14px; display: grid; gap: 7px; }
  #bc-root .bc-tst h5 { margin: 0; color: #14532d; font-size: .9rem; }
  #bc-root .bc-tst-busca { display: flex; gap: 6px; }
  #bc-root .bc-tst-busca input { flex: 1; min-width: 0; font: inherit; font-size: .85rem; padding: 6px 9px; border: 1px solid #94a3b8; border-radius: 8px; }
  #bc-root .bc-tst-cli { display: block; width: 100%; text-align: left; border: 1px solid #e2e8f0; background: #fff; border-radius: 8px; padding: 6px 10px; font: inherit; font-size: .8rem; cursor: pointer; }
  #bc-root .bc-tst-cli:hover { border-color: #1b8253; background: #f7fdf9; }
  #bc-root .bc-tst-cli span { display: block; color: #64748b; font-size: .74rem; }
  #bc-root .bc-tst-cli.ult { border-style: dashed; color: #105436; }
  #bc-root .bc-aviso { font-size: .8rem; color: #64748b; margin: 0 0 10px; }
  #bc-root .bc-filtros { display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 10px; align-items: center; }
  #bc-root .bc-filtro { border: 1px solid #cbd5e1; background: #fff; border-radius: 99px; padding: 5px 12px; font-size: .8rem; cursor: pointer; }
  #bc-root .bc-filtro.on { background: #0f172a; color: #fff; border-color: #0f172a; }
  #bc-root .bc-n0 { border-left: 4px solid #cbd5e1; } #bc-root .bc-n1 { border-left: 4px solid #facc15; }
  #bc-root .bc-n2 { border-left: 4px solid #f97316; } #bc-root .bc-n3 { border-left: 4px solid #dc2626; }
  #bc-root .bc-tab { width: 100%; border-collapse: collapse; margin-top: 6px; font-size: .85rem; }
  #bc-root .bc-tab th, #bc-root .bc-tab td { padding: 5px 8px; border-bottom: 1px solid #f1f5f9; text-align: left; white-space: nowrap; }
  #bc-root .bc-tab th { color: #64748b; font-weight: 600; font-size: .78rem; }
  #bc-root .bc-semresp { color: #b91c1c; font-weight: 700; }
  #bc-root .bc-ass-grid { display: grid; grid-template-columns: minmax(0, 1.25fr) minmax(280px, 1fr); gap: 14px; align-items: start; }
  @media (max-width: 900px) { #bc-root .bc-ass-grid { grid-template-columns: 1fr; } }
  #bc-root .bc-campo { display: grid; gap: 4px; margin-bottom: 10px; font-size: .82rem; color: #334155; font-weight: 600; }
  #bc-root .bc-campo input, #bc-root .bc-campo textarea, #bc-root .bc-etapa input, #bc-root .bc-etapa select { font: inherit; font-size: .86rem; font-weight: 400; padding: 6px 8px; border: 1px solid #cbd5e1; border-radius: 8px; }
  #bc-root .bc-etapa { display: grid; grid-template-columns: 26px 1fr auto; gap: 6px; align-items: start; border: 1px solid #e2e8f0; border-radius: 8px; padding: 6px; margin-bottom: 6px; background: #fff; }
  #bc-root .bc-etapa .n { font-weight: 700; color: #64748b; text-align: center; padding-top: 6px; }
  #bc-root .bc-etapa .lin { display: flex; gap: 6px; flex-wrap: wrap; }
  #bc-root .bc-etapa .lin > * { flex: 1 1 160px; }
  #bc-root .bc-etapa .mini { border: 1px solid #cbd5e1; background: #fff; border-radius: 6px; padding: 3px 7px; cursor: pointer; font-size: .8rem; }
  #bc-root .bc-etapa { transition: box-shadow .2s, border-color .2s; }
  #bc-root .bc-etapa.atual { border-color: #16a34a; box-shadow: 0 0 0 2px #dcfce7; }
  #bc-root .bc-etapa.alvo { border-color: #f59e0b; box-shadow: 0 0 0 4px #fde68a; }
  #bc-root .bc-etapa .prazo { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
  #bc-root .bc-etapa .prazo input { width: 70px; flex: 0 0 auto; }
  #bc-root .bc-etapa .prazo select { flex: 0 0 auto; }
  #bc-root .bc-addbar { display: none; grid-column: 1 / -1; gap: 6px; flex-wrap: wrap; align-items: flex-start; border-top: 1px dashed #cbd5e1; padding-top: 6px; margin-top: 2px; }
  #bc-root .bc-etapa.atual .bc-addbar { display: flex; }
  #bc-root .bc-menu { position: relative; }
  #bc-root .bc-menu > summary { list-style: none; cursor: pointer; }
  #bc-root .bc-menu > summary::-webkit-details-marker { display: none; }
  #bc-root .bc-menu > div { position: absolute; z-index: 5; top: 100%; left: 0; margin-top: 4px; background: #fff; border: 1px solid #e2e8f0; border-radius: 8px; box-shadow: 0 8px 20px rgba(15,23,42,.12); padding: 4px; display: grid; min-width: 220px; }
  #bc-root .bc-menu > div button { text-align: left; background: none; border: 0; padding: 7px 10px; border-radius: 6px; cursor: pointer; font: inherit; font-size: .84rem; }
  #bc-root .bc-menu > div button:hover { background: #f1f5f9; }
  #bc-root .bc-bt.add { font-size: .8rem; padding: 5px 10px; color: #14532d; border-color: #bbf7d0; background: #f0fdf4; }
  #bc-root .bc-fx { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 12px 8px; position: sticky; top: 8px; }
  #bc-root .bc-fx h5 { margin: 0 0 8px; text-align: center; color: #334155; }
  #bc-root #bc-fx-desenho { position: relative; }
  #bc-root .bc-fx-svg { position: absolute; left: 0; top: 0; pointer-events: none; overflow: visible; }
  #bc-root .bc-fx-item { position: relative; margin: 0 auto 30px; cursor: pointer; display: flex; flex-direction: column; align-items: center; }
  #bc-root .bc-fx-item:last-of-type { margin-bottom: 4px; }
  #bc-root .bc-fx-item:hover .bc-fx-n { box-shadow: 0 0 0 3px #e2e8f0; }
  #bc-root .bc-fx-item.on .bc-fx-n { box-shadow: 0 0 0 3px #bbf7d0; }
  #bc-root .bc-fx-item:hover .bc-fx-dz::before, #bc-root .bc-fx-item.on .bc-fx-dz::before { background: #d97706; }
  #bc-root .bc-fx-tempo { display: inline-block; margin-top: 4px; font-size: .68rem; font-weight: 600; color: #92400e; background: #fef3c7; border-radius: 99px; padding: 1px 8px; }
  #bc-root .bc-fx-ent { display: block; width: max-content; margin: 2px auto 0; font-size: .6rem; font-weight: 700; color: #1b8253; background: #dcfce7; border-radius: 99px; padding: 0 7px; }
  #bc-root .bc-ent { display: flex !important; flex-direction: column; gap: 6px; border: 1px solid #a5f3fc; background: #f0fdff; border-radius: 8px; padding: 8px 10px; }
  #bc-root .bc-ent.off { opacity: .6; }
  #bc-root .bc-ent label { display: block !important; font-size: .82rem; font-weight: 600; color: #0f172a; cursor: pointer; line-height: 1.35; }
  #bc-root .bc-ent label input { display: inline-block !important; width: auto !important; margin: 0 6px 0 0; vertical-align: -2px; }
  #bc-root .bc-ent label .bc-meta { display: block; font-weight: 400; margin-left: 22px; }
  #bc-root .bc-ent label.apagado { opacity: .5; }
  #bc-root .bc-fx-gd { display: block; width: max-content; margin: 2px auto 0; font-size: .62rem; font-weight: 700; color: #0e7490; background: #cffafe; border-radius: 99px; padding: 0 7px; }
  #bc-root .bc-fx-total { margin-top: 10px; text-align: center; font-size: .76rem; color: #334155; border-top: 1px solid #e2e8f0; padding-top: 8px; }
  #bc-root .bc-fx-n { width: 230px; box-sizing: border-box; margin: 0 auto; max-width: 250px; padding: 8px 12px; text-align: center; font-size: .8rem; color: #0f172a; border: 2px solid #94a3b8; background: #fff; border-radius: 6px; position: relative; }
  #bc-root .bc-fx-n small { display: block; font-size: .66rem; font-weight: 700; color: #64748b; text-transform: uppercase; letter-spacing: .03em; }
  #bc-root .bc-fx-n .num { position: absolute; left: -10px; top: -10px; background: #0f172a; color: #fff; border-radius: 99px; font-size: .65rem; width: 20px; height: 20px; line-height: 20px; }
  #bc-root .bc-fx-n.inicio, #bc-root .bc-fx-n.fim { border-radius: 999px; border-color: #16a34a; background: #f0fdf4; }
  #bc-root .bc-fx-n.fim { border-color: #475569; background: #f1f5f9; }
  #bc-root .bc-fx-n.campo { border-color: #2563eb; background: #eff6ff; }
  #bc-root .bc-fx-n.passo { border-color: #64748b; }
  #bc-root .bc-fx-n.doc_entrada, #bc-root .bc-fx-n.doc_gerado { border-radius: 4px 4px 45% 45% / 4px 4px 14px 14px; padding-bottom: 14px; border-color: #7c3aed; background: #f5f3ff; }
  #bc-root .bc-fx-n.doc_gerado { border-color: #0891b2; background: #ecfeff; }
  #bc-root .bc-rec { display: flex; flex-wrap: wrap; gap: 6px; }
  #bc-root .bc-rec-op { display: inline-flex; align-items: center; gap: 5px; font-size: .8rem; padding: 4px 10px; border: 1px solid #cbd5e1; border-radius: 99px; background: #fff; cursor: pointer; color: #334155; }
  #bc-root .bc-rec-op.on { border-color: #7c3aed; background: #f5f3ff; color: #5b21b6; font-weight: 600; }
  #bc-root .bc-rec-op input { margin: 0; accent-color: #7c3aed; }
  #bc-root .bc-fx-dz { margin: 0 auto; width: 210px; height: 110px; position: relative; }
  #bc-root .bc-fx-dz::before { content: ""; position: absolute; inset: 0; background: #f59e0b; clip-path: polygon(50% 0, 100% 50%, 50% 100%, 0 50%); }
  #bc-root .bc-fx-dz::after { content: ""; position: absolute; inset: 3px 5px; background: #fffbeb; clip-path: polygon(50% 0, 100% 50%, 50% 100%, 0 50%); }
  #bc-root .bc-fx-dz div { position: absolute; inset: 22px 40px; z-index: 1; display: flex; align-items: center; justify-content: center; text-align: center; font-size: .74rem; line-height: 1.15; overflow: hidden; }
  #bc-root .bc-fx-dz .num { position: absolute; left: 50px; top: 8px; z-index: 2; background: #0f172a; color: #fff; border-radius: 99px; font-size: .65rem; width: 20px; height: 20px; line-height: 20px; text-align: center; }
  #bc-root .bc-ass-card { display: flex; gap: 12px; justify-content: space-between; align-items: flex-start; }
  #bc-root .bc-ass-card.off { opacity: .55; }
  #bc-root .bc-vazio { color: #64748b; padding: 18px; text-align: center; background: #f8fafc; border-radius: 10px; }
  /* 12/12/2026: Montar com o Claude (arquivos de apoio + conversa por texto ou áudio) */
  #bc-root .bc-cl { border: 1px solid #a7f3d0; background: #f0fdf4; }
  #bc-root .bc-cl > summary { cursor: pointer; list-style: none; display: flex; align-items: center; gap: 8px; font-weight: 700; color: #14532d; }
  #bc-root .bc-cl > summary::-webkit-details-marker { display: none; }
  #bc-root .bc-cl > summary b { white-space: nowrap; }
  #bc-root .bc-cl > summary small { flex: 1; font-weight: 400; color: #475569; }
  #bc-root .bc-cl-entrada textarea:focus { outline: none; border-color: #1b8253; box-shadow: 0 0 0 3px rgba(27,130,83,.15); }
  #bc-root .bc-cl-arqs { display: grid; gap: 4px; margin: 10px 0 6px; }
  #bc-root .bc-cl-arq { display: flex; align-items: center; gap: 8px; background: #fff; border: 1px solid #e2e8f0; border-radius: 8px; padding: 5px 8px; font-size: .82rem; }
  #bc-root .bc-cl-arq a { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: #0f172a; text-decoration: none; }
  #bc-root .bc-cl-arq small { color: #64748b; white-space: nowrap; }
  #bc-root .bc-cl-arq button { border: 0; background: none; cursor: pointer; color: #b91c1c; }
  #bc-root .bc-cl-conv { max-height: 340px; overflow-y: auto; display: flex; flex-direction: column; gap: 6px; margin: 8px 0; padding: 4px 2px; }
  #bc-root .bc-cl-msg { max-width: 88%; padding: 7px 11px; border-radius: 12px; font-size: .86rem; line-height: 1.4; white-space: pre-wrap; }
  #bc-root .bc-cl-msg.claude { background: #fff; border: 1px solid #e2e8f0; align-self: flex-start; border-bottom-left-radius: 3px; }
  #bc-root .bc-cl-msg.eu { background: #1b8253; color: #fff; align-self: flex-end; border-bottom-right-radius: 3px; }
  #bc-root .bc-cl-perg { display: flex; flex-wrap: wrap; gap: 6px; }
  #bc-root .bc-cl-perg button { border: 1px solid #86efac; background: #fff; color: #14532d; border-radius: 99px; padding: 4px 10px; font-size: .8rem; cursor: pointer; text-align: left; }
  #bc-root .bc-cl-entrada { display: grid; grid-template-columns: 1fr auto; gap: 8px; align-items: end; }
  #bc-root .bc-cl-entrada textarea { width: 100%; box-sizing: border-box; border: 1px solid #94a3b8; border-radius: 8px; padding: 8px 10px; font: inherit; resize: vertical; min-height: 60px; }
  #bc-root .bc-cl-bts { display: grid; gap: 6px; }
  #bc-root .bc-cl-mic.on { background: #dc2626; color: #fff; border-color: #dc2626; animation: bcGrava 1.2s ease-in-out infinite; }
  @keyframes bcGrava { 50% { box-shadow: 0 0 0 6px rgba(220,38,38,.25); } }
  #bc-root .bc-cl-nota { font-size: .78rem; color: #475569; min-height: 1.1em; margin-top: 4px; }
  #bc-root .bc-ent { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin: 0 0 12px; }
  @media (max-width: 900px) { #bc-root .bc-ent { grid-template-columns: 1fr; } }
  #bc-root .bc-ent-c { background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 16px; box-shadow: 0 1px 3px rgba(15,23,42,.06); }
  #bc-root .bc-ent-c h4 { margin: 0 0 4px; font-size: 1.05rem; color: #14532d; }
  #bc-root .bc-ent-c p { margin: 0 0 12px; font-size: .84rem; color: #64748b; }
  #bc-root .bc-ent-c.novo { border-color: #86efac; background: linear-gradient(180deg, #f0fdf4, #fff); }
  #bc-root .bc-ent-c input[type=search] { width: 100%; box-sizing: border-box; height: 38px; border: 1px solid #94a3b8; border-radius: 8px; padding: 0 12px; font-size: .9rem; }
  #bc-root .bc-ent-chips { display: flex; gap: 6px; margin: 8px 0; flex-wrap: wrap; }
  #bc-root .bc-ent-chips button { border: 1px solid #cbd5e1; background: #fff; border-radius: 99px; padding: 3px 10px; font-size: .78rem; cursor: pointer; }
  #bc-root .bc-ent-chips button.on { border-color: #166534; background: #dcfce7; color: #14532d; font-weight: 600; }
  #bc-root .bc-ent-res { display: grid; gap: 6px; max-height: 330px; overflow: auto; }
  #bc-root .bc-ent-it { text-align: left; border: 1px solid #e2e8f0; background: #fff; border-radius: 8px; padding: 8px 10px; cursor: pointer; font: inherit; }
  #bc-root .bc-ent-it:hover { border-color: #166534; background: #f0fdf4; }
  #bc-root .bc-ent-it b { font-size: .9rem; } #bc-root .bc-ent-it small { display: block; color: #64748b; font-size: .76rem; margin-top: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  #bc-root .bc-ent-it.off { opacity: .6; }
  #bc-root .bc-todos > summary { cursor: pointer; font-weight: 600; color: #334155; padding: 6px 0; }
  #bc-root .bc-novo { max-width: 820px; }
  #bc-root .bc-novo textarea { width: 100%; box-sizing: border-box; border: 1px solid #94a3b8; border-radius: 8px; padding: 10px; font: inherit; font-size: .92rem; }
  #bc-root .bc-dup { background: #fffbeb; border: 1px solid #fcd34d; border-left: 4px solid #f59e0b; border-radius: 10px; padding: 12px 14px; margin: 10px 0; }
  #bc-root .bc-dup.igual { background: #fef2f2; border-color: #fca5a5; border-left-color: #dc2626; }
  #bc-root .bc-dup h4 { margin: 0 0 4px; font-size: .98rem; color: #92400e; } #bc-root .bc-dup.igual h4 { color: #991b1b; }
  #bc-root .bc-dup p { margin: 2px 0; font-size: .86rem; color: #334155; }
  #bc-root .bc-dup textarea { width: 100%; box-sizing: border-box; margin-top: 8px; border: 1px solid #cbd5e1; border-radius: 8px; padding: 8px; font: inherit; font-size: .86rem; }
  #bc-root .bc-dc { border: 1px solid #c7d2fe; background: #f8faff; border-radius: 10px; padding: 12px; margin-top: 8px; }
  #bc-root .bc-dc textarea, #bc-root .bc-dc input[type=text] { width: 100%; box-sizing: border-box; border: 1px solid #94a3b8; border-radius: 8px; padding: 8px 10px; font: inherit; font-size: .88rem; }
  #bc-root .bc-dc-lado { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-top: 8px; }
  @media (max-width: 900px) { #bc-root .bc-dc-lado { grid-template-columns: 1fr; } }
  #bc-root .bc-dc-lado h5 { margin: 0 0 6px; font-size: .82rem; color: #475569; text-transform: uppercase; letter-spacing: .03em; }
  #bc-root .bc-dc-orig { white-space: pre-wrap; background: #fff; border: 1px dashed #cbd5e1; border-radius: 8px; padding: 8px 10px; font-size: .86rem; color: #475569; max-height: 260px; overflow: auto; }
  #bc-root .bc-dc-aj { margin: 6px 0 0; padding-left: 18px; font-size: .8rem; color: #475569; }
  #bc-root .bc-dc-faixa { border-radius: 8px; padding: 8px 12px; margin-top: 10px; font-size: .84rem; }
  #bc-root .bc-dc-faixa.amb { background: #fffbeb; border: 1px solid #fcd34d; color: #78350f; }
  #bc-root .bc-dc-faixa.verm { background: #fef2f2; border: 1px solid #fca5a5; color: #991b1b; }
  #bc-root .bc-dc-faixa.ok { background: #f0fdf4; border: 1px solid #86efac; color: #14532d; }
  #bc-root .bc-dc-faixa ul { margin: 4px 0 0; padding-left: 18px; }
  #bc-root .bc-dc-faixa .bc-bt { margin: 4px 6px 0 0; }
  #bc-root .bc-cl-faixa { display: flex; gap: 8px; align-items: center; justify-content: space-between; background: #fffbeb; border: 1px solid #fcd34d; border-radius: 8px; padding: 6px 10px; font-size: .82rem; margin-bottom: 8px; }`;

  const App = {
    aba: "avaliacoes",
    roteiro: [],
    ori: { itens: [] },
    avaliacoes: [],
    monitor: [],
    ultima: null,
    filtroMon: "todos",
    filtroArea: "todas",
    monPapel: null,
    monExtra: {},
    filtroAv: "detratores",
    editando: null,
    rascunho: null,
    ass: { itens: [] },
    assEd: null,
    novoAss: null, assEnt: null, assDup: null, assOrig: null,
    dirConf: null,

    // 11/12/2026 (pedido do Israel): a Base de conhecimento (Avaliações, Assuntos do chat, Roteiro) fica em
    // Configurações gerais do app; o Monitor do Conecta virou o item MonitoriA do Relacionamento.
    modo: "base",
    raiz() { return document.getElementById(this.modo === "monitor" ? "monitoria-root" : "base-conhecimento-root"); },

    async carregar() {
      if (this.modo === "monitor") { await this.carregarMonitor(); return; }
      await Promise.all([this.carregarRoteiro(), this.carregarOri(), this.carregarAvaliacoes(), this.carregarAss()]);
    },
    async carregarRoteiro() {
      try {
        const r = await fetch("/api/ia-base");
        const j = await r.json().catch(() => ({}));
        this.roteiro = Array.isArray(j.roteiro) ? j.roteiro : [];
      } catch (e) { this.roteiro = []; }
    },
    async carregarOri() {
      try {
        const snap = await DadosNucleo.lerSetting(CHAVE_ORI);
        this.ori = Object.assign({ itens: [] }, (snap && snap.exists && snap.exists() && snap.data()) || {});
        if (!Array.isArray(this.ori.itens)) this.ori.itens = [];
        if (!Array.isArray(this.ori.diretrizes)) this.ori.diretrizes = [];
      } catch (e) { console.warn("[Base de conhecimento]", e); }
    },
    async carregarAss() {
      try {
        const snap = await DadosNucleo.lerSetting(CHAVE_ASS);
        this.ass = Object.assign({ itens: [] }, (snap && snap.exists && snap.exists() && snap.data()) || {});
        if (!Array.isArray(this.ass.itens)) this.ass.itens = [];
      } catch (e) { console.warn("[Base de conhecimento] assuntos", e); }
    },
    async carregarAvaliacoes() {
      try {
        const desde = new Date(Date.now() - 30 * 86400000).toISOString();
        const r = await window.sb.from("cliente_ia_avaliacoes").select("id, nota, comentario, pergunta, resposta, ferramentas, tratado, tratado_por, tratado_em, nota_equipe, criado_em")
          .gte("criado_em", desde).order("criado_em", { ascending: false }).limit(500);
        if (r.error) throw r.error;
        this.avaliacoes = r.data || [];
      } catch (e) { console.warn("[Base de conhecimento] avaliações", e); this.avaliacoes = []; }
    },
    async apiMonitor(corpo) {
      const r = await fetch("/api/conecta-monitor", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || j.ok === false) { const e = new Error(j.error || ("HTTP " + r.status)); e.status = r.status; throw e; }
      return j;
    },
    async carregarMonitor() {
      try {
        const j = await this.apiMonitor({ acao: "listar", data: hojeIso() });
        this.monitor = j.linhas || [];
        this.ultima = j.ultima || null;
        this.monPapel = j.papel || null;
        this.monExtra = { semVinculo: j.semVinculo || [], usuarios: j.usuarios || [], acesso: j.acesso || { cobranca: [], relacionamento: [] } };
        if (this.monPapel && !this.monPapel.admin && this.monPapel.areas.length === 1) this.filtroArea = this.monPapel.areas[0];
      } catch (e) {
        if (e.status !== 403) console.warn("[Base de conhecimento] monitor", e);
        this.monitor = []; this.monPapel = null;
      }
    },

    tituloSecao(id) { const s = this.roteiro.find((x) => x.id === id); return s ? s.titulo : "Geral"; },

    render() {
      const raiz = this.raiz(); if (!raiz) return;
      if (!document.getElementById("bc-css")) { const st = document.createElement("style"); st.id = "bc-css"; st.textContent = CSS; document.head.appendChild(st); }
      if (this.modo === "monitor") {
        this.aba = "monitor";
        raiz.innerHTML = `<div id="bc-root"><div id="bc-corpo">${ehAdmin() || this.monPapel ? this.htmlMonitor() : `<div class="bc-vazio">A Análise Conecta é para o administrador e os supervisores da cobrança e do relacionamento.</div>`}</div></div>`;
        this.ligar();
        return;
      }
      if (this.aba === "monitor") this.aba = "avaliacoes";
      // 16/12/2026: sem "Editar" nas Configurações gerais do app, fica só para ler (botões de gravar somem).
      const soLer = typeof window.AppClienteCfgPodeEditar === "function" && !window.AppClienteCfgPodeEditar();
      raiz.classList.toggle("bc-so-ler", soLer);
      // 12/12/2026: as sub-abas (Avaliações, Assuntos do chat, Roteiro) viraram abas das Configurações gerais do app
      // (js/configuracoes/app-cliente.js), e o "Simular no app" foi para a aba Simular.
      if (["avaliacoes", "assuntos", "roteiro", "aprendido"].indexOf(this.aba) < 0) this.aba = "roteiro";
      // 13/12/2026: no editor do assunto, o celular de teste fica numa coluna fixa à direita, dentro da própria tela
      // (sem janela por cima e sem empurrar o Integra). A coluna não é redesenhada, para a conversa não recomeçar.
      const comCel = this.aba === "assuntos" && !!this.assEd && typeof window.simuladorVazio === "function";
      const testando = !!(this.testando && comCel && document.querySelector("#bc-cel #sim-frame"));
      if (!testando) this.testando = null;
      const classe = (comCel ? "bc-com-cel" : "") + (testando ? " bc-testando" : "");
      const corpo = this.aba === "aprendido" ? this.htmlAprendido() : this.aba === "assuntos" ? this.htmlAssuntos() : this.aba === "roteiro" ? this.htmlRoteiro() : this.aba === "monitor" ? this.htmlMonitor() : this.htmlAvaliacoes();
      const root = document.getElementById("bc-root");
      if (comCel && root && raiz.contains(root) && document.getElementById("bc-cel")) {
        root.className = classe.trim();
        document.getElementById("bc-corpo").innerHTML = corpo;
      } else {
        raiz.innerHTML = `<div id="bc-root" class="${classe.trim()}"><div id="bc-corpo">${corpo}</div>${comCel ? `<aside id="bc-cel"></aside>` : ""}</div>`;
        if (comCel) window.simuladorVazio(document.getElementById("bc-cel"), this.textoCelVazio());
      }
      this.ligar();
    },

    // ---------- Aprendido pelos assistentes (14/12/2026) ----------
    // Receitas que o Sonnet/Opus escreveram quando a pergunta subiu de degrau (lib/ia-receitas.js); o Haiku as segue.
    apr: { lista: null, erro: "", filtro: "todos", busca: "", editando: null, carregando: false },
    async aprCarregar() {
      const A = this.apr; A.carregando = true; A.erro = "";
      try {
        const r = await fetch("/api/pergunte", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ acao: "receitas-listar" }) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.erro || "Falha " + r.status);
        A.lista = j.itens || [];
      } catch (e) { A.erro = e.message; A.lista = A.lista || []; }
      A.carregando = false;
      if (this.aba === "aprendido") this.render();
    },
    async aprSalvar(corpo) {
      try {
        if (typeof window.AppClienteCfgPodeEditar === "function" && !window.AppClienteCfgPodeEditar()) throw new Error("Seu perfil não tem Editar nas Configurações gerais do app.");
        const r = await fetch("/api/pergunte", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(Object.assign({ acao: "receitas-salvar" }, corpo)) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.erro || "Falha " + r.status);
        this.apr.editando = null;
      } catch (e) { this.apr.erro = e.message; }
      return this.aprCarregar();
    },
    htmlAprendido() {
      const A = this.apr;
      if (!A.lista) { if (!A.carregando) this.aprCarregar(); return `<div class="ml-load"><div class="loading-spinner"></div><span>Lendo o que os assistentes aprenderam…</span></div>`; }
      const q = A.busca.toLowerCase();
      const L = A.lista.filter((x) => (A.filtro === "todos" || x.tipo === A.filtro) && (!q || (x.pergunta + " " + x.receita).toLowerCase().indexOf(q) >= 0))
        .sort((a, b) => (b.usos + b.n) - (a.usos + a.n) || String(b.ultimaEm).localeCompare(String(a.ultimaEm)));
      const tot = A.lista.reduce((t, x) => t + (x.usos || 0), 0);
      const dt = (d) => d ? String(d).slice(0, 10).split("-").reverse().join("/") : "—";
      const chip = (k, n) => `<button type="button" class="rm-chip${A.filtro === k ? " on" : ""}" data-bcaprf="${k}">${n}</button>`;
      const linha = (x) => {
        const ed = A.editando === x.tipo + ":" + x.id;
        return `<tr${x.ativo ? "" : ' style="opacity:.55"'}><td>${x.tipo === "cliente" ? "Cliente" : "Pergunte"}</td>
          <td style="white-space:normal">${esc(x.pergunta)}</td>
          <td style="white-space:normal">${ed ? `<textarea id="bc-apr-tx" rows="3" style="width:100%;border:1px solid #cbd5e1;border-radius:8px;padding:6px">${esc(x.receita)}</textarea>` : esc(x.receita) + (x.editadaPor ? ` <small class="bc-meta">(corrigida)</small>` : "")}</td>
          <td class="is-center">${x.n}</td><td class="is-center">${x.usos}</td><td>${dt(x.ultimaEm)}</td>
          <td style="white-space:nowrap;overflow:visible">${ed ? `<button class="bc-bt pri" data-bcaprok="${x.tipo}:${x.id}">Salvar</button> <button class="bc-bt" data-bcaprcan>Cancelar</button>`
            : `<button class="bc-bt" data-bcapred="${x.tipo}:${x.id}" title="Corrigir o caminho">✏️</button> <button class="bc-bt" data-bcapron="${x.tipo}:${x.id}" title="${x.ativo ? "Desativar" : "Ativar"}">${x.ativo ? "⏸" : "▶"}</button> <button class="bc-bt" data-bcaprdel="${x.tipo}:${x.id}" title="Apagar">🗑</button>`}</td></tr>`;
      };
      return `<div id="bc-apr">
        <p class="bc-meta" style="margin:0 0 10px">Quando uma pergunta é difícil para o Haiku, ela sobe ao Sonnet ou ao Opus sem a pessoa perceber. O modelo de cima deixa aqui o caminho que usou (sem nomes, CPF nem valores) e, nas próximas perguntas parecidas, o Haiku segue esse caminho e responde sozinho. As diretrizes continuam acima de tudo.</p>
        <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:10px">${chip("todos", "Todos (" + A.lista.length + ")")}${chip("cliente", "Assistente do cliente")}${chip("pergunte", "Pergunte ao Integra")}
          <input id="bc-apr-busca" type="search" value="${esc(A.busca)}" placeholder="Buscar pergunta ou caminho" style="flex:1;min-width:200px;padding:7px 10px;border:1px solid #cbd5e1;border-radius:8px">
          <span class="bc-meta">${tot} resposta(s) do Haiku usando o que foi aprendido</span></div>
        ${A.erro ? `<div style="color:#b91c1c;margin-bottom:8px">${esc(A.erro)}</div>` : ""}
        <div class="cc-scroll"><table class="cc-table"><colgroup><col style="width:8%"><col style="width:24%"><col style="width:34%"><col style="width:6%"><col style="width:6%"><col style="width:8%"><col style="width:14%"></colgroup>
          <thead><tr><th>Assistente</th><th>Pergunta</th><th>Caminho que o Haiku segue</th><th class="is-center" title="Quantas vezes a pergunta subiu ao Sonnet/Opus">Subiu</th><th class="is-center" title="Quantas vezes o Haiku resolveu sozinho com este caminho">Haiku</th><th>Última</th><th></th></tr></thead>
          <tbody>${L.map(linha).join("") || `<tr><td colspan="7" class="rm-vazio">Nada aprendido ainda. Aparece aqui quando uma pergunta subir ao Sonnet ou ao Opus.</td></tr>`}</tbody></table></div></div>`;
    },
    ligarAprendido(r) {
      const A = this.apr, sep = (v) => { const i = v.indexOf(":"); return { tipo: v.slice(0, i), id: v.slice(i + 1) }; };
      r.querySelectorAll("[data-bcaprf]").forEach((b) => { b.onclick = () => { A.filtro = b.getAttribute("data-bcaprf"); this.render(); }; });
      const bu = r.querySelector("#bc-apr-busca"); if (bu) bu.oninput = () => { A.busca = bu.value; clearTimeout(this._aprT); this._aprT = setTimeout(() => { this.render(); const n = document.getElementById("bc-apr-busca"); if (n) { n.focus(); n.setSelectionRange(n.value.length, n.value.length); } }, 250); };
      r.querySelectorAll("[data-bcapred]").forEach((b) => { b.onclick = () => { A.editando = b.getAttribute("data-bcapred"); this.render(); }; });
      r.querySelectorAll("[data-bcaprcan]").forEach((b) => { b.onclick = () => { A.editando = null; this.render(); }; });
      r.querySelectorAll("[data-bcaprok]").forEach((b) => { b.onclick = () => { const t = document.getElementById("bc-apr-tx"); this.aprSalvar(Object.assign(sep(b.getAttribute("data-bcaprok")), { receita: t ? t.value : "" })); }; });
      r.querySelectorAll("[data-bcapron]").forEach((b) => { b.onclick = () => { const k = sep(b.getAttribute("data-bcapron")); const x = A.lista.find((y) => y.tipo === k.tipo && y.id === k.id); this.aprSalvar(Object.assign(k, { ativo: !(x && x.ativo) })); }; });
      r.querySelectorAll("[data-bcaprdel]").forEach((b) => { b.onclick = async () => { const ok = typeof window.mouraConfirm === "function" ? await window.mouraConfirm("Apagar este caminho aprendido?") : window.confirm("Apagar este caminho aprendido?"); if (ok) this.aprSalvar(Object.assign(sep(b.getAttribute("data-bcaprdel")), { apagar: true })); }; });
    },

    // ---------- Simulador do App (11/12/2026) ----------
    sim: { aberto: false, termo: "", buscando: false, lista: null, erro: "" },
    podeSimular() { return ehAdmin() && typeof window.abrirSimuladorApp === "function"; },
    htmlSimular() {
      const S = this.sim;
      const doc = (c) => { const d = String(c.cpf || c.cnpj || "").replace(/\D/g, ""); return d.length === 11 ? "CPF ***." + d.slice(3, 6) + ".***-**" : d.length === 14 ? "CNPJ " + d.slice(0, 2) + ".***.***/" + d.slice(8, 12) + "-**" : ""; };
      const lista = S.buscando ? `<div class="bc-meta" style="margin-top:8px">Buscando…</div>`
        : S.erro ? `<div style="margin-top:8px;color:#b91c1c;font-size:.86rem">${esc(S.erro)}</div>`
        : S.lista ? (S.lista.length ? `<div style="margin-top:8px;display:flex;flex-direction:column;gap:6px">${S.lista.map((c) => `
            <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;border:1px solid #e2e8f0;border-radius:8px;padding:6px 10px;background:#fff">
              <div><b>${esc(c.name || "Cliente " + c.id)}</b> <span class="bc-meta">· código ${esc(c.id)}${doc(c) ? " · " + esc(doc(c)) : ""}${c.titulo ? " · título " + esc(c.titulo) + (c.unidade ? " · " + esc(c.unidade) : "") : ""}</span></div>
              <button class="bc-bt pri" data-bcsimabrir="${esc(c.id)}">Simular</button></div>`).join("")}</div>`
          : `<div class="bc-meta" style="margin-top:8px">Nenhum cliente encontrado.</div>`) : "";
      return `<div id="bc-sim" style="border:1px solid #bbf7d0;background:#f0fdf4;border-radius:10px;padding:12px;margin-bottom:14px">
        <div style="font-weight:700;margin-bottom:6px">📱 Simular o app de um cliente</div>
        <div class="bc-meta" style="margin-bottom:8px">Abre a Área do cliente dele aqui dentro, para testar os assuntos e as diretrizes do assistente. Nada é enviado ao cliente.</div>
        <div style="display:flex;gap:8px;flex-wrap:wrap"><input id="bc-sim-termo" type="text" value="${esc(S.termo)}" placeholder="Nome, CPF, código ou título do cliente" style="flex:1;min-width:240px;padding:7px 10px;border:1px solid #cbd5e1;border-radius:8px">
          <button class="bc-bt pri" data-bcsimbuscar>Buscar</button></div>${lista}</div>`;
    },
    async buscarSimular() {
      const inp = document.getElementById("bc-sim-termo");
      const t = String((inp && inp.value) || "").trim();
      const S = this.sim; S.termo = t; S.erro = ""; S.lista = null;
      if (t.length < 2) { S.erro = "Digite ao menos 2 letras ou o número do título."; return this.render(); }
      S.buscando = true; this.render();
      try {
        S.lista = await this.buscarClientes(t);
      } catch (e) { S.erro = "Não foi possível buscar: " + (e.message || e); }
      S.buscando = false;
      this.render();
      if (S.lista && S.lista.length === 1) window.abrirSimuladorApp(S.lista[0].id, S.lista[0].name);
    },
    // Busca do cliente por nome, CPF/CNPJ, código ou título (usada no Simular e no teste do assunto).
    async buscarClientes(t) {
      {
        const base = window.BlackListApp && typeof window.BlackListApp.buscarNaBase === "function" ? await window.BlackListApp.buscarNaBase(t) : [];
        const lista = base.slice(0, 20);
        // Número: também pode ser o título (receivable bill) do cliente.
        if (/^\d+$/.test(t)) {
          let cid = "", unidade = "";
          try { if (typeof window.relSiengeGet === "function") { const b = await window.relSiengeGet("/accounts-receivable/receivable-bills/" + encodeURIComponent(t)); cid = b && b.customerId ? String(b.customerId) : ""; } } catch (e) {}
          if (window.sb) {
            try { const r = await window.sb.from("estoque_comercial").select("customer_id, name").eq("receivable_bill_id", Number(t)).limit(1); const x = r && r.data && r.data[0]; if (x && x.customer_id) { if (!cid) cid = String(x.customer_id); if (String(x.customer_id) === cid) unidade = x.name || ""; } } catch (e) {}
          }
          if (cid) {
            const G = (window.GlobalCustomerCache && Array.isArray(window.GlobalCustomerCache.data)) ? window.GlobalCustomerCache.data : [];
            const c = G.find((x) => x && String(x.id) === cid) || {};
            const ja = lista.find((x) => String(x.id) === cid);
            if (ja) { ja.titulo = t; ja.unidade = unidade; }
            else lista.unshift({ id: cid, name: c.name || "", cpf: c.cpf || "", cnpj: c.cnpj || "", titulo: t, unidade });
          }
        }
        return lista;
      }
    },

    // ---------- Testar o assunto em desenho no simulador (12/12/2026) ----------
    // O rascunho vai para settings/ia_teste_<e-mail> (só de quem testa); o servidor usa esse rascunho só nas
    // sessões de simulação da própria pessoa (api/_lib/cliente-ia.js), por até 6 horas. O cliente não vê nada.
    simA: { termo: "", buscando: false, lista: null, erro: "", sel: null },
    chaveTeste() { const u = (window.AppState && AppState.currentUser) || {}; const e = String(u.email || (window.firebase && firebase.auth && firebase.auth().currentUser && firebase.auth().currentUser.email) || "").toLowerCase(); return e ? "ia_teste_" + e.replace(/[^a-z0-9]/g, "_") : ""; },
    async salvarTeste() {
      const k = this.chaveTeste(), a = this.assEd; if (!k || !a) return false;
      const assunto = JSON.parse(JSON.stringify(Object.assign({}, a, { id: a.id || "rascunho", ativo: true })));
      await DadosNucleo.gravarSetting(k, { assunto, por: usuario(), em: new Date().toISOString() });
      this._testeEm = Date.now();
      const st = document.getElementById("bc-tst-st"); if (st) st.textContent = "Rascunho enviado ao simulador às " + new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) + ".";
      return true;
    },
    agendarTeste() {
      if (!document.querySelector("#bc-cel #sim-frame") || !this.assEd) return;
      clearTimeout(this._tTeste); this._tTeste = setTimeout(() => { this.salvarTeste().catch(() => {}); }, 1200);
    },
    async testarCom(id, nome) {
      if (typeof window.abrirSimuladorApp !== "function") return toast("Simulador indisponível.", "error");
      try { if (!(await this.salvarTeste())) return toast("Não foi possível identificar o seu usuário para o teste.", "error"); }
      catch (e) { return toast("Não foi possível preparar o teste: " + (e.message || e), "error"); }
      try { localStorage.setItem("bc-cli-teste", JSON.stringify({ id: String(id), nome: String(nome || "") })); } catch (e) {}
      const cel = document.getElementById("bc-cel");
      if (!cel) return toast("Abra um assunto para testar.", "warning");
      // 13/12/2026: o cliente já começa no chat pedindo o assunto (o texto do Início, ou o nome do assunto).
      const ini = this.assEd && (this.assEd.etapas || []).find((x) => x.tipo === "inicio");
      const fala = String((ini && ini.texto) || (this.assEd && this.assEd.titulo) || "").trim();
      window.abrirSimuladorApp(id, nome, { embutir: cel, assunto: this.assEd && this.assEd.titulo, chat: fala });
      this.testando = { cliente: String(nome || id), aqui: null, mel: null };
      this.ouvirSimulador();
      this.render();
    },
    // ---------- Modo teste (12/12/2026): só o fluxo + simulador; a etapa da conversa acende; melhorias por etapa ----------
    ouvirSimulador() {
      if (this._ouvindoSim) return; this._ouvindoSim = true;
      window.addEventListener("integra-sim-etapa", (ev) => {
        const T = this.testando, a = this.assEd; if (!T || !a) return;
        const n = Number(ev.detail && ev.detail.n) || 0, e = n > 0 ? (a.etapas || []).filter((x) => ETAPAS[x.tipo])[n - 1] : null;
        T.aqui = e ? e.id : null;
        document.querySelectorAll("#bc-root [data-bcfxir]").forEach((x) => x.classList.toggle("sim-aqui", !!e && x.getAttribute("data-bcfxir") === e.id));
        const alvo = e && document.querySelector(`#bc-root [data-bcfxir="${CSS_ESC(e.id)}"]`);
        if (alvo) alvo.scrollIntoView({ behavior: "smooth", block: "center" });
        this.pintarBarraTeste(true);
      });
      window.addEventListener("integra-sim-fechou", () => { if (this.testando) { this.testando = null; this.render(); } });
    },
    htmlBarraTeste() {
      const T = this.testando; if (!T || !this.assEd) return "";
      const L = (this.assEd.etapas || []).filter((x) => ETAPAS[x.tipo]);
      const iAqui = L.findIndex((x) => x.id === T.aqui), iMel = L.findIndex((x) => x.id === T.mel), em = L[iMel];
      const mel = em ? `<div class="bc-mel"><h6>💡 Melhoria na etapa ${iMel + 1}: ${esc(String(em.texto || ETAPAS[em.tipo].nome).slice(0, 80))}</h6>
          ${(em.melhorias || []).length ? `<ul>${em.melhorias.map((m) => `<li>${esc(m.texto)} <small>· ${esc(m.por || "")} ${m.em ? new Date(m.em).toLocaleDateString("pt-BR") : ""}</small></li>`).join("")}</ul>` : ""}
          <textarea id="bc-mel-txt" maxlength="600" placeholder="O que você simulou e o que deveria mudar neste ponto do processo"></textarea>
          <div class="bc-bts"><button class="bc-bt pri" data-bcmelsalvar>Guardar melhoria</button><button class="bc-bt" data-bcmelfechar>Fechar</button></div></div>` : "";
      return `<div id="bc-tbar-box"><div class="bc-tbar"><div><b>🧪 Testando com ${esc(T.cliente)}</b>
          <small>${iAqui >= 0 ? "A conversa está na etapa " + (iAqui + 1) + "." : "Converse no celular à direita: a etapa em que a conversa está acende no fluxo."} Clique numa etapa para anotar uma melhoria.</small></div>
          <button class="bc-bt" data-bctstsair>✏️ Voltar a editar</button></div>${mel}</div>`;
    },
    pintarBarraTeste(semFoco) {
      const box = document.getElementById("bc-tbar-box"); if (!box) return;
      box.outerHTML = this.htmlBarraTeste();
      const nb = document.getElementById("bc-tbar-box"); if (!nb) return;
      const sair = nb.querySelector("[data-bctstsair]"); if (sair) sair.onclick = () => { const f = document.getElementById("sim-fechar"); if (f) f.click(); else { this.testando = null; this.render(); } };
      const fch = nb.querySelector("[data-bcmelfechar]"); if (fch) fch.onclick = () => { this.testando.mel = null; this.pintarBarraTeste(); };
      const sv = nb.querySelector("[data-bcmelsalvar]"); if (sv) sv.onclick = () => this.salvarMelhoria(sv);
      const tx = nb.querySelector("#bc-mel-txt"); if (tx && !semFoco) tx.focus();
    },
    async salvarMelhoria(b) {
      const T = this.testando, a = this.assEd; if (!T || !a) return;
      const tx = document.getElementById("bc-mel-txt"), texto = String((tx && tx.value) || "").trim();
      if (texto.length < 5) return toast("Escreva a melhoria (o que simulou e o que mudar).", "warning");
      const nota = { texto: texto.slice(0, 600), por: usuario(), em: new Date().toISOString(), cliente: T.cliente };
      const e = (a.etapas || []).find((x) => x.id === T.mel); if (!e) return;
      e.melhorias = (e.melhorias || []).concat(nota).slice(-20);
      b.disabled = true;
      // Assunto já salvo: grava a nota direto nele (o resto do rascunho continua só no editor até Salvar assunto).
      if (a.id && (this.ass.itens || []).some((x) => x.id === a.id)) {
        try {
          const itens = (this.ass.itens || []).map((x) => x.id !== a.id ? x : Object.assign({}, x, { etapas: (x.etapas || []).map((y) => y.id === e.id ? Object.assign({}, y, { melhorias: (y.melhorias || []).concat(nota).slice(-20) }) : y) }));
          await this.gravarAss(itens);
          toast("Melhoria guardada na etapa.");
        } catch (err) { b.disabled = false; return toast("Não foi possível guardar: " + (err.message || err), "error"); }
      } else toast("Melhoria anotada. Ela é gravada quando você salvar o assunto.");
      this.redesenharFluxo(); this.pintarBarraTeste(true);
    },
    htmlTesteAssunto() {
      const S = this.simA;
      let ult = null; try { ult = JSON.parse(localStorage.getItem("bc-cli-teste") || "null"); } catch (e) {}
      const lista = S.buscando ? `<div class="bc-meta">Buscando…</div>` : S.erro ? `<div class="bc-meta" style="color:#b91c1c">${esc(S.erro)}</div>`
        : S.lista ? (S.lista.length ? S.lista.slice(0, 8).map((c) => `<button class="bc-tst-cli" data-bctstabrir="${esc(c.id)}" data-nome="${esc(c.name || "")}"><b>${esc(c.id)} - ${esc(c.name || "Cliente")}</b>${c.titulo ? `<span>título ${esc(c.titulo)}${c.unidade ? " · " + esc(c.unidade) : ""}</span>` : ""}</button>`).join("") : `<div class="bc-meta">Nenhum cliente encontrado.</div>`) : "";
      return `<div class="bc-tst">
        <h5>🧪 Testar este assunto</h5>
        <div class="bc-meta">Escolha um cliente pelo nome, CPF/CNPJ ou título e toque em ▶ Iniciar teste: o app dele abre no celular ao lado com este assunto do jeito que está aqui, mesmo sem salvar. Mudou o fluxo? Toque em ↻ Reiniciar no celular.</div>
        ${S.sel ? `<div class="bc-tst-sel"><div><small>Cliente escolhido</small><b>${esc(S.sel.id)} - ${esc(S.sel.nome || "Cliente")}</b></div><button class="bc-bt pri" data-bctstiniciar>▶ Iniciar teste</button><button class="bc-bt" data-bctsttrocar>Trocar</button></div>` : ""}
        <div class="bc-tst-busca"><input id="bc-tst-termo" value="${esc(S.termo)}" placeholder="Nome, CPF/CNPJ ou título"><button class="bc-bt pri" data-bctstbuscar>Buscar</button></div>
        ${ult && ult.id ? `<button class="bc-tst-cli ult" data-bctstabrir="${esc(ult.id)}" data-nome="${esc(ult.nome || "")}"><b>↻ Último cliente de teste: ${esc(ult.id)} - ${esc(ult.nome || "Cliente")}</b></button>` : ""}
        ${lista}
        <div class="bc-meta" id="bc-tst-st"></div>
      </div>`;
    },
    textoCelVazio() {
      const S = this.simA.sel;
      return S ? "Cliente escolhido: " + S.id + " - " + (S.nome || "Cliente") + ". Toque em ▶ Iniciar teste." : "Escolha um cliente ou título em Testar este assunto e toque em ▶ Iniciar teste.";
    },
    async buscarTeste() {
      const inp = document.getElementById("bc-tst-termo"), t = String((inp && inp.value) || "").trim(), S = this.simA;
      S.termo = t; S.erro = ""; S.lista = null;
      if (t.length < 2) { S.erro = "Digite ao menos 2 letras ou o número do título."; return this.pintarTeste(); }
      S.buscando = true; this.pintarTeste();
      try { S.lista = await this.buscarClientes(t); } catch (e) { S.erro = "Não foi possível buscar: " + (e.message || e); }
      S.buscando = false; this.pintarTeste();
    },
    pintarTeste() {
      const box = document.getElementById("bc-tst-box"); if (!box) return;
      box.innerHTML = this.htmlTesteAssunto();
      const inp = box.querySelector("#bc-tst-termo");
      if (inp) {
        inp.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); this.buscarTeste(); } };
        // 12/12/2026: apagou a busca: some a lista do resultado anterior.
        inp.oninput = () => { const S = this.simA; if (!inp.value.trim() && (S.lista || S.erro)) { S.termo = ""; S.lista = null; S.erro = ""; this.pintarTeste(); const n = document.getElementById("bc-tst-termo"); if (n) n.focus(); } };
      }
      box.querySelectorAll("[data-bctstbuscar]").forEach((b) => { b.onclick = () => this.buscarTeste(); });
      // 13/12/2026: tocar no cliente só escolhe; o teste começa no ▶ Iniciar teste, dentro do celular ao lado.
      box.querySelectorAll("[data-bctstabrir]").forEach((b) => { b.onclick = () => {
        this.simA.sel = { id: b.getAttribute("data-bctstabrir"), nome: b.getAttribute("data-nome") || "" };
        this.pintarTeste();
        const cel = document.getElementById("bc-cel");
        if (cel && !cel.querySelector("#sim-frame") && typeof window.simuladorVazio === "function") window.simuladorVazio(cel, this.textoCelVazio());
      }; });
      box.querySelectorAll("[data-bctstiniciar]").forEach((b) => { b.onclick = () => { const S = this.simA.sel; if (S) this.testarCom(S.id, S.nome); }; });
      box.querySelectorAll("[data-bctsttrocar]").forEach((b) => { b.onclick = () => { this.simA.sel = null; this.pintarTeste(); }; });
    },

    htmlAvaliacoes() {
      const L = this.avaliacoes;
      const n = L.length, pos = L.filter((a) => a.nota >= 4).length, detr = L.filter((a) => a.nota <= 3);
      const media = n ? (L.reduce((t, a) => t + a.nota, 0) / n).toFixed(1).replace(".", ",") : "—";
      const lista = this.filtroAv === "detratores" ? detr.slice().sort((a, b) => (a.tratado - b.tratado) || String(b.criado_em).localeCompare(String(a.criado_em))) : L;
      return `<p class="bc-aviso">Notas que os clientes deram às respostas do assistente da Área do cliente nos últimos 30 dias. 1 a 3 estrelas = detrator: veja o que faltou e crie uma orientação para o assistente.</p>
        <div class="bc-kpis">
          <div class="bc-kpi"><b>${media}</b><span>Média (1 a 5)</span></div>
          <div class="bc-kpi"><b>${n ? Math.round(pos / n * 100) + "%" : "—"}</b><span>Positivas (4 e 5 estrelas)</span></div>
          <div class="bc-kpi"><b style="color:#dc2626">${detr.length}</b><span>Detratores (1 a 3)</span></div>
          <div class="bc-kpi"><b>${n}</b><span>Avaliações</span></div>
        </div>
        <div class="bc-filtros">
          <button class="bc-filtro${this.filtroAv === "detratores" ? " on" : ""}" data-bcfav="detratores">Detratores</button>
          <button class="bc-filtro${this.filtroAv === "todas" ? " on" : ""}" data-bcfav="todas">Todas</button>
        </div>
        ${lista.length ? lista.map((a) => this.htmlAval(a)).join("") : `<div class="bc-vazio">${this.filtroAv === "detratores" ? "Nenhum detrator nos últimos 30 dias. 🎉" : "Ainda não há avaliações."}</div>`}`;
    },
    htmlAval(a) {
      const detr = a.nota <= 3;
      return `<div class="bc-card${detr ? " detrator" : ""}${a.tratado ? " tratado" : ""}">
        <div><span class="bc-est">${estrelas(a.nota)}</span> <span class="bc-meta">${esc(dataHora(a.criado_em))}${(a.ferramentas || []).length ? " · usou: " + esc(a.ferramentas.join(", ")) : ""}${a.tratado ? " · ✅ tratado por " + esc(a.tratado_por || "") : ""}</span></div>
        ${a.pergunta ? `<div class="bc-q">Cliente: ${esc(a.pergunta)}</div>` : ""}
        ${a.resposta ? `<div class="bc-r">${esc(a.resposta)}</div>` : ""}
        ${a.comentario ? `<div class="bc-falta">O que faltou: ${esc(a.comentario)}</div>` : detr ? `<div class="bc-meta" style="margin-top:6px">O cliente não escreveu o que faltou.</div>` : ""}
        ${a.nota_equipe ? `<div class="bc-meta" style="margin-top:4px">Nota da equipe: ${esc(a.nota_equipe)}</div>` : ""}
        ${detr ? `<div class="bc-bts"><button class="bc-bt pri" data-bcori="${esc(a.id)}">Criar orientação a partir desta</button>${a.tratado ? "" : `<button class="bc-bt" data-bctrat="${esc(a.id)}">Marcar como tratado</button>`}</div>` : ""}
      </div>`;
    },

    htmlDirConf() {
      const D = this.dirConf, C = this.cl || (this.cl = {}), R = D.res;
      const ehDir = D.alvo === "dir";
      if (D.etapa !== "aprovar" || !R) {
        return `<div class="bc-dc">
          ${ehDir ? "" : `<select data-bcdctipo style="margin-bottom:6px">${Object.entries(TIPOS).map(([k, v]) => `<option value="${k}"${D.tipo === k ? " selected" : ""}>${v}</option>`).join("")}</select>`}
          <div class="bc-meta" style="margin-bottom:6px">${ehDir ? "Explique a situação e como o assistente deve agir. Pode falar do seu jeito: o Claude organiza o texto, confere se conflita com outra diretriz e se respeita a regra máxima, e você aprova antes de salvar." : "Escreva ou fale a dica, orientação ou correção. O Claude organiza, confere conflitos e a regra máxima, e você aprova antes de salvar."}</div>
          <textarea data-bccltxt rows="${ehDir ? 5 : 3}" maxlength="6000" placeholder="${ehDir ? "Ex.: quando o cliente reclamar da obra, peça desculpas, diga a data prevista do relatório e ofereça falar com a central…" : "Ex.: quando o cliente perguntar X, explique Y."}"${D.etapa === "conferindo" ? " disabled" : ""}>${esc(C.rascunho || "")}</textarea>
          <div class="bc-bts"><button class="bc-bt bc-cl-mic${C.gravando ? " on" : ""}" data-bcclmic>${C.gravando ? "⏹ Parar" : "🎤 Falar"}</button>
            <button class="bc-bt pri" data-bcdcconf${D.etapa === "conferindo" ? " disabled" : ""}>${D.etapa === "conferindo" ? "Organizando e conferindo…" : "Organizar e conferir"}</button>
            <button class="bc-bt" data-bcdccancelar>Cancelar</button></div>
          <div class="bc-cl-nota" id="bc-cl-nota">${esc(C.nota || "")}</div>
        </div>`;
      }
      const nomeSecao = (id) => (this.roteiro.find((x) => x.id === id) || (this.ori.diretrizes || []).find((x) => x.id === id) || { titulo: "Geral" }).titulo;
      const rm = R.regraMaxima || {}, bloq = !!R.bloqueado;
      const faixaRegra = bloq ? `<div class="bc-dc-faixa verm"><b>⛔ Regra máxima: não dá para salvar assim.</b> O assistente nunca pode desrespeitar, enganar, pressionar ou ser maldoso com o cliente.${(rm.problemas || []).length ? `<ul>${rm.problemas.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}${R.saudavel && !R.saudavel.ok && R.saudavel.motivo ? `<div>${esc(R.saudavel.motivo)}</div>` : ""}<div style="margin-top:4px">Ajuste o texto ao lado e toque em <b>Conferir de novo</b>.</div></div>`
        : !rm.original_ok ? `<div class="bc-dc-faixa amb"><b>⚠️ O que foi pedido ia contra a regra máxima; o texto ao lado já foi corrigido para uma versão saudável.</b>${(rm.problemas || []).length ? `<ul>${rm.problemas.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}</div>`
        : `<div class="bc-dc-faixa ok">✓ Respeita a regra máxima: sem desrespeito, sem mentira, sem pressão.</div>`;
      const conf = (R.conflitos || []).length ? `<div class="bc-dc-faixa amb"><b>⚠️ Conflita com ${R.conflitos.length === 1 ? "uma instrução que já existe" : R.conflitos.length + " instruções que já existem"}:</b>${R.conflitos.map((c) => `<div style="margin-top:6px"><b>${esc(c.titulo)}</b>${c.trecho ? `: “${esc(c.trecho)}”` : ""}<div>${esc(c.explicacao)}</div>
          <button class="bc-bt" data-bcdcabrirdir="${esc(c.id)}">Abrir a diretriz</button><button class="bc-bt" data-bcdcajustar>Ajustar a minha</button></div>`).join("")}</div>` : `<div class="bc-dc-faixa ok">✓ Não conflita com as diretrizes e orientações que já existem.</div>`;
      const mudouSecao = !ehDir && R.secao && R.secao !== D.secao ? `<div class="bc-meta" style="margin-top:6px">O Claude sugere a seção <b>${esc(nomeSecao(R.secao))}</b>. <button class="bc-bt" data-bcdcsecao>Mover para lá</button></div>` : "";
      return `<div class="bc-dc">
        <b style="color:#3730a3">Confira antes de salvar</b>
        <div class="bc-dc-lado">
          <div><h5>O que você disse</h5><div class="bc-dc-orig">${esc(D.original || "")}</div></div>
          <div><h5>Como vai ficar (pode editar)</h5>
            ${ehDir ? `<input type="text" maxlength="80" data-bcdctit value="${esc(D.titulo || "")}" placeholder="Título da diretriz" style="margin-bottom:6px">` : ""}
            <textarea data-bcdctxt rows="7" maxlength="1500">${esc(D.texto || "")}</textarea>
            ${(R.ajustes || []).length ? `<div class="bc-meta" style="margin-top:4px">O que o Claude mudou:</div><ul class="bc-dc-aj">${R.ajustes.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}
            ${mudouSecao}
          </div>
        </div>
        ${faixaRegra}${conf}
        <div class="bc-bts" style="margin-top:10px"><button class="bc-bt pri" data-bcdcaprovar${bloq ? " disabled title=\"Ajuste o texto e confira de novo\"" : ""}>✓ Aprovar e salvar</button>
          <button class="bc-bt" data-bcdcreconf>Conferir de novo</button><button class="bc-bt" data-bcdcvoltar>Voltar ao que eu disse</button><button class="bc-bt" data-bcdccancelar>Cancelar</button></div>
      </div>`;
    },
    abrirDirConf(o) {
      if (this.cl && this.cl.gravando) this.clPararGravacao();
      this.dirConf = Object.assign({ etapa: "escrever" }, o); this.cl = { rascunho: o.rascunho || "" };
      this.render();
      setTimeout(() => { const t = document.querySelector("#bc-root [data-bccltxt]"); if (t) { t.focus(); t.scrollIntoView({ block: "center", behavior: "smooth" }); } }, 50);
    },
    async conferirDir(textoEditado) {
      const D = this.dirConf, C = this.cl || (this.cl = {});
      if (C.gravando) await this.clPararGravacao();
      if (C.transcrevendo) await C.transcrevendo;
      const texto = String(textoEditado != null ? textoEditado : C.rascunho || "").trim();
      if (texto.length < 10) { toast("Explique a situação e como o assistente deve agir (pelo menos 10 letras).", "warning"); return null; }
      if (textoEditado == null) D.original = texto;
      D.etapa = "conferindo"; this.render();
      try {
        const R = await this.clApi({ acao: "diretriz", texto, tipo: D.alvo === "dir" ? "diretriz" : D.tipo, secao: D.secao || "", titulo: D.titulo || "", editandoId: D.id || "" });
        D.res = R; D.etapa = "aprovar"; D.texto = R.texto; D.textoConf = R.texto; if (D.alvo === "dir") D.titulo = R.titulo || D.titulo;
        this.render(); return R;
      } catch (e) { D.etapa = D.res ? "aprovar" : "escrever"; this.render(); toast("O Claude não conferiu agora: " + (e.message || e), "error"); return null; }
    },
    async aprovarDir(b) {
      const D = this.dirConf; if (!D || !D.res) return;
      const texto = String(D.texto || "").trim(), titulo = String(D.titulo || "").trim();
      if (D.alvo === "dir" && titulo.length < 3) return toast("Dê um título à diretriz.", "warning");
      if (texto.length < 10) return toast("O texto ficou curto demais.", "warning");
      // Texto editado depois da conferência: confere de novo antes de gravar.
      if (texto !== String(D.textoConf || "").trim()) {
        b.disabled = true;
        const R = await this.conferirDir(texto);
        if (!R) return;
        if (R.bloqueado || !(R.regraMaxima && R.regraMaxima.original_ok) || (R.conflitos || []).length) { D.texto = texto; this.render(); return toast("Conferi de novo o seu texto editado: veja os avisos antes de salvar.", "warning"); }
        D.texto = texto; D.textoConf = texto;
      }
      if (D.res.bloqueado) return toast("Ajuste o texto: ele não respeita a regra máxima.", "warning");
      const marca = { aprovadoPor: usuario(), aprovadoEm: new Date().toISOString(), original: String(D.original || "").slice(0, 6000), conferidoEm: D.res.conferidoEm || new Date().toISOString(), por: usuario(), em: new Date().toISOString() };
      b.disabled = true;
      try {
        if (D.alvo === "dir") {
          const L = (this.ori.diretrizes || []).map((x) => Object.assign({}, x));
          if (!D.id && L.length >= 30) { b.disabled = false; return toast("Limite de 30 diretrizes.", "warning"); }
          if (D.id) { const d = L.find((x) => x.id === D.id); if (d) Object.assign(d, { titulo, texto }, marca); }
          else L.push(Object.assign({ id: "d" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), titulo, texto, ativo: true }, marca));
          await this.gravarOri(this.ori.itens || [], L);
          this.dirConf = null; this.cl = null; this.render(); toast("Diretriz salva. O assistente passa a seguir em até 5 minutos.");
        } else {
          const itens = (this.ori.itens || []).map((x) => Object.assign({}, x));
          const av = this.rascunho && this.rascunho.avaliacao;
          if (D.id) { const x = itens.find((i) => i.id === D.id); if (x) Object.assign(x, { texto, tipo: D.tipo, secao: D.secao || x.secao }, marca); }
          else itens.push(Object.assign({ id: "o" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), secao: D.secao || "geral", tipo: D.tipo, texto, ativo: true, avaliacao: av || null }, marca));
          await this.gravarOri(itens);
          this.dirConf = null; this.cl = null; this.rascunho = null;
          if (av) await this.tratarAvaliacao(av, "Virou orientação: " + texto.slice(0, 120), true);
          this.render(); toast("Orientação salva. O assistente passa a seguir em até 5 minutos.");
        }
      } catch (e) { b.disabled = false; toast("Não foi possível salvar: " + (e.message || e), "error"); }
    },
    ligarDirConf(r) {
      const D = this.dirConf; if (!D) return;
      const C = this.cl || (this.cl = {});
      const on = (sel, fn) => r.querySelectorAll(sel).forEach((b) => { b.onclick = (e) => { e.preventDefault(); fn(b); }; });
      const txt = r.querySelector("[data-bccltxt]"); if (txt) txt.oninput = () => { C.rascunho = txt.value; };
      const tipo = r.querySelector("[data-bcdctipo]"); if (tipo) tipo.onchange = () => { D.tipo = tipo.value; };
      const tt = r.querySelector("[data-bcdctit]"); if (tt) tt.oninput = () => { D.titulo = tt.value; };
      const tx = r.querySelector("[data-bcdctxt]"); if (tx) tx.oninput = () => { D.texto = tx.value; };
      on("[data-bcclmic]", () => (C.gravando ? this.clPararGravacao() : this.clGravar()));
      on("[data-bcdcconf]", () => this.conferirDir());
      on("[data-bcdcreconf]", () => this.conferirDir(D.texto));
      on("[data-bcdcvoltar]", () => { D.etapa = "escrever"; D.res = null; C.rascunho = D.original || C.rascunho; this.render(); });
      on("[data-bcdccancelar]", () => { if (C.gravando) this.clPararGravacao(); this.dirConf = null; this.cl = null; this.rascunho = null; this.render(); });
      on("[data-bcdcaprovar]", (b) => this.aprovarDir(b));
      on("[data-bcdcsecao]", () => { D.secao = D.res.secao; toast("A orientação vai para " + ((this.roteiro.find((x) => x.id === D.secao) || (this.ori.diretrizes || []).find((x) => x.id === D.secao) || { titulo: "Geral" }).titulo) + " ao salvar."); const bt = r.querySelector("[data-bcdcsecao]"); if (bt) bt.closest("div").remove(); });
      on("[data-bcdcajustar]", () => { const t = r.querySelector("[data-bcdctxt]"); if (t) { t.focus(); t.scrollIntoView({ block: "center", behavior: "smooth" }); } });
      on("[data-bcdcabrirdir]", (b) => {
        const id = b.getAttribute("data-bcdcabrirdir"), it = (this.ori.itens || []).find((x) => x.id === id);
        const el = document.getElementById("bc-sec-" + (it ? it.secao || "geral" : id));
        if (el) { el.scrollIntoView({ block: "start", behavior: "smooth" }); el.style.outline = "3px solid #f59e0b"; setTimeout(() => { el.style.outline = ""; }, 2500); }
      });
    },
    htmlRoteiro() {
      if (!this.roteiro.length) return `<div class="bc-vazio">Não foi possível carregar as diretrizes do assistente. Recarregue a página.</div>`;
      const itens = this.ori.itens || [];
      // 13/12/2026 (Z76): diretrizes e orientações por texto ou áudio, organizadas e conferidas pelo Claude antes de salvar.
      const D = this.dirConf;
      const form = () => this.htmlDirConf();
      // 12/12/2026: diretrizes criadas pela equipe (título + como se portar), gravadas em ia_orientacoes.diretrizes.
      const dirs = (this.ori.diretrizes || []).map((d) => Object.assign({ custom: true }, d));
      const dirForm = () => this.htmlDirConf();
      const secoes = this.roteiro.concat(dirs, [{ id: "geral", titulo: "Geral (vale para qualquer assunto)", texto: "" }]);
      const novaDir = D && D.alvo === "dir" && !D.id;
      return `<div class="bc-dir-topo"><p class="bc-aviso" style="margin:0">Estas são as diretrizes que o assistente segue para falar com o cliente. Crie diretrizes novas para outras situações e deixe dicas, orientações e correções em cada uma: o assistente passa a seguir as ativas em até 5 minutos. Elas nunca liberam inventar valores, prometer descontos ou pedir documentos pelo chat.</p>
        <button class="bc-bt pri" data-bcdirnova>+ Nova diretriz</button></div>
        ${novaDir ? `<div class="bc-card bc-sec" id="bc-dir-nova"><h4>Nova diretriz</h4>${dirForm(null)}</div>` : ""}
        ${secoes.map((s) => {
          if (s.custom && D && D.alvo === "dir" && D.id === s.id) return `<div class="bc-card bc-sec" id="bc-sec-${esc(s.id)}"><h4>Editar diretriz</h4>${dirForm(s)}</div>`;
          const minhas = itens.filter((x) => (x.secao || "geral") === s.id);
          const abrindo = D && D.alvo === "ori" && !D.id && D.secao === s.id;
          return `<div class="bc-card bc-sec" id="bc-sec-${esc(s.id)}">
            <h4>${esc(s.titulo)}${s.custom ? ` <span class="bc-tag dir">Diretriz da equipe</span>${s.ativo === false ? ` <span class="bc-meta">· desativada</span>` : ""}` : ""}</h4>
            ${s.texto ? `<div class="bc-texto${s.custom && s.ativo === false ? " off" : ""}">${esc(s.texto)}</div>` : ""}
            ${s.custom ? `<div class="bc-meta" style="margin-top:4px">${esc(s.por || "")} · ${esc(dataHora(s.em))}${s.aprovadoPor ? " · ✓ conferida e aprovada" : ""}</div><div class="bc-bts"><button class="bc-bt" data-bcdireditar="${esc(s.id)}">Editar diretriz</button>${podeDesligar() ? `<button class="bc-bt" data-bcdirativo="${esc(s.id)}">${s.ativo === false ? "Ativar" : "Desativar"}</button><button class="bc-bt rem" data-bcdirremover="${esc(s.id)}">Remover</button>` : `<span class="bc-meta" title="Só o administrador desativa ou remove diretrizes">🔒 Desativar e remover: só administrador</span>`}</div>` : ""}
            ${minhas.map((x) => D && D.alvo === "ori" && D.id === x.id ? form() : `<div class="bc-ori${x.ativo === false ? " off" : ""}">
              <div><span class="bc-tag ${esc(x.tipo)}">${esc(TIPOS[x.tipo] || "Orientação")}</span>${esc(x.texto)}<div class="bc-meta">${esc(x.por || "")} · ${esc(dataHora(x.em))}${x.aprovadoPor ? " · ✓ conferida e aprovada" : ""}${x.ativo === false ? " · desativada" : ""}</div></div>
              <div class="bc-bts" style="margin:0"><button class="bc-bt" data-bceditar="${esc(x.id)}">Editar</button>${podeDesligar() ? `<button class="bc-bt" data-bcativo="${esc(x.id)}">${x.ativo === false ? "Ativar" : "Desativar"}</button><button class="bc-bt rem" data-bcremover="${esc(x.id)}">Remover</button>` : ""}</div>
            </div>`).join("")}
            ${abrindo ? form() : `<div class="bc-bts"><button class="bc-bt" data-bcnova="${esc(s.id)}">+ Adicionar dica, orientação ou correção</button></div>`}
          </div>`;
        }).join("")}`;
    },

    // ---------- Assuntos do chat ----------
    // Destinos de cada etapa: [{para: índice, tipo: "segue"|"sim"|"nao"}]. Sem escolha, segue para a etapa de baixo.
    ligacoes(L) {
      const idx = {}; L.forEach((e, i) => { idx[e.id] = i; });
      const alvo = (e, k, i) => (idx[e[k]] != null ? idx[e[k]] : (i + 1 < L.length ? i + 1 : -1));
      const out = [];
      L.forEach((e, i) => {
        if (e.tipo === "fim") return;
        if (e.tipo === "decisao") { [["sim", "sim"], ["nao", "nao"]].forEach(([k, t]) => { const j = alvo(e, k, i); if (j >= 0) out.push({ de: i, para: j, tipo: t }); }); }
        else { const j = alvo(e, "prox", i); if (j >= 0) out.push({ de: i, para: j, tipo: "segue" }); }
      });
      return out;
    },
    // Soma o tempo do caminho principal (do Início, seguindo o Sim nas decisões), por unidade.
    tempoTotal(L) {
      const idx = {}; L.forEach((e, i) => { idx[e.id] = i; });
      const soma = {}, visto = new Set();
      let i = 0;
      while (i >= 0 && i < L.length && !visto.has(i)) {
        visto.add(i); const e = L[i];
        if (e.prazo && Number(e.prazo.n) > 0 && UN_PRAZO[e.prazo.un]) soma[e.prazo.un] = (soma[e.prazo.un] || 0) + Number(e.prazo.n);
        if (e.tipo === "fim") break;
        const k = e.tipo === "decisao" ? "sim" : "prox";
        i = idx[e[k]] != null ? idx[e[k]] : i + 1;
      }
      return ["d", "du", "h", "min"].filter((u) => soma[u]).map((u) => textoPrazo({ n: soma[u], un: u })).join(" + ");
    },
    htmlFluxo(etapas) {
      const L = (etapas || []).filter((e) => ETAPAS[e.tipo]);
      if (!L.length) return `<div class="bc-meta" style="text-align:center">Adicione etapas para desenhar o fluxo.</div>`;
      const atual = this.etapaAtual;
      const nos = L.map((e, i) => {
        const t = esc(e.texto || "") || `<span class="bc-meta">(sem texto)</span>`;
        const tempo = textoPrazo(e.prazo) ? `<span class="bc-fx-tempo">⏱ ${esc(textoPrazo(e.prazo))}</span>` : "";
        const t2 = e.tipo === "doc_entrada" ? (textoRecebe(e) ? `<b>${esc(textoRecebe(e))}</b>${e.obs ? `<br><span class="bc-meta">${esc(e.obs)}</span>` : ""}` : `<span class="bc-meta" style="color:#b91c1c">(marque os documentos)</span>`) : e.tipo === "doc_gerado" ? (docDaEtapa(e) ? `<b>${esc(docDaEtapa(e))}</b><span class="bc-fx-gd">Gestão de documentos</span>${selosEntrega(e).length ? `<span class="bc-fx-ent">${selosEntrega(e).map(esc).join(" · ")}</span>` : ""}${e.obs ? `<br><span class="bc-meta">${esc(e.obs)}</span>` : ""}` : `<span class="bc-meta" style="color:#b91c1c">(escolha o documento)</span>`) : t;
        const forma = e.tipo === "decisao"
          ? `<div class="bc-fx-dz bc-fx-forma"><span class="num">${i + 1}</span><div>${t}</div></div>${tempo}`
          : `<div class="bc-fx-n bc-fx-forma ${e.tipo}"><span class="num">${i + 1}</span><small>${ETAPAS[e.tipo].ic} ${esc(ETAPAS[e.tipo].nome)}</small>${t2}${tempo ? "<br>" + tempo : ""}</div>`;
        const mel = (e.melhorias || []).length ? `<span class="bc-fx-mel">💡 ${e.melhorias.length} melhoria${e.melhorias.length > 1 ? "s" : ""}</span>` : "";
        const tst = this.testando;
        return `<div class="bc-fx-item${e.id === atual ? " on" : ""}${tst && tst.aqui === e.id ? " sim-aqui" : ""}" data-bcfxir="${esc(e.id)}" title="${tst ? "Clique para anotar uma melhoria na etapa " + (i + 1) : "Clique para editar a etapa " + (i + 1)}">${forma}${mel}</div>`;
      }).join("");
      const total = this.tempoTotal(L);
      return `<svg class="bc-fx-svg" aria-hidden="true"></svg>${nos}${total ? `<div class="bc-fx-total">⏱ Tempo total estimado (caminho do Sim): <b>${esc(total)}</b></div>` : ""}`;
    },
    // Desenha as setas por cima dos nós, medindo onde cada um ficou.
    desenharSetas() {
      const box = document.getElementById("bc-fx-desenho"); if (!box || !this.assEd) return;
      const svg = box.querySelector(".bc-fx-svg"); if (!svg) return;
      const L = (this.assEd.etapas || []).filter((e) => ETAPAS[e.tipo]);
      const base = box.getBoundingClientRect();
      const formas = L.map((e) => { const it = box.querySelector(`[data-bcfxir="${CSS_ESC(e.id)}"] .bc-fx-forma`); if (!it) return null; const r = it.getBoundingClientRect(); return { x: r.left - base.left, y: r.top - base.top, w: r.width, h: r.height, dz: e.tipo === "decisao" }; });
      if (formas.some((f) => !f)) return;
      const W = box.clientWidth, H = box.scrollHeight;
      svg.setAttribute("width", W); svg.setAttribute("height", H); svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
      const dir = Math.max(...formas.map((f) => f.x + f.w)), esq = Math.min(...formas.map((f) => f.x));
      const COR = { segue: "#64748b", sim: "#16a34a", nao: "#dc2626" };
      let lanesD = 0, lanesE = 0;
      const partes = [`<defs>${Object.entries(COR).map(([k, c]) => `<marker id="bc-ah-${k}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="${c}"/></marker>`).join("")}</defs>`];
      const rot = (x, y, txt, c, anc) => `<text x="${x}" y="${y}" font-size="11" font-weight="700" fill="${c}" text-anchor="${anc || "middle"}" paint-order="stroke" stroke="#f8fafc" stroke-width="3">${txt}</text>`;
      this.ligacoes(L).sort((a, b) => Math.abs(a.para - a.de) - Math.abs(b.para - b.de)).forEach((l) => {
        const a = formas[l.de], b = formas[l.para], c = COR[l.tipo];
        const linha = (d) => partes.push(`<path d="${d}" fill="none" stroke="${c}" stroke-width="1.6" marker-end="url(#bc-ah-${l.tipo})"/>`);
        if (l.para === l.de + 1 && !(l.tipo === "nao" && formas[l.de].dz && this.ligacoes(L).some((o) => o.de === l.de && o.tipo === "sim" && o.para === l.para))) {
          const x = a.x + a.w / 2;
          linha(`M${x},${a.y + a.h} L${x},${b.y - 1}`);
          if (l.tipo !== "segue") partes.push(rot(x + 6, a.y + a.h + 14, l.tipo === "sim" ? "Sim" : "Não", c, "start"));
          return;
        }
        const pelaEsq = l.tipo === "nao";
        const lane = pelaEsq ? lanesE++ : lanesD++;
        const sy = a.y + a.h / 2, ty = b.y + Math.min(b.h / 2, 16) + (pelaEsq ? 4 : -4);
        if (pelaEsq) {
          const sx = a.x, tx = b.x, cx = esq - 16 - lane * 10;
          linha(`M${sx},${sy} L${cx},${sy} L${cx},${ty} L${tx - 1},${ty}`);
          partes.push(rot(sx - 6, sy - 5, "Não", c, "end"));
        } else {
          const sx = a.x + a.w, tx = b.x + b.w, cx = dir + 16 + lane * 10;
          linha(`M${sx},${sy} L${cx},${sy} L${cx},${ty} L${tx + 1},${ty}`);
          if (l.tipo === "sim") partes.push(rot(sx + 6, sy - 5, "Sim", c, "start"));
        }
      });
      svg.innerHTML = partes.join("");
    },
    // 13/12/2026 (Z75): entrada com "Criar novo" (começa pela explicação, com a conferência de assunto repetido) e
    // "Consultar um existente" (busca). A lista completa fica recolhida embaixo.
    htmlAssuntos() {
      if (this.assEd) return this.htmlAssEditor();
      if (this.novoAss) return this.htmlNovoAss();
      const L = this.ass.itens || [], E = this.assEnt || (this.assEnt = { busca: "", filtro: "ativos" });
      const n = { ativos: L.filter((a) => a.ativo !== false).length, off: L.filter((a) => a.ativo === false).length, todos: L.length };
      return `<p class="bc-aviso">Cada assunto ativo vira um botão no chat da Área do cliente: o assistente segue o contexto e o fluxo, uma etapa por vez, em até 5 minutos depois de salvar.</p>
        <div class="bc-ent">
          <div class="bc-ent-c novo"><h4>➕ Criar novo assunto</h4><p>Explique por texto ou áudio o que o cliente vai pedir. Antes de montar, eu confiro se já existe um processo igual ou parecido.</p>
            <button class="bc-bt pri" data-bcassnovo style="font-size:.92rem;padding:9px 16px">Começar</button></div>
          <div class="bc-ent-c"><h4>🔎 Consultar um existente</h4><p>Procure pelo nome, pelo contexto ou pelo documento gerado. Toque no assunto para abrir.</p>
            <input type="search" data-bcassbusca placeholder="Ex.: quitação, vencimento, cessão…" value="${esc(E.busca)}">
            <div class="bc-ent-chips">${[["ativos", "Ativos"], ["off", "Desativados"], ["todos", "Todos"]].map(([k, t]) => `<button data-bcassfil="${k}" class="${E.filtro === k ? "on" : ""}">${t} (${n[k]})</button>`).join("")}</div>
            <div class="bc-ent-res" id="bc-ass-res">${this.htmlAssBusca()}</div></div>
        </div>
        <details class="bc-todos"${E.todos ? " open" : ""}><summary data-bcasstodos>Ver todos os assuntos (${L.length})</summary>
        ${L.length ? L.map((a) => `<div class="bc-card bc-ass-card${a.ativo === false ? " off" : ""}">
          <div style="min-width:0"><b style="font-size:1rem">${esc((a.icone ? a.icone + " " : "") + a.titulo)}</b>
            <div class="bc-meta">${(a.etapas || []).length} etapa(s) · ${esc(a.por || "")} · ${esc(dataHora(a.em))}${a.ativo === false ? " · desativado (não aparece no chat)" : " · aparece no chat"}</div>
            <div class="bc-texto" style="margin-top:6px;max-height:4.6em;overflow:hidden">${esc(a.contexto || "")}</div></div>
          <div class="bc-bts" style="margin:0;flex-shrink:0"><button class="bc-bt" data-bcasseditar="${esc(a.id)}">Editar</button><button class="bc-bt" data-bcassativo="${esc(a.id)}">${a.ativo === false ? "Ativar" : "Desativar"}</button><button class="bc-bt rem" data-bcassremover="${esc(a.id)}">Remover</button></div>
        </div>`).join("") : `<div class="bc-vazio">Nenhum assunto ainda. Crie o primeiro: ele aparece como botão no chat do cliente.</div>`}</details>`;
    },
    htmlAssBusca() {
      const E = this.assEnt || {}, q = semAcento(E.busca).trim(), termos = q.split(/\s+/).filter(Boolean);
      const L = (this.ass.itens || []).filter((a) => (E.filtro === "todos" || (E.filtro === "off" ? a.ativo === false : a.ativo !== false)) && termos.every((t) => semAcento(textoAss(a)).indexOf(t) >= 0));
      if (!L.length) return `<div class="bc-meta">${q ? "Nenhum assunto com “" + esc(E.busca) + "”." : "Nenhum assunto nesse filtro."}</div>`;
      return L.slice(0, 30).map((a) => `<button class="bc-ent-it${a.ativo === false ? " off" : ""}" data-bcasseditar="${esc(a.id)}"><b>${esc((a.icone ? a.icone + " " : "") + a.titulo)}</b>
        <small>${(a.etapas || []).length} etapa(s)${a.ativo === false ? " · desativado" : ""} · ${esc(String(a.contexto || "").slice(0, 140))}</small></button>`).join("");
    },
    htmlNovoAss() {
      const N = this.novoAss, C = this.cl || (this.cl = {}), R = N.res;
      const dup = R && (R.veredito === "igual" || R.veredito === "parecido") ? `<div class="bc-dup ${R.veredito}">
          <h4>${R.veredito === "igual" ? "Já existe um processo igual" : "Já existe um processo parecido"}: ${esc(R.assunto.titulo)}${R.assunto.ativo ? "" : " (desativado)"}</h4>
          ${R.motivo ? `<p>${esc(R.motivo)}</p>` : ""}${R.diferenca ? `<p><b>Diferença:</b> ${esc(R.diferenca)}</p>` : ""}
          <div class="bc-bts"><button class="bc-bt pri" data-bcnovoabrir>Abrir o existente</button><button class="bc-bt" data-bcnovoacres>Acrescentar ao existente</button>
            ${R.veredito === "parecido" ? `<button class="bc-bt" data-bcnovodifabrir>É diferente, criar mesmo assim</button>` : ""}</div>
          ${R.veredito === "parecido" && N.difAberta ? `<textarea data-bcnovodif rows="3" maxlength="600" placeholder="Explique o que este assunto tem de diferente do existente (mínimo de 20 letras).">${esc(N.dif || "")}</textarea>
            <div class="bc-bts"><button class="bc-bt pri" data-bcnovocriar>Criar com esta diferença</button></div>` : ""}
          ${R.veredito === "igual" ? `<p class="bc-meta" style="margin-top:6px">Como é o mesmo processo, não dá para criar outro: abra o existente ou acrescente nele o que faltar.</p>` : ""}
        </div>` : "";
      return `<div class="bc-novo"><div class="bc-card">
        <h4 style="margin:0 0 4px;color:#14532d">➕ O que o cliente vai pedir neste assunto?</h4>
        <div class="bc-meta" style="margin-bottom:8px">Explique como explicaria a uma pessoa nova: o que o cliente pede, quando, o que conferir, documentos, prazos e como termina. Pode falar (🎤) ou subir o procedimento, manual ou planilha que já usam.</div>
        <textarea data-bccltxt rows="6" maxlength="12000" placeholder="Ex.: o cliente que já pagou tudo pede um documento que prove a quitação…"${N.etapa === "conferindo" ? " disabled" : ""}>${esc(C.rascunho || "")}</textarea>
        ${this.htmlArqsNovo(N)}
        <div class="bc-bts"><button class="bc-bt bc-cl-mic${C.gravando ? " on" : ""}" data-bcclmic>${C.gravando ? "⏹ Parar" : "🎤 Falar"}</button>
          <button class="bc-bt pri" data-bcnovoconf${N.etapa === "conferindo" ? " disabled" : ""}>${N.etapa === "conferindo" ? "Conferindo se já existe…" : "Conferir e começar"}</button>
          <button class="bc-bt" data-bcnovovoltar>Voltar</button>
          <button class="bc-bt" data-bcnovomanual style="margin-left:auto" title="Abre o editor vazio; a conferência de repetido roda ao salvar">Montar à mão</button></div>
        <div class="bc-cl-nota" id="bc-cl-nota">${esc(C.nota || "")}</div>
        ${dup}
      </div></div>`;
    },
    // 14/12/2026: arquivos de apoio já na tela de entrada (vão junto para o assunto e para o Claude).
    htmlArqsNovo(N) {
      const arqs = N.arquivos || [], tam = (b) => (b >= 1048576 ? (b / 1048576).toFixed(1).replace(".", ",") + " MB" : Math.max(1, Math.round(b / 1024)) + " KB");
      return `<div class="bc-cl-arqs">${arqs.map((f, i) => `<div class="bc-cl-arq">📎 <a href="#" data-bcnvabrir="${i}" title="Abrir">${esc(f.nome)}</a><small>${esc(tam(f.tam || 0))}</small><button data-bcnvrem="${i}" title="Remover">🗑️</button></div>`).join("")}</div>
        <div class="bc-bts" style="margin:0 0 4px"><label class="bc-bt" style="cursor:pointer">📎 Subir arquivo de apoio<input type="file" data-bcnvarq multiple accept=".pdf,.png,.jpg,.jpeg,.webp,.txt,.md,.csv,.xlsx,.xls,application/pdf,image/*,text/plain" style="display:none"${N.etapa === "conferindo" ? " disabled" : ""}></label>
          <span class="bc-meta" style="align-self:center">Opcional · PDF, imagem, planilha Excel, CSV ou TXT · até 10 arquivos de 20 MB${arqs.length ? " · " + arqs.length + " arquivo(s)" : ""}</span></div>`;
    },
    htmlAssDup() {
      const R = this.assDup; if (!R || !R.assunto) return "";
      return `<div class="bc-dup igual"><h4>Não salvei: já existe um processo igual: ${esc(R.assunto.titulo)}</h4>${R.motivo ? `<p>${esc(R.motivo)}</p>` : ""}
        <div class="bc-bts"><button class="bc-bt pri" data-bcdupabrir="${esc(R.assunto.id)}">Abrir o existente</button><button class="bc-bt" data-bcdupfechar>Continuar editando</button></div></div>`;
    },
    assuntoVazio() { return { id: "", titulo: "", icone: "", contexto: "", ativo: true, etapas: [{ id: novoId("e"), tipo: "inicio", texto: "" }, { id: novoId("e"), tipo: "fim", texto: "" }] }; },
    abrirAssunto(id, rascunho) {
      const a = (this.ass.itens || []).find((x) => x.id === id); if (!a) return;
      this.assEd = JSON.parse(JSON.stringify(a)); if (!Array.isArray(this.assEd.etapas)) this.assEd.etapas = [];
      this.assOrig = { titulo: a.titulo || "", contexto: a.contexto || "" }; this.assDup = null; this.novoAss = null;
      this.cl = rascunho ? { rascunho, aberto: true } : null; this.render();
    },
    async conferirNovo() {
      const N = this.novoAss, C = this.cl || (this.cl = {});
      if (C.gravando) await this.clPararGravacao();
      if (C.transcrevendo) await C.transcrevendo;
      const arqs = N.arquivos || [];
      let texto = String(C.rascunho || "").trim();
      if (texto.length < 8 && !arqs.length) return toast("Explique o que o cliente vai pedir neste assunto ou suba um arquivo de apoio.", "warning");
      if (texto.length < 8) texto = "Monte o assunto a partir dos arquivos anexados: " + arqs.map((f) => f.nome).join(", ") + ".";
      N.etapa = "conferindo"; N.res = null; N.difAberta = false; this.render();
      let R = null;
      try { R = await this.clApi({ acao: "parecido", texto }); }
      catch (e) { toast("Não consegui conferir agora (" + (e.message || e) + "); sigo para o editor e confiro de novo ao salvar.", "warning"); }
      N.etapa = "resultado"; N.texto = texto;
      if (!R || R.veredito === "novo" || !R.assunto) return this.criarNovo(texto, null);
      N.res = R; this.render();
    },
    criarNovo(texto, dif) {
      const R = this.novoAss && this.novoAss.res;
      this.assEd = this.assuntoVazio(); this.assOrig = null; this.assDup = null;
      this.levarArquivosNovo();
      if (dif && R && R.assunto) this.assEd.diferenca = { texto: dif, de: R.assunto.id, titulo: R.assunto.titulo, por: usuario(), em: new Date().toISOString() };
      this.assEd.conferido = { veredito: R ? R.veredito : "novo", em: new Date().toISOString() };
      this.novoAss = null;
      this.cl = { rascunho: texto + (dif && R ? "\n\nDiferença em relação ao assunto existente \"" + R.assunto.titulo + "\": " + dif : ""), aberto: true };
      this.render(); this.clEnviar();
    },
    levarArquivosNovo() {
      const N = this.novoAss;
      if (N && N.pasta && (N.arquivos || []).length) { this.assEd.pasta = N.pasta; this.assEd.arquivos = N.arquivos.slice(); }
    },
    htmlAssEditor() {
      const a = this.assEd, L = a.etapas;
      ordenarPontas(L);
      if (!L.some((e) => e.id === this.etapaAtual)) { const sem = L.filter((e) => e.tipo !== "fim"); this.etapaAtual = sem.length ? sem[sem.length - 1].id : (L[0] && L[0].id); }
      const atual = this.etapaAtual;
      const opcoes = (e, k) => `<option value="">Próxima etapa</option>` + L.map((x, j) => x.id === e.id ? "" : `<option value="${esc(x.id)}"${e[k] === x.id ? " selected" : ""}>${j + 1}. ${esc(ETAPAS[x.tipo].nome)}${x.texto ? ": " + esc(String(x.texto).slice(0, 30)) : ""}</option>`).join("");
      return `<div class="bc-ass-grid">
        <div>
          ${this.htmlAssDup()}${a.diferenca ? `<div class="bc-meta" style="margin:0 0 8px">↔️ Criado como diferente de “${esc(a.diferenca.titulo)}”: ${esc(a.diferenca.texto)}</div>` : ""}
          <div class="bc-card">
            <div style="display:grid;grid-template-columns:90px 1fr;gap:10px">
              <label class="bc-campo">Ícone<input data-bcassf="icone" maxlength="4" value="${esc(a.icone || "")}" placeholder="📄"></label>
              <label class="bc-campo">Nome do assunto (o botão no chat)<input data-bcassf="titulo" maxlength="60" value="${esc(a.titulo || "")}" placeholder="Ex.: Certidão negativa de débitos"></label>
            </div>
            <label class="bc-campo">Contexto: explique como se estivesse treinando uma pessoa nova<textarea data-bcassf="contexto" rows="7" maxlength="3000" placeholder="O que é este assunto, quando o cliente pede, regras, prazos, o que pode e o que não pode prometer, para onde encaminhar...">${esc(a.contexto || "")}</textarea></label>
          </div>
          ${this.htmlClaude()}
          <div class="bc-card">
            <h4 style="margin:0 0 4px;color:#14532d">Fluxo (etapas)</h4>
            <div class="bc-meta">O Início fica sempre em primeiro e o Fim sempre no final. Clique numa etapa para adicionar a próxima logo abaixo dela. Na Decisão, escolha para onde vai o Sim e o Não.</div>
            <div style="height:8px"></div>
            ${L.map((e, i) => `<div class="bc-etapa${e.id === atual ? " atual" : ""}" data-bcetapa="${esc(e.id)}">
              <span class="n">${i + 1}</span>
              <div style="display:grid;gap:6px">
                <div class="lin"><select data-bcetf="tipo"${e.tipo === "inicio" ? ' disabled title="O Início é sempre a primeira etapa"' : ""}>${Object.entries(ETAPAS).filter(([k]) => k !== "inicio" || e.tipo === "inicio").map(([k, v]) => `<option value="${k}"${e.tipo === k ? " selected" : ""}>${v.ic} ${esc(v.nome)}</option>`).join("")}</select></div>
                ${e.tipo === "doc_gerado" ? `<label class="bc-meta">Documento da Gestão de documentos<select data-bcetf="doc"><option value="">Escolha o documento</option>${DOCS_GESTAO.map((d) => `<option${docDaEtapa(e) === d ? " selected" : ""}>${esc(d)}</option>`).join("")}</select></label>
                <input data-bcetf="obs" maxlength="200" value="${esc(e.obs || "")}" placeholder="Observação (opcional). Ex.: enviado por e-mail em até 5 dias úteis">
                ${(() => { const x = entregaDe(e), bot = DOCS_BOT.indexOf(docDaEtapa(e)) >= 0, d = bot ? "" : " disabled";
                  return `<div class="bc-ent${bot ? "" : " off"}"><div class="bc-meta"><b>Como o assistente entrega</b>${bot ? "" : " · a equipe gera este documento; o assistente abre o pedido"}</div>
                  <label><input type="checkbox" data-bcent="clicksign"${x.clicksign ? " checked" : ""}${d}> ✍️ Enviar para assinatura (Clicksign) <span class="bc-meta">o cliente recebe o termo no e-mail e assina pelo celular</span></label>
                  <label${x.clicksign ? "" : ' class="apagado"'}><input type="checkbox" data-bcent="salvarUnidade"${x.salvarUnidade ? " checked" : ""}${bot && x.clicksign ? "" : " disabled"}> 📎 Salvar o assinado no anexo da unidade <span class="bc-meta">no Sienge, com a tag do documento</span></label>
                  <label><input type="checkbox" data-bcent="conferir"${x.conferir ? " checked" : ""}${d}> 👤 Precisa de validação humana <span class="bc-meta">vai para Relacionamento › Pedidos do app; só segue depois do OK</span></label></div>`; })()}`
                : e.tipo === "doc_entrada" ? `<div class="bc-meta">Quais documentos o cliente envia nesta etapa?</div>
                <div class="bc-rec">${DOCS_CLIENTE.map((d) => `<label class="bc-rec-op${recebeDaEtapa(e).indexOf(d) >= 0 ? " on" : ""}"><input type="checkbox" data-bcrec="${esc(d)}"${recebeDaEtapa(e).indexOf(d) >= 0 ? " checked" : ""}> ${esc(d)}</label>`).join("")}</div>
                <input data-bcetf="outro" maxlength="120" value="${esc(e.outro || "")}" placeholder="Outro documento (opcional). Ex.: Laudo do engenheiro">
                <input data-bcetf="obs" maxlength="200" value="${esc(e.obs || "")}" placeholder="Observação (opcional). Ex.: foto legível, frente e verso">`
                : `<input data-bcetf="texto" maxlength="300" value="${esc(e.texto || "")}" placeholder="${esc(ETAPAS[e.tipo].dica)}">`}
                ${e.tipo === "decisao" ? `<div class="lin"><label class="bc-meta">Se SIM, vai para<select data-bcetf="sim">${opcoes(e, "sim")}</select></label><label class="bc-meta">Se NÃO, vai para<select data-bcetf="nao">${opcoes(e, "nao")}</select></label></div>` : ""}
                ${e.tipo !== "decisao" && e.tipo !== "fim" ? `<div class="lin"><label class="bc-meta">Depois, vai para<select data-bcetf="prox">${opcoes(e, "prox")}</select></label></div>` : ""}
                ${e.tipo !== "inicio" && e.tipo !== "fim" ? `<div class="prazo bc-meta">⏱ Tempo para processar<input type="number" min="0" max="999" step="1" data-bcetf="prazo_n" value="${e.prazo && Number(e.prazo.n) > 0 ? esc(e.prazo.n) : ""}" placeholder="—"><select data-bcetf="prazo_un">${Object.entries(UN_PRAZO).map(([k, v]) => `<option value="${k}"${((e.prazo && e.prazo.un) || "du") === k ? " selected" : ""}>${v[1]}</option>`).join("")}</select></div>` : ""}
              </div>
              <div style="display:grid;gap:4px"><button class="mini" data-bcetmov="-1" title="Subir"${!(i > 0 && e.tipo !== "inicio" && L[i - 1].tipo !== "inicio" && (e.tipo !== "fim" || L[i - 1].tipo === "fim")) ? " disabled" : ""}>↑</button><button class="mini" data-bcetmov="1" title="Descer"${!(i < L.length - 1 && e.tipo !== "inicio" && (L[i + 1].tipo !== "fim" || e.tipo === "fim")) ? " disabled" : ""}>↓</button><button class="mini" data-bcetrem title="${e.tipo === "inicio" ? "O Início não sai do fluxo" : "Remover"}" style="color:#b91c1c"${e.tipo === "inicio" ? " disabled" : ""}><span class="ico-lixeira" aria-hidden="true"></span></button></div>
              ${e.tipo !== "fim" ? `<div class="bc-addbar">
                <details class="bc-menu"><summary class="bc-bt add">+ Próxima etapa ▾</summary><div>${["passo", "campo", "fim"].map((k) => `<button data-bcassadd="${k}">${ETAPAS[k].ic} ${esc(ETAPAS[k].nome)}</button>`).join("")}</div></details>
                <details class="bc-menu"><summary class="bc-bt add">+ Documento ▾</summary><div>${["doc_entrada", "doc_gerado"].map((k) => `<button data-bcassadd="${k}">${ETAPAS[k].ic} ${esc(ETAPAS[k].nome)}</button>`).join("")}</div></details>
                <button class="bc-bt add" data-bcassadd="decisao">◆ + Decisão</button>
              </div>` : ""}
            </div>`).join("")}
          </div>
          <div class="bc-bts"><button class="bc-bt pri" data-bcasssalvar>Salvar assunto</button><button class="bc-bt" data-bcasscancelar>Cancelar</button>
            <label class="bc-meta" style="display:flex;gap:6px;align-items:center;margin-left:auto"><input type="checkbox" data-bcassf="ativo"${a.ativo === false ? "" : " checked"}> Ativo (aparece no chat)</label></div>
        </div>
        <div class="bc-fx"><div id="bc-tst-box">${this.htmlTesteAssunto()}</div>${this.htmlBarraTeste()}<h5>Desenho do fluxo</h5><div id="bc-fx-desenho">${this.htmlFluxo(L)}</div></div>
      </div>`;
    },
    /* 12/12/2026: Montar com o Claude. Arquivos de apoio (PDF, imagem, TXT) em arquivos/base-conhecimento/<pasta>/,
       conversa por texto ou áudio com a rota /api/bc-montar. A proposta entra no rascunho do editor (com Desfazer);
       só vai para o assistente do cliente quando a pessoa clica em Salvar assunto. */
    htmlClaude() {
      const a = this.assEd, C = this.cl || (this.cl = { aberto: false });
      const arqs = Array.isArray(a.arquivos) ? a.arquivos : [];
      const msgs = (a.montagem && Array.isArray(a.montagem.msgs)) ? a.montagem.msgs : [];
      const tam = (n) => n >= 1048576 ? (n / 1048576).toFixed(1).replace(".", ",") + " MB" : Math.max(1, Math.round(n / 1024)) + " KB";
      const ultima = msgs[msgs.length - 1];
      const perg = ultima && ultima.de === "claude" && Array.isArray(ultima.perguntas) && ultima.perguntas.length && !C.enviando
        ? `<div class="bc-cl-perg">${ultima.perguntas.map((p, i) => `<button data-bcclperg="${i}" title="Responder esta pergunta">❓ ${esc(p)}</button>`).join("")}</div>` : "";
      return `<details class="bc-card bc-cl" data-bccl${C.aberto || msgs.length ? " open" : ""}>
        <summary><b>🤖 Montar com o Claude</b> <small>suba procedimentos e manuais, explique por texto ou áudio, e ele monta o contexto e o fluxo</small></summary>
        ${C.desfazer ? `<div class="bc-cl-faixa" style="margin-top:10px"><span>✨ O Claude atualizou o assunto: ${esc(C.desfazer.resumo)}. Confira e clique em <b>Salvar assunto</b>.</span><button class="bc-bt" data-bccldesfazer>Desfazer</button></div>` : ""}
        <div class="bc-cl-arqs">${arqs.map((f, i) => `<div class="bc-cl-arq">📎 <a href="#" data-bcclabrir="${i}" title="Abrir">${esc(f.nome)}</a><small>${esc(tam(f.tam || 0))} · ${esc(String(f.por || "").split(" ")[0])}</small><button data-bcclrem="${i}" title="Remover">🗑️</button></div>`).join("")}</div>
        <div class="bc-bts" style="margin:0"><label class="bc-bt" style="cursor:pointer">📎 Subir arquivo<input type="file" data-bcclarq multiple accept=".pdf,.png,.jpg,.jpeg,.webp,.txt,.md,.csv,.xlsx,.xls,application/pdf,image/*,text/plain" style="display:none"></label>
          <span class="bc-meta" style="align-self:center">PDF, imagem, Excel, CSV ou TXT · até 10 arquivos de 20 MB${arqs.length ? " · " + arqs.length + " arquivo(s)" : ""}</span></div>
        <div class="bc-cl-conv" id="bc-cl-conv">${msgs.length ? msgs.map((m) => `<div class="bc-cl-msg ${m.de === "claude" ? "claude" : "eu"}">${esc(m.texto)}${m.de === "claude" && m.perguntas && m.perguntas.length ? "\n\n" + m.perguntas.map((p) => "❓ " + esc(p)).join("\n") : ""}</div>`).join("")
          : `<div class="bc-meta">Explique o processo como explicaria a uma pessoa nova: quando o cliente pede, o que conferir, quais documentos, prazos e como termina. O Claude monta e faz perguntas quando faltar algo.</div>`}
          ${C.enviando ? `<div class="bc-cl-msg claude">✍️ Montando…</div>` : ""}</div>
        ${perg}
        <div class="bc-cl-entrada" style="margin-top:8px">
          <textarea data-bccltxt rows="3" maxlength="12000" placeholder="Escreva aqui ou toque em 🎤 para explicar falando…">${esc(C.rascunho || "")}</textarea>
          <div class="bc-cl-bts"><button class="bc-bt bc-cl-mic${C.gravando ? " on" : ""}" data-bcclmic title="Gravar áudio">${C.gravando ? "⏹ Parar" : "🎤 Falar"}</button><button class="bc-bt pri" data-bcclenviar${C.enviando ? " disabled" : ""}>Enviar</button></div>
        </div>
        <div class="bc-cl-nota" id="bc-cl-nota">${esc(C.nota || "")}</div>
      </details>`;
    },
    clNota(t) { const C = this.cl || (this.cl = {}); C.nota = t || ""; const n = document.getElementById("bc-cl-nota"); if (n) n.textContent = C.nota; },
    async clApi(corpo) {
      if (typeof window.AppClienteCfgPodeEditar === "function" && !window.AppClienteCfgPodeEditar()) throw new Error("Seu perfil não tem Editar nas Configurações gerais do app.");
      const r = await fetch("/api/bc-montar", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.erro || ("HTTP " + r.status));
      return j;
    },
    pastaAss() { const a = this.assEd; if (!a.pasta) a.pasta = a.id || novoId("a"); return a.pasta; },
    ligarClaude(r) {
      const a = this.assEd, C = this.cl || (this.cl = {});
      const box = r.querySelector("[data-bccl]"); if (!box) return;
      // Guarda aberto/fechado na hora do clique (o render seguinte recria o painel).
      const sm = box.querySelector("summary"); if (sm) sm.addEventListener("click", () => { C.aberto = !box.open; });
      const conv = r.querySelector("#bc-cl-conv"); if (conv) conv.scrollTop = conv.scrollHeight;
      const txt = r.querySelector("[data-bccltxt]");
      if (txt) txt.oninput = () => { C.rascunho = txt.value; };
      const on = (sel, fn) => r.querySelectorAll(sel).forEach((b) => { b.onclick = (e) => { e.preventDefault(); fn(b); }; });
      on("[data-bcclenviar]", () => this.clEnviar());
      on("[data-bcclmic]", () => (C.gravando ? this.clPararGravacao() : this.clGravar()));
      on("[data-bccldesfazer]", () => {
        const d = C.desfazer; if (!d) return;
        Object.assign(a, JSON.parse(JSON.stringify(d.antes))); C.desfazer = null; this.render();
      });
      on("[data-bcclperg]", (b) => {
        const msgs = (a.montagem && a.montagem.msgs) || [], u = msgs[msgs.length - 1];
        const p = u && u.perguntas && u.perguntas[Number(b.getAttribute("data-bcclperg"))]; if (!p || !txt) return;
        txt.value = (txt.value ? txt.value + "\n" : "") + p + "\nR: "; C.rascunho = txt.value; txt.focus(); txt.setSelectionRange(txt.value.length, txt.value.length);
      });
      on("[data-bcclabrir]", async (b) => {
        const f = (a.arquivos || [])[Number(b.getAttribute("data-bcclabrir"))]; if (!f) return;
        try { const F = window.ArquivosIntegra; window.open(await F.getDownloadURL(F.ref(window.firebaseStorage, f.caminho)), "_blank"); } catch (e) { toast("Não foi possível abrir o arquivo.", "error"); }
      });
      on("[data-bcclrem]", async (b) => {
        const i = Number(b.getAttribute("data-bcclrem")), f = (a.arquivos || [])[i]; if (!f || !confirm("Remover o arquivo " + f.nome + "?")) return;
        try { const F = window.ArquivosIntegra; await F.deleteObject(F.ref(window.firebaseStorage, f.caminho)); } catch (e) { /* já não existe */ }
        a.arquivos.splice(i, 1); this.render();
      });
      const inp = r.querySelector("[data-bcclarq]");
      if (inp) inp.onchange = () => { const L = Array.from(inp.files || []); inp.value = ""; this.clSubir(L); };
    },
    // 14/12/2026: Excel vira um CSV por aba (o Claude lê CSV como texto); o resto sobe como está.
    async clExcelParaCsv(f) {
      const X = window.XLSX; if (!X) throw new Error("o leitor de planilhas não carregou; salve como CSV ou PDF");
      const wb = X.read(new Uint8Array(await f.arrayBuffer()), { type: "array" });
      const base = f.name.replace(/\.xlsx?$/i, "");
      return wb.SheetNames.map((aba) => {
        const csv = X.utils.sheet_to_csv(wb.Sheets[aba], { blankrows: false }).slice(0, 200000);
        return csv.trim() ? new File([csv], (wb.SheetNames.length > 1 ? base + " - " + aba : base) + ".csv", { type: "text/csv" }) : null;
      }).filter(Boolean);
    },
    async clSubir(L0, alvo) {
      const a = alvo || this.assEd; if (!a.arquivos) a.arquivos = [];
      if (!a.pasta) a.pasta = a.id || novoId("a");
      const F = window.ArquivosIntegra; if (!F) return toast("O armazenamento de arquivos não carregou. Atualize a página.", "error");
      const L = [];
      for (const f of L0) {
        if (/\.xlsx?$/i.test(f.name)) { try { L.push(...(await this.clExcelParaCsv(f))); } catch (e) { toast(f.name + ": " + (e.message || e), "warning"); } }
        else L.push(f);
      }
      for (const f of L) {
        if (a.arquivos.length >= 10) { toast("Use no máximo 10 arquivos por assunto.", "warning"); break; }
        if (f.size > 20 * 1024 * 1024) { toast(f.name + ": maior que 20 MB.", "warning"); continue; }
        if (!/\.(pdf|png|jpe?g|webp|txt|md|csv)$/i.test(f.name)) { toast(f.name + ": envie em PDF, imagem, planilha Excel, CSV ou TXT (Word: salve como PDF).", "warning"); continue; }
        const caminho = "base-conhecimento/" + a.pasta + "/" + Date.now().toString(36) + "-" + f.name.replace(/[^\w.\- ]+/g, "_").slice(-80);
        this.clNota("Enviando " + f.name + "…");
        try {
          const ref = F.ref(window.firebaseStorage, caminho);
          await F.uploadBytes(ref, f, { contentType: f.type || "application/octet-stream" });
          a.arquivos.push({ nome: f.name, caminho, chave: F.chave(caminho), tipo: f.type || "", tam: f.size, por: usuario(), em: new Date().toISOString() });
        } catch (e) { toast("Não foi possível enviar " + f.name + ": " + (e.message || e), "error"); }
      }
      this.clNota(""); this.render();
    },
    async clEnviar() {
      const a = this.assEd, C = this.cl;
      if (C.enviando) return;
      if (C.gravando) await this.clPararGravacao();
      if (C.transcrevendo) await C.transcrevendo;
      const texto = String(C.rascunho || "").trim();
      if (!texto) return toast("Escreva ou grave a explicação.", "warning");
      if (!a.montagem) a.montagem = { msgs: [] };
      const anteriores = a.montagem.msgs.slice();
      a.montagem.msgs.push({ de: "eu", texto, em: new Date().toISOString(), por: usuario() });
      C.rascunho = ""; C.enviando = true; C.aberto = true; this.render();
      try {
        const o = await this.clApi({ acao: "montar", assuntoId: this.pastaAss(), texto, msgs: anteriores.map((m) => ({ de: m.de, texto: m.texto })), arquivos: (a.arquivos || []).map((f) => ({ chave: f.chave, nome: f.nome, tipo: f.tipo })),
          assunto: { titulo: a.titulo, icone: a.icone, contexto: a.contexto, etapas: a.etapas } });
        let resp = o.resposta || "Pronto.";
        if (o.avisos && o.avisos.length) resp += "\n\n⚠️ " + o.avisos.join("; ");
        if (o.mudou && Array.isArray(o.etapas)) {
          const antes = JSON.parse(JSON.stringify({ titulo: a.titulo, icone: a.icone, contexto: a.contexto, etapas: a.etapas }));
          const partes = [o.etapas.length + " etapas"];
          if (o.contexto && o.contexto !== a.contexto) { a.contexto = o.contexto; partes.push("contexto reescrito"); }
          if (!String(a.titulo || "").trim() && o.titulo) { a.titulo = o.titulo; partes.push("nome sugerido"); }
          if (!String(a.icone || "").trim() && o.icone) a.icone = o.icone;
          a.etapas = o.etapas; this.etapaAtual = null;
          C.desfazer = { antes, resumo: partes.join(", ") };
        }
        a.montagem.msgs.push({ de: "claude", texto: resp, perguntas: o.perguntas || [], em: new Date().toISOString() });
        a.montagem.msgs = a.montagem.msgs.slice(-30);
      } catch (e) {
        a.montagem.msgs.pop(); C.rascunho = texto;
        toast("O Claude não respondeu: " + (e.message || e), "error");
      }
      C.enviando = false; this.render();
    },
    // Gravação: no Chrome do computador usa o reconhecimento de voz do navegador (ao vivo); sem ele, grava e
    // transcreve no servidor (Azure) em pedaços de 55 s. Até 10 minutos.
    async clGravar() {
      const C = this.cl, MAX_MS = 10 * 60 * 1000, ini = Date.now();
      const base = String(C.rascunho || "").trim(); let final = "";
      const escrever = (parcial) => { C.rascunho = [base, (final + " " + (parcial || "")).trim()].filter(Boolean).join("\n"); const t = document.querySelector("#bc-root [data-bccltxt]"); if (t) t.value = C.rascunho; };
      const relogio = () => { const s = Math.floor((Date.now() - ini) / 1000); return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); };
      const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (SR) {
        const rec = new SR(); rec.lang = "pt-BR"; rec.continuous = true; rec.interimResults = true;
        let ativo = true;
        rec.onresult = (ev) => { let parcial = ""; for (let i = ev.resultIndex; i < ev.results.length; i++) { const t = ev.results[i][0].transcript; if (ev.results[i].isFinal) final = (final + " " + t).trim(); else parcial += t; } escrever(parcial); };
        rec.onerror = (ev) => { if (ev.error === "not-allowed" || ev.error === "service-not-allowed") { ativo = false; toast("Permita o uso do microfone para o Integra no navegador.", "warning"); this.clPararGravacao(); } };
        rec.onend = () => { if (ativo && C.gravando) { try { rec.start(); } catch (e) { /* já reiniciou */ } } };
        try { rec.start(); } catch (e) { return toast("Não foi possível usar o microfone.", "error"); }
        const tick = setInterval(() => { this.clNota("🔴 Gravando " + relogio() + " · fale normalmente; o texto aparece no campo. Toque em ⏹ para terminar."); if (Date.now() - ini > MAX_MS) this.clPararGravacao(); }, 500);
        C.gravando = { parar: async () => { ativo = false; clearInterval(tick); try { rec.stop(); } catch (e) {} escrever(""); } };
        this.render(); return;
      }
      let stream;
      try { stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } }); }
      catch (e) { return toast("Permita o uso do microfone para o Integra no navegador.", "warning"); }
      const AC = window.AudioContext || window.webkitAudioContext, ctx = new AC();
      const fonte = ctx.createMediaStreamSource(stream), proc = ctx.createScriptProcessor(4096, 1, 1);
      let pedacos = [], amostras = 0, n = 0, feitos = 0;
      const textos = [];
      let fila = Promise.resolve();
      const mandar = (lista, taxa) => {
        const i = n++; const wav = paraWav(lista, taxa);
        fila = fila.then(async () => {
          try { const o = await this.clApi({ acao: "transcrever", audio: "data:audio/wav;base64," + base64(wav) }); textos[i] = o.texto || ""; }
          catch (e) { textos[i] = ""; toast("Um trecho do áudio não foi transcrito: " + (e.message || e), "warning"); }
          feitos++; final = textos.filter(Boolean).join(" "); escrever("");
        });
        C.transcrevendo = fila;
      };
      proc.onaudioprocess = (ev) => {
        pedacos.push(new Float32Array(ev.inputBuffer.getChannelData(0))); amostras += ev.inputBuffer.length;
        if (amostras >= ctx.sampleRate * 55) { mandar(pedacos, ctx.sampleRate); pedacos = []; amostras = 0; }
      };
      fonte.connect(proc); proc.connect(ctx.destination);
      const tick = setInterval(() => { this.clNota("🔴 Gravando " + relogio() + (n > feitos ? " · transcrevendo " + (feitos + 1) + " de " + n + "…" : "") + " · toque em ⏹ para terminar."); if (Date.now() - ini > MAX_MS) this.clPararGravacao(); }, 500);
      C.gravando = { parar: async () => {
        clearInterval(tick);
        try { proc.disconnect(); fonte.disconnect(); } catch (e) {}
        stream.getTracks().forEach((t) => t.stop());
        const taxa = ctx.sampleRate; ctx.close().catch(() => {});
        if (amostras > taxa * 0.7) mandar(pedacos, taxa);
        this.clNota("Transcrevendo o áudio…");
        await fila; C.transcrevendo = null; this.clNota(final ? "Confira o texto e toque em Enviar." : "Não entendi o áudio. Tente falar mais perto do microfone.");
      } };
      this.render();
    },
    async clPararGravacao() {
      const C = this.cl, g = C.gravando; if (!g) return;
      C.gravando = null; this.render();
      await g.parar();
      if (!C.nota || /Gravando/.test(C.nota)) this.clNota("Confira o texto e toque em Enviar.");
    },
    redesenharFluxo() { const d = document.getElementById("bc-fx-desenho"); if (d && this.assEd) { d.innerHTML = this.htmlFluxo(this.assEd.etapas); this.desenharSetas(); } },
    marcarAtual(id) {
      this.etapaAtual = id;
      document.querySelectorAll("#bc-root [data-bcetapa]").forEach((x) => x.classList.toggle("atual", x.getAttribute("data-bcetapa") === id));
      document.querySelectorAll("#bc-root [data-bcfxir]").forEach((x) => x.classList.toggle("on", x.getAttribute("data-bcfxir") === id));
    },
    ligarAssuntos(r) {
      const on = (sel, fn) => r.querySelectorAll(sel).forEach((b) => { b.onclick = (e) => { e.preventDefault(); fn(b); }; });
      on("[data-bcassnovo]", () => { this.novoAss = { etapa: "escrever" }; this.cl = { rascunho: "" }; this.render(); setTimeout(() => { const t = document.querySelector("#bc-root [data-bccltxt]"); if (t) t.focus(); }, 50); });
      on("[data-bcasseditar]", (b) => this.abrirAssunto(b.getAttribute("data-bcasseditar")));
      const busca = r.querySelector("[data-bcassbusca]");
      if (busca) busca.oninput = () => { this.assEnt.busca = busca.value; const box = r.querySelector("#bc-ass-res"); if (box) { box.innerHTML = this.htmlAssBusca(); box.querySelectorAll("[data-bcasseditar]").forEach((x) => { x.onclick = (e) => { e.preventDefault(); this.abrirAssunto(x.getAttribute("data-bcasseditar")); }; }); } };
      on("[data-bcassfil]", (b) => { this.assEnt.filtro = b.getAttribute("data-bcassfil"); this.render(); });
      const todos = r.querySelector(".bc-todos"); if (todos) todos.addEventListener("toggle", () => { this.assEnt.todos = todos.open; });
      if (this.novoAss) {
        const C = this.cl || (this.cl = {}), txt = r.querySelector("[data-bccltxt]");
        if (txt) txt.oninput = () => { C.rascunho = txt.value; };
        on("[data-bcclmic]", () => (C.gravando ? this.clPararGravacao() : this.clGravar()));
        on("[data-bcnovoconf]", () => this.conferirNovo());
        on("[data-bcnovovoltar]", () => { if (C.gravando) this.clPararGravacao(); this.novoAss = null; this.cl = null; this.render(); });
        on("[data-bcnovomanual]", () => { if (C.gravando) this.clPararGravacao(); const t = String(C.rascunho || "").trim(); this.assEd = this.assuntoVazio(); this.levarArquivosNovo(); this.novoAss = null; this.assOrig = null; this.assDup = null; this.cl = t || (this.assEd.arquivos || []).length ? { rascunho: t, aberto: true } : null; this.render(); });
        const N0 = this.novoAss;
        on("[data-bcnvabrir]", async (b) => {
          const f = (N0.arquivos || [])[Number(b.getAttribute("data-bcnvabrir"))]; if (!f) return;
          try { const F = window.ArquivosIntegra; window.open(await F.getDownloadURL(F.ref(window.firebaseStorage, f.caminho)), "_blank"); } catch (e) { toast("Não foi possível abrir o arquivo.", "error"); }
        });
        on("[data-bcnvrem]", async (b) => {
          const i = Number(b.getAttribute("data-bcnvrem")), f = (N0.arquivos || [])[i]; if (!f || !confirm("Remover o arquivo " + f.nome + "?")) return;
          try { const F = window.ArquivosIntegra; await F.deleteObject(F.ref(window.firebaseStorage, f.caminho)); } catch (e) { /* já não existe */ }
          N0.arquivos.splice(i, 1); this.render();
        });
        const nvi = r.querySelector("[data-bcnvarq]");
        if (nvi) nvi.onchange = () => { const L = Array.from(nvi.files || []); nvi.value = ""; if (!N0.pasta) N0.pasta = novoId("a"); this.clSubir(L, N0); };
        const R = this.novoAss.res;
        on("[data-bcnovoabrir]", () => R && this.abrirAssunto(R.assunto.id));
        on("[data-bcnovoacres]", () => R && this.abrirAssunto(R.assunto.id, this.novoAss.texto));
        on("[data-bcnovodifabrir]", () => { this.novoAss.difAberta = true; this.render(); setTimeout(() => { const t = document.querySelector("#bc-root [data-bcnovodif]"); if (t) t.focus(); }, 50); });
        const dif = r.querySelector("[data-bcnovodif]"); if (dif) dif.oninput = () => { this.novoAss.dif = dif.value; };
        on("[data-bcnovocriar]", () => { const d = String(this.novoAss.dif || "").trim(); if (d.length < 20) return toast("Explique a diferença em pelo menos 20 letras.", "warning"); this.criarNovo(this.novoAss.texto, d); });
      }
      on("[data-bcdupabrir]", (b) => { if (this.assDup && confirm("Sair deste rascunho e abrir o assunto existente? O que não foi salvo aqui se perde.")) this.abrirAssunto(b.getAttribute("data-bcdupabrir")); });
      on("[data-bcdupfechar]", () => { this.assDup = null; this.render(); });
      on("[data-bcassativo]", (b) => this.alterarAss(b.getAttribute("data-bcassativo"), (x) => { x.ativo = x.ativo === false; }));
      on("[data-bcassremover]", (b) => { if (confirm("Remover este assunto? Ele sai do chat do cliente.")) this.alterarAss(b.getAttribute("data-bcassremover"), null); });
      if (!this.assEd) return;
      const a = this.assEd;
      r.querySelectorAll("[data-bcassf]").forEach((el) => {
        const k = el.getAttribute("data-bcassf");
        el.oninput = el.onchange = () => { a[k] = el.type === "checkbox" ? el.checked : el.value; this.agendarTeste(); };
      });
      const etapaDe = (el) => { const box = el.closest("[data-bcetapa]"); return box ? a.etapas.find((x) => x.id === box.getAttribute("data-bcetapa")) : null; };
      r.querySelectorAll("[data-bcetf]").forEach((el) => {
        const k = el.getAttribute("data-bcetf");
        if (k === "texto") el.oninput = () => { const e = etapaDe(el); if (e) { e.texto = el.value; this.redesenharFluxo(); } };
        else if (k === "obs") el.oninput = () => { const e = etapaDe(el); if (e) { e.obs = el.value; this.redesenharFluxo(); } };
        else if (k === "outro") el.oninput = () => { const e = etapaDe(el); if (e) { e.outro = el.value; e.recebe = recebeDaEtapa(e); e.texto = textoRecebe(e); this.redesenharFluxo(); } };
        else if (k === "doc") el.onchange = () => { const e = etapaDe(el); if (!e) return; e.doc = el.value; e.texto = el.value; if (DOCS_BOT.indexOf(e.doc) < 0) delete e.entrega; this.render(); };
        else if (k === "prazo_n" || k === "prazo_un") el.oninput = el.onchange = () => {
          const e = etapaDe(el); if (!e) return; const box = el.closest(".prazo");
          const n = Number(box.querySelector('[data-bcetf="prazo_n"]').value), un = box.querySelector('[data-bcetf="prazo_un"]').value;
          if (n > 0) e.prazo = { n: Math.min(999, Math.round(n * 10) / 10), un }; else delete e.prazo;
          this.redesenharFluxo();
        };
        else el.onchange = () => {
          const e = etapaDe(el); if (!e) return; e[k] = el.value; if (!e[k]) delete e[k];
          if (k === "tipo") { if (e.tipo !== "decisao") { delete e.sim; delete e.nao; } if (e.tipo === "decisao" || e.tipo === "fim") delete e.prox; if (e.tipo === "inicio" || e.tipo === "fim") delete e.prazo; if (e.tipo === "doc_gerado") { e.doc = docDaEtapa(e); if (e.doc) e.texto = e.doc; } }
          if (k === "tipo" && e.tipo === "doc_entrada") { e.recebe = recebeDaEtapa(e); }
          if (k === "tipo" && e.tipo === "fim" && a.etapas.slice(a.etapas.indexOf(e) + 1).some((x) => x.tipo !== "fim")) toast("O Fim vai para o final do fluxo.", "info");
          k === "tipo" ? this.render() : this.redesenharFluxo();
        };
      });
      r.querySelectorAll("[data-bcent]").forEach((el) => { el.onchange = () => {
        const e = etapaDe(el); if (!e) return; const x = entregaDe(e); x[el.getAttribute("data-bcent")] = el.checked;
        if (!x.clicksign) x.salvarUnidade = false;
        if (x.clicksign || x.conferir) e.entrega = { clicksign: x.clicksign, salvarUnidade: x.clicksign && x.salvarUnidade, conferir: x.conferir }; else delete e.entrega;
        this.render();
      }; });
      r.querySelectorAll("[data-bcrec]").forEach((el) => { el.onchange = () => {
        const e = etapaDe(el); if (!e) return; const d = el.getAttribute("data-bcrec"), atual = recebeDaEtapa(e);
        e.recebe = el.checked ? DOCS_CLIENTE.filter((x) => x === d || atual.indexOf(x) >= 0) : atual.filter((x) => x !== d);
        e.texto = textoRecebe(e); el.closest(".bc-rec-op").classList.toggle("on", el.checked); this.redesenharFluxo(); this.agendarTeste();
      }; });
      r.querySelectorAll("[data-bcetapa]").forEach((box) => { box.addEventListener("focusin", () => this.marcarAtual(box.getAttribute("data-bcetapa"))); box.addEventListener("mousedown", () => this.marcarAtual(box.getAttribute("data-bcetapa"))); });
      const desenho = r.querySelector("#bc-fx-desenho");
      // mousedown: se um campo estava em edição, o change dele redesenha o fluxo antes do click (o nó clicado some).
      if (desenho) desenho.onmousedown = (ev) => {
        const it = ev.target.closest("[data-bcfxir]"); if (!it) return;
        if (this.testando) { this.testando.mel = it.getAttribute("data-bcfxir"); this.pintarBarraTeste(); return; }
        const id = it.getAttribute("data-bcfxir"), box = r.querySelector(`[data-bcetapa="${CSS_ESC(id)}"]`); if (!box) return;
        this.marcarAtual(id);
        box.scrollIntoView({ behavior: "smooth", block: "center" });
        box.classList.add("alvo"); setTimeout(() => box.classList.remove("alvo"), 1500);
        const inp = box.querySelector('[data-bcetf="texto"]'); if (inp) setTimeout(() => inp.focus({ preventScroll: true }), 350);
      };
      this.ligarClaude(r);
      requestAnimationFrame(() => this.desenharSetas());
      if (this.testando) this.pintarBarraTeste(true);
      this.pintarTeste(); this.agendarTeste();
      r.querySelectorAll("[data-bcetf]").forEach((el) => { el.addEventListener("input", () => this.agendarTeste()); el.addEventListener("change", () => this.agendarTeste()); });
      if (!this._resizeFx) { this._resizeFx = true; window.addEventListener("resize", () => { if (this.assEd) this.desenharSetas(); }); }
      on("[data-bcassadd]", (b) => {
        if (a.etapas.length >= 30) return toast("Use no máximo 30 etapas: o fluxo precisa ser simples.", "warning");
        const tipo = b.getAttribute("data-bcassadd"), nova = { id: novoId("e"), tipo, texto: "" };
        // Entra logo depois da etapa em que a pessoa está.
        const box = b.closest("[data-bcetapa]"), ref = box ? a.etapas.find((x) => x.id === box.getAttribute("data-bcetapa")) : null;
        const i = ref ? a.etapas.indexOf(ref) : -1;
        if (i >= 0) a.etapas.splice(i + 1, 0, nova);
        else { const ult = a.etapas[a.etapas.length - 1]; if (ult && ult.tipo === "fim" && tipo !== "fim") a.etapas.splice(a.etapas.length - 1, 0, nova); else a.etapas.push(nova); }
        this.etapaAtual = nova.id;
        this.render();
        setTimeout(() => { const i = document.querySelector(`[data-bcetapa="${nova.id}"] [data-bcetf="texto"]`); if (i) i.focus(); }, 30);
      });
      on("[data-bcetmov]", (b) => { const e = etapaDe(b), i = a.etapas.indexOf(e), j = i + Number(b.getAttribute("data-bcetmov")); if (i < 0 || j < 0 || j >= a.etapas.length) return; const o = a.etapas[j]; if (e.tipo === "inicio" || o.tipo === "inicio" || (e.tipo === "fim") !== (o.tipo === "fim")) return; [a.etapas[i], a.etapas[j]] = [o, e]; this.render(); });
      on("[data-bcetrem]", (b) => { const e = etapaDe(b); if (!e || e.tipo === "inicio") return; a.etapas = a.etapas.filter((x) => x !== e); a.etapas.forEach((x) => { if (x.sim === e.id) delete x.sim; if (x.nao === e.id) delete x.nao; if (x.prox === e.id) delete x.prox; }); this.render(); });
      on("[data-bcasscancelar]", () => { if (this.cl && this.cl.gravando) this.clPararGravacao(); this.assEd = null; this.cl = null; this.assDup = null; this.assOrig = null; this.etapaAtual = null; this.render(); });
      on("[data-bcasssalvar]", (b) => this.salvarAss(b));
    },
    async gravarAss(itens) {
      // 16/12/2026: sem "Editar" nas Configurações gerais do app, não grava.
      if (typeof window.AppClienteCfgPodeEditar === "function" && !window.AppClienteCfgPodeEditar()) throw new Error("Seu perfil não tem Editar nas Configurações gerais do app.");
      const novo = { itens, por: usuario(), em: new Date().toISOString() };
      await DadosNucleo.gravarSetting(CHAVE_ASS, novo);
      this.ass = novo;
    },
    async salvarAss(b) {
      const a = this.assEd;
      a.titulo = String(a.titulo || "").trim(); a.icone = String(a.icone || "").trim(); a.contexto = String(a.contexto || "").trim();
      a.etapas = a.etapas.map((e) => { const x = Object.assign({}, e, { texto: String(e.texto || "").trim() }); if (x.tipo === "doc_gerado") { x.doc = docDaEtapa(x); if (x.doc) x.texto = x.doc; x.obs = String(x.obs || "").trim(); const en = entregaDe(x); if (DOCS_BOT.indexOf(x.doc) >= 0 && (en.clicksign || en.conferir)) x.entrega = en; else delete x.entrega; } else delete x.entrega; if (x.tipo === "doc_entrada") { x.recebe = recebeDaEtapa(x); x.outro = String(x.outro || "").trim(); x.obs = String(x.obs || "").trim(); x.texto = textoRecebe(x); } return x; });
      ordenarPontas(a.etapas);
      if (a.etapas[0] && a.etapas[0].tipo !== "inicio") return toast("O fluxo precisa começar no Início.", "warning");
      if (!a.etapas.some((e) => e.tipo === "fim")) return toast("O fluxo precisa terminar no Fim.", "warning");
      if (a.etapas.some((e) => e.tipo === "doc_entrada" && !e.texto)) return toast("Na etapa Documento recebido, marque quais documentos o cliente envia.", "warning");
      if (a.etapas.some((e) => e.tipo === "doc_gerado" && !e.doc)) return toast("Na etapa Documento gerado, escolha o documento da Gestão de documentos.", "warning");
      if (a.titulo.length < 3) return toast("Dê um nome ao assunto (é o botão que aparece no chat).", "warning");
      if (a.contexto.length < 20) return toast("Escreva o contexto: explique o assunto como se treinasse uma pessoa nova.", "warning");
      if (a.etapas.some((e) => e.tipo !== "inicio" && e.tipo !== "fim" && !e.texto)) return toast("Escreva o texto de cada etapa (ou remova as vazias).", "warning");
      const outros = (this.ass.itens || []).filter((x) => x.id !== a.id);
      if (outros.some((x) => String(x.titulo || "").trim().toLowerCase() === a.titulo.toLowerCase())) return toast("Já existe um assunto com esse nome.", "warning");
      if (!a.id && outros.length >= 20) return toast("Use no máximo 20 assuntos.", "warning");
      // 13/12/2026 (Z75): assunto novo, ou com nome/contexto bem mudados, passa de novo pela conferência de repetido.
      const O = this.assOrig;
      if (!a.id || !O || mudouMuito(O.titulo + " " + O.contexto, a.titulo + " " + a.contexto)) {
        b.disabled = true; const t0 = b.textContent; b.textContent = "Conferindo se já existe…";
        let R = null;
        try { R = await this.clApi({ acao: "parecido", titulo: a.titulo, contexto: a.contexto, texto: a.etapas.map((e) => e.texto).filter(Boolean).join(" · "), etapas: a.etapas.map((e) => ({ texto: e.texto })), ignorarId: a.id || "" }); }
        catch (e) { toast("Não consegui conferir se o assunto se repete (" + (e.message || e) + "); salvando assim mesmo.", "warning"); }
        b.disabled = false; b.textContent = t0;
        if (R && R.veredito === "igual" && R.assunto) { this.assDup = R; this.render(); window.scrollTo({ top: 0, behavior: "smooth" }); return toast("Já existe um processo igual: " + R.assunto.titulo + ". Não salvei.", "warning"); }
        this.assDup = null;
      }
      const item = Object.assign({}, a, { id: a.id || novoId("a"), por: usuario(), em: new Date().toISOString(), ordem: a.ordem != null ? a.ordem : outros.length });
      const itens = a.id ? (this.ass.itens || []).map((x) => (x.id === a.id ? item : x)) : outros.concat(item);
      b.disabled = true;
      try { await this.gravarAss(itens); this.assEd = null; this.cl = null; this.assOrig = null; this.assDup = null; this.render(); toast("Assunto salvo. Aparece no chat e o assistente segue em até 5 minutos."); }
      catch (e) { b.disabled = false; toast("Não foi possível salvar: " + (e.message || e), "error"); }
    },
    async alterarAss(id, fn) {
      let itens = (this.ass.itens || []).map((x) => Object.assign({}, x));
      if (fn) { const x = itens.find((i) => i.id === id); if (!x) return; fn(x); x.por = usuario(); x.em = new Date().toISOString(); }
      else itens = itens.filter((i) => i.id !== id);
      try { await this.gravarAss(itens); this.render(); } catch (e) { toast("Não foi possível salvar: " + (e.message || e), "error"); }
    },

    htmlMonitor() {
      const papel = this.monPapel || { admin: ehAdmin(), areas: [] };
      const AREA = { cobranca: "Cobrança", relacionamento: "Relacionamento", outros: "Outras áreas", sem_area: "Sem área" };
      const areaDe = (x) => x.area || "sem_area";
      const TODAS = this.monitor;
      const L = this.filtroArea === "todas" ? TODAS : TODAS.filter((x) => areaDe(x) === this.filtroArea);
      const semAt = (x) => x.atendimento === "sem_atendimento";
      const irritado = (x) => (x.irritacao || 0) >= 2 || x.sentimento === "irritado";
      const sem = L.filter((x) => (x.sem_resposta || semAt(x)) && !x.tratado), irr = L.filter((x) => irritado(x) && !x.tratado);
      const crit = L.filter((x) => x.auditoria === "critico" && !x.tratado), cont = L.filter((x) => x.sentimento === "contente");
      const F = { sem, irritados: irr, criticos: crit, contentes: cont, notacli: L.filter((x) => x.nota_cliente != null) };
      const peso = (x) => (x.auditoria === "critico" ? 2 : 0) + (semAt(x) ? 1 : 0);
      const lista = (F[this.filtroMon] || L).slice().sort((a, b) =>
        (a.tratado - b.tratado) || (b.irritacao - a.irritacao) || (peso(b) - peso(a)) || (b.sem_resposta - a.sem_resposta) || String(b.ultima_msg_em).localeCompare(String(a.ultima_msg_em)));
      const SENT = { contente: "😊 Contente", neutro: "😐 Neutro", insatisfeito: "😕 Insatisfeito", irritado: "😠 Irritado" };
      const AUD = { saudavel: ["✅ Atendimento saudável", "#15803d"], atencao: ["⚠️ Atenção no atendimento", "#b45309"], critico: ["🚨 Atendimento crítico", "#b91c1c"] };
      const CAT = { financeiro: "Financeiro", boleto: "Boleto", quitacao: "Quitação", contrato: "Contrato", obra: "Obra", escritura: "Escritura", distrato: "Distrato", juridico: "Jurídico", venda: "Venda", outros: "Outros" };
      const u = this.ultima;
      const NIVEL = ["Calmo", "Incomodado", "Irritado", "Muito irritado"];
      const espera = (m) => m >= 60 ? Math.floor(m / 60) + "h" + String(m % 60).padStart(2, "0") : m + " min";
      const num = (v) => v == null ? "—" : Number(v).toFixed(1).replace(".", ",");
      // Nota do cliente em 0 a 10 (escala 1 a 5 vira x2) para a média.
      const nc10 = (x) => x.nota_cliente == null ? null : Number(x.nota_cliente) * ((x.nota_cliente_escala || 5) === 5 ? 2 : 1);
      const media = (arr, f) => { const v = arr.map(f).filter((n) => n != null && Number.isFinite(Number(n))).map(Number); return v.length ? v.reduce((t, n) => t + n, 0) / v.length : null; };
      const corNota = (n) => n == null ? "#64748b" : n >= 7 ? "#15803d" : n >= 5 ? "#b45309" : "#b91c1c";
      const areasVis = papel.admin ? ["cobranca", "relacionamento", "sem_area", "outros"].filter((a) => a !== "outros" || TODAS.some((x) => areaDe(x) === a)) : papel.areas;
      const tabela = (titulo, grupos) => grupos.length ? `<div class="bc-card"><b>${titulo}</b><div style="overflow:auto"><table class="bc-tab"><thead><tr><th></th><th>Conversas</th><th>Sem resposta</th><th>Irritados</th><th>Críticos</th><th>Nota do atendimento (IA)</th><th>Nota do cliente</th></tr></thead><tbody>
          ${grupos.map(([nome, g]) => { const nIa = media(g, (x) => x.nota_atendimento), nCli = media(g, nc10); return `<tr><td>${nome}</td><td>${g.length}</td><td>${g.filter((x) => x.sem_resposta || semAt(x)).length}</td><td>${g.filter(irritado).length}</td><td>${g.filter((x) => x.auditoria === "critico").length}</td><td style="color:${corNota(nIa)};font-weight:700">${num(nIa)}</td><td style="color:${corNota(nCli)};font-weight:700">${num(nCli)}${nCli != null ? ` <span class="bc-meta">(${g.filter((x) => x.nota_cliente != null).length})</span>` : ""}</td></tr>`; }).join("")}
        </tbody></table></div></div>` : "";
      const porArea = papel.admin && this.filtroArea === "todas" ? areasVis.map((a) => [AREA[a], TODAS.filter((x) => areaDe(x) === a)]).filter(([, g]) => g.length) : [];
      const atend = {}; L.forEach((x) => { const k = x.responsavel || "(sem atendente)"; (atend[k] = atend[k] || []).push(x); });
      const porAtend = Object.keys(atend).sort((a, b) => atend[b].length - atend[a].length).map((k) => [esc(k) + (atend[k][0].area && this.filtroArea === "todas" ? ` <span class="bc-meta">${AREA[areaDe(atend[k][0])]}</span>` : ""), atend[k]]);
      const ex = this.monExtra || {};
      const nIaGeral = media(L, (x) => x.nota_atendimento), nCliGeral = media(L, nc10);
      const soSemTexto = L.length > 0 && L.every((x) => x.atendimento === "sem_texto");
      const kIa = (n) => (soSemTexto ? "—" : n);
      return `<p class="bc-aviso">Conversas de hoje no Dommus Conecta, lidas pela IA (Claude) a cada 2 horas no horário comercial (8h às 18h, segunda a sábado). Sem resposta = a última mensagem é do cliente há mais de 30 minutos; sem atendimento = a empresa ainda não respondeu nada na conversa. A auditoria e a nota do atendimento (0 a 10) avaliam a equipe (pergunta ignorada, informação financeira duvidosa, resposta mecânica, demora), separadas do humor do cliente. A nota do cliente vem da pesquisa de satisfação do Conecta, quando o cliente responde. A área vem do perfil do atendente no cadastro do Integra. ${papel.admin ? "Você vê todas as áreas." : "Você vê a área: " + papel.areas.map((a) => AREA[a]).join(" e ") + "."}
          ${u && u.erro ? `<br><b style="color:#b91c1c">⚠ A última leitura falhou (${esc(dataHora(u.em))}): ${esc(u.erro)}</b>` : ""}${u && !u.erro ? `<br>Última rodada: <b>${esc(dataHora(u.em))}</b> · ${u.conversas || 0} conversas, ${u.analisadas || 0} lidas pela IA${papel.admin && u.custo_usd ? " · custo US$ " + Number(u.custo_usd).toFixed(3) : ""}${u.erros ? " · " + u.erros + " erro(s)" : ""}${u.semMensagens ? `<br><b style="color:#b45309">⚠ O Dommus ainda não libera a leitura das mensagens pela API (${u.semMensagens} de ${u.conversas || 0} conversa(s) sem texto).</b> As conversas aparecem abaixo com atendente, situação e última movimentação. Sem o texto, a IA não avalia a irritação; o "Sem resposta" vem das conversas com mensagem do cliente ainda não lida no Conecta há mais de 30 minutos${u.naoLidas != null ? " (" + u.naoLidas + " não lida(s) agora)" : ""}. Pedido ao Dommus: liberar GET /atendimento/{id}/conteudo (histórico) ou um webhook de mensagens.${papel.admin && u.tentativasMensagens ? `<br><span class="bc-meta">Rotas tentadas: ${esc(Object.entries(u.tentativasMensagens).map(([r, st]) => r + " → " + st).join(" · "))}</span>` : ""}` : ""}` : "<br>Ainda não rodou hoje."}</p>
        ${areasVis.length > 1 ? `<div class="bc-filtros">${["todas"].concat(areasVis).map((a) => `<button class="bc-filtro${this.filtroArea === a ? " on" : ""}" data-bcfarea="${a}">${a === "todas" ? "Todas as áreas" : AREA[a]} <span class="bc-meta">(${a === "todas" ? TODAS.length : TODAS.filter((x) => areaDe(x) === a).length})</span></button>`).join("")}</div>` : ""}
        <div class="bc-kpis">
          <div class="bc-kpi"><b>${L.length}</b><span>Conversas hoje</span></div>
          <div class="bc-kpi"><b style="color:#dc2626">${kIa(sem.length)}</b><span>Sem resposta</span></div>
          <div class="bc-kpi"><b style="color:#ea580c">${kIa(irr.length)}</b><span>Irritados</span></div>
          <div class="bc-kpi"><b style="color:#b91c1c">${kIa(crit.length)}</b><span>Atendimento crítico</span></div>
          <div class="bc-kpi"><b style="color:#15803d">${kIa(cont.length)}</b><span>Contentes</span></div>
          <div class="bc-kpi"><b style="color:${corNota(nIaGeral)}">${num(nIaGeral)}</b><span>Nota do atendimento (IA)</span></div>
          <div class="bc-kpi"><b style="color:${corNota(nCliGeral)}">${num(nCliGeral)}</b><span>Nota do cliente (0 a 10)</span></div>
        </div>
        ${tabela("Por área", porArea)}
        ${tabela("Por atendente", porAtend)}
        ${papel.admin && (ex.semVinculo || []).length ? `<div class="bc-card"><b>Atendentes do Conecta sem cadastro ligado</b><div class="bc-meta" style="margin:4px 0 8px">Escolha o usuário do Integra de cada atendente: a área sai do perfil dele (cobrança ou relacionamento). Também vale para os envios do Integra pelo Conecta em nome do operador.</div>
          ${ex.semVinculo.map((v, i) => `<div style="display:flex;gap:8px;align-items:center;margin-bottom:6px;flex-wrap:wrap"><span style="min-width:200px">${esc(v.nome)} <span class="bc-meta">(${v.conversas})</span></span>
            <select data-bcvinc-sel="${i}"><option value="">— usuário do Integra —</option>${(ex.usuarios || []).map((x) => `<option value="${esc(x.email)}">${esc(x.nome)} · ${AREA[x.area]}</option>`).join("")}</select>
            <button class="bc-bt" data-bcvinc="${i}">Ligar</button></div>`).join("")}</div>` : ""}
        ${papel.admin ? `<details class="bc-card"><summary><b>Supervisores que veem o monitor</b> <span class="bc-meta">(além do perfil Supervisor/Gerente/Coordenador da área)</span></summary>
          <div class="bc-meta" style="margin:6px 0">E-mails separados por vírgula. Cada um vê só a sua área. A pessoa também precisa ter acesso à tela Base de conhecimento no perfil.</div>
          <label class="bc-meta">Cobrança</label><input class="bc-in" data-bcac="cobranca" value="${esc(((ex.acesso || {}).cobranca || []).join(", "))}" style="width:100%;margin-bottom:6px;box-sizing:border-box;padding:6px 8px;border:1px solid #cbd5e1;border-radius:8px">
          <label class="bc-meta">Relacionamento</label><input class="bc-in" data-bcac="relacionamento" value="${esc(((ex.acesso || {}).relacionamento || []).join(", "))}" style="width:100%;margin-bottom:6px;box-sizing:border-box;padding:6px 8px;border:1px solid #cbd5e1;border-radius:8px">
          <button class="bc-bt pri" data-bcacsalvar>Salvar</button>
          ${u && (u.camposAtendimento || []).length ? `<div class="bc-meta" style="margin-top:10px">Campos que o Dommus devolve no atendimento (para achar a pesquisa de satisfação): ${esc(u.camposAtendimento.join(", "))}</div>` : ""}
        </details>` : ""}
        <div class="bc-filtros">
          <button class="bc-filtro${this.filtroMon === "todos" ? " on" : ""}" data-bcfmon="todos">Todas</button>
          <button class="bc-filtro${this.filtroMon === "sem" ? " on" : ""}" data-bcfmon="sem">🔴 Sem resposta</button>
          <button class="bc-filtro${this.filtroMon === "irritados" ? " on" : ""}" data-bcfmon="irritados">😠 Irritados</button>
          <button class="bc-filtro${this.filtroMon === "criticos" ? " on" : ""}" data-bcfmon="criticos">🚨 Atendimento crítico</button>
          <button class="bc-filtro${this.filtroMon === "contentes" ? " on" : ""}" data-bcfmon="contentes">😊 Contentes</button>
          <button class="bc-filtro${this.filtroMon === "notacli" ? " on" : ""}" data-bcfmon="notacli">⭐ Com nota do cliente</button>
          ${papel.admin ? `<button class="bc-bt pri" data-bcrodar style="margin-left:auto">Rodar agora</button>` : ""}
        </div>
        ${lista.length ? lista.map((x) => `<div class="bc-card bc-n${x.irritacao || 0}${x.tratado ? " tratado" : ""}">
          <div><b>${esc(x.contato || "Contato")}</b> <span class="bc-meta">${esc(x.telefone || "")}${x.responsavel ? " · com " + esc(x.responsavel) : ""} · ${AREA[areaDe(x)]}${x.situacao ? " · " + esc(x.situacao) : ""} · ${x.atendimento === "sem_texto" || x.ultima_direcao === "nao_lida" ? "última movimentação " + esc(dataHora(x.ultima_msg_em)) : "última mensagem " + esc(dataHora(x.ultima_msg_em)) + " (" + (x.ultima_direcao === "cliente" ? "cliente" : "empresa") + ")"}</span></div>
          ${x.atendimento === "sem_texto" ? `<div style="margin-top:4px"><span style="display:inline-block;background:#f1f5f9;color:#64748b;border-radius:6px;padding:1px 8px;font-size:.8rem;font-weight:600">⚪ Sem texto (API do Dommus)</span></div>` : `<div style="margin-top:4px">${semAt(x) ? `<span class="bc-semresp">⚪ Sem atendimento${x.minutos_sem_resposta ? " há " + espera(x.minutos_sem_resposta) : ""}</span> · ` : x.ultima_direcao === "nao_lida" ? `<span class="bc-semresp">🔴 Mensagem do cliente não lida há ${espera(x.minutos_sem_resposta || 0)}</span> · ` : x.sem_resposta ? `<span class="bc-semresp">🔴 Sem resposta há ${espera(x.minutos_sem_resposta || 0)}</span> · ` : x.atendimento === "encerrado" ? "🏁 Encerrado · " : ""}<b>${x.sentimento ? SENT[x.sentimento] || esc(x.sentimento) : NIVEL[x.irritacao || 0]}</b>${x.motivo ? ": " + esc(x.motivo) : ""}</div>`}
          ${x.prova ? `<div class="bc-meta" style="margin-top:4px;font-style:italic">“${esc(x.prova)}”</div>` : ""}
          ${x.auditoria && AUD[x.auditoria] ? `<div style="margin-top:4px;font-size:.84rem;color:${AUD[x.auditoria][1]}">${AUD[x.auditoria][0]}${x.nota_atendimento != null ? ` · <b>nota ${x.nota_atendimento}/10</b>` : ""}${x.auditoria_motivo ? ": " + esc(x.auditoria_motivo) : ""}</div>` : ""}
          ${x.nota_cliente != null ? `<div style="margin-top:4px;font-size:.84rem">⭐ Nota do cliente: <b style="color:${corNota(nc10(x))}">${num(x.nota_cliente).replace(",0", "")}/${x.nota_cliente_escala || 5}</b>${x.nota_cliente_origem === "ia" ? ` <span class="bc-meta">(lida pela IA na conversa)</span>` : ""}</div>` : ""}
          ${x.resumo ? `<div class="bc-meta" style="margin-top:4px">${x.categoria ? "<b>" + esc(CAT[x.categoria] || x.categoria) + "</b> · " : ""}Assunto: ${esc(x.resumo)}</div>` : ""}
          ${x.sugestao ? `<div style="margin-top:4px;font-size:.86rem">👉 ${esc(x.sugestao)}</div>` : ""}
          ${x.respondido_em ? `<div class="bc-meta" style="margin-top:4px">💬 Respondido pelo monitor em ${esc(dataHora(x.respondido_em))} por ${esc(x.respondido_por || "")}</div>` : ""}
          <div class="bc-bts">${!x.tratado && x.ultima_direcao === "cliente" && x.atendimento !== "encerrado" ? `<button class="bc-bt pri" data-bcrasc="${esc(x.id)}">✍️ Rascunho da IA</button>` : ""}${x.tratado ? `<span class="bc-meta">✅ tratado por ${esc(x.tratado_por || "")}</span>` : `<button class="bc-bt" data-bcmtrat="${esc(x.id)}">Marcar tratado</button>`}</div>
        </div>`).join("") : `<div class="bc-vazio">${L.length ? "Nada neste filtro. 🎉" : "Nenhuma conversa analisada hoje ainda." + (papel.admin ? " Toque em Rodar agora." : "")}</div>`}`;
    },

    ligar() {
      const r = this.raiz(); if (!r) return;
      const on = (sel, fn) => r.querySelectorAll(sel).forEach((b) => { b.onclick = (e) => { e.preventDefault(); fn(b); }; });
      on("[data-bcsim]", () => { this.sim.aberto = !this.sim.aberto; this.render(); if (this.sim.aberto) { const i = document.getElementById("bc-sim-termo"); if (i) i.focus(); } });
      on("[data-bcsimbuscar]", () => this.buscarSimular());
      on("[data-bcsimabrir]", (b) => { const id = b.getAttribute("data-bcsimabrir"); const c = (this.sim.lista || []).find((x) => String(x.id) === id) || {}; window.abrirSimuladorApp(id, c.name || ""); });
      const simInp = document.getElementById("bc-sim-termo");
      if (simInp) simInp.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); this.buscarSimular(); } };
      on("[data-bcaba]", (b) => { if (this.cl && this.cl.gravando) this.clPararGravacao(); this.aba = b.getAttribute("data-bcaba"); this.editando = null; this.assEd = null; this.novoAss = null; this.assDup = null; this.dirConf = null; this.cl = null; this.render(); });
      if (this.aba === "roteiro") this.ligarDirConf(r);
      if (this.aba === "assuntos") this.ligarAssuntos(r);
      if (this.aba === "aprendido") this.ligarAprendido(r);
      on("[data-bcfav]", (b) => { this.filtroAv = b.getAttribute("data-bcfav"); this.render(); });
      on("[data-bcfmon]", (b) => { this.filtroMon = b.getAttribute("data-bcfmon"); this.render(); });
      on("[data-bcnova]", (b) => { const sec = b.getAttribute("data-bcnova"); this.abrirDirConf({ alvo: "ori", id: "", secao: sec, tipo: "orientacao", rascunho: this.rascunho && this.rascunho.secao === sec ? this.rascunho.texto : "" }); });
      on("[data-bceditar]", (b) => { const x = this.ori.itens.find((i) => i.id === b.getAttribute("data-bceditar")); if (x) this.abrirDirConf({ alvo: "ori", id: x.id, secao: x.secao || "geral", tipo: x.tipo || "orientacao", rascunho: x.texto }); });
      on("[data-bcdirnova]", () => this.abrirDirConf({ alvo: "dir", id: "" }));
      on("[data-bcdireditar]", (b) => { const d = (this.ori.diretrizes || []).find((x) => x.id === b.getAttribute("data-bcdireditar")); if (d) this.abrirDirConf({ alvo: "dir", id: d.id, titulo: d.titulo, rascunho: d.texto }); });
      on("[data-bcdirativo]", (b) => this.alterarDiretriz(b.getAttribute("data-bcdirativo"), (d) => { d.ativo = d.ativo === false; }));
      on("[data-bcdirremover]", (b) => { if (confirm("Remover esta diretriz e as orientações dela?")) this.alterarDiretriz(b.getAttribute("data-bcdirremover"), null); });
      on("[data-bcativo]", (b) => this.alterarOri(b.getAttribute("data-bcativo"), (x) => { x.ativo = x.ativo === false; }));
      on("[data-bcremover]", (b) => { if (confirm("Remover esta orientação?")) this.alterarOri(b.getAttribute("data-bcremover"), null); });
      on("[data-bcori]", (b) => this.orientacaoDaAvaliacao(b.getAttribute("data-bcori")));
      on("[data-bctrat]", (b) => this.tratarAvaliacao(b.getAttribute("data-bctrat")));
      on("[data-bcmtrat]", (b) => this.tratarMonitor(b.getAttribute("data-bcmtrat")));
      on("[data-bcrodar]", (b) => this.rodarMonitor(b));
      on("[data-bcfarea]", (b) => { this.filtroArea = b.getAttribute("data-bcfarea"); this.render(); });
      on("[data-bcrasc]", (b) => this.rascunhoMonitor(b));
      on("[data-bcvinc]", (b) => this.vincularAtendente(b));
      on("[data-bcacsalvar]", (b) => this.salvarAcessoMonitor(b));
    },

    async gravarOri(itens, diretrizes) {
      if (typeof window.AppClienteCfgPodeEditar === "function" && !window.AppClienteCfgPodeEditar()) throw new Error("Seu perfil não tem Editar nas Configurações gerais do app.");
      // 14/12/2026: só ADMINISTRADOR e ADMINISTRADOR PRINCIPAL desativam ou removem diretriz, dica, orientação ou correção.
      if (!podeDesligar()) {
        const ativosAntes = (L) => (L || []).filter((x) => x && x.ativo !== false).map((x) => x.id);
        const vivos = (L) => { const m = {}; (L || []).forEach((x) => { if (x && x.ativo !== false) m[x.id] = 1; }); return m; };
        const dNovo = vivos(diretrizes || this.ori.diretrizes), iNovo = vivos(itens);
        if (ativosAntes(this.ori.diretrizes).some((id) => !dNovo[id]) || ativosAntes(this.ori.itens).some((id) => !iNovo[id]))
          throw new Error("Só o administrador pode desativar ou remover diretrizes e orientações.");
      }
      const novo = { itens, diretrizes: diretrizes || (this.ori.diretrizes || []), por: usuario(), em: new Date().toISOString() };
      await DadosNucleo.gravarSetting(CHAVE_ORI, novo);
      this.ori = novo;
    },
    async alterarDiretriz(id, fn) {
      let L = (this.ori.diretrizes || []).map((x) => Object.assign({}, x)), itens = this.ori.itens || [];
      if (fn) { const d = L.find((x) => x.id === id); if (!d) return; fn(d); d.por = usuario(); d.em = new Date().toISOString(); }
      else { L = L.filter((x) => x.id !== id); itens = itens.filter((x) => x.secao !== id); }
      try { await this.gravarOri(itens, L); this.render(); } catch (e) { toast("Não foi possível salvar: " + (e.message || e), "error"); }
    },
    async alterarOri(id, fn) {
      let itens = (this.ori.itens || []).map((x) => Object.assign({}, x));
      if (fn) { const x = itens.find((i) => i.id === id); if (!x) return; fn(x); x.por = usuario(); x.em = new Date().toISOString(); }
      else itens = itens.filter((i) => i.id !== id);
      try { await this.gravarOri(itens); this.render(); } catch (e) { toast("Não foi possível salvar: " + (e.message || e), "error"); }
    },
    orientacaoDaAvaliacao(id) {
      const a = this.avaliacoes.find((x) => x.id === id); if (!a) return;
      // Seção sugerida pela ferramenta usada na resposta (boleto, extrato, quitação...).
      const mapa = { boleto: "boleto", boletos_vencidos: "boleto", extrato: "extrato", antecipar: "quitacao", vencimento: "vencimento", cessao: "cessao", atendimento: "atendimento", canais: "atendimento" };
      const f = (a.ferramentas || []).map((t) => mapa[t]).find(Boolean);
      const secao = f && this.roteiro.some((s) => s.id === f) ? f : "geral";
      this.rascunho = { secao, avaliacao: id, texto: (a.pergunta ? "Quando o cliente perguntar \"" + a.pergunta.slice(0, 120) + "\", " : "") + (a.comentario ? "lembre de: " + a.comentario.slice(0, 200) : "") };
      this.aba = "roteiro"; this.editando = null;
      this.abrirDirConf({ alvo: "ori", id: "", secao, tipo: "correcao", rascunho: this.rascunho.texto });
    },
    async tratarAvaliacao(id, nota, silencioso) {
      try {
        const campos = { tratado: true, tratado_por: usuario(), tratado_em: new Date().toISOString() };
        if (nota) campos.nota_equipe = nota;
        const r = await window.sb.from("cliente_ia_avaliacoes").update(campos).eq("id", id);
        if (r.error) throw r.error;
        const a = this.avaliacoes.find((x) => x.id === id); if (a) Object.assign(a, campos);
        if (!silencioso) this.render();
      } catch (e) { toast("Não foi possível marcar: " + (e.message || e), "error"); }
    },
    async tratarMonitor(id) {
      try {
        const j = await this.apiMonitor({ acao: "tratar", id });
        const x = this.monitor.find((m) => m.id === id); if (x) Object.assign(x, j.campos || { tratado: true });
        this.render();
      } catch (e) { toast("Não foi possível marcar: " + (e.message || e), "error"); }
    },
    // Rascunho da IA: o operador revisa, troca os [CONFERIR: …] e envia pelo Conecta. Nada sai sem o clique.
    async rascunhoMonitor(b) {
      const id = b.getAttribute("data-bcrasc"), x = this.monitor.find((m) => m.id === id); if (!x) return;
      b.disabled = true; const txt0 = b.textContent; b.textContent = "Escrevendo…";
      let j;
      try { j = await this.apiMonitor({ acao: "rascunho", id }); }
      catch (e) { b.disabled = false; b.textContent = txt0; return toast("Não foi possível escrever o rascunho: " + (e.message || e), "error"); }
      b.disabled = false; b.textContent = txt0;
      const fundo = document.createElement("div");
      fundo.id = "bc-rasc";
      fundo.style.cssText = "position:fixed;inset:0;background:rgba(15,23,42,.45);z-index:9999;display:flex;align-items:center;justify-content:center;padding:16px";
      fundo.innerHTML = `<div style="background:#fff;border-radius:12px;max-width:620px;width:100%;padding:18px;box-shadow:0 20px 50px rgba(0,0,0,.25)">
        <div style="font-weight:700;margin-bottom:4px">Resposta para ${esc(x.contato || "o cliente")} pelo Conecta</div>
        <div class="bc-meta" style="margin-bottom:8px;font-size:.8rem;color:#64748b">Rascunho da IA. Revise e troque cada [CONFERIR: …] pela informação conferida no Integra/Sienge. Sai pelo WhatsApp do Conecta${x.responsavel ? " no atendimento de " + esc(x.responsavel) : ""}.</div>
        ${(j.conferir || []).length ? `<div style="background:#fffbeb;border:1px solid #fcd34d;border-radius:8px;padding:8px 10px;font-size:.85rem;margin-bottom:8px">Conferir antes de enviar:<ul style="margin:4px 0 0 18px">${j.conferir.map((c) => "<li>" + esc(c) + "</li>").join("")}</ul></div>` : ""}
        <textarea data-bcrasc-txt rows="8" style="width:100%;box-sizing:border-box;border:1px solid #cbd5e1;border-radius:8px;padding:8px;font:inherit">${esc(j.texto || "")}</textarea>
        <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:10px">
          <button class="bc-bt" data-bcrasc-fechar style="padding:7px 12px;border:1px solid #cbd5e1;border-radius:8px;background:#fff;cursor:pointer">Cancelar</button>
          <button data-bcrasc-enviar style="padding:7px 14px;border:0;border-radius:8px;background:#16a34a;color:#fff;font-weight:700;cursor:pointer">Enviar pelo Conecta</button>
        </div></div>`;
      document.body.appendChild(fundo);
      const fechar = () => fundo.remove();
      fundo.querySelector("[data-bcrasc-fechar]").onclick = fechar;
      fundo.onclick = (e) => { if (e.target === fundo) fechar(); };
      const bt = fundo.querySelector("[data-bcrasc-enviar]");
      bt.onclick = async () => {
        const texto = fundo.querySelector("[data-bcrasc-txt]").value.trim();
        if (/\[CONFERIR/i.test(texto)) return toast("Troque os [CONFERIR: …] pela informação conferida antes de enviar.", "error");
        if (!texto) return toast("Escreva a mensagem.", "error");
        if (!confirm("Enviar esta mensagem ao cliente pelo WhatsApp do Conecta?")) return;
        bt.disabled = true; bt.textContent = "Enviando…";
        try {
          const r = await this.apiMonitor({ acao: "responder", id, texto });
          Object.assign(x, r.campos || {});
          fechar(); this.render(); toast("Mensagem enviada pelo Conecta.");
        } catch (e) { bt.disabled = false; bt.textContent = "Enviar pelo Conecta"; toast("Não foi possível enviar: " + (e.message || e), "error"); }
      };
    },
    async vincularAtendente(b) {
      const i = Number(b.getAttribute("data-bcvinc")), v = (this.monExtra.semVinculo || [])[i]; if (!v) return;
      const sel = this.raiz().querySelector(`[data-bcvinc-sel="${i}"]`), email = sel ? sel.value : "";
      if (!email) return toast("Escolha o usuário do Integra.", "error");
      b.disabled = true;
      try { await this.apiMonitor({ acao: "vincular", atendente: v.nome, email }); await this.carregarMonitor(); this.render(); toast("Atendente ligado ao cadastro."); }
      catch (e) { b.disabled = false; toast("Não foi possível ligar: " + (e.message || e), "error"); }
    },
    async salvarAcessoMonitor(b) {
      const r = this.raiz(), val = (a) => (r.querySelector(`[data-bcac="${a}"]`) || {}).value || "";
      b.disabled = true;
      try { const j = await this.apiMonitor({ acao: "acesso", cobranca: val("cobranca"), relacionamento: val("relacionamento") }); this.monExtra.acesso = j.acesso; b.disabled = false; toast("Supervisores salvos."); }
      catch (e) { b.disabled = false; toast("Não foi possível salvar: " + (e.message || e), "error"); }
    },
    async rodarMonitor(b) {
      b.disabled = true; b.textContent = "Lendo as conversas…";
      try {
        const j = await this.apiMonitor({ acao: "rodar" });
        await this.carregarMonitor(); this.render();
        toast("Monitor atualizado: " + (j.resumo ? j.resumo.conversas + " conversas, " + j.resumo.semResposta + " sem resposta, " + j.resumo.irritados + " irritados." : "ok"));
      } catch (e) { b.disabled = false; b.textContent = "Rodar agora"; toast("Não foi possível rodar: " + (e.message || e), "error"); }
    },

    async init() {
      const r = this.raiz(); if (!r) return;
      r.innerHTML = `<div class="bc-vazio">${this.modo === "monitor" ? "Carregando a Análise Conecta…" : "Carregando a Base de conhecimento…"}</div>`;
      await this.carregar();
      this.render();
    }
  };

  window.BaseConhecimentoApp = App;
  document.addEventListener("tabChanged", (e) => {
    if (e.detail === "relacionamento_base_conhecimento") { App.modo = "monitor"; App.init(); }
    else if (e.detail === "app-cli-base-conhecimento") { App.modo = "base"; App.aba = App.aba === "monitor" ? "avaliacoes" : App.aba; App.init(); }
  });
})();
