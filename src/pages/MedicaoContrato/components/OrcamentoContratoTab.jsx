import { formatarMoeda, formatarNumero } from "../medicaoContratoHelpers";

// Aba "Planilha ATA": itens do orçamento do contrato (cadastro, edição,
// remoção e listagem por seção), extraída de MedicaoContrato.jsx para
// reduzir o tamanho do arquivo principal. Mudança puramente de
// organização: o conteúdo JSX abaixo é o mesmo que já existia (mesma
// indentação original, para minimizar risco de erro de transcrição),
// apenas movido para um componente próprio que recebe todo o estado e
// os manipuladores necessários via props.
export default function OrcamentoContratoTab({
  termoBusca,
  setTermoBusca,
  carregandoItens,
  erroItens,
  itens,
  gruposAta,
  editandoItemId,
  edicaoItemForm,
  setEdicaoItemForm,
  salvarEdicaoItem,
  cancelarEdicaoItem,
  salvandoItem,
  iniciarEdicaoItem,
  removerItem,
  removendoItemId,
  totalOrcamento,
  secoesConhecidas,
  codigoItem,
  setCodigoItem,
  secaoItem,
  setSecaoItem,
  descricaoItem,
  setDescricaoItem,
  unidadeItem,
  setUnidadeItem,
  quantidadeItem,
  setQuantidadeItem,
  valorUnitarioItem,
  setValorUnitarioItem,
  adicionarItem,
  erroItemFormulario,
}) {
  return (
      <section className="medicao-contrato-cartao">
        <div className="medicao-contrato-itens-cabecalho">
          <h2>Itens do orçamento (planilha de preços)</h2>
          <input
            type="search"
            className="medicao-contrato-busca"
            value={termoBusca}
            onChange={(e) => setTermoBusca(e.target.value)}
            placeholder="🔎 Buscar por código ou descrição..."
            aria-label="Buscar item por código ou descrição"
          />
        </div>

        {carregandoItens ? (
          <div className="medicao-contrato-vazio">Carregando itens...</div>
        ) : erroItens ? (
          <div className="medicao-contrato-erro">{erroItens}</div>
        ) : (
          <>
            {itens.length > 0 && (
              <div className="medicao-contrato-tabela-wrap">
                <table className="medicao-contrato-tabela">
                  <thead>
                    <tr>
                      <th scope="col">Código</th>
                      <th scope="col">Descrição</th>
                      <th scope="col">Unidade</th>
                      <th scope="col">Qtd. contratada</th>
                      <th scope="col">Valor unitário</th>
                      <th scope="col">Valor total</th>
                      <th scope="col">
                        <span className="sr-only">Ações</span>
                      </th>
                    </tr>
                  </thead>
                  {gruposAta.map((grupo, indiceGrupo) => (
                    <tbody key={indiceGrupo}>
                      {grupo.linhasCabecalho.map((linha, indiceLinha) => (
                        <tr key={indiceLinha} className="medicao-contrato-secao-cabecalho">
                          <td colSpan="7" style={{ fontWeight: linha.negrito ? 700 : 400 }}>
                            {linha.texto}
                          </td>
                        </tr>
                      ))}
                      {grupo.itens.map((item) =>
                        editandoItemId === item.id ? (
                          <tr key={item.id} className="medicao-contrato-linha-edicao">
                            <td data-label="Código">
                              <input
                                type="text"
                                value={edicaoItemForm.codigo}
                                onChange={(e) => setEdicaoItemForm((atual) => ({ ...atual, codigo: e.target.value }))}
                                placeholder="Código"
                                maxLength={30}
                              />
                            </td>
                            <td data-label="Descrição">
                              <input
                                type="text"
                                className="medicao-contrato-campo-secao-edicao"
                                list="medicao-contrato-secoes-lista"
                                value={edicaoItemForm.secao}
                                onChange={(e) => setEdicaoItemForm((atual) => ({ ...atual, secao: e.target.value }))}
                                placeholder="Seção/categoria"
                                maxLength={120}
                              />
                              <input
                                type="text"
                                value={edicaoItemForm.descricao}
                                onChange={(e) => setEdicaoItemForm((atual) => ({ ...atual, descricao: e.target.value }))}
                                placeholder="Descrição"
                                maxLength={200}
                              />
                            </td>
                            <td data-label="Unidade">
                              <input
                                type="text"
                                value={edicaoItemForm.unidade}
                                onChange={(e) => setEdicaoItemForm((atual) => ({ ...atual, unidade: e.target.value }))}
                                maxLength={20}
                              />
                            </td>
                            <td data-label="Qtd. contratada">
                              <input
                                type="number"
                                min="0.0001"
                                step="0.0001"
                                value={edicaoItemForm.quantidade_contratada}
                                onChange={(e) => setEdicaoItemForm((atual) => ({ ...atual, quantidade_contratada: e.target.value }))}
                              />
                            </td>
                            <td data-label="Valor unitário">
                              <input
                                type="number"
                                min="0"
                                step="0.01"
                                value={edicaoItemForm.valor_unitario}
                                onChange={(e) => setEdicaoItemForm((atual) => ({ ...atual, valor_unitario: e.target.value }))}
                              />
                            </td>
                            <td data-label="Valor total" className="medicao-contrato-valor">
                              {formatarMoeda(Number(edicaoItemForm.quantidade_contratada || 0) * Number(edicaoItemForm.valor_unitario || 0))}
                            </td>
                            <td className="medicao-contrato-acoes-celula">
                              <button type="button" onClick={() => salvarEdicaoItem(item.id)} disabled={salvandoItem}>
                                Salvar
                              </button>
                              <button type="button" onClick={cancelarEdicaoItem} disabled={salvandoItem}>
                                Cancelar
                              </button>
                            </td>
                          </tr>
                        ) : (
                          <tr key={item.id}>
                            <td data-label="Código" className="medicao-contrato-codigo-celula">
                              {item.codigo || "—"}
                            </td>
                            <td data-label="Descrição">{item.descricao}</td>
                            <td data-label="Unidade">{item.unidade || "—"}</td>
                            <td data-label="Qtd. contratada" className="medicao-contrato-valor">
                              {formatarNumero(item.quantidade_contratada, 4)}
                            </td>
                            <td data-label="Valor unitário" className="medicao-contrato-valor">
                              {formatarMoeda(item.valor_unitario)}
                            </td>
                            <td data-label="Valor total" className="medicao-contrato-valor">
                              {formatarMoeda(Number(item.quantidade_contratada) * Number(item.valor_unitario))}
                            </td>
                            <td className="medicao-contrato-acoes-celula">
                              <button type="button" onClick={() => iniciarEdicaoItem(item)}>
                                Editar
                              </button>
                              <button type="button" onClick={() => removerItem(item)} disabled={removendoItemId === item.id}>
                                {removendoItemId === item.id ? "Removendo..." : "Remover"}
                              </button>
                            </td>
                          </tr>
                        )
                      )}
                      <tr className="medicao-contrato-secao-subtotal">
                        <td colSpan="5">
                          Subtotal
                {grupo.linhasCabecalho.length > 0
                  ? " — " + grupo.linhasCabecalho.map((linha) => linha.texto).join(" / ")
                  : ""}
                        </td>
                        <td className="medicao-contrato-valor">
                          <strong>{formatarMoeda(grupo.subtotal)}</strong>
                        </td>
                        <td></td>
                      </tr>
                    </tbody>
                  ))}
                  <tfoot>
                    <tr>
                      <td colSpan="5">Total do orçamento</td>
                      <td className="medicao-contrato-valor">
                        <strong>{formatarMoeda(totalOrcamento)}</strong>
                      </td>
                      <td></td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}

            {itens.length === 0 && <div className="medicao-contrato-vazio">Nenhum item cadastrado neste orçamento ainda.</div>}
            {itens.length > 0 && gruposAta.length === 0 && (
              <div className="medicao-contrato-vazio">Nenhum item encontrado para "{termoBusca}".</div>
            )}

            <datalist id="medicao-contrato-secoes-lista">
              {secoesConhecidas.map((nome) => (
                <option key={nome} value={nome} />
              ))}
            </datalist>

            <form className="medicao-contrato-form-item" onSubmit={adicionarItem}>
              <label className="medicao-contrato-campo">
                Código
                <input
                  type="text"
                  value={codigoItem}
                  onChange={(e) => setCodigoItem(e.target.value)}
                  placeholder="Ex.: 10102"
                  maxLength={30}
                />
              </label>
              <label className="medicao-contrato-campo">
                Seção
                <input
                  type="text"
                  list="medicao-contrato-secoes-lista"
                  value={secaoItem}
                  onChange={(e) => setSecaoItem(e.target.value)}
                  placeholder="Ex.: Canteiro de obras"
                  maxLength={120}
                />
              </label>
              <label className="medicao-contrato-campo medicao-contrato-campo-descricao">
                Descrição
                <input
                  type="text"
                  value={descricaoItem}
                  onChange={(e) => setDescricaoItem(e.target.value)}
                  placeholder="Ex.: Escavação manual"
                  maxLength={200}
                  required
                />
              </label>
              <label className="medicao-contrato-campo">
                Unidade
                <input
                  type="text"
                  value={unidadeItem}
                  onChange={(e) => setUnidadeItem(e.target.value)}
                  placeholder="un, m, m², kg..."
                  maxLength={20}
                />
              </label>
              <label className="medicao-contrato-campo">
                Quantidade contratada
                <input
                  type="number"
                  min="0.0001"
                  step="0.0001"
                  value={quantidadeItem}
                  onChange={(e) => setQuantidadeItem(e.target.value)}
                  required
                />
              </label>
              <label className="medicao-contrato-campo">
                Valor unitário
                <div className="medicao-contrato-valor-campo">
                  <span>R$</span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={valorUnitarioItem}
                    onChange={(e) => setValorUnitarioItem(e.target.value)}
                    required
                  />
                </div>
              </label>
              <button type="submit" className="medicao-contrato-adicionar" disabled={salvandoItem}>
                {salvandoItem ? "Adicionando..." : "+ Adicionar item"}
              </button>
            </form>
            {erroItemFormulario && <p className="medicao-contrato-erro-formulario">{erroItemFormulario}</p>}
          </>
        )}
      </section>
  );
}
