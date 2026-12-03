-- Importação da Medição 01 do contrato EOC 1451/2025 (CASAN -- obra em
-- Barra do Sul), script complementar à migração
-- 20261201050000_importar_medicoes_contrato_1451.sql (que já importou as
-- Medições 02 e 03).
--
-- A Medição 01 tinha ficado de fora do script anterior porque o cabeçalho
-- do PDF dela ("Med_01.pdf") mostra um número de contrato diferente
-- ("EOC1452/2025", "Parte da Obra: Piçarras") das Medições 02 e 03
-- ("EOC 1451/2025"/"EOC1451/2025", "Parte da Obra: Barra do Sul"). Perguntado,
-- o usuário confirmou que é a mesma obra e que só o cabeçalho do boletim
-- está errado ("Está certo, apenas o cabeçalho que está errado") -- mesmo
-- tipo de contaminação de cabeçalho já visto em outros contratos CASAN
-- deste projeto (1437 e 1450), aqui só mais severa por trocar o próprio
-- número do contrato em vez de só o ano/formato.
--
-- Quantidades calculadas como Custo Acumulado ÷ Preço Unitário (mesmo
-- processo já usado nas Medições 02/03). Conferência feita: a soma dos 8
-- itens ativos bate em cheio, sem nenhuma diferença, com o total de
-- rodapé impresso no boletim (R$ 39.371,73); e nenhum dos 8 itens regride
-- entre a Medição 01 e a 02 (não foi preciso nenhum clamp).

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
  if not exists (
    select 1 from public.medicoes
    where contrato_id = (select id from public.contratos where numero = '1451') and numero = 2
  ) then
    raise exception 'Medição 02 do contrato 1451 não encontrada -- rode primeiro o script 20261201050000_importar_medicoes_contrato_1451.sql antes deste.';
  end if;
end $$;

-- Cria a Medição 01 se ainda não existir. Data deixada em branco de
-- propósito -- ver nota no script anterior sobre a inconsistência dos
-- cabeçalhos dos boletins.
insert into public.medicoes (contrato_id, numero, data_inicio, data_fim, status, observacao)
select (select id from public.contratos where numero = '1451'), 1, null, null, 'fechada',
       'Importado do Boletim de Medição oficial da CASAN (contrato EOC 1451/2025 -- Barra do Sul). Cabeçalho do PDF original mostrava "EOC1452/2025"/"Piçarras" -- usuário confirmou que é a mesma obra e que só o cabeçalho do boletim está errado. Data não preenchida -- cabeçalho do boletim com dados inconsistentes.'
where not exists (
  select 1 from public.medicoes m
  where m.contrato_id = (select id from public.contratos where numero = '1451') and m.numero = 1
);

-- Quantidade acumulada de cada item ativo na Medição 01 (calculada a
-- partir do "Custo Acumulado" impresso no boletim, dividido pelo preço
-- unitário do catálogo).
insert into public.medicao_itens (medicao_id, contrato_item_id, quantidade_acumulada)
select m.id, ci.id, q.quantidade_acumulada
from (
  values
    (1, 110, 12.0), (1, 207, 100.0), (1, 213, 3.6), (1, 229, 15.0), (1, 280, 1.0), (1, 408, 20.0), (1, 503, 200.0), (1, 504, 200.0)
) as q(numero_medicao, ordem, quantidade_acumulada)
join public.medicoes m
  on m.contrato_id = (select id from public.contratos where numero = '1451') and m.numero = q.numero_medicao
join public.contrato_itens ci
  on ci.contrato_id = (select id from public.contratos where numero = '1451') and ci.ordem = q.ordem
on conflict (medicao_id, contrato_item_id)
  do update set quantidade_acumulada = excluded.quantidade_acumulada, atualizado_em = now();

commit;
