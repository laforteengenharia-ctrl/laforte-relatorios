import { useEffect, useMemo, useState } from "react";

import { supabase } from "../../services/supabase";
import { obterTokenDrive } from "../../services/driveAuth";
import { fetchComRetentativa } from "../../utils/fetchComRetentativa";
import { GOOGLE_DRIVE_SCRIPT_URL } from "../../config/googleDriveScript";

// =====================================================
// FORMATAÇÃO (duplicado de Orcamentos.jsx de propósito — mesmo padrão já
// usado no resto do projeto, ex.: CATEGORIAS_CUSTO repetida em vários
// arquivos em vez de importada de um módulo compartilhado)
// =====================================================

function formatarMoeda(valor) {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(Number(valor) || 0);
}

function formatarNumero(valor, casas = 2) {
  return new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 0, maximumFractionDigits: casas }).format(Number(valor) || 0);
}

function formatarPercentual(valor, casas = 2) {
  return new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 0, maximumFractionDigits: casas }).format(Number(valor) || 0) + "%";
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

function normalizarChaveItem(descricao) {
  return String(descricao || "").trim().toLowerCase().replace(/\s+/g, " ");
}

const DIAS_UTEIS_PADRAO_MES = 22;

// =====================================================
// CATÁLOGO DE PREÇOS (mesmo histórico de lançamentos usado em Orçamentos,
// recarregado aqui porque é outra tela — mesmo padrão de duplicação)
// =====================================================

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
  return Array.from(mapa.values()).sort((a, b) => a.descricao.localeCompare(b.descricao, "pt-BR", { sensitivity: "base" }));
}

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

  if (tarefas.length === 0) return { catalogo: [], falhas: [] };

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
// MÃO DE OBRA (funcionários + empreiteiros cadastrados em Configurações) —
// cada um ganha uma "diária sugerida", editável na hora de montar a
// simulação, pra não ter que decorar/calcular na mão.
// =====================================================

function valorDiarioSugeridoFuncionario(funcionario) {
  const base = Number(funcionario.custo_empresa) || Number(funcionario.salario) || 0;
  return base > 0 ? Math.round((base / DIAS_UTEIS_PADRAO_MES) * 100) / 100 : 0;
}

function valorDiarioSugeridoEmpreiteiro(empreiteiro) {
  if (Number(empreiteiro.valor_diarista) > 0) return Number(empreiteiro.valor_diarista);
  if (Number(empreiteiro.salario) > 0) return Math.round((Number(empreiteiro.salario) / DIAS_UTEIS_PADRAO_MES) * 100) / 100;
  if (Number(empreiteiro.valor_quinzena) > 0) return Math.round((Number(empreiteiro.valor_quinzena) / 11) * 100) / 100;
  return 0;
}

async function buscarPessoalDisponivel() {
  const [respostaFuncionarios, respostaEmpreiteiros] = await Promise.all([
    supabase.from("funcionarios").select("id,nome,funcao,salario,custo_empresa,ativo").eq("ativo", true),
    supabase.from("empreiteiros").select("id,nome,funcao,salario,valor_diarista,valor_quinzena,ativo").eq("ativo", true),
  ]);
  if (respostaFuncionarios.error) throw respostaFuncionarios.error;
  if (respostaEmpreiteiros.error) throw respostaEmpreiteiros.error;

  const funcionarios = (respostaFuncionarios.data || []).map((funcionario) => ({
    chave: "funcionario-" + funcionario.id,
    nome: funcionario.nome,
    funcao: funcionario.funcao || "",
    tipoPessoal: "Funcionário",
    valorDiarioSugerido: valorDiarioSugeridoFuncionario(funcionario),
  }));
  const empreiteiros = (respostaEmpreiteiros.data || []).map((empreiteiro) => ({
    chave: "empreiteiro-" + empreiteiro.id,
    nome: empreiteiro.nome,
    funcao: empreiteiro.funcao || "",
    tipoPessoal: "Empreiteiro",
    valorDiarioSugerido: valorDiarioSugeridoEmpreiteiro(empreiteiro),
  }));

  return [...funcionarios, ...empreiteiros].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR", { sensitivity: "base" }));
}

// =====================================================
// FORMAÇÃO DE PREÇO — impostos incidem sobre o PREÇO DE VENDA (não sobre o
// custo), então o preço precisa "embutir" os impostos pra sobrar exatamente
// o lucro pedido: Preço = (Custo + Lucro desejado) ÷ (1 − soma dos %).
// =====================================================

function calcularFormacaoDePreco(custoTotal, lucroDesejado, somaPercentuais) {
  const fracaoImpostos = somaPercentuais / 100;
  if (fracaoImpostos >= 1) {
    return { valido: false, precoVenda: 0, valorImpostos: 0 };
  }
  const precoVenda = (custoTotal + lucroDesejado) / (1 - fracaoImpostos);
  const valorImpostos = precoVenda - custoTotal - lucroDesejado;
  return { valido: true, precoVenda, valorImpostos };
}

