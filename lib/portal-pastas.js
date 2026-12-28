/**
 * 14/12/2026: as 7 pastas da biblioteca do Portal do parceiro (manual orientativo feito com o diretor), para o
 * servidor e o app. Cópia fiel de js/parceiros/portal-parceiro.js (PASTAS): mudou lá, mude aqui.
 */
const PASTAS = [
    { id: "01", nome: "Documentos cadastrais e contratuais", area: "novos_negocios", areaNome: "Novos Negócios e Jurídico", icone: "file-signature", quando: "Na assinatura e a cada alteração",
      docs: ["Contrato de parceria", "Aditamento", "Contrato coligado", "Contrato social da SPE", "Acordo de sócios", "Matrícula e certidões do imóvel", "Procuração", "Quadro-resumo do contrato"] },
    { id: "02", nome: "Projeto e aprovação", area: "projetos", areaNome: "Projetos", icone: "drafting-compass", quando: "Mensal e a cada marco", mensal: true,
      docs: ["Masterplan aprovado", "Relatório mensal de aprovação", "Marco: diretrizes", "Marco: GRAPROHAB", "Marco: aprovação", "Marco: registro", "Marco: TVO", "Marco: LO"] },
    { id: "03", nome: "Produto e comercial", area: "comercial", areaNome: "Comercial", icone: "palette", quando: "A cada entrega e a cada nova tabela",
      docs: ["Branding", "Concepção do produto", "Ponderação", "Tabela e políticas comercial e de crédito (com aceite)", "Plano de lançamento", "Kit pré-lançamento", "Campanha"] },
    { id: "04", nome: "Vendas", area: "comercial", areaNome: "Comercial, com o Financeiro", icone: "trending-up", quando: "Mensal e trimestral", mensal: true,
      docs: ["Relatório mensal de vendas", "Apresentação da reunião trimestral"] },
    { id: "05", nome: "Prestação de contas", area: "financeiro", areaNome: "Financeiro", icone: "receipt", quando: "Mensal, até o prazo do contrato", mensal: true,
      docs: ["Resumo mensal da prestação de contas", "Prestação de contas completa (anexo)", "Memória de cálculo do repasse", "Comunicado de distratos", "Comunicado de inadimplência"],
      individuais: ["Memória de cálculo do repasse"] },
    { id: "06", nome: "Obras", area: "engenharia", areaNome: "Engenharia", icone: "hard-hat", quando: "Sob demanda e na conclusão",
      docs: ["Informe de obra", "Termo de verificação de obras (TVO)"] },
    { id: "07", nome: "Reuniões e comunicados", area: "gerente", areaNome: "Gerente de conta", icone: "messages-square", quando: "A cada reunião ou comunicado",
      docs: ["Pauta de reunião", "Ata de reunião", "Calendário de comunicação", "Comunicado geral"] }
  ];
module.exports = { PASTAS };
