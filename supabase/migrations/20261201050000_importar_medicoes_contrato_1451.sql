-- Importação dos Boletins de Medição do contrato EOC 1451/2025 (CASAN --
-- obra em Barra do Sul) para a aba "Medição" do contrato, a partir dos
-- PDFs oficiais enviados pelo usuário em 01/12/2026, mensagem "Contrato
-- 1451 - Barra do sul" (3 arquivos: "Med_01.pdf", "Medição 02 - Barra do
-- Sul.pdf", "Med_3-1451.pdf").
--
-- Este script importa só as Medições 02 e 03 -- a Medição 01 ficou de
-- fora por enquanto porque o cabeçalho do PDF dela mostra um contrato e
-- uma obra diferentes ("EOC1452/2025", obra "Piçarras") das Medições 02 e
-- 03 ("EOC 1451/2025" e "EOC1451/2025", obra "Barra do Sul"). Isso é mais
-- sério do que a inconsistência de cabeçalho vista no contrato 1450
-- (lá o número EOC era o mesmo, só o ano/formato mudava) -- aqui o NÚMERO
-- do contrato é outro (1452, não 1451), o que pode indicar que esse PDF é
-- na verdade de um contrato irmão diferente (Piçarras), enviado por
-- engano junto com os arquivos do contrato 1451.
--
-- Por outro lado, há fortes indícios de que os dados em si (as
-- quantidades) são mesmo deste contrato: o "Contrato Retirada da ATA"
-- impresso no PDF da Medição 01 é R$ 400.000,00, idêntico ao da Medição
-- 02 (que tem cabeçalho correto); e pelo menos 6 itens (ordem 110, 207,
-- 213, 229, 280, 408) aparecem com o EXATO mesmo valor acumulado nas
-- Medições 01 e 02, uma continuidade que seria muito improvável se fossem
-- de contratos diferentes. Mandei uma pergunta ao usuário para confirmar
-- antes de incluir essa medição -- assim que ele confirmar, basta rodar
-- um script complementar com os dados da Medição 01 (já calculados,
-- bastando documentar e inserir).
--
-- Este contrato usa o catálogo padrão de 822 itens da ATA (já cadastrado
-- pelo script 20261127050000 em todo contrato ativo) -- por isso este
-- script só lança as quantidades em medicao_itens, sem recriar
-- contrato_itens. Conferido que o preço do item "ADMINISTRAÇÃO LOCAL" é o
-- genérico do catálogo (R$ 712.346,85) nas três medições -- não precisa
-- de nenhuma correção de preço neste contrato.
--
-- Também encontrado (e corrigido na extração, não no banco): o catálogo
-- da ATA tem DOIS itens diferentes com o mesmo código SINAPI 100709
-- ("DOBRADIÇA EM AÇO/FERRO, 3\" X 2 1/2\"", ordem 458 a R$ 69,65 e ordem
-- 465 a R$ 71,66 -- só muda "SEN A"/"SEM A" na descrição, parece erro de
-- digitação da própria CASAN) -- a extração casava sempre com o último
-- (ordem 465), desprezando o ordem 458. Corrigido para escolher pelo
-- preço impresso no boletim em vez de só pelo código SINAPI. Nenhum dos
-- dois teve movimentação neste contrato, então não afetou os valores
-- lançados, mas vale ficar de olho nesse par em contratos futuros.
--
-- O "Contrato Retirada da ATA" (valor do contrato) subiu de R$ 400.000,00
-- (Medições 01 e 02) para R$ 500.000,00 na Medição 03 -- parece um
-- aditivo real, não erro de digitação. Como o campo `valor_contrato` do
-- contrato 1451 ainda deve estar em branco (só o contrato 1551 foi
-- preenchido automaticamente antes), este script já preenche com o valor
-- mais atual (R$ 500.000,00), só se o campo ainda estiver vazio -- não
-- sobrescreve se o usuário já tiver preenchido pela tela.
--
-- As datas de início/fim das medições NÃO foram preenchidas (ficam nulas,
-- a tela já trata isso mostrando "período não informado") porque os
-- cabeçalhos têm dados inconsistentes entre si (início/término da obra
-- diferente em cada PDF) -- mesmo tipo de contaminação de cabeçalho já
-- visto nos contratos 1437 e 1450.
--
-- Extração: mesmo processo já usado no contrato 1450 (PDF de texto
-- nativo, "-" como marcador de zero, quantidade acumulada calculada como
-- Custo Acumulado ÷ Preço Unitário, não lida da coluna "Atual"). Nenhuma
-- regressão de quantidade acumulada entre as Medições 02 e 03. Conferência
-- feita: a soma dos itens bate em cheio (sem diferença, nem de centavos)
-- com o total de rodapé de cada boletim (R$ 39.371,73 na Medição 01 --
-- não lançada ainda --, R$ 105.832,17 na Medição 02, R$ 325.473,85 na
-- Medição 03).

