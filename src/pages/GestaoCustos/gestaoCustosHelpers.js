import { fetchComRetentativa } from "../../utils/fetchComRetentativa";
import { GOOGLE_DRIVE_SCRIPT_URL } from "../../config/googleDriveScript";

// ------------------------------------------------------------------
// Funções e constantes puras (sem JSX) compartilhadas por VisaoGeralCustos
// e CustoEmpresa — extraídas de GestaoCustos.jsx em 10/12/2026 para reduzir
// o tamanho desse arquivo (antes com os dois componentes e tudo isso junto,
// 3229 linhas).
// ------------------------------------------------------------------

// Precisa ficar em sincronia com a mesma lista em CustosFrente.jsx,
// CustosContrato.jsx e GoogleAppsScript_Code.gs (custos de obra).
export const CATEGORIAS_CUSTO = [
  "Aço",
  "Alimentação",
  "Aluguel",
  "Alvenaria",
  "Combustível",
  "Concreto",
  "Elétrica",
  "Esquadrias",
  "Ferramentas",
  "Ferro",
  "Hidráulica",
  "Impermeabilização",
  "Impostos",
  "Madeira",
  "Mão de obra",
  "Móveis",
  "Outros",
  "Pintura",
  "Segurança/EPI",
  "Serralheria",
  "Serviços Gerais",
  "Terceirizados",
];

// Categorias das despesas gerais da empresa (não ligadas a obra nenhuma) —
// precisa ficar em sincronia com CATEGORIAS_CUSTO_EMPRESA em
// GoogleAppsScript_Code.gs.
export const CATEGORIAS_CUSTO_EMPRESA = [
  "Contabilidade/Jurídico",
  "Equipamentos",
  "Escritório/Administrativo",
  "Folha administrativa",
  "Impostos e taxas",
  "Marketing",
  "Outros",
  "Sistemas/Software",
  "Veículos/Transporte",
];

// Categorias de "Contas a Receber" (aba irmã de Custo empresa, 27/11/2026) —
// precisa ficar em sincronia com CATEGORIAS_CONTA_RECEBER em
// GoogleAppsScript_Code.gs.
export const CATEGORIAS_CONTA_RECEBER = [
  "Faturamento de contrato",
  "Outras receitas",
  "Reembolso",
  "Venda de material/equipamento",
];

export function formatarMoeda(valor) {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
  }).format(Number(valor) || 0);
}

