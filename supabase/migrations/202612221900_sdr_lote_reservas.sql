-- 22/12/2026: SDR › reserva do lote no Integra (nada vai para o CV).
-- separado: lote disponível guardado para um interessado por um prazo (um só ativo por lote).
-- interesse: lote que pode cair; quando volta ao estoque, o operador recebe o pop-up e o e-mail.
-- Quem lê: administrador ou quem tem a permissão da Fila de espera (sub_sdr_geral_fila_acessar).
-- Gravação só pelo servidor (/api/sdr-lote-reserva), que confere o CV ao vivo. Nada é apagado.

create table public.sdr_lote_reservas (
  id                uuid primary key default gen_random_uuid(),
  tipo              text not null check (tipo in ('separado', 'interesse')),
  enterprise_id     text not null,
  empreendimento    text,
  unidade           text not null,
  unidade_chave     text not null,
  interessado_tipo  text not null check (interessado_tipo in ('sienge', 'cv')),
  interessado_id    text not null,
  interessado_nome  text,
  operador_email    text not null,
  operador_nome     text,
  obs               text,
  ate               date not null,
  status            text not null default 'ativo' check (status in ('ativo', 'avisado', 'convertido', 'cancelado', 'vencido')),
  avisado_em        timestamptz,
  email_em          timestamptz,
  decidido_por      text,
  decidido_em       timestamptz,
  criado_em         timestamptz not null default now(),
  atualizado_em     timestamptz
);
create index sdr_lote_reservas_status_idx on public.sdr_lote_reservas (status, tipo);
create index sdr_lote_reservas_lote_idx on public.sdr_lote_reservas (enterprise_id, unidade_chave);
create unique index sdr_lote_reservas_um_separado on public.sdr_lote_reservas (enterprise_id, unidade_chave)
  where tipo = 'separado' and status = 'ativo';
alter table public.sdr_lote_reservas enable row level security;
alter table public.sdr_lote_reservas force row level security;
create policy "sdr_lote_reservas: sdr le" on public.sdr_lote_reservas
  for select to authenticated using ((select privado.tem_permissao('sub_sdr_geral_fila_acessar')));
-- O Supabase dá todos os privilégios por padrão (inclusive TRUNCATE, que ignora o RLS): tira tudo e concede só a leitura.
revoke all on public.sdr_lote_reservas from anon, authenticated;
grant select on public.sdr_lote_reservas to authenticated;
