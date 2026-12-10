import Modal from "../../../components/Modal/Modal";

// Modal de criação/edição de uma Medição (formulário), extraído de
// Medicoes.jsx para reduzir o tamanho do arquivo principal. Mudança
// puramente de organização: o conteúdo JSX abaixo é o mesmo que já
// existia (mesma indentação original, para minimizar risco de erro de
// transcrição), apenas movido para um componente próprio que recebe
// todo o estado e os manipuladores necessários via props.
export default function ModalEdicaoMedicao({
  modalAberto,
  setModalAberto,
  medicao,
  setMedicao,
  salvando,
  salvarMedicao,
  contratoIdContexto,
  contratos,
  alterarContrato,
  carregandoFrentes,
  frentesOrdenadas,
  frentesSelecionadas,
  selecionarTodasFrentes,
  desmarcarTodasFrentes,
  alternarFrente,
}) {
  return (
      <Modal
        aberto={modalAberto}
        titulo={medicao.id ? "Editar Medição" : "Nova Medição"}
        onClose={() => {
          if (!salvando) setModalAberto(false);
        }}
      >
        <form
          className="form-medicao"
          onSubmit={salvarMedicao}
          style={{
            maxHeight: "calc(100vh - 190px)",
            overflowY: "auto",
            overscrollBehavior: "contain",
            paddingRight: "8px",
          }}
        >
          <div className="campo-medicao">
            <label>Contrato</label>
            <select
              value={medicao.contrato_id}
              onChange={(e) => alterarContrato(e.target.value)}
              disabled={salvando || Boolean(contratoIdContexto)}
            >
              <option value="">Selecione o contrato</option>
              {(contratoIdContexto
                ? contratos.filter((item) => Number(item.id) === contratoIdContexto)
                : contratos
              ).map((item) => (
                <option key={item.id} value={item.id}>
                  {item.numero} - {item.nome}
                </option>
              ))}
            </select>
          </div>

          <div className="linha-medicao">
            <div className="campo-medicao">
              <label>Nº da Medição</label>
              <input
                type="number"
                min="1"
                value={medicao.numero}
                onChange={(e) =>
                  setMedicao({ ...medicao, numero: e.target.value })
                }
                disabled={salvando}
              />
            </div>

            <div className="campo-medicao">
              <label>Status</label>
              <select
                value={medicao.status}
                onChange={(e) =>
                  setMedicao({ ...medicao, status: e.target.value })
                }
                disabled={salvando}
              >
                <option value="em_andamento">Em andamento</option>
                <option value="fechada">Fechada</option>
              </select>
            </div>
          </div>

          <div className="linha-medicao">
            <div className="campo-medicao">
              <label>Data inicial</label>
              <input
                type="date"
                value={medicao.data_inicio}
                onChange={(e) =>
                  setMedicao({ ...medicao, data_inicio: e.target.value })
                }
                disabled={salvando}
              />
            </div>

            <div className="campo-medicao">
              <label>Data final</label>
              <input
                type="date"
                value={medicao.data_fim}
                onChange={(e) =>
                  setMedicao({ ...medicao, data_fim: e.target.value })
                }
                disabled={salvando}
              />
            </div>
          </div>

          {/* FRENTES */}
          <div className="campo-medicao">
            <label>Frentes desta medição</label>

            {carregandoFrentes ? (
              <div style={{ padding: "14px", textAlign: "center" }}>
                Carregando frentes...
              </div>
            ) : !medicao.contrato_id ? (
              <div
                style={{
                  padding: "14px",
                  border: "1px solid #ddd",
                  borderRadius: "8px",
                  color: "#64748b",
                }}
              >
                Selecione um contrato para visualizar as frentes.
              </div>
            ) : frentesOrdenadas.length === 0 ? (
              <div
                style={{
                  padding: "14px",
                  border: "1px solid #ddd",
                  borderRadius: "8px",
                  color: "#64748b",
                }}
              >
                Este contrato não possui frentes cadastradas.
              </div>
            ) : (
              <div
                style={{
                  border: "1px solid #d7dce5",
                  borderRadius: "8px",
                  overflow: "hidden",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    padding: "10px 12px",
                    background: "#f8fafc",
                    borderBottom: "1px solid #e2e8f0",
                    gap: "10px",
                    flexWrap: "wrap",
                  }}
                >
                  <strong>
                    {frentesSelecionadas.length} de {frentesOrdenadas.length}{" "}
                    selecionada(s)
                  </strong>

                  <div style={{ display: "flex", gap: "6px" }}>
                    <button
                      type="button"
                      onClick={selecionarTodasFrentes}
                      disabled={salvando}
                      style={{
                        padding: "6px 10px",
                        border: "1px solid #cbd5e1",
                        borderRadius: "6px",
                        background: "#fff",
                        cursor: "pointer",
                      }}
                    >
                      Selecionar todas
                    </button>

                    <button
                      type="button"
                      onClick={desmarcarTodasFrentes}
                      disabled={salvando}
                      style={{
                        padding: "6px 10px",
                        border: "1px solid #cbd5e1",
                        borderRadius: "6px",
                        background: "#fff",
                        cursor: "pointer",
                      }}
                    >
                      Desmarcar todas
                    </button>
                  </div>
                </div>

                <div
                  style={{
                    padding: "8px",
                    display: "flex",
                    flexDirection: "column",
                    gap: "6px",
                  }}
                >
                  {frentesOrdenadas.map((frente) => {
                    const selecionada = frentesSelecionadas.includes(
                      Number(frente.id)
                    );
                    const arquivada =
                      (frente.status || "ativo") === "arquivado";

                    return (
                      <label
                        key={frente.id}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: "10px",
                          padding: "10px 12px",
                          border: selecionada
                            ? "1px solid #2563eb"
                            : "1px solid #e2e8f0",
                          borderRadius: "7px",
                          background: selecionada ? "#eff6ff" : "#fff",
                          cursor: salvando ? "default" : "pointer",
                          opacity: arquivada ? 0.7 : 1,
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={selecionada}
                          onChange={() => alternarFrente(frente.id)}
                          disabled={salvando}
                        />

                        <span
                          style={{
                            flex: 1,
                            fontWeight: selecionada ? 600 : 500,
                          }}
                        >
                          {frente.nome}
                        </span>

                        {arquivada && (
                          <span style={{ fontSize: "12px", color: "#b45309" }}>
                            Arquivada
                          </span>
                        )}
                      </label>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* OBSERVAÇÃO */}
          <div className="campo-medicao">
            <label>Observação</label>
            <textarea
              value={medicao.observacao}
              onChange={(e) =>
                setMedicao({ ...medicao, observacao: e.target.value })
              }
              placeholder="Observações da medição..."
              rows="4"
              disabled={salvando}
            />
          </div>

          {/* BOTÕES */}
          <div
            style={{
              display: "flex",
              justifyContent: "flex-end",
              gap: "10px",
              marginTop: "10px",
              padding: "10px 0",
              position: "sticky",
              bottom: 0,
              background: "#fff",
              zIndex: 1,
            }}
          >
            <button
              type="button"
              onClick={() => setModalAberto(false)}
              disabled={salvando}
            >
              Cancelar
            </button>

            <button type="submit" disabled={salvando}>
              {salvando ? "Salvando..." : "Salvar"}
            </button>
          </div>
        </form>
      </Modal>
  );
}
