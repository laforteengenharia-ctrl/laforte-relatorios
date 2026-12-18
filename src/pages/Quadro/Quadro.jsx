import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DragDropContext, Draggable, Droppable } from "@hello-pangea/dnd";
import {
  FaPlus,
  FaTimes,
  FaTrash,
  FaPaperclip,
  FaRegCalendarAlt,
  FaCheckSquare,
  FaRegSquare,
  FaEllipsisH,
  FaDownload,
  FaUserCircle,
  FaArrowLeft,
  FaTrello,
  FaShareAlt,
  FaCopy,
} from "react-icons/fa";

import { supabase } from "../../services/supabase";

import "./Quadro.css";

const BUCKET_ANEXOS = "quadro-anexos";
const LIMITE_ANEXO_BYTES = 20 * 1024 * 1024; // 20 MB

function formatarData(dataIso) {
  if (!dataIso) return "";
  const [ano, mes, dia] = dataIso.split("-");
  return `${dia}/${mes}/${ano}`;
}

function prazoEstaAtrasado(dataIso, concluido) {
  if (!dataIso || concluido) return false;
  const hoje = new Date();
  hoje.setHours(0, 0, 0, 0);
  const prazo = new Date(dataIso + "T00:00:00");
  return prazo < hoje;
}

function formatarTamanho(bytes) {
  if (!bytes && bytes !== 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function nomeOuEmail(perfil) {
  if (!perfil) return "";
  return perfil.nome?.trim() || perfil.email || "";
}

function iniciais(texto) {
  if (!texto) return "?";
  const partes = texto.trim().split(/\s+/).filter(Boolean);
  if (!partes.length) return "?";
  if (partes.length === 1) return partes[0].slice(0, 2).toUpperCase();
  return (partes[0][0] + partes[partes.length - 1][0]).toUpperCase();
}

export default function Quadro() {
  // =====================================================
  // QUADROS (lista de quadros / quadro selecionado)
  // =====================================================

  const [quadros, setQuadros] = useState([]);
  const [quadroSelecionadoId, setQuadroSelecionadoId] = useState(null);
  const [carregandoQuadros, setCarregandoQuadros] = useState(true);
  const [erroQuadros, setErroQuadros] = useState("");

  const [novoQuadroAberto, setNovoQuadroAberto] = useState(false);
  const [nomeNovoQuadro, setNomeNovoQuadro] = useState("");
  const [quadroEditandoId, setQuadroEditandoId] = useState(null);
  const [nomeQuadroEditando, setNomeQuadroEditando] = useState("");
  const [menuQuadroAbertoId, setMenuQuadroAbertoId] = useState(null);

  const [painelCompartilharAberto, setPainelCompartilharAberto] = useState(false);
  const [linkCopiado, setLinkCopiado] = useState(false);

  // =====================================================
  // CONTEÚDO DO QUADRO SELECIONADO (colunas / cards / perfis)
  // =====================================================

  const [colunas, setColunas] = useState([]);
  const [cards, setCards] = useState([]);
  const [perfis, setPerfis] = useState([]);
  const [usuarioAtualId, setUsuarioAtualId] = useState(null);

  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState("");

  const [novaColunaAberta, setNovaColunaAberta] = useState(false);
  const [nomeNovaColuna, setNomeNovaColuna] = useState("");

  const [colunaEditandoId, setColunaEditandoId] = useState(null);
  const [nomeColunaEditando, setNomeColunaEditando] = useState("");
  const [menuColunaAbertoId, setMenuColunaAbertoId] = useState(null);

  const [novoCardColunaId, setNovoCardColunaId] = useState(null);
  const [tituloNovoCard, setTituloNovoCard] = useState("");

  const [cardAbertoId, setCardAbertoId] = useState(null);
  const [checklistDoCard, setChecklistDoCard] = useState([]);
  const [anexosDoCard, setAnexosDoCard] = useState([]);
  const [carregandoDetalhe, setCarregandoDetalhe] = useState(false);
  const [novoItemChecklist, setNovoItemChecklist] = useState("");
  const [enviandoAnexo, setEnviandoAnexo] = useState(false);
  const [erroDetalhe, setErroDetalhe] = useState("");

  const inputAnexoRef = useRef(null);

  // =====================================================
  // CARREGAR LISTA DE QUADROS
  // =====================================================

  const carregarQuadros = useCallback(async (mostrarCarregando = true) => {
    if (mostrarCarregando) setCarregandoQuadros(true);
    setErroQuadros("");
    try {
      const { data, error } = await supabase.from("quadros").select("*").order("ordem", { ascending: true });
      if (error) throw error;
      setQuadros(data || []);
    } catch (erroCarregamento) {
      console.error("Falha ao carregar os quadros:", erroCarregamento);
      setErroQuadros(erroCarregamento.message || "Não foi possível carregar os quadros.");
    } finally {
      if (mostrarCarregando) setCarregandoQuadros(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    carregarQuadros();
    supabase.auth.getUser().then(({ data }) => setUsuarioAtualId(data?.user?.id || null));
  }, [carregarQuadros]);

  const quadroSelecionado = useMemo(
    () => quadros.find((q) => q.id === quadroSelecionadoId) || null,
    [quadros, quadroSelecionadoId]
  );

  // =====================================================
  // CARREGAR CONTEÚDO DO QUADRO SELECIONADO
  // =====================================================

  const carregarQuadroAtual = useCallback(async (mostrarCarregando = true) => {
    if (!quadroSelecionadoId) return;
    if (mostrarCarregando) setCarregando(true);
    setErro("");
    try {
      const [{ data: colunasData, error: erroColunas }, { data: perfisData, error: erroPerfis }] = await Promise.all([
        supabase
          .from("quadro_colunas")
          .select("*")
          .eq("quadro_id", quadroSelecionadoId)
          .order("ordem", { ascending: true }),
        supabase.from("perfis_usuarios").select("*").order("nome", { ascending: true }),
      ]);

      if (erroColunas) throw erroColunas;
      if (erroPerfis) throw erroPerfis;

      const colunaIds = (colunasData || []).map((c) => c.id);
      let cardsData = [];
      if (colunaIds.length) {
        const { data, error: erroCards } = await supabase
          .from("quadro_cards")
          .select("*")
          .in("coluna_id", colunaIds)
          .order("ordem", { ascending: true });
        if (erroCards) throw erroCards;
        cardsData = data || [];
      }

      setColunas(colunasData || []);
      setCards(cardsData);
      setPerfis(perfisData || []);
    } catch (erroCarregamento) {
      console.error("Falha ao carregar o quadro:", erroCarregamento);
      setErro(erroCarregamento.message || "Não foi possível carregar o quadro.");
    } finally {
      if (mostrarCarregando) setCarregando(false);
    }
  }, [quadroSelecionadoId]);

  useEffect(() => {
    if (!quadroSelecionadoId) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    carregarQuadroAtual();
  }, [quadroSelecionadoId, carregarQuadroAtual]);

  // Mantém tudo atualizado quando outra pessoa mexe no quadro (cria/renomeia
  // quadros, colunas ou cards), sem precisar recarregar a página manualmente.
  useEffect(() => {
    const canal = supabase
      .channel("quadro-realtime")
      .on("postgres_changes", { event: "*", schema: "public", table: "quadros" }, () => carregarQuadros(false))
      .on("postgres_changes", { event: "*", schema: "public", table: "quadro_colunas" }, () => {
        if (quadroSelecionadoId) carregarQuadroAtual(false);
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "quadro_cards" }, () => {
        if (quadroSelecionadoId) carregarQuadroAtual(false);
      })
      .subscribe();
    return () => {
      supabase.removeChannel(canal);
    };
  }, [carregarQuadros, carregarQuadroAtual, quadroSelecionadoId]);

  // Fecha o menu "..." do quadro, da coluna, ou o painel de compartilhamento
  // ao clicar fora.
  useEffect(() => {
    if (!menuQuadroAbertoId && !menuColunaAbertoId && !painelCompartilharAberto) return undefined;
    function aoClicarFora() {
      setMenuQuadroAbertoId(null);
      setMenuColunaAbertoId(null);
      setPainelCompartilharAberto(false);
    }
    document.addEventListener("click", aoClicarFora);
    return () => document.removeEventListener("click", aoClicarFora);
  }, [menuQuadroAbertoId, menuColunaAbertoId, painelCompartilharAberto]);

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

  const perfisPorId = useMemo(() => {
    const mapa = new Map();
    for (const perfil of perfis) mapa.set(perfil.id, perfil);
    return mapa;
  }, [perfis]);

  const cardAberto = useMemo(() => cards.find((c) => c.id === cardAbertoId) || null, [cards, cardAbertoId]);

  // =====================================================
  // QUADROS: abrir, criar, renomear, excluir
  // =====================================================

  function abrirQuadro(quadro) {
    setColunas([]);
    setCards([]);
    setErro("");
    setQuadroSelecionadoId(quadro.id);
  }

  function voltarParaQuadros() {
    setQuadroSelecionadoId(null);
    setColunas([]);
    setCards([]);
    fecharCard();
  }

  async function criarQuadro(evento) {
    evento.preventDefault();
    const nome = nomeNovoQuadro.trim();
    if (!nome) return;

    const proximaOrdem = quadros.length ? Math.max(...quadros.map((q) => q.ordem)) + 1 : 1;
    const { data, error } = await supabase.from("quadros").insert({ nome, ordem: proximaOrdem }).select().single();

    if (error) {
      console.error("Falha ao criar quadro:", error);
      setErroQuadros("Não foi possível criar o quadro.");
      return;
    }

    setQuadros((atuais) => [...atuais, data]);
    setNomeNovoQuadro("");
    setNovoQuadroAberto(false);
  }

  function iniciarEdicaoQuadro(quadro) {
    setMenuQuadroAbertoId(null);
    setQuadroEditandoId(quadro.id);
    setNomeQuadroEditando(quadro.nome);
  }

  async function salvarNomeQuadro(quadroId) {
    const nome = nomeQuadroEditando.trim();
    setQuadroEditandoId(null);
    if (!nome) return;

    const quadroAtual = quadros.find((q) => q.id === quadroId);
    if (quadroAtual && quadroAtual.nome === nome) return;

    setQuadros((atuais) => atuais.map((q) => (q.id === quadroId ? { ...q, nome } : q)));
    const { error } = await supabase.from("quadros").update({ nome }).eq("id", quadroId);
    if (error) {
      console.error("Falha ao renomear quadro:", error);
      setErroQuadros("Não foi possível renomear o quadro.");
      carregarQuadros(false);
    }
  }

  async function excluirQuadro(quadro) {
    setMenuQuadroAbertoId(null);
    if (
      !window.confirm(
        `Excluir o quadro "${quadro.nome}"? Todas as colunas e cards dele serão excluídos junto, sem volta.`
      )
    )
      return;

    const anteriores = quadros;
    setQuadros((atuais) => atuais.filter((q) => q.id !== quadro.id));

    const { error } = await supabase.from("quadros").delete().eq("id", quadro.id);
    if (error) {
      console.error("Falha ao excluir quadro:", error);
      setErroQuadros("Não foi possível excluir o quadro.");
      setQuadros(anteriores);
      return;
    }

    if (quadroSelecionadoId === quadro.id) voltarParaQuadros();
  }

  // =====================================================
  // COMPARTILHAMENTO PÚBLICO (link para o fiscal do contrato)
  // =====================================================

  const linkPublicoAtual = quadroSelecionado
    ? `${window.location.origin}${window.location.pathname}?pendencia=${quadroSelecionado.token_publico}`
    : "";

  async function alternarLinkPublico(ativo) {
    if (!quadroSelecionado) return;
    const quadroId = quadroSelecionado.id;
    setQuadros((atuais) => atuais.map((q) => (q.id === quadroId ? { ...q, link_publico_ativo: ativo } : q)));
    const { error } = await supabase.from("quadros").update({ link_publico_ativo: ativo }).eq("id", quadroId);
    if (error) {
      console.error("Falha ao atualizar o compartilhamento:", error);
      setErro("Não foi possível atualizar o compartilhamento.");
      carregarQuadros(false);
    }
  }

  async function gerarNovoLinkPublico() {
    if (!quadroSelecionado) return;
    if (!window.confirm("Gerar um novo link vai invalidar o link anterior — quem já tiver o link antigo perde o acesso. Continuar?")) return;

    const quadroId = quadroSelecionado.id;
    const novoToken = crypto.randomUUID();
    setQuadros((atuais) => atuais.map((q) => (q.id === quadroId ? { ...q, token_publico: novoToken } : q)));
    const { error } = await supabase.from("quadros").update({ token_publico: novoToken }).eq("id", quadroId);
    if (error) {
      console.error("Falha ao gerar novo link:", error);
      setErro("Não foi possível gerar um novo link.");
      carregarQuadros(false);
    }
  }

  async function copiarLinkPublico() {
    try {
      await navigator.clipboard.writeText(linkPublicoAtual);
      setLinkCopiado(true);
      setTimeout(() => setLinkCopiado(false), 2000);
    } catch (erroCopia) {
      console.error("Falha ao copiar o link:", erroCopia);
    }
  }

  // =====================================================
  // COLUNAS: criar, renomear, excluir, reordenar
  // =====================================================

  async function criarColuna(evento) {
    evento.preventDefault();
    const nome = nomeNovaColuna.trim();
    if (!nome || !quadroSelecionadoId) return;

    const proximaOrdem = colunas.length ? Math.max(...colunas.map((c) => c.ordem)) + 1 : 1;
    const { data, error } = await supabase
      .from("quadro_colunas")
      .insert({ nome, ordem: proximaOrdem, quadro_id: quadroSelecionadoId })
      .select()
      .single();

    if (error) {
      console.error("Falha ao criar coluna:", error);
      setErro("Não foi possível criar a coluna.");
      return;
    }

    setColunas((atuais) => [...atuais, data]);
    setNomeNovaColuna("");
    setNovaColunaAberta(false);
  }

  function iniciarEdicaoColuna(coluna) {
    setMenuColunaAbertoId(null);
    setColunaEditandoId(coluna.id);
    setNomeColunaEditando(coluna.nome);
  }

  async function salvarNomeColuna(colunaId) {
    const nome = nomeColunaEditando.trim();
    setColunaEditandoId(null);
    if (!nome) return;

    const colunaAtual = colunas.find((c) => c.id === colunaId);
    if (colunaAtual && colunaAtual.nome === nome) return;

    setColunas((atuais) => atuais.map((c) => (c.id === colunaId ? { ...c, nome } : c)));
    const { error } = await supabase.from("quadro_colunas").update({ nome }).eq("id", colunaId);
    if (error) {
      console.error("Falha ao renomear coluna:", error);
      setErro("Não foi possível renomear a coluna.");
      carregarQuadroAtual(false);
    }
  }

  async function excluirColuna(coluna) {
    setMenuColunaAbertoId(null);
    const qtdCards = (cardsPorColuna.get(coluna.id) || []).length;
    const aviso = qtdCards
      ? `A coluna "${coluna.nome}" tem ${qtdCards} card${qtdCards > 1 ? "s" : ""}. Excluir a coluna exclui também todos os cards dela, sem volta. Deseja continuar?`
      : `Excluir a coluna "${coluna.nome}"?`;
    if (!window.confirm(aviso)) return;

    const colunasAnteriores = colunas;
    const cardsAnteriores = cards;
    setColunas((atuais) => atuais.filter((c) => c.id !== coluna.id));
    setCards((atuais) => atuais.filter((c) => c.coluna_id !== coluna.id));

    const { error } = await supabase.from("quadro_colunas").delete().eq("id", coluna.id);
    if (error) {
      console.error("Falha ao excluir coluna:", error);
      setErro("Não foi possível excluir a coluna.");
      setColunas(colunasAnteriores);
      setCards(cardsAnteriores);
    }
  }

  // =====================================================
  // CARDS: criar, abrir, salvar campos, excluir
  // =====================================================

  function abrirFormularioNovoCard(colunaId) {
    setNovoCardColunaId(colunaId);
    setTituloNovoCard("");
  }

  async function criarCard(evento, colunaId) {
    evento.preventDefault();
    const titulo = tituloNovoCard.trim();
    if (!titulo) {
      setNovoCardColunaId(null);
      return;
    }

    const cardsDaColuna = cardsPorColuna.get(colunaId) || [];
    const proximaOrdem = cardsDaColuna.length ? Math.max(...cardsDaColuna.map((c) => c.ordem)) + 1 : 1;

    const { data, error } = await supabase
      .from("quadro_cards")
      .insert({ coluna_id: colunaId, titulo, ordem: proximaOrdem, criado_por: usuarioAtualId })
      .select()
      .single();

    if (error) {
      console.error("Falha ao criar card:", error);
      setErro("Não foi possível criar o card.");
      return;
    }

    setCards((atuais) => [...atuais, data]);
    setTituloNovoCard("");
    // Mantém o formulário aberto para lançar vários cards seguidos, como no Trello.
  }

  async function abrirCard(card) {
    setCardAbertoId(card.id);
    setErroDetalhe("");
    setCarregandoDetalhe(true);
    try {
      const [{ data: itensChecklist, error: erroChecklist }, { data: anexos, error: erroAnexos }] = await Promise.all([
        supabase.from("quadro_checklist_itens").select("*").eq("card_id", card.id).order("ordem", { ascending: true }),
        supabase.from("quadro_anexos").select("*").eq("card_id", card.id).order("created_at", { ascending: true }),
      ]);
      if (erroChecklist) throw erroChecklist;
      if (erroAnexos) throw erroAnexos;
      setChecklistDoCard(itensChecklist || []);
      setAnexosDoCard(anexos || []);
    } catch (erroCarregamento) {
      console.error("Falha ao carregar detalhes do card:", erroCarregamento);
      setErroDetalhe("Não foi possível carregar os detalhes deste card.");
    } finally {
      setCarregandoDetalhe(false);
    }
  }

  function fecharCard() {
    setCardAbertoId(null);
    setChecklistDoCard([]);
    setAnexosDoCard([]);
    setNovoItemChecklist("");
    setErroDetalhe("");
  }

  async function atualizarCampoCard(campo, valor) {
    if (!cardAberto) return;
    setCards((atuais) => atuais.map((c) => (c.id === cardAberto.id ? { ...c, [campo]: valor } : c)));
    const { error } = await supabase
      .from("quadro_cards")
      .update({ [campo]: valor, updated_at: new Date().toISOString() })
      .eq("id", cardAberto.id);
    if (error) {
      console.error(`Falha ao salvar "${campo}" do card:`, error);
      setErroDetalhe("Não foi possível salvar essa alteração. Tente novamente.");
      carregarQuadroAtual(false);
    }
  }

  async function excluirCard(card) {
    if (!window.confirm(`Excluir o card "${card.titulo}"? Esta ação não pode ser desfeita.`)) return;
    const cardsAnteriores = cards;
    setCards((atuais) => atuais.filter((c) => c.id !== card.id));
    if (cardAbertoId === card.id) fecharCard();

    const { error } = await supabase.from("quadro_cards").delete().eq("id", card.id);
    if (error) {
      console.error("Falha ao excluir card:", error);
      setErro("Não foi possível excluir o card.");
      setCards(cardsAnteriores);
    }
  }

  // =====================================================
  // CHECKLIST
  // =====================================================

  async function adicionarItemChecklist(evento) {
    evento.preventDefault();
    const texto = novoItemChecklist.trim();
    if (!texto || !cardAberto) return;

    const proximaOrdem = checklistDoCard.length ? Math.max(...checklistDoCard.map((i) => i.ordem)) + 1 : 1;
    const { data, error } = await supabase
      .from("quadro_checklist_itens")
      .insert({ card_id: cardAberto.id, texto, ordem: proximaOrdem })
      .select()
      .single();

    if (error) {
      console.error("Falha ao adicionar item do checklist:", error);
      setErroDetalhe("Não foi possível adicionar este item.");
      return;
    }
    setChecklistDoCard((atuais) => [...atuais, data]);
    setNovoItemChecklist("");
  }

  async function alternarItemChecklist(item) {
    setChecklistDoCard((atuais) => atuais.map((i) => (i.id === item.id ? { ...i, concluido: !i.concluido } : i)));
    const { error } = await supabase
      .from("quadro_checklist_itens")
      .update({ concluido: !item.concluido })
      .eq("id", item.id);
    if (error) {
      console.error("Falha ao atualizar item do checklist:", error);
      setErroDetalhe("Não foi possível salvar o checklist.");
    }
  }

  async function excluirItemChecklist(item) {
    const anteriores = checklistDoCard;
    setChecklistDoCard((atuais) => atuais.filter((i) => i.id !== item.id));
    const { error } = await supabase.from("quadro_checklist_itens").delete().eq("id", item.id);
    if (error) {
      console.error("Falha ao excluir item do checklist:", error);
      setErroDetalhe("Não foi possível excluir este item.");
      setChecklistDoCard(anteriores);
    }
  }

  // =====================================================
  // ANEXOS
  // =====================================================

  async function enviarAnexo(evento) {
    const arquivo = evento.target.files?.[0];
    evento.target.value = "";
    if (!arquivo || !cardAberto) return;

    if (arquivo.size > LIMITE_ANEXO_BYTES) {
      setErroDetalhe("O arquivo deve ter no máximo 20 MB.");
      return;
    }

    setEnviandoAnexo(true);
    setErroDetalhe("");
    try {
      const caminho = `${cardAberto.id}/${Date.now()}-${arquivo.name}`;
      const { error: erroUpload } = await supabase.storage.from(BUCKET_ANEXOS).upload(caminho, arquivo);
      if (erroUpload) throw erroUpload;

      const { data, error: erroInsercao } = await supabase
        .from("quadro_anexos")
        .insert({
          card_id: cardAberto.id,
          nome_arquivo: arquivo.name,
          caminho_storage: caminho,
          tipo: arquivo.type || null,
          tamanho_bytes: arquivo.size,
          enviado_por: usuarioAtualId,
        })
        .select()
        .single();

      if (erroInsercao) throw erroInsercao;
      setAnexosDoCard((atuais) => [...atuais, data]);
    } catch (erroEnvio) {
      console.error("Falha ao enviar anexo:", erroEnvio);
      setErroDetalhe(erroEnvio.message || "Não foi possível enviar este arquivo.");
    } finally {
      setEnviandoAnexo(false);
    }
  }

  async function baixarAnexo(anexo) {
    const { data, error } = await supabase.storage.from(BUCKET_ANEXOS).createSignedUrl(anexo.caminho_storage, 60);
    if (error || !data?.signedUrl) {
      console.error("Falha ao gerar link do anexo:", error);
      setErroDetalhe("Não foi possível abrir este arquivo.");
      return;
    }
    window.open(data.signedUrl, "_blank", "noopener,noreferrer");
  }

  async function excluirAnexo(anexo) {
    if (!window.confirm(`Excluir o anexo "${anexo.nome_arquivo}"?`)) return;
    const anteriores = anexosDoCard;
    setAnexosDoCard((atuais) => atuais.filter((a) => a.id !== anexo.id));
    try {
      await supabase.storage.from(BUCKET_ANEXOS).remove([anexo.caminho_storage]);
      const { error } = await supabase.from("quadro_anexos").delete().eq("id", anexo.id);
      if (error) throw error;
    } catch (erroExclusao) {
      console.error("Falha ao excluir anexo:", erroExclusao);
      setErroDetalhe("Não foi possível excluir este anexo.");
      setAnexosDoCard(anteriores);
    }
  }

  // =====================================================
  // ARRASTAR E SOLTAR
  // =====================================================

  async function persistirOrdemColunas(novasColunas) {
    const atualizacoes = novasColunas.map((coluna, indice) =>
      supabase.from("quadro_colunas").update({ ordem: indice + 1 }).eq("id", coluna.id)
    );
    const resultados = await Promise.all(atualizacoes);
    const falhou = resultados.find((r) => r.error);
    if (falhou) {
      console.error("Falha ao salvar ordem das colunas:", falhou.error);
      setErro("Não foi possível salvar a nova ordem das colunas.");
      carregarQuadroAtual(false);
    }
  }

  async function persistirCardsDeColuna(colunaId, cardsDaColuna) {
    const atualizacoes = cardsDaColuna.map((card, indice) =>
      supabase.from("quadro_cards").update({ ordem: indice + 1, coluna_id: colunaId }).eq("id", card.id)
    );
    const resultados = await Promise.all(atualizacoes);
    const falhou = resultados.find((r) => r.error);
    if (falhou) {
      console.error("Falha ao salvar ordem dos cards:", falhou.error);
      setErro("Não foi possível salvar essa movimentação. Atualizando o quadro...");
      carregarQuadroAtual(false);
    }
  }

  function aoTerminarArrastar(resultado) {
    const { source, destination, type } = resultado;
    if (!destination) return;
    if (source.droppableId === destination.droppableId && source.index === destination.index) return;

    if (type === "COLUNA") {
      const novasColunas = Array.from(colunas);
      const [movida] = novasColunas.splice(source.index, 1);
      novasColunas.splice(destination.index, 0, movida);
      setColunas(novasColunas.map((c, indice) => ({ ...c, ordem: indice + 1 })));
      persistirOrdemColunas(novasColunas);
      return;
    }

    // type === "CARD"
    const colunaOrigemId = Number(source.droppableId.replace("coluna-", ""));
    const colunaDestinoId = Number(destination.droppableId.replace("coluna-", ""));

    const listaOrigem = Array.from(cardsPorColuna.get(colunaOrigemId) || []);
    const [cardMovido] = listaOrigem.splice(source.index, 1);

    if (colunaOrigemId === colunaDestinoId) {
      listaOrigem.splice(destination.index, 0, cardMovido);
      const idsAtualizados = new Set(listaOrigem.map((c) => c.id));
      setCards((atuais) => [
        ...atuais.filter((c) => !idsAtualizados.has(c.id)),
        ...listaOrigem.map((c, indice) => ({ ...c, ordem: indice + 1 })),
      ]);
      persistirCardsDeColuna(colunaOrigemId, listaOrigem);
      return;
    }

    const listaDestino = Array.from(cardsPorColuna.get(colunaDestinoId) || []);
    listaDestino.splice(destination.index, 0, { ...cardMovido, coluna_id: colunaDestinoId });

    const idsOrigem = new Set(listaOrigem.map((c) => c.id));
    const idsDestino = new Set(listaDestino.map((c) => c.id));
    setCards((atuais) => [
      ...atuais.filter((c) => !idsOrigem.has(c.id) && !idsDestino.has(c.id)),
      ...listaOrigem.map((c, indice) => ({ ...c, ordem: indice + 1 })),
      ...listaDestino.map((c, indice) => ({ ...c, ordem: indice + 1, coluna_id: colunaDestinoId })),
    ]);
    persistirCardsDeColuna(colunaOrigemId, listaOrigem);
    persistirCardsDeColuna(colunaDestinoId, listaDestino);
  }

  // =====================================================
  // RENDERIZAÇÃO: LISTA DE QUADROS
  // =====================================================

  if (!quadroSelecionadoId) {
    return (
      <div className="quadro-pagina">
        <header className="quadro-cabecalho">
          <h1>Quadro</h1>
        </header>

        {erroQuadros && <p className="quadro-erro" role="alert">{erroQuadros}</p>}

        {carregandoQuadros ? (
          <p className="quadro-carregando">Carregando quadros...</p>
        ) : (
          <div className="quadro-lista-quadros">
            {quadros.map((quadro) => (
              <div key={quadro.id} className="quadro-tile">
                {quadroEditandoId === quadro.id ? (
                  <input
                    type="text"
                    autoFocus
                    className="quadro-tile-nome-input"
                    value={nomeQuadroEditando}
                    onChange={(e) => setNomeQuadroEditando(e.target.value)}
                    onBlur={() => salvarNomeQuadro(quadro.id)}
                    onClick={(e) => e.stopPropagation()}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") e.currentTarget.blur();
                      if (e.key === "Escape") setQuadroEditandoId(null);
                    }}
                  />
                ) : (
                  <button type="button" className="quadro-tile-abrir" onClick={() => abrirQuadro(quadro)}>
                    <FaTrello />
                    <span>{quadro.nome}</span>
                  </button>
                )}

                <div className="quadro-tile-menu-container">
                  <button
                    type="button"
                    className="quadro-tile-menu-botao"
                    onClick={(e) => {
                      e.stopPropagation();
                      setMenuQuadroAbertoId(menuQuadroAbertoId === quadro.id ? null : quadro.id);
                    }}
                    aria-label="Opções do quadro"
                  >
                    <FaEllipsisH />
                  </button>
                  {menuQuadroAbertoId === quadro.id && (
                    <div className="quadro-coluna-menu" onClick={(e) => e.stopPropagation()}>
                      <button type="button" onClick={() => iniciarEdicaoQuadro(quadro)}>Renomear</button>
                      <button type="button" className="quadro-coluna-menu-excluir" onClick={() => excluirQuadro(quadro)}>
                        <FaTrash /> Excluir quadro
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ))}

            <div className="quadro-tile quadro-tile-novo">
              {novoQuadroAberto ? (
                <form onSubmit={criarQuadro} className="quadro-nova-coluna-form">
                  <input
                    type="text"
                    autoFocus
                    placeholder="Nome do quadro..."
                    value={nomeNovoQuadro}
                    onChange={(e) => setNomeNovoQuadro(e.target.value)}
                    onKeyDown={(e) => e.key === "Escape" && setNovoQuadroAberto(false)}
                  />
                  <div className="quadro-nova-coluna-acoes">
                    <button type="submit" className="quadro-novo-card-confirmar">Adicionar</button>
                    <button type="button" className="quadro-novo-card-cancelar" onClick={() => setNovoQuadroAberto(false)}>
                      <FaTimes />
                    </button>
                  </div>
                </form>
              ) : (
                <button type="button" className="quadro-adicionar-coluna" onClick={() => setNovoQuadroAberto(true)}>
                  <FaPlus /> Novo quadro
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    );
  }

  // =====================================================
  // RENDERIZAÇÃO: QUADRO SELECIONADO (colunas e cards)
  // =====================================================

  const progressoChecklist = checklistDoCard.length
    ? `${checklistDoCard.filter((i) => i.concluido).length}/${checklistDoCard.length}`
    : "";

  return (
    <div className="quadro-pagina">
      <header className="quadro-cabecalho quadro-cabecalho-com-voltar">
        <button type="button" className="quadro-voltar-quadros" onClick={voltarParaQuadros}>
          <FaArrowLeft /> Quadros
        </button>
        <h1>{quadroSelecionado?.nome || "Quadro"}</h1>

        <div className="quadro-compartilhar-container">
          <button
            type="button"
            className="quadro-voltar-quadros"
            onClick={(e) => {
              e.stopPropagation();
              setPainelCompartilharAberto((v) => !v);
            }}
          >
            <FaShareAlt /> Compartilhar
          </button>

          {painelCompartilharAberto && quadroSelecionado && (
            <div className="quadro-compartilhar-painel" onClick={(e) => e.stopPropagation()}>
              <label className="quadro-compartilhar-toggle">
                <input
                  type="checkbox"
                  checked={!!quadroSelecionado.link_publico_ativo}
                  onChange={(e) => alternarLinkPublico(e.target.checked)}
                />
                Link de compartilhamento ativo
              </label>

              {quadroSelecionado.link_publico_ativo && (
                <>
                  <div className="quadro-compartilhar-link-linha">
                    <input type="text" readOnly value={linkPublicoAtual} onClick={(e) => e.target.select()} />
                    <button type="button" onClick={copiarLinkPublico}>
                      <FaCopy /> {linkCopiado ? "Copiado!" : "Copiar"}
                    </button>
                  </div>
                  <button type="button" className="quadro-compartilhar-gerar-novo" onClick={gerarNovoLinkPublico}>
                    Gerar novo link
                  </button>
                  <p className="quadro-compartilhar-aviso">
                    Quem tiver esse link vê este quadro e pode registrar pendências, sem precisar de login. Gerar um
                    novo link invalida o anterior.
                  </p>
                </>
              )}
            </div>
          )}
        </div>
      </header>

      {erro && <p className="quadro-erro" role="alert">{erro}</p>}

      {carregando ? (
        <p className="quadro-carregando">Carregando quadro...</p>
      ) : (
        <DragDropContext onDragEnd={aoTerminarArrastar}>
          <Droppable droppableId="board" direction="horizontal" type="COLUNA">
            {(providerQuadro) => (
              <div className="quadro-colunas" ref={providerQuadro.innerRef} {...providerQuadro.droppableProps}>
                {colunas.map((coluna, indiceColuna) => {
                  const cardsDaColuna = cardsPorColuna.get(coluna.id) || [];
                  return (
                    <Draggable key={coluna.id} draggableId={`coluna-${coluna.id}`} index={indiceColuna}>
                      {(providerColuna) => (
                        <div className="quadro-coluna" ref={providerColuna.innerRef} {...providerColuna.draggableProps}>
                          <div className="quadro-coluna-cabecalho" {...providerColuna.dragHandleProps}>
                            {colunaEditandoId === coluna.id ? (
                              <input
                                type="text"
                                autoFocus
                                className="quadro-coluna-nome-input"
                                value={nomeColunaEditando}
                                onChange={(e) => setNomeColunaEditando(e.target.value)}
                                onBlur={() => salvarNomeColuna(coluna.id)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") e.currentTarget.blur();
                                  if (e.key === "Escape") setColunaEditandoId(null);
                                }}
                              />
                            ) : (
                              <h2 onClick={() => iniciarEdicaoColuna(coluna)} title="Clique para renomear">
                                {coluna.nome}
                              </h2>
                            )}
                            <span className="quadro-coluna-contagem">{cardsDaColuna.length}</span>
                            <div className="quadro-coluna-menu-container">
                              <button
                                type="button"
                                className="quadro-coluna-menu-botao"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setMenuColunaAbertoId(menuColunaAbertoId === coluna.id ? null : coluna.id);
                                }}
                                aria-label="Opções da coluna"
                              >
                                <FaEllipsisH />
                              </button>
                              {menuColunaAbertoId === coluna.id && (
                                <div className="quadro-coluna-menu" onClick={(e) => e.stopPropagation()}>
                                  <button type="button" onClick={() => iniciarEdicaoColuna(coluna)}>Renomear</button>
                                  <button type="button" className="quadro-coluna-menu-excluir" onClick={() => excluirColuna(coluna)}>
                                    <FaTrash /> Excluir coluna
                                  </button>
                                </div>
                              )}
                            </div>
                          </div>

                          <Droppable droppableId={`coluna-${coluna.id}`} type="CARD">
                            {(providerCards, snapshotCards) => (
                              <div
                                className={"quadro-coluna-cards" + (snapshotCards.isDraggingOver ? " quadro-coluna-cards-sobre" : "")}
                                ref={providerCards.innerRef}
                                {...providerCards.droppableProps}
                              >
                                {cardsDaColuna.map((card, indiceCard) => {
                                  const responsavel = perfisPorId.get(card.responsavel_id);
                                  const atrasado = prazoEstaAtrasado(card.data_prazo, false);
                                  return (
                                    <Draggable key={card.id} draggableId={`card-${card.id}`} index={indiceCard}>
                                      {(providerCard, snapshotCard) => (
                                        <div
                                          className={"quadro-card" + (snapshotCard.isDragging ? " quadro-card-arrastando" : "")}
                                          ref={providerCard.innerRef}
                                          {...providerCard.draggableProps}
                                          {...providerCard.dragHandleProps}
                                          onClick={() => abrirCard(card)}
                                        >
                                          <p className="quadro-card-titulo">{card.titulo}</p>
                                          <div className="quadro-card-rodape">
                                            {card.data_prazo && (
                                              <span className={"quadro-card-prazo" + (atrasado ? " quadro-card-prazo-atrasado" : "")}>
                                                <FaRegCalendarAlt /> {formatarData(card.data_prazo)}
                                              </span>
                                            )}
                                            {responsavel && (
                                              <span className="quadro-card-responsavel" title={nomeOuEmail(responsavel)}>
                                                {iniciais(nomeOuEmail(responsavel))}
                                              </span>
                                            )}
                                          </div>
                                        </div>
                                      )}
                                    </Draggable>
                                  );
                                })}
                                {providerCards.placeholder}

                                {novoCardColunaId === coluna.id ? (
                                  <form className="quadro-novo-card-form" onSubmit={(e) => criarCard(e, coluna.id)}>
                                    <textarea
                                      autoFocus
                                      rows={2}
                                      placeholder="Título do card..."
                                      value={tituloNovoCard}
                                      onChange={(e) => setTituloNovoCard(e.target.value)}
                                      onKeyDown={(e) => {
                                        if (e.key === "Enter" && !e.shiftKey) {
                                          e.preventDefault();
                                          criarCard(e, coluna.id);
                                        }
                                        if (e.key === "Escape") setNovoCardColunaId(null);
                                      }}
                                    />
                                    <div className="quadro-novo-card-acoes">
                                      <button type="submit" className="quadro-novo-card-confirmar">Adicionar</button>
                                      <button type="button" className="quadro-novo-card-cancelar" onClick={() => setNovoCardColunaId(null)}>
                                        <FaTimes />
                                      </button>
                                    </div>
                                  </form>
                                ) : (
                                  <button type="button" className="quadro-adicionar-card" onClick={() => abrirFormularioNovoCard(coluna.id)}>
                                    <FaPlus /> Adicionar card
                                  </button>
                                )}
                              </div>
                            )}
                          </Droppable>
                        </div>
                      )}
                    </Draggable>
                  );
                })}
                {providerQuadro.placeholder}

                <div className="quadro-nova-coluna">
                  {novaColunaAberta ? (
                    <form onSubmit={criarColuna} className="quadro-nova-coluna-form">
                      <input
                        type="text"
                        autoFocus
                        placeholder="Nome da coluna..."
                        value={nomeNovaColuna}
                        onChange={(e) => setNomeNovaColuna(e.target.value)}
                        onKeyDown={(e) => e.key === "Escape" && setNovaColunaAberta(false)}
                      />
                      <div className="quadro-nova-coluna-acoes">
                        <button type="submit" className="quadro-novo-card-confirmar">Adicionar</button>
                        <button type="button" className="quadro-novo-card-cancelar" onClick={() => setNovaColunaAberta(false)}>
                          <FaTimes />
                        </button>
                      </div>
                    </form>
                  ) : (
                    <button type="button" className="quadro-adicionar-coluna" onClick={() => setNovaColunaAberta(true)}>
                      <FaPlus /> Nova coluna
                    </button>
                  )}
                </div>
              </div>
            )}
          </Droppable>
        </DragDropContext>
      )}

      {cardAberto && (
        <div className="quadro-modal-fundo" onClick={fecharCard}>
          <div className="quadro-modal" onClick={(e) => e.stopPropagation()}>
            <div className="quadro-modal-cabecalho">
              <input
                type="text"
                className="quadro-modal-titulo"
                defaultValue={cardAberto.titulo}
                onBlur={(e) => {
                  const valor = e.target.value.trim();
                  if (valor && valor !== cardAberto.titulo) atualizarCampoCard("titulo", valor);
                  else e.target.value = cardAberto.titulo;
                }}
              />
              <button type="button" className="quadro-modal-fechar" onClick={fecharCard} aria-label="Fechar">
                <FaTimes />
              </button>
            </div>

            {erroDetalhe && <p className="quadro-erro" role="alert">{erroDetalhe}</p>}

            <div className="quadro-modal-corpo">
              <div className="quadro-modal-campo">
                <label htmlFor="quadro-campo-descricao">Descrição</label>
                <textarea
                  id="quadro-campo-descricao"
                  rows={4}
                  placeholder="Adicione uma descrição mais detalhada..."
                  defaultValue={cardAberto.descricao || ""}
                  onBlur={(e) => {
                    const valor = e.target.value;
                    if (valor !== (cardAberto.descricao || "")) atualizarCampoCard("descricao", valor || null);
                  }}
                />
              </div>

              <div className="quadro-modal-linha">
                <div className="quadro-modal-campo">
                  <label htmlFor="quadro-campo-responsavel">Responsável</label>
                  <select
                    id="quadro-campo-responsavel"
                    value={cardAberto.responsavel_id || ""}
                    onChange={(e) => atualizarCampoCard("responsavel_id", e.target.value || null)}
                  >
                    <option value="">Ninguém</option>
                    {perfis.map((perfil) => (
                      <option key={perfil.id} value={perfil.id}>{nomeOuEmail(perfil)}</option>
                    ))}
                  </select>
                </div>

                <div className="quadro-modal-campo">
                  <label htmlFor="quadro-campo-prazo">Prazo</label>
                  <input
                    id="quadro-campo-prazo"
                    type="date"
                    value={cardAberto.data_prazo || ""}
                    onChange={(e) => atualizarCampoCard("data_prazo", e.target.value || null)}
                  />
                </div>
              </div>

              <div className="quadro-modal-campo">
                <div className="quadro-modal-secao-titulo">
                  <h3>Checklist</h3>
                  {progressoChecklist && <span className="quadro-checklist-progresso">{progressoChecklist}</span>}
                </div>
                {carregandoDetalhe ? (
                  <p className="quadro-modal-carregando">Carregando...</p>
                ) : (
                  <>
                    <ul className="quadro-checklist-lista">
                      {checklistDoCard.map((item) => (
                        <li key={item.id} className={item.concluido ? "quadro-checklist-concluido" : ""}>
                          <button type="button" className="quadro-checklist-marcar" onClick={() => alternarItemChecklist(item)}>
                            {item.concluido ? <FaCheckSquare /> : <FaRegSquare />}
                          </button>
                          <span>{item.texto}</span>
                          <button type="button" className="quadro-checklist-excluir" onClick={() => excluirItemChecklist(item)} aria-label="Excluir item">
                            <FaTimes />
                          </button>
                        </li>
                      ))}
                    </ul>
                    <form className="quadro-checklist-form" onSubmit={adicionarItemChecklist}>
                      <input
                        type="text"
                        placeholder="Adicionar item..."
                        value={novoItemChecklist}
                        onChange={(e) => setNovoItemChecklist(e.target.value)}
                      />
                      <button type="submit">Adicionar</button>
                    </form>
                  </>
                )}
              </div>

              <div className="quadro-modal-campo">
                <h3>Anexos</h3>
                {carregandoDetalhe ? (
                  <p className="quadro-modal-carregando">Carregando...</p>
                ) : (
                  <>
                    <ul className="quadro-anexos-lista">
                      {anexosDoCard.map((anexo) => (
                        <li key={anexo.id}>
                          <FaPaperclip />
                          <button type="button" className="quadro-anexo-nome" onClick={() => baixarAnexo(anexo)}>
                            {anexo.nome_arquivo}
                          </button>
                          <span className="quadro-anexo-tamanho">{formatarTamanho(anexo.tamanho_bytes)}</span>
                          <button type="button" onClick={() => baixarAnexo(anexo)} aria-label="Baixar" className="quadro-anexo-acao">
                            <FaDownload />
                          </button>
                          <button type="button" onClick={() => excluirAnexo(anexo)} aria-label="Excluir anexo" className="quadro-anexo-acao">
                            <FaTrash />
                          </button>
                        </li>
                      ))}
                    </ul>
                    <input
                      type="file"
                      ref={inputAnexoRef}
                      onChange={enviarAnexo}
                      hidden
                    />
                    <button
                      type="button"
                      className="quadro-adicionar-anexo"
                      onClick={() => inputAnexoRef.current?.click()}
                      disabled={enviandoAnexo}
                    >
                      <FaPaperclip /> {enviandoAnexo ? "Enviando..." : "Adicionar anexo"}
                    </button>
                  </>
                )}
              </div>

              <div className="quadro-modal-rodape">
                <span className="quadro-modal-criado-por">
                  {cardAberto.criado_por && perfisPorId.get(cardAberto.criado_por) && (
                    <><FaUserCircle /> Criado por {nomeOuEmail(perfisPorId.get(cardAberto.criado_por))}</>
                  )}
                </span>
                <button type="button" className="quadro-excluir-card" onClick={() => excluirCard(cardAberto)}>
                  <FaTrash /> Excluir card
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
