import "jsr:@supabase/functions-js/edge-runtime.d.ts";

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

// =====================================================================
// FUNÇÃO PÚBLICA DO QUADRO (link de compartilhamento) — 18/12/2026
// =====================================================================
//
// Permite que alguém de fora da empresa (ex.: o fiscal do contrato) veja
// um quadro específico e registre pendências, sem precisar de login no
// sistema. O acesso é só pelo token de compartilhamento do quadro
// (quadros.token_publico), que só existe quando o quadro está com o
// link ativado (quadros.link_publico_ativo = true).
//
// Esta função NÃO verifica JWT (verify_jwt = false no deploy — ver
// supabase/config.toml), porque é chamada por gente sem conta no
// sistema. Por isso ela mesma faz toda a validação, usando a service
// role key (que nunca é exposta ao navegador) para ler/escrever direto
// no banco, sem depender das políticas de RLS (que só liberam acesso a
// usuários autenticados do sistema).
//
// Cards criados por aqui ficam marcados em criado_por_externo (nome
// que a pessoa digitou, já que não existe conta/usuário). Só é permitido
// mover entre colunas os cards que tiverem criado_por_externo preenchido
// — ou seja, as pendências registradas pelo próprio fiscal — nunca os
// cards internos da equipe.
// =====================================================================

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const BUCKET_ANEXOS = "quadro-anexos";
const LIMITE_ANEXO_BYTES = 6 * 1024 * 1024; // 6 MB (upload vai em base64 no corpo da requisição)

