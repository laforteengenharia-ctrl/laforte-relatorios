-- =====================================================================
-- VÁRIOS QUADROS (18/12/2026)
-- =====================================================================
--
-- A feature "Quadro" (estilo Trello), criada em 17/12/2026, começou como
-- um único quadro geral da empresa. A pedido do usuário, agora é possível
-- criar vários quadros (ex.: um por assunto/equipe/obra), cada um com seu
-- próprio conjunto de colunas e cards.
--
-- Esta migração documenta, para o histórico do git, o esquema aplicado
-- diretamente em produção via SQL Editor do Supabase (a ferramenta de
-- migração automática continuou bloqueada pelo classificador de modo
-- automático do Claude Code). É idempotente, então pode ser aplicada com
-- segurança em qualquer outro ambiente.
--
-- Cria a tabela public.quadros (um registro por quadro) e adiciona a
-- coluna quadro_id em public.quadro_colunas, migrando as 3 colunas já
-- existentes ("A fazer"/"Em andamento"/"Concluído") para um quadro
-- chamado "Quadro Geral", sem perder nada.
-- =====================================================================

begin;

create table if not exists public.quadros (
  id bigint generated always as identity primary key,
  nome text not null,
  ordem integer not null default 0,
  created_at timestamptz not null default now()
);

alter table public.quadros enable row level security;

drop policy if exists "Usuários autenticados podem visualizar quadros" on public.quadros;
create policy "Usuários autenticados podem visualizar quadros"
  on public.quadros for select to authenticated using (true);

drop policy if exists "Usuários autenticados podem criar quadros" on public.quadros;
create policy "Usuários autenticados podem criar quadros"
  on public.quadros for insert to authenticated with check (true);

drop policy if exists "Usuários autenticados podem editar quadros" on public.quadros;
create policy "Usuários autenticados podem editar quadros"
  on public.quadros for update to authenticated using (true) with check (true);

drop policy if exists "Usuários autenticados podem excluir quadros" on public.quadros;
create policy "Usuários autenticados podem excluir quadros"
  on public.quadros for delete to authenticated using (true);

-- Cria um quadro padrão para receber as colunas que já existem.
insert into public.quadros (nome, ordem)
select 'Quadro Geral', 1
where not exists (select 1 from public.quadros);

alter table public.quadro_colunas add column if not exists quadro_id bigint;

update public.quadro_colunas
set quadro_id = (select id from public.quadros order by ordem asc limit 1)
where quadro_id is null;

alter table public.quadro_colunas alter column quadro_id set not null;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'quadro_colunas_quadro_id_fkey'
  ) then
    alter table public.quadro_colunas
      add constraint quadro_colunas_quadro_id_fkey
      foreign key (quadro_id) references public.quadros(id) on delete cascade;
  end if;
end;
$$;

create index if not exists quadro_colunas_quadro_id_idx on public.quadro_colunas (quadro_id);

commit;
