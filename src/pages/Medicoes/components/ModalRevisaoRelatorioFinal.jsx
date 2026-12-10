import Modal from "../../../components/Modal/Modal";

// Tela de revisão do "Descritivo dos serviços executados" do Relatório
// Fotográfico Final do contrato — aberta por abrirRelatorioFinal() em
// Medicoes.jsx, depois de buscar as fotos/legendas já salvas de cada
// medição. O título curto + o parágrafo descritivo de cada medição podem
// ser gerados como RASCUNHO por IA (gerarRascunhoComIA, que chama a Edge
// Function gerar-descritivo-relatorio a partir das legendas já digitadas),
// mas sempre ficam aqui, editáveis, antes de ir para o Word — nunca entram
// prontos sem o usuário ver, já que é um documento técnico que vai para a
// fiscalização do contratante.
export default function ModalRevisaoRelatorioFinal({
  aberto,
  dados,
  rascunhos,
  gerandoRascunhoIA,
  salvando,
  progresso,
  erro,
  atualizarRascunho,
  gerarRascunhoComIA,
  fechar,
  confirmar,
}) {
  if (!dados) return null;

  const { contratoAtual, medicoesOrdenadas } = dados;
  const ocupado = gerandoRascunhoIA || salvando;
  const idsTodasMedicoes = medicoesOrdenadas.map((medicaoItem) => medicaoItem.id);

  return (
    <Modal
      aberto={aberto}
      titulo={`Revisar descritivo — Contrato ${contratoAtual?.numero || ""}`}
      onClose={fechar}
    >
      <div
        style={{
          maxHeight: "calc(100vh - 190px)",
          overflowY: "auto",
          overscrollBehavior: "contain",
          paddingRight: "8px",
        }}
      >
        <p style={{ marginTop: 0 }}>
          Revise (ou ajuste) o título curto e o descritivo dos serviços de cada medição antes de gerar o Word.
          Você pode gerar um rascunho com IA a partir das legendas das fotos já salvas em cada medição, mas o
          relatório final sai exatamente com o texto que estiver nos campos abaixo.
        </p>

        <div className="botoes-medicao" style={{ justifyContent: "flex-start", marginBottom: "16px" }}>
          <button
            type="button"
            className="salvar-medicao"
            onClick={() => gerarRascunhoComIA(idsTodasMedicoes)}
            disabled={ocupado}
          >
            {gerandoRascunhoIA ? "Gerando rascunho com IA..." : "✨ Gerar rascunho com IA em todas as medições"}
          </button>
        </div>

        {erro && (
          <p style={{ color: "#b3261e", fontWeight: 600 }}>{erro}</p>
        )}

        {medicoesOrdenadas.map((medicaoItem) => {
          const rascunho = rascunhos?.[medicaoItem.id] || { titulo: "", descritivo: "" };
          return (
            <div
              key={medicaoItem.id}
              style={{
                border: "1px solid #d6dde4",
                borderRadius: "8px",
                padding: "14px",
                marginBottom: "14px",
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  marginBottom: "8px",
                }}
              >
                <strong>Medição {String(medicaoItem.numero ?? "").padStart(2, "0")}</strong>
                <button
                  type="button"
                  onClick={() => gerarRascunhoComIA([medicaoItem.id])}
                  disabled={ocupado}
                >
                  ✨ Gerar com IA
                </button>
              </div>

              <div className="campo-medicao">
                <label>Título curto (aparece na galeria de fotos e no quadro-resumo)</label>
                <input
                  type="text"
                  value={rascunho.titulo}
                  maxLength={160}
                  placeholder='Ex.: "Estação elevatória e roçada de talude"'
                  onChange={(e) => atualizarRascunho(medicaoItem.id, "titulo", e.target.value)}
                  disabled={ocupado}
                />
              </div>

              <div className="campo-medicao">
                <label>Descritivo dos serviços executados nesta medição</label>
                <textarea
                  value={rascunho.descritivo}
                  maxLength={1200}
                  rows={4}
                  onChange={(e) => atualizarRascunho(medicaoItem.id, "descritivo", e.target.value)}
                  disabled={ocupado}
                />
              </div>
            </div>
          );
        })}
      </div>

      <div className="botoes-medicao">
        <button type="button" className="cancelar-medicao" onClick={fechar} disabled={ocupado}>
          Cancelar
        </button>
        <button type="button" className="salvar-medicao" onClick={confirmar} disabled={ocupado}>
          {salvando ? (progresso || "Gerando...") : "Salvar e gerar relatório final"}
        </button>
      </div>
    </Modal>
  );
}
