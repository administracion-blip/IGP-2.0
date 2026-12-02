/**
 * Configuración de albaranes de proveedor: `Igp_Ajustes` PK `albaranes_config`, SK `GLOBAL`.
 *
 * El ítem es opcional: si no existe, o un campo falta o no es válido, se usa el
 * valor por defecto. Caché de 60 s en memoria, como el maestro de locales.
 */

import { GetCommand } from '@aws-sdk/lib-dynamodb';
import { docClient, tables } from '../db.js';

export const PK_CONFIG = 'albaranes_config';
export const SK_CONFIG = 'GLOBAL';

export const CONFIG_POR_DEFECTO = Object.freeze({
  serie: 'MIAAL',
  toleranciaCuadraEur: 5,
  toleranciaLevePct: 1,
  diasVentana: 21,
  diasAvisoFecha: 7,
  /** Puntuación mínima para autovincular el mejor candidato. */
  umbralPropuesta: 0.6,
  /** Ventaja mínima del mejor candidato sobre el segundo. */
  margenPropuesta: 0.15,
});

/** Tope de días de la ventana: cada día es una llamada a Ágora. */
export const MAX_DIAS_VENTANA = 90;

const CACHE_TTL_MS = 60_000;

let cache = null;

function positivo(valor, defecto) {
  const n = Number(valor);
  return Number.isFinite(n) && n > 0 ? n : defecto;
}

function enteroPositivo(valor, defecto, maximo) {
  const n = Number(valor);
  if (!Number.isFinite(n) || n < 1) return defecto;
  return Math.min(maximo, Math.floor(n));
}

/** Serie de Ágora: sin espacios, mayúsculas, máx. 20 caracteres. */
function serieValida(valor, defecto) {
  const s = String(valor ?? '').trim().toUpperCase();
  return /^[A-Z0-9._-]{1,20}$/.test(s) ? s : defecto;
}

/** Número entre 0 y 1, ambos inclusive. Si falta o no es válido, el defecto. */
function unidad(valor, defecto) {
  const n = Number(valor);
  return Number.isFinite(n) && n >= 0 && n <= 1 ? n : defecto;
}

/** Sanea un ítem leído (o `null`) a la configuración efectiva. */
export function sanearConfig(item) {
  const d = CONFIG_POR_DEFECTO;
  const it = item && typeof item === 'object' ? item : {};
  return {
    serie: serieValida(it.serie, d.serie),
    toleranciaCuadraEur: positivo(it.toleranciaCuadraEur, d.toleranciaCuadraEur),
    toleranciaLevePct: positivo(it.toleranciaLevePct, d.toleranciaLevePct),
    diasVentana: enteroPositivo(it.diasVentana, d.diasVentana, MAX_DIAS_VENTANA),
    diasAvisoFecha: enteroPositivo(it.diasAvisoFecha, d.diasAvisoFecha, 365),
    umbralPropuesta: unidad(it.umbralPropuesta, d.umbralPropuesta),
    margenPropuesta: unidad(it.margenPropuesta, d.margenPropuesta),
  };
}

export function invalidarConfigAlbaranes() {
  cache = null;
}

/**
 * @param {{ forzar?: boolean }} [opts]
 * @returns {Promise<{ serie: string, toleranciaCuadraEur: number, toleranciaLevePct: number, diasVentana: number, diasAvisoFecha: number, umbralPropuesta: number, margenPropuesta: number }>}
 */
export async function leerConfigAlbaranes({ forzar = false } = {}) {
  if (!forzar && cache && cache.expira > Date.now()) return cache.valor;
  const r = await docClient.send(new GetCommand({
    TableName: tables.ajustes,
    Key: { PK: PK_CONFIG, SK: SK_CONFIG },
  }));
  const valor = sanearConfig(r.Item);
  cache = { valor, expira: Date.now() + CACHE_TTL_MS };
  return valor;
}
