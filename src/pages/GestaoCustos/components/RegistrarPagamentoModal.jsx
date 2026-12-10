import { formatarMoeda } from "../gestaoCustosHelpers";

// Modal genérico para registrar um pagamento/recebimento parcial (ou total)
// contra uma conta — usado tanto em Contas a Pagar quanto em Contas a
// Receber (props "tipoRotulo" muda só o texto). O valor já nasce preenchido
// com o saldo restante, para liquidar tudo de uma vez bastando confirmar.
export default function RegistrarPagamentoModal({ conta, tipoRotulo, valor, data, observacao, onAlterarValor, onAlterarData, onAlterarObservacao, onCancelar, onConfirmar, salvando, erro }) {
  const saldo = Math.max((Number(conta?.valor_total ?? conta?.valor) || 0) - (Number(conta?.valor_pago ?? conta?.valor_recebido) || 0), 0);
  return (
    <div className="gestao-custos-revisao-fundo" role="dialog" aria-modal="true" aria-label={"Registrar " + tipoRotulo}>
      <div className="gestao-custos-revisao gestao-custos-edicao">
        <h2>Registrar {tipoRotulo}</h2>
        <p className="gestao-custos-revisao-resumo">
          <strong>{conta?.descricao}</strong> — saldo em aberto: {formatarMoeda(saldo)}
        </p>
        <div className="gestao-custos-formulario gestao-custos-formulario-edicao">
          <label className="gestao-custos-campo">
            Valor {tipoRotulo === "recebimento" ? "recebido" : "pago"}
            <div className="gestao-custos-valor-campo">
              <span>R$</span>
              <input type="number" value={valor} onChange={(evento) => onAlterarValor(evento.target.value)} min="0.01" step="0.01" max={saldo > 0 ? saldo : undefined} disabled={salvando} autoFocus />
            </div>
          </label>
          <label className="gestao-custos-campo">
            Data
            <input type="date" value={data} onChange={(evento) => onAlterarData(evento.target.value)} disabled={salvando} />
          </label>
          <label className="gestao-custos-campo gestao-custos-campo-descricao">
            Observação
            <input type="text" value={observacao} onChange={(evento) => onAlterarObservacao(evento.target.value)} placeholder="Opcional" maxLength={160} disabled={salvando} />
          </label>
        </div>

        {erro && <p className="gestao-custos-erro" role="alert">{erro}</p>}

        <div className="gestao-custos-revisao-acoes">
          <button type="button" className="gestao-custos-linha-acao" onClick={onCancelar} disabled={salvando}>Cancelar</button>
          <button type="button" className="gestao-custos-adicionar" onClick={onConfirmar} disabled={salvando}>
            {salvando ? "Registrando..." : "Registrar " + tipoRotulo}
          </button>
        </div>
      </div>
    </div>
  );
}