function respostaJson(corpo, status = 200) {
  return new Response(JSON.stringify(corpo), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const corpo = await req.json();
    const { acao, token } = corpo;

    if (!token) {
      return respostaJson({ erro: "Link inválido." }, 400);
    }

    const supabaseAdmin = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? ""
    );

    const { data: quadro, error: erroQuadro } = await supabaseAdmin
      .from("quadros")
      .select("id, nome, link_publico_ativo")
      .eq("token_publico", token)
      .maybeSingle();

    if (erroQuadro) {
      console.error("Erro ao validar token do quadro:", erroQuadro);
      return respostaJson({ erro: "Não foi possível validar o link." }, 500);
    }

    if (!quadro || !quadro.link_publico_ativo) {
      return respostaJson({ erro: "Este link é inválido ou foi desativado." }, 404);
    }

    // ===================================================================
    // CARREGAR: devolve colunas, cards, checklist e anexos do quadro
    // ===================================================================

    if (acao === "carregar") {
      const { data: colunas, error: erroColunas } = await supabaseAdmin
        .from("quadro_colunas")
        .select("id, nome, ordem")
        .eq("quadro_id", quadro.id)
        .order("ordem", { ascending: true });
      if (erroColunas) throw erroColunas;

      const colunaIds = (colunas || []).map((c) => c.id);
      let cards = [];
      if (colunaIds.length) {
        const { data, error: erroCards } = await supabaseAdmin
          .from("quadro_cards")
          .select("id, coluna_id, titulo, descricao, responsavel_id, data_prazo, ordem, criado_por, criado_por_externo")
          .in("coluna_id", colunaIds)
          .order("ordem", { ascending: true });
        if (erroCards) throw erroCards;
        cards = data || [];
      }

      const idsPerfis = [...new Set(cards.flatMap((c) => [c.responsavel_id, c.criado_por]).filter(Boolean))];
      let nomesPorId = {};
      if (idsPerfis.length) {
        const { data: perfis } = await supabaseAdmin
          .from("perfis_usuarios")
          .select("id, nome, email")
          .in("id", idsPerfis);
        nomesPorId = Object.fromEntries((perfis || []).map((p) => [p.id, p.nome?.trim() || p.email]));
      }

      const cardIds = cards.map((c) => c.id);
      let checklist = [];
      let anexos = [];
      if (cardIds.length) {
        const [{ data: ck, error: erroCk }, { data: an, error: erroAn }] = await Promise.all([
          supabaseAdmin
            .from("quadro_checklist_itens")
            .select("id, card_id, texto, concluido, ordem")
            .in("card_id", cardIds)
            .order("ordem", { ascending: true }),
          supabaseAdmin
            .from("quadro_anexos")
            .select("id, card_id, nome_arquivo, caminho_storage, tamanho_bytes, created_at")
            .in("card_id", cardIds)
            .order("created_at", { ascending: true }),
        ]);
        if (erroCk) throw erroCk;
        if (erroAn) throw erroAn;
        checklist = ck || [];
        anexos = an || [];
      }

      const cardsParaFora = cards.map((c) => ({
        id: c.id,
        coluna_id: c.coluna_id,
        titulo: c.titulo,
        descricao: c.descricao,
        data_prazo: c.data_prazo,
        ordem: c.ordem,
        responsavel_nome: c.responsavel_id ? nomesPorId[c.responsavel_id] || null : null,
        criado_por_nome: c.criado_por ? nomesPorId[c.criado_por] || null : c.criado_por_externo,
        pode_mover: Boolean(c.criado_por_externo),
      }));

      return respostaJson({
        quadro: { nome: quadro.nome },
        colunas: colunas || [],
        cards: cardsParaFora,
        checklist,
        anexos: anexos.map((a) => ({ id: a.id, card_id: a.card_id, nome_arquivo: a.nome_arquivo, tamanho_bytes: a.tamanho_bytes })),
      });
    }

    // ===================================================================
    // CRIAR_CARD: registra uma nova pendência
    // ===================================================================

    if (acao === "criar_card") {
      const { coluna_id, titulo, descricao, data_prazo, nome_fiscal } = corpo;
      const tituloLimpo = (titulo || "").trim();
      const nomeLimpo = (nome_fiscal || "").trim();

      if (!tituloLimpo || !nomeLimpo) {
        return respostaJson({ erro: "Preencha seu nome e o título da pendência." }, 400);
      }

      const { data: coluna } = await supabaseAdmin
        .from("quadro_colunas")
        .select("id")
        .eq("id", coluna_id)
        .eq("quadro_id", quadro.id)
        .maybeSingle();
      if (!coluna) {
        return respostaJson({ erro: "Coluna inválida." }, 400);
      }

      const { data: existentes } = await supabaseAdmin.from("quadro_cards").select("ordem").eq("coluna_id", coluna_id);
      const proximaOrdem = existentes?.length ? Math.max(...existentes.map((c) => c.ordem)) + 1 : 1;

      const { data: novoCard, error: erroInsercao } = await supabaseAdmin
        .from("quadro_cards")
        .insert({
          coluna_id,
          titulo: tituloLimpo,
          descricao: (descricao || "").trim() || null,
          data_prazo: data_prazo || null,
          ordem: proximaOrdem,
          criado_por_externo: nomeLimpo,
        })
        .select("id, coluna_id, titulo, descricao, data_prazo, ordem")
        .single();

      if (erroInsercao) {
        console.error("Erro ao criar pendência:", erroInsercao);
        return respostaJson({ erro: "Não foi possível registrar a pendência." }, 500);
      }

      return respostaJson({
        card: { ...novoCard, criado_por_nome: nomeLimpo, responsavel_nome: null, pode_mover: true },
      });
    }

    // ===================================================================
    // MOVER_CARD: muda a coluna/ordem de um card criado pelo próprio link
    // ===================================================================

    if (acao === "mover_card") {
      const { card_id, coluna_destino_id, ordem } = corpo;

      const { data: card } = await supabaseAdmin
        .from("quadro_cards")
        .select("id, coluna_id, criado_por_externo")
        .eq("id", card_id)
        .maybeSingle();

      if (!card || !card.criado_por_externo) {
        return respostaJson({ erro: "Esta pendência não pode ser movida por aqui." }, 403);
      }

      const { data: colunaDestino } = await supabaseAdmin
        .from("quadro_colunas")
        .select("id")
        .eq("id", coluna_destino_id)
        .eq("quadro_id", quadro.id)
        .maybeSingle();
      if (!colunaDestino) {
        return respostaJson({ erro: "Coluna de destino inválida." }, 400);
      }

      const { error: erroMover } = await supabaseAdmin
        .from("quadro_cards")
        .update({ coluna_id: coluna_destino_id, ordem: ordem ?? 1 })
        .eq("id", card_id);

      if (erroMover) {
        console.error("Erro ao mover pendência:", erroMover);
        return respostaJson({ erro: "Não foi possível mover a pendência." }, 500);
      }

      return respostaJson({ ok: true });
    }

    // ===================================================================
    // REORDENAR: ajusta só o número de ordem de cards da mesma coluna
    // (necessário para manter a lista organizada depois de um arrastar)
    // ===================================================================

    if (acao === "reordenar") {
      const { itens } = corpo; // [{ id, ordem }]
      if (!Array.isArray(itens) || !itens.length) {
        return respostaJson({ erro: "Nada para reordenar." }, 400);
      }
      for (const item of itens) {
        const { error } = await supabaseAdmin.from("quadro_cards").update({ ordem: item.ordem }).eq("id", item.id);
        if (error) {
          console.error("Erro ao reordenar card:", error);
        }
      }
      return respostaJson({ ok: true });
    }

    // ===================================================================
    // ANEXAR_FOTO: envia uma foto (base64) para um card criado pelo link
    // ===================================================================

    if (acao === "anexar_foto") {
      const { card_id, nome_arquivo, tipo, conteudo_base64, nome_fiscal } = corpo;

      const { data: card } = await supabaseAdmin
        .from("quadro_cards")
        .select("id, criado_por_externo")
        .eq("id", card_id)
        .maybeSingle();
      if (!card || !card.criado_por_externo) {
        return respostaJson({ erro: "Não é possível anexar arquivos aqui." }, 403);
      }

      if (!conteudo_base64 || !nome_arquivo) {
        return respostaJson({ erro: "Arquivo inválido." }, 400);
      }

      let bytes;
      try {
        bytes = Uint8Array.from(atob(conteudo_base64), (c) => c.charCodeAt(0));
      } catch {
        return respostaJson({ erro: "Não foi possível ler o arquivo." }, 400);
      }

      if (bytes.length > LIMITE_ANEXO_BYTES) {
        return respostaJson({ erro: "O arquivo deve ter no máximo 6 MB." }, 400);
      }

      const caminho = `${card_id}/${Date.now()}-${nome_arquivo}`;
      const { error: erroUpload } = await supabaseAdmin.storage
        .from(BUCKET_ANEXOS)
        .upload(caminho, bytes, { contentType: tipo || "application/octet-stream" });
      if (erroUpload) {
        console.error("Erro ao enviar anexo:", erroUpload);
        return respostaJson({ erro: "Não foi possível enviar o arquivo." }, 500);
      }

      const { data: anexo, error: erroInsercao } = await supabaseAdmin
        .from("quadro_anexos")
        .insert({
          card_id,
          nome_arquivo,
          caminho_storage: caminho,
          tipo: tipo || null,
          tamanho_bytes: bytes.length,
          enviado_por_externo: (nome_fiscal || "").trim() || null,
        })
        .select("id, card_id, nome_arquivo, tamanho_bytes")
        .single();

      if (erroInsercao) {
        console.error("Erro ao registrar anexo:", erroInsercao);
        return respostaJson({ erro: "Não foi possível registrar o anexo." }, 500);
      }

      return respostaJson({ anexo });
    }

    // ===================================================================
    // BAIXAR_ANEXO: gera um link temporário para abrir/baixar um anexo
    // ===================================================================

    if (acao === "baixar_anexo") {
      const { anexo_id } = corpo;
      const { data: anexo } = await supabaseAdmin
        .from("quadro_anexos")
        .select("id, caminho_storage, card_id")
        .eq("id", anexo_id)
        .maybeSingle();
      if (!anexo) {
        return respostaJson({ erro: "Anexo não encontrado." }, 404);
      }

      const { data, error } = await supabaseAdmin.storage.from(BUCKET_ANEXOS).createSignedUrl(anexo.caminho_storage, 60);
      if (error || !data?.signedUrl) {
        console.error("Erro ao gerar link do anexo:", error);
        return respostaJson({ erro: "Não foi possível abrir o arquivo." }, 500);
      }
      return respostaJson({ url: data.signedUrl });
    }

    return respostaJson({ erro: "Ação desconhecida." }, 400);
  } catch (erro) {
    console.error("Erro inesperado na função quadro-publico:", erro);
    return respostaJson({ erro: "Erro inesperado. Tente novamente." }, 500);
  }
});
