-- Importação dos Boletins de Medição do contrato EOC 1452/2025 (CASAN --
-- obra em Barra Velha) para a aba "Medição" do contrato, a partir dos
-- PDFs oficiais enviados pelo usuário em 01/12/2026, mensagem "Contrato
-- 1452 - Barra velha - Medição 6 não achei a planilha" (6 arquivos:
-- "medição 1.pdf", "medição 2 - Barra Velha.pdf", "medição 3 - Barra
-- Velha.pdf", "medição 4 (1).pdf", "medição 5 - barra velha.pdf" e
-- "medição 7.pdf").
--
-- Este é o contrato mais limpo de todos os importados até agora: o
-- cabeçalho de TODOS os 6 boletins é consistente entre si (mesmo
-- "EOC1452/2025", mesma cidade "Barra Velha", mesmo "Contrato Retirada da
-- ATA" de R$ 500.000,00 em todos) -- nenhuma contaminação de cabeçalho
-- como a já vista nos contratos 1437/1450/1451 (ainda que o campo "Obra:"
-- de nível mais alto mostre "Piçarras" nos boletins 1, 2 e 7 só por ser um
-- campo de outro contrato-irmão que a CASAN reutiliza como padrão -- a
-- "Cidade:"/"Parte da Obra:" corretas, "Barra Velha", aparecem em todos).
--
-- Usa o catálogo padrão de 822 itens da ATA (já cadastrado pelo script
-- 20261127050000 em todo contrato ativo) -- por isso este script só lança
-- as quantidades em medicao_itens, sem recriar contrato_itens. Conferido
-- que o preço do item "ADMINISTRAÇÃO LOCAL" é o genérico do catálogo (R$
-- 712.346,85) nas seis medições -- não precisa de nenhuma correção de
-- preço neste contrato. Zero divergência de preço em qualquer outro item
-- em nenhuma das seis medições.
--
-- Como de costume, a quantidade acumulada de cada item foi calculada como
-- Custo Acumulado ÷ Preço Unitário (nunca lida da coluna "Atual", que em
-- outros contratos já se mostrou não confiável). Aqui, porém, essa
-- precaução nem foi necessária na prática: conferido item a item, a coluna
-- "Atual" bateu exatamente com Anterior + Período em 100% dos casos, e
-- **zero violações de monotonicidade** entre as medições 01→02→03→04→05→07
-- (nenhum clamp precisou ser aplicado). A soma dos itens bate em cheio,
-- sem nenhuma diferença, com o total de rodapé "Contrato Retirada da ATA"
-- impresso em cada boletim: R$ 91.959,09 (M01) / R$ 181.163,10 (M02) / R$
-- 209.756,94 (M03) / R$ 251.166,34 (M04) / R$ 266.107,15 (M05) / R$
-- 500.000,11 (M07).
--
-- Meses de referência dos boletins: Medição 01 = março/26, 02 = abril/26,
-- 03 = maio/26, 04 = julho/26 (sem boletim de junho/26 -- mesmo "pulo" de
-- mês já visto em outros contratos CASAN deste projeto), 05 = agosto/26,
-- 07 = novembro/26. A **Medição 06** não foi importada porque o usuário
-- não encontrou o boletim dela ainda ("Medição 6 não achei a planilha") --
-- assim que ele achar/enviar, basta pedir que eu gere o script
-- complementar dela (mesmo padrão já usado para a Medição 01 do contrato
-- 1451).
--
-- Datas de início/fim das medições deixadas em branco de propósito: os
-- boletins não trazem a data de cada medição individual, só "Início"/
-- "Término" da obra como um todo (05/11/25 em todos, sem data de término
-- preenchida) -- o Mês/Ano de cada medição está documentado acima, nos
-- comentários do script, caso o usuário queira preencher manualmente pela
-- tela.

begin;

do $$
begin
  if not exists (select 1 from public.contratos where numero = '1452') then
    raise exception 'Contrato de número 1452 não encontrado -- confira o número do contrato antes de rodar este script.';
  end if;
  if not exists (
    select 1 from public.contrato_itens
    where contrato_id = (select id from public.contratos where numero = '1452')
  ) then
    raise exception 'Contrato 1452 ainda não tem itens de orçamento cadastrados -- rode primeiro o script 20261127050000 (catálogo padrão da ATA) antes deste.';
  end if;
end $$;

-- Preenche o valor do contrato (R$ 500.000,00, igual em todos os seis
-- boletins) só se o campo ainda estiver vazio.
update public.contratos
set valor_contrato = 500000.00
where numero = '1452' and valor_contrato is null;

-- Cria as medições 01, 02, 03, 04, 05 e 07 que ainda não existirem (a 06
-- fica de fora -- ver nota acima). Datas deixadas em branco de propósito.
insert into public.medicoes (contrato_id, numero, data_inicio, data_fim, status, observacao)
select (select id from public.contratos where numero = '1452'), mb.numero, null, null, 'fechada',
       'Importado do Boletim de Medição oficial da CASAN (contrato EOC 1452/2025 -- Barra Velha). Data não preenchida -- boletim não traz data específica da medição, só o período total da obra.'
from (
  values
    (1), (2), (3), (4), (5), (7)
) as mb(numero)
where not exists (
  select 1 from public.medicoes m
  where m.contrato_id = (select id from public.contratos where numero = '1452') and m.numero = mb.numero
);

-- Quantidade acumulada de cada item em cada medição (calculada a partir
-- do "Custo Acumulado" impresso no boletim, dividido pelo preço unitário
-- do catálogo).
insert into public.medicao_itens (medicao_id, contrato_item_id, quantidade_acumulada)
select m.id, ci.id, q.quantidade_acumulada
from (
  values
    (1, 73, 45.0), (1, 229, 38.0), (1, 486, 45.0), (1, 489, 30.0), (1, 494, 45.0), (1, 544, 1100.0), (1, 809, 1000.0),
    (2, 9, 0.0034), (2, 73, 45.0), (2, 103, 1855.7195), (2, 199, 31.2), (2, 205, 316.6), (2, 229, 38.0), (2, 486, 45.0), (2, 489, 30.0), (2, 494, 45.0), (2, 544, 2822.8101), (2, 545, 132.91), (2, 809, 1450.0),
    (3, 9, 0.0034), (3, 50, 15.0), (3, 73, 45.0), (3, 103, 1855.7195), (3, 199, 47.4), (3, 205, 405.4799), (3, 213, 6.0), (3, 222, 40.0), (3, 229, 38.0), (3, 406, 50.0), (3, 486, 45.0), (3, 489, 30.0), (3, 494, 45.0), (3, 544, 2822.8101), (3, 545, 132.91), (3, 809, 1450.0),
    (4, 9, 0.0049), (4, 50, 25.02), (4, 73, 45.0), (4, 103, 1855.7195), (4, 199, 64.1001), (4, 205, 508.4799), (4, 206, 103.0), (4, 207, 218.2002), (4, 213, 8.21), (4, 222, 87.62), (4, 225, 2.21), (4, 229, 38.0), (4, 406, 135.12), (4, 486, 45.0), (4, 489, 30.0), (4, 494, 45.0), (4, 503, 247.14), (4, 504, 57.6), (4, 544, 2822.8101), (4, 545, 132.91), (4, 649, 70.0), (4, 809, 1465.0), (4, 821, 20.0),
    (5, 9, 0.0054), (5, 50, 25.02), (5, 73, 45.0), (5, 103, 1855.7195), (5, 198, 1.8), (5, 199, 64.1001), (5, 205, 508.4799), (5, 206, 103.0), (5, 207, 218.2002), (5, 213, 8.21), (5, 222, 87.62), (5, 225, 2.21), (5, 229, 38.0), (5, 406, 135.12), (5, 486, 45.0), (5, 489, 30.0), (5, 494, 45.0), (5, 503, 477.5403), (5, 504, 288.0), (5, 544, 2822.8101), (5, 545, 132.91), (5, 649, 70.0), (5, 809, 1465.0), (5, 821, 20.0), (5, 822, 3.48),
    (7, 9, 0.0138), (7, 50, 25.02), (7, 73, 45.0), (7, 103, 1855.7195), (7, 198, 1.8), (7, 199, 64.1001), (7, 205, 658.4799), (7, 206, 103.0), (7, 207, 218.2002), (7, 213, 8.21), (7, 222, 87.62), (7, 225, 2.21), (7, 229, 238.58), (7, 255, 2.4), (7, 406, 135.12), (7, 408, 2.1), (7, 486, 45.0), (7, 489, 30.0), (7, 494, 85.0), (7, 503, 477.5403), (7, 504, 288.0), (7, 506, 21.0), (7, 507, 29.4601), (7, 519, 200.5801), (7, 520, 200.58), (7, 525, 325.0), (7, 544, 3108.24), (7, 545, 132.91), (7, 625, 1.0), (7, 626, 1.0), (7, 630, 1.0), (7, 631, 300.0), (7, 632, 410.0), (7, 635, 238.8301), (7, 649, 250.0), (7, 655, 18.0), (7, 658, 18.0), (7, 662, 3.0), (7, 669, 10.0), (7, 737, 3.0), (7, 738, 1.0), (7, 739, 2.0), (7, 743, 1.0), (7, 759, 1.0), (7, 796, 10.32), (7, 809, 1665.5801), (7, 821, 20.0), (7, 822, 6.77)
) as q(numero_medicao, ordem, quantidade_acumulada)
join public.medicoes m
  on m.contrato_id = (select id from public.contratos where numero = '1452') and m.numero = q.numero_medicao
join public.contrato_itens ci
  on ci.contrato_id = (select id from public.contratos where numero = '1452') and ci.ordem = q.ordem
on conflict (medicao_id, contrato_item_id)
  do update set quantidade_acumulada = excluded.quantidade_acumulada, atualizado_em = now();

commit;
