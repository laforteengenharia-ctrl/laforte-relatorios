import { CATEGORIAS_CUSTO_EMPRESA, formatarMoeda } from "../gestaoCustosHelpers";

// Modal de edição de UM lançamento já existente — reaproveita o mesmo visual
// das telas de revisão acima, mas sobre um único item (marcar como pago,
// corrigir fornecedor/NF, trocar categoria, anexar comprovante depois etc.).
export default function EdicaoLancamentoEmpresa({ campos, onAlterarCampo, onAnexar, processandoAnexo, onCancelar, onSalvar, salvando, erro }) {
  return (
    <div className="gestao-custos-revisao-fundo" role="dialog" aria-modal="true" aria-label="Editar lançamento">
      <div className="gestao-custos-revisao gestao-custos-edicao">
        <h2>Editar lançamento</h2>

        <div className="gestao-custos-formulario gestao-custos-formulario-edicao">
          <label className="gestao-custos-campo gestao-custos-campo-descricao">
            Descrição
            <input type="text" value={campos.descricao} onChange={(evento) => onAlterarCampo("descricao", evento.target.value)} maxLength={160} disabled={salvando} />
          </label>
          <label className="gestao-custos-campo">
            Categoria
            <select value={campos.categoria} onChange={(evento) => onAlterarCampo("categoria", evento.target.value)} disabled={salvando}>
              {CATEGORIAS_CUSTO_EMPRESA.map((opcao) => <option key={opcao} value={opcao}>{opcao}</option>)}
            </select>
          </label>
          <label className="gestao-custos-campo">
            Valor
            <div className="gestao-custos-valor-campo">
              <span>R$</span>
              <input type="number" value={campos.valor} onChange={(evento) => onAlterarCampo("valor", evento.target.value)} min="0.01" step="0.01" disabled={salvando} />
            </div>
          </label>
          <label className="gestao-custos-campo">
            Fornecedor
            <input type="text" value={campos.fornecedor} onChange={(evento) => onAlterarCampo("fornecedor", evento.target.value)} maxLength={120} disabled={salvando} />
          </label>
          <label className="gestao-custos-campo">
            Nº NF
            <input type="text" value={campos.numero_nf} onChange={(evento) => onAlterarCampo("numero_nf", evento.target.value)} maxLength={40} disabled={salvando} />
          </label>
          <label className="gestao-custos-campo">
            Data
            <input type="date" value={campos.data} onChange={(evento) => onAlterarCampo("data", evento.target.value)} disabled={salvando} />
          </label>
          <label className="gestao-custos-campo">
            Vencimento
            <input type="date" value={campos.data_vencimento} onChange={(evento) => onAlterarCampo("data_vencimento", evento.target.value)} disabled={salvando} />
          </label>
          <label className="gestao-custos-campo gestao-custos-campo-descricao">
            Observação
            <input type="text" value={campos.observacao} onChange={(evento) => onAlterarCampo("observacao", evento.target.value)} maxLength={160} disabled={salvando} />
          </label>
          <label className="gestao-custos-campo gestao-custos-campo-checkbox">
            <input type="checkbox" checked={campos.recorrente} onChange={(evento) => onAlterarCampo("recorrente", evento.target.checked)} disabled={salvando} />
            Despesa recorrente
          </label>
          {campos.recorrente && (
            <label className="gestao-custos-campo">
              Frequência
              <select value={campos.frequencia_recorrencia} onChange={(evento) => onAlterarCampo("frequencia_recorrencia", evento.target.value)} disabled={salvando}>
                <option value="mensal">Mensal</option>
                <option value="anual">Anual</option>
              </select>
            </label>
          )}
        </div>

        {typeof campos.valor_pago === "number" && (
          <p className="gestao-custos-info">
            Pago até agora: <strong>{formatarMoeda(campos.valor_pago)}</strong> de {formatarMoeda(Number(campos.valor) || 0)}
            {" "}(saldo {formatarMoeda(Math.max((Number(campos.valor) || 0) - campos.valor_pago, 0))}).
            Use "Registrar pagamento" na lista para lançar pagamentos — este formulário só corrige os dados da conta.
          </p>
        )}

        <label className="gestao-custos-xml-botao gestao-custos-anexo-botao">
          {processandoAnexo ? "Lendo arquivo..." : "📎 Anexar/trocar comprovante"}
          <input type="file" accept="image/*,application/pdf" onChange={onAnexar} disabled={processandoAnexo || salvando} hidden />
        </label>

        {erro && <p className="gestao-custos-erro" role="alert">{erro}</p>}

        <div className="gestao-custos-revisao-acoes">
          <button type="button" className="gestao-custos-linha-acao" onClick={onCancelar} disabled={salvando}>Cancelar</button>
          <button type="button" className="gestao-custos-adicionar" onClick={onSalvar} disabled={salvando}>
            {salvando ? "Salvando..." : "Salvar alterações"}
          </button>
        </div>
      </div>
    </div>
  );
}
