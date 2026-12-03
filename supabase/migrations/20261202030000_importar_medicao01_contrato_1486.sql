-- Importação da Medição 01 do contrato EOC 1486/2025 (CASAN -- obra em
-- Florianópolis, com várias ETEs: ETE Canasvieiras, ETE Lagoa da
-- Conceição, ETE Barra da Lagoa, ETE Portal do Ribeirão), a partir de 2
-- PDFs oficiais enviados pelo usuário em 02/12/2026: "Boletim 01 - ETE
-- Canasvieiras.pdf" e "Boletim 01 - ETE Portal do Ribeirão.pdf".
--
-- CORRIGE a versão anterior deste arquivo (mesmo nome, enviada mais cedo
-- no mesmo dia): aquela versão somava os dois boletins numa única Medição
-- 01. O usuário pediu para corrigir: "Na real é melhor deixar separado e
-- ter duas medição, um só que ao lado de medição 1 coloque o nome dela
-- Ete canasvieiras e ete portal do ribeirão" -- ou seja, DUAS medições
-- separadas (cada uma com seu próprio registro em `medicoes`), as duas
-- com numero = 1 (mesma numeração da CASAN), diferenciadas pelo novo
-- campo `nome` (migração 20261202025000_add_nome_medicoes.sql, que precisa
-- rodar ANTES desta). Cada medição leva só as quantidades do seu próprio
-- boletim, sem somar nada entre as duas -- inclusive o item 9
-- (Administração Local), que aparece nos dois boletins com uma parte do
-- custo cada: 0,0007 em Canasvieiras e 0,0003 em Portal do Ribeirão,
-- mantidos separados a pedido do usuário ("cada medição com o valor do
-- seu próprio boletim").
--
-- Usa o catálogo padrão de 822 itens da ATA (já cadastrado pelo script
-- 20261127050000 em todo contrato ativo) -- por isso este script só lança
-- as quantidades em medicao_itens, sem recriar contrato_itens. Zero
-- divergência de preço unitário em qualquer item, em nenhum dos dois
-- documentos.
--
-- Observação de extração (só para registro, não afeta o resultado): os
-- dois PDFs têm uma camada de caracteres "(" / ")" sobreposta às colunas
-- numéricas (provavelmente um artefato da exportação da planilha de
-- origem para PDF), que em vários casos gruda no próprio número extraído
-- (ex.: "521,78)"). Tratado na extração removendo essa camada antes de
-- interpretar os valores -- nenhum dado foi perdido ou alterado por causa
-- disso (conferido: os dois documentos bateram 822/822 itens casados com
-- o catálogo, 0 não identificado).
--
-- Quantidades calculadas como Custo Acumulado ÷ Preço Unitário (mesmo
-- processo padrão dos demais contratos CASAN). Conferência feita: a soma
-- dos itens de cada boletim bate com o seu próprio total de rodapé
-- "Contrato Retirada da ATA": R$ 18.968,51 calculado × R$ 18.968,50
-- impresso (Canasvieiras, diferença de R$ 0,01 -- arredondamento de
-- centavos, mesmo tipo de diferença residual já visto em outros contratos
-- CASAN deste projeto); R$ 10.000,00 calculado × R$ 10.000,00 impresso
-- (Portal do Ribeirão, exato).
--
-- Como é a primeira medição de cada uma das duas frentes, não há medição
-- anterior para comparar monotonicidade em nenhuma delas.
--
-- O "Contrato Retirada da ATA" impresso (teto do contrato) é R$
-- 506.000,00, idêntico nos dois documentos -- o script já preenche
-- `contratos.valor_contrato` com esse valor, só se o campo ainda estiver
-- vazio. Data da medição deixada em branco -- os boletins só trazem o
-- período total da obra (13/10/25 a 12/03/26), não a data desta medição
-- específica.

begin;

do $$
begin
  if not exists (select 1 from public.contratos where numero = '1486') then
    raise exception 'Contrato de número 1486 não encontrado -- confira o número do contrato antes de rodar este script.';
  end if;
  if not exists (
    select 1 from public.contrato_itens
    where contrato_id = (select id from public.contratos where numero = '1486')
  ) then
    raise exception 'Contrato 1486 ainda não tem itens de orçamento cadastrados -- rode primeiro o script 20261127050000 (catálogo padrão da ATA) antes deste.';
  end if;
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'medicoes' and column_name = 'nome'
  ) then
    raise exception 'A coluna medicoes.nome ainda não existe -- rode primeiro a migração 20261202025000_add_nome_medicoes.sql antes deste.';
  end if;
