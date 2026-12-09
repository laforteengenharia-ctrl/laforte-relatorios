import { useEffect, useMemo, useState } from "react";

import "./MedicaoContrato.css";
import { supabase } from "../../services/supabase";
import { obterTokenDrive } from "../../services/driveAuth";
import { fetchComRetentativa } from "../../utils/fetchComRetentativa";
import { GOOGLE_DRIVE_SCRIPT_URL } from "../../config/googleDriveScript";
import MedicaoMemorial from "./MedicaoMemorial";
import { LOGO_CASAN_BASE64 } from "./logoCasan";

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

function formatarPercentual(valor) {
  return new Intl.NumberFormat("pt-BR", {
    style: "percent",
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(Number.isFinite(valor) ? valor : 0);
}

function gerarIdLocal() {
  return globalThis.crypto?.randomUUID?.() || (String(Date.now()) + "-" + Math.random().toString(16).slice(2));
}

// Normaliza texto para busca (sem acento, minúsculo) — usado tanto na caixa
// de pesquisa de itens quanto para casar a descrição digitada com o
// catálogo. Duplicado de propósito (mesmo padrão já usado em várias telas
// deste projeto).
function normalizarTexto(valor) {
  return String(valor || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();
}

// Sugestões de seções/categorias comuns da planilha de medição da CASAN —
// aparecem no autocompletar do campo "Seção", mas o usuário pode digitar
// qualquer nome (pedido do usuário em 04/12/2026, para deixar a Planilha
// ATA com a mesma estrutura por código/seção do modelo oficial).
const SECOES_SUGERIDAS = [
  "CANTEIRO DE OBRAS",
  "ADMINISTRAÇÃO LOCAL",
  "SERVIÇOS TÉCNICOS",
  "SERVIÇOS PRELIMINARES",
  "MOVIMENTO DE TERRA",
  "REDES",
  "LIGAÇÕES",
  "PAVIMENTAÇÃO",
  "LIMPEZA E DESMOBILIZAÇÃO",
];

function dataLocalHoje() {
  const hoje = new Date();
  const ano = hoje.getFullYear();
  const mes = String(hoje.getMonth() + 1).padStart(2, "0");
  const dia = String(hoje.getDate()).padStart(2, "0");
  return ano + "-" + mes + "-" + dia;
}

// Duplicado de propósito de CustosContrato.jsx — mesma interpretação de
// data (incluindo o formato ISO que vem do Supabase) usada em vários
// arquivos deste projeto.
function interpretarData(data) {
  if (!data) return null;
  if (data instanceof Date) return Number.isNaN(data.getTime()) ? null : data;

  const texto = String(data).trim();
  if (!texto) return null;

  let partes = texto.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:$|[T\s])/);
  if (partes) {
    const dataIso = new Date(Date.UTC(Number(partes[1]), Number(partes[2]) - 1, Number(partes[3])));
    if (dataIso.getUTCFullYear() === Number(partes[1]) && dataIso.getUTCMonth() === Number(partes[2]) - 1 && dataIso.getUTCDate() === Number(partes[3])) return dataIso;
    return null;
  }

  partes = texto.match(/^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})$/);
  if (partes) {
    const dia = Number(partes[1]);
    const mes = Number(partes[2]) - 1;
    const ano = Number(partes[3]);
    const dataBrasileira = new Date(Date.UTC(ano, mes, dia));
    if (dataBrasileira.getUTCFullYear() === ano && dataBrasileira.getUTCMonth() === mes && dataBrasileira.getUTCDate() === dia) return dataBrasileira;
    return null;
  }

  const dataInterpretada = new Date(texto);
  return Number.isNaN(dataInterpretada.getTime()) ? null : dataInterpretada;
}

function formatarData(data) {
  const dataInterpretada = interpretarData(data);
  if (!dataInterpretada) return "—";
  return new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "short",
    timeZone: "UTC",
  }).format(dataInterpretada);
}

// Igual a formatarData, mas com o ano em 2 dígitos (dd/mm/aa) — usado só no
// cabeçalho do boletim de medição, onde o arquivo oficial da CASAN grava a
// data nesse formato mais curto (ver obterCabecalhoBoletim).
function formatarDataAnoCurto(data) {
  const dataInterpretada = interpretarData(data);
  if (!dataInterpretada) return "—";
  return new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "2-digit",
    timeZone: "UTC",
  }).format(dataInterpretada);
}

function formatarPeriodo(medicao) {
  if (!medicao.data_inicio && !medicao.data_fim) return "período não informado";
  const inicio = medicao.data_inicio ? formatarData(medicao.data_inicio) : "início não informado";
  const fim = medicao.data_fim ? formatarData(medicao.data_fim) : "em andamento";
  return inicio + " a " + fim;
}

// Rótulo exibido para uma medição: "Medição 01" ou, quando ela tem um nome
// (frentes/ETEs medidas em paralelo pelo mesmo número — ver nota acima de
// medicaoAnterior/resumoMedicoes), "Medição 01 — ETE Canasvieiras".
function rotuloMedicao(medicao) {
  if (!medicao) return "";
  const base = "Medição " + String(medicao.numero).padStart(2, "0");
  return medicao.nome ? base + " — " + medicao.nome : base;
}

// =====================================================
// COMPONENTE
// =====================================================

