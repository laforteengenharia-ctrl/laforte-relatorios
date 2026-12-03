import { Fragment, useEffect, useMemo, useState } from "react";

import "./Orcamentos.css";
import { supabase } from "../../services/supabase";
import { obterTokenDrive } from "../../services/driveAuth";
import { fetchComRetentativa } from "../../utils/fetchComRetentativa";
import { GOOGLE_DRIVE_SCRIPT_URL } from "../../config/googleDriveScript";

// =====================================================
// FORMATAÇÃO
// =====================================================

function formatarMoeda(valor) {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
  }).format(Number(valor) || 0);
}

function formatarNumero(valor, casas = 2) {
  return new Intl.NumberFormat("pt-BR", {
    minimumFractionDigits: 0,
    maximumFractionDigits: casas,
  }).format(Number(valor) || 0);
}

function formatarDataHora(dataIso) {
  if (!dataIso) return "—";
  const data = new Date(dataIso);
  if (Number.isNaN(data.getTime())) return "—";
  return new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" }).format(data);
}

function gerarIdLocal() {
  return globalThis.crypto?.randomUUID?.() || (String(Date.now()) + "-" + Math.random().toString(16).slice(2));
}

// =====================================================
// CATÁLOGO DE PREÇOS (histórico de TODOS os lançamentos de custo já feitos
// em qualquer frente/contrato) — a pedido do usuário: "quero que todos os
// itens inseridos nas planilhas sejam utilizados para fazer orçamento,
// sempre com o último valor de item unitário salvo".
// =====================================================

function normalizarChaveItem(descricao) {
  return String(descricao || "").trim().toLowerCase().replace(/\s+/g, " ");
}

// Dado o conjunto de lançamentos de TODAS as frentes, monta um catálogo com
// um item por descrição (comparação sem diferenciar maiúsculas/acentuação
// de espaços), guardando sempre os dados do lançamento mais RECENTE (maior
// data) encontrado para aquela descrição.
function montarCatalogoDePrecos(lancamentos) {
  const mapa = new Map();
  lancamentos.forEach((lancamento) => {
    const descricao = String(lancamento?.descricao || "").trim();
    if (!descricao) return;
    const chave = normalizarChaveItem(descricao);
    const existente = mapa.get(chave);
    const dataLancamento = String(lancamento.data || "");
    if (!existente || dataLancamento.localeCompare(String(existente.data || "")) >= 0) {
      mapa.set(chave, {
        descricao,
        unidade: lancamento.unidade || "un",
        valor_unitario: Number(lancamento.valor_unitario) || 0,
        data: dataLancamento,
      });
    }
  });
  return Array.from(mapa.values()).sort((a, b) =>
    a.descricao.localeCompare(b.descricao, "pt-BR", { sensitivity: "base" })
  );
}

// Roda até `limite` tarefas em paralelo, uma fila de cada vez — mesmo
// utilitário usado em Gestão de Custos para não disparar uma chamada ao
// Apps Script por frente de uma só vez (o Drive tem lock/limite).
async function executarComLimite(itens, limite, tarefa) {
  const fila = [...itens];
  async function trabalhador() {
    while (fila.length) {
      const item = fila.shift();
      await tarefa(item);
    }
  }
  const trabalhadores = Array.from({ length: Math.min(limite, itens.length) }, trabalhador);
  await Promise.all(trabalhadores);
}

// Busca os lançamentos de custo de UMA frente na mesma API (Apps Script) já
// usada por CustosFrente.jsx/CustosContrato.jsx/GestaoCustos.jsx — não
// existe fonte única no Supabase para esses valores, eles vivem nas
// planilhas do Drive de cada frente.
async function buscarCustosDaFrente(frente, numeroContrato, token) {
  const parametros = new URLSearchParams({
    acao: "listar_custos",
    drive_pasta_id: String(frente?.drive_pasta_id || ""),
    contrato_numero: String(numeroContrato || ""),
    frente_nome: String(frente?.nome || ""),
    token,
  });
  const respostaHttp = await fetchComRetentativa(GOOGLE_DRIVE_SCRIPT_URL + "?" + parametros.toString());
  const resultado = await respostaHttp.json();
  if (!respostaHttp.ok || !resultado?.ok) {
    throw new Error(
      resultado?.erro_auth
        ? "Sessão expirada. Saia e entre novamente para atualizar."
        : resultado?.erro || "Não foi possível consultar a planilha desta frente no Drive."
    );
  }
  return resultado.lancamentos || [];
}

