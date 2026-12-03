const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

// Categorias fixas usadas em Custos (CustosFrente.jsx). Mantenha em sincronia.
const CATEGORIAS_CUSTO = [
  "Alvenaria",
  "Concreto",
  "Ferro",
  "Aço",
  "Pintura",
  "Serviços Gerais",
  "Hidráulica",
  "Impermeabilização",
  "Madeira",
  "Esquadrias",
  "Serralheria",
  "Móveis",
  "Elétrica",
  "Ferramentas",
  "Segurança/EPI",
  "Combustível",
  "Alimentação",
  "Mão de obra",
  "Aluguel",
  "Impostos",
  "Terceirizados",
  "Outros",
];

const LIMITE_CARACTERES_PDF = 24_000_000; // ~18 MB de PDF em base64.
const LIMITE_ITENS = 80;

function numeroOuNulo(valor: unknown): number | null {
  const numero = Number(valor);
  return Number.isFinite(numero) ? numero : null;
}

function textoOuVazio(valor: unknown, limite: number): string {
  return typeof valor === "string" ? valor.trim().slice(0, limite) : "";
}

function aguardar(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// O nível gratuito do Gemini volta e meia responde 503 ("sobrecarregado,
// tente novamente") ou 429 (limite momentâneo) — tentamos de novo sozinhos
// algumas vezes antes de desistir deste modelo e passar para o próximo
// da lista (ver MODELOS_GEMINI_EM_ORDEM).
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

// A Google já renomeou/descontinuou o modelo "flash" gratuito mais de uma
// vez sem aviso prévio (ex.: "gemini-2.5-flash" parou de responder para
// chaves novas em 24/11/2026, e tivemos que trocar para "gemini-3.8-flash").
// Em vez de depender de um único nome fixo — que quebra a importação de
// nota fiscal inteira assim que a Google troca de novo — tentamos uma
// lista de modelos candidatos nesta ordem; o primeiro que responder OK é
// usado. Isso cobre tanto o caso de um nome ter sido descontinuado quanto
// o caso de um modelo específico não estar disponível no nível gratuito
// desta chave.
const MODELOS_GEMINI_EM_ORDEM = [
  "gemini-3.8-flash",
  "gemini-flash-latest",
  "gemini-3-flash-preview",
  "gemini-3.1-flash-lite",
];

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
    const arquivo = body?.arquivo as { nome?: string; dataUrl?: string } | undefined;

    if (
      !arquivo ||
      typeof arquivo.dataUrl !== "string" ||
      arquivo.dataUrl.length > LIMITE_CARACTERES_PDF ||
      !/^data:application\/pdf;base64,/i.test(arquivo.dataUrl)
    ) {
      return Response.json({ error: "Envie um único arquivo PDF válido (limite de 18 MB)." }, { status: 400, headers: corsHeaders });
    }

    const nomeArquivo = textoOuVazio(arquivo.nome, 120) || "nota-fiscal.pdf";

    const instrucoes = [
      "Você recebeu o PDF de uma nota fiscal (NF-e) brasileira de uma obra de construção civil.",
      "Leia o documento e extraia os dados em JSON estrito, sem comentários, no formato exato:",
      '{"nota":{"numero":"","data":"AAAA-MM-DD","fornecedor":""},"itens":[{"descricao":"","quantidade":0,"unidade":"","valor_unitario":0,"valor_total":0,"categoria_sugerida":""}]}',
      "Regras:",
      "- \"numero\": número da nota fiscal (apenas os dígitos relevantes, sem série se não houver certeza).",
      "- \"data\": data de emissão da nota, no formato AAAA-MM-DD. Se não encontrar, use string vazia.",
      "- \"fornecedor\": nome ou razão social de quem emitiu a nota (o vendedor/prestador), não o destinatário.",
      "- \"itens\": um item para cada produto ou serviço listado na nota (não agrupe itens diferentes).",
      "- \"quantidade\", \"valor_unitario\" e \"valor_total\" devem ser números (use ponto decimal, nunca vírgula, e nunca formate como moeda).",
      "- Se a nota não informar valor unitário mas informar valor total e quantidade, calcule o valor unitário.",
      "- \"unidade\" é a unidade comercial do item (ex.: un, m, m², kg, cx, pç, h). Se não houver, use \"un\".",
      `- "categoria_sugerida" deve ser exatamente uma destas opções, a que melhor combinar com a descrição do item: ${CATEGORIAS_CUSTO.join(", ")}. Se não tiver certeza, use "Outros".`,
      "Não invente itens que não estão na nota. Não inclua texto fora do JSON.",
    ].join("\n");

    // Usamos o Gemini (nível gratuito do Google) em vez da OpenAI para este
    // recurso não gerar custo: o modelo "flash" tem uso gratuito dentro de
    // limites bem acima do volume esperado aqui (algumas notas por semana).
    const dadosBase64 = arquivo.dataUrl.replace(/^data:application\/pdf;base64,/i, "");

    const corpoRequisicaoGemini = JSON.stringify({
      contents: [
        {
          parts: [
            { text: instrucoes },
            { inline_data: { mime_type: "application/pdf", data: dadosBase64 } },
          ],
        },
      ],
      generationConfig: {
        response_mime_type: "application/json",
        maxOutputTokens: 8192,
      },
    });

    // Tenta cada modelo candidato em ordem até um responder OK. Guardamos o
    // último erro (de texto e status) para, se todos falharem, devolver uma
    // mensagem específica em vez do genérico "non-2xx status code".
    let respostaOk: Response | null = null;
    let modeloUsado = "";
    let ultimoModeloTentado = "";
    let ultimoErroStatus = 0;
    let ultimoErroDetalhe = "";

    for (const modelo of MODELOS_GEMINI_EM_ORDEM) {
      ultimoModeloTentado = modelo;
      const respostaModelo = await chamarGeminiComRetentativa(
        `https://generativelanguage.googleapis.com/v1beta/models/${modelo}:generateContent?key=${apiKey}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: corpoRequisicaoGemini,
        },
      );

      if (respostaModelo.ok) {
        respostaOk = respostaModelo;
        modeloUsado = modelo;
        break;
      }

      let corpoErro: Record<string, unknown> = {};
      try {
        corpoErro = await respostaModelo.json();
      } catch {
        // Resposta sem corpo JSON (ex.: página de erro de gateway) — segue
        // com a mensagem padrão abaixo.
      }
      ultimoErroStatus = respostaModelo.status;
      ultimoErroDetalhe = ocultarChave(
        String((corpoErro?.error as Record<string, unknown>)?.message || "Falha na chamada da API."),
        apiKey,
      );
      console.error(`Gemini (modelo "${modelo}") falhou:`, respostaModelo.status, ultimoErroDetalhe);
    }

    if (!respostaOk) {
      if (ultimoErroStatus === 503 || ultimoErroStatus === 429) {
        return Response.json(
          { error: "O serviço de IA (Gemini, nível gratuito) está temporariamente sobrecarregado ou com limite atingido. Aguarde um instante e tente novamente." },
          { status: 503, headers: corsHeaders },
        );
      }
      return Response.json(
        { error: `Não foi possível processar a nota fiscal com nenhum modelo de IA disponível (último modelo tentado: "${ultimoModeloTentado}", erro ${ultimoErroStatus}: ${ultimoErroDetalhe}).` },
        { status: 502, headers: corsHeaders },
      );
    }

    console.log(`Nota fiscal "${nomeArquivo}" processada com o modelo Gemini "${modeloUsado}".`);

    const resultado = await respostaOk.json();

    const texto = resultado?.candidates?.[0]?.content?.parts?.[0]?.text;
    let parseado: Record<string, unknown> = {};
    try {
      parseado = JSON.parse(texto || "{}");
    } catch (erroParse) {
      console.error("Falha ao interpretar JSON retornado pelo Gemini:", erroParse, texto);
      return Response.json({ error: "Não foi possível interpretar os dados extraídos da nota. Tente novamente." }, { status: 502, headers: corsHeaders });
    }

    const notaBruta = parseado?.nota as Record<string, unknown> | undefined;
    const nota = {
      numero: textoOuVazio(notaBruta?.numero, 80),
      data: /^\d{4}-\d{2}-\d{2}$/.test(String(notaBruta?.data || "")) ? String(notaBruta?.data) : "",
      fornecedor: textoOuVazio(notaBruta?.fornecedor, 160),
    };

    const itensBrutos = Array.isArray(parseado?.itens) ? parseado.itens : [];
    const itens = itensBrutos
      .slice(0, LIMITE_ITENS)
      .map((itemBruto: Record<string, unknown>) => {
        const descricao = textoOuVazio(itemBruto?.descricao, 160);
        if (!descricao) return null;

        const quantidade = numeroOuNulo(itemBruto?.quantidade) ?? 1;
        let valorUnitario = numeroOuNulo(itemBruto?.valor_unitario);
        let valorTotal = numeroOuNulo(itemBruto?.valor_total);
        if (valorUnitario == null && valorTotal != null && quantidade > 0) valorUnitario = valorTotal / quantidade;
        if (valorTotal == null && valorUnitario != null) valorTotal = valorUnitario * quantidade;
        if (valorUnitario == null || valorTotal == null) return null;

        const categoriaSugerida = CATEGORIAS_CUSTO.includes(String(itemBruto?.categoria_sugerida))
          ? String(itemBruto.categoria_sugerida)
          : "Outros";

        return {
          descricao,
          unidade: textoOuVazio(itemBruto?.unidade, 20) || "un",
          quantidade: quantidade > 0 ? quantidade : 1,
          valor_unitario: Math.round(valorUnitario * 100) / 100,
          valor_total: Math.round(valorTotal * 100) / 100,
          categoria_sugerida: categoriaSugerida,
        };
      })
      .filter(Boolean);

    if (!itens.length) {
      return Response.json({ error: "Não foi possível identificar itens com valores nesta nota fiscal. Confira o arquivo e tente novamente." }, { status: 422, headers: corsHeaders });
    }

    return Response.json({ nota, itens }, { headers: corsHeaders });
  } catch (error) {
    console.error("Invoice function error:", error);
    return Response.json({ error: "Não foi possível processar a nota fiscal enviada." }, { status: 500, headers: corsHeaders });
  }
});
