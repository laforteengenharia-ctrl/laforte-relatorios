-- Simulações de precificação (sub-aba "Simulações" dentro de Orçamentos) —
-- selecionar funcionários/empreiteiros e produtos/serviços, informar o
-- lucro líquido desejado e os percentuais de impostos/tributos que incidem
-- sobre o preço de venda, e calcular quanto cobrar. Pedido do usuário em
-- 03/12/2026.
--
-- Modelada no mesmo padrão de orcamentos/orcamento_itens
-- (20261203000000_criar_orcamentos.sql).

create table if not exists public.simulacoes (
  id bigint generated always as identity primary key,
  nome text not null,
  observacao text,
  lucro_desejado numeric(14,2) not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Um item por linha de custo (mão de obra OU produto/serviço) — "tipo"
-- distingue os dois pra exibir em seções separadas na tela, mas ambos
-- entram igual na soma do custo total.
create table if not exists public.simulacao_itens (
  id bigint generated always as identity primary key,
  simulacao_id bigint not null references public.simulacoes (id) on delete cascade,
  tipo text not null default 'produto',
  ordem integer not null default 0,
  descricao text not null,
  unidade text,
  quantidade numeric(14,4) not null default 0,
  valor_unitario numeric(14,2) not null default 0,
  created_at timestamptz not null default now()
);

-- Lista livre de percentuais de imposto/tributo (ex.: "INSS", "ISS",
-- "Simples Nacional") — o usuário nomeia e define cada um, sem percentual
-- fixo pré-cadastrado (os regimes tributários variam demais pra chutar).
create table if not exists public.simulacao_impostos (
  id bigint generated always as identity primary key,
  simulacao_id bigint not null references public.simulacoes (id) on delete cascade,
  ordem integer not null default 0,
  nome text not null,
  percentual numeric(6,3) not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists simulacao_itens_simulacao_id_idx
  on public.simulacao_itens (simulacao_id);
create index if not exists simulacao_impostos_simulacao_id_idx
  on public.simulacao_impostos (simulacao_id);

alter table public.simulacoes enable row level security;
alter table public.simulacao_itens enable row level security;
alter table public.simulacao_impostos enable row level security;

-- Mesmo padrão já usado no restante do sistema: qualquer usuário autenticado
-- tem acesso total (sem distinção de perfil para os dados em si).
create policy "simulacoes_select_authenticated" on public.simulacoes
  for select to authenticated using (true);
create policy "simulacoes_insert_authenticated" on public.simulacoes
  for insert to authenticated with check (true);
create policy "simulacoes_update_authenticated" on public.simulacoes
  for update to authenticated using (true) with check (true);
create policy "simulacoes_delete_authenticated" on public.simulacoes
  for delete to authenticated using (true);

create policy "simulacao_itens_select_authenticated" on public.simulacao_itens
  for select to authenticated using (true);
create policy "simulacao_itens_insert_authenticated" on public.simulacao_itens
  for insert to authenticated with check (true);
create policy "simulacao_itens_update_authenticated" on public.simulacao_itens
  for update to authenticated using (true) with check (true);
create policy "simulacao_itens_delete_authenticated" on public.simulacao_itens
  for delete to authenticated using (true);

create policy "simulacao_impostos_select_authenticated" on public.simulacao_impostos
  for select to authenticated using (true);
create policy "simulacao_impostos_insert_authenticated" on public.simulacao_impostos
  for insert to authenticated with check (true);
create policy "simulacao_impostos_update_authenticated" on public.simulacao_impostos
  for update to authenticated using (true) with check (true);
create policy "simulacao_impostos_delete_authenticated" on public.simulacao_impostos
  for delete to authenticated using (true);
