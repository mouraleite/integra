-- 24/12/2026: cada aba do Integra grava um sinal por minuto em usuarios_online, e o tempo real do Supabase
-- processava cada gravação. A tela "Usuários online" agora relê a cada 30 s (v1.0.3058). Para voltar:
-- alter publication supabase_realtime add table public.usuarios_online;
alter publication supabase_realtime drop table public.usuarios_online;
