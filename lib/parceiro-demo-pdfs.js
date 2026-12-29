/*
 * 29/12/2026 (pedido do Israel): PDFs de exemplo da biblioteca do parceiro de demonstração. Um modelo por tipo de
 * documento (contratos, matrícula, projeto, comercial, vendas, prestação de contas, obras, reuniões), com dados
 * fictícios tirados do mesmo gerador do portal (lib/parceiro-demo.js): os números do PDF batem com as telas.
 * Nenhum nome, CPF, CNPJ ou endereço real. Toda página leva a marca "DEMONSTRAÇÃO · DADOS FICTÍCIOS".
 */
"use strict";

const { pdf, largura } = require("./pdf-simples");

const VERDE = "#2b5d49", CINZA = "#475569", ESCURO = "#0f172a", CLARO = "#f1f5f9", BORDA = "#cbd5e1";
const brl = (v) => "R$ " + (Math.round(Number(v) || 0)).toLocaleString("pt-BR");
const pct = (v) => (Math.round((Number(v) || 0) * 10) / 10).toLocaleString("pt-BR") + "%";
const dataBr = (iso) => (iso ? String(iso).slice(0, 10).split("-").reverse().join("/") : "—");
const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const mesTxt = (ym) => (ym ? MESES[Number(ym.slice(5, 7)) - 1] + "/" + ym.slice(0, 4) : "");

