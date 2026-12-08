import { useEffect, useMemo, useRef, useState } from "react";
import "./Frentes.css";
import { supabase } from "../../services/supabase";
import {
  criarPastaFrenteNoDrive,
  moverPastaFrenteNoDrive,
  moverMedicaoFrenteNoDrive,
  sincronizarEstruturaDriveAutomatico,
} from "../../services/estruturaDrive";
import { obterTokenDrive } from "../../services/driveAuth";
import { fetchComRetentativa } from "../../utils/fetchComRetentativa";
import { GOOGLE_DRIVE_SCRIPT_URL } from "../../config/googleDriveScript";

function formatarMoeda(valor) {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
  }).format(Number(valor) || 0);
}

function valorLancamentoFrente(item) {
  if (item.valor != null) return Number(item.valor) || 0;
  return (Number(item.quantidade) || 1) * (Number(item.valor_unitario) || 0);
}

// ============================================================
// TRANSFERÊNCIA PARCIAL — consultas/gravações diretas no Apps Script
// (mesmo endpoint/padrão usado em Fotos.jsx e CustosFrente.jsx), usadas só
// para montar a lista de períodos/categorias disponíveis na frente de
// origem e, na confirmação, mover as medições de fotos e replicar os
// lançamentos de custo selecionados na frente nova.
// ============================================================

async function listarMedicoesDoDrive(drivePastaId) {
  const token = await obterTokenDrive();
  const url =
    `${GOOGLE_DRIVE_SCRIPT_URL}?drive_pasta_id=${encodeURIComponent(drivePastaId)}` +
    `&acao=listar_medicoes&token=${encodeURIComponent(token)}`;
  const respostaHttp = await fetchComRetentativa(url);
  const dados = await respostaHttp.json();
  if (!respostaHttp.ok || !dados.ok) {
    throw new Error(
      dados.erro_auth
        ? "Sua sessão expirou. Faça login novamente para continuar."
        : dados.erro || "Não foi possível consultar as medições no Drive."
    );
  }
  return Array.isArray(dados.medicoes) ? dados.medicoes : [];
}

async function listarCustosDoDrive({ drivePastaId, contratoNumero, frenteNome }) {
  const token = await obterTokenDrive();
  const parametros = new URLSearchParams({
    acao: "listar_custos",
    drive_pasta_id: String(drivePastaId || ""),
    contrato_numero: String(contratoNumero || ""),
    frente_nome: String(frenteNome || ""),
    token,
  });
  const respostaHttp = await fetchComRetentativa(`${GOOGLE_DRIVE_SCRIPT_URL}?${parametros.toString()}`);
  const dados = await respostaHttp.json();
  if (!respostaHttp.ok || !dados.ok) {
    throw new Error(
      dados.erro_auth
        ? "Sua sessão expirou. Faça login novamente para continuar."
        : dados.erro || "Não foi possível consultar os custos no Drive."
    );
  }
  return Array.isArray(dados.lancamentos) ? dados.lancamentos : [];
}

async function enviarAcaoPlanilhaDrive(payload) {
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
        : resultado?.erro || "O Drive não confirmou a operação."
    );
  }
  return resultado;
}

