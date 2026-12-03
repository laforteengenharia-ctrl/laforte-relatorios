-- Importa a Medição 01 e a Medição 02 do contrato 1531 (Agência Mundo
-- Car, São José), a partir dos boletins oficiais em PDF enviados pelo
-- usuário em 02/12/2026 com a mensagem "Contrato 1531 - Agencia mundo
-- car": "Med_01 - 1531.pdf" (1 página) e "Boletim_Medicao_02 - EOC 1531
-- - Ag São José Mundo Car.pdf" (3 páginas).
--
-- Contrato usa o catálogo padrão de 822 itens da ATA (mesmos preços e
-- quantidades previstas conferidos item a item contra o catálogo já
-- cadastrado para os demais contratos CASAN) -- mas o boletim impresso
-- deste contrato só lista os itens de cada categoria que tiveram algum
-- movimento (cabeçalho de categoria sem item embaixo quando está tudo
-- zerado), em vez de listar todos os 822 itens com "-" como nos boletins
-- de 46 páginas de outros contratos -- por isso os dois boletins aqui
-- são bem mais curtos (1 e 3 páginas).
--
-- MEDIÇÃO 01 (1 página, outubro-26): só 8 itens com movimento.
-- MEDIÇÃO 02 (3 páginas, novembro-26): 43 itens com movimento ou
-- carregados da Medição 01 (os 8 da M01 aparecem de novo, repetindo o
-- valor acumulado de quem não teve movimento novo, mais 35 itens novos).
--
-- Quantidades calculadas como Custo Acumulado ÷ Preço Unitário, como de
-- costume -- conferido item a item, bate com a coluna "Atual"/"Acumulado"
-- impressa no próprio boletim na grande maioria dos itens (pequenas
-- diferenças de centavos em alguns, arredondamento já visto em outros
-- contratos). Nenhuma violação de monotonicidade entre a Medição 01 e a
-- Medição 02 em nenhum dos 8 itens que aparecem nas duas (todos iguais ou
-- maiores na M02) -- não foi preciso nenhum clamp.
--
-- Observação sobre o item 9 (Administração Local): o boletim da Medição
-- 01 imprime "Custo Acumulado" = R$ 2.849,38 para este item, só que o
-- "Custo do Período" impresso NA MESMA LINHA é R$ 2.900,68 -- como é a
-- primeira medição, os dois deveriam ser iguais. O boletim da Medição 02
-- carrega adiante R$ 2.900,67 (não R$ 2.849,38) como o acumulado deste
-- item antes do período, confirmando que o R$ 2.849,38 impresso na
-- Medição 01 tem algum problema de arredondamento/digitação no próprio
-- boletim oficial (mesmo tipo de pequena inconsistência interna já visto
-- em boletins de outros contratos CASAN deste projeto). Como de costume,
-- cada medição foi lançada com o valor que o SEU PRÓPRIO boletim imprime
-- (R$ 2.849,38 na Medição 01, R$ 2.900,67 na Medição 02) -- não foi
-- preciso nenhuma correção retroativa, porque a quantidade só aumenta de
-- uma medição para a outra (0,0040 -> 0,0041), sem gerar nenhum valor "a
-- cobrar" negativo no período.
--
-- Soma dos itens da Medição 01 = R$ 112.918,52, batendo exatamente com o
-- "Valor Medição" (acumulado) impresso no rodapé do boletim da Medição
-- 01. Soma dos itens da Medição 02 (acumulado, todos os 43 itens) =
-- R$ 290.054,25 -- o rodapé do boletim da Medição 02 imprime acumulado
-- R$ 295.874,74 (diferença de R$ 5.820,49, não identificada -- mesmo tipo
-- de diferença constante não explicada já visto no contrato 1437, R$
-- 29.302,40 -- os valores gravados usam a soma dos itens individuais,
-- mais confiável por bater com preço×quantidade em cada linha).
--
-- "Contrato Retirada da ATA (R$)" impresso (teto do contrato) é
-- R$ 501.090,20 nos dois boletins -- o script já preenche
-- `contratos.valor_contrato` com esse valor, só se o campo ainda estiver
-- vazio. Datas das duas medições deixadas em branco, como de costume --
-- os boletins não trazem a data de cada medição individual, só
-- Início/Término da obra como um todo.

begin;

do $$
begin
  if not exists (select 1 from public.contratos where numero = '1531') then
    raise exception 'Contrato de número 1531 não encontrado -- confira o número do contrato antes de rodar este script.';
  end if;
  if not exists (
    select 1 from public.contrato_itens
    where contrato_id = (select id from public.contratos where numero = '1531')
  ) then
    raise exception 'Contrato 1531 ainda não tem itens de orçamento cadastrados -- rode primeiro o script 20261127050000 (catálogo padrão da ATA, ele mesmo confere e cadastra em qualquer contrato ativo que ainda não tenha itens) antes deste.';
  end if;
