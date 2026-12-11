import { useEffect, useMemo, useState } from "react";

import { supabase } from "../../services/supabase";
import { obterTokenDrive } from "../../services/driveAuth";
import { fetchComRetentativa } from "../../utils/fetchComRetentativa";
import { GOOGLE_DRIVE_SCRIPT_URL } from "../../config/googleDriveScript";

// =====================================================
// Memorial de cálculo de uma medição — mesma ideia da aba "Memorial" das
// planilhas oficiais da CASAN: um conjunto de blocos livres, um por
// local/serviço (ex.: "Poço Gramal", "Portão"), cada um com as colunas de
// medida que fizerem sentido para aquele bloco (Comp./Largura/Altura/Área,
// ou dias/horas, ou o que for) e linhas com os valores lançados. Não é um
// campo fixo por item do orçamento — é uma área de cálculo auxiliar da
// medição inteira, pedida pelo usuário em 04/12/2026.
//
// Pedido do usuário em 11/12/2026: o memorial precisa ser feito POR FRENTE
// (a Frente de verdade — o mesmo cadastro usado em Custos e em Fotos — não
// o rótulo de "frente" usado em MedicaoContrato.jsx para ETEs paralelas),
// porque os custos (produtos e serviços) de cada frente já existem
// organizados assim, e o app deve "conversar" com eles: mostrar o que foi
// lançado de custo naquela frente/medição e sugerir (por IA, sempre
// revisável — nunca grava sozinho) o que entra no memorial e quais itens
// lançar na planilha da medição.
// =====================================================

const LIMITE_ITENS_SUGESTAO = 1000;

function formatarNumero(valor, casas = 2) {
  return new Intl.NumberFormat("pt-BR", {
    minimumFractionDigits: 0,
    maximumFractionDigits: casas,
  }).format(Number(valor) || 0);
}

function formatarMoeda(valor) {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(Number(valor) || 0);
}

function gerarIdLocal() {
  return globalThis.crypto?.randomUUID?.() || (String(Date.now()) + "-" + Math.random().toString(16).slice(2));
}

function blocoVazio(frenteId) {
  return { chaveLocal: gerarIdLocal(), id: null, frente_id: frenteId ?? null, titulo: "", colunas: [], linhas: [], sugerido: false };
}

function linhaVazia(quantidadeColunas) {
  return { chaveLocal: gerarIdLocal(), id: null, rotulo: "", valores: Array(quantidadeColunas).fill("") };
}