// Monta o catálogo consultando TODAS as frentes de TODOS os contratos
// cadastrados. Retorna também a lista de frentes que não responderam (nem
// na 2ª tentativa), para avisar o usuário que o catálogo pode estar
// incompleto sem travar a tela.
async function buscarCatalogoDePrecos() {
  const [respostaContratos, respostaFrentes] = await Promise.all([
    supabase.from("contratos").select("id,numero"),
    supabase.from("frentes").select("id,nome,contrato_id,drive_pasta_id"),
  ]);
  if (respostaContratos.error) throw respostaContratos.error;
  if (respostaFrentes.error) throw respostaFrentes.error;

  const contratoPorId = new Map((respostaContratos.data || []).map((contrato) => [contrato.id, contrato]));
  const tarefas = (respostaFrentes.data || [])
    .filter((frente) => frente.drive_pasta_id && contratoPorId.has(frente.contrato_id))
    .map((frente) => ({ frente, contrato: contratoPorId.get(frente.contrato_id) }));

  if (tarefas.length === 0) {
    return { catalogo: [], falhas: [] };
  }

  const token = await obterTokenDrive();

  let todosLancamentos = [];
  let falhas = [];

  await executarComLimite(tarefas, 6, async ({ frente, contrato }) => {
    try {
      const lancamentos = await buscarCustosDaFrente(frente, contrato.numero, token);
      todosLancamentos = todosLancamentos.concat(lancamentos);
    } catch (erro) {
      falhas.push({ frente, erro });
    }
  });

  // 2ª passada (mesmo padrão de Gestão de Custos): tenta de novo, com menos
  // chamadas simultâneas, só quem falhou na primeira.
  if (falhas.length > 0) {
    const tarefasParaRetentar = falhas.map(({ frente }) => ({ frente, contrato: contratoPorId.get(frente.contrato_id) }));
    falhas = [];
    await executarComLimite(tarefasParaRetentar, 2, async ({ frente, contrato }) => {
      try {
        const lancamentos = await buscarCustosDaFrente(frente, contrato.numero, token);
        todosLancamentos = todosLancamentos.concat(lancamentos);
      } catch (erro) {
        falhas.push({ frente, erro });
      }
    });
  }

  return { catalogo: montarCatalogoDePrecos(todosLancamentos), falhas };
}

// =====================================================
// GRUPOS/ETAPAS (organização da planilha ao estilo ORSE/CEHOP — itens
// agrupados em etapas numeradas, com subtotal por etapa, em vez de uma
// lista única; pedido do usuário em 03/12/2026)
// =====================================================

// Sugestões de etapas comuns de obra — aparecem no autocompletar do campo
// "Grupo/Etapa", mas o usuário pode digitar qualquer nome.
const ETAPAS_SUGERIDAS = [
  "Serviços preliminares",
  "Fundação",
  "Estrutura",
  "Alvenaria",
  "Cobertura",
  "Esquadrias",
  "Instalações elétricas",
  "Instalações hidráulicas",
  "Revestimentos",
  "Pintura",
  "Acabamentos",
  "Limpeza final",
];

// =====================================================
// COMPONENTE
// =====================================================