end $$;

-- Preenche o valor do contrato (R$ 501.090,20) só se o campo ainda
-- estiver vazio.
update public.contratos
set valor_contrato = 501090.20
where numero = '1531' and valor_contrato is null;

-- Cria a Medição 01, se ainda não existir.
insert into public.medicoes (contrato_id, numero, data_inicio, data_fim, status, observacao)
select (select id from public.contratos where numero = '1531'), 1, null, null, 'fechada',
       'Importado do Boletim de Medição oficial da CASAN "Med_01 - 1531.pdf" (contrato EOC1531/2026 -- Agência Mundo Car, São José). Data não preenchida -- boletim não traz data específica da medição.'
where not exists (
  select 1 from public.medicoes m
  where m.contrato_id = (select id from public.contratos where numero = '1531') and m.numero = 1
);

-- Quantidade acumulada dos 8 itens com movimento na Medição 01.
insert into public.medicao_itens (medicao_id, contrato_item_id, quantidade_acumulada)
select m.id, ci.id, v.quantidade_acumulada
from (values
  (9,   0.0040),
  (489, 200.0000),
  (631, 1500.0000),
  (632, 3370.0000),
  (634, 600.0000),
  (642, 279.0000),
  (649, 400.0000),
  (809, 300.0000)
) as v(ordem, quantidade_acumulada)
join public.contrato_itens ci
  on ci.contrato_id = (select id from public.contratos where numero = '1531') and ci.ordem = v.ordem
join public.medicoes m
  on m.contrato_id = (select id from public.contratos where numero = '1531') and m.numero = 1
on conflict (medicao_id, contrato_item_id)
  do update set quantidade_acumulada = excluded.quantidade_acumulada, atualizado_em = now();

-- Cria a Medição 02, se ainda não existir.
insert into public.medicoes (contrato_id, numero, data_inicio, data_fim, status, observacao)
select (select id from public.contratos where numero = '1531'), 2, null, null, 'fechada',
       'Importado do Boletim de Medição oficial da CASAN "Boletim_Medicao_02 - EOC 1531 - Ag São José Mundo Car.pdf" (contrato EOC1531/2026 -- Agência Mundo Car, São José). Data não preenchida -- boletim não traz data específica da medição.'
where not exists (
  select 1 from public.medicoes m
  where m.contrato_id = (select id from public.contratos where numero = '1531') and m.numero = 2
);

-- Quantidade acumulada dos 43 itens com movimento ou carregados na
-- Medição 02 (os demais itens do catálogo ficam com a quantidade
-- acumulada da Medição 01, ou zero, herdada automaticamente pela tela
-- "Medição").
insert into public.medicao_itens (medicao_id, contrato_item_id, quantidade_acumulada)
select m.id, ci.id, v.quantidade_acumulada
from (values
  (9,   0.0041),
  (17,  360.0000),
  (50,  0.6000),
  (52,  2.8000),
  (53,  87.5490),
  (56,  0.1200),
  (62,  4.4097),
  (78,  8.0000),
  (79,  2.0000),
  (82,  4.0000),
  (97,  120.0000),
  (98,  40.0000),
  (103, 600.0000),
  (130, 60.0000),
  (228, 16.2000),
  (229, 16.2000),
  (447, 3.7500),
  (489, 460.0000),
  (490, 6.0000),
  (501, 0.1200),
  (505, 1.0000),
  (545, 1037.4000),
  (555, 3.4000),
  (562, 2.0000),
  (565, 2.2000),
  (631, 2000.0000),
  (632, 6270.0000),
  (633, 300.0000),
  (634, 1500.0000),
  (642, 279.0000),
  (645, 550.0000),
  (649, 400.0000),
  (655, 64.0000),
  (656, 6.0000),
  (657, 8.0000),
  (658, 28.0000),
  (659, 4.0000),
  (661, 2.0000),
  (663, 14.0000),
  (666, 2.0000),
  (669, 44.0000),
  (809, 300.0000),
  (821, 5.0000)
) as v(ordem, quantidade_acumulada)
join public.contrato_itens ci
  on ci.contrato_id = (select id from public.contratos where numero = '1531') and ci.ordem = v.ordem
join public.medicoes m
  on m.contrato_id = (select id from public.contratos where numero = '1531') and m.numero = 2
on conflict (medicao_id, contrato_item_id)
  do update set quantidade_acumulada = excluded.quantidade_acumulada, atualizado_em = now();

commit;
