-- Importação dos Boletins de Medição do contrato EOC 1404/2024 (CASAN --
-- obra de reparo e reforço estrutural, impermeabilização e readequação de
-- estrutura para recuperação de UASB's -- ETE Canasvieiras, Florianópolis)
-- para a aba "Medição" do contrato, a partir dos 9 PDFs enviados pelo
-- usuário em 01/12/2026: Medições 01, 03, 04, 05, 06, 07, 08, 09 e 10.
--
-- Diferente dos contratos 1551 e 1529 (que usam o catálogo padrão da ATA
-- da CASAN, com 822 itens), o contrato 1404 tem orçamento PRÓPRIO com só
-- 2 itens -- confirmado porque a soma dos dois ("Previsto x Custo") bate
-- exatamente com o valor total de cada boletim, R$ 3.730.000,00:
--   1) SERV. MONTAGEM CANTEIRO SERVICOS -- un -- R$ 139.197,33
--   2) OBRA CIVIL FORNECIMENTO MATERIAIS -- gb -- R$ 3.590.802,67
--
-- Por isso este script APAGA qualquer item de orçamento já cadastrado
-- neste contrato antes de cadastrar os 2 itens corretos -- isso cobre o
-- caso do script de 27/11/2026 (20261127050000) ter cadastrado por engano
-- o catálogo genérico da ATA aqui, se o contrato 1404 estava com
-- status 'ativo' e sem itens naquela época (apagar contrato_itens apaga em
-- cascata qualquer medicao_itens que apontava para eles).
--
-- Cada boletim traz a quantidade ACUMULADA (coluna "Atual") de cada item
-- até aquela medição -- é isso que este script grava, não o valor só do
-- período (o app calcula o valor do período como a diferença entre a
-- medição e a anterior já registrada). Conferência feita antes de gerar
-- o script: em TODOS os 9 boletins, quantidade acumulada × preço unitário
-- bate exatamente com a coluna "Custo Acumulado" impressa no próprio
-- documento, e a soma dos dois itens bate com os totais de rodapé de cada
-- boletim (período e acumulado) -- nenhuma inconsistência encontrada.
--
-- IMPORTANTE -- Medição 02 NÃO está neste script: o usuário não enviou
-- o boletim dela (a numeração pula de 01 direto para 03). A coluna
-- "Anterior" de cada boletim, em tese, permitiria reconstruir o acumulado
-- da Medição 02 a partir do que a Medição 03 mostra -- mas essa coluna se
-- mostrou inconsistente nos próprios boletins recebidos (ex.: o boletim
-- da Medição 04 mostra "anterior" 0,06, quando deveria repetir o "atual"
-- 0,660 da Medição 03; o boletim da 10 mostra "anterior" 0,032, quando
-- deveria repetir o "atual" 0,517 da 09) -- não é uma fonte confiável.
-- Por isso a Medição 02 não foi criada aqui. Efeito prático: como a
-- Medição 03 vai calcular seu valor, na tela, como a diferença entre o
-- acumulado dela e o acumulado da Medição 01 (a mais recente realmente
-- registrada), o valor exibido para a Medição 03 vai incluir também o que
-- foi medido no período da Medição 02 (o boletim da 03 informa R$
-- 223.800,00 de valor só do período dela; a tela vai mostrar um valor
-- maior que esse para a Medição 03). Os valores ACUMULADOS totais
-- continuam corretos a partir da Medição 03 em diante -- a diferença
-- aparece só na quebra por medição individual. Se o usuário tiver o
-- boletim da Medição 02, é só enviar para eu completar isso certinho.
--
-- Este script também cria as 9 medições no banco (contrato 1404, números
-- 1, 3-10), caso ainda não existam -- diferente dos scripts de 1551/1529,
-- que exigiam que a medição já tivesse sido criada pela tela "Relatórios
-- fotográficos". As medições criadas aqui NÃO ficam vinculadas a nenhuma
-- "frente" (isso só é possível pela tela, que pede a seleção de frentes).
-- Elas funcionam normalmente na aba financeira "Medição" do contrato; se
-- o usuário quiser também anexar fotos a esses períodos, basta abrir cada
-- uma em "Relatórios fotográficos" → Editar e selecionar a(s) frente(s).

