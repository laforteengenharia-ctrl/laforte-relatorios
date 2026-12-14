-- Importa o Boletim de Medição 05 do contrato EOC 1450 (CASAN -- Araquari),
-- a partir do arquivo "Medição_05_-_Araquari.xls" enviado pela usuária em
-- 14/12/2026 (mensagem "Medição araquari").
--
-- A Medição 05 (medicao_id=49) já existia no banco como "em_andamento"
-- (criada vazia, sem itens) e já tinha o vínculo de frente correto em
-- medicao_frentes (frente 11, "ETA - Araquari") -- diferente do bug
-- encontrado antes no contrato 1492, aqui não foi preciso corrigir nada
-- nesse vínculo.
--
-- Extração: planilha XLS nativa (aba "Medição 05", 822 itens, mesma ordem
-- /catálogo da ATA já usado nas Medições 01-03 deste contrato -- migração
-- 20261201040000). Só 17 dos 822 itens têm quantidade acumulada (Custo
-- Acumulado, coluna "Acumulado") diferente de zero. Quantidade = Custo
-- Acumulado ÷ Preço Unitário (mesmo método já usado nas Medições 01-03
-- deste contrato, mais confiável que a coluna "Atual" do boletim). Soma
-- dos 17 valores de Custo Acumulado bate em cheio com o total impresso no
-- rodapé da planilha ("Contrato Retirada da ATA", acumulado R$
-- 545.837,60) -- conferido via script, sem diferença de centavos. O valor
-- recalculado a partir das quantidades gravadas (4 casas decimais, mesmo
-- padrão já usado nas Medições 01-03) fica em R$ 545.972,30 -- a pequena
-- diferença (~R$ 134,70) é o mesmo tipo de arredondamento já visto e aceito
-- nas migrações anteriores deste contrato (item "ADMINISTRAÇÃO LOCAL" tem
-- preço unitário muito alto, então um arredondamento de 4 casas decimais
-- na quantidade já move o valor em ~R$ 15; o restante vem do clamp do item
-- 129, ver abaixo).
--
-- A Medição 04 (medicao_id=35, fechada) continua sem nenhum item lançado
-- (já estava assim antes -- ver nota na migração 20261201040000: foi
-- fechada só pelo valor da nota fiscal avulsa, sem o boletim detalhado por
-- item). Isso não afeta este script: a coluna "Acumulado" do boletim da
-- Medição 05 já reflete o total corrido desde o início do contrato,
-- incluindo o que foi realizado durante a Medição 04, então a Medição 05
-- herda esse total corretamente mesmo com o buraco de dados da Medição 04.
--
-- Mesmo problema de regressão já documentado na migração 20261201040000:
-- o item 129 ([40805] TRANSPORTE DE MATERIAL ESCAVADO - ROCHA) mostra
-- 6.598,1265 no boletim da Medição 05 (Custo Acumulado ÷ Preço), um valor
-- MENOR que o já registrado nas Medições 01-03 (6.647,0000) -- quantidade
-- acumulada não pode diminuir, então foi mantido o maior valor já visto
-- (6.647,0000), com o mesmo "clamp" já usado antes neste e em outros
-- contratos (1437, 1439). Os outros 16 itens não tiveram regressão (os que
-- já apareciam nas Medições 01-03 cresceram ou ficaram iguais).

begin;

do $$
begin
  if not exists (select 1 from public.medicoes where id = 49 and contrato_id = 10 and numero = 5) then
    raise exception 'Medição 05 (id 49) do contrato 1450 não encontrada como esperado -- confira antes de rodar este script.';
  end if;
end $$;

insert into public.medicao_itens (medicao_id, contrato_item_id, quantidade_acumulada)
select 49, ci.id, q.quantidade_acumulada
from (
  values
    (2,   6.0000),
    (9,   0.0197),
    (51,  391.0000),
    (103, 1360.2398),
    (104, 2592.0000),
    (110, 10.0000),
    (129, 6647.0000),
    (197, 10.0000),
    (365, 50.0000),
    (366, 50.0000),
    (406, 50.0000),
    (443, 2.5000),
    (503, 100.0000),
    (504, 125.0000),
    (542, 386.2395),
    (544, 1148.0000),
    (547, 2900.0399)
) as q(ordem, quantidade_acumulada)
join public.contrato_itens ci
  on ci.contrato_id = 10 and ci.ordem = q.ordem
on conflict (medicao_id, contrato_item_id)
  do update set quantidade_acumulada = excluded.quantidade_acumulada, atualizado_em = now();

commit;
