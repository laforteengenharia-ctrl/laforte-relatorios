-- Corrige dados "órfãos" deixados pela renumeração manual da medição
-- transferida do contrato encerrado Barra Velha 1452 para o contrato novo
-- 1549 (pedido do usuário em 08/12/2026).
--
-- O que aconteceu: a medição chegou em 1549 ainda numerada "08" (igual ao
-- contrato antigo, porque a transferência de frente entre contratos só move
-- a pasta do Drive e os lançamentos de custo -- não cria/renumera nada na
-- tabela "medicoes"). O usuário então excluiu essa "Medição 08" errada e
-- criou manualmente uma "Medição 01" nova em 1549. Só que
-- "medicao_itens"/"relatorio_fotos"/"medicao_frentes"/"foto_legendas" não
-- têm chave estrangeira para "medicoes" (o campo medicao_id é um bigint
-- solto), então o avanço físico/fotos/legendas já lançados continuaram
-- apontando para o ID da "Medição 08" excluída, em vez de migrar sozinhos
-- para a "Medição 01" nova -- por isso os custos ficaram "fora" dela.
--
-- Esta migração só mexe no contrato 1549 e só corrige se achar EXATAMENTE
-- UM id de medição "órfão" (sem linha correspondente em "medicoes") ligado
-- a esse contrato. Se achar mais de um (ou nenhum), ela avisa e não altera
-- nada, para não arriscar misturar dados de medições diferentes.

do $$
declare
  v_contrato_id bigint;
  v_medicao_destino_id bigint;
  v_orfaos bigint[];
  v_orfao_id bigint;
  v_linhas integer;
begin
  select id into v_contrato_id from public.contratos where numero = '1549';
  if v_contrato_id is null then
    raise notice 'Contrato 1549 não encontrado -- nada a fazer.';
    return;
  end if;

  select id into v_medicao_destino_id
  from public.medicoes
  where contrato_id = v_contrato_id and numero = 1;

  if v_medicao_destino_id is null then
    raise exception 'Não encontrei a "Medição 01" do contrato 1549 -- confira se ela já foi criada antes de rodar esta migração.';
  end if;

  select array_agg(distinct medicao_id) into v_orfaos
  from (
    select mi.medicao_id
    from public.medicao_itens mi
    join public.contrato_itens ci on ci.id = mi.contrato_item_id
    where ci.contrato_id = v_contrato_id
      and mi.medicao_id <> v_medicao_destino_id
      and not exists (select 1 from public.medicoes m where m.id = mi.medicao_id)

    union

    select rf.medicao_id
    from public.relatorio_fotos rf
    where to_regclass('public.relatorio_fotos') is not null
      and rf.contrato_id = v_contrato_id
      and rf.medicao_id <> v_medicao_destino_id
      and not exists (select 1 from public.medicoes m where m.id = rf.medicao_id)

    union

    select mf.medicao_id
    from public.medicao_frentes mf
    join public.frentes f on f.id = mf.frente_id
    where to_regclass('public.medicao_frentes') is not null
      and f.contrato_id = v_contrato_id
      and mf.medicao_id <> v_medicao_destino_id
      and not exists (select 1 from public.medicoes m where m.id = mf.medicao_id)

    union

    select fl.medicao_id
    from public.foto_legendas fl
    where to_regclass('public.foto_legendas') is not null
      and fl.contrato_id = v_contrato_id
      and fl.medicao_id <> v_medicao_destino_id
      and not exists (select 1 from public.medicoes m where m.id = fl.medicao_id)
  ) t
  where medicao_id is not null;

  if v_orfaos is null or array_length(v_orfaos, 1) = 0 then
    raise notice 'Nenhum dado órfão encontrado para o contrato 1549 -- nada para corrigir (ou já está certo, ou os lançamentos antigos nunca chegaram a ser salvos no banco, só no Drive/planilha).';
    return;
  end if;

  if array_length(v_orfaos, 1) > 1 then
    raise exception 'Encontrei % ids de medição órfãos diferentes para o contrato 1549 (%) -- confira manualmente antes de corrigir, para não misturar dados de medições diferentes.',
      array_length(v_orfaos, 1), v_orfaos;
  end if;

  v_orfao_id := v_orfaos[1];

  update public.medicao_itens mi
  set medicao_id = v_medicao_destino_id
  from public.contrato_itens ci
  where ci.id = mi.contrato_item_id
    and ci.contrato_id = v_contrato_id
    and mi.medicao_id = v_orfao_id;
  get diagnostics v_linhas = row_count;
  raise notice 'medicao_itens repontados: %', v_linhas;

  if to_regclass('public.relatorio_fotos') is not null then
    update public.relatorio_fotos
    set medicao_id = v_medicao_destino_id
    where contrato_id = v_contrato_id
      and medicao_id = v_orfao_id;
    get diagnostics v_linhas = row_count;
    raise notice 'relatorio_fotos repontados: %', v_linhas;
  end if;

  if to_regclass('public.medicao_frentes') is not null then
    update public.medicao_frentes mf
    set medicao_id = v_medicao_destino_id
    from public.frentes f
    where f.id = mf.frente_id
      and f.contrato_id = v_contrato_id
      and mf.medicao_id = v_orfao_id
      and not exists (
        select 1 from public.medicao_frentes mf2
        where mf2.medicao_id = v_medicao_destino_id and mf2.frente_id = mf.frente_id
      );
    get diagnostics v_linhas = row_count;
    raise notice 'medicao_frentes repontados: %', v_linhas;
  end if;

  if to_regclass('public.foto_legendas') is not null then
    update public.foto_legendas
    set medicao_id = v_medicao_destino_id
    where contrato_id = v_contrato_id
      and medicao_id = v_orfao_id;
    get diagnostics v_linhas = row_count;
    raise notice 'foto_legendas repontados: %', v_linhas;
  end if;

  raise notice 'Medição órfã % (contrato 1549) repontada para a Medição 01 (id %).', v_orfao_id, v_medicao_destino_id;
end $$;
