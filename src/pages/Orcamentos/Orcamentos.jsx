import { useEffect, useMemo, useState } from "react";

import "./Orcamentos.css";
import { supabase } from "../../services/supabase";
import { obterTokenDrive } from "../../services/driveAuth";
import { fetchComRetentativa } from "../../utils/fetchComRetentativa";
import { GOOGLE_DRIVE_SCRIPT_URL } from "../../config/googleDriveScript";
import Simulacoes from "./Simulacoes";
import { escapar } from "../../utils/escapar";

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

function formatarPercentual(valor, casas = 2) {
  return new Intl.NumberFormat("pt-BR", {
    minimumFractionDigits: 0,
    maximumFractionDigits: casas,
  }).format(Number(valor) || 0) + "%";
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

// Conteúdo da aba "Orçamentos" propriamente dita (lista + montagem de
// orçamentos). Fica separado do componente exportado porque agora a página
// tem uma segunda sub-aba, "Simulações" (03/12/2026) — ver o componente
// `Orcamentos` no fim do arquivo, que alterna entre as duas.
function OrcamentosConteudo() {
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

  const [memoriaCalculoItem, setMemoriaCalculoItem] = useState("");

  const [editandoItemChave, setEditandoItemChave] = useState(null);
  const [edicaoItemForm, setEdicaoItemForm] = useState(null);

  // ------------------- CURVA ABC (recolhida por padrão) -------------------
  const [curvaAbcVisivel, setCurvaAbcVisivel] = useState(false);

  // =====================================================
  // CARREGAR LISTA DE ORÇAMENTOS SALVOS
  // =====================================================

  async function carregarOrcamentos() {
    setCarregandoOrcamentos(true);
    setErroOrcamentos("");
    const [respostaOrcamentos, respostaItens] = await Promise.all([
      supabase
        .from("orcamentos")
        .select("id,nome,observacao,bdi_percentual,impostos_percentual,created_at,updated_at")
        .order("updated_at", { ascending: false }),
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
      const atual = totaisPorOrcamento.get(item.orcamento_id) || { custoDireto: 0, quantidadeItens: 0 };
      atual.custoDireto += Number(item.quantidade) * Number(item.valor_unitario);
      atual.quantidadeItens += 1;
      totaisPorOrcamento.set(item.orcamento_id, atual);
    });

    setOrcamentos(
      (respostaOrcamentos.data || []).map((orcamento) => {
        const custoDireto = totaisPorOrcamento.get(orcamento.id)?.custoDireto || 0;
        const percentualExtra = (Number(orcamento.bdi_percentual) || 0) + (Number(orcamento.impostos_percentual) || 0);
        return {
          ...orcamento,
          custoDireto,
          total: custoDireto * (1 + percentualExtra / 100),
          quantidadeItens: totaisPorOrcamento.get(orcamento.id)?.quantidadeItens || 0,
        };
      })
    );
    setCarregandoOrcamentos(false);
  }

  useEffect(() => {
    // Carrega os orçamentos ao abrir a tela.
    // eslint-disable-next-line react-hooks/set-state-in-effect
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
    // Carrega o catálogo de preços ao abrir a tela.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    carregarCatalogo();
  }, []);

  // =====================================================
  // ABRIR / FECHAR UM ORÇAMENTO
  // =====================================================

  function iniciarNovoOrcamento() {
    setOrcamentoAberto({ id: null, nome: "", observacao: "", bdiPercentual: "0", impostosPercentual: "0" });
    setItensOrcamento([]);
    setErroSalvarOrcamento("");
    setGrupoItem("");
    setCurvaAbcVisivel(false);
    resetarFormularioItem();
  }

  async function abrirOrcamento(orcamento) {
    setOrcamentoAberto({
      id: orcamento.id,
      nome: orcamento.nome,
      observacao: orcamento.observacao || "",
      bdiPercentual: String(orcamento.bdi_percentual ?? 0),
      impostosPercentual: String(orcamento.impostos_percentual ?? 0),
    });
    setErroSalvarOrcamento("");
    setGrupoItem("");
    setCurvaAbcVisivel(false);
    resetarFormularioItem();
    setCarregandoItensOrcamento(true);
    const { data, error } = await supabase
      .from("orcamento_itens")
      .select(
        "id, orcamento_id, ordem, descricao, unidade, quantidade, valor_unitario, created_at, grupo, memoria_calculo"
      )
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
          memoria_calculo: item.memoria_calculo || "",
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
    setMemoriaCalculoItem("");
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
        memoria_calculo: memoriaCalculoItem.trim(),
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
      memoria_calculo: item.memoria_calculo || "",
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
          ? {
              ...item,
              grupo,
              descricao,
              unidade: edicaoItemForm.unidade.trim() || "un",
              quantidade,
              valor_unitario: valorUnitario,
              memoria_calculo: edicaoItemForm.memoria_calculo.trim(),
            }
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

  // BDI e impostos (percentuais sobre o custo direto, como em licitações
  // públicas/ORSE) — calculados ao vivo conforme o usuário digita, sem
  // esperar salvar.
  const bdiPercentualNumero = Number(orcamentoAberto?.bdiPercentual) || 0;
  const impostosPercentualNumero = Number(orcamentoAberto?.impostosPercentual) || 0;
  const valorBdiOrcamentoAberto = totalOrcamentoAberto * (bdiPercentualNumero / 100);
  const valorImpostosOrcamentoAberto = totalOrcamentoAberto * (impostosPercentualNumero / 100);
  const totalComBdiEImpostos = totalOrcamentoAberto + valorBdiOrcamentoAberto + valorImpostosOrcamentoAberto;

  // Curva ABC — itens ranqueados por valor (decrescente), com participação e
  // acumulado sobre o custo direto, classificados em A (até 80% acumulado),
  // B (até 95%) e C (o restante) — mesmo critério clássico usado em obras.
  const curvaAbc = useMemo(() => {
    const itensComValor = itensOrcamento.map((item) => ({ ...item, valorTotalItem: item.quantidade * item.valor_unitario }));
    const totalGeralItens = itensComValor.reduce((soma, item) => soma + item.valorTotalItem, 0);
    const ordenados = [...itensComValor].sort((a, b) => b.valorTotalItem - a.valorTotalItem);
    return ordenados.reduce((lista, item, indice) => {
      const participacao = totalGeralItens > 0 ? item.valorTotalItem / totalGeralItens : 0;
      const acumulado = (lista.length > 0 ? lista[lista.length - 1].acumulado : 0) + participacao;
      const classe = acumulado <= 0.8 ? "A" : acumulado <= 0.95 ? "B" : "C";
      return [...lista, { ...item, posicao: indice + 1, participacao, acumulado, classe }];
    }, []);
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
    if (!(bdiPercentualNumero >= 0) || !(impostosPercentualNumero >= 0)) {
      setErroSalvarOrcamento("BDI e Impostos devem ser números válidos (0 ou mais).");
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
          .update({
            nome,
            observacao,
            bdi_percentual: bdiPercentualNumero,
            impostos_percentual: impostosPercentualNumero,
            updated_at: new Date().toISOString(),
          })
          .eq("id", orcamentoId);
        if (error) throw error;

        const { error: erroExcluirItens } = await supabase.from("orcamento_itens").delete().eq("orcamento_id", orcamentoId);
        if (erroExcluirItens) throw erroExcluirItens;
      } else {
        const { data, error } = await supabase
          .from("orcamentos")
          .insert([{ nome, observacao, bdi_percentual: bdiPercentualNumero, impostos_percentual: impostosPercentualNumero }])
          .select("id, nome, observacao, created_at, updated_at, bdi_percentual, impostos_percentual")
          .single();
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
        memoria_calculo: item.memoria_calculo || null,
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
  // EXPORTAR (PDF via impressão do navegador, Excel via CSV) — mesmo padrão
  // de "abrir janela + window.print()" já usado em Medicoes.jsx para gerar
  // PDF a partir do navegador, sem precisar de nenhuma biblioteca nova.
  // =====================================================

  function exportarOrcamentoPdf() {
    if (!itensOrcamento.length) {
      alert("Adicione ao menos um item antes de exportar.");
      return;
    }
    const janela = window.open("", "_blank");
    if (!janela) {
      alert("Permita a abertura de pop-ups para exportar o orçamento em PDF.");
      return;
    }

    const nomeOrcamento = escapar(orcamentoAberto?.nome || "Orçamento");
    const dataGeracao = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" }).format(new Date());
    const observacaoHtml = orcamentoAberto?.observacao?.trim()
      ? `<p class="observacao">${escapar(orcamentoAberto.observacao.trim())}</p>`
      : "";

    const tabelasGrupos = gruposComNumeracao
      .map((grupo) => {
        const linhasItens = grupo.itens
          .map(
            (item) => `<tr>
              <td class="num">${escapar(item.numeroItem)}</td>
              <td>${escapar(item.descricao)}${item.memoria_calculo ? `<br><span class="memoria">${escapar(item.memoria_calculo)}</span>` : ""}</td>
              <td class="num">${escapar(item.unidade || "—")}</td>
              <td class="num">${escapar(formatarNumero(item.quantidade, 4))}</td>
              <td class="num">${escapar(formatarMoeda(item.valor_unitario))}</td>
              <td class="num">${escapar(formatarMoeda(item.quantidade * item.valor_unitario))}</td>
            </tr>`
          )
          .join("");
        return `<table class="tabela-grupo">
          <thead>
            <tr class="cabecalho-grupo"><th colspan="6">${escapar(grupo.numero + ". " + grupo.nome)}</th></tr>
            <tr><th>Nº</th><th>Descrição</th><th>Un.</th><th>Qtd.</th><th>Valor unit.</th><th>Valor total</th></tr>
          </thead>
          <tbody>${linhasItens}</tbody>
          <tfoot><tr class="subtotal-grupo"><td colspan="5">Subtotal — ${escapar(grupo.nome)}</td><td class="num">${escapar(formatarMoeda(grupo.subtotal))}</td></tr></tfoot>
        </table>`;
      })
      .join("");

    const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Orçamento — ${nomeOrcamento}</title><style>
      *{box-sizing:border-box}html,body{margin:0;color:#111;font-family:Arial,Helvetica,sans-serif}
      .toolbar{position:sticky;top:0;z-index:2;padding:10px;text-align:center;background:#f1f5f9;border-bottom:1px solid #cbd5e1}
      .toolbar button{padding:10px 18px;border:0;border-radius:6px;background:#176b76;color:#fff;font-weight:700;font-size:14px;cursor:pointer}
      .pagina{width:210mm;min-height:297mm;padding:14mm 12mm;margin:16px auto;background:#fff;box-shadow:0 2px 14px #0002}
      h1{font-size:16pt;margin:0 0 2mm}
      .subtitulo{font-size:10pt;color:#555;margin:0 0 6mm}
      .observacao{font-size:10pt;color:#333;margin:0 0 6mm;white-space:pre-wrap}
      table{width:100%;border-collapse:collapse;font-size:9.5pt;margin-bottom:5mm}
      th,td{border:1px solid #c7d1da;padding:2mm 2.2mm;text-align:left}
      th{background:#eef2f5;font-size:8.5pt;text-transform:uppercase}
      .cabecalho-grupo th{background:#176b76;color:#fff;font-size:10pt;text-transform:none}
      .subtotal-grupo td{background:#f0f4f3;font-weight:700}
      .num{text-align:right;white-space:nowrap}
      .memoria{color:#666;font-size:8.3pt;font-style:italic}
      .resumo{width:70mm;margin-left:auto;font-size:10.5pt}
      .resumo td{border:0;padding:1mm 2mm}
      .resumo .total td{border-top:2pt solid #176b76;font-weight:700;font-size:12pt}
      @page{size:A4 portrait;margin:0}
      @media print{.toolbar{display:none!important}.pagina{margin:0;box-shadow:none}}
    </style></head><body>
      <div class="toolbar"><button type="button" onclick="window.print()">Imprimir / Salvar como PDF</button></div>
      <section class="pagina">
        <h1>Orçamento — ${nomeOrcamento}</h1>
        <p class="subtitulo">Gerado em ${escapar(dataGeracao)} — La Forte Engenharia</p>
        ${observacaoHtml}
        ${tabelasGrupos}
        <table class="resumo">
          <tr><td>Custo direto</td><td class="num">${escapar(formatarMoeda(totalOrcamentoAberto))}</td></tr>
          <tr><td>BDI (${escapar(formatarPercentual(bdiPercentualNumero))})</td><td class="num">${escapar(formatarMoeda(valorBdiOrcamentoAberto))}</td></tr>
          <tr><td>Impostos (${escapar(formatarPercentual(impostosPercentualNumero))})</td><td class="num">${escapar(formatarMoeda(valorImpostosOrcamentoAberto))}</td></tr>
          <tr class="total"><td>Total geral</td><td class="num">${escapar(formatarMoeda(totalComBdiEImpostos))}</td></tr>
        </table>
      </section>
    </body></html>`;

    janela.document.open();
    janela.document.write(html);
    janela.document.close();
    janela.focus();
  }

  // Formata um número para CSV no padrão pt-BR (vírgula decimal), sem
  // separador de milhar e sem símbolo de moeda — para abrir em planilhas
  // (Excel) já pronto para cálculo, não só para leitura.
  function paraCsvNumero(valor, casas = 2) {
    return (Number(valor) || 0).toFixed(casas).replace(".", ",");
  }

  function paraCsvCampo(valor) {
    const texto = String(valor ?? "");
    return /[;"\n]/.test(texto) ? '"' + texto.replace(/"/g, '""') + '"' : texto;
  }

  function exportarOrcamentoExcel() {
    if (!itensOrcamento.length) {
      alert("Adicione ao menos um item antes de exportar.");
      return;
    }

    const linhas = [["Nº", "Grupo/Etapa", "Descrição", "Unidade", "Quantidade", "Valor unitário", "Valor total", "Memória de cálculo"]];

    gruposComNumeracao.forEach((grupo) => {
      grupo.itens.forEach((item) => {
        linhas.push([
          item.numeroItem,
          grupo.nome,
          item.descricao,
          item.unidade || "",
          paraCsvNumero(item.quantidade, 4),
          paraCsvNumero(item.valor_unitario),
          paraCsvNumero(item.quantidade * item.valor_unitario),
          item.memoria_calculo || "",
        ]);
      });
      linhas.push(["", "", "Subtotal — " + grupo.nome, "", "", "", paraCsvNumero(grupo.subtotal), ""]);
    });

    linhas.push([]);
    linhas.push(["", "", "Custo direto", "", "", "", paraCsvNumero(totalOrcamentoAberto), ""]);
    linhas.push(["", "", "BDI (" + formatarPercentual(bdiPercentualNumero) + ")", "", "", "", paraCsvNumero(valorBdiOrcamentoAberto), ""]);
    linhas.push(["", "", "Impostos (" + formatarPercentual(impostosPercentualNumero) + ")", "", "", "", paraCsvNumero(valorImpostosOrcamentoAberto), ""]);
    linhas.push(["", "", "Total geral", "", "", "", paraCsvNumero(totalComBdiEImpostos), ""]);

    const conteudoCsv = "﻿" + linhas.map((linha) => linha.map(paraCsvCampo).join(";")).join("\r\n");
    const blob = new Blob([conteudoCsv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    const nomeArquivo = (orcamentoAberto?.nome || "orcamento").trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
    link.href = url;
    link.download = "orcamento-" + (nomeArquivo || "sem-nome") + ".csv";
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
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
            <div className="orcamentos-campos-percentuais">
              <label className="orcamentos-campo">
                BDI (%)
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={orcamentoAberto.bdiPercentual}
                  onChange={(e) => setOrcamentoAberto((atual) => ({ ...atual, bdiPercentual: e.target.value }))}
                  placeholder="Ex.: 25"
                />
              </label>
              <label className="orcamentos-campo">
                Impostos (%)
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={orcamentoAberto.impostosPercentual}
                  onChange={(e) => setOrcamentoAberto((atual) => ({ ...atual, impostosPercentual: e.target.value }))}
                  placeholder="Ex.: 8,65"
                />
              </label>
              <p className="orcamentos-dica-percentual">
                Aplicados sobre o custo direto (soma dos itens), como de praxe em orçamentos de obra — cada um aparece como
                uma linha separada no resumo abaixo, igual ao padrão do ORSE.
              </p>
            </div>
          </section>

          <section className="orcamentos-cartao">
            <div className="orcamentos-itens-cabecalho">
              <h2>Itens</h2>
              <div className="orcamentos-exportar-botoes">
                <button type="button" className="orcamentos-exportar" onClick={exportarOrcamentoPdf} disabled={!itensOrcamento.length}>
                  📄 Exportar PDF
                </button>
                <button type="button" className="orcamentos-exportar" onClick={exportarOrcamentoExcel} disabled={!itensOrcamento.length}>
                  📊 Exportar Excel
                </button>
              </div>
            </div>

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
                                  <input
                                    type="text"
                                    className="orcamentos-grupo-edicao"
                                    value={edicaoItemForm.memoria_calculo}
                                    onChange={(e) => setEdicaoItemForm((atual) => ({ ...atual, memoria_calculo: e.target.value }))}
                                    placeholder="Memória de cálculo (opcional)"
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
                                <td data-label="Descrição">
                                  {item.descricao}
                                  {item.memoria_calculo && <span className="orcamentos-memoria-calculo"> · {item.memoria_calculo}</span>}
                                </td>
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
                          <td colSpan="5">Custo direto (soma dos itens, sem BDI/impostos)</td>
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
                  <label className="orcamentos-campo orcamentos-campo-memoria">
                    Memória de cálculo (opcional)
                    <input
                      type="text"
                      value={memoriaCalculoItem}
                      onChange={(e) => setMemoriaCalculoItem(e.target.value)}
                      placeholder="Ex.: 4,20 x 2,80 = 11,76 m²"
                      maxLength={200}
                    />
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

          {itensOrcamento.length > 0 && (
            <section className="orcamentos-cartao orcamentos-resumo-financeiro">
              <h2>Resumo financeiro</h2>
              <ul className="orcamentos-resumo-lista">
                <li>
                  <span>Custo direto</span>
                  <strong>{formatarMoeda(totalOrcamentoAberto)}</strong>
                </li>
                <li>
                  <span>BDI ({formatarPercentual(bdiPercentualNumero)})</span>
                  <strong>{formatarMoeda(valorBdiOrcamentoAberto)}</strong>
                </li>
                <li>
                  <span>Impostos ({formatarPercentual(impostosPercentualNumero)})</span>
                  <strong>{formatarMoeda(valorImpostosOrcamentoAberto)}</strong>
                </li>
                <li className="orcamentos-resumo-total">
                  <span>Total geral</span>
                  <strong>{formatarMoeda(totalComBdiEImpostos)}</strong>
                </li>
              </ul>
            </section>
          )}

          {itensOrcamento.length > 0 && (
            <section className="orcamentos-cartao">
              <button
                type="button"
                className="orcamentos-curva-abc-alternar"
                onClick={() => setCurvaAbcVisivel((atual) => !atual)}
                aria-expanded={curvaAbcVisivel}
              >
                <span aria-hidden="true">{curvaAbcVisivel ? "▾" : "▸"}</span> 📊 Curva ABC — itens que mais pesam no custo
              </button>

              {curvaAbcVisivel && (
                <div className="orcamentos-tabela-wrap">
                  <table className="orcamentos-tabela">
                    <thead>
                      <tr>
                        <th scope="col">Pos.</th>
                        <th scope="col">Descrição</th>
                        <th scope="col">Valor</th>
                        <th scope="col">% do total</th>
                        <th scope="col">% acumulado</th>
                        <th scope="col">Classe</th>
                      </tr>
                    </thead>
                    <tbody>
                      {curvaAbc.map((item) => (
                        <tr key={item.chaveLocal}>
                          <td data-label="Pos.">{item.posicao}</td>
                          <td data-label="Descrição">{item.descricao}</td>
                          <td data-label="Valor" className="orcamentos-valor">
                            {formatarMoeda(item.valorTotalItem)}
                          </td>
                          <td data-label="% do total" className="orcamentos-valor">
                            {formatarPercentual(item.participacao * 100)}
                          </td>
                          <td data-label="% acumulado" className="orcamentos-valor">
                            {formatarPercentual(item.acumulado * 100)}
                          </td>
                          <td data-label="Classe">
                            <span className={"orcamentos-classe-abc orcamentos-classe-" + item.classe.toLowerCase()}>{item.classe}</span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <p className="orcamentos-dica-catalogo">
                    Classe A: itens que, somados, chegam a 80% do custo direto (prioridade de controle). Classe B: até 95%.
                    Classe C: o restante.
                  </p>
                </div>
              )}
            </section>
          )}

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

// ====================================================================
// COMPONENTE PRINCIPAL — alterna entre "Orçamentos" e "Simulações"
// ====================================================================

export default function Orcamentos() {
  const [abaPrincipal, setAbaPrincipal] = useState("orcamentos");

  return (
    <div className="orcamentos-pagina-raiz">
      <div className="orcamentos-abas-principal" role="tablist" aria-label="Orçamentos">
        <button
          type="button"
          role="tab"
          aria-selected={abaPrincipal === "orcamentos"}
          className={abaPrincipal === "orcamentos" ? "ativo" : ""}
          onClick={() => setAbaPrincipal("orcamentos")}
        >
          Orçamentos
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={abaPrincipal === "simulacoes"}
          className={abaPrincipal === "simulacoes" ? "ativo" : ""}
          onClick={() => setAbaPrincipal("simulacoes")}
        >
          Simulações
        </button>
      </div>

      {abaPrincipal === "orcamentos" ? <OrcamentosConteudo /> : <Simulacoes />}
    </div>
  );
}