/** Folha com cabeçalho, marca de demonstração, quebra de página automática e rodapé. */
function folha(titulo, sub, C, marca) {
  const d = pdf();
  const M = 40, L = d.W - 2 * M;
  let y = 0, pag = 0;
  const nova = () => {
    d.pagina(); pag++;
    for (let yy = 330; yy < d.H - 80; yy += 150) d.texto(d.W / 2, yy, marca, { tam: 30, negrito: true, cor: "#eef2f7", alinhar: "centro" });
    d.ret(0, 0, d.W, 70, VERDE);
    d.texto(M, 26, "MOURA LEITE · PORTAL DO PARCEIRO", { tam: 8, negrito: true, cor: "#cfe6da" });
    d.texto(M, 50, titulo, { tam: 15, negrito: true, cor: "#ffffff", max: L });
    d.texto(M, 88, sub, { tam: 9, cor: CINZA, max: L });
    d.ret(M, 98, L, 22, "#fef3c7", "#f59e0b");
    d.texto(M + 10, 113, marca + " · documento só para demonstrar o portal", { tam: 8.5, negrito: true, cor: "#92400e", max: L - 20 });
    d.texto(M, d.H - 24, C.empresa + " · " + C.local, { tam: 7.5, cor: "#94a3b8" });
    d.texto(d.W - M, d.H - 24, "página " + pag, { tam: 7.5, cor: "#94a3b8", alinhar: "dir" });
    y = 140;
  };
  const precisa = (h) => { if (y + h > d.H - 50) nova(); };
  const api = {
    d, M, L,
    get y() { return y; }, set y(v) { y = v; },
    precisa,
    secao(t) { precisa(34); y += 8; d.texto(M, y, t.toUpperCase(), { tam: 9, negrito: true, cor: VERDE }); d.linha(M, y + 5, M + L, y + 5, "#9cc5b0", 0.8); y += 20; return api; },
    par(t, o) {
      const op = o || {}, tam = op.tam || 9.5, neg = !!op.negrito, x = M + (op.recuo || 0), w = L - (op.recuo || 0);
      const linhas = [];
      String(t).split("\n").forEach((bloco) => {
        let atual = "";
        bloco.split(/\s+/).forEach((p) => { const t2 = atual ? atual + " " + p : p; if (largura(t2, tam, neg) > w && atual) { linhas.push(atual); atual = p; } else atual = t2; });
        linhas.push(atual);
      });
      linhas.forEach((ln) => { precisa(tam + 5); d.texto(x, y, ln, { tam, negrito: neg, cor: op.cor || ESCURO }); y += tam + 4.5; });
      y += op.depois == null ? 5 : op.depois;
      return api;
    },
    campos(pares, cols) {
      const n = cols || 2, w = L / n;
      for (let i = 0; i < pares.length; i += n) {
        precisa(30);
        pares.slice(i, i + n).forEach(([k, v], j) => {
          d.texto(M + j * w, y, k, { tam: 7.5, cor: "#64748b" });
          d.texto(M + j * w, y + 12, String(v), { tam: 10, negrito: true, cor: ESCURO, max: w - 10 });
        });
        y += 30;
      }
      y += 4;
      return api;
    },
    kpis(lista) {
      precisa(58);
      const n = lista.length, g = 8, w = (L - g * (n - 1)) / n;
      lista.forEach(([k, v], i) => {
        const x = M + i * (w + g);
        d.ret(x, y, w, 46, CLARO, BORDA);
        d.texto(x + 10, y + 16, k, { tam: 7.5, cor: "#64748b", max: w - 20 });
        d.texto(x + 10, y + 36, String(v), { tam: 13, negrito: true, cor: VERDE, max: w - 20 });
      });
      y += 58;
      return api;
    },
    tabela(cab, linhas, larg, o) {
      const ws = larg || cab.map(() => L / cab.length);
      const dir = (o && o.dir) || cab.map((_, i) => i > 0);
      const lin = (cels, neg, fundo) => {
        precisa(18);
        if (fundo) d.ret(M, y - 12, L, 17, fundo);
        let x = M;
        cels.forEach((c, i) => {
          d.texto(dir[i] ? x + ws[i] - 6 : x + 6, y, String(c == null ? "" : c), { tam: 8.5, negrito: neg, cor: neg ? "#ffffff" : ESCURO, alinhar: dir[i] ? "dir" : "esq", max: ws[i] - 10 });
          x += ws[i];
        });
        y += 17;
      };
      lin(cab, true, VERDE);
      linhas.forEach((l, i) => lin(l, false, i % 2 ? "#f8fafc" : null));
      if (o && o.total) lin(o.total, true, "#1e3a2f");
      y += 8;
      return api;
    },
    barra(rot, valor, cor) {
      precisa(22);
      d.texto(M, y, rot, { tam: 8.5, cor: ESCURO, max: 190 });
      d.ret(M + 200, y - 8, L - 260, 9, "#e2e8f0");
      d.ret(M + 200, y - 8, (L - 260) * Math.max(0, Math.min(100, valor)) / 100, 9, cor || "#16a34a");
      d.texto(M + L, y, pct(valor), { tam: 8.5, negrito: true, alinhar: "dir" });
      y += 18;
      return api;
    },
    assinaturas(nomes) {
      precisa(80); y += 34;
      const w = L / nomes.length;
      nomes.forEach((n, i) => {
        d.linha(M + i * w + 10, y, M + (i + 1) * w - 10, y, "#64748b");
        d.texto(M + i * w + w / 2, y + 13, n, { tam: 8.5, alinhar: "centro", cor: CINZA, max: w - 20 });
      });
      y += 40;
      return api;
    },
    gerar() { return d.gerar(); }
  };
  nova();
  return api;
}

