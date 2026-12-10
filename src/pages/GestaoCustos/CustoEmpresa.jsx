import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "../../services/supabase";
import { obterTokenDrive } from "../../services/driveAuth";
import { fetchComRetentativa } from "../../utils/fetchComRetentativa";
import { GOOGLE_DRIVE_SCRIPT_URL } from "../../config/googleDriveScript";
import GraficoPizza from "../../components/GraficoPizza/GraficoPizza";
import { montarFatiasPizza } from "../../components/GraficoPizza/graficoPizzaUtils";
import {
  CATEGORIAS_CUSTO_EMPRESA,
  CATEGORIAS_CONTA_RECEBER,
  formatarMoeda,
  percentual,
  valorLancamento,
  dataLocalHoje,
  formatarData,
  gerarIdLocal,
  CORES_GRAFICO_PIZZA,
  interpretarNotaFiscalXmlEmpresa,
  descreverItensEntradaMensal,
  mesAtualISO,
  mesDoLancamento,
  rotuloMesCurto,
  somarPeriodo,
  rotuloStatusPagamento,
  TAMANHO_MAXIMO_ANEXO,
  arquivoParaBase64,
} from "./gestaoCustosHelpers";
import GraficoBarrasEvolucaoMensal from "./components/GraficoBarrasEvolucaoMensal";
import RevisaoCustoEmpresaXml from "./components/RevisaoCustoEmpresaXml";
import RevisaoRecorrenciasEmpresa from "./components/RevisaoRecorrenciasEmpresa";
import EdicaoLancamentoEmpresa from "./components/EdicaoLancamentoEmpresa";
import RegistrarPagamentoModal from "./components/RegistrarPagamentoModal";
import HistoricoPagamentos from "./components/HistoricoPagamentos";
import "./GestaoCustos.css";

// ====================================================================
// ABA 2 — CUSTO EMPRESA (despesas gerais, não ligadas a nenhuma obra)
// ====================================================================

