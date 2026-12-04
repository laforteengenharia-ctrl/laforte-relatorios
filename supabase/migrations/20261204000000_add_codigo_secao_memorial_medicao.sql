-- Pedido do usuário em 04/12/2026: a Planilha ATA e a planilha de cada
-- medição devem ter a mesma estrutura da planilha oficial da CASAN (ex.:
-- "Med01_-_Ilha_Norte_-_1529.xls") — itens com Código (ex.: 10102) dentro de
-- Seções/categorias (ex.: "CANTEIRO DE OBRAS") — e cada medição deve ter seu
-- próprio "Memorial de cálculo", igual à aba "Memorial" daquela planilha:
-- um conjunto de blocos livres (um por local/serviço), cada um com colunas
-- de medida que variam de bloco pra bloco (Comp./Largura/Altura/Área etc.)
-- e linhas com os valores lançados — não é um campo único por item, é uma
-- área de cálculo auxiliar por medição.

alter table public.contrato_itens
  add column if not exists codigo text,
  add column if not exists secao text not null default '';

-- Um bloco do memorial = uma tabela de medidas livre (título + nomes das
-- colunas, definidos pelo usuário na hora, iguais aos blocos da planilha
-- real: "Portão" com Comp./Altura/Área, "Poço Gramal" com
-- Comp./Largura/Altura/Esp./Volume/Área etc.).
create table if not exists public.medicao_memorial_blocos (
  id bigint generated always as identity primary key,
  medicao_id bigint not null,
  ordem integer not null default 0,
  titulo text not null default '',
  colunas jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

-- Uma linha dentro de um bloco: um rótulo (ex.: "Verniz") + um valor por
-- coluna do bloco, na mesma ordem.
create table if not exists public.medicao_memorial_linhas (
  id bigint generated always as identity primary key,
  bloco_id bigint not null references public.medicao_memorial_blocos (id) on delete cascade,
  ordem integer not null default 0,
  rotulo text not null default '',
  valores jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists medicao_memorial_blocos_medicao_id_idx
  on public.medicao_memorial_blocos (medicao_id);
create index if not exists medicao_memorial_linhas_bloco_id_idx
  on public.medicao_memorial_linhas (bloco_id);

alter table public.medicao_memorial_blocos enable row level security;
alter table public.medicao_memorial_linhas enable row level security;

-- Mesmo padrão já usado no restante do sistema: qualquer usuário autenticado
-- tem acesso total (sem distinção de perfil para os dados em si).
create policy "medicao_memorial_blocos_select_authenticated" on public.medicao_memorial_blocos
  for select to authenticated using (true);
create policy "medicao_memorial_blocos_insert_authenticated" on public.medicao_memorial_blocos
  for insert to authenticated with check (true);
create policy "medicao_memorial_blocos_update_authenticated" on public.medicao_memorial_blocos
  for update to authenticated using (true) with check (true);
create policy "medicao_memorial_blocos_delete_authenticated" on public.medicao_memorial_blocos
  for delete to authenticated using (true);

create policy "medicao_memorial_linhas_select_authenticated" on public.medicao_memorial_linhas
  for select to authenticated using (true);
create policy "medicao_memorial_linhas_insert_authenticated" on public.medicao_memorial_linhas
  for insert to authenticated with check (true);
create policy "medicao_memorial_linhas_update_authenticated" on public.medicao_memorial_linhas
  for update to authenticated using (true) with check (true);
create policy "medicao_memorial_linhas_delete_authenticated" on public.medicao_memorial_linhas
  for delete to authenticated using (true);
