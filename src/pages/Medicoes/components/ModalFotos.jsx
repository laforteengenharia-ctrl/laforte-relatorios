// Modal de seleção/revisão das fotos de uma Medição, extraído de
// Medicoes.jsx para reduzir o tamanho do arquivo principal. Mudança
// puramente de organização: o conteúdo JSX abaixo é o mesmo que já
// existia (mesma indentação original, para minimizar risco de erro de
// transcrição), apenas movido para um componente próprio que recebe
// todo o estado e os manipuladores necessários via props.
export default function ModalFotos({
  modalFotosAberto,
  medicaoFotosAtual,
  totalFotosSelecionadas,
  totalFotos,
  salvandoSelecao,
  carregandoFotos,
  carregandoSelecao,
  selecaoFotoAlterada,
  salvandoWord,
  gerandoRelatorio,
  wordAtualizado,
  erroWord,
  progressoWord,
  erroFotos,
  fotosPorFrente,
  fotosSelecionadas,
  fecharModalFotos,
  selecionarTodasFotos,
  desmarcarTodasFotos,
  salvarSelecaoFotos,
  sincronizarRelatorioWord,
  gerarRelatorioFotografico,
  fotoEstaSelecionada,
  selecionarFotosDaFrente,
  obterUrlImagem,
  abrirFotoAmpliada,
  tentarUrlAlternativaImagem,
  alternarFoto,
  atualizarLegendaFoto,
  obterUrlArquivo,
  gerandoLegendaIds,
  gerarLegendaParaArquivo,
  gerandoLegendasLote,
  progressoLegendasLote,
  erroLegendasIA,
  gerarLegendasEmLote,
}) {
  if (!modalFotosAberto) {
    return null;
  }

  return (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,0.65)",
            zIndex: 9999,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "20px",
          }}
        >
          <div
            style={{
              width: "min(1200px, 96vw)",
              maxHeight: "92vh",
              background: "#fff",
              borderRadius: "12px",
              overflow: "hidden",
              display: "flex",
              flexDirection: "column",
              boxShadow: "0 20px 60px rgba(0,0,0,0.3)",
            }}
          >
            {/* CABEÇALHO */}
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                padding: "18px 22px",
                borderBottom: "1px solid #e5e7eb",
                gap: "15px",
              }}
            >
              <div>
                <h2 style={{ margin: 0, fontSize: "22px" }}>
                  Fotos — Medição {medicaoFotosAtual?.numero}
                </h2>

                <div
                  style={{
                    marginTop: "6px",
                    color: "#64748b",
                    fontSize: "14px",
                  }}
                >
                  {totalFotosSelecionadas} de {totalFotos} fotos selecionadas
                </div>
              </div>

              <button
                type="button"
                onClick={fecharModalFotos}
                disabled={salvandoSelecao}
                style={{
                  border: "none",
                  background: "transparent",
                  fontSize: "26px",
                  cursor: salvandoSelecao ? "default" : "pointer",
                  lineHeight: 1,
                }}
              >
                ×
              </button>
            </div>

            {/* BARRA DE SELEÇÃO */}
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "10px",
                flexWrap: "wrap",
                padding: "12px 22px",
                background: "#f8fafc",
                borderBottom: "1px solid #e5e7eb",
              }}
            >
              <div style={{ fontWeight: 700, color: "#334155" }}>
                {totalFotosSelecionadas} foto(s) selecionada(s)
              </div>

              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                <button
                  type="button"
                  onClick={selecionarTodasFotos}
                  disabled={
                    carregandoFotos ||
                    carregandoSelecao ||
                    salvandoSelecao ||
                    totalFotos === 0
                  }
                  style={{
                    padding: "8px 12px",
                    border: "1px solid #cbd5e1",
                    borderRadius: "7px",
                    background: "#fff",
                    cursor: "pointer",
                    fontWeight: 600,
                  }}
                >
                  ☑ Selecionar todas
                </button>

                <button
                  type="button"
                  onClick={desmarcarTodasFotos}
                  disabled={
                    carregandoFotos ||
                    carregandoSelecao ||
                    salvandoSelecao ||
                    totalFotosSelecionadas === 0
                  }
                  style={{
                    padding: "8px 12px",
                    border: "1px solid #cbd5e1",
                    borderRadius: "7px",
                    background: "#fff",
                    cursor: "pointer",
                    fontWeight: 600,
                  }}
                >
                  ☐ Desmarcar todas
                </button>

                <button
                  type="button"
                  onClick={gerarLegendasEmLote}
                  disabled={
                    carregandoFotos ||
                    carregandoSelecao ||
                    salvandoSelecao ||
                    gerandoLegendasLote ||
                    totalFotosSelecionadas === 0
                  }
                  title="Gera automaticamente, por IA, a legenda das fotos selecionadas que ainda não têm legenda"
                  style={{
                    padding: "8px 12px",
                    border: "1px solid #9333ea",
                    borderRadius: "7px",
                    background: "#faf5ff",
                    color: "#7e22ce",
                    cursor: gerandoLegendasLote ? "wait" : "pointer",
                    fontWeight: 600,
                  }}
                >
                  {gerandoLegendasLote
                    ? `✨ Gerando legendas... (${progressoLegendasLote?.feito || 0}/${progressoLegendasLote?.total || 0})`
                    : "✨ Gerar legendas em lote (IA)"}
                </button>

                <button
                  type="button"
                  onClick={salvarSelecaoFotos}
                  disabled={
                    carregandoFotos ||
                    carregandoSelecao ||
                    salvandoSelecao
                  }
                  style={{
                    padding: "8px 16px",
                    border: "1px solid #2563eb",
                    borderRadius: "7px",
                    background: "#2563eb",
                    color: "#fff",
                    cursor: "pointer",
                    fontWeight: 700,
                  }}
                >
                  {salvandoSelecao ? "Salvando..." : "💾 Salvar seleção"}
                </button>
                {medicaoFotosAtual?.status !== "fechada" && <>
                  <button
                    type="button"
                    onClick={() => selecaoFotoAlterada ? salvarSelecaoFotos() : sincronizarRelatorioWord()}
                    disabled={salvandoWord || salvandoSelecao || carregandoSelecao || totalFotosSelecionadas === 0}
                    style={{ padding: "8px 12px", border: "1px solid #7c3aed", borderRadius: "7px", background: "#7c3aed", color: "#fff", cursor: salvandoWord ? "wait" : "pointer", fontWeight: 700 }}
                  >
                    {salvandoWord ? "Atualizando Word..." : selecaoFotoAlterada ? "💾 Salvar + atualizar Word" : "📝 Atualizar Word"}
                  </button>
                  <button
                    type="button"
                    onClick={gerarRelatorioFotografico}
                    disabled={gerandoRelatorio || carregandoSelecao || salvandoSelecao || salvandoWord || selecaoFotoAlterada || wordAtualizado?.sincronizacao_drive !== "sincronizado"}
                    style={{
                      padding: "8px 12px",
                      border: "1px solid #0f766e",
                      borderRadius: "7px",
                      background: "#0f766e",
                      color: "#fff",
                      cursor: gerandoRelatorio ? "wait" : "pointer",
                      fontWeight: 700,
                    }}
                  >
                    {gerandoRelatorio ? "Gerando..." : "📄 Finalizar / gerar PDF"}
                  </button>
                </>}
              </div>
            </div>

            <div style={{ padding: "9px 22px", background: "#fff", borderBottom: "1px solid #e5e7eb", color: erroWord ? "#b91c1c" : "#475569", fontSize: "14px" }}>
              {medicaoFotosAtual?.status === "fechada"
                ? "Medição fechada: o relatório final existente foi preservado e não será recriado."
                : salvandoWord
                  ? progressoWord
                  : erroWord || (wordAtualizado?.sincronizacao_drive === "sincronizado" ? "Word atualizado diretamente no Google Drive." : "O Word será criado/atualizado no Google Drive ao salvar a seleção de fotos.")}
              {wordAtualizado?.docx_drive_url && <a href={wordAtualizado.docx_drive_url} target="_blank" rel="noreferrer" style={{ marginLeft: 12 }}>Abrir cópia no Drive</a>}
            </div>

            {erroLegendasIA && (
              <div style={{ padding: "9px 22px", background: "#fff7ed", borderBottom: "1px solid #e5e7eb", color: "#c2410c", fontSize: "14px" }}>
                {erroLegendasIA}
              </div>
            )}

            {/* CONTEÚDO */}
            <div style={{ overflowY: "auto", padding: "22px" }}>
              {/* INFORMAÇÕES */}
              <div
                style={{
                  background: "#f1f5f9",
                  borderRadius: "8px",
                  padding: "16px",
                  marginBottom: "20px",
                  textAlign: "center",
                }}
              >
                <div style={{ fontWeight: 700, color: "#475569" }}>
                  Contrato: {medicaoFotosAtual?.contratos?.numero || "-"}
                </div>

                <div style={{ marginTop: "4px", color: "#64748b" }}>
                  {medicaoFotosAtual?.contratos?.nome || ""}
                </div>

                <div style={{ marginTop: "8px", color: "#64748b" }}>
                  Medição Nº {medicaoFotosAtual?.numero}
                </div>
              </div>

              {/* CARREGANDO DRIVE */}
              {carregandoFotos && (
                <div
                  style={{
                    padding: "40px",
                    textAlign: "center",
                    color: "#64748b",
                  }}
                >
                  <div style={{ fontSize: "18px", fontWeight: 600 }}>
                    Consultando Google Drive...
                  </div>

                  <div style={{ marginTop: "8px", fontSize: "14px" }}>
                    Procurando as fotos da Medição {medicaoFotosAtual?.numero}.
                  </div>
                </div>
              )}

              {/* CARREGANDO SELEÇÃO */}
              {!carregandoFotos && carregandoSelecao && (
                <div
                  style={{
                    padding: "15px",
                    textAlign: "center",
                    color: "#64748b",
                  }}
                >
                  Carregando seleção anterior...
                </div>
              )}

              {/* ERRO GERAL */}
              {!carregandoFotos && erroFotos && (
                <div
                  style={{
                    padding: "14px",
                    border: "1px solid #fdba74",
                    background: "#fff7ed",
                    color: "#c2410c",
                    borderRadius: "8px",
                    marginBottom: "16px",
                    whiteSpace: "pre-line",
                  }}
                >
                  {erroFotos}
                </div>
              )}

              {/* RESULTADOS POR FRENTE */}
              {!carregandoFotos && Object.keys(fotosPorFrente).length > 0 && (
                <div
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    gap: "28px",
                  }}
                >
                  {Object.values(fotosPorFrente).map((resultado) => {
                    const fotos = resultado.fotos || [];
                    const videos = resultado.videos || [];
                    const quantidade = resultado.quantidade || {};

                    const fotosDaFrenteSelecionadas = fotos.filter((arquivo) =>
                      fotoEstaSelecionada(arquivo)
                    ).length;

                    const todasDaFrenteSelecionadas =
                      fotos.length > 0 &&
                      fotos.every((arquivo) => fotoEstaSelecionada(arquivo));

                    return (
                      <section
                        key={resultado.frente.id}
                        style={{
                          border: "1px solid #e2e8f0",
                          borderRadius: "10px",
                          padding: "16px",
                        }}
                      >
                        {/* CABEÇALHO FRENTE */}
                        <div
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            gap: "12px",
                            flexWrap: "wrap",
                            marginBottom: "14px",
                          }}
                        >
                          <div>
                            <h3
                              style={{
                                margin: 0,
                                fontSize: "19px",
                                color: "#475569",
                              }}
                            >
                              {resultado.frente.nome}
                            </h3>

                            {resultado.pastaMedicao && (
                              <div
                                style={{
                                  marginTop: "5px",
                                  fontSize: "13px",
                                  color: "#64748b",
                                }}
                              >
                                Pasta: {resultado.pastaMedicao.nome}
                              </div>
                            )}
                          </div>

                          <div
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: "10px",
                              flexWrap: "wrap",
                            }}
                          >
                            <div style={{ fontSize: "13px", color: "#64748b" }}>
                              {quantidade.fotos || fotos.length || 0} fotos •{" "}
                              {quantidade.videos || videos.length || 0} vídeos
                            </div>

                            {fotos.length > 0 && (
                              <button
                                type="button"
                                onClick={() => selecionarFotosDaFrente(resultado)}
                                disabled={salvandoSelecao}
                                style={{
                                  padding: "6px 10px",
                                  border: "1px solid #cbd5e1",
                                  borderRadius: "6px",
                                  background: "#fff",
                                  cursor: "pointer",
                                  fontSize: "12px",
                                  fontWeight: 600,
                                }}
                              >
                                {todasDaFrenteSelecionadas
                                  ? "☐ Desmarcar fotos"
                                  : "☑ Selecionar fotos"}
                              </button>
                            )}
                          </div>
                        </div>

                        {/* CONTADOR DA FRENTE */}
                        {fotos.length > 0 && (
                          <div
                            style={{
                              marginBottom: "12px",
                              fontSize: "13px",
                              color: "#64748b",
                            }}
                          >
                            {fotosDaFrenteSelecionadas} de {fotos.length} fotos
                            desta frente selecionadas
                          </div>
                        )}

                        {/* ERRO DA FRENTE */}
                        {!resultado.ok && (
                          <div
                            style={{
                              padding: "12px",
                              background: "#fff7ed",
                              border: "1px solid #fdba74",
                              color: "#c2410c",
                              borderRadius: "8px",
                              marginBottom: "10px",
                            }}
                          >
                            {resultado.erro}
                          </div>
                        )}

                        {/* PASTA NÃO ENCONTRADA */}
                        {resultado.ok && resultado.encontrada === false && (
                          <div
                            style={{
                              padding: "12px",
                              background: "#f8fafc",
                              border: "1px solid #cbd5e1",
                              color: "#475569",
                              borderRadius: "8px",
                            }}
                          >
                            A pasta da Medição {medicaoFotosAtual?.numero} não
                            foi encontrada dentro da pasta de fotos desta
                            frente.
                          </div>
                        )}

                        {/* FOTOS */}
                        {resultado.ok && fotos.length > 0 && (
                          <div>
                            <h4
                              style={{
                                margin: "14px 0 10px",
                                color: "#475569",
                              }}
                            >
                              Fotos
                            </h4>

                            <div
                              style={{
                                display: "grid",
                                gridTemplateColumns:
                                  "repeat(auto-fill, minmax(150px, 1fr))",
                                gap: "10px",
                              }}
                            >
                              {fotos.map((arquivo) => {
                                const url = obterUrlImagem(arquivo);
                                const selecionada = fotoEstaSelecionada(arquivo);

                                return (
                                  <div key={arquivo.id} style={{ minWidth: 0 }}>
                                    <div
                                      style={{
                                        position: "relative",
                                        border: selecionada
                                          ? "3px solid #2563eb"
                                          : "1px solid #e2e8f0",
                                        borderRadius: "9px",
                                        overflow: "hidden",
                                        background: "#f8fafc",
                                        aspectRatio: "1 / 1",
                                      }}
                                    >
                                    {/* IMAGEM */}
                                    <button
                                      type="button"
                                      onClick={() => abrirFotoAmpliada(arquivo, url)}
                                      style={{
                                        width: "100%",
                                        height: "100%",
                                        padding: 0,
                                        border: "none",
                                        background: "transparent",
                                        cursor: "zoom-in",
                                      }}
                                    >
                                      <img
                                        src={url}
                                        alt={arquivo.nome || "Foto"}
                                        loading="lazy"
                                        onError={(evento) =>
                                          tentarUrlAlternativaImagem(
                                            evento,
                                            arquivo
                                          )
                                        }
                                        style={{
                                          width: "100%",
                                          height: "100%",
                                          objectFit: "cover",
                                          display: "block",
                                        }}
                                      />
                                    </button>

                                    {/* CHECKBOX */}
                                    <label
                                      onClick={(e) => e.stopPropagation()}
                                      style={{
                                        position: "absolute",
                                        top: "8px",
                                        left: "8px",
                                        display: "flex",
                                        alignItems: "center",
                                        justifyContent: "center",
                                        width: "30px",
                                        height: "30px",
                                        borderRadius: "7px",
                                        background: "rgba(255,255,255,0.94)",
                                        boxShadow: "0 2px 6px rgba(0,0,0,0.2)",
                                        cursor: salvandoSelecao
                                          ? "default"
                                          : "pointer",
                                      }}
                                    >
                                      <input
                                        type="checkbox"
                                        checked={selecionada}
                                        onChange={() =>
                                          alternarFoto(
                                            arquivo,
                                            resultado.frente
                                          )
                                        }
                                        disabled={salvandoSelecao}
                                        style={{
                                          width: "18px",
                                          height: "18px",
                                          cursor: "pointer",
                                        }}
                                      />
                                    </label>

                                    {/* INDICADOR */}
                                    {selecionada && (
                                      <div
                                        style={{
                                          position: "absolute",
                                          right: "7px",
                                          top: "7px",
                                          width: "25px",
                                          height: "25px",
                                          borderRadius: "50%",
                                          background: "#2563eb",
                                          color: "#fff",
                                          display: "flex",
                                          alignItems: "center",
                                          justifyContent: "center",
                                          fontWeight: 700,
                                          fontSize: "15px",
                                          pointerEvents: "none",
                                        }}
                                      >
                                        ✓
                                      </div>
                                    )}
                                    </div>
                                    {selecionada && (
                                      <>
                                        <textarea
                                          value={fotosSelecionadas[String(arquivo.id)]?.legenda || ""}
                                          lang="pt-BR"
                                          spellCheck={true}
                                          autoCorrect="on"
                                          autoCapitalize="sentences"
                                          onChange={(evento) =>
                                            atualizarLegendaFoto(arquivo.id, evento.target.value)
                                          }
                                          onClick={(evento) => evento.stopPropagation()}
                                          placeholder="Legenda que aparecerá no relatório"
                                          aria-label={`Legenda da foto ${arquivo.nome || arquivo.id}`}
                                          rows={2}
                                          disabled={salvandoSelecao}
                                          style={{
                                            width: "100%",
                                            minHeight: "58px",
                                            marginTop: "6px",
                                            padding: "7px",
                                            border: "1px solid #cbd5e1",
                                            borderRadius: "6px",
                                            resize: "vertical",
                                            font: "inherit",
                                            fontSize: "12px",
                                          }}
                                        />
                                        <button
                                          type="button"
                                          onClick={(evento) => {
                                            evento.stopPropagation();
                                            gerarLegendaParaArquivo(arquivo);
                                          }}
                                          disabled={salvandoSelecao || gerandoLegendasLote || gerandoLegendaIds.has(String(arquivo.id))}
                                          title="Gerar legenda automaticamente por IA"
                                          style={{
                                            width: "100%",
                                            marginTop: "4px",
                                            padding: "4px 7px",
                                            border: "1px solid #c4b5fd",
                                            borderRadius: "6px",
                                            background: "#f5f3ff",
                                            color: "#6d28d9",
                                            cursor: gerandoLegendaIds.has(String(arquivo.id)) ? "wait" : "pointer",
                                            fontSize: "11px",
                                            fontWeight: 600,
                                          }}
                                        >
                                          {gerandoLegendaIds.has(String(arquivo.id)) ? "Gerando..." : "✨ Gerar legenda"}
                                        </button>
                                      </>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        {/* VÍDEOS */}
                        {resultado.ok && videos.length > 0 && (
                          <div style={{ marginTop: "18px" }}>
                            <h4
                              style={{
                                margin: "0 0 10px",
                                color: "#475569",
                              }}
                            >
                              Vídeos
                            </h4>

                            <div
                              style={{
                                display: "flex",
                                flexDirection: "column",
                                gap: "8px",
                              }}
                            >
                              {videos.map((video) => (
                                <a
                                  key={video.id}
                                  href={obterUrlArquivo(video)}
                                  target="_blank"
                                  rel="noreferrer"
                                  style={{
                                    padding: "10px 12px",
                                    border: "1px solid #e2e8f0",
                                    borderRadius: "7px",
                                    color: "#2563eb",
                                    textDecoration: "none",
                                  }}
                                >
                                  ▶ {video.nome}
                                </a>
                              ))}
                            </div>
                          </div>
                        )}

                        {/* SEM ARQUIVOS */}
                        {resultado.ok &&
                          resultado.encontrada !== false &&
                          fotos.length === 0 &&
                          videos.length === 0 && (
                            <div
                              style={{
                                padding: "14px",
                                color: "#64748b",
                                background: "#f8fafc",
                                borderRadius: "8px",
                              }}
                            >
                              Nenhum arquivo encontrado nesta pasta da
                              medição.
                            </div>
                          )}
                      </section>
                    );
                  })}
                </div>
              )}
            </div>

            {/* RODAPÉ */}
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: "12px",
                padding: "14px 22px",
                borderTop: "1px solid #e5e7eb",
                background: "#f8fafc",
              }}
            >
              <div style={{ color: "#475569", fontSize: "14px" }}>
                <strong>{totalFotosSelecionadas}</strong> foto(s) serão
                utilizadas no relatório fotográfico.
              </div>

              <div style={{ display: "flex", gap: "8px" }}>
                <button
                  type="button"
                  onClick={fecharModalFotos}
                  disabled={salvandoSelecao}
                  style={{
                    padding: "9px 16px",
                    border: "1px solid #cbd5e1",
                    borderRadius: "7px",
                    background: "#fff",
                    cursor: "pointer",
                    fontWeight: 600,
                  }}
                >
                  Fechar
                </button>

                <button
                  type="button"
                  onClick={salvarSelecaoFotos}
                  disabled={
                    carregandoFotos ||
                    carregandoSelecao ||
                    salvandoSelecao
                  }
                  style={{
                    padding: "9px 18px",
                    border: "1px solid #2563eb",
                    borderRadius: "7px",
                    background: "#2563eb",
                    color: "#fff",
                    cursor: "pointer",
                    fontWeight: 700,
                  }}
                >
                  {salvandoSelecao ? "Salvando..." : "💾 Salvar seleção"}
                </button>
              </div>
            </div>
          </div>
        </div>
  );
}