export default function CustoEmpresa() {
  // "Custo empresa" tem três sub-abas: Contas a Pagar (despesas gerais —
  // boletos, salários, impostos, aluguel, terceirizados, fornecedores —
  // modelo antigo de "Lançamentos"), Contas a Receber (pagamentos que
  // entram para a empresa) e Entrada Mensal (01/12/2026 — controle, sem
  // pagamento: só para registrar que uma NF-e chegou no mês, mesmo que o(s)
  // boleto(s) dela só vençam em 30/60/90 dias e ainda não virem lançamento
  // de Contas a Pagar; evita perder alguma nota de vista).
  const [subAba, setSubAba] = useState("pagar");

  const [lancamentos, setLancamentos] = useState([]);
  const [contasReceber, setContasReceber] = useState([]);
  const [entradasMensais, setEntradasMensais] = useState([]);
  const [orcamentos, setOrcamentos] = useState({});
  const [faturamento, setFaturamento] = useState({});
  const [carregando, setCarregando] = useState(true);
  const [erroCarregamento, setErroCarregamento] = useState("");
  const [idEmProcessamento, setIdEmProcessamento] = useState("");

  // Linhas com o histórico de pagamentos expandido (tabela de Contas a Pagar
  // e de Contas a Receber usam o mesmo mecanismo, por isso uma chave só com
  // prefixo "pagar-"/"receber-").
  const [expandidos, setExpandidos] = useState(() => new Set());
  function alternarExpandido(chave) {
    setExpandidos((atual) => {
      const novo = new Set(atual);
      if (novo.has(chave)) novo.delete(chave); else novo.add(chave);
      return novo;
    });
  }

  // Modal de registrar pagamento/recebimento parcial — compartilhado entre as
  // duas sub-abas (tipo: "pagar" | "receber"). Entrada Mensal não tem esse
  // modal — é só um registro de controle, sem pagamento associado.
  const [pagamentoAlvo, setPagamentoAlvo] = useState(null);
  const [pagamentoValor, setPagamentoValor] = useState("");
  const [pagamentoData, setPagamentoData] = useState(dataLocalHoje);
  const [pagamentoObservacao, setPagamentoObservacao] = useState("");
  const [salvandoPagamento, setSalvandoPagamento] = useState(false);
  const [erroPagamento, setErroPagamento] = useState("");
  const [removendoPagamentoId, setRemovendoPagamentoId] = useState("");

  // Contratos do Supabase, para ligar (opcionalmente) uma Conta a Receber a
  // um contrato existente — "Os dois": tanto ligada a contrato quanto avulsa.
  const [contratosDisponiveis, setContratosDisponiveis] = useState([]);

  const [descricao, setDescricao] = useState("");
  const [categoria, setCategoria] = useState("");
  const [valor, setValor] = useState("");
  const [data, setData] = useState(dataLocalHoje);
  const [vencimento, setVencimento] = useState("");
  const [jaPago, setJaPago] = useState(true);
  const [fornecedor, setFornecedor] = useState("");
  const [numeroNf, setNumeroNf] = useState("");
  const [recorrente, setRecorrente] = useState(false);
  const [frequenciaRecorrencia, setFrequenciaRecorrencia] = useState("mensal");
  const [observacao, setObservacao] = useState("");
  const [erroFormulario, setErroFormulario] = useState("");
  const [salvando, setSalvando] = useState(false);
  const [anexoNovo, setAnexoNovo] = useState(null);
  const [processandoAnexoNovo, setProcessandoAnexoNovo] = useState(false);

  // Importação de XML de nota fiscal (NF-e) — mesmo parser client-side (sem
  // IA) já usado nos custos de frente, aqui gerando lançamentos de despesa
  // geral da empresa.
  const [processandoXml, setProcessandoXml] = useState(false);
  const [erroXml, setErroXml] = useState("");
  const [notaExtraidaEmpresa, setNotaExtraidaEmpresa] = useState(null);
  const [itensRevisaoEmpresa, setItensRevisaoEmpresa] = useState([]);
  const [revisaoEmpresaAberta, setRevisaoEmpresaAberta] = useState(false);
  const [salvandoRevisaoEmpresa, setSalvandoRevisaoEmpresa] = useState(false);
  const [progressoRevisaoEmpresa, setProgressoRevisaoEmpresa] = useState("");
  const [erroRevisaoEmpresa, setErroRevisaoEmpresa] = useState("");

  // Geração de despesas recorrentes pendentes do mês.
  const [itensRecorrenciaRevisao, setItensRecorrenciaRevisao] = useState([]);
  const [revisaoRecorrenciaAberta, setRevisaoRecorrenciaAberta] = useState(false);
  const [salvandoRecorrencia, setSalvandoRecorrencia] = useState(false);
  const [progressoRecorrencia, setProgressoRecorrencia] = useState("");
  const [erroRecorrencia, setErroRecorrencia] = useState("");

  // Edição de um lançamento já existente (marcar como pago, corrigir dados,
  // anexar comprovante depois etc.).
  const [editando, setEditando] = useState(null);
  const [edicaoCampos, setEdicaoCampos] = useState({});
  const [salvandoEdicao, setSalvandoEdicao] = useState(false);
  const [erroEdicao, setErroEdicao] = useState("");
  const [anexoEdicao, setAnexoEdicao] = useState(null);
  const [processandoAnexoEdicao, setProcessandoAnexoEdicao] = useState(false);

  // Formulário "Nova conta a receber".
  const [descricaoReceber, setDescricaoReceber] = useState("");
  const [categoriaReceber, setCategoriaReceber] = useState("");
  const [contratoReceberId, setContratoReceberId] = useState("");
  const [clienteReceber, setClienteReceber] = useState("");
  const [valorReceber, setValorReceber] = useState("");
  const [dataReceber, setDataReceber] = useState(dataLocalHoje);
  const [vencimentoReceber, setVencimentoReceber] = useState("");
  const [observacaoReceber, setObservacaoReceber] = useState("");
  const [salvandoReceber, setSalvandoReceber] = useState(false);
  const [erroFormularioReceber, setErroFormularioReceber] = useState("");

  // Formulário "Nova entrada do mês" (NF-e recebida, 01/12/2026) — aba de
  // controle: sem categoria, sem status de pagamento, sem histórico de
  // pagamentos. "Parcelas/vencimentos" é um texto livre (ex.: "3x 30/60/90
  // dias") porque aqui ainda não viram contas a pagar de verdade.
  const [descricaoEntradaMensal, setDescricaoEntradaMensal] = useState("");
  const [fornecedorEntradaMensal, setFornecedorEntradaMensal] = useState("");
  const [numeroNfEntradaMensal, setNumeroNfEntradaMensal] = useState("");
  const [valorEntradaMensal, setValorEntradaMensal] = useState("");
  const [dataEntradaMensal, setDataEntradaMensal] = useState(dataLocalHoje);
  const [parcelasEntradaMensal, setParcelasEntradaMensal] = useState("");
  const [observacaoEntradaMensal, setObservacaoEntradaMensal] = useState("");
  const [salvandoEntradaMensal, setSalvandoEntradaMensal] = useState(false);
  const [erroFormularioEntradaMensal, setErroFormularioEntradaMensal] = useState("");
  const [processandoXmlEntradaMensal, setProcessandoXmlEntradaMensal] = useState(false);
  const [erroXmlEntradaMensal, setErroXmlEntradaMensal] = useState("");

  // Orçado x realizado por categoria.
  const [salvandoOrcamentoCategoria, setSalvandoOrcamentoCategoria] = useState("");

  // Faturamento do mês atual (indicador "despesas gerais ÷ faturamento").
  const [faturamentoMesAtualTexto, setFaturamentoMesAtualTexto] = useState("");
  const [salvandoFaturamento, setSalvandoFaturamento] = useState(false);
  const faturamentoInicializadoRef = useRef(false);

  async function consultarCustosEmpresa() {
    const token = await obterTokenDrive();
    const parametros = new URLSearchParams({ acao: "listar_custos_empresa", token });
    const respostaHttp = await fetchComRetentativa(GOOGLE_DRIVE_SCRIPT_URL + "?" + parametros.toString());
    const resultado = await respostaHttp.json();
    if (!respostaHttp.ok || !resultado?.ok) {
      throw new Error(
        resultado?.erro_auth
          ? "Sua sessão expirou. Faça login novamente para continuar."
          : resultado?.erro || "Não foi possível consultar os custos da empresa no Drive."
      );
    }
    return resultado;
  }

  async function enviarAcaoEmpresa(payload) {
    const token = await obterTokenDrive();
    const respostaHttp = await fetchComRetentativa(GOOGLE_DRIVE_SCRIPT_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ ...payload, token }),
    });
    const resultado = await respostaHttp.json();
    if (!respostaHttp.ok || !resultado?.ok) {
      throw new Error(
        resultado?.erro_auth
          ? "Sua sessão expirou. Faça login novamente para continuar."
          : resultado?.erro || "O Drive não confirmou a gravação do custo."
      );
    }
    return resultado;
  }

  useEffect(() => {
    let ativo = true;
    async function carregar() {
      setCarregando(true);
      setErroCarregamento("");
      try {
        const resultado = await consultarCustosEmpresa();
        if (!ativo) return;
        setLancamentos(resultado.lancamentos || []);
        setContasReceber(resultado.contas_receber || []);
        setEntradasMensais(resultado.entradas_mensais || []);
        setOrcamentos(resultado.orcamentos || {});
        setFaturamento(resultado.faturamento || {});
      } catch (erro) {
        console.error("Falha ao carregar custos da empresa:", erro);
        if (ativo) setErroCarregamento(erro.message || "Não foi possível carregar os custos da empresa.");
      } finally {
        if (ativo) setCarregando(false);
      }
    }
    carregar();
    return () => {
      ativo = false;
    };
  }, []);

  // Lista de contratos (id/número/nome/cliente) só para o seletor opcional de
  // vínculo de uma Conta a Receber — carregada uma vez, independente do
  // carregamento dos custos da empresa em si.
  useEffect(() => {
    let ativo = true;
    async function carregarContratos() {
      const { data: linhas, error } = await supabase.from("contratos").select("id,numero,nome,cliente").order("numero", { ascending: false });
      if (!ativo) return;
      if (error) {
        console.error("Falha ao carregar contratos para Contas a Receber:", error);
        return;
      }
      setContratosDisponiveis(linhas || []);
    }
    carregarContratos();
    return () => {
      ativo = false;
    };
  }, []);

  // Inicializa o campo de faturamento do mês atual uma única vez, quando os
  // dados terminam de carregar — evita sobrescrever o que o usuário já
  // estiver digitando se a tela recarregar os dados em segundo plano.
  useEffect(() => {
    if (!carregando && !faturamentoInicializadoRef.current) {
      faturamentoInicializadoRef.current = true;
      const valorExistente = faturamento[mesAtualISO()];
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (valorExistente) setFaturamentoMesAtualTexto(String(valorExistente));
    }
  }, [carregando, faturamento]);

  const total = useMemo(() => lancamentos.reduce((soma, item) => soma + valorLancamento(item), 0), [lancamentos]);

  const gruposPorCategoria = useMemo(() => {
    const mapa = new Map(CATEGORIAS_CUSTO_EMPRESA.map((cat) => [cat, 0]));
    lancamentos.forEach((item) => {
      const cat = CATEGORIAS_CUSTO_EMPRESA.includes(item.categoria) ? item.categoria : "Outros";
      mapa.set(cat, (mapa.get(cat) || 0) + valorLancamento(item));
    });
    return CATEGORIAS_CUSTO_EMPRESA.map((cat) => ({ chave: "categoria-" + cat, titulo: cat, subtotal: mapa.get(cat) || 0 }));
  }, [lancamentos]);

  const fatiasPizza = useMemo(
    () => montarFatiasPizza(gruposPorCategoria, total, { cores: CORES_GRAFICO_PIZZA }),
    [gruposPorCategoria, total]
  );

  const lancamentosOrdenados = useMemo(
    () => [...lancamentos].sort((a, b) => String(b.data).localeCompare(String(a.data))),
    [lancamentos]
  );

  const contagemStatus = useMemo(() => {
    const contagem = { pendente: 0, atrasado: 0, parcial: 0, pago: 0 };
    lancamentos.forEach((item) => {
      contagem[["pago", "parcial", "atrasado"].includes(item.status_pagamento) ? item.status_pagamento : "pendente"] += 1;
    });
    return contagem;
  }, [lancamentos]);

  const totalReceber = useMemo(() => contasReceber.reduce((soma, item) => soma + (Number(item.valor_total ?? item.valor) || 0), 0), [contasReceber]);

  const contagemStatusReceber = useMemo(() => {
    const contagem = { pendente: 0, atrasado: 0, parcial: 0, pago: 0 };
    contasReceber.forEach((item) => {
      contagem[["pago", "parcial", "atrasado"].includes(item.status_pagamento) ? item.status_pagamento : "pendente"] += 1;
    });
    return contagem;
  }, [contasReceber]);

  const contasReceberOrdenadas = useMemo(
    () => [...contasReceber].sort((a, b) => String(b.data).localeCompare(String(a.data))),
    [contasReceber]
  );

  const entradasMensaisOrdenadas = useMemo(
    () => [...entradasMensais].sort((a, b) => String(b.data).localeCompare(String(a.data))),
    [entradasMensais]
  );

  const totalEntradaMensalMesAtual = useMemo(() => {
    const mesAtual = mesAtualISO();
    return entradasMensais.filter((item) => mesDoLancamento(item) === mesAtual).reduce((soma, item) => soma + (Number(item.valor) || 0), 0);
  }, [entradasMensais]);

  const fornecedoresConhecidos = useMemo(() => {
    const unicos = new Set();
    lancamentos.forEach((item) => { if (item.fornecedor) unicos.add(item.fornecedor); });
    entradasMensais.forEach((item) => { if (item.fornecedor) unicos.add(item.fornecedor); });
    return Array.from(unicos).sort((a, b) => a.localeCompare(b, "pt-BR"));
  }, [lancamentos, entradasMensais]);

  const avisoNfDuplicada = useMemo(() => {
    const nfLimpo = numeroNf.trim();
    if (!nfLimpo) return "";
    const existente = lancamentos.find((item) => item.numero_nf && item.numero_nf.trim() === nfLimpo);
    if (!existente) return "";
    return "Atenção: já existe um lançamento com a NF " + nfLimpo + " (\"" + existente.descricao + "\", " + formatarData(existente.data) + "). Confira antes de lançar de novo.";
  }, [numeroNf, lancamentos]);

  // Mesmo aviso de NF duplicada, só que para a Entrada Mensal — cruzando com
  // as próprias entradas mensais E com Contas a Pagar (uma NF-e pode já ter
  // sido lançada direto lá, sem passar pelo controle de entrada mensal).
  const avisoNfDuplicadaEntradaMensal = useMemo(() => {
    const nfLimpo = numeroNfEntradaMensal.trim();
    if (!nfLimpo) return "";
    const existenteEntrada = entradasMensais.find((item) => item.numero_nf && item.numero_nf.trim() === nfLimpo);
    if (existenteEntrada) {
      return "Atenção: esta NF " + nfLimpo + " já está registrada na Entrada Mensal (\"" + existenteEntrada.descricao + "\", " + formatarData(existenteEntrada.data) + ").";
    }
    const existenteContaPagar = lancamentos.find((item) => item.numero_nf && item.numero_nf.trim() === nfLimpo);
    if (existenteContaPagar) {
      return "Atenção: esta NF " + nfLimpo + " já está lançada em Contas a Pagar (\"" + existenteContaPagar.descricao + "\").";
    }
    return "";
  }, [numeroNfEntradaMensal, entradasMensais, lancamentos]);

  // Mês atual — usado tanto no orçado x realizado quanto no indicador sobre
  // faturamento.
  const totalPorCategoriaMesAtual = useMemo(() => {
    const mesAtual = mesAtualISO();
    const mapa = new Map(CATEGORIAS_CUSTO_EMPRESA.map((cat) => [cat, 0]));
    lancamentos.forEach((item) => {
      if (mesDoLancamento(item) !== mesAtual) return;
      const cat = CATEGORIAS_CUSTO_EMPRESA.includes(item.categoria) ? item.categoria : "Outros";
      mapa.set(cat, (mapa.get(cat) || 0) + valorLancamento(item));
    });
    return mapa;
  }, [lancamentos]);

  const totalMesAtual = useMemo(() => {
    const mesAtual = mesAtualISO();
    return lancamentos.filter((item) => mesDoLancamento(item) === mesAtual).reduce((soma, item) => soma + valorLancamento(item), 0);
  }, [lancamentos]);

  const totalPorMes = useMemo(() => {
    const mapa = new Map();
    lancamentos.forEach((item) => {
      const chave = mesDoLancamento(item);
      if (!chave) return;
      mapa.set(chave, (mapa.get(chave) || 0) + valorLancamento(item));
    });
    return Array.from(mapa.entries())
      .map(([chave, valorMes]) => ({ chave, titulo: rotuloMesCurto(chave), valor: valorMes }))
      .sort((a, b) => a.chave.localeCompare(b.chave));
  }, [lancamentos]);

  const faturamentoMesAtualValor = faturamento[mesAtualISO()] || 0;

  // Despesas recorrentes com a próxima ocorrência já vencida/a vencer —
  // agrupadas por recorrencia_origem_id (ou pelo próprio id, quando é a
  // despesa "modelo" original que ainda não gerou nenhuma cópia).
  const recorrenciasPendentes = useMemo(() => {
    const porGrupo = new Map();
    lancamentos.forEach((item) => {
      if (!item.recorrente) return;
      const grupoId = item.recorrencia_origem_id || item.id;
      const atual = porGrupo.get(grupoId);
      if (!atual || String(item.data).localeCompare(String(atual.data)) > 0) {
        porGrupo.set(grupoId, item);
      }
    });
    const hoje = dataLocalHoje();
    const pendentes = [];
    porGrupo.forEach((ultimoItem, grupoId) => {
      const frequencia = ultimoItem.frequencia_recorrencia === "anual" ? "anual" : "mensal";
      const proximaData = somarPeriodo(ultimoItem.data, frequencia);
      if (proximaData && proximaData <= hoje) {
        pendentes.push({ grupoId, baseadoEm: ultimoItem, proximaData, frequencia });
      }
    });
    return pendentes.sort((a, b) => a.proximaData.localeCompare(b.proximaData));
  }, [lancamentos]);

  async function selecionarAnexoNovoLancamento(evento) {
    const arquivo = evento.target.files?.[0];
    evento.target.value = "";
    if (!arquivo) return;
    setErroFormulario("");
    if (arquivo.size > TAMANHO_MAXIMO_ANEXO) {
      setErroFormulario("O comprovante deve ter no máximo 1,8 MB.");
      return;
    }
    setProcessandoAnexoNovo(true);
    try {
      const base64 = await arquivoParaBase64(arquivo);
      setAnexoNovo({ base64, nomeArquivo: arquivo.name, mimeTipo: arquivo.type || "application/octet-stream" });
    } catch (erroLeitura) {
      console.error("Falha ao ler o comprovante:", erroLeitura);
      setErroFormulario("Não foi possível ler o arquivo do comprovante.");
    } finally {
      setProcessandoAnexoNovo(false);
    }
  }

  async function adicionarLancamento(evento) {
    evento.preventDefault();
    setErroFormulario("");

    const descricaoLimpa = descricao.trim();
    const valorNumerico = Number(valor);
    if (!descricaoLimpa || !categoria || !data || !Number.isFinite(valorNumerico) || valorNumerico <= 0) {
      setErroFormulario("Preencha descrição, categoria, valor e data.");
      return;
    }

    const novoLancamento = {
      id: gerarIdLocal(),
      descricao: descricaoLimpa,
      categoria,
      valor: valorNumerico,
      data,
      observacao: observacao.trim(),
      fornecedor: fornecedor.trim(),
      numero_nf: numeroNf.trim(),
      data_vencimento: vencimento || data,
      recorrente,
      frequencia_recorrencia: recorrente ? frequenciaRecorrencia : "",
    };
    if (anexoNovo) {
      novoLancamento.anexo_base64 = anexoNovo.base64;
      novoLancamento.anexo_nome_arquivo = anexoNovo.nomeArquivo;
      novoLancamento.anexo_mime_tipo = anexoNovo.mimeTipo;
    }

    setSalvando(true);
    try {
      let resultado = await enviarAcaoEmpresa({ acao: "salvar_custo_empresa", lancamento: novoLancamento });
      if (jaPago) {
        // Conveniência do checkbox "Já foi pago": registra de imediato um
        // pagamento integral, em vez de assumir isso na própria conta.
        resultado = await enviarAcaoEmpresa({
          acao: "registrar_pagamento_conta_pagar",
          conta_id: novoLancamento.id,
          pagamento: { id: gerarIdLocal(), data, valor: valorNumerico, observacao: "Pagamento integral no lançamento" },
        });
      }
      setLancamentos(Array.isArray(resultado.lancamentos) ? resultado.lancamentos : [...lancamentos, novoLancamento]);
      setDescricao("");
      setCategoria("");
      setValor("");
      setData(dataLocalHoje());
      setVencimento("");
      setJaPago(true);
      setFornecedor("");
      setNumeroNf("");
      setRecorrente(false);
      setFrequenciaRecorrencia("mensal");
      setObservacao("");
      setAnexoNovo(null);
      setErroCarregamento("");
    } catch (erroGravacao) {
      setErroFormulario("O lançamento não foi confirmado no Drive. " + (erroGravacao.message || ""));
    } finally {
      setSalvando(false);
    }
  }

  async function removerLancamento(id) {
    setIdEmProcessamento(id);
    setErroCarregamento("");
    try {
      const resultado = await enviarAcaoEmpresa({ acao: "excluir_custo_empresa", lancamento_id: String(id) });
      setLancamentos(Array.isArray(resultado.lancamentos) ? resultado.lancamentos : lancamentos.filter((item) => String(item.id) !== String(id)));
    } catch (erroExclusao) {
      setErroCarregamento("Não foi possível remover o lançamento: " + (erroExclusao.message || ""));
    } finally {
      setIdEmProcessamento("");
    }
  }

  // Modal compartilhado de registrar pagamento (Contas a Pagar) / recebimento
  // (Contas a Receber) — "tipo" decide qual par de ações do Drive chamar.
  function abrirPagamento(conta, tipo) {
    const saldo = Math.max((Number(conta.valor_total ?? conta.valor) || 0) - (Number(tipo === "pagar" ? conta.valor_pago : conta.valor_recebido) || 0), 0);
    setPagamentoAlvo({ conta, tipo });
    setPagamentoValor(saldo > 0 ? String(saldo) : "");
    setPagamentoData(dataLocalHoje());
    setPagamentoObservacao("");
    setErroPagamento("");
  }

  function fecharPagamento() {
    if (salvandoPagamento) return;
    setPagamentoAlvo(null);
    setPagamentoValor("");
    setPagamentoObservacao("");
    setErroPagamento("");
  }

  async function confirmarPagamento() {
    if (!pagamentoAlvo) return;
    const valorNumerico = Number(pagamentoValor);
    if (!Number.isFinite(valorNumerico) || valorNumerico <= 0 || !pagamentoData) {
      setErroPagamento("Informe um valor e uma data válidos.");
      return;
    }
    setSalvandoPagamento(true);
    setErroPagamento("");
    const ehPagar = pagamentoAlvo.tipo === "pagar";
    try {
      const resultado = await enviarAcaoEmpresa({
        acao: ehPagar ? "registrar_pagamento_conta_pagar" : "registrar_pagamento_conta_receber",
        conta_id: pagamentoAlvo.conta.id,
        pagamento: { id: gerarIdLocal(), data: pagamentoData, valor: valorNumerico, observacao: pagamentoObservacao.trim() },
      });
      if (Array.isArray(resultado.lancamentos)) setLancamentos(resultado.lancamentos);
      if (Array.isArray(resultado.contas_receber)) setContasReceber(resultado.contas_receber);
      fecharPagamento();
    } catch (erroRegistro) {
      setErroPagamento("Não foi possível registrar: " + (erroRegistro.message || ""));
    } finally {
      setSalvandoPagamento(false);
    }
  }

  async function removerPagamentoRegistrado(tipo, pagamentoId) {
    setRemovendoPagamentoId(pagamentoId);
    setErroCarregamento("");
    try {
      const resultado = await enviarAcaoEmpresa({
        acao: tipo === "pagar" ? "excluir_pagamento_conta_pagar" : "excluir_pagamento_conta_receber",
        pagamento_id: pagamentoId,
      });
      if (Array.isArray(resultado.lancamentos)) setLancamentos(resultado.lancamentos);
      if (Array.isArray(resultado.contas_receber)) setContasReceber(resultado.contas_receber);
    } catch (erroRemocao) {
      setErroCarregamento("Não foi possível remover o registro: " + (erroRemocao.message || ""));
    } finally {
      setRemovendoPagamentoId("");
    }
  }

  function abrirEdicao(item) {
    setEditando(item);
    setEdicaoCampos({
      descricao: item.descricao,
      categoria: item.categoria,
      valor: String(item.valor),
      valor_pago: Number(item.valor_pago) || 0,
      data: item.data,
      data_vencimento: item.data_vencimento || item.data,
      fornecedor: item.fornecedor || "",
      numero_nf: item.numero_nf || "",
      observacao: item.observacao || "",
      recorrente: Boolean(item.recorrente),
      frequencia_recorrencia: item.frequencia_recorrencia || "mensal",
    });
    setAnexoEdicao(null);
    setErroEdicao("");
  }

  function fecharEdicao() {
    if (salvandoEdicao) return;
    setEditando(null);
    setEdicaoCampos({});
    setAnexoEdicao(null);
    setErroEdicao("");
  }

  function alterarCampoEdicao(campo, valorCampo) {
    setEdicaoCampos((atual) => ({ ...atual, [campo]: valorCampo }));
  }

  async function selecionarAnexoEdicao(evento) {
    const arquivo = evento.target.files?.[0];
    evento.target.value = "";
    if (!arquivo) return;
    setErroEdicao("");
    if (arquivo.size > TAMANHO_MAXIMO_ANEXO) {
      setErroEdicao("O comprovante deve ter no máximo 1,8 MB.");
      return;
    }
    setProcessandoAnexoEdicao(true);
    try {
      const base64 = await arquivoParaBase64(arquivo);
      setAnexoEdicao({ base64, nomeArquivo: arquivo.name, mimeTipo: arquivo.type || "application/octet-stream" });
    } catch (erroLeitura) {
      console.error("Falha ao ler o comprovante:", erroLeitura);
      setErroEdicao("Não foi possível ler o arquivo do comprovante.");
    } finally {
      setProcessandoAnexoEdicao(false);
    }
  }

  async function salvarEdicao() {
    if (!editando) return;
    const valorNumerico = Number(edicaoCampos.valor);
    if (!edicaoCampos.descricao?.trim() || !edicaoCampos.categoria || !edicaoCampos.data || !Number.isFinite(valorNumerico) || valorNumerico <= 0) {
      setErroEdicao("Preencha descrição, categoria, valor e data.");
      return;
    }
    setSalvandoEdicao(true);
    setErroEdicao("");
    const alteracoes = {
      descricao: edicaoCampos.descricao.trim(),
      categoria: edicaoCampos.categoria,
      valor: valorNumerico,
      data: edicaoCampos.data,
      observacao: (edicaoCampos.observacao || "").trim(),
      fornecedor: (edicaoCampos.fornecedor || "").trim(),
      numero_nf: (edicaoCampos.numero_nf || "").trim(),
      data_vencimento: edicaoCampos.data_vencimento || edicaoCampos.data,
      recorrente: Boolean(edicaoCampos.recorrente),
      frequencia_recorrencia: edicaoCampos.recorrente ? edicaoCampos.frequencia_recorrencia : "",
    };
    if (anexoEdicao) {
      alteracoes.anexo_base64 = anexoEdicao.base64;
      alteracoes.anexo_nome_arquivo = anexoEdicao.nomeArquivo;
      alteracoes.anexo_mime_tipo = anexoEdicao.mimeTipo;
    }
    try {
      const resultado = await enviarAcaoEmpresa({ acao: "atualizar_custo_empresa", lancamento_id: editando.id, alteracoes });
      setLancamentos(Array.isArray(resultado.lancamentos) ? resultado.lancamentos : lancamentos);
      fecharEdicao();
    } catch (erroSalvar) {
      setErroEdicao("Não foi possível salvar as alterações: " + (erroSalvar.message || ""));
    } finally {
      setSalvandoEdicao(false);
    }
  }

  async function salvarOrcamentoCategoria(categoriaAlvo, valorTexto) {
    const valorNumerico = Number(valorTexto) || 0;
    setSalvandoOrcamentoCategoria(categoriaAlvo);
    try {
      await enviarAcaoEmpresa({ acao: "salvar_orcamento_custo_empresa", categoria: categoriaAlvo, valor_mensal: valorNumerico });
      setOrcamentos((atual) => ({ ...atual, [categoriaAlvo]: valorNumerico }));
    } catch (erroOrcamento) {
      console.error("Não foi possível salvar o orçamento da categoria " + categoriaAlvo + ":", erroOrcamento);
      setErroCarregamento("Não foi possível salvar o orçamento de \"" + categoriaAlvo + "\": " + (erroOrcamento.message || ""));
    } finally {
      setSalvandoOrcamentoCategoria("");
    }
  }

  async function salvarFaturamentoMesAtual() {
    const valorNumerico = Number(faturamentoMesAtualTexto) || 0;
    setSalvandoFaturamento(true);
    try {
      await enviarAcaoEmpresa({ acao: "salvar_faturamento_empresa", mes: mesAtualISO(), valor: valorNumerico });
      setFaturamento((atual) => ({ ...atual, [mesAtualISO()]: valorNumerico }));
    } catch (erroFaturamento) {
      setErroCarregamento("Não foi possível salvar o faturamento: " + (erroFaturamento.message || ""));
    } finally {
      setSalvandoFaturamento(false);
    }
  }

  function abrirRevisaoRecorrencias() {
    setItensRecorrenciaRevisao(
      recorrenciasPendentes.map((pendencia) => ({
        id: gerarIdLocal(),
        grupoId: pendencia.grupoId,
        frequencia: pendencia.frequencia,
        descricao: pendencia.baseadoEm.descricao,
        categoria: pendencia.baseadoEm.categoria,
        valor: pendencia.baseadoEm.valor,
        data: pendencia.proximaData,
        data_vencimento: pendencia.proximaData,
        fornecedor: pendencia.baseadoEm.fornecedor || "",
        observacao: pendencia.baseadoEm.observacao || "",
      }))
    );
    setErroRecorrencia("");
    setRevisaoRecorrenciaAberta(true);
  }

  function fecharRevisaoRecorrencias() {
    if (salvandoRecorrencia) return;
    setRevisaoRecorrenciaAberta(false);
    setItensRecorrenciaRevisao([]);
    setErroRecorrencia("");
    setProgressoRecorrencia("");
  }

  function alterarItemRecorrencia(id, alteracoes) {
    setItensRecorrenciaRevisao((anterior) => anterior.map((item) => (item.id === id ? { ...item, ...alteracoes } : item)));
  }

  function removerItemRecorrencia(id) {
    setItensRecorrenciaRevisao((anterior) => anterior.filter((item) => item.id !== id));
  }

  async function confirmarGeracaoRecorrencias() {
    for (const item of itensRecorrenciaRevisao) {
      const valorNumerico = Number(item.valor);
      if (!item.descricao?.trim() || !item.categoria || !item.data || !Number.isFinite(valorNumerico) || valorNumerico <= 0) {
        setErroRecorrencia("Revise o item \"" + (item.descricao || "sem descrição") + "\": descrição, categoria, valor e data são obrigatórios.");
        return;
      }
    }

    setErroRecorrencia("");
    setSalvandoRecorrencia(true);

    const restantes = [...itensRecorrenciaRevisao];
    let lancados = 0;
    try {
      while (restantes.length) {
        const item = restantes[0];
        setProgressoRecorrencia("Lançando " + (lancados + 1) + " de " + itensRecorrenciaRevisao.length + ": " + item.descricao);
        const novoLancamento = {
          id: gerarIdLocal(),
          descricao: item.descricao.trim(),
          categoria: item.categoria,
          valor: Number(item.valor),
          data: item.data,
          observacao: item.observacao || "",
          fornecedor: (item.fornecedor || "").trim(),
          data_vencimento: item.data_vencimento || item.data,
          recorrente: true,
          frequencia_recorrencia: item.frequencia,
          recorrencia_origem_id: item.grupoId,
        };
        const resultado = await enviarAcaoEmpresa({ acao: "salvar_custo_empresa", lancamento: novoLancamento });
        setLancamentos(Array.isArray(resultado.lancamentos) ? resultado.lancamentos : [...lancamentos, novoLancamento]);
        restantes.shift();
        lancados += 1;
        setItensRecorrenciaRevisao([...restantes]);
      }
      setProgressoRecorrencia("");
      fecharRevisaoRecorrencias();
    } catch (erroLancamento) {
      setItensRecorrenciaRevisao([...restantes]);
      setProgressoRecorrencia("");
      const motivo = erroLancamento.message || "Erro ao gravar na planilha.";
      setErroRecorrencia(
        (lancados ? lancados + " de " + itensRecorrenciaRevisao.length + " já foram lançados. " : "") +
        "O item \"" + (restantes[0]?.descricao || "") + "\" não foi lançado: " + motivo + " Os itens restantes continuam aqui."
      );
    } finally {
      setSalvandoRecorrencia(false);
    }
  }

  async function selecionarXmlNotaFiscal(evento) {
    const arquivo = evento.target.files?.[0];
    evento.target.value = "";
    if (!arquivo) return;

    setErroXml("");
    const nomeMinusculo = arquivo.name?.toLowerCase() || "";
    const ehXml = arquivo.type === "application/xml" || arquivo.type === "text/xml" || nomeMinusculo.endsWith(".xml");
    if (!ehXml) {
      setErroXml("Selecione o arquivo XML da nota fiscal (NF-e).");
      return;
    }
    if (arquivo.size > 5 * 1024 * 1024) {
      setErroXml("O XML da nota fiscal deve ter no máximo 5 MB.");
      return;
    }

    setProcessandoXml(true);
    try {
      const textoXml = await arquivo.text();
      const { nota, itens } = interpretarNotaFiscalXmlEmpresa(textoXml);
      const dataPadrao = /^\d{4}-\d{2}-\d{2}$/.test(nota?.data || "") ? nota.data : dataLocalHoje();
      setNotaExtraidaEmpresa({ ...nota, nomeArquivo: arquivo.name });
      setItensRevisaoEmpresa(
        itens.map((item) => ({
          id: gerarIdLocal(),
          descricao: item.descricao,
          categoria: "Outros",
          fornecedor: nota?.fornecedor || "",
          numero_nf: nota?.numero || "",
          valor: item.valor,
          data: dataPadrao,
          observacao: "",
        }))
      );
      setErroRevisaoEmpresa("");
      setRevisaoEmpresaAberta(true);
    } catch (erroProcessamento) {
      console.error("Falha ao ler XML da nota fiscal (custo empresa):", erroProcessamento);
      setErroXml(erroProcessamento.message || "Não foi possível ler este XML.");
    } finally {
      setProcessandoXml(false);
    }
  }

  function alterarItemRevisaoEmpresa(id, alteracoes) {
    setItensRevisaoEmpresa((anterior) => anterior.map((item) => (item.id === id ? { ...item, ...alteracoes } : item)));
  }

  function removerItemRevisaoEmpresa(id) {
    setItensRevisaoEmpresa((anterior) => anterior.filter((item) => item.id !== id));
  }

  function fecharRevisaoEmpresa() {
    if (salvandoRevisaoEmpresa) return;
    setRevisaoEmpresaAberta(false);
    setItensRevisaoEmpresa([]);
    setNotaExtraidaEmpresa(null);
    setErroRevisaoEmpresa("");
    setProgressoRevisaoEmpresa("");
  }

  // Lança cada item revisado como um lançamento separado, um de cada vez —
  // mesmo padrão de confirmarImportacaoNota em CustosFrente.jsx. Se algum
  // item falhar no meio do caminho, os já lançados saem da lista de revisão
  // e os restantes continuam nela, para tentar de novo sem reprocessar o XML.
  async function confirmarImportacaoXmlEmpresa() {
    for (const item of itensRevisaoEmpresa) {
      const valorNumerico = Number(item.valor);
      if (!item.descricao?.trim() || !item.categoria || !item.data || !Number.isFinite(valorNumerico) || valorNumerico <= 0) {
        setErroRevisaoEmpresa("Revise o item \"" + (item.descricao || "sem descrição") + "\": descrição, categoria, valor e data são obrigatórios.");
        return;
      }
    }

    setErroRevisaoEmpresa("");
    setSalvandoRevisaoEmpresa(true);

    const restantes = [...itensRevisaoEmpresa];
    let lancados = 0;
    try {
      while (restantes.length) {
        const item = restantes[0];
        setProgressoRevisaoEmpresa("Lançando item " + (lancados + 1) + " de " + itensRevisaoEmpresa.length + ": " + item.descricao);
        const novoLancamento = {
          id: gerarIdLocal(),
          descricao: item.descricao.trim(),
          categoria: item.categoria,
          valor: Number(item.valor),
          data: item.data,
          observacao: (item.observacao || "").trim(),
          fornecedor: (item.fornecedor || "").trim(),
          numero_nf: (item.numero_nf || "").trim(),
          data_vencimento: item.data,
        };
        const resultado = await enviarAcaoEmpresa({ acao: "salvar_custo_empresa", lancamento: novoLancamento });
        setLancamentos((atual) => (Array.isArray(resultado.lancamentos) ? resultado.lancamentos : [...atual, novoLancamento]));
        restantes.shift();
        lancados += 1;
        setItensRevisaoEmpresa([...restantes]);
      }
      setProgressoRevisaoEmpresa("");
      setErroCarregamento("");
      fecharRevisaoEmpresa();
    } catch (erroLancamento) {
      setItensRevisaoEmpresa([...restantes]);
      setProgressoRevisaoEmpresa("");
      const motivo = erroLancamento.message || "Erro ao gravar na planilha.";
      setErroRevisaoEmpresa(
        (lancados ? lancados + " de " + itensRevisaoEmpresa.length + " itens já foram lançados. " : "") +
        "O item \"" + (restantes[0]?.descricao || "") + "\" não foi lançado: " + motivo + " Os itens restantes continuam aqui — corrija e tente novamente."
      );
    } finally {
      setSalvandoRevisaoEmpresa(false);
    }
  }

  // ---- Contas a Receber ----------------------------------------------

  function alterarContratoReceber(contratoId) {
    setContratoReceberId(contratoId);
    const contrato = contratosDisponiveis.find((item) => String(item.id) === String(contratoId));
    if (contrato) setClienteReceber(contrato.cliente || "");
  }

  async function adicionarContaReceber(evento) {
    evento.preventDefault();
    setErroFormularioReceber("");

    const descricaoLimpa = descricaoReceber.trim();
    const valorNumerico = Number(valorReceber);
    if (!descricaoLimpa || !categoriaReceber || !dataReceber || !Number.isFinite(valorNumerico) || valorNumerico <= 0) {
      setErroFormularioReceber("Preencha descrição, categoria, valor e data.");
      return;
    }

    const contratoEscolhido = contratosDisponiveis.find((item) => String(item.id) === String(contratoReceberId));
    const novaConta = {
      id: gerarIdLocal(),
      descricao: descricaoLimpa,
      categoria: categoriaReceber,
      valor: valorNumerico,
      data: dataReceber,
      data_vencimento: vencimentoReceber || dataReceber,
      observacao: observacaoReceber.trim(),
      contrato_numero: contratoEscolhido ? String(contratoEscolhido.numero || "") : "",
      contrato_nome: contratoEscolhido ? String(contratoEscolhido.nome || "") : "",
      cliente: clienteReceber.trim(),
    };

    setSalvandoReceber(true);
    try {
      const resultado = await enviarAcaoEmpresa({ acao: "salvar_conta_receber", conta: novaConta });
      setContasReceber(Array.isArray(resultado.contas_receber) ? resultado.contas_receber : [...contasReceber, novaConta]);
      setDescricaoReceber("");
      setCategoriaReceber("");
      setContratoReceberId("");
      setClienteReceber("");
      setValorReceber("");
      setDataReceber(dataLocalHoje());
      setVencimentoReceber("");
      setObservacaoReceber("");
      setErroCarregamento("");
    } catch (erroGravacao) {
      setErroFormularioReceber("A conta a receber não foi confirmada no Drive. " + (erroGravacao.message || ""));
    } finally {
      setSalvandoReceber(false);
    }
  }

  async function removerContaReceber(id) {
    setIdEmProcessamento(id);
    setErroCarregamento("");
    try {
      const resultado = await enviarAcaoEmpresa({ acao: "excluir_conta_receber", conta_id: String(id) });
      setContasReceber(Array.isArray(resultado.contas_receber) ? resultado.contas_receber : contasReceber.filter((item) => String(item.id) !== String(id)));
    } catch (erroExclusao) {
      setErroCarregamento("Não foi possível remover a conta a receber: " + (erroExclusao.message || ""));
    } finally {
      setIdEmProcessamento("");
    }
  }

  // ---- Entrada Mensal (controle de NF-e recebidas, 01/12/2026) --------

  async function selecionarXmlEntradaMensal(evento) {
    const arquivo = evento.target.files?.[0];
    evento.target.value = "";
    if (!arquivo) return;

    setErroXmlEntradaMensal("");
    const nomeMinusculo = arquivo.name?.toLowerCase() || "";
    const ehXml = arquivo.type === "application/xml" || arquivo.type === "text/xml" || nomeMinusculo.endsWith(".xml");
    if (!ehXml) {
      setErroXmlEntradaMensal("Selecione o arquivo XML da nota fiscal (NF-e).");
      return;
    }
    if (arquivo.size > 5 * 1024 * 1024) {
      setErroXmlEntradaMensal("O XML da nota fiscal deve ter no máximo 5 MB.");
      return;
    }

    setProcessandoXmlEntradaMensal(true);
    try {
      const textoXml = await arquivo.text();
      const { nota, itens } = interpretarNotaFiscalXmlEmpresa(textoXml);
      const dataPadrao = /^\d{4}-\d{2}-\d{2}$/.test(nota?.data || "") ? nota.data : dataLocalHoje();
      const valorTotalNota = Math.round(itens.reduce((soma, item) => soma + (Number(item.valor) || 0), 0) * 100) / 100;
      // Entrada Mensal é um registro por NOTA (não por item, como Contas a
      // Pagar) — é só "esta NF-e chegou", então preenchemos o formulário com
      // o total da nota para o usuário conferir/ajustar antes de lançar.
      setDescricaoEntradaMensal(
        descreverItensEntradaMensal(itens) ||
          (nota?.fornecedor ? "NF-e de " + nota.fornecedor : "NF-e recebida") + (nota?.numero ? " nº " + nota.numero : "")
      );
      setFornecedorEntradaMensal(nota?.fornecedor || "");
      setNumeroNfEntradaMensal(nota?.numero || "");
      setValorEntradaMensal(valorTotalNota ? String(valorTotalNota) : "");
      setDataEntradaMensal(dataPadrao);
    } catch (erroProcessamento) {
      console.error("Falha ao ler XML da nota fiscal (entrada mensal):", erroProcessamento);
      setErroXmlEntradaMensal(erroProcessamento.message || "Não foi possível ler este XML.");
    } finally {
      setProcessandoXmlEntradaMensal(false);
    }
  }

  async function adicionarEntradaMensal(evento) {
    evento.preventDefault();
    setErroFormularioEntradaMensal("");

    const descricaoLimpa = descricaoEntradaMensal.trim();
    const valorNumerico = Number(valorEntradaMensal);
    if (!descricaoLimpa || !dataEntradaMensal || !Number.isFinite(valorNumerico) || valorNumerico <= 0) {
      setErroFormularioEntradaMensal("Preencha descrição, valor e data de emissão.");
      return;
    }

    const novaEntrada = {
      id: gerarIdLocal(),
      descricao: descricaoLimpa,
      fornecedor: fornecedorEntradaMensal.trim(),
      numero_nf: numeroNfEntradaMensal.trim(),
      valor: valorNumerico,
      data: dataEntradaMensal,
      parcelas: parcelasEntradaMensal.trim(),
      observacao: observacaoEntradaMensal.trim(),
    };

    setSalvandoEntradaMensal(true);
    try {
      const resultado = await enviarAcaoEmpresa({ acao: "salvar_entrada_mensal", entrada: novaEntrada });
      setEntradasMensais(Array.isArray(resultado.entradas_mensais) ? resultado.entradas_mensais : [...entradasMensais, novaEntrada]);
      setDescricaoEntradaMensal("");
      setFornecedorEntradaMensal("");
      setNumeroNfEntradaMensal("");
      setValorEntradaMensal("");
      setDataEntradaMensal(dataLocalHoje());
      setParcelasEntradaMensal("");
      setObservacaoEntradaMensal("");
      setErroCarregamento("");
    } catch (erroGravacao) {
      setErroFormularioEntradaMensal("A entrada não foi confirmada no Drive. " + (erroGravacao.message || ""));
    } finally {
      setSalvandoEntradaMensal(false);
    }
  }

  async function removerEntradaMensal(id) {
    setIdEmProcessamento(id);
    setErroCarregamento("");
    try {
      const resultado = await enviarAcaoEmpresa({ acao: "excluir_entrada_mensal", entrada_id: String(id) });
      setEntradasMensais(Array.isArray(resultado.entradas_mensais) ? resultado.entradas_mensais : entradasMensais.filter((item) => String(item.id) !== String(id)));
    } catch (erroExclusao) {
      setErroCarregamento("Não foi possível remover a entrada: " + (erroExclusao.message || ""));
    } finally {
      setIdEmProcessamento("");
    }
  }

  return (
    <div>
      <div className="gestao-custos-subabas" role="tablist" aria-label="Custo empresa">
        <button type="button" role="tab" aria-selected={subAba === "pagar"} className={"gestao-custos-subaba" + (subAba === "pagar" ? " ativa" : "")} onClick={() => setSubAba("pagar")}>
          Contas a Pagar
        </button>
        <button type="button" role="tab" aria-selected={subAba === "receber"} className={"gestao-custos-subaba" + (subAba === "receber" ? " ativa" : "")} onClick={() => setSubAba("receber")}>
          Contas a Receber
        </button>
        <button type="button" role="tab" aria-selected={subAba === "entrada_mensal"} className={"gestao-custos-subaba" + (subAba === "entrada_mensal" ? " ativa" : "")} onClick={() => setSubAba("entrada_mensal")}>
          Entrada Mensal
        </button>
      </div>

      {subAba === "pagar" ? (
      <>
      <section className="gestao-custos-resumo gestao-custos-resumo-empresa">
        <div className="gestao-custos-resumo-card">
          <span className="gestao-custos-resumo-rotulo">Total de despesas gerais</span>
          <strong>{formatarMoeda(total)}</strong>
          <span className="gestao-custos-resumo-detalhe">Boletos, salários, impostos, aluguel, terceirizados e fornecedores</span>
        </div>
        <div className="gestao-custos-resumo-card">
          <span className="gestao-custos-resumo-rotulo">Lançamentos</span>
          <strong>{lancamentos.length}</strong>
        </div>
        <div className="gestao-custos-resumo-card">
          <span className="gestao-custos-resumo-rotulo">Em aberto</span>
          <strong>{contagemStatus.pendente + contagemStatus.atrasado + contagemStatus.parcial}</strong>
          <span className="gestao-custos-resumo-detalhe">
            {contagemStatus.atrasado > 0 ? contagemStatus.atrasado + " atrasado" + (contagemStatus.atrasado === 1 ? "" : "s") + " · " : ""}
            {contagemStatus.parcial > 0 ? contagemStatus.parcial + " parcial" + (contagemStatus.parcial === 1 ? "" : "is") + " · " : ""}
            {contagemStatus.pendente} pendente{contagemStatus.pendente === 1 ? "" : "s"}
          </span>
        </div>
      </section>

      {recorrenciasPendentes.length > 0 && (
        <div className="gestao-custos-aviso-recorrencia">
          <span>
            {recorrenciasPendentes.length === 1
              ? "Há 1 despesa recorrente para lançar."
              : "Há " + recorrenciasPendentes.length + " despesas recorrentes para lançar."}
          </span>
          <button type="button" className="gestao-custos-linha-acao" onClick={abrirRevisaoRecorrencias}>
            Gerar lançamentos →
          </button>
        </div>
      )}

      <section className="gestao-custos-cartao">
        <div className="gestao-custos-form-cabecalho">
          <h2 className="gestao-custos-form-titulo">Novo lançamento</h2>
          <label className="gestao-custos-xml-botao">
            {processandoXml ? "Lendo XML..." : "📄 Enviar XML da nota fiscal"}
            <input type="file" accept="application/xml,text/xml,.xml" onChange={selecionarXmlNotaFiscal} disabled={processandoXml || carregando || Boolean(idEmProcessamento)} hidden />
          </label>
        </div>
        {erroXml && <p className="gestao-custos-erro" role="alert">{erroXml}</p>}
        <form className="gestao-custos-formulario" onSubmit={adicionarLancamento}>
          <label className="gestao-custos-campo gestao-custos-campo-descricao">
            Descrição
            <input type="text" value={descricao} onChange={(evento) => setDescricao(evento.target.value)} placeholder="Ex.: Aluguel do escritório" maxLength={160} required />
          </label>
          <label className="gestao-custos-campo">
            Categoria
            <select value={categoria} onChange={(evento) => setCategoria(evento.target.value)} required>
              <option value="">Selecione</option>
              {CATEGORIAS_CUSTO_EMPRESA.map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
          </label>
          <label className="gestao-custos-campo">
            Valor
            <div className="gestao-custos-valor-campo">
              <span>R$</span>
              <input type="number" value={valor} onChange={(evento) => setValor(evento.target.value)} placeholder="0,00" min="0.01" step="0.01" required />
            </div>
          </label>
          <label className="gestao-custos-campo">
            Fornecedor
            <input type="text" value={fornecedor} onChange={(evento) => setFornecedor(evento.target.value)} placeholder="Opcional" maxLength={120} list="gestao-custos-fornecedores" />
            <datalist id="gestao-custos-fornecedores">
              {fornecedoresConhecidos.map((nome) => <option key={nome} value={nome} />)}
            </datalist>
          </label>
          <label className="gestao-custos-campo">
            Nº NF
            <input type="text" value={numeroNf} onChange={(evento) => setNumeroNf(evento.target.value)} placeholder="Opcional" maxLength={40} />
          </label>
          <label className="gestao-custos-campo">
            Data
            <input type="date" value={data} onChange={(evento) => setData(evento.target.value)} required />
          </label>
          <label className="gestao-custos-campo">
            Vencimento
            <input type="date" value={vencimento} onChange={(evento) => setVencimento(evento.target.value)} placeholder={data} />
          </label>
          <label className="gestao-custos-campo gestao-custos-campo-checkbox">
            <input type="checkbox" checked={jaPago} onChange={(evento) => setJaPago(evento.target.checked)} />
            Já foi pago
          </label>
          <label className="gestao-custos-campo gestao-custos-campo-checkbox">
            <input type="checkbox" checked={recorrente} onChange={(evento) => setRecorrente(evento.target.checked)} />
            Despesa recorrente
          </label>
          {recorrente && (
            <label className="gestao-custos-campo">
              Frequência
              <select value={frequenciaRecorrencia} onChange={(evento) => setFrequenciaRecorrencia(evento.target.value)}>
                <option value="mensal">Mensal</option>
                <option value="anual">Anual</option>
              </select>
            </label>
          )}
          <label className="gestao-custos-campo gestao-custos-campo-descricao">
            Observação
            <input type="text" value={observacao} onChange={(evento) => setObservacao(evento.target.value)} placeholder="Opcional" maxLength={160} />
          </label>
          <label className="gestao-custos-xml-botao gestao-custos-anexo-botao">
            {processandoAnexoNovo ? "Lendo arquivo..." : anexoNovo ? "📎 " + anexoNovo.nomeArquivo : "📎 Anexar comprovante"}
            <input type="file" accept="image/*,application/pdf" onChange={selecionarAnexoNovoLancamento} disabled={processandoAnexoNovo} hidden />
          </label>
          <button type="submit" className="gestao-custos-adicionar" disabled={salvando || carregando || Boolean(idEmProcessamento)}>
            {salvando ? "Salvando..." : "+ Lançar"}
          </button>
        </form>
        {avisoNfDuplicada && <p className="gestao-custos-aviso-nf" role="alert">{avisoNfDuplicada}</p>}
        {erroFormulario && <p className="gestao-custos-erro" role="alert">{erroFormulario}</p>}
        {erroCarregamento && <p className="gestao-custos-erro" role="alert">{erroCarregamento}</p>}
      </section>

      <section className="gestao-custos-cartao">
        {carregando ? (
          <div className="gestao-custos-vazio">Carregando os lançamentos da planilha no Google Drive...</div>
        ) : lancamentos.length === 0 ? (
          <div className="gestao-custos-vazio">Nenhuma despesa geral lançada ainda.</div>
        ) : (
          <>
            <h3 className="gestao-custos-grafico-titulo">Distribuição por categoria</h3>
            <GraficoPizza
              fatias={fatiasPizza}
              totalGeral={total}
              rotuloVisualizacao="categoria"
              formatarMoeda={formatarMoeda}
              percentual={percentual}
              classePrefix="gestao-custos-pizza"
              classeMensagemVazia="gestao-custos-info"
            />

            <div className="gestao-custos-tabela-wrap">
              <table className="gestao-custos-tabela gestao-custos-tabela-empresa">
                <thead>
                  <tr>
                    <th scope="col"><span className="sr-only">Expandir</span></th>
                    <th scope="col">Descrição</th>
                    <th scope="col">Fornecedor</th>
                    <th scope="col">Categoria</th>
                    <th scope="col">Valor total</th>
                    <th scope="col">Pago</th>
                    <th scope="col">Saldo</th>
                    <th scope="col">Vencimento</th>
                    <th scope="col">Status</th>
                    <th scope="col">Anexo</th>
                    <th scope="col"><span className="sr-only">Ações</span></th>
                  </tr>
                </thead>
                <tbody>
                  {lancamentosOrdenados.map((item) => {
                    const chave = "pagar-" + item.id;
                    const expandido = expandidos.has(chave);
                    return (
                    <Fragment key={item.id}>
                    <tr>
                      <td data-label="">
                        <button type="button" className="gestao-custos-expandir" onClick={() => alternarExpandido(chave)} aria-expanded={expandido} aria-label={(expandido ? "Ocultar" : "Ver") + " histórico de pagamentos"}>
                          {expandido ? "▾" : "▸"}
                        </button>
                      </td>
                      <td data-label="Descrição" title={item.numero_nf ? "NF " + item.numero_nf : ""}>
                        {item.descricao}
                        {item.recorrente && <span className="gestao-custos-badge-recorrente" title={"Recorrente — " + (item.frequencia_recorrencia === "anual" ? "anual" : "mensal")}>↻</span>}
                        {item.observacao && <span className="gestao-custos-descricao-obs"> · {item.observacao}</span>}
                      </td>
                      <td data-label="Fornecedor">{item.fornecedor || "—"}</td>
                      <td data-label="Categoria">{item.categoria}</td>
                      <td data-label="Valor total" className="gestao-custos-valor">{formatarMoeda(valorLancamento(item))}</td>
                      <td data-label="Pago" className="gestao-custos-valor">{formatarMoeda(item.valor_pago || 0)}</td>
                      <td data-label="Saldo" className="gestao-custos-valor">{formatarMoeda(item.saldo ?? valorLancamento(item))}</td>
                      <td data-label="Vencimento">{formatarData(item.data_vencimento)}</td>
                      <td data-label="Status">
                        <span className={"gestao-custos-status gestao-custos-status-" + item.status_pagamento}>{rotuloStatusPagamento(item.status_pagamento)}</span>
                      </td>
                      <td data-label="Anexo">
                        {item.anexo_url ? <a href={item.anexo_url} target="_blank" rel="noreferrer">📎 Ver</a> : "—"}
                      </td>
                      <td data-label="Ações" className="gestao-custos-acao-celula gestao-custos-acoes-multiplas">
                        {item.status_pagamento !== "pago" && (
                          <button type="button" className="gestao-custos-remover" onClick={() => abrirPagamento(item, "pagar")} disabled={idEmProcessamento === item.id}>Registrar pagamento</button>
                        )}
                        <button type="button" className="gestao-custos-remover" onClick={() => abrirEdicao(item)} disabled={idEmProcessamento === item.id}>Editar</button>
                        <button type="button" className="gestao-custos-remover" onClick={() => removerLancamento(item.id)} disabled={idEmProcessamento === item.id} aria-label={"Remover " + item.descricao}>Remover</button>
                      </td>
                    </tr>
                    {expandido && (
                      <tr className="gestao-custos-linha-expandida">
                        <td></td>
                        <td colSpan={10}>
                          <HistoricoPagamentos pagamentos={item.pagamentos || []} tipoRotulo="pagamento" onRemover={(pagamentoId) => removerPagamentoRegistrado("pagar", pagamentoId)} removendoId={removendoPagamentoId} />
                        </td>
                      </tr>
                    )}
                    </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      {!carregando && lancamentos.length > 0 && (
        <section className="gestao-custos-cartao">
          <h3 className="gestao-custos-grafico-titulo">Orçado x realizado — mês atual ({rotuloMesCurto(mesAtualISO())})</h3>
          <ul className="gestao-custos-orcamento-lista">
            {CATEGORIAS_CUSTO_EMPRESA.map((cat) => {
              const orcamentoCategoria = orcamentos[cat] || 0;
              const realizado = totalPorCategoriaMesAtual.get(cat) || 0;
              const progresso = orcamentoCategoria > 0 ? Math.min(100, (realizado / orcamentoCategoria) * 100) : (realizado > 0 ? 100 : 0);
              const estourou = orcamentoCategoria > 0 && realizado > orcamentoCategoria;
              return (
                <li key={cat} className="gestao-custos-orcamento-linha">
                  <div className="gestao-custos-orcamento-cabecalho">
                    <span className="gestao-custos-orcamento-categoria">{cat}</span>
                    <span className="gestao-custos-orcamento-valores">
                      {formatarMoeda(realizado)}{orcamentoCategoria > 0 ? " de " + formatarMoeda(orcamentoCategoria) : ""}
                    </span>
                  </div>
                  <div className="gestao-custos-orcamento-barra-fundo">
                    <div className={"gestao-custos-orcamento-barra" + (estourou ? " estourou" : "")} style={{ width: progresso + "%" }} />
                  </div>
                  <label className="gestao-custos-orcamento-campo">
                    Teto mensal
                    <div className="gestao-custos-valor-campo">
                      <span>R$</span>
                      <input
                        key={cat + "-" + orcamentoCategoria}
                        type="number"
                        defaultValue={orcamentoCategoria || ""}
                        placeholder="0,00"
                        min="0"
                        step="0.01"
                        onBlur={(evento) => salvarOrcamentoCategoria(cat, evento.target.value)}
                        disabled={salvandoOrcamentoCategoria === cat}
                      />
                    </div>
                  </label>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {!carregando && lancamentos.length > 0 && (
        <section className="gestao-custos-cartao">
          <h3 className="gestao-custos-grafico-titulo">Evolução mensal</h3>
          <GraficoBarrasEvolucaoMensal dados={totalPorMes} />

          <div className="gestao-custos-faturamento">
            <label className="gestao-custos-campo">
              Faturamento deste mês ({rotuloMesCurto(mesAtualISO())})
              <div className="gestao-custos-valor-campo">
                <span>R$</span>
                <input type="number" value={faturamentoMesAtualTexto} onChange={(evento) => setFaturamentoMesAtualTexto(evento.target.value)} placeholder="0,00" min="0" step="0.01" />
              </div>
            </label>
            <button type="button" className="gestao-custos-linha-acao" onClick={salvarFaturamentoMesAtual} disabled={salvandoFaturamento}>
              {salvandoFaturamento ? "Salvando..." : "Salvar faturamento"}
            </button>
            <p className="gestao-custos-faturamento-indicador">
              {faturamentoMesAtualValor > 0
                ? "Despesas gerais sobre o faturamento deste mês: " + new Intl.NumberFormat("pt-BR", { style: "percent", minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(totalMesAtual / faturamentoMesAtualValor)
                : "Informe o faturamento do mês para calcular quanto as despesas gerais representam dele."}
            </p>
          </div>
        </section>
      )}
      </>
      ) : subAba === "receber" ? (
      <>
      <section className="gestao-custos-resumo gestao-custos-resumo-empresa">
        <div className="gestao-custos-resumo-card">
          <span className="gestao-custos-resumo-rotulo">Total a receber</span>
          <strong>{formatarMoeda(totalReceber)}</strong>
          <span className="gestao-custos-resumo-detalhe">Pagamentos que entram para a empresa — ligados a contrato ou avulsos</span>
        </div>
        <div className="gestao-custos-resumo-card">
          <span className="gestao-custos-resumo-rotulo">Contas</span>
          <strong>{contasReceber.length}</strong>
        </div>
        <div className="gestao-custos-resumo-card">
          <span className="gestao-custos-resumo-rotulo">Em aberto</span>
          <strong>{contagemStatusReceber.pendente + contagemStatusReceber.atrasado + contagemStatusReceber.parcial}</strong>
          <span className="gestao-custos-resumo-detalhe">
            {contagemStatusReceber.atrasado > 0 ? contagemStatusReceber.atrasado + " atrasada" + (contagemStatusReceber.atrasado === 1 ? "" : "s") + " · " : ""}
            {contagemStatusReceber.parcial > 0 ? contagemStatusReceber.parcial + " parcial" + (contagemStatusReceber.parcial === 1 ? "" : "is") + " · " : ""}
            {contagemStatusReceber.pendente} pendente{contagemStatusReceber.pendente === 1 ? "" : "s"}
          </span>
        </div>
      </section>

      <section className="gestao-custos-cartao">
        <h2 className="gestao-custos-form-titulo">Nova conta a receber</h2>
        <form className="gestao-custos-formulario" onSubmit={adicionarContaReceber}>
          <label className="gestao-custos-campo gestao-custos-campo-descricao">
            Descrição
            <input type="text" value={descricaoReceber} onChange={(evento) => setDescricaoReceber(evento.target.value)} placeholder="Ex.: Medição 05 do contrato 1452" maxLength={160} required />
          </label>
          <label className="gestao-custos-campo">
            Categoria
            <select value={categoriaReceber} onChange={(evento) => setCategoriaReceber(evento.target.value)} required>
              <option value="">Selecione</option>
              {CATEGORIAS_CONTA_RECEBER.map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
          </label>
          <label className="gestao-custos-campo">
            Contrato (opcional)
            <select value={contratoReceberId} onChange={(evento) => alterarContratoReceber(evento.target.value)}>
              <option value="">Avulsa (sem contrato)</option>
              {contratosDisponiveis.map((contrato) => (
                <option key={contrato.id} value={contrato.id}>Contrato {contrato.numero} — {contrato.nome}</option>
              ))}
            </select>
          </label>
          <label className="gestao-custos-campo">
            Cliente
            <input type="text" value={clienteReceber} onChange={(evento) => setClienteReceber(evento.target.value)} placeholder="Opcional" maxLength={120} />
          </label>
          <label className="gestao-custos-campo">
            Valor
            <div className="gestao-custos-valor-campo">
              <span>R$</span>
              <input type="number" value={valorReceber} onChange={(evento) => setValorReceber(evento.target.value)} placeholder="0,00" min="0.01" step="0.01" required />
            </div>
          </label>
          <label className="gestao-custos-campo">
            Data
            <input type="date" value={dataReceber} onChange={(evento) => setDataReceber(evento.target.value)} required />
          </label>
          <label className="gestao-custos-campo">
            Vencimento
            <input type="date" value={vencimentoReceber} onChange={(evento) => setVencimentoReceber(evento.target.value)} placeholder={dataReceber} />
          </label>
          <label className="gestao-custos-campo gestao-custos-campo-descricao">
            Observação
            <input type="text" value={observacaoReceber} onChange={(evento) => setObservacaoReceber(evento.target.value)} placeholder="Opcional" maxLength={160} />
          </label>
          <button type="submit" className="gestao-custos-adicionar" disabled={salvandoReceber || carregando || Boolean(idEmProcessamento)}>
            {salvandoReceber ? "Salvando..." : "+ Lançar"}
          </button>
        </form>
        {erroFormularioReceber && <p className="gestao-custos-erro" role="alert">{erroFormularioReceber}</p>}
        {erroCarregamento && <p className="gestao-custos-erro" role="alert">{erroCarregamento}</p>}
      </section>

      <section className="gestao-custos-cartao">
        {carregando ? (
          <div className="gestao-custos-vazio">Carregando as contas a receber da planilha no Google Drive...</div>
        ) : contasReceber.length === 0 ? (
          <div className="gestao-custos-vazio">Nenhuma conta a receber lançada ainda.</div>
        ) : (
          <div className="gestao-custos-tabela-wrap">
            <table className="gestao-custos-tabela gestao-custos-tabela-empresa">
              <thead>
                <tr>
                  <th scope="col"><span className="sr-only">Expandir</span></th>
                  <th scope="col">Descrição</th>
                  <th scope="col">Cliente/Contrato</th>
                  <th scope="col">Categoria</th>
                  <th scope="col">Valor total</th>
                  <th scope="col">Recebido</th>
                  <th scope="col">Saldo</th>
                  <th scope="col">Vencimento</th>
                  <th scope="col">Status</th>
                  <th scope="col"><span className="sr-only">Ações</span></th>
                </tr>
              </thead>
              <tbody>
                {contasReceberOrdenadas.map((item) => {
                  const chave = "receber-" + item.id;
                  const expandido = expandidos.has(chave);
                  return (
                  <Fragment key={item.id}>
                  <tr>
                    <td data-label="">
                      <button type="button" className="gestao-custos-expandir" onClick={() => alternarExpandido(chave)} aria-expanded={expandido} aria-label={(expandido ? "Ocultar" : "Ver") + " histórico de recebimentos"}>
                        {expandido ? "▾" : "▸"}
                      </button>
                    </td>
                    <td data-label="Descrição">
                      {item.descricao}
                      {item.observacao && <span className="gestao-custos-descricao-obs"> · {item.observacao}</span>}
                    </td>
                    <td data-label="Cliente/Contrato">
                      {item.contrato_numero ? "Contrato " + item.contrato_numero + (item.contrato_nome ? " — " + item.contrato_nome : "") : (item.cliente || "Avulsa")}
                    </td>
                    <td data-label="Categoria">{item.categoria}</td>
                    <td data-label="Valor total" className="gestao-custos-valor">{formatarMoeda(item.valor_total ?? item.valor)}</td>
                    <td data-label="Recebido" className="gestao-custos-valor">{formatarMoeda(item.valor_recebido || 0)}</td>
                    <td data-label="Saldo" className="gestao-custos-valor">{formatarMoeda(item.saldo ?? item.valor)}</td>
                    <td data-label="Vencimento">{formatarData(item.data_vencimento)}</td>
                    <td data-label="Status">
                      <span className={"gestao-custos-status gestao-custos-status-" + item.status_pagamento}>{rotuloStatusPagamento(item.status_pagamento)}</span>
                    </td>
                    <td data-label="Ações" className="gestao-custos-acao-celula gestao-custos-acoes-multiplas">
                      {item.status_pagamento !== "pago" && (
                        <button type="button" className="gestao-custos-remover" onClick={() => abrirPagamento(item, "receber")} disabled={idEmProcessamento === item.id}>Registrar recebimento</button>
                      )}
                      <button type="button" className="gestao-custos-remover" onClick={() => removerContaReceber(item.id)} disabled={idEmProcessamento === item.id} aria-label={"Remover " + item.descricao}>Remover</button>
                    </td>
                  </tr>
                  {expandido && (
                    <tr className="gestao-custos-linha-expandida">
                      <td></td>
                      <td colSpan={9}>
                        <HistoricoPagamentos pagamentos={item.pagamentos || []} tipoRotulo="recebimento" onRemover={(pagamentoId) => removerPagamentoRegistrado("receber", pagamentoId)} removendoId={removendoPagamentoId} />
                      </td>
                    </tr>
                  )}
                  </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
      </>
      ) : (
      <>
      <section className="gestao-custos-resumo gestao-custos-resumo-empresa">
        <div className="gestao-custos-resumo-card">
          <span className="gestao-custos-resumo-rotulo">NF-e recebidas neste mês ({rotuloMesCurto(mesAtualISO())})</span>
          <strong>{formatarMoeda(totalEntradaMensalMesAtual)}</strong>
          <span className="gestao-custos-resumo-detalhe">Só para não perder nenhuma nota de vista — ainda não é Contas a Pagar</span>
        </div>
        <div className="gestao-custos-resumo-card">
          <span className="gestao-custos-resumo-rotulo">Notas registradas</span>
          <strong>{entradasMensais.length}</strong>
        </div>
      </section>

      <section className="gestao-custos-cartao">
        <div className="gestao-custos-form-cabecalho">
          <h2 className="gestao-custos-form-titulo">Nova entrada do mês</h2>
          <label className="gestao-custos-xml-botao">
            {processandoXmlEntradaMensal ? "Lendo XML..." : "📄 Enviar XML da nota fiscal"}
            <input type="file" accept="application/xml,text/xml,.xml" onChange={selecionarXmlEntradaMensal} disabled={processandoXmlEntradaMensal || carregando || Boolean(idEmProcessamento)} hidden />
          </label>
        </div>
        <p className="gestao-custos-aviso-tempo">
          Registre aqui toda NF-e recebida no mês, mesmo que o boleto ainda não vença (ex.: parcelado em 30/60/90 dias) — é só um controle para nenhuma nota passar despercebida. Quando o boleto vencer, lance-o normalmente em "Contas a Pagar".
        </p>
        {erroXmlEntradaMensal && <p className="gestao-custos-erro" role="alert">{erroXmlEntradaMensal}</p>}
        <form className="gestao-custos-formulario" onSubmit={adicionarEntradaMensal}>
          <label className="gestao-custos-campo gestao-custos-campo-descricao">
            Descrição
            <input type="text" value={descricaoEntradaMensal} onChange={(evento) => setDescricaoEntradaMensal(evento.target.value)} placeholder="Ex.: NF-e de material elétrico" maxLength={160} required />
          </label>
          <label className="gestao-custos-campo">
            Fornecedor
            <input type="text" value={fornecedorEntradaMensal} onChange={(evento) => setFornecedorEntradaMensal(evento.target.value)} placeholder="Opcional" maxLength={120} list="gestao-custos-fornecedores" />
          </label>
          <label className="gestao-custos-campo">
            Nº NF
            <input type="text" value={numeroNfEntradaMensal} onChange={(evento) => setNumeroNfEntradaMensal(evento.target.value)} placeholder="Opcional" maxLength={40} />
          </label>
          <label className="gestao-custos-campo">
            Valor
            <div className="gestao-custos-valor-campo">
              <span>R$</span>
              <input type="number" value={valorEntradaMensal} onChange={(evento) => setValorEntradaMensal(evento.target.value)} placeholder="0,00" min="0.01" step="0.01" required />
            </div>
          </label>
          <label className="gestao-custos-campo">
            Data de emissão
            <input type="date" value={dataEntradaMensal} onChange={(evento) => setDataEntradaMensal(evento.target.value)} required />
          </label>
          <label className="gestao-custos-campo">
            Parcelas/vencimentos
            <input type="text" value={parcelasEntradaMensal} onChange={(evento) => setParcelasEntradaMensal(evento.target.value)} placeholder="Ex.: 3x 30/60/90 dias" maxLength={120} />
          </label>
          <label className="gestao-custos-campo gestao-custos-campo-descricao">
            Observação
            <input type="text" value={observacaoEntradaMensal} onChange={(evento) => setObservacaoEntradaMensal(evento.target.value)} placeholder="Opcional" maxLength={160} />
          </label>
          <button type="submit" className="gestao-custos-adicionar" disabled={salvandoEntradaMensal || carregando || Boolean(idEmProcessamento)}>
            {salvandoEntradaMensal ? "Salvando..." : "+ Registrar"}
          </button>
        </form>
        {avisoNfDuplicadaEntradaMensal && <p className="gestao-custos-aviso-nf" role="alert">{avisoNfDuplicadaEntradaMensal}</p>}
        {erroFormularioEntradaMensal && <p className="gestao-custos-erro" role="alert">{erroFormularioEntradaMensal}</p>}
        {erroCarregamento && <p className="gestao-custos-erro" role="alert">{erroCarregamento}</p>}
      </section>

      <section className="gestao-custos-cartao">
        {carregando ? (
          <div className="gestao-custos-vazio">Carregando as entradas do mês na planilha no Google Drive...</div>
        ) : entradasMensais.length === 0 ? (
          <div className="gestao-custos-vazio">Nenhuma entrada registrada ainda.</div>
        ) : (
          <div className="gestao-custos-tabela-wrap">
            <table className="gestao-custos-tabela gestao-custos-tabela-empresa">
              <thead>
                <tr>
                  <th scope="col">Descrição</th>
                  <th scope="col">Fornecedor</th>
                  <th scope="col">Nº NF</th>
                  <th scope="col">Valor</th>
                  <th scope="col">Emissão</th>
                  <th scope="col">Parcelas/Vencimentos</th>
                  <th scope="col"><span className="sr-only">Ações</span></th>
                </tr>
              </thead>
              <tbody>
                {entradasMensaisOrdenadas.map((item) => (
                  <tr key={item.id}>
                    <td data-label="Descrição">
                      {item.descricao}
                      {item.observacao && <span className="gestao-custos-descricao-obs"> · {item.observacao}</span>}
                    </td>
                    <td data-label="Fornecedor">{item.fornecedor || "—"}</td>
                    <td data-label="Nº NF">{item.numero_nf || "—"}</td>
                    <td data-label="Valor" className="gestao-custos-valor">{formatarMoeda(item.valor)}</td>
                    <td data-label="Emissão">{formatarData(item.data)}</td>
                    <td data-label="Parcelas/Vencimentos">{item.parcelas || "—"}</td>
                    <td data-label="Ações" className="gestao-custos-acao-celula">
                      <button type="button" className="gestao-custos-remover" onClick={() => removerEntradaMensal(item.id)} disabled={idEmProcessamento === item.id} aria-label={"Remover " + item.descricao}>Remover</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      </>
      )}

      {pagamentoAlvo && (
        <RegistrarPagamentoModal
          conta={pagamentoAlvo.conta}
          tipoRotulo={pagamentoAlvo.tipo === "pagar" ? "pagamento" : "recebimento"}
          valor={pagamentoValor}
          data={pagamentoData}
          observacao={pagamentoObservacao}
          onAlterarValor={setPagamentoValor}
          onAlterarData={setPagamentoData}
          onAlterarObservacao={setPagamentoObservacao}
          onCancelar={fecharPagamento}
          onConfirmar={confirmarPagamento}
          salvando={salvandoPagamento}
          erro={erroPagamento}
        />
      )}

      {revisaoEmpresaAberta && (
        <RevisaoCustoEmpresaXml
          nota={notaExtraidaEmpresa}
          itens={itensRevisaoEmpresa}
          onAlterarItem={alterarItemRevisaoEmpresa}
          onRemoverItem={removerItemRevisaoEmpresa}
          onCancelar={fecharRevisaoEmpresa}
          onConfirmar={confirmarImportacaoXmlEmpresa}
          salvando={salvandoRevisaoEmpresa}
          progresso={progressoRevisaoEmpresa}
          erro={erroRevisaoEmpresa}
        />
      )}

      {revisaoRecorrenciaAberta && (
        <RevisaoRecorrenciasEmpresa
          itens={itensRecorrenciaRevisao}
          onAlterarItem={alterarItemRecorrencia}
          onRemoverItem={removerItemRecorrencia}
          onCancelar={fecharRevisaoRecorrencias}
          onConfirmar={confirmarGeracaoRecorrencias}
          salvando={salvandoRecorrencia}
          progresso={progressoRecorrencia}
          erro={erroRecorrencia}
        />
      )}

      {editando && (
        <EdicaoLancamentoEmpresa
          campos={edicaoCampos}
          onAlterarCampo={alterarCampoEdicao}
          onAnexar={selecionarAnexoEdicao}
          processandoAnexo={processandoAnexoEdicao}
          onCancelar={fecharEdicao}
          onSalvar={salvarEdicao}
          salvando={salvandoEdicao}
          erro={erroEdicao}
        />
      )}
    </div>
  );
}
