-- Adiciona um nome/rótulo opcional a cada medição, para contratos em que a
-- CASAN mede mais de uma frente/ETE em paralelo sob o mesmo número de
-- medição (ex.: contrato 1486, Florianópolis -- Medição 01 tem um boletim
-- para a ETE Canasvieiras e outro para a ETE Portal do Ribeirão, ambos
-- "Medição 01"). Sem um nome, essas duas medições ficariam indistinguíveis
-- na aba "Medição" da tela do contrato. Pedido do usuário (02/12/2026):
-- "é melhor deixar separado e ter duas medição, um só que ao lado de
-- medição 1 coloque o nome dela Ete canasvieiras e ete portal do
-- ribeirão".
--
-- Em branco (nulo) para o uso normal do resto do sistema -- só contratos
-- com frentes medidas em paralelo precisam preencher este campo.

begin;

alter table public.medicoes
  add column if not exists nome text;

comment on column public.medicoes.nome is
  'Rótulo opcional da medição (ex.: nome da frente/ETE), mostrado ao lado do número da medição na aba Medição quando o contrato tem mais de uma medição com o mesmo número (frentes medidas em paralelo pela CASAN). Nulo no uso normal (uma sequência só por contrato).';

-- Se existir alguma restrição de unicidade que trave (contrato_id, numero)
-- sozinho, ela impediria duas medições com o mesmo número diferenciadas só
-- pelo nome -- troca por uma que também considera o nome (tratando nome
-- nulo como '', para manter travado o caso de hoje: duas medições "sem
-- nome" com o mesmo número continuam proibidas).
--
-- NOTA: a primeira versão deste script comparava
-- "tc.constraint_type = 'unique'" (minúsculo), mas o Postgres grava esse
-- campo como 'UNIQUE' (maiúsculo) em information_schema.table_constraints
-- -- a comparação nunca batia, então o laço abaixo rodava sem achar nada e
-- sem avisar (não dava erro, só não removia a restrição antiga). Foi isso
-- que causou o erro "duplicate key value violates unique constraint
-- medicoes_numero_unico_por_contrato" ao tentar importar as duas medições
-- do contrato 1486 -- corrigido aqui com upper(), e com um aviso explícito
-- caso não encontre nenhuma restrição (para não repetir uma falha muda
-- como essa).
do $$
declare
  constraint_rec record;
  total_removidas integer := 0;
begin
  for constraint_rec in
    select tc.constraint_name
    from information_schema.table_constraints tc
    where tc.table_schema = 'public'
      and tc.table_name = 'medicoes'
      and upper(tc.constraint_type) = 'UNIQUE'
      and exists (
        select 1 from information_schema.key_column_usage kcu
        where kcu.constraint_name = tc.constraint_name and kcu.table_schema = tc.table_schema and kcu.column_name = 'contrato_id'
      )
      and exists (
        select 1 from information_schema.key_column_usage kcu
        where kcu.constraint_name = tc.constraint_name and kcu.table_schema = tc.table_schema and kcu.column_name = 'numero'
      )
      and not exists (
        select 1 from information_schema.key_column_usage kcu
        where kcu.constraint_name = tc.constraint_name and kcu.table_schema = tc.table_schema and kcu.column_name = 'nome'
      )
  loop
    execute format('alter table public.medicoes drop constraint %I', constraint_rec.constraint_name);
    raise notice 'Removida a restrição de unicidade % (contrato_id, numero) da tabela medicoes -- substituída por uma que também considera o nome.', constraint_rec.constraint_name;
    total_removidas := total_removidas + 1;
  end loop;

  if total_removidas = 0 then
    raise notice 'Nenhuma restrição de unicidade (contrato_id, numero) encontrada em medicoes para remover -- ou já não existe nenhuma, ou o nome dela não bateu com a busca (confira manualmente com \d medicoes se depois disso ainda der erro de chave duplicada ao importar).';
  end if;
end $$;

create unique index if not exists medicoes_contrato_numero_nome_unique
  on public.medicoes (contrato_id, numero, coalesce(nome, ''));

commit;
