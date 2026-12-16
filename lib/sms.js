/* 16/12/2026: SMS para o cliente (código e aviso da troca de telefone).
   Ainda sem serviço contratado: enquanto SMS_PROVEDOR não estiver na Vercel, não envia nada e devolve { ativo: false }.
   Quando contratarem (ex.: Zenvia), a chave fica só nas variáveis da Vercel e o envio entra aqui. */
"use strict";
function ativo() { return !!process.env.SMS_PROVEDOR; }
async function enviar(telefone, texto) {
  if (!ativo()) return { ativo: false };
  throw new Error("Provedor de SMS ainda não integrado.");
}
module.exports = { ativo, enviar };
