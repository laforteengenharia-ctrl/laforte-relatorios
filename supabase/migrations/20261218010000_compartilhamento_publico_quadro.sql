-- =====================================================================
-- LINK DE COMPARTILHAMENTO PÚBLICO DO QUADRO (18/12/2026)
-- =====================================================================
--
-- Permite compartilhar um quadro específico com alguém de fora da
-- empresa (ex.: o fiscal do contrato), por um link, sem precisar criar
-- conta/login para essa pessoa. Quem abre o link pode ver o quadro
-- inteiro e registrar pendências (cards), anexar fotos a elas e
-- movê-las entre colunas — tudo isso é resolvido pela nova Edge
-- Function "quadro-publico" (supabase/functions/quadro-publico), que
-- valida o token e faz as operações com a service role key, sem
-- depender de login nem das políticas de RLS abaixo.
--
-- Esta migração só adiciona as colunas necessárias; a lógica de acesso
-- fica inteira na Edge Function.
-- =====================================================================

begin;

alter table public.quadros add column if not exists token_publico uuid not null default gen_random_uuid();
alter table public.quadros add column if not exists link_publico_ativo boolean not null default false;

-- Identifica quem registrou um card/anexo pelo link público (não tem
-- conta no sistema, então guardamos só o nome que a pessoa informou).
alter table public.quadro_cards add column if not exists criado_por_externo text;
alter table public.quadro_anexos add column if not exists enviado_por_externo text;

create unique index if not exists quadros_token_publico_idx on public.quadros (token_publico);

commit;