export default function Orcamentos() {
  // ------------------- LISTA DE ORÇAMENTOS SALVOS -------------------
  const [orcamentos, setOrcamentos] = useState([]);
  const [carregandoOrcamentos, setCarregandoOrcamentos] = useState(true);
  const [erroOrcamentos, setErroOrcamentos] = useState("");
  const [removendoOrcamentoId, setRemovendoOrcamentoId] = useState(null);

  // ------------------- ORÇAMENTO ABERTO (novo ou em edição) -------------------
  // null = tela de lista; objeto = tela de montagem do orçamento.
  const [orcamentoAberto, setOrcamentoAberto] = useState(null);
  const [itensOrcamento, setItensOrcamento] = useState([]);
  const [carregandoItensOrcamento, setCarregandoItensOrcamento] = useState(false);
  const [salvandoOrcamento, setSalvandoOrcamento] = useState(false);
  const [erroSalvarOrcamento, setErroSalvarOrcamento] = useState("");

  // ------------------- CATÁLOGO DE PREÇOS -------------------
  const [catalogo, setCatalogo] = useState([]);
  const [carregandoCatalogo, setCarregandoCatalogo] = useState(false);
  const [erroCatalogo, setErroCatalogo] = useState("");
  const [catalogoCarregadoEm, setCatalogoCarregadoEm] = useState(null);

  // ------------------- FORMULÁRIO DE NOVO ITEM -------------------
  // "grupoItem" é a etapa/seção à qual o próximo item vai pertencer — fica
  // "grudado" entre um item e outro (não reseta ao adicionar), porque
  // normalmente vários itens seguidos são da mesma etapa (ex.: vários itens
  // de "Fundação" um atrás do outro), só reseta ao abrir/criar outro
  // orçamento.
  const [grupoItem, setGrupoItem] = useState("");
  const [descricaoItem, setDescricaoItem] = useState("");
  const [unidadeItem, setUnidadeItem] = useState("un");
  const [quantidadeItem, setQuantidadeItem] = useState("1");
  const [valorUnitarioItem, setValorUnitarioItem] = useState("");
  const [erroItemFormulario, setErroItemFormulario] = useState("");

  const [editandoItemChave, setEditandoItemChave] = useState(null);
  const [edicaoItemForm, setEdicaoItemForm] = useState(null);

  // =====================================================
  // CARREGAR LISTA DE ORÇAMENTOS SALVOS
  // =====================================================

  async function carregarOrcamentos() {
    setCarregandoOrcamentos(true);
    setErroOrcamentos("");
    const [respostaOrcamentos, respostaItens] = await Promise.all([
      supabase.from("orcamentos").select("id,nome,observacao,created_at,updated_at").order("updated_at", { ascending: false }),
      supabase.from("orcamento_itens").select("orcamento_id,quantidade,valor_unitario"),
    ]);

    if (respostaOrcamentos.error) {
      console.error("Erro ao carregar orçamentos:", respostaOrcamentos.error);
      setErroOrcamentos("Não foi possível carregar a lista de orçamentos.");
      setOrcamentos([]);
      setCarregandoOrcamentos(false);
      return;
    }

    const totaisPorOrcamento = new Map();
    (respostaItens.data || []).forEach((item) => {
      const atual = totaisPorOrcamento.get(item.orcamento_id) || { total: 0, quantidadeItens: 0 };
      atual.total += Number(item.quantidade) * Number(item.valor_unitario);
      atual.quantidadeItens += 1;
      totaisPorOrcamento.set(item.orcamento_id, atual);
    });

    setOrcamentos(
      (respostaOrcamentos.data || []).map((orcamento) => ({
        ...orcamento,
        total: totaisPorOrcamento.get(orcamento.id)?.total || 0,
        quantidadeItens: totaisPorOrcamento.get(orcamento.id)?.quantidadeItens || 0,
      }))
    );
    setCarregandoOrcamentos(false);
  }

  useEffect(() => {
    carregarOrcamentos();
  }, []);

  // =====================================================
  // CARREGAR CATÁLOGO DE PREÇOS
  // =====================================================

  async function carregarCatalogo() {
    setCarregandoCatalogo(true);
    setErroCatalogo("");
    try {
      const resultado = await buscarCatalogoDePrecos();
      setCatalogo(resultado.catalogo);
      setCatalogoCarregadoEm(new Date());
      if (resultado.falhas.length > 0) {
        setErroCatalogo(
          "Catálogo carregado, mas " + resultado.falhas.length + " frente(s) não responderam e podem estar faltando: " +
          resultado.falhas.map(({ frente }) => frente.nome).join(", ") + "."
        );
      }
    } catch (erro) {
      console.error("Erro ao carregar catálogo de preços:", erro);
      setErroCatalogo("Não foi possível carregar o catálogo de preços. " + (erro.message || ""));
    } finally {
      setCarregandoCatalogo(false);
    }
  }

  useEffect(() => {
    carregarCatalogo();
  }, []);

  // =====================================================
  // ABRIR / FECHAR UM ORÇAMENTO
  // =====================================================

  function iniciarNovoOrcamento() {
    setOrcamentoAberto({ id: null, nome: "", observacao: "" });
    setItensOrcamento([]);
    setErroSalvarOrcamento("");
    setGrupoItem("");
    resetarFormularioItem();
  }

  async function abrirOrcamento(orcamento) {
    setOrcamentoAberto({ id: orcamento.id, nome: orcamento.nome, observacao: orcamento.observacao || "" });
    setErroSalvarOrcamento("");
    setGrupoItem("");
    resetarFormularioItem();
    setCarregandoItensOrcamento(true);
    const { data, error } = await supabase
      .from("orcamento_itens")
      .select("*")
      .eq("orcamento_id", orcamento.id)
      .order("ordem", { ascending: true });

    if (error) {
      console.error("Erro ao carregar itens do orçamento:", error);
      setItensOrcamento([]);
    } else {
      setItensOrcamento(
        (data || []).map((item) => ({
          chaveLocal: gerarIdLocal(),
          grupo: item.grupo || "Geral",
          descricao: item.descricao,
          unidade: item.unidade || "un",
          quantidade: Number(item.quantidade) || 0,
          valor_unitario: Number(item.valor_unitario) || 0,
        }))
      );
    }
    setCarregandoItensOrcamento(false);
  }

  function fecharOrcamento() {
    setOrcamentoAberto(null);
    setItensOrcamento([]);
  }

  // =====================================================
  // FORMULÁRIO DE ITEM (escolhido do catálogo ou digitado manualmente)
  // =====================================================

  function resetarFormularioItem() {
    setDescricaoItem("");
    setUnidadeItem("un");
    setQuantidadeItem("1");
    setValorUnitarioItem("");
    setErroItemFormulario("");
  }

  // Quando a descrição digitada bate (ignorando maiúsculas/acentuação/
  // espaços) com um item do catálogo, preenche automaticamente a unidade e
  // o último valor unitário salvo daquele item — sempre o mais recente,
  // como pedido. Se não bater com nada, não mexe nos outros campos: o
  // usuário pode estar digitando um item novo, fora do catálogo.
  function alterarDescricaoItem(valor) {
    setDescricaoItem(valor);
    const chave = normalizarChaveItem(valor);
    const encontrado = catalogo.find((item) => normalizarChaveItem(item.descricao) === chave);
    if (encontrado) {
      setUnidadeItem(encontrado.unidade || "un");
      setValorUnitarioItem(String(encontrado.valor_unitario || ""));
    }
  }

  function adicionarItemOrcamento(evento) {
    evento.preventDefault();
    setErroItemFormulario("");

    const descricao = descricaoItem.trim();
    const quantidade = Number(quantidadeItem);
    const valorUnitario = Number(valorUnitarioItem);

    if (!descricao || !(quantidade > 0) || !(valorUnitario >= 0) || !Number.isFinite(valorUnitario)) {
      setErroItemFormulario("Preencha a descrição, a quantidade e o valor unitário.");
      return;
    }

    setItensOrcamento((atual) => [
      ...atual,
      {
        chaveLocal: gerarIdLocal(),
        grupo: grupoItem.trim() || "Geral",
        descricao,
        unidade: unidadeItem.trim() || "un",
        quantidade,
        valor_unitario: valorUnitario,
      },
    ]);
    resetarFormularioItem();
  }

  function iniciarEdicaoItemOrcamento(item) {
    setEditandoItemChave(item.chaveLocal);
    setEdicaoItemForm({
      grupo: item.grupo || "",
      descricao: item.descricao,
      unidade: item.unidade || "",
      quantidade: String(item.quantidade ?? ""),
      valor_unitario: String(item.valor_unitario ?? ""),
    });
  }

  function cancelarEdicaoItemOrcamento() {
    setEditandoItemChave(null);
    setEdicaoItemForm(null);
  }

  function salvarEdicaoItemOrcamento(chaveLocal) {
    const grupo = edicaoItemForm.grupo.trim() || "Geral";
    const descricao = edicaoItemForm.descricao.trim();
    const quantidade = Number(edicaoItemForm.quantidade);
    const valorUnitario = Number(edicaoItemForm.valor_unitario);

    if (!descricao || !(quantidade > 0) || !(valorUnitario >= 0) || !Number.isFinite(valorUnitario)) {
      alert("Preencha a descrição, a quantidade e o valor unitário.");
      return;
    }

    setItensOrcamento((atual) =>
      atual.map((item) =>
        item.chaveLocal === chaveLocal
          ? { ...item, grupo, descricao, unidade: edicaoItemForm.unidade.trim() || "un", quantidade, valor_unitario: valorUnitario }
          : item
      )
    );
    cancelarEdicaoItemOrcamento();
  }

  function removerItemOrcamento(chaveLocal) {
    setItensOrcamento((atual) => atual.filter((item) => item.chaveLocal !== chaveLocal));
  }

  const totalOrcamentoAberto = useMemo(
    () => itensOrcamento.reduce((soma, item) => soma + item.quantidade * item.valor_unitario, 0),
    [itensOrcamento]
  );

  // Agrupa os itens pela etapa ("grupo"), na ordem em que cada etapa
  // apareceu pela primeira vez, numerando como no ORSE (1.1, 1.2, 2.1...) e
  // calculando o subtotal de cada etapa.
  const gruposComNumeracao = useMemo(() => {
    const gruposPorNome = new Map();
    const ordemDeAparicao = [];
    itensOrcamento.forEach((item) => {
      const nomeGrupo = (item.grupo || "Geral").trim() || "Geral";
      if (!gruposPorNome.has(nomeGrupo)) {
        gruposPorNome.set(nomeGrupo, []);
        ordemDeAparicao.push(nomeGrupo);
      }
      gruposPorNome.get(nomeGrupo).push(item);
    });
    return ordemDeAparicao.map((nomeGrupo, indiceGrupo) => {
      const itensDoGrupo = gruposPorNome.get(nomeGrupo);
      const subtotal = itensDoGrupo.reduce((soma, item) => soma + item.quantidade * item.valor_unitario, 0);
      return {
        nome: nomeGrupo,
        numero: indiceGrupo + 1,
        subtotal,
        itens: itensDoGrupo.map((item, indiceItem) => ({ ...item, numeroItem: indiceGrupo + 1 + "." + (indiceItem + 1) })),
      };
    });
  }, [itensOrcamento]);

  // Nomes de etapa já usados neste orçamento + sugestões padrão, para o
  // autocompletar do campo "Grupo/Etapa" (sem repetir nomes).
  const gruposConhecidos = useMemo(() => {
    const vistos = new Set();
    const lista = [];
    itensOrcamento.forEach((item) => {
      const nome = (item.grupo || "").trim();
      if (nome && !vistos.has(nome)) {
        vistos.add(nome);
        lista.push(nome);
      }
    });
    ETAPAS_SUGERIDAS.forEach((nome) => {
      if (!vistos.has(nome)) {
        vistos.add(nome);
        lista.push(nome);
      }
    });
    return lista;
  }, [itensOrcamento]);

  // =====================================================
  // SALVAR / EXCLUIR UM ORÇAMENTO
  // =====================================================

  async function salvarOrcamento() {
    const nome = (orcamentoAberto?.nome || "").trim();
    if (!nome) {
      setErroSalvarOrcamento("Dê um nome para o orçamento.");
      return;
    }
    if (itensOrcamento.length === 0) {
      setErroSalvarOrcamento("Adicione ao menos um item ao orçamento.");
      return;
    }

    setSalvandoOrcamento(true);
    setErroSalvarOrcamento("");
    try {
      let orcamentoId = orcamentoAberto.id;
      const observacao = orcamentoAberto.observacao?.trim() || null;

      if (orcamentoId) {
        const { error } = await supabase
          .from("orcamentos")
          .update({ nome, observacao, updated_at: new Date().toISOString() })
          .eq("id", orcamentoId);
        if (error) throw error;

        const { error: erroExcluirItens } = await supabase.from("orcamento_itens").delete().eq("orcamento_id", orcamentoId);
        if (erroExcluirItens) throw erroExcluirItens;
      } else {
        const { data, error } = await supabase.from("orcamentos").insert([{ nome, observacao }]).select().single();
        if (error) throw error;
        orcamentoId = data.id;
      }

      const linhas = itensOrcamento.map((item, indice) => ({
        orcamento_id: orcamentoId,
        ordem: indice + 1,
        grupo: item.grupo || "Geral",
        descricao: item.descricao,
        unidade: item.unidade || "un",
        quantidade: item.quantidade,
        valor_unitario: item.valor_unitario,
      }));
      const { error: erroInserirItens } = await supabase.from("orcamento_itens").insert(linhas);
      if (erroInserirItens) throw erroInserirItens;

      await carregarOrcamentos();
      fecharOrcamento();
    } catch (erro) {
      console.error("Erro ao salvar orçamento:", erro);
      setErroSalvarOrcamento("Não foi possível salvar o orçamento. " + (erro.message || ""));
    } finally {
      setSalvandoOrcamento(false);
    }
  }

  async function excluirOrcamento(orcamento) {
    const confirmar = window.confirm(`Excluir o orçamento "${orcamento.nome}"?\n\nEssa ação não pode ser desfeita.`);
    if (!confirmar) return;

    setRemovendoOrcamentoId(orcamento.id);
    try {
      const { error } = await supabase.from("orcamentos").delete().eq("id", orcamento.id);
      if (error) throw error;
      setOrcamentos((atual) => atual.filter((item) => item.id !== orcamento.id));
    } catch (erro) {
      console.error("Erro ao excluir orçamento:", erro);
      alert("Não foi possível excluir o orçamento.\n\n" + (erro.message || ""));
    } finally {
      setRemovendoOrcamentoId(null);
    }
  }

  // =====================================================
  // RENDER
  // =====================================================

  return (
    <div className="orcamentos-pagina">
      <header className="orcamentos-cabecalho">
        {orcamentoAberto ? (
          <button type="button" className="orcamentos-voltar" onClick={fecharOrcamento}>
            ← Voltar para orçamentos
          </button>
        ) : null}
        <div className="orcamentos-identificacao">
          <h1>{orcamentoAberto ? (orcamentoAberto.id ? "Editar orçamento" : "Novo orçamento") : "Orçamentos"}</h1>
          {!orcamentoAberto && (
            <p>Monte orçamentos usando o histórico de preços já lançados em todas as obras.</p>
          )}
        </div>
        {!orcamentoAberto && (
          <button type="button" className="orcamentos-novo" onClick={iniciarNovoOrcamento}>
            + Novo orçamento
          </button>
        )}
      </header>

      <div className="orcamentos-catalogo-status">
        <p>
          {carregandoCatalogo
            ? "Carregando catálogo de preços (consultando as planilhas de todas as frentes no Drive — pode levar um tempo)..."
            : catalogoCarregadoEm
            ? `Catálogo com ${catalogo.length} item(ns) diferentes, carregado às ${catalogoCarregadoEm.toLocaleTimeString("pt-BR")}.`
            : "Catálogo de preços ainda não carregado."}
        </p>
        <button type="button" className="orcamentos-atualizar-catalogo" onClick={carregarCatalogo} disabled={carregandoCatalogo}>
          {carregandoCatalogo ? "Atualizando..." : "↻ Atualizar catálogo"}
        </button>
      </div>
      {erroCatalogo && <div className="orcamentos-aviso-catalogo">{erroCatalogo}</div>}

      {!orcamentoAberto ? (
        <>
          {carregandoOrcamentos ? (
            <div className="orcamentos-vazio">Carregando orçamentos...</div>
          ) : erroOrcamentos ? (
            <div className="orcamentos-erro">{erroOrcamentos}</div>
          ) : orcamentos.length === 0 ? (
            <div className="orcamentos-vazio">Nenhum orçamento criado ainda.</div>
          ) : (
            <ul className="orcamentos-lista">
              {orcamentos.map((orcamento) => (
                <li key={orcamento.id} className="orcamentos-linha">
                  <button type="button" className="orcamentos-linha-principal" onClick={() => abrirOrcamento(orcamento)}>
                    <span className="orcamentos-linha-nome">{orcamento.nome}</span>
                    <span className="orcamentos-linha-detalhe">
                      {orcamento.quantidadeItens} item(ns) · atualizado em {formatarDataHora(orcamento.updated_at)}
                    </span>
                  </button>
                  <strong className="orcamentos-linha-total">{formatarMoeda(orcamento.total)}</strong>
                  <button
                    type="button"
                    className="orcamentos-linha-excluir"
                    onClick={() => excluirOrcamento(orcamento)}
                    disabled={removendoOrcamentoId === orcamento.id}
                  >
                    {removendoOrcamentoId === orcamento.id ? "Excluindo..." : "Excluir"}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      ) : (
        <>
          <section className="orcamentos-cartao">
            <label className="orcamentos-campo-nome">
              Nome do orçamento
              <input
                type="text"
                value={orcamentoAberto.nome}
                onChange={(e) => setOrcamentoAberto((atual) => ({ ...atual, nome: e.target.value }))}
                placeholder="Ex.: Reforma — Cliente X"
                maxLength={200}
                autoFocus
              />
            </label>
            <label className="orcamentos-campo-observacao">
              Observação (opcional)
              <textarea
                value={orcamentoAberto.observacao}
                onChange={(e) => setOrcamentoAberto((atual) => ({ ...atual, observacao: e.target.value }))}
                rows={2}
                maxLength={500}
              />
            </label>
          </section>

          <section className="orcamentos-cartao">
            <h2>Itens</h2>

            {carregandoItensOrcamento ? (
              <div className="orcamentos-vazio">Carregando itens...</div>
            ) : (
              <>
                {itensOrcamento.length > 0 && (
                  <div className="orcamentos-tabela-wrap">
                    <table className="orcamentos-tabela orcamentos-tabela-orse">
                      <thead>
                        <tr>
                          <th scope="col">Nº</th>
                          <th scope="col">Descrição</th>
                          <th scope="col">Unidade</th>
                          <th scope="col">Quantidade</th>
                          <th scope="col">Valor unitário</th>
                          <th scope="col">Valor total</th>
                          <th scope="col">
                            <span className="sr-only">Ações</span>
                          </th>
                        </tr>
                      </thead>
                      {gruposComNumeracao.map((grupo) => (
                        <tbody key={grupo.nome}>
                          <tr className="orcamentos-grupo-cabecalho">
                            <td colSpan="7">
                              {grupo.numero}. {grupo.nome}
                            </td>
                          </tr>
                          {grupo.itens.map((item) =>
                            editandoItemChave === item.chaveLocal ? (
                              <tr key={item.chaveLocal} className="orcamentos-linha-edicao">
                                <td data-label="Nº" className="orcamentos-numero-celula">
                                  {item.numeroItem}
                                </td>
                                <td data-label="Descrição">
                                  <input
                                    type="text"
                                    className="orcamentos-grupo-edicao"
                                    list="orcamentos-grupos-lista"
                                    value={edicaoItemForm.grupo}
                                    onChange={(e) => setEdicaoItemForm((atual) => ({ ...atual, grupo: e.target.value }))}
                                    placeholder="Grupo/etapa"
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
                                <td data-label="Quantidade">
                                  <input
                                    type="number"
                                    min="0.0001"
                                    step="0.0001"
                                    value={edicaoItemForm.quantidade}
                                    onChange={(e) => setEdicaoItemForm((atual) => ({ ...atual, quantidade: e.target.value }))}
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
                                <td data-label="Valor total" className="orcamentos-valor">
                                  {formatarMoeda(Number(edicaoItemForm.quantidade || 0) * Number(edicaoItemForm.valor_unitario || 0))}
                                </td>
                                <td className="orcamentos-acoes-celula">
                                  <button type="button" onClick={() => salvarEdicaoItemOrcamento(item.chaveLocal)}>
                                    Salvar
                                  </button>
                                  <button type="button" onClick={cancelarEdicaoItemOrcamento}>
                                    Cancelar
                                  </button>
                                </td>
                              </tr>
                            ) : (
                              <tr key={item.chaveLocal}>
                                <td data-label="Nº" className="orcamentos-numero-celula">
                                  {item.numeroItem}
                                </td>
                                <td data-label="Descrição">{item.descricao}</td>
                                <td data-label="Unidade">{item.unidade || "—"}</td>
                                <td data-label="Quantidade" className="orcamentos-valor">
                                  {formatarNumero(item.quantidade, 4)}
                                </td>
                                <td data-label="Valor unitário" className="orcamentos-valor">
                                  {formatarMoeda(item.valor_unitario)}
                                </td>
                                <td data-label="Valor total" className="orcamentos-valor">
                                  <strong>{formatarMoeda(item.quantidade * item.valor_unitario)}</strong>
                                </td>
                                <td className="orcamentos-acoes-celula">
                                  <button type="button" onClick={() => iniciarEdicaoItemOrcamento(item)}>
                                    Editar
                                  </button>
                                  <button type="button" onClick={() => removerItemOrcamento(item.chaveLocal)}>
                                    Remover
                                  </button>
                                </td>
                              </tr>
                            )
                          )}
                          <tr className="orcamentos-grupo-subtotal">
                            <td colSpan="5">Subtotal — {grupo.nome}</td>
                            <td className="orcamentos-valor">
                              <strong>{formatarMoeda(grupo.subtotal)}</strong>
                            </td>
                            <td></td>
                          </tr>
                        </tbody>
                      ))}
                      <tfoot>
                        <tr>
                          <td colSpan="5">Total do orçamento</td>
                          <td className="orcamentos-valor">
                            <strong>{formatarMoeda(totalOrcamentoAberto)}</strong>
                          </td>
                          <td></td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                )}

                {itensOrcamento.length === 0 && <div className="orcamentos-vazio">Nenhum item adicionado ainda.</div>}

                <form className="orcamentos-form-item" onSubmit={adicionarItemOrcamento}>
                  <label className="orcamentos-campo orcamentos-campo-grupo">
                    Grupo/Etapa
                    <input
                      type="text"
                      list="orcamentos-grupos-lista"
                      value={grupoItem}
                      onChange={(e) => setGrupoItem(e.target.value)}
                      placeholder="Ex.: Fundação, Elétrica..."
                      maxLength={120}
                    />
                    <datalist id="orcamentos-grupos-lista">
                      {gruposConhecidos.map((nome) => (
                        <option key={nome} value={nome} />
                      ))}
                    </datalist>
                  </label>
                  <label className="orcamentos-campo orcamentos-campo-descricao">
                    Descrição
                    <input
                      type="text"
                      list="orcamentos-catalogo-lista"
                      value={descricaoItem}
                      onChange={(e) => alterarDescricaoItem(e.target.value)}
                      placeholder="Digite ou escolha do catálogo"
                      maxLength={200}
                      required
                    />
                    <datalist id="orcamentos-catalogo-lista">
                      {catalogo.map((item) => (
                        <option key={item.descricao} value={item.descricao} />
                      ))}
                    </datalist>
                  </label>
                  <label className="orcamentos-campo">
                    Unidade
                    <input
                      type="text"
                      value={unidadeItem}
                      onChange={(e) => setUnidadeItem(e.target.value)}
                      placeholder="un, m, m², kg..."
                      maxLength={20}
                    />
                  </label>
                  <label className="orcamentos-campo">
                    Quantidade
                    <input
                      type="number"
                      min="0.0001"
                      step="0.0001"
                      value={quantidadeItem}
                      onChange={(e) => setQuantidadeItem(e.target.value)}
                      required
                    />
                  </label>
                  <label className="orcamentos-campo">
                    Valor unitário
                    <div className="orcamentos-valor-campo">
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
                  <button type="submit" className="orcamentos-adicionar">
                    + Adicionar item
                  </button>
                </form>
                {erroItemFormulario && <p className="orcamentos-erro-formulario">{erroItemFormulario}</p>}
                <p className="orcamentos-dica-catalogo">
                  Digite a descrição de um item já lançado antes para preencher automaticamente a unidade e o último valor
                  unitário pago, ou digite um item novo (sem histórico) normalmente. Use "Grupo/Etapa" para organizar a
                  planilha em seções (ex.: Fundação, Elétrica) — deixe igual ao item anterior para continuar na mesma
                  etapa, ou troque para começar uma nova.
                </p>
              </>
            )}
          </section>

          {erroSalvarOrcamento && <p className="orcamentos-erro-formulario">{erroSalvarOrcamento}</p>}

          <div className="orcamentos-acoes-rodape">
            <button type="button" className="orcamentos-salvar" onClick={salvarOrcamento} disabled={salvandoOrcamento}>
              {salvandoOrcamento ? "Salvando..." : "💾 Salvar orçamento"}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
