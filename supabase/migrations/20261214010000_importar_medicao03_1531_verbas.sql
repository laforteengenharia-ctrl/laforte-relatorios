-- Importa a Medição 03 do contrato 1531 (Agência Mundo Car, São José), a
-- partir do boletim oficial "Medição_03 - Ag MundoCar.xls" enviado pela
-- usuária em 14/12/2026 junto com outros três arquivos ("Novas medições").
-- O arquivo tem duas abas úteis: "Boletim de Medição" (listagem completa
-- dos 822 itens do catálogo padrão, igual aos boletins de 46 páginas dos
-- outros contratos) e "Med 03" (um resumo com só os itens que tiveram
-- algum movimento entre a Medição 01 e a Medição 03, mais dois itens
-- "VERBA" que não fazem parte do catálogo padrão).
--
-- ITENS ADICIONAIS "VERBA" (pergunta feita à usuária em 14/12/2026): o
-- boletim traz dois itens que não existem no catálogo de 822 itens da ATA
-- -- "ELETRICA" (R$ 95.000,00) e "INFRA AR CONDICIONADO" (R$ 60.000,00) --
-- cobrados como verba (valor fechado), não por quantidade×preço unitário
-- de um serviço do catálogo. A usuária pediu para "inserir na medição como
-- adicional, esses itens foram cobrados e saíram do valor disponível" --
-- ou seja, quer os dois valores lançados e contabilizados no contrato.
-- Como o catálogo de itens do contrato já comporta itens fora do padrão de
-- 822 (ex.: contrato 1404/UASB tem só 2 itens cadastrados), os dois itens
-- "verba" foram cadastrados como novos `contrato_itens` (ordem 823 e 824,
-- sem código ATA, unidade "VERBA", quantidade_contratada = 1 e
-- valor_unitario = o valor cheio de cada verba) -- a quantidade_acumulada
-- lançada em cada medição é a FRAÇÃO já executada (ex.: 0,999 = 99,9% já
-- medido), exatamente como o próprio boletim já imprime essas frações nas
-- colunas "Med01"/"Med02" da aba "Med 03".
--
-- CÁLCULO DAS QUANTIDADES: como de costume, quantidade_acumulada = Custo
-- Acumulado ÷ Preço Unitário (a coluna "Atual" do boletim só repete a
-- quantidade do PERÍODO, não o acumulado -- já confirmado em medições
-- anteriores deste mesmo projeto). A aba "Boletim de Medição" (formato
-- padrão de 822 itens) foi usada como fonte principal, cruzada item a item
-- com a aba-resumo "Med 03" -- bateram em todos os 10 itens do catálogo
-- padrão que tiveram movimento novo na Medição 03:
--   JANELAS DE ALUMÍNIO (ordem 446), PORTAS DE MADEIRA (447), PISO
--   VINÍLICO (495), AZULEJO (505), PINTURA LÁTEX (545), PINTURA EPÓXI
--   (547), e os 4 itens SINAPI de ar-condicionado (721, 723, 725, 727).
--
-- DUAS DIVERGÊNCIAS encontradas entre o boletim desta Medição 03 e os
-- valores já lançados na Medição 02 (fechada, migração 20261202050000) --
-- documentadas aqui, sem alterar o que já foi fechado/faturado na M02:
--  1) Item "(SINAPI 104718) PAREDE COM SISTEMA EM CHAPAS DE GESSO..."
--     (ordem 489): o boletim desta Medição 03 imprime quantidade anterior
--     (ou seja, acumulado até a M02) = 400,0000, mas a Medição 02 já
--     lançada no sistema tem 460,0000 (vindo do boletim oficial da própria
--     Medição 02, PDF). Como não há nenhum movimento novo neste item na
--     Medição 03 (coluna "Realização no Período" = 0), optou-se por manter
--     o valor já lançado (460,0000) sem alteração -- evita reduzir uma
--     quantidade já medida/faturada por causa de uma divergência entre
--     dois boletins oficiais.
--  2) Item "AZULEJO" (ordem 505): o boletim desta Medição 03 diz que a
--     quantidade anterior (acumulado até a M02) é 0,0000, mas a Medição 02
--     já tem 1,0000 lançado. A diferença é pequena (1 unidade, ~R$75,55);
--     mantido o valor acumulado final igual ao que o próprio boletim desta
--     Medição 03 imprime como "Custo Acumulado" (R$ 6.614,40 ÷ R$75,55 =
--     87,5500), sem somar o 1,0000 da M02 -- é o valor que a CASAN
--     considera correto nesta medição mais recente.
--
-- Itens sem nenhum movimento novo na Medição 03 são repetidos com o mesmo
-- valor acumulado da Medição 02 (carregados, sem alteração), incluindo os
-- dois itens "verba" (que não tiveram movimento novo neste período) e o
-- item da PAREDE DE GESSO (divergência 1 acima) -- necessário para a tela
-- de Medição calcular corretamente o "anterior" da Medição 04 (já criada,
-- em andamento), que lê só da Medição 03 diretamente, sem cascatear para
-- medições mais antigas.

begin;

do $$
begin
  if not exists (select 1 from public.medicoes where id = 45 and contrato_id = 18 and numero = 1) then
    raise exception 'Medição 01 do contrato 1531 (id esperado 45) não encontrada -- confira antes de rodar este script.';
  end if;
  if not exists (select 1 from public.medicoes where id = 33 and contrato_id = 18 and numero = 2) then
    raise exception 'Medição 02 do contrato 1531 (id esperado 33) não encontrada -- confira antes de rodar este script.';
  end if;
  if not exists (select 1 from public.medicoes where id = 46 and contrato_id = 18 and numero = 3) then
    raise exception 'Medição 03 do contrato 1531 (id esperado 46) não encontrada -- confira antes de rodar este script.';
  end if;