/* ------------------------------------------------------------------ modelos */
const CLAUS = {
  "Contrato de parceria": [
    ["Objeto", "Desenvolvimento, aprovação, implantação e comercialização do loteamento {EMP}, no imóvel de propriedade do TERRENISTA, pela EMPREENDEDORA."],
    ["Participação", "O resultado das vendas será partilhado na proporção de 40% (quarenta por cento) ao TERRENISTA e 60% (sessenta por cento) à EMPREENDEDORA, apurado mensalmente na prestação de contas."],
    ["Obrigações da empreendedora", "Projetos, aprovações, obras de infraestrutura, marketing, comercialização, cobrança e prestação de contas mensal pelo Portal do parceiro."],
    ["Obrigações do terrenista", "Disponibilizar o imóvel livre e desembaraçado, outorgar as procurações necessárias e acompanhar as prestações de contas."],
    ["Prestação de contas e repasse", "A prestação de contas será publicada até o dia 12 de cada mês, com o repasse no dia 15, por transferência à conta indicada."],
    ["Prazo", "Vigente até a comercialização integral dos lotes e a quitação dos contratos de venda."],
    ["Foro", "Comarca da Cidade Modelo/SP."]
  ],
  "Aditamento": [
    ["Objeto do aditamento", "Altera a cláusula de prestação de contas para incluir a publicação dos documentos no Portal do parceiro."],
    ["Ratificação", "Ficam ratificadas as demais cláusulas do contrato de parceria, que permanecem em pleno vigor."]
  ],
  "Contrato coligado": [
    ["Objeto", "Contrato de prestação de serviços de comercialização vinculado ao contrato de parceria do {EMP}."],
    ["Remuneração", "Comissão de 4% sobre o valor de cada venda, paga na compensação da entrada."],
    ["Vínculo", "Este contrato segue a vigência do contrato de parceria e se encerra com ele."]
  ],
  "Contrato social da SPE": [
    ["Denominação", "{EMPRESA}, sociedade de propósito específico."],
    ["Objeto social", "Implantação e comercialização do loteamento {EMP}."],
    ["Capital social", "R$ 100.000,00, dividido em 100.000 quotas de R$ 1,00, totalmente integralizadas."],
    ["Administração", "Exercida pela sócia Empreendedor Exemplo, isoladamente."],
    ["Exercício social", "De 1º de janeiro a 31 de dezembro de cada ano."]
  ],
  "Acordo de sócios": [
    ["Partes", "Terrenista Exemplo e Empreendedor Exemplo, sócios da {EMPRESA}."],
    ["Decisões relevantes", "Venda em bloco, mudança de tabela acima de 10% e novos aportes dependem da aprovação dos dois sócios."],
    ["Distribuição", "Os resultados serão distribuídos mensalmente, na proporção da participação de cada sócio."],
    ["Saída de sócio", "Direito de preferência na compra das quotas, pelo valor patrimonial apurado em balanço especial."]
  ],
  "Procuração": [
    ["Outorgante", "Terrenista Exemplo."],
    ["Outorgada", "{EMPRESA}."],
    ["Poderes", "Representar o outorgante perante prefeitura, cartório de registro de imóveis, órgãos ambientais e concessionárias, para aprovação e registro do loteamento {EMP}, podendo assinar requerimentos, memoriais e plantas."],
    ["Validade", "Até o registro do loteamento, vedado o substabelecimento sem reservas."]
  ]
};

