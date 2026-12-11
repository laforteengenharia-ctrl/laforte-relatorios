import {
  formatarMoeda,
  formatarNumero,
  formatarPercentual,
  formatarPeriodo,
  rotuloMedicao,
} from "../medicaoContratoHelpers";
import MedicaoMemorial from "../MedicaoMemorial";

// Aba de uma medição específica (planilha de valor a cobrar + memorial de
// cálculo), extraída de MedicaoContrato.jsx para reduzir o tamanho do
// arquivo principal. Mudança puramente de organização: o conteúdo JSX
// abaixo é o mesmo que já existia (mesma indentação original, para
// minimizar risco de erro de transcrição), apenas movido para um
// componente próprio que recebe todo o estado e os manipuladores
// necessários via props.
export default function PlanilhaMedicaoTab({
  medicaoSelecionada,
  subAbaMedicao,
  setSubAbaMedicao,
  carregandoMedicoes,
  medicoes,
  abrirRelatorios,
  medicaoSelecionadaId,
  itens,
  contratoSelecionado,
  medicaoAnterior,
  termoBusca,
  setTermoBusca,
  exportarMedicaoPdf,
  exportarMedicaoExcel,
  exportandoMedicao,
  carregandoQuantidades,
  gruposMedicao,
  edicaoAtual,
  alterarQuantidade,
  edicaoPeriodo,
  alterarQuantidadePeriodo,
  totalAcumuladoAtual,
  totalMedicaoAtual,
  percentualAcumuladoGeral,
  erroSalvarQuantidades,
  sucessoSalvar,
  erroLancarReceber,
  salvarQuantidades,
  salvandoQuantidades,
  lancarEmContasReceber,
  lancandoReceber,
  medicoesLancadas,
}) {
  return (
      <section className="medicao-contrato-cartao">
        <h2>
          {medicaoSelecionada ? rotuloMedicao(medicaoSelecionada) : "Medição"}
          {subAbaMedicao === "planilha" ? " — valor a cobrar" : " — memorial de cálculo"}
        </h2>

        {carregandoMedicoes ? (
          <div className="medicao-contrato-vazio">Carregando medições...</div>
        ) : medicoes.length === 0 ? (
          <div className="medicao-contrato-vazio">
            Este contrato ainda não tem nenhuma medição cadastrada.
            {abrirRelatorios && (
              <>
                {" "}
                <button type="button" className="medicao-contrato-link-botao" onClick={abrirRelatorios}>
                  Cadastre uma em Relatórios fotográficos.
                </button>
              </>
            )}
          </div>
        ) : (
          <>
            <div className="medicao-contrato-subabas" role="tablist" aria-label="Medição">
              <button
                type="button"
                role="tab"
                aria-selected={subAbaMedicao === "planilha"}
                className={"medicao-contrato-subaba" + (subAbaMedicao === "planilha" ? " medicao-contrato-subaba-ativa" : "")}
                onClick={() => setSubAbaMedicao("planilha")}
              >
                📐 Planilha
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={subAbaMedicao === "memorial"}
                className={"medicao-contrato-subaba" + (subAbaMedicao === "memorial" ? " medicao-contrato-subaba-ativa" : "")}
                onClick={() => setSubAbaMedicao("memorial")}
              >
                📝 Memorial de cálculo
              </button>
            </div>

            {subAbaMedicao === "memorial" ? (
              <MedicaoMemorial
                key={medicaoSelecionadaId}
                medicaoId={Number(medicaoSelecionadaId)}
                medicaoLabel={medicaoSelecionada ? rotuloMedicao(medicaoSelecionada) : "esta medição"}
                medicaoNumero={medicaoSelecionada?.numero}
                contratoNumero={contratoSelecionado?.numero}
                contratoNome={contratoSelecionado?.nome}
                itensContrato={itens}
                edicaoAtual={edicaoAtual}
                alterarQuantidade={alterarQuantidade}
                irParaPlanilha={() => setSubAbaMedicao("planilha")}
              />
            ) : itens.length === 0 ? (
              <div className="medicao-contrato-vazio">
                Cadastre ao menos um item do orçamento acima antes de montar a planilha de medição.
              </div>
            ) : (
              <>
                <div className="medicao-contrato-info-medicao">
                  <span>{formatarPeriodo(medicaoSelecionada || {})}</span>
                  {medicaoAnterior && (
                    <span className="medicao-contrato-medicao-anterior">
                      Comparando com a {rotuloMedicao(medicaoAnterior)}
                    </span>
                  )}
                </div>

                <div className="medicao-contrato-itens-cabecalho">
                  <input
                    type="search"
                    className="medicao-contrato-busca"
                    value={termoBusca}
                    onChange={(e) => setTermoBusca(e.target.value)}
                    placeholder="🔎 Buscar por código ou descrição..."
                    aria-label="Buscar item por código ou descrição"
                  />
                  <div className="medicao-contrato-exportar-botoes">
                    <button type="button" className="medicao-contrato-exportar" onClick={exportarMedicaoPdf} disabled={exportandoMedicao}>
                      📄 Exportar PDF
                    </button>
                    <button type="button" className="medicao-contrato-exportar" onClick={exportarMedicaoExcel} disabled={exportandoMedicao}>
                      📊 Exportar Excel
                    </button>
                  </div>
                </div>

                {carregandoQuantidades ? (
                  <div className="medicao-contrato-vazio">Carregando valores já registrados...</div>
                ) : (
                  <>
                    <div className="medicao-contrato-tabela-wrap medicao-contrato-tabela-wrap-medicao">
                      <table className="medicao-contrato-tabela medicao-contrato-tabela-medicao">
                        <thead>
                          <tr>
                            <th scope="col">Código</th>
                            <th scope="col">Item</th>
                            <th scope="col">Realização no período</th>
                            <th scope="col">Qtd. acumulada</th>
                            <th scope="col">Qtd. contratada</th>
                            <th scope="col">% executado</th>
                            <th scope="col">Valor acumulado</th>
                            <th scope="col">Medição anterior</th>
                            <th scope="col">Valor desta medição</th>
                          </tr>
                        </thead>
                        {gruposMedicao.map((grupo, indiceGrupo) => (
                          <tbody key={indiceGrupo}>
                            {grupo.linhasCabecalho.map((linha, indiceLinha) => (
                              <tr key={indiceLinha} className="medicao-contrato-secao-cabecalho">
                                <td colSpan="9" style={{ fontWeight: linha.negrito ? 700 : 400 }}>
                                  {linha.texto}
                                </td>
                              </tr>
                            ))}
                            {grupo.calculos.map((calc) => (
                              <tr key={calc.item.id} className="medicao-contrato-linha-item">
                                <td data-label="Código" className="medicao-contrato-codigo-celula">
                                  {calc.item.codigo || "—"}
                                </td>
                                <td data-label="Item">
                                  {calc.item.descricao}
                                  <span className="medicao-contrato-unidade"> ({calc.item.unidade || "un"})</span>
                                </td>
                                <td data-label="Realização no período" className="medicao-contrato-celula-editavel">
                                  <input
                                    type="number"
                                    step="0.0001"
                                    className={calc.excedeContratado ? "medicao-contrato-input-alerta" : ""}
                                    value={edicaoPeriodo[calc.item.id] ?? ""}
                                    onChange={(e) => alterarQuantidadePeriodo(calc.item.id, e.target.value)}
                                    title={calc.excedeContratado ? "Quantidade acumulada acima da contratada" : undefined}
                                  />
                                </td>
                                <td data-label="Qtd. acumulada" className="medicao-contrato-valor">
                                  {formatarNumero(calc.acumuladaAtual, 4)}
                                </td>
                                <td data-label="Qtd. contratada" className="medicao-contrato-valor">
                                  {formatarNumero(calc.item.quantidade_contratada, 4)}
                                </td>
                                <td data-label="% executado" className="medicao-contrato-valor">
                                  {formatarPercentual(calc.percentualAtual)}
                                </td>
                                <td data-label="Valor acumulado" className="medicao-contrato-valor">
                                  {formatarMoeda(calc.valorAcumuladoAtual)}
                                </td>
                                <td data-label="Medição anterior" className="medicao-contrato-valor">
                                  {formatarMoeda(calc.valorAcumuladoAnterior)}
                                </td>
                                <td data-label="Valor desta medição" className="medicao-contrato-valor">
                                  <strong>{formatarMoeda(calc.valorNestaMedicao)}</strong>
                                </td>
                              </tr>
                            ))}
                            <tr className="medicao-contrato-secao-subtotal">
                              <td colSpan="6">
                                Subtotal
                {grupo.linhasCabecalho.length > 0
                  ? " — " + grupo.linhasCabecalho.map((linha) => linha.texto).join(" / ")
                  : ""}
                              </td>
                              <td className="medicao-contrato-valor">
                                <strong>{formatarMoeda(grupo.subtotalAcumulado)}</strong>
                              </td>
                              <td></td>
                              <td className="medicao-contrato-valor">
                                <strong>{formatarMoeda(grupo.subtotalMedicaoAtual)}</strong>
                              </td>
                            </tr>
                          </tbody>
                        ))}
                        <tfoot>
                          <tr>
                            <td colSpan="6">Total</td>
                            <td className="medicao-contrato-valor">
                              <strong>{formatarMoeda(totalAcumuladoAtual)}</strong>
                            </td>
                            <td></td>
                            <td className="medicao-contrato-valor">
                              <strong>{formatarMoeda(totalMedicaoAtual)}</strong>
                            </td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>

                    {gruposMedicao.length === 0 && (
                      <div className="medicao-contrato-vazio">Nenhum item encontrado para "{termoBusca}".</div>
                    )}

                    <div className="medicao-contrato-resumo-medicao">
                      <div className="medicao-contrato-resumo-card">
                        <span>Avanço físico acumulado do contrato</span>
                        <strong>{formatarPercentual(percentualAcumuladoGeral)}</strong>
                      </div>
                      <div className="medicao-contrato-resumo-card">
                        <span>Valor a cobrar nesta medição</span>
                        <strong>{formatarMoeda(totalMedicaoAtual)}</strong>
                      </div>
                    </div>

                    {erroSalvarQuantidades && <p className="medicao-contrato-erro-formulario">{erroSalvarQuantidades}</p>}
                    {sucessoSalvar && <p className="medicao-contrato-sucesso">Quantidades salvas.</p>}
                    {erroLancarReceber && <p className="medicao-contrato-erro-formulario">{erroLancarReceber}</p>}

                    <div className="medicao-contrato-acoes-medicao">
                      <button
                        type="button"
                        className="medicao-contrato-salvar"
                        onClick={salvarQuantidades}
                        disabled={salvandoQuantidades}
                      >
                        {salvandoQuantidades ? "Salvando..." : "💾 Salvar quantidades"}
                      </button>
                      <button
                        type="button"
                        className="medicao-contrato-lancar-receber"
                        onClick={lancarEmContasReceber}
                        disabled={lancandoReceber || !(totalMedicaoAtual > 0) || medicoesLancadas.has(String(medicaoSelecionadaId))}
                      >
                        {lancandoReceber
                          ? "Lançando..."
                          : medicoesLancadas.has(String(medicaoSelecionadaId))
                          ? "✓ Lançado em Contas a Receber"
                          : "🧾 Lançar em Contas a Receber"}
                      </button>
                    </div>
                  </>
                )}
              </>
            )}
          </>
        )}
      </section>
  );
}
