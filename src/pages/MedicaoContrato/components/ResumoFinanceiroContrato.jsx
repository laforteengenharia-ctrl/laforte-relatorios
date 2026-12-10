import { formatarMoeda, rotuloMedicao } from "../medicaoContratoHelpers";

// Resumo financeiro do contrato (valor do contrato editável, total usado,
// saldo livre, e o valor de cada medição já lançada), extraído de
// MedicaoContrato.jsx para reduzir o tamanho do arquivo principal. Mudança
// puramente de organização: o conteúdo JSX abaixo é o mesmo que já
// existia (mesma indentação original, para minimizar risco de erro de
// transcrição), apenas movido para um componente próprio que recebe todo
// o estado e os manipuladores necessários via props.
export default function ResumoFinanceiroContrato({
  carregandoValorContrato,
  editandoValorContrato,
  valorContratoInput,
  setValorContratoInput,
  salvarValorContrato,
  salvandoValorContrato,
  cancelarEdicaoValorContrato,
  iniciarEdicaoValorContrato,
  valorContrato,
  erroValorContrato,
  totalUsadoContrato,
  saldoLivreContrato,
  resumoMedicoes,
}) {
  return (
      <section className="medicao-contrato-cartao medicao-contrato-financeiro">
        <h2>Resumo financeiro do contrato</h2>

        <div className="medicao-contrato-financeiro-grid">
          <div className="medicao-contrato-financeiro-card medicao-contrato-financeiro-destaque">
            <span>Valor do contrato</span>
            {carregandoValorContrato ? (
              <strong>Carregando...</strong>
            ) : editandoValorContrato ? (
              <div className="medicao-contrato-financeiro-edicao">
                <div className="medicao-contrato-valor-campo">
                  <span>R$</span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    autoFocus
                    value={valorContratoInput}
                    onChange={(e) => setValorContratoInput(e.target.value)}
                  />
                </div>
                <div className="medicao-contrato-financeiro-edicao-botoes">
                  <button type="button" onClick={salvarValorContrato} disabled={salvandoValorContrato}>
                    {salvandoValorContrato ? "Salvando..." : "Salvar"}
                  </button>
                  <button type="button" onClick={cancelarEdicaoValorContrato} disabled={salvandoValorContrato}>
                    Cancelar
                  </button>
                </div>
              </div>
            ) : (
              <button type="button" className="medicao-contrato-financeiro-editavel" onClick={iniciarEdicaoValorContrato}>
                <strong>{valorContrato != null ? formatarMoeda(valorContrato) : "Não informado"}</strong>
                <span className="medicao-contrato-financeiro-editar-icone">✏️ editar</span>
              </button>
            )}
            {erroValorContrato && <p className="medicao-contrato-erro-formulario">{erroValorContrato}</p>}
          </div>

          <div className="medicao-contrato-financeiro-card">
            <span>Total usado (todas as medições)</span>
            <strong>{formatarMoeda(totalUsadoContrato)}</strong>
          </div>

          <div className="medicao-contrato-financeiro-card">
            <span>Saldo livre</span>
            <strong className={saldoLivreContrato != null && saldoLivreContrato < 0 ? "medicao-contrato-financeiro-negativo" : ""}>
              {saldoLivreContrato != null ? formatarMoeda(saldoLivreContrato) : "—"}
            </strong>
          </div>
        </div>

        {resumoMedicoes.length > 0 && (
          <div className="medicao-contrato-financeiro-medicoes">
            {resumoMedicoes.map(({ medicao, valor }) => (
              <div key={medicao.id} className="medicao-contrato-financeiro-medicao-item">
                <span>{rotuloMedicao(medicao)}</span>
                <strong>{formatarMoeda(valor)}</strong>
              </div>
            ))}
          </div>
        )}
      </section>
  );
}
