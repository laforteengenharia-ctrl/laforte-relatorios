import {
  calcularTamanhoCm,
  agruparLinhas,
  paginarPorAltura,
  formatarLegendas,
  identificarFormato,
} from "./layoutFotos";

const ESPACAMENTO_FOTOS_CM = 0.6;
const CM_TO_PX = 96 / 2.54;
const CM_TO_TWIPS = 1440 / 2.54;

// Agrupa as fotos (já ordenadas por medição, depois por ordem) de UMA
// frente em blocos por medição e, dentro de cada bloco, em linhas
// (agruparLinhas, de layoutFotos.js), sem misturar fotos de medições
// diferentes numa mesma linha. Função pura (sem Word nem imagem) — só
// manipula os objetos `item` de entrada (cada um com `.foto.medicaoLabel` e
// `.formato.tipo`) — usada pelo relatório fotográfico completo e testável
// isoladamente.
//
// Retorna:
// - rows: as linhas (arrays de itens), na ordem em que devem ser renderizadas
//   e paginadas (paginarPorAltura aceita exatamente essa forma).
// - labelPorLinha: Map linha -> rótulo da medição (ex.: "Medição 03"),
//   só na PRIMEIRA linha de cada bloco — pra mostrar o rótulo uma vez só,
//   antes das fotos daquela medição.
// - blocoPorLinha: Map linha -> id do bloco (número), em TODAS as linhas —
//   usado pra, já depois de paginar, saber onde um bloco de medição
//   termina dentro de uma página (mesmo que ele continue na próxima).
export function construirLinhasComRotulosDeMedicao(frontPhotos) {
  const rows = [];
  const labelPorLinha = new Map();
  const blocoPorLinha = new Map();
  let blocoId = -1;
  let medicaoAtualBloco = null;
  let itensBloco = [];
  const fecharBloco = () => {
    if (!itensBloco.length) return;
    blocoId += 1;
    const idDoBloco = blocoId;
    const rotuloDoBloco = medicaoAtualBloco;
    agruparLinhas(itensBloco).forEach((linha, indice) => {
      if (indice === 0) labelPorLinha.set(linha, rotuloDoBloco);
      blocoPorLinha.set(linha, idDoBloco);
      rows.push(linha);
    });
    itensBloco = [];
  };
  frontPhotos.forEach((item) => {
    const chaveBloco = item.foto.medicaoLabel || "";
    if (chaveBloco !== medicaoAtualBloco) {
      fecharBloco();
      medicaoAtualBloco = chaveBloco;
    }
    itensBloco.push(item);
  });
  fecharBloco();
  return { rows, labelPorLinha, blocoPorLinha };
}

function dimensoesExibicao(item) {
  // calcularTamanhoCm é a única fonte da verdade (compartilhada com a
  // pré-visualização em HTML) para o tamanho de exibição da foto dentro do
  // seu formato; aqui só convertemos o resultado de cm para pixels, unidade
  // usada pelo ImageRun do docx.
  const tamanho = calcularTamanhoCm({
    largura: item.image.width,
    altura: item.image.height,
    formato: item.formato,
  });
  return { width: tamanho.largura * CM_TO_PX, height: tamanho.altura * CM_TO_PX };
}

function lerDataUrl(dataUrl) {
  const match = String(dataUrl || "").match(/^data:([^;,]+);base64,([\s\S]+)$/i);
  if (!match) throw new Error("A imagem não veio em um formato válido.");
  const binary = atob(match[2]);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return { mimeType: match[1], bytes };
}

function abrirImagem(dataUrl) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Não foi possível decodificar uma das fotos."));
    image.src = dataUrl;
  });
}

