-- Importação dos Boletins de Medição do contrato EOC 1479/2026 (CASAN --
-- obra em Cubatão) para a aba "Medição" do contrato, a partir dos 8 PDFs
-- oficiais enviados pelo usuário em 02/12/2026, mensagem "Contrato 1479 -
-- Cubatão": "Medição 01 - Cubatão.pdf", "Medição 02 - Cubatão.pdf",
-- "Medição 03 - Cubatão - 1479.pdf", "Medição 04 - Cubatão.pdf", "Medição
-- 05 - Cubatão 1479.pdf", "Medição 06 - Cubatão 1479.pdf", "Med 07
-- -1479.pdf" e "Medição 08 - Cubatão 1479.pdf".
--
-- Contaminação de cabeçalho (mesmo padrão "cosmético" já visto nos
-- contratos 1452/1465 deste projeto, não a variante severa do 1451): o
-- número do contrato "EOC1479/2026" é idêntico nos 8 boletins, mas os
-- campos de nível mais alto "Obra:"/"Cidade:" trazem valores de outro
-- contrato-irmão em parte deles -- Medição 01 mostra "Obra: Piçarras" /
-- "Cidade: Palhoça"; Medições 02 a 05 mostram "CUBATÃO" em ambos os campos
-- (corretos); Medições 06 a 08 mostram "Obra: CUBATÃO" (correto) mas
-- "Cidade: PALHOÇA" (herdado do contrato-irmão). Como o número do contrato
-- nunca muda, não foi preciso perguntar ao usuário desta vez -- mesmo
-- critério já usado nos contratos 1452/1465.
--
-- Usa o catálogo padrão de 822 itens da ATA (já cadastrado pelo script
-- 20261127050000 em todo contrato ativo) -- por isso este script só lança
-- as quantidades em medicao_itens, sem recriar contrato_itens. Zero
-- divergência de preço unitário em qualquer item, em qualquer uma das 8
-- medições.
--
-- Como de costume, a quantidade acumulada de cada item foi calculada como
-- Custo Acumulado ÷ Preço Unitário, nunca lida diretamente da coluna
-- "Atual" -- aqui ficou bem claro o motivo: no item 170102 (ANDAIME
-- TUBULAR METÁLICO TORRE), a coluna "Atual" mostrou "1.172,36" tanto na
-- Medição 06 quanto na Medição 07 (repetindo a quantidade do período em
-- vez de acumular), enquanto o Custo Acumulado ÷ Preço Unitário mostra a
-- progressão real: 2.602,36 (M06) -> 3.774,72 (M07).
--
-- **Zero violações de monotonicidade** entre as 8 medições (nenhum clamp
-- precisou ser aplicado). A soma dos itens bate com o total de rodapé
-- "Contrato Retirada da ATA" impresso em cada boletim, com diferença
-- máxima de R$ 0,02 (arredondamento de centavos acumulado em centenas de
-- itens, mesmo tipo de diferença residual já visto em outros contratos
-- CASAN deste projeto -- não indica nenhum erro de extração):
-- R$ 161.016,01 (M01) / R$ 420.443,26 (M02) / R$ 531.439,95 (M03) / R$
-- 707.826,94 (M04) / R$ 880.736,90 (M05) / R$ 1.186.279,65 (M06) / R$
-- 1.341.486,04 (M07) / R$ 1.492.715,86 (M08).
--
-- Meses de referência: Medição 01 = fevereiro/26, 02 = março/26, 03 =
-- abril/26, 04 = maio/26, 05 = junho/26, 06 = julho/26, 07 = agosto/26, 08
-- = outubro/26 (sem boletim de setembro/26 -- mesmo "pulo" de mês já visto
-- em outros contratos CASAN deste projeto).
--
-- Datas de início/fim das medições deixadas em branco de propósito: os
-- boletins não trazem a data de cada medição individual, só "Início"/
-- "Término" da obra como um todo -- o Mês/Ano de cada medição está
-- documentado acima, caso o usuário queira preencher manualmente pela
-- tela.

begin;

do $$
begin
  if not exists (select 1 from public.contratos where numero = '1479') then
    raise exception 'Contrato de número 1479 não encontrado -- confira o número do contrato antes de rodar este script.';
  end if;
  if not exists (
    select 1 from public.contrato_itens
    where contrato_id = (select id from public.contratos where numero = '1479')
  ) then
    raise exception 'Contrato 1479 ainda não tem itens de orçamento cadastrados -- rode primeiro o script 20261127050000 (catálogo padrão da ATA) antes deste.';
  end if;
end $$;

-- Preenche o valor do contrato (R$ 1.500.000,00, consistente nos 8
-- boletins) só se o campo ainda estiver vazio.
update public.contratos
set valor_contrato = 1500000.00
where numero = '1479' and valor_contrato is null;

