// Escapa caracteres especiais de HTML (&, <, >, ", ') para uso seguro em
// strings de template literal que viram innerHTML/HTML gerado (impressão em
// PDF, boletins, orçamentos etc.). Antes duplicada de propósito em
// Medicoes.jsx, Orcamentos.jsx e MedicaoContrato.jsx — unificada aqui para
// não repetir a mesma lógica em três lugares.
export function escapar(valor) {
  return String(valor ?? "").replace(/[&<>"']/g, (caractere) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[caractere]));
}