function contratual(f, doc, C, D, h) {
  const emp = C.fases.map((x) => x.curto).join(" e ");
  const sub = (t) => t.replace(/\{EMP\}/g, emp).replace(/\{EMPRESA\}/g, C.empresa);
  if (doc === "Quadro-resumo do contrato") {
    const L = D.lotes(h, C.id);
    f.secao("Partes e empreendimento").campos([["Terrenista", "Terrenista Exemplo"], ["Empreendedora", "Empreendedor Exemplo"], ["SPE", C.empresa], ["Empreendimento", emp], ["Lotes", L.length], ["Local", C.local]]);
    f.secao("Condições principais").tabela(["Item", "Condição"], [
      ["Participação do terrenista", "40% do resultado"], ["Participação da empreendedora", "60% do resultado"], ["Prestação de contas", "Mensal, até o dia 12"],
      ["Repasse", "Dia 15 de cada mês"], ["Verba de marketing", "3% do VGV"], ["Verba comercial", "2% do VGV"], ["Prazo de obras", "36 meses após o registro"]
    ], [f.L * 0.5, f.L * 0.5], { dir: [false, false] });
    return;
  }
  if (doc === "Matrícula e certidões do imóvel") {
    const area = D.lotes(h, C.id).reduce((t, l) => t + l.area, 0);
    f.secao("Matrícula nº 00.000 · Cartório de Registro de Imóveis de " + C.local)
      .campos([["Imóvel", "Gleba rural denominada Fazenda Exemplo"], ["Área total", Math.round(area / 0.55).toLocaleString("pt-BR") + " m²"], ["Proprietário", "Terrenista Exemplo"], ["Cadastro", "INCRA 000.000.000.000-0 (fictício)"]]);
    f.secao("Averbações").tabela(["Ato", "Data", "Descrição"], [
      ["R.1", "12/03/2014", "Compra e venda (aquisição pelo proprietário atual)"], ["AV.2", "05/08/2019", "Georreferenciamento certificado"],
      ["AV.3", "20/02/2024", "Contrato de parceria para loteamento"], ["R.4", "14/11/2025", "Registro do loteamento " + emp]
    ], [60, 80, f.L - 140], { dir: [false, false, false] });
    f.secao("Certidões").tabela(["Certidão", "Situação", "Validade"], [
      ["Ônus reais", "Negativa", "30 dias"], ["Ações reais e reipersecutórias", "Negativa", "30 dias"], ["Débitos de ITR", "Negativa", "180 dias"],
      ["Débitos trabalhistas (CNDT)", "Negativa", "180 dias"], ["Tributos federais", "Negativa", "180 dias"], ["Protestos", "Nada consta", "30 dias"]
    ], [f.L * 0.55, f.L * 0.25, f.L * 0.2], { dir: [false, false, false] });
    return;
  }
  f.par("Pelo presente instrumento particular, as partes abaixo qualificadas têm entre si justo e contratado o que segue, com referência ao empreendimento " + emp + ".", { tam: 9.5 });
  f.campos([["Primeira parte", "Terrenista Exemplo"], ["Segunda parte", "Empreendedor Exemplo"], ["SPE", C.empresa], ["Local", C.local]]);
  (CLAUS[doc] || CLAUS["Contrato de parceria"]).forEach(([t, txt], i) => { f.par("Cláusula " + (i + 1) + "ª · " + t, { negrito: true, depois: 2 }); f.par(sub(txt)); });
  f.par(C.local.split("/")[0] + ", " + dataBr(h) + ".", { cor: CINZA });
  f.assinaturas(["Terrenista Exemplo", "Empreendedor Exemplo", "Testemunha"]);
}

function projeto(f, doc, C, D, h, comp) {
  const L = D.lotes(h, C.id);
  const area = L.reduce((t, l) => t + l.area, 0), gleba = area / 0.55;
  const marcos = [["Diretrizes", "Concluído", "-28"], ["GRAPROHAB", "Concluído", "-22"], ["Aprovação", "Concluído", "-16"], ["Registro", "Concluído", "-13"], ["TVO", "Previsto", "+8"], ["LO", "Previsto", "+11"]];
  const dataM = (n) => { const d = new Date(h + "T12:00:00Z"); d.setUTCMonth(d.getUTCMonth() + Number(n)); return d.toISOString().slice(0, 10); };
  f.secao("Quadro de áreas").tabela(["Uso", "Área (m²)", "%"], [
    ["Lotes", Math.round(area).toLocaleString("pt-BR"), "55,0%"], ["Sistema viário", Math.round(gleba * 0.22).toLocaleString("pt-BR"), "22,0%"],
    ["Áreas verdes", Math.round(gleba * 0.15).toLocaleString("pt-BR"), "15,0%"], ["Áreas institucionais", Math.round(gleba * 0.08).toLocaleString("pt-BR"), "8,0%"]
  ], [f.L * 0.5, f.L * 0.3, f.L * 0.2], { total: ["Gleba", Math.round(gleba).toLocaleString("pt-BR"), "100%"] });
  f.kpis([["Lotes", L.length], ["Quadras", new Set(L.map((l) => l.enterprise_id + l.name.split("-")[0])).size], ["Lote médio", Math.round(area / L.length) + " m²"]]);
  const m = doc.startsWith("Marco:") ? doc.slice(7).trim().toUpperCase() : "";
  f.secao(m ? "Marco: " + m : "Linha do tempo dos marcos").tabela(["Marco", "Situação", "Data"],
    marcos.filter(([n]) => !m || n.toUpperCase() === m).map(([n, s, k]) => [n, s, dataBr(dataM(k))]), [f.L * 0.45, f.L * 0.3, f.L * 0.25]);
  if (doc === "Relatório mensal de aprovação") {
    f.secao("Andamento em " + mesTxt(comp)).par("Projetos executivos de pavimentação e drenagem protocolados na prefeitura. Concessionária de energia aprovou a rede elétrica. Próximo passo: vistoria do órgão ambiental para a licença de operação.");
  } else if (doc === "Masterplan aprovado") {
    f.secao("Implantação").par("Acesso principal pela avenida Exemplo, portaria com controle de acesso, praça central com lazer, ciclovia contornando as áreas verdes e quadras com lotes de frente para o parque linear.");
  } else if (m) f.par("Documento do órgão competente confirmando a etapa " + m + " do empreendimento (exemplo).");
}

