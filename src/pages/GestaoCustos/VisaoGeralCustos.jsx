import { useEffect, useMemo, useState } from "react";
import { supabase } from "../../services/supabase";
import { obterTokenDrive } from "../../services/driveAuth";
import GraficoPizza from "../../components/GraficoPizza/GraficoPizza";
import { montarFatiasPizza } from "../../components/GraficoPizza/graficoPizzaUtils";
import { interpretarData } from "../../utils/interpretarData";
import {
  CATEGORIAS_CUSTO,
  formatarMoeda,
  percentual,
  valorLancamento,
  nomeDoMes,
  executarComLimite,
  buscarTodasAsLinhas,
  CORES_GRAFICO_PIZZA,
  buscarCustosDaFrente,
  statusDoContrato,
  agruparPorMedicaoEMes,
  calcularTotalMedidoContrato,
  montarMensagemErroContrato,
} from "./gestaoCustosHelpers";
import "./GestaoCustos.css";

// ====================================================================
// ABA 1 — VISÃO GERAL (custo real de todos os contratos)
// ====================================================================

export default function VisaoGeralCustos({ abrirCustosDoContrato }) {
  const [contratos, setContratos] = useState([]);
  const [carregandoContratos, setCarregandoContratos] = useState(true);
  const [erroContratos, setErroContratos] = useState("");
  // id do contrato -> { carregando, erro, lancamentos }
  const [dadosPorContrato, setDadosPorContrato] = useState({});
  const [medicoesPorContrato, setMedicoesPorContrato] = useState({});
  // id do contrato -> [itens do orçamento] — usado junto com
  // quantidadesPorMedicao para calcular "valor das medições" (ver
  // calcularTotalMedidoContrato acima).
  const [itensPorContrato, setItensPorContrato] = useState({});
  // { [medicaoId]: { [contratoItemId]: quantidade_acumulada } } — de TODAS
  // as medições de TODOS os contratos.
  const [quantidadesPorMedicao, setQuantidadesPorMedicao] = useState({});
  const [pedidoRecarregar, setPedidoRecarregar] = useState(0);
  // ids dos contratos "maximizados" — por padrão todo card começa
  // minimizado, mostrando só o total, como pedido.
  const [contratosExpandidos, setContratosExpandidos] = useState(() => new Set());
  // "ativos" / "encerrados" — por padrão as duas seções também começam
  // minimizadas, no mesmo padrão de grupo recolhível usado em "por medição"
  // e "por mês" (CustosFrente.jsx/CustosContrato.jsx).
  const [secoesAbertas, setSecoesAbertas] = useState(() => new Set());
  // O valor do card "Custo real de todos os contratos" começa oculto — é o
  // número mais sensível da tela, só aparece quando o usuário "maximiza".
  const [totalGeralVisivel, setTotalGeralVisivel] = useState(false);

  function alternarExpandido(idContrato) {
    setContratosExpandidos((anterior) => {
      const novo = new Set(anterior);
      if (novo.has(idContrato)) novo.delete(idContrato);
      else novo.add(idContrato);
      return novo;
    });
  }

  function alternarSecao(chave) {
    setSecoesAbertas((anterior) => {
      const novo = new Set(anterior);
      if (novo.has(chave)) novo.delete(chave);
      else novo.add(chave);
      return novo;
    });
  }

  useEffect(() => {
    let ativo = true;

    async function carregar() {
      setCarregandoContratos(true);
      setErroContratos("");

      const [respostaContratos, respostaFrentes, respostaMedicoes, respostaItens] = await Promise.all([
        buscarTodasAsLinhas(() =>
          supabase.from("contratos").select("id,numero,nome,cliente,status,valor_contrato").order("numero", { ascending: true })
        ),
        buscarTodasAsLinhas(() =>
          supabase.from("frentes").select("id,nome,contrato_id,drive_pasta_id,status,situacao").order("id", { ascending: true })
        ),
        buscarTodasAsLinhas(() =>
          supabase.from("medicoes").select("id,numero,nome,data_inicio,data_fim,contrato_id").order("id", { ascending: true })
        ),
        buscarTodasAsLinhas(() =>
          supabase.from("contrato_itens").select("id,contrato_id,valor_unitario").order("id", { ascending: true })
        ),
      ]);

      if (!ativo) return;

      if (respostaContratos.error || respostaFrentes.error) {
        console.error("Não foi possível carregar contratos/frentes:", respostaContratos.error || respostaFrentes.error);
        setErroContratos("Não foi possível carregar a lista de contratos.");
        setContratos([]);
        setCarregandoContratos(false);
        return;
      }

      if (respostaMedicoes.error) {
        console.error("Não foi possível carregar as medições (valor das medições ficará incompleto):", respostaMedicoes.error);
      }
      if (respostaItens.error) {
        console.error("Não foi possível carregar os itens do orçamento (valor das medições ficará incompleto):", respostaItens.error);
      }

      const listaContratos = respostaContratos.data || [];
      const todasFrentes = respostaFrentes.data || [];
      const todasMedicoes = respostaMedicoes.data || [];
      const todosItens = respostaItens.data || [];
      setContratos(listaContratos);
      setCarregandoContratos(false);

      const medicoesPorContratoLocal = {};
      todasMedicoes.forEach((medicao) => {
        const lista = medicoesPorContratoLocal[medicao.contrato_id] || [];
        lista.push(medicao);
        medicoesPorContratoLocal[medicao.contrato_id] = lista;
      });
      setMedicoesPorContrato(medicoesPorContratoLocal);

      const itensPorContratoLocal = {};
      todosItens.forEach((item) => {
        const lista = itensPorContratoLocal[item.contrato_id] || [];
        lista.push(item);
        itensPorContratoLocal[item.contrato_id] = lista;
      });
      setItensPorContrato(itensPorContratoLocal);

      // "Valor das medições" de cada contrato precisa das quantidades
      // acumuladas salvas em TODAS as suas medições (mesma fonte usada no
      // resumo financeiro de MedicaoContrato.jsx) — carregadas aqui de uma
      // vez, para todos os contratos juntos.
      if (todasMedicoes.length > 0) {
        const idsMedicoes = todasMedicoes.map((medicao) => Number(medicao.id));
        const { data: linhasQuantidades, error: erroQuantidades } = await buscarTodasAsLinhas(() =>
          supabase
            .from("medicao_itens")
            .select("medicao_id,contrato_item_id,quantidade_acumulada")
            .in("medicao_id", idsMedicoes)
            .order("medicao_id", { ascending: true })
            .order("contrato_item_id", { ascending: true })
        );

        if (ativo) {
          if (erroQuantidades) {
            console.error("Não foi possível carregar as quantidades das medições:", erroQuantidades);
            setQuantidadesPorMedicao({});
          } else {
            const mapaQuantidades = {};
            (linhasQuantidades || []).forEach((linha) => {
              const chaveMedicao = String(linha.medicao_id);
              if (!mapaQuantidades[chaveMedicao]) mapaQuantidades[chaveMedicao] = {};
              mapaQuantidades[chaveMedicao][String(linha.contrato_item_id)] = Number(linha.quantidade_acumulada) || 0;
            });
            setQuantidadesPorMedicao(mapaQuantidades);
          }
        }
      } else {
        setQuantidadesPorMedicao({});
      }

      const frentesPorContrato = new Map();
      todasFrentes.forEach((frente) => {
        const lista = frentesPorContrato.get(frente.contrato_id) || [];
        lista.push(frente);
        frentesPorContrato.set(frente.contrato_id, lista);
      });

      const inicial = {};
      listaContratos.forEach((contrato) => {
        inicial[contrato.id] = { carregando: true, erro: "", lancamentos: [] };
      });
      setDadosPorContrato(inicial);

      let token = "";
      try {
        token = await obterTokenDrive();
      } catch (erroToken) {
        console.error("Não foi possível obter o token do Drive:", erroToken);
        if (!ativo) return;
        const comErro = {};
        listaContratos.forEach((contrato) => {
          comErro[contrato.id] = { carregando: false, erro: "Sessão expirada. Saia e entre novamente.", lancamentos: [] };
        });
        setDadosPorContrato(comErro);
        return;
      }

      // Progresso por contrato: quantas frentes ainda faltam responder, para
      // só marcar aquele contrato como "pronto" quando todas as suas
      // frentes já tiverem voltado (com sucesso ou erro). Guardamos a
      // mensagem real de cada falha (não só a contagem), para exibir e para
      // permitir uma nova tentativa automática antes de desistir.
      const progresso = new Map();
      listaContratos.forEach((contrato) => {
        const frentesDoContrato = (frentesPorContrato.get(contrato.id) || []).filter((frente) => frente.drive_pasta_id);
        progresso.set(contrato.id, { pendentes: frentesDoContrato.length, lancamentos: [], falhas: new Map() });
        if (!frentesDoContrato.length) {
          setDadosPorContrato((atual) => ({ ...atual, [contrato.id]: { carregando: false, erro: "", lancamentos: [] } }));
        }
      });

      function aplicarResultado(contrato) {
        const estado = progresso.get(contrato.id);
        estado.pendentes -= 1;
        if (!ativo) return;
        setDadosPorContrato((atual) => ({
          ...atual,
          [contrato.id]: {
            carregando: estado.pendentes > 0,
            erro: estado.pendentes === 0 && estado.falhas.size > 0 ? montarMensagemErroContrato(estado.falhas) : "",
            lancamentos: estado.lancamentos,
          },
        }));
      }

      const tarefas = [];
      listaContratos.forEach((contrato) => {
        (frentesPorContrato.get(contrato.id) || []).forEach((frente) => {
          if (frente.drive_pasta_id) tarefas.push({ contrato, frente });
        });
      });

      // 1ª passada: todas as frentes de todos os contratos, com um limite de
      // chamadas simultâneas ao Apps Script.
      await executarComLimite(tarefas, 6, async ({ contrato, frente }) => {
        const estado = progresso.get(contrato.id);
        try {
          const lancamentos = await buscarCustosDaFrente(frente, contrato.numero, token);
          estado.lancamentos = estado.lancamentos.concat(lancamentos);
          estado.falhas.delete(frente.id);
        } catch (erroBusca) {
          console.error("Não foi possível consultar os custos da frente " + frente.nome + " (contrato " + contrato.numero + "):", erroBusca);
          estado.falhas.set(frente.id, { frente, erro: erroBusca });
        } finally {
          aplicarResultado(contrato);
        }
      });

      if (!ativo) return;

      // 2ª passada: tenta de novo, com menos chamadas simultâneas, só quem
      // falhou na primeira — a causa mais comum é contenção no lock do Apps
      // Script quando muitas frentes de muitos contratos são consultadas ao
      // mesmo tempo, e uma nova tentativa isolada costuma resolver.
      const tarefasParaRetentar = [];
      progresso.forEach((estado, contratoId) => {
        estado.falhas.forEach(({ frente }) => {
          const contrato = listaContratos.find((item) => item.id === contratoId);
          if (contrato) tarefasParaRetentar.push({ contrato, frente });
        });
      });

      if (tarefasParaRetentar.length) {
        listaContratos.forEach((contrato) => {
          const estado = progresso.get(contrato.id);
          if (estado.falhas.size > 0) {
            estado.pendentes = estado.falhas.size;
            setDadosPorContrato((atual) => ({
              ...atual,
              [contrato.id]: { carregando: true, erro: "", lancamentos: estado.lancamentos },
            }));
          }
        });

        await executarComLimite(tarefasParaRetentar, 2, async ({ contrato, frente }) => {
          const estado = progresso.get(contrato.id);
          try {
            const lancamentos = await buscarCustosDaFrente(frente, contrato.numero, token);
            estado.lancamentos = estado.lancamentos.concat(lancamentos);
            estado.falhas.delete(frente.id);
          } catch (erroBusca) {
            console.error("Nova tentativa também falhou para a frente " + frente.nome + " (contrato " + contrato.numero + "):", erroBusca);
            estado.falhas.set(frente.id, { frente, erro: erroBusca });
          } finally {
            aplicarResultado(contrato);
          }
        });
      }
    }

    carregar();
    return () => {
      ativo = false;
    };
  }, [pedidoRecarregar]);

  const contratosComDados = useMemo(
    () =>
      contratos.map((contrato) => {
        const info = dadosPorContrato[contrato.id] || { carregando: true, erro: "", lancamentos: [] };
        const total = info.lancamentos.reduce((soma, item) => soma + valorLancamento(item), 0);
        const valorContrato = contrato.valor_contrato != null ? Number(contrato.valor_contrato) : null;
        const valorMedido = calcularTotalMedidoContrato(
          itensPorContrato[contrato.id] || [],
          medicoesPorContrato[contrato.id] || [],
          quantidadesPorMedicao
        );
        const saldoLivre = valorContrato != null ? valorContrato - valorMedido : null;
        return { contrato, ...info, total, valorContrato, valorMedido, saldoLivre };
      }),
    [contratos, dadosPorContrato, itensPorContrato, medicoesPorContrato, quantidadesPorMedicao]
  );

  const algumaCarregando = carregandoContratos || contratosComDados.some((item) => item.carregando);
  const contratosComErro = contratosComDados.filter((item) => item.erro);
  const totalGeral = contratosComDados.reduce((soma, item) => soma + item.total, 0);

  const resumoStatus = useMemo(() => {
    let ativosCount = 0;
    let encerradosCount = 0;
    contratos.forEach((contrato) => {
      if (statusDoContrato(contrato).classe === "encerrado") encerradosCount += 1;
      else ativosCount += 1;
    });
    return { ativosCount, encerradosCount };
  }, [contratos]);

  const gruposPorCategoria = useMemo(() => {
    const mapa = new Map(CATEGORIAS_CUSTO.map((categoria) => [categoria, 0]));
    contratosComDados.forEach((item) => {
      item.lancamentos.forEach((lancamento) => {
        const categoria = CATEGORIAS_CUSTO.includes(lancamento.categoria) ? lancamento.categoria : "Outros";
        mapa.set(categoria, (mapa.get(categoria) || 0) + valorLancamento(lancamento));
      });
    });
    return CATEGORIAS_CUSTO.map((categoria) => ({
      chave: "categoria-" + categoria,
      titulo: categoria,
      subtotal: mapa.get(categoria) || 0,
    }));
  }, [contratosComDados]);

  // Visão Geral: mostra TODAS as categorias com valor (sem agrupar as
  // menores em "Outros") e em ordem alfabética, como pedido — diferente do
  // gráfico de Custo Empresa mais abaixo, que continua limitado às maiores.
  const fatiasPizza = useMemo(
    () => montarFatiasPizza(gruposPorCategoria, totalGeral, { semLimite: true, ordenarAlfabetico: true, cores: CORES_GRAFICO_PIZZA }),
    [gruposPorCategoria, totalGeral]
  );

  const contratosAtivosOrdenados = useMemo(
    () => contratosComDados.filter((item) => statusDoContrato(item.contrato).classe === "ativo").sort((a, b) => b.total - a.total),
    [contratosComDados]
  );
  const contratosEncerradosOrdenados = useMemo(
    () => contratosComDados.filter((item) => statusDoContrato(item.contrato).classe === "encerrado").sort((a, b) => b.total - a.total),
    [contratosComDados]
  );

  const totalAtivos = useMemo(() => contratosAtivosOrdenados.reduce((soma, item) => soma + item.total, 0), [contratosAtivosOrdenados]);
  const totalEncerrados = useMemo(() => contratosEncerradosOrdenados.reduce((soma, item) => soma + item.total, 0), [contratosEncerradosOrdenados]);

  // Detalhamento do card "Custo real de todos os contratos" quando
  // maximizado — por categoria (reaproveitando gruposPorCategoria) e por mês,
  // somando os lançamentos de TODOS os contratos juntos.
  const categoriasGeraisOrdenadas = useMemo(
    () => gruposPorCategoria.filter((grupo) => grupo.subtotal > 0).sort((a, b) => b.subtotal - a.subtotal),
    [gruposPorCategoria]
  );
  const mesesGeraisOrdenados = useMemo(() => {
    const mapa = new Map();
    contratosComDados.forEach((item) => {
      item.lancamentos.forEach((lancamento) => {
        const dataInterpretada = interpretarData(lancamento.data);
        const chave = dataInterpretada
          ? dataInterpretada.getUTCFullYear() + "-" + String(dataInterpretada.getUTCMonth() + 1).padStart(2, "0")
          : "sem-data";
        if (!mapa.has(chave)) mapa.set(chave, { chave, titulo: nomeDoMes(lancamento.data), subtotal: 0 });
        mapa.get(chave).subtotal += valorLancamento(lancamento);
      });
    });
    return Array.from(mapa.values()).sort((a, b) => a.chave.localeCompare(b.chave));
  }, [contratosComDados]);

  function renderizarLinhaContrato(item) {
    const status = statusDoContrato(item.contrato);
    const expandido = contratosExpandidos.has(item.contrato.id);
    const podeExpandir = !item.carregando && item.lancamentos.length > 0;
    const grupos = expandido && podeExpandir
      ? agruparPorMedicaoEMes(item.lancamentos, medicoesPorContrato[item.contrato.id] || [])
      : null;

    return (
      <li key={item.contrato.id} className={"gestao-custos-linha" + (expandido ? " expandida" : "")}>
        <div className="gestao-custos-linha-principal">
          <button
            type="button"
            className="gestao-custos-linha-expandir"
            onClick={() => alternarExpandido(item.contrato.id)}
            disabled={!podeExpandir}
            aria-expanded={expandido}
            aria-label={expandido ? "Minimizar detalhamento" : "Maximizar detalhamento"}
            title={podeExpandir ? (expandido ? "Minimizar" : "Maximizar para ver por medição e por mês") : "Sem lançamentos para detalhar"}
          >
            {expandido ? "▾" : "▸"}
          </button>

          <div className="gestao-custos-linha-info">
            <span className={"gestao-custos-badge gestao-custos-badge-" + status.classe}>{status.rotulo}</span>
            <div className="gestao-custos-linha-titulo-bloco">
              <span className="gestao-custos-linha-nome">Contrato {item.contrato.numero} — {item.contrato.nome}</span>
              <span className="gestao-custos-linha-periodo">{item.contrato.cliente}</span>
            </div>
          </div>

          <div className="gestao-custos-linha-valor">
            {item.carregando ? (
              <span className="gestao-custos-linha-status">Consultando...</span>
            ) : item.erro ? (
              <span className="gestao-custos-linha-erro" title={item.erro}>⚠ {item.erro}</span>
            ) : (
              <strong>{formatarMoeda(item.total)}</strong>
            )}
          </div>

          <button type="button" className="gestao-custos-linha-acao" onClick={() => abrirCustosDoContrato(item.contrato)}>
            Ver custos do contrato →
          </button>
        </div>

        <div className="gestao-custos-linha-financeiro">
          <span className="gestao-custos-linha-financeiro-item">
            <span className="gestao-custos-linha-financeiro-rotulo">Valor do contrato</span>
            <strong>{item.valorContrato != null ? formatarMoeda(item.valorContrato) : "Não informado"}</strong>
          </span>
          <span className="gestao-custos-linha-financeiro-item">
            <span className="gestao-custos-linha-financeiro-rotulo">Valor das medições</span>
            <strong>{formatarMoeda(item.valorMedido)}</strong>
          </span>
          <span className="gestao-custos-linha-financeiro-item">
            <span className="gestao-custos-linha-financeiro-rotulo">Saldo livre</span>
            <strong className={item.saldoLivre != null && item.saldoLivre < 0 ? "gestao-custos-financeiro-negativo" : ""}>
              {item.saldoLivre != null ? formatarMoeda(item.saldoLivre) : "—"}
            </strong>
          </span>
        </div>

        {expandido && grupos && (
          <div className="gestao-custos-linha-detalhe">
            <div className="gestao-custos-linha-detalhe-coluna">
              <h4>Por medição</h4>
              {grupos.porMedicao.length === 0 ? (
                <p className="gestao-custos-linha-detalhe-vazio">Nenhum lançamento dentro de um período de medição.</p>
              ) : (
                <ul>
                  {grupos.porMedicao.map((grupo) => (
                    <li key={grupo.chave}>
                      <span>{grupo.titulo}{grupo.detalhe ? " · " + grupo.detalhe : ""}</span>
                      <strong>{formatarMoeda(grupo.subtotal)}</strong>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="gestao-custos-linha-detalhe-coluna">
              <h4>Por mês</h4>
              <ul>
                {grupos.porMes.map((grupo) => (
                  <li key={grupo.chave}>
                    <span>{grupo.titulo}</span>
                    <strong>{formatarMoeda(grupo.subtotal)}</strong>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}
      </li>
    );
  }

  return (
    <div>
      <div className="gestao-custos-aviso-linha">
        <p className="gestao-custos-aviso-tempo">
          Os valores são consultados em tempo real nas planilhas de cada frente no Drive — com muitos contratos e frentes, a primeira consulta pode levar bastante tempo para carregar tudo.
        </p>
        <button
          type="button"
          className="gestao-custos-atualizar"
          onClick={() => setPedidoRecarregar((atual) => atual + 1)}
          disabled={algumaCarregando}
        >
          {algumaCarregando ? "Atualizando..." : "↻ Atualizar"}
        </button>
      </div>

      {erroContratos ? (
        <div className="gestao-custos-erro-geral">{erroContratos}</div>
      ) : (
        <>
          <div className="gestao-custos-resumo gestao-custos-resumo-unica">
            <div className="gestao-custos-resumo-card">
              <span className="gestao-custos-resumo-rotulo">Contratos</span>
              <strong>{contratos.length}</strong>
              <span className="gestao-custos-resumo-detalhe">
                Ativos: {resumoStatus.ativosCount} · Encerrados: {resumoStatus.encerradosCount}
              </span>
            </div>
          </div>

          <ul className="gestao-custos-lista gestao-custos-lista-total">
            <li className={"gestao-custos-linha" + (totalGeralVisivel ? " expandida" : "")}>
              <div className="gestao-custos-linha-principal">
                <button
                  type="button"
                  className="gestao-custos-linha-expandir"
                  onClick={() => setTotalGeralVisivel((atual) => !atual)}
                  aria-expanded={totalGeralVisivel}
                  aria-label={totalGeralVisivel ? "Minimizar" : "Maximizar para ver por categoria e por mês"}
                  title={totalGeralVisivel ? "Minimizar" : "Maximizar para ver por categoria e por mês"}
                >
                  {totalGeralVisivel ? "▾" : "▸"}
                </button>

                <div className="gestao-custos-linha-info">
                  <div className="gestao-custos-linha-titulo-bloco">
                    <span className="gestao-custos-linha-nome">Custo real de todos os contratos</span>
                    <span className="gestao-custos-linha-periodo">Soma de todas as frentes de todos os contratos</span>
                  </div>
                </div>

                <div className="gestao-custos-linha-valor">
                  <strong>{formatarMoeda(totalGeral)}</strong>
                </div>
              </div>

              {totalGeralVisivel && (
                <div className="gestao-custos-linha-detalhe">
                  <div className="gestao-custos-linha-detalhe-coluna">
                    <h4>Por categoria</h4>
                    {categoriasGeraisOrdenadas.length === 0 ? (
                      <p className="gestao-custos-linha-detalhe-vazio">Nenhum lançamento categorizado ainda.</p>
                    ) : (
                      <ul>
                        {categoriasGeraisOrdenadas.map((grupo) => (
                          <li key={grupo.chave}>
                            <span>{grupo.titulo}</span>
                            <strong>{formatarMoeda(grupo.subtotal)}</strong>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                  <div className="gestao-custos-linha-detalhe-coluna">
                    <h4>Por mês</h4>
                    <ul>
                      {mesesGeraisOrdenados.map((grupo) => (
                        <li key={grupo.chave}>
                          <span>{grupo.titulo}</span>
                          <strong>{formatarMoeda(grupo.subtotal)}</strong>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              )}
            </li>
          </ul>

          {contratosComErro.length > 0 && (
            <div className="gestao-custos-aviso-erro">
              Não foi possível consultar {contratosComErro.length === 1 ? "todas as frentes de 1 contrato" : `todas as frentes de ${contratosComErro.length} contratos`} mesmo após uma nova tentativa — o total acima pode estar incompleto. Passe o mouse sobre o aviso ⚠ de cada contrato na lista abaixo para ver o motivo, ou clique em "↻ Atualizar".
            </div>
          )}

          {carregandoContratos ? (
            <div className="gestao-custos-vazio">Carregando contratos...</div>
          ) : contratos.length === 0 ? (
            <div className="gestao-custos-vazio">Nenhum contrato cadastrado.</div>
          ) : (
            <div className="gestao-custos-cartao">
              <h3 className="gestao-custos-grafico-titulo">Distribuição por categoria (todos os contratos)</h3>
              <GraficoPizza
                fatias={fatiasPizza}
                totalGeral={totalGeral}
                rotuloVisualizacao="categoria"
                formatarMoeda={formatarMoeda}
                percentual={percentual}
                classePrefix="gestao-custos-pizza"
                classeMensagemVazia="gestao-custos-info"
              />

              {contratosAtivosOrdenados.length > 0 && (() => {
                const aberta = secoesAbertas.has("ativos");
                return (
                  <section className="gestao-custos-secao">
                    <header className="gestao-custos-secao-topo">
                      <button type="button" className="gestao-custos-secao-alternar" onClick={() => alternarSecao("ativos")} aria-expanded={aberta}>
                        <span className={"gestao-custos-seta" + (aberta ? "" : " recolhida")} aria-hidden="true">▾</span>
                        <h3>Contratos ativos ({contratosAtivosOrdenados.length})</h3>
                      </button>
                      <span className="gestao-custos-secao-subtotal">Subtotal: {formatarMoeda(totalAtivos)}</span>
                    </header>
                    {aberta && (
                      <ul className="gestao-custos-lista">
                        {contratosAtivosOrdenados.map((item) => renderizarLinhaContrato(item))}
                      </ul>
                    )}
                  </section>
                );
              })()}

              {contratosEncerradosOrdenados.length > 0 && (() => {
                const aberta = secoesAbertas.has("encerrados");
                return (
                  <section className="gestao-custos-secao">
                    <header className="gestao-custos-secao-topo">
                      <button type="button" className="gestao-custos-secao-alternar" onClick={() => alternarSecao("encerrados")} aria-expanded={aberta}>
                        <span className={"gestao-custos-seta" + (aberta ? "" : " recolhida")} aria-hidden="true">▾</span>
                        <h3>Contratos encerrados ({contratosEncerradosOrdenados.length})</h3>
                      </button>
                      <span className="gestao-custos-secao-subtotal">Subtotal: {formatarMoeda(totalEncerrados)}</span>
                    </header>
                    {aberta && (
                      <ul className="gestao-custos-lista">
                        {contratosEncerradosOrdenados.map((item) => renderizarLinhaContrato(item))}
                      </ul>
                    )}
                  </section>
                );
              })()}
            </div>
          )}
        </>
      )}
    </div>
  );
}
