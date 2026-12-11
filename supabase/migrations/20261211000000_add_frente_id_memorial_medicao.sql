-- Pedido do usuário em 11/12/2026: o memorial de cálculo precisa ser feito
-- por frente (a Frente de verdade, a mesma usada em Custos e em Fotos — ex.:
-- "Poço Gramal", "Rede de água"), porque os custos (produtos e serviços)
-- lançados em cada medição já são organizados por frente, e o app deve
-- "conversar" com esses custos para sugerir o que entra no memorial e quais
-- itens lançar na medição.
--
-- Até aqui, medicao_memorial_blocos só tinha medicao_id — um conjunto único
-- de blocos por medição, sem distinção de frente. Esta coluna é nullable de
-- propósito: um bloco sem frente_id continua valendo para a medição inteira
-- (compatibilidade com o que já existia — nenhum bloco tinha sido salvo
-- ainda, mas a coluna nullable evita qualquer migração de dados e deixa a
-- porta aberta para contratos que não têm Frentes cadastradas).

alter table public.medicao_memorial_blocos
  add column if not exists frente_id bigint references public.frentes (id);

create index if not exists medicao_memorial_blocos_frente_id_idx
  on public.medicao_memorial_blocos (frente_id);
