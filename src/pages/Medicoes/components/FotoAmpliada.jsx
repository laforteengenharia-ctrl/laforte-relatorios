// Overlay de visualização ampliada (lightbox) de uma foto selecionada na
// Medição. Extraído de Medicoes.jsx para reduzir o tamanho do arquivo
// principal, sem nenhuma mudança de comportamento.
export default function FotoAmpliada({
  fotoAmpliada,
  setFotoAmpliada,
  tentarUrlAlternativaImagem,
}) {
  if (!fotoAmpliada) {
    return null;
  }

  return (
    <div
      onClick={() => setFotoAmpliada(null)}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 10000,
        background: "rgba(0,0,0,0.9)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "20px",
        cursor: "zoom-out",
      }}
    >
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setFotoAmpliada(null);
        }}
        style={{
          position: "absolute",
          top: "18px",
          right: "22px",
          border: "none",
          background: "rgba(255,255,255,0.15)",
          color: "#fff",
          fontSize: "30px",
          width: "44px",
          height: "44px",
          borderRadius: "50%",
          cursor: "pointer",
        }}
      >
        ×
      </button>

      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          maxWidth: "95vw",
          maxHeight: "92vh",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: "10px",
        }}
      >
        <img
          src={fotoAmpliada.url}
          alt={fotoAmpliada.nome || "Foto ampliada"}
          onError={(evento) =>
            tentarUrlAlternativaImagem(evento, fotoAmpliada)
          }
          style={{
            maxWidth: "95vw",
            maxHeight: "82vh",
            objectFit: "contain",
            borderRadius: "6px",
          }}
        />

        <div
          style={{
            color: "#fff",
            fontSize: "13px",
            textAlign: "center",
            maxWidth: "90vw",
            wordBreak: "break-word",
          }}
        >
          {fotoAmpliada._carregandoOriginal && (
            <div style={{ color: "#fff", fontSize: "13px", textAlign: "center" }}>
              Carregando foto em alta resolução…
            </div>
          )}
          {fotoAmpliada.nome}
        </div>
      </div>
    </div>
  );
}
