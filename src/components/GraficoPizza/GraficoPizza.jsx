import { useState } from "react";
import { corTextoDaFatiaPizza } from "./graficoPizzaUtils";

// ------------------------------------------------------------------
// Gráfico de pizza (SVG + legenda) compartilhado por GestaoCustos.jsx,
// CustosFrente.jsx e CustosContrato.jsx — até 10/12/2026 essa lógica (cores,
// agrupamento de fatias, matemática do SVG e o próprio componente) estava
// triplicada, quase idêntica, nos três arquivos. Cada página continua
// passando seus próprios nomes de classe (via `classePrefix` /
// `classeMensagemVazia`) e seu próprio `formatarMoeda`/`percentual`, então
// nada muda visualmente nem no CSS de cada página — só o código deixou de
// estar copiado três vezes. A lógica de agrupamento (montarFatiasPizza) fica
// em ./graficoPizzaUtils.js, não aqui — ver o comentário lá.
// ------------------------------------------------------------------

function pontoNoCirculoPizza(centro, raio, anguloGraus) {
  const anguloRad = ((anguloGraus - 90) * Math.PI) / 180;
  return { x: centro + raio * Math.cos(anguloRad), y: centro + raio * Math.sin(anguloRad) };
}

function caminhoDaFatiaPizza(centro, raio, anguloInicial, anguloFinal) {
  if (anguloFinal - anguloInicial >= 359.99) {
    const p1 = pontoNoCirculoPizza(centro, raio, anguloInicial);
    const p2 = pontoNoCirculoPizza(centro, raio, anguloInicial + 180);
    return `M ${p1.x} ${p1.y} A ${raio} ${raio} 0 1 1 ${p2.x} ${p2.y} A ${raio} ${raio} 0 1 1 ${p1.x} ${p1.y} Z`;
  }
  const inicio = pontoNoCirculoPizza(centro, raio, anguloInicial);
  const fim = pontoNoCirculoPizza(centro, raio, anguloFinal);
  const arcoGrande = anguloFinal - anguloInicial > 180 ? 1 : 0;
  return `M ${centro} ${centro} L ${inicio.x} ${inicio.y} A ${raio} ${raio} 0 ${arcoGrande} 1 ${fim.x} ${fim.y} Z`;
}

// `classePrefix` gera os nomes de classe do SVG/legenda (ex.: prefixo
// "gestao-custos-pizza" -> "gestao-custos-pizza-svg", "...-legenda" etc.),
// pra cada página continuar usando o CSS que já tinha, sem mudar nada
// visualmente. `classeMensagemVazia`/`mensagemVazia` cobrem o texto exibido
// quando não há nenhum valor ainda (também diferente em cada página).
export default function GraficoPizza({
  fatias,
  totalGeral,
  rotuloVisualizacao,
  formatarMoeda,
  percentual,
  classePrefix,
  classeMensagemVazia,
  mensagemVazia = "Nenhum valor para exibir no gráfico ainda.",
}) {
  const [fatiaEmFoco, setFatiaEmFoco] = useState(null);
  const centro = 110;
  const raio = 100;

  const fatiasComAngulo = fatias.reduce((lista, fatia) => {
    const anguloInicial = lista.length > 0 ? lista[lista.length - 1].anguloFinal : 0;
    const anguloFinal = anguloInicial + (totalGeral > 0 ? fatia.valor / totalGeral : 0) * 360;
    return [...lista, { ...fatia, anguloInicial, anguloFinal }];
  }, []);

  if (!fatias.length) {
    return <p className={classeMensagemVazia}>{mensagemVazia}</p>;
  }

  // Com muitos itens, a legenda fica mais fácil de ler dividida em colunas
  // em vez de uma lista única bem comprida. Algumas páginas nunca passam de
  // 8 fatias (o agrupamento em "Outros" garante isso), então nunca chegam
  // no 3º patamar — tudo bem, a conta é a mesma que cada uma já usava.
  const colunasLegenda = fatiasComAngulo.length >= 12 ? 3 : fatiasComAngulo.length >= 6 ? 2 : 1;
  const linhasPorColuna = Math.ceil(fatiasComAngulo.length / colunasLegenda);

  return (
    <div className={classePrefix}>
      <svg
        viewBox="0 0 220 220"
        role="img"
        aria-label={"Gráfico de pizza: distribuição dos custos por " + rotuloVisualizacao}
        className={`${classePrefix}-svg`}
      >
        {fatiasComAngulo.map((fatia) => {
          const emFoco = fatiaEmFoco === fatia.chave;
          const anguloMeio = (fatia.anguloInicial + fatia.anguloFinal) / 2;
          const participacao = totalGeral > 0 ? fatia.valor / totalGeral : 0;
          const pontoRotulo = pontoNoCirculoPizza(centro, raio * 0.66, anguloMeio);
          return (
            <g key={fatia.chave} onMouseEnter={() => setFatiaEmFoco(fatia.chave)} onMouseLeave={() => setFatiaEmFoco(null)}>
              <path
                d={caminhoDaFatiaPizza(centro, raio, fatia.anguloInicial, fatia.anguloFinal)}
                fill={fatia.cor}
                stroke="#fff"
                strokeWidth={2}
                opacity={fatiaEmFoco && !emFoco ? 0.55 : 1}
              >
                <title>{fatia.titulo + ": " + formatarMoeda(fatia.valor) + " (" + percentual(totalGeral, fatia.valor) + ")"}</title>
              </path>
              {participacao >= 0.06 && (
                <text
                  x={pontoRotulo.x}
                  y={pontoRotulo.y}
                  textAnchor="middle"
                  dominantBaseline="middle"
                  fill={corTextoDaFatiaPizza(fatia.cor)}
                  className={`${classePrefix}-rotulo`}
                  pointerEvents="none"
                >
                  {percentual(totalGeral, fatia.valor)}
                </text>
              )}
            </g>
          );
        })}
      </svg>

      <ul
        className={`${classePrefix}-legenda`}
        style={{
          gridTemplateColumns: `repeat(${colunasLegenda}, minmax(190px, max-content))`,
          gridTemplateRows: `repeat(${linhasPorColuna}, auto)`,
          gridAutoFlow: "column",
        }}
      >
        {fatiasComAngulo.map((fatia) => (
          <li
            key={fatia.chave}
            className={fatiaEmFoco === fatia.chave ? "em-foco" : ""}
            onMouseEnter={() => setFatiaEmFoco(fatia.chave)}
            onMouseLeave={() => setFatiaEmFoco(null)}
          >
            <span className={`${classePrefix}-marcador`} style={{ background: fatia.cor }} aria-hidden="true" />
            <span className={`${classePrefix}-legenda-titulo`}>{fatia.titulo}</span>
            <span className={`${classePrefix}-legenda-valores`}>
              {percentual(totalGeral, fatia.valor)} · {formatarMoeda(fatia.valor)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
