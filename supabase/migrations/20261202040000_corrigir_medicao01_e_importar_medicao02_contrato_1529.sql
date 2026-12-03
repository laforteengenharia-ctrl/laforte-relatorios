-- Corrige a Medição 01 do contrato 1529 (Costa Norte, Florianópolis) e
-- importa a Medição 02, a partir dos boletins oficiais em PDF enviados
-- pelo usuário em 02/12/2026: "Med_01-_1529.pdf" (46 páginas, catálogo
-- completo) e "Medição 02 - La Forte - EOC 1529_2026.pdf" (1 página, só
-- os itens com movimento no período).
--
-- CORREÇÃO NA MEDIÇÃO 01: a Medição 01 deste contrato já tinha sido
-- importada em 27/11/2026 (migração 20261127050000), a partir de uma
-- planilha Excel (.xls) enviada na época, com dois itens:
--   - item 9 (Administração Local): quantidade 0,0079
--   - item 131 (SINAPI 5631, escavadeira hidráulica): quantidade 160,0000
-- O boletim OFICIAL em PDF agora recebido mostra valores DIFERENTES para
-- os dois (custo acumulado dividido pelo preço unitário, mesma regra de
-- sempre): item 9 (R$ 1.047,14 ÷ R$ 712.346,85 = 0,0015, arredondado nas
-- 4 casas decimais da coluna -- o próprio boletim imprime esse item com
-- 6 casas, 0,001470, mas a coluna quantidade_acumulada é numeric(14,4) e
-- não guarda essa precisão extra; o mesmo limite já valia para os outros
-- itens de Administração Local deste projeto) e item 131
-- (R$ 39.639,00 ÷ R$ 276,23 = 143,50).
-- Confirmado como correto porque a soma dos dois custos originais
-- (R$ 1.047,14 + R$ 39.639,00 = R$ 40.686,14) bate exatamente com o
-- "Valor Medição" impresso no rodapé do boletim oficial da Medição 01
-- (R$ 40.686,14 acumulado) -- a versão antiga (R$ 49.845,71, usada só
-- para conferência na importação de 27/11) não batia com nenhum total
-- oficial, confirmando que os valores da planilha antiga estavam
-- errados (provável erro de leitura da planilha .xls na época, já que o
-- boletim oficial em PDF nunca tinha sido enviado até agora). Este
-- script corrige os dois itens da Medição 01 para os valores oficiais
-- antes de importar a Medição 02.
--
-- MEDIÇÃO 02: boletim de uma página só, com os itens que tiveram
-- movimento no período (os demais ficam com a quantidade acumulada da
-- Medição 01, herdada automaticamente pela tela "Medição" -- não
-- precisam de linha própria aqui). O item 131 (escavadeira) não aparece
-- no boletim da Medição 02 -- sem movimento neste período, continua
-- valendo o valor acumulado da Medição 01 (143,50), herdado
-- automaticamente pela tela.
--
-- Quantidades calculadas como Custo Acumulado ÷ Preço Unitário (mesmo
-- processo padrão dos demais contratos CASAN) -- conferido item a item,
-- bate com o "Atual" impresso no próprio boletim em todos os 13 itens da
-- Medição 02 e nos 2 da Medição 01. Soma dos itens da Medição 02 =
-- R$ 172.498,46 calculado × R$ 172.498,45 impresso (diferença de R$ 0,01,
-- arredondamento de centavos já visto em outros contratos). Acumulado
-- total depois da Medição 02 = R$ 40.686,14 (M01 corrigida) +
-- R$ 172.498,46 (M02) = R$ 213.184,60, batendo exatamente com o
-- "ACUMULADO" impresso no boletim da Medição 02.
--
-- "Total Previsto (R$)" / "Contrato Retirada da ATA" impresso (teto do
-- contrato) é R$ 300.000,00 nos dois boletins -- o script já preenche
-- `contratos.valor_contrato` com esse valor, só se o campo ainda estiver
-- vazio. Datas das medições deixadas em branco, como de costume -- os
-- boletins não trazem a data de cada medição individual (só
-- Início/Término da obra como um todo, com pequenas inconsistências
-- entre os dois boletins -- mesmo padrão cosmético já visto em outros
-- contratos CASAN deste projeto).

