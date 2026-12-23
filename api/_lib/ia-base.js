/* Base de conhecimento do assistente da Área do cliente (10/12/2026): devolve o roteiro que o assistente segue
   (api/_lib/cliente-ia.js, ROTEIRO), para a tela do Relacionamento mostrar sem duplicar o texto.
   Rota com login do Integra (ROTAS_COM_LOGIN no gateway). As orientações da equipe ficam em settings/ia_orientacoes
   (gravadas pela tela) e as avaliações em cliente_ia_avaliacoes (lidas pela tela via Supabase). */
"use strict";
module.exports = async function handler(req, res) {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  if (!req.integraEmail) { res.statusCode = 401; return res.end(JSON.stringify({ error: "Faça login no Integra." })); }
  const { ROTEIRO } = require("./cliente-ia");
  res.statusCode = 200;
  res.end(JSON.stringify({ roteiro: ROTEIRO.map((x) => ({ id: x.id, titulo: x.titulo, texto: x.texto })) }));
};
