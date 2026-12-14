-- Cadastra o catálogo padrão de 822 itens da ATA nos dois contratos/frentes
-- do número 1492 (Major Gercino, contrato_id 30, e Botuverá, contrato_id
-- 33) e importa a Medição 01 (retroativa) e a Medição 03 (atual) de cada
-- um, a partir do boletim oficial "medição_03 - Major Gercino -
-- Botuverá.xls" enviado pela usuária em 14/12/2026 junto com outros três
-- arquivos ("Novas medições").
--
-- CONTEXTO (perguntas feitas à usuária em 14/12/2026, sobre estes dois
-- contratos/frentes): os dois já tinham uma Medição 3 criada no sistema
-- (em andamento, sem nenhum item lançado), mas nenhum item de orçamento
-- cadastrado (`contrato_itens` vazio) e status = 'encerrado'. A usuária
-- respondeu: (1) "Sim" para cadastrar o catálogo padrão de 822 itens nos
-- dois; (2) "Não" para mudar o status para 'ativo' -- os contratos ficam
-- como estão (o contrato 33/Botuverá, inclusive, foi criado por ela
-- mesma mais cedo nesta sessão para isso); e já tinha respondido antes
-- (pergunta sobre o histórico) que prefere criar uma Medição 01 retroativa
-- com o valor "anterior" do boletim, em vez de lançar tudo direto na
-- Medição 03.
--
-- CATÁLOGO: copiado item a item (ordem, código, descrição, unidade,
-- quantidade_contratada, valor_unitario, seção) do contrato 1529 (id 17),
-- que já tem os 822 itens corretamente cadastrados com o código ATA
-- preenchido -- é a mesma planilha padrão da CASAN usada em todos os
-- contratos (confirmado na migração 20261127050000).
--
-- QUANTIDADES: o boletim desta Medição 03 traz, para cada item com
-- movimento, a quantidade "Anterior" (antes desta medição) e o "Custo
-- Acumulado" (até esta medição) -- a quantidade acumulada final usada,
-- como de costume, é Custo Acumulado ÷ Preço Unitário (a coluna "Atual"
-- só repete a quantidade do período, não o acumulado). Todos os itens
-- foram conferidos um a um contra o catálogo pelo código ATA ou pelo
-- código SINAPI na descrição (para os 2 itens sem código próprio --
-- escavadeira e retroescavadeira), com o preço unitário batendo
-- exatamente em 100% dos itens das duas abas.
--
-- Curiosamente, a coluna "Anterior" é IDÊNTICA nas duas abas (Major
-- Gercino e Botuverá) -- indica que as duas frentes compartilhavam um
-- histórico de medição único antes de serem separadas em dois contratos
-- no sistema; por isso a Medição 01 (retroativa) lançada abaixo tem
-- exatamente os mesmos 27 itens e quantidades nos dois contratos. Já a
-- Medição 03 (atual) diverge entre as duas frentes, refletindo a execução
-- própria de cada uma.

begin;

do $$
begin
  if not exists (select 1 from public.contratos where id = 30 and numero = '1492') then
    raise exception 'Contrato 1492 (Major Gercino, id esperado 30) não encontrado -- confira antes de rodar este script.';
  end if;
  if not exists (select 1 from public.contratos where id = 33 and numero = '1492') then
    raise exception 'Contrato 1492 (Botuverá, id esperado 33) não encontrado -- confira antes de rodar este script.';
  end if;
  if not exists (select 1 from public.contrato_itens where contrato_id = 17) then
    raise exception 'Contrato 1529 (id 17), usado como fonte do catálogo padrão, não tem itens cadastrados -- confira antes de rodar este script.';
  end if;
  if not exists (select 1 from public.medicoes where id = 103 and contrato_id = 30 and numero = 3) then
    raise exception 'Medição 03 do contrato 30 (Major Gercino, id esperado 103) não encontrada -- confira antes de rodar este script.';
  end if;
  if not exists (select 1 from public.medicoes where id = 102 and contrato_id = 33 and numero = 3) then
    raise exception 'Medição 03 do contrato 33 (Botuverá, id esperado 102) não encontrada -- confira antes de rodar este script.';
  end if;