begin;

do $$
begin
  if not exists (select 1 from public.contratos where numero = '1451') then
    raise exception 'Contrato de número 1451 não encontrado -- confira o número do contrato antes de rodar este script.';
  end if;
  if not exists (
    select 1 from public.contrato_itens
    where contrato_id = (select id from public.contratos where numero = '1451')
  ) then
    raise exception 'Contrato 1451 ainda não tem itens de orçamento cadastrados -- rode primeiro o script 20261127050000 (catálogo padrão da ATA) antes deste.';
  end if;
end $$;

-- Preenche o valor do contrato com o valor mais atual (R$ 500.000,00, da
-- Medição 03) só se o campo ainda estiver vazio.
update public.contratos
set valor_contrato = 500000.00
where numero = '1451' and valor_contrato is null;

-- Cria as medições 02 e 03 que ainda não existirem. Datas deixadas em
-- branco de propósito -- ver nota acima sobre a inconsistência dos
-- cabeçalhos dos boletins.
insert into public.medicoes (contrato_id, numero, data_inicio, data_fim, status, observacao)
select (select id from public.contratos where numero = '1451'), mb.numero, null, null, 'fechada',
       'Importado do Boletim de Medição oficial da CASAN (contrato EOC 1451/2025 -- Barra do Sul). Datas não preenchidas -- cabeçalho do boletim com dados inconsistentes, a confirmar com o usuário.'
from (
  values
    (2),
    (3)
) as mb(numero)
where not exists (
  select 1 from public.medicoes m
  where m.contrato_id = (select id from public.contratos where numero = '1451') and m.numero = mb.numero
);

-- Quantidade acumulada de cada item em cada medição (calculada a partir
-- do "Custo Acumulado" impresso no boletim, dividido pelo preço unitário
-- do catálogo).
insert into public.medicao_itens (medicao_id, contrato_item_id, quantidade_acumulada)
select m.id, ci.id, q.quantidade_acumulada
from (
  values
    (2, 9, 0.0021), (2, 110, 12.0), (2, 119, 40.0), (2, 123, 1600.0), (2, 125, 40.0), (2, 207, 100.0), (2, 213, 3.6), (2, 229, 15.0), (2, 280, 1.0), (2, 365, 246.9297), (2, 366, 246.93), (2, 406, 15.3), (2, 408, 20.0), (2, 445, 4.6), (2, 446, 7.8), (2, 467, 7.8), (2, 484, 15.55), (2, 490, 268.9896), (2, 503, 230.5997), (2, 504, 230.6), (2, 544, 287.2396),
    (3, 9, 0.0121), (3, 103, 1191.2992), (3, 110, 12.0), (3, 119, 40.0), (3, 123, 1600.0), (3, 125, 40.0), (3, 195, 5.0), (3, 207, 100.0), (3, 208, 4.0), (3, 213, 3.6), (3, 229, 145.0), (3, 280, 1.0), (3, 365, 246.9297), (3, 366, 246.93), (3, 406, 15.3), (3, 408, 20.0), (3, 445, 4.6), (3, 446, 7.8), (3, 447, 1.68), (3, 467, 7.8), (3, 483, 4.0), (3, 484, 19.55), (3, 490, 268.9896), (3, 503, 230.5997), (3, 504, 230.6), (3, 512, 7.0), (3, 535, 414.1399), (3, 544, 1685.4197), (3, 608, 1.0), (3, 632, 800.0), (3, 644, 200.0), (3, 688, 5.0), (3, 809, 1202.0), (3, 819, 414.1382)
) as q(numero_medicao, ordem, quantidade_acumulada)
join public.medicoes m
  on m.contrato_id = (select id from public.contratos where numero = '1451') and m.numero = q.numero_medicao
join public.contrato_itens ci
  on ci.contrato_id = (select id from public.contratos where numero = '1451') and ci.ordem = q.ordem
on conflict (medicao_id, contrato_item_id)
  do update set quantidade_acumulada = excluded.quantidade_acumulada, atualizado_em = now();

commit;
