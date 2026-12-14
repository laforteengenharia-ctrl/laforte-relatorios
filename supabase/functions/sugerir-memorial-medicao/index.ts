// Sugere, a partir dos custos (produtos e serviços) lançados numa frente
// durante uma medição, o que entrar no memorial de cálculo daquela frente e
// quais itens do orçamento do contrato (e em que quantidade) devem ser
// lançados nesta medição.
//
// Pedido do usuário em 11/12/2026: "preciso que na aba de memorial de
// cálculo e medição converse com os custo de cada frente, pois memorial de
// cálculo tem que ser realizado por frente. Preciso que ele veja os
// produtos e serviços nos custos da medição atual e indique o que deve ser
// usado no memorial de cálculo e itens a serem inseridos dentro da
// medição." Ele confirmou, nas perguntas de escopo: sugestão por IA
// revisável (nunca grava sozinho — só preenche um rascunho na tela, que o
// usuário confirma e salva do jeito que já fazia).
//
// Mesmo padrão (Gemini, nível gratuito do Google) já usado em
// processar-nota-fiscal e gerar-legendas-fotos: modelos candidatos +
// retentativa em 503/429. É só texto (sem imagem), então o pedido ao Gemini
// é mais simples que o de legendas.
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const LIMITE_CUSTOS = 300;
const LIMITE_ITENS_CONTRATO = 1000;
const LIMITE_LEGENDAS_FOTOS = 300;
const LIMITE_CARACTERES_LEGENDA_FOTO = 300;
const LIMITE_BLOCOS_RESPOSTA = 15;
const LIMITE_LINHAS_POR_BLOCO = 80;
const LIMITE_COLUNAS_POR_BLOCO = 6;
const LIMITE_ITENS_RESPOSTA = 40;

type CustoEntrada = {
  descricao?: string;
  categoria?: string;
  unidade?: string;
  quantidade?: number;
  valor_unitario?: number;
  valor?: number;
  data?: string;
};

type ItemContratoEntrada = {
  id?: string | number;
  codigo?: string;
  secao?: string;
  descricao?: string;
  unidade?: string;
  quantidade_contratada?: number;
  quantidade_atual?: number;
};

function textoOuVazio(valor: unknown, limite: number): string {
  return typeof valor === "string" ? valor.trim().slice(0, limite) : "";
}

function numeroOuZero(valor: unknown): number {
  const numero = Number(valor);
  return Number.isFinite(numero) ? numero : 0;
}

