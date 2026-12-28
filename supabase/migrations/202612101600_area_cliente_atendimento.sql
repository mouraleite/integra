-- Área do cliente (10/12/2026): atendimento aberto pelo cliente para a central de relacionamento.
alter table public.cliente_pedidos drop constraint if exists cliente_pedidos_tipo_check;
alter table public.cliente_pedidos add constraint cliente_pedidos_tipo_check check (tipo in ('antecipacao', 'renegociacao', 'atendimento'));
