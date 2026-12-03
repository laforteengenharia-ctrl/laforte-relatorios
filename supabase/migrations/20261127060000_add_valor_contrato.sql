-- Valor total do contrato (ex.: "Contrato Retirada da ATA" do boletim de
-- medição da CASAN), usado no cabeçalho da aba "Medição" para mostrar
-- valor do contrato, total já usado (somatório das medições) e saldo livre
-- (a pedido do usuário: "Na parte de cima ter um cabeçalho Ex. valor
-- contrato. 2.000.000,00 medição 01 x valor, medição 02 x valor total
-- usado e saldo livre").
--
-- Fica em branco (null) por padrão — o próprio usuário preenche pela tela
-- de Medição de cada contrato. Para o contrato 1551 já sabemos o valor
-- exato (R$ 2.000.000,00, o "Contrato Retirada da ATA" do boletim oficial
-- de novembro/2026), então ele já entra preenchido.

alter table public.contratos
  add column if not exists valor_contrato numeric(14,2);

update public.contratos
  set valor_contrato = 2000000.00
  where numero = '1551' and valor_contrato is null;
