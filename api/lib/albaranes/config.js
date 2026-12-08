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
  /**
   * Margen de más, en %, a partir del cual la revisión avisa «Llega de más».
   * No impide confirmar. Pensada para el peso (p. ej. 3). El 0 avisa de cualquier exceso.
   */
  toleranciaExcesoPct: Object.freeze({ peso: 0, unidad: 0 }),
  /**
   * Cómo se envía a Ágora una cantidad mayor que lo pendiente, hasta saber si
   * acepta el exceso (prueba P5). `partir`: lo pendiente con enlace al pedido y
   * el sobrante en otra línea, sin enlace. `entero`: una sola línea con toda la
   * cantidad y el enlace.
   */
  envioExceso: 'partir',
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

/** Porcentaje entre 0 y 100, ambos inclusive. El 0 es un valor válido. */
function porcentaje(valor, defecto) {
  const n = Number(valor);
  return Number.isFinite(n) && n >= 0 && n <= 100 ? n : defecto;
}

/** `partir` o `entero`. Cualquier otro valor vuelve al defecto. */
function envioExcesoValido(valor, defecto) {
  const s = String(valor ?? '').trim();
  return s === 'partir' || s === 'entero' ? s : defecto;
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
    toleranciaExcesoPct: {
      peso: porcentaje(it.toleranciaExcesoPct?.peso, d.toleranciaExcesoPct.peso),
      unidad: porcentaje(it.toleranciaExcesoPct?.unidad, d.toleranciaExcesoPct.unidad),
    },
    envioExceso: envioExcesoValido(it.envioExceso, d.envioExceso),
  };
}

export function invalidarConfigAlbaranes() {
  cache = null;
}

/**
 * @param {{ forzar?: boolean }} [opts]
 * @returns {Promise<{ serie: string, toleranciaCuadraEur: number, toleranciaLevePct: number, diasVentana: number, diasAvisoFecha: number, umbralPropuesta: number, margenPropuesta: number, toleranciaExcesoPct: { peso: number, unidad: number }, envioExceso: 'partir' | 'entero' }>}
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