async function prepararImagem(dataUrl) {
  const image = await abrirImagem(dataUrl);
  const maxWidth = 1400;
  const scale = Math.min(1, maxWidth / image.naturalWidth);
  const width = Math.max(1, Math.round(image.naturalWidth * scale));
  const height = Math.max(1, Math.round(image.naturalHeight * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { alpha: false });
  if (!context) throw new Error("Não foi possível preparar uma foto para o Word.");
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, width, height);
  context.drawImage(image, 0, 0, width, height);
  const blob = await new Promise((resolve, reject) => {
    canvas.toBlob((resultado) => resultado ? resolve(resultado) : reject(new Error("Falha ao comprimir uma foto.")), "image/jpeg", 0.74);
  });
  return {
    bytes: new Uint8Array(await blob.arrayBuffer()),
    width,
    height,
    formato: identificarFormato(image.naturalWidth, image.naturalHeight),
  };
}

function criarLinhaFotos(row, docx) {
  const {
    AlignmentType,
    BorderStyle,
    ImageRun,
    Paragraph,
    Table,
    TableCell,
    TableRow,
    TableLayoutType,
    VerticalAlign,
    WidthType,
  } = docx;
  // dimensoesExibicao é a única fonte da verdade para o tamanho da foto: usar os
  // mesmos valores aqui para a imagem e para a largura da célula/borda evita que a
  // célula cresça (com a regra nova de fotos horizontais maiores) enquanto a imagem
  // dentro dela continua limitada ao tamanho antigo, menor.
  const tamanhos = row.map((item) => dimensoesExibicao(item));
  const photoWidths = tamanhos.map((tamanho) => tamanho.width / CM_TO_PX);
  const spacerWidth = ESPACAMENTO_FOTOS_CM;
  const columnWidths = [];
  const cells = [];
  row.forEach((item, index) => {
    const cellWidthCm = photoWidths[index];
    const imageWidth = Math.max(1, Math.round(tamanhos[index].width));
    const imageHeight = Math.max(1, Math.round(tamanhos[index].height));
    // Borda da foto como borda da célula da tabela (1pt = 8 oitavos de ponto):
    // mais confiável entre Word/Google Docs do que o contorno (outline) da imagem,
    // que pode se perder na conversão do Google Docs ao abrir a cópia do Drive.
    const border = { style: BorderStyle.SINGLE, size: 8, color: "111111" };
    const photoWidthDxa = Math.round(cellWidthCm * CM_TO_TWIPS);
    columnWidths.push(photoWidthDxa);
    cells.push(new TableCell({
      width: { size: photoWidthDxa, type: WidthType.DXA },
      margins: { top: 0, bottom: 0, left: 0, right: 0 },
      verticalAlign: VerticalAlign.CENTER,
      borders: { top: border, bottom: border, left: border, right: border },
      children: [new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { before: 0, after: 0, line: 1 },
        children: [new ImageRun({
          data: item.image.bytes,
          transformation: { width: imageWidth, height: imageHeight },
          type: "jpg",
        })],
      })],
    }));
    if (index < row.length - 1) {
      const noBorder = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
      const spacerDxa = Math.round(spacerWidth * CM_TO_TWIPS);
      columnWidths.push(spacerDxa);
      cells.push(new TableCell({
        width: { size: spacerDxa, type: WidthType.DXA },
        margins: { top: 0, bottom: 0, left: 0, right: 0 },
        borders: { top: noBorder, bottom: noBorder, left: noBorder, right: noBorder },
        children: [new Paragraph({ children: [] })],
      }));
    }
  });
  const tableWidth = photoWidths.reduce((sum, value) => sum + value, 0) + Math.max(0, row.length - 1) * spacerWidth;
  return new Table({
    rows: [new TableRow({ children: cells })],
    width: { size: Math.round(tableWidth * CM_TO_TWIPS), type: WidthType.DXA },
    columnWidths,
    layout: TableLayoutType.FIXED,
    alignment: AlignmentType.CENTER,
    margins: { top: 0, bottom: 0, left: 0, right: 0 },
    borders: {
      top: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" },
      bottom: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" },
      left: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" },
      right: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" },
      insideHorizontal: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" },
      insideVertical: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" },
    },
  });
}

