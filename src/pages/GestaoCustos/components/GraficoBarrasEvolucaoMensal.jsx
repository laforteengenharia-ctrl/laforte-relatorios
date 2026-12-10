import { useState } from "react";
import { formatarMoeda } from "../gestaoCustosHelpers";

// Gráfico de barras — evolução mensal do total de despesas gerais da
// empresa. Marcas finas com topo arredondado, eixo recessivo e rótulo de
// valor só na barra em foco (as demais têm tooltip nativo via <title>).
export default function GraficoBarrasEvolucaoMensal({ dados }) {
  const [emFoco, setEmFoco] = useState(null);

  if (!dados.length) {
    return <p className="gestao-custos-info">Sem lançamentos suficientes para mostrar a evolução mensal.</p>;
  }

  const maiorValor = Math.max(...dados.map((item) => item.valor), 1);
  const alturaUtil = 150;
  const larguraBarra = 34;
  const espacamento = 22;
  const largura = dados.length * (larguraBarra + espacamento) + espacamento;

  return (
    <div className="gestao-custos-evolucao">
      <svg
        viewBox={"0 0 " + largura + " 200"}
        role="img"
        aria-label="Gráfico de barras: evolução mensal das despesas gerais da empresa"
        className="gestao-custos-evolucao-svg"
        preserveAspectRatio="xMinYMid meet"
      >
        <line x1="0" y1={alturaUtil + 24} x2={largura} y2={alturaUtil + 24} className="gestao-custos-evolucao-eixo" />
        {dados.map((item, indice) => {
          const altura = maiorValor > 0 ? Math.max((item.valor / maiorValor) * alturaUtil, item.valor > 0 ? 3 : 0) : 0;
          const x = espacamento + indice * (larguraBarra + espacamento);
          const y = alturaUtil + 24 - altura;
          const focado = emFoco === item.chave;
          return (
            <g key={item.chave} onMouseEnter={() => setEmFoco(item.chave)} onMouseLeave={() => setEmFoco(null)}>
              <rect x={x} y={y} width={larguraBarra} height={altura} rx="4" className={"gestao-custos-evolucao-barra" + (focado ? " em-foco" : "")}>
                <title>{item.titulo + ": " + formatarMoeda(item.valor)}</title>
              </rect>
              {focado && (
                <text x={x + larguraBarra / 2} y={Math.max(y - 8, 12)} textAnchor="middle" className="gestao-custos-evolucao-valor">
                  {formatarMoeda(item.valor)}
                </text>
              )}
              <text x={x + larguraBarra / 2} y={alturaUtil + 42} textAnchor="middle" className="gestao-custos-evolucao-rotulo">
                {item.titulo}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
