import { formatarData, formatarMoeda } from "../gestaoCustosHelpers";

// Linha expansível com o histórico de pagamentos/recebimentos de uma conta —
// cada entrada pode ser removida individualmente (ex.: lançamento por engano).
export default function HistoricoPagamentos({ pagamentos, tipoRotulo, onRemover, removendoId }) {
  if (!pagamentos.length) {
    return <p className="gestao-custos-info">Nenhum {tipoRotulo} registrado ainda.</p>;
  }
  return (
    <ul className="gestao-custos-historico-pagamentos">
      {pagamentos.map((pagamento) => (
        <li key={pagamento.id}>
          <span>{formatarData(pagamento.data)} — <strong>{formatarMoeda(pagamento.valor)}</strong>{pagamento.observacao ? " · " + pagamento.observacao : ""}</span>
          {!String(pagamento.id).startsWith("legado-") && (
            <button
              type="button"
              className="gestao-custos-remover"
              onClick={() => onRemover(pagamento.id)}
              disabled={removendoId === pagamento.id}
              aria-label={"Remover este " + tipoRotulo}
            >
              Remover
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}
