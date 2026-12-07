-- Caixa recebimentos@ (Central de e-mail, 05/12/2026): cada mensagem recebida em qualquer pasta da caixa
-- (menos Itens Enviados, Excluídos, Lixo eletrônico e Rascunhos), com o cliente identificado pelo e-mail do cadastro.
-- Gravada só pelo servidor (/api/caixa-recebimentos, service role); os usuários ativos leem (home do operador).
-- status: pendente -> respondida (resposta pelo Integra ou pelo Outlook, vista em Itens Enviados na mesma conversa)
--         ou resolvida (marcada à mão, sem resposta). classificacao: cliente | a_identificar | outros.
create table public.caixa_recebimentos_mensagens (
  id                  text primary key,                 -- hash do internetMessageId (o id do Graph muda ao mover de pasta)
  graph_id            text,
  conversation_id     text,
  internet_message_id text,
  caixa               text,
  pasta               text,
  de                  text,
  de_nome             text,
  assunto             text,
  recebido_em         timestamptz,
  preview             text,
  customer_id         text,
  customer_ids        jsonb not null default '[]'::jsonb,
  envio_id            text,
  classificacao       text not null default 'outros',
  status              text not null default 'pendente',
  operador            text,
  respondido_em       timestamptz,
  respondido_por      text,
  extra               jsonb not null default '{}'::jsonb,
  criado_em           timestamptz not null default now(),
  atualizado_em       timestamptz not null default now()
);
create index caixa_rec_status_idx on public.caixa_recebimentos_mensagens (classificacao, status, recebido_em desc);
create index caixa_rec_conversa_idx on public.caixa_recebimentos_mensagens (conversation_id);
create index caixa_rec_cliente_idx on public.caixa_recebimentos_mensagens (customer_id);
create trigger caixa_recebimentos_mensagens_atualizado_em before update on public.caixa_recebimentos_mensagens
  for each row execute function privado.tocar_atualizado_em();
alter table public.caixa_recebimentos_mensagens enable row level security;
create policy "caixa_recebimentos_mensagens: ativos leem" on public.caixa_recebimentos_mensagens
  for select to authenticated using ((select privado.usuario_ativo()));
revoke all on public.caixa_recebimentos_mensagens from anon;
