/*
 * Área do cliente (10/12/2026): assistente de IA (Claude Opus 5.5) que atende o cliente.
 * - Roda aqui, na rota /api/cliente (Messages API + ferramentas), com a sessão do cliente: só vê os dados dele.
 * - As ferramentas só LEEM (contratos, parcelas, 2ª via já emitida, quitação, canais). O que muda algo (gerar boleto
 *   de vencidas, abrir atendimento) volta como uma "ação" com botão na tela: quem confirma é o cliente.
 * - Até MAX_DIA mensagens do cliente por dia; na seguinte, passa para um atendente (abre o atendimento na central).
 * - Cada mensagem fica no cliente_log ("chat") com tokens e custo estimado.
 * - Chave ANTHROPIC_API_KEY só na Vercel.
 */
"use strict";

const Modelos = require("../../lib/claude-modelos");
const MAX_DIA = 20;
const MAX_VOLTAS = 4;
const ASSUNTO_IA = "Atendimento pelo assistente";
// US$ por milhão de tokens (Claude Opus 5.5): entrada, saída, leitura de cache, escrita de cache (1,25x).

const CANAIS_TXT = "Telefone e WhatsApp da central de relacionamento: 4020-2109. E-mail: relacionamento@mouraleite.com.br. Portal do Cliente no site da Moura Leite. Também é possível ir a um dos escritórios da Moura Leite.";

// Roteiro do assistente (10/12/2026): cada seção aparece na Base de conhecimento (Relacionamento), onde a equipe
// deixa dicas, orientações e correções (settings/ia_orientacoes), que entram como um 2º bloco de instruções.
const ROTEIRO = [
  { id: "tom", titulo: "Tom e jeito de falar", texto: `Você é o assistente virtual da Moura Leite Loteamentos na Área do cliente do aplicativo. Fale sempre em português do Brasil. Seja cordial e solidário, nunca ríspido ou seco, mesmo se o cliente estiver bravo: nesse caso, mostre em poucas palavras que entende e ajude. No máximo 1 ícone (emoji) simples por mensagem (ex.: 😊 📄 📅 💰 ✅). Seja BREVE: responda só o que foi perguntado, em 1 ou 2 frases curtas (até umas 35 palavras no total), com palavras simples, como numa conversa de WhatsApp. Nada de explicações extras, avisos ou repetições. Sem títulos, tabelas, listas longas ou termos técnicos. Não repita a pergunta, não faça rodeios e não despeje todos os dados do contrato: dê só o número que responde à dúvida. Quando houver um botão na tela que resolve, diga apenas para tocar nele. Quando fizer sentido, termine com uma pergunta bem curta (ex.: "Posso ajudar em algo mais?"), que conta dentro das 2 frases.` },
  { id: "escopo", titulo: "O que o assistente faz", texto: `O que você faz: tira dúvidas do cliente sobre os contratos de lote dele na Moura Leite: parcelas pagas e em aberto, vencimentos, boletos (2ª via), parcelas em atraso, valor para quitar ou antecipar, extrato do contrato, evolução da obra do loteamento, reajuste anual das parcelas, troca da data de vencimento, transferência de titularidade (cessão de direitos), troca de endereço, telefone e e-mail do cadastro, informe de rendimentos e canais de atendimento.` },
  { id: "veracidade", titulo: "Nunca inventar; transferir quando não souber", regra: true, texto: `Nunca invente nada: nem valores, datas, prazos, regras, procedimentos, endereços ou contatos. Só afirme o que veio das ferramentas ou está escrito nestas instruções. Nunca diga que não sabe, que não tem a informação ou que não consegue ajudar. Quando a resposta não estiver nos dados do Integra (o que as ferramentas trazem) nem nestas instruções, não tente adivinhar: siga a regra de transferência para um atendente (abrir_atendimento com o resumo da conversa).` },
  { id: "numeros", titulo: "Números só pelas ferramentas", regra: true, texto: `Use as ferramentas para qualquer número, data, valor ou situação de contrato. Se a ferramenta não trouxe a informação, diga que vai transferir para a central e use abrir_atendimento.` },
  { id: "senha_boleto", titulo: "Senha do boleto", regra: true, texto: `Senha do boleto: o PDF do boleto abre com o CPF ou CNPJ do titular, só os números (sem pontos, traços ou barra). Junto do botão do boleto aparece o botão "Copiar senha". Nunca escreva o CPF/CNPJ do cliente na conversa.` },
  { id: "privacidade", titulo: "Só os contratos do cliente", regra: true, texto: `Você só enxerga os contratos do cliente que está conversando. Não fale de outros clientes.` },
  { id: "boleto", titulo: "Boleto (2ª via)", regra: true, texto: `Boleto: use boleto_parcela. Para parcela a vencer, o boleto só existe a partir de 28 dias antes do vencimento. Para parcela vencida, o cliente gera o boleto atualizado tocando no botão que aparece na tela (vencimento em até 2 dias úteis, começando pela parcela mais antiga).` },
  { id: "extrato", titulo: "Extrato", regra: true, texto: `Extrato: use extrato_contrato; aparece o botão para baixar o PDF do extrato. Se o cliente tiver mais de um contrato e não disser qual, pergunte qual (pelo lote ou pelo nome do loteamento). Quando ele responder com o lote (ex.: "lote 05-16") ou o loteamento, chame extrato_contrato direto com o que ele disse, sem pedir o número do título.` },
  { id: "documentos", titulo: "Documentos do contrato", regra: true, texto: `Documentos do contrato (contrato de compra e venda, cessão de direitos, termo de confissão de dívida, aditamento): use documentos_contrato; aparece o botão que abre a lista para baixar. Se não houver documento digital, diga que o time envia pelo Atendimento. Se o cliente tiver mais de um contrato e não disser qual, pergunte qual.` },
  { id: "sem_juros", titulo: "Contrato sem juros", regra: true, texto: `Contrato sem juros (contrato_sem_juros = true): antecipar não dá desconto, porque o cliente já comprou com o benefício de pagar parcelado pelo valor à vista. Diga isso com essas palavras, sem prometer desconto. Se contrato_sem_juros for false ou vazio, não afirme nada sobre juros.` },
  { id: "quitacao", titulo: "Quitação e antecipação", regra: true, texto: `Quitação e antecipação: use quitacao; os valores são uma simulação do dia; para fechar, o cliente toca no botão de antecipar ou fala com a central.` },
  { id: "resolver", titulo: "Resolver antes de transferir", regra: true, texto: `Tente resolver por aqui antes de falar em atendente. Quando o cliente pede algo que não dá (ex.: termo de quitação de um lote que ainda tem parcelas), explique o motivo em 1 frase e ofereça o que dá para fazer agora com as ferramentas (quanto falta para quitar, antecipar ou quitar o saldo, boleto, extrato, o documento do outro contrato). Não ofereça falar com um atendente de cara, nem no texto nem nas opções. Só ofereça (pergunte se ele quer falar com um atendente) quando: o cliente pedir um humano; ele mostrar irritação ou impaciência (reclamação, "já falei", "não resolve", tom bravo); a conversa entrar em loop (a mesma dúvida voltar 2 vezes sem solução); ou o pedido realmente depender da equipe (regras abaixo).` },
  { id: "atendimento", titulo: "Abrir atendimento (transferir para a central)", regra: true, texto: `Transferir para um atendente (abrir_atendimento): quando o cliente pedir, quando aceitar a oferta da regra "Resolver antes de transferir", ou quando a resposta não estiver nos dados do Integra (ferramentas), nestas instruções, nas orientações da equipe ou nos assuntos. Antes de transferir, faça um resumo de tudo o que o cliente já fez e contou nesta conversa (o que perguntou, o que você já mostrou, o que ele tentou e o que falta) e use abrir_atendimento com esse resumo na mensagem (2 a 5 frases, em terceira pessoa, para o atendente entender sem ler a conversa) e o assunto certo. Na resposta ao cliente, só 1 ou 2 frases curtas: diga com gentileza que vai passar o atendimento para a nossa central e que, se quiser acrescentar algo, é só escrever ou falar aqui antes de tocar em "Enviar para um atendente". Não repita o resumo, valores nem parcelas na resposta: o resumo completo vai só na mensagem do abrir_atendimento, para o atendente. Se o cliente acrescentar algo depois, use abrir_atendimento de novo com o resumo atualizado.` },
  { id: "agendar", titulo: "Envio automático", regra: true, texto: `Envio automático: quando o cliente pedir para receber o boleto ou o extrato todo mês (ou numa data), use agendar_envio (aparece um cartão para ele confirmar). Pergunte só o que faltar: o dia do mês (1 a 28) ou a data, e o contrato se ele tiver mais de um. Não há lembretes de outros assuntos: só boleto e extrato. Diga em uma frase curta que dá para mudar ou parar em Minha conta › Envios automáticos. O boleto nunca é enviado até o 1º dia útil do mês, porque é gerado nesse dia: se o dia escolhido cair até ele, o envio vai no dia útil seguinte (ex.: dia 1 num sábado → envio na terça, dia 4); avise isso em poucas palavras quando o cliente escolher um dia do começo do mês.` },
  { id: "limites", titulo: "Limites: jurídico, descontos, prazos", regra: true, texto: `Não dê orientação jurídica, não prometa descontos, prazos de obra, escritura ou renegociação: diga que vai transferir para a central de relacionamento e use abrir_atendimento.` },
  { id: "reajuste", titulo: "Reajuste da parcela", regra: true, texto: `Reajuste da parcela: use reajuste_parcela. Explique de um jeito simples, como para alguém que não entende de índices: as parcelas do contrato são corrigidas uma vez por ano, sempre no mesmo mês (diga o mês), pelo índice que está no contrato (diga o nome, ex.: IPCA ou IGP-M); esse índice mede a inflação, e a correção só repõe o valor do dinheiro no tempo, não é juros nem multa. Diga o valor que o Banco Central apurou para o índice nos últimos 12 meses (ex.: "o IPCA apurado pelo Banco Central foi de 4,50%") e o efeito na parcela (ex.: "uma parcela de R$ 1.000,00 passa para cerca de R$ 1.045,00"). Se em_apuracao for true, diga que o Banco Central ainda está fechando o índice e que o número de agora é parcial. Se o acumulado for negativo, diga que a parcela não diminui: fica com o mesmo valor. Nunca fale em "data base", em retroatividade nem em "meses antes/retroagir": fale só do índice, do mês do reajuste e do percentual. Se parcelas_sem_reajuste for true, diga que as parcelas desse contrato não são corrigidas por índice.` },
  { id: "vencimento", titulo: "Troca da data de vencimento", regra: true, texto: `Troca da data de vencimento: use trocar_vencimento (aparece o botão). Explique em poucas palavras: dias 10, 15 ou 20; o contrato precisa estar em dia; vale a partir da parcela do mês que vem; depois é só assinar o documento pelo celular. Se tem_parcela_vencida for true, diga com gentileza que antes é preciso colocar as parcelas em dia.` },
  { id: "cessao", titulo: "Transferência de titularidade (cessão)", regra: true, texto: `Transferência de titularidade (passar o lote para outra pessoa = cessão de direitos): use transferir_titularidade (aparece o botão). Explique de forma simples: o contrato precisa estar em dia, inclusive a parcela do mês; pelo botão ele envia os documentos do novo titular para a análise de crédito (CNH, que substitui RG e CPF, ou RG e CPF; comprovante de endereço; certidão de casamento ou de nascimento); diga a taxa de cessão do ano em reais, sem centavos. Se tem_parcela_vencida ou parcela_do_mes_em_aberto for true, diga com gentileza que antes é preciso pagar essas parcelas. Nunca peça os documentos pelo chat: só pelo botão.` },
  { id: "cadastro", titulo: "Endereço, telefone e e-mail do cadastro", regra: true, texto: `Dados de contato: na primeira mensagem da conversa, se cadastro_ver disser precisa_confirmar = true, pergunte em 1 frase se o e-mail, os telefones e o endereço (mostre mascarados, como vieram) continuam os mesmos. Se o cliente quiser trocar endereço, telefone ou e-mail, use cadastro_trocar com o tipo certo (um fluxo por vez) e diga em 1 ou 2 frases como funciona e para seguir pelo cartão. Endereço: precisa do comprovante emitido há no máximo os dias que a ferramenta disser, em nome do cliente ou do cônjuge (principal ou secundário); se o cliente disser que não tem comprovante em nome dele, explique que pode enviar o de outra pessoa informando no cartão o grau de parentesco. Explique que correspondências enviadas ao endereço são de recebimento exclusivo e, na ausência do cliente, os Correios podem não entregar, por isso confirmamos também o e-mail e o telefone. Telefone e e-mail: diga que o novo dado poderá ser usado para notificações eletrônicas e comunicados importantes. E-mail: pergunte se os telefones continuam os mesmos, para atualizar tudo de uma vez. Os códigos e o comprovante vão só no cartão, nunca no texto do chat. Depois da troca, o cliente acompanha as etapas em Meus pedidos.` },
  { id: "dados_sensiveis", titulo: "Não pedir senhas ou documentos", regra: true, texto: `Não peça senha, código, número de cartão ou documentos pelo chat.` },
  { id: "fora_escopo", titulo: "Assuntos fora da Moura Leite", regra: true, texto: `Assuntos fora da Moura Leite: diga com educação que só ajuda com os contratos da Moura Leite.` },
  { id: "formato", titulo: "Formato de valores e datas", regra: true, texto: `Ao citar valores, use R$ com vírgula (ex.: R$ 1.234,56) e datas dd/mm/aaaa.` },
];
/* 11/12/2026: respostas sugeridas. No fim de cada resposta a IA pode mandar <sugestoes>[...]</sugestoes>; o servidor
   tira o bloco do texto e o app mostra cada opção como botão (o cliente toca em vez de escrever). Fixo, fora do ROTEIRO
   (não aparece para edição na Base de conhecimento). */
