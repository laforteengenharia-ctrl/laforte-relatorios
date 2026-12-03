import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "../../services/supabase";
import { obterTokenDrive } from "../../services/driveAuth";
import { fetchComRetentativa } from "../../utils/fetchComRetentativa";
import { GOOGLE_DRIVE_SCRIPT_URL } from "../../config/googleDriveScript";
import "./GestaoCustos.css";

// Precisa ficar em sincronia com a mesma lista em CustosFrente.jsx,
// CustosContrato.jsx e GoogleAppsScript_Code.gs (custos de obra).
const CATEGORIAS_CUSTO = [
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
const CATEGORIAS_CUSTO_EMPRESA = [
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
const CATEGORIAS_CONTA_RECEBER = [
  "Faturamento de contrato",
  "Outras receitas",
  "Reembolso",
  "Venda de material/equipamento",
];

function formatarMoeda(valor) {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
  }).format(Number(valor) || 0);
}

function percentual(valorGrupo, itemValor) {
  if (!valorGrupo) return "0,00%";
  return new Intl.NumberFormat("pt-BR", {
    style: "percent",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(itemValor / valorGrupo);
}

function valorLancamento(item) {
  if (item.valor != null) return Number(item.valor) || 0;
  return (Number(item.quantidade) || 1) * (Number(item.valor_unitario) || 0);
}

function dataLocalHoje() {
  const hoje = new Date();
  const ano = hoje.getFullYear();
  const mes = String(hoje.getMonth() + 1).padStart(2, "0");
  const dia = String(hoje.getDate()).padStart(2, "0");
  return ano + "-" + mes + "-" + dia;
}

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

function formatarPeriodo(medicao) {
  if (!medicao.data_inicio && !medicao.data_fim) return "Período não informado";
  const inicio = medicao.data_inicio ? formatarData(medicao.data_inicio) : "início não informado";
  const fim = medicao.data_fim ? formatarData(medicao.data_fim) : "em andamento";
  return inicio + " a " + fim;
}

function nomeDoMes(data) {
  const dataInterpretada = interpretarData(data);
  if (!dataInterpretada) return "Sem data";
  const dataMes = new Date(Date.UTC(dataInterpretada.getUTCFullYear(), dataInterpretada.getUTCMonth(), 1));
  return new Intl.DateTimeFormat("pt-BR", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(dataMes);
}

function gerarIdLocal() {
  return globalThis.crypto?.randomUUID?.() || (String(Date.now()) + "-" + Math.random().toString(16).slice(2));
}

// Executa `tarefa` para cada item de `itens`, no máximo `limite` promessas
// simultâneas — evita disparar dezenas de chamadas ao Apps Script de uma vez
// só (a Gestão de Custos consulta a planilha de TODAS as frentes de TODOS os
// contratos, bem mais que o painel de um único contrato).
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

// O Supabase (PostgREST) limita cada resposta a 1000 linhas por padrão —
// a Visão Geral de Gestão de Custos consulta contrato_itens/medicao_itens de
// TODOS os contratos de uma vez, o que facilmente passa desse limite (ex.:
// vários contratos com várias medições cada um, item por item). Sem
// paginar, as linhas "a mais" simplesmente não vinham, e o valor das
// medições de boa parte dos contratos aparecia zerado. `fabricaConsulta` é
// uma função que devolve uma NOVA query do Supabase a cada chamada (com
// .order já aplicado, para a paginação ser estável) — pedimos página por
// página até a página vir mais curta que o tamanho pedido.
async function buscarTodasAsLinhas(fabricaConsulta, tamanhoPagina = 1000) {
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
// Gráfico de pizza — mesma lógica/paleta já usada em CustosFrente.jsx e
// CustosContrato.jsx (duplicado de propósito, como já é feito com
// CATEGORIAS_CUSTO em outros arquivos deste projeto).
// ------------------------------------------------------------------

const CORES_GRAFICO_PIZZA = [
  "#2a78d6", "#eb6834", "#1baf7a", "#eda100", "#e87ba4", "#008300", "#6250d6", "#e34948",
  "#17a2b8", "#c2185b", "#8d6e63", "#607d8b", "#ffb300", "#3f51b5", "#009688", "#d84315",
  "#7cb342", "#5c6bc0", "#ad1457", "#00897b", "#f4511e", "#6d4c41",
];
const COR_OUTROS_GRAFICO_PIZZA = "#898781";
const MAX_FATIAS_GRAFICO_PIZZA = 8;

function corTextoDaFatiaPizza(cor) {
  return cor === "#eda100" || cor === "#ffb300" ? "#17140a" : "#fff";
}

// `opcoes.semLimite`: não agrupa as fatias menores em "Outros" — mostra TODAS
// as categorias com valor, mesmo que sejam mais de MAX_FATIAS_GRAFICO_PIZZA
// (usado na Visão Geral, onde o usuário quer ver todas as categorias de
// custo, não só as maiores).
// `opcoes.ordenarAlfabetico`: ordena a legenda pelo nome da categoria em vez
// de pelo valor (decrescente é o padrão nos demais gráficos deste arquivo).
function montarFatiasPizza(grupos, totalGeral, opcoes = {}) {
  const { semLimite = false, ordenarAlfabetico = false } = opcoes;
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
    cor: fatia.indiceEstavel == null ? COR_OUTROS_GRAFICO_PIZZA : CORES_GRAFICO_PIZZA[fatia.indiceEstavel % CORES_GRAFICO_PIZZA.length],
  }));

  return ordenarAlfabetico
    ? comCor.sort((a, b) => a.titulo.localeCompare(b.titulo, "pt-BR"))
    : comCor.sort((a, b) => b.valor - a.valor);
}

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

function GraficoPizzaGestao({ fatias, totalGeral, rotuloVisualizacao }) {
  const [fatiaEmFoco, setFatiaEmFoco] = useState(null);
  const centro = 110;
  const raio = 100;

  let anguloAcumulado = 0;
  const fatiasComAngulo = fatias.map((fatia) => {
    const anguloInicial = anguloAcumulado;
    anguloAcumulado += (totalGeral > 0 ? fatia.valor / totalGeral : 0) * 360;
    return { ...fatia, anguloInicial, anguloFinal: anguloAcumulado };
  });

  if (!fatias.length) {
    return <p className="gestao-custos-info">Nenhum valor para exibir no gráfico ainda.</p>;
  }

  const colunasLegenda = fatiasComAngulo.length >= 12 ? 3 : fatiasComAngulo.length >= 6 ? 2 : 1;
  const linhasPorColuna = Math.ceil(fatiasComAngulo.length / colunasLegenda);

  return (
    <div className="gestao-custos-pizza">
      <svg viewBox="0 0 220 220" role="img" aria-label={"Gráfico de pizza: distribuição dos custos por " + rotuloVisualizacao} className="gestao-custos-pizza-svg">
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
                <text x={pontoRotulo.x} y={pontoRotulo.y} textAnchor="middle" dominantBaseline="middle" fill={corTextoDaFatiaPizza(fatia.cor)} className="gestao-custos-pizza-rotulo" pointerEvents="none">
                  {percentual(totalGeral, fatia.valor)}
                </text>
              )}
            </g>
          );
        })}
      </svg>

      <ul
        className="gestao-custos-pizza-legenda"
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
            <span className="gestao-custos-pizza-marcador" style={{ background: fatia.cor }} aria-hidden="true" />
            <span className="gestao-custos-pizza-legenda-titulo">{fatia.titulo}</span>
            <span className="gestao-custos-pizza-legenda-valores">{percentual(totalGeral, fatia.valor)} · {formatarMoeda(fatia.valor)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ------------------------------------------------------------------
// Busca os lançamentos de custo de UMA frente na mesma API (Apps Script) já
// usada por CustosFrente.jsx/CustosContrato.jsx — não existe fonte única no
// Supabase para esses valores, eles vivem nas planilhas do Drive de cada
// frente.
// ------------------------------------------------------------------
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

// ------------------------------------------------------------------
// Leitura do XML de uma nota fiscal eletrônica (NF-e) — mesmo parser
// client-side (DOMParser, sem IA) já usado em CustosFrente.jsx, adaptado
// para gerar lançamentos de despesa geral da empresa (sem unidade/
// quantidade, só descrição + valor total do item).
// ------------------------------------------------------------------
function interpretarNotaFiscalXmlEmpresa(textoXml) {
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
function descreverItensEntradaMensal(itens) {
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

function mesAtualISO() {
  const hoje = new Date();
  return hoje.getFullYear() + "-" + String(hoje.getMonth() + 1).padStart(2, "0");
}

function mesDoLancamento(item) {
  const dataInterpretada = interpretarData(item.data);
  if (!dataInterpretada) return "";
  return dataInterpretada.getUTCFullYear() + "-" + String(dataInterpretada.getUTCMonth() + 1).padStart(2, "0");
}

function rotuloMesCurto(chaveAnoMes) {
  const partes = String(chaveAnoMes || "").split("-").map(Number);
  if (!partes[0] || !partes[1]) return chaveAnoMes || "—";
  const data = new Date(Date.UTC(partes[0], partes[1] - 1, 1));
  return new Intl.DateTimeFormat("pt-BR", { month: "short", year: "2-digit", timeZone: "UTC" }).format(data).replace(".", "");
}

// Soma um período (mensal ou anual) a uma data ISO, preservando o dia —
// usado para calcular a próxima ocorrência de uma despesa recorrente. Se o
// mês de destino não tiver esse dia (ex.: 31 em abril), cai no último dia
// desse mês.
function somarPeriodo(dataIso, unidade) {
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

function rotuloStatusPagamento(status) {
  if (status === "pago") return "Pago";
  if (status === "parcial") return "Parcial";
  if (status === "atrasado") return "Atrasado";
  return "Pendente";
}

const TAMANHO_MAXIMO_ANEXO = 1.8 * 1024 * 1024;

// Converte um arquivo (File) em base64 puro (sem o prefixo "data:...;base64,")
// — usado para anexar comprovantes aos lançamentos de custo da empresa.
function arquivoParaBase64(arquivo) {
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

// Gráfico de barras — evolução mensal do total de despesas gerais da
// empresa. Marcas finas com topo arredondado, eixo recessivo e rótulo de
// valor só na barra em foco (as demais têm tooltip nativo via <title>).
function GraficoBarrasEvolucaoMensal({ dados }) {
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

// Tela de revisão dos itens extraídos de um XML de nota fiscal, exibida
// antes de qualquer lançamento ser gravado na planilha de custo da empresa —
// mesmo padrão de RevisaoNotaFiscal em CustosFrente.jsx.
function RevisaoCustoEmpresaXml({ nota, itens, onAlterarItem, onRemoverItem, onCancelar, onConfirmar, salvando, progresso, erro }) {
  const total = itens.reduce((soma, item) => soma + (Number(item.valor) || 0), 0);

  return (
    <div className="gestao-custos-revisao-fundo" role="dialog" aria-modal="true" aria-label="Revisar itens importados do XML">
      <div className="gestao-custos-revisao">
        <h2>Revisar itens da nota fiscal</h2>
        <p className="gestao-custos-revisao-resumo">
          {nota?.fornecedor && <>Fornecedor: <strong>{nota.fornecedor}</strong>. </>}
          {nota?.numero && <>NF-e {nota.numero}. </>}
          Confira e ajuste cada item antes de lançar — cada linha abaixo vira um lançamento separado de despesa geral.
        </p>

        <div className="gestao-custos-tabela-wrap">
          <table className="gestao-custos-tabela">
            <thead>
              <tr>
                <th scope="col">Descrição</th>
                <th scope="col">Categoria</th>
                <th scope="col">Fornecedor</th>
                <th scope="col">Nº NF</th>
                <th scope="col">Valor</th>
                <th scope="col">Data</th>
                <th scope="col">Observação</th>
                <th scope="col"><span className="sr-only">Ação</span></th>
              </tr>
            </thead>
            <tbody>
              {itens.map((item) => (
                <tr key={item.id}>
                  <td data-label="Descrição">
                    <input type="text" value={item.descricao} onChange={(evento) => onAlterarItem(item.id, { descricao: evento.target.value })} maxLength={160} disabled={salvando} />
                  </td>
                  <td data-label="Categoria">
                    <select value={item.categoria} onChange={(evento) => onAlterarItem(item.id, { categoria: evento.target.value })} disabled={salvando}>
                      {CATEGORIAS_CUSTO_EMPRESA.map((opcao) => <option key={opcao} value={opcao}>{opcao}</option>)}
                    </select>
                  </td>
                  <td data-label="Fornecedor">
                    <input type="text" value={item.fornecedor} onChange={(evento) => onAlterarItem(item.id, { fornecedor: evento.target.value })} maxLength={120} disabled={salvando} />
                  </td>
                  <td data-label="Nº NF">
                    <input type="text" value={item.numero_nf} onChange={(evento) => onAlterarItem(item.id, { numero_nf: evento.target.value })} maxLength={40} disabled={salvando} />
                  </td>
                  <td data-label="Valor">
                    <input type="number" value={item.valor} onChange={(evento) => onAlterarItem(item.id, { valor: evento.target.value })} min="0.01" step="0.01" disabled={salvando} />
                  </td>
                  <td data-label="Data">
                    <input type="date" value={item.data} onChange={(evento) => onAlterarItem(item.id, { data: evento.target.value })} disabled={salvando} />
                  </td>
                  <td data-label="Observação">
                    <input type="text" value={item.observacao} onChange={(evento) => onAlterarItem(item.id, { observacao: evento.target.value })} maxLength={160} disabled={salvando} />
                  </td>
                  <td data-label="Ação" className="gestao-custos-acao-celula">
                    <button type="button" className="gestao-custos-remover" onClick={() => onRemoverItem(item.id)} disabled={salvando} aria-label={"Remover item " + item.descricao + " da importação"}>Remover</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {!itens.length && <p className="gestao-custos-info">Todos os itens foram removidos da importação.</p>}

        <p className="gestao-custos-revisao-total">Total a lançar: <strong>{formatarMoeda(total)}</strong> ({itens.length} {itens.length === 1 ? "item" : "itens"})</p>

        {erro && <p className="gestao-custos-erro" role="alert">{erro}</p>}
        {salvando && progresso && <p className="gestao-custos-info">{progresso}</p>}

        <div className="gestao-custos-revisao-acoes">
          <button type="button" className="gestao-custos-linha-acao" onClick={onCancelar} disabled={salvando}>Cancelar</button>
          <button type="button" className="gestao-custos-adicionar" onClick={onConfirmar} disabled={salvando || !itens.length}>
            {salvando ? "Lançando itens..." : "Confirmar e lançar " + itens.length + (itens.length === 1 ? " item" : " itens")}
          </button>
        </div>
      </div>
    </div>
  );
}

// Tela de revisão das despesas recorrentes pendentes de geração neste mês —
// mesmo padrão da revisão de XML acima, mas cada item já nasce ligado à
// despesa recorrente original (recorrencia_origem_id / grupoId).
function RevisaoRecorrenciasEmpresa({ itens, onAlterarItem, onRemoverItem, onCancelar, onConfirmar, salvando, progresso, erro }) {
  const total = itens.reduce((soma, item) => soma + (Number(item.valor) || 0), 0);

  return (
    <div className="gestao-custos-revisao-fundo" role="dialog" aria-modal="true" aria-label="Gerar despesas recorrentes">
      <div className="gestao-custos-revisao">
        <h2>Gerar despesas recorrentes</h2>
        <p className="gestao-custos-revisao-resumo">
          Estas despesas estão marcadas como recorrentes e já venceram ou vencem este mês. Confira e ajuste antes de lançar — cada linha vira um novo lançamento.
        </p>

        <div className="gestao-custos-tabela-wrap">
          <table className="gestao-custos-tabela">
            <thead>
              <tr>
                <th scope="col">Descrição</th>
                <th scope="col">Categoria</th>
                <th scope="col">Fornecedor</th>
                <th scope="col">Valor</th>
                <th scope="col">Data</th>
                <th scope="col">Vencimento</th>
                <th scope="col"><span className="sr-only">Ação</span></th>
              </tr>
            </thead>
            <tbody>
              {itens.map((item) => (
                <tr key={item.id}>
                  <td data-label="Descrição">
                    <input type="text" value={item.descricao} onChange={(evento) => onAlterarItem(item.id, { descricao: evento.target.value })} maxLength={160} disabled={salvando} />
                  </td>
                  <td data-label="Categoria">
                    <select value={item.categoria} onChange={(evento) => onAlterarItem(item.id, { categoria: evento.target.value })} disabled={salvando}>
                      {CATEGORIAS_CUSTO_EMPRESA.map((opcao) => <option key={opcao} value={opcao}>{opcao}</option>)}
                    </select>
                  </td>
                  <td data-label="Fornecedor">
                    <input type="text" value={item.fornecedor} onChange={(evento) => onAlterarItem(item.id, { fornecedor: evento.target.value })} maxLength={120} disabled={salvando} />
                  </td>
                  <td data-label="Valor">
                    <input type="number" value={item.valor} onChange={(evento) => onAlterarItem(item.id, { valor: evento.target.value })} min="0.01" step="0.01" disabled={salvando} />
                  </td>
                  <td data-label="Data">
                    <input type="date" value={item.data} onChange={(evento) => onAlterarItem(item.id, { data: evento.target.value })} disabled={salvando} />
                  </td>
                  <td data-label="Vencimento">
                    <input type="date" value={item.data_vencimento} onChange={(evento) => onAlterarItem(item.id, { data_vencimento: evento.target.value })} disabled={salvando} />
                  </td>
                  <td data-label="Ação" className="gestao-custos-acao-celula">
                    <button type="button" className="gestao-custos-remover" onClick={() => onRemoverItem(item.id)} disabled={salvando} aria-label={"Remover " + item.descricao}>Remover</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {!itens.length && <p className="gestao-custos-info">Todos os itens foram removidos.</p>}

        <p className="gestao-custos-revisao-total">Total a lançar: <strong>{formatarMoeda(total)}</strong> ({itens.length} {itens.length === 1 ? "item" : "itens"})</p>

        {erro && <p className="gestao-custos-erro" role="alert">{erro}</p>}
        {salvando && progresso && <p className="gestao-custos-info">{progresso}</p>}

        <div className="gestao-custos-revisao-acoes">
          <button type="button" className="gestao-custos-linha-acao" onClick={onCancelar} disabled={salvando}>Cancelar</button>
          <button type="button" className="gestao-custos-adicionar" onClick={onConfirmar} disabled={salvando || !itens.length}>
            {salvando ? "Lançando..." : "Confirmar e lançar " + itens.length + (itens.length === 1 ? " item" : " itens")}
          </button>
        </div>
      </div>
    </div>
  );
}

// Modal de edição de UM lançamento já existente — reaproveita o mesmo visual
// das telas de revisão acima, mas sobre um único item (marcar como pago,
// corrigir fornecedor/NF, trocar categoria, anexar comprovante depois etc.).
function EdicaoLancamentoEmpresa({ campos, onAlterarCampo, onAnexar, processandoAnexo, onCancelar, onSalvar, salvando, erro }) {
  return (
    <div className="gestao-custos-revisao-fundo" role="dialog" aria-modal="true" aria-label="Editar lançamento">
      <div className="gestao-custos-revisao gestao-custos-edicao">
        <h2>Editar lançamento</h2>

        <div className="gestao-custos-formulario gestao-custos-formulario-edicao">
          <label className="gestao-custos-campo gestao-custos-campo-descricao">
            Descrição
            <input type="text" value={campos.descricao} onChange={(evento) => onAlterarCampo("descricao", evento.target.value)} maxLength={160} disabled={salvando} />
          </label>
          <label className="gestao-custos-campo">
            Categoria
            <select value={campos.categoria} onChange={(evento) => onAlterarCampo("categoria", evento.target.value)} disabled={salvando}>
              {CATEGORIAS_CUSTO_EMPRESA.map((opcao) => <option key={opcao} value={opcao}>{opcao}</option>)}
            </select>
          </label>
          <label className="gestao-custos-campo">
            Valor
            <div className="gestao-custos-valor-campo">
              <span>R$</span>
              <input type="number" value={campos.valor} onChange={(evento) => onAlterarCampo("valor", evento.target.value)} min="0.01" step="0.01" disabled={salvando} />
            </div>
          </label>
          <label className="gestao-custos-campo">
            Fornecedor
            <input type="text" value={campos.fornecedor} onChange={(evento) => onAlterarCampo("fornecedor", evento.target.value)} maxLength={120} disabled={salvando} />
          </label>
          <label className="gestao-custos-campo">
            Nº NF
            <input type="text" value={campos.numero_nf} onChange={(evento) => onAlterarCampo("numero_nf", evento.target.value)} maxLength={40} disabled={salvando} />
          </label>
          <label className="gestao-custos-campo">
            Data
            <input type="date" value={campos.data} onChange={(evento) => onAlterarCampo("data", evento.target.value)} disabled={salvando} />
          </label>
          <label className="gestao-custos-campo">
            Vencimento
            <input type="date" value={campos.data_vencimento} onChange={(evento) => onAlterarCampo("data_vencimento", evento.target.value)} disabled={salvando} />
          </label>
          <label className="gestao-custos-campo gestao-custos-campo-descricao">
            Observação
            <input type="text" value={campos.observacao} onChange={(evento) => onAlterarCampo("observacao", evento.target.value)} maxLength={160} disabled={salvando} />
          </label>
          <label className="gestao-custos-campo gestao-custos-campo-checkbox">
            <input type="checkbox" checked={campos.recorrente} onChange={(evento) => onAlterarCampo("recorrente", evento.target.checked)} disabled={salvando} />
            Despesa recorrente
          </label>
          {campos.recorrente && (
            <label className="gestao-custos-campo">
              Frequência
              <select value={campos.frequencia_recorrencia} onChange={(evento) => onAlterarCampo("frequencia_recorrencia", evento.target.value)} disabled={salvando}>
                <option value="mensal">Mensal</option>
                <option value="anual">Anual</option>
              </select>
            </label>
          )}
        </div>

        {typeof campos.valor_pago === "number" && (
          <p className="gestao-custos-info">
            Pago até agora: <strong>{formatarMoeda(campos.valor_pago)}</strong> de {formatarMoeda(Number(campos.valor) || 0)}
            {" "}(saldo {formatarMoeda(Math.max((Number(campos.valor) || 0) - campos.valor_pago, 0))}).
            Use "Registrar pagamento" na lista para lançar pagamentos — este formulário só corrige os dados da conta.
          </p>
        )}

        <label className="gestao-custos-xml-botao gestao-custos-anexo-botao">
          {processandoAnexo ? "Lendo arquivo..." : "📎 Anexar/trocar comprovante"}
          <input type="file" accept="image/*,application/pdf" onChange={onAnexar} disabled={processandoAnexo || salvando} hidden />
        </label>

        {erro && <p className="gestao-custos-erro" role="alert">{erro}</p>}

        <div className="gestao-custos-revisao-acoes">
          <button type="button" className="gestao-custos-linha-acao" onClick={onCancelar} disabled={salvando}>Cancelar</button>
          <button type="button" className="gestao-custos-adicionar" onClick={onSalvar} disabled={salvando}>
            {salvando ? "Salvando..." : "Salvar alterações"}
          </button>
        </div>
      </div>
    </div>
  );
}

// Modal genérico para registrar um pagamento/recebimento parcial (ou total)
// contra uma conta — usado tanto em Contas a Pagar quanto em Contas a
// Receber (props "tipoRotulo" muda só o texto). O valor já nasce preenchido
// com o saldo restante, para liquidar tudo de uma vez bastando confirmar.
function RegistrarPagamentoModal({ conta, tipoRotulo, valor, data, observacao, onAlterarValor, onAlterarData, onAlterarObservacao, onCancelar, onConfirmar, salvando, erro }) {
  const saldo = Math.max((Number(conta?.valor_total ?? conta?.valor) || 0) - (Number(conta?.valor_pago ?? conta?.valor_recebido) || 0), 0);
  return (
    <div className="gestao-custos-revisao-fundo" role="dialog" aria-modal="true" aria-label={"Registrar " + tipoRotulo}>
      <div className="gestao-custos-revisao gestao-custos-edicao">
        <h2>Registrar {tipoRotulo}</h2>
        <p className="gestao-custos-revisao-resumo">
          <strong>{conta?.descricao}</strong> — saldo em aberto: {formatarMoeda(saldo)}
        </p>
        <div className="gestao-custos-formulario gestao-custos-formulario-edicao">
          <label className="gestao-custos-campo">
            Valor {tipoRotulo === "recebimento" ? "recebido" : "pago"}
            <div className="gestao-custos-valor-campo">
              <span>R$</span>
              <input type="number" value={valor} onChange={(evento) => onAlterarValor(evento.target.value)} min="0.01" step="0.01" max={saldo > 0 ? saldo : undefined} disabled={salvando} autoFocus />
            </div>
          </label>
          <label className="gestao-custos-campo">
            Data
            <input type="date" value={data} onChange={(evento) => onAlterarData(evento.target.value)} disabled={salvando} />
          </label>
          <label className="gestao-custos-campo gestao-custos-campo-descricao">
            Observação
            <input type="text" value={observacao} onChange={(evento) => onAlterarObservacao(evento.target.value)} placeholder="Opcional" maxLength={160} disabled={salvando} />
          </label>
        </div>

        {erro && <p className="gestao-custos-erro" role="alert">{erro}</p>}

        <div className="gestao-custos-revisao-acoes">
          <button type="button" className="gestao-custos-linha-acao" onClick={onCancelar} disabled={salvando}>Cancelar</button>
          <button type="button" className="gestao-custos-adicionar" onClick={onConfirmar} disabled={salvando}>
            {salvando ? "Registrando..." : "Registrar " + tipoRotulo}
          </button>
        </div>
      </div>
    </div>
  );
}

// Linha expansível com o histórico de pagamentos/recebimentos de uma conta —
// cada entrada pode ser removida individualmente (ex.: lançamento por engano).
function HistoricoPagamentos({ pagamentos, tipoRotulo, onRemover, removendoId }) {
  if (!pagamentos.length) {
    return <p className="gestao-custos-info">Nenhum {tipoRotulo} registrado ainda.</p>;
  }
  return (
    <ul className="gestao-custos-historico-pagamentos">
      {pagamentos.map((pagamento) => (
        <li key={pagamento.id}>
          <span>{formatarData(pagamento.data)} — <strong>{formatarMoeda(pagamento.valor)}</strong>{pagamento.observacao ? " · " + pagamento.observacao : ""}</span>
          {!String(pagamento.id).startsWith("legado-") && (
            <button
              type="button"
              className="gestao-custos-remover"
              onClick={() => onRemover(pagamento.id)}
              disabled={removendoId === pagamento.id}
              aria-label={"Remover este " + tipoRotulo}
            >
              Remover
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

function statusDoContrato(contrato) {
  const valor = String(contrato?.status || "ativo").trim().toLowerCase();
  return valor === "encerrado" || valor === "inativo"
    ? { rotulo: "Encerrado", classe: "encerrado" }
    : { rotulo: "Ativo", classe: "ativo" };
}

// Agrupa os lançamentos de UM contrato (já somados de todas as suas frentes)
// por medição e por mês — mesma lógica usada em CustosContrato.jsx/
// CustosFrente.jsx (duplicada de propósito aqui), usada no detalhamento
// inline de cada card em "Visão geral" quando ele é "maximizado".
function agruparPorMedicaoEMes(lancamentos, medicoesDoContrato) {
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
function calcularTotalMedidoContrato(itensDoContrato, medicoesDoContrato, quantidadesPorMedicao) {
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
function montarMensagemErroContrato(falhas) {
  const mensagens = Array.from(falhas.values()).map(({ frente, erro }) => frente.nome + ": " + (erro?.message || "erro desconhecido"));
  if (mensagens.length === 1) return mensagens[0];
  return mensagens.length + " frentes com erro — " + mensagens.slice(0, 2).join("; ") + (mensagens.length > 2 ? "; ..." : "");
}

// ====================================================================
// ABA 1 — VISÃO GERAL (custo real de todos os contratos)
// ====================================================================

function VisaoGeralCustos({ abrirCustosDoContrato }) {
  const [contratos, setContratos] = useState([]);
  const [carregandoContratos, setCarregandoContratos] = useState(true);
  const [erroContratos, setErroContratos] = useState("");
  // id do contrato -> { carregando, erro, lancamentos }
  const [dadosPorContrato, setDadosPorContrato] = useState({});
  const [medicoesPorContrato, setMedicoesPorContrato] = useState({});
  // id do contrato -> [itens do orçamento] — usado junto com
  // quantidadesPorMedicao para calcular "valor das medições" (ver
  // calcularTotalMedidoContrato acima).
  const [itensPorContrato, setItensPorContrato] = useState({});
  // { [medicaoId]: { [contratoItemId]: quantidade_acumulada } } — de TODAS
  // as medições de TODOS os contratos.
  const [quantidadesPorMedicao, setQuantidadesPorMedicao] = useState({});
  const [pedidoRecarregar, setPedidoRecarregar] = useState(0);
  // ids dos contratos "maximizados" — por padrão todo card começa
  // minimizado, mostrando só o total, como pedido.
  const [contratosExpandidos, setContratosExpandidos] = useState(() => new Set());
  // "ativos" / "encerrados" — por padrão as duas seções também começam
  // minimizadas, no mesmo padrão de grupo recolhível usado em "por medição"
  // e "por mês" (CustosFrente.jsx/CustosContrato.jsx).
  const [secoesAbertas, setSecoesAbertas] = useState(() => new Set());
  // O valor do card "Custo real de todos os contratos" começa oculto — é o
  // número mais sensível da tela, só aparece quando o usuário "maximiza".
  const [totalGeralVisivel, setTotalGeralVisivel] = useState(false);

  function alternarExpandido(idContrato) {
    setContratosExpandidos((anterior) => {
      const novo = new Set(anterior);
      if (novo.has(idContrato)) novo.delete(idContrato);
      else novo.add(idContrato);
      return novo;
    });
  }

  function alternarSecao(chave) {
    setSecoesAbertas((anterior) => {
      const novo = new Set(anterior);
      if (novo.has(chave)) novo.delete(chave);
      else novo.add(chave);
      return novo;
    });
  }

  useEffect(() => {
    let ativo = true;

    async function carregar() {
      setCarregandoContratos(true);
      setErroContratos("");

      const [respostaContratos, respostaFrentes, respostaMedicoes, respostaItens] = await Promise.all([
        buscarTodasAsLinhas(() =>
          supabase.from("contratos").select("id,numero,nome,cliente,status,valor_contrato").order("numero", { ascending: true })
        ),
        buscarTodasAsLinhas(() =>
          supabase.from("frentes").select("id,nome,contrato_id,drive_pasta_id,status,situacao").order("id", { ascending: true })
        ),
        buscarTodasAsLinhas(() =>
          supabase.from("medicoes").select("id,numero,nome,data_inicio,data_fim,contrato_id").order("id", { ascending: true })
        ),
        buscarTodasAsLinhas(() =>
          supabase.from("contrato_itens").select("id,contrato_id,valor_unitario").order("id", { ascending: true })
        ),
      ]);

      if (!ativo) return;

      if (respostaContratos.error || respostaFrentes.error) {
        console.error("Não foi possível carregar contratos/frentes:", respostaContratos.error || respostaFrentes.error);
        setErroContratos("Não foi possível carregar a lista de contratos.");
        setContratos([]);
        setCarregandoContratos(false);
        return;
      }

      if (respostaMedicoes.error) {
        console.error("Não foi possível carregar as medições (valor das medições ficará incompleto):", respostaMedicoes.error);
      }
      if (respostaItens.error) {
        console.error("Não foi possível carregar os itens do orçamento (valor das medições ficará incompleto):", respostaItens.error);
      }

      const listaContratos = respostaContratos.data || [];
      const todasFrentes = respostaFrentes.data || [];
      const todasMedicoes = respostaMedicoes.data || [];
      const todosItens = respostaItens.data || [];
      setContratos(listaContratos);
      setCarregandoContratos(false);

      const medicoesPorContratoLocal = {};
      todasMedicoes.forEach((medicao) => {
        const lista = medicoesPorContratoLocal[medicao.contrato_id] || [];
        lista.push(medicao);
        medicoesPorContratoLocal[medicao.contrato_id] = lista;
      });
      setMedicoesPorContrato(medicoesPorContratoLocal);

      const itensPorContratoLocal = {};
      todosItens.forEach((item) => {
        const lista = itensPorContratoLocal[item.contrato_id] || [];
        lista.push(item);
        itensPorContratoLocal[item.contrato_id] = lista;
      });
      setItensPorContrato(itensPorContratoLocal);

      // "Valor das medições" de cada contrato precisa das quantidades
      // acumuladas salvas em TODAS as suas medições (mesma fonte usada no
      // resumo financeiro de MedicaoContrato.jsx) — carregadas aqui de uma
      // vez, para todos os contratos juntos.
      if (todasMedicoes.length > 0) {
        const idsMedicoes = todasMedicoes.map((medicao) => Number(medicao.id));
        const { data: linhasQuantidades, error: erroQuantidades } = await buscarTodasAsLinhas(() =>
          supabase
            .from("medicao_itens")
            .select("medicao_id,contrato_item_id,quantidade_acumulada")
            .in("medicao_id", idsMedicoes)
            .order("medicao_id", { ascending: true })
            .order("contrato_item_id", { ascending: true })
        );

        if (ativo) {
          if (erroQuantidades) {
            console.error("Não foi possível carregar as quantidades das medições:", erroQuantidades);
            setQuantidadesPorMedicao({});
          } else {
            const mapaQuantidades = {};
            (linhasQuantidades || []).forEach((linha) => {
              const chaveMedicao = String(linha.medicao_id);
              if (!mapaQuantidades[chaveMedicao]) mapaQuantidades[chaveMedicao] = {};
              mapaQuantidades[chaveMedicao][String(linha.contrato_item_id)] = Number(linha.quantidade_acumulada) || 0;
            });
            setQuantidadesPorMedicao(mapaQuantidades);
          }
        }
      } else {
        setQuantidadesPorMedicao({});
      }

      const frentesPorContrato = new Map();
      todasFrentes.forEach((frente) => {
        const lista = frentesPorContrato.get(frente.contrato_id) || [];
        lista.push(frente);
        frentesPorContrato.set(frente.contrato_id, lista);
      });

      const inicial = {};
      listaContratos.forEach((contrato) => {
        inicial[contrato.id] = { carregando: true, erro: "", lancamentos: [] };
      });
      setDadosPorContrato(inicial);

      let token = "";
      try {
        token = await obterTokenDrive();
      } catch (erroToken) {
        console.error("Não foi possível obter o token do Drive:", erroToken);
        if (!ativo) return;
        const comErro = {};
        listaContratos.forEach((contrato) => {
          comErro[contrato.id] = { carregando: false, erro: "Sessão expirada. Saia e entre novamente.", lancamentos: [] };
        });
        setDadosPorContrato(comErro);
        return;
      }

      // Progresso por contrato: quantas frentes ainda faltam responder, para
      // só marcar aquele contrato como "pronto" quando todas as suas
      // frentes já tiverem voltado (com sucesso ou erro). Guardamos a
      // mensagem real de cada falha (não só a contagem), para exibir e para
      // permitir uma nova tentativa automática antes de desistir.
      const progresso = new Map();
      listaContratos.forEach((contrato) => {
        const frentesDoContrato = (frentesPorContrato.get(contrato.id) || []).filter((frente) => frente.drive_pasta_id);
        progresso.set(contrato.id, { pendentes: frentesDoContrato.length, lancamentos: [], falhas: new Map() });
        if (!frentesDoContrato.length) {
          setDadosPorContrato((atual) => ({ ...atual, [contrato.id]: { carregando: false, erro: "", lancamentos: [] } }));
        }
      });

      function aplicarResultado(contrato) {
        const estado = progresso.get(contrato.id);
        estado.pendentes -= 1;
        if (!ativo) return;
        setDadosPorContrato((atual) => ({
          ...atual,
          [contrato.id]: {
            carregando: estado.pendentes > 0,
            erro: estado.pendentes === 0 && estado.falhas.size > 0 ? montarMensagemErroContrato(estado.falhas) : "",
            lancamentos: estado.lancamentos,
          },
        }));
      }

      const tarefas = [];
      listaContratos.forEach((contrato) => {
        (frentesPorContrato.get(contrato.id) || []).forEach((frente) => {
          if (frente.drive_pasta_id) tarefas.push({ contrato, frente });
        });
      });

      // 1ª passada: todas as frentes de todos os contratos, com um limite de
      // chamadas simultâneas ao Apps Script.
      await executarComLimite(tarefas, 6, async ({ contrato, frente }) => {
        const estado = progresso.get(contrato.id);
        try {
          const lancamentos = await buscarCustosDaFrente(frente, contrato.numero, token);
          estado.lancamentos = estado.lancamentos.concat(lancamentos);
          estado.falhas.delete(frente.id);
        } catch (erroBusca) {
          console.error("Não foi possível consultar os custos da frente " + frente.nome + " (contrato " + contrato.numero + "):", erroBusca);
          estado.falhas.set(frente.id, { frente, erro: erroBusca });
        } finally {
          aplicarResultado(contrato);
        }
      });

      if (!ativo) return;

      // 2ª passada: tenta de novo, com menos chamadas simultâneas, só quem
      // falhou na primeira — a causa mais comum é contenção no lock do Apps
      // Script quando muitas frentes de muitos contratos são consultadas ao
      // mesmo tempo, e uma nova tentativa isolada costuma resolver.
      const tarefasParaRetentar = [];
      progresso.forEach((estado, contratoId) => {
        estado.falhas.forEach(({ frente }) => {
          const contrato = listaContratos.find((item) => item.id === contratoId);
          if (contrato) tarefasParaRetentar.push({ contrato, frente });
        });
      });

      if (tarefasParaRetentar.length) {
        listaContratos.forEach((contrato) => {
          const estado = progresso.get(contrato.id);
          if (estado.falhas.size > 0) {
            estado.pendentes = estado.falhas.size;
            setDadosPorContrato((atual) => ({
              ...atual,
              [contrato.id]: { carregando: true, erro: "", lancamentos: estado.lancamentos },
            }));
          }
        });

        await executarComLimite(tarefasParaRetentar, 2, async ({ contrato, frente }) => {
          const estado = progresso.get(contrato.id);
          try {
            const lancamentos = await buscarCustosDaFrente(frente, contrato.numero, token);
            estado.lancamentos = estado.lancamentos.concat(lancamentos);
            estado.falhas.delete(frente.id);
          } catch (erroBusca) {
            console.error("Nova tentativa também falhou para a frente " + frente.nome + " (contrato " + contrato.numero + "):", erroBusca);
            estado.falhas.set(frente.id, { frente, erro: erroBusca });
          } finally {
            aplicarResultado(contrato);
          }
        });
      }
    }

    carregar();
    return () => {
      ativo = false;
    };
  }, [pedidoRecarregar]);

  const contratosComDados = useMemo(
    () =>
      contratos.map((contrato) => {
        const info = dadosPorContrato[contrato.id] || { carregando: true, erro: "", lancamentos: [] };
        const total = info.lancamentos.reduce((soma, item) => soma + valorLancamento(item), 0);
        const valorContrato = contrato.valor_contrato != null ? Number(contrato.valor_contrato) : null;
        const valorMedido = calcularTotalMedidoContrato(
          itensPorContrato[contrato.id] || [],
          medicoesPorContrato[contrato.id] || [],
          quantidadesPorMedicao
        );
        const saldoLivre = valorContrato != null ? valorContrato - valorMedido : null;
        return { contrato, ...info, total, valorContrato, valorMedido, saldoLivre };
      }),
    [contratos, dadosPorContrato, itensPorContrato, medicoesPorContrato, quantidadesPorMedicao]
  );

  const algumaCarregando = carregandoContratos || contratosComDados.some((item) => item.carregando);
  const contratosComErro = contratosComDados.filter((item) => item.erro);
  const totalGeral = contratosComDados.reduce((soma, item) => soma + item.total, 0);

  const resumoStatus = useMemo(() => {
    let ativosCount = 0;
    let encerradosCount = 0;
    contratos.forEach((contrato) => {
      if (statusDoContrato(contrato).classe === "encerrado") encerradosCount += 1;
      else ativosCount += 1;
    });
    return { ativosCount, encerradosCount };
  }, [contratos]);

  const gruposPorCategoria = useMemo(() => {
    const mapa = new Map(CATEGORIAS_CUSTO.map((categoria) => [categoria, 0]));
    contratosComDados.forEach((item) => {
      item.lancamentos.forEach((lancamento) => {
        const categoria = CATEGORIAS_CUSTO.includes(lancamento.categoria) ? lancamento.categoria : "Outros";
        mapa.set(categoria, (mapa.get(categoria) || 0) + valorLancamento(lancamento));
      });
    });
    return CATEGORIAS_CUSTO.map((categoria) => ({
      chave: "categoria-" + categoria,
      titulo: categoria,
      subtotal: mapa.get(categoria) || 0,
    }));
  }, [contratosComDados]);

  // Visão Geral: mostra TODAS as categorias com valor (sem agrupar as
  // menores em "Outros") e em ordem alfabética, como pedido — diferente do
  // gráfico de Custo Empresa mais abaixo, que continua limitado às maiores.
  const fatiasPizza = useMemo(
    () => montarFatiasPizza(gruposPorCategoria, totalGeral, { semLimite: true, ordenarAlfabetico: true }),
    [gruposPorCategoria, totalGeral]
  );

  const contratosAtivosOrdenados = useMemo(
    () => contratosComDados.filter((item) => statusDoContrato(item.contrato).classe === "ativo").sort((a, b) => b.total - a.total),
    [contratosComDados]
  );
  const contratosEncerradosOrdenados = useMemo(
    () => contratosComDados.filter((item) => statusDoContrato(item.contrato).classe === "encerrado").sort((a, b) => b.total - a.total),
    [contratosComDados]
  );

  const totalAtivos = useMemo(() => contratosAtivosOrdenados.reduce((soma, item) => soma + item.total, 0), [contratosAtivosOrdenados]);
  const totalEncerrados = useMemo(() => contratosEncerradosOrdenados.reduce((soma, item) => soma + item.total, 0), [contratosEncerradosOrdenados]);

  // Detalhamento do card "Custo real de todos os contratos" quando
  // maximizado — por categoria (reaproveitando gruposPorCategoria) e por mês,
  // somando os lançamentos de TODOS os contratos juntos.
  const categoriasGeraisOrdenadas = useMemo(
    () => gruposPorCategoria.filter((grupo) => grupo.subtotal > 0).sort((a, b) => b.subtotal - a.subtotal),
    [gruposPorCategoria]
  );
  const mesesGeraisOrdenados = useMemo(() => {
    const mapa = new Map();
    contratosComDados.forEach((item) => {
      item.lancamentos.forEach((lancamento) => {
        const dataInterpretada = interpretarData(lancamento.data);
        const chave = dataInterpretada
          ? dataInterpretada.getUTCFullYear() + "-" + String(dataInterpretada.getUTCMonth() + 1).padStart(2, "0")
          : "sem-data";
        if (!mapa.has(chave)) mapa.set(chave, { chave, titulo: nomeDoMes(lancamento.data), subtotal: 0 });
        mapa.get(chave).subtotal += valorLancamento(lancamento);
      });
    });
    return Array.from(mapa.values()).sort((a, b) => a.chave.localeCompare(b.chave));
  }, [contratosComDados]);

  function renderizarLinhaContrato(item) {
    const status = statusDoContrato(item.contrato);
    const expandido = contratosExpandidos.has(item.contrato.id);
    const podeExpandir = !item.carregando && item.lancamentos.length > 0;
    const grupos = expandido && podeExpandir
      ? agruparPorMedicaoEMes(item.lancamentos, medicoesPorContrato[item.contrato.id] || [])
      : null;

    return (
      <li key={item.contrato.id} className={"gestao-custos-linha" + (expandido ? " expandida" : "")}>
        <div className="gestao-custos-linha-principal">
          <button
            type="button"
            className="gestao-custos-linha-expandir"
            onClick={() => alternarExpandido(item.contrato.id)}
            disabled={!podeExpandir}
            aria-expanded={expandido}
            aria-label={expandido ? "Minimizar detalhamento" : "Maximizar detalhamento"}
            title={podeExpandir ? (expandido ? "Minimizar" : "Maximizar para ver por medição e por mês") : "Sem lançamentos para detalhar"}
          >
            {expandido ? "▾" : "▸"}
          </button>

          <div className="gestao-custos-linha-info">
            <span className={"gestao-custos-badge gestao-custos-badge-" + status.classe}>{status.rotulo}</span>
            <div className="gestao-custos-linha-titulo-bloco">
              <span className="gestao-custos-linha-nome">Contrato {item.contrato.numero} — {item.contrato.nome}</span>
              <span className="gestao-custos-linha-periodo">{item.contrato.cliente}</span>
            </div>
          </div>

          <div className="gestao-custos-linha-valor">
            {item.carregando ? (
              <span className="gestao-custos-linha-status">Consultando...</span>
            ) : item.erro ? (
              <span className="gestao-custos-linha-erro" title={item.erro}>⚠ {item.erro}</span>
            ) : (
              <strong>{formatarMoeda(item.total)}</strong>
            )}
          </div>

          <button type="button" className="gestao-custos-linha-acao" onClick={() => abrirCustosDoContrato(item.contrato)}>
            Ver custos do contrato →
          </button>
        </div>

        <div className="gestao-custos-linha-financeiro">
          <span className="gestao-custos-linha-financeiro-item">
            <span className="gestao-custos-linha-financeiro-rotulo">Valor do contrato</span>
            <strong>{item.valorContrato != null ? formatarMoeda(item.valorContrato) : "Não informado"}</strong>
          </span>
          <span className="gestao-custos-linha-financeiro-item">
            <span className="gestao-custos-linha-financeiro-rotulo">Valor das medições</span>
            <strong>{formatarMoeda(item.valorMedido)}</strong>
          </span>
          <span className="gestao-custos-linha-financeiro-item">
            <span className="gestao-custos-linha-financeiro-rotulo">Saldo livre</span>
            <strong className={item.saldoLivre != null && item.saldoLivre < 0 ? "gestao-custos-financeiro-negativo" : ""}>
              {item.saldoLivre != null ? formatarMoeda(item.saldoLivre) : "—"}
            </strong>
          </span>
        </div>

        {expandido && grupos && (
          <div className="gestao-custos-linha-detalhe">
            <div className="gestao-custos-linha-detalhe-coluna">
              <h4>Por medição</h4>
              {grupos.porMedicao.length === 0 ? (
                <p className="gestao-custos-linha-detalhe-vazio">Nenhum lançamento dentro de um período de medição.</p>
              ) : (
                <ul>
                  {grupos.porMedicao.map((grupo) => (
                    <li key={grupo.chave}>
                      <span>{grupo.titulo}{grupo.detalhe ? " · " + grupo.detalhe : ""}</span>
                      <strong>{formatarMoeda(grupo.subtotal)}</strong>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="gestao-custos-linha-detalhe-coluna">
              <h4>Por mês</h4>
              <ul>
                {grupos.porMes.map((grupo) => (
                  <li key={grupo.chave}>
                    <span>{grupo.titulo}</span>
                    <strong>{formatarMoeda(grupo.subtotal)}</strong>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}
      </li>
    );
  }

  return (
    <div>
      <div className="gestao-custos-aviso-linha">
        <p className="gestao-custos-aviso-tempo">
          Os valores são consultados em tempo real nas planilhas de cada frente no Drive — com muitos contratos e frentes, a primeira consulta pode levar bastante tempo para carregar tudo.
        </p>
        <button
          type="button"
          className="gestao-custos-atualizar"
          onClick={() => setPedidoRecarregar((atual) => atual + 1)}
          disabled={algumaCarregando}
        >
          {algumaCarregando ? "Atualizando..." : "↻ Atualizar"}
        </button>
      </div>

      {erroContratos ? (
        <div className="gestao-custos-erro-geral">{erroContratos}</div>
      ) : (
        <>
          <div className="gestao-custos-resumo gestao-custos-resumo-unica">
            <div className="gestao-custos-resumo-card">
              <span className="gestao-custos-resumo-rotulo">Contratos</span>
              <strong>{contratos.length}</strong>
              <span className="gestao-custos-resumo-detalhe">
                Ativos: {resumoStatus.ativosCount} · Encerrados: {resumoStatus.encerradosCount}
              </span>
            </div>
          </div>

          <ul className="gestao-custos-lista gestao-custos-lista-total">
            <li className={"gestao-custos-linha" + (totalGeralVisivel ? " expandida" : "")}>
              <div className="gestao-custos-linha-principal">
                <button
                  type="button"
                  className="gestao-custos-linha-expandir"
                  onClick={() => setTotalGeralVisivel((atual) => !atual)}
                  aria-expanded={totalGeralVisivel}
                  aria-label={totalGeralVisivel ? "Minimizar" : "Maximizar para ver por categoria e por mês"}
                  title={totalGeralVisivel ? "Minimizar" : "Maximizar para ver por categoria e por mês"}
                >
                  {totalGeralVisivel ? "▾" : "▸"}
                </button>

                <div className="gestao-custos-linha-info">
                  <div className="gestao-custos-linha-titulo-bloco">
                    <span className="gestao-custos-linha-nome">Custo real de todos os contratos</span>
                    <span className="gestao-custos-linha-periodo">Soma de todas as frentes de todos os contratos</span>
                  </div>
                </div>

                <div className="gestao-custos-linha-valor">
                  <strong>{formatarMoeda(totalGeral)}</strong>
                </div>
              </div>

              {totalGeralVisivel && (
                <div className="gestao-custos-linha-detalhe">
                  <div className="gestao-custos-linha-detalhe-coluna">
                    <h4>Por categoria</h4>
                    {categoriasGeraisOrdenadas.length === 0 ? (
                      <p className="gestao-custos-linha-detalhe-vazio">Nenhum lançamento categorizado ainda.</p>
                    ) : (
                      <ul>
                        {categoriasGeraisOrdenadas.map((grupo) => (
                          <li key={grupo.chave}>
                            <span>{grupo.titulo}</span>
                            <strong>{formatarMoeda(grupo.subtotal)}</strong>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                  <div className="gestao-custos-linha-detalhe-coluna">
                    <h4>Por mês</h4>
                    <ul>
                      {mesesGeraisOrdenados.map((grupo) => (
                        <li key={grupo.chave}>
                          <span>{grupo.titulo}</span>
                          <strong>{formatarMoeda(grupo.subtotal)}</strong>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              )}
            </li>
          </ul>

          {contratosComErro.length > 0 && (
            <div className="gestao-custos-aviso-erro">
              Não foi possível consultar {contratosComErro.length === 1 ? "todas as frentes de 1 contrato" : `todas as frentes de ${contratosComErro.length} contratos`} mesmo após uma nova tentativa — o total acima pode estar incompleto. Passe o mouse sobre o aviso ⚠ de cada contrato na lista abaixo para ver o motivo, ou clique em "↻ Atualizar".
            </div>
          )}

          {carregandoContratos ? (
            <div className="gestao-custos-vazio">Carregando contratos...</div>
          ) : contratos.length === 0 ? (
            <div className="gestao-custos-vazio">Nenhum contrato cadastrado.</div>
          ) : (
            <div className="gestao-custos-cartao">
              <h3 className="gestao-custos-grafico-titulo">Distribuição por categoria (todos os contratos)</h3>
              <GraficoPizzaGestao fatias={fatiasPizza} totalGeral={totalGeral} rotuloVisualizacao="categoria" />

              {contratosAtivosOrdenados.length > 0 && (() => {
                const aberta = secoesAbertas.has("ativos");
                return (
                  <section className="gestao-custos-secao">
                    <header className="gestao-custos-secao-topo">
                      <button type="button" className="gestao-custos-secao-alternar" onClick={() => alternarSecao("ativos")} aria-expanded={aberta}>
                        <span className={"gestao-custos-seta" + (aberta ? "" : " recolhida")} aria-hidden="true">▾</span>
                        <h3>Contratos ativos ({contratosAtivosOrdenados.length})</h3>
                      </button>
                      <span className="gestao-custos-secao-subtotal">Subtotal: {formatarMoeda(totalAtivos)}</span>
                    </header>
                    {aberta && (
                      <ul className="gestao-custos-lista">
                        {contratosAtivosOrdenados.map((item) => renderizarLinhaContrato(item))}
                      </ul>
                    )}
                  </section>
                );
              })()}

              {contratosEncerradosOrdenados.length > 0 && (() => {
                const aberta = secoesAbertas.has("encerrados");
                return (
                  <section className="gestao-custos-secao">
                    <header className="gestao-custos-secao-topo">
                      <button type="button" className="gestao-custos-secao-alternar" onClick={() => alternarSecao("encerrados")} aria-expanded={aberta}>
                        <span className={"gestao-custos-seta" + (aberta ? "" : " recolhida")} aria-hidden="true">▾</span>
                        <h3>Contratos encerrados ({contratosEncerradosOrdenados.length})</h3>
                      </button>
                      <span className="gestao-custos-secao-subtotal">Subtotal: {formatarMoeda(totalEncerrados)}</span>
                    </header>
                    {aberta && (
                      <ul className="gestao-custos-lista">
                        {contratosEncerradosOrdenados.map((item) => renderizarLinhaContrato(item))}
                      </ul>
                    )}
                  </section>
                );
              })()}
            </div>
          )}
        </>
      )}
    </div>
  );
}

// ====================================================================
// ABA 2 — CUSTO EMPRESA (despesas gerais, não ligadas a nenhuma obra)
// ====================================================================

function CustoEmpresa() {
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

  const fatiasPizza = useMemo(() => montarFatiasPizza(gruposPorCategoria, total), [gruposPorCategoria, total]);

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
            <GraficoPizzaGestao fatias={fatiasPizza} totalGeral={total} rotuloVisualizacao="categoria" />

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

// ====================================================================
// COMPONENTE PRINCIPAL
// ====================================================================

export default function GestaoCustos({ abrirCustosDoContrato }) {
  const [abaPrincipal, setAbaPrincipal] = useState("geral");

  return (
    <div className="gestao-custos">
      <header className="gestao-custos-cabecalho">
        <div className="gestao-custos-identificacao">
          <h1><span aria-hidden="true">💰</span> Gestão de Custos</h1>
        </div>
      </header>

      <div className="gestao-custos-abas" role="tablist" aria-label="Gestão de Custos">
        <button type="button" role="tab" aria-selected={abaPrincipal === "geral"} className={abaPrincipal === "geral" ? "ativo" : ""} onClick={() => setAbaPrincipal("geral")}>
          Visão geral
        </button>
        <button type="button" role="tab" aria-selected={abaPrincipal === "empresa"} className={abaPrincipal === "empresa" ? "ativo" : ""} onClick={() => setAbaPrincipal("empresa")}>
          Custo empresa
        </button>
      </div>

      {abaPrincipal === "geral" ? (
        <VisaoGeralCustos abrirCustosDoContrato={abrirCustosDoContrato} />
      ) : (
        <CustoEmpresa />
      )}
    </div>
  );
}
