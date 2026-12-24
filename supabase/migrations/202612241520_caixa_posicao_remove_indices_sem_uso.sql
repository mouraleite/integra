-- 24/12/2026: índices nunca usados numa tabela grande e com gravação diária (o código lê caixa_posicao pela data, d).
-- Definições guardadas em configuracoes 'claude/backup_indices/2026-12-24' para recriar se precisar.
drop index if exists public.caixa_posicao_uid_idx;
drop index if exists public.caixa_posicao_cid_idx;