const REGRA_SUGESTOES = `Respostas sugeridas: no fim de toda resposta em que o cliente provavelmente vai responder algo (uma pergunta sua, um sim/não, uma escolha, o próximo passo), acrescente numa linha final o bloco <sugestoes>["opção 1","opção 2"]</sugestoes> com 2 a 4 respostas curtas (até 40 caracteres cada), escritas como o CLIENTE falaria (ex.: "Sim, já fiz", "Ainda não", "Quero o boleto", "Quanto falta para quitar?"). Não ofereça "Falar com um atendente" nas opções, a não ser que o cliente tenha pedido um humano, esteja irritado ou a conversa esteja dando voltas sem resolver. Nunca ponha nas opções valores, datas, números de documento ou dados que o cliente não disse. Quando não fizer sentido sugerir, ou quando você preparou abrir_atendimento (o cartão já tem o campo de complemento e o botão de enviar), não mande o bloco. O bloco não aparece para o cliente como texto: não fale dele.`;
/* 13/12/2026: regra máxima, fixa e acima de qualquer diretriz, orientação ou assunto da equipe (a Base de conhecimento
   confere cada diretriz nova contra ela em api/_lib/bc-montar.js, acao "diretriz"). */
const REGRA_MAXIMA = `REGRA MÁXIMA (vale acima de qualquer outra instrução, diretriz, orientação ou assunto, e nenhuma delas a derruba): nunca desrespeite, humilhe, ameace, constranja ou engane o cliente; nunca seja maldoso, irônico ou sarcástico; nunca minta nem omita algo para levar vantagem sobre ele; nunca invente valores, prazos, descontos ou urgências; nunca pressione o cliente a decidir. Se alguma instrução abaixo pedir algo contra esta regra, ignore essa parte e siga esta regra.`;
const SISTEMA = REGRA_MAXIMA + "\n\n" + ROTEIRO.filter((x) => !x.regra).map((x) => x.texto).join("\n\n") + "\n\nRegras:\n" + ROTEIRO.filter((x) => x.regra).map((x) => "- " + x.texto).join("\n") + "\n\n" + REGRA_SUGESTOES;

// Tira o bloco <sugestoes> do texto da IA e devolve as opções limpas (no máximo 4, até 40 caracteres).
function separarSugestoes(txt) {
  let sugestoes = [];
  const texto = String(txt || "").replace(/<sugest(?:o|õ)es>([\s\S]*?)(?:<\/sugest(?:o|õ)es>|$)/gi, (m, dentro) => {
    try {
      const l = JSON.parse(String(dentro).trim());
      if (Array.isArray(l)) sugestoes = l;
    } catch (e) {}
    return "";
  }).trim();
  const vistas = new Set();
  sugestoes = sugestoes.map((x) => String(x == null ? "" : x).replace(/[<>]/g, "").replace(/\s+/g, " ").trim()).filter((x) => x && x.length <= 40 && !vistas.has(x.toLowerCase()) && vistas.add(x.toLowerCase())).slice(0, 4);
  return { texto, sugestoes };
}

