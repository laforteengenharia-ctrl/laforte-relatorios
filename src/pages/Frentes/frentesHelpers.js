// Funções puras compartilhadas entre Frentes.jsx e os componentes que foram
// extraídos dele (ex.: components/FrenteCard.jsx), para não duplicar código.
export function formatarMoeda(valor) {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
  }).format(Number(valor) || 0);
}

export function valorLancamentoFrente(item) {
  if (item.valor != null) return Number(item.valor) || 0;
  return (Number(item.quantidade) || 1) * (Number(item.valor_unitario) || 0);
}
