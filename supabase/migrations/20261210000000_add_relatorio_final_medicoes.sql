-- Suporte ao "Relatório Fotográfico Final" do contrato (consolidando todas
-- as medições num único documento, com descritivo dos serviços executados
-- por medição) — pedido do usuário em 10/12/2026, a partir de um modelo de
-- relatório final que ele já produz manualmente para a CASAN.
--
-- Duas colunas novas e nullable em `medicoes`, sem valor padrão: não mudam
-- nada em nenhuma tela existente, só guardam o rascunho (gerado por IA e
-- depois revisado/editado pelo usuário) que entra no relatório final:
--   - relatorio_final_titulo: frase curta descrevendo o serviço da medição
--     (ex.: "Estação elevatória e roçada de talude"), usada na faixa colorida
--     da galeria de fotos e na coluna "Serviços" do quadro-resumo.
--   - relatorio_final_descritivo: parágrafo mais longo, usado na seção
--     "Descritivo dos serviços executados" (uma subseção por medição).
ALTER TABLE medicoes
  ADD COLUMN IF NOT EXISTS relatorio_final_titulo text,
  ADD COLUMN IF NOT EXISTS relatorio_final_descritivo text;
