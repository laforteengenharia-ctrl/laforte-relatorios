-- A frente "Poço Edmundo I" (id 38, contrato 1529) tinha `drive_pasta_id`
-- apontando para a pasta RAIZ da frente ("Obras em andamento > Edmundo I",
-- que contém "Custo" e "Fotos" como subpastas irmãs) em vez de apontar
-- diretamente para a subpasta "Fotos", que é o nível esperado pelo sistema
-- (ver comentário em src/services/estruturaDrive.js).
--
-- Isso fazia o Apps Script (ação "imagem") procurar por uma subpasta
-- "Medição N" como filha direta da pasta raiz, não encontrar (pois
-- "Medição 03" está um nível abaixo, dentro de "Fotos") e devolver o erro
-- "A pasta da Medição 3 não foi encontrada." -- exatamente o erro visto
-- pela usuária ao gerar o Word da Medição 03 do contrato 1529.
--
-- Corrige para o ID real da subpasta "Fotos" desta frente, confirmado por
-- inspeção direta do Google Drive (contém "Medição 02 - Finalizado
-- 23-11-2026" e "Medição 03" como filhas diretas).
--
-- Auditoria: as outras 13 frentes com fotos na Medição 03 do contrato 1529
-- foram conferidas uma a uma e estão corretas (algumas -- Paulinho I/II/III/IV
-- e Areal -- também apontam para a pasta raiz da frente em vez de "Fotos",
-- mas nesses casos "Medição 02"/"Medição 03" existem como filhas diretas
-- dessa pasta raiz, então a busca funciona mesmo assim; não precisam de
-- correção).

begin;

do $$
begin
  if not exists (
    select 1 from public.frentes
    where id = 38 and drive_pasta_id = '1UQdlNFwoIjlvrE036BNmRh3F-zcJvqJU'
  ) then
    raise exception 'Estado inesperado: frente 38 (Poço Edmundo I) não está com o drive_pasta_id esperado antes da correção.';
  end if;
end $$;

update public.frentes
set drive_pasta_id = '1JGxtFL9nSv7T-jaujdfhcIHRIqcHRw8L'
where id = 38;

commit;
