-- BDI (Bonificação e Despesas Indiretas) e impostos aplicados sobre o custo
-- direto do orçamento — percentuais separados, como de praxe em orçamentos
-- de obra/licitações públicas (padrão ORSE/CEHOP) — e memória de cálculo
-- por item (justificativa do quantitativo, ex.: "4,20 x 2,80 = 11,76 m²").
-- Pedido do usuário em 03/12/2026, inspirado no sistema ORSE.
alter table public.orcamentos
  add column if not exists bdi_percentual numeric(6,3) not null default 0,
  add column if not exists impostos_percentual numeric(6,3) not null default 0;

alter table public.orcamento_itens
  add column if not exists memoria_calculo text;
