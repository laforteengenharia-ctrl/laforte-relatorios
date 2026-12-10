// Funções puras e constantes compartilhadas entre MedicaoContrato.jsx e os
// componentes que foram extraídos dele (ex.: components/*.jsx), para não
// duplicar código.

export function formatarMoeda(valor) {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
  }).format(Number(valor) || 0);
}

export function formatarNumero(valor, casas = 2) {
  return new Intl.NumberFormat("pt-BR", {
    minimumFractionDigits: 0,
    maximumFractionDigits: casas,
  }).format(Number(valor) || 0);
}

export function formatarPercentual(valor) {
  return new Intl.NumberFormat("pt-BR", {
    style: "percent",
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(Number.isFinite(valor) ? valor : 0);
}

export function gerarIdLocal() {
  return globalThis.crypto?.randomUUID?.() || (String(Date.now()) + "-" + Math.random().toString(16).slice(2));
}

// Normaliza texto para busca (sem acento, minúsculo) — usado tanto na caixa
// de pesquisa de itens quanto para casar a descrição digitada com o
// catálogo. Duplicado de propósito (mesmo padrão já usado em várias telas
// deste projeto).
export function normalizarTexto(valor) {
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
export const SECOES_SUGERIDAS = [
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

export function dataLocalHoje() {
  const hoje = new Date();
  const ano = hoje.getFullYear();
  const mes = String(hoje.getMonth() + 1).padStart(2, "0");
  const dia = String(hoje.getDate()).padStart(2, "0");
  return ano + "-" + mes + "-" + dia;
}

// Duplicado de propósito de CustosContrato.jsx — mesma interpretação de
// data (incluindo o formato ISO que vem do Supabase) usada em vários
// arquivos deste projeto.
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

// Igual a formatarData, mas com o ano em 2 dígitos (dd/mm/aa) — usado só no
// cabeçalho do boletim de medição, onde o arquivo oficial da CASAN grava a
// data nesse formato mais curto (ver obterCabecalhoBoletim).
export function formatarDataAnoCurto(data) {
  const dataInterpretada = interpretarData(data);
  if (!dataInterpretada) return "—";
  return new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "2-digit",
    timeZone: "UTC",
  }).format(dataInterpretada);
}

export function formatarPeriodo(medicao) {
  if (!medicao.data_inicio && !medicao.data_fim) return "período não informado";
  const inicio = medicao.data_inicio ? formatarData(medicao.data_inicio) : "início não informado";
  const fim = medicao.data_fim ? formatarData(medicao.data_fim) : "em andamento";
  return inicio + " a " + fim;
}

// Rótulo exibido para uma medição: "Medição 01" ou, quando ela tem um nome
// (frentes/ETEs medidas em paralelo pelo mesmo número — ver nota acima de
// medicaoAnterior/resumoMedicoes), "Medição 01 — ETE Canasvieiras".
export function rotuloMedicao(medicao) {
  if (!medicao) return "";
  const base = "Medição " + String(medicao.numero).padStart(2, "0");
  return medicao.nome ? base + " — " + medicao.nome : base;
}
