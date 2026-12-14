-- Corrige um esquecimento da migração anterior (20261214020000): as duas
-- Medições 01 retroativas criadas para o contrato 1492 (Major Gercino,
-- medicao_id 106, e Botuverá, medicao_id 107) foram inseridas só com
-- `contrato_id`, sem nenhum vínculo em `medicao_frentes` -- diferente de
-- toda medição normal do sistema, que é sempre ligada a pelo menos uma
-- frente (é a frente que guarda o `drive_pasta_id` usado pela tela de
-- Fotos/relatório). Sem esse vínculo a Medição 01 ficava "invisível" para
-- a tela de Fotos desses dois contratos.
--
-- Vincula cada Medição 01 nova à mesma frente já usada pela Medição 03
-- (id 103 -> frente 87 "Botuvera", dentro do contrato 30/Major; id 102 ->
-- frente 86 "Botuvera", dentro do contrato 33/Botuverá) -- já aplicado
-- direto via SQL antes desta migração, documentado aqui para manter o
-- histórico. Observação: as duas frentes (86 e 87), embora pertençam a
-- contratos diferentes, apontam para o MESMO drive_pasta_id -- não foi
-- mexido, só documentado (não foi criado por este script).

begin;

insert into public.medicao_frentes (medicao_id, frente_id)
select 106, 87
where not exists (select 1 from public.medicao_frentes where medicao_id = 106 and frente_id = 87);

insert into public.medicao_frentes (medicao_id, frente_id)
select 107, 86
where not exists (select 1 from public.medicao_frentes where medicao_id = 107 and frente_id = 86);

commit;