end $$;

-- Catálogo padrão de 822 itens, copiado do contrato 1529 (id 17), para os
-- dois contratos/frentes do 1492 -- só se ainda não tiverem itens.
insert into public.contrato_itens (contrato_id, ordem, codigo, descricao, unidade, quantidade_contratada, valor_unitario, secao)
select 30, ci.ordem, ci.codigo, ci.descricao, ci.unidade, ci.quantidade_contratada, ci.valor_unitario, ci.secao
from public.contrato_itens ci
where ci.contrato_id = 17
  and not exists (select 1 from public.contrato_itens where contrato_id = 30);

insert into public.contrato_itens (contrato_id, ordem, codigo, descricao, unidade, quantidade_contratada, valor_unitario, secao)
select 33, ci.ordem, ci.codigo, ci.descricao, ci.unidade, ci.quantidade_contratada, ci.valor_unitario, ci.secao
from public.contrato_itens ci
where ci.contrato_id = 17
  and not exists (select 1 from public.contrato_itens where contrato_id = 33);

-- Cria a Medição 01 (retroativa, fechada) dos dois contratos, se ainda
-- não existir.
insert into public.medicoes (contrato_id, numero, data_inicio, data_fim, status, observacao)
select 30, 1, null, null, 'fechada',
       'Medição retroativa criada a partir da coluna "Anterior" do Boletim de Medição oficial da CASAN "medição_03 - Major Gercino - Botuverá.xls" (aba "Major Gercino 01"), representando o que já estava executado antes da Medição 03 lançada no sistema.'
where not exists (select 1 from public.medicoes where contrato_id = 30 and numero = 1);

insert into public.medicoes (contrato_id, numero, data_inicio, data_fim, status, observacao)
select 33, 1, null, null, 'fechada',
       'Medição retroativa criada a partir da coluna "Anterior" do Boletim de Medição oficial da CASAN "medição_03 - Major Gercino - Botuverá.xls" (aba "Botuvera"), representando o que já estava executado antes da Medição 03 lançada no sistema.'
where not exists (select 1 from public.medicoes where contrato_id = 33 and numero = 1);

-- MEDIÇÃO 01 -- contrato 30 (Major Gercino), 27 itens.
insert into public.medicao_itens (medicao_id, contrato_item_id, quantidade_acumulada)
select m.id, ci.id, v.quantidade_acumulada
from (values
  (3, 2.0000), (9, 0.0200), (17, 800.0000), (50, 0.3600), (109, 120.0000),
  (111, 30.0000), (119, 40.0000), (125, 40.0000), (126, 120.0000), (128, 1600.0000),
  (129, 5400.0000), (131, 380.0000), (132, 120.0000), (148, 200.0000), (195, 48.0000),
  (196, 120.0000), (197, 30.0000), (199, 30.0000), (207, 3916.4800), (214, 135.0000),
  (279, 6.0000), (285, 2.0000), (374, 200.0000), (375, 200.0000), (408, 4.8000),
  (808, 200.0000), (820, 20.0000)
) as v(ordem, quantidade_acumulada)
join public.contrato_itens ci on ci.contrato_id = 30 and ci.ordem = v.ordem
join public.medicoes m on m.contrato_id = 30 and m.numero = 1
on conflict (medicao_id, contrato_item_id)
  do update set quantidade_acumulada = excluded.quantidade_acumulada, atualizado_em = now();