-- Cria as medições 01 a 08 que ainda não existirem. Datas deixadas em
-- branco de propósito -- ver nota acima.
insert into public.medicoes (contrato_id, numero, data_inicio, data_fim, status, observacao)
select (select id from public.contratos where numero = '1479'), mb.numero, null, null, 'fechada',
       'Importado do Boletim de Medição oficial da CASAN (contrato EOC 1479/2026 -- Cubatão). Data não preenchida -- boletim não traz data específica da medição, só o período total da obra.'
from (
  values
    (1), (2), (3), (4), (5), (6), (7), (8)
) as mb(numero)
where not exists (
  select 1 from public.medicoes m
  where m.contrato_id = (select id from public.contratos where numero = '1479') and m.numero = mb.numero
);

-- Quantidade acumulada de cada item em cada medição (calculada a partir
-- do "Custo Acumulado" impresso no boletim, dividido pelo preço unitário
-- do catálogo).
insert into public.medicao_itens (medicao_id, contrato_item_id, quantidade_acumulada)
select m.id, ci.id, q.quantidade_acumulada
from (
  values
    (1, 2, 8), (1, 9, 0.005), (1, 51, 20), (1, 109, 90), (1, 126, 50), (1, 129, 2500), (1, 133, 180), (1, 171, 50), (1, 195, 25), (1, 199, 104), (1, 205, 400), (1, 206, 400), (1, 213, 15), (1, 228, 80), (1, 229, 80), (1, 358, 30), (1, 374, 30), (1, 376, 2), (1, 408, 10), (1, 544, 20), (1, 809, 150),
    (2, 2, 26), (2, 9, 0.014), (2, 17, 300), (2, 25, 300), (2, 51, 20), (2, 109, 90), (2, 110, 45), (2, 122, 150), (2, 123, 7500), (2, 125, 150), (2, 126, 65), (2, 129, 3250), (2, 133, 180), (2, 171, 50), (2, 195, 25), (2, 196, 15), (2, 197, 30), (2, 199, 284), (2, 205, 550), (2, 206, 550), (2, 213, 74), (2, 228, 80), (2, 229, 105), (2, 358, 30), (2, 365, 300), (2, 366, 300), (2, 374, 30), (2, 376, 2), (2, 406, 200), (2, 408, 41), (2, 503, 94), (2, 504, 94), (2, 544, 20), (2, 809, 150), (2, 820, 150), (2, 822, 35.6),
    (3, 2, 44), (3, 9, 0.018), (3, 17, 300), (3, 25, 300), (3, 50, 30), (3, 51, 20), (3, 109, 90), (3, 110, 45), (3, 122, 150), (3, 123, 7500), (3, 125, 150), (3, 126, 65), (3, 129, 3250), (3, 131, 15), (3, 133, 180), (3, 171, 50), (3, 195, 25), (3, 196, 15), (3, 197, 30), (3, 199, 284), (3, 205, 1350), (3, 206, 900), (3, 213, 74), (3, 228, 80), (3, 229, 140), (3, 358, 30), (3, 365, 300), (3, 366, 300), (3, 374, 30), (3, 376, 2), (3, 406, 380), (3, 408, 56), (3, 503, 94), (3, 504, 94), (3, 544, 20), (3, 809, 150), (3, 820, 150), (3, 822, 50.6),
    (4, 2, 56), (4, 3, 2), (4, 9, 0.0244), (4, 17, 300), (4, 25, 300), (4, 50, 30), (4, 51, 20), (4, 103, 1642), (4, 109, 90), (4, 110, 45), (4, 122, 150), (4, 123, 7500), (4, 125, 150), (4, 126, 65), (4, 129, 3250), (4, 131, 15), (4, 133, 240), (4, 171, 50), (4, 195, 25), (4, 196, 15), (4, 197, 30), (4, 199, 464), (4, 205, 1350), (4, 206, 900), (4, 213, 74), (4, 219, 15), (4, 228, 80), (4, 229, 140), (4, 358, 30), (4, 365, 300), (4, 366, 300), (4, 374, 30), (4, 376, 2), (4, 406, 610), (4, 408, 71), (4, 503, 94), (4, 504, 94), (4, 544, 620), (4, 809, 790), (4, 820, 150), (4, 822, 95.6),
    (5, 2, 68), (5, 3, 3), (5, 9, 0.0306), (5, 17, 300), (5, 25, 300), (5, 50, 30), (5, 51, 20), (5, 103, 1642), (5, 109, 90), (5, 110, 45), (5, 122, 150), (5, 123, 7500), (5, 125, 150), (5, 126, 65), (5, 129, 3250), (5, 131, 15), (5, 133, 304), (5, 171, 50), (5, 195, 25), (5, 196, 15), (5, 197, 30), (5, 199, 464), (5, 205, 1350), (5, 206, 900), (5, 213, 74), (5, 219, 40), (5, 228, 80), (5, 229, 205), (5, 358, 30), (5, 365, 300), (5, 366, 300), (5, 374, 30), (5, 376, 2), (5, 406, 610), (5, 408, 71), (5, 503, 94), (5, 504, 94), (5, 520, 150), (5, 542, 1600), (5, 544, 620), (5, 547, 45), (5, 809, 1430), (5, 820, 150), (5, 822, 95.6),
    (6, 2, 80), (6, 3, 4), (6, 9, 0.041), (6, 17, 300), (6, 25, 3800), (6, 26, 11500), (6, 50, 30), (6, 51, 20), (6, 103, 2800), (6, 109, 90), (6, 110, 45), (6, 122, 150), (6, 123, 7500), (6, 125, 150), (6, 126, 65), (6, 129, 3250), (6, 131, 15), (6, 133, 304), (6, 171, 50), (6, 195, 25), (6, 196, 15), (6, 197, 30), (6, 199, 464), (6, 205, 3569), (6, 206, 900), (6, 213, 74), (6, 219, 49), (6, 228, 80), (6, 229, 205), (6, 358, 30), (6, 365, 300), (6, 366, 300), (6, 374, 30), (6, 376, 2), (6, 406, 720), (6, 408, 71), (6, 483, 8), (6, 484, 7), (6, 503, 2094), (6, 504, 94), (6, 520, 320), (6, 530, 50), (6, 542, 1600), (6, 544, 2038), (6, 547, 45), (6, 809, 2602.3599), (6, 820, 150), (6, 822, 95.6),
    (7, 2, 86), (7, 3, 4), (7, 9, 0.0472), (7, 17, 300), (7, 25, 3800), (7, 26, 13000), (7, 50, 33), (7, 51, 20), (7, 103, 3300), (7, 109, 90), (7, 110, 45), (7, 122, 150), (7, 123, 7500), (7, 125, 150), (7, 126, 65), (7, 129, 3250), (7, 131, 15), (7, 133, 304), (7, 171, 50), (7, 195, 25), (7, 196, 15), (7, 197, 30), (7, 199, 464), (7, 205, 3569), (7, 206, 900), (7, 213, 74), (7, 219, 49), (7, 228, 80), (7, 229, 315), (7, 358, 30), (7, 365, 300), (7, 366, 300), (7, 374, 30), (7, 376, 2), (7, 406, 720), (7, 408, 71), (7, 483, 8), (7, 484, 7), (7, 489, 105), (7, 503, 2094), (7, 504, 94), (7, 520, 320), (7, 530, 50), (7, 542, 1600), (7, 544, 2368), (7, 547, 45), (7, 809, 3774.7199), (7, 820, 150), (7, 822, 101.6),
    (8, 2, 92), (8, 3, 4), (8, 9, 0.0523), (8, 17, 300), (8, 25, 3800), (8, 26, 13000), (8, 50, 33), (8, 51, 20), (8, 103, 3300), (8, 109, 90), (8, 110, 45), (8, 122, 150), (8, 123, 7500), (8, 125, 150), (8, 126, 103.7082), (8, 129, 3637.098), (8, 131, 76), (8, 133, 304), (8, 171, 50), (8, 195, 25), (8, 196, 53.71), (8, 197, 30), (8, 199, 464), (8, 205, 5809), (8, 206, 900), (8, 213, 74), (8, 214, 28), (8, 219, 49), (8, 228, 80), (8, 229, 315), (8, 358, 30), (8, 365, 300), (8, 366, 300), (8, 374, 30), (8, 376, 2), (8, 406, 720), (8, 408, 71), (8, 445, 22.14), (8, 446, 3.72), (8, 483, 8), (8, 484, 7), (8, 486, 42.3299), (8, 489, 105), (8, 503, 2094), (8, 504, 94), (8, 506, 36.79), (8, 520, 320), (8, 530, 50), (8, 542, 1600), (8, 544, 2368), (8, 545, 183.8199), (8, 547, 45), (8, 631, 300), (8, 632, 600), (8, 644, 50), (8, 669, 10), (8, 796, 6.6), (8, 809, 3774.7199), (8, 820, 150), (8, 822, 101.6)
) as q(numero_medicao, ordem, quantidade_acumulada)
join public.medicoes m
  on m.contrato_id = (select id from public.contratos where numero = '1479') and m.numero = q.numero_medicao
join public.contrato_itens ci
  on ci.contrato_id = (select id from public.contratos where numero = '1479') and ci.ordem = q.ordem
on conflict (medicao_id, contrato_item_id)
  do update set quantidade_acumulada = excluded.quantidade_acumulada, atualizado_em = now();

commit;