export function percentual(valorGrupo, itemValor) {
  if (!valorGrupo) return "0,00%";
  return new Intl.NumberFormat("pt-BR", {
    style: "percent",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(itemValor / valorGrupo);
}

export function valorLancamento(item) {
  if (item.valor != null) return Number(item.valor) || 0;
  return (Number(item.quantidade) || 1) * (Number(item.valor_unitario) || 0);
}

export function dataLocalHoje() {
  const hoje = new Date();
  const ano = hoje.getFullYear();
  const mes = String(hoje.getMonth() + 1).padStart(2, "0");
  const dia = String(hoje.getDate()).padStart(2, "0");
  return ano + "-" + mes + "-" + dia;
}

export function interpretarData(data) {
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

export function formatarData(data) {
  const dataInterpretada = interpretarData(data);
  if (!dataInterpretada) return "—";
  return new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "short",
    timeZone: "UTC",
  }).format(dataInterpretada);
}

export function formatarPeriodo(medicao) {
  if (!medicao.data_inicio && !medicao.data_fim) return "Período não informado";
  const inicio = medicao.data_inicio ? formatarData(medicao.data_inicio) : "início não informado";
  const fim = medicao.data_fim ? formatarData(medicao.data_fim) : "em andamento";
  return inicio + " a " + fim;
}

export function nomeDoMes(data) {
  const dataInterpretada = interpretarData(data);
  if (!dataInterpretada) return "Sem data";
  const dataMes = new Date(Date.UTC(dataInterpretada.getUTCFullYear(), dataInterpretada.getUTCMonth(), 1));
  return new Intl.DateTimeFormat("pt-BR", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(dataMes);
}

export function gerarIdLocal() {
  return globalThis.crypto?.randomUUID?.() || (String(Date.now()) + "-" + Math.random().toString(16).slice(2));
}

// Executa `tarefa` para cada item de `itens`, no máximo `limite` promessas
// simultâneas — evita disparar dezenas de chamadas ao Apps Script de uma vez
// só (a Gestão de Custos consulta a planilha de TODAS as frentes de TODOS os
// contratos, bem mais que o painel de um único contrato).
export async function executarComLimite(itens, limite, tarefa) {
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

// O Supabase (PostgREST) limita cada resposta a 1000 linhas por padrão —
// a Visão Geral de Gestão de Custos consulta contrato_itens/medicao_itens de
// TODOS os contratos de uma vez, o que facilmente passa desse limite (ex.:
// vários contratos com várias medições cada um, item por item). Sem
// paginar, as linhas "a mais" simplesmente não vinham, e o valor das
// medições de boa parte dos contratos aparecia zerado. `fabricaConsulta` é
// uma função que devolve uma NOVA query do Supabase a cada chamada (com
// .order já aplicado, para a paginação ser estável) — pedimos página por
// página até a página vir mais curta que o tamanho pedido.
export async function buscarTodasAsLinhas(fabricaConsulta, tamanhoPagina = 1000) {
  let todasAsLinhas = [];
  let desde = 0;
  while (true) {
    const { data, error } = await fabricaConsulta().range(desde, desde + tamanhoPagina - 1);
    if (error) return { data: null, error };
    todasAsLinhas = todasAsLinhas.concat(data || []);
    if (!data || data.length < tamanhoPagina) break;
    desde += tamanhoPagina;
  }
  return { data: todasAsLinhas, error: null };
}

// ------------------------------------------------------------------
// Gráfico de pizza — componente compartilhado com CustosFrente.jsx e
// CustosContrato.jsx, em src/components/GraficoPizza (até 10/12/2026 essa
// lógica estava triplicada nos três arquivos). Aqui só fica a paleta de
// cores — maior que a dos outros dois, já que a Visão Geral pode mostrar
// bem mais categorias ao mesmo tempo (passada via `cores` para
// montarFatiasPizza, pra manter as mesmas cores de antes em cada fatia).
// ------------------------------------------------------------------

export const CORES_GRAFICO_PIZZA = [
  "#2a78d6", "#eb6834", "#1baf7a", "#eda100", "#e87ba4", "#008300", "#6250d6", "#e34948",
  "#17a2b8", "#c2185b", "#8d6e63", "#607d8b", "#ffb300", "#3f51b5", "#009688", "#d84315",
  "#7cb342", "#5c6bc0", "#ad1457", "#00897b", "#f4511e", "#6d4c41",
];

// ------------------------------------------------------------------
// Busca os lançamentos de custo de UMA frente na mesma API (Apps Script) já
// usada por CustosFrente.jsx/CustosContrato.jsx — não existe fonte única no
// Supabase para esses valores, eles vivem nas planilhas do Drive de cada
// frente.
// ------------------------------------------------------------------
export async function buscarCustosDaFrente(frente, numeroContrato, token) {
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

// ------------------------------------------------------------------
// Leitura do XML de uma nota fiscal eletrônica (NF-e) — mesmo parser
// client-side (DOMParser, sem IA) já usado em CustosFrente.jsx, adaptado
// para gerar lançamentos de despesa geral da empresa (sem unidade/
// quantidade, só descrição + valor total do item).
// ------------------------------------------------------------------
export function interpretarNotaFiscalXmlEmpresa(textoXml) {
  const documento = new DOMParser().parseFromString(textoXml, "application/xml");
  if (documento.querySelector("parsererror")) {
    throw new Error("O arquivo XML não pôde ser lido — confira se é o arquivo correto.");
  }

  const infNFe = documento.querySelector("infNFe");
  if (!infNFe) {
    throw new Error("Este XML não parece ser uma nota fiscal eletrônica (NF-e) válida.");
  }

  const textoDe = (seletor) => infNFe.querySelector(seletor)?.textContent?.trim() || "";
  const numero = textoDe("ide > nNF");
  const dataBruta = textoDe("ide > dhEmi") || textoDe("ide > dEmi");
  const data = dataBruta ? dataBruta.slice(0, 10) : "";
  const fornecedor = textoDe("emit > xNome");

  const itens = Array.from(infNFe.querySelectorAll("det"))
    .map((det) => {
      const prod = det.querySelector("prod");
      if (!prod) return null;
      const descricao = prod.querySelector("xProd")?.textContent?.trim() || "";
      if (!descricao) return null;
      const quantidade = Number(prod.querySelector("qCom")?.textContent?.trim() || "0") || 1;
      const valorTotal = Number(prod.querySelector("vProd")?.textContent?.trim() || "0") || 0;
      let valorUnitario = Number(prod.querySelector("vUnCom")?.textContent?.trim() || "0") || 0;
      if (!valorUnitario && valorTotal && quantidade) valorUnitario = valorTotal / quantidade;
      const valor = valorTotal || Math.round(valorUnitario * quantidade * 100) / 100;
      return { descricao, valor };
    })
    .filter(Boolean);

  if (!itens.length) {
    throw new Error("Não foram encontrados itens de produto neste XML.");
  }

  return { nota: { numero, data, fornecedor }, itens };
}

// Monta uma descrição legível para a Entrada Mensal a partir dos itens da
// nota (em vez do nome do fornecedor) — junta as descrições dos produtos,
// separadas por vírgula, até o limite do campo (160 caracteres), e resume o
// restante como "e mais N itens" quando não couber tudo.
export function descreverItensEntradaMensal(itens) {
  const LIMITE = 160;
  if (!itens?.length) return "";

  let descricao = "";
  for (let indice = 0; indice < itens.length; indice += 1) {
    const descricaoItem = itens[indice].descricao || "";
    const candidata = descricao ? descricao + ", " + descricaoItem : descricaoItem;
    const restantesDepois = itens.length - (indice + 1);
    const sufixoSeParar = restantesDepois > 0
      ? " e mais " + restantesDepois + (restantesDepois === 1 ? " item" : " itens")
      : "";

    if ((candidata + sufixoSeParar).length <= LIMITE) {
      descricao = candidata;
      continue;
    }

    // Não coube nem com o próximo item — para aqui e resume o que falta.
    const restantesAPartirDaqui = itens.length - indice;
    const sufixo = " e mais " + restantesAPartirDaqui + (restantesAPartirDaqui === 1 ? " item" : " itens");
    if (descricao) return descricao + sufixo;
    // Nem o primeiro item sozinho coube: trunca a descrição dele.
    return descricaoItem.slice(0, Math.max(0, LIMITE - sufixo.length)) + sufixo;
  }
  return descricao;
}

// ------------------------------------------------------------------
// Helpers de data/mês, upload de comprovante e gráfico de evolução mensal —
// usados pelo formulário/tabela de Custo Empresa mais abaixo.
// ------------------------------------------------------------------

export function mesAtualISO() {
  const hoje = new Date();
  return hoje.getFullYear() + "-" + String(hoje.getMonth() + 1).padStart(2, "0");
}

export function mesDoLancamento(item) {
  const dataInterpretada = interpretarData(item.data);
  if (!dataInterpretada) return "";
  return dataInterpretada.getUTCFullYear() + "-" + String(dataInterpretada.getUTCMonth() + 1).padStart(2, "0");
}

export function rotuloMesCurto(chaveAnoMes) {
  const partes = String(chaveAnoMes || "").split("-").map(Number);
  if (!partes[0] || !partes[1]) return chaveAnoMes || "—";
  const data = new Date(Date.UTC(partes[0], partes[1] - 1, 1));
  return new Intl.DateTimeFormat("pt-BR", { month: "short", year: "2-digit", timeZone: "UTC" }).format(data).replace(".", "");
}

// Soma um período (mensal ou anual) a uma data ISO, preservando o dia —
// usado para calcular a próxima ocorrência de uma despesa recorrente. Se o
// mês de destino não tiver esse dia (ex.: 31 em abril), cai no último dia
// desse mês.
export function somarPeriodo(dataIso, unidade) {
  const dataInterpretada = interpretarData(dataIso);
  if (!dataInterpretada) return "";
  const ano = dataInterpretada.getUTCFullYear();
  const mes = dataInterpretada.getUTCMonth();
  const dia = dataInterpretada.getUTCDate();
  const novaData = unidade === "anual"
    ? new Date(Date.UTC(ano + 1, mes, dia))
    : new Date(Date.UTC(ano, mes + 1, dia));
  if (novaData.getUTCDate() !== dia) novaData.setUTCDate(0);
  return novaData.toISOString().slice(0, 10);
}

export function rotuloStatusPagamento(status) {
  if (status === "pago") return "Pago";
  if (status === "parcial") return "Parcial";
  if (status === "atrasado") return "Atrasado";
  return "Pendente";
}

export const TAMANHO_MAXIMO_ANEXO = 1.8 * 1024 * 1024;

// Converte um arquivo (File) em base64 puro (sem o prefixo "data:...;base64,")
// — usado para anexar comprovantes aos lançamentos de custo da empresa.
export function arquivoParaBase64(arquivo) {
  return new Promise((resolverPromise, rejeitarPromise) => {
    const leitor = new FileReader();
    leitor.onload = () => {
      const resultado = String(leitor.result || "");
      const indiceVirgula = resultado.indexOf(",");
      resolverPromise(indiceVirgula === -1 ? resultado : resultado.slice(indiceVirgula + 1));
    };
    leitor.onerror = () => rejeitarPromise(new Error("Não foi possível ler o arquivo."));
    leitor.readAsDataURL(arquivo);
  });
}
export function statusDoContrato(contrato) {
  const valor = String(contrato?.status || "ativo").trim().toLowerCase();
  return valor === "encerrado" || valor === "inativo"
    ? { rotulo: "Encerrado", classe: "encerrado" }
    : { rotulo: "Ativo", classe: "ativo" };
}

// Agrupa os lançamentos de UM contrato (já somados de todas as suas frentes)
// por medição e por mês — mesma lógica usada em CustosContrato.jsx/
// CustosFrente.jsx (duplicada de propósito aqui), usada no detalhamento
// inline de cada card em "Visão geral" quando ele é "maximizado".
export function agruparPorMedicaoEMes(lancamentos, medicoesDoContrato) {
  const hoje = dataLocalHoje();
  const mapaMedicao = new Map();
  const obterGrupoMedicao = (chave, titulo, ordem, detalhe = "") => {
    if (!mapaMedicao.has(chave)) mapaMedicao.set(chave, { chave, titulo, ordem, detalhe, subtotal: 0 });
    return mapaMedicao.get(chave);
  };
  medicoesDoContrato.forEach((medicao) => {
    obterGrupoMedicao(
      "medicao-" + medicao.id,
      "Medição " + String(medicao.numero || "").padStart(2, "0"),
      Number(medicao.numero) || 0,
      formatarPeriodo(medicao)
    );
  });

  const mapaMes = new Map();

  lancamentos.forEach((item) => {
    const valorItem = valorLancamento(item);

    const medicaoImportada = item.medicao_numero
      ? medicoesDoContrato.find((medicao) => Number(medicao.numero) === Number(item.medicao_numero))
      : null;
    let medicaoAlvo = medicaoImportada;
    if (!medicaoAlvo) {
      const candidatas = medicoesDoContrato
        .filter((medicao) => {
          if (!item.data || !medicao.data_inicio || item.data < medicao.data_inicio) return false;
          return item.data <= (medicao.data_fim || hoje);
        })
        .sort((a, b) => String(b.data_inicio).localeCompare(String(a.data_inicio)));
      medicaoAlvo = candidatas[0] || null;
    }
    const grupoMedicao = medicaoAlvo
      ? obterGrupoMedicao(
          "medicao-" + medicaoAlvo.id,
          "Medição " + String(medicaoAlvo.numero || "").padStart(2, "0"),
          Number(medicaoAlvo.numero) || 0,
          formatarPeriodo(medicaoAlvo)
        )
      : obterGrupoMedicao("sem-medicao", "Fora do período de medição", 9999);
    grupoMedicao.subtotal += valorItem;

    const dataInterpretada = interpretarData(item.data);
    const chaveMes = dataInterpretada
      ? dataInterpretada.getUTCFullYear() + "-" + String(dataInterpretada.getUTCMonth() + 1).padStart(2, "0")
      : "sem-data";
    if (!mapaMes.has(chaveMes)) mapaMes.set(chaveMes, { chave: chaveMes, titulo: nomeDoMes(item.data), subtotal: 0 });
    mapaMes.get(chaveMes).subtotal += valorItem;
  });

  const porMedicao = Array.from(mapaMedicao.values()).filter((grupo) => grupo.subtotal > 0).sort((a, b) => a.ordem - b.ordem);
  const porMes = Array.from(mapaMes.values()).sort((a, b) => a.chave.localeCompare(b.chave));
  return { porMedicao, porMes };
}

// Calcula o valor total já medido/faturado de um contrato junto à CASAN —
// mesma lógica de "Total usado (todas as medições)" do resumo financeiro em
// MedicaoContrato.jsx (duplicada de propósito aqui), usada para mostrar na
// Visão Geral de Gestão de Custos "valor das medições" ao lado do custo real
// (despesas) já exibido. Soma, para cada "frente" (campo nome da medição —
// contratos normais têm uma frente só, sem nome), o valor acumulado da
// medição mais recente daquela frente; itens sem quantidade salva numa
// medição herdam o valor da medição anterior da mesma frente.
export function calcularTotalMedidoContrato(itensDoContrato, medicoesDoContrato, quantidadesPorMedicao) {
  if (!itensDoContrato.length || !medicoesDoContrato.length) return 0;

  const ordenadas = [...medicoesDoContrato].sort((a, b) => Number(a.numero) - Number(b.numero));
  const porFrente = {}; // { [nome || ""]: { ultimaQuantidadePorItem: {...}, acumuladoAtual: number } }

  function obterFrente(nome) {
    const chave = nome || "";
    if (!porFrente[chave]) {
      porFrente[chave] = { ultimaQuantidadePorItem: {}, acumuladoAtual: 0 };
    }
    return porFrente[chave];
  }

  ordenadas.forEach((medicao) => {
    const frente = obterFrente(medicao.nome);
    const salvos = quantidadesPorMedicao[String(medicao.id)] || {};
    let acumuladoAtualFrente = 0;
    itensDoContrato.forEach((item) => {
      const chave = String(item.id);
      const valorSalvo = salvos[chave];
      const qtd = valorSalvo != null ? Number(valorSalvo) || 0 : frente.ultimaQuantidadePorItem[chave] || 0;
      if (valorSalvo != null) {
        frente.ultimaQuantidadePorItem[chave] = qtd;
      }
      acumuladoAtualFrente += qtd * (Number(item.valor_unitario) || 0);
    });
    frente.acumuladoAtual = acumuladoAtualFrente;
  });

  return Object.values(porFrente).reduce((soma, frente) => soma + frente.acumuladoAtual, 0);
}

// Monta uma mensagem com o motivo real das falhas (não só a contagem) — para
// o aviso de erro na Visão Geral mostrar o que de fato aconteceu em vez de um
// texto genérico.
export function montarMensagemErroContrato(falhas) {
  const mensagens = Array.from(falhas.values()).map(({ frente, erro }) => frente.nome + ": " + (erro?.message || "erro desconhecido"));
  if (mensagens.length === 1) return mensagens[0];
  return mensagens.length + " frentes com erro — " + mensagens.slice(0, 2).join("; ") + (mensagens.length > 2 ? "; ..." : "");
}