-- MEDIÇÃO 01 -- contrato 33 (Botuverá), mesmos 27 itens e quantidades
-- (coluna "Anterior" idêntica nas duas abas do boletim).
insert into public.medicao_itens (medicao_id, contrato_item_id, quantidade_acumulada)
select m.id, ci.id, v.quantidade_acumulada
from (values
  (3, 2.0000), (9, 0.0200), (17, 800.0000), (50, 0.3600), (109, 120.0000),
  (111, 30.0000), (119, 40.0000), (125, 40.0000), (126, 120.0000), (128, 1600.0000),
  (129, 5400.0000), (131, 380.0000), (132, 120.0000), (148, 200.0000), (195, 48.0000),
  (196, 120.0000), (197, 30.0000), (199, 30.0000), (207, 3916.4800), (214, 135.0000),
  (279, 6.0000), (285, 2.0000), (374, 200.0000), (375, 200.0000), (408, 4.8000),
  (808, 200.0000), (820, 20.0000)
) as v(ordem, quantidade_acumulada)
join public.contrato_itens ci on ci.contrato_id = 33 and ci.ordem = v.ordem
join public.medicoes m on m.contrato_id = 33 and m.numero = 1
on conflict (medicao_id, contrato_item_id)
  do update set quantidade_acumulada = excluded.quantidade_acumulada, atualizado_em = now();

-- MEDIÇÃO 03 -- contrato 30 (Major Gercino), 28 itens (quantidade
-- acumulada final = Custo Acumulado ÷ Preço Unitário).
insert into public.medicao_itens (medicao_id, contrato_item_id, quantidade_acumulada)
select 103, ci.id, v.quantidade_acumulada
from (values
  (2, 6.0000), (3, 3.0000), (9, 0.0200), (17, 800.0000), (50, 0.3600),
  (109, 145.0000), (111, 30.0000), (119, 40.0000), (125, 1915.0000), (126, 120.0000),
  (128, 1600.0000), (129, 5400.0000), (131, 380.0000), (132, 120.0000), (148, 260.0000),
  (195, 69.0000), (196, 151.5000), (197, 30.0000), (199, 54.0000), (207, 4840.4795),
  (214, 177.0000), (279, 6.0000), (285, 2.0000), (374, 200.0000), (375, 200.0000),
  (408, 4.8000), (808, 200.0000), (820, 20.0000)
) as v(ordem, quantidade_acumulada)
join public.contrato_itens ci on ci.contrato_id = 30 and ci.ordem = v.ordem
on conflict (medicao_id, contrato_item_id)
  do update set quantidade_acumulada = excluded.quantidade_acumulada, atualizado_em = now();

-- MEDIÇÃO 03 -- contrato 33 (Botuverá), 34 itens.
insert into public.medicao_itens (medicao_id, contrato_item_id, quantidade_acumulada)
select 102, ci.id, v.quantidade_acumulada
from (values
  (2, 12.0000), (3, 3.0000), (9, 0.0200), (17, 800.0000), (50, 0.3600),
  (109, 120.0000), (110, 10.0000), (111, 30.0000), (119, 40.0000), (125, 50.0000),
  (126, 120.0000), (128, 2500.0000), (129, 5400.0000), (131, 380.0000), (132, 120.0000),
  (148, 200.0000), (195, 48.0000), (196, 120.0000), (197, 30.0000), (199, 85.8199),
  (205, 341.0000), (206, 84.0000), (207, 3916.4795), (214, 148.9500), (279, 6.0000),
  (285, 2.0000), (374, 200.0000), (375, 200.0000), (408, 4.8000), (795, 2.1000),
  (796, 9.6700), (807, 66.0000), (808, 200.0000), (820, 20.0000)
) as v(ordem, quantidade_acumulada)
join public.contrato_itens ci on ci.contrato_id = 33 and ci.ordem = v.ordem
on conflict (medicao_id, contrato_item_id)
  do update set quantidade_acumulada = excluded.quantidade_acumulada, atualizado_em = now();

update public.medicoes
set observacao = 'Importado do Boletim de Medição oficial da CASAN "medição_03 - Major Gercino - Botuverá.xls" (aba "Major Gercino 01").'
where id = 103 and (observacao is null or observacao = '');

update public.medicoes
set observacao = 'Importado do Boletim de Medição oficial da CASAN "medição_03 - Major Gercino - Botuverá.xls" (aba "Botuvera").'
where id = 102 and (observacao is null or observacao = '');

commit;
