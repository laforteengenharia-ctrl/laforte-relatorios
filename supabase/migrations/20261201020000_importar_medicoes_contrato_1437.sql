-- Importação dos Boletins de Medição do contrato EOC 001437/2025 (CASAN --
-- "Execução de obras civis para reforma e manutenção das unidades
-- operacionais da CASAN, Lote 1 - Agência Regional Grande Florianópolis
-- (AGGF) / Agência Regional Litoral Norte (AMLN)") para a aba "Medição"
-- do contrato, a partir dos 9 arquivos enviados pelo usuário em
-- 01/12/2026 (Medições 01 a 09: 3 PDFs -- 01, 02 e 08 -- e 6 planilhas
-- XLS -- 03, 04, 05, 06, 07 e 09).
--
-- Diferente do contrato 1404, este contrato usa o catálogo padrão da ATA
-- da CASAN (822 itens, já cadastrado pelo script 20261127050000 em todo
-- contrato ativo) -- por isso este script NÃO apaga nem recria
-- contrato_itens, só ajusta o preço de um item (ver abaixo) e lança as
-- quantidades acumuladas em medicao_itens.
--
-- ATENÇÃO -- 3 problemas encontrados nos documentos recebidos, tratados
-- abaixo com o maior cuidado possível, mas que merecem conferência do
-- usuário:
--
-- 1) "ADMINISTRAÇÃO LOCAL" (item 9) tem preço PRÓPRIO deste contrato --
--    confirmado tanto pelo texto do PDF da Medição 01 ("ADMINISTRAÇÃO
--    LOCAL Gb 1,00 23.760,00...") quanto pelos dados brutos da planilha
--    da Medição 05 (custo previsto 23.760,00 para 1,00 Gb previsto) --
--    e NÃO o preço genérico do catálogo da ATA (R$ 712.346,85/Gb, que o
--    script 20261127050000 cadastrou aqui por ser o mesmo catálogo usado
--    em todos os contratos). Este script corrige esse preço para
--    R$ 23.760,00 em contrato_itens antes de lançar as quantidades --
--    sem essa correção, o valor calculado para este item ficaria
--    absurdamente inflado (quantidade acumulada é pequena, em torno de
--    0,06 a 0,50 Gb, mas multiplicada pelo preço genérico geraria
--    valores de centenas de milhares de reais).
--
-- 2) As 6 planilhas XLS (Medições 03, 04, 05, 06, 07 e 09) têm os campos
--    de identificação do cabeçalho (Contrato, Obra, Início, Término)
--    CONTAMINADOS com dados de um contrato completamente diferente e
--    antigo ("EOC Nº 011/2021", obra "Reforma das instalações na ETA
--    Caldas da Imperatriz") -- aparentemente a CASAN gerou essas 6
--    planilhas copiando um arquivo-modelo antigo e só atualizou as
--    linhas de itens, sem atualizar o cabeçalho. O usuário depois enviou
--    também os 7 boletins oficiais em PDF (Medições 03 a 09, os mesmos
--    que foram de fato enviados à CASAN), que mostram corretamente
--    "EOC 001437/2025" e o mês/ano de cada medição -- com isso foi
--    possível confirmar a data real de todas as 9 medições:
--      Medição 01 = 11/2025   Medição 04 = 04/2026   Medição 07 = 07/2026
--      Medição 02 = 12/2025   Medição 05 = 05/2026   Medição 08 = 09/2026
--      Medição 03 = 02/2026   Medição 06 = 06/2026   Medição 09 = 10/2026
--    (não existe boletim de 01/2026 nem 03/2026 -- mesmo "pulo" de mês
--    já visto no contrato 1404, não é erro deste script).
--
-- 3) Mesmo com o catálogo de itens correto, a comparação medição a
--    medição mostrou 6 itens em que o "Custo Acumulado" impresso no
--    próprio documento CAI em uma medição e volta a subir depois -- o
--    que não é fisicamente possível (quantidade executada acumulada não
--    regride). Isso aconteceu nos itens 9 (ver item 1 acima -- resolvido
--    com o preço certo), 51, 111, 260, 408 e 822. Conferi isso de novo
--    nos 7 boletins oficiais em PDF enviados à CASAN (mesmos da
--    explicação 2 acima) -- a oscilação aparece exatamente igual neles,
--    então não é um problema da planilha XLS nem da minha extração: é
--    assim mesmo que a CASAN registrou e recebeu oficialmente. Como não
--    é possível saber com certeza, só pelos documentos recebidos, qual
--    dos valores de cada oscilação é o correto, este script assume que o
--    maior valor já visto na sequência é o válido (held constante até a
--    próxima medição que o supere) -- essa é a leitura mais segura,
--    porque evita gerar um valor "a cobrar" negativo para o item num
--    período (consequência de uma quantidade acumulada que parece
--    recuar). A
--    tabela abaixo lista, para cada item/medição onde isso foi aplicado,
--    o valor bruto do documento e o valor realmente gravado:
--
--      item 51  [30502] DEMOLIÇÃO DE CONCRETO ARMADO/SIMPLES, COM EQUIP.
--        Medição 03: documento mostra 0,0   -> gravado 10,0 (igual à Med. 02)
--      item 111 [40202] ESCAVAÇÃO MANUAL DE ÁREAS, VALAS, POÇOS E CAVAS
--        Medição 03: documento mostra 7,3749 -> gravado 8,885 (igual à Med. 02)
--        Medição 06: documento mostra 7,3749 -> gravado 8,8899 (igual à Med. 05)
--        Medição 07: documento mostra 7,3749 -> gravado 8,8899
--        Medição 08: documento mostra 7,3749 -> gravado 8,8899
--        Medição 09: documento mostra 7,3749 -> gravado 8,8899
--      item 260 (SINAPI 93415) GERADOR PORTÁTIL MONOFÁSICO
--        Medição 03: documento mostra 136,0 -> gravado 184,0 (igual à Med. 02)
--        Medição 06: documento mostra 256,0 -> gravado 384,0 (igual à Med. 05)
--        Medição 07: documento mostra 256,0 -> gravado 384,0
--        Medição 08: documento mostra 256,0 -> gravado 384,0
--        Medição 09: documento mostra 256,0 -> gravado 384,0
--      item 408 [120109] ALVENARIA DE BLOCO DE CONCRETO
--        Medição 03: documento mostra 16,48   -> gravado 65,01 (igual à Med. 02)
--        Medição 05: documento mostra 85,01   -> gravado 115,01 (igual à Med. 04)
--        Medição 06: documento mostra 84,8668 -> gravado 115,01
--        Medição 07: documento mostra 84,8668 -> gravado 115,01
--        Medição 08: documento mostra 88,8668 -> gravado 115,01
--        Medição 09: documento mostra 88,8668 -> gravado 115,01
--      item 822 [191201] CONCRETO ESTRUTURAL, FCK = 15,0 MPA
--        Medição 06: documento mostra 11,26 -> gravado 12,49 (igual à Med. 05)
--        Medição 07: documento mostra 11,26 -> gravado 12,49
--        Medição 08: documento mostra 11,26 -> gravado 12,49
--        Medição 09: documento mostra 11,26 -> gravado 12,49
--
--    Recomendo conferir esses 6 itens com a CASAN se possível -- os
--    valores aqui são a leitura mais prudente que deu para extrair dos
--    documentos recebidos, mas não tenho certeza absoluta de que batem
--    com o avanço físico real da obra nessas medições específicas.
--
-- Conferência adicional: nas Medições 05, 06, 07 e 09, a soma dos custos
-- acumulados de todos os itens individuais ficou R$ 29.302,40 ABAIXO do
-- total de rodapé impresso na própria planilha (mesma diferença exata
-- nas 4 medições) -- não consegui identificar a origem dessa diferença
-- (não é nenhum item faltando ou duplicado que eu tenha encontrado).
-- Os valores gravados aqui são a soma dos itens individuais (mais
-- confiável, por bater com preço×quantidade em cada linha), não o total
-- de rodapé.
--
-- Conferência cruzada com os 7 boletins oficiais em PDF (Medições 03 a
-- 09, enviados à CASAN): bateu item a item com o que já tinha sido
-- extraído das planilhas XLS, inclusive as 6 oscilações do item 3 acima
-- -- com uma exceção: o item [130307] PINTURA LÁTEX ACRÍLICA, SEM MASSA
-- CORRIDA (ordem 544) aparece na Medição 03 oficial com acumulado de
-- 276,00 m², mas essa linha estava ausente da planilha XLS da Medição 03
-- recebida (o boletim oficial e a planilha de trabalho não bateram
-- nesse único ponto) -- como esse valor é exatamente igual ao que já
-- constava na Medição 04, incluí sem risco de regressão.
--
-- Quantidade acumulada ("Custo Acumulado" dividido pelo preço unitário)
-- de cada item, em cada uma das 9 medições.

