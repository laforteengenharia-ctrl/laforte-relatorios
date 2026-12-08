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
    WidthType,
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
// RELATÓRIO FOTOGRÁFICO COMPLETO DO CONTRATO
// =====================================================
// Pedido do usuário em 08/12/2026: "quando é finalizado um contrato é
// solicitado um relatório fotográfico completo [...] uma função que junte
// todos os relatórios realizados do contrato em um só, mas cada frente com
// suas obras." Ou seja: ao contrário de gerarRelatorioWord (um Word por
// medição), aqui juntamos as fotos de TODAS as medições já feitas do
// contrato num Word só, organizado primeiro por FRENTE (mesma regra de
// layout/paginação de layoutFotos.js) e, dentro de cada frente, pelas
// medições em ordem — com um rótulo "Medição NN" antes das fotos de cada
// medição, pra não perder a referência de quando cada etapa foi executada.
//
// `fotos` aqui é a união dos `relatorio_fotos` de todas as medições do
// contrato, cada item já com `medicaoLabel` (ex.: "Medição 03") calculado
// pelo chamador — este arquivo não sabe nada sobre o formato de rótulo de
// medição usado no resto do app, só agrupa por esse texto.
export async function gerarRelatorioCompletoWord({
  contratoNumero,
  contratoNome,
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

  // Faixa de medições incluídas, só pra identificação na página de abertura
  // (ex.: "MEDIÇÕES 01 A 06"); cada frente, dentro de si, já mostra o rótulo
  // de cada medição antes das fotos correspondentes.
  const numerosMedicao = [...new Set(fotos.map((foto) => Number(foto.medicaoNumero) || 0))]
    .filter((numero) => numero > 0)
    .sort((a, b) => a - b);
  const tituloMedicoes = numerosMedicao.length === 0
    ? ""
    : numerosMedicao.length === 1
    ? `MEDIÇÃO ${String(numerosMedicao[0]).padStart(2, "0")}`
    : `MEDIÇÕES ${String(numerosMedicao[0]).padStart(2, "0")} A ${String(numerosMedicao[numerosMedicao.length - 1]).padStart(2, "0")}`;

  const children = [];
  let primeiraPagina = true;
  const frentesOrdenadas = [...frentes].sort((a, b) => Number(a.ordem || 0) - Number(b.ordem || 0));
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

    const primeiraFrenteDoRelatorio = primeiraPagina;
    // A primeira foto do relatório inteiro sai sozinha na página de abertura,
    // igual ao relatório por medição — só que aqui o rótulo do bloco dessa
    // linha (se houver) se perde junto com a foto extraída, exatamente como
    // o nome da frente também não se repete nessa mesma página.
    if (primeiraPagina && rows.length) {
      const fotoUnica = rows[0].shift();
      if (rows[0].length === 0) rows.shift();
      children.push(new Paragraph({
        spacing: { before: 400, after: 600 },
        children: [new TextRun({ text: "RELATÓRIO FOTOGRÁFICO COMPLETO", font: "Arial", size: 24 })],
      }));
      children.push(new Paragraph({ spacing: { after: 80 }, children: [new TextRun({ text: `CONTRATO: ${contratoNumero} — ${contratoNome}`, font: "Arial", size: 22 })] }));
      if (tituloMedicoes) {
        children.push(new Paragraph({ spacing: { after: 600 }, children: [new TextRun({ text: tituloMedicoes, font: "Arial", size: 22 })] }));
      }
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
            const caption = formatarLegendas(trecho.linhas.flat().map((item) => item.foto.legenda));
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