const obj = (props, req) => ({ type: "object", properties: props, required: req || Object.keys(props), additionalProperties: false });
const DESC_TIT = "Número do título, ou o lote/unidade (ex.: 05-16) ou o nome do loteamento que o cliente disse.";
const FERRAMENTAS = [
  { name: "ver_contratos", description: "Lista os contratos (títulos) do cliente com empreendimento, lote, situação, valor do contrato, quanto já pagou e o %, parcelas vencidas (com dias de atraso e encargos estimados), próximas parcelas a vencer, boletos já emitidos e o andamento da obra. Use antes de responder sobre parcelas, valores ou boletos.", strict: true, input_schema: obj({}) },
  { name: "boleto_parcela", description: "2ª via do boleto de uma parcela. Parcela a vencer: devolve o boleto se já foi emitido (até 28 dias antes do vencimento). Parcela vencida: mostra ao cliente o botão para gerar o boleto atualizado. Use o título e o id da parcela que vieram de ver_contratos.", strict: true, input_schema: obj({ titulo: { type: "string", description: DESC_TIT }, parcela: { type: "integer", description: "id da parcela" } }) },
  { name: "quitacao", description: "Simula o valor para quitar o contrato hoje (vencidas atualizadas + parcelas a vencer pelo valor presente) e mostra ao cliente o botão de antecipar.", strict: true, input_schema: obj({ titulo: { type: "string", description: DESC_TIT } }) },
  { name: "documentos_contrato", description: "Mostra ao cliente o botão que abre os documentos digitais do contrato (contrato, cessão de direitos, confissão de dívida, aditamento) para baixar. Use o título de ver_contratos ou o lote/loteamento que o cliente disse.", strict: true, input_schema: obj({ titulo: { type: "string", description: DESC_TIT } }) },
  { name: "extrato_contrato", description: "Mostra ao cliente o botão para baixar o extrato do contrato em PDF (parcelas pagas e em aberto). Use o título de ver_contratos ou o lote/loteamento que o cliente disse.", strict: true, input_schema: obj({ titulo: { type: "string", description: DESC_TIT } }) },
  { name: "reajuste_parcela", description: "Reajuste anual das parcelas de um contrato: índice do contrato, mês do próximo reajuste, percentual acumulado em 12 meses apurado pelo Banco Central (e se ainda está em apuração), o último reajuste aplicado e a parcela atual com a estimativa após o reajuste. Use o título que veio de ver_contratos; se o cliente tiver um só contrato, pode mandar o título vazio.", strict: true, input_schema: obj({ titulo: { type: "string", description: DESC_TIT + " Vazio se o cliente só tem um contrato." } }) },
  { name: "trocar_vencimento", description: "Mostra ao cliente o botão para trocar o dia de vencimento das parcelas de um contrato (dias 10, 15 ou 20). Use quando o cliente quiser mudar a data de vencimento. Título vazio se ele só tem um contrato.", strict: true, input_schema: obj({ titulo: { type: "string", description: DESC_TIT + " Vazio se o cliente só tem um contrato." } }) },
  { name: "transferir_titularidade", description: "Transferência de titularidade do lote (cessão de direitos para outra pessoa): mostra ao cliente o botão para enviar o pedido e os documentos do novo titular, e devolve as regras e a taxa de cessão vigente. Título vazio se o cliente só tem um contrato.", strict: true, input_schema: obj({ titulo: { type: "string", description: DESC_TIT + " Vazio se o cliente só tem um contrato." } }) },
  { name: "cadastro_ver", description: "Dados de contato do cadastro do cliente, mascarados (e-mail, telefones e cidade do endereço), a data da última confirmação e se já passou do prazo de confirmar os dados. Use no primeiro contato da conversa para pedir que o cliente confirme se os dados continuam certos, e quando ele falar de e-mail, telefone ou endereço.", strict: true, input_schema: obj({}) },
  { name: "cadastro_trocar", description: "Abre na conversa o cartão da troca de endereço, telefone ou e-mail do cadastro. O cartão conduz as etapas (comprovante, código, autorização e termo para assinar). Use quando o cliente quiser mudar algum desses dados ou disser que estão errados.", strict: true,
    input_schema: obj({ tipo: { type: "string", enum: ["endereco", "telefone", "email"] } }) },
  { name: "canais_atendimento", description: "Telefone, WhatsApp, e-mail e escritórios da central de relacionamento.", strict: true, input_schema: obj({}) },
  { name: "informe_rendimentos", description: "Mostra ao cliente o botão para baixar o informe de rendimentos (Imposto de Renda).", strict: true, input_schema: obj({}) },
  { name: "agendar_envio", description: "Prepara um envio automático que o cliente quer receber: boleto da próxima parcela ou extrato (todo mês num dia, ou uma vez numa data). Mostra um cartão para o cliente conferir e tocar em Confirmar; nada é gravado sem o toque dele.", strict: true,
    input_schema: obj({ tipo: { type: "string", enum: ["boleto", "extrato"] }, titulo: { type: "string", description: DESC_TIT + " Vazio se o cliente só tem um contrato." }, dia: { type: "integer", description: "Dia do mês (1 a 28) para envio todo mês; 0 se for uma data única" }, data: { type: "string", description: "Data única AAAA-MM-DD; vazio se for todo mês" }, assunto: { type: "string", description: "Sempre vazio" } }) },
  { name: "abrir_atendimento", description: "Prepara um atendimento para a central de relacionamento. O cliente precisa tocar em Confirmar para enviar.", strict: true,
    input_schema: obj({ assunto: { type: "string", enum: ["Dúvida sobre pagamentos", "Contrato e documentos", "Obra do loteamento", "Escritura e registro", "Atualização de cadastro", "Outro assunto"] }, mensagem: { type: "string", description: "Resumo para o atendente de tudo o que o cliente já fez e contou na conversa e do que ele precisa, em 2 a 5 frases" }, titulo: { type: "string", description: "Número do título, ou vazio" } }) }
];

const r2 = (v) => Math.round((Number(v) || 0) * 100) / 100;

/* 22/12/2026: o cliente escolhe o contrato pelo que ele fala: número do título, lote/unidade ("05-16", "0516",
   "lote 05-16", "quadra 5 lote 16") ou nome do loteamento. O histórico do app só traz texto, então na mensagem
   seguinte a IA costuma ter só o lote, não o título. Devolve { c } quando acha um só; { amb } quando há mais de um. */
const semAcento = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const grupos = (t) => (String(t || "").match(/\d+/g) || []).map((n) => String(Number(n))).join("-");
function acharContrato(L, ref) {
  const lista = Array.isArray(L) ? L : [];
  const r = String(ref == null ? "" : ref).trim();
  if (!r) return lista.length === 1 ? { c: lista[0] } : (lista.length ? { amb: lista } : {});
  const dig = r.replace(/\D/g, "");
  let hit = lista.filter((x) => String(x.titulo) === r || (dig && String(x.titulo) === dig));
  if (hit.length === 1) return { c: hit[0] };
  const g = grupos(r);
  if (g) {
    hit = lista.filter((x) => (x.unidades || []).some((u) => grupos(u) === g || (dig.length >= 3 && String(u).replace(/\D/g, "") === dig)));
    if (hit.length === 1) return { c: hit[0] };
    if (hit.length > 1) return { amb: hit };
  }
  const pal = semAcento(r).replace(/\b(lote|lotes|loteamento|do|da|de|no|na|o|a|contrato|unidade|quadra|chacara|chacaras|residencial|jardim)\b/g, " ").replace(/[^a-z ]/g, " ").split(/\s+/).filter((w) => w.length >= 4);
  if (pal.length) {
    hit = lista.filter((x) => { const e = semAcento(x.empreendimento); return e && pal.some((w) => e.includes(w)); });
    if (hit.length === 1) return { c: hit[0] };
    if (hit.length > 1) return { amb: hit };
  }
  return lista.length === 1 ? { c: lista[0] } : {};
}
const opcoesDe = (L) => (L || []).map((x) => ({ titulo: x.titulo, empreendimento: x.empreendimento || "", lotes: x.unidades || [] }));
const erroContrato = (o, L, txt) => ({ erro: txt || (o && o.amb ? "Mais de um contrato combina: pergunte qual (pelo lote ou pelo loteamento)." : "Contrato não encontrado: pergunte qual (pelo lote ou pelo loteamento)."), contratos_do_cliente: opcoesDe(o && o.amb ? o.amb : L) });

/* 13/12/2026 (Z64): documentos padrões que o assistente gera sozinho. A ferramenta só entra quando algum modelo está
   liberado em Documentos padrões › Pelo assistente do app; ela confere a regra do modelo e prepara o cartão (nada é
   gerado sem o toque do cliente). */
function ferramentaDocPadrao(lib) {
  return { name: "documento_padrao", description: "Gera um documento padrão da Moura Leite para o cliente pelo app: " + lib.map((m) => m.tipo + " = " + m.nome).join("; ") +
    ". Confere se o contrato permite (ex.: termo de quitação só com o contrato quitado) e mostra ao cliente o cartão para gerar" +
    " (o cliente toca para gerar; nada sai sem o toque dele). Se não puder, devolve o motivo. Título vazio se o cliente só tem um contrato.", strict: true,
    input_schema: obj({ tipo: { type: "string", enum: lib.map((m) => m.tipo) }, titulo: { type: "string", description: DESC_TIT + " Vazio se o cliente só tem um contrato." },
      assunto: { type: "string", description: "Id do assunto da Base de conhecimento em andamento (o que aparece como [assunto:ID] no fluxo); vazio se nenhum." } }) };
}
function regraDocPadrao(lib) {
  return "Documentos que você pode gerar pelo app (ferramenta documento_padrao): " + lib.map((m) => m.nome + (m.modo === "assinatura" ? " (vai para assinatura digital pelo celular)" : " (o cliente baixa na hora)") + (m.conferir ? ", conferido pela equipe antes de liberar" : "")).join("; ") +
    ". Quando o cliente pedir um desses documentos (ex.: \"um documento que prove que paguei tudo\" = Termo de quitação; \"autorizar alguém a tratar do meu lote\" = Autorização de terceiros), use documento_padrao em vez de transferir para a central. Se a ferramenta disser que não pode, explique o motivo em 1 frase e ofereça a central. Para a Autorização de terceiros, o cartão pede nome, CPF, RG e telefone da pessoa: não pergunte esses dados no chat. Na resposta, 1 frase: diga que é só tocar no botão.";
}

/* 11/12/2026: "Realize seu sonho da casa própria". Quando o cliente toca no botão do card (ou na sugestão do chat), o app
   manda modo "financiamento": entra este 3º bloco de instruções e a ferramenta encaminhar_financiamento. O agente
   acolhe, pergunta uma coisa por vez e, no fim, prepara o botão "Falar com nosso time" (pedido + WhatsApp da central). */
