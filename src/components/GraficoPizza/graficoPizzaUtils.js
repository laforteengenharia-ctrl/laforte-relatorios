// ------------------------------------------------------------------
// Lógica (sem JSX) do gráfico de pizza compartilhado por GestaoCustos.jsx,
// CustosFrente.jsx e CustosContrato.jsx — até 10/12/2026 estava triplicada,
// quase idêntica, nos três arquivos.
//
// Fica num arquivo separado do componente (GraficoPizza.jsx) porque um
// arquivo que exporta um componente React só pode exportar componentes —
// exportar também constantes/funções no mesmo arquivo quebra o Fast Refresh
// do Vite nele (regra react-refresh/only-export-components do eslint).
// ------------------------------------------------------------------

export const CORES_GRAFICO_PIZZA_PADRAO = [
  "#2a78d6", "#eb6834", "#1baf7a", "#eda100", "#e87ba4", "#008300", "#6250d6", "#e34948",
];
export const COR_OUTROS_GRAFICO_PIZZA = "#898781";
export const MAX_FATIAS_GRAFICO_PIZZA = 8;

export function corTextoDaFatiaPizza(cor) {
  return cor === "#eda100" || cor === "#ffb300" ? "#17140a" : "#fff";
}

// `opcoes.semLimite`: não agrupa as fatias menores em "Outros" — mostra TODAS
// as categorias com valor, mesmo que sejam mais de MAX_FATIAS_GRAFICO_PIZZA
// (usado na Visão Geral de Gestão de Custos, onde o usuário quer ver todas
// as categorias de custo, não só as maiores).
// `opcoes.ordenarAlfabetico`: ordena a legenda pelo nome da categoria em vez
// de pelo valor (usado junto com semLimite na Visão Geral).
// `opcoes.preservarOrdem`: não ordena por valor — mantém a ordem em que os
// grupos chegaram (usado em CustosFrente/CustosContrato quando a
// visualização já tem uma ordem própria, ex.: por medição).
// `opcoes.cores`: paleta de cores a usar — por padrão as mesmas 8 cores que
// CustosFrente/CustosContrato sempre usaram; a Gestão de Custos passa a
// própria paleta, maior, já que lá pode haver bem mais categorias ao mesmo
// tempo.
export function montarFatiasPizza(grupos, totalGeral, opcoes = {}) {
  const {
    semLimite = false,
    ordenarAlfabetico = false,
    preservarOrdem = false,
    cores = CORES_GRAFICO_PIZZA_PADRAO,
  } = opcoes;

  const comValor = grupos
    .filter((grupo) => grupo.subtotal > 0)
    .map((grupo, indiceEstavel) => ({ chave: grupo.chave, titulo: grupo.titulo, valor: grupo.subtotal, indiceEstavel }));

  let combinadas;
  if (semLimite || comValor.length <= MAX_FATIAS_GRAFICO_PIZZA) {
    combinadas = comValor;
  } else {
    const chavesPrincipais = new Set(
      [...comValor].sort((a, b) => b.valor - a.valor).slice(0, MAX_FATIAS_GRAFICO_PIZZA - 1).map((item) => item.chave)
    );
    const resto = comValor.filter((item) => !chavesPrincipais.has(item.chave));
    combinadas = [
      ...comValor.filter((item) => chavesPrincipais.has(item.chave)),
      {
        chave: "outros-grafico-pizza",
        titulo: "Outros (" + resto.length + ")",
        valor: resto.reduce((soma, item) => soma + item.valor, 0),
        indiceEstavel: null,
      },
    ];
  }

  const comCor = combinadas.map((fatia) => ({
    ...fatia,
    cor: fatia.indiceEstavel == null ? COR_OUTROS_GRAFICO_PIZZA : cores[fatia.indiceEstavel % cores.length],
  }));

  if (ordenarAlfabetico) return comCor.sort((a, b) => a.titulo.localeCompare(b.titulo, "pt-BR"));
  if (preservarOrdem) return comCor;
  return comCor.sort((a, b) => b.valor - a.valor);
}
