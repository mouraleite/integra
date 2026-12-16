-- Área do cliente (10/12/2026): primeiro acesso com selfie + documento (aprovação manual pela equipe).
-- As chaves de acesso (digital) foram para 202612112200_cliente_passkeys.sql (11/12/2026). Tudo passa pela rota /api/cliente com a chave de
-- serviço: nenhuma leitura pelo navegador. A foto fica no bucket privado "arquivos" (cliente-verificacao/...).
-- Inclui o tipo "atendimento" em cliente_pedidos (migration 202612101600, ainda não aplicada).

alter table public.cliente_pedidos drop constraint if exists cliente_pedidos_tipo_check;
alter table public.cliente_pedidos add constraint cliente_pedidos_tipo_check check (tipo in ('antecipacao', 'renegociacao', 'atendimento'));

-- Verificação de identidade do primeiro acesso.
create table if not exists public.cliente_verificacao (
  id            uuid primary key default gen_random_uuid(),
  cpf           text not null,
  customer_ids  text[] not null default '{}',
  nome          text,
  status        text not null default 'pendente' check (status in ('pendente', 'aprovado', 'recusado')),
  foto_caminho  text,
  consentiu_em  timestamptz not null default now(),
  motivo        text,
  criado_em     timestamptz not null default now(),
  decidido_em   timestamptz,
  decidido_por  text
);
create index if not exists cliente_verificacao_cpf_idx on public.cliente_verificacao (cpf, criado_em desc);
create index if not exists cliente_verificacao_status_idx on public.cliente_verificacao (status, criado_em);
alter table public.cliente_verificacao enable row level security;
alter table public.cliente_verificacao force row level security;
revoke all on public.cliente_verificacao from anon, authenticated;
