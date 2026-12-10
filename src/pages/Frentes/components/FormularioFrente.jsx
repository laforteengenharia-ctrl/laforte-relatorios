// Formulário de criação/edição de uma Frente/Obra, extraído de
// Frentes.jsx para reduzir o tamanho do arquivo principal. Mudança
// puramente de organização: o conteúdo JSX abaixo é o mesmo que já
// existia (mesma indentação original, para minimizar risco de erro de
// transcrição), apenas movido para um componente próprio que recebe
// todo o estado e os manipuladores necessários via props.
export default function FormularioFrente({
  editandoId,
  nome,
  setNome,
  drivePastaId,
  setDrivePastaId,
  salvando,
  adicionarOuSalvarFrente,
  cancelarEdicao,
}) {
  return (
        <div className="frentes-cadastro">
          <h2>
            {editandoId
              ? "Editar Frente / Obra"
              : "Nova Frente / Obra"}
          </h2>

          <form
            onSubmit={
              adicionarOuSalvarFrente
            }
          >
            <input
              type="text"
              placeholder="Ex.: ETA - Ingleses"
              value={nome}
              onChange={(e) =>
                setNome(
                  e.target.value
                )
              }
              disabled={salvando}
            />

            {editandoId ? (
              <label
                className="frente-pasta-drive-campo"
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: "6px",
                  width: "100%",
                }}
              >
                <span>Pasta Fotos desta frente no Google Drive</span>
                <input
                  type="text"
                  placeholder="Cole o link da pasta Fotos ou somente o ID"
                  value={drivePastaId}
                  onChange={(e) => setDrivePastaId(e.target.value)}
                  disabled={salvando}
                  required
                  style={{ width: "100%" }}
                />
                <small style={{ color: "#64748b", fontSize: "0.85rem" }}>
                  Só altere isto se a pasta vinculada estiver errada.
                </small>
              </label>
            ) : (
              <small style={{ color: "#64748b", fontSize: "0.85rem" }}>
                A pasta desta frente será criada automaticamente no Google Drive, dentro de "OBRAS EM ANDAMENTO" do contrato.
              </small>
            )}

            <button
              type="submit"
              className={editandoId ? "frente-botao-salvar" : "frente-botao-adicionar"}
              disabled={salvando}
            >
              {salvando
                ? "Salvando..."
                : editandoId
                  ? "Salvar Alteração"
                  : "+ Adicionar Frente / Obra"}
            </button>

            {editandoId && (
              <button
                type="button"
                onClick={
                  cancelarEdicao
                }
                disabled={salvando}
              >
                Cancelar
              </button>
            )}
          </form>
        </div>
  );
}