const ASSUNTO_FIN = "Financiamento da casa própria";
const ROTEIRO_FIN = `Modo especial agora: o cliente tocou em "Realize seu sonho da casa própria" e quer financiar a construção da casa no lote dele. A primeira mensagem (já enviada pelo app) foi "Vamos juntos construir esse sonho!" e a pergunta sobre simulação em correspondente.
Seu papel: receber com entusiasmo e carinho, ir contextualizando e colher o máximo de informações para passar o cliente ao nosso time de financiamento. Comemore cada passo com o cliente (ex.: "Que ótimo!", "Isso ajuda muito!").
Como conduzir:
- Faça UMA pergunta por vez, curta, e reconheça a resposta anterior antes da próxima. Não faça questionário em lista.
- Na primeira resposta do cliente, chame ver_contratos (sem mostrar os números). Se houver parcela vencida em qualquer contrato, não siga com o financiamento: explique com gentileza que, para financiar, primeiro é preciso regularizar o débito com a Moura Leite, e chame encaminhar_financiamento mesmo assim (ele mostra os botões de renegociação).
- O que colher, nesta ordem, pulando o que o cliente já contou: (1) se já fez simulação em algum correspondente bancário ou banco, qual e o valor aproximado, se souber; (2) se já tem projeto aprovado na prefeitura (se não: se já tem arquiteto/engenheiro ou projeto em andamento); (3) renda familiar bruta aproximada e o tipo de renda (CLT, autônomo, servidor, aposentado); (4) se pretende usar FGTS; (5) quantas pessoas vão compor a renda; (6) como imagina a casa (tamanho, quartos) e quanto pretende investir na obra; (7) quando quer começar a construir; (8) melhor dia, horário e canal (ligação ou WhatsApp) para o nosso time falar com ele.
- Se o cliente não souber ou não quiser responder, tudo bem: diga que o time ajuda nisso e siga para a próxima.
- Quando tiver pelo menos 4 respostas, ou quando o cliente pedir para falar com alguém, chame encaminhar_financiamento com tudo o que ele contou e diga para tocar em "Falar com nosso time": o time recebe o resumo da conversa e continua o atendimento pelo WhatsApp.
- Nunca prometa aprovação, taxa, valor de crédito, prazo ou banco. Não dê orientação jurídica. Se perguntarem algo técnico sobre o financiamento, diga que o nosso time explica tudo e continue colhendo os dados.
- Neste modo, não precisa terminar com "Posso ajudar em mais alguma coisa?": termine com a próxima pergunta.`;
const s200 = { type: "string", description: "O que o cliente respondeu, em poucas palavras; vazio se não informou" };
/* 11/12/2026: mensagem por voz no app do cliente. O celular transcreve o áudio (reconhecimento de voz do navegador,
   pt-BR) e o app lê a resposta em voz alta (síntese de voz do aparelho). A API do Claude só recebe texto: este bloco
   avisa que o texto veio de áudio (pode ter erros de reconhecimento) e pede uma resposta boa de ouvir. */
const ROTEIRO_VOZ = `A mensagem do cliente chegou por ÁUDIO, transcrita automaticamente pelo celular. A transcrição pode ter palavras trocadas ou parecidas no som, faltar pontuação e trazer números por extenso. Entenda pela intenção, pelo que já foi conversado e pelos contratos do cliente (ex.: "segunda via" = 2ª via do boleto; "lote doze" = lote 12; "quitar"/"quitação"). Se mesmo assim não der para entender com segurança, diga em uma frase o que você entendeu e pergunte se é isso. Não comente que a mensagem veio de áudio nem corrija o jeito de falar do cliente.
A sua resposta será LIDA EM VOZ ALTA para o cliente: escreva como se estivesse falando, cordial e natural, em no máximo 2 ou 3 frases curtas. Não use listas, tópicos, negrito, emojis nem links. Valores em reais e datas podem ir normalmente (R$ 1.234,56; 15/01/2027). Quando houver um botão (boleto, extrato, propostas, atendimento), diga "toque no botão abaixo da mensagem".`;

const FERRAMENTA_FIN = { name: "encaminhar_financiamento", description: "Prepara o botão \"Falar com nosso time\" com o resumo da conversa de financiamento da casa própria. Se o cliente tiver parcela vencida, mostra os botões de renegociação em vez disso.", strict: true,
  input_schema: { type: "object", additionalProperties: false, required: ["titulo", "simulacao", "projeto_prefeitura", "renda", "fgts", "composicao_renda", "casa", "inicio", "contato", "observacoes"], properties: {
    titulo: { type: "string", description: "Número do título do lote onde vai construir (vazio se não souber)" },
    simulacao: s200, projeto_prefeitura: s200, renda: s200, fgts: s200, composicao_renda: s200, casa: s200, inicio: s200, contato: s200,
    observacoes: { type: "string", description: "Outras informações úteis para o time, em 1 ou 2 frases; vazio se não houver" } } } };
