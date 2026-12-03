-- Importação dos Boletins de Medição do contrato EOC 1450 (CASAN -- obra em
-- Araquari) para a aba "Medição" do contrato, a partir dos PDFs oficiais
-- enviados pelo usuário em 01/12/2026, mensagem "Contrato 1450" (4 arquivos:
-- "Medição 01 - Araquari.pdf", "Med_02.pdf", "Med_03-1450.pdf" e uma nota
-- fiscal avulsa, tratada à parte -- ver nota no fim deste comentário).
--
-- O PDF da Medição 01 tem um cabeçalho diferente do das Medições 02 e 03
-- ("EOC 001450/2025", obra "Grande Florianópolis, Lote 1 -- Agência Regional
-- Grande Florianópolis (AGGF)/Agência Regional Litoral Norte (AMLN)" contra
-- "EOC 1450/2026", obra "Araquari" nas outras duas) e o preço do item
-- "ADMINISTRAÇÃO LOCAL" nele é R$ 15.840,00 em vez do R$ 712.346,85 (preço
-- genérico do catálogo da ATA) usado nas Medições 02 e 03. Perguntado, o
-- usuário confirmou que é a mesma obra (o cabeçalho/preço desatualizado no
-- PDF da Medição 01 é só um problema do relatório, mesmo tipo de
-- contaminação de cabeçalho já visto nas planilhas XLS do contrato 1437) --
-- uma nota fiscal avulsa enviada junto (NFS-e nº 203, 23/11/2026) cita
-- justamente "Medição referente ao contrato EOC 1450/2025 ... Lote 1 --
-- Agência Regional Grande Florianópolis (AGGF)", reforçando que é o mesmo
-- contrato 1450, só que com uma referência antiga/errada de obra.
--
-- Como o usuário confirmou, a quantidade acumulada do item "ADMINISTRAÇÃO
-- LOCAL" na Medição 01 foi recalculada usando o preço GENÉRICO do catálogo
-- (R$ 712.346,85), não o R$ 15.840,00 impresso no PDF (Custo Acumulado do
-- PDF, R$ 3.009,60, ÷ 712.346,85 = 0,0042). Mesmo assim, 2 itens ainda
-- regridem entre a Medição 01 e as Medições 02/03 (quantidade acumulada não
-- pode diminuir) -- tratados com o mesmo "clamp" (segura o maior valor já
-- visto) já usado no contrato 1437, com a lista completa abaixo:
--   - item 9 (ADMINISTRAÇÃO LOCAL): M01 (preço genérico) = 0,0042 ; M02 no
--     PDF = 0,0023 (abaixo do M01) -> gravado 0,0042 ; M03 no PDF = 0,0114
--     (já maior que o M01) -> gravado como está, sem alteração.
--   - item 51 ([30502] DEMOLIÇÃO DE CONCRETO ARMADO OU SIMPLES, COM
--     EQUIPAMENTO): 391,00 nas três medições, sem regressão.
--   - item 129 ([40805] TRANSPORTE DE MATERIAL ESCAVADO - ROCHA): M01 =
--     6.647,00 ; M02 e M03 no PDF = 6.598,1265 (abaixo do M01) -> gravado
--     6.647,00 nas três medições.
-- Recomendo confirmar esses 2 itens com a CASAN/fiscal se possível, já que
-- não dá para saber com certeza qual boletim tem o valor "errado".
--
-- Este contrato usa o catálogo padrão de 822 itens da ATA (já cadastrado
-- pelo script 20261127050000 em todo contrato ativo) -- por isso este
-- script só lança as quantidades em medicao_itens, sem recriar
-- contrato_itens. Conferido que o preço do item "ADMINISTRAÇÃO LOCAL" usado
-- nos boletins 02 e 03 é o genérico do catálogo (R$ 712.346,85, "Previsto:
-- Quant. × Preço" bate com o "Custo Previsto" impresso) -- não precisa de
-- nenhuma correção de preço em contrato_itens.
--
-- As datas de início/fim de cada medição NÃO foram preenchidas (ficam
-- nulas, a tela já trata isso mostrando "período não informado") porque os
-- cabeçalhos dos três boletins têm dados inconsistentes entre si (datas de
-- início/término da obra diferentes em cada PDF, e o "Mês/Ano" impresso na
-- Medição 01 e na Medição 02 é o mesmo, "novembro/2025", o que não faz
-- sentido para duas medições diferentes) -- mesmo tipo de contaminação de
-- cabeçalho já visto nas planilhas XLS do contrato 1437. Assim que o
-- usuário confirmar as datas certas, dá para preenchê-las com um update
-- simples.
--
-- Extração: PDFs de texto nativo (sem "R$", "-" como marcador de zero), mas
-- com um problema de "kerning" diferente do já visto no contrato 1439 --
-- aqui números como "386,24" às vezes saem quebrados em dois tokens bem
-- colados, tipo "3" e "86,24", em vez de só no separador de milhar. Também
-- foi descoberto que a coluna "Atual" (quantidade acumulada) do boletim,
-- quando o item já tinha sido medido antes, às vezes só repete o valor da
-- coluna "Período" em vez de mostrar a soma "Anterior + Período" -- um
-- problema do próprio boletim exportado pela CASAN, não da extração
-- (confirmado cruzando com o "Custo Acumulado" impresso, que está sempre
-- correto: todas as quantidades lançadas abaixo foram calculadas como Custo
-- Acumulado ÷ Preço Unitário, nunca lidas diretamente da coluna "Atual" do
-- PDF, exatamente como o "Custo Acumulado" já é tratado como o campo mais
-- confiável nos outros contratos importados). Conferência feita: a soma dos
-- itens bate em cheio (sem nenhuma diferença, nem de centavos) com o total
-- de rodapé impresso em cada boletim (R$ 121.756,30 na Medição 01, R$
-- 181.858,24 na Medição 02, R$ 315.408,16 na Medição 03).
--
-- Nota fiscal avulsa (NFS-e nº 203, 23/11/2026, R$ 176.276,99): segundo o
-- usuário, esse é o valor da Medição 04 deste contrato, mas ele ainda não
-- achou/recebeu o boletim detalhado por item dessa medição -- por isso a
-- Medição 04 NÃO foi criada neste script (sem o boletim detalhado não dá
-- para lançar quantidade por item, e criar a medição vazia mostraria R$0
-- de valor a cobrar nela, escondendo esse valor já faturado). Assim que o
-- boletim da Medição 04 aparecer, é só pedir que eu gere o script dela.

begin;

do $$
begin
  if not exists (select 1 from public.contratos where numero = '1450') then
    raise exception 'Contrato de número 1450 não encontrado -- confira o número do contrato antes de rodar este script.';
  end if;
  if not exists (
    select 1 from public.contrato_itens
    where contrato_id = (select id from public.contratos where numero = '1450')
  ) then
    raise exception 'Contrato 1450 ainda não tem itens de orçamento cadastrados -- rode primeiro o script 20261127050000 (catálogo padrão da ATA) antes deste.';
  end if;
end $$;

-- Cria as medições 01, 02 e 03 que ainda não existirem. Datas deixadas em
-- branco de propósito -- ver nota acima sobre a inconsistência dos
-- cabeçalhos dos boletins.
insert into public.medicoes (contrato_id, numero, data_inicio, data_fim, status, observacao)
select (select id from public.contratos where numero = '1450'), mb.numero, null, null, 'fechada',
       'Importado do Boletim de Medição oficial da CASAN (contrato EOC 1450 -- Araquari). Datas não preenchidas -- cabeçalho do boletim com dados inconsistentes, a confirmar com o usuário.'
from (
  values
    (1),
    (2),
    (3)
) as mb(numero)
where not exists (
  select 1 from public.medicoes m
  where m.contrato_id = (select id from public.contratos where numero = '1450') and m.numero = mb.numero
);

-- Quantidade acumulada de cada item em cada medição (calculada a partir do
-- "Custo Acumulado" impresso no boletim, dividido pelo preço unitário do
-- catálogo -- ver notas acima sobre a coluna "Atual" não ser confiável
-- neste boletim e sobre o clamp aplicado aos itens 9 e 129).
insert into public.medicao_itens (medicao_id, contrato_item_id, quantidade_acumulada)
select m.id, ci.id, q.quantidade_acumulada
from (
  values
    (1, 9, 0.0042), (1, 51, 391.0), (1, 129, 6647.0),
    (2, 9, 0.0042), (2, 51, 391.0), (2, 103, 386.2398), (2, 104, 420.0), (2, 129, 6647.0), (2, 542, 386.2395), (2, 547, 420.0),
    (3, 9, 0.0114), (3, 51, 391.0), (3, 103, 796.2398), (3, 104, 2340.0), (3, 129, 6647.0), (3, 406, 50.0), (3, 443, 2.5), (3, 503, 100.0), (3, 504, 125.0), (3, 542, 386.2395), (3, 544, 410.0), (3, 547, 1092.0)
) as q(numero_medicao, ordem, quantidade_acumulada)
join public.medicoes m
  on m.contrato_id = (select id from public.contratos where numero = '1450') and m.numero = q.numero_medicao
join public.contrato_itens ci
  on ci.contrato_id = (select id from public.contratos where numero = '1450') and ci.ordem = q.ordem
on conflict (medicao_id, contrato_item_id)
  do update set quantidade_acumulada = excluded.quantidade_acumulada, atualizado_em = now();

commit;
