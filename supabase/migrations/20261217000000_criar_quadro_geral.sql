-- =====================================================================
-- QUADRO GERAL (estilo Trello) — 17/12/2026
-- =====================================================================
--
-- Cria a base para um quadro Kanban único e geral da empresa (não ligado
-- a um contrato/obra específico), com colunas totalmente customizáveis
-- (criar, renomear, reordenar, excluir) e cards com: título, descrição,
-- responsável, data de prazo, checklist e anexos/fotos.
--
-- Esta migração documenta, para o histórico do git, o esquema que já foi
-- aplicado diretamente no banco de produção em 4 partes através do SQL
-- Editor do painel do Supabase — a ferramenta de migração automática
-- (mcp Supabase apply_migration) ficou bloqueada repetidas vezes pelo
-- classificador de modo automático do Claude Code ("Destructive or
-- Unwanted Actions"), então o próprio usuário rodou o SQL manualmente,
-- em 4 passos, cada um confirmado antes do próximo. Este arquivo é
-- escrito de forma idempotente (IF NOT EXISTS / DROP POLICY IF EXISTS),
-- então também pode ser aplicado com segurança em qualquer outro
-- ambiente (ex.: ao restaurar o banco do zero).
--
-- Tabelas criadas:
--   - quadro_colunas            (colunas do quadro, ordem customizável)
--   - quadro_cards               (cards, um por coluna)
--   - quadro_checklist_itens     (itens de checklist de um card)
--   - quadro_anexos              (anexos/fotos de um card)
--   - perfis_usuarios            (espelho somente nome/e-mail de
--                                 auth.users, para alimentar o seletor
--                                 de "responsável" sem expor a tela de
--                                 gestão de usuários, que continua
--                                 restrita a administradores)
--
-- Também cria o bucket de Storage privado "quadro-anexos" para os
-- arquivos enviados nos cards.
-- =====================================================================

begin;

-- =====================================================================
-- PARTE 1: quadro_colunas e quadro_cards
-- =====================================================================

create table if not exists public.quadro_colunas (
  id bigint generated always as identity primary key,
  nome text not null,
  ordem integer not null default 0,
  cor text,
  created_at timestamptz not null default now()
);

alter table public.quadro_colunas enable row level security;

drop policy if exists "Usuários autenticados podem visualizar colunas do quadro" on public.quadro_colunas;
create policy "Usuários autenticados podem visualizar colunas do quadro"
  on public.quadro_colunas for select to authenticated using (true);

drop policy if exists "Usuários autenticados podem criar colunas do quadro" on public.quadro_colunas;
create policy "Usuários autenticados podem criar colunas do quadro"
  on public.quadro_colunas for insert to authenticated with check (true);

drop policy if exists "Usuários autenticados podem editar colunas do quadro" on public.quadro_colunas;
create policy "Usuários autenticados podem editar colunas do quadro"
  on public.quadro_colunas for update to authenticated using (true) with check (true);

drop policy if exists "Usuários autenticados podem excluir colunas do quadro" on public.quadro_colunas;
create policy "Usuários autenticados podem excluir colunas do quadro"
  on public.quadro_colunas for delete to authenticated using (true);

-- Semeia as 3 colunas padrão apenas se o quadro ainda estiver vazio.
insert into public.quadro_colunas (nome, ordem)
select 'A fazer', 1
where not exists (select 1 from public.quadro_colunas);

insert into public.quadro_colunas (nome, ordem)
select 'Em andamento', 2
where not exists (select 1 from public.quadro_colunas where nome = 'Em andamento');

insert into public.quadro_colunas (nome, ordem)
select 'Concluído', 3
where not exists (select 1 from public.quadro_colunas where nome = 'Concluído');

create table if not exists public.quadro_cards (
  id bigint generated always as identity primary key,
  coluna_id bigint not null references public.quadro_colunas(id) on delete cascade,
  titulo text not null,
  descricao text,
  responsavel_id uuid,
  data_prazo date,
  ordem integer not null default 0,
  criado_por uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists quadro_cards_coluna_id_idx on public.quadro_cards (coluna_id);

alter table public.quadro_cards enable row level security;

drop policy if exists "Usuários autenticados podem visualizar cards do quadro" on public.quadro_cards;
create policy "Usuários autenticados podem visualizar cards do quadro"
  on public.quadro_cards for select to authenticated using (true);

drop policy if exists "Usuários autenticados podem criar cards do quadro" on public.quadro_cards;
create policy "Usuários autenticados podem criar cards do quadro"
  on public.quadro_cards for insert to authenticated with check (true);

drop policy if exists "Usuários autenticados podem editar cards do quadro" on public.quadro_cards;
create policy "Usuários autenticados podem editar cards do quadro"
  on public.quadro_cards for update to authenticated using (true) with check (true);

drop policy if exists "Usuários autenticados podem excluir cards do quadro" on public.quadro_cards;
create policy "Usuários autenticados podem excluir cards do quadro"
  on public.quadro_cards for delete to authenticated using (true);

-- =====================================================================
-- PARTE 2: quadro_checklist_itens e quadro_anexos
-- =====================================================================

create table if not exists public.quadro_checklist_itens (
  id bigint generated always as identity primary key,
  card_id bigint not null references public.quadro_cards(id) on delete cascade,
  texto text not null,
  concluido boolean not null default false,
  ordem integer not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists quadro_checklist_itens_card_id_idx on public.quadro_checklist_itens (card_id);

alter table public.quadro_checklist_itens enable row level security;

drop policy if exists "Usuários autenticados podem visualizar itens de checklist do quadro" on public.quadro_checklist_itens;
create policy "Usuários autenticados podem visualizar itens de checklist do quadro"
  on public.quadro_checklist_itens for select to authenticated using (true);

drop policy if exists "Usuários autenticados podem criar itens de checklist do quadro" on public.quadro_checklist_itens;
create policy "Usuários autenticados podem criar itens de checklist do quadro"
  on public.quadro_checklist_itens for insert to authenticated with check (true);

drop policy if exists "Usuários autenticados podem editar itens de checklist do quadro" on public.quadro_checklist_itens;
create policy "Usuários autenticados podem editar itens de checklist do quadro"
  on public.quadro_checklist_itens for update to authenticated using (true) with check (true);

drop policy if exists "Usuários autenticados podem excluir itens de checklist do quadro" on public.quadro_checklist_itens;
create policy "Usuários autenticados podem excluir itens de checklist do quadro"
  on public.quadro_checklist_itens for delete to authenticated using (true);

create table if not exists public.quadro_anexos (
  id bigint generated always as identity primary key,
  card_id bigint not null references public.quadro_cards(id) on delete cascade,
  nome_arquivo text not null,
  caminho_storage text not null,
  tipo text,
  tamanho_bytes bigint,
  enviado_por uuid,
  created_at timestamptz not null default now()
);

create index if not exists quadro_anexos_card_id_idx on public.quadro_anexos (card_id);

alter table public.quadro_anexos enable row level security;

-- Anexos são imutáveis depois de enviados: sem política de update.
drop policy if exists "Usuários autenticados podem visualizar anexos do quadro" on public.quadro_anexos;
create policy "Usuários autenticados podem visualizar anexos do quadro"
  on public.quadro_anexos for select to authenticated using (true);

drop policy if exists "Usuários autenticados podem criar anexos do quadro" on public.quadro_anexos;
create policy "Usuários autenticados podem criar anexos do quadro"
  on public.quadro_anexos for insert to authenticated with check (true);

drop policy if exists "Usuários autenticados podem excluir anexos do quadro" on public.quadro_anexos;
create policy "Usuários autenticados podem excluir anexos do quadro"
  on public.quadro_anexos for delete to authenticated using (true);

-- =====================================================================
-- PARTE 3: bucket de Storage para os anexos do quadro
-- =====================================================================

insert into storage.buckets (id, name, public)
select 'quadro-anexos', 'quadro-anexos', false
where not exists (select 1 from storage.buckets where id = 'quadro-anexos');

drop policy if exists "Usuários autenticados podem visualizar anexos do bucket do quadro" on storage.objects;
create policy "Usuários autenticados podem visualizar anexos do bucket do quadro"
  on storage.objects for select to authenticated
  using (bucket_id = 'quadro-anexos');

drop policy if exists "Usuários autenticados podem enviar anexos ao bucket do quadro" on storage.objects;
create policy "Usuários autenticados podem enviar anexos ao bucket do quadro"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'quadro-anexos');

drop policy if exists "Usuários autenticados podem excluir anexos do bucket do quadro" on storage.objects;
create policy "Usuários autenticados podem excluir anexos do bucket do quadro"
  on storage.objects for delete to authenticated
  using (bucket_id = 'quadro-anexos');

-- =====================================================================
-- PARTE 4: perfis_usuarios (espelho leve de auth.users) + vínculos
-- =====================================================================
--
-- A função "gerenciar-usuarios" existente é restrita a administradores
-- (app_metadata.perfil = 'admin'), então não serve para alimentar o
-- seletor de "responsável" de um card para qualquer usuário comum. Esta
-- tabela guarda só nome e e-mail (nada sensível) e é mantida em dia por
-- um gatilho em auth.users — a gestão de usuários em si continua
-- acontecendo exclusivamente pela tela de Usuários / função
-- "gerenciar-usuarios", sem nenhuma mudança nesse fluxo.

create table if not exists public.perfis_usuarios (
  id uuid primary key references auth.users(id) on delete cascade,
  nome text,
  email text not null,
  atualizado_em timestamptz not null default now()
);

alter table public.perfis_usuarios enable row level security;

drop policy if exists "Usuários autenticados podem visualizar perfis de usuários" on public.perfis_usuarios;
create policy "Usuários autenticados podem visualizar perfis de usuários"
  on public.perfis_usuarios for select to authenticated using (true);

create or replace function public.sincronizar_perfil_usuario()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.perfis_usuarios (id, nome, email, atualizado_em)
  values (new.id, new.raw_user_meta_data->>'nome', new.email, now())
  on conflict (id) do update
    set nome = excluded.nome,
        email = excluded.email,
        atualizado_em = now();
  return new;
end;
$$;

drop trigger if exists sincronizar_perfil_usuario_trigger on auth.users;
create trigger sincronizar_perfil_usuario_trigger
  after insert or update of raw_user_meta_data, email on auth.users
  for each row execute function public.sincronizar_perfil_usuario();

-- Preenche a tabela com os usuários que já existem hoje.
insert into public.perfis_usuarios (id, nome, email, atualizado_em)
select id, raw_user_meta_data->>'nome', email, now()
from auth.users
on conflict (id) do update
  set nome = excluded.nome,
      email = excluded.email,
      atualizado_em = now();

-- Vincula retroativamente responsavel_id / criado_por / enviado_por a
-- perfis_usuarios agora que a tabela existe.
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'quadro_cards_responsavel_id_fkey'
  ) then
    alter table public.quadro_cards
      add constraint quadro_cards_responsavel_id_fkey
      foreign key (responsavel_id) references public.perfis_usuarios(id) on delete set null;
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'quadro_cards_criado_por_fkey'
  ) then
    alter table public.quadro_cards
      add constraint quadro_cards_criado_por_fkey
      foreign key (criado_por) references public.perfis_usuarios(id) on delete set null;
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'quadro_anexos_enviado_por_fkey'
  ) then
    alter table public.quadro_anexos
      add constraint quadro_anexos_enviado_por_fkey
      foreign key (enviado_por) references public.perfis_usuarios(id) on delete set null;
  end if;
end;
$$;

commit;

-- =====================================================================
-- Verificação feita em produção após aplicar as 4 partes acima (todas
-- "Sucess" confirmadas pelo usuário no SQL Editor do Supabase):
--
--   quadro_colunas: 3, quadro_cards: 0, quadro_checklist_itens: 0,
--   quadro_anexos: 0, perfis_usuarios: 2, storage_bucket: 1
--
-- Tudo exatamente como esperado para um quadro recém-criado.
-- =====================================================================
