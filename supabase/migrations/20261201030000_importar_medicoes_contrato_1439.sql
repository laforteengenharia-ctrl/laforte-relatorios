-- Importação dos Boletins de Medição do contrato EOC 1439/2025 (CASAN --
-- obra em Biguaçu) para a aba "Medição" do contrato, a partir dos 4 PDFs
-- oficiais enviados pelo usuário em 01/12/2026 (Medições 01 a 04: abril,
-- maio, junho e setembro de 2026 -- sem boletim de julho/agosto, mesmo
-- "pulo" de mês já visto nos contratos 1404 e 1437).
--
-- Este contrato usa o catálogo padrão de 822 itens da ATA (já cadastrado
-- pelo script 20261127050000 em todo contrato ativo) -- por isso este
-- script só lança as quantidades em medicao_itens, sem recriar
-- contrato_itens. Diferente do contrato 1437, aqui o item "ADMINISTRAÇÃO
-- LOCAL" (item 9) usa o preço GENÉRICO do catálogo (R$ 712.346,85) sem
-- nenhuma divergência -- confirmado porque "Previsto: Quant. × Preço"
-- bate exatamente com o "Custo Previsto" impresso no próprio boletim
-- (1,00 × 712.346,85 = 712.346,85) -- não precisa de nenhuma correção de
-- preço neste contrato.
--
-- Os 4 PDFs são limpos (texto nativo, sem o problema de OCR/kerning
-- visto nos boletins do contrato 1437) -- a maioria dos 822 itens mostra
-- "-" (zero movimentação) em todas as 4 medições; só uma quantidade
-- pequena de itens (9 a 17, crescendo a cada medição) tem avanço real.
-- Conferência feita antes de gerar o script: em cada item com avanço,
-- quantidade acumulada × preço unitário bate exatamente com o "Custo
-- Acumulado" impresso no próprio boletim, e a soma dos itens bate (com
-- diferença de poucas dezenas de reais, só arredondamento de quantidade
-- em 4 casas decimais) com o total de rodapé de cada boletim -- nenhuma
-- inconsistência maior encontrada (diferente do contrato 1437, cujos
-- documentos tinham oscilações reais de valores entre medições).
--
-- Também não houve nenhuma regressão de quantidade acumulada entre as 4
-- medições (toda quantidade só aumenta ou se mantém de uma medição para
-- a próxima) -- não foi preciso nenhum ajuste/correção de dados aqui.

begin;

do $$
begin
  if not exists (select 1 from public.contratos where numero = '1439') then
    raise exception 'Contrato de número 1439 não encontrado -- confira o número do contrato antes de rodar este script.';
  end if;
  if not exists (
    select 1 from public.contrato_itens
    where contrato_id = (select id from public.contratos where numero = '1439')
  ) then
    raise exception 'Contrato 1439 ainda não tem itens de orçamento cadastrados -- rode primeiro o script 20261127050000 (catálogo padrão da ATA) antes deste.';
  end if;
end $$;

-- Cria as 4 medições que ainda não existirem. Datas confirmadas pelo
-- próprio boletim oficial em PDF de cada uma.
insert into public.medicoes (contrato_id, numero, data_inicio, data_fim, status, observacao)
select (select id from public.contratos where numero = '1439'), mb.numero, mb.data_inicio, mb.data_fim, 'fechada',
       'Importado do Boletim de Medição oficial da CASAN (contrato EOC 1439/2025 -- Biguaçu).'
from (
  values
    (1, date '2026-04-01', date '2026-04-30'),
    (2, date '2026-05-01', date '2026-05-31'),
    (3, date '2026-06-01', date '2026-06-30'),
    (4, date '2026-09-01', date '2026-09-30')
) as mb(numero, data_inicio, data_fim)
where not exists (
  select 1 from public.medicoes m
  where m.contrato_id = (select id from public.contratos where numero = '1439') and m.numero = mb.numero
);

-- Quantidade acumulada de cada item em cada medição.
insert into public.medicao_itens (medicao_id, contrato_item_id, quantidade_acumulada)
select m.id, ci.id, q.quantidade_acumulada
from (
  values
    (1, 9, 0.0042), (1, 50, 3.0), (1, 205, 80.0), (1, 206, 60.0), (1, 406, 16.0), (1, 520, 440.0), (1, 530, 440.0), (1, 565, 15.0), (1, 822, 2.0),
    (2, 9, 0.0053), (2, 50, 3.0), (2, 205, 80.0), (2, 206, 60.0), (2, 406, 16.0), (2, 520, 440.0), (2, 530, 605.81), (2, 565, 15.0), (2, 822, 2.0),
    (3, 9, 0.0062), (3, 50, 3.0), (3, 205, 80.0), (3, 206, 60.0), (3, 406, 16.0), (3, 483, 25.0), (3, 484, 25.0), (3, 520, 440.0), (3, 530, 605.81), (3, 565, 15.0), (3, 822, 2.0),
    (4, 9, 0.0066), (4, 50, 3.0), (4, 58, 50.0), (4, 77, 50.0), (4, 205, 80.0), (4, 206, 60.0), (4, 406, 16.0), (4, 424, 50.0), (4, 483, 25.0), (4, 484, 25.0), (4, 520, 440.0), (4, 530, 605.81), (4, 565, 15.0), (4, 584, 1.0), (4, 809, 40.0), (4, 821, 10.0), (4, 822, 2.0)
) as q(numero_medicao, ordem, quantidade_acumulada)
join public.medicoes m
  on m.contrato_id = (select id from public.contratos where numero = '1439') and m.numero = q.numero_medicao
join public.contrato_itens ci
  on ci.contrato_id = (select id from public.contratos where numero = '1439') and ci.ordem = q.ordem
on conflict (medicao_id, contrato_item_id)
  do update set quantidade_acumulada = excluded.quantidade_acumulada, atualizado_em = now();

commit;
