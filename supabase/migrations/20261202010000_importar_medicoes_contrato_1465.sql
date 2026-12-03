-- Importação dos Boletins de Medição do contrato EOC 1465/2025 (CASAN --
-- obra em Santo Amaro) para a aba "Medição" do contrato, a partir dos
-- documentos oficiais enviados pelo usuário em 02/12/2026, mensagem
-- "Contrato 1465 - Santo Amaro" (3 arquivos: "medição 01 - Santo
-- Amaro.pdf", "medição 02 - Santo Amaro.xls" e "Medição 03  - Santo
-- Amaro.pdf").
--
-- Contrato limpo: os três documentos têm cabeçalho consistente entre si
-- (mesmo "EOC1465/2025", mesma cidade/obra "Santo Amaro", início 29/12/25,
-- término 12/03/26, mesmo "Contrato Retirada da ATA" de R$ 600.000,00 nos
-- dois boletins que trazem esse rodapé) -- nenhuma contaminação de
-- cabeçalho como a já vista em outros contratos CASAN deste projeto.
--
-- Usa o catálogo padrão de 822 itens da ATA (já cadastrado pelo script
-- 20261127050000 em todo contrato ativo) -- por isso este script só lança
-- as quantidades em medicao_itens, sem recriar contrato_itens. Conferido
-- que o preço do item "ADMINISTRAÇÃO LOCAL" é o genérico do catálogo (R$
-- 712.346,85) nas três medições -- não precisa de nenhuma correção de
-- preço neste contrato. Zero divergência de preço em qualquer outro item.
--
-- A Medição 02 veio em Excel (.xls) -- fonte mais confiável que o PDF
-- (números já vêm como valores numéricos, sem os problemas de
-- espaçamento/kerning que a extração de PDF às vezes introduz). As
-- Medições 01 e 03 vieram em PDF; a quantidade acumulada de cada item,
-- em todas as três, foi calculada como Custo Acumulado ÷ Preço Unitário
-- (mesmo processo já usado nos demais contratos CASAN), por padronização
-- -- embora aqui a coluna "Atual" do PDF só tenha batido com esse cálculo
-- em parte dos itens (ex.: item 9/Administração Local), reforçando a
-- prática já estabelecida de nunca confiar nela diretamente.
--
-- **Zero violações de monotonicidade** entre as medições 01→02→03 (nenhum
-- clamp precisou ser aplicado). A soma dos itens bate em cheio, sem
-- nenhuma diferença, com o total de rodapé "Contrato Retirada da ATA"
-- impresso/calculado em cada documento: R$ 52.740,22 (M01) / R$
-- 124.671,44 (M02) / R$ 251.404,77 (M03).
--
-- Meses de referência: Medição 01 = abril/26, Medição 03 = novembro/26
-- (a Medição 02, em Excel, não traz "Mês/Ano" no mesmo formato do PDF --
-- pelas datas de alteração do arquivo, é provavelmente de meados de 2026;
-- o usuário pode informar o mês certo se quiser preenchê-lo manualmente).
-- Datas de início/fim de cada medição individual deixadas em branco de
-- propósito -- os documentos só trazem "Início"/"Término" da obra como um
-- todo, não de cada medição.

begin;

do $$
begin
  if not exists (select 1 from public.contratos where numero = '1465') then
    raise exception 'Contrato de número 1465 não encontrado -- confira o número do contrato antes de rodar este script.';
  end if;
  if not exists (
    select 1 from public.contrato_itens
    where contrato_id = (select id from public.contratos where numero = '1465')
  ) then
    raise exception 'Contrato 1465 ainda não tem itens de orçamento cadastrados -- rode primeiro o script 20261127050000 (catálogo padrão da ATA) antes deste.';
  end if;
end $$;

-- Preenche o valor do contrato (R$ 600.000,00, consistente nos boletins)
-- só se o campo ainda estiver vazio.
update public.contratos
set valor_contrato = 600000.00
where numero = '1465' and valor_contrato is null;

-- Cria as medições 01, 02 e 03 que ainda não existirem. Datas deixadas em
-- branco de propósito -- ver nota acima.
insert into public.medicoes (contrato_id, numero, data_inicio, data_fim, status, observacao)
select (select id from public.contratos where numero = '1465'), mb.numero, null, null, 'fechada',
       'Importado do Boletim de Medição oficial da CASAN (contrato EOC 1465/2025 -- Santo Amaro). Data não preenchida -- documento não traz data específica da medição, só o período total da obra.'
from (
  values
    (1), (2), (3)
) as mb(numero)
where not exists (
  select 1 from public.medicoes m
  where m.contrato_id = (select id from public.contratos where numero = '1465') and m.numero = mb.numero
);

-- Quantidade acumulada de cada item em cada medição (calculada a partir
-- do "Custo Acumulado" impresso/calculado no documento, dividido pelo
-- preço unitário do catálogo).
insert into public.medicao_itens (medicao_id, contrato_item_id, quantidade_acumulada)
select m.id, ci.id, q.quantidade_acumulada
from (
  values
    (1, 9, 0.0019), (1, 199, 4.0), (1, 200, 125.0), (1, 205, 192.5), (1, 206, 1100.0), (1, 214, 15.0),
    (2, 2, 6.0), (2, 3, 1.0), (2, 9, 0.0019), (2, 43, 50.0), (2, 44, 4.0), (2, 46, 50.0), (2, 113, 131.25), (2, 125, 131.2489), (2, 128, 1312.5), (2, 131, 110.0), (2, 194, 13.13), (2, 195, 15.75), (2, 196, 94.5), (2, 199, 24.0), (2, 200, 125.0), (2, 205, 192.5), (2, 206, 1100.0), (2, 214, 15.0), (2, 351, 52.5), (2, 353, 52.4997), (2, 386, 525.0), (2, 390, 13.12), (2, 652, 20.0),
    (3, 2, 6.0), (3, 3, 1.0), (3, 9, 0.0019), (3, 43, 50.0), (3, 44, 4.0), (3, 46, 50.0), (3, 113, 131.25), (3, 125, 131.2489), (3, 128, 1312.5), (3, 131, 172.0), (3, 194, 13.13), (3, 195, 15.75), (3, 196, 94.5), (3, 199, 35.6999), (3, 200, 125.0), (3, 205, 742.5), (3, 206, 1100.0), (3, 214, 15.0), (3, 351, 452.5), (3, 353, 52.4997), (3, 383, 4896.0), (3, 386, 925.0), (3, 387, 81.6), (3, 390, 13.12), (3, 652, 20.0), (3, 796, 11.25), (3, 822, 1.32)
) as q(numero_medicao, ordem, quantidade_acumulada)
join public.medicoes m
  on m.contrato_id = (select id from public.contratos where numero = '1465') and m.numero = q.numero_medicao
join public.contrato_itens ci
  on ci.contrato_id = (select id from public.contratos where numero = '1465') and ci.ordem = q.ordem
on conflict (medicao_id, contrato_item_id)
  do update set quantidade_acumulada = excluded.quantidade_acumulada, atualizado_em = now();

commit;
