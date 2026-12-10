// Gera o RASCUNHO do texto do "Relatório Fotográfico Final" do contrato
// (título curto + parágrafo descritivo de cada medição, usados na seção
// "Descritivo dos serviços executados" e na faixa colorida da galeria de
// fotos) — pedido do usuário em 10/12/2026, a partir de um modelo de
// relatório final que ele já produz manualmente para a CASAN.
//
// Importante: isto é só um RASCUNHO. O texto volta para o navegador, onde o
// usuário revisa e edita antes de ser salvo em `medicoes` e usado no Word —
// nunca é inserido direto num documento técnico que vai para a fiscalização
// sem alguém ver antes.
//
// Usa o mesmo modelo/API (OpenAI, gpt-4.1-mini, resposta em JSON) já usado
// em gerar-legendas-fotos/index.ts para escrever texto em português no
// padrão de relatório de obra — aqui é só texto (as legendas das fotos já
// descrevem o que aparece em cada imagem), sem precisar reenviar as fotos.
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const LIMITE_MEDICOES = 30;
const LIMITE_LEGENDAS_POR_MEDICAO = 150;
const LIMITE_CARACTERES_LEGENDA = 240;

type MedicaoEntrada = { id: string | number; numero?: number; legendas?: string[] };

function textoOuVazio(valor: unknown, limite: number): string {
  return typeof valor === "string" ? valor.trim().slice(0, limite) : "";
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (request.method !== "POST") {
    return Response.json({ error: "Método não permitido." }, { status: 405, headers: corsHeaders });
  }

  const apiKey = Deno.env.get("OPENAI_API_KEY");
  if (!apiKey) {
    return Response.json({ error: "A chave OPENAI_API_KEY não foi configurada na Edge Function." }, { status: 500, headers: corsHeaders });
  }

  try {
    const body = await request.json();
    const contrato = body?.contrato as { numero?: string; nome?: string } | undefined;
    const medicoesEntrada = body?.medicoes as MedicaoEntrada[] | undefined;

    if (!Array.isArray(medicoesEntrada) || medicoesEntrada.length < 1 || medicoesEntrada.length > LIMITE_MEDICOES) {
      return Response.json(
        { error: `Envie de 1 a ${LIMITE_MEDICOES} medições por chamada.` },
        { status: 400, headers: corsHeaders },
      );
    }

    const medicoesValidas = medicoesEntrada
      .map((medicao) => {
        const id = textoOuVazio(medicao?.id, 40) || (Number.isFinite(Number(medicao?.id)) ? String(medicao.id) : "");
        const legendas = Array.isArray(medicao?.legendas)
          ? medicao.legendas
              .map((legenda) => textoOuVazio(legenda, LIMITE_CARACTERES_LEGENDA))
              .filter(Boolean)
              .slice(0, LIMITE_LEGENDAS_POR_MEDICAO)
          : [];
        return { id, numero: Number(medicao?.numero) || 0, legendas };
      })
      .filter((medicao) => medicao.id && medicao.legendas.length > 0);

    if (!medicoesValidas.length) {
      return Response.json(
        { error: "Nenhuma das medições enviadas tem legendas de fotos para gerar o rascunho." },
        { status: 422, headers: corsHeaders },
      );
    }

    const contratoDescricao = textoOuVazio(contrato?.numero, 60)
      ? `Contrato ${textoOuVazio(contrato?.numero, 60)}${textoOuVazio(contrato?.nome, 160) ? " — " + textoOuVazio(contrato?.nome, 160) : ""}`
      : "";

    const instrucoes = [
      "Você ajuda uma construtora (La Forte Engenharia) a redigir o RASCUNHO do relatório fotográfico final de um contrato de obras civis, para entregar à fiscalização do contratante.",
      contratoDescricao ? `Contrato em questão: ${contratoDescricao}.` : "",
      "Você recebe, para cada medição já registrada, a lista de legendas que o usuário já escreveu em cada foto daquela medição (na ordem em que aparecem no relatório). A partir SOMENTE dessas legendas, escreva, para cada medição:",
      '- "titulo": frase curta (até 90 caracteres), começando com letra maiúscula, resumindo o principal serviço executado naquela medição — vai virar o título de uma seção do relatório (ex.: "Estação elevatória e roçada de talude").',
      '- "descritivo": um parágrafo (de 3 a 6 frases), em português formal, na terceira pessoa, no padrão de relatórios técnicos de obra, explicando os serviços executados naquela medição.',
      "Regras importantes:",
      "- Baseie-se exclusivamente no que as legendas descrevem; não invente materiais, métodos, medidas, datas ou causas que não estejam nelas.",
      "- Não repita as legendas literalmente — escreva um texto corrido que as sintetize.",
      "- Não repita o mesmo texto de uma medição em outra, mesmo que os serviços sejam parecidos.",
      "- Nunca mencione \"foto\", \"legenda\", \"imagem\" ou numeração de fotos no texto.",
      'Retorne JSON estrito, sem comentários, no formato exato: {"medicoes":[{"id":"id recebido","titulo":"","descritivo":""}]}, com exatamente um item para cada id recebido, na mesma ordem em que foram enviados.',
    ].filter(Boolean).join("\n");

    const corpoMedicoes = medicoesValidas
      .map((medicao) => `Medição ${String(medicao.numero).padStart(2, "0")} (id ${medicao.id}):\n` +
        medicao.legendas.map((legenda, indice) => `  ${indice + 1}. ${legenda}`).join("\n"))
      .join("\n\n");

    const resposta = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "gpt-4.1-mini",
        messages: [
          { role: "user", content: `${instrucoes}\n\nMedições:\n\n${corpoMedicoes}` },
        ],
        response_format: { type: "json_object" },
        max_completion_tokens: 4000,
      }),
    });

    const resultado = await resposta.json();
    if (!resposta.ok) {
      const detalhe = String(resultado?.error?.message || "Falha na chamada da API.")
        .replace(/sk-[A-Za-z0-9_-]+/g, "[chave ocultada]");
      console.error("Descriptive draft request failed:", resposta.status, detalhe);
      return Response.json({ error: `OpenAI (${resposta.status}): ${detalhe}` }, { status: 502, headers: corsHeaders });
    }

    const texto = resultado?.choices?.[0]?.message?.content;
    let parseado: Record<string, unknown> = {};
    try {
      parseado = JSON.parse(texto || "{}");
    } catch (erroParse) {
      console.error("Falha ao interpretar JSON do rascunho:", erroParse, texto);
      return Response.json({ error: "Não foi possível interpretar o rascunho gerado. Tente novamente." }, { status: 502, headers: corsHeaders });
    }

    const idsPermitidos = new Set(medicoesValidas.map((medicao) => medicao.id));
    const medicoesBrutas = Array.isArray(parseado?.medicoes) ? parseado.medicoes : [];
    const medicoesResultado = medicoesBrutas
      .map((item: { id?: string; titulo?: string; descritivo?: string }) => {
        const id = String(item?.id ?? "");
        if (!idsPermitidos.has(id)) return null;
        const titulo = textoOuVazio(item?.titulo, 160);
        const descritivo = textoOuVazio(item?.descritivo, 1200);
        if (!titulo && !descritivo) return null;
        return { id, titulo, descritivo };
      })
      .filter(Boolean);

    return Response.json({ medicoes: medicoesResultado }, { headers: corsHeaders });
  } catch (error) {
    console.error("Descriptive draft function error:", error);
    return Response.json({ error: "Não foi possível gerar o rascunho do descritivo." }, { status: 500, headers: corsHeaders });
  }
});