export default function Frentes({
  contratoSelecionado: contratoSelecionadoProp,
  somenteFinalizadas = false,
  voltarContrato,
  abrirFrente,
}) {
  const [contratos, setContratos] = useState([]);
  const [contratoSelecionadoInterno, setContratoSelecionadoInterno] =
    useState("");

  const contratoSelecionado =
    contratoSelecionadoProp != null
      ? String(contratoSelecionadoProp.id ?? contratoSelecionadoProp)
      : contratoSelecionadoInterno;

  const [frentes, setFrentes] = useState([]);

  const [filtroStatus, setFiltroStatus] = useState("ativo");
  const [filtroSituacao, setFiltroSituacao] = useState("todas");

  const [nome, setNome] = useState("");
  const [drivePastaId, setDrivePastaId] = useState("");
  const [editandoId, setEditandoId] = useState(null);

  const [transferindoId, setTransferindoId] = useState(null);
  const [novoContratoId, setNovoContratoId] = useState("");

  // Transferência PARCIAL: a frente de origem continua existindo no
  // contrato atual (normalmente ela é finalizada manualmente depois, com o
  // botão "Finalizar obra") e uma frente NOVA é criada no contrato de
  // destino, recebendo só os períodos de fotos e os lançamentos de custo
  // que o usuário escolher abaixo — nada é levado por padrão.
  const [carregandoOpcoesTransferencia, setCarregandoOpcoesTransferencia] = useState(false);
  const [erroOpcoesTransferencia, setErroOpcoesTransferencia] = useState("");
  const [periodosTransferencia, setPeriodosTransferencia] = useState([]); // [{numero, nome, id}]
  const [lancamentosTransferencia, setLancamentosTransferencia] = useState([]);
  const [periodosFotosSelecionados, setPeriodosFotosSelecionados] = useState(() => new Set());
  const [periodosCustosSelecionados, setPeriodosCustosSelecionados] = useState(() => new Set());
  const [categoriasCustosSelecionadas, setCategoriasCustosSelecionadas] = useState(() => new Set());
  const [progressoTransferencia, setProgressoTransferencia] = useState("");
  // Renumeração da medição no contrato de destino (a pedido do usuário em
  // 08/12/2026, caso Barra Velha 1452 -> 1549: a medição transferida
  // continuava com o número antigo em vez de virar Medição 01 num contrato
  // novo, ou a próxima disponível num contrato que já tem medições).
  const [baseRenumeracao, setBaseRenumeracao] = useState("");
  const [sugestaoBaseRenumeracao, setSugestaoBaseRenumeracao] = useState(null);

  const [carregandoContratos, setCarregandoContratos] = useState(true);
  const [carregandoFrentes, setCarregandoFrentes] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [transferindo, setTransferindo] = useState(false);
  const [alterandoStatus, setAlterandoStatus] = useState(false);
  const [alterandoSituacao, setAlterandoSituacao] = useState(false);

  // Aviso discreto (não bloqueia a tela) sobre a última sincronização
  // automática com o Drive, feita toda vez que a tela abre.
  const [avisoSincronizacaoDrive, setAvisoSincronizacaoDrive] = useState("");

  // ============================================================
  // CONTRATOS
  // ============================================================

  async function carregarContratos() {
    setCarregandoContratos(true);

    const { data, error } = await supabase
      .from("contratos")
      .select("id, numero, nome, drive_pasta_id")
      .order("id", { ascending: false });

    if (error) {
      console.error("Erro ao carregar contratos:", error);

      alert(
        `Não foi possível carregar os contratos.\n\n${error.message}`
      );

      setCarregandoContratos(false);
      return;
    }

    const lista = data || [];

    setContratos(lista);

    if (
      contratoSelecionadoProp == null &&
      lista.length > 0 &&
      !contratoSelecionadoInterno
    ) {
      setContratoSelecionadoInterno(String(lista[0].id));
    }

    setCarregandoContratos(false);
  }

  // ============================================================
  // FRENTES
  // ============================================================

  async function carregarFrentes(contratoId) {
    if (!contratoId) {
      setFrentes([]);
      return;
    }

    setCarregandoFrentes(true);

    const { data, error } = await supabase
      .from("frentes")
      .select("*")
      .eq("contrato_id", Number(contratoId))
      .order("ordem", { ascending: true });

    if (error) {
      console.error("Erro ao carregar frentes:", error);

      alert(
        `Não foi possível carregar as frentes.\n\n${error.message}`
      );

      setFrentes([]);
      setCarregandoFrentes(false);
      return;
    }

    setFrentes(data || []);
    setCarregandoFrentes(false);
  }

  // ============================================================
  // SINCRONIZAÇÃO AUTOMÁTICA COM O DRIVE
  // ============================================================
  // Toda vez que esta tela abre, confere silenciosamente se alguém criou ou
  // moveu uma pasta de contrato/frente direto no Google Drive, e atualiza o
  // banco de acordo (ver src/services/estruturaDrive.js), antes de carregar
  // a lista de contratos. Erros aqui não bloqueiam a tela.

  // Mantém a referência do contrato atualmente aberto sempre atualizada,
  // para a sincronização em segundo plano (abaixo) saber de qual contrato
  // recarregar as frentes quando terminar — sem isso, o efeito abaixo (que
  // só roda uma vez, ao montar a tela) enxergaria sempre o valor inicial.
  const contratoSelecionadoRef = useRef(contratoSelecionado);
  useEffect(() => {
    contratoSelecionadoRef.current = contratoSelecionado;
  }, [contratoSelecionado]);

  useEffect(() => {
    let ativo = true;

    // Carrega a lista de contratos imediatamente (consulta rápida e direta
    // no banco), sem esperar a sincronização com o Drive. A sincronização
    // varre a estrutura inteira de pastas (Contratos Ativos + Inativos) no
    // Google Drive e pode demorar bem mais — por isso ela roda em segundo
    // plano, sem travar a tela, e só recarrega o que for preciso se tiver
    // mudado algo.
    carregarContratos();

    async function sincronizarEmSegundoPlano() {
      try {
        const resultadoSincronizacao = await sincronizarEstruturaDriveAutomatico();
        // null = pulou a sincronização porque já rodou há pouco tempo nesta
        // aba (ver estruturaDrive.js) — não mexe no aviso nem recarrega nada.
        if (!ativo || !resultadoSincronizacao) return;
        const { totais, avisos } = resultadoSincronizacao;

        const mudou =
          totais.contratosNovos ||
          totais.frentesNovas ||
          totais.medicoesNovas ||
          totais.statusAtualizados ||
          totais.situacoesAtualizadas;

        if (mudou) {
          setAvisoSincronizacaoDrive(
            `Sincronizado com o Drive: ${totais.contratosNovos} contrato(s) novo(s), ` +
              `${totais.frentesNovas} frente(s) nova(s), ${totais.situacoesAtualizadas} situação(ões) de obra atualizada(s).`
          );
          await carregarContratos();
          if (contratoSelecionadoRef.current) {
            await carregarFrentes(contratoSelecionadoRef.current);
          }
        } else if (avisos.length) {
          setAvisoSincronizacaoDrive(
            `Sincronizado com o Drive (${avisos.length} aviso(s) sobre pastas fora do padrão — veja o console).`
          );
          console.warn("Avisos da sincronização com o Drive:", avisos);
        } else {
          setAvisoSincronizacaoDrive("");
        }
      } catch (erro) {
        console.error("Falha ao sincronizar estrutura com o Drive:", erro);
        if (ativo) {
          setAvisoSincronizacaoDrive(
            "Não foi possível sincronizar com o Google Drive agora (" + (erro.message || "erro desconhecido") + ")."
          );
        }
      }
    }

    sincronizarEmSegundoPlano();

    return () => {
      ativo = false;
    };
  }, []);

  useEffect(() => {
    carregarFrentes(contratoSelecionado);

    setEditandoId(null);
    setNome("");
    setDrivePastaId("");
    setTransferindoId(null);
    setNovoContratoId("");
  }, [contratoSelecionado]);

  // ============================================================
  // LISTAS
  // ============================================================

  const frentesAtivas = useMemo(
    () =>
      frentes.filter(
        (frente) => (frente.status || "ativo") === "ativo"
      ),
    [frentes]
  );

  const frentesArquivadas = useMemo(
    () =>
      frentes.filter(
        (frente) => frente.status === "arquivado"
      ),
    [frentes]
  );

  const frentesEmAndamento = useMemo(
    () =>
      frentesAtivas.filter(
        (frente) =>
          (frente.situacao || "em_andamento") === "em_andamento"
      ),
    [frentesAtivas]
  );

  const frentesFinalizadas = useMemo(
    () =>
      frentesAtivas.filter(
        (frente) => frente.situacao === "finalizada"
      ),
    [frentesAtivas]
  );

  const frentesVisiveis = useMemo(() => {
    let lista = [];

    if (filtroStatus === "arquivado") {
      lista = frentesArquivadas;
    } else if (filtroStatus === "todos") {
      lista = frentes;
    } else {
      lista = frentesAtivas;
    }

    // Obras finalizadas
    if (somenteFinalizadas) {
      lista = lista.filter(
        (frente) => frente.situacao === "finalizada"
      );
    }

    // Obras em andamento
    else if (contratoSelecionadoProp != null) {
      lista = lista.filter(
        (frente) =>
          (frente.situacao || "em_andamento") === "em_andamento"
      );
    }

    // Tela independente
    else {
      if (filtroSituacao === "em_andamento") {
        lista = lista.filter(
          (frente) =>
            (frente.situacao || "em_andamento") === "em_andamento"
        );
      }

      if (filtroSituacao === "finalizada") {
        lista = lista.filter(
          (frente) => frente.situacao === "finalizada"
        );
      }
    }

    return lista;
  }, [
    somenteFinalizadas,
    contratoSelecionadoProp,
    filtroStatus,
    filtroSituacao,
    frentes,
    frentesAtivas,
    frentesArquivadas,
  ]);

  const frentesOrdenaveis = useMemo(
    () =>
      frentesAtivas
        .filter(
          (frente) =>
            (frente.situacao || "em_andamento") === "em_andamento"
        )
        .sort(
          (a, b) =>
            Number(a.ordem || 0) - Number(b.ordem || 0)
        ),
    [frentesAtivas]
  );

  // ============================================================
  // ABRIR OBRA
  // ============================================================

  function abrirObra(frente) {
    if (typeof abrirFrente !== "function") {
      console.error(
        "A função abrirFrente não foi recebida pelo componente Frentes."
      );

      alert(
        "A navegação para a obra ainda não está configurada no App.jsx."
      );

      return;
    }

    abrirFrente(frente);
  }

  // ============================================================
  // CADASTRO / EDIÇÃO
  // ============================================================

  async function adicionarOuSalvarFrente(evento) {
    evento.preventDefault();

    if (!contratoSelecionado) {
      alert("Selecione um contrato.");
      return;
    }

    if (!nome.trim()) {
      alert("Informe o nome da frente/obra.");
      return;
    }

    // Ao EDITAR, o campo de pasta do Drive continua disponível para corrigir
    // manualmente um vínculo errado, se necessário.
    let pastaFotosIdManual = null;

    if (editandoId) {
      const valorPastaDrive = drivePastaId.trim();
      const idEncontrado = valorPastaDrive.match(/\/folders\/([\w-]+)/i);
      pastaFotosIdManual = idEncontrado?.[1] || valorPastaDrive;

      if (!pastaFotosIdManual) {
        alert("Informe o link ou o ID da pasta Fotos desta frente no Google Drive.");
        return;
      }

      if (/^https?:\/\//i.test(valorPastaDrive) && !idEncontrado) {
        alert("O link informado não parece ser de uma pasta do Google Drive. Copie o link da pasta Fotos.");
        return;
      }
    }

    setSalvando(true);

    try {
      if (editandoId) {
        const { error } = await supabase
          .from("frentes")
          .update({
            nome: nome.trim(),
            drive_pasta_id: pastaFotosIdManual,
          })
          .eq("id", editandoId);

        if (error) {
          console.error("Erro ao editar frente:", error);

          alert(
            `Não foi possível atualizar a frente.\n\n${error.message}`
          );

          return;
        }
      } else {
        const novaOrdem =
          frentesOrdenaveis.length > 0
            ? Math.max(
                ...frentesOrdenaveis.map((item) =>
                  Number(item.ordem || 0)
                )
              ) + 1
            : 1;

        const { data: novaFrente, error } = await supabase
          .from("frentes")
          .insert([
            {
              contrato_id: Number(contratoSelecionado),
              nome: nome.trim(),
              drive_pasta_id: null,
              ordem: novaOrdem,
              status: "ativo",
              situacao: "em_andamento",
            },
          ])
          .select("id")
          .single();

        if (error) {
          console.error("Erro ao criar frente:", error);

          alert(
            `Não foi possível criar a frente.\n\n${error.message}`
          );

          return;
        }

        // Cria a pasta da frente no Drive (dentro de OBRAS EM ANDAMENTO do
        // contrato, já com a subpasta Fotos) e salva o ID dela na frente
        // recém-criada. Se o contrato ainda não tiver pasta no Drive (por
        // exemplo, criado antes desta funcionalidade existir), a frente
        // continua cadastrada sem pasta — pode ser vinculada depois editando
        // a frente ou criando a pasta manualmente no padrão esperado.
        const contratoAtual = contratos.find(
          (item) => String(item.id) === String(contratoSelecionado)
        );

        if (contratoAtual?.drive_pasta_id) {
          try {
            const drivePastaId = await criarPastaFrenteNoDrive(
              contratoAtual.drive_pasta_id,
              nome.trim()
            );
            const { error: erroPasta } = await supabase
              .from("frentes")
              .update({ drive_pasta_id: drivePastaId })
              .eq("id", novaFrente.id);
            if (erroPasta) {
              console.error("Falha ao salvar o ID da pasta da frente:", erroPasta);
            }
          } catch (erroDrive) {
            console.error("Falha ao criar a pasta da frente no Drive:", erroDrive);
            alert(
              "A frente foi criada, mas não foi possível criar a pasta dela no Google Drive agora.\n\n" +
                (erroDrive.message || "") +
                "\n\nCrie a pasta manualmente em OBRAS EM ANDAMENTO, com o nome \"" +
                nome.trim() +
                '" e uma subpasta Fotos, e depois edite a frente aqui informando o ID dessa pasta Fotos.'
            );
          }
        } else {
          alert(
            "A frente foi criada, mas o contrato ainda não tem uma pasta vinculada no Google Drive, " +
              "então a pasta da frente não pôde ser criada automaticamente. " +
              "Crie a pasta manualmente e depois edite a frente aqui informando o ID da pasta Fotos."
          );
        }
      }

      setNome("");
      setDrivePastaId("");
      setEditandoId(null);

      await carregarFrentes(contratoSelecionado);
    } finally {
      setSalvando(false);
    }
  }

  function iniciarEdicao(frente) {
    if ((frente.status || "ativo") === "arquivado") {
      alert("Reative a frente antes de editá-la.");
      return;
    }

    setEditandoId(frente.id);
    setNome(frente.nome || "");
    setDrivePastaId(frente.drive_pasta_id || "");
    setTransferindoId(null);
    setNovoContratoId("");
  }

  function cancelarEdicao() {
    setEditandoId(null);
    setNome("");
    setDrivePastaId("");
  }

  // ============================================================
  // FINALIZAR / REABRIR
  // ============================================================

  async function alterarSituacaoFrente(frente) {
    if ((frente.status || "ativo") === "arquivado") {
      alert(
        "Reative a frente antes de alterar a situação da obra."
      );
      return;
    }

    const situacaoAtual =
      frente.situacao || "em_andamento";

    const novaSituacao =
      situacaoAtual === "finalizada"
        ? "em_andamento"
        : "finalizada";

    const finalizando =
      novaSituacao === "finalizada";

    const confirmar = window.confirm(
      finalizando
        ? `Deseja marcar a frente "${frente.nome}" como FINALIZADA?\n\n` +
            "Ela continuará disponível no contrato e no histórico."
        : `Deseja reabrir a frente "${frente.nome}"?\n\n` +
            "A obra voltará para 'Em andamento'."
    );

    if (!confirmar) {
      return;
    }

    setAlterandoSituacao(true);

    try {
      if (finalizando) {
        const { error } = await supabase
          .from("frentes")
          .update({
            situacao: "finalizada",
          })
          .eq("id", frente.id);

        if (error) {
          console.error(
            "Erro ao finalizar frente:",
            error
          );

          alert(
            `Não foi possível finalizar a frente.\n\n${error.message}`
          );

          return;
        }

        if (frente.drive_pasta_id) {
          try {
            await moverPastaFrenteNoDrive(frente.drive_pasta_id, false);
          } catch (erroDrive) {
            console.error("Falha ao mover a pasta da frente no Drive:", erroDrive);
            alert(
              "A frente foi finalizada, mas não foi possível mover a pasta dela no Google Drive agora.\n\n" +
                (erroDrive.message || "") +
                "\n\nMova a pasta manualmente para OBRAS FINALIZADAS ou tente novamente mais tarde (a próxima sincronização também corrige isso)."
            );
          }
        }

        await reorganizarOrdemAtivas(false);
        await carregarFrentes(contratoSelecionado);

        alert(
          `Frente "${frente.nome}" marcada como finalizada.`
        );

        return;
      }

      const {
        data: obrasEmAndamento,
        error: erroOrdem,
      } = await supabase
        .from("frentes")
        .select("id, ordem")
        .eq(
          "contrato_id",
          Number(contratoSelecionado)
        )
        .eq("status", "ativo")
        .eq("situacao", "em_andamento")
        .order("ordem", { ascending: true });

      if (erroOrdem) {
        console.error(
          "Erro ao verificar ordem das obras:",
          erroOrdem
        );

        alert(
          `Não foi possível reabrir a frente.\n\n${erroOrdem.message}`
        );

        return;
      }

      const maiorOrdem =
        obrasEmAndamento &&
        obrasEmAndamento.length > 0
          ? Math.max(
              ...obrasEmAndamento.map((item) =>
                Number(item.ordem || 0)
              )
            )
          : 0;

      const novaOrdem =
        Math.max(1, maiorOrdem + 1);

      const { error } = await supabase
        .from("frentes")
        .update({
          situacao: "em_andamento",
          ordem: novaOrdem,
        })
        .eq("id", frente.id);

      if (error) {
        console.error(
          "Erro ao reabrir frente:",
          error
        );

        alert(
          `Não foi possível reabrir a frente.\n\n${error.message}`
        );

        return;
      }

      if (frente.drive_pasta_id) {
        try {
          await moverPastaFrenteNoDrive(frente.drive_pasta_id, true);
        } catch (erroDrive) {
          console.error("Falha ao mover a pasta da frente no Drive:", erroDrive);
          alert(
            "A frente foi reaberta, mas não foi possível mover a pasta dela no Google Drive agora.\n\n" +
              (erroDrive.message || "") +
              "\n\nMova a pasta manualmente para OBRAS EM ANDAMENTO ou tente novamente mais tarde (a próxima sincronização também corrige isso)."
          );
        }
      }

      await reorganizarOrdemAtivas(false);
      await carregarFrentes(contratoSelecionado);

      alert(
        `Frente "${frente.nome}" reaberta com sucesso.`
      );
    } finally {
      setAlterandoSituacao(false);
    }
  }

  // ============================================================
  // TRANSFERÊNCIA PARCIAL
  // ============================================================
  // Diferente da antiga "mudar contrato" (que só reatribuía a mesma frente
  // para outro contrato e levava tudo junto), esta transferência CRIA uma
  // frente nova no contrato de destino e leva só os períodos de fotos e os
  // lançamentos de custo escolhidos abaixo (por período/medição ou por
  // categoria) — nada é levado por padrão. A frente original continua
  // existindo no contrato atual, com o que não foi selecionado (uso típico:
  // o saldo do contrato acaba, abre-se um novo contrato como "retirada", e
  // só o período/categoria de custo mais recente precisa seguir para lá).

  function iniciarTransferencia(frente) {
    setEditandoId(null);
    setNome("");
    setTransferindoId(frente.id);
    setNovoContratoId("");
    setPeriodosTransferencia([]);
    setLancamentosTransferencia([]);
    setPeriodosFotosSelecionados(new Set());
    setPeriodosCustosSelecionados(new Set());
    setCategoriasCustosSelecionadas(new Set());
    setErroOpcoesTransferencia("");
    setProgressoTransferencia("");
    setBaseRenumeracao("");
    setSugestaoBaseRenumeracao(null);
    carregarOpcoesTransferencia(frente);
  }

  function cancelarTransferencia() {
    setTransferindoId(null);
    setNovoContratoId("");
    setPeriodosTransferencia([]);
    setLancamentosTransferencia([]);
    setPeriodosFotosSelecionados(new Set());
    setPeriodosCustosSelecionados(new Set());
    setCategoriasCustosSelecionadas(new Set());
    setErroOpcoesTransferencia("");
    setBaseRenumeracao("");
    setSugestaoBaseRenumeracao(null);
  }

  // Sempre que o contrato de destino muda, sugere a numeração que a medição
  // transferida deveria assumir LÁ: 1 se o destino ainda não tem nenhuma
  // medição cadastrada (contrato novo), ou a próxima depois da maior já
  // existente (contrato que já vinha com medições). O campo fica editável
  // para o usuário ajustar se o caso não for o comum.
  useEffect(() => {
    if (!novoContratoId) {
      setSugestaoBaseRenumeracao(null);
      return;
    }
    let cancelado = false;
    (async () => {
      const { data, error } = await supabase
        .from("medicoes")
        .select("numero")
        .eq("contrato_id", Number(novoContratoId))
        .order("numero", { ascending: false })
        .limit(1);
      if (cancelado) return;
      if (error) {
        console.error("Erro ao consultar medições do contrato de destino:", error);
        return;
      }
      const sugestao = data && data.length > 0 ? Number(data[0].numero) + 1 : 1;
      setSugestaoBaseRenumeracao(sugestao);
      setBaseRenumeracao(String(sugestao));
    })();
    return () => {
      cancelado = true;
    };
  }, [novoContratoId]);

  // Busca, direto no Drive, as medições (pastas de fotos) e os lançamentos
  // de custo já existentes nesta frente, só para montar as opções de
  // seleção. Sem pasta no Drive não há nada para escolher — a transferência
  // vai só criar a frente vazia no destino.
  async function carregarOpcoesTransferencia(frente) {
    if (!frente.drive_pasta_id) {
      setPeriodosTransferencia([]);
      setLancamentosTransferencia([]);
      return;
    }

    const contratoOrigem = contratos.find(
      (contrato) => Number(contrato.id) === Number(contratoSelecionado)
    );

    setCarregandoOpcoesTransferencia(true);
    setErroOpcoesTransferencia("");

    try {
      const [medicoes, lancamentos] = await Promise.all([
        listarMedicoesDoDrive(frente.drive_pasta_id),
        listarCustosDoDrive({
          drivePastaId: frente.drive_pasta_id,
          contratoNumero: contratoOrigem?.numero,
          frenteNome: frente.nome,
        }),
      ]);

      setPeriodosTransferencia(medicoes);
      setLancamentosTransferencia(lancamentos);
    } catch (erro) {
      console.error("Erro ao consultar fotos/custos da frente para transferência:", erro);
      setErroOpcoesTransferencia(
        erro.message || "Não foi possível consultar as fotos e os custos desta frente no Drive."
      );
    } finally {
      setCarregandoOpcoesTransferencia(false);
    }
  }

  function alternarNoConjunto(definirConjunto, chave) {
    definirConjunto((atual) => {
      const novo = new Set(atual);
      if (novo.has(chave)) novo.delete(chave);
      else novo.add(chave);
      return novo;
    });
  }

  // Categorias com lançamento nesta frente (só essas viram opção), cada uma
  // com o subtotal somando todos os períodos.
  const categoriasTransferenciaDisponiveis = useMemo(() => {
    const mapa = new Map();
    lancamentosTransferencia.forEach((item) => {
      const nomeCategoria = item.categoria || "Sem categoria";
      mapa.set(nomeCategoria, (mapa.get(nomeCategoria) || 0) + valorLancamentoFrente(item));
    });
    return Array.from(mapa.entries())
      .map(([categoria, subtotal]) => ({ categoria, subtotal }))
      .sort((a, b) => a.categoria.localeCompare(b.categoria, "pt-BR"));
  }, [lancamentosTransferencia]);

  // Subtotal de custos por período (chave "sem-medicao" para lançamentos
  // fora de qualquer medição).
  const subtotalCustoPorPeriodo = useMemo(() => {
    const mapa = new Map();
    lancamentosTransferencia.forEach((item) => {
      const chave = item.medicao_numero ? String(Number(item.medicao_numero)) : "sem-medicao";
      mapa.set(chave, (mapa.get(chave) || 0) + valorLancamentoFrente(item));
    });
    return mapa;
  }, [lancamentosTransferencia]);

  const periodosCustoDisponiveis = useMemo(() => {
    const lista = Array.from(subtotalCustoPorPeriodo.entries()).map(([chave, subtotal]) => {
      if (chave === "sem-medicao") {
        return { chave, titulo: "Sem medição vinculada", subtotal };
      }
      const medicaoCorrespondente = periodosTransferencia.find(
        (medicao) => String(medicao.numero) === chave
      );
      return {
        chave,
        titulo: medicaoCorrespondente ? medicaoCorrespondente.nome : "Medição " + chave,
        subtotal,
      };
    });
    return lista.sort((a, b) => {
      if (a.chave === "sem-medicao") return 1;
      if (b.chave === "sem-medicao") return -1;
      return Number(a.chave) - Number(b.chave);
    });
  }, [subtotalCustoPorPeriodo, periodosTransferencia]);

  // Lançamentos que vão para o contrato novo: pelo período selecionado OU
  // pela categoria selecionada (sem duplicar quando os dois batem).
  const lancamentosParaTransferir = useMemo(() => {
    return lancamentosTransferencia.filter((item) => {
      const chavePeriodo = item.medicao_numero ? String(Number(item.medicao_numero)) : "sem-medicao";
      const nomeCategoria = item.categoria || "Sem categoria";
      return periodosCustosSelecionados.has(chavePeriodo) || categoriasCustosSelecionadas.has(nomeCategoria);
    });
  }, [lancamentosTransferencia, periodosCustosSelecionados, categoriasCustosSelecionadas]);

  const totalCustoSelecionado = useMemo(
    () => lancamentosParaTransferir.reduce((soma, item) => soma + valorLancamentoFrente(item), 0),
    [lancamentosParaTransferir]
  );

  const totalCustoFrenteOrigem = useMemo(
    () => lancamentosTransferencia.reduce((soma, item) => soma + valorLancamentoFrente(item), 0),
    [lancamentosTransferencia]
  );

  // Todo número de medição envolvido na transferência (fotos marcadas +
  // custos que vão junto, inclusive os pegos por categoria), em ordem
  // crescente — é essa ordem que vira a nova numeração sequencial a partir
  // de "baseRenumeracao" no contrato de destino.
  const numerosMedicaoEnvolvidos = useMemo(() => {
    const conjunto = new Set();
    periodosFotosSelecionados.forEach((chave) => {
      const numero = Number(chave);
      if (numero > 0) conjunto.add(numero);
    });
    lancamentosParaTransferir.forEach((item) => {
      const numero = Number(item.medicao_numero);
      if (numero > 0) conjunto.add(numero);
    });
    return Array.from(conjunto).sort((a, b) => a - b);
  }, [periodosFotosSelecionados, lancamentosParaTransferir]);

  // Mapa { número antigo -> número novo }, renumerando em sequência a partir
  // do número-base (editável) escolhido para o contrato de destino.
  const mapaRenumeracaoMedicoes = useMemo(() => {
    const mapa = new Map();
    const base = Number(baseRenumeracao) > 0 ? Math.trunc(Number(baseRenumeracao)) : null;
    if (base == null) return mapa;
    numerosMedicaoEnvolvidos.forEach((numeroAntigo, indice) => {
      mapa.set(numeroAntigo, base + indice);
    });
    return mapa;
  }, [numerosMedicaoEnvolvidos, baseRenumeracao]);

  function numeroRenumerado(numero) {
    const numeroOriginal = Number(numero);
    return mapaRenumeracaoMedicoes.get(numeroOriginal) ?? numeroOriginal;
  }

  async function confirmarTransferenciaParcial(frente) {
    if (!novoContratoId) {
      alert("Selecione o novo contrato.");
      return;
    }

    if (Number(novoContratoId) === Number(contratoSelecionado)) {
      alert("A frente já pertence a este contrato.");
      return;
    }

    const contratoOrigem = contratos.find(
      (contrato) => Number(contrato.id) === Number(contratoSelecionado)
    );

    const contratoDestino = contratos.find(
      (contrato) => Number(contrato.id) === Number(novoContratoId)
    );

    if (!contratoDestino) {
      alert("Contrato de destino não encontrado.");
      return;
    }

    const nenhumaSelecao = periodosFotosSelecionados.size === 0 && lancamentosParaTransferir.length === 0;

    if (numerosMedicaoEnvolvidos.length > 0 && !(Number(baseRenumeracao) > 0)) {
      alert('Informe a numeração que a medição vai receber no contrato de destino (campo "Nova numeração no destino").');
      return;
    }

    const resumoSelecao =
      `${periodosFotosSelecionados.size} período(s) de fotos\n` +
      `${lancamentosParaTransferir.length} lançamento(s) de custo (${formatarMoeda(totalCustoSelecionado)})`;

    const resumoRenumeracao =
      numerosMedicaoEnvolvidos.length > 0
        ? "\n\nNumeração no contrato de destino:\n" +
          numerosMedicaoEnvolvidos
            .map((numeroAntigo) => `Medição ${numeroAntigo} -> Medição ${numeroRenumerado(numeroAntigo)}`)
            .join("\n")
        : "";

    const confirmar = window.confirm(
      (nenhumaSelecao
        ? `Nenhuma foto ou custo foi selecionado — será criada a frente "${frente.nome}" vazia em:\n\n`
        : `Deseja criar a frente "${frente.nome}" em:\n\n`) +
        `${contratoDestino.numero} - ${contratoDestino.nome}?\n\n` +
        (nenhumaSelecao ? "" : `Vai junto: ${resumoSelecao}`) +
        resumoRenumeracao +
        `\n\nO que não for selecionado continua na frente "${frente.nome}" do contrato atual` +
        (contratoOrigem ? ` (${contratoOrigem.numero} - ${contratoOrigem.nome}).` : ".")
    );

    if (!confirmar) {
      return;
    }

    setTransferindo(true);
    setProgressoTransferencia("");

    try {
      const { data: frenteExistente, error: erroBusca } = await supabase
        .from("frentes")
        .select("id, nome")
        .eq("contrato_id", Number(novoContratoId))
        .eq("nome", frente.nome.trim())
        .maybeSingle();

      if (erroBusca) {
        console.error("Erro ao verificar frente no destino:", erroBusca);
        alert(`Não foi possível verificar o contrato de destino.\n\n${erroBusca.message}`);
        return;
      }

      if (frenteExistente) {
        alert(
          `O contrato de destino já possui uma frente chamada "${frente.nome}".\n\n` +
            "Renomeie uma das frentes antes de fazer a transferência."
        );
        return;
      }

      const { data: frentesDestino, error: erroDestino } = await supabase
        .from("frentes")
        .select("id, ordem")
        .eq("contrato_id", Number(novoContratoId))
        .eq("status", "ativo")
        .order("ordem", { ascending: true });

      if (erroDestino) {
        console.error("Erro ao carregar frentes do destino:", erroDestino);
        alert(`Não foi possível carregar as frentes do contrato de destino.\n\n${erroDestino.message}`);
        return;
      }

      const maiorOrdemDestino =
        frentesDestino && frentesDestino.length > 0
          ? Math.max(...frentesDestino.map((item) => Number(item.ordem || 0)))
          : 0;

      const novaOrdem = Math.max(1, maiorOrdemDestino + 1);

      const { data: novaFrente, error: erroCriacao } = await supabase
        .from("frentes")
        .insert([
          {
            contrato_id: Number(novoContratoId),
            nome: frente.nome.trim(),
            drive_pasta_id: null,
            ordem: novaOrdem,
            status: "ativo",
            situacao: "em_andamento",
          },
        ])
        .select("id")
        .single();

      if (erroCriacao) {
        console.error("Erro ao criar a frente no contrato de destino:", erroCriacao);
        alert(`Não foi possível criar a frente no contrato de destino.\n\n${erroCriacao.message}`);
        return;
      }

      // Pasta da frente nova no Drive (se o contrato de destino tiver pasta).
      let drivePastaIdNovo = null;
      if (contratoDestino.drive_pasta_id) {
        try {
          drivePastaIdNovo = await criarPastaFrenteNoDrive(contratoDestino.drive_pasta_id, frente.nome.trim());
          const { error: erroPasta } = await supabase
            .from("frentes")
            .update({ drive_pasta_id: drivePastaIdNovo })
            .eq("id", novaFrente.id);
          if (erroPasta) console.error("Falha ao salvar o ID da pasta da frente nova:", erroPasta);
        } catch (erroDrive) {
          console.error("Falha ao criar a pasta da frente nova no Drive:", erroDrive);
          alert(
            "A frente foi criada no contrato de destino, mas não foi possível criar a pasta dela no Google Drive agora.\n\n" +
              (erroDrive.message || "") +
              "\n\nAs fotos e os custos selecionados não puderam ser movidos. Crie a pasta manualmente e tente mover o restante depois."
          );
        }
      }

      const avisos = [];
      let periodosFotosMovidos = 0;

      if (drivePastaIdNovo && frente.drive_pasta_id) {
        for (const numeroStr of periodosFotosSelecionados) {
          const numero = Number(numeroStr);
          const numeroNovo = numeroRenumerado(numero);
          setProgressoTransferencia(
            numeroNovo !== numero
              ? `Movendo fotos da Medição ${numero} (virando Medição ${numeroNovo})...`
              : `Movendo fotos da Medição ${numero}...`
          );
          try {
            await moverMedicaoFrenteNoDrive(frente.drive_pasta_id, numero, drivePastaIdNovo, numeroNovo);
            periodosFotosMovidos += 1;
          } catch (erroDrive) {
            console.error("Falha ao mover fotos da medição " + numero + ":", erroDrive);
            avisos.push(`Fotos da Medição ${numero}: ${erroDrive.message || "falha ao mover"}.`);
          }
        }
      } else if (periodosFotosSelecionados.size > 0) {
        avisos.push("Nenhuma foto foi movida porque a pasta da frente nova no Drive não pôde ser criada.");
      }

      let custosMovidos = 0;
      if (lancamentosParaTransferir.length > 0) {
        if (drivePastaIdNovo) {
          for (const item of lancamentosParaTransferir) {
            setProgressoTransferencia(
              `Movendo custo ${custosMovidos + 1} de ${lancamentosParaTransferir.length}: ${item.descricao}`
            );
            try {
              await enviarAcaoPlanilhaDrive({
                acao: "salvar_custo",
                drive_pasta_id: String(drivePastaIdNovo),
                contrato_numero: String(contratoDestino.numero),
                frente_nome: String(frente.nome.trim()),
                medicao_numero: item.medicao_numero ? numeroRenumerado(item.medicao_numero) : null,
                medicao_inicio: item.medicao_inicio || "",
                medicao_fim: item.medicao_fim || "",
                lancamento: item,
              });
              await enviarAcaoPlanilhaDrive({
                acao: "excluir_custo",
                drive_pasta_id: String(frente.drive_pasta_id),
                contrato_numero: String(contratoOrigem?.numero || ""),
                frente_nome: String(frente.nome.trim()),
                lancamento_id: String(item.id),
              });
              custosMovidos += 1;
            } catch (erroCusto) {
              console.error("Falha ao mover lançamento de custo:", item, erroCusto);
              avisos.push(
                `O lançamento "${item.descricao}" não foi movido: ${erroCusto.message || "falha na gravação"}. ` +
                  (lancamentosParaTransferir.length - custosMovidos - 1) +
                  " lançamento(s) restante(s) não foram tentados — abra a transferência de novo para continuar."
              );
              break;
            }
          }
        } else {
          avisos.push("Nenhum custo foi movido porque a pasta da frente nova no Drive não pôde ser criada.");
        }
      }

      setProgressoTransferencia("");
      setTransferindoId(null);
      setNovoContratoId("");
      setPeriodosTransferencia([]);
      setLancamentosTransferencia([]);
      setPeriodosFotosSelecionados(new Set());
      setPeriodosCustosSelecionados(new Set());
      setCategoriasCustosSelecionadas(new Set());

      await carregarFrentes(contratoSelecionado);

      alert(
        `Frente "${frente.nome}" criada em ${contratoDestino.numero} - ${contratoDestino.nome}.\n\n` +
          `${periodosFotosMovidos} período(s) de fotos e ${custosMovidos} lançamento(s) de custo movidos.\n\n` +
          `A frente "${frente.nome}" continua no contrato atual com o que não foi selecionado.` +
          (avisos.length ? "\n\nAvisos:\n- " + avisos.join("\n- ") : "")
      );
    } finally {
      setTransferindo(false);
      setProgressoTransferencia("");
    }
  }

  // ============================================================
  // ARQUIVAR / REATIVAR
  // ============================================================

  async function alterarStatusFrente(frente) {
    const statusAtual =
      frente.status || "ativo";

    const novoStatus =
      statusAtual === "arquivado"
        ? "ativo"
        : "arquivado";

    const confirmar = window.confirm(
      novoStatus === "arquivado"
        ? `Deseja arquivar a frente "${frente.nome}"?\n\n` +
            "Ela continuará registrada no sistema e no histórico, " +
            "mas deixará de aparecer entre as frentes ativas."
        : `Deseja reativar a frente "${frente.nome}"?`
    );

    if (!confirmar) {
      return;
    }

    setAlterandoStatus(true);

    try {
      const { error } = await supabase
        .from("frentes")
        .update({
          status: novoStatus,
        })
        .eq("id", frente.id);

      if (error) {
        console.error(
          "Erro ao alterar status da frente:",
          error
        );

        alert(
          `Não foi possível alterar o status da frente.\n\n${error.message}`
        );

        return;
      }

      // Arquivar sempre manda a pasta para OBRAS FINALIZADAS (junto com as
      // obras finalizadas, já que ambas significam "não está mais em
      // andamento"). Reativar devolve a pasta para onde a situação da frente
      // indica (em andamento ou finalizada).
      if (frente.drive_pasta_id) {
        try {
          const emAndamento =
            novoStatus === "arquivado"
              ? false
              : (frente.situacao || "em_andamento") !== "finalizada";

          await moverPastaFrenteNoDrive(frente.drive_pasta_id, emAndamento);
        } catch (erroDrive) {
          console.error("Falha ao mover a pasta da frente no Drive:", erroDrive);
          alert(
            `A frente foi ${novoStatus === "arquivado" ? "arquivada" : "reativada"}, mas não foi possível mover a pasta dela no Google Drive agora.\n\n` +
              (erroDrive.message || "") +
              "\n\nMova a pasta manualmente ou tente novamente mais tarde (a próxima sincronização também corrige isso quando a frente está ativa)."
          );
        }
      }

      if (
        novoStatus === "arquivado" &&
        editandoId === frente.id
      ) {
        cancelarEdicao();
      }

      if (
        transferindoId === frente.id
      ) {
        cancelarTransferencia();
      }

      await reorganizarOrdemAtivas(false);
      await carregarFrentes(
        contratoSelecionado
      );

      alert(
        novoStatus === "arquivado"
          ? `Frente "${frente.nome}" arquivada com sucesso.`
          : `Frente "${frente.nome}" reativada com sucesso.`
      );
    } finally {
      setAlterandoStatus(false);
    }
  }

  // ============================================================
  // EXCLUSÃO
  // ============================================================

  // Excluir uma frente apaga em cascata, no banco de dados, os vínculos
  // dela com medições e as fotos já selecionadas para relatórios dessa
  // frente. Por isso, antes de excluir, conferimos se existe algo
  // vinculado: se existir, bloqueamos a exclusão e orientamos a usar
  // "Arquivar" em vez de apagar o histórico. Só é possível excluir de
  // fato uma frente sem nenhuma medição e nenhuma foto de relatório
  // vinculada.

  async function excluirFrente(id) {
    const [
      { count: totalMedicoes, error: erroMedicoes },
      { count: totalFotosRelatorio, error: erroFotosRelatorio },
    ] = await Promise.all([
      supabase
        .from("medicao_frentes")
        .select("medicao_id", { count: "exact", head: true })
        .eq("frente_id", id),
      supabase
        .from("relatorio_fotos")
        .select("id", { count: "exact", head: true })
        .eq("frente_id", id),
    ]);

    if (erroMedicoes || erroFotosRelatorio) {
      console.error(
        "Erro ao conferir dados vinculados à frente:",
        erroMedicoes || erroFotosRelatorio
      );

      alert(
        "Não foi possível conferir se esta frente possui medições ou fotos de relatório vinculadas. Tente novamente."
      );

      return;
    }

    if ((totalMedicoes || 0) > 0 || (totalFotosRelatorio || 0) > 0) {
      alert(
        "Esta frente/obra não pode ser excluída porque possui dados vinculados:\n\n" +
          `- ${totalMedicoes || 0} medição(ões) vinculada(s)\n` +
          `- ${totalFotosRelatorio || 0} foto(s) de relatório vinculada(s)\n\n` +
          "Excluir a frente apagaria tudo isso sem possibilidade de desfazer. " +
          "Para preservar o histórico, use \"Arquivar\" em vez de excluir."
      );

      return;
    }

    const confirmar = window.confirm(
      "Esta frente/obra não possui medições nem fotos de relatório vinculadas.\n\n" +
        "Deseja realmente excluí-la? Esta ação não poderá ser desfeita."
    );

    if (!confirmar) {
      return;
    }

    const { error } = await supabase
      .from("frentes")
      .delete()
      .eq("id", id);

    if (error) {
      console.error(
        "Erro ao excluir frente:",
        error
      );

      alert(
        `Não foi possível excluir a frente.\n\n${error.message}`
      );

      return;
    }

    await reorganizarOrdemAtivas();
  }

  // ============================================================
  // REORGANIZAÇÃO
  // ============================================================

  async function reorganizarOrdemAtivas(
    recarregar = true
  ) {
    if (!contratoSelecionado) {
      return;
    }

    const {
      data: lista,
      error,
    } = await supabase
      .from("frentes")
      .select("id, ordem, situacao")
      .eq(
        "contrato_id",
        Number(contratoSelecionado)
      )
      .eq("status", "ativo")
      .eq("situacao", "em_andamento")
      .order("ordem", {
        ascending: true,
      });

    if (error) {
      console.error(
        "Erro ao carregar ordem das frentes:",
        error
      );

      alert(
        `Não foi possível reorganizar as frentes.\n\n${error.message}`
      );

      return;
    }

    for (
      let i = 0;
      i < (lista || []).length;
      i++
    ) {
      const {
        error: erroAtualizacao,
      } = await supabase
        .from("frentes")
        .update({
          ordem: i + 1,
        })
        .eq("id", lista[i].id);

      if (erroAtualizacao) {
        console.error(
          "Erro ao reorganizar ordem:",
          erroAtualizacao
        );

        alert(
          `Não foi possível reorganizar a ordem.\n\n${erroAtualizacao.message}`
        );

        return;
      }
    }

    if (recarregar) {
      await carregarFrentes(
        contratoSelecionado
      );
    }
  }

  // ============================================================
  // MOVER FRENTE
  // ============================================================

  async function moverFrente(
    id,
    direcao
  ) {
    const listaAtivas = [
      ...frentesOrdenaveis,
    ].sort(
      (a, b) =>
        Number(a.ordem || 0) -
        Number(b.ordem || 0)
    );

    const indice =
      listaAtivas.findIndex(
        (frente) => frente.id === id
      );

    if (indice === -1) {
      return;
    }

    const novoIndice =
      indice + direcao;

    if (
      novoIndice < 0 ||
      novoIndice >= listaAtivas.length
    ) {
      return;
    }

    const frenteAtual =
      listaAtivas[indice];

    const frenteDestino =
      listaAtivas[novoIndice];

    const ordemAtual =
      Number(frenteAtual.ordem);

    const ordemDestino =
      Number(frenteDestino.ordem);

    const maiorOrdem =
      listaAtivas.length > 0
        ? Math.max(
            ...listaAtivas.map(
              (frente) =>
                Number(
                  frente.ordem || 0
                )
            )
          )
        : 0;

    const ordemTemporaria =
      Math.max(
        1,
        maiorOrdem + 1000
      );

    const {
      error: erroTemporario,
    } = await supabase
      .from("frentes")
      .update({
        ordem: ordemTemporaria,
      })
      .eq(
        "id",
        frenteAtual.id
      );

    if (erroTemporario) {
      console.error(
        "Erro ao preparar movimentação:",
        erroTemporario
      );

      alert(
        `Não foi possível mover a frente.\n\n${erroTemporario.message}`
      );

      return;
    }

    const {
      error: erroDestino,
    } = await supabase
      .from("frentes")
      .update({
        ordem: ordemAtual,
      })
      .eq(
        "id",
        frenteDestino.id
      );

    if (erroDestino) {
      console.error(
        "Erro ao mover frente de destino:",
        erroDestino
      );

      alert(
        `Não foi possível mover a frente.\n\n${erroDestino.message}`
      );

      await carregarFrentes(
        contratoSelecionado
      );

      return;
    }

    const {
      error: erroAtual,
    } = await supabase
      .from("frentes")
      .update({
        ordem: ordemDestino,
      })
      .eq(
        "id",
        frenteAtual.id
      );

    if (erroAtual) {
      console.error(
        "Erro ao finalizar movimentação:",
        erroAtual
      );

      alert(
        `Não foi possível finalizar a movimentação.\n\n${erroAtual.message}`
      );

      await carregarFrentes(
        contratoSelecionado
      );

      return;
    }

    await carregarFrentes(
      contratoSelecionado
    );
  }

  // ============================================================
  // RENDER
  // ============================================================

  return (
    <div className="frentes-page">

      {/* ======================================================
          TOPO
      ====================================================== */}

      <div className="frentes-topo">
        <div>

          {voltarContrato && (
            <button
              type="button"
              onClick={voltarContrato}
              className="frentes-voltar"
            >
              ← Voltar para o contrato
            </button>
          )}

          <h1>
            {somenteFinalizadas
              ? "Obras finalizadas"
              : "Obras em andamento"}
          </h1>

        </div>
      </div>

      {avisoSincronizacaoDrive && (
        <p style={{ margin: "0 0 14px", color: "#52514e", fontSize: "13px" }}>
          {avisoSincronizacaoDrive}
        </p>
      )}

      {/* ======================================================
          CONTRATO
      ====================================================== */}

      {contratoSelecionadoProp == null && (
        <div className="frentes-cadastro">
          <h2>Contrato</h2>

          {carregandoContratos ? (
            <div className="frentes-vazio">
              <p>
                Carregando contratos...
              </p>
            </div>
          ) : contratos.length === 0 ? (
            <div className="frentes-vazio">
              <p>
                Nenhum contrato cadastrado.
              </p>

              <p>
                Cadastre um contrato antes de
                criar uma frente/obra.
              </p>
            </div>
          ) : (
            <select
              value={
                contratoSelecionado
              }
              onChange={(e) =>
                setContratoSelecionadoInterno(
                  e.target.value
                )
              }
            >
              {contratos.map(
                (contrato) => (
                  <option
                    key={contrato.id}
                    value={contrato.id}
                  >
                    {contrato.numero} -{" "}
                    {contrato.nome}
                  </option>
                )
              )}
            </select>
          )}
        </div>
      )}

      {/* ======================================================
          CADASTRO
      ====================================================== */}

      {contratos.length > 0 && (
        <div className="frentes-cadastro">
          <h2>
            {editandoId
              ? "Editar Frente / Obra"
              : "Nova Frente / Obra"}
          </h2>

          <form
            onSubmit={
              adicionarOuSalvarFrente
            }
          >
            <input
              type="text"
              placeholder="Ex.: ETA - Ingleses"
              value={nome}
              onChange={(e) =>
                setNome(
                  e.target.value
                )
              }
              disabled={salvando}
            />

            {editandoId ? (
              <label
                className="frente-pasta-drive-campo"
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: "6px",
                  width: "100%",
                }}
              >
                <span>Pasta Fotos desta frente no Google Drive</span>
                <input
                  type="text"
                  placeholder="Cole o link da pasta Fotos ou somente o ID"
                  value={drivePastaId}
                  onChange={(e) => setDrivePastaId(e.target.value)}
                  disabled={salvando}
                  required
                  style={{ width: "100%" }}
                />
                <small style={{ color: "#64748b", fontSize: "0.85rem" }}>
                  Só altere isto se a pasta vinculada estiver errada.
                </small>
              </label>
            ) : (
              <small style={{ color: "#64748b", fontSize: "0.85rem" }}>
                A pasta desta frente será criada automaticamente no Google Drive, dentro de "OBRAS EM ANDAMENTO" do contrato.
              </small>
            )}

            <button
              type="submit"
              className={editandoId ? "frente-botao-salvar" : "frente-botao-adicionar"}
              disabled={salvando}
            >
              {salvando
                ? "Salvando..."
                : editandoId
                  ? "Salvar Alteração"
                  : "+ Adicionar Frente / Obra"}
            </button>

            {editandoId && (
              <button
                type="button"
                onClick={
                  cancelarEdicao
                }
                disabled={salvando}
              >
                Cancelar
              </button>
            )}
          </form>
        </div>
      )}

      {/* ======================================================
          LISTA
      ====================================================== */}

      <div className="lista-frentes">

        <div className="frentes-lista-topo">
          <div>
            <h2>
              {somenteFinalizadas
                ? "Obras finalizadas"
                : "Obras em andamento"}
            </h2>

            <p>
              Em andamento:{" "}
              {frentesEmAndamento.length}
              {" · "}
              Finalizadas:{" "}
              {frentesFinalizadas.length}
              {" · "}
              Arquivadas:{" "}
              {frentesArquivadas.length}
            </p>
          </div>

          <div className="frentes-filtros">

            <div className="frentes-filtro">
              <label htmlFor="filtro-status-frentes">
                Cadastro:
              </label>

              <select
                id="filtro-status-frentes"
                value={filtroStatus}
                onChange={(e) =>
                  setFiltroStatus(
                    e.target.value
                  )
                }
              >
                <option value="ativo">
                  Ativas
                </option>

                <option value="arquivado">
                  Arquivadas
                </option>

                <option value="todos">
                  Todas
                </option>
              </select>
            </div>

            {contratoSelecionadoProp == null && (
              <div className="frentes-filtro">
                <label htmlFor="filtro-situacao-frentes">
                  Situação:
                </label>

                <select
                  id="filtro-situacao-frentes"
                  value={filtroSituacao}
                  onChange={(e) =>
                    setFiltroSituacao(
                      e.target.value
                    )
                  }
                >
                  <option value="todas">
                    Todas
                  </option>

                  <option value="em_andamento">
                    Em andamento
                  </option>

                  <option value="finalizada">
                    Finalizadas
                  </option>
                </select>
              </div>
            )}

          </div>
        </div>

        {carregandoFrentes ? (
          <div className="frentes-vazio">
            <p>
              Carregando frentes...
            </p>
          </div>
        ) : frentesVisiveis.length === 0 ? (
          <div className="frentes-vazio">
            <p>
              {somenteFinalizadas
                ? "Nenhuma obra finalizada para este contrato."
                : contratoSelecionadoProp != null
                  ? "Nenhuma obra em andamento para este contrato."
                  : filtroStatus === "arquivado"
                    ? "Nenhuma frente arquivada para este contrato."
                    : filtroSituacao ===
                        "em_andamento"
                      ? "Nenhuma obra em andamento para este contrato."
                      : filtroSituacao ===
                          "finalizada"
                        ? "Nenhuma obra finalizada para este contrato."
                        : filtroStatus ===
                            "todos"
                          ? "Nenhuma frente/obra cadastrada para este contrato."
                          : "Nenhuma frente ativa para este contrato."}
            </p>
          </div>
        ) : (
          <div className="frentes-grid">

            {frentesVisiveis.map(
              (frente) => {
                const arquivada =
                  frente.status ===
                  "arquivado";

                const finalizada =
                  frente.situacao ===
                  "finalizada";

                const emAndamento =
                  !finalizada;

                const listaOrdenada = [
                  ...frentesOrdenaveis,
                ].sort(
                  (a, b) =>
                    Number(
                      a.ordem || 0
                    ) -
                    Number(
                      b.ordem || 0
                    )
                );

                const indiceAtiva =
                  listaOrdenada.findIndex(
                    (item) =>
                      item.id ===
                      frente.id
                  );

                return (
                  <div
                    className={`frente-card ${
                      arquivada
                        ? "frente-card-arquivada"
                        : ""
                    } ${
                      finalizada
                        ? "frente-card-finalizada"
                        : ""
                    }`}
                    key={frente.id}
                  >

                    <div className="frente-info">

                      <div className="frente-cabecalho">

                        <span>
                          {arquivada
                            ? "Frente / Obra arquivada"
                            : finalizada
                              ? "Obra finalizada"
                              : `Frente / Obra ${frente.ordem}`}
                        </span>

                        {!arquivada && (
                          <span
                            className={
                              finalizada
                                ? "frente-badge-finalizada"
                                : "frente-badge-andamento"
                            }
                          >
                            {finalizada
                              ? "Finalizada"
                              : "Em andamento"}
                          </span>
                        )}

                      </div>

                      <h3>
                        {frente.nome}
                      </h3>

                    </div>

                    <div className="frente-acoes">

                      {/* =================================================
                          ABRIR OBRA
                          ESTE BOTÃO FICA SEMPRE VISÍVEL PARA
                          OBRAS NÃO ARQUIVADAS.
                      ================================================= */}

                      {!arquivada && (
                        <button
                          type="button"
                          className="frente-abrir"
                          onClick={() =>
                            abrirObra(
                              frente
                            )
                          }
                          disabled={
                            salvando ||
                            transferindo ||
                            alterandoStatus ||
                            alterandoSituacao
                          }
                        >
                          Abrir obra
                        </button>
                      )}

                      {/* =================================================
                          MOVIMENTAÇÃO
                      ================================================= */}

                      {!arquivada &&
                        emAndamento && (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                moverFrente(
                                  frente.id,
                                  -1
                                )
                              }
                              disabled={
                                indiceAtiva ===
                                  0 ||
                                salvando ||
                                transferindo ||
                                alterandoStatus ||
                                alterandoSituacao
                              }
                              title="Subir"
                            >
                              ↑
                            </button>

                            <button
                              type="button"
                              onClick={() =>
                                moverFrente(
                                  frente.id,
                                  1
                                )
                              }
                              disabled={
                                indiceAtiva ===
                                  listaOrdenada.length -
                                    1 ||
                                salvando ||
                                transferindo ||
                                alterandoStatus ||
                                alterandoSituacao
                              }
                              title="Descer"
                            >
                              ↓
                            </button>
                          </>
                        )}

                      {/* EDITAR */}

                      {!arquivada && (
                        <button
                          type="button"
                          onClick={() =>
                            iniciarEdicao(
                              frente
                            )
                          }
                          disabled={
                            salvando ||
                            transferindo ||
                            alterandoStatus ||
                            alterandoSituacao
                          }
                        >
                          Editar
                        </button>
                      )}

                      {/* FINALIZAR / REABRIR */}

                      {!arquivada && (
                        <button
                          type="button"
                          className={
                            finalizada
                              ? "frente-reabrir"
                              : "frente-finalizar"
                          }
                          onClick={() =>
                            alterarSituacaoFrente(
                              frente
                            )
                          }
                          disabled={
                            salvando ||
                            transferindo ||
                            alterandoStatus ||
                            alterandoSituacao
                          }
                        >
                          {finalizada
                            ? "Reabrir obra"
                            : "Finalizar obra"}
                        </button>
                      )}

                      {/* ARQUIVAR / REATIVAR */}

                      <button
                        type="button"
                        className={
                          arquivada
                            ? "frente-reativar"
                            : "frente-arquivar"
                        }
                        onClick={() =>
                          alterarStatusFrente(
                            frente
                          )
                        }
                        disabled={
                          salvando ||
                          transferindo ||
                          alterandoStatus ||
                          alterandoSituacao
                        }
                      >
                        {arquivada
                          ? "Reativar"
                          : "Arquivar"}
                      </button>

                      {/* EXCLUIR */}

                      <button
                        type="button"
                        className="frente-excluir"
                        onClick={() =>
                          excluirFrente(
                            frente.id
                          )
                        }
                        disabled={
                          salvando ||
                          transferindo ||
                          alterandoStatus ||
                          alterandoSituacao
                        }
                      >
                        Excluir
                      </button>

                      {/* TRANSFERIR PARA OUTRO CONTRATO */}

                      <button
                        type="button"
                        onClick={() =>
                          iniciarTransferencia(
                            frente
                          )
                        }
                        disabled={
                          salvando ||
                          transferindo ||
                          alterandoStatus ||
                          alterandoSituacao
                        }
                      >
                        Transferir para outro contrato
                      </button>

                    </div>

                    {/* =================================================
                        TRANSFERÊNCIA PARCIAL
                    ================================================= */}

                    {transferindoId === frente.id && (
                      <div className="frente-transferencia">

                        <div className="frente-transferencia-linha">
                          <select
                            value={novoContratoId}
                            onChange={(e) => setNovoContratoId(e.target.value)}
                            disabled={transferindo}
                          >
                            <option value="">Selecione o novo contrato...</option>
                            {contratos
                              .filter((contrato) => Number(contrato.id) !== Number(contratoSelecionado))
                              .map((contrato) => (
                                <option key={contrato.id} value={contrato.id}>
                                  {contrato.numero} - {contrato.nome}
                                </option>
                              ))}
                          </select>

                          <button type="button" onClick={cancelarTransferencia} disabled={transferindo}>
                            Cancelar
                          </button>
                        </div>

                        <p className="frente-transferencia-explicacao">
                          Cria a frente <strong>"{frente.nome}"</strong> no contrato escolhido, levando só o que for
                          marcado abaixo. O que não for marcado continua aqui, nesta frente.
                        </p>

                        {!frente.drive_pasta_id && (
                          <p className="frente-transferencia-aviso">
                            Esta frente não tem pasta no Google Drive — não há fotos nem custos para escolher. A
                            transferência vai só criar a frente vazia no contrato novo.
                          </p>
                        )}

                        {carregandoOpcoesTransferencia && (
                          <p className="frente-transferencia-info">Consultando fotos e custos desta frente no Drive...</p>
                        )}

                        {erroOpcoesTransferencia && (
                          <p className="frente-transferencia-erro" role="alert">{erroOpcoesTransferencia}</p>
                        )}

                        {!carregandoOpcoesTransferencia && !erroOpcoesTransferencia && frente.drive_pasta_id && (
                          <div className="frente-transferencia-opcoes">

                            <div className="frente-transferencia-bloco">
                              <h4>📷 Fotos — por período (medição)</h4>
                              {periodosTransferencia.length === 0 ? (
                                <p className="frente-transferencia-vazio">Nenhuma medição com fotos encontrada nesta frente.</p>
                              ) : (
                                <ul className="frente-transferencia-lista">
                                  {periodosTransferencia.map((medicao) => {
                                    const chave = String(medicao.numero);
                                    return (
                                      <li key={chave}>
                                        <label>
                                          <input
                                            type="checkbox"
                                            checked={periodosFotosSelecionados.has(chave)}
                                            onChange={() => alternarNoConjunto(setPeriodosFotosSelecionados, chave)}
                                            disabled={transferindo}
                                          />
                                          {medicao.nome}
                                        </label>
                                      </li>
                                    );
                                  })}
                                </ul>
                              )}
                            </div>

                            <div className="frente-transferencia-bloco">
                              <h4>💰 Custos — por período (medição)</h4>
                              {periodosCustoDisponiveis.length === 0 ? (
                                <p className="frente-transferencia-vazio">Nenhum custo lançado nesta frente.</p>
                              ) : (
                                <ul className="frente-transferencia-lista">
                                  {periodosCustoDisponiveis.map((periodo) => (
                                    <li key={periodo.chave}>
                                      <label>
                                        <input
                                          type="checkbox"
                                          checked={periodosCustosSelecionados.has(periodo.chave)}
                                          onChange={() => alternarNoConjunto(setPeriodosCustosSelecionados, periodo.chave)}
                                          disabled={transferindo}
                                        />
                                        {periodo.titulo} — {formatarMoeda(periodo.subtotal)}
                                      </label>
                                    </li>
                                  ))}
                                </ul>
                              )}
                            </div>

                            {categoriasTransferenciaDisponiveis.length > 0 && (
                              <div className="frente-transferencia-bloco">
                                <h4>💰 Custos — por categoria (de qualquer período)</h4>
                                <ul className="frente-transferencia-lista">
                                  {categoriasTransferenciaDisponiveis.map((item) => (
                                    <li key={item.categoria}>
                                      <label>
                                        <input
                                          type="checkbox"
                                          checked={categoriasCustosSelecionadas.has(item.categoria)}
                                          onChange={() => alternarNoConjunto(setCategoriasCustosSelecionadas, item.categoria)}
                                          disabled={transferindo}
                                        />
                                        {item.categoria} — {formatarMoeda(item.subtotal)}
                                      </label>
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            )}

                            {lancamentosTransferencia.length > 0 && (
                              <p className="frente-transferencia-resumo">
                                Custos selecionados: {formatarMoeda(totalCustoSelecionado)} de {formatarMoeda(totalCustoFrenteOrigem)}
                                {" "}({lancamentosParaTransferir.length} de {lancamentosTransferencia.length} lançamento(s))
                              </p>
                            )}

                            {numerosMedicaoEnvolvidos.length > 0 && (
                              <div className="frente-transferencia-bloco">
                                <h4>🔢 Numeração no contrato de destino</h4>
                                <label className="frente-transferencia-renumeracao-campo">
                                  Nova numeração no destino (a partir de):
                                  <input
                                    type="number"
                                    min="1"
                                    step="1"
                                    value={baseRenumeracao}
                                    onChange={(e) => setBaseRenumeracao(e.target.value)}
                                    disabled={transferindo}
                                  />
                                </label>
                                <p className="frente-transferencia-explicacao">
                                  {sugestaoBaseRenumeracao === 1
                                    ? 'Sugestão: "1", porque o contrato de destino ainda não tem nenhuma medição.'
                                    : sugestaoBaseRenumeracao != null
                                    ? `Sugestão: "${sugestaoBaseRenumeracao}", a próxima depois da última medição já cadastrada no contrato de destino.`
                                    : "Ajuste se o número sugerido não for o esperado."}
                                </p>
                                <ul className="frente-transferencia-lista">
                                  {numerosMedicaoEnvolvidos.map((numeroAntigo) => (
                                    <li key={numeroAntigo}>
                                      Medição {numeroAntigo} → Medição {numeroRenumerado(numeroAntigo)}
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            )}
                          </div>
                        )}

                        {progressoTransferencia && (
                          <p className="frente-transferencia-info">{progressoTransferencia}</p>
                        )}

                        <div className="frente-transferencia-acoes">
                          <button
                            type="button"
                            className="frente-transferencia-confirmar"
                            onClick={() => confirmarTransferenciaParcial(frente)}
                            disabled={transferindo || carregandoOpcoesTransferencia || !novoContratoId}
                          >
                            {transferindo ? "Transferindo..." : "Criar frente no novo contrato"}
                          </button>
                        </div>

                      </div>
                    )}

                  </div>
                );
              }
            )}

          </div>
        )}
      </div>
    </div>
  );
}