begin;

do $$
begin
  if not exists (select 1 from public.contratos where numero = '1404') then
    raise exception 'Contrato de número 1404 não encontrado -- confira o número do contrato antes de rodar este script.';
  end if;
end $$;

-- Remove qualquer item de orçamento já cadastrado neste contrato (cobre o
-- caso do catálogo genérico da ATA ter sido aplicado por engano) antes de
-- cadastrar os 2 itens reais deste contrato.
delete from public.contrato_itens
where contrato_id = (select id from public.contratos where numero = '1404');

insert into public.contrato_itens (contrato_id, ordem, descricao, unidade, quantidade_contratada, valor_unitario)
values
  ((select id from public.contratos where numero = '1404'), 1, 'SERV. MONTAGEM CANTEIRO SERVICOS', 'un', 1.0000, 139197.33),
  ((select id from public.contratos where numero = '1404'), 2, 'OBRA CIVIL FORNECIMENTO MATERIAIS', 'gb', 1.0000, 3590802.67);

-- Cria as medições que ainda não existirem (não duplica se o usuário já
-- tiver criado alguma delas manualmente pela tela).
insert into public.medicoes (contrato_id, numero, data_inicio, data_fim, status, observacao)
select (select id from public.contratos where numero = '1404'), mb.numero, mb.data_inicio, mb.data_fim, 'fechada',
       'Importado do Boletim de Medição oficial da CASAN (contrato EOC 1404/2024).'
from (
  values
    (1, date '2025-05-01', date '2025-05-31'),
    (3, date '2025-07-01', date '2025-07-31'),
    (4, date '2025-08-01', date '2025-08-31'),
    (5, date '2025-09-01', date '2025-09-30'),
    (6, date '2025-10-01', date '2025-10-31'),
    (7, date '2025-11-01', date '2025-11-30'),
    (8, date '2025-12-01', date '2025-12-31'),
    (9, date '2026-01-01', date '2026-01-31'),
    (10, date '2026-05-01', date '2026-05-31')
) as mb(numero, data_inicio, data_fim)
where not exists (
  select 1 from public.medicoes m
  where m.contrato_id = (select id from public.contratos where numero = '1404') and m.numero = mb.numero
);

-- Quantidade acumulada ("Atual") de cada item em cada medição, conforme
-- os boletins recebidos.
insert into public.medicao_itens (medicao_id, contrato_item_id, quantidade_acumulada)
select m.id, ci.id, q.quantidade_acumulada
from (
  values
    (1, 1, 0.5000), (1, 2, 0.0280),
    (3, 1, 0.6600), (3, 2, 0.1400),
    (4, 1, 0.7400), (4, 2, 0.2230),
    (5, 1, 0.7900), (5, 2, 0.2770),
    (6, 1, 0.8400), (6, 2, 0.4000),
    (7, 1, 0.9000), (7, 2, 0.4400),
    (8, 1, 0.9100), (8, 2, 0.4850),
    (9, 1, 0.9200), (9, 2, 0.5170),
    (10, 1, 0.9250), (10, 2, 0.5420)
) as q(numero_medicao, ordem, quantidade_acumulada)
join public.medicoes m
  on m.contrato_id = (select id from public.contratos where numero = '1404') and m.numero = q.numero_medicao
join public.contrato_itens ci
  on ci.contrato_id = (select id from public.contratos where numero = '1404') and ci.ordem = q.ordem
on conflict (medicao_id, contrato_item_id)
  do update set quantidade_acumulada = excluded.quantidade_acumulada, atualizado_em = now();

-- Preenche o valor do contrato (usado no resumo financeiro da tela
-- Medição) só se ainda não tiver sido preenchido manualmente.
update public.contratos
set valor_contrato = 3730000.00
where numero = '1404' and valor_contrato is null;

commit;