begin;

do $$
begin
  if not exists (select 1 from public.contratos where numero = '1437') then
    raise exception 'Contrato de número 1437 não encontrado -- confira o número do contrato antes de rodar este script.';
  end if;
  if not exists (
    select 1 from public.contrato_itens
    where contrato_id = (select id from public.contratos where numero = '1437')
  ) then
    raise exception 'Contrato 1437 ainda não tem itens de orçamento cadastrados -- rode primeiro o script 20261127050000 (catálogo padrão da ATA) antes deste.';
  end if;
end $$;

-- Corrige o preço do item "ADMINISTRAÇÃO LOCAL" para o valor negociado
-- neste contrato (R$ 23.760,00), em vez do preço genérico do catálogo da
-- ATA (R$ 712.346,85) que foi cadastrado por engano pelo script do
-- catálogo padrão (ver item 1 da explicação acima).
update public.contrato_itens
set valor_unitario = 23760.00
where contrato_id = (select id from public.contratos where numero = '1437')
  and ordem = 9
  and valor_unitario <> 23760.00;

-- Cria as 9 medições que ainda não existirem. Datas confirmadas pelos 9
-- boletins oficiais em PDF enviados à CASAN (ver item 2 da explicação
-- acima).
insert into public.medicoes (contrato_id, numero, data_inicio, data_fim, status, observacao)
select (select id from public.contratos where numero = '1437'), mb.numero, mb.data_inicio, mb.data_fim, 'fechada',
       'Importado do Boletim de Medição oficial da CASAN (contrato EOC 001437/2025).'
