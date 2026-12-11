-- Push no celular do app de gestão (11/12/2026), regra do app de vistoria (js/engenharia/vistoria-regra.js).
-- Um aparelho inscrito por linha. Tudo passa pela rota /api/vistoria-app (login do Integra) com a chave de serviço:
-- nenhuma leitura pelo navegador. Sem chave secreta aqui: endpoint e chaves públicas do navegador.
create table if not exists public.push_inscricoes (
  endpoint      text primary key,
  email         text not null,
  p256dh        text not null,
  auth          text not null,
  aparelho      text,
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index if not exists push_inscricoes_email_idx on public.push_inscricoes (lower(email));
alter table public.push_inscricoes enable row level security;
alter table public.push_inscricoes force row level security;
revoke all on public.push_inscricoes from anon, authenticated;
