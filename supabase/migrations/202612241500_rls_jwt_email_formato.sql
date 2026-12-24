-- 24/12/2026: só reescreve "( SELECT (auth.jwt() ->> 'email'))" como "((SELECT auth.jwt()) ->> 'email')".
-- Mesmo resultado e mesma regra de acesso; o formato é o reconhecido pelo aviso de desempenho do Supabase.
-- Cópia das regras antes da mudança: configuracoes 'claude/backup_rls_initplan/2026-12-24'.
do $$
declare p record; velho text := '( SELECT (auth.jwt() ->> ''email''::text))'; novo text := '((SELECT auth.jwt()) ->> ''email''::text)'; s text;
begin
  for p in select tablename, policyname, cmd, qual, with_check from pg_policies
           where schemaname = 'public' and (coalesce(qual,'') || coalesce(with_check,'')) like '%' || velho || '%'
  loop
    s := format('alter policy %I on public.%I', p.policyname, p.tablename);
    if p.qual is not null and p.cmd <> 'INSERT' then s := s || ' using (' || replace(p.qual, velho, novo) || ')'; end if;
    if p.with_check is not null then s := s || ' with check (' || replace(p.with_check, velho, novo) || ')'; end if;
    execute s;
  end loop;
end $$;