export async function gerarRelatorioWord({
  contratoNumero,
  contratoNome,
  numeroMedicao,
  frentes,
  fotos,
  carregarImagem,
  logo,
  simbolo,
  progresso = () => {},
}) {
  const docx = await import("docx");
  const {
    AlignmentType,
    Document,
    Header,
    ImageRun,
    Packer,
    Paragraph,
    TextRun,
    PageBreak,
  } = docx;

  const frentePorId = new Map(frentes.map((front) => [Number(front.id), front]));
  const imagens = [];
  for (let index = 0; index < fotos.length; index += 1) {
    const foto = fotos[index];
    progresso(index + 1, fotos.length);
    const dataUrl = await carregarImagem(foto);
    const imagem = await prepararImagem(dataUrl);
    imagens.push({ foto, front: frentePorId.get(Number(foto.frente_id)), image: imagem, formato: imagem.formato });
  }

  const children = [];
  let primeiraPagina = true;
  const frentesOrdenadas = [...frentes].sort((a, b) => Number(a.ordem || 0) - Number(b.ordem || 0));
  for (const front of frentesOrdenadas) {
    const frontPhotos = imagens
      .filter((item) => Number(item.foto.frente_id) === Number(front.id))
      .sort((a, b) => Number(a.foto.ordem || 0) - Number(b.foto.ordem || 0));
    if (!frontPhotos.length) continue;

    const primeiraFrenteDoRelatorio = primeiraPagina;
    const rows = agruparLinhas(frontPhotos);
    // A primeira foto do relatório inteiro sai sozinha na página de abertura; o restante
    // das fotos dessa frente começa em uma página própria (há um PageBreak logo abaixo),
    // então não compete pela mesma cota de fotos por página.
    if (primeiraPagina && rows.length) {
      const fotoUnica = rows[0].shift();
      if (rows[0].length === 0) rows.shift();
      children.push(new Paragraph({
        spacing: { before: 400, after: 600 },
        children: [new TextRun({ text: "RELATÓRIO FOTOGRÁFICO", font: "Arial", size: 24 })],
      }));
      children.push(new Paragraph({ spacing: { after: 80 }, children: [new TextRun({ text: `CONTRATO: ${contratoNumero} — ${contratoNome}`, font: "Arial", size: 22 })] }));
      children.push(new Paragraph({ spacing: { after: 600 }, children: [new TextRun({ text: `MEDIÇÃO ${numeroMedicao}`, font: "Arial", size: 22 })] }));
      children.push(new Paragraph({
        spacing: { before: 100, after: 600 },
        children: [new TextRun({ text: front.nome || "Frente", bold: true, font: "Arial", size: 24 })],
      }));
      children.push(criarLinhaFotos([fotoUnica], docx));
      const legendaInicial = formatarLegendas([fotoUnica.foto.legenda]);
      if (legendaInicial) {
        children.push(new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { before: 600, after: 360 },
          children: [new TextRun({ text: legendaInicial, bold: true, font: "Arial", size: 20 })],
        }));
      }
      primeiraPagina = false;
    }
    // Orçamento de altura por página (ver layoutFotos.js): cada linha "pesa" a
    // altura do seu formato, e uma página recebe linhas até o orçamento ser
    // atingido, sem misturar formatos na mesma linha.
    const paginasDeLinhas = paginarPorAltura(rows);
    let start = 0;
    for (const pageRows of paginasDeLinhas) {
      children.push(new Paragraph({ children: [new PageBreak()] }));
      if (start === 0 && !primeiraFrenteDoRelatorio) {
        children.push(new Paragraph({
          spacing: { before: 100, after: 600 },
          children: [new TextRun({ text: front.nome || "Frente", bold: true, font: "Arial", size: 24 })],
        }));
      }
      pageRows.forEach((row, index) => {
        children.push(criarLinhaFotos(row, docx));
        if (index === 0) {
          const caption = formatarLegendas(pageRows.flat().map((item) => item.foto.legenda));
          if (caption) {
            children.push(new Paragraph({
              alignment: AlignmentType.CENTER,
              spacing: { before: 600, after: 360 },
              children: [new TextRun({ text: caption, bold: true, font: "Arial", size: 20 })],
            }));
          } else if (pageRows.length > 1) {
            children.push(new Paragraph({ spacing: { after: 900 }, children: [] }));
          }
        } else if (index < pageRows.length - 1) {
          children.push(new Paragraph({ spacing: { after: 90 }, children: [] }));
        }
      });
      start += pageRows.length;
      primeiraPagina = false;
    }
  }

  const logoData = lerDataUrl(logo).bytes;
  const simboloData = lerDataUrl(simbolo).bytes;
  const header = new Header({
    children: [new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 100 },
      children: [
        new ImageRun({ data: simboloData, transformation: { width: 72, height: 72 }, type: "png" }),
        new TextRun({ text: "  " }),
        new ImageRun({ data: logoData, transformation: { width: 460, height: 31 }, type: "png" }),
      ],
    })],
  });

  const document = new Document({
    sections: [{
      properties: {
        page: {
          size: { width: 11906, height: 16838 },
          margin: { top: 2000, right: 450, bottom: 500, left: 450, header: 360, footer: 360 },
        },
      },
      headers: { default: header },
      children,
    }],
  });
  return Packer.toBlob(document);
}