function aguardar(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Mesmo motivo de processar-nota-fiscal/index.ts e gerar-legendas-fotos/index.ts:
// o nível gratuito do Gemini às vezes responde 503/429, e a Google já trocou o
// nome do modelo "flash" gratuito mais de uma vez sem aviso — por isso uma
// lista de modelos candidatos, na ordem de preferência, em vez de um nome fixo.
const MODELOS_GEMINI_EM_ORDEM = [
  "gemini-3.8-flash",
  "gemini-flash-latest",
  "gemini-3-flash-preview",
  "gemini-3.1-flash-lite",
];

async function chamarGeminiComRetentativa(url: string, opcoes: RequestInit, tentativas = 3): Promise<Response> {
  let ultimaResposta: Response | null = null;
  for (let tentativa = 1; tentativa <= tentativas; tentativa++) {
    const resposta = await fetch(url, opcoes);
    if (resposta.status !== 503 && resposta.status !== 429) return resposta;
    ultimaResposta = resposta;
    if (tentativa < tentativas) await aguardar(1500 * tentativa);
  }
  return ultimaResposta as Response;
}

function ocultarChave(texto: string, apiKey: string): string {
  return texto.replace(new RegExp(apiKey.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g"), "[chave ocultada]");
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (request.method !== "POST") {
    return Response.json({ error: "Método não permitido." }, { status: 405, headers: corsHeaders });
  }

  const apiKey = Deno.env.get("GEMINI_API_KEY");
  if (!apiKey) {
    return Response.json({ error: "A chave GEMINI_API_KEY não foi configurada na Edge Function." }, { status: 500, headers: corsHeaders });
  }

  try {
    const body = await request.json();
    const contrato = body?.contrato as { numero?: string; nome?: string } | undefined;
    const frente = body?.frente as { nome?: string } | undefined;
    const medicao = body?.medicao as { numero?: number } | undefined;
    const custosEntrada = body?.custos as CustoEntrada[] | undefined;
    const itensContratoEntrada = body?.itensContrato as ItemContratoEntrada[] | undefined;
    const legendasFotosEntrada = body?.legendasFotos as string[] | undefined;

    if (!Array.isArray(custosEntrada) || custosEntrada.length < 1 || custosEntrada.length > LIMITE_CUSTOS) {
      return Response.json(
        { error: `Envie de 1 a ${LIMITE_CUSTOS} lançamentos de custo por chamada.` },
        { status: 400, headers: corsHeaders },
      );
    }
    if (!Array.isArray(itensContratoEntrada) || itensContratoEntrada.length < 1 || itensContratoEntrada.length > LIMITE_ITENS_CONTRATO) {
      return Response.json(
        { error: `Envie de 1 a ${LIMITE_ITENS_CONTRATO} itens do orçamento do contrato.` },
        { status: 400, headers: corsHeaders },
      );
    }

    const custosValidos = custosEntrada
      .map((custo) => ({
        descricao: textoOuVazio(custo?.descricao, 300),
        categoria: textoOuVazio(custo?.categoria, 60),
        unidade: textoOuVazio(custo?.unidade, 20),
        quantidade: numeroOuZero(custo?.quantidade),
        valor_unitario: numeroOuZero(custo?.valor_unitario),
        valor: custo?.valor != null ? numeroOuZero(custo.valor) : null,
        data: textoOuVazio(custo?.data, 20),
      }))
      .filter((custo) => custo.descricao);

    if (!custosValidos.length) {
      return Response.json(
        { error: "Nenhum dos lançamentos de custo enviados tem descrição." },
        { status: 422, headers: corsHeaders },
      );
    }

    const itensValidos = itensContratoEntrada
      .map((item) => ({
        id: textoOuVazio(item?.id, 40) || (Number.isFinite(Number(item?.id)) ? String(item?.id) : ""),
        codigo: textoOuVazio(item?.codigo, 40),
        secao: textoOuVazio(item?.secao, 160),
        descricao: textoOuVazio(item?.descricao, 300),
        unidade: textoOuVazio(item?.unidade, 20),
        quantidade_contratada: numeroOuZero(item?.quantidade_contratada),
        quantidade_atual: numeroOuZero(item?.quantidade_atual),
      }))
      .filter((item) => item.id && item.descricao);

    if (!itensValidos.length) {
      return Response.json(
        { error: "Nenhum dos itens do orçamento enviados é válido." },
        { status: 422, headers: corsHeaders },
      );
    }

    // Legendas das fotos já selecionadas desta frente/medição em Relatórios
    // fotográficos — opcional (pedido do usuário em 11/12/2026, para a
    // sugestão ficar mais correta além de só olhar os custos). Sem elas, a
    // função continua funcionando normalmente, só com os custos.
    const legendasFotosValidas = Array.isArray(legendasFotosEntrada)
      ? legendasFotosEntrada
          .map((legenda) => textoOuVazio(legenda, LIMITE_CARACTERES_LEGENDA_FOTO))
          .filter(Boolean)
          .slice(0, LIMITE_LEGENDAS_FOTOS)
      : [];

    const contratoDescricao = textoOuVazio(contrato?.numero, 60)
      ? `Contrato ${textoOuVazio(contrato?.numero, 60)}${textoOuVazio(contrato?.nome, 160) ? " — " + textoOuVazio(contrato?.nome, 160) : ""}`
      : "";
    const frenteDescricao = textoOuVazio(frente?.nome, 160);
    const medicaoNumero = Number(medicao?.numero) || 0;

    // Pedido do usuário em 11/12/2026, ao ver a sugestão de blocos na
    // prática: ele mandou um print da sugestão (blocos "Locação de
    // Equipamentos", "Elementos de Concreto e Aço", "Ferramentas e
    // Consumíveis", com colunas Qtd/Valor Unitário/Valor Total — ou seja,
    // um resumo de CUSTOS) ao lado de um print de um memorial de cálculo
    // real da empresa (ex.: "REGULARIZAÇÃO DO CONCRETO..." com colunas
    // Comprimento/Largura/Área; "DEMOLIÇÃO DE CONCRETO ARMADO" com
    // Raio/Pi/Área/Altura/Volume) e disse: "não tem nada a ver com os
    // dados que um memorial de cálculo solicita (...) itens que não tem
    // na planilha não precisam entrar no memorial de cálculo". Conclusão:
    // um memorial de cálculo é a CONTA DE MEDIDAS (comprimento, largura,
    // altura, raio...) que resulta na área/volume/comprimento medido de um
    // item do ORÇAMENTO do contrato — nunca um resumo de custo/dinheiro, e
    // nunca um bloco pra algo que nem é item da planilha. E como este
    // Edge Function não recebe as medidas reais de campo (só custos, itens
    // do orçamento e legendas de fotos — nenhum desses tem comprimento,
    // largura, altura etc.), a IA não tem como calcular o resultado: ela
    // só monta o MOLDE certo (título do item + colunas de medida certas),
    // e quem preenche os números é o usuário, depois de medir em campo
    // (confirmado nas perguntas de escopo: "gerar o molde certo, vazio,
    // pra eu preencher"). Os valores das linhas são sempre forçados pra
    // null no código abaixo (nunca confiamos em número vindo da IA aqui).
    const instrucoes = [
      "Você ajuda uma construtora (La Forte Engenharia) a preparar o memorial de cálculo e a planilha de medição de um contrato de obras civis para a CASAN.",
      contratoDescricao ? `Contrato: ${contratoDescricao}.` : "",
      frenteDescricao ? `Frente (local/obra dentro do contrato): ${frenteDescricao}.` : "",
      medicaoNumero ? `Medição nº ${medicaoNumero}.` : "",
      "Você recebe até três listas:",
      "1) CUSTOS: os lançamentos de custo (compras de materiais, mão de obra, serviços de terceiros etc.) registrados nesta frente durante esta medição — descrição, categoria, quantidade, unidade e valor unitário.",
      "2) ITENS DO ORÇAMENTO: a planilha de preços deste contrato (código, seção, descrição, unidade, quantidade contratada e quantidade já acumulada em medições anteriores, incluindo o que já estiver preenchido nesta medição).",
      legendasFotosValidas.length
        ? "3) FOTOS: as legendas das fotos já selecionadas desta frente nesta medição (texto escrito por quem tirou/revisou a foto, descrevendo o que aparece nela) — use-as como evidência do que foi executado, cruzando com os custos."
        : "",
      "A partir dos custos (e das fotos, quando houver) recebidos, produza DUAS sugestões (um RASCUNHO — alguém vai revisar e editar antes de salvar, então é aceitável não ter certeza absoluta):",
      "",
      "A) \"blocos\": o ESQUELETO (molde vazio, sem nenhum número) de um memorial de cálculo de verdade — como o da planilha oficial da CASAN: uma conta de MEDIDAS DE CAMPO (comprimento, largura, altura, raio, diâmetro, profundidade...) que resulta na área/volume/comprimento medido de um serviço. NUNCA é um resumo de custo — jamais use colunas como \"Quantidade\" genérica, \"Valor unitário\" ou \"Valor total\", e jamais crie um bloco agrupando lançamentos de custo por categoria (isso NÃO é memorial de cálculo). Cada bloco corresponde a EXATAMENTE UM item da lista 2 (ITENS DO ORÇAMENTO) que pareça ter sido executado nesta frente/medição, com os custos (e fotos, se houver) como evidência — o mesmo critério do item B abaixo. NUNCA proponha um bloco para algo que não é um item dessa lista 2, e NUNCA proponha bloco para um item cuja unidade é só uma contagem simples sem cálculo geométrico por trás (ex.: \"un\", \"vb\", \"cj\", \"pç\") — nesses casos, não há memorial de cálculo a fazer, só a quantidade (cuidada no item B). Para cada bloco escolhido, informe: `contrato_item_id` (igual ao id recebido na lista 2) e `colunas`, as colunas de medida CERTAS pra calcular a quantidade daquele item específico, de acordo com a descrição e a unidade dele — exemplos: um item em m² de parede/piso retangular usa colunas como [\"Comprimento (m)\", \"Largura (m)\", \"Área (m²)\"]; um item circular (reservatório, tubulação) usa [\"Raio (m)\", \"Pi\", \"Área (m²)\"] ou, se também tiver volume, acrescente \"Altura (m)\" e \"Volume (m³)\"; um item em m³ de escavação/concreto usa [\"Comprimento (m)\", \"Largura (m)\", \"Altura (m)\", \"Volume (m³)\"]; um item em m linear usa só [\"Comprimento (m)\"]. Proponha também `linhas`: de 1 a poucas, cada uma só com um `rotulo` (nome do trecho/local onde esse item foi medido, ex. \"Parede 1\", \"Trecho Rua X\", ou um rótulo genérico \"Trecho 1\" se as fotos/custos não derem pista de mais de um trecho) — NÃO inclua nenhum número: você não recebe as medidas reais de campo, então é impossível calcular o resultado; é só o molde pronto pro usuário preencher depois de medir no local.",
      "B) \"itens\": para os itens do orçamento (lista 2) que os custos (e as fotos, quando ajudarem a confirmar) parecem comprovar execução, uma quantidade sugerida a ADICIONAR nesta medição (não é o acumulado total — é só a parte referente a este período, some ao que já está acumulado). Só sugira um item quando houver uma ligação razoavelmente clara entre os custos/fotos e aquele serviço (ex.: custos de \"tubo PVC\", \"conexões\", \"mão de obra hidráulica\", confirmados por fotos de uma vala com tubulação, sugerem o item de rede de água); nunca sugira o mesmo serviço duas vezes; no máximo " + LIMITE_ITENS_RESPOSTA + " itens; inclua uma justificativa curta citando os custos (e fotos, se usadas) no raciocínio.",
      "",
      "Regras importantes:",
      "- Isto é só um rascunho para revisão humana — é aceitável sugerir poucos blocos/itens ou nenhum quando os custos não derem uma base clara, e é melhor deixar de fora do que inventar.",
      "- Nunca sugira uma quantidade negativa.",
      "- Nunca repita o mesmo contrato_item_id duas vezes dentro de \"blocos\", nem duas vezes dentro de \"itens\" (mas o mesmo item pode aparecer em ambas as listas, se fizer sentido).",
      "- Use os ids exatamente como recebidos na lista de itens do orçamento (contrato_item_id = id recebido) — nunca invente um id.",
      `Retorne JSON estrito, sem comentários, no formato exato: {"blocos":[{"contrato_item_id":"","colunas":["",...],"linhas":[{"rotulo":""}]}],"itens":[{"contrato_item_id":"","quantidade_periodo_sugerida":0,"justificativa":""}]}. No máximo ${LIMITE_BLOCOS_RESPOSTA} blocos, ${LIMITE_LINHAS_POR_BLOCO} linhas por bloco e ${LIMITE_COLUNAS_POR_BLOCO} colunas por bloco.`,
    ].filter(Boolean).join("\n");

    const corpoCustos = custosValidos
      .map((custo, indice) =>
        `${indice + 1}. ${custo.descricao}` +
        (custo.categoria ? ` | categoria: ${custo.categoria}` : "") +
        (custo.quantidade ? ` | quantidade: ${custo.quantidade}${custo.unidade ? " " + custo.unidade : ""}` : "") +
        (custo.valor_unitario ? ` | valor unitário: ${custo.valor_unitario}` : "") +
        (custo.valor != null ? ` | valor total: ${custo.valor}` : "") +
        (custo.data ? ` | data: ${custo.data}` : "")
      )
      .join("\n");

    const corpoItens = itensValidos
      .map((item) =>
        `id ${item.id} | código ${item.codigo || "-"} | seção ${item.secao || "-"} | ${item.descricao} | unidade ${item.unidade || "un"} | contratada ${item.quantidade_contratada} | já acumulado ${item.quantidade_atual}`
      )
      .join("\n");

    const corpoFotos = legendasFotosValidas.length
      ? `\n\nFOTOS (legendas das fotos selecionadas desta frente/medição):\n${legendasFotosValidas.map((legenda, indice) => `${indice + 1}. ${legenda}`).join("\n")}`
      : "";

    const corpoRequisicaoGemini = JSON.stringify({
      contents: [{ parts: [{ text: `${instrucoes}\n\nCUSTOS:\n${corpoCustos}\n\nITENS DO ORÇAMENTO:\n${corpoItens}${corpoFotos}` }] }],
      // Erro visto pela usuária em 14/12/2026 ("Edge Function returned a
      // non-2xx status code"): com contratos maiores (mais itens/custos),
      // a resposta do Gemini — vários blocos (até 15, até 6 colunas, até
      // 80 linhas cada) + até 40 itens com justificativa de até 300
      // caracteres cada — passou a ultrapassar os 4000 tokens de saída, o
      // JSON vinha cortado no meio e o JSON.parse quebrava (ver log:
      // "Unterminated string in JSON"/"Unexpected end of JSON input").
      // 8192 é o mesmo limite já usado em processar-nota-fiscal/index.ts
      // pra evitar o mesmo problema.
      generationConfig: { response_mime_type: "application/json", maxOutputTokens: 8192 },
    });

    let respostaOk: Response | null = null;
    let ultimoModeloTentado = "";
    let ultimoErroStatus = 0;
    let ultimoErroDetalhe = "";

    for (const modelo of MODELOS_GEMINI_EM_ORDEM) {
      ultimoModeloTentado = modelo;
      const respostaModelo = await chamarGeminiComRetentativa(
        `https://generativelanguage.googleapis.com/v1beta/models/${modelo}:generateContent?key=${apiKey}`,
        { method: "POST", headers: { "Content-Type": "application/json" }, body: corpoRequisicaoGemini },
      );
      if (respostaModelo.ok) {
        respostaOk = respostaModelo;
        break;
      }
      let corpoErro: Record<string, unknown> = {};
      try {
        corpoErro = await respostaModelo.json();
      } catch {
        // Resposta sem corpo JSON (ex.: página de erro de gateway) — segue com a mensagem padrão abaixo.
      }
      ultimoErroStatus = respostaModelo.status;
      ultimoErroDetalhe = ocultarChave(
        String((corpoErro?.error as Record<string, unknown>)?.message || "Falha na chamada da API."),
        apiKey,
      );
      console.error(`Gemini (modelo "${modelo}") falhou ao sugerir o memorial:`, respostaModelo.status, ultimoErroDetalhe);
    }

    if (!respostaOk) {
      if (ultimoErroStatus === 503 || ultimoErroStatus === 429) {
        return Response.json(
          { error: "O serviço de IA (Gemini, nível gratuito) está temporariamente sobrecarregado ou com limite atingido. Aguarde um instante e tente novamente." },
          { status: 503, headers: corsHeaders },
        );
      }
      return Response.json(
        { error: `Não foi possível gerar a sugestão com nenhum modelo de IA disponível (último modelo tentado: "${ultimoModeloTentado}", erro ${ultimoErroStatus}: ${ultimoErroDetalhe}).` },
        { status: 502, headers: corsHeaders },
      );
    }

    const resultado = await respostaOk.json();
    const texto = resultado?.candidates?.[0]?.content?.parts?.[0]?.text;
    const motivoTermino = resultado?.candidates?.[0]?.finishReason;
    let parseado: Record<string, unknown> = {};
    try {
      parseado = JSON.parse(texto || "{}");
    } catch (erroParse) {
      console.error("Falha ao interpretar JSON da sugestão do memorial:", erroParse, "finishReason:", motivoTermino, texto);
      // MAX_TOKENS = a resposta foi cortada no meio por estourar o limite de
      // saída (ver comentário no maxOutputTokens acima) — mensagem diferente
      // pra facilitar diagnosticar se acontecer de novo com um contrato
      // ainda maior, em vez de cair sempre na mesma mensagem genérica.
      const motivo =
        motivoTermino === "MAX_TOKENS"
          ? "A sugestão ficou grande demais (contrato com muitos itens/custos) e foi cortada antes de terminar."
          : "Não foi possível interpretar a sugestão gerada.";
      return Response.json({ error: `${motivo} Tente novamente.` }, { status: 502, headers: corsHeaders });
    }

    // idsPermitidos/itensPorId servem tanto pra validar "blocos" quanto
    // "itens" abaixo: um bloco só pode existir se apontar pra um item que
    // está de fato na lista 2 enviada (pedido do usuário em 11/12/2026:
    // "itens que não tem na planilha não precisam entrar no memorial de
    // cálculo") — o título do bloco também vem DESSE item (código +
    // descrição reais), nunca de um texto livre que a IA tenha inventado.
    const idsPermitidos = new Set(itensValidos.map((item) => item.id));
    const itensPorId = new Map(itensValidos.map((item) => [item.id, item]));

    const blocosBrutos = Array.isArray(parseado?.blocos) ? parseado.blocos : [];
    const idsUsadosBlocos = new Set<string>();
    const blocos = blocosBrutos
      .map((bloco: { contrato_item_id?: string; colunas?: string[]; linhas?: { rotulo?: string }[] }) => {
        const id = String(bloco?.contrato_item_id ?? "");
        const item = itensPorId.get(id);
        if (!item || idsUsadosBlocos.has(id)) return null;

        const colunas = Array.isArray(bloco?.colunas)
          ? bloco.colunas.map((coluna) => textoOuVazio(coluna, 40)).filter(Boolean).slice(0, LIMITE_COLUNAS_POR_BLOCO)
          : [];
        if (!colunas.length) return null;

        const rotulos = (Array.isArray(bloco?.linhas) ? bloco.linhas : [])
          .map((linha) => textoOuVazio(linha?.rotulo, 200))
          .filter(Boolean)
          .slice(0, LIMITE_LINHAS_POR_BLOCO);
        // Este Edge Function nunca recebe medidas reais de campo (comprimento,
        // largura, altura etc.) — então os valores das linhas são sempre
        // null, nunca um número vindo da resposta da IA. É só o molde da
        // tabela, pronto pro usuário preencher depois de medir no local.
        const linhas = (rotulos.length ? rotulos : ["Trecho 1"]).map((rotulo) => ({
          rotulo,
          valores: colunas.map(() => null),
        }));

        idsUsadosBlocos.add(id);
        const titulo = `${item.codigo ? item.codigo + " — " : ""}${item.descricao}`.slice(0, 200);
        return { contrato_item_id: id, titulo, colunas, linhas };
      })
      .filter(Boolean)
      .slice(0, LIMITE_BLOCOS_RESPOSTA);

    const idsUsadosItens = new Set<string>();
    const itensBrutos = Array.isArray(parseado?.itens) ? parseado.itens : [];
    const itensSugeridos = itensBrutos
      .map((item: { contrato_item_id?: string; quantidade_periodo_sugerida?: number; justificativa?: string }) => {
        const id = String(item?.contrato_item_id ?? "");
        if (!idsPermitidos.has(id) || idsUsadosItens.has(id)) return null;
        const quantidade = Number(item?.quantidade_periodo_sugerida);
        if (!Number.isFinite(quantidade) || quantidade < 0) return null;
        idsUsadosItens.add(id);
        return {
          contrato_item_id: id,
          quantidade_periodo_sugerida: quantidade,
          justificativa: textoOuVazio(item?.justificativa, 300),
        };
      })
      .filter(Boolean)
      .slice(0, LIMITE_ITENS_RESPOSTA);

    return Response.json({ blocos, itens: itensSugeridos }, { headers: corsHeaders });
  } catch (error) {
    console.error("Memorial suggestion function error:", error);
    return Response.json({ error: "Não foi possível gerar a sugestão do memorial de cálculo." }, { status: 500, headers: corsHeaders });
  }
});
