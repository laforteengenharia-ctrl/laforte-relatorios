-- Itens do orçamento de um contrato (planilha de preços) e o avanço físico
-- acumulado registrado em cada medição, usados para calcular o valor a ser
-- cobrado em cada medição (nova aba "Medição" na página do contrato,
-- criada em 27/11/2026, a pedido do usuário: "montar a planilha com o
-- valor a ser cobrado").
--
-- Modelo adotado (avanço acumulado, igual ao usado em obras):
-- - `contrato_itens` é a planilha orçamentária fixa do contrato: cada linha
--   tem a quantidade contratada e o valor unitário de um serviço.
-- - `medicao_itens` registra, para cada medição (mesmo cadastro de
--   "medicoes" já usado em Relatórios fotográficos), a quantidade ACUMULADA
--   executada de cada item até aquela medição — não a quantidade só
--   daquele período.
-- - O valor a cobrar em cada medição é calculado no app (não aqui no banco)
--   como a diferença entre o valor acumulado desta medição e o valor
--   acumulado da medição anterior do mesmo contrato.

create table if not exists public.contrato_itens (
  id bigint generated always as identity primary key,
  contrato_id bigint not null,
  ordem integer not null default 0,
  descricao text not null,
  unidade text,
  quantidade_contratada numeric(14,4) not null default 0,
  valor_unitario numeric(14,2) not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists contrato_itens_contrato_id_idx
  on public.contrato_itens (contrato_id);

create table if not exists public.medicao_itens (
  id bigint generated always as identity primary key,
  medicao_id bigint not null,
  contrato_item_id bigint not null references public.contrato_itens (id) on delete cascade,
  quantidade_acumulada numeric(14,4) not null default 0,
  atualizado_em timestamptz not null default now(),
  constraint medicao_itens_medicao_item_unique unique (medicao_id, contrato_item_id)
);

create index if not exists medicao_itens_medicao_id_idx
  on public.medicao_itens (medicao_id);

alter table public.contrato_itens enable row level security;
alter table public.medicao_itens enable row level security;

-- Mesmo padrão já usado no restante do sistema: qualquer usuário autenticado
-- tem acesso total (sem distinção de perfil para os dados em si).
create policy "contrato_itens_select_authenticated" on public.contrato_itens
  for select to authenticated using (true);
create policy "contrato_itens_insert_authenticated" on public.contrato_itens
  for insert to authenticated with check (true);
create policy "contrato_itens_update_authenticated" on public.contrato_itens
  for update to authenticated using (true) with check (true);
create policy "contrato_itens_delete_authenticated" on public.contrato_itens
  for delete to authenticated using (true);

create policy "medicao_itens_select_authenticated" on public.medicao_itens
  for select to authenticated using (true);
create policy "medicao_itens_insert_authenticated" on public.medicao_itens
  for insert to authenticated with check (true);
create policy "medicao_itens_update_authenticated" on public.medicao_itens
  for update to authenticated using (true) with check (true);
create policy "medicao_itens_delete_authenticated" on public.medicao_itens
  for delete to authenticated using (true);