end $$;

-- Cadastra os dois itens "VERBA" no catálogo do contrato 1531, se ainda
-- não existirem.
insert into public.contrato_itens (contrato_id, ordem, codigo, descricao, unidade, quantidade_contratada, valor_unitario)
select 18, 823, null, 'ELETRICA (item adicional fora do catálogo ATA, cobrado como verba -- lançado conforme Medição 03)', 'VERBA', 1, 95000.00
where not exists (select 1 from public.contrato_itens where contrato_id = 18 and ordem = 823);

insert into public.contrato_itens (contrato_id, ordem, codigo, descricao, unidade, quantidade_contratada, valor_unitario)
select 18, 824, null, 'INFRA AR CONDICIONADO (item adicional fora do catálogo ATA, cobrado como verba -- lançado conforme Medição 03)', 'VERBA', 1, 60000.00
where not exists (select 1 from public.contrato_itens where contrato_id = 18 and ordem = 824);

-- Lança retroativamente a fração já executada dos dois itens "verba" na
-- Medição 01 (ELETRICA 44,9% / INFRA AR CONDICIONADO 58%), conforme as
-- frações "Med01" impressas na aba "Med 03" do boletim.
insert into public.medicao_itens (medicao_id, contrato_item_id, quantidade_acumulada)
select 45, ci.id, v.quantidade_acumulada
from (values
  (823, 0.4490),
  (824, 0.5800)
) as v(ordem, quantidade_acumulada)
join public.contrato_itens ci on ci.contrato_id = 18 and ci.ordem = v.ordem
on conflict (medicao_id, contrato_item_id)
  do update set quantidade_acumulada = excluded.quantidade_acumulada, atualizado_em = now();

-- Lança na Medição 02 o item JANELAS DE ALUMÍNIO (ordem 446, que não
-- constava no boletim em PDF usado para a migração anterior, mas que o
-- boletim desta Medição 03 confirma ter sido parcialmente medido já na M02
-- -- "anterior" = 7,86) e a fração acumulada dos dois itens "verba" até a
-- Medição 02 (ELETRICA 99,9% / INFRA AR CONDICIONADO 100%).
insert into public.medicao_itens (medicao_id, contrato_item_id, quantidade_acumulada)
select 33, ci.id, v.quantidade_acumulada
from (values
  (446, 7.8600),
  (823, 0.9990),
  (824, 1.0000)
) as v(ordem, quantidade_acumulada)
join public.contrato_itens ci on ci.contrato_id = 18 and ci.ordem = v.ordem
on conflict (medicao_id, contrato_item_id)
  do update set quantidade_acumulada = excluded.quantidade_acumulada, atualizado_em = now();

-- MEDIÇÃO 03 -- itens com movimento novo neste período (10 itens do
-- catálogo padrão + 2 itens "verba", quantidade acumulada final).
insert into public.medicao_itens (medicao_id, contrato_item_id, quantidade_acumulada)
select 46, ci.id, v.quantidade_acumulada
from (values
  (446, 31.4400),
  (447, 15.0000),
  (495, 370.0000),
  (505, 87.5500),
  (545, 1482.0000),
  (547, 126.0000),
  (721, 2.0000),
  (723, 1.0000),
  (725, 1.0000),
  (727, 7.0000),
  (823, 0.9990),
  (824, 1.0000)
) as v(ordem, quantidade_acumulada)
join public.contrato_itens ci on ci.contrato_id = 18 and ci.ordem = v.ordem
on conflict (medicao_id, contrato_item_id)
  do update set quantidade_acumulada = excluded.quantidade_acumulada, atualizado_em = now();

-- MEDIÇÃO 03 -- itens sem movimento novo neste período, carregados com o
-- mesmo valor acumulado já lançado na Medição 02 (necessário para a
-- Medição 04, já criada e em andamento, calcular corretamente o
-- "anterior" de cada item).
insert into public.medicao_itens (medicao_id, contrato_item_id, quantidade_acumulada)
select 46, ci.id, v.quantidade_acumulada
from (values
  (9,   0.0041), (17,  360.0000), (50,  0.6000), (52,  2.8000), (53,  87.5490),
  (56,  0.1200), (62,  4.4097), (78,  8.0000), (79,  2.0000), (82,  4.0000),
  (97,  120.0000), (98,  40.0000), (103, 600.0000), (130, 60.0000), (228, 16.2000),
  (229, 16.2000), (489, 460.0000), (490, 6.0000), (501, 0.1200), (555, 3.4000),
  (562, 2.0000), (565, 2.2000), (631, 2000.0000), (632, 6270.0000), (633, 300.0000),
  (634, 1500.0000), (642, 279.0000), (645, 550.0000), (649, 400.0000), (655, 64.0000),
  (656, 6.0000), (657, 8.0000), (658, 28.0000), (659, 4.0000), (661, 2.0000),
  (663, 14.0000), (666, 2.0000), (669, 44.0000), (809, 300.0000), (821, 5.0000)
) as v(ordem, quantidade_acumulada)
join public.contrato_itens ci on ci.contrato_id = 18 and ci.ordem = v.ordem
on conflict (medicao_id, contrato_item_id)
  do update set quantidade_acumulada = excluded.quantidade_acumulada, atualizado_em = now();

update public.medicoes
set observacao = 'Importado do Boletim de Medição oficial da CASAN "Medição_03 - Ag MundoCar.xls" (abas "Boletim de Medição" e "Med 03"). Inclui dois itens adicionais fora do catálogo ATA (ELETRICA e INFRA AR CONDICIONADO, cobrados como verba, conforme solicitado pela usuária).'
where id = 46 and (observacao is null or observacao = '');

commit;
