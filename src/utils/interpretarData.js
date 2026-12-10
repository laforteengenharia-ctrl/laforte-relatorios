// Interpreta uma data em qualquer um dos formatos que aparecem neste
// projeto: objeto Date, ISO (o que vem do Supabase, com ou sem horário),
// dd/mm/aaaa (ou com "." ou "-" como separador) e, por último, qualquer
// outro texto que o próprio `Date` do JavaScript consiga entender (ex.: a
// data textual que o Google Sheets devolve). Datas sem horário são
// construídas em UTC para não mudar de dia por causa do fuso horário local.
// Retorna `null` quando não dá para interpretar.
//
// Era copiada (de propósito, à época) em CustosFrente.jsx, CustosContrato.jsx,
// gestaoCustosHelpers.js e medicaoContratoHelpers.js — unificada aqui pelo
// mesmo motivo do escapar() em src/utils/escapar.js.
export function interpretarData(data) {
  if (!data) return null;
  if (data instanceof Date) return Number.isNaN(data.getTime()) ? null : data;

  const texto = String(data).trim();
  if (!texto) return null;

  const partesIso = texto.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:$|[T\s])/);
  if (partesIso) {
    const dataIso = new Date(Date.UTC(Number(partesIso[1]), Number(partesIso[2]) - 1, Number(partesIso[3])));
    if (
      dataIso.getUTCFullYear() === Number(partesIso[1]) &&
      dataIso.getUTCMonth() === Number(partesIso[2]) - 1 &&
      dataIso.getUTCDate() === Number(partesIso[3])
    )
      return dataIso;
    return null;
  }

  const partesBr = texto.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (partesBr) {
    const dia = Number(partesBr[1]);
    const mes = Number(partesBr[2]) - 1;
    const ano = Number(partesBr[3]);
    const dataBrasileira = new Date(Date.UTC(ano, mes, dia));
    if (
      dataBrasileira.getUTCFullYear() === ano &&
      dataBrasileira.getUTCMonth() === mes &&
      dataBrasileira.getUTCDate() === dia
    )
      return dataBrasileira;
    return null;
  }

  const dataInterpretada = new Date(texto);
  return Number.isNaN(dataInterpretada.getTime()) ? null : dataInterpretada;
}