export default function MedicaoContrato({ contratoSelecionado, voltar, abrirRelatorios }) {
  const contratoId = contratoSelecionado?.id ? Number(contratoSelecionado.id) : null;

  // ------------------- ITENS DO ORÇAMENTO -------------------
  const [itens, setItens] = useState([]);
  const [carregandoItens, setCarregandoItens] = useState(true);
  const [erroItens, setErroItens] = useState("");

  const [codigoItem, setCodigoItem] = useState("");
  const [secaoItem, setSecaoItem] = useState("");
  const [descricaoItem, setDescricaoItem] = useState("");
  const [unidadeItem, setUnidadeItem] = useState("un");
  const [quantidadeItem, setQuantidadeItem] = useState("");
  const [valorUnitarioItem, setValorUnitarioItem] = useState("");
  const [salvandoItem, setSalvandoItem] = useState(false);
  const [erroItemFormulario, setErroItemFormulario] = useState("");

  const [editandoItemId, setEditandoItemId] = useState(null);
  const [edicaoItemForm, setEdicaoItemForm] = useState(null);
  const [removendoItemId, setRemovendoItemId] = useState(null);

  // ------------------- PESQUISA DE ITENS (ATA e cada medição) -------------------
  const [termoBusca, setTermoBusca] = useState("");

  // ------------------- SUB-ABA DENTRO DE UMA MEDIÇÃO -------------------
  // "planilha" = valor a cobrar (tela que já existia); "memorial" = memorial
  // de cálculo (blocos livres) daquela medição.
  const [subAbaMedicao, setSubAbaMedicao] = useState("planilha");

  // ------------------- MEDIÇÕES -------------------
  const [medicoes, setMedicoes] = useState([]);
  const [carregandoMedicoes, setCarregandoMedicoes] = useState(true);
  const [medicaoSelecionadaId, setMedicaoSelecionadaId] = useState("");

  // { [medicaoId]: { [contratoItemId]: quantidade_acumulada } }
  const [quantidadesPorMedicao, setQuantidadesPorMedicao] = useState({});
  const [carregandoQuantidades, setCarregandoQuantidades] = useState(false);

  // { [contratoItemId]: "valor digitado" } — só da medição selecionada
  const [edicaoAtual, setEdicaoAtual] = useState({});
  const [salvandoQuantidades, setSalvandoQuantidades] = useState(false);
  const [erroSalvarQuantidades, setErroSalvarQuantidades] = useState("");
  const [sucessoSalvar, setSucessoSalvar] = useState(false);

  const [lancandoReceber, setLancandoReceber] = useState(false);
  const [erroLancarReceber, setErroLancarReceber] = useState("");
  const [medicoesLancadas, setMedicoesLancadas] = useState(() => new Set());
  const [exportandoMedicao, setExportandoMedicao] = useState(false);

  // ------------------- ABAS (Planilha ATA / cada medição) -------------------
  // "ata" = aba com os itens do orçamento (planilha de preços padrão);
  // qualquer outro valor é o id de uma medição (aba daquela medição).
  const [abaAtiva, setAbaAtiva] = useState("ata");

  // ------------------- VALOR DO CONTRATO (cabeçalho financeiro) -------------------
  const [valorContrato, setValorContrato] = useState(null);
  const [carregandoValorContrato, setCarregandoValorContrato] = useState(true);
  const [editandoValorContrato, setEditandoValorContrato] = useState(false);
  const [valorContratoInput, setValorContratoInput] = useState("");
  const [salvandoValorContrato, setSalvandoValorContrato] = useState(false);
  const [erroValorContrato, setErroValorContrato] = useState("");

  // =====================================================
  // CARREGAR ITENS DO ORÇAMENTO
  // =====================================================

  async function carregarItens() {
    if (!contratoId) {
      setItens([]);
      setCarregandoItens(false);
      return;
    }
    setCarregandoItens(true);
    setErroItens("");
    const { data, error } = await supabase
      .from("contrato_itens")
      .select("*")
      .eq("contrato_id", contratoId)
      .order("ordem", { ascending: true });

    if (error) {
      console.error("Erro ao carregar os itens do orçamento:", error);
      setErroItens("Não foi possível carregar os itens do orçamento deste contrato.");
      setItens([]);
    } else {
      setItens(data || []);
    }
    setCarregandoItens(false);
  }

  // =====================================================
  // CARREGAR MEDIÇÕES DO CONTRATO (mesmo cadastro de Relatórios fotográficos)
  // =====================================================

  async function carregarMedicoes() {
    if (!contratoId) {
      setMedicoes([]);
      setCarregandoMedicoes(false);
      return;
    }
    setCarregandoMedicoes(true);
    const { data, error } = await supabase
      .from("medicoes")
      .select("id,numero,nome,data_inicio,data_fim,status")
      .eq("contrato_id", contratoId)
      .order("numero", { ascending: true });

    if (error) {
      console.error("Erro ao carregar as medições do contrato:", error);
      setMedicoes([]);
    } else {
      setMedicoes(data || []);
    }
    setCarregandoMedicoes(false);
  }

  useEffect(() => {
    carregarItens();
    carregarMedicoes();
    carregarValorContrato();
    setMedicaoSelecionadaId("");
    setMedicoesLancadas(new Set());
    setAbaAtiva("ata");
    setSubAbaMedicao("planilha");
    setTermoBusca("");
    setEditandoValorContrato(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contratoId]);

  // =====================================================
  // CARREGAR / SALVAR O VALOR DO CONTRATO (cabeçalho financeiro)
  // =====================================================

  async function carregarValorContrato() {
    if (!contratoId) {
      setValorContrato(null);
      setCarregandoValorContrato(false);
      return;
    }
    setCarregandoValorContrato(true);
    const { data, error } = await supabase
      .from("contratos")
      .select("valor_contrato")
      .eq("id", contratoId)
      .single();

    if (error) {
      console.error("Erro ao carregar o valor do contrato:", error);
      setValorContrato(null);
    } else {
      setValorContrato(data?.valor_contrato != null ? Number(data.valor_contrato) : null);
    }
    setCarregandoValorContrato(false);
  }

  function iniciarEdicaoValorContrato() {
    setValorContratoInput(valorContrato != null ? String(valorContrato) : "");
    setErroValorContrato("");
    setEditandoValorContrato(true);
  }

  function cancelarEdicaoValorContrato() {
    setEditandoValorContrato(false);
    setErroValorContrato("");
  }

  async function salvarValorContrato() {
    const valor = Number(valorContratoInput);
    if (!(valor >= 0) || !Number.isFinite(valor)) {
      setErroValorContrato("Informe um valor válido.");
      return;
    }
    setSalvandoValorContrato(true);
    setErroValorContrato("");
    try {
      const { error } = await supabase
        .from("contratos")
        .update({ valor_contrato: valor })
        .eq("id", contratoId);
      if (error) throw error;
      setValorContrato(valor);
      setEditandoValorContrato(false);
    } catch (erro) {
      console.error("Erro ao salvar o valor do contrato:", erro);
      setErroValorContrato("Não foi possível salvar o valor do contrato. " + (erro.message || ""));
    } finally {
      setSalvandoValorContrato(false);
    }
  }

  // Seleciona a medição mais recente por padrão, assim que a lista chega.
  useEffect(() => {
    if (!medicaoSelecionadaId && medicoes.length > 0) {
      setMedicaoSelecionadaId(String(medicoes[medicoes.length - 1].id));
    }
  }, [medicoes, medicaoSelecionadaId]);

  // Carrega as quantidades acumuladas de TODAS as medições do contrato de
  // uma vez — precisamos disso para achar a medição anterior de cada item,
  // não só a selecionada no momento.
  useEffect(() => {
    let ativo = true;

    async function carregarQuantidades() {
      if (medicoes.length === 0) {
        setQuantidadesPorMedicao({});
        return;
      }
      setCarregandoQuantidades(true);
      const idsMedicoes = medicoes.map((medicao) => Number(medicao.id));
      const { data, error } = await supabase
        .from("medicao_itens")
        .select("medicao_id,contrato_item_id,quantidade_acumulada")
        .in("medicao_id", idsMedicoes);

      if (!ativo) return;

      if (error) {
        console.error("Erro ao carregar as quantidades das medições:", error);
        setQuantidadesPorMedicao({});
      } else {
        const mapa = {};
        (data || []).forEach((linha) => {
          const chaveMedicao = String(linha.medicao_id);
          if (!mapa[chaveMedicao]) mapa[chaveMedicao] = {};
          mapa[chaveMedicao][String(linha.contrato_item_id)] = Number(linha.quantidade_acumulada) || 0;
        });
        setQuantidadesPorMedicao(mapa);
      }
      setCarregandoQuantidades(false);
    }

    carregarQuantidades();
    return () => {
      ativo = false;
    };
  }, [medicoes]);

  const medicaoSelecionada = medicoes.find((medicao) => String(medicao.id) === String(medicaoSelecionadaId)) || null;

  // "Medição anterior" de uma medição é a mais recente, de MESMO NOME
  // (mesma "frente"), com número menor. Contratos normais têm todas as
  // medições sem nome (nome = null), então isso se comporta exatamente
  // como antes: uma sequência só, por número. Mas quando a CASAN mede mais
  // de uma frente/ETE em paralelo sob o mesmo número (ex.: contrato 1486 —
  // duas "Medição 01", uma por ETE, diferenciadas pelo nome), cada frente
  // tem sua própria sequência independente — a Medição 01 de uma ETE não é
  // "anterior" a nada da outra ETE, mesmo tendo o mesmo número.
  const medicaoAnterior = useMemo(() => {
    if (!medicaoSelecionada) return null;
    const frenteSelecionada = medicaoSelecionada.nome || "";
    const anteriores = medicoes.filter(
      (medicao) => (medicao.nome || "") === frenteSelecionada && Number(medicao.numero) < Number(medicaoSelecionada.numero)
    );
    if (anteriores.length === 0) return null;
    return anteriores.reduce((maisRecente, atual) =>
      Number(atual.numero) > Number(maisRecente.numero) ? atual : maisRecente
    );
  }, [medicoes, medicaoSelecionada]);

  // Ao trocar de medição (ou quando os itens/quantidades mudam), recarrega
  // os valores já salvos para a área de edição.
  //
  // Para um item que ainda NÃO tem quantidade salva nesta medição, o campo
  // começa preenchido com a quantidade acumulada da medição ANTERIOR (não
  // vazio/zero) — igual à planilha oficial da CASAN, onde o acumulado nunca
  // "volta" de um período para o outro. Sem isso, ao abrir uma medição nova
  // (que ainda não tem nada lançado) o app comparava "0" com o acumulado já
  // registrado na medição anterior e mostrava um "valor a cobrar" gigante e
  // negativo (ex.: -R$ 552.351,55), em vez de R$ 0,00 — já que nada mudou
  // ainda nesta medição. Um item explicitamente salvo com quantidade 0 numa
  // medição continua mostrando 0 normalmente (só falta de registro vira
  // "herda da anterior", não um valor salvo de fato).
  useEffect(() => {
    if (!medicaoSelecionadaId) {
      setEdicaoAtual({});
      return;
    }
    const salvos = quantidadesPorMedicao[String(medicaoSelecionadaId)] || {};
    const anteriores = medicaoAnterior ? quantidadesPorMedicao[String(medicaoAnterior.id)] || {} : {};
    const novo = {};
    itens.forEach((item) => {
      const valorSalvo = salvos[String(item.id)];
      if (valorSalvo != null) {
        novo[item.id] = String(valorSalvo);
      } else {
        const valorAnterior = anteriores[String(item.id)];
        novo[item.id] = valorAnterior != null ? String(valorAnterior) : "";
      }
    });
    setEdicaoAtual(novo);
    setSucessoSalvar(false);
    setErroSalvarQuantidades("");
    setErroLancarReceber("");
  }, [medicaoSelecionadaId, itens, medicaoAnterior, quantidadesPorMedicao]);

  function alterarQuantidade(itemId, valor) {
    setSucessoSalvar(false);
    setEdicaoAtual((atual) => ({ ...atual, [itemId]: valor }));
  }

  // =====================================================
  // CÁLCULO DA PLANILHA DE MEDIÇÃO
  // =====================================================

  const itensCalculados = useMemo(() => {
    const quantidadesAnteriores = medicaoAnterior
      ? quantidadesPorMedicao[String(medicaoAnterior.id)] || {}
      : {};

    return itens.map((item) => {
      const qtdContratada = Number(item.quantidade_contratada) || 0;
      const valorUnitario = Number(item.valor_unitario) || 0;
      const valorTotalItem = qtdContratada * valorUnitario;
      const acumuladaAtual = Number(edicaoAtual[item.id]) || 0;
      const acumuladaAnterior = Number(quantidadesAnteriores[String(item.id)]) || 0;
      const valorAcumuladoAtual = acumuladaAtual * valorUnitario;
      const valorAcumuladoAnterior = acumuladaAnterior * valorUnitario;
      const valorNestaMedicao = valorAcumuladoAtual - valorAcumuladoAnterior;
      // Quantidade "Realização no Período" do boletim oficial da CASAN — a
      // diferença de quantidade executada só NESTE período (não a
      // acumulada). Par de valorNestaMedicao (que já é o custo desse
      // período), usado na planilha exportada para bater exatamente com o
      // modelo oficial ("Realização no Período": Quant. e Custo).
      const quantidadeNestaMedicao = acumuladaAtual - acumuladaAnterior;
      const percentualAtual = qtdContratada > 0 ? acumuladaAtual / qtdContratada : 0;

      return {
        item,
        valorTotalItem,
        acumuladaAtual,
        acumuladaAnterior,
        valorAcumuladoAtual,
        valorAcumuladoAnterior,
        valorNestaMedicao,
        quantidadeNestaMedicao,
        percentualAtual,
        excedeContratado: acumuladaAtual > qtdContratada + 0.0001,
      };
    });
  }, [itens, edicaoAtual, medicaoAnterior, quantidadesPorMedicao]);

  const totalOrcamento = useMemo(
    () => itens.reduce((soma, item) => soma + (Number(item.quantidade_contratada) || 0) * (Number(item.valor_unitario) || 0), 0),
    [itens]
  );
  const totalAcumuladoAtual = useMemo(
    () => itensCalculados.reduce((soma, calc) => soma + calc.valorAcumuladoAtual, 0),
    [itensCalculados]
  );
  const totalMedicaoAtual = useMemo(
    () => itensCalculados.reduce((soma, calc) => soma + calc.valorNestaMedicao, 0),
    [itensCalculados]
  );
  const percentualAcumuladoGeral = totalOrcamento > 0 ? totalAcumuladoAtual / totalOrcamento : 0;

  // =====================================================
  // SEÇÕES (organização por Código/Seção, igual à planilha oficial da
  // CASAN) E PESQUISA DE ITENS — pedido do usuário em 04/12/2026.
  // =====================================================

  // Nomes de seção já usados neste contrato + sugestões padrão, para o
  // autocompletar do campo "Seção" (sem repetir nomes).
  const secoesConhecidas = useMemo(() => {
    const vistas = new Set();
    const lista = [];
    itens.forEach((item) => {
      const nome = (item.secao || "").trim();
      if (nome && !vistas.has(nome)) {
        vistas.add(nome);
        lista.push(nome);
      }
    });
    SECOES_SUGERIDAS.forEach((nome) => {
      if (!vistas.has(nome)) {
        vistas.add(nome);
        lista.push(nome);
      }
    });
    return lista;
  }, [itens]);

  const itensFiltrados = useMemo(() => {
    const termo = normalizarTexto(termoBusca);
    if (!termo) return itens;
    return itens.filter(
      (item) => normalizarTexto(item.codigo).includes(termo) || normalizarTexto(item.descricao).includes(termo)
    );
  }, [itens, termoBusca]);

  // Quebra o texto de `secao` de um item em uma lista de linhas de
  // cabeçalho (uma por nível de categoria) — ver nota em
  // 20261208000000_preencher_secao_itens_catalogo_casan.sql. Um item sem
  // nada em `secao` não tem cabeçalho próprio: ele continua pertencendo à
  // seção do item anterior (igual à planilha oficial da CASAN, que só
  // repete o cabeçalho quando a categoria muda).
  // Cada linha pode vir marcada com "**texto**" quando ela é NEGRITO na
  // planilha oficial da CASAN (migração 20261208020000 — conferido célula a
  // célula que o negrito não segue um padrão de profundidade: duas linhas
  // de um mesmo item podem ser negrito e as duas seguintes não).
  function linhasDeSecao(item) {
    return String(item.secao || "")
      .split("\n")
      .map((linha) => linha.trim())
      .filter(Boolean)
      .map((linha) => {
        const negrito = linha.startsWith("**") && linha.endsWith("**") && linha.length > 4;
        return { texto: negrito ? linha.slice(2, -2).trim() : linha, negrito };
      });
  }

  // Agrupa os itens (já filtrados pela pesquisa) em blocos SEQUENCIAIS: um
  // bloco novo começa sempre que o item tem alguma linha de cabeçalho em
  // `secao` (ele pode ter várias, ex.: "REFORMA E MANUTENÇÃO CIVIL" >
  // "UNIDADES OPERACIONAIS AGGF/AMLN" > "CANTEIRO DE OBRAS" > "CONSTRUÇÃO
  // DO CANTEIRO"); itens sem cabeçalho entram no bloco aberto mais
  // recente. Isso é diferente de um simples "agrupar por nome igual" —
  // ver a mesma nota acima — porque a planilha oficial não repete um
  // cabeçalho que não mudou, então o mesmo texto de seção não pode ser
  // usado como chave única.
  const gruposAta = useMemo(() => {
    const grupos = [];
    let grupoAtual = null;
    itensFiltrados.forEach((item) => {
      const linhasCabecalho = linhasDeSecao(item);
      if (linhasCabecalho.length > 0 || !grupoAtual) {
        grupoAtual = { linhasCabecalho, itens: [] };
        grupos.push(grupoAtual);
      }
      grupoAtual.itens.push(item);
    });
    return grupos.map((grupo) => ({
      ...grupo,
      subtotal: grupo.itens.reduce(
        (soma, item) => soma + (Number(item.quantidade_contratada) || 0) * (Number(item.valor_unitario) || 0),
        0
      ),
    }));
  }, [itensFiltrados]);

  const itensCalculadosFiltrados = useMemo(() => {
    const termo = normalizarTexto(termoBusca);
    if (!termo) return itensCalculados;
    return itensCalculados.filter(
      (calc) => normalizarTexto(calc.item.codigo).includes(termo) || normalizarTexto(calc.item.descricao).includes(termo)
    );
  }, [itensCalculados, termoBusca]);

  // Mesmo agrupamento sequencial por cabeçalho de seção (ver gruposAta
  // acima), aplicado à planilha de cada medição — subtotal por bloco das
  // colunas de valor (acumulado e desta medição).
  const gruposMedicao = useMemo(() => {
    const grupos = [];
    let grupoAtual = null;
    itensCalculadosFiltrados.forEach((calc) => {
      const linhasCabecalho = linhasDeSecao(calc.item);
      if (linhasCabecalho.length > 0 || !grupoAtual) {
        grupoAtual = { linhasCabecalho, calculos: [] };
        grupos.push(grupoAtual);
      }
      grupoAtual.calculos.push(calc);
    });
    return grupos.map((grupo) => ({
      ...grupo,
      subtotalAcumulado: grupo.calculos.reduce((soma, calc) => soma + calc.valorAcumuladoAtual, 0),
      subtotalMedicaoAtual: grupo.calculos.reduce((soma, calc) => soma + calc.valorNestaMedicao, 0),
    }));
  }, [itensCalculadosFiltrados]);

  // =====================================================
  // RESUMO FINANCEIRO DO CONTRATO (cabeçalho: valor de cada medição, total
  // usado e saldo livre) — usa sempre os valores já SALVOS de cada medição
  // (não o que está sendo digitado agora na aba aberta), para refletir o
  // que realmente está lançado no banco.
  //
  // Agrupado por "frente" (campo nome da medição): contratos normais têm
  // todas as medições sem nome, então existe uma frente só ("") e isso se
  // comporta exatamente como antes — uma sequência cronológica única,
  // "valor desta medição" = diferença do acumulado para o acumulado da
  // medição anterior. Quando o contrato tem medições com nomes diferentes
  // (ex.: duas ETEs, cada uma com sua própria Medição 01), cada frente
  // mantém sua PRÓPRIA sequência/acumulado independente — a Medição 01 de
  // uma ETE não entra na conta da outra. O "Total usado" do contrato soma
  // o acumulado mais recente de cada frente.
  // =====================================================

  const resumoMedicoes = useMemo(() => {
    const ordenadas = [...medicoes].sort((a, b) => Number(a.numero) - Number(b.numero));
    const porFrente = {}; // { [nome || ""]: { ultimaQuantidadePorItem: {...}, acumuladoAtual: number } }

    function obterFrente(nome) {
      const chave = nome || "";
      if (!porFrente[chave]) {
        porFrente[chave] = { ultimaQuantidadePorItem: {}, acumuladoAtual: 0 };
      }
      return porFrente[chave];
    }

    return ordenadas.map((medicao) => {
      const frente = obterFrente(medicao.nome);
      const acumuladoAnteriorFrente = frente.acumuladoAtual;
      const salvos = quantidadesPorMedicao[String(medicao.id)] || {};
      let acumuladoAtualFrente = 0;
      itens.forEach((item) => {
        const chave = String(item.id);
        const valorSalvo = salvos[chave];
        const qtd = valorSalvo != null ? Number(valorSalvo) || 0 : frente.ultimaQuantidadePorItem[chave] || 0;
        if (valorSalvo != null) {
          frente.ultimaQuantidadePorItem[chave] = qtd;
        }
        acumuladoAtualFrente += qtd * (Number(item.valor_unitario) || 0);
      });
      frente.acumuladoAtual = acumuladoAtualFrente;
      const valor = acumuladoAtualFrente - acumuladoAnteriorFrente;
      return { medicao, valor, acumuladoAtual: acumuladoAtualFrente };
    });
  }, [medicoes, itens, quantidadesPorMedicao]);

  const totalUsadoContrato = useMemo(() => {
    const acumuladoFinalPorFrente = {};
    resumoMedicoes.forEach(({ medicao, acumuladoAtual }) => {
      acumuladoFinalPorFrente[medicao.nome || ""] = acumuladoAtual;
    });
    return Object.values(acumuladoFinalPorFrente).reduce((soma, valor) => soma + valor, 0);
  }, [resumoMedicoes]);

  const saldoLivreContrato = valorContrato != null ? valorContrato - totalUsadoContrato : null;

  // =====================================================
  // SALVAR AS QUANTIDADES DA MEDIÇÃO SELECIONADA
  // =====================================================

  async function persistirQuantidades() {
    if (!medicaoSelecionadaId || itens.length === 0) return false;
    setSalvandoQuantidades(true);
    setErroSalvarQuantidades("");
    try {
      const linhas = itens.map((item) => ({
        medicao_id: Number(medicaoSelecionadaId),
        contrato_item_id: Number(item.id),
        quantidade_acumulada: Number(edicaoAtual[item.id]) || 0,
        atualizado_em: new Date().toISOString(),
      }));

      const { error } = await supabase
        .from("medicao_itens")
        .upsert(linhas, { onConflict: "medicao_id,contrato_item_id" });

      if (error) throw error;

      setQuantidadesPorMedicao((atual) => {
        const copia = { ...atual };
        const chave = String(medicaoSelecionadaId);
        const novoMapa = { ...(copia[chave] || {}) };
        linhas.forEach((linha) => {
          novoMapa[String(linha.contrato_item_id)] = linha.quantidade_acumulada;
        });
        copia[chave] = novoMapa;
        return copia;
      });

      return true;
    } catch (erro) {
      console.error("Erro ao salvar as quantidades da medição:", erro);
      setErroSalvarQuantidades("Não foi possível salvar as quantidades. " + (erro.message || ""));
      return false;
    } finally {
      setSalvandoQuantidades(false);
    }
  }

  async function salvarQuantidades() {
    const sucesso = await persistirQuantidades();
    setSucessoSalvar(sucesso);
  }

  // =====================================================
  // CRUD DOS ITENS DO ORÇAMENTO
  // =====================================================

  async function adicionarItem(evento) {
    evento.preventDefault();
    setErroItemFormulario("");

    const descricao = descricaoItem.trim();
    const quantidade = Number(quantidadeItem);
    const valorUnitario = Number(valorUnitarioItem);

    if (!descricao || !(quantidade > 0) || !(valorUnitario >= 0) || !Number.isFinite(valorUnitario)) {
      setErroItemFormulario("Preencha a descrição, a quantidade contratada e o valor unitário.");
      return;
    }

    setSalvandoItem(true);
    try {
      const { data, error } = await supabase
        .from("contrato_itens")
        .insert([
          {
            contrato_id: contratoId,
            ordem: itens.length + 1,
            codigo: codigoItem.trim() || null,
            secao: secaoItem.trim() || "Geral",
            descricao,
            unidade: unidadeItem.trim() || "un",
            quantidade_contratada: quantidade,
            valor_unitario: valorUnitario,
          },
        ])
        .select()
        .single();

      if (error) throw error;

      setItens((atual) => [...atual, data]);
      setCodigoItem("");
      setDescricaoItem("");
      setUnidadeItem("un");
      setQuantidadeItem("");
      setValorUnitarioItem("");
    } catch (erro) {
      console.error("Erro ao adicionar item do orçamento:", erro);
      setErroItemFormulario("Não foi possível adicionar o item. " + (erro.message || ""));
    } finally {
      setSalvandoItem(false);
    }
  }

  function iniciarEdicaoItem(item) {
    setEditandoItemId(item.id);
    setEdicaoItemForm({
      codigo: item.codigo || "",
      secao: item.secao || "",
      descricao: item.descricao || "",
      unidade: item.unidade || "",
      quantidade_contratada: String(item.quantidade_contratada ?? ""),
      valor_unitario: String(item.valor_unitario ?? ""),
    });
  }

  function cancelarEdicaoItem() {
    setEditandoItemId(null);
    setEdicaoItemForm(null);
  }

  async function salvarEdicaoItem(itemId) {
    const descricao = edicaoItemForm.descricao.trim();
    const quantidade = Number(edicaoItemForm.quantidade_contratada);
    const valorUnitario = Number(edicaoItemForm.valor_unitario);

    if (!descricao || !(quantidade > 0) || !(valorUnitario >= 0) || !Number.isFinite(valorUnitario)) {
      alert("Preencha a descrição, a quantidade contratada e o valor unitário.");
      return;
    }

    setSalvandoItem(true);
    try {
      const unidade = edicaoItemForm.unidade.trim() || "un";
      const codigo = edicaoItemForm.codigo.trim() || null;
      const secao = edicaoItemForm.secao.trim() || "Geral";
      const { error } = await supabase
        .from("contrato_itens")
        .update({
          codigo,
          secao,
          descricao,
          unidade,
          quantidade_contratada: quantidade,
          valor_unitario: valorUnitario,
        })
        .eq("id", itemId);

      if (error) throw error;

      setItens((atual) =>
        atual.map((item) =>
          item.id === itemId
            ? { ...item, codigo, secao, descricao, unidade, quantidade_contratada: quantidade, valor_unitario: valorUnitario }
            : item
        )
      );
      cancelarEdicaoItem();
    } catch (erro) {
      console.error("Erro ao salvar item do orçamento:", erro);
      alert("Não foi possível salvar o item.\n\n" + (erro.message || ""));
    } finally {
      setSalvandoItem(false);
    }
  }

  async function removerItem(item) {
    const confirmar = window.confirm(
      `Remover o item "${item.descricao}" do orçamento?\n\nTodos os valores já registrados para ele nas medições também serão removidos.`
    );
    if (!confirmar) return;

    setRemovendoItemId(item.id);
    try {
      const { error } = await supabase.from("contrato_itens").delete().eq("id", item.id);
      if (error) throw error;

      setItens((atual) => atual.filter((i) => i.id !== item.id));
      setQuantidadesPorMedicao((atual) => {
        const copia = {};
        Object.keys(atual).forEach((chave) => {
          const { [String(item.id)]: _removido, ...resto } = atual[chave];
          copia[chave] = resto;
        });
        return copia;
      });
    } catch (erro) {
      console.error("Erro ao remover item do orçamento:", erro);
      alert("Não foi possível remover o item.\n\n" + (erro.message || ""));
    } finally {
      setRemovendoItemId(null);
    }
  }

  // =====================================================
  // LANÇAR O VALOR DESTA MEDIÇÃO EM CONTAS A RECEBER
  // =====================================================

  async function lancarEmContasReceber() {
    if (!medicaoSelecionada || !(totalMedicaoAtual > 0)) return;

    const confirmar = window.confirm(
      `Salvar as quantidades e lançar ${formatarMoeda(totalMedicaoAtual)} em Contas a Receber para a ${rotuloMedicao(medicaoSelecionada)} deste contrato?`
    );
    if (!confirmar) return;

    setErroLancarReceber("");
    const salvo = await persistirQuantidades();
    if (!salvo) {
      setErroLancarReceber("As quantidades não foram salvas; o lançamento em Contas a Receber foi cancelado.");
      return;
    }

    setLancandoReceber(true);
    try {
      const token = await obterTokenDrive();
      const conta = {
        id: gerarIdLocal(),
        descricao: `${rotuloMedicao(medicaoSelecionada)} — Contrato ${contratoSelecionado.numero}`,
        categoria: "Faturamento de contrato",
        valor: totalMedicaoAtual,
        data: dataLocalHoje(),
        data_vencimento: dataLocalHoje(),
        observacao: `Lançado automaticamente pela aba Medição do contrato ${contratoSelecionado.numero}.`,
        contrato_numero: String(contratoSelecionado.numero || ""),
        contrato_nome: String(contratoSelecionado.nome || ""),
        cliente: String(contratoSelecionado.cliente || ""),
      };

      const respostaHttp = await fetchComRetentativa(GOOGLE_DRIVE_SCRIPT_URL, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({ acao: "salvar_conta_receber", conta, token }),
      });
      const resultado = await respostaHttp.json();

      if (!respostaHttp.ok || !resultado?.ok) {
        throw new Error(
          resultado?.erro_auth
            ? "Sua sessão expirou. Faça login novamente para continuar."
            : resultado?.erro || "O Drive não confirmou o lançamento."
        );
      }

      setMedicoesLancadas((atual) => new Set(atual).add(String(medicaoSelecionada.id)));
      alert("Lançado em Contas a Receber. Você pode acompanhar em Gestão de custos → Contas a Receber.");
    } catch (erro) {
      console.error("Erro ao lançar em Contas a Receber:", erro);
      setErroLancarReceber("Não foi possível lançar em Contas a Receber. " + (erro.message || ""));
    } finally {
      setLancandoReceber(false);
    }
  }

  // =====================================================
  // EXPORTAR A PLANILHA DA MEDIÇÃO (PDF via impressão do navegador, Excel
  // via CSV) — mesmo padrão de Orçamentos, sem precisar de nenhuma
  // biblioteca nova. Inclui o memorial de cálculo da medição junto (pedido
  // do usuário: "cada medição deve ter seu memorial de cálculo, junto as
  // medições"), buscando sempre a versão já SALVA no banco (não um
  // rascunho ainda não salvo na tela do memorial).
  // =====================================================

  async function buscarMemorialParaExportar(medicaoId) {
    const { data: blocosData, error: erroBlocos } = await supabase
      .from("medicao_memorial_blocos")
      .select("*")
      .eq("medicao_id", medicaoId)
      .order("ordem", { ascending: true });
    if (erroBlocos) throw erroBlocos;

    const idsBlocos = (blocosData || []).map((bloco) => bloco.id);
    let linhasData = [];
    if (idsBlocos.length > 0) {
      const { data, error } = await supabase
        .from("medicao_memorial_linhas")
        .select("*")
        .in("bloco_id", idsBlocos)
        .order("ordem", { ascending: true });
      if (error) throw error;
      linhasData = data || [];
    }

    const linhasPorBloco = new Map();
    linhasData.forEach((linha) => {
      if (!linhasPorBloco.has(linha.bloco_id)) linhasPorBloco.set(linha.bloco_id, []);
      linhasPorBloco.get(linha.bloco_id).push(linha);
    });

    return (blocosData || []).map((bloco) => ({
      titulo: bloco.titulo || "",
      colunas: Array.isArray(bloco.colunas) ? bloco.colunas : [],
      linhas: (linhasPorBloco.get(bloco.id) || []).map((linha) => ({
        rotulo: linha.rotulo || "",
        valores: Array.isArray(linha.valores) ? linha.valores : [],
      })),
    }));
  }

  // Cabeçalho oficial do "Boletim de Medição" da CASAN — conferido célula a
  // célula nas planilhas de referência enviadas pelo usuário
  // ("Med01_-_Ilha_Norte_-_1529.xls", "Planilha_Casan.xls" e outras
  // medições reais de outros contratos): linhas 4 a 7 do arquivo original,
  // nessa ordem exata —
  //   Cidade : <cidade>          (branco)   <frente/obra>   (em branco,branco)  Parte da Obra:
  //   (em branco)                Início:    <data>          Prefixo  Razão  Código  NDO  Análise  No Terceiros
  //   Empreiteira:               (em branco,branco)   Término:  <data>  (em branco)  <razão=16>
  //   (em branco)  LA FORTE ENGENHARIA (em branco)  EOC<nº>/<ano>  (em branco x3)  <NDO=nº medição>  <Análise=data>
  //
  // "Prefixo", "Código" e "No Terceiros" são controle interno da CASAN —
  // não têm de onde vir no app, ficam em branco como no modelo oficial.
  // "Razão" é uma constante (= 16) idêntica em todos os arquivos reais
  // conferidos (não muda entre contratos nem medições — provavelmente um
  // código interno fixo da CASAN para a La Forte, não um dado do
  // contrato). "NDO" é o número da medição e "Análise" é a data final
  // dela — mesmo padrão observado nos arquivos reais (NDO bate com o
  // número da medição em todos eles).
  function obterCabecalhoBoletim() {
    const anoContrato = (() => {
      const anos = medicoes
        .map((medicao) => interpretarData(medicao.data_inicio))
        .filter(Boolean)
        .map((data) => data.getUTCFullYear());
      return anos.length > 0 ? Math.min(...anos) : new Date().getFullYear();
    })();

    return {
      cidade: contratoSelecionado?.cidade || "",
      frenteObra: medicaoSelecionada?.nome || contratoSelecionado?.nome || "",
      parteDaObra: "",
      // Nome igual ao que aparece no boletim oficial da CASAN ("LA Forte"),
      // não o nome completo da empresa — conferido na imagem real enviada
      // pela usuária em 09/12/2026.
      empreiteira: "LA Forte",
      contratoNumero: String(contratoSelecionado?.numero || ""),
      contratoEoc: contratoSelecionado?.numero ? `EOC ${contratoSelecionado.numero}/${anoContrato}` : "",
      // Ano com 2 dígitos (dd/mm/aa), igual ao formato do arquivo oficial —
      // com o ano de 4 dígitos (formatarData, usado no resto da tela) o
      // texto não cabia na coluna estreita do boletim e invadia a linha de
      // baixo (apontado pela usuária em 09/12/2026).
      inicio: medicaoSelecionada?.data_inicio ? formatarDataAnoCurto(medicaoSelecionada.data_inicio) : "",
      termino: medicaoSelecionada?.data_fim ? formatarDataAnoCurto(medicaoSelecionada.data_fim) : "",
      // Versões em Date (em vez de texto já formatado) só para a exportação
      // em Excel, que grava datas de verdade nas células (com formato de
      // número dd/mm/aa), igual ao arquivo oficial — a exportação em PDF e
      // a tela continuam usando os campos de texto acima.
      inicioData: interpretarData(medicaoSelecionada?.data_inicio),
      terminoData: interpretarData(medicaoSelecionada?.data_fim),
      prefixo: "",
      razao: "16",
      codigoAdmin: "",
      ndo: medicaoSelecionada?.numero != null ? String(medicaoSelecionada.numero) : "",
      analise: medicaoSelecionada?.data_fim
        ? formatarData(medicaoSelecionada.data_fim)
        : medicaoSelecionada?.data_inicio
        ? formatarData(medicaoSelecionada.data_inicio)
        : "",
      analiseData: interpretarData(medicaoSelecionada?.data_fim) || interpretarData(medicaoSelecionada?.data_inicio),
      noTerceiros: "",
    };
  }

  async function exportarMedicaoPdf() {
    if (!medicaoSelecionada || itensCalculados.length === 0) {
      alert("Nenhum item para exportar.");
      return;
    }
    setExportandoMedicao(true);
    try {
      const memorial = await buscarMemorialParaExportar(medicaoSelecionada.id);

      const janela = window.open("", "_blank");
      if (!janela) {
        alert("Permita a abertura de pop-ups para exportar a medição em PDF.");
        return;
      }

      const escapar = (valor) =>
        String(valor ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

      // Formato "contábil" igual ao arquivo real (sem "R$", zero aparece
      // como "-") — a planilha oficial da CASAN nunca usa símbolo de moeda,
      // só número puro (conferido célula a célula em 09/12/2026).
      const formatarNumeroContabil = (valor, casas = 2) => {
        const numero = Number(valor) || 0;
        if (numero === 0) return "-";
        return new Intl.NumberFormat("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas }).format(numero);
      };

      // Legenda pequena cinza + valor, na mesma célula (duas linhas) — os
      // campos "Contrato/% Obra Civil/% Material/Fatura/Medição/Mês-Ano" do
      // boletim oficial da CASAN (conferido no PDF com a logomarca em
      // 09/12/2026).
      // No boletim oficial o NOME DO CAMPO é que fica em destaque (tamanho
      // normal, preto) e o valor embaixo é que vem pequeno — o inverso do
      // que tínhamos (campo pequeno e cinza, valor grande) — corrigido
      // comparando com a imagem real enviada pela usuária em 09/12/2026.
      const celulaCampo = (campo, valor) => `<span class="campo">${escapar(campo)}</span>${valor ? escapar(valor) : ""}`;
      // Só "Contrato"/EOC usa o valor em fonte pequena: é o único texto
      // longo demais ("EOC 1551/2026") para caber numa linha só na coluna
      // estreita reservada a ele no tamanho normal.
      const celulaCampoValorPequeno = (campo, valor) =>
        `<span class="campo">${escapar(campo)}</span><span class="valor-pequeno">${escapar(valor || "")}</span>`;
      const mesAnoAnalise = (data) =>
        data ? new Intl.DateTimeFormat("pt-BR", { month: "long", year: "2-digit" }).format(data).replace(" de ", "-") : "";

      const tituloMedicao = escapar(rotuloMedicao(medicaoSelecionada));
      const cabecalho = obterCabecalhoBoletim();

      // Larguras das 11 colunas (A-K), nas mesmas proporções medidas célula a
      // célula no arquivo real (ver exportarMedicaoExcel) — sem isso as
      // colunas ficariam todas do mesmo tamanho e a coluna B (Serviços,
      // 38% da largura real) ficaria estreita demais.
      const colgroupBoletim = `<colgroup>
        <col style="width:4.5%"><col style="width:37.3%"><col style="width:2.4%">
        <col style="width:5.5%"><col style="width:5.7%"><col style="width:10.3%">
        <col style="width:5.7%"><col style="width:7.3%"><col style="width:5.7%">
        <col style="width:8.2%"><col style="width:7.3%">
      </colgroup>`;

      // Estrutura de 11 colunas do boletim oficial da CASAN, reproduzida
      // como uma grade A-K igual à planilha (mesmas mesclagens, mesmas
      // células em branco, mesmo destaque cinza/amarelo nas colunas que a
      // CASAN espera que a LA FORTE preencha) — conferida célula a célula
      // no arquivo real "Medição_01_-_Florianopolis_contrato_1551.xls" em
      // 09/12/2026, para o PDF sair visualmente igual ao Excel/ao oficial,
      // não só com os mesmos dados.
      const linhasTabela = gruposMedicao
        .flatMap((grupo) => [
          ...grupo.linhasCabecalho.map(
            (linha) => `<tr>
                <td></td>
                <td class="negrito-secao" style="font-weight:${linha.negrito ? 700 : 400}">${escapar(linha.texto)}</td>
                <td></td><td></td><td></td>
                <td class="num">-</td>
                <td class="entrada-periodo"></td>
                <td class="num">-</td>
                <td></td>
                <td class="num entrada-atual">-</td>
                <td class="num">-</td>
              </tr>`
          ),
          ...grupo.calculos.map(
            (calc) => `<tr>
                <td>${escapar(calc.item.codigo || "")}</td>
                <td>${escapar(calc.item.descricao)}</td>
                <td class="centro">${escapar(calc.item.unidade || "")}</td>
                <td class="num">${escapar(formatarNumeroContabil(calc.item.valor_unitario))}</td>
                <td class="num">${escapar(formatarNumeroContabil(calc.item.quantidade_contratada))}</td>
                <td class="num">${escapar(formatarNumeroContabil(calc.valorTotalItem))}</td>
                <td class="num entrada-periodo">${escapar(formatarNumeroContabil(calc.quantidadeNestaMedicao))}</td>
                <td class="num">${escapar(formatarNumeroContabil(calc.valorNestaMedicao))}</td>
                <td class="num">${escapar(formatarNumeroContabil(calc.acumuladaAnterior))}</td>
                <td class="num entrada-atual">${escapar(formatarNumeroContabil(calc.acumuladaAtual))}</td>
                <td class="num">${escapar(formatarNumeroContabil(calc.valorAcumuladoAtual))}</td>
              </tr>`
          ),
        ])
        .join("");

      const tabelaPrincipal = `<table class="tabela-secao">
        ${colgroupBoletim}
        <thead>
          <tr>
            <td rowspan="2" class="centro">Código</td><td rowspan="2" class="centro">SERVIÇOS</td><td rowspan="2" class="centro">un</td>
            <td rowspan="2" class="centro">Preço<br>Unitário</td>
            <td colspan="2" class="centro">Previsto</td>
            <td colspan="2" class="centro">Realização no Período</td>
            <td colspan="2" class="centro">Quant. Acumulada</td>
            <td class="centro">Custo</td>
          </tr>
          <tr>
            <td class="centro">Quant.</td><td class="centro">Custo</td><td class="centro">Quant.</td><td class="centro">Custo</td>
            <td class="centro">Anterior</td><td class="centro">Atual</td><td class="centro">Acumulado</td>
          </tr>
        </thead>
        <tbody>${linhasTabela}</tbody>
        <tfoot>
          <tr class="subtotal-secao">
            <td colspan="5">TOTAL PREVISTO DA ATA:</td>
            <td class="num">${escapar(formatarNumeroContabil(totalOrcamento))}</td>
            <td></td>
            <td class="num">${escapar(formatarNumeroContabil(totalMedicaoAtual))}</td>
            <td colspan="2"></td>
            <td class="num">${escapar(formatarNumeroContabil(totalAcumuladoAtual))}</td>
          </tr>
          ${
            valorContrato != null
              ? `<tr class="subtotal-secao"><td colspan="4">Contrato Retirada da ATA (R$):</td><td class="num">${escapar(formatarNumeroContabil(valorContrato))}</td><td colspan="6"></td></tr>`
              : ""
          }
        </tfoot>
      </table>`;

      const tabelasMemorial = memorial
        .map((bloco) => {
          const linhasBloco = bloco.linhas
            .map(
              (linha) =>
                `<tr><td>${escapar(linha.rotulo)}</td>${linha.valores
                  .map((valor) => `<td class="num">${escapar(valor != null ? formatarNumero(valor, 4) : "")}</td>`)
                  .join("")}</tr>`
            )
            .join("");
          const somaColunas = bloco.colunas.map((_, indice) =>
            bloco.linhas.reduce((soma, linha) => soma + (Number(linha.valores[indice]) || 0), 0)
          );
          return `<table class="tabela-memorial">
            <thead>
              <tr class="cabecalho-secao"><th colspan="${bloco.colunas.length + 1}">${escapar(bloco.titulo || "Bloco")}</th></tr>
              <tr><th>Item</th>${bloco.colunas.map((coluna) => `<th>${escapar(coluna)}</th>`).join("")}</tr>
            </thead>
            <tbody>${linhasBloco}</tbody>
            ${
              bloco.colunas.length > 0
                ? `<tfoot><tr class="subtotal-secao"><td>Soma</td>${somaColunas
                    .map((soma) => `<td class="num">${escapar(formatarNumero(soma, 4))}</td>`)
                    .join("")}</tr></tfoot>`
                : ""
            }
          </table>`;
        })
        .join("");

      const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Boletim de Medição — ${tituloMedicao}</title><style>
        *{box-sizing:border-box}html,body{margin:0;color:#111;font-family:"Times New Roman",Times,serif}
        .toolbar{position:sticky;top:0;z-index:2;padding:10px;text-align:center;background:#f1f5f9;border-bottom:1px solid #cbd5e1;font-family:Arial,Helvetica,sans-serif}
        .toolbar button{padding:10px 18px;border:0;border-radius:6px;background:#176b76;color:#fff;font-weight:700;font-size:14px;cursor:pointer}
        .pagina{width:296mm;min-height:210mm;padding:12mm;margin:16px auto;background:#fff;box-shadow:0 2px 14px #0002}
        h1{font-size:14pt;font-weight:700;color:#808080;margin:0;text-align:left}
        .subtitulo{font-size:11pt;font-weight:700;color:#808080;margin:0;text-align:left}
        .info-contrato{font-size:8.5pt;color:#666;margin:1mm 0 2mm;text-align:left;font-family:Arial,Helvetica,sans-serif}
        .tabela-admin{width:100%;border-collapse:collapse;margin:2mm 0 0;table-layout:fixed;border:0.75px solid #999}
        .tabela-admin td{border-top:0.75px solid #999;border-bottom:0.75px solid #999;background:#ffffcc;padding:0.8mm 1.5mm;font-size:9pt;vertical-align:bottom;white-space:nowrap}
        .tabela-admin td.negrito{font-weight:700}
        .tabela-admin td.div{border-right:0.75px solid #999}
        .tabela-admin .campo{display:block}
        .tabela-admin .valor-pequeno{display:block;font-size:7pt}
        .cabecalho-topo{position:relative;min-height:15mm}
        .logo-casan{position:absolute;top:-2mm;right:0;height:15mm;width:auto}
        h2{font-size:12pt;margin:6mm 0 2mm}
        table{width:100%;border-collapse:collapse;font-size:8pt;margin-bottom:4mm;table-layout:fixed}
        .tabela-secao td,.tabela-memorial td{border:1px solid #000;padding:1mm 1.5mm;text-align:left;vertical-align:bottom}
        .tabela-secao thead td{background:#ffffcc;text-align:center;vertical-align:bottom}
        .tabela-memorial thead td{font-weight:700}
        .tabela-memorial th{border:1px solid #000;padding:1mm 1.5mm;text-align:left;font-weight:700;background:#eef2f5;font-family:Arial,Helvetica,sans-serif;font-size:7.5pt}
        .tabela-memorial .cabecalho-secao th{background:#d9d9d9;font-size:8.8pt}
        .subtotal-secao td{font-weight:700;border-top:2px solid #000}
        .num{text-align:right;white-space:nowrap}
        .centro{text-align:center}
        .entrada-periodo{background:#e3e3e3}
        .entrada-atual{background:#ffff00}
        @page{size:A4 landscape;margin:0}
        @media print{.toolbar{display:none!important}.pagina{margin:0;box-shadow:none;width:auto;min-height:0}}
      </style></head><body>
        <div class="toolbar"><button type="button" onclick="window.print()">Imprimir / Salvar como PDF</button></div>
        <section class="pagina">
          <div class="cabecalho-topo">
            <img class="logo-casan" src="data:image/png;base64,${LOGO_CASAN_BASE64}" alt="CASAN" />
            <h1>BOLETIM DE MEDIÇÃO</h1>
            <p class="subtitulo">COMPANHIA CATARINENSE DE ÁGUAS E SANEAMENTO</p>
            <p class="subtitulo">DIRETORIA DE EXPANSÃO / GERÊNCIA DE CONSTRUÇÃO / DIVISÃO DE PROGRAMAÇÃO E CONTROLE</p>
          </div>
          <table class="tabela-admin">
            ${colgroupBoletim}
            <tbody>
              <tr>
                <td>Cidade :</td>
                <td rowspan="2" class="centro div">${escapar(cabecalho.cidade).toUpperCase() || ""}</td>
                <td></td><td>Obra:</td>
                <td colspan="2" class="centro div">${escapar(cabecalho.frenteObra) || ""}</td>
                <td>Parte da Obra:</td>
                <td></td><td></td><td></td><td></td>
              </tr>
              <tr>
                <td></td>
                <td></td>
                <td>Início:</td>
                <td class="centro div">${escapar(cabecalho.inicio) || ""}</td>
                <td class="centro div">Prefixo</td><td class="centro div">Razão</td><td class="centro div">Código</td>
                <td class="centro div">NDO</td><td class="centro div">Análise</td><td class="centro">No Terceiros</td>
              </tr>
              <tr>
                <td class="negrito">Empreiteira:</td>
                <td class="div"></td><td></td>
                <td>Término:</td>
                <td class="centro div">${escapar(cabecalho.termino) || ""}</td>
                <td class="div"></td>
                <td class="centro div">${escapar(cabecalho.razao)}</td>
                <td class="div"></td><td class="div"></td><td class="div"></td><td></td>
              </tr>
              <tr>
                <td></td>
                <td class="div">${escapar(cabecalho.empreiteira)}</td>
                <td></td>
                <td>${celulaCampoValorPequeno("Contrato", cabecalho.contratoEoc)}</td>
                <td class="div"></td>
                <td class="centro div">${celulaCampo("% Obra Civil", "")}</td>
                <td class="centro div">${celulaCampo("% Material", "")}</td>
                <td class="centro div">${celulaCampo("Fatura", "")}</td>
                <td class="centro div">${celulaCampo("Medição", cabecalho.ndo)}</td>
                <td colspan="2" class="centro">${celulaCampo("Mes/Ano", mesAnoAnalise(cabecalho.analiseData))}</td>
              </tr>
            </tbody>
          </table>
          ${tabelaPrincipal}
          ${memorial.length > 0 ? `<h2>MEMORIAL DE CÁLCULO</h2>${tabelasMemorial}` : ""}
        </section>
      </body></html>`;

      janela.document.open();
      janela.document.write(html);
      janela.document.close();
      janela.focus();
    } catch (erro) {
      console.error("Erro ao exportar a medição em PDF:", erro);
      alert("Não foi possível exportar a medição em PDF.\n\n" + (erro.message || ""));
    } finally {
      setExportandoMedicao(false);
    }
  }

  async function exportarMedicaoExcel() {
    if (!medicaoSelecionada || itensCalculados.length === 0) {
      alert("Nenhum item para exportar.");
      return;
    }
    setExportandoMedicao(true);
    try {
      const memorial = await buscarMemorialParaExportar(medicaoSelecionada.id);
      const cabecalho = obterCabecalhoBoletim();

      // Gera um .xlsx de verdade (com fonte, negrito, bordas, cor de fundo e
      // largura de coluna reais) em vez de um .csv — um .csv não tem como
      // carregar NENHUMA formatação, e foi exatamente por isso que o
      // arquivo exportado nunca batia visualmente com o da CASAN (pedido do
      // usuário em 08/12/2026: "a formatação tem que ser a mesma"). Todo o
      // layout abaixo (linhas, mesclagens, fontes, bordas, cor) foi
      // conferido célula a célula nos arquivos reais ("Planilha_Casan.xls" /
      // "Med01_-_Ilha_Norte_-_1529.xls") usando openpyxl/xlrd.
      const ExcelJS = (await import("exceljs")).default;
      const workbook = new ExcelJS.Workbook();
      const planilha = workbook.addWorksheet("Medição", {
        pageSetup: { paperSize: 9, orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
        views: [{ state: "frozen", ySplit: 9 }],
      });

      // Larguras conferidas de novo célula a célula no arquivo real
      // "Medição_01_-_Florianopolis_contrato_1551.xls" em 09/12/2026 (a
      // coluna F, em especial, é bem mais larga no arquivo oficial do que o
      // que havíamos medido antes).
      planilha.columns = [
        { width: 7.1 }, // A Código
        { width: 59.4 }, // B Serviços
        { width: 3.9 }, // C Unidade
        { width: 8.7 }, // D Preço Unitário
        { width: 9.1 }, // E Previsto Quant.
        { width: 16.4 }, // F Previsto Custo
        { width: 9.1 }, // G Realização Quant.
        { width: 11.7 }, // H Realização Custo
        { width: 9.1 }, // I Quant. Acum. Anterior
        { width: 13.0 }, // J Quant. Acum. Atual
        { width: 11.7 }, // K Custo Acumulado
      ];

      const FONTE_TITULO = { name: "Times New Roman", size: 11, bold: true, color: { argb: "FF808080" } };
      const FONTE_ADMIN = { name: "Times New Roman", size: 9 };
      const FONTE_ADMIN_NEGRITO = { name: "Times New Roman", size: 9, bold: true };
      // Legenda pequena e cinza que acompanha, na mesma célula (texto em
      // duas linhas), os campos "Contrato/% Obra Civil/% Material/Fatura/
      // Medição/Mês-Ano" da linha 7 do boletim oficial — conferida no PDF
      // que a CASAN emite (com a logomarca) em 09/12/2026.
      // Valor pequeno (ex.: "EOC 1551/2026" embaixo de "Contrato") — preto,
      // igual ao arquivo oficial, não cinza (corrigido em 09/12/2026 ao
      // comparar com a imagem real: o NOME do campo que fica em destaque, o
      // valor embaixo é que é pequeno, e nenhum dos dois é cinza).
      const FONTE_VALOR_PEQUENO = { name: "Times New Roman", size: 7 };
      const FONTE_TABELA = { name: "Times New Roman", size: 8 };
      const FILL_ADMIN = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFFFCC" } };
      // As duas colunas que a CASAN espera que a LA FORTE preencha a cada
      // medição ("Realização no Período Quant." e "Quant. Acumulada Atual")
      // vêm destacadas em cinza-claro e amarelo no arquivo oficial (conferido
      // em "Medição_01_-_Florianopolis_contrato_1551.xls" em 09/12/2026) —
      // um aviso visual de "preencha aqui", igual em toda a tabela de itens.
      const FILL_ENTRADA_PERIODO = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE3E3E3" } };
      const FILL_ENTRADA_ATUAL = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFFF00" } };
      // Formato contábil igual ao arquivo oficial: valor zero aparece como
      // "-" em vez de "0,00" (conferido célula a célula no mesmo arquivo).
      const FORMATO_NUMERO = '_(* #,##0.00_);_(* (#,##0.00);_(* "-"??_);_(@_)';
      const FORMATO_DATA = "dd/mm/yy";
      const bordaCompleta = (estilo) => ({ top: { style: estilo }, left: { style: estilo }, bottom: { style: estilo }, right: { style: estilo } });

      function aplicarEmFaixa(linha, colInicio, colFim, propriedades) {
        for (let col = colInicio; col <= colFim; col += 1) {
          Object.assign(planilha.getCell(linha, col), propriedades);
        }
      }

      // Linhas 1-3: título (negrito cinza, igual ao original; mescla A:K em
      // cada linha para o texto não ficar cortado pela coluna A estreita).
      [
        "BOLETIM DE MEDIÇÃO",
        "COMPANHIA CATARINENSE DE ÁGUAS E SANEAMENTO",
        "DIRETORIA DE EXPANSÃO / GERÊNCIA DE CONSTRUÇÃO / DIVISÃO DE PROGRAMAÇÃO E CONTROLE",
      ].forEach((texto, indice) => {
        const numeroLinha = indice + 1;
        planilha.mergeCells(numeroLinha, 1, numeroLinha, 11);
        const celula = planilha.getCell(numeroLinha, 1);
        celula.value = texto;
        celula.font = FONTE_TITULO;
      });

      // Logomarca da CASAN no canto superior direito, igual ao arquivo
      // oficial (extraída do próprio PDF que a CASAN gera — a mesma
      // posição: sobre as linhas de título, alinhada à coluna K).
      const idImagemLogo = workbook.addImage({ base64: LOGO_CASAN_BASE64, extension: "png" });
      planilha.addImage(idImagemLogo, {
        tl: { col: 10.25, row: 0.05 },
        ext: { width: 38, height: 42 },
      });

      // Linhas 4-7: bloco administrativo (fundo amarelo-claro FFFFCC em
      // todo o bloco). As bordas internas NÃO são uniformes — o arquivo
      // oficial "junta" visualmente alguns campos (ex.: "Cidade :" com o
      // valor, "Início:" com a data, "Empreiteira:" com "LA FORTE",
      // "Contrato" com "EOC .../2026") simplesmente omitindo a linha
      // divisória entre eles, igual a imagem que a usuária marcou com
      // caixas pretas em 09/12/2026 (conferido também linha a linha nas
      // réguas do PDF oficial).
      aplicarEmFaixa(4, 1, 11, { fill: FILL_ADMIN });
      aplicarEmFaixa(5, 1, 11, { fill: FILL_ADMIN });
      aplicarEmFaixa(6, 1, 11, { fill: FILL_ADMIN });
      aplicarEmFaixa(7, 1, 11, { fill: FILL_ADMIN });

      // colunasComDivisoria: os números das colunas (1-11) depois das quais
      // existe uma linha vertical visível naquela linha do boletim. Uma
      // coluna que não aparece nem antes nem depois de uma divisória fica
      // "junta" com a vizinha (sem borda entre elas).
      const aplicarBordasLinhaAdmin = (linha, colunasComDivisoria) => {
        for (let col = 1; col <= 11; col += 1) {
          const celula = planilha.getCell(linha, col);
          celula.border = {
            top: { style: "hair" },
            bottom: { style: "hair" },
            left: col === 1 || colunasComDivisoria.includes(col - 1) ? { style: "hair" } : undefined,
            right: col === 11 || colunasComDivisoria.includes(col) ? { style: "hair" } : undefined,
          };
        }
      };
      aplicarBordasLinhaAdmin(4, [2, 6]); // Cidade: | valor — Parte da Obra:
      aplicarBordasLinhaAdmin(5, [2, 5, 6, 7, 8, 9, 10]); // Início: + data ficam juntos
      aplicarBordasLinhaAdmin(6, [2, 5, 6, 7, 8, 9, 10]); // Término: + data ficam juntos
      aplicarBordasLinhaAdmin(7, [2, 5, 6, 7, 8, 9]); // Contrato/EOC juntos; Mês/Ano (J:K) juntos

      planilha.mergeCells(4, 2, 5, 2); // B4:B5 — cidade
      planilha.mergeCells(4, 5, 4, 6); // E4:F4 — frente/obra (conferido de novo no arquivo real
      // "Medição_01_-_Florianopolis_contrato_1551.xls" em 09/12/2026: a mesclagem começa em E, não
      // em D — D4 fica em branco, só serve de respiro visual entre a cidade e o valor da frente/obra)
      planilha.mergeCells(7, 10, 7, 11); // J7:K7 — análise

      planilha.getCell(4, 1).value = "Cidade :";
      planilha.getCell(4, 2).value = cabecalho.cidade.toUpperCase();
      planilha.getCell(4, 2).alignment = { horizontal: "center", vertical: "bottom", wrapText: true };
      planilha.getCell(4, 4).value = "Obra:";
      planilha.getCell(4, 5).value = cabecalho.frenteObra;
      planilha.getCell(4, 5).alignment = { horizontal: "center", vertical: "bottom" };
      planilha.getCell(4, 7).value = "Parte da Obra:";

      planilha.getCell(5, 4).value = "Início:";
      planilha.getCell(5, 5).value = cabecalho.inicioData || "";
      if (cabecalho.inicioData) planilha.getCell(5, 5).numFmt = FORMATO_DATA;
      ["Prefixo", "Razão", "Código", "NDO", "Análise", "No Terceiros"].forEach((texto, indice) => {
        const celula = planilha.getCell(5, 6 + indice);
        celula.value = texto;
        celula.alignment = { horizontal: "center", vertical: "bottom" };
      });

      planilha.getCell(6, 1).value = "Empreiteira:";
      planilha.getCell(6, 1).font = FONTE_ADMIN_NEGRITO;
      planilha.getCell(6, 4).value = "Término:";
      planilha.getCell(6, 5).value = cabecalho.terminoData || "";
      if (cabecalho.terminoData) planilha.getCell(6, 5).numFmt = FORMATO_DATA;
      planilha.getCell(6, 7).value = Number(cabecalho.razao) || cabecalho.razao;
      planilha.getCell(6, 7).alignment = { horizontal: "center", vertical: "bottom" };

      planilha.getCell(7, 2).value = cabecalho.empreiteira;
      planilha.getRow(7).height = 26; // duas linhas (legenda + valor) nas células abaixo

      // Célula com o nome do campo em destaque (tamanho normal) na primeira
      // linha e o valor embaixo — formato de rich text porque o campo e o
      // valor podem ter tamanhos de fonte diferentes (corrigido em
      // 09/12/2026: antes o campo é que ficava pequeno/cinza e o valor
      // grande, o inverso do arquivo oficial).
      const celulaCampo = (linha, coluna, campo, valor, alinhamento) => {
        const celula = planilha.getCell(linha, coluna);
        celula.value = {
          richText: [
            { font: FONTE_ADMIN, text: campo + "\n" },
            { font: FONTE_ADMIN, text: valor || "" },
          ],
        };
        celula.alignment = { horizontal: alinhamento || "left", vertical: "bottom", wrapText: true };
        celula.font = FONTE_ADMIN;
      };

      // "Contrato" é o único cujo valor ("EOC 1551/2026") precisa de fonte
      // pequena para caber numa linha só na coluna estreita reservada a ele.
      const celulaCampoValorPequeno = (linha, coluna, campo, valor, alinhamento) => {
        const celula = planilha.getCell(linha, coluna);
        celula.value = {
          richText: [
            { font: FONTE_ADMIN, text: campo + "\n" },
            { font: FONTE_VALOR_PEQUENO, text: valor || "" },
          ],
        };
        celula.alignment = { horizontal: alinhamento || "left", vertical: "bottom", wrapText: true };
        celula.font = FONTE_ADMIN;
      };

      celulaCampoValorPequeno(7, 4, "Contrato", cabecalho.contratoEoc, "left");
      celulaCampo(7, 6, "% Obra Civil", "", "center");
      celulaCampo(7, 7, "% Material", "", "center");
      celulaCampo(7, 8, "Fatura", "", "center");
      celulaCampo(7, 9, "Medição", cabecalho.ndo ? String(Number(cabecalho.ndo) || cabecalho.ndo) : "", "center");
      celulaCampo(
        7,
        10,
        "Mes/Ano",
        cabecalho.analiseData
          ? new Intl.DateTimeFormat("pt-BR", { month: "long", year: "2-digit" }).format(cabecalho.analiseData).replace(" de ", "-")
          : "",
        "center"
      );

      for (let linha = 4; linha <= 7; linha += 1) {
        for (let col = 1; col <= 11; col += 1) {
          const celula = planilha.getCell(linha, col);
          if (!celula.font) celula.font = FONTE_ADMIN;
        }
      }

      // Linhas 8-9: cabeçalho de colunas em 2 linhas — igual ao arquivo
      // oficial. "Código" (A), "SERVIÇOS" (B), "un" (C) e "Preço Unitário"
      // (D) ficam centralizados verticalmente nas duas linhas (mesclagem
      // vertical) — corrigido em 09/12/2026: B e D também precisam da
      // mesclagem (antes ficavam em células separadas, com uma linha
      // divisória indevida entre elas, apontado pela usuária comparando com
      // a imagem real).
      planilha.mergeCells(8, 1, 9, 1); // A8:A9 — Código
      planilha.mergeCells(8, 2, 9, 2); // B8:B9 — SERVIÇOS
      planilha.mergeCells(8, 3, 9, 3); // C8:C9 — un
      planilha.mergeCells(8, 4, 9, 4); // D8:D9 — Preço Unitário
      planilha.mergeCells(8, 5, 8, 6); // E8:F8 — Previsto
      planilha.mergeCells(8, 7, 8, 8); // G8:H8 — Realização no Período
      planilha.mergeCells(8, 9, 8, 10); // I8:J8 — Quant. Acumulada
      planilha.getCell(8, 1).value = "Código";
      planilha.getCell(8, 2).value = "SERVIÇOS";
      planilha.getCell(8, 3).value = "un";
      planilha.getCell(8, 4).value = "Preço\nUnitário";
      planilha.getCell(8, 5).value = "Previsto";
      planilha.getCell(8, 7).value = "Realização no Período";
      planilha.getCell(8, 9).value = "Quant. Acumulada";
      planilha.getCell(8, 11).value = "Custo";

      planilha.getCell(9, 5).value = "Quant.";
      planilha.getCell(9, 6).value = "Custo";
      planilha.getCell(9, 7).value = "Quant.";
      planilha.getCell(9, 8).value = "Custo";
      planilha.getCell(9, 9).value = "Anterior";
      planilha.getCell(9, 10).value = "Atual";
      planilha.getCell(9, 11).value = "Acumulado";

      for (let linha = 8; linha <= 9; linha += 1) {
        for (let col = 1; col <= 11; col += 1) {
          const celula = planilha.getCell(linha, col);
          celula.font = FONTE_ADMIN;
          celula.alignment = { horizontal: col === 2 ? "center" : "center", vertical: "bottom", wrapText: true };
          celula.border = bordaCompleta("hair");
        }
      }

      planilha.getRow(10).height = 3; // linha-separador bem fina, igual ao original

      // Linhas 11+: categorias intercaladas com os itens, na ordem exata em
      // que aparecem no arquivo oficial, cada uma com borda fina completa
      // (igual à tabela de itens do arquivo original) — sem subtotal por
      // categoria (o arquivo oficial não soma por seção, só o total geral).
      let linhaAtual = 11;
      gruposMedicao.forEach((grupo) => {
        grupo.linhasCabecalho.forEach((linha) => {
          // Conferido de novo no arquivo real em 09/12/2026: a linha de
          // categoria NÃO é uma única célula mesclada de B a K — só a coluna
          // B tem o texto; as colunas F/H/J/K ficam com "0" (que aparece como
          // "-" no formato contábil, igual ao arquivo oficial) e G/J mantêm o
          // mesmo destaque cinza/amarelo das linhas de item.
          aplicarEmFaixa(linhaAtual, 1, 11, { border: bordaCompleta("thin"), font: FONTE_TABELA });
          const celula = planilha.getCell(linhaAtual, 2);
          celula.value = linha.texto;
          celula.font = linha.negrito ? { ...FONTE_TABELA, bold: true } : FONTE_TABELA;
          celula.alignment = { horizontal: "left", vertical: "top", wrapText: true };
          [6, 8, 10, 11].forEach((col) => {
            const celulaZero = planilha.getCell(linhaAtual, col);
            celulaZero.value = 0;
            celulaZero.numFmt = FORMATO_NUMERO;
            celulaZero.alignment = { horizontal: "right", vertical: "bottom" };
          });
          planilha.getCell(linhaAtual, 7).fill = FILL_ENTRADA_PERIODO;
          planilha.getCell(linhaAtual, 10).fill = FILL_ENTRADA_ATUAL;
          linhaAtual += 1;
        });

        grupo.calculos.forEach((calc) => {
          const linhaPlanilha = planilha.getRow(linhaAtual);
          linhaPlanilha.getCell(1).value = calc.item.codigo || "";
          linhaPlanilha.getCell(2).value = calc.item.descricao;
          linhaPlanilha.getCell(3).value = calc.item.unidade || "";
          linhaPlanilha.getCell(4).value = Number(calc.item.valor_unitario) || 0;
          linhaPlanilha.getCell(5).value = Number(calc.item.quantidade_contratada) || 0;
          linhaPlanilha.getCell(6).value = Number(calc.valorTotalItem) || 0;
          linhaPlanilha.getCell(7).value = Number(calc.quantidadeNestaMedicao) || 0;
          linhaPlanilha.getCell(8).value = Number(calc.valorNestaMedicao) || 0;
          linhaPlanilha.getCell(9).value = Number(calc.acumuladaAnterior) || 0;
          linhaPlanilha.getCell(10).value = Number(calc.acumuladaAtual) || 0;
          linhaPlanilha.getCell(11).value = Number(calc.valorAcumuladoAtual) || 0;

          for (let col = 1; col <= 11; col += 1) {
            const celula = linhaPlanilha.getCell(col);
            celula.font = FONTE_TABELA;
            celula.border = bordaCompleta("thin");
            celula.alignment = col === 2 ? { horizontal: "left", vertical: "top", wrapText: true } : { horizontal: col === 1 || col === 3 ? "center" : "right", vertical: "bottom", wrapText: true };
            if (col >= 4) celula.numFmt = FORMATO_NUMERO;
          }
          // Destaque cinza/amarelo nas duas colunas que a CASAN espera que a
          // LA FORTE preencha a cada medição (ver FILL_ENTRADA_PERIODO acima).
          linhaPlanilha.getCell(7).fill = FILL_ENTRADA_PERIODO;
          linhaPlanilha.getCell(10).fill = FILL_ENTRADA_ATUAL;
          linhaAtual += 1;
        });
      });

      // Totais finais — igual ao rodapé do arquivo oficial.
      const linhaTotal = planilha.getRow(linhaAtual);
      planilha.mergeCells(linhaAtual, 1, linhaAtual, 5);
      linhaTotal.getCell(1).value = "TOTAL PREVISTO DA ATA:";
      linhaTotal.getCell(1).font = { ...FONTE_TABELA, bold: true };
      linhaTotal.getCell(6).value = Number(totalOrcamento) || 0;
      linhaTotal.getCell(8).value = Number(totalMedicaoAtual) || 0;
      linhaTotal.getCell(11).value = Number(totalAcumuladoAtual) || 0;
      [6, 8, 11].forEach((col) => {
        linhaTotal.getCell(col).font = { ...FONTE_TABELA, bold: true };
        linhaTotal.getCell(col).numFmt = FORMATO_NUMERO;
        linhaTotal.getCell(col).alignment = { horizontal: "right" };
      });
      aplicarEmFaixa(linhaAtual, 1, 11, { border: { top: { style: "thin" }, bottom: { style: "double" } } });
      linhaAtual += 1;

      if (valorContrato != null) {
        const linhaContrato = planilha.getRow(linhaAtual);
        planilha.mergeCells(linhaAtual, 1, linhaAtual, 4);
        linhaContrato.getCell(1).value = "Contrato Retirada da ATA (R$):";
        linhaContrato.getCell(1).font = { ...FONTE_TABELA, bold: true };
        linhaContrato.getCell(5).value = Number(valorContrato) || 0;
        linhaContrato.getCell(5).font = { ...FONTE_TABELA, bold: true };
        linhaContrato.getCell(5).numFmt = FORMATO_NUMERO;
        linhaAtual += 1;
      }

      // Memorial de cálculo — informação própria do app (não faz parte do
      // arquivo oficial da CASAN), mantida como seção adicional ao final.
      if (memorial.length > 0) {
        linhaAtual += 1;
        planilha.getCell(linhaAtual, 1).value = "MEMORIAL DE CÁLCULO";
        planilha.getCell(linhaAtual, 1).font = { name: "Times New Roman", size: 11, bold: true };
        linhaAtual += 1;

        memorial.forEach((bloco) => {
          linhaAtual += 1;
          planilha.getCell(linhaAtual, 1).value = bloco.titulo || "Bloco";
          planilha.getCell(linhaAtual, 1).font = { ...FONTE_TABELA, bold: true };
          linhaAtual += 1;

          const linhaCabecalhoBloco = planilha.getRow(linhaAtual);
          linhaCabecalhoBloco.getCell(1).value = "Item";
          bloco.colunas.forEach((coluna, indice) => {
            linhaCabecalhoBloco.getCell(2 + indice).value = coluna;
          });
          for (let col = 1; col <= bloco.colunas.length + 1; col += 1) {
            linhaCabecalhoBloco.getCell(col).font = { ...FONTE_TABELA, bold: true };
          }
          linhaAtual += 1;

          bloco.linhas.forEach((linha) => {
            const linhaPlanilha = planilha.getRow(linhaAtual);
            linhaPlanilha.getCell(1).value = linha.rotulo;
            linhaPlanilha.getCell(1).font = FONTE_TABELA;
            linha.valores.forEach((valor, indice) => {
              const celula = linhaPlanilha.getCell(2 + indice);
              celula.font = FONTE_TABELA;
              if (valor != null) {
                celula.value = Number(valor) || 0;
                celula.numFmt = "#,##0.0000";
              }
            });
            linhaAtual += 1;
          });

          if (bloco.colunas.length > 0) {
            const somaColunas = bloco.colunas.map((_, indice) =>
              bloco.linhas.reduce((soma, linha) => soma + (Number(linha.valores[indice]) || 0), 0)
            );
            const linhaSoma = planilha.getRow(linhaAtual);
            linhaSoma.getCell(1).value = "Soma";
            linhaSoma.getCell(1).font = { ...FONTE_TABELA, bold: true };
            somaColunas.forEach((soma, indice) => {
              const celula = linhaSoma.getCell(2 + indice);
              celula.value = soma;
              celula.numFmt = "#,##0.0000";
              celula.font = { ...FONTE_TABELA, bold: true };
            });
            linhaAtual += 1;
          }
        });
      }

      const bufferArquivo = await workbook.xlsx.writeBuffer();
      const blob = new Blob([bufferArquivo], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      const nomeArquivo = rotuloMedicao(medicaoSelecionada).trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
      link.href = url;
      link.download = "contrato-" + (contratoSelecionado?.numero || "") + "-" + (nomeArquivo || "medicao") + ".xlsx";
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (erro) {
      console.error("Erro ao exportar a medição em Excel:", erro);
      alert("Não foi possível exportar a medição em Excel.\n\n" + (erro.message || ""));
    } finally {
      setExportandoMedicao(false);
    }
  }

  // =====================================================
  // RENDER
  // =====================================================

  return (
    <div className="medicao-contrato">
      <header className="medicao-contrato-cabecalho">
        <button type="button" className="medicao-contrato-voltar" onClick={voltar}>
          ← Voltar para o contrato
        </button>

        <div className="medicao-contrato-identificacao">
          <h1>Medição</h1>
          <p>
            Contrato {contratoSelecionado?.numero}
            {" — "}
            {contratoSelecionado?.nome}
          </p>
        </div>
      </header>

      <p className="medicao-contrato-aviso">
        Cadastre os itens do orçamento do contrato e, em cada medição, informe a quantidade acumulada já executada de
        cada item. O valor a cobrar é calculado automaticamente pela diferença entre o acumulado desta medição e o
        acumulado da medição anterior.
      </p>

      {/* RESUMO FINANCEIRO DO CONTRATO */}
      <section className="medicao-contrato-cartao medicao-contrato-financeiro">
        <h2>Resumo financeiro do contrato</h2>

        <div className="medicao-contrato-financeiro-grid">
          <div className="medicao-contrato-financeiro-card medicao-contrato-financeiro-destaque">
            <span>Valor do contrato</span>
            {carregandoValorContrato ? (
              <strong>Carregando...</strong>
            ) : editandoValorContrato ? (
              <div className="medicao-contrato-financeiro-edicao">
                <div className="medicao-contrato-valor-campo">
                  <span>R$</span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    autoFocus
                    value={valorContratoInput}
                    onChange={(e) => setValorContratoInput(e.target.value)}
                  />
                </div>
                <div className="medicao-contrato-financeiro-edicao-botoes">
                  <button type="button" onClick={salvarValorContrato} disabled={salvandoValorContrato}>
                    {salvandoValorContrato ? "Salvando..." : "Salvar"}
                  </button>
                  <button type="button" onClick={cancelarEdicaoValorContrato} disabled={salvandoValorContrato}>
                    Cancelar
                  </button>
                </div>
              </div>
            ) : (
              <button type="button" className="medicao-contrato-financeiro-editavel" onClick={iniciarEdicaoValorContrato}>
                <strong>{valorContrato != null ? formatarMoeda(valorContrato) : "Não informado"}</strong>
                <span className="medicao-contrato-financeiro-editar-icone">✏️ editar</span>
              </button>
            )}
            {erroValorContrato && <p className="medicao-contrato-erro-formulario">{erroValorContrato}</p>}
          </div>

          <div className="medicao-contrato-financeiro-card">
            <span>Total usado (todas as medições)</span>
            <strong>{formatarMoeda(totalUsadoContrato)}</strong>
          </div>

          <div className="medicao-contrato-financeiro-card">
            <span>Saldo livre</span>
            <strong className={saldoLivreContrato != null && saldoLivreContrato < 0 ? "medicao-contrato-financeiro-negativo" : ""}>
              {saldoLivreContrato != null ? formatarMoeda(saldoLivreContrato) : "—"}
            </strong>
          </div>
        </div>

        {resumoMedicoes.length > 0 && (
          <div className="medicao-contrato-financeiro-medicoes">
            {resumoMedicoes.map(({ medicao, valor }) => (
              <div key={medicao.id} className="medicao-contrato-financeiro-medicao-item">
                <span>{rotuloMedicao(medicao)}</span>
                <strong>{formatarMoeda(valor)}</strong>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* ABAS: Planilha ATA + uma por medição */}
      <div className="medicao-contrato-abas">
        <button
          type="button"
          className={"medicao-contrato-aba" + (abaAtiva === "ata" ? " medicao-contrato-aba-ativa" : "")}
          onClick={() => {
            setAbaAtiva("ata");
            setTermoBusca("");
          }}
        >
          📋 Planilha ATA
        </button>
        {medicoes.map((medicao) => (
          <button
            key={medicao.id}
            type="button"
            className={"medicao-contrato-aba" + (abaAtiva === String(medicao.id) ? " medicao-contrato-aba-ativa" : "")}
            onClick={() => {
              setAbaAtiva(String(medicao.id));
              setMedicaoSelecionadaId(String(medicao.id));
              setSubAbaMedicao("planilha");
              setTermoBusca("");
            }}
          >
            {rotuloMedicao(medicao)}
          </button>
        ))}
      </div>

      {/* ORÇAMENTO DO CONTRATO (aba "Planilha ATA") */}
      {abaAtiva === "ata" && (
      <section className="medicao-contrato-cartao">
        <div className="medicao-contrato-itens-cabecalho">
          <h2>Itens do orçamento (planilha de preços)</h2>
          <input
            type="search"
            className="medicao-contrato-busca"
            value={termoBusca}
            onChange={(e) => setTermoBusca(e.target.value)}
            placeholder="🔎 Buscar por código ou descrição..."
            aria-label="Buscar item por código ou descrição"
          />
        </div>

        {carregandoItens ? (
          <div className="medicao-contrato-vazio">Carregando itens...</div>
        ) : erroItens ? (
          <div className="medicao-contrato-erro">{erroItens}</div>
        ) : (
          <>
            {itens.length > 0 && (
              <div className="medicao-contrato-tabela-wrap">
                <table className="medicao-contrato-tabela">
                  <thead>
                    <tr>
                      <th scope="col">Código</th>
                      <th scope="col">Descrição</th>
                      <th scope="col">Unidade</th>
                      <th scope="col">Qtd. contratada</th>
                      <th scope="col">Valor unitário</th>
                      <th scope="col">Valor total</th>
                      <th scope="col">
                        <span className="sr-only">Ações</span>
                      </th>
                    </tr>
                  </thead>
                  {gruposAta.map((grupo, indiceGrupo) => (
                    <tbody key={indiceGrupo}>
                      {grupo.linhasCabecalho.map((linha, indiceLinha) => (
                        <tr key={indiceLinha} className="medicao-contrato-secao-cabecalho">
                          <td colSpan="7" style={{ fontWeight: linha.negrito ? 700 : 400 }}>
                            {linha.texto}
                          </td>
                        </tr>
                      ))}
                      {grupo.itens.map((item) =>
                        editandoItemId === item.id ? (
                          <tr key={item.id} className="medicao-contrato-linha-edicao">
                            <td data-label="Código">
                              <input
                                type="text"
                                value={edicaoItemForm.codigo}
                                onChange={(e) => setEdicaoItemForm((atual) => ({ ...atual, codigo: e.target.value }))}
                                placeholder="Código"
                                maxLength={30}
                              />
                            </td>
                            <td data-label="Descrição">
                              <input
                                type="text"
                                className="medicao-contrato-campo-secao-edicao"
                                list="medicao-contrato-secoes-lista"
                                value={edicaoItemForm.secao}
                                onChange={(e) => setEdicaoItemForm((atual) => ({ ...atual, secao: e.target.value }))}
                                placeholder="Seção/categoria"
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
                            <td data-label="Qtd. contratada">
                              <input
                                type="number"
                                min="0.0001"
                                step="0.0001"
                                value={edicaoItemForm.quantidade_contratada}
                                onChange={(e) => setEdicaoItemForm((atual) => ({ ...atual, quantidade_contratada: e.target.value }))}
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
                            <td data-label="Valor total" className="medicao-contrato-valor">
                              {formatarMoeda(Number(edicaoItemForm.quantidade_contratada || 0) * Number(edicaoItemForm.valor_unitario || 0))}
                            </td>
                            <td className="medicao-contrato-acoes-celula">
                              <button type="button" onClick={() => salvarEdicaoItem(item.id)} disabled={salvandoItem}>
                                Salvar
                              </button>
                              <button type="button" onClick={cancelarEdicaoItem} disabled={salvandoItem}>
                                Cancelar
                              </button>
                            </td>
                          </tr>
                        ) : (
                          <tr key={item.id}>
                            <td data-label="Código" className="medicao-contrato-codigo-celula">
                              {item.codigo || "—"}
                            </td>
                            <td data-label="Descrição">{item.descricao}</td>
                            <td data-label="Unidade">{item.unidade || "—"}</td>
                            <td data-label="Qtd. contratada" className="medicao-contrato-valor">
                              {formatarNumero(item.quantidade_contratada, 4)}
                            </td>
                            <td data-label="Valor unitário" className="medicao-contrato-valor">
                              {formatarMoeda(item.valor_unitario)}
                            </td>
                            <td data-label="Valor total" className="medicao-contrato-valor">
                              {formatarMoeda(Number(item.quantidade_contratada) * Number(item.valor_unitario))}
                            </td>
                            <td className="medicao-contrato-acoes-celula">
                              <button type="button" onClick={() => iniciarEdicaoItem(item)}>
                                Editar
                              </button>
                              <button type="button" onClick={() => removerItem(item)} disabled={removendoItemId === item.id}>
                                {removendoItemId === item.id ? "Removendo..." : "Remover"}
                              </button>
                            </td>
                          </tr>
                        )
                      )}
                      <tr className="medicao-contrato-secao-subtotal">
                        <td colSpan="5">
                          Subtotal
                {grupo.linhasCabecalho.length > 0
                  ? " — " + grupo.linhasCabecalho.map((linha) => linha.texto).join(" / ")
                  : ""}
                        </td>
                        <td className="medicao-contrato-valor">
                          <strong>{formatarMoeda(grupo.subtotal)}</strong>
                        </td>
                        <td></td>
                      </tr>
                    </tbody>
                  ))}
                  <tfoot>
                    <tr>
                      <td colSpan="5">Total do orçamento</td>
                      <td className="medicao-contrato-valor">
                        <strong>{formatarMoeda(totalOrcamento)}</strong>
                      </td>
                      <td></td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}

            {itens.length === 0 && <div className="medicao-contrato-vazio">Nenhum item cadastrado neste orçamento ainda.</div>}
            {itens.length > 0 && gruposAta.length === 0 && (
              <div className="medicao-contrato-vazio">Nenhum item encontrado para "{termoBusca}".</div>
            )}

            <datalist id="medicao-contrato-secoes-lista">
              {secoesConhecidas.map((nome) => (
                <option key={nome} value={nome} />
              ))}
            </datalist>

            <form className="medicao-contrato-form-item" onSubmit={adicionarItem}>
              <label className="medicao-contrato-campo">
                Código
                <input
                  type="text"
                  value={codigoItem}
                  onChange={(e) => setCodigoItem(e.target.value)}
                  placeholder="Ex.: 10102"
                  maxLength={30}
                />
              </label>
              <label className="medicao-contrato-campo">
                Seção
                <input
                  type="text"
                  list="medicao-contrato-secoes-lista"
                  value={secaoItem}
                  onChange={(e) => setSecaoItem(e.target.value)}
                  placeholder="Ex.: Canteiro de obras"
                  maxLength={120}
                />
              </label>
              <label className="medicao-contrato-campo medicao-contrato-campo-descricao">
                Descrição
                <input
                  type="text"
                  value={descricaoItem}
                  onChange={(e) => setDescricaoItem(e.target.value)}
                  placeholder="Ex.: Escavação manual"
                  maxLength={200}
                  required
                />
              </label>
              <label className="medicao-contrato-campo">
                Unidade
                <input
                  type="text"
                  value={unidadeItem}
                  onChange={(e) => setUnidadeItem(e.target.value)}
                  placeholder="un, m, m², kg..."
                  maxLength={20}
                />
              </label>
              <label className="medicao-contrato-campo">
                Quantidade contratada
                <input
                  type="number"
                  min="0.0001"
                  step="0.0001"
                  value={quantidadeItem}
                  onChange={(e) => setQuantidadeItem(e.target.value)}
                  required
                />
              </label>
              <label className="medicao-contrato-campo">
                Valor unitário
                <div className="medicao-contrato-valor-campo">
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
              <button type="submit" className="medicao-contrato-adicionar" disabled={salvandoItem}>
                {salvandoItem ? "Adicionando..." : "+ Adicionar item"}
              </button>
            </form>
            {erroItemFormulario && <p className="medicao-contrato-erro-formulario">{erroItemFormulario}</p>}
          </>
        )}
      </section>
      )}

      {/* PLANILHA DE MEDIÇÃO (uma aba por medição) */}
      {abaAtiva !== "ata" && (
      <section className="medicao-contrato-cartao">
        <h2>
          {medicaoSelecionada ? rotuloMedicao(medicaoSelecionada) : "Medição"}
          {subAbaMedicao === "planilha" ? " — valor a cobrar" : " — memorial de cálculo"}
        </h2>

        {carregandoMedicoes ? (
          <div className="medicao-contrato-vazio">Carregando medições...</div>
        ) : medicoes.length === 0 ? (
          <div className="medicao-contrato-vazio">
            Este contrato ainda não tem nenhuma medição cadastrada.
            {abrirRelatorios && (
              <>
                {" "}
                <button type="button" className="medicao-contrato-link-botao" onClick={abrirRelatorios}>
                  Cadastre uma em Relatórios fotográficos.
                </button>
              </>
            )}
          </div>
        ) : (
          <>
            <div className="medicao-contrato-subabas" role="tablist" aria-label="Medição">
              <button
                type="button"
                role="tab"
                aria-selected={subAbaMedicao === "planilha"}
                className={"medicao-contrato-subaba" + (subAbaMedicao === "planilha" ? " medicao-contrato-subaba-ativa" : "")}
                onClick={() => setSubAbaMedicao("planilha")}
              >
                📐 Planilha
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={subAbaMedicao === "memorial"}
                className={"medicao-contrato-subaba" + (subAbaMedicao === "memorial" ? " medicao-contrato-subaba-ativa" : "")}
                onClick={() => setSubAbaMedicao("memorial")}
              >
                📝 Memorial de cálculo
              </button>
            </div>

            {subAbaMedicao === "memorial" ? (
              <MedicaoMemorial
                key={medicaoSelecionadaId}
                medicaoId={Number(medicaoSelecionadaId)}
                medicaoLabel={medicaoSelecionada ? rotuloMedicao(medicaoSelecionada) : "esta medição"}
              />
            ) : itens.length === 0 ? (
              <div className="medicao-contrato-vazio">
                Cadastre ao menos um item do orçamento acima antes de montar a planilha de medição.
              </div>
            ) : (
              <>
                <div className="medicao-contrato-info-medicao">
                  <span>{formatarPeriodo(medicaoSelecionada || {})}</span>
                  {medicaoAnterior && (
                    <span className="medicao-contrato-medicao-anterior">
                      Comparando com a {rotuloMedicao(medicaoAnterior)}
                    </span>
                  )}
                </div>

                <div className="medicao-contrato-itens-cabecalho">
                  <input
                    type="search"
                    className="medicao-contrato-busca"
                    value={termoBusca}
                    onChange={(e) => setTermoBusca(e.target.value)}
                    placeholder="🔎 Buscar por código ou descrição..."
                    aria-label="Buscar item por código ou descrição"
                  />
                  <div className="medicao-contrato-exportar-botoes">
                    <button type="button" className="medicao-contrato-exportar" onClick={exportarMedicaoPdf} disabled={exportandoMedicao}>
                      📄 Exportar PDF
                    </button>
                    <button type="button" className="medicao-contrato-exportar" onClick={exportarMedicaoExcel} disabled={exportandoMedicao}>
                      📊 Exportar Excel
                    </button>
                  </div>
                </div>

                {carregandoQuantidades ? (
                  <div className="medicao-contrato-vazio">Carregando valores já registrados...</div>
                ) : (
                  <>
                    <div className="medicao-contrato-tabela-wrap">
                      <table className="medicao-contrato-tabela medicao-contrato-tabela-medicao">
                        <thead>
                          <tr>
                            <th scope="col">Código</th>
                            <th scope="col">Item</th>
                            <th scope="col">Qtd. contratada</th>
                            <th scope="col">Qtd. acumulada até esta medição</th>
                            <th scope="col">% executado</th>
                            <th scope="col">Valor acumulado</th>
                            <th scope="col">Medição anterior</th>
                            <th scope="col">Valor desta medição</th>
                          </tr>
                        </thead>
                        {gruposMedicao.map((grupo, indiceGrupo) => (
                          <tbody key={indiceGrupo}>
                            {grupo.linhasCabecalho.map((linha, indiceLinha) => (
                              <tr key={indiceLinha} className="medicao-contrato-secao-cabecalho">
                                <td colSpan="8" style={{ fontWeight: linha.negrito ? 700 : 400 }}>
                                  {linha.texto}
                                </td>
                              </tr>
                            ))}
                            {grupo.calculos.map((calc) => (
                              <tr key={calc.item.id}>
                                <td data-label="Código" className="medicao-contrato-codigo-celula">
                                  {calc.item.codigo || "—"}
                                </td>
                                <td data-label="Item">
                                  {calc.item.descricao}
                                  <span className="medicao-contrato-unidade"> ({calc.item.unidade || "un"})</span>
                                </td>
                                <td data-label="Qtd. contratada" className="medicao-contrato-valor">
                                  {formatarNumero(calc.item.quantidade_contratada, 4)}
                                </td>
                                <td data-label="Qtd. acumulada até esta medição">
                                  <input
                                    type="number"
                                    min="0"
                                    step="0.0001"
                                    className={calc.excedeContratado ? "medicao-contrato-input-alerta" : ""}
                                    value={edicaoAtual[calc.item.id] ?? ""}
                                    onChange={(e) => alterarQuantidade(calc.item.id, e.target.value)}
                                    title={calc.excedeContratado ? "Quantidade acima da contratada" : undefined}
                                  />
                                </td>
                                <td data-label="% executado" className="medicao-contrato-valor">
                                  {formatarPercentual(calc.percentualAtual)}
                                </td>
                                <td data-label="Valor acumulado" className="medicao-contrato-valor">
                                  {formatarMoeda(calc.valorAcumuladoAtual)}
                                </td>
                                <td data-label="Medição anterior" className="medicao-contrato-valor">
                                  {formatarMoeda(calc.valorAcumuladoAnterior)}
                                </td>
                                <td data-label="Valor desta medição" className="medicao-contrato-valor">
                                  <strong>{formatarMoeda(calc.valorNestaMedicao)}</strong>
                                </td>
                              </tr>
                            ))}
                            <tr className="medicao-contrato-secao-subtotal">
                              <td colSpan="5">
                                Subtotal
                {grupo.linhasCabecalho.length > 0
                  ? " — " + grupo.linhasCabecalho.map((linha) => linha.texto).join(" / ")
                  : ""}
                              </td>
                              <td className="medicao-contrato-valor">
                                <strong>{formatarMoeda(grupo.subtotalAcumulado)}</strong>
                              </td>
                              <td></td>
                              <td className="medicao-contrato-valor">
                                <strong>{formatarMoeda(grupo.subtotalMedicaoAtual)}</strong>
                              </td>
                            </tr>
                          </tbody>
                        ))}
                        <tfoot>
                          <tr>
                            <td colSpan="5">Total</td>
                            <td className="medicao-contrato-valor">
                              <strong>{formatarMoeda(totalAcumuladoAtual)}</strong>
                            </td>
                            <td></td>
                            <td className="medicao-contrato-valor">
                              <strong>{formatarMoeda(totalMedicaoAtual)}</strong>
                            </td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>

                    {gruposMedicao.length === 0 && (
                      <div className="medicao-contrato-vazio">Nenhum item encontrado para "{termoBusca}".</div>
                    )}

                    <div className="medicao-contrato-resumo-medicao">
                      <div className="medicao-contrato-resumo-card">
                        <span>Avanço físico acumulado do contrato</span>
                        <strong>{formatarPercentual(percentualAcumuladoGeral)}</strong>
                      </div>
                      <div className="medicao-contrato-resumo-card">
                        <span>Valor a cobrar nesta medição</span>
                        <strong>{formatarMoeda(totalMedicaoAtual)}</strong>
                      </div>
                    </div>

                    {erroSalvarQuantidades && <p className="medicao-contrato-erro-formulario">{erroSalvarQuantidades}</p>}
                    {sucessoSalvar && <p className="medicao-contrato-sucesso">Quantidades salvas.</p>}
                    {erroLancarReceber && <p className="medicao-contrato-erro-formulario">{erroLancarReceber}</p>}

                    <div className="medicao-contrato-acoes-medicao">
                      <button
                        type="button"
                        className="medicao-contrato-salvar"
                        onClick={salvarQuantidades}
                        disabled={salvandoQuantidades}
                      >
                        {salvandoQuantidades ? "Salvando..." : "💾 Salvar quantidades"}
                      </button>
                      <button
                        type="button"
                        className="medicao-contrato-lancar-receber"
                        onClick={lancarEmContasReceber}
                        disabled={lancandoReceber || !(totalMedicaoAtual > 0) || medicoesLancadas.has(String(medicaoSelecionadaId))}
                      >
                        {lancandoReceber
                          ? "Lançando..."
                          : medicoesLancadas.has(String(medicaoSelecionadaId))
                          ? "✓ Lançado em Contas a Receber"
                          : "🧾 Lançar em Contas a Receber"}
                      </button>
                    </div>
                  </>
                )}
              </>
            )}
          </>
        )}
      </section>
      )}
    </div>
  );
}
