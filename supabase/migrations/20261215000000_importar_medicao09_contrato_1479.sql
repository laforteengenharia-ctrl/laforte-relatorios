-- Importa o Boletim de Medição 09 do contrato EOC 1479 (CASAN -- Cubatão,
-- Palhoça), a partir do arquivo "Medição_09_-_Cubatão_1479.xls" enviado
-- pela usuária em 15/12/2026 (mensagem "nova medição").
--
-- A Medição 09 (medicao_id=39) já existia no banco como "em_andamento"
-- (criada vazia, sem itens) e já tinha os vínculos de frente corretos em
-- medicao_frentes (frentes 18 "Emergencial - Palhoça" e 19 "ETA -
-- CUBATÃO") -- só faltava lançar as quantidades.
--
-- Extração: planilha XLS nativa (aba "retirada 1", 822 itens, mesma
-- ordem/catálogo da ATA usado nas demais medições deste contrato). 61 dos
-- 822 itens têm quantidade acumulada (Custo Acumulado, coluna
-- "Acumulado") diferente de zero. Quantidade = Custo Acumulado ÷ Preço
-- Unitário (mesmo método já usado nos outros contratos, mais confiável
-- que a coluna "Atual" do boletim). Conferido contra a Medição 08 (última
-- fechada): nenhum dos 61 itens regrediu -- todos cresceram ou ficaram
-- iguais ao valor já registrado, então não foi preciso aplicar nenhum
-- "clamp" desta vez (diferente do contrato 1450).
--
-- Nota sobre o rodapé da planilha: a célula "Contrato Retirada da ATA
-- (R$)" mostra Acumulado = R$ 1.500.000,00 (um valor redondo, aparentando
-- ser um teto/limite de referência do contrato na ATA), mas a soma real
-- da coluna "Acumulado" nas 822 linhas de item dá R$ 1.499.847,84 -- a
-- soma dos 61 itens lançados aqui bate exatamente com esse segundo valor
-- (R$ 1.499.847,84), então não é uma diferença de extração, só o rótulo
-- do rodapé não refletindo a soma linha a linha. Já a célula "Realização
-- no Período" do rodapé (R$ 7.132,00) bate em cheio com a soma das
-- colunas de período das 822 linhas -- usada só como conferência cruzada,
-- não para o cálculo (que segue usando Custo Acumulado ÷ Preço, como
-- sempre).

begin;

do $$
begin
  if not exists (select 1 from public.medicoes where id = 39 and contrato_id = 15 and numero = 9) then
    raise exception 'Medição 09 (id 39) do contrato 1479 não encontrada como esperado -- confira antes de rodar este script.';
  end if;
end $$;

insert into public.medicao_itens (medicao_id, contrato_item_id, quantidade_acumulada)
select 39, ci.id, q.quantidade_acumulada
from (
  values
    (2,    92.0000),
    (3,    4.0000),
    (9,    0.0526),
    (17,   300.0000),
    (25,   3800.0000),
    (26,   13000.0000),
    (50,   33.0000),
    (51,   20.0000),
    (103,  3300.0000),
    (109,  90.0000),
    (110,  45.0000),
    (122,  150.0000),
    (123,  7500.0000),
    (125,  150.0000),
    (126,  103.7082),
    (129,  3637.0980),
    (131,  76.0000),
    (133,  304.0000),
    (171,  50.0000),
    (195,  25.0000),
    (196,  53.7100),
    (197,  30.0000),
    (199,  464.0000),
    (205,  5809.0000),
    (206,  900.0000),
    (213,  74.0000),
    (214,  28.0000),
    (219,  49.0000),
    (228,  80.0000),
    (229,  315.0000),
    (358,  30.0000),
    (365,  300.0000),
    (366,  300.0000),
    (374,  30.0000),
    (376,  2.0000),
    (406,  720.0000),
    (408,  71.0000),
    (445,  22.1400),
    (446,  3.7200),
    (483,  8.0000),
    (484,  14.2000),
    (485,  8.0000),
    (486,  42.3299),
    (489,  105.0000),
    (503,  2094.0000),
    (504,  94.0000),
    (506,  36.7900),
    (520,  320.0000),
    (530,  50.0000),
    (542,  1600.0000),
    (544,  2368.0000),
    (545,  183.8199),
    (547,  45.0000),
    (631,  300.0000),
    (632,  600.0000),
    (644,  50.0000),
    (669,  10.0000),
    (796,  6.6000),
    (809,  3774.7199),
    (820,  150.0000),
    (822,  101.6000)
) as q(ordem, quantidade_acumulada)
join public.contrato_itens ci
  on ci.contrato_id = 15 and ci.ordem = q.ordem
on conflict (medicao_id, contrato_item_id)
  do update set quantidade_acumulada = excluded.quantidade_acumulada, atualizado_em = now();

commit;
