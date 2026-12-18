import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DragDropContext, Draggable, Droppable } from "@hello-pangea/dnd";
import { FaPlus, FaTimes, FaRegCalendarAlt, FaCheckSquare, FaRegSquare, FaPaperclip, FaTrello } from "react-icons/fa";

import { supabase } from "../../services/supabase";

import "./Quadro.css";
import "./QuadroPublico.css";

const CHAVE_NOME_SESSAO = "quadro_publico_nome_fiscal";
const LIMITE_ANEXO_BYTES = 6 * 1024 * 1024; // 6 MB — ver supabase/functions/quadro-publico

function formatarData(dataIso) {
  if (!dataIso) return "";
  const [ano, mes, dia] = dataIso.split("-");
  return `${dia}/${mes}/${ano}`;
}

function arquivoParaBase64(arquivo) {
  return new Promise((resolve, reject) => {
    const leitor = new FileReader();
    leitor.onload = () => resolve(String(leitor.result).split(",")[1] || "");
    leitor.onerror = () => reject(leitor.error);
    leitor.readAsDataURL(arquivo);
  });
}

export default function QuadroPublico({ token }) {
  const [nomeQuadro, setNomeQuadro] = useState("");
  const [colunas, setColunas] = useState([]);
  const [cards, setCards] = useState([]);
  const [checklist, setChecklist] = useState([]);
  const [anexos, setAnexos] = useState([]);

  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState("");

  const [nomeFiscal, setNomeFiscal] = useState(() => {
    try {
      return sessionStorage.getItem(CHAVE_NOME_SESSAO) || "";
    } catch {
      return "";
    }
  });

  const [novaPendenciaColunaId, setNovaPendenciaColunaId] = useState(null);
  const [tituloNovaPendencia, setTituloNovaPendencia] = useState("");
  const [descricaoNovaPendencia, setDescricaoNovaPendencia] = useState("");
  const [prazoNovaPendencia, setPrazoNovaPendencia] = useState("");
  const [enviandoPendencia, setEnviandoPendencia] = useState(false);

  const [cardAbertoId, setCardAbertoId] = useState(null);
  const [enviandoAnexo, setEnviandoAnexo] = useState(false);
  const [erroModal, setErroModal] = useState("");
  const inputAnexoRef = useRef(null);

  const carregar = useCallback(async () => {
    setCarregando(true);
    setErro("");
    try {
      const { data, error } = await supabase.functions.invoke("quadro-publico", {
        body: { acao: "carregar", token },
      });
      if (error) throw error;
      if (data?.erro) throw new Error(data.erro);

      setNomeQuadro(data.quadro?.nome || "Quadro");
      setColunas(data.colunas || []);
      setCards(data.cards || []);
      setChecklist(data.checklist || []);
      setAnexos(data.anexos || []);
    } catch (erroCarregamento) {
      console.error("Falha ao carregar o quadro compartilhado:", erroCarregamento);
      setErro(erroCarregamento.message || "Este link é inválido ou foi desativado.");
    } finally {
      setCarregando(false);
    }
  }, [token]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    carregar();
  }, [carregar]);

  useEffect(() => {
    try {
      if (nomeFiscal.trim()) sessionStorage.setItem(CHAVE_NOME_SESSAO, nomeFiscal.trim());
    } catch {
      // armazenamento indisponível (ex.: navegação privada) — segue sem lembrar o nome
    }
  }, [nomeFiscal]);

  const cardsPorColuna = useMemo(() => {
    const mapa = new Map();
    for (const coluna of colunas) mapa.set(coluna.id, []);
    for (const card of cards) {
      if (!mapa.has(card.coluna_id)) mapa.set(card.coluna_id, []);
      mapa.get(card.coluna_id).push(card);
    }
    for (const lista of mapa.values()) lista.sort((a, b) => a.ordem - b.ordem);
    return mapa;
  }, [colunas, cards]);

  const cardAberto = useMemo(() => cards.find((c) => c.id === cardAbertoId) || null, [cards, cardAbertoId]);
  const checklistDoCardAberto = useMemo(
    () => checklist.filter((i) => i.card_id === cardAbertoId),
    [checklist, cardAbertoId]
  );
  const anexosDoCardAberto = useMemo(() => anexos.filter((a) => a.card_id === cardAbertoId), [anexos, cardAbertoId]);

  function abrirFormularioPendencia(colunaId) {
    setNovaPendenciaColunaId(colunaId);
    setTituloNovaPendencia("");
    setDescricaoNovaPendencia("");
    setPrazoNovaPendencia("");
  }

  async function criarPendencia(evento, colunaId) {
    evento.preventDefault();
    const titulo = tituloNovaPendencia.trim();
    const nome = nomeFiscal.trim();
    if (!nome) {
      setErro("Informe seu nome antes de registrar uma pendência.");
      return;
    }
    if (!titulo) return;

    setEnviandoPendencia(true);
    setErro("");
    try {
      const { data, error } = await supabase.functions.invoke("quadro-publico", {
        body: {
          acao: "criar_card",
          token,
          coluna_id: colunaId,
          titulo,
          descricao: descricaoNovaPendencia.trim() || null,
          data_prazo: prazoNovaPendencia || null,
          nome_fiscal: nome,
        },
      });
      if (error) throw error;
      if (data?.erro) throw new Error(data.erro);

      setCards((atuais) => [...atuais, data.card]);
      setNovaPendenciaColunaId(null);
    } catch (erroEnvio) {
      console.error("Falha ao registrar pendência:", erroEnvio);
      setErro(erroEnvio.message || "Não foi possível registrar a pendência.");
    } finally {
      setEnviandoPendencia(false);
    }
  }

  async function abrirCard(card) {
    setCardAbertoId(card.id);
    setErroModal("");
  }

  function fecharCard() {
    setCardAbertoId(null);
    setErroModal("");
  }

  async function enviarAnexo(evento) {
    const arquivo = evento.target.files?.[0];
    evento.target.value = "";
    if (!arquivo || !cardAberto) return;

    if (arquivo.size > LIMITE_ANEXO_BYTES) {
      setErroModal("O arquivo deve ter no máximo 6 MB.");
      return;
    }

    setEnviandoAnexo(true);
    setErroModal("");
    try {
      const conteudoBase64 = await arquivoParaBase64(arquivo);
      const { data, error } = await supabase.functions.invoke("quadro-publico", {
        body: {
          acao: "anexar_foto",
          token,
          card_id: cardAberto.id,
          nome_arquivo: arquivo.name,
          tipo: arquivo.type || null,
          conteudo_base64: conteudoBase64,
          nome_fiscal: nomeFiscal.trim(),
        },
      });
      if (error) throw error;
      if (data?.erro) throw new Error(data.erro);

      setAnexos((atuais) => [...atuais, data.anexo]);
    } catch (erroEnvio) {
      console.error("Falha ao enviar anexo:", erroEnvio);
      setErroModal(erroEnvio.message || "Não foi possível enviar este arquivo.");
    } finally {
      setEnviandoAnexo(false);
    }
  }

  async function baixarAnexo(anexo) {
    try {
      const { data, error } = await supabase.functions.invoke("quadro-publico", {
        body: { acao: "baixar_anexo", token, anexo_id: anexo.id },
      });
      if (error) throw error;
      if (data?.erro) throw new Error(data.erro);
      window.open(data.url, "_blank", "noopener,noreferrer");
    } catch (erroDownload) {
      console.error("Falha ao abrir anexo:", erroDownload);
      setErroModal("Não foi possível abrir este arquivo.");
    }
  }

  async function aoTerminarArrastar(resultado) {
    const { source, destination, draggableId } = resultado;
    if (!destination) return;
    if (source.droppableId === destination.droppableId && source.index === destination.index) return;

    const colunaOrigemId = Number(source.droppableId.replace("coluna-", ""));
    const colunaDestinoId = Number(destination.droppableId.replace("coluna-", ""));
    const cardId = Number(draggableId.replace("card-", ""));

    const listaOrigem = Array.from(cardsPorColuna.get(colunaOrigemId) || []);
    const [cardMovido] = listaOrigem.splice(source.index, 1);

    const listaDestino =
      colunaOrigemId === colunaDestinoId ? listaOrigem : Array.from(cardsPorColuna.get(colunaDestinoId) || []);
    listaDestino.splice(destination.index, 0, { ...cardMovido, coluna_id: colunaDestinoId });

    const idsOrigem = new Set(listaOrigem.map((c) => c.id));
    const idsDestino = new Set(listaDestino.map((c) => c.id));
    setCards((atuais) => [
      ...atuais.filter((c) => !idsOrigem.has(c.id) && !idsDestino.has(c.id)),
      ...(colunaOrigemId === colunaDestinoId ? [] : listaOrigem.map((c, indice) => ({ ...c, ordem: indice + 1 }))),
      ...listaDestino.map((c, indice) => ({ ...c, ordem: indice + 1, coluna_id: colunaDestinoId })),
    ]);

    try {
      const { data, error } = await supabase.functions.invoke("quadro-publico", {
        body: { acao: "mover_card", token, card_id: cardId, coluna_destino_id: colunaDestinoId, ordem: destination.index + 1 },
      });
      if (error) throw error;
      if (data?.erro) throw new Error(data.erro);

      const itensParaReordenar = [
        ...(colunaOrigemId === colunaDestinoId ? [] : listaOrigem.map((c, indice) => ({ id: c.id, ordem: indice + 1 }))),
        ...listaDestino.filter((c) => c.id !== cardId).map((c, indice) => ({ id: c.id, ordem: indice + 1 })),
      ];
      if (itensParaReordenar.length) {
        await supabase.functions.invoke("quadro-publico", { body: { acao: "reordenar", token, itens: itensParaReordenar } });
      }
    } catch (erroMover) {
      console.error("Falha ao mover pendência:", erroMover);
      setErro(erroMover.message || "Não foi possível mover esta pendência. Atualizando...");
      carregar();
    }
  }

  if (carregando) {
    return (
      <div className="quadro-publico-fundo">
        <div className="quadro-pagina">
          <p className="quadro-carregando">Carregando quadro...</p>
        </div>
      </div>
    );
  }

  if (erro && !colunas.length && !cards.length) {
    return (
      <div className="quadro-publico-fundo">
        <div className="quadro-publico-erro-tela">
          <FaTrello />
          <p>{erro}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="quadro-publico-fundo">
      <div className="quadro-pagina">
        <header className="quadro-cabecalho quadro-publico-cabecalho">
          <h1>{nomeQuadro}</h1>
          <p>Quadro compartilhado — você pode ver as tarefas e registrar pendências.</p>
        </header>

        <div className="quadro-publico-identificacao">
          <label htmlFor="quadro-publico-nome">Seu nome</label>
          <input
            id="quadro-publico-nome"
            type="text"
            placeholder="Como podemos te identificar?"
            value={nomeFiscal}
            onChange={(e) => setNomeFiscal(e.target.value)}
          />
        </div>

        {erro && <p className="quadro-erro" role="alert">{erro}</p>}

        <DragDropContext onDragEnd={aoTerminarArrastar}>
          <div className="quadro-colunas">
            {colunas.map((coluna) => {
              const cardsDaColuna = cardsPorColuna.get(coluna.id) || [];
              return (
                <div className="quadro-coluna" key={coluna.id}>
                  <div className="quadro-coluna-cabecalho">
                    <h2>{coluna.nome}</h2>
                    <span className="quadro-coluna-contagem">{cardsDaColuna.length}</span>
                  </div>

                  <Droppable droppableId={`coluna-${coluna.id}`} type="CARD">
                    {(providerCards, snapshotCards) => (
                      <div
                        className={"quadro-coluna-cards" + (snapshotCards.isDraggingOver ? " quadro-coluna-cards-sobre" : "")}
                        ref={providerCards.innerRef}
                        {...providerCards.droppableProps}
                      >
                        {cardsDaColuna.map((card, indiceCard) => (
                          <Draggable
                            key={card.id}
                            draggableId={`card-${card.id}`}
                            index={indiceCard}
                            isDragDisabled={!card.pode_mover}
                          >
                            {(providerCard, snapshotCard) => (
                              <div
                                className={
                                  "quadro-card" +
                                  (snapshotCard.isDragging ? " quadro-card-arrastando" : "") +
                                  (card.pode_mover ? " quadro-card-pendencia" : "")
                                }
                                ref={providerCard.innerRef}
                                {...providerCard.draggableProps}
                                {...providerCard.dragHandleProps}
                                onClick={() => abrirCard(card)}
                              >
                                <p className="quadro-card-titulo">{card.titulo}</p>
                                <div className="quadro-card-rodape">
                                  {card.data_prazo && (
                                    <span className="quadro-card-prazo">
                                      <FaRegCalendarAlt /> {formatarData(card.data_prazo)}
                                    </span>
                                  )}
                                  {card.pode_mover && <span className="quadro-publico-etiqueta-pendencia">Pendência</span>}
                                </div>
                              </div>
                            )}
                          </Draggable>
                        ))}
                        {providerCards.placeholder}

                        {novaPendenciaColunaId === coluna.id ? (
                          <form className="quadro-novo-card-form" onSubmit={(e) => criarPendencia(e, coluna.id)}>
                            <input
                              type="text"
                              autoFocus
                              placeholder="Título da pendência..."
                              value={tituloNovaPendencia}
                              onChange={(e) => setTituloNovaPendencia(e.target.value)}
                            />
                            <textarea
                              rows={2}
                              placeholder="Descreva a pendência (opcional)..."
                              value={descricaoNovaPendencia}
                              onChange={(e) => setDescricaoNovaPendencia(e.target.value)}
                            />
                            <input
                              type="date"
                              value={prazoNovaPendencia}
                              onChange={(e) => setPrazoNovaPendencia(e.target.value)}
                            />
                            <div className="quadro-novo-card-acoes">
                              <button type="submit" className="quadro-novo-card-confirmar" disabled={enviandoPendencia}>
                                {enviandoPendencia ? "Enviando..." : "Registrar"}
                              </button>
                              <button
                                type="button"
                                className="quadro-novo-card-cancelar"
                                onClick={() => setNovaPendenciaColunaId(null)}
                              >
                                <FaTimes />
                              </button>
                            </div>
                          </form>
                        ) : (
                          <button type="button" className="quadro-adicionar-card" onClick={() => abrirFormularioPendencia(coluna.id)}>
                            <FaPlus /> Registrar pendência
                          </button>
                        )}
                      </div>
                    )}
                  </Droppable>
                </div>
              );
            })}
          </div>
        </DragDropContext>
      </div>

      {cardAberto && (
        <div className="quadro-modal-fundo" onClick={fecharCard}>
          <div className="quadro-modal" onClick={(e) => e.stopPropagation()}>
            <div className="quadro-modal-cabecalho">
              <h2 className="quadro-publico-modal-titulo">{cardAberto.titulo}</h2>
              <button type="button" className="quadro-modal-fechar" onClick={fecharCard} aria-label="Fechar">
                <FaTimes />
              </button>
            </div>

            {erroModal && <p className="quadro-erro" role="alert">{erroModal}</p>}

            <div className="quadro-modal-corpo">
              {cardAberto.descricao && (
                <div className="quadro-modal-campo">
                  <label>Descrição</label>
                  <p className="quadro-publico-texto">{cardAberto.descricao}</p>
                </div>
              )}

              <div className="quadro-modal-linha">
                {cardAberto.responsavel_nome && (
                  <div className="quadro-modal-campo">
                    <label>Responsável</label>
                    <p className="quadro-publico-texto">{cardAberto.responsavel_nome}</p>
                  </div>
                )}
                {cardAberto.data_prazo && (
                  <div className="quadro-modal-campo">
                    <label>Prazo</label>
                    <p className="quadro-publico-texto">{formatarData(cardAberto.data_prazo)}</p>
                  </div>
                )}
                {cardAberto.criado_por_nome && (
                  <div className="quadro-modal-campo">
                    <label>Criado por</label>
                    <p className="quadro-publico-texto">{cardAberto.criado_por_nome}</p>
                  </div>
                )}
              </div>

              {checklistDoCardAberto.length > 0 && (
                <div className="quadro-modal-campo">
                  <h3>Checklist</h3>
                  <ul className="quadro-checklist-lista">
                    {checklistDoCardAberto.map((item) => (
                      <li key={item.id} className={item.concluido ? "quadro-checklist-concluido" : ""}>
                        <span className="quadro-checklist-marcar">{item.concluido ? <FaCheckSquare /> : <FaRegSquare />}</span>
                        <span>{item.texto}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="quadro-modal-campo">
                <h3>Anexos</h3>
                <ul className="quadro-anexos-lista">
                  {anexosDoCardAberto.map((anexo) => (
                    <li key={anexo.id}>
                      <FaPaperclip />
                      <button type="button" className="quadro-anexo-nome" onClick={() => baixarAnexo(anexo)}>
                        {anexo.nome_arquivo}
                      </button>
                    </li>
                  ))}
                  {!anexosDoCardAberto.length && <li className="quadro-publico-sem-anexos">Nenhum anexo ainda.</li>}
                </ul>

                {cardAberto.pode_mover && (
                  <>
                    <input type="file" ref={inputAnexoRef} onChange={enviarAnexo} accept="image/*" hidden />
                    <button
                      type="button"
                      className="quadro-adicionar-anexo"
                      onClick={() => inputAnexoRef.current?.click()}
                      disabled={enviandoAnexo}
                    >
                      <FaPaperclip /> {enviandoAnexo ? "Enviando..." : "Anexar foto"}
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
