-- Área do cliente › "Ver como cliente" (10/12/2026): sessão aberta pela equipe na ficha da Cobrança.
-- visto_por = e-mail de quem abriu; nessas sessões a rota não gera boleto nem envia pedido.
alter table public.cliente_sessoes add column if not exists visto_por text;
