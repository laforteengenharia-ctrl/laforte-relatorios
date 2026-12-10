import { useEffect, useState } from "react";

import "./Contratos.css";

import Modal from "../../components/Modal/Modal";
import ContratoForm from "../../components/ContratoForm/ContratoForm";
import ImportarContratosDrive from "./ImportarContratosDrive";

import { supabase } from "../../services/supabase";
import {
  criarPastaContratoNoDrive,
  moverPastaContratoNoDrive,
  sincronizarEstruturaDriveAutomatico,
} from "../../services/estruturaDrive";

export default function Contratos({ abrirContrato }) {
  const [modalAberto, setModalAberto] = useState(false);

  const [contratos, setContratos] = useState([]);
  const [contratosFiltrados, setContratosFiltrados] = useState([]);

  const [pesquisa, setPesquisa] = useState("");
  const [filtroStatus, setFiltroStatus] = useState("ativo");

  const [editando, setEditando] = useState(false);

  const [carregando, setCarregando] = useState(true);
  const [salvando, setSalvando] = useState(false);

  // Aviso discreto (não bloqueia a tela) sobre a última sincronização
  // automática com o Drive, feita toda vez que a tela abre.
  const [avisoSincronizacaoDrive, setAvisoSincronizacaoDrive] = useState("");

  const [contrato, setContrato] = useState({
    id: null,
    numero: "",
    nome: "",
    cliente: "",
    cidade: "",
    uf: "SC",
    status: "Ativo",
    // Guarda o status como estava antes de abrir a edição, só para saber
    // se a mudança de status desta edição precisa mover a pasta no Drive
    // (não é enviado ao banco).
    statusOriginal: "ativo",
  });

  // =====================================================
  // NORMALIZAR STATUS
  // =====================================================

  function normalizarStatus(status) {
    const valor = String(status || "")
      .trim()
      .toLowerCase();

    if (valor === "ativo") {
      return "ativo";
    }

    if (valor === "encerrado") {
      return "encerrado";
    }

    if (valor === "suspenso") {
      return "suspenso";
    }

    return "ativo";
  }

  function mostrarStatus(status) {
    const valor = normalizarStatus(status);

    if (valor === "ativo") {
      return "Ativo";
    }

    if (valor === "encerrado") {
      return "Encerrado";
    }

    if (valor === "suspenso") {
      return "Suspenso";
    }

    return "Ativo";
  }

  // =====================================================
  // CARREGAR CONTRATOS
  // =====================================================

  async function carregarContratos() {
    setCarregando(true);

    const { data, error } = await supabase
      .from("contratos")
      .select(
        "id, numero, nome, cliente, descricao, status, drive_pasta_id, drive_caminho, created_at, updated_at, cidade, uf, valor_contrato"
      )
      .order("id", { ascending: false });

    if (error) {
      console.error("Erro ao carregar contratos:", error);
      alert("Não foi possível carregar os contratos.");
      setCarregando(false);
      return;
    }

    const contratosOrdenados = [...(data || [])].sort((a, b) =>
      String(a.numero || "").localeCompare(
        String(b.numero || ""),
        "pt-BR",
        { numeric: true, sensitivity: "base" }
      )
    );

    setContratos(contratosOrdenados);
    setContratosFiltrados(contratosOrdenados);

    setCarregando(false);
  }

  // =====================================================
  // SINCRONIZAÇÃO AUTOMÁTICA COM O DRIVE
  // =====================================================
  // Toda vez que esta tela abre, confere silenciosamente se alguém criou ou
  // moveu uma pasta de contrato/frente direto no Google Drive, e atualiza o
  // banco de acordo (ver src/services/estruturaDrive.js). Erros aqui não
  // bloqueiam a tela — os contratos já cadastrados continuam aparecendo
  // normalmente mesmo se o Drive estiver indisponível.

  useEffect(() => {
    let ativo = true;

    // Carrega a lista de contratos imediatamente (consulta rápida e direta
    // no banco), sem esperar a sincronização com o Drive. A sincronização
    // varre a estrutura inteira de pastas (Contratos Ativos + Inativos) no
    // Google Drive e pode demorar bem mais — por isso ela roda em segundo
    // plano, sem travar a tela, e só recarrega a lista se tiver mudado algo.
    // eslint-disable-next-line react-hooks/set-state-in-effect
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
              `${totais.frentesNovas} frente(s) nova(s), ${totais.statusAtualizados} status atualizado(s), ` +
              `${totais.situacoesAtualizadas} situação(ões) de obra atualizada(s).`
          );
          await carregarContratos();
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

  // =====================================================
  // PESQUISA + FILTRO DE STATUS
  // =====================================================

  useEffect(() => {
    const texto = pesquisa.toLowerCase().trim();

    const filtrados = contratos.filter((item) => {
      const correspondePesquisa =
        (item.numero || "").toLowerCase().includes(texto) ||
        (item.nome || "").toLowerCase().includes(texto) ||
        (item.cliente || "").toLowerCase().includes(texto) ||
        (item.cidade || "").toLowerCase().includes(texto);

      const status = normalizarStatus(item.status);

      const correspondeStatus =
        filtroStatus === "todos" || status === filtroStatus;

      return correspondePesquisa && correspondeStatus;
    });

    // Sincroniza a lista filtrada com a pesquisa/filtro de status atuais.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setContratosFiltrados(filtrados);
  }, [pesquisa, filtroStatus, contratos]);

  // =====================================================
  // ATUALIZAR CAMPO
  // =====================================================

  function atualizarCampo(campo, valor) {
    setContrato((anterior) => ({
      ...anterior,
      [campo]: valor,
    }));
  }

  // =====================================================
  // NOVO CONTRATO
  // =====================================================

  function novoContrato() {
    setContrato({
      id: null,
      numero: "",
      nome: "",
      cliente: "",
      cidade: "",
      uf: "SC",
      status: "Ativo",
      statusOriginal: "ativo",
    });

    setEditando(false);
    setModalAberto(true);
  }

  // =====================================================
  // EDITAR CONTRATO
  // =====================================================

  function editarContrato(item) {
    setContrato({
      id: item.id,
      numero: item.numero || "",
      nome: item.nome || "",
      cliente: item.cliente || "",
      cidade: item.cidade || "",
      uf: item.uf || "SC",
      status: mostrarStatus(item.status),
      statusOriginal: normalizarStatus(item.status),
      driveOriginal: item.drive_pasta_id || "",
    });

    setEditando(true);
    setModalAberto(true);
  }

  // =====================================================
  // SALVAR CONTRATO
  // =====================================================

  async function salvarContrato(evento) {
    evento.preventDefault();

    if (!contrato.numero.trim()) {
      alert("Preencha o Número do Contrato.");
      return;
    }

    if (!contrato.nome.trim()) {
      alert("Preencha o Nome da Obra.");
      return;
    }

    if (!contrato.cliente.trim()) {
      alert("Preencha o Cliente.");
      return;
    }

    setSalvando(true);

    const dados = {
      numero: contrato.numero.trim(),
      nome: contrato.nome.trim(),
      cliente: contrato.cliente.trim(),
      cidade: contrato.cidade?.trim() || "",
      uf: contrato.uf || "SC",

      // O banco exige os valores em minúsculo
      status: normalizarStatus(contrato.status),
    };

    try {
      // ===================================================
      // EDITAR
      // ===================================================

      if (editando) {
        const { error } = await supabase
          .from("contratos")
          .update(dados)
          .eq("id", contrato.id);

        if (error) {
          console.error("Erro ao editar contrato:", error);

          alert(
            `Não foi possível atualizar o contrato.\n\n${error.message}`
          );

          return;
        }

        // Se a edição mudou o contrato de "ativo" para não-ativo (ou
        // vice-versa), move a pasta dele entre Contratos Ativos/Inativos no
        // Drive — igual ao que acontece ao clicar em Inativar/Reativar.
        const eraAtivo = contrato.statusOriginal === "ativo";
        const ficouAtivo = dados.status === "ativo";
        if (eraAtivo !== ficouAtivo && contrato.driveOriginal) {
          try {
            await moverPastaContratoNoDrive(contrato.driveOriginal, ficouAtivo);
          } catch (erroDrive) {
            console.error("Falha ao mover a pasta do contrato no Drive:", erroDrive);
            alert(
              "O contrato foi salvo, mas não foi possível mover a pasta dele no Google Drive agora.\n\n" +
                (erroDrive.message || "") +
                "\n\nMova a pasta manualmente ou tente novamente mais tarde (a próxima sincronização também corrige isso)."
            );
          }
        }
      }

      // ===================================================
      // NOVO
      // ===================================================

      else {
        const { data: novo, error } = await supabase
          .from("contratos")
          .insert([dados])
          .select("id")
          .single();

        if (error) {
          console.error("Erro ao criar contrato:", error);

          alert(
            `Não foi possível criar o contrato.\n\n${error.message}`
          );

          return;
        }

        // Cria a pasta do contrato no Drive (dentro de Contratos Ativos,
        // já com OBRAS EM ANDAMENTO/OBRAS FINALIZADAS) e salva o ID dela no
        // contrato recém-criado. Se isso falhar, o contrato continua
        // cadastrado — a pasta pode ser criada manualmente no Drive depois
        // (a próxima sincronização encontra e vincula pelo número/nome).
        try {
          const drivePastaId = await criarPastaContratoNoDrive(dados.numero, dados.nome);
          const { error: erroPasta } = await supabase
            .from("contratos")
            .update({ drive_pasta_id: drivePastaId })
            .eq("id", novo.id);
          if (erroPasta) {
            console.error("Falha ao salvar o ID da pasta do contrato:", erroPasta);
          }
        } catch (erroDrive) {
          console.error("Falha ao criar a pasta do contrato no Drive:", erroDrive);
          alert(
            "O contrato foi criado, mas não foi possível criar a pasta dele no Google Drive agora.\n\n" +
              (erroDrive.message || "") +
              "\n\nCrie a pasta manualmente em Contratos Ativos, no padrão \"Contrato " +
              dados.numero +
              " - " +
              dados.nome +
              '", com as subpastas OBRAS EM ANDAMENTO e OBRAS FINALIZADAS — a próxima sincronização encontra e vincula ela sozinha.'
          );
        }
      }

      await carregarContratos();

      setModalAberto(false);

      setContrato({
        id: null,
        numero: "",
        nome: "",
        cliente: "",
        cidade: "",
        uf: "SC",
        status: "Ativo",
        statusOriginal: "ativo",
      });

      setEditando(false);
    } finally {
      setSalvando(false);
    }
  }

  // =====================================================
  // INATIVAR / REATIVAR CONTRATO
  // =====================================================

  async function alterarStatusContrato(item) {
    const statusAtual = normalizarStatus(item.status);

    const novoStatus =
      statusAtual === "ativo" ? "encerrado" : "ativo";

    const acao =
      novoStatus === "encerrado" ? "inativar" : "reativar";

    const confirmar = window.confirm(
      novoStatus === "encerrado"
        ? `Deseja inativar o contrato "${item.numero} - ${item.nome}"?\n\nO contrato não será excluído. Ele permanecerá no sistema para preservar o histórico.`
        : `Deseja reativar o contrato "${item.numero} - ${item.nome}"?`
    );

    if (!confirmar) {
      return;
    }

    const { error } = await supabase
      .from("contratos")
      .update({
        status: novoStatus,
      })
      .eq("id", item.id);

    if (error) {
      console.error(`Erro ao ${acao} contrato:`, error);

      alert(
        `Não foi possível ${acao} o contrato.\n\n${error.message}`
      );

      return;
    }

    // Move a pasta do contrato no Drive entre Contratos Ativos/Inativos.
    if (item.drive_pasta_id) {
      try {
        await moverPastaContratoNoDrive(item.drive_pasta_id, novoStatus === "ativo");
      } catch (erroDrive) {
        console.error("Falha ao mover a pasta do contrato no Drive:", erroDrive);
        alert(
          `O contrato foi ${novoStatus === "ativo" ? "reativado" : "inativado"}, mas não foi possível mover a pasta dele no Google Drive agora.\n\n` +
            (erroDrive.message || "") +
            "\n\nMova a pasta manualmente ou tente novamente mais tarde (a próxima sincronização também corrige isso)."
        );
      }
    }

    await carregarContratos();
  }

  // =====================================================
  // EXCLUIR CONTRATO
  // =====================================================
  // Excluir um contrato apaga em cascata, no banco de dados, todas as
  // frentes e medições vinculadas a ele (e tudo que depende delas:
  // vínculos, fotos e legendas dos relatórios). Por isso, antes de
  // excluir, conferimos se existe algo vinculado: se existir, bloqueamos
  // a exclusão e orientamos a usar "Inativar" em vez de apagar o
  // histórico. Só é possível excluir de fato um contrato sem nenhuma
  // frente e nenhuma medição cadastrada.

  async function excluirContrato(id) {
    const [
      { count: totalFrentes, error: erroFrentes },
      { count: totalMedicoes, error: erroMedicoes },
    ] = await Promise.all([
      supabase
        .from("frentes")
        .select("id", { count: "exact", head: true })
        .eq("contrato_id", id),
      supabase
        .from("medicoes")
        .select("id", { count: "exact", head: true })
        .eq("contrato_id", id),
    ]);

    if (erroFrentes || erroMedicoes) {
      console.error(
        "Erro ao conferir dados vinculados ao contrato:",
        erroFrentes || erroMedicoes
      );

      alert(
        "Não foi possível conferir se este contrato possui frentes ou medições vinculadas. Tente novamente."
      );

      return;
    }

    if ((totalFrentes || 0) > 0 || (totalMedicoes || 0) > 0) {
      alert(
        "Este contrato não pode ser excluído porque possui dados vinculados:\n\n" +
          `- ${totalFrentes || 0} frente(s)/obra(s)\n` +
          `- ${totalMedicoes || 0} medição(ões)\n\n` +
          "Excluir o contrato apagaria tudo isso (incluindo fotos e legendas dos relatórios) sem possibilidade de desfazer. " +
          "Para preservar o histórico, use \"Inativar\" em vez de excluir."
      );

      return;
    }

    const confirmar = window.confirm(
      "Este contrato não possui frentes nem medições cadastradas.\n\n" +
        "Deseja realmente excluí-lo? Esta ação não poderá ser desfeita."
    );

    if (!confirmar) {
      return;
    }

    const { error } = await supabase
      .from("contratos")
      .delete()
      .eq("id", id);

    if (error) {
      console.error("Erro ao excluir contrato:", error);

      alert(
        `Não foi possível excluir o contrato.\n\n${error.message}`
      );

      return;
    }

    await carregarContratos();
  }

  // =====================================================
  // TELA
  // =====================================================

  return (
    <div className="contratos-page">

      <div className="topo">

        <div>
          <h1>Contratos</h1>

        </div>

        <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
          <ImportarContratosDrive onConcluido={carregarContratos} />
          <button className="novo-btn" onClick={novoContrato}>+ Novo Contrato</button>
        </div>

      </div>

      {avisoSincronizacaoDrive && (
        <p style={{ margin: "0 0 14px", color: "#52514e", fontSize: "13px" }}>
          {avisoSincronizacaoDrive}
        </p>
      )}

      <div className="filtros-contratos">
        <label className="filtro-pesquisa" htmlFor="pesquisar-contrato">
          <span>Pesquisar contratos</span>
          <input
            id="pesquisar-contrato"
            type="search"
            placeholder="Nº, obra, cliente ou cidade"
            value={pesquisa}
            onChange={(e) => setPesquisa(e.target.value)}
          />
        </label>

        <label className="filtro-status" htmlFor="filtro-status-contrato">
          <span>Status</span>
          <select
            id="filtro-status-contrato"
            value={filtroStatus}
            onChange={(e) => setFiltroStatus(e.target.value)}
          >
            <option value="ativo">Ativos</option>
            <option value="encerrado">Encerrados</option>
            <option value="suspenso">Suspensos</option>
            <option value="todos">Todos</option>
          </select>
        </label>
      </div>

      <div className="tabela-container">

        <table className="tabela">

          <thead>

            <tr>
              <th>Nº Contrato</th>
              <th>Nome da Obra</th>
              <th>Cliente</th>
              <th>Cidade</th>
              <th>UF</th>
              <th>Status</th>
              <th>Ações</th>
            </tr>

          </thead>

          <tbody>

            {carregando ? (

              <tr>
                <td colSpan="7" className="vazio">
                  Carregando contratos...
                </td>
              </tr>

            ) : contratosFiltrados.length === 0 ? (

              <tr>
                <td colSpan="7" className="vazio">
                  Nenhum contrato encontrado.
                </td>
              </tr>

            ) : (

              contratosFiltrados.map((item) => {

                const status = normalizarStatus(item.status);

                return (
                  <tr key={item.id}>

                    <td>
                      {item.numero}
                    </td>

                    <td>
                      {item.nome}
                    </td>

                    <td>
                      {item.cliente}
                    </td>

                    <td>
                      {item.cidade || "-"}
                    </td>

                    <td>
                      {item.uf || "-"}
                    </td>

                    <td>
                      {mostrarStatus(item.status)}
                    </td>

                    <td>

                      <div className="acoes-contrato">

                        {/* =================================
                            ABRIR CONTRATO
                        ================================= */}

                        <button
                          type="button"
                          className="acao-btn acao-abrir"
                          onClick={() => {
                            if (abrirContrato) {
                              abrirContrato(item);
                            }
                          }}
                        >
                          Abrir
                        </button>

                        {/* =================================
                            EDITAR
                        ================================= */}

                        <button
                          type="button"
                          className="acao-btn"
                          onClick={() => editarContrato(item)}
                        >
                          Editar
                        </button>

                        {/* =================================
                            INATIVAR / REATIVAR
                        ================================= */}

                        {status === "ativo" ? (

                          <button
                            type="button"
                            className="acao-btn"
                            onClick={() => alterarStatusContrato(item)}
                          >
                            Inativar
                          </button>

                        ) : status === "encerrado" ? (

                          <button
                            type="button"
                            className="acao-btn"
                            onClick={() => alterarStatusContrato(item)}
                          >
                            Reativar
                          </button>

                        ) : (

                          <button
                            type="button"
                            className="acao-btn"
                            onClick={() => alterarStatusContrato(item)}
                          >
                            Ativar
                          </button>

                        )}

                        {/* =================================
                            EXCLUIR
                        ================================= */}

                        <button
                          type="button"
                          className="acao-btn acao-excluir"
                          onClick={() => excluirContrato(item.id)}
                        >
                          Excluir
                        </button>

                      </div>

                    </td>

                  </tr>
                );
              })

            )}

          </tbody>

        </table>

      </div>

      <Modal
        aberto={modalAberto}
        titulo={
          editando
            ? "Editar Contrato"
            : "Novo Contrato"
        }
        onClose={() => {
          if (!salvando) {
            setModalAberto(false);
          }
        }}
      >

        <ContratoForm
          contrato={contrato}
          atualizarCampo={atualizarCampo}
          onCancelar={() => {
            if (!salvando) {
              setModalAberto(false);
            }
          }}
          onSalvar={salvarContrato}
          salvando={salvando}
        />

      </Modal>

    </div>
  );
}