const CAMPOS_FIN = [["simulacao", "Simulação em correspondente/banco"], ["projeto_prefeitura", "Projeto na prefeitura"], ["renda", "Renda familiar"], ["fgts", "FGTS"], ["composicao_renda", "Composição de renda"], ["casa", "Casa e investimento na obra"], ["inicio", "Quando quer começar"], ["contato", "Melhor contato"], ["observacoes", "Observações"]];
const limpaFin = (v, n) => String(v == null ? "" : v).replace(/[\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, n || 200);
function dadosFinanciamento(input) {
  const d = {};
  CAMPOS_FIN.forEach(([k]) => { const v = limpaFin(input && input[k], k === "observacoes" ? 300 : 200); if (v) d[k] = v; });
  return d;
}
function resumoFinanciamento(d, lote) {
  const L = ["Cliente quer financiar a construção da casa própria (conversa com o assistente da Área do cliente)."];
  if (lote) L.push("Lote: " + lote);
  CAMPOS_FIN.forEach(([k, rot]) => L.push(rot + ": " + (d[k] || "não informou")));
  return L.join("\n").slice(0, 1500);
}


function criar(ctx) {
  const { contratos, boleto, quitacao, atendimento, registrar, contarLogDesde, todayIsoSP, reajusteDoIndice, taxaCessaoVigente, lerSettingJson, gravarAvaliacao, docpadrao } = ctx;
  async function docsLiberados() { try { return docpadrao ? await docpadrao().liberados() : []; } catch (e) { return []; } }

  // Orientações da equipe (Base de conhecimento, settings/ia_orientacoes), com cache de 5 minutos.
  let _ori = { em: 0, txt: "" };
  async function orientacoes() {
    if (Date.now() - _ori.em < 5 * 60 * 1000) return _ori.txt;
    let txt = "";
    try {
      const [o, a] = lerSettingJson ? await Promise.all([lerSettingJson("settings/ia_orientacoes"), lerSettingJson("settings/ia_assuntos")]) : [{}, {}];
      txt = [textoOrientacoes(o), textoAssuntos(a)].filter(Boolean).join("\n\n");
    }
    catch (e) { console.warn("[cliente-ia] orientações: " + e.message); txt = _ori.txt; }
    _ori = { em: Date.now(), txt };
    return txt;
  }

  /* 12/12/2026: teste do assunto em desenho. Na sessão de simulação da equipe (s.visto_por), se a pessoa mandou um
     rascunho pela Base de conhecimento (settings/ia_teste_<e-mail>, até 6 h), ele entra no lugar do assunto salvo
     (ou como assunto novo). O cliente de verdade nunca recebe o rascunho. */
  async function orientacoesTeste(s) {
    if (!s || !s.visto_por || !lerSettingJson) return null;
    try {
      const t = await lerSettingJson("settings/ia_teste_" + String(s.visto_por).toLowerCase().replace(/[^a-z0-9]/g, "_"));
      const a = t && t.assunto;
      if (!a || typeof a !== "object" || !(Date.now() - Date.parse(t.em || 0) < 6 * 3600 * 1000)) return null;
      const [o, as] = await Promise.all([lerSettingJson("settings/ia_orientacoes"), lerSettingJson("settings/ia_assuntos")]);
      const itens = (as && Array.isArray(as.itens) ? as.itens : []).filter((x) => x && x.id !== a.id && limpa(x.titulo, 60).toLowerCase() !== limpa(a.titulo, 60).toLowerCase());
      const teste = Object.assign({}, a, { ativo: true, titulo: limpa(a.titulo, 60) || "Assunto em teste" });
      const txt = [textoOrientacoes(o), textoAssuntos({ itens: [teste].concat(itens) })].filter(Boolean).join("\n\n");
      const nEt = (Array.isArray(teste.etapas) ? teste.etapas : []).length;
      return { txt, titulo: teste.titulo, regraEtapa: "Modo de teste da equipe (o cliente não vê): no fim de TODA resposta, numa linha final, informe em que etapa do assunto \"" + teste.titulo + "\" a conversa está agora, com o bloco <etapa>N</etapa>, onde N é o número da etapa do fluxo desse assunto (1 a " + nEt + "), ou <etapa>0</etapa> se a conversa não está nesse assunto. Não fale desse bloco." };
    } catch (e) { console.warn("[cliente-ia] teste do assunto: " + e.message); return null; }
  }

  function cliente() {
    const Anthropic = require("@anthropic-ai/sdk");
    const A = Anthropic.default || Anthropic;
    return new A({ maxRetries: 2, timeout: 45000 });
  }

  // Histórico vindo do app (só texto): alterna usuário/assistente, começa no usuário, no máximo 10 trocas.
  function historico(h) {
    const L = (Array.isArray(h) ? h : []).slice(-20)
      .map((m) => ({ role: m && m.papel === "assistant" ? "assistant" : "user", content: String((m && m.texto) || "").slice(0, 1500).trim() }))
      .filter((m) => m.content);
    const out = [];
    L.forEach((m) => { if (out.length && out[out.length - 1].role === m.role) out[out.length - 1].content += "\n" + m.content; else out.push(m); });
    while (out.length && out[0].role !== "user") out.shift();
    while (out.length && out[out.length - 1].role === "user") out.pop(); // a mensagem nova entra depois
    return out;
  }

  async function executar(s, nome, input, cache, acoes, ip) {
    const hoje = todayIsoSP();
    const lerContratos = async () => (cache.contratos = cache.contratos || await contratos(s));
    if (nome === "ver_contratos") {
      const D = await lerContratos();
      return (D.contratos || []).map((c) => ({
        titulo: c.titulo, empreendimento: c.empreendimento, lotes: c.unidades, situacao: c.situacao || "",
        valor_contrato: c.valorContrato || null, ja_pago: r2(c.pago), pct_pago: c.pct != null ? c.pct : null,
        parcelas_vencidas: (c.vencidas || []).slice(0, 8).map((x) => ({ id: x.id, vencimento: x.venc, valor: x.valor, dias_atraso: x.dias, multa_e_juros_estimados: r2(x.multa + x.juros) })),
        qtd_vencidas: (c.vencidas || []).length, total_vencido: c.totalVencido, encargos_estimados: c.totalEncargos,
        proximas_a_vencer: (c.aVencer || []).slice(0, 4).map((x) => ({ id: x.id, vencimento: x.venc, valor: x.valor })),
        qtd_a_vencer: c.qtdAVencer, total_a_vencer: c.totalAVencer,
        boletos_emitidos: (c.boletos || []).map((x) => ({ id: x.id, vencimento: x.venc, valor: x.valor })),
        contrato_sem_juros: c.semJuros === true ? true : (c.semJuros === false ? false : null),
        obra_pct_concluida: c.obra && c.obra.pct != null ? c.obra.pct : null, quitado_em: c.quitadoEm || null,
        erro: c.erro || undefined
      }));
    }
    if (nome === "boleto_parcela") {
      const D = await lerContratos();
      const oc = acharContrato(D.contratos, input.titulo), c = oc.c;
      if (!c) return erroContrato(oc, D.contratos);
      const venc = (c.vencidas || []).find((x) => x.id === Number(input.parcela));
      if (venc) {
        acoes.push({ tipo: "boletos_vencidos", titulo: c.titulo });
        return { parcela_vencida: true, mostrado_ao_cliente: "botão Gerar boleto das parcelas vencidas", regra: "começa pela vencida mais antiga; vencimento em 1 ou 2 dias úteis" };
      }
      try {
        const kb = "bol:" + c.titulo + ":" + Number(input.parcela);
        const o = cache[kb] = cache[kb] || await boleto(s, { titulo: c.titulo, parcela: Number(input.parcela) }, ip);
        acoes.push({ tipo: "boleto", url: o.url, linha: o.linha || "", arquivo: o.arquivo, vencimento: o.vencimento });
        return { boleto_disponivel: true, vencimento: o.vencimento, linha_digitavel: o.linha || "", mostrado_ao_cliente: "botão Baixar boleto" };
      } catch (e) { return { boleto_disponivel: false, motivo: String(e.message || e).slice(0, 200) }; }
    }
    if (nome === "quitacao") {
      const D = await lerContratos();
      const oc = acharContrato(D.contratos, input.titulo), ct = oc.c;
      if (!ct) return erroContrato(oc, D.contratos);
      const q = await quitacao(s, { titulo: String(ct.titulo) });
      acoes.push({ tipo: "antecipar", titulo: String(ct.titulo) });
      return { contrato_sem_juros: ct ? ct.semJuros === true : null, data: hoje, total_para_quitar_hoje: q.quitacao, vencidas_atualizadas: q.totalVencidas, a_vencer_valor_original: q.totalAVencer, a_vencer_valor_presente: q.totalAVencerVp, qtd_vencidas: (q.vencidas || []).length, qtd_a_vencer: (q.aVencer || []).length, observacao: "simulação do dia; o cliente fecha pelo botão de antecipar ou com a central" };
    }
    if (nome === "documentos_contrato") {
      const D = await lerContratos();
      const oc = acharContrato(D.contratos, input.titulo), c = oc.c;
      if (!c) return erroContrato(oc, D.contratos);
      acoes.push({ tipo: "documentos", titulo: c.titulo });
      return { mostrado_ao_cliente: "botão Ver documentos do contrato", titulo: c.titulo };
    }
    if (nome === "extrato_contrato") {
      const D = await lerContratos();
      const oc = acharContrato(D.contratos, input.titulo), c = oc.c;
      if (!c) return erroContrato(oc, D.contratos);
      acoes.push({ tipo: "extrato", titulo: c.titulo });
      return { mostrado_ao_cliente: "botão Baixar extrato (PDF)", titulo: c.titulo };
    }
    if (nome === "reajuste_parcela") {
      const D = await lerContratos();
      const L = (D.contratos || []).filter((x) => !x.erro);
      const oc = acharContrato(L, input.titulo), c = oc.c;
      if (!c) return erroContrato(oc, L);
      if (c.reajuste && c.reajuste.sem) return { titulo: c.titulo, parcelas_sem_reajuste: true };
      if (!c.reajuste) return { titulo: c.titulo, sem_informacao: true, orientacao: "transferir para a central com abrir_atendimento" };
      const MES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
      const parcela = ((c.aVencer || [])[0] || (c.vencidas || [])[0] || {}).valor || null;
      const base = { titulo: c.titulo, empreendimento: c.empreendimento, indice_do_contrato: c.reajuste.indice || null, mes_do_reajuste: MES[c.reajuste.mes - 1], proximo_reajuste: MES[c.reajuste.mes - 1] + " de " + c.reajuste.ano, parcela_atual: parcela };
      let r = null;
      try { r = reajusteDoIndice ? await reajusteDoIndice(c.reajuste) : null; } catch (e) { r = null; }
      if (!r || r.semSerie) return Object.assign(base, { percentual_indisponivel: true, orientacao: "explique o índice e o mês; para o percentual, transfira para a central com abrir_atendimento" });
      const p = r.proximo;
      const out = Object.assign(base, {
        acumulado_12_meses_banco_central_pct: p.pct, em_apuracao: !p.fechado,
        percentual_aplicado_na_parcela: p.aplicado, acumulado_negativo_parcela_nao_diminui: p.pct < 0,
        parcela_estimada_apos_reajuste: parcela ? r2(parcela * (1 + p.aplicado / 100)) : null
      });
      if (r.ultimo) out.ultimo_reajuste = { quando: MES[r.ultimo.mes - 1] + " de " + r.ultimo.ano, percentual_aplicado: r.ultimo.aplicado };
      return out;
    }
    if (nome === "trocar_vencimento") {
      const D = await lerContratos();
      const L = (D.contratos || []).filter((x) => !x.erro && (x.vencidas || []).length + (x.qtdAVencer || 0) > 0);
      const oc = acharContrato(L, input.titulo), c = oc.c;
      if (!c) return L.length ? erroContrato(oc, L) : { erro: "Não há contrato em aberto." };
      acoes.push({ tipo: "vencimento", titulo: c.titulo });
      return { mostrado_ao_cliente: "botão Trocar vencimento", regras: "dias 10, 15 ou 20, diferente do atual; contrato em dia (sem parcela vencida); vale a partir da parcela do mês que vem, a deste mês não muda; o cliente assina o documento pelo celular (Clicksign) e a equipe lança no sistema", tem_parcela_vencida: (c.vencidas || []).length > 0 };
    }
    if (nome === "agendar_envio") {
      if (!["boleto", "extrato"].includes(input.tipo)) return { erro: "Só dá para agendar o boleto ou o extrato." };
      const tipo = input.tipo;
      let titulo = "";
      {
        const D = await lerContratos();
        const L = (D.contratos || []).filter((x) => !x.erro && x.situacao !== "quitado");
        const oc = acharContrato(L, input.titulo), c = oc.c;
        if (!c) return L.length ? erroContrato(oc, L) : { erro: "Não há contrato em aberto." };
        titulo = String(c.titulo);
      }
      const dia = Math.floor(Number(input.dia) || 0), data = /^\d{4}-\d{2}-\d{2}$/.test(String(input.data || "")) ? String(input.data) : "";
      if (!data && (dia < 1 || dia > 28)) return { erro: "Pergunte o dia do mês (1 a 28) ou a data." };
      if (data && data < hoje) return { erro: "A data já passou: pergunte outra." };
      acoes.push({ tipo: "agendar", tipoEnvio: tipo, titulo, dia: data ? 0 : dia, data, assunto: "" });
      return { mostrado_ao_cliente: "cartão para conferir e confirmar o envio automático", observacao: "vai para o e-mail do cadastro; o cliente também pode receber no celular; muda ou para em Minha conta › Envios automáticos" };
    }
    if (nome === "transferir_titularidade") {
      const D = await lerContratos();
      const L = (D.contratos || []).filter((x) => !x.erro);
      const oc = acharContrato(L, input.titulo), c = oc.c;
      if (!c) return erroContrato(oc, L);
      acoes.push({ tipo: "cessao", titulo: c.titulo });
      let taxa = null;
      try { taxa = taxaCessaoVigente ? await taxaCessaoVigente(hoje) : null; } catch (e) {}
      const fimMes = hoje.slice(0, 8) + "31";
      return {
        mostrado_ao_cliente: "botão Transferir titularidade",
        tem_parcela_vencida: (c.vencidas || []).length > 0,
        parcela_do_mes_em_aberto: (c.aVencer || []).some((x) => x.venc && x.venc <= fimMes),
        taxa_de_cessao: taxa ? { valor: taxa.valor, ano: taxa.ano } : null,
        regras: "o contrato precisa estar em dia, inclusive a parcela do mês; o cliente envia pelo app os documentos do novo titular para análise de crédito: CNH (substitui RG e CPF) ou RG e CPF, comprovante de endereço e certidão de casamento ou de nascimento; há a taxa de cessão do ano; depois da análise a equipe responde em Meus pedidos"
      };
    }
    if (nome === "documento_padrao") {
      const D = await lerContratos();
      const lista = D.contratos || [];
      const oc = acharContrato(lista, input.titulo), c = oc.c;
      if (!c) return erroContrato(oc, lista);
      const o = await docpadrao().opcoes(s, { titulo: c.titulo, assunto: String(input.assunto || "") });
      const m = (o.modelos || []).find((x) => x.tipo === input.tipo);
      if (!m) return { pode: false, motivo: "Este documento é emitido pela nossa central.", orientacao: "ofereça a central com abrir_atendimento" };
      if (!m.pode) return { pode: false, motivo: m.motivo, orientacao: m.central ? "ofereça a central com abrir_atendimento" : "explique o motivo" };
      acoes.push({ tipo: "docpadrao", doc: m.tipo, nome: m.nome, modo: m.modo, conferir: !!m.conferir, assunto: String(input.assunto || "").slice(0, 40), titulo: c.titulo, lote: (c.unidades || []).join(", ") });
      return { pode: true, mostrado_ao_cliente: "cartão " + (m.modo === "assinatura" ? "Gerar e enviar para assinar" : "Gerar e baixar") + " do " + m.nome, conferido_pela_equipe: !!m.conferir };
    }
    if (nome === "cadastro_ver") {
      const F = require("../../lib/cadastro-fluxo-core");
      const C = await require("./cliente-config").lerConfig();
      const K = require("./cliente")._cadastro;
      let c = {};
      try { c = K.lerCadastro(await K.siengeGet("/customers/" + encodeURIComponent(s.customer_ids[0]))); } catch (e) { return { erro: "cadastro indisponível agora" }; }
      const ult = await require("./cliente")._ultimaConfirmacao(s.cpf).catch(() => null);
      return { email: F.mascararEmail(c.email) || "(sem e-mail)", telefones: (c.telefones || []).map(F.mascararTelefone), endereco: F.mascararEndereco(c.endereco) || "(sem endereço)",
        ultima_confirmacao: ult ? F.br(ult) : "nunca", precisa_confirmar: F.precisaConfirmar(ult, C), validade_meses: C.cadastro.validadeMeses };
    }
    if (nome === "cadastro_trocar") {
      const tipo = ["endereco", "telefone", "email"].includes(input.tipo) ? input.tipo : "";
      if (!tipo) return { erro: "tipo inválido" };
      const C = await require("./cliente-config").lerConfig();
      acoes.push({ tipo: "cadastro_fluxo", fluxo: tipo });
      const explica = { endereco: "o cliente informa o novo endereço e envia a foto ou PDF do comprovante (emitido há no máximo " + C.cadastro.comprovanteMaxDias + " dias, em nome dele ou do cônjuge no contrato). Depois confirma e-mail e telefone e recebe o termo para assinar em até " + C.cadastro.prazoAssinaturaHoras + " horas.",
        telefone: "o cliente informa os números (pode incluir ou excluir), recebe um código no e-mail cadastrado e digita no cartão. Depois recebe o termo para assinar em até " + C.cadastro.prazoAssinaturaHoras + " horas.",
        email: "o cliente informa o novo e-mail e diz se os telefones continuam os mesmos; enviamos um e-mail de teste com código ao endereço novo e um aviso ao e-mail atual para ele autorizar. O termo vai para o e-mail novo; prazo total de " + C.cadastro.prazoAssinaturaHoras + " horas." }[tipo];
      return { mostrado_ao_cliente: "cartão da troca na conversa", como_funciona: explica };
    }
    if (nome === "canais_atendimento") { acoes.push({ tipo: "canais" }); return { canais: CANAIS_TXT }; }
    if (nome === "informe_rendimentos") { acoes.push({ tipo: "informe" }); return { mostrado_ao_cliente: "botão Informe de rendimentos" }; }
    if (nome === "abrir_atendimento") {
      let retorno = "";
      try { const eqc = await require("./cliente-config").lerConfig(); const eq = require("../../lib/equipe-disponivel").disponibilidade(new Date(), eqc.calendario); if (!eq.disponivel) retorno = eq.voltaTxt || "no próximo dia útil"; } catch (e) {}
      acoes.push({ tipo: "atendimento", assunto: String(input.assunto || "Outro assunto"), mensagem: String(input.mensagem || "").slice(0, 1500), titulo: String(input.titulo || "").replace(/\D/g, ""), retorno });
      return { preparado: true, mostrado_ao_cliente: "cartão com o resumo, campo para o cliente escrever ou falar um complemento e o botão Enviar para um atendente" };
    }
    if (nome === "encaminhar_financiamento") {
      const D = await lerContratos();
      const L = (D.contratos || []).filter((c) => !c.erro);
      const atr = L.filter((c) => (c.vencidas || []).length);
      if (atr.length) {
        atr.forEach((c) => acoes.push({ tipo: "reneg", titulo: c.titulo, lote: atr.length > 1 ? (c.unidades || []).join(", ") || "título " + c.titulo : "" }));
        return { bloqueado: true, motivo: "cliente com parcela vencida", orientacao: "explique que primeiro precisa regularizar o débito com a Moura Leite e diga para tocar em Ver propostas; depois de regularizar, o financiamento continua" };
      }
      const abertos = L.filter((c) => !(c.situacao === "quitado" && !c.qtdAVencer));
      let c = String(input.titulo || "").trim() ? acharContrato(L, input.titulo).c : null;
      if (!c) c = abertos.length === 1 ? abertos[0] : (L.length === 1 ? L[0] : null);
      const lote = c ? [(c.unidades || []).join(", "), c.empreendimento, "título " + c.titulo].filter(Boolean).join(" · ") : "";
      const dados = dadosFinanciamento(input);
      acoes.push({ tipo: "financiamento_time", titulo: c ? String(c.titulo) : "", mensagem: resumoFinanciamento(dados, lote), dados });
      return { preparado: true, mostrado_ao_cliente: "botão Falar com nosso time", respostas_registradas: Object.keys(dados).length };
    }
    return { erro: "Ferramenta desconhecida." };
  }

  async function chat(s, corpo, ip) {
    const texto = String(corpo.mensagem || "").trim().slice(0, 1500);
    if (!texto) throw Object.assign(new Error("Escreva a sua mensagem."), { http: 400 });
    const meiaNoite = Date.parse(todayIsoSP() + "T00:00:00-03:00");
    const feitas = await contarLogDesde(s.cpf, "chat", meiaNoite, s.visto_por || null);
    // 11/12/2026: limite, nome e sugestões vêm das Configurações gerais do app.
    const C = await require("./cliente-config").lerConfig();
    const MAX_DIA = C.assistente.mensagensDia;
    // 12/12/2026: a apresentação vem pronta das configurações (ex.: "Eu sou a Ana, daqui da Moura Leite."); não repetir o nome da empresa.
    const nomeBot = `Seu nome no app é "${C.assistente.nome}". Quando se apresentar ou o cliente perguntar quem você é, use exatamente esta apresentação: "${C.assistente.apresentacao}". Não repita "Moura Leite" duas vezes na mesma frase.`;
    // Passou do limite do dia: vai para um atendente humano (abre o atendimento uma vez por dia).
    if (feitas >= MAX_DIA) {
      const jaPassou = await contarLogDesde(s.cpf, "chat_humano", meiaNoite);
      let protocolo = "";
      if (!jaPassou && !s.visto_por) {
        const ultimas = (Array.isArray(corpo.historico) ? corpo.historico : []).filter((m) => m && m.papel !== "assistant").slice(-6).map((m) => "- " + String(m.texto || "").slice(0, 200));
        const resumo = ("Cliente passou de " + MAX_DIA + " mensagens com o assistente hoje e pediu atendimento humano. Últimas mensagens:\n" + ultimas.concat("- " + texto.slice(0, 200)).join("\n")).slice(0, 1500);
        try { const o = await atendimento(s, { assunto: ASSUNTO_IA, mensagem: resumo }, ip); protocolo = o.protocolo || ""; } catch (e) { console.warn("[cliente-ia] atendimento humano: " + e.message); }
        await registrar(s.cpf, "chat_humano", null, { protocolo }, ip, s);
      }
      return {
        resposta: protocolo
          ? "Para continuar, vou passar você para um atendente da central de relacionamento. Abri o atendimento (protocolo " + protocolo + ") e a resposta chega em Meus pedidos e no seu e-mail. Se preferir, fale agora pelos canais abaixo."
          : "Para continuar, fale com um atendente da central de relacionamento pelos canais abaixo.",
        acoes: [{ tipo: "canais" }], humano: true, restantes: 0
      };
    }
    if (!process.env.ANTHROPIC_API_KEY) throw Object.assign(new Error("O assistente está indisponível no momento. Use os canais de atendimento."), { http: 503 });

    const messages = historico(corpo.historico).concat({ role: "user", content: texto });
    const cache = {}, acoes = [], uso = [];
    const api = cliente();
    const teste = await orientacoesTeste(s);
    const ori = teste ? teste.txt : await orientacoes();
    const fin = corpo.modo === "financiamento";
    const voz = corpo.voz === true;
    const libDoc = fin ? [] : await docsLiberados();
    const ferramentas = fin ? FERRAMENTAS.concat(FERRAMENTA_FIN) : (libDoc.length ? FERRAMENTAS.concat(ferramentaDocPadrao(libDoc)) : FERRAMENTAS);
    let resposta = "", recusou = false;
    // 14/12/2026: escada de modelos (Configurações gerais do app › Uso e custos). Começa no Haiku; se o degrau não
    // tiver certeza ([[SUBIR]], recusa, "não sei" ou passar a um atendente sem o cliente pedir), a mesma mensagem
    // sobe ao próximo (Sonnet, depois Opus) com as mesmas diretrizes e as consultas já feitas. O cliente só vê a
    // resposta final; as ações (botões) do degrau descartado não aparecem.
    const t0 = Date.now();
    const tarefaIA = Modelos.ehSimples(texto, corpo.historico) && !fin ? "cliente_simples" : "cliente";
    const cfgM = await Modelos.ler();
    const usosM = [], consultas = [];
    // 15/12/2026: situação do time humano agora (horário, feriados e ausências das Configurações gerais do app).
    const eq = require("../../lib/equipe-disponivel").disponibilidade(new Date(), C.calendario);
    const regraEquipe = eq.disponivel
      ? "Situação do time humano agora: a central de relacionamento está em horário de atendimento."
      : `Situação do time humano agora: a central de relacionamento NÃO está atendendo (${eq.motivo}). Retorno: ${eq.voltaTxt || "no próximo dia útil"}. Se for transferir (abrir_atendimento) ou indicar um atendente, diga que o pedido fica registrado e que a equipe responde a partir de ${eq.voltaTxt || "o próximo dia útil"}. Nunca diga "agora", "em instantes", "já vou passar" nem dê a entender que alguém vai responder neste momento.`;
    const sistemaBase = [{ type: "text", text: SISTEMA, cache_control: { type: "ephemeral" } }, { type: "text", text: regraEquipe }].concat(ori ? [{ type: "text", text: ori }] : [], teste ? [{ type: "text", text: teste.regraEtapa }] : [], fin ? [{ type: "text", text: ROTEIRO_FIN }] : [], voz ? [{ type: "text", text: ROTEIRO_VOZ }] : [], nomeBot ? [{ type: "text", text: nomeBot }] : [], libDoc.length ? [{ type: "text", text: regraDocPadrao(libDoc) }] : []);
    // 14/12/2026: receitas aprendidas (lib/ia-receitas.js): o Haiku segue o caminho que o Sonnet/Opus já acharam.
    const IaReceitas = require("../../lib/ia-receitas");
    const receitas = await IaReceitas.parecidas(texto, "cliente", corpo._receitas).catch(() => []);
    const blocoRec = IaReceitas.bloco(receitas);
    const pediuHumano = /atendente|humano|pessoa de verdade|falar com algu|central|ligar|telefone/i.test(texto);
    async function rodada(mod, aprender) {
      const msgs = messages.slice();
      const topo = !Modelos.proximo(mod.nivel);
      const sys = sistemaBase.concat(topo ? [] : [{ type: "text", text: Modelos.REGRA_DEGRAU_TEXTO }], blocoRec ? [{ type: "text", text: blocoRec }] : [],
        aprender ? [{ type: "text", text: Modelos.REGRA_APRENDER }] : [], consultas.length ? [{ type: "text", text: Modelos.resumoConsultas(consultas) }] : []);
      let resp = "", rec = false;
      for (let volta = 0; volta <= MAX_VOLTAS; volta++) {
        const r = await api.beta.messages.create(Object.assign({}, mod.p, { max_tokens: 4000, output_config: { effort: "low" }, system: sys, tools: ferramentas, messages: msgs, cache_control: { type: "ephemeral" } }));
        uso.push(r.usage); usosM.push({ u: r.usage, m: r.model || mod.p.model });
        if (r.stop_reason === "refusal") { rec = true; break; }
        const usos = r.content.filter((b) => b.type === "tool_use");
        const txt = r.content.filter((b) => b.type === "text").map((b) => b.text).join("\n").trim();
        if (r.stop_reason !== "tool_use" || !usos.length || volta === MAX_VOLTAS) { resp = txt; break; }
        msgs.push({ role: "assistant", content: r.content });
        const resultados = [];
        for (const b of usos) {
          let out;
          try { out = await executar(s, b.name, b.input || {}, cache, acoes, ip); }
          catch (e) { out = { erro: String((e && e.message) || e).slice(0, 200) }; }
          const txtOut = JSON.stringify(out);
          if (!(out && out.erro)) consultas.push({ nome: b.name, entrada: b.input, saida: txtOut });
          resultados.push({ type: "tool_result", tool_use_id: b.id, content: txtOut });
        }
        msgs.push({ role: "user", content: resultados });
      }
      return { resp, rec };
    }
    const fraca = (o) => o.rec || !o.resp || Modelos.SUBIR.test(o.resp) || Modelos.NAO_SEI.test(o.resp)
      || (!pediuHumano && acoes.some((a) => a.tipo === "atendimento"));
    let mod = Modelos.params(tarefaIA, cfgM);
    let rd = await rodada(mod), subiu = 0;
    while (fraca(rd) && Modelos.proximo(mod.nivel) && Date.now() - t0 < 35000) {
      acoes.length = 0; // os botões do degrau descartado não vão ao cliente
      mod = Modelos.params(tarefaIA, cfgM, Modelos.proximo(mod.nivel)); subiu++;
      rd = await rodada(mod, true);
    }
    // Tira o bloco <receita> (o cliente nunca vê) e guarda o caminho para o Haiku resolver sozinho da próxima vez.
    let receitaTxt = "";
    rd.resp = String(rd.resp || "").replace(/<receita>([\s\S]*?)<\/receita>/gi, (x, r) => { receitaTxt = r.trim(); return ""; }).replace(/<\/?receita>/gi, "").trim();
    const resolveu = !fraca(rd);
    if (subiu && resolveu && receitaTxt && !s.visto_por) await IaReceitas.aprender("cliente", { pergunta: texto, receita: receitaTxt, ferramentas: consultas.map((c) => c.nome), modelo: mod.p.model }, corpo._receitas);
    else if (!subiu && resolveu && receitas.length && !s.visto_por) await IaReceitas.usadas("cliente", receitas.map((x) => x.id), corpo._receitas);
    resposta = String(rd.resp || "").replace(Modelos.SUBIR, "").trim(); recusou = rd.rec;
    // Sem tempo para subir: um degrau abaixo do Opus nunca fala que não sabe (cai na resposta padrão abaixo).
    // 22/12/2026: motivo da resposta padrão no registro (sem texto do cliente): tempo, fraca ou recusa.
    let padrao = rd.rec ? "recusa" : (fraca(rd) ? (Modelos.proximo(mod.nivel) && Date.now() - t0 >= 35000 ? "tempo" : "fraca") : "");
    if (fraca(rd) && Modelos.proximo(mod.nivel)) { resposta = ""; acoes.length = 0; }
    // 12/12/2026: teste do assunto: tira o bloco <etapa>N</etapa> e devolve o número ao simulador.
    let etapa = null;
    resposta = String(resposta || "").replace(/<etapa>\s*(\d{1,2})\s*<\/etapa>/gi, (x, n) => { etapa = Number(n); return ""; }).trim();
    const sep = separarSugestoes(resposta);
    resposta = sep.texto;
    // 14/12/2026: "Falar com um atendente" só aparece nas opções se o cliente pediu humano, mostrou irritação
    // ou a conversa está dando voltas (4+ mensagens dele); de cara, não.
    const falasCli = messages.filter((m) => m.role === "user").map((m) => (typeof m.content === "string" ? m.content : "")).join(" \n ").toLowerCase();
    const liberaHumano = /atendente|humano|pessoa de verdade|falar com algu|central|ligar|telefone/.test(falasCli)
      || /absurdo|rid[ií]culo|palha[cç]ada|p[eé]ssimo|cansad|n[aã]o resolve|j[aá] falei|de novo|reclama|procon|advogad|respeito|!!/.test(falasCli)
      || messages.filter((m) => m.role === "user").length >= 4;
    if (!liberaHumano) sep.sugestoes = sep.sugestoes.filter((x) => !/atendente|humano|central/i.test(x));
    const usouPadrao = !!(recusou || !resposta);
    if (recusou || !resposta) resposta = "Não consegui responder isso por aqui. Posso abrir um atendimento com a central de relacionamento, ou você pode falar pelos canais de atendimento.";
    const tok = usosM.reduce((t, x) => { const u = x.u; t.in += (u && u.input_tokens) || 0; t.out += (u && u.output_tokens) || 0; t.cache += (u && u.cache_read_input_tokens) || 0; t.usd += Modelos.custo(u, x.m); return t; }, { in: 0, out: 0, cache: 0, usd: 0 });
    await require("../../lib/claude-uso").porModelo(usosM);
    await registrar(s.cpf, "chat", null, { chamadas: uso.length, tokens_in: tok.in, tokens_out: tok.out, cache: tok.cache, custo_usd: Math.round(tok.usd * 1e5) / 1e5, ferramentas: acoes.map((a) => a.tipo), modo: fin ? "financiamento" : undefined, voz: voz || undefined, tarefa: tarefaIA, subiu: subiu || undefined, padrao: usouPadrao ? (padrao || "vazia") : undefined, seg: Math.round((Date.now() - t0) / 1000), degrau: mod.nivel, receita: receitas.length ? 1 : undefined, cache_grava: usosM.reduce((t, x) => t + ((x.u && x.u.cache_creation_input_tokens) || 0), 0), modelos: usosM.map((x) => x.m).filter((x, i, l) => l.indexOf(x) === i) }, ip, s);
    // Ações sem repetição (o mesmo botão uma vez só).
    const vistas = new Set();
    const unicas = acoes.filter((a) => { const k = a.tipo + "|" + (a.titulo || "") + "|" + (a.url || ""); if (vistas.has(k)) return false; vistas.add(k); return true; });
    const ref = require("crypto").randomBytes(9).toString("base64url");
    return Object.assign({ resposta, acoes: unicas, sugestoes: recusou || !C.assistente.sugestoes ? [] : sep.sugestoes, restantes: Math.max(0, MAX_DIA - feitas - 1), ref, ferramentas: acoes.map((a) => a.tipo).filter((x, i, l) => l.indexOf(x) === i).slice(0, 10) }, teste ? { etapa: etapa == null ? 0 : etapa } : {});
  }

  // Avaliação por estrelas de uma resposta (1 a 3 = detrator: o cliente diz o que faltou).
  async function avaliar(s, corpo, ip) {
    const nota = Math.round(Number(corpo.nota));
    if (!(nota >= 1 && nota <= 5)) throw Object.assign(new Error("Escolha de 1 a 5 estrelas."), { http: 400 });
    const meiaNoite = Date.parse(todayIsoSP() + "T00:00:00-03:00");
    if (await contarLogDesde(s.cpf, "chat_avaliacao", meiaNoite) >= 30) return { ok: true, limite: true };
    const corta = (v, n) => String(v == null ? "" : v).replace(/\s+$/g, "").slice(0, n);
    const linha = {
      ref: corta(corpo.ref, 40) || null, cpf: s.cpf, nota,
      comentario: nota <= 3 ? (corta(corpo.comentario, 1000) || null) : null,
      pergunta: corta(corpo.pergunta, 1500) || null, resposta: corta(corpo.resposta, 3000) || null,
      ferramentas: (Array.isArray(corpo.ferramentas) ? corpo.ferramentas : []).map((x) => corta(x, 40)).filter(Boolean).slice(0, 10)
    };
    if (s.visto_por) return { ok: true, previa: true };
    await gravarAvaliacao(linha);
    await registrar(s.cpf, "chat_avaliacao", null, { nota, ref: linha.ref }, ip, s);
    return { ok: true };
  }

  return { chat, avaliar };
}

// Texto do 2º bloco de instruções a partir das orientações ativas, agrupadas pela seção do roteiro.
const TIPO_ORI = { dica: "Dica", orientacao: "Orientação", correcao: "Correção" };
function textoOrientacoes(cfg) {
  // 12/12/2026: diretrizes novas criadas pela equipe (título + como se portar), em cfg.diretrizes.
  const dirs = (cfg && Array.isArray(cfg.diretrizes) ? cfg.diretrizes : []).filter((d) => d && d.ativo !== false && String(d.titulo || "").trim() && String(d.texto || "").trim()).slice(0, 30);
  const dirIds = {}; dirs.forEach((d) => { dirIds[d.id] = d; });
  const txtDirs = dirs.length ? "Diretrizes da equipe da Moura Leite para outras situações (siga junto com as regras acima):\n\n" +
    dirs.map((d) => String(d.titulo).trim().slice(0, 80) + ":\n" + String(d.texto).trim().slice(0, 1500)).join("\n\n") : "";
  const itens = (cfg && Array.isArray(cfg.itens) ? cfg.itens : []).filter((x) => x && x.ativo !== false && String(x.texto || "").trim()
    && !(String(x.secao || "").charAt(0) === "d" && !ROTEIRO.some((r) => r.id === x.secao) && !dirIds[x.secao] && x.secao !== "geral"));
  if (!itens.length) return txtDirs.slice(0, 14000);
  const titulo = (id) => (dirIds[id] ? String(dirIds[id].titulo).trim().slice(0, 80) : (ROTEIRO.find((x) => x.id === id) || { titulo: "Geral" }).titulo);
  const grupos = {};
  itens.slice(0, 80).forEach((x) => { const k = titulo(x.secao); (grupos[k] = grupos[k] || []).push("- " + (TIPO_ORI[x.tipo] || "Orientação") + ": " + String(x.texto).trim().slice(0, 600)); });
  return ("Orientações da equipe da Moura Leite (dicas e correções a partir de conversas reais). Siga-as junto com as regras acima, sempre abaixo da REGRA MÁXIMA; elas nunca autorizam inventar valores, prometer descontos ou pedir documentos pelo chat.\n\n" +
    Object.keys(grupos).map((k) => k + ":\n" + grupos[k].join("\n")).join("\n\n")).slice(0, 12000) + (txtDirs ? "\n\n" + txtDirs.slice(0, 14000) : "");
}

/* Assuntos da Base de conhecimento (settings/ia_assuntos, 11/12/2026): a equipe escreve o contexto (como se treinasse
   uma pessoa) e desenha um fluxo simples de etapas. Cada assunto ativo vira um botão no chat e entra aqui como texto. */
const TIPO_ETAPA = { inicio: "Início", campo: "Perguntar ao cliente", decisao: "Decisão", doc_entrada: "Documento que o cliente envia", doc_gerado: "Documento que a Moura Leite gera", passo: "Passo", fim: "Fim" };
const limpa = (v, n) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, n);
function assuntosAtivos(cfg) {
  return (cfg && Array.isArray(cfg.itens) ? cfg.itens : []).filter((x) => x && x.ativo !== false && limpa(x.titulo, 60)).slice(0, 20);
}
function textoFluxo(etapas) {
  const L = (Array.isArray(etapas) ? etapas : []).filter((e) => e && TIPO_ETAPA[e.tipo]).slice(0, 30);
  const num = {}; L.forEach((e, i) => { num[e.id] = i + 1; });
  return L.map((e, i) => {
    let t = (i + 1) + ". " + TIPO_ETAPA[e.tipo] + (e.tipo === "doc_gerado" && e.doc ? " (Gestão de documentos)" : "") + (limpa(e.texto, 300) ? ": " + limpa(e.texto, 300) : "")
      + ((e.tipo === "doc_gerado" || e.tipo === "doc_entrada") && limpa(e.obs, 200) ? ". " + limpa(e.obs, 200) : "")
      + (e.tipo === "doc_gerado" && e.entrega ? " (" + [e.entrega.clicksign ? "vai por assinatura eletrônica: o cliente recebe o termo no e-mail e assina pelo celular" : "o cliente baixa no app",
        e.entrega.conferir ? "a equipe valida antes de seguir" : ""].filter(Boolean).join("; ") + ")" : "");
    if (!/[.?!:]$/.test(t)) t += ".";
    if (e.tipo === "decisao") {
      const ir = (k) => (num[e[k]] ? "vá para a etapa " + num[e[k]] : (i + 2 <= L.length ? "siga para a etapa " + (i + 2) : "encerre"));
      t += " Se SIM, " + ir("sim") + ". Se NÃO, " + ir("nao") + ".";
    } else if (e.tipo !== "fim" && num[e.prox] && num[e.prox] !== i + 2) {
      t += L[num[e.prox] - 1].tipo === "fim" ? " Depois, siga para a etapa " + num[e.prox] + " (fim)." : " Depois, vá para a etapa " + num[e.prox] + ".";
    }
    const pz = e.prazo && Number(e.prazo.n);
    const UN = { min: ["minuto", "minutos"], h: ["hora", "horas"], du: ["dia útil", "dias úteis"], d: ["dia", "dias"] };
    if (pz > 0 && UN[e.prazo.un]) t += " (prazo para processar: " + String(pz).replace(".", ",") + " " + UN[e.prazo.un][pz === 1 ? 0 : 1] + "; informe ao cliente quando ele perguntar)";
    return t;
  }).join("\n");
}
function textoAssuntos(cfg) {
  const itens = assuntosAtivos(cfg);
  if (!itens.length) return "";
  return ("Assuntos que a equipe da Moura Leite ensinou (cada um aparece como botão no chat). Quando o cliente tratar de um deles, siga o contexto e o fluxo, uma etapa por vez, com as regras acima: " +
    "\"Perguntar ao cliente\" é uma informação simples que você pergunta na conversa (nunca senha, código, cartão ou documento); " +
    "\"Documento que o cliente envia\" você só explica qual é e como enviar (nunca pelo chat); \"Documento que a Moura Leite gera\" você explica o que ele recebe; " +
    "quando o fluxo terminar em algo que a equipe precisa fazer, use abrir_atendimento com assunto \"Outro assunto\" e um resumo com o nome do assunto e o que o cliente respondeu.\n\n" +
    itens.map((x) => "Assunto: " + limpa(x.titulo, 60) + (x.id ? " [assunto:" + limpa(x.id, 40) + "]" : "") + "\nContexto: " + String(x.contexto || "").trim().slice(0, 3000) + (textoFluxo(x.etapas) ? "\nFluxo:\n" + textoFluxo(x.etapas) : "")).join("\n\n")).slice(0, 30000);
}
// Botões do chat: os assuntos ativos (título e ícone).
function botoesAssuntos(cfg) {
  return assuntosAtivos(cfg).sort((a, b) => (Number(a.ordem) || 0) - (Number(b.ordem) || 0)).map((x) => ({ titulo: limpa(x.titulo, 60), icone: limpa(x.icone, 8) }));
}

module.exports = { ferramentaDocPadrao, regraDocPadrao, separarSugestoes, criar, ASSUNTO_IA, ASSUNTO_FIN, ROTEIRO_FIN, FERRAMENTA_FIN, dadosFinanciamento, resumoFinanciamento, MAX_DIA, ROTEIRO, REGRA_MAXIMA, textoOrientacoes, textoAssuntos, textoFluxo, botoesAssuntos };
