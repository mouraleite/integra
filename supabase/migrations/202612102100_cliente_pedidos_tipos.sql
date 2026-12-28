-- 10/12/2026: pedidos da Área do cliente também para atendimento, transferência de titularidade (cessão) e troca de vencimento.
alter table public.cliente_pedidos drop constraint if exists cliente_pedidos_tipo_check;
alter table public.cliente_pedidos add constraint cliente_pedidos_tipo_check
  check (tipo = any (array['antecipacao'::text, 'renegociacao'::text, 'atendimento'::text, 'cessao'::text, 'vencimento'::text]));