function comercial(f, doc, C, D, h) {
  const L = D.lotes(h, C.id);
  const porQ = {};
  L.forEach((l) => { const q = (C.fases.length > 1 ? (l.enterprise_id === C.fases[0].cc ? "F1 " : "F2 ") : "") + l.name.split("-")[0]; const o = porQ[q] = porQ[q] || { n: 0, area: 0, disp: 0 }; o.n++; o.area += l.area; if (l.commercial_stock === "D") o.disp++; });
  if (doc === "Tabela e políticas comercial e de crédito (com aceite)" || doc === "Ponderação") {
    f.secao(doc === "Ponderação" ? "Ponderação de preço por quadra" : "Tabela de preços por quadra").tabela(["Quadra", "Lotes", "Disponíveis", "Área média", "Preço m²", "Lote médio"],
      Object.keys(porQ).slice(0, 26).map((q, i) => { const o = porQ[q], pm = 430 + i * 6 + 20; return [q, o.n, o.disp, Math.round(o.area / o.n) + " m²", brl(pm), brl(pm * o.area / o.n)]; }));
    if (doc !== "Ponderação") {
      f.secao("Condições de pagamento").tabela(["Plano", "Entrada", "Parcelas", "Correção"], [["À vista", "100%", "—", "5% de desconto"], ["Curto", "10%", "24 ou 36", "IPCA"], ["Longo", "10%", "120, 150 ou 180", "IPCA + 0,5% a.m."]], null, { dir: [false, false, false, false] });
      f.secao("Política de crédito").par("Análise de crédito pela Moura Leite; renda comprovada de 3 vezes a parcela; entrada mínima de 10%; até 2 lotes por comprador.");
      f.assinaturas(["De acordo · Terrenista Exemplo", "Moura Leite · Comercial"]);
    }
    return;
  }
  const textos = {
    "Branding": ["Conceito", "Morar perto da natureza, com segurança e lazer para a família.", [["Nome", C.fases[0].curto.split(" · ")[0]], ["Assinatura", "Seu lugar, do seu jeito"], ["Cores", "Verde-musgo e areia"], ["Tom de voz", "Próximo e acolhedor"]]],
    "Concepção do produto": ["Público e produto", "Famílias da região, de 28 a 45 anos, buscando o primeiro terreno para construir. Lotes de 250 a 420 m², lazer completo e portaria.", [["Lotes", L.length], ["Ticket médio", brl(L.reduce((t, l) => t + l.area * 470, 0) / L.length)], ["Lazer", "Praça, quadra e ciclovia"], ["Segurança", "Portaria e muro"]]],
    "Plano de lançamento": ["Cronograma do lançamento", "Pré-lançamento com corretores parceiros, evento de lançamento no stand e campanha de mídia digital por 90 dias.", [["Pré-lançamento", "30 dias"], ["Evento", "Sábado de lançamento no stand"], ["Meta 90 dias", "35% dos lotes"], ["Verba", "3% do VGV"]]],
    "Kit pré-lançamento": ["Peças do kit", "Folder, mapa de implantação, tabela de preços, simulador de financiamento e vídeo do empreendimento para os corretores.", [["Folder", "Pronto"], ["Mapa", "Pronto"], ["Vídeo", "Pronto"], ["Treinamento", "Agendado"]]],
    "Campanha": ["Campanha do mês", "Campanha \"Seu terreno com entrada facilitada\": anúncios nas redes sociais, rádio local e ação no stand aos fins de semana.", [["Canal principal", "Redes sociais"], ["Alcance estimado", "180 mil pessoas"], ["Leads", "620"], ["Visitas ao stand", "140"]]]
  };
  const [tit, txt, campos] = textos[doc] || textos.Branding;
  f.secao(tit).par(txt).campos(campos);
  f.secao("Estoque atual por quadra").tabela(["Quadra", "Lotes", "Disponíveis"], Object.keys(porQ).slice(0, 20).map((q) => [q, porQ[q].n, porQ[q].disp]), [f.L * 0.4, f.L * 0.3, f.L * 0.3]);
}