from (
  values
    (1, date '2025-11-01', date '2025-11-30'),
    (2, date '2025-12-01', date '2025-12-31'),
    (3, date '2026-02-01', date '2026-02-28'),
    (4, date '2026-04-01', date '2026-04-30'),
    (5, date '2026-05-01', date '2026-05-31'),
    (6, date '2026-06-01', date '2026-06-30'),
    (7, date '2026-07-01', date '2026-07-31'),
    (8, date '2026-09-01', date '2026-09-30'),
    (9, date '2026-10-01', date '2026-10-31')
) as mb(numero, data_inicio, data_fim)
where not exists (
  select 1 from public.medicoes m
  where m.contrato_id = (select id from public.contratos where numero = '1437') and m.numero = mb.numero
);

-- Caso este script já tenha sido rodado numa versão anterior (sem as
-- datas das Medições 03 a 09, que na época ainda não eram conhecidas),
-- preenche agora as datas que faltam -- não mexe em nenhuma data que o
-- usuário já tenha editado manualmente pela tela.
update public.medicoes
set data_inicio = mb.data_inicio, data_fim = mb.data_fim
from (
  values
    (3, date '2026-02-01', date '2026-02-28'),
    (4, date '2026-04-01', date '2026-04-30'),
    (5, date '2026-05-01', date '2026-05-31'),
    (6, date '2026-06-01', date '2026-06-30'),
    (7, date '2026-07-01', date '2026-07-31'),
    (9, date '2026-10-01', date '2026-10-31')
) as mb(numero, data_inicio, data_fim)
where medicoes.contrato_id = (select id from public.contratos where numero = '1437')
  and medicoes.numero = mb.numero
  and medicoes.data_inicio is null
  and medicoes.data_fim is null;

