import { useEffect, useState } from "react";

import { supabase } from "../../services/supabase";

// =====================================================
// Memorial de cálculo de uma medição — mesma ideia da aba "Memorial" das
// planilhas oficiais da CASAN: um conjunto de blocos livres, um por
// local/serviço (ex.: "Poço Gramal", "Portão"), cada um com as colunas de
// medida que fizerem sentido para aquele bloco (Comp./Largura/Altura/Área,
// ou dias/horas, ou o que for) e linhas com os valores lançados. Não é um
// campo fixo por item do orçamento — é uma área de cálculo auxiliar da
// medição inteira, pedida pelo usuário em 04/12/2026.
// =====================================================

function formatarNumero(valor, casas = 2) {
  return new Intl.NumberFormat("pt-BR", {
    minimumFractionDigits: 0,
    maximumFractionDigits: casas,
  }).format(Number(valor) || 0);
}

function gerarIdLocal() {
  return globalThis.crypto?.randomUUID?.() || (String(Date.now()) + "-" + Math.random().toString(16).slice(2));
}

function blocoVazio() {
  return { chaveLocal: gerarIdLocal(), id: null, titulo: "", colunas: [], linhas: [] };
}

function linhaVazia(quantidadeColunas) {
  return { chaveLocal: gerarIdLocal(), id: null, rotulo: "", valores: Array(quantidadeColunas).fill("") };
}

export default function MedicaoMemorial({ medicaoId, medicaoLabel }) {
  const [blocos, setBlocos] = useState([]);
  const [carregando, setCarregando] = useState(true);
  const [erroCarregar, setErroCarregar] = useState("");
  const [salvando, setSalvando] = useState(false);
  const [erroSalvar, setErroSalvar] = useState("");
  const [sucessoSalvar, setSucessoSalvar] = useState(false);

  async function carregarMemorial() {
    setCarregando(true);
    setErroCarregar("");
    setSucessoSalvar(false);

    const { data: blocosData, error: erroBlocos } = await supabase
      .from("medicao_memorial_blocos")
      .select("id, medicao_id, ordem, titulo, colunas, created_at")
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
        titulo: bloco.titulo || "",
        colunas: Array.isArray(bloco.colunas) ? bloco.colunas : [],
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

  // =====================================================
  // EDIÇÃO (tudo local; só grava no banco ao clicar em Salvar)
  // =====================================================

  function adicionarBloco() {
    setSucessoSalvar(false);
    setBlocos((atual) => [...atual, blocoVazio()]);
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
          .insert([{ medicao_id: medicaoId, ordem: indiceBloco + 1, titulo: bloco.titulo.trim(), colunas: bloco.colunas }])
          .select("id, medicao_id, ordem, titulo, colunas, created_at")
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

  return (
    <div className="memorial-calculo">
      <div className="memorial-calculo-cabecalho">
        <p className="medicao-contrato-aviso memorial-calculo-aviso">
          Área livre para guardar as contas que comprovam as quantidades lançadas em {medicaoLabel || "esta medição"} —
          um bloco por local/serviço, com as colunas de medida que fizerem sentido (Comp., Largura, Altura, Área...),
          igual ao memorial da planilha oficial. Ela é exportada junto com a planilha em PDF/Excel.
        </p>
        <button type="button" className="medicao-contrato-adicionar" onClick={adicionarBloco}>
          + Novo bloco
        </button>
      </div>

      {erroCarregar && <div className="medicao-contrato-erro">{erroCarregar}</div>}

      {blocos.length === 0 ? (
        <div className="medicao-contrato-vazio">Nenhum bloco de memorial de cálculo cadastrado ainda nesta medição.</div>
      ) : (
        blocos.map((bloco) => (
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