function vendas(f, doc, C, D, h, comp) {
  const core = require("./parceiro-core");
  const L = D.lotes(h, C.id), vd = D.vendasDistratos(h, C.id);
  const est = core.resumoEstoque(L, h, D.contratosVenda(h, C.id));
  const v = core.vendasDistratos(vd.vendas, vd.distratos, h, core.areaPorContrato(L));
  const vendidos = L.filter((l) => l.commercial_stock === "V").length;
  f.kpis([["Lotes vendidos", pct(vendidos / L.length * 100)], ["Disponíveis", L.filter((l) => l.commercial_stock === "D").length], ["Vendas no ano", v.ano.vendas], ["Distratos no ano", v.ano.distratos]]);
  const mes = comp || h.slice(0, 7);
  const vm = vd.vendas.filter((c) => c.contractDate.slice(0, 7) === mes), dm = vd.distratos.filter((c) => c.cancellationDate.slice(0, 7) === mes);
  f.secao("Resultado de " + mesTxt(mes)).kpis([["Vendas", vm.length], ["VGV vendido", brl(vm.reduce((t, c) => t + c.value, 0))], ["Distratos", dm.length], ["Saldo", vm.length - dm.length]]);
  f.secao("Por empreendimento").tabela(["Empreendimento", "Lotes", "Vendidos", "Disponíveis", "Em atraso"],
    C.fases.map((F) => { const x = L.filter((l) => l.enterprise_id === F.cc); return [F.curto, x.length, x.filter((l) => l.commercial_stock === "V").length, x.filter((l) => l.commercial_stock === "D").length, x.filter((l) => l.rel_fin === "inadimplente").length]; }),
    [f.L * 0.4, f.L * 0.15, f.L * 0.15, f.L * 0.15, f.L * 0.15]);
  const meses = [];
  for (let k = 5; k >= 0; k--) { const d = new Date(mes + "-15T12:00:00Z"); d.setUTCMonth(d.getUTCMonth() - k); meses.push(d.toISOString().slice(0, 7)); }
  f.secao("Últimos 6 meses").tabela(["Mês", "Vendas", "Distratos", "VGV vendido"], meses.map((m) => {
    const a = vd.vendas.filter((c) => c.contractDate.slice(0, 7) === m), b = vd.distratos.filter((c) => c.cancellationDate.slice(0, 7) === m);
    return [mesTxt(m), a.length, b.length, brl(a.reduce((t, c) => t + c.value, 0))];
  }));
  f.secao("Carteira").campos([["A receber (a vencer)", brl(L.reduce((t, l) => t + (Number(l.kpi_a_vencer) || 0), 0))], ["Vencido", brl(L.reduce((t, l) => t + (Number(l.kpi_vencidas) || 0), 0))], ["Lotes em atraso", est.total.atr], ["Quitados", est.total.qt]]);
  if (doc === "Apresentação da reunião trimestral") f.secao("Pauta da reunião").par("1. Vendas e estoque do trimestre\n2. Carteira e inadimplência\n3. Andamento da obra\n4. Plano comercial do próximo trimestre");
}