end $$;

-- Preenche o valor do contrato (R$ 506.000,00, idêntico nos dois
-- boletins) só se o campo ainda estiver vazio.
update public.contratos
set valor_contrato = 506000.00
where numero = '1486' and valor_contrato is null;

-- Remove a Medição 01 "combinada" que a versão anterior (já corrigida)
-- deste script pode ter criado sem nome, caso o usuário já tenha rodado a
-- versão antiga antes desta correção chegar. Se a versão antiga nunca foi
-- rodada, este bloco não encontra nada e não faz nada.
delete from public.medicao_itens
where medicao_id in (
  select id from public.medicoes
  where contrato_id = (select id from public.contratos where numero = '1486')
    and numero = 1
    and nome is null
);
delete from public.medicoes
where contrato_id = (select id from public.contratos where numero = '1486')
  and numero = 1
  and nome is null;

-- Cria as duas medições (Medição 01 -- ETE Canasvieiras e Medição 01 --
-- ETE Portal do Ribeirão), se ainda não existirem. Data deixada em branco
-- de propósito -- ver nota acima.
insert into public.medicoes (contrato_id, numero, nome, data_inicio, data_fim, status, observacao)
select (select id from public.contratos where numero = '1486'), 1, 'ETE Canasvieiras', null, null, 'fechada',
       'Importado do Boletim de Medição oficial da CASAN "Boletim 01 - ETE Canasvieiras.pdf" (contrato EOC 1486/2025 -- Florianópolis). Medição 01 desta frente/ETE, separada da Medição 01 da ETE Portal do Ribeirão (mesmo contrato, boletim próprio). Data não preenchida -- boletim não traz data específica da medição, só o período total da obra.'
where not exists (
  select 1 from public.medicoes m
  where m.contrato_id = (select id from public.contratos where numero = '1486') and m.numero = 1 and m.nome = 'ETE Canasvieiras'
);

insert into public.medicoes (contrato_id, numero, nome, data_inicio, data_fim, status, observacao)
select (select id from public.contratos where numero = '1486'), 1, 'ETE Portal do Ribeirão', null, null, 'fechada',
       'Importado do Boletim de Medição oficial da CASAN "Boletim 01 - ETE Portal do Ribeirão.pdf" (contrato EOC 1486/2025 -- Florianópolis). Medição 01 desta frente/ETE, separada da Medição 01 da ETE Canasvieiras (mesmo contrato, boletim próprio). Data não preenchida -- boletim não traz data específica da medição, só o período total da obra.'
where not exists (
  select 1 from public.medicoes m
  where m.contrato_id = (select id from public.contratos where numero = '1486') and m.numero = 1 and m.nome = 'ETE Portal do Ribeirão'
);

-- Quantidade acumulada de cada item, cada medição só com o que está no seu
-- próprio boletim (sem somar nada entre as duas).
insert into public.medicao_itens (medicao_id, contrato_item_id, quantidade_acumulada)
select m.id, ci.id, q.quantidade_acumulada
from (
  values
    ('ETE Canasvieiras', 9, 0.0007),
    ('ETE Canasvieiras', 76, 149.861),
    ('ETE Canasvieiras', 229, 2),
    ('ETE Canasvieiras', 424, 101.9),
    ('ETE Canasvieiras', 530, 45.34),
    ('ETE Portal do Ribeirão', 9, 0.0003),
    ('ETE Portal do Ribeirão', 131, 8),
    ('ETE Portal do Ribeirão', 167, 8.25)
) as q(nome_medicao, ordem, quantidade_acumulada)
join public.medicoes m
  on m.contrato_id = (select id from public.contratos where numero = '1486') and m.numero = 1 and m.nome = q.nome_medicao
join public.contrato_itens ci
  on ci.contrato_id = (select id from public.contratos where numero = '1486') and ci.ordem = q.ordem
on conflict (medicao_id, contrato_item_id)
  do update set quantidade_acumulada = excluded.quantidade_acumulada, atualizado_em = now();

commit;
