import { useState } from "react";
import VisaoGeralCustos from "./VisaoGeralCustos";
import CustoEmpresa from "./CustoEmpresa";
import "./GestaoCustos.css";

// Página de Gestão de Custos — até 10/12/2026 este arquivo sozinho tinha
// 3229 linhas (as duas abas, "Visão geral" e "Custo empresa", mais todos os
// seus modais e helpers, tudo junto). Agora só troca entre as duas abas;
// cada uma virou seu próprio arquivo (VisaoGeralCustos.jsx/CustoEmpresa.jsx),
// os modais de Custo empresa foram para ./components/, e os helpers
// compartilhados (formatação, cálculo de totais etc.) para
// ./gestaoCustosHelpers.js.

// ====================================================================
// COMPONENTE PRINCIPAL
// ====================================================================

export default function GestaoCustos({ abrirCustosDoContrato }) {
  const [abaPrincipal, setAbaPrincipal] = useState("geral");

  return (
    <div className="gestao-custos">
      <header className="gestao-custos-cabecalho">
        <div className="gestao-custos-identificacao">
          <h1><span aria-hidden="true">💰</span> Gestão de Custos</h1>
        </div>
      </header>

      <div className="gestao-custos-abas" role="tablist" aria-label="Gestão de Custos">
        <button type="button" role="tab" aria-selected={abaPrincipal === "geral"} className={abaPrincipal === "geral" ? "ativo" : ""} onClick={() => setAbaPrincipal("geral")}>
          Visão geral
        </button>
        <button type="button" role="tab" aria-selected={abaPrincipal === "empresa"} className={abaPrincipal === "empresa" ? "ativo" : ""} onClick={() => setAbaPrincipal("empresa")}>
          Custo empresa
        </button>
      </div>

      {abaPrincipal === "geral" ? (
        <VisaoGeralCustos abrirCustosDoContrato={abrirCustosDoContrato} />
      ) : (
        <CustoEmpresa />
      )}
    </div>
  );
}
