import { CATEGORIAS_CUSTO_EMPRESA, formatarMoeda } from "../gestaoCustosHelpers";

// Tela de revisão das despesas recorrentes pendentes de geração neste mês —
// mesmo padrão da revisão de XML acima, mas cada item já nasce ligado à
// despesa recorrente original (recorrencia_origem_id / grupoId).
export default function RevisaoRecorrenciasEmpresa({ itens, onAlterarItem, onRemoverItem, onCancelar, onConfirmar, salvando, progresso, erro }) {
  const total = itens.reduce((soma, item) => soma + (Number(item.valor) || 0), 0);

  return (
    <div className="gestao-custos-revisao-fundo" role="dialog" aria-modal="true" aria-label="Gerar despesas recorrentes">
      <div className="gestao-custos-revisao">
        <h2>Gerar despesas recorrentes</h2>
        <p className="gestao-custos-revisao-resumo">
          Estas despesas estão marcadas como recorrentes e já venceram ou vencem este mês. Confira e ajuste antes de lançar — cada linha vira um novo lançamento.
        </p>

        <div className="gestao-custos-tabela-wrap">
          <table className="gestao-custos-tabela">
            <thead>
              <tr>
                <th scope="col">Descrição</th>
                <th scope="col">Categoria</th>
                <th scope="col">Fornecedor</th>
                <th scope="col">Valor</th>
                <th scope="col">Data</th>
                <th scope="col">Vencimento</th>
                <th scope="col"><span className="sr-only">Ação</span></th>
              </tr>
            </thead>
            <tbody>
              {itens.map((item) => (
                <tr key={item.id}>
                  <td data-label="Descrição">
                    <input type="text" value={item.descricao} onChange={(evento) => onAlterarItem(item.id, { descricao: evento.target.value })} maxLength={160} disabled={salvando} />
                  </td>
                  <td data-label="Categoria">
                    <select value={item.categoria} onChange={(evento) => onAlterarItem(item.id, { categoria: evento.target.value })} disabled={salvando}>
                      {CATEGORIAS_CUSTO_EMPRESA.map((opcao) => <option key={opcao} value={opcao}>{opcao}</option>)}
                    </select>
                  </td>
                  <td data-label="Fornecedor">
                    <input type="text" value={item.fornecedor} onChange={(evento) => onAlterarItem(item.id, { fornecedor: evento.target.value })} maxLength={120} disabled={salvando} />
                  </td>
                  <td data-label="Valor">
                    <input type="number" value={item.valor} onChange={(evento) => onAlterarItem(item.id, { valor: evento.target.value })} min="0.01" step="0.01" disabled={salvando} />
                  </td>
                  <td data-label="Data">
                    <input type="date" value={item.data} onChange={(evento) => onAlterarItem(item.id, { data: evento.target.value })} disabled={salvando} />
                  </td>
                  <td data-label="Vencimento">
                    <input type="date" value={item.data_vencimento} onChange={(evento) => onAlterarItem(item.id, { data_vencimento: evento.target.value })} disabled={salvando} />
                  </td>
                  <td data-label="Ação" className="gestao-custos-acao-celula">
                    <button type="button" className="gestao-custos-remover" onClick={() => onRemoverItem(item.id)} disabled={salvando} aria-label={"Remover " + item.descricao}>Remover</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {!itens.length && <p className="gestao-custos-info">Todos os itens foram removidos.</p>}

        <p className="gestao-custos-revisao-total">Total a lançar: <strong>{formatarMoeda(total)}</strong> ({itens.length} {itens.length === 1 ? "item" : "itens"})</p>

        {erro && <p className="gestao-custos-erro" role="alert">{erro}</p>}
        {salvando && progresso && <p className="gestao-custos-info">{progresso}</p>}

        <div className="gestao-custos-revisao-acoes">
          <button type="button" className="gestao-custos-linha-acao" onClick={onCancelar} disabled={salvando}>Cancelar</button>
          <button type="button" className="gestao-custos-adicionar" onClick={onConfirmar} disabled={salvando || !itens.length}>
            {salvando ? "Lançando..." : "Confirmar e lançar " + itens.length + (itens.length === 1 ? " item" : " itens")}
          </button>
        </div>
      </div>
    </div>
  );
}
