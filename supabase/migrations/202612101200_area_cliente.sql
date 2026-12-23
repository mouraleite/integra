-- Área do cliente no celular (10/12/2026). O comprador entra com CPF + código de 6 dígitos enviado ao e-mail
-- cadastrado no Sienge. Tudo passa pela rota /api/cliente (servidor, chave de serviço): estas tabelas não têm
-- leitura pelo navegador do cliente. Só a fila de pedidos é lida/alterada pelos usuários ativos do Integra.

-- Códigos de acesso: guardamos só o hash do código; vale 10 minutos e 5 tentativas.
create table public.cliente_otp (
  id            uuid primary key default gen_random_uuid(),
  cpf           text not null,
  codigo_hash   text not null,
  sal           text not null,
  expira_em     timestamptz not null,
  tentativas    integer not null default 0,
  usado         boolean not null default false,
  ip            text,
  criado_em     timestamptz not null default now()
);
create index cliente_otp_cpf_idx on public.cliente_otp (cpf, criado_em desc);
alter table public.cliente_otp enable row level security;
alter table public.cliente_otp force row level security;
revoke all on public.cliente_otp from anon, authenticated;

-- Sessões: só o hash do token; vale 2 horas.
create table public.cliente_sessoes (
  token_hash    text primary key,
  cpf           text not null,
  customer_ids  text[] not null default '{}',
  nome          text,
  expira_em     timestamptz not null,
  ip            text,
  criado_em     timestamptz not null default now(),
  ultimo_uso    timestamptz
);
create index cliente_sessoes_cpf_idx on public.cliente_sessoes (cpf);
alter table public.cliente_sessoes enable row level security;
alter table public.cliente_sessoes force row level security;
revoke all on public.cliente_sessoes from anon, authenticated;

-- Registro do que o cliente fez (auditoria e limites: boletos gerados por dia etc.).
create table public.cliente_log (
  id            bigserial primary key,
  cpf           text not null,
  acao          text not null,
  titulo        text,
  detalhe       jsonb not null default '{}'::jsonb,
  ip            text,
  criado_em     timestamptz not null default now()
);
create index cliente_log_cpf_idx on public.cliente_log (cpf, acao, criado_em desc);
alter table public.cliente_log enable row level security;
alter table public.cliente_log force row level security;
create policy "cliente_log: ativos leem" on public.cliente_log
  for select to authenticated using ((select privado.usuario_ativo()));
revoke all on public.cliente_log from anon;

-- Pedidos de antecipação e renegociação enviados pelo cliente (fila da cobrança).
create table public.cliente_pedidos (
  id            uuid primary key default gen_random_uuid(),
  tipo          text not null check (tipo in ('antecipacao', 'renegociacao')),
  cpf           text not null,
  customer_id   text,
  cliente       text,
  titulo        text,
  empreendimento text,
  unidade       text,
  detalhe       jsonb not null default '{}'::jsonb,
  mensagem      text,
  status        text not null default 'novo' check (status in ('novo', 'em_atendimento', 'concluido', 'recusado')),
  atendido_por  text,
  resposta      text,
  respondido_em timestamptz,
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index cliente_pedidos_status_idx on public.cliente_pedidos (status, criado_em desc);
create index cliente_pedidos_customer_idx on public.cliente_pedidos (customer_id);
create trigger cliente_pedidos_atualizado_em before update on public.cliente_pedidos
  for each row execute function privado.tocar_atualizado_em();
alter table public.cliente_pedidos enable row level security;
alter table public.cliente_pedidos force row level security;
create policy "cliente_pedidos: ativos leem" on public.cliente_pedidos
  for select to authenticated using ((select privado.usuario_ativo()));
create policy "cliente_pedidos: ativos alteram" on public.cliente_pedidos
  for update to authenticated using ((select privado.usuario_ativo())) with check ((select privado.usuario_ativo()));
revoke all on public.cliente_pedidos from anon;
