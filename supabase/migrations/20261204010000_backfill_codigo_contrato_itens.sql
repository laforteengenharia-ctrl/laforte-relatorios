-- Corrige itens de contratos que foram cadastrados ANTES de existir a
-- coluna `codigo` (migração 20261204000000): nesses itens o código ficou
-- "preso" dentro do texto da descrição, no formato "[10102] NOME DO
-- SERVIÇO" (ver 20261127050000_importar_catalogo_casan_todos_contratos.sql,
-- que já vinha assim do catálogo oficial da CASAN).
--
-- Isso fazia a coluna "Código" da planilha exportada mostrar um texto tipo
-- "[10102] B..." em vez do código isolado — percebido pelo usuário em
-- 04/12/2026 ao comparar a planilha exportada com o boletim oficial da
-- CASAN ("Planilha_Casan.xls"): "A planilha exportada não está igual a da
-- casan, tem que ser exatamente igual."
--
-- Aqui, para todo item que ainda não tem `codigo` preenchido mas tem esse
-- prefixo em colchetes na descrição, extrai o código e limpa a descrição.
update public.contrato_itens
set
  codigo = trim(substring(descricao from '^\[(.*?)\]')),
  descricao = trim(regexp_replace(descricao, '^\[.*?\]\s*', ''))
where codigo is null
  and descricao ~ '^\[.*?\]\s*';
