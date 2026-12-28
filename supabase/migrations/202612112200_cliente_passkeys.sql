-- Área do cliente (11/12/2026): entrada com a digital/rosto do celular (chaves de acesso / WebAuthn).
-- O servidor guarda só a chave pública; a digital nunca sai do aparelho. Tudo passa pela rota /api/cliente com a
-- chave de serviço: nenhuma leitura pelo navegador. Separado de 202612102000 (selfie), que continua sem aplicar.

-- Chaves de acesso (digital/rosto): só a chave pública; a digital nunca sai do aparelho.
create table if not exists public.cliente_passkeys (
  id            uuid primary key default gen_random_uuid(),
  cpf           text not null,
  credential_id text not null unique,
  public_key    text not null,
  counter       bigint not null default 0,
  transports    text[] not null default '{}',
  aparelho      text,
  criado_em     timestamptz not null default now(),
  ultimo_uso    timestamptz
);
create index if not exists cliente_passkeys_cpf_idx on public.cliente_passkeys (cpf);
alter table public.cliente_passkeys enable row level security;
alter table public.cliente_passkeys force row level security;
revoke all on public.cliente_passkeys from anon, authenticated;

-- Desafios da chave de acesso: valem 5 minutos e são usados uma vez.
create table if not exists public.cliente_passkey_desafios (
  id            uuid primary key default gen_random_uuid(),
  tipo          text not null check (tipo in ('registro', 'entrada')),
  cpf           text,
  desafio       text not null,
  expira_em     timestamptz not null,
  usado         boolean not null default false,
  criado_em     timestamptz not null default now()
);
alter table public.cliente_passkey_desafios enable row level security;
alter table public.cliente_passkey_desafios force row level security;
revoke all on public.cliente_passkey_desafios from anon, authenticated;
