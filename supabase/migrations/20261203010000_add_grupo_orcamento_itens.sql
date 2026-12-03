-- Agrupamento dos itens do orçamento em etapas (ex.: "Fundação",
-- "Instalações elétricas"), para organizar a planilha por seções com
-- subtotal por seção — inspirado no padrão de planilha orçamentária do
-- ORSE/CEHOP (pedido do usuário em 03/12/2026, após ver o site do ORSE).
alter table public.orcamento_itens
  add column if not exists grupo text not null default '';
