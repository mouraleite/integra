-- Área do cliente (13/12/2026): envios automáticos e lembretes que o próprio cliente agenda (boleto, extrato,
-- lembrete de um assunto). Tudo passa pela rota /api/cliente e pela rotina diária cliente-agenda-rotina (chave de
-- serviço): sem leitura pelo navegador. O e-mail sai pela caixa recebimentos@; o push pela tabela push_inscricoes
-- (email = "cliente:" + cpf).
create table if not exists public.cliente_agendamentos (
  id             uuid primary key default gen_random_uuid(),
  cpf            text not null,
  tipo           text not null check (tipo in ('boleto', 'extrato', 'lembrete')),
  titulo         text,
  regra          jsonb not null default '{}'::jsonb,
  email          text,
  push           boolean not null default false,
  ativo          boolean not null default true,
  proximo        date,
  ultimo_envio   timestamptz,
  ultimo_status  text,
  falhas         integer not null default 0,
  criado_em      timestamptz not null default now(),
  cancelado_em   timestamptz
);
create index if not exists cliente_agendamentos_cpf_idx on public.cliente_agendamentos (cpf);
create index if not exists cliente_agendamentos_fila_idx on public.cliente_agendamentos (ativo, proximo);
alter table public.cliente_agendamentos enable row level security;
alter table public.cliente_agendamentos force row level security;
revoke all on public.cliente_agendamentos from anon, authenticated;
