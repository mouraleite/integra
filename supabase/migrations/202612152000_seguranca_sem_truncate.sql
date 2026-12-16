-- 15/12/2026: usuário logado e visitante não esvaziam tabela (TRUNCATE ignora o RLS) nem criam gatilho/referência.
-- Ler, gravar, alterar e apagar continuam como estavam (controlados pelo RLS de cada tabela).
do $$
declare r record;
begin
  for r in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relkind in ('r', 'p')
  loop
    execute format('revoke truncate, trigger, references on public.%I from authenticated, anon', r.relname);
  end loop;
end $$;
-- Tabelas novas criadas pelo postgres: sem TRUNCATE/TRIGGER/REFERENCES para logado; nada automático para visitante.
alter default privileges for role postgres in schema public revoke truncate, trigger, references on tables from authenticated;
alter default privileges for role postgres in schema public revoke all on tables from anon;
