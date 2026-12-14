-- Importa a Medição 02 do contrato 1551 (Florianópolis) e a Medição 03 do
-- contrato 1529 (Norte), a partir dos boletins oficiais em Excel enviados
-- pela usuária em 14/12/2026 junto com outros dois arquivos ("Novas
-- medições"): "Medição_02 - Florianopolis contrato_1551.xls" (aba
-- "retirada 1") e "Med03 - Ilha Norte - 1529.xls" (aba "Med 03").
--
-- As duas medições já existiam no banco (criadas pela própria tela do
-- app, status "fechada" e "em_andamento" respectivamente), mas sem
-- nenhum item lançado (medicao_itens vazia) -- os boletins enviados são
-- os dados que faltavam.
--
-- MÉTODO: os dois boletins têm o formato oficial padrão da CASAN (mesmo
-- de outras importações deste projeto) -- 822 linhas de item, na MESMA
-- ordem do catálogo padrão da ATA já cadastrado (conferido 1 a 1 por
-- posição contra `contrato_itens.ordem` de cada contrato -- zero
-- divergências de código entre a posição da planilha e a posição do
-- catálogo, nos dois boletins). Para cada item, a quantidade acumulada
-- lançada aqui é Custo Acumulado ÷ Preço Unitário (coluna impressa no
-- próprio boletim), não a coluna "Atual" -- confirmado nos dois boletins
-- que essa coluna na verdade imprime só a quantidade do PERÍODO (igual à
-- coluna "Realização no Período"), não o acumulado total; e que a coluna
-- "Anterior" bate exatamente com os itens já lançados na medição anterior
-- de cada contrato (Medição 01 do 1551, Medição 02 do 1529), com a mesma
-- pequena diferença de arredondamento de centavos já vista em outras
-- importações deste projeto (ex.: item 10401 Administração Local).
--
-- CONTRATO 1551, MEDIÇÃO 02: 40 itens com quantidade acumulada > 0 (os 22
-- já lançados na Medição 01, mais 18 novos). Nenhuma violação de
-- monotonicidade em relação à Medição 01.
--
-- CONTRATO 1529, MEDIÇÃO 03: 17 itens com quantidade acumulada > 0 (os 13
-- já lançados na Medição 02, mais 4 novos). Nenhuma violação de
-- monotonicidade em relação à Medição 02.

begin;

do $$
begin
  if not exists (select 1 from public.medicoes where id = 56 and contrato_id = (select id from public.contratos where numero = '1551') and numero = 2) then
    raise exception 'Medição 02 do contrato 1551 (id esperado 56) não encontrada como esperado -- confira antes de rodar este script.';
  end if;
  if not exists (select 1 from public.medicoes where id = 54 and contrato_id = (select id from public.contratos where numero = '1529') and numero = 3) then
    raise exception 'Medição 03 do contrato 1529 (id esperado 54) não encontrada como esperado -- confira antes de rodar este script.';
  end if;
end $$;

-- CONTRATO 1551 -- MEDIÇÃO 02 (40 itens)
insert into public.medicao_itens (medicao_id, contrato_item_id, quantidade_acumulada)
select 56, ci.id, v.quantidade_acumulada
from (values
  (2,   30.0000),
  (3,   5.0000),
  (8,   2.0000),
  (9,   0.0596),
  (51,  31.0000),
  (109, 120.0000),
  (112, 6.0000),
  (128, 180.0000),
  (131, 60.0000),
  (133, 40.0000),
  (199, 72.6000),
  (200, 42.0000),
  (207, 908.0000),
  (213, 5.1000),
  (214, 24.7500),
  (220, 29.1600),
  (229, 801.3000),
  (307, 5.0000),
  (351, 600.0000),
  (408, 9.0000),
  (410, 9.2000),
  (412, 5.0000),
  (443, 22.5000),
  (503, 120.0000),
  (504, 167.0000),
  (519, 628.0000),
  (520, 628.0000),
  (525, 1054.7400),
  (532, 627.6000),
  (632, 1500.0000),
  (635, 200.0000),
  (636, 1400.0000),
  (638, 150.0000),
  (642, 600.0000),
  (644, 30.0000),
  (645, 360.0000),
  (652, 200.0000),
  (765, 8.0000),
  (770, 7.0000),
  (783, 309.9600)
) as v(ordem, quantidade_acumulada)
join public.contrato_itens ci
  on ci.contrato_id = (select id from public.contratos where numero = '1551') and ci.ordem = v.ordem
on conflict (medicao_id, contrato_item_id)
  do update set quantidade_acumulada = excluded.quantidade_acumulada, atualizado_em = now();

update public.medicoes
set observacao = 'Importado do Boletim de Medição oficial da CASAN "Medição_02 - Florianopolis contrato_1551.xls" (aba "retirada 1").'
where id = 56 and (observacao is null or observacao = '');

-- CONTRATO 1529 -- MEDIÇÃO 03 (17 itens)
insert into public.medicao_itens (medicao_id, contrato_item_id, quantidade_acumulada)
select 54, ci.id, v.quantidade_acumulada
from (values
  (2,   12.0000),
  (3,   2.0000),
  (9,   0.0123),
  (131, 163.5000),
  (133, 80.0000),
  (199, 57.0000),
  (205, 1157.0000),
  (206, 38.9900),
  (211, 33.2000),
  (260, 384.0000),
  (277, 7.0000),
  (408, 38.1100),
  (503, 455.1995),
  (520, 532.1699),
  (530, 40.0000),
  (796, 54.8200),
  (822, 18.8400)
) as v(ordem, quantidade_acumulada)
join public.contrato_itens ci
  on ci.contrato_id = (select id from public.contratos where numero = '1529') and ci.ordem = v.ordem
on conflict (medicao_id, contrato_item_id)
  do update set quantidade_acumulada = excluded.quantidade_acumulada, atualizado_em = now();

update public.medicoes
set observacao = 'Importado do Boletim de Medição oficial da CASAN "Med03 - Ilha Norte - 1529.xls" (aba "Med 03").'
where id = 54 and (observacao is null or observacao = '');

commit;