-- Quantidade acumulada de cada item em cada medição (ver observações
-- acima sobre os 6 itens com oscilação no documento original).
insert into public.medicao_itens (medicao_id, contrato_item_id, quantidade_acumulada)
select m.id, ci.id, q.quantidade_acumulada
from (
  values
    (1, 9, 0.06), (1, 111, 7.3749), (1, 197, 6.0), (1, 199, 15.0), (1, 205, 50.0), (1, 206, 50.0), (1, 208, 2.125), (1, 260, 56.0), (1, 379, 25.0), (1, 408, 6.48), (1, 409, 0.8), (1, 504, 70.4), (1, 545, 415.7999), (1, 650, 2.0), (1, 795, 0.88), (1, 807, 22.0), (1, 819, 415.8),
    (2, 9, 0.115), (2, 51, 10.0), (2, 111, 8.885), (2, 197, 6.0), (2, 199, 21.2099), (2, 205, 50.0), (2, 206, 50.0), (2, 208, 2.125), (2, 260, 184.0), (2, 379, 25.0), (2, 408, 65.01), (2, 409, 0.8), (2, 504, 70.4), (2, 545, 415.7999), (2, 650, 2.0), (2, 795, 0.88), (2, 807, 22.0), (2, 819, 415.8), (2, 822, 1.23),
    (3, 9, 0.115), (3, 50, 11.8), (3, 51, 10.0), (3, 111, 8.885), (3, 130, 800.0), (3, 197, 6.0), (3, 199, 27.6), (3, 203, 103.0), (3, 205, 50.0), (3, 206, 50.0), (3, 208, 2.125), (3, 260, 184.0), (3, 379, 25.0), (3, 408, 65.01), (3, 409, 0.8), (3, 504, 337.2), (3, 544, 276.0), (3, 545, 415.7999), (3, 650, 2.0), (3, 795, 1.96), (3, 807, 22.0), (3, 818, 21.1098), (3, 821, 20.0),
    (4, 2, 18.0), (4, 9, 0.17), (4, 50, 11.8), (4, 51, 10.0), (4, 100, 231.0), (4, 111, 8.885), (4, 130, 800.0), (4, 197, 6.0), (4, 199, 33.8099), (4, 203, 103.0), (4, 205, 50.0), (4, 206, 50.0), (4, 208, 2.125), (4, 260, 264.0), (4, 379, 25.0), (4, 408, 115.01), (4, 409, 0.8), (4, 489, 45.9), (4, 503, 457.1995), (4, 504, 457.2), (4, 544, 276.0), (4, 545, 517.4899), (4, 650, 2.0), (4, 795, 1.96), (4, 805, 231.0), (4, 807, 22.0), (4, 818, 21.1098), (4, 821, 20.0), (4, 822, 2.49),
    (5, 2, 24.0), (5, 9, 0.2396), (5, 50, 11.8), (5, 51, 10.0), (5, 100, 231.0), (5, 111, 8.8899), (5, 130, 800.0), (5, 197, 6.0), (5, 199, 113.8099), (5, 203, 270.96), (5, 205, 550.0), (5, 206, 450.0), (5, 208, 2.125), (5, 260, 384.0), (5, 379, 25.0), (5, 408, 115.01), (5, 409, 0.8), (5, 489, 45.9), (5, 503, 757.1995), (5, 504, 957.2), (5, 544, 560.0), (5, 545, 517.4899), (5, 550, 560.0), (5, 551, 560.0), (5, 650, 2.0), (5, 795, 1.96), (5, 805, 231.0), (5, 807, 22.0), (5, 818, 21.1098), (5, 821, 20.0), (5, 822, 12.49),
    (6, 2, 30.0), (6, 9, 0.3455), (6, 50, 11.8), (6, 51, 15.0), (6, 100, 231.0), (6, 111, 8.8899), (6, 130, 800.0), (6, 197, 6.0), (6, 199, 207.6), (6, 203, 276.0751), (6, 205, 550.0), (6, 206, 450.0), (6, 208, 2.125), (6, 219, 4.0), (6, 229, 18.0), (6, 260, 384.0), (6, 379, 25.0), (6, 408, 115.01), (6, 409, 0.8), (6, 489, 45.9), (6, 503, 847.1995), (6, 504, 1137.2), (6, 544, 836.0), (6, 545, 907.4899), (6, 550, 950.0), (6, 551, 950.0), (6, 650, 2.0), (6, 795, 1.96), (6, 805, 231.0), (6, 807, 22.0), (6, 818, 21.1098), (6, 821, 35.0), (6, 822, 12.49),
    (7, 2, 36.0), (7, 9, 0.3739), (7, 50, 11.8), (7, 51, 15.0), (7, 100, 231.0), (7, 103, 120.0), (7, 111, 8.8899), (7, 130, 800.0), (7, 197, 6.0), (7, 199, 222.6), (7, 203, 276.0751), (7, 205, 650.0), (7, 206, 450.0), (7, 208, 2.125), (7, 219, 9.9995), (7, 229, 23.0), (7, 260, 384.0), (7, 379, 25.0), (7, 406, 0.0), (7, 408, 115.01), (7, 409, 0.8), (7, 489, 45.9), (7, 503, 847.1995), (7, 504, 1187.2), (7, 544, 956.0), (7, 545, 907.4899), (7, 550, 950.0), (7, 551, 950.0), (7, 650, 2.0), (7, 795, 1.96), (7, 805, 231.0), (7, 807, 22.0), (7, 818, 21.1098), (7, 821, 35.0), (7, 822, 12.49),
    (8, 2, 36.0), (8, 9, 0.4523), (8, 50, 16.8), (8, 51, 15.0), (8, 100, 231.0), (8, 103, 120.0), (8, 111, 8.8899), (8, 130, 800.0), (8, 197, 6.0), (8, 199, 282.6), (8, 203, 276.0751), (8, 205, 1150.0), (8, 206, 950.0), (8, 208, 9.125), (8, 219, 9.9995), (8, 229, 23.0), (8, 260, 384.0), (8, 279, 1.0), (8, 379, 25.0), (8, 406, 20.0), (8, 408, 115.01), (8, 409, 0.8), (8, 440, 46.8915), (8, 489, 45.9), (8, 503, 867.1995), (8, 504, 1307.2), (8, 544, 956.0), (8, 545, 907.4899), (8, 550, 1155.0), (8, 551, 1155.0), (8, 650, 2.0), (8, 795, 1.96), (8, 805, 231.0), (8, 807, 22.0), (8, 819, 415.8), (8, 821, 35.0), (8, 822, 12.49),
    (9, 2, 42.0), (9, 9, 0.5013), (9, 50, 16.8), (9, 51, 15.0), (9, 100, 231.0), (9, 103, 120.0), (9, 111, 8.8899), (9, 130, 800.0), (9, 197, 6.0), (9, 199, 282.6), (9, 203, 276.0751), (9, 205, 1150.0), (9, 206, 950.0), (9, 208, 9.125), (9, 219, 9.9995), (9, 229, 23.0), (9, 260, 384.0), (9, 279, 1.0), (9, 379, 25.0), (9, 406, 20.0), (9, 408, 115.01), (9, 409, 0.8), (9, 440, 46.8915), (9, 445, 3.3), (9, 467, 25.0), (9, 489, 45.9), (9, 503, 889.6797), (9, 504, 1329.6798), (9, 544, 956.0), (9, 545, 907.4899), (9, 550, 1320.0), (9, 551, 1320.0), (9, 650, 2.0), (9, 795, 1.96), (9, 805, 231.0), (9, 807, 22.0), (9, 818, 21.1098), (9, 821, 35.0), (9, 822, 12.49)
) as q(numero_medicao, ordem, quantidade_acumulada)
join public.medicoes m
  on m.contrato_id = (select id from public.contratos where numero = '1437') and m.numero = q.numero_medicao
join public.contrato_itens ci
  on ci.contrato_id = (select id from public.contratos where numero = '1437') and ci.ordem = q.ordem
on conflict (medicao_id, contrato_item_id)
  do update set quantidade_acumulada = excluded.quantidade_acumulada, atualizado_em = now();

commit;
