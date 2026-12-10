import { formatarMoeda } from "../frentesHelpers";

// Card de uma Frente/Obra na listagem (ações de abrir, editar, mover,
// finalizar/reabrir, arquivar/reativar, excluir, e o painel de
// transferência parcial para outro contrato), extraído de Frentes.jsx
// para reduzir o tamanho do arquivo principal. Mudança puramente de
// organização: o conteúdo JSX abaixo é o mesmo que já existia (mesma
// indentação original, para minimizar risco de erro de transcrição),
// apenas movido para um componente próprio que recebe todo o estado e
// os manipuladores necessários via props. O "key={frente.id}" que
// existia no card foi removido daqui (key não é uma prop normal; ela
// continua aplicada no site de chamada, em Frentes.jsx, no
// <FrenteCard key={frente.id} .../> dentro do .map()).
export default function FrenteCard({
  frente,
  contratos,
  contratoSelecionado,
  frentesOrdenaveis,
  transferindoId,
  novoContratoId,
  setNovoContratoId,
  carregandoOpcoesTransferencia,
  erroOpcoesTransferencia,
  periodosTransferencia,
  periodosFotosSelecionados,
  setPeriodosFotosSelecionados,
  periodosCustoDisponiveis,
  periodosCustosSelecionados,
  setPeriodosCustosSelecionados,
  categoriasTransferenciaDisponiveis,
  categoriasCustosSelecionadas,
  setCategoriasCustosSelecionadas,
  lancamentosTransferencia,
  totalCustoSelecionado,
  totalCustoFrenteOrigem,
  lancamentosParaTransferir,
  baseRenumeracao,
  setBaseRenumeracao,
  sugestaoBaseRenumeracao,
  numerosMedicaoEnvolvidos,
  progressoTransferencia,
  transferindo,
  salvando,
  alterandoStatus,
  alterandoSituacao,
  abrirObra,
  moverFrente,
  iniciarEdicao,
  alterarSituacaoFrente,
  alterarStatusFrente,
  excluirFrente,
  iniciarTransferencia,
  cancelarTransferencia,
  confirmarTransferenciaParcial,
  alternarNoConjunto,
  numeroRenumerado,
}) {
                const arquivada =
                  frente.status ===
                  "arquivado";

                const finalizada =
                  frente.situacao ===
                  "finalizada";

                const emAndamento =
                  !finalizada;

                const listaOrdenada = [
                  ...frentesOrdenaveis,
                ].sort(
                  (a, b) =>
                    Number(
                      a.ordem || 0
                    ) -
                    Number(
                      b.ordem || 0
                    )
                );

                const indiceAtiva =
                  listaOrdenada.findIndex(
                    (item) =>
                      item.id ===
                      frente.id
                  );

                return (
                  <div
                    className={`frente-card ${
                      arquivada
                        ? "frente-card-arquivada"
                        : ""
                    } ${
                      finalizada
                        ? "frente-card-finalizada"
                        : ""
                    }`}
                  >

                    <div className="frente-info">

                      <div className="frente-cabecalho">

                        <span>
                          {arquivada
                            ? "Frente / Obra arquivada"
                            : finalizada
                              ? "Obra finalizada"
                              : `Frente / Obra ${frente.ordem}`}
                        </span>

                        {!arquivada && (
                          <span
                            className={
                              finalizada
                                ? "frente-badge-finalizada"
                                : "frente-badge-andamento"
                            }
                          >
                            {finalizada
                              ? "Finalizada"
                              : "Em andamento"}
                          </span>
                        )}

                      </div>

                      <h3>
                        {frente.nome}
                      </h3>

                    </div>

                    <div className="frente-acoes">

                      {/* =================================================
                          ABRIR OBRA
                          ESTE BOTÃO FICA SEMPRE VISÍVEL PARA
                          OBRAS NÃO ARQUIVADAS.
                      ================================================= */}

                      {!arquivada && (
                        <button
                          type="button"
                          className="frente-abrir"
                          onClick={() =>
                            abrirObra(
                              frente
                            )
                          }
                          disabled={
                            salvando ||
                            transferindo ||
                            alterandoStatus ||
                            alterandoSituacao
                          }
                        >
                          Abrir obra
                        </button>
                      )}

                      {/* =================================================
                          MOVIMENTAÇÃO
                      ================================================= */}

                      {!arquivada &&
                        emAndamento && (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                moverFrente(
                                  frente.id,
                                  -1
                                )
                              }
                              disabled={
                                indiceAtiva ===
                                  0 ||
                                salvando ||
                                transferindo ||
                                alterandoStatus ||
                                alterandoSituacao
                              }
                              title="Subir"
                            >
                              ↑
                            </button>

                            <button
                              type="button"
                              onClick={() =>
                                moverFrente(
                                  frente.id,
                                  1
                                )
                              }
                              disabled={
                                indiceAtiva ===
                                  listaOrdenada.length -
                                    1 ||
                                salvando ||
                                transferindo ||
                                alterandoStatus ||
                                alterandoSituacao
                              }
                              title="Descer"
                            >
                              ↓
                            </button>
                          </>
                        )}

                      {/* EDITAR */}

                      {!arquivada && (
                        <button
                          type="button"
                          onClick={() =>
                            iniciarEdicao(
                              frente
                            )
                          }
                          disabled={
                            salvando ||
                            transferindo ||
                            alterandoStatus ||
                            alterandoSituacao
                          }
                        >
                          Editar
                        </button>
                      )}

                      {/* FINALIZAR / REABRIR */}

                      {!arquivada && (
                        <button
                          type="button"
                          className={
                            finalizada
                              ? "frente-reabrir"
                              : "frente-finalizar"
                          }
                          onClick={() =>
                            alterarSituacaoFrente(
                              frente
                            )
                          }
                          disabled={
                            salvando ||
                            transferindo ||
                            alterandoStatus ||
                            alterandoSituacao
                          }
                        >
                          {finalizada
                            ? "Reabrir obra"
                            : "Finalizar obra"}
                        </button>
                      )}

                      {/* ARQUIVAR / REATIVAR */}

                      <button
                        type="button"
                        className={
                          arquivada
                            ? "frente-reativar"
                            : "frente-arquivar"
                        }
                        onClick={() =>
                          alterarStatusFrente(
                            frente
                          )
                        }
                        disabled={
                          salvando ||
                          transferindo ||
                          alterandoStatus ||
                          alterandoSituacao
                        }
                      >
                        {arquivada
                          ? "Reativar"
                          : "Arquivar"}
                      </button>

                      {/* EXCLUIR */}

                      <button
                        type="button"
                        className="frente-excluir"
                        onClick={() =>
                          excluirFrente(
                            frente.id
                          )
                        }
                        disabled={
                          salvando ||
                          transferindo ||
                          alterandoStatus ||
                          alterandoSituacao
                        }
                      >
                        Excluir
                      </button>

                      {/* TRANSFERIR PARA OUTRO CONTRATO */}

                      <button
                        type="button"
                        onClick={() =>
                          iniciarTransferencia(
                            frente
                          )
                        }
                        disabled={
                          salvando ||
                          transferindo ||
                          alterandoStatus ||
                          alterandoSituacao
                        }
                      >
                        Transferir para outro contrato
                      </button>

                    </div>

                    {/* =================================================
                        TRANSFERÊNCIA PARCIAL
                    ================================================= */}

                    {transferindoId === frente.id && (
                      <div className="frente-transferencia">

                        <div className="frente-transferencia-linha">
                          <select
                            value={novoContratoId}
                            onChange={(e) => setNovoContratoId(e.target.value)}
                            disabled={transferindo}
                          >
                            <option value="">Selecione o novo contrato...</option>
                            {contratos
                              .filter((contrato) => Number(contrato.id) !== Number(contratoSelecionado))
                              .map((contrato) => (
                                <option key={contrato.id} value={contrato.id}>
                                  {contrato.numero} - {contrato.nome}
                                </option>
                              ))}
                          </select>

                          <button type="button" onClick={cancelarTransferencia} disabled={transferindo}>
                            Cancelar
                          </button>
                        </div>

                        <p className="frente-transferencia-explicacao">
                          Cria a frente <strong>"{frente.nome}"</strong> no contrato escolhido, levando só o que for
                          marcado abaixo. O que não for marcado continua aqui, nesta frente.
                        </p>

                        {!frente.drive_pasta_id && (
                          <p className="frente-transferencia-aviso">
                            Esta frente não tem pasta no Google Drive — não há fotos nem custos para escolher. A
                            transferência vai só criar a frente vazia no contrato novo.
                          </p>
                        )}

                        {carregandoOpcoesTransferencia && (
                          <p className="frente-transferencia-info">Consultando fotos e custos desta frente no Drive...</p>
                        )}

                        {erroOpcoesTransferencia && (
                          <p className="frente-transferencia-erro" role="alert">{erroOpcoesTransferencia}</p>
                        )}

                        {!carregandoOpcoesTransferencia && !erroOpcoesTransferencia && frente.drive_pasta_id && (
                          <div className="frente-transferencia-opcoes">

                            <div className="frente-transferencia-bloco">
                              <h4>📷 Fotos — por período (medição)</h4>
                              {periodosTransferencia.length === 0 ? (
                                <p className="frente-transferencia-vazio">Nenhuma medição com fotos encontrada nesta frente.</p>
                              ) : (
                                <ul className="frente-transferencia-lista">
                                  {periodosTransferencia.map((medicao) => {
                                    const chave = String(medicao.numero);
                                    return (
                                      <li key={chave}>
                                        <label>
                                          <input
                                            type="checkbox"
                                            checked={periodosFotosSelecionados.has(chave)}
                                            onChange={() => alternarNoConjunto(setPeriodosFotosSelecionados, chave)}
                                            disabled={transferindo}
                                          />
                                          {medicao.nome}
                                        </label>
                                      </li>
                                    );
                                  })}
                                </ul>
                              )}
                            </div>

                            <div className="frente-transferencia-bloco">
                              <h4>💰 Custos — por período (medição)</h4>
                              {periodosCustoDisponiveis.length === 0 ? (
                                <p className="frente-transferencia-vazio">Nenhum custo lançado nesta frente.</p>
                              ) : (
                                <ul className="frente-transferencia-lista">
                                  {periodosCustoDisponiveis.map((periodo) => (
                                    <li key={periodo.chave}>
                                      <label>
                                        <input
                                          type="checkbox"
                                          checked={periodosCustosSelecionados.has(periodo.chave)}
                                          onChange={() => alternarNoConjunto(setPeriodosCustosSelecionados, periodo.chave)}
                                          disabled={transferindo}
                                        />
                                        {periodo.titulo} — {formatarMoeda(periodo.subtotal)}
                                      </label>
                                    </li>
                                  ))}
                                </ul>
                              )}
                            </div>

                            {categoriasTransferenciaDisponiveis.length > 0 && (
                              <div className="frente-transferencia-bloco">
                                <h4>💰 Custos — por categoria (de qualquer período)</h4>
                                <ul className="frente-transferencia-lista">
                                  {categoriasTransferenciaDisponiveis.map((item) => (
                                    <li key={item.categoria}>
                                      <label>
                                        <input
                                          type="checkbox"
                                          checked={categoriasCustosSelecionadas.has(item.categoria)}
                                          onChange={() => alternarNoConjunto(setCategoriasCustosSelecionadas, item.categoria)}
                                          disabled={transferindo}
                                        />
                                        {item.categoria} — {formatarMoeda(item.subtotal)}
                                      </label>
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            )}

                            {lancamentosTransferencia.length > 0 && (
                              <p className="frente-transferencia-resumo">
                                Custos selecionados: {formatarMoeda(totalCustoSelecionado)} de {formatarMoeda(totalCustoFrenteOrigem)}
                                {" "}({lancamentosParaTransferir.length} de {lancamentosTransferencia.length} lançamento(s))
                              </p>
                            )}

                            {numerosMedicaoEnvolvidos.length > 0 && (
                              <div className="frente-transferencia-bloco">
                                <h4>🔢 Numeração no contrato de destino</h4>
                                <label className="frente-transferencia-renumeracao-campo">
                                  Nova numeração no destino (a partir de):
                                  <input
                                    type="number"
                                    min="1"
                                    step="1"
                                    value={baseRenumeracao}
                                    onChange={(e) => setBaseRenumeracao(e.target.value)}
                                    disabled={transferindo}
                                  />
                                </label>
                                <p className="frente-transferencia-explicacao">
                                  {sugestaoBaseRenumeracao === 1
                                    ? 'Sugestão: "1", porque o contrato de destino ainda não tem nenhuma medição.'
                                    : sugestaoBaseRenumeracao != null
                                    ? `Sugestão: "${sugestaoBaseRenumeracao}", a próxima depois da última medição já cadastrada no contrato de destino.`
                                    : "Ajuste se o número sugerido não for o esperado."}
                                </p>
                                <ul className="frente-transferencia-lista">
                                  {numerosMedicaoEnvolvidos.map((numeroAntigo) => (
                                    <li key={numeroAntigo}>
                                      Medição {numeroAntigo} → Medição {numeroRenumerado(numeroAntigo)}
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            )}
                          </div>
                        )}

                        {progressoTransferencia && (
                          <p className="frente-transferencia-info">{progressoTransferencia}</p>
                        )}

                        <div className="frente-transferencia-acoes">
                          <button
                            type="button"
                            className="frente-transferencia-confirmar"
                            onClick={() => confirmarTransferenciaParcial(frente)}
                            disabled={transferindo || carregandoOpcoesTransferencia || !novoContratoId}
                          >
                            {transferindo ? "Transferindo..." : "Criar frente no novo contrato"}
                          </button>
                        </div>

                      </div>
                    )}

                  </div>
                );
}