begin;

do $$
begin
  if not exists (select 1 from public.contratos where numero = '1529') then
    raise exception 'Contrato de número 1529 não encontrado -- confira o número do contrato antes de rodar este script.';
  end if;
  if not exists (
    select 1 from public.contrato_itens
    where contrato_id = (select id from public.contratos where numero = '1529')
  ) then
    raise exception 'Contrato 1529 ainda não tem itens de orçamento cadastrados -- rode primeiro o script 20261127050000 (catálogo padrão da ATA) antes deste.';
  end if;
  if not exists (
    select 1 from public.medicoes
    where contrato_id = (select id from public.contratos where numero = '1529') and numero = 1
  ) then
    raise exception 'A Medição 01 do contrato 1529 ainda não existe -- rode primeiro o script 20261127050000 antes deste.';
  end if;
end $$;

-- Preenche o valor do contrato (R$ 300.000,00) só se o campo ainda
-- estiver vazio.
update public.contratos
set valor_contrato = 300000.00
where numero = '1529' and valor_contrato is null;

-- Corrige os 2 itens da Medição 01 para os valores do boletim oficial
-- (substituindo os valores errados vindos da planilha .xls de 27/11).
insert into public.medicao_itens (medicao_id, contrato_item_id, quantidade_acumulada)
select m.id, ci.id, v.quantidade_correta
from (values
  (9, 0.0015),
  (131, 143.50)
) as v(ordem, quantidade_correta)
join public.contrato_itens ci
  on ci.contrato_id = (select id from public.contratos where numero = '1529') and ci.ordem = v.ordem
join public.medicoes m
  on m.contrato_id = (select id from public.contratos where numero = '1529') and m.numero = 1
on conflict (medicao_id, contrato_item_id)
  do update set quantidade_acumulada = excluded.quantidade_acumulada, atualizado_em = now();

-- Cria a Medição 02, se ainda não existir.
insert into public.medicoes (contrato_id, numero, data_inicio, data_fim, status, observacao)
select (select id from public.contratos where numero = '1529'), 2, null, null, 'fechada',
       'Importado do Boletim de Medição oficial da CASAN "Medição 02 - La Forte - EOC 1529_2026.pdf" (contrato EOC 1529/2025 -- Costa Norte, Florianópolis). Data não preenchida -- boletim não traz data específica da medição.'
where not exists (
  select 1 from public.medicoes m
  where m.contrato_id = (select id from public.contratos where numero = '1529') and m.numero = 2
);

-- Quantidade acumulada dos itens com movimento na Medição 02 (os demais
-- itens do catálogo ficam com a quantidade acumulada da Medição 01,
-- herdada automaticamente pela tela "Medição").
insert into public.medicao_itens (medicao_id, contrato_item_id, quantidade_acumulada)
select m.id, ci.id, v.quantidade_acumulada
from (values
  (2, 6.00),
  (3, 1.00),
  (9, 0.0077),
  (133, 80.00),
  (199, 57.00),
  (205, 1157.00),
  (206, 38.99),
  (211, 33.20),
  (260, 384.00),
  (408, 29.71),
  (520, 532.17),
  (796, 34.89),
  (822, 4.74)
) as v(ordem, quantidade_acumulada)
join public.contrato_itens ci
  on ci.contrato_id = (select id from public.contratos where numero = '1529') and ci.ordem = v.ordem
join public.medicoes m
  on m.contrato_id = (select id from public.contratos where numero = '1529') and m.numero = 2
on conflict (medicao_id, contrato_item_id)
  do update set quantidade_acumulada = excluded.quantidade_acumulada, atualizado_em = now();

commit;
