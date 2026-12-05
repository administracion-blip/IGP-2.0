/**
 * Rango de fechas de `GET /api/agora/closeouts`: cálculo puro, sin Dynamo.
 *
 * El listado exige un día (`businessDay`) o un rango (`desde` + `hasta`). Nunca
 * devuelve todo el histórico: antes un `businessDay` mal escrito o ausente
 * consultaba cada local entero.
 */

const RE_FECHA = /^\d{4}-\d{2}-\d{2}$/;
const MS_DIA = 24 * 60 * 60 * 1000;

/** Días máximos entre `desde` y `hasta` (un año bisiesto). */
export const MAX_DIAS_RANGO_CIERRES = 366;

function fechaIsoValida(valor) {
  if (!RE_FECHA.test(valor)) return false;
  const [y, m, d] = valor.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function textoParam(valor) {
  return typeof valor === 'string' ? valor.trim() : '';
}

/**
 * @param {Record<string, unknown>} query `req.query`
 * @returns {{ skFrom: string, skTo: string } | { error: string }}
 */
export function leerRangoCierres(query = {}) {
  const businessDay = textoParam(query.businessDay);
  const desde = textoParam(query.desde);
  const hasta = textoParam(query.hasta);

  if (businessDay) {
    if (desde || hasta) return { error: 'Usa businessDay o desde/hasta, no ambos' };
    if (!fechaIsoValida(businessDay)) return { error: 'businessDay no es una fecha válida (YYYY-MM-DD)' };
    return { skFrom: businessDay, skTo: `${businessDay}\uffff` };
  }

  if (!desde && !hasta) return { error: 'Indica un rango de fechas' };
  if (!desde || !hasta) return { error: 'Indica desde y hasta' };
  if (!fechaIsoValida(desde) || !fechaIsoValida(hasta)) {
    return { error: 'desde y hasta deben ser fechas válidas (YYYY-MM-DD)' };
  }
  if (desde > hasta) return { error: 'desde debe ser anterior o igual a hasta' };
  const dias = (Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / MS_DIA;
  if (dias > MAX_DIAS_RANGO_CIERRES) return { error: 'El rango no puede superar un año' };
  return { skFrom: desde, skTo: `${hasta}\uffff` };
}