// =====================================================
// RELATÓRIO FOTOGRÁFICO FINAL DO CONTRATO
// =====================================================
// Pedido original em 08/12/2026: "quando é finalizado um contrato é
// solicitado um relatório fotográfico completo [...] uma função que junte
// todos os relatórios realizados do contrato em um só, mas cada frente com
// suas obras." Ou seja: ao contrário de gerarRelatorioWord (um Word por
// medição), aqui juntamos as fotos de TODAS as medições já feitas do
// contrato num Word só, organizado primeiro por FRENTE (mesma regra de
// layout/paginação de layoutFotos.js) e, dentro de cada frente, pelas
// medições em ordem — com um rótulo "Medição NN" antes das fotos de cada
// medição, pra não perder a referência de quando cada etapa foi executada.
//
// Em 10/12/2026, a pedido do usuário (que mostrou um relatório final que já
// produz manualmente para a CASAN), ganhou: uma capa com os dados do
// contrato, uma seção "1. Apresentação", "2. Descritivo dos serviços
// executados" (uma subseção por medição, com o título curto + o parágrafo
// que o usuário revisou em ModalRevisaoRelatorioFinal — nunca gerado aqui,
// só recebido já pronto), "3. Quadro-resumo por medição" (serviço + faixa de
// fotos), "4. Considerações finais" e numeração sequencial "Foto NN" nas
// legendas de "5. Registro fotográfico" (que é a galeria por frente que já
// existia). A numeração segue a MESMA ordem física em que as fotos aparecem
// no documento (por frente, depois por medição/ordem) — não a ordem
// cronológica das medições — porque é nessa ordem que o Word realmente
// mostra as fotos; por isso a faixa de cada medição no quadro-resumo pode
// aparecer como vários trechos (ex.: "03, 07, 12 a 15") em contratos com
// mais de uma frente, em vez de um intervalo único.
//
// `fotos` aqui é a união dos `relatorio_fotos` de todas as medições do
// contrato, cada item já com `medicaoLabel` (ex.: "Medição 03") calculado
// pelo chamador — este arquivo não sabe nada sobre o formato de rótulo de
// medição usado no resto do app, só agrupa por esse texto.
const MESES_PT = [
  "janeiro", "fevereiro", "março", "abril", "maio", "junho",
  "julho", "agosto", "setembro", "outubro", "novembro", "dezembro",
];

function doisDigitos(numero) {
  return String(numero).padStart(2, "0");
}