function contas(f, doc, C, D, h, comp) {
  const core = require("./parceiro-core");
  const lista = D.dfc(h, C.id);
  const m = lista.find((x) => x.mes === comp) || lista[lista.length - 1];
  const L = D.lotesRel(h, C.id);
  const masc = (s) => String(s || "").replace(/(\w)\w*/g, "$1***");
  if (doc === "Comunicado de distratos") {
    const vd = D.vendasDistratos(h, C.id).distratos.filter((x) => x.cancellationDate.slice(0, 7) <= m.mes).slice(-12);
    f.par("Comunicamos os distratos registrados nos últimos meses. Os lotes voltaram ao estoque e estão disponíveis para venda.");
    f.secao("Distratos").tabela(["Contrato", "Data do contrato", "Cancelamento", "Valor"], vd.map((x) => [x.number, dataBr(x.contractDate), dataBr(x.cancellationDate), brl(x.value)]));
    return;
  }
  if (doc === "Comunicado de inadimplência") {
    const atr = L.filter((l) => l.rel_fin === "inadimplente").sort((a, b) => b.kpi_vencidas - a.kpi_vencidas).slice(0, 25);
    f.par("Lotes com parcelas vencidas na data da posição. A cobrança segue a régua: lembrete, negociação e, após 90 dias, notificação.");
    f.kpis([["Lotes em atraso", L.filter((l) => l.rel_fin === "inadimplente").length], ["Valor vencido", brl(L.reduce((t, l) => t + (Number(l.kpi_vencidas) || 0), 0))]]);
    f.secao("Maiores atrasos").tabela(["Lote", "Cliente", "Vencido"], atr.map((l) => [l.name, masc(l.customer_name), brl(l.kpi_vencidas)]), [f.L * 0.25, f.L * 0.45, f.L * 0.3]);
    return;
  }
  f.kpis([["Entradas", brl(m.entrada)], ["Saídas", brl(-m.saida)], ["Resultado", brl(m.resultado)], ["A distribuir", brl(m.aDistribuir)]]);
  f.secao("Entradas de " + mesTxt(m.mes)).tabela(["Grupo", "Valor"], m.entradas.map((g) => [g.grupo, brl(g.valor)]), [f.L * 0.7, f.L * 0.3], { total: ["Total", brl(m.entrada)] });
  f.secao("Saídas").tabela(["Grupo", "Valor"], m.saidas.map((g) => [g.grupo, brl(-g.valor)]), [f.L * 0.7, f.L * 0.3], { total: ["Total", brl(-m.saida)] });
  f.secao("Saldo").campos([["Saldo anterior", brl(m.saldoAnterior)], ["Resultado do mês", brl(m.resultado)], ["Distribuído", brl(m.aDistribuir)], ["Saldo final", brl(m.saldoFinal)]], 4);
  f.secao("Repasse em " + dataBr(m.dataRepasse)).tabela(["Sócio", "%", "Valor"], m.repasses.filter((r) => doc !== "Memória de cálculo do repasse" || r.socioId === "D1").map((r) => [r.nome, r.pct + "%", brl(r.valor)]), [f.L * 0.5, f.L * 0.2, f.L * 0.3]);
  if (doc === "Memória de cálculo do repasse") {
    f.secao("Memória de cálculo").par("Resultado do mês " + brl(m.resultado) + " × 90% distribuível = " + brl(m.aDistribuir) + ". Participação do terrenista: 40% = " + brl(m.aDistribuir * 0.4) + ". Os 10% restantes ficam como reserva de caixa da SPE.");
  }
  if (doc === "Prestação de contas completa (anexo)") {
    const ds = D.despesas(h, C.fases.map((x) => x.cc)).filter((b) => b.payments[0].paymentDate.slice(0, 7) === m.mes);
    f.secao("Pagamentos do mês").tabela(["Data", "Credor", "Conta", "Valor"], ds.map((b) => [dataBr(b.payments[0].paymentDate), b.creditorName, b.paymentsCategories[0].financialCategoryName, brl(b.payments[0].netAmount)]), [f.L * 0.15, f.L * 0.35, f.L * 0.3, f.L * 0.2], { dir: [false, false, false, true] });
    f.secao("Últimos meses").tabela(["Mês", "Entradas", "Saídas", "Resultado"], lista.map((x) => [mesTxt(x.mes), brl(x.entrada), brl(-x.saida), brl(x.resultado)]));
  }
  void core;
}