// =====================================================
// COMPONENTE
// =====================================================

export default function Simulacoes() {
  // ------------------- LISTA DE SIMULAÇÕES SALVAS -------------------
  const [simulacoes, setSimulacoes] = useState([]);
  const [carregandoSimulacoes, setCarregandoSimulacoes] = useState(true);
  const [erroSimulacoes, setErroSimulacoes] = useState("");
  const [removendoSimulacaoId, setRemovendoSimulacaoId] = useState(null);

  // ------------------- SIMULAÇÃO ABERTA (nova ou em edição) -------------------
  const [simulacaoAberta, setSimulacaoAberta] = useState(null);
  const [itensSimulacao, setItensSimulacao] = useState([]);
  const [impostosSimulacao, setImpostosSimulacao] = useState([]);
  const [carregandoItensSimulacao, setCarregandoItensSimulacao] = useState(false);
  const [salvandoSimulacao, setSalvandoSimulacao] = useState(false);
  const [erroSalvarSimulacao, setErroSalvarSimulacao] = useState("");

  // ------------------- CATÁLOGO DE PRODUTOS/SERVIÇOS -------------------
  const [catalogo, setCatalogo] = useState([]);
  const [carregandoCatalogo, setCarregandoCatalogo] = useState(false);
  const [erroCatalogo, setErroCatalogo] = useState("");

  // ------------------- MÃO DE OBRA DISPONÍVEL (Configurações) -------------------
  const [pessoalDisponivel, setPessoalDisponivel] = useState([]);
  const [carregandoPessoal, setCarregandoPessoal] = useState(false);
  const [erroPessoal, setErroPessoal] = useState("");

  // ------------------- FORMULÁRIO: ADICIONAR MÃO DE OBRA -------------------
  const [pessoaSelecionada, setPessoaSelecionada] = useState("");
  const [diasPessoa, setDiasPessoa] = useState("1");
  const [valorDiarioPessoa, setValorDiarioPessoa] = useState("");
  const [erroPessoaFormulario, setErroPessoaFormulario] = useState("");

  // ------------------- FORMULÁRIO: ADICIONAR PRODUTO/SERVIÇO -------------------
  const [descricaoProduto, setDescricaoProduto] = useState("");
  const [unidadeProduto, setUnidadeProduto] = useState("un");
  const [quantidadeProduto, setQuantidadeProduto] = useState("1");
  const [valorUnitarioProduto, setValorUnitarioProduto] = useState("");
  const [erroProdutoFormulario, setErroProdutoFormulario] = useState("");

  const [editandoItemChave, setEditandoItemChave] = useState(null);
  const [edicaoItemForm, setEdicaoItemForm] = useState(null);

  // =====================================================
  // CARREGAR LISTA DE SIMULAÇÕES SALVAS
  // =====================================================

  async function carregarSimulacoes() {
    setCarregandoSimulacoes(true);
    setErroSimulacoes("");
    const [respostaSimulacoes, respostaItens, respostaImpostos] = await Promise.all([
      supabase.from("simulacoes").select("id,nome,observacao,lucro_desejado,updated_at").order("updated_at", { ascending: false }),
      supabase.from("simulacao_itens").select("simulacao_id,quantidade,valor_unitario"),
      supabase.from("simulacao_impostos").select("simulacao_id,percentual"),
    ]);

    if (respostaSimulacoes.error) {
      console.error("Erro ao carregar simulações:", respostaSimulacoes.error);
      setErroSimulacoes("Não foi possível carregar a lista de simulações.");
      setSimulacoes([]);
      setCarregandoSimulacoes(false);
      return;
    }

    const custoPorSimulacao = new Map();
    (respostaItens.data || []).forEach((item) => {
      custoPorSimulacao.set(
        item.simulacao_id,
        (custoPorSimulacao.get(item.simulacao_id) || 0) + Number(item.quantidade) * Number(item.valor_unitario)
      );
    });
    const percentualPorSimulacao = new Map();
    (respostaImpostos.data || []).forEach((imposto) => {
      percentualPorSimulacao.set(imposto.simulacao_id, (percentualPorSimulacao.get(imposto.simulacao_id) || 0) + Number(imposto.percentual));
    });

    setSimulacoes(
      (respostaSimulacoes.data || []).map((simulacao) => {
        const custoTotal = custoPorSimulacao.get(simulacao.id) || 0;
        const somaPercentuais = percentualPorSimulacao.get(simulacao.id) || 0;
        const { valido, precoVenda } = calcularFormacaoDePreco(custoTotal, Number(simulacao.lucro_desejado) || 0, somaPercentuais);
        return { ...simulacao, custoTotal, somaPercentuais, precoVenda: valido ? precoVenda : null };
      })
    );
    setCarregandoSimulacoes(false);
  }

  useEffect(() => {
    // Carrega as simulações ao abrir a tela.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    carregarSimulacoes();
  }, []);

  // =====================================================
  // CARREGAR CATÁLOGO E MÃO DE OBRA DISPONÍVEL
  // =====================================================

  async function carregarCatalogo() {
    setCarregandoCatalogo(true);
    setErroCatalogo("");
    try {
      const resultado = await buscarCatalogoDePrecos();
      setCatalogo(resultado.catalogo);
      if (resultado.falhas.length > 0) {
        setErroCatalogo(
          "Catálogo carregado, mas " + resultado.falhas.length + " frente(s) não responderam: " +
          resultado.falhas.map(({ frente }) => frente.nome).join(", ") + "."
        );
      }
    } catch (erro) {
      console.error("Erro ao carregar catálogo de preços:", erro);
      setErroCatalogo("Não foi possível carregar o catálogo de produtos/serviços. " + (erro.message || ""));
    } finally {
      setCarregandoCatalogo(false);
    }
  }

  async function carregarPessoal() {
    setCarregandoPessoal(true);
    setErroPessoal("");
    try {
      setPessoalDisponivel(await buscarPessoalDisponivel());
    } catch (erro) {
      console.error("Erro ao carregar funcionários/empreiteiros:", erro);
      setErroPessoal("Não foi possível carregar funcionários/empreiteiros cadastrados. " + (erro.message || ""));
    } finally {
      setCarregandoPessoal(false);
    }
  }

  useEffect(() => {
    // Carrega o catálogo de preços e o pessoal disponível ao abrir a tela.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    carregarCatalogo();
    carregarPessoal();
  }, []);

  // =====================================================
  // ABRIR / FECHAR UMA SIMULAÇÃO
  // =====================================================

  function resetarFormularios() {
    setPessoaSelecionada("");
    setDiasPessoa("1");
    setValorDiarioPessoa("");
    setErroPessoaFormulario("");
    setDescricaoProduto("");
    setUnidadeProduto("un");
    setQuantidadeProduto("1");
    setValorUnitarioProduto("");
    setErroProdutoFormulario("");
  }

  function iniciarNovaSimulacao() {
    setSimulacaoAberta({ id: null, nome: "", observacao: "", lucroDesejado: "" });
    setItensSimulacao([]);
    setImpostosSimulacao([]);
    setErroSalvarSimulacao("");
    resetarFormularios();
  }

  async function abrirSimulacao(simulacao) {
    setSimulacaoAberta({
      id: simulacao.id,
      nome: simulacao.nome,
      observacao: simulacao.observacao || "",
      lucroDesejado: String(simulacao.lucro_desejado ?? ""),
    });
    setErroSalvarSimulacao("");
    resetarFormularios();
    setCarregandoItensSimulacao(true);

    const [respostaItens, respostaImpostos] = await Promise.all([
      supabase
        .from("simulacao_itens")
        .select("id, simulacao_id, tipo, ordem, descricao, unidade, quantidade, valor_unitario, created_at")
        .eq("simulacao_id", simulacao.id)
        .order("ordem", { ascending: true }),
      supabase
        .from("simulacao_impostos")
        .select("id, simulacao_id, ordem, nome, percentual, created_at")
        .eq("simulacao_id", simulacao.id)
        .order("ordem", { ascending: true }),
    ]);

    if (respostaItens.error) {
      console.error("Erro ao carregar itens da simulação:", respostaItens.error);
      setItensSimulacao([]);
    } else {
      setItensSimulacao(
        (respostaItens.data || []).map((item) => ({
          chaveLocal: gerarIdLocal(),
          tipo: item.tipo === "funcionario" ? "funcionario" : "produto",
          descricao: item.descricao,
          unidade: item.unidade || "",
          quantidade: Number(item.quantidade) || 0,
          valor_unitario: Number(item.valor_unitario) || 0,
        }))
      );
    }

    if (respostaImpostos.error) {
      console.error("Erro ao carregar impostos da simulação:", respostaImpostos.error);
      setImpostosSimulacao([]);
    } else {
      setImpostosSimulacao(
        (respostaImpostos.data || []).map((imposto) => ({
          chaveLocal: gerarIdLocal(),
          nome: imposto.nome,
          percentual: Number(imposto.percentual) || 0,
        }))
      );
    }

    setCarregandoItensSimulacao(false);
  }

  function fecharSimulacao() {
    setSimulacaoAberta(null);
    setItensSimulacao([]);
    setImpostosSimulacao([]);
  }

  // =====================================================
  // MÃO DE OBRA — selecionar da lista (Configurações) ou digitar avulso
  // =====================================================

  function alterarPessoaSelecionada(chave) {
    setPessoaSelecionada(chave);
    const pessoa = pessoalDisponivel.find((item) => item.chave === chave);
    if (pessoa) setValorDiarioPessoa(String(pessoa.valorDiarioSugerido || ""));
  }

  function adicionarPessoaNaSimulacao(evento) {
    evento.preventDefault();
    setErroPessoaFormulario("");

    const pessoa = pessoalDisponivel.find((item) => item.chave === pessoaSelecionada);
    const descricao = pessoa ? pessoa.nome + (pessoa.funcao ? " (" + pessoa.funcao + ")" : "") + " — " + pessoa.tipoPessoal : "";
    const dias = Number(diasPessoa);
    const valorDiario = Number(valorDiarioPessoa);

    if (!descricao || !(dias > 0) || !(valorDiario >= 0) || !Number.isFinite(valorDiario)) {
      setErroPessoaFormulario("Escolha uma pessoa, os dias e o valor da diária.");
      return;
    }

    setItensSimulacao((atual) => [
      ...atual,
      { chaveLocal: gerarIdLocal(), tipo: "funcionario", descricao, unidade: "dia", quantidade: dias, valor_unitario: valorDiario },
    ]);
    setPessoaSelecionada("");
    setDiasPessoa("1");
    setValorDiarioPessoa("");
  }

  // =====================================================
  // PRODUTOS/SERVIÇOS — do catálogo ou digitado manualmente
  // =====================================================

  function alterarDescricaoProduto(valor) {
    setDescricaoProduto(valor);
    const chave = normalizarChaveItem(valor);
    const encontrado = catalogo.find((item) => normalizarChaveItem(item.descricao) === chave);
    if (encontrado) {
      setUnidadeProduto(encontrado.unidade || "un");
      setValorUnitarioProduto(String(encontrado.valor_unitario || ""));
    }
  }

  function adicionarProdutoNaSimulacao(evento) {
    evento.preventDefault();
    setErroProdutoFormulario("");

    const descricao = descricaoProduto.trim();
    const quantidade = Number(quantidadeProduto);
    const valorUnitario = Number(valorUnitarioProduto);

    if (!descricao || !(quantidade > 0) || !(valorUnitario >= 0) || !Number.isFinite(valorUnitario)) {
      setErroProdutoFormulario("Preencha a descrição, a quantidade e o valor unitário.");
      return;
    }

    setItensSimulacao((atual) => [
      ...atual,
      { chaveLocal: gerarIdLocal(), tipo: "produto", descricao, unidade: unidadeProduto.trim() || "un", quantidade, valor_unitario: valorUnitario },
    ]);
    setDescricaoProduto("");
    setUnidadeProduto("un");
    setQuantidadeProduto("1");
    setValorUnitarioProduto("");
  }

  // =====================================================
  // EDITAR / REMOVER ITEM (mão de obra ou produto/serviço)
  // =====================================================

  function iniciarEdicaoItem(item) {
    setEditandoItemChave(item.chaveLocal);
    setEdicaoItemForm({
      descricao: item.descricao,
      unidade: item.unidade || "",
      quantidade: String(item.quantidade ?? ""),
      valor_unitario: String(item.valor_unitario ?? ""),
    });
  }

  function cancelarEdicaoItem() {
    setEditandoItemChave(null);
    setEdicaoItemForm(null);
  }

  function salvarEdicaoItem(chaveLocal) {
    const descricao = edicaoItemForm.descricao.trim();
    const quantidade = Number(edicaoItemForm.quantidade);
    const valorUnitario = Number(edicaoItemForm.valor_unitario);
    if (!descricao || !(quantidade > 0) || !(valorUnitario >= 0) || !Number.isFinite(valorUnitario)) {
      alert("Preencha a descrição, a quantidade e o valor unitário.");
      return;
    }
    setItensSimulacao((atual) =>
      atual.map((item) =>
        item.chaveLocal === chaveLocal
          ? { ...item, descricao, unidade: edicaoItemForm.unidade.trim() || "un", quantidade, valor_unitario: valorUnitario }
          : item
      )
    );
    cancelarEdicaoItem();
  }

  function removerItem(chaveLocal) {
    setItensSimulacao((atual) => atual.filter((item) => item.chaveLocal !== chaveLocal));
  }

  // =====================================================
  // IMPOSTOS/TRIBUTOS (lista livre de nome + percentual)
  // =====================================================

  function adicionarImposto() {
    setImpostosSimulacao((atual) => [...atual, { chaveLocal: gerarIdLocal(), nome: "", percentual: 0 }]);
  }

  function alterarImposto(chaveLocal, alteracoes) {
    setImpostosSimulacao((atual) => atual.map((imposto) => (imposto.chaveLocal === chaveLocal ? { ...imposto, ...alteracoes } : imposto)));
  }

  function removerImposto(chaveLocal) {
    setImpostosSimulacao((atual) => atual.filter((imposto) => imposto.chaveLocal !== chaveLocal));
  }

  // =====================================================
  // CÁLCULOS DERIVADOS
  // =====================================================

  const itensMaoDeObra = useMemo(() => itensSimulacao.filter((item) => item.tipo === "funcionario"), [itensSimulacao]);
  const itensProdutos = useMemo(() => itensSimulacao.filter((item) => item.tipo !== "funcionario"), [itensSimulacao]);

  const custoMaoDeObra = useMemo(() => itensMaoDeObra.reduce((soma, item) => soma + item.quantidade * item.valor_unitario, 0), [itensMaoDeObra]);
  const custoProdutos = useMemo(() => itensProdutos.reduce((soma, item) => soma + item.quantidade * item.valor_unitario, 0), [itensProdutos]);
  const custoTotalSimulacao = custoMaoDeObra + custoProdutos;

  const somaPercentuaisImpostos = useMemo(() => impostosSimulacao.reduce((soma, imposto) => soma + (Number(imposto.percentual) || 0), 0), [impostosSimulacao]);
  const lucroDesejadoNumero = Number(simulacaoAberta?.lucroDesejado) || 0;

  const resultadoFormacaoPreco = useMemo(
    () => calcularFormacaoDePreco(custoTotalSimulacao, lucroDesejadoNumero, somaPercentuaisImpostos),
    [custoTotalSimulacao, lucroDesejadoNumero, somaPercentuaisImpostos]
  );

  // =====================================================
  // SALVAR / EXCLUIR UMA SIMULAÇÃO
  // =====================================================

  async function salvarSimulacao() {
    const nome = (simulacaoAberta?.nome || "").trim();
    if (!nome) {
      setErroSalvarSimulacao("Dê um nome para a simulação.");
      return;
    }
    if (itensSimulacao.length === 0) {
      setErroSalvarSimulacao("Adicione ao menos um item (mão de obra ou produto/serviço).");
      return;
    }
    if (somaPercentuaisImpostos >= 100) {
      setErroSalvarSimulacao("A soma dos percentuais de impostos não pode chegar a 100% — o preço ficaria infinito.");
      return;
    }
    const impostosComNomeVazio = impostosSimulacao.some((imposto) => !imposto.nome.trim());
    if (impostosComNomeVazio) {
      setErroSalvarSimulacao("Dê um nome para cada imposto/tributo adicionado (ex.: INSS, ISS).");
      return;
    }

    setSalvandoSimulacao(true);
    setErroSalvarSimulacao("");
    try {
      let simulacaoId = simulacaoAberta.id;
      const observacao = simulacaoAberta.observacao?.trim() || null;

      if (simulacaoId) {
        const { error } = await supabase
          .from("simulacoes")
          .update({ nome, observacao, lucro_desejado: lucroDesejadoNumero, updated_at: new Date().toISOString() })
          .eq("id", simulacaoId);
        if (error) throw error;

        const [{ error: erroExcluirItens }, { error: erroExcluirImpostos }] = await Promise.all([
          supabase.from("simulacao_itens").delete().eq("simulacao_id", simulacaoId),
          supabase.from("simulacao_impostos").delete().eq("simulacao_id", simulacaoId),
        ]);
        if (erroExcluirItens) throw erroExcluirItens;
        if (erroExcluirImpostos) throw erroExcluirImpostos;
      } else {
        const { data, error } = await supabase
          .from("simulacoes")
          .insert([{ nome, observacao, lucro_desejado: lucroDesejadoNumero }])
          .select("id, nome, observacao, lucro_desejado, created_at, updated_at")
          .single();
        if (error) throw error;
        simulacaoId = data.id;
      }

      const linhasItens = itensSimulacao.map((item, indice) => ({
        simulacao_id: simulacaoId,
        tipo: item.tipo,
        ordem: indice + 1,
        descricao: item.descricao,
        unidade: item.unidade || "",
        quantidade: item.quantidade,
        valor_unitario: item.valor_unitario,
      }));
      const { error: erroInserirItens } = await supabase.from("simulacao_itens").insert(linhasItens);
      if (erroInserirItens) throw erroInserirItens;

      if (impostosSimulacao.length > 0) {
        const linhasImpostos = impostosSimulacao.map((imposto, indice) => ({
          simulacao_id: simulacaoId,
          ordem: indice + 1,
          nome: imposto.nome.trim(),
          percentual: Number(imposto.percentual) || 0,
        }));
        const { error: erroInserirImpostos } = await supabase.from("simulacao_impostos").insert(linhasImpostos);
        if (erroInserirImpostos) throw erroInserirImpostos;
      }

      await carregarSimulacoes();
      fecharSimulacao();
    } catch (erro) {
      console.error("Erro ao salvar simulação:", erro);
      setErroSalvarSimulacao("Não foi possível salvar a simulação. " + (erro.message || ""));
    } finally {
      setSalvandoSimulacao(false);
    }
  }

  async function excluirSimulacao(simulacao) {
    const confirmar = window.confirm(`Excluir a simulação "${simulacao.nome}"?\n\nEssa ação não pode ser desfeita.`);
    if (!confirmar) return;

    setRemovendoSimulacaoId(simulacao.id);
    try {
      const { error } = await supabase.from("simulacoes").delete().eq("id", simulacao.id);
      if (error) throw error;
      setSimulacoes((atual) => atual.filter((item) => item.id !== simulacao.id));
    } catch (erro) {
      console.error("Erro ao excluir simulação:", erro);
      alert("Não foi possível excluir a simulação.\n\n" + (erro.message || ""));
    } finally {
      setRemovendoSimulacaoId(null);
    }
  }

  // =====================================================
  // RENDER
  // =====================================================

  function renderizarTabelaItens(itens, titulo) {
    return (
      <div className="orcamentos-tabela-wrap">
        <table className="orcamentos-tabela">
          <thead>
            <tr>
              <th scope="col">{titulo}</th>
              <th scope="col">Unidade</th>
              <th scope="col">{titulo === "Mão de obra" ? "Dias" : "Quantidade"}</th>
              <th scope="col">Valor unitário</th>
              <th scope="col">Valor total</th>
              <th scope="col"><span className="sr-only">Ações</span></th>
            </tr>
          </thead>
          <tbody>
            {itens.map((item) =>
              editandoItemChave === item.chaveLocal ? (
                <tr key={item.chaveLocal} className="orcamentos-linha-edicao">
                  <td data-label={titulo}>
                    <input
                      type="text"
                      value={edicaoItemForm.descricao}
                      onChange={(e) => setEdicaoItemForm((atual) => ({ ...atual, descricao: e.target.value }))}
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
                    <button type="button" onClick={() => salvarEdicaoItem(item.chaveLocal)}>Salvar</button>
                    <button type="button" onClick={cancelarEdicaoItem}>Cancelar</button>
                  </td>
                </tr>
              ) : (
                <tr key={item.chaveLocal}>
                  <td data-label={titulo}>{item.descricao}</td>
                  <td data-label="Unidade">{item.unidade || "—"}</td>
                  <td data-label="Quantidade" className="orcamentos-valor">{formatarNumero(item.quantidade, 4)}</td>
                  <td data-label="Valor unitário" className="orcamentos-valor">{formatarMoeda(item.valor_unitario)}</td>
                  <td data-label="Valor total" className="orcamentos-valor">
                    <strong>{formatarMoeda(item.quantidade * item.valor_unitario)}</strong>
                  </td>
                  <td className="orcamentos-acoes-celula">
                    <button type="button" onClick={() => iniciarEdicaoItem(item)}>Editar</button>
                    <button type="button" onClick={() => removerItem(item.chaveLocal)}>Remover</button>
                  </td>
                </tr>
              )
            )}
          </tbody>
        </table>
      </div>
    );
  }

  if (!simulacaoAberta) {
    return (
      <div className="orcamentos-pagina">
        <div className="orcamentos-cabecalho simulacoes-cabecalho-lista">
          <p>Monte cenários com mão de obra e produtos/serviços, diga quanto quer de lucro líquido e veja quanto cobrar.</p>
          <button type="button" className="orcamentos-novo" onClick={iniciarNovaSimulacao}>
            + Nova simulação
          </button>
        </div>

        {carregandoSimulacoes ? (
          <div className="orcamentos-vazio">Carregando simulações...</div>
        ) : erroSimulacoes ? (
          <div className="orcamentos-erro">{erroSimulacoes}</div>
        ) : simulacoes.length === 0 ? (
          <div className="orcamentos-vazio">Nenhuma simulação criada ainda.</div>
        ) : (
          <ul className="orcamentos-lista">
            {simulacoes.map((simulacao) => (
              <li key={simulacao.id} className="orcamentos-linha">
                <button type="button" className="orcamentos-linha-principal" onClick={() => abrirSimulacao(simulacao)}>
                  <span className="orcamentos-linha-nome">{simulacao.nome}</span>
                  <span className="orcamentos-linha-detalhe">
                    Custo {formatarMoeda(simulacao.custoTotal)} · Lucro desejado {formatarMoeda(simulacao.lucro_desejado)} · atualizado em{" "}
                    {formatarDataHora(simulacao.updated_at)}
                  </span>
                </button>
                <strong className="orcamentos-linha-total">
                  {simulacao.precoVenda != null ? formatarMoeda(simulacao.precoVenda) : "— (impostos ≥ 100%)"}
                </strong>
                <button
                  type="button"
                  className="orcamentos-linha-excluir"
                  onClick={() => excluirSimulacao(simulacao)}
                  disabled={removendoSimulacaoId === simulacao.id}
                >
                  {removendoSimulacaoId === simulacao.id ? "Excluindo..." : "Excluir"}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  }

  return (
    <div className="orcamentos-pagina">
      <header className="orcamentos-cabecalho">
        <button type="button" className="orcamentos-voltar" onClick={fecharSimulacao}>
          ← Voltar para simulações
        </button>
        <div className="orcamentos-identificacao">
          <h1>{simulacaoAberta.id ? "Editar simulação" : "Nova simulação"}</h1>
        </div>
      </header>

      <section className="orcamentos-cartao">
        <label className="orcamentos-campo-nome">
          Nome da simulação
          <input
            type="text"
            value={simulacaoAberta.nome}
            onChange={(e) => setSimulacaoAberta((atual) => ({ ...atual, nome: e.target.value }))}
            placeholder="Ex.: Reforma banheiro — Cliente Y"
            maxLength={200}
            autoFocus
          />
        </label>
        <label className="orcamentos-campo-observacao">
          Observação (opcional)
          <textarea
            value={simulacaoAberta.observacao}
            onChange={(e) => setSimulacaoAberta((atual) => ({ ...atual, observacao: e.target.value }))}
            rows={2}
            maxLength={500}
          />
        </label>
        <label className="orcamentos-campo simulacoes-campo-lucro">
          Lucro líquido que você quer receber (R$)
          <div className="orcamentos-valor-campo">
            <span>R$</span>
            <input
              type="number"
              min="0"
              step="0.01"
              value={simulacaoAberta.lucroDesejado}
              onChange={(e) => setSimulacaoAberta((atual) => ({ ...atual, lucroDesejado: e.target.value }))}
              placeholder="0,00"
            />
          </div>
        </label>
      </section>

      <section className="orcamentos-cartao">
        <h2>Mão de obra</h2>
        {erroPessoal && <p className="orcamentos-erro-formulario">{erroPessoal}</p>}
        {carregandoItensSimulacao ? (
          <div className="orcamentos-vazio">Carregando...</div>
        ) : (
          <>
            {itensMaoDeObra.length > 0 && renderizarTabelaItens(itensMaoDeObra, "Mão de obra")}
            {itensMaoDeObra.length === 0 && <div className="orcamentos-vazio">Nenhum funcionário/empreiteiro adicionado ainda.</div>}

            <form className="orcamentos-form-item" onSubmit={adicionarPessoaNaSimulacao}>
              <label className="orcamentos-campo orcamentos-campo-descricao">
                Funcionário/Empreiteiro
                <select value={pessoaSelecionada} onChange={(e) => alterarPessoaSelecionada(e.target.value)} disabled={carregandoPessoal}>
                  <option value="">{carregandoPessoal ? "Carregando..." : "Selecione"}</option>
                  {pessoalDisponivel.map((pessoa) => (
                    <option key={pessoa.chave} value={pessoa.chave}>
                      {pessoa.nome}
                      {pessoa.funcao ? " — " + pessoa.funcao : ""} ({pessoa.tipoPessoal})
                    </option>
                  ))}
                </select>
              </label>
              <label className="orcamentos-campo">
                Dias
                <input type="number" min="0.0001" step="0.0001" value={diasPessoa} onChange={(e) => setDiasPessoa(e.target.value)} />
              </label>
              <label className="orcamentos-campo">
                Valor da diária
                <div className="orcamentos-valor-campo">
                  <span>R$</span>
                  <input type="number" min="0" step="0.01" value={valorDiarioPessoa} onChange={(e) => setValorDiarioPessoa(e.target.value)} />
                </div>
              </label>
              <button type="submit" className="orcamentos-adicionar">+ Adicionar à simulação</button>
            </form>
            {erroPessoaFormulario && <p className="orcamentos-erro-formulario">{erroPessoaFormulario}</p>}
            <p className="orcamentos-dica-catalogo">
              A diária sugerida vem do custo empresa/salário cadastrado em Configurações (dividido por {DIAS_UTEIS_PADRAO_MES} dias úteis) —
              ajuste à vontade. Não achou a pessoa na lista? Dá pra lançar um valor avulso editando os campos antes de adicionar.
            </p>
          </>
        )}
      </section>

      <section className="orcamentos-cartao">
        <div className="orcamentos-itens-cabecalho">
          <h2>Produtos e serviços</h2>
          <button type="button" className="orcamentos-atualizar-catalogo" onClick={carregarCatalogo} disabled={carregandoCatalogo}>
            {carregandoCatalogo ? "Atualizando catálogo..." : "↻ Atualizar catálogo"}
          </button>
        </div>
        {erroCatalogo && <div className="orcamentos-aviso-catalogo">{erroCatalogo}</div>}
        {carregandoItensSimulacao ? (
          <div className="orcamentos-vazio">Carregando...</div>
        ) : (
          <>
            {itensProdutos.length > 0 && renderizarTabelaItens(itensProdutos, "Descrição")}
            {itensProdutos.length === 0 && <div className="orcamentos-vazio">Nenhum produto/serviço adicionado ainda.</div>}

            <form className="orcamentos-form-item" onSubmit={adicionarProdutoNaSimulacao}>
              <label className="orcamentos-campo orcamentos-campo-descricao">
                Descrição
                <input
                  type="text"
                  list="simulacoes-catalogo-lista"
                  value={descricaoProduto}
                  onChange={(e) => alterarDescricaoProduto(e.target.value)}
                  placeholder="Digite ou escolha do catálogo"
                  maxLength={200}
                  required
                />
                <datalist id="simulacoes-catalogo-lista">
                  {catalogo.map((item) => (
                    <option key={item.descricao} value={item.descricao} />
                  ))}
                </datalist>
              </label>
              <label className="orcamentos-campo">
                Unidade
                <input type="text" value={unidadeProduto} onChange={(e) => setUnidadeProduto(e.target.value)} placeholder="un, m, m², kg..." maxLength={20} />
              </label>
              <label className="orcamentos-campo">
                Quantidade
                <input type="number" min="0.0001" step="0.0001" value={quantidadeProduto} onChange={(e) => setQuantidadeProduto(e.target.value)} required />
              </label>
              <label className="orcamentos-campo">
                Valor unitário
                <div className="orcamentos-valor-campo">
                  <span>R$</span>
                  <input type="number" min="0" step="0.01" value={valorUnitarioProduto} onChange={(e) => setValorUnitarioProduto(e.target.value)} required />
                </div>
              </label>
              <button type="submit" className="orcamentos-adicionar">+ Adicionar à simulação</button>
            </form>
            {erroProdutoFormulario && <p className="orcamentos-erro-formulario">{erroProdutoFormulario}</p>}
          </>
        )}
      </section>

      <section className="orcamentos-cartao">
        <h2>Impostos e tributos</h2>
        <p className="orcamentos-dica-catalogo">
          Adicione cada imposto/tributo que incide sobre o preço de venda (ex.: INSS, ISS, Simples Nacional) com o nome e o percentual.
        </p>
        {impostosSimulacao.length > 0 && (
          <ul className="simulacoes-impostos-lista">
            {impostosSimulacao.map((imposto) => (
              <li key={imposto.chaveLocal}>
                <input
                  type="text"
                  value={imposto.nome}
                  onChange={(e) => alterarImposto(imposto.chaveLocal, { nome: e.target.value })}
                  placeholder="Ex.: INSS"
                  maxLength={60}
                />
                <div className="orcamentos-valor-campo simulacoes-imposto-percentual">
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={imposto.percentual}
                    onChange={(e) => alterarImposto(imposto.chaveLocal, { percentual: e.target.value })}
                  />
                  <span>%</span>
                </div>
                <button type="button" className="orcamentos-linha-excluir" onClick={() => removerImposto(imposto.chaveLocal)}>
                  Remover
                </button>
              </li>
            ))}
          </ul>
        )}
        <button type="button" className="orcamentos-exportar" onClick={adicionarImposto}>
          + Adicionar imposto/tributo
        </button>
      </section>

      <section className="orcamentos-cartao simulacoes-resultado">
        <h2>Quanto cobrar</h2>
        <ul className="orcamentos-resumo-lista simulacoes-resumo-lista">
          <li>
            <span>Custo com mão de obra</span>
            <strong>{formatarMoeda(custoMaoDeObra)}</strong>
          </li>
          <li>
            <span>Custo com produtos/serviços</span>
            <strong>{formatarMoeda(custoProdutos)}</strong>
          </li>
          <li>
            <span>Custo total</span>
            <strong>{formatarMoeda(custoTotalSimulacao)}</strong>
          </li>
          <li>
            <span>Lucro líquido desejado</span>
            <strong>{formatarMoeda(lucroDesejadoNumero)}</strong>
          </li>
          <li>
            <span>Impostos/tributos ({formatarPercentual(somaPercentuaisImpostos)})</span>
            <strong>{resultadoFormacaoPreco.valido ? formatarMoeda(resultadoFormacaoPreco.valorImpostos) : "—"}</strong>
          </li>
        </ul>
        {resultadoFormacaoPreco.valido ? (
          <p className="simulacoes-preco-final">
            Preço de venda: <strong>{formatarMoeda(resultadoFormacaoPreco.precoVenda)}</strong>
          </p>
        ) : (
          <p className="orcamentos-erro-formulario">
            A soma dos percentuais de impostos ({formatarPercentual(somaPercentuaisImpostos)}) chegou a 100% ou mais — o preço ficaria
            infinito. Reduza os percentuais.
          </p>
        )}
      </section>

      {erroSalvarSimulacao && <p className="orcamentos-erro-formulario">{erroSalvarSimulacao}</p>}

      <div className="orcamentos-acoes-rodape">
        <button type="button" className="orcamentos-salvar" onClick={salvarSimulacao} disabled={salvandoSimulacao}>
          {salvandoSimulacao ? "Salvando..." : "💾 Salvar simulação"}
        </button>
      </div>
    </div>
  );
}
