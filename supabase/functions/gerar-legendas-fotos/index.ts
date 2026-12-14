// Sugere uma legenda curta e factual (em português) para cada foto de obra
// enviada — usado pelo botão "✨ Gerar legenda com IA" da tela de fotos
// (ModalFotos.jsx), tanto individual quanto em lote.
//
// Pedido do usuário em 10/12/2026: "teria como vincular você IA Claude ao
// app para gerar automaticamente para mim". Foi explicado que esta
// conversa (Claude/Cowork) não tem como ficar plugada diretamente no app, e
// que tanto a API da Anthropic quanto a da OpenAI são pagas. O usuário
// pediu algo grátis ("Eu preciso de algo grátis"), então trocamos de
// OpenAI para o Gemini (nível gratuito do Google), reaproveitando a mesma
// chave e o mesmo padrão de modelos-candidatos/retentativa já usados em
// processar-nota-fiscal/index.ts. O contrato de entrada/saída da função
// continua o mesmo de antes (só trocou o provedor por baixo), então nada
// mais no app precisa mudar sua forma de chamar esta função.
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

type ImageInput = { id: string; nome?: string; dataUrl: string };

const LIMITE_IMAGENS = 4;
const LIMITE_CARACTERES_DATA_URL = 12_000_000;

function aguardar(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Mesmo motivo de processar-nota-fiscal/index.ts: o nível gratuito do
// Gemini às vezes responde 503/429, e a Google já trocou o nome do modelo
// "flash" gratuito mais de uma vez sem aviso — por isso uma lista de
// modelos candidatos, na ordem de preferência, em vez de um nome fixo.
const MODELOS_GEMINI_EM_ORDEM = [
  "gemini-3.8-flash",
  "gemini-flash-latest",
  "gemini-3-flash-preview",
  "gemini-3.1-flash-lite",
];

// Erro visto pela usuária em 14/12/2026 ao gerar legendas em lote: "Edge
// Function returned a non-2xx status code". Os logs do Supabase mostraram
// response.headers.sb_error_code = "WORKER_RESOURCE_LIMIT" com
// execution_time_ms ≈ 149880 — ou seja, a função não chegou a lançar
// nenhum erro tratado, ela foi MORTA pela plataforma por estourar o limite
// de tempo de execução (~150s). Causa: cada chamada ao Gemini usava
// fetch() sem timeout nenhum, então se uma resposta demorasse ou a conexão
// ficasse pendurada, a função ficava presa ali — e, no pior caso, isso se
// repetia por até 4 modelos x 3 tentativas = 12 chamadas em sequência.
// Corrigido com (1) um timeout por chamada via AbortController, tratando
// timeout igual a 503/429 (tenta de novo / troca de modelo), e (2) um
// orçamento de tempo total para a função inteira, que interrompe as
// tentativas restantes e devolve uma mensagem clara em vez de deixar a
// plataforma matar a função sem explicação nenhuma pro usuário.
const TIMEOUT_POR_CHAMADA_MS = 20_000;
const ORCAMENTO_TOTAL_MS = 100_000;

async function chamarGeminiComRetentativa(
  url: string,
  opcoes: RequestInit,
  tempoRestanteMs: () => number,
  tentativas = 2,
): Promise<Response | null> {
  let ultimaResposta: Response | null = null;
  for (let tentativa = 1; tentativa <= tentativas; tentativa++) {
    if (tempoRestanteMs() < TIMEOUT_POR_CHAMADA_MS) break;
    const controlador = new AbortController();
    const temporizador = setTimeout(() => controlador.abort(), TIMEOUT_POR_CHAMADA_MS);
    try {
      const resposta = await fetch(url, { ...opcoes, signal: controlador.signal });
      if (resposta.status !== 503 && resposta.status !== 429) return resposta;
      ultimaResposta = resposta;
    } catch (erroFetch) {
      console.error(`Gemini: tentativa ${tentativa} falhou (timeout ou erro de rede):`, erroFetch instanceof Error ? erroFetch.message : erroFetch);
    } finally {
      clearTimeout(temporizador);
    }
    if (tentativa < tentativas && tempoRestanteMs() > TIMEOUT_POR_CHAMADA_MS) await aguardar(800 * tentativa);
  }
  return ultimaResposta;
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
    const imagens = body?.imagens as ImageInput[] | undefined;
    if (!Array.isArray(imagens) || imagens.length < 1 || imagens.length > LIMITE_IMAGENS) {
      return Response.json({ error: `Envie de 1 a ${LIMITE_IMAGENS} imagens por chamada.` }, { status: 400, headers: corsHeaders });
    }

    const partesImagens: Array<Record<string, unknown>> = [];
    for (const imagem of imagens) {
      const combinacao = /^data:(image\/(?:jpeg|jpg|png|webp|gif));base64,(.+)$/i.exec(
        typeof imagem?.dataUrl === "string" ? imagem.dataUrl : ""
      );
      if (!imagem?.id || !combinacao || imagem.dataUrl.length > LIMITE_CARACTERES_DATA_URL) {
        return Response.json({ error: "Uma das imagens está inválida ou excede o limite aceito." }, { status: 400, headers: corsHeaders });
      }
      const mimeType = combinacao[1].toLowerCase() === "image/jpg" ? "image/jpeg" : combinacao[1].toLowerCase();
      partesImagens.push({ text: `ID da próxima imagem: ${imagem.id}` });
      partesImagens.push({ inline_data: { mime_type: mimeType, data: combinacao[2] } });
    }

    // Pedido do usuário em 11/12/2026, ao ver a legenda de uma foto de
    // escavadeira sobre uma vala ("Escavadeira posicionada sobre vala com
    // tubulação e conexão flangeada expostas."): ele queria algo como
    // "Execução de escavação com escavadeira" — ou seja, nomear o SERVIÇO
    // sendo executado (padrão de relatório fotográfico de obra/RDO), não só
    // descrever os objetos parados na cena. Ajustado o prompt com exemplos
    // (few-shot) para fixar esse estilo, mantendo a regra de não inventar
    // nada que não dê para confirmar pela própria imagem.
    const instrucoes = `Você gera legendas para fotos de obra de uma construtora, no estilo usado em relatórios fotográficos de obra (RDO/memorial fotográfico). A legenda deve nomear o SERVIÇO ou ETAPA DE EXECUÇÃO retratado na foto, começando por uma ação (ex.: "Execução de escavação...", "Instalação de...", "Assentamento de...", "Reaterro de...", "Concretagem de...", "Montagem de..."), e não apenas descrever os objetos parados na cena. Baseie-se somente no que é visualmente observável — não invente serviço, material, medida ou causa que não dê para confirmar pela imagem —, mas interprete a cena como um profissional de obra faria, perguntando-se: "que atividade de execução está sendo retratada aqui?". Cite o equipamento ou material visível quando ajudar a identificar a atividade (ex.: "com escavadeira", "tubulação de PVC"). Seja curto, uma frase só. Não inclua o nome do arquivo.

Exemplos do estilo esperado:
- Foto de uma escavadeira sobre uma vala aberta com tubo exposto: "Execução de escavação com escavadeira para exposição de tubulação existente."
- Foto de um trabalhador conectando tubos de PVC: "Instalação de tubulação de PVC na rede de água."
- Foto de uma vala sendo fechada com terra: "Reaterro de vala após execução do serviço."

Retorne JSON no formato {"legendas":[{"id":"id recebido","legenda":"texto"}]}, com exatamente uma legenda para cada id fornecido, na mesma ordem em que as imagens foram enviadas.`;

    const corpoRequisicaoGemini = JSON.stringify({
      contents: [{ parts: [{ text: instrucoes }, ...partesImagens] }],
      generationConfig: { response_mime_type: "application/json", maxOutputTokens: 1200 },
    });

    const inicioExecucao = Date.now();
    const tempoRestanteMs = () => ORCAMENTO_TOTAL_MS - (Date.now() - inicioExecucao);

    let respostaOk: Response | null = null;
    let ultimoModeloTentado = "";
    let ultimoErroStatus = 0;
    let ultimoErroDetalhe = "";
    let estourouOrcamento = false;

    for (const modelo of MODELOS_GEMINI_EM_ORDEM) {
      if (tempoRestanteMs() < TIMEOUT_POR_CHAMADA_MS) {
        estourouOrcamento = true;
        break;
      }
      ultimoModeloTentado = modelo;
      const respostaModelo = await chamarGeminiComRetentativa(
        `https://generativelanguage.googleapis.com/v1beta/models/${modelo}:generateContent?key=${apiKey}`,
        { method: "POST", headers: { "Content-Type": "application/json" }, body: corpoRequisicaoGemini },
        tempoRestanteMs,
      );
      if (!respostaModelo) {
        // Nenhuma resposta em nenhuma tentativa (timeout ou erro de rede o tempo todo) — tenta o próximo modelo.
        ultimoErroStatus = 0;
        ultimoErroDetalhe = "Tempo esgotado ao esperar o Gemini responder.";
        continue;
      }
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
      console.error(`Gemini (modelo "${modelo}") falhou ao gerar legendas:`, respostaModelo.status, ultimoErroDetalhe);
    }

    if (!respostaOk) {
      if (estourouOrcamento || ultimoErroStatus === 0) {
        return Response.json(
          { error: "O serviço de IA (Gemini, nível gratuito) demorou demais para responder. Tente novamente com menos fotos de uma vez." },
          { status: 504, headers: corsHeaders },
        );
      }
      if (ultimoErroStatus === 503 || ultimoErroStatus === 429) {
        return Response.json(
          { error: "O serviço de IA (Gemini, nível gratuito) está temporariamente sobrecarregado ou com limite atingido. Aguarde um instante e tente novamente." },
          { status: 503, headers: corsHeaders },
        );
      }
      return Response.json(
        { error: `Não foi possível gerar as legendas com nenhum modelo de IA disponível (último modelo tentado: "${ultimoModeloTentado}", erro ${ultimoErroStatus}: ${ultimoErroDetalhe}).` },
        { status: 502, headers: corsHeaders },
      );
    }

    const resultado = await respostaOk.json();
    const texto = resultado?.candidates?.[0]?.content?.parts?.[0]?.text;
    let parseado: Record<string, unknown> = {};
    try {
      parseado = JSON.parse(texto || "{}");
    } catch (erroParse) {
      console.error("Falha ao interpretar JSON das legendas:", erroParse, texto);
      return Response.json({ error: "Não foi possível interpretar as legendas geradas. Tente novamente." }, { status: 502, headers: corsHeaders });
    }

    const idsPermitidos = new Set(imagens.map((imagem) => imagem.id));
    const legendas = Array.isArray(parseado?.legendas)
      ? parseado.legendas
          .filter((item: { id?: string; legenda?: string }) => idsPermitidos.has(String(item?.id)) && typeof item?.legenda === "string")
          .map((item: { id: string; legenda: string }) => ({ id: String(item.id), legenda: item.legenda.trim().slice(0, 240) }))
      : [];

    return Response.json({ legendas }, { headers: corsHeaders });
  } catch (error) {
    console.error("Caption function error:", error);
    return Response.json({ error: "Não foi possível processar as imagens enviadas." }, { status: 500, headers: corsHeaders });
  }
});