// Recebe os números de foto já atribuídos a UMA medição (podem vir fora de
// ordem e com repetição, se a mesma foto aparecesse em mais de uma frente —
// o que não deveria acontecer, mas a função não assume isso) e devolve uma
// descrição compacta da faixa, juntando trechos contíguos (ex.: [1,2,3,7] →
// "01 a 03, 07") — função pura, sem dependência de docx, testável isolada.
export function formatarFaixaFotos(numeros) {
  const ordenados = [...new Set(numeros)].sort((a, b) => a - b);
  if (!ordenados.length) return "-";
  const trechos = [];
  let inicio = ordenados[0];
  let anterior = ordenados[0];
  for (let indice = 1; indice <= ordenados.length; indice += 1) {
    const atual = ordenados[indice];
    if (atual === anterior + 1) {
      anterior = atual;
      continue;
    }
    trechos.push(inicio === anterior ? doisDigitos(inicio) : `${doisDigitos(inicio)} a ${doisDigitos(anterior)}`);
    if (indice < ordenados.length) {
      inicio = atual;
      anterior = atual;
    }
  }
  return trechos.join(", ");
}

export async function gerarRelatorioCompletoWord({
  contratoNumero,
  contratoNome,
  contratoCliente = "",
  contratoDescricao = "",
  contratoCidade = "",
  contratoUf = "",
  frentes,
  fotos,
  medicoesResumo = [],
  carregarImagem,
  logo,
  simbolo,
  progresso = () => {},
}) {
  const docx = await import("docx");
  const {
    AlignmentType,
    Document,
    Header,
    ImageRun,
    Packer,
    Paragraph,
    TextRun,
    PageBreak,
    Table,
    TableRow,
    TableCell,
    WidthType,
    BorderStyle,
  } = docx;

  const frentePorId = new Map(frentes.map((front) => [Number(front.id), front]));
  const imagens = [];
  for (let index = 0; index < fotos.length; index += 1) {
    const foto = fotos[index];
    progresso(index + 1, fotos.length);
    const dataUrl = await carregarImagem(foto);
    const imagem = await prepararImagem(dataUrl);
    imagens.push({ foto, front: frentePorId.get(Number(foto.frente_id)), image: imagem, formato: imagem.formato });
  }

  const frentesOrdenadas = [...frentes].sort((a, b) => Number(a.ordem || 0) - Number(b.ordem || 0));

  // Numera as fotos sequencialmente ("Foto 01", "Foto 02"...) na MESMA ordem
  // física em que a galeria da seção 5 vai mostrá-las (por frente e, dentro
  // dela, por medição/ordem) — passagem separada da montagem da galeria em
  // si, só pra atribuir os números e já ir guardando, por medição, a lista
  // de números recebidos (usada na faixa de fotos do quadro-resumo).
  let contadorFoto = 0;
  const numerosPorMedicao = new Map();
  frentesOrdenadas.forEach((front) => {
    imagens
      .filter((item) => Number(item.foto.frente_id) === Number(front.id))
      .sort((a, b) => {
        const diffMedicao = (Number(a.foto.medicaoNumero) || 0) - (Number(b.foto.medicaoNumero) || 0);
        if (diffMedicao !== 0) return diffMedicao;
        return Number(a.foto.ordem || 0) - Number(b.foto.ordem || 0);
      })
      .forEach((item) => {
        contadorFoto += 1;
        item.numeroFoto = contadorFoto;
        const medicaoNumero = Number(item.foto.medicaoNumero) || 0;
        const lista = numerosPorMedicao.get(medicaoNumero) || [];
        lista.push(contadorFoto);
        numerosPorMedicao.set(medicaoNumero, lista);
      });
  });

  // ---- Pequenos construtores de parágrafo/tabela, reaproveitados pelas
  // seções 1 a 4 (texto corrido) e 5 (galeria) abaixo. ----
  const bordaCelula = { style: BorderStyle.SINGLE, size: 2, color: "CCCCCC" };
  const bordasCelula = { top: bordaCelula, bottom: bordaCelula, left: bordaCelula, right: bordaCelula };
  function tituloSecao(texto) {
    return new Paragraph({ spacing: { before: 400, after: 240 }, children: [new TextRun({ text: texto, bold: true, font: "Arial", size: 26 })] });
  }
  function subtituloSecao(texto) {
    return new Paragraph({ spacing: { before: 300, after: 160 }, children: [new TextRun({ text: texto, bold: true, font: "Arial", size: 22, color: "1F6F78" })] });
  }
  function paragrafo(texto) {
    return new Paragraph({ spacing: { after: 240 }, alignment: AlignmentType.JUSTIFIED, children: [new TextRun({ text: texto, font: "Arial", size: 22 })] });
  }
  function celula(texto, cabecalho = false) {
    return new TableCell({
      borders: bordasCelula,
      shading: cabecalho ? { fill: "1F6F78" } : undefined,
      children: [new Paragraph({
        children: [new TextRun({ text: texto, font: "Arial", size: 20, bold: cabecalho, color: cabecalho ? "FFFFFF" : undefined })],
      })],
    });
  }
  function comPrimeiraLetraMinuscula(texto) {
    return texto.charAt(0).toLocaleLowerCase("pt-BR") + texto.slice(1);
  }

  const children = [];

  // ---- CAPA ----
  const numerosMedicaoOrdenados = medicoesResumo
    .map((medicaoItem) => Number(medicaoItem.numero) || 0)
    .filter((numero) => numero > 0)
    .sort((a, b) => a - b);
  const periodoTexto = numerosMedicaoOrdenados.length === 0
    ? "-"
    : numerosMedicaoOrdenados.length === 1
    ? `${numerosMedicaoOrdenados[0]}ª medição`
    : `Da ${numerosMedicaoOrdenados[0]}ª à ${numerosMedicaoOrdenados[numerosMedicaoOrdenados.length - 1]}ª medição`;
  const agora = new Date();
  // "Responsável técnica" não tem campo próprio no cadastro do contrato — é
  // sempre a mesma pessoa pela empresa, então por ora fica fixo aqui; avise
  // se precisar variar por contrato (viraria um campo novo no banco).
  const responsavelTecnicaPadrao = "Eng.ª Alessandra Forte Nunes";
  const dataCapaTexto = [contratoCidade, `${MESES_PT[agora.getMonth()]} de ${agora.getFullYear()}`]
    .filter(Boolean)
    .join(", ");

  children.push(new Paragraph({
    spacing: { before: 800, after: 40 },
    children: [new TextRun({ text: "RELATÓRIO FOTOGRÁFICO FINAL", bold: true, font: "Arial", size: 32 })],
  }));
  children.push(new Paragraph({
    spacing: { after: 700 },
    children: [new TextRun({ text: "e Descritivo dos Serviços Executados", font: "Arial", size: 24, color: "1F6F78" })],
  }));
  [
    ["Contrato", contratoNumero || "-"],
    ["Obra", contratoNome || "-"],
    ["Contratante", contratoCliente || "-"],
    ["Contratada", "La Forte Engenharia"],
    ["Objeto", contratoDescricao || "-"],
    ["Localidade", [contratoCidade, contratoUf].filter(Boolean).join(" / ") || "-"],
    ["Período", periodoTexto],
    ["Responsável técnica", responsavelTecnicaPadrao],
  ].forEach(([rotulo, valor]) => {
    children.push(new Paragraph({
      spacing: { after: 160 },
      children: [
        new TextRun({ text: `${rotulo}: `, bold: true, font: "Arial", size: 22 }),
        new TextRun({ text: valor, font: "Arial", size: 22 }),
      ],
    }));
  });
  if (dataCapaTexto) {
    children.push(new Paragraph({
      spacing: { before: 700 },
      children: [new TextRun({ text: dataCapaTexto, italics: true, font: "Arial", size: 20 })],
    }));
  }
  children.push(new Paragraph({ children: [new PageBreak()] }));

  // ---- 1. APRESENTAÇÃO ----
  const totalFotosTexto = contadorFoto === 1 ? "1 fotografia" : `${contadorFoto} fotografias`;
  const totalMedicoesTexto = medicoesResumo.length === 1 ? "1 medição" : `${medicoesResumo.length} medições`;
  children.push(tituloSecao("1. Apresentação"));
  children.push(paragrafo(
    `O presente relatório consolida o registro fotográfico e o descritivo dos serviços executados pela La Forte Engenharia no âmbito do Contrato ${contratoNumero || "-"}` +
    `${contratoCliente ? `, firmado com a ${contratoCliente}` : ""}` +
    `${contratoDescricao ? ` para ${comPrimeiraLetraMinuscula(contratoDescricao)}` : ""}.`
  ));
  children.push(paragrafo(
    `O documento reúne, em um único volume, as ${totalFotosTexto} apresentadas nos relatórios fotográficos das ${totalMedicoesTexto} do contrato, acompanhadas da descrição dos serviços realizados.`
  ));

  // ---- 2. DESCRITIVO DOS SERVIÇOS EXECUTADOS ----
  // Uma subseção por medição, com o título curto e o parágrafo que o
  // usuário já revisou/editou em ModalRevisaoRelatorioFinal (gerado como
  // rascunho por IA ali, ou digitado à mão) — este arquivo só recebe o
  // texto pronto em `medicoesResumo`, nunca gera nada sozinho.
  children.push(tituloSecao("2. Descritivo dos serviços executados"));
  let indiceSubsecao = 0;
  medicoesResumo.forEach((medicaoItem) => {
    if (!medicaoItem.titulo && !medicaoItem.descritivo) return;
    indiceSubsecao += 1;
    children.push(subtituloSecao(`2.${indiceSubsecao} ${medicaoItem.titulo || `Medição ${doisDigitos(medicaoItem.numero)}`}`));
    if (medicaoItem.descritivo) children.push(paragrafo(medicaoItem.descritivo));
  });

  // ---- 3. QUADRO-RESUMO POR MEDIÇÃO ----
  children.push(tituloSecao("3. Quadro-resumo por medição"));
  children.push(new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({ children: [celula("Medição", true), celula("Serviços", true), celula("Fotos", true)] }),
      ...medicoesResumo.map((medicaoItem) => new TableRow({
        children: [
          celula(`${doisDigitos(medicaoItem.numero)}ª`),
          celula(medicaoItem.titulo || "-"),
          celula(formatarFaixaFotos(numerosPorMedicao.get(Number(medicaoItem.numero)) || [])),
        ],
      })),
    ],
  }));
  children.push(new Paragraph({ spacing: { after: 400 }, children: [] }));

  // ---- 4. CONSIDERAÇÕES FINAIS ----
  children.push(tituloSecao("4. Considerações finais"));
  children.push(paragrafo(
    "Os serviços previstos para o contrato foram executados conforme demonstrado no registro fotográfico a seguir. " +
    "Os registros fotográficos parciais de cada medição foram previamente encaminhados à fiscalização e estão aqui reunidos para fins de encerramento do contrato."
  ));
  children.push(new Paragraph({ children: [new PageBreak()] }));

  // ---- 5. REGISTRO FOTOGRÁFICO ----
  // Galeria por frente (e, dentro de cada frente, por medição) — mesma
  // lógica de paginação/layout de antes, sem o antigo recorte da primeira
  // foto pra "página de abertura": a capa e as seções 1 a 4 já ocupam essa
  // função, então toda frente (inclusive a primeira) segue o mesmo padrão.
  children.push(tituloSecao("5. Registro fotográfico"));

  let primeiraPaginaGaleria = true;
  for (const front of frentesOrdenadas) {
    const frontPhotos = imagens
      .filter((item) => Number(item.foto.frente_id) === Number(front.id))
      .sort((a, b) => {
        const diffMedicao = (Number(a.foto.medicaoNumero) || 0) - (Number(b.foto.medicaoNumero) || 0);
        if (diffMedicao !== 0) return diffMedicao;
        return Number(a.foto.ordem || 0) - Number(b.foto.ordem || 0);
      });
    if (!frontPhotos.length) continue;

    // Agrupa as fotos desta frente em blocos por medição e em linhas — ver
    // construirLinhasComRotulosDeMedicao, função pura (sem Word/imagem),
    // testada isoladamente.
    const { rows, labelPorLinha, blocoPorLinha } = construirLinhasComRotulosDeMedicao(frontPhotos);

    const paginasDeLinhas = paginarPorAltura(rows);
    let start = 0;
    for (const pageRows of paginasDeLinhas) {
      if (!primeiraPaginaGaleria) {
        children.push(new Paragraph({ children: [new PageBreak()] }));
      }
      if (start === 0) {
        children.push(new Paragraph({
          spacing: { before: 100, after: 600 },
          children: [new TextRun({ text: front.nome || "Frente", bold: true, font: "Arial", size: 24 })],
        }));
      }

      // Dentro desta página, as linhas podem pertencer a mais de um bloco de
      // medição (um bloco pode até continuar na próxima página) — agrupa em
      // "trechos" contíguos do MESMO bloco só pra decidir onde cai a legenda
      // combinada, sem recalcular a paginação em si.
      const trechos = [];
      pageRows.forEach((linha) => {
        const idDoBloco = blocoPorLinha.get(linha);
        const trechoAtual = trechos[trechos.length - 1];
        if (!trechoAtual || trechoAtual.idDoBloco !== idDoBloco) {
          trechos.push({ idDoBloco, linhas: [linha] });
        } else {
          trechoAtual.linhas.push(linha);
        }
      });

      trechos.forEach((trecho) => {
        const rotulo = labelPorLinha.get(trecho.linhas[0]);
        if (rotulo) {
          children.push(new Paragraph({
            spacing: { before: start === 0 && trecho === trechos[0] ? 0 : 300, after: 200 },
            children: [new TextRun({ text: rotulo, italics: true, font: "Arial", size: 18 })],
          }));
        }
        trecho.linhas.forEach((linha, indice) => {
          children.push(criarLinhaFotos(linha, docx));
          if (indice === 0) {
            const caption = formatarLegendas(
              trecho.linhas.flat().map((item) => `Foto ${doisDigitos(item.numeroFoto)} – ${item.foto.legenda}`)
            );
            if (caption) {
              children.push(new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { before: 600, after: 360 },
                children: [new TextRun({ text: caption, bold: true, font: "Arial", size: 20 })],
              }));
            } else if (trecho.linhas.length > 1) {
              children.push(new Paragraph({ spacing: { after: 900 }, children: [] }));
            }
          } else if (indice < trecho.linhas.length - 1) {
            children.push(new Paragraph({ spacing: { after: 90 }, children: [] }));
          }
        });
      });

      start += pageRows.length;
      primeiraPaginaGaleria = false;
    }
  }

  // ---- ASSINATURA ----
  children.push(new Paragraph({ spacing: { before: 1200 }, children: [new TextRun({ text: "_______________________________________", font: "Arial", size: 22 })] }));
  children.push(new Paragraph({
    alignment: AlignmentType.LEFT,
    children: [new TextRun({ text: responsavelTecnicaPadrao, bold: true, font: "Arial", size: 22 })],
  }));
  children.push(new Paragraph({
    children: [new TextRun({ text: "Engenheira Residente — La Forte Engenharia", font: "Arial", size: 20 })],
  }));

  const logoData = lerDataUrl(logo).bytes;
  const simboloData = lerDataUrl(simbolo).bytes;
  const header = new Header({
    children: [new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 100 },
      children: [
        new ImageRun({ data: simboloData, transformation: { width: 72, height: 72 }, type: "png" }),
        new TextRun({ text: "  " }),
        new ImageRun({ data: logoData, transformation: { width: 460, height: 31 }, type: "png" }),
      ],
    })],
  });

  const document = new Document({
    sections: [{
      properties: {
        page: {
          size: { width: 11906, height: 16838 },
          margin: { top: 2000, right: 450, bottom: 500, left: 450, header: 360, footer: 360 },
        },
      },
      headers: { default: header },
      children,
    }],
  });
  return Packer.toBlob(document);
}