function obras(f, doc, C, D, h) {
  const core = require("./parceiro-core");
  const o = D.obraLinhas(h, C.id);
  const lista = core.resumoObras(o.acomps, o.raos, h);
  lista.forEach((ob) => {
    f.secao(ob.nome).kpis([["Avanço físico real", pct(ob.fisReal)], ["Planejado", pct(ob.fisPlan)], ["Entrega prevista", dataBr(ob.entrega)]]);
    D.etapas(ob.id).forEach((e) => f.barra(e.nome, e.pct, e.pct >= 99.95 ? "#16a34a" : e.pct > 0 ? "#f59e0b" : "#cbd5e1"));
    f.y += 6;
  });
  if (doc.startsWith("Termo de verificação")) {
    f.secao("Termo").par("A prefeitura vistoriou as obras de infraestrutura executadas (terraplenagem, drenagem, água, esgoto, guias e sarjetas, pavimentação, rede elétrica e iluminação) e verificou que foram realizadas conforme o projeto aprovado (exemplo).");
    f.assinaturas(["Prefeitura (exemplo)", "Responsável técnico", "Empreendedor Exemplo"]);
  } else f.secao("Comentários da engenharia").par("Equipes de pavimentação e rede elétrica mobilizadas. Chuvas acima da média em um dos meses atrasaram a terraplenagem em uma semana, já recuperada.");
}

function reunioes(f, doc, C, D, h) {
  if (doc === "Calendário de comunicação") {
    const lin = [];
    for (let k = 1; k <= 6; k++) { const d = new Date(h.slice(0, 7) + "-15T12:00:00Z"); d.setUTCMonth(d.getUTCMonth() + k); const ym = d.toISOString().slice(0, 7);
      lin.push([mesTxt(ym), "Dia 12", "Prestação de contas"], [mesTxt(ym), "Dia 15", "Repasse"]); if (k % 3 === 0) lin.push([mesTxt(ym), "Dia 20", "Reunião trimestral"]); }
    f.secao("Próximos 6 meses").tabela(["Mês", "Data", "Evento"], lin, [f.L * 0.3, f.L * 0.2, f.L * 0.5], { dir: [false, false, false] });
    return;
  }
  if (doc === "Comunicado geral") {
    f.par("Prezados parceiros,", { negrito: true });
    f.par("Informamos que a partir deste mês todos os documentos da parceria (contratos, prestações de contas, relatórios de vendas e informes de obra) ficam disponíveis no Portal do parceiro, organizados em pastas. Os avisos de publicação chegam por e-mail.");
    f.par("Seguimos à disposição pelo gerente de conta.");
    f.par("Moura Leite · Gerência de contas", { cor: CINZA });
    return;
  }
  f.campos([["Data", dataBr(h)], ["Local", "Sede da Moura Leite e online"], ["Participantes", "Terrenista Exemplo, Empreendedor Exemplo, Gerente de conta"], ["Empreendimento", C.fases.map((x) => x.curto).join(" e ")]]);
  f.secao("Pauta").par("1. Vendas e estoque do período\n2. Prestação de contas e repasses\n3. Andamento da obra e próximos marcos\n4. Plano comercial e campanhas\n5. Assuntos gerais");
  if (doc === "Ata de reunião") {
    f.secao("Deliberações").par("1. Aprovada a nova tabela de preços com reajuste de 4% nas quadras de maior procura.\n2. Mantido o repasse no dia 15.\n3. Engenharia apresentará o cronograma atualizado na próxima reunião.");
    f.assinaturas(["Terrenista Exemplo", "Empreendedor Exemplo", "Gerente de conta"]);
  }
}

const POR_PASTA = { "01": contratual, "02": projeto, "03": comercial, "04": vendas, "05": contas, "06": obras, "07": reunioes };

/** PDF do documento `doc` (linha de DEMO.documentos) para o cenário `C`. */
function gerar(docRow, C, D, hoje, marca) {
  const h = String(hoje).slice(0, 10);
  const titulo = docRow.documento + (docRow.competencia ? " · " + mesTxt(docRow.competencia) : "");
  const f = folha(titulo, C.fases.map((x) => x.curto).join(" e ") + " · " + C.local + " · publicado em " + dataBr(docRow.publicado_em), C, marca);
  (POR_PASTA[docRow.pasta] || reunioes)(f, docRow.documento, C, D, h, docRow.competencia);
  return f.gerar();
}

module.exports = { gerar };
