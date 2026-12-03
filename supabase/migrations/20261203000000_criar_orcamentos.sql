-- Tela "Orçamentos" (item novo no menu lateral, a pedido do usuário em
-- 03/12/2026): monta orçamentos avulsos (não precisam estar vinculados a
-- nenhum contrato) escolhendo itens de um catálogo de preços montado a
-- partir de TODOS os lançamentos de custo já feitos em qualquer frente/
-- contrato do sistema (sempre com o último valor unitário salvo de cada
-- item), ou digitando um item novo manualmente quando ele ainda não tem
-- histórico. O catálogo em si não fica salvo no banco — é montado na hora,
-- consultando as planilhas do Drive (ver Orcamentos.jsx) — só o orçamento
-- final (nome + itens escolhidos/quantidades/valores) é salvo aqui.

create table if not exists public.orcamentos (
  id bigint generated always as identity primary key,
  nome text not null,
  observacao text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.orcamento_itens (
  id bigint generated always as identity primary key,
  orcamento_id bigint not null references public.orcamentos (id) on delete cascade,
  ordem integer not null default 0,
  descricao text not null,
  unidade text,
  quantidade numeric(14,4) not null default 0,
  valor_unitario numeric(14,2) not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists orcamento_itens_orcamento_id_idx
  on public.orcamento_itens (orcamento_id);

alter table public.orcamentos enable row level security;
alter table public.orcamento_itens enable row level security;

-- Mesmo padrão já usado no restante do sistema: qualquer usuário autenticado
-- tem acesso total (sem distinção de perfil para os dados em si).
create policy "orcamentos_select_authenticated" on public.orcamentos
  for select to authenticated using (true);
create policy "orcamentos_insert_authenticated" on public.orcamentos
  for insert to authenticated with check (true);
create policy "orcamentos_update_authenticated" on public.orcamentos
  for update to authenticated using (true) with check (true);
create policy "orcamentos_delete_authenticated" on public.orcamentos
  for delete to authenticated using (true);

create policy "orcamento_itens_select_authenticated" on public.orcamento_itens
  for select to authenticated using (true);
create policy "orcamento_itens_insert_authenticated" on public.orcamento_itens
  for insert to authenticated with check (true);
create policy "orcamento_itens_update_authenticated" on public.orcamento_itens
  for update to authenticated using (true) with check (true);
create policy "orcamento_itens_delete_authenticated" on public.orcamento_itens
  for delete to authenticated using (true);