export default function MedicaoMemorial({
  medicaoId,
  medicaoLabel,
  medicaoNumero,
  contratoNumero,
  contratoNome,
  itensContrato,
  edicaoAtual,
  alterarQuantidade,
  irParaPlanilha,
}) {
  const [blocos, setBlocos] = useState([]);
  const [carregando, setCarregando] = useState(true);
  const [erroCarregar, setErroCarregar] = useState("");
  const [salvando, setSalvando] = useState(false);
  const [erroSalvar, setErroSalvar] = useState("");
  const [sucessoSalvar, setSucessoSalvar] = useState(false);

  // ------------------- FRENTES VINCULADAS A ESTA MEDIÇÃO -------------------
  const [frentes, setFrentes] = useState([]);
  const [carregandoFrentes, setCarregandoFrentes] = useState(true);
  const [frenteSelecionadaId, setFrenteSelecionadaId] = useState(null); // null = "Geral" (sem frente)

  // ------------------- CUSTOS (PRODUTOS E SERVIÇOS) DA FRENTE NESTA MEDIÇÃO -------------------
  const [custosFrente, setCustosFrente] = useState([]);
  const [carregandoCustos, setCarregandoCustos] = useState(false);
  const [erroCustos, setErroCustos] = useState("");

  // ------------------- SUGESTÃO POR IA -------------------
  const [sugestao, setSugestao] = useState(null); // { blocos: [...], itens: [...] }
  const [carregandoSugestao, setCarregandoSugestao] = useState(false);
  const [erroSugestao, setErroSugestao] = useState("");
  const [blocosMarcados, setBlocosMarcados] = useState(() => new Set());
  const [itensMarcados, setItensMarcados] = useState(() => new Set());
  const [edicaoQuantidadeSugerida, setEdicaoQuantidadeSugerida] = useState({});
  const [itensAplicados, setItensAplicados] = useState(() => new Set());
  const [blocosAplicadosChave, setBlocosAplicadosChave] = useState(() => new Set());

  async function carregarMemorial() {
    setCarregando(true);
    setErroCarregar("");
    setSucessoSalvar(false);

    const { data: blocosData, error: erroBlocos } = await supabase
      .from("medicao_memorial_blocos")
      .select("id, medicao_id, frente_id, ordem, titulo, colunas, created_at")
      .eq("medicao_id", medicaoId)
      .order("ordem", { ascending: true });

    if (erroBlocos) {
      console.error("Erro ao carregar o memorial de cálculo:", erroBlocos);
      setErroCarregar("Não foi possível carregar o memorial de cálculo desta medição.");
      setBlocos([]);
      setCarregando(false);
      return;
    }

    const idsBlocos = (blocosData || []).map((bloco) => bloco.id);
    let linhasData = [];
    if (idsBlocos.length > 0) {
      const { data, error: erroLinhas } = await supabase
        .from("medicao_memorial_linhas")
        .select("id, bloco_id, ordem, rotulo, valores, created_at")
        .in("bloco_id", idsBlocos)
        .order("ordem", { ascending: true });
      if (erroLinhas) {
        console.error("Erro ao carregar as linhas do memorial de cálculo:", erroLinhas);
      } else {
        linhasData = data || [];
      }
    }

    const linhasPorBloco = new Map();
    linhasData.forEach((linha) => {
      if (!linhasPorBloco.has(linha.bloco_id)) linhasPorBloco.set(linha.bloco_id, []);
      linhasPorBloco.get(linha.bloco_id).push(linha);
    });

    setBlocos(
      (blocosData || []).map((bloco) => ({
        chaveLocal: gerarIdLocal(),
        id: bloco.id,
        frente_id: bloco.frente_id != null ? Number(bloco.frente_id) : null,
        titulo: bloco.titulo || "",
        colunas: Array.isArray(bloco.colunas) ? bloco.colunas : [],
        sugerido: false,
        linhas: (linhasPorBloco.get(bloco.id) || []).map((linha) => ({
          chaveLocal: gerarIdLocal(),
          id: linha.id,
          rotulo: linha.rotulo || "",
          valores: Array.isArray(linha.valores) ? linha.valores.map((v) => (v == null ? "" : String(v))) : [],
        })),
      }))
    );
    setCarregando(false);
  }

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (medicaoId) carregarMemorial();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [medicaoId]);

  // Frentes (de verdade — cadastro de Frentes) vinculadas a esta medição,
  // pelo mesmo vínculo (medicao_frentes) já usado em Custos > Frente para
  // achar as medições de uma frente. Contratos que ainda não usam Frentes
  // simplesmente não mostram o seletor nem a área de custos — o memorial
  // continua funcionando do jeito que já funcionava (um conjunto só, sem
  // frente_id).
  useEffect(() => {
    let ativo = true;
    async function carregarFrentesDaMedicao() {
      if (!medicaoId) {
        setFrentes([]);
        setCarregandoFrentes(false);
        return;
      }
      setCarregandoFrentes(true);
      try {
        const { data: vinculos, error: erroVinculos } = await supabase
          .from("medicao_frentes")
          .select("frente_id")
          .eq("medicao_id", medicaoId);
        if (erroVinculos) throw erroVinculos;

        const idsFrentes = [...new Set((vinculos || []).map((item) => Number(item.frente_id)))];
        if (!idsFrentes.length) {
          if (ativo) setFrentes([]);
          return;
        }

        const { data: frentesData, error: erroFrentesConsulta } = await supabase
          .from("frentes")
          .select("id,nome,drive_pasta_id")
          .in("id", idsFrentes)
          .order("nome", { ascending: true });
        if (erroFrentesConsulta) throw erroFrentesConsulta;
        if (ativo) setFrentes(frentesData || []);
      } catch (erro) {
        console.error("Não foi possível carregar as frentes desta medição:", erro);
        if (ativo) setFrentes([]);
      } finally {
        if (ativo) setCarregandoFrentes(false);
      }
    }
    carregarFrentesDaMedicao();
    return () => {
      ativo = false;
    };
  }, [medicaoId]);

  // Seleciona a primeira frente assim que a lista chega (ou "Geral" — null —
  // quando o contrato não tem nenhuma frente vinculada a esta medição).
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setFrenteSelecionadaId(frentes.length > 0 ? Number(frentes[0].id) : null);
    setSugestao(null);
    setErroSugestao("");
  }, [frentes, medicaoId]);

  const frenteSelecionada = frentes.find((frente) => Number(frente.id) === Number(frenteSelecionadaId)) || null;

  // Custos (produtos e serviços) lançados nesta frente e marcados com o
  // número desta medição — mesma planilha de custos por frente (Google
  // Drive) já usada em Custos > Frente, só filtrando pelo número da medição
  // aberta aqui. Só considera lançamentos já marcados com a medição (não
  // tenta adivinhar por data): é o mesmo campo que a tela de Custos grava
  // quando o usuário escolhe a medição ao lançar o custo.
  useEffect(() => {
    let ativo = true;
    async function carregarCustosDaFrente() {
      if (!frenteSelecionada?.drive_pasta_id || !medicaoNumero) {
        setCustosFrente([]);
        return;
      }
      setCarregandoCustos(true);
      setErroCustos("");
      try {
        const token = await obterTokenDrive();
        const parametros = new URLSearchParams({
          acao: "listar_custos",
          drive_pasta_id: String(frenteSelecionada.drive_pasta_id || ""),
          contrato_numero: String(contratoNumero || ""),
          frente_nome: String(frenteSelecionada.nome || ""),
          token,
        });
        const respostaHttp = await fetchComRetentativa(GOOGLE_DRIVE_SCRIPT_URL + "?" + parametros.toString());
        const resultado = await respostaHttp.json();
        if (!respostaHttp.ok || !resultado?.ok) {
          throw new Error(
            resultado?.erro_auth
              ? "Sua sessão expirou. Faça login novamente para continuar."
              : resultado?.erro || "Não foi possível consultar os custos no Drive."
          );
        }
        const lancamentos = Array.isArray(resultado.lancamentos) ? resultado.lancamentos : [];
        const daMedicao = lancamentos.filter((item) => Number(item.medicao_numero) === Number(medicaoNumero));
        if (ativo) setCustosFrente(daMedicao);
      } catch (erro) {
        console.error("Não foi possível carregar os custos desta frente/medição:", erro);
        if (ativo) {
          setCustosFrente([]);
          setErroCustos(erro.message || "Não foi possível consultar os custos desta frente.");
        }
      } finally {
        if (ativo) setCarregandoCustos(false);
      }
    }
    carregarCustosDaFrente();
    return () => {
      ativo = false;
    };
  }, [frenteSelecionada?.drive_pasta_id, frenteSelecionada?.nome, contratoNumero, medicaoNumero]);

  const valorTotalCustos = useMemo(
    () => custosFrente.reduce((soma, item) => soma + (item.valor != null ? Number(item.valor) || 0 : (Number(item.quantidade) || 1) * (Number(item.valor_unitario) || 0)), 0),
    [custosFrente]
  );

  // Legendas das fotos já selecionadas desta frente/medição (Relatórios
  // fotográficos — tabela relatorio_fotos, preenchida/gerada por lá) — pedido
  // do usuário em 11/12/2026: usar o texto das fotos, além dos custos, para a
  // sugestão da IA ficar mais correta. Só o texto (não as imagens): opção
  // escolhida por ser mais rápida e não precisar de novas chamadas de IA por
  // imagem.
  const [legendasFotosFrente, setLegendasFotosFrente] = useState([]);
  const [carregandoLegendasFotos, setCarregandoLegendasFotos] = useState(false);

  useEffect(() => {
    let ativo = true;
    async function carregarLegendasFotos() {
      if (!frenteSelecionada?.id || !medicaoId) {
        setLegendasFotosFrente([]);
        return;
      }
      setCarregandoLegendasFotos(true);
      try {
        const { data, error } = await supabase
          .from("relatorio_fotos")
          .select("legenda")
          .eq("frente_id", Number(frenteSelecionada.id))
          .eq("medicao_id", Number(medicaoId))
          .order("ordem", { ascending: true });
        if (error) throw error;
        const legendas = (data || []).map((item) => (item.legenda || "").trim()).filter(Boolean);
        if (ativo) setLegendasFotosFrente(legendas);
      } catch (erro) {
        console.error("Não foi possível carregar as legendas das fotos desta frente/medição:", erro);
        if (ativo) setLegendasFotosFrente([]);
      } finally {
        if (ativo) setCarregandoLegendasFotos(false);
      }
    }
    carregarLegendasFotos();
    return () => {
      ativo = false;
    };
  }, [frenteSelecionada?.id, medicaoId]);

  // =====================================================
  // SUGESTÃO POR IA (Gemini, nível gratuito) — pedido do usuário em
  // 11/12/2026. Nunca grava sozinha: só preenche um rascunho (blocos locais
  // do memorial, ainda não salvos, e a quantidade na aba Planilha, ainda não
  // salva) — quem salva de fato é sempre o usuário, nos botões que já
  // existiam.
  // =====================================================

  async function sugerirComIA() {
    if (carregandoSugestao || !custosFrente.length) return;
    setCarregandoSugestao(true);
    setErroSugestao("");
    setSugestao(null);

    try {
      const { data: sessaoAtual } = await supabase.auth.getSession();
      const tokenAcesso = sessaoAtual?.session?.access_token;
      if (!tokenAcesso) throw new Error("Sua sessão expirou. Faça login novamente para continuar.");

      const custosParaEnviar = custosFrente.map((item) => ({
        descricao: item.descricao || "",
        categoria: item.categoria || "",
        unidade: item.unidade || "",
        quantidade: Number(item.quantidade) || 0,
        valor_unitario: Number(item.valor_unitario) || 0,
        valor: item.valor != null ? Number(item.valor) : null,
        data: item.data || "",
      }));

      const itensParaEnviar = (itensContrato || []).slice(0, LIMITE_ITENS_SUGESTAO).map((item) => ({
        id: String(item.id),
        codigo: item.codigo || "",
        secao: item.secao || "",
        descricao: item.descricao || "",
        unidade: item.unidade || "",
        quantidade_contratada: Number(item.quantidade_contratada) || 0,
        quantidade_atual: Number(edicaoAtual?.[item.id]) || 0,
      }));

      const { data: resposta, error: erroFuncao } = await supabase.functions.invoke("sugerir-memorial-medicao", {
        body: {
          contrato: { numero: contratoNumero, nome: contratoNome },
          frente: { nome: frenteSelecionada?.nome || "" },
          medicao: { numero: medicaoNumero },
          custos: custosParaEnviar,
          itensContrato: itensParaEnviar,
          legendasFotos: legendasFotosFrente,
        },
        headers: { Authorization: `Bearer ${tokenAcesso}` },
      });

      if (erroFuncao) {
        let mensagem = erroFuncao.message || "Não foi possível gerar a sugestão.";
        try {
          const corpoErro = await erroFuncao.context?.json?.();
          if (corpoErro?.error) mensagem = corpoErro.error;
        } catch {
          // Resposta sem corpo JSON legível — mantém a mensagem padrão acima.
        }
        throw new Error(mensagem);
      }
      if (resposta?.error) throw new Error(resposta.error);

      const blocosSugeridos = resposta?.blocos || [];
      const itensSugeridos = resposta?.itens || [];

      setSugestao({ blocos: blocosSugeridos, itens: itensSugeridos });
      setBlocosMarcados(new Set(blocosSugeridos.map((_, indice) => indice)));
      setItensMarcados(new Set(itensSugeridos.map((item) => item.contrato_item_id)));
      const edicaoInicial = {};
      itensSugeridos.forEach((item) => {
        edicaoInicial[item.contrato_item_id] = String(item.quantidade_periodo_sugerida);
      });
      setEdicaoQuantidadeSugerida(edicaoInicial);
      setItensAplicados(new Set());
      setBlocosAplicadosChave(new Set());
    } catch (erro) {
      console.error("Erro ao sugerir o memorial de cálculo por IA:", erro);
      setErroSugestao(erro.message || "Não foi possível gerar a sugestão.");
    } finally {
      setCarregandoSugestao(false);
    }
  }

  function alternarBlocoMarcado(indice) {
    setBlocosMarcados((atual) => {
      const novo = new Set(atual);
      if (novo.has(indice)) novo.delete(indice);
      else novo.add(indice);
      return novo;
    });
  }

  function alternarItemMarcado(id) {
    setItensMarcados((atual) => {
      const novo = new Set(atual);
      if (novo.has(id)) novo.delete(id);
      else novo.add(id);
      return novo;
    });
  }

  // Acrescenta os blocos sugeridos marcados como blocos LOCAIS editáveis do
  // memorial (igual a quando o usuário clica em "+ Novo bloco") — continuam
  // sem salvar até o usuário clicar em "Salvar memorial de cálculo".
  function adicionarBlocosSugeridosAoMemorial() {
    if (!sugestao) return;
    const novosBlocos = sugestao.blocos
      .map((bloco, indice) => ({ bloco, indice }))
      .filter(({ indice }) => blocosMarcados.has(indice) && !blocosAplicadosChave.has(indice))
      .map(({ bloco, indice }) => ({
        chaveLocal: gerarIdLocal(),
        id: null,
        frente_id: frenteSelecionadaId,
        titulo: bloco.titulo,
        colunas: bloco.colunas,
        sugerido: true,
        linhas: bloco.linhas.map((linha) => ({
          chaveLocal: gerarIdLocal(),
          id: null,
          rotulo: linha.rotulo,
          valores: linha.valores.map((v) => (v == null ? "" : String(v))),
        })),
        __indiceSugestao: indice,
      }));

    if (!novosBlocos.length) return;
    setBlocos((atual) => [...atual, ...novosBlocos.map(({ __indiceSugestao: _d, ...resto }) => resto)]);
    setBlocosAplicadosChave((atual) => {
      const novo = new Set(atual);
      novosBlocos.forEach((bloco) => novo.add(bloco.__indiceSugestao));
      return novo;
    });
    setSucessoSalvar(false);
  }

  // Aplica a quantidade sugerida (já revisável no campo acima) a um item:
  // soma à quantidade já acumulada/preenchida e escreve no campo da aba
  // Planilha (edicaoAtual) — não grava no banco; quem grava é o botão
  // "💾 Salvar quantidades" que já existia na Planilha.
  function aplicarItemSugerido(item) {
    const quantidadeAtual = Number(edicaoAtual?.[item.contrato_item_id]) || 0;
    const incremento = Number(edicaoQuantidadeSugerida[item.contrato_item_id]);
    if (!Number.isFinite(incremento) || incremento < 0) return;
    alterarQuantidade(item.contrato_item_id, String(quantidadeAtual + incremento));
    setItensAplicados((atual) => new Set(atual).add(item.contrato_item_id));
  }

  function aplicarTodosOsItensMarcados() {
    if (!sugestao) return;
    sugestao.itens
      .filter((item) => itensMarcados.has(item.contrato_item_id) && !itensAplicados.has(item.contrato_item_id))
      .forEach((item) => aplicarItemSugerido(item));
  }

  // =====================================================
  // EDIÇÃO DOS BLOCOS (tudo local; só grava no banco ao clicar em Salvar)
  // =====================================================

  function adicionarBloco() {
    setSucessoSalvar(false);
    setBlocos((atual) => [...atual, blocoVazio(frenteSelecionadaId)]);
  }

  function removerBloco(chaveBloco) {
    const confirmar = window.confirm("Remover este bloco do memorial de cálculo?");
    if (!confirmar) return;
    setSucessoSalvar(false);
    setBlocos((atual) => atual.filter((bloco) => bloco.chaveLocal !== chaveBloco));
  }

  function alterarTituloBloco(chaveBloco, titulo) {
    setSucessoSalvar(false);
    setBlocos((atual) => atual.map((bloco) => (bloco.chaveLocal === chaveBloco ? { ...bloco, titulo } : bloco)));
  }

  function adicionarColuna(chaveBloco) {
    setSucessoSalvar(false);
    setBlocos((atual) =>
      atual.map((bloco) =>
        bloco.chaveLocal === chaveBloco
          ? {
              ...bloco,
              colunas: [...bloco.colunas, ""],
              linhas: bloco.linhas.map((linha) => ({ ...linha, valores: [...linha.valores, ""] })),
            }
          : bloco
      )
    );
  }

  function removerColuna(chaveBloco, indiceColuna) {
    setSucessoSalvar(false);
    setBlocos((atual) =>
      atual.map((bloco) =>
        bloco.chaveLocal === chaveBloco
          ? {
              ...bloco,
              colunas: bloco.colunas.filter((_, indice) => indice !== indiceColuna),
              linhas: bloco.linhas.map((linha) => ({
                ...linha,
                valores: linha.valores.filter((_, indice) => indice !== indiceColuna),
              })),
            }
          : bloco
      )
    );
  }

  function alterarNomeColuna(chaveBloco, indiceColuna, nome) {
    setSucessoSalvar(false);
    setBlocos((atual) =>
      atual.map((bloco) =>
        bloco.chaveLocal === chaveBloco
          ? { ...bloco, colunas: bloco.colunas.map((coluna, indice) => (indice === indiceColuna ? nome : coluna)) }
          : bloco
      )
    );
  }

  function adicionarLinha(chaveBloco) {
    setSucessoSalvar(false);
    setBlocos((atual) =>
      atual.map((bloco) => (bloco.chaveLocal === chaveBloco ? { ...bloco, linhas: [...bloco.linhas, linhaVazia(bloco.colunas.length)] } : bloco))
    );
  }

  function removerLinha(chaveBloco, chaveLinha) {
    setSucessoSalvar(false);
    setBlocos((atual) =>
      atual.map((bloco) =>
        bloco.chaveLocal === chaveBloco ? { ...bloco, linhas: bloco.linhas.filter((linha) => linha.chaveLocal !== chaveLinha) } : bloco
      )
    );
  }

  function alterarRotuloLinha(chaveBloco, chaveLinha, rotulo) {
    setSucessoSalvar(false);
    setBlocos((atual) =>
      atual.map((bloco) =>
        bloco.chaveLocal === chaveBloco
          ? { ...bloco, linhas: bloco.linhas.map((linha) => (linha.chaveLocal === chaveLinha ? { ...linha, rotulo } : linha)) }
          : bloco
      )
    );
  }

  function alterarValorLinha(chaveBloco, chaveLinha, indiceColuna, valor) {
    setSucessoSalvar(false);
    setBlocos((atual) =>
      atual.map((bloco) =>
        bloco.chaveLocal === chaveBloco
          ? {
              ...bloco,
              linhas: bloco.linhas.map((linha) =>
                linha.chaveLocal === chaveLinha
                  ? { ...linha, valores: linha.valores.map((v, indice) => (indice === indiceColuna ? valor : v)) }
                  : linha
              ),
            }
          : bloco
      )
    );
  }

  function somaColuna(bloco, indiceColuna) {
    return bloco.linhas.reduce((soma, linha) => soma + (Number(linha.valores[indiceColuna]) || 0), 0);
  }

  // =====================================================
  // SALVAR (apaga tudo da medição e regrava — mesmo padrão usado nos itens
  // de Orçamentos: mais simples e sempre consistente com o que está na tela)
  // =====================================================

  async function salvarMemorial() {
    setSalvando(true);
    setErroSalvar("");
    setSucessoSalvar(false);
    try {
      const { error: erroExcluir } = await supabase.from("medicao_memorial_blocos").delete().eq("medicao_id", medicaoId);
      if (erroExcluir) throw erroExcluir;

      const blocosComConteudo = blocos.filter(
        (bloco) => bloco.titulo.trim() || bloco.colunas.some((c) => c.trim()) || bloco.linhas.length > 0
      );

      for (let indiceBloco = 0; indiceBloco < blocosComConteudo.length; indiceBloco += 1) {
        const bloco = blocosComConteudo[indiceBloco];
        const { data: blocoInserido, error: erroBloco } = await supabase
          .from("medicao_memorial_blocos")
          .insert([{ medicao_id: medicaoId, frente_id: bloco.frente_id ?? null, ordem: indiceBloco + 1, titulo: bloco.titulo.trim(), colunas: bloco.colunas }])
          .select("id, medicao_id, frente_id, ordem, titulo, colunas, created_at")
          .single();
        if (erroBloco) throw erroBloco;

        if (bloco.linhas.length > 0) {
          const linhasParaInserir = bloco.linhas.map((linha, indiceLinha) => ({
            bloco_id: blocoInserido.id,
            ordem: indiceLinha + 1,
            rotulo: linha.rotulo.trim(),
            valores: linha.valores.map((v) => (v === "" || v == null ? null : Number(v))),
          }));
          const { error: erroLinhas } = await supabase.from("medicao_memorial_linhas").insert(linhasParaInserir);
          if (erroLinhas) throw erroLinhas;
        }
      }

      await carregarMemorial();
      setSucessoSalvar(true);
    } catch (erro) {
      console.error("Erro ao salvar o memorial de cálculo:", erro);
      setErroSalvar("Não foi possível salvar o memorial de cálculo. " + (erro.message || ""));
    } finally {
      setSalvando(false);
    }
  }

  // =====================================================
  // RENDER
  // =====================================================

  if (carregando) {
    return <div className="medicao-contrato-vazio">Carregando memorial de cálculo...</div>;
  }

  const blocosExibidos = blocos.filter((bloco) => (bloco.frente_id ?? null) === (frenteSelecionadaId ?? null));

  return (
    <div className="memorial-calculo">
      <div className="memorial-calculo-cabecalho">
        <p className="medicao-contrato-aviso memorial-calculo-aviso">
          Área livre para guardar as contas que comprovam as quantidades lançadas em {medicaoLabel || "esta medição"} —
          um bloco por local/serviço, com as colunas de medida que fizerem sentido (Comp., Largura, Altura, Área...),
          igual ao memorial da planilha oficial. Ela é exportada junto com a planilha em PDF/Excel.
        </p>
      </div>

      {!carregandoFrentes && frentes.length > 0 && (
        <div className="medicao-contrato-subabas" role="tablist" aria-label="Frente">
          {frentes.map((frente) => (
            <button
              key={frente.id}
              type="button"
              role="tab"
              aria-selected={Number(frenteSelecionadaId) === Number(frente.id)}
              className={"medicao-contrato-subaba" + (Number(frenteSelecionadaId) === Number(frente.id) ? " medicao-contrato-subaba-ativa" : "")}
              onClick={() => setFrenteSelecionadaId(Number(frente.id))}
            >
              {frente.nome}
            </button>
          ))}
          <button
            type="button"
            role="tab"
            aria-selected={frenteSelecionadaId === null}
            className={"medicao-contrato-subaba" + (frenteSelecionadaId === null ? " medicao-contrato-subaba-ativa" : "")}
            onClick={() => setFrenteSelecionadaId(null)}
          >
            Geral
          </button>
        </div>
      )}

      {!carregandoFrentes && frentes.length === 0 && (
        <p className="medicao-contrato-aviso">
          Esta medição ainda não está vinculada a nenhuma Frente (cadastro usado em Custos e Fotos) — o memorial
          continua valendo para a medição inteira. Vincule as frentes na edição da medição, em Relatórios
          fotográficos, para organizar o memorial por frente e ver os custos de cada uma aqui.
        </p>
      )}

      {/* CUSTOS (PRODUTOS E SERVIÇOS) DA FRENTE NESTA MEDIÇÃO */}
      {frenteSelecionada && (
        <div className="memorial-custos-frente">
          <div className="memorial-custos-cabecalho">
            <h3>Custos lançados em "{frenteSelecionada.nome}" nesta medição</h3>
            {!carregandoCustos && custosFrente.length > 0 && (
              <button type="button" className="medicao-contrato-adicionar" onClick={sugerirComIA} disabled={carregandoSugestao}>
                {carregandoSugestao ? "Pensando..." : "✨ Sugerir com IA"}
              </button>
            )}
          </div>

          {!carregandoLegendasFotos && custosFrente.length > 0 && (
            <p className="memorial-legendas-fotos-info">
              {legendasFotosFrente.length > 0
                ? `📷 ${legendasFotosFrente.length} legenda(s) de fotos desta frente/medição também serão consideradas na sugestão.`
                : "📷 Nenhuma foto com legenda selecionada ainda nesta frente/medição (Relatórios fotográficos) — a sugestão vai usar só os custos."}
            </p>
          )}

          {carregandoCustos ? (
            <div className="medicao-contrato-vazio">Consultando os custos desta frente...</div>
          ) : erroCustos ? (
            <div className="medicao-contrato-erro">{erroCustos}</div>
          ) : custosFrente.length === 0 ? (
            <p className="medicao-contrato-aviso">
              Nenhum custo desta frente está marcado com a Medição {String(medicaoNumero || "").padStart(2, "0")} ainda
              (em Custos, ao lançar o produto/serviço, selecione esta medição para que ele apareça aqui).
            </p>
          ) : (
            <>
              <div className="medicao-contrato-tabela-wrap">
                <table className="medicao-contrato-tabela">
                  <thead>
                    <tr>
                      <th scope="col">Produto/serviço</th>
                      <th scope="col">Categoria</th>
                      <th scope="col">Quantidade</th>
                      <th scope="col">Valor</th>
                    </tr>
                  </thead>
                  <tbody>
                    {custosFrente.map((item, indice) => (
                      <tr key={item.id || indice}>
                        <td data-label="Produto/serviço">{item.descricao}</td>
                        <td data-label="Categoria">{item.categoria || "—"}</td>
                        <td data-label="Quantidade">{item.quantidade ? formatarNumero(item.quantidade, 4) + (item.unidade ? " " + item.unidade : "") : "—"}</td>
                        <td data-label="Valor" className="medicao-contrato-valor">
                          {formatarMoeda(item.valor != null ? item.valor : (Number(item.quantidade) || 1) * (Number(item.valor_unitario) || 0))}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td colSpan="3">Total</td>
                      <td className="medicao-contrato-valor"><strong>{formatarMoeda(valorTotalCustos)}</strong></td>
                    </tr>
                  </tfoot>
                </table>
              </div>

              {erroSugestao && <p className="medicao-contrato-erro-formulario">{erroSugestao}</p>}

              {sugestao && (
                <div className="memorial-sugestao-ia">
                  <h4>Sugestão da IA — revise antes de usar</h4>

                  {sugestao.blocos.length === 0 && sugestao.itens.length === 0 ? (
                    <p className="medicao-contrato-aviso">
                      A IA não encontrou uma ligação clara o suficiente entre estes custos e o memorial/itens do
                      contrato. Você pode continuar preenchendo manualmente.
                    </p>
                  ) : (
                    <>
                      {sugestao.blocos.length > 0 && (
                        <div className="memorial-sugestao-blocos">
                          <p>Blocos sugeridos para o memorial de cálculo ({frenteSelecionada.nome}):</p>
                          {sugestao.blocos.map((bloco, indice) => (
                            <label key={indice} className="memorial-sugestao-item">
                              <input
                                type="checkbox"
                                checked={blocosMarcados.has(indice)}
                                disabled={blocosAplicadosChave.has(indice)}
                                onChange={() => alternarBlocoMarcado(indice)}
                              />
                              <span>
                                <strong>{bloco.titulo}</strong> — {bloco.linhas.length} linha(s)
                                {blocosAplicadosChave.has(indice) ? " — ✓ adicionado" : ""}
                              </span>
                            </label>
                          ))}
                          <button
                            type="button"
                            className="medicao-contrato-salvar"
                            onClick={adicionarBlocosSugeridosAoMemorial}
                          >
                            + Adicionar blocos marcados ao memorial
                          </button>
                        </div>
                      )}

                      {sugestao.itens.length > 0 && (
                        <div className="memorial-sugestao-itens">
                          <p>Itens do orçamento a lançar nesta medição (planilha):</p>
                          <div className="medicao-contrato-tabela-wrap">
                            <table className="medicao-contrato-tabela">
                              <thead>
                                <tr>
                                  <th scope="col"></th>
                                  <th scope="col">Item</th>
                                  <th scope="col">Já acumulado</th>
                                  <th scope="col">Sugestão (neste período)</th>
                                  <th scope="col">Novo total</th>
                                  <th scope="col">Justificativa</th>
                                  <th scope="col"></th>
                                </tr>
                              </thead>
                              <tbody>
                                {sugestao.itens.map((item) => {
                                  const itemContrato = (itensContrato || []).find((i) => String(i.id) === item.contrato_item_id);
                                  const quantidadeAtual = Number(edicaoAtual?.[item.contrato_item_id]) || 0;
                                  const incrementoEditado = Number(edicaoQuantidadeSugerida[item.contrato_item_id]);
                                  const aplicado = itensAplicados.has(item.contrato_item_id);
                                  return (
                                    <tr key={item.contrato_item_id}>
                                      <td>
                                        <input
                                          type="checkbox"
                                          checked={itensMarcados.has(item.contrato_item_id)}
                                          disabled={aplicado}
                                          onChange={() => alternarItemMarcado(item.contrato_item_id)}
                                        />
                                      </td>
                                      <td data-label="Item">
                                        {itemContrato ? (itemContrato.codigo ? itemContrato.codigo + " — " : "") + itemContrato.descricao : "Item " + item.contrato_item_id}
                                      </td>
                                      <td data-label="Já acumulado" className="medicao-contrato-valor">{formatarNumero(quantidadeAtual, 4)}</td>
                                      <td data-label="Sugestão (neste período)">
                                        <input
                                          type="number"
                                          min="0"
                                          step="any"
                                          disabled={aplicado}
                                          value={edicaoQuantidadeSugerida[item.contrato_item_id] ?? ""}
                                          onChange={(e) =>
                                            setEdicaoQuantidadeSugerida((atual) => ({ ...atual, [item.contrato_item_id]: e.target.value }))
                                          }
                                        />
                                      </td>
                                      <td data-label="Novo total" className="medicao-contrato-valor">
                                        <strong>{formatarNumero(quantidadeAtual + (Number.isFinite(incrementoEditado) ? incrementoEditado : 0), 4)}</strong>
                                      </td>
                                      <td data-label="Justificativa" className="memorial-sugestao-justificativa">{item.justificativa}</td>
                                      <td>
                                        {aplicado ? (
                                          "✓ aplicado"
                                        ) : (
                                          <button type="button" onClick={() => aplicarItemSugerido(item)}>Aplicar</button>
                                        )}
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                          <div className="medicao-contrato-acoes-medicao">
                            <button type="button" className="medicao-contrato-salvar" onClick={aplicarTodosOsItensMarcados}>
                              Aplicar itens marcados à Planilha
                            </button>
                            {irParaPlanilha && (
                              <button type="button" className="medicao-contrato-link-botao" onClick={irParaPlanilha}>
                                Ir para a Planilha para revisar e salvar
                              </button>
                            )}
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      )}

      <div className="memorial-calculo-cabecalho">
        <button type="button" className="medicao-contrato-adicionar" onClick={adicionarBloco}>
          + Novo bloco
        </button>
      </div>

      {erroCarregar && <div className="medicao-contrato-erro">{erroCarregar}</div>}

      {blocosExibidos.length === 0 ? (
        <div className="medicao-contrato-vazio">Nenhum bloco de memorial de cálculo cadastrado ainda nesta frente/medição.</div>
      ) : (
        blocosExibidos.map((bloco) => (
          <div key={bloco.chaveLocal} className="memorial-bloco">
            <div className="memorial-bloco-cabecalho">
              <input
                type="text"
                className="memorial-bloco-titulo"
                value={bloco.titulo}
                onChange={(e) => alterarTituloBloco(bloco.chaveLocal, e.target.value)}
                placeholder="Nome do local/serviço (ex.: Poço Gramal)"
                maxLength={200}
              />
              {bloco.sugerido && <span className="memorial-bloco-badge-sugerido">✨ sugerido</span>}
              <button type="button" className="memorial-remover-bloco" onClick={() => removerBloco(bloco.chaveLocal)}>
                Remover bloco
              </button>
            </div>

            <div className="medicao-contrato-tabela-wrap">
              <table className="medicao-contrato-tabela memorial-tabela">
                <thead>
                  <tr>
                    <th scope="col">Item</th>
                    {bloco.colunas.map((coluna, indiceColuna) => (
                      <th scope="col" key={indiceColuna}>
                        <div className="memorial-coluna-cabecalho">
                          <input
                            type="text"
                            value={coluna}
                            onChange={(e) => alterarNomeColuna(bloco.chaveLocal, indiceColuna, e.target.value)}
                            placeholder={"Coluna " + (indiceColuna + 1)}
                            maxLength={40}
                          />
                          <button
                            type="button"
                            className="memorial-remover-coluna"
                            onClick={() => removerColuna(bloco.chaveLocal, indiceColuna)}
                            title="Remover coluna"
                            aria-label="Remover coluna"
                          >
                            ×
                          </button>
                        </div>
                      </th>
                    ))}
                    <th scope="col">
                      <button type="button" className="memorial-adicionar-coluna" onClick={() => adicionarColuna(bloco.chaveLocal)}>
                        + Coluna
                      </button>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {bloco.linhas.map((linha) => (
                    <tr key={linha.chaveLocal}>
                      <td data-label="Item">
                        <input
                          type="text"
                          value={linha.rotulo}
                          onChange={(e) => alterarRotuloLinha(bloco.chaveLocal, linha.chaveLocal, e.target.value)}
                          placeholder="Ex.: Verniz"
                          maxLength={120}
                        />
                      </td>
                      {linha.valores.map((valor, indiceColuna) => (
                        <td key={indiceColuna} data-label={bloco.colunas[indiceColuna] || "Valor"}>
                          <input
                            type="number"
                            step="any"
                            value={valor}
                            onChange={(e) => alterarValorLinha(bloco.chaveLocal, linha.chaveLocal, indiceColuna, e.target.value)}
                          />
                        </td>
                      ))}
                      <td className="medicao-contrato-acoes-celula">
                        <button type="button" onClick={() => removerLinha(bloco.chaveLocal, linha.chaveLocal)}>
                          Remover
                        </button>
                      </td>
                    </tr>
                  ))}
                  {bloco.linhas.length === 0 && (
                    <tr>
                      <td colSpan={bloco.colunas.length + 2} className="medicao-contrato-vazio-linha">
                        Nenhuma linha ainda.
                      </td>
                    </tr>
                  )}
                </tbody>
                {bloco.colunas.length > 0 && bloco.linhas.length > 0 && (
                  <tfoot>
                    <tr>
                      <td>Soma</td>
                      {bloco.colunas.map((_, indiceColuna) => (
                        <td key={indiceColuna} className="medicao-contrato-valor">
                          <strong>{formatarNumero(somaColuna(bloco, indiceColuna), 4)}</strong>
                        </td>
                      ))}
                      <td></td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>

            <button type="button" className="memorial-adicionar-linha" onClick={() => adicionarLinha(bloco.chaveLocal)}>
              + Linha
            </button>
          </div>
        ))
      )}

      {erroSalvar && <p className="medicao-contrato-erro-formulario">{erroSalvar}</p>}
      {sucessoSalvar && <p className="medicao-contrato-sucesso">Memorial de cálculo salvo.</p>}

      <div className="medicao-contrato-acoes-medicao">
        <button type="button" className="medicao-contrato-salvar" onClick={salvarMemorial} disabled={salvando}>
          {salvando ? "Salvando..." : "💾 Salvar memorial de cálculo"}
        </button>
      </div>
    </div>
  );
}
