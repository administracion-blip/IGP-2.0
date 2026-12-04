/**
 * Estados de lotes y albaranes de proveedor y transiciones condicionales.
 * Máquina de estados en docs/tasks/albaranes-proveedor-plan-c.md.
 *
 * Toda transición de un albarán es un `UpdateCommand` con condición sobre el
 * estado actual (y la marca que corresponda): si otra instancia o petición se
 * ha adelantado, la condición falla y la transición devuelve `false` sin
 * escribir nada.
 */

import { UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { docClient, tables } from '../db.js';
import { SK_META, pkAlbaran } from './keys.js';

export const ESTADOS = Object.freeze({
  PENDIENTE_SEPARACION: 'pendiente_separacion',
  LEYENDO: 'leyendo',
  PARA_REVISAR: 'para_revisar',
  CON_DIFERENCIAS: 'con_diferencias',
  SIN_PEDIDO: 'sin_pedido',
  ERROR_LECTURA: 'error_lectura',
  LISTO_CONFIRMAR: 'listo_confirmar',
  ENVIANDO: 'enviando',
  CREADO_EN_AGORA: 'creado_en_agora',
  DESCARTADO: 'descartado',
});

export const LISTA_ESTADOS = Object.freeze(Object.values(ESTADOS));

export const ESTADOS_EDITABLES = Object.freeze(['para_revisar', 'con_diferencias', 'sin_pedido', 'error_lectura']);

/** Aún sin leer: cuentan como «en curso» en el progreso del lote. */
export const ESTADOS_EN_CURSO = Object.freeze(['pendiente_separacion', 'leyendo']);

export const ESTADOS_LOTE = Object.freeze({
  SUBIDO: 'subido',
  SEPARANDO: 'separando',
  SEPARADO: 'separado',
  ERROR: 'error',
});

export const FASE_ERROR = Object.freeze({ SEPARACION: 'separacion', LECTURA: 'lectura' });

export const MENSAJE_HEIC = 'Formato HEIC no soportado, sube JPG';
/** `motivoError` de fallos de formato: repetir no los arregla, no se reintentan solos. */
export const MOTIVOS_PERMANENTES = Object.freeze([MENSAJE_HEIC]);

const DIA_MADRID = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Madrid',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** Día `YYYY-MM-DD` en Europe/Madrid. */
export function hoyMadrid(ahora = new Date()) {
  return DIA_MADRID.format(ahora);
}

export function esConflicto(err) {
  return err?.name === 'ConditionalCheckFailedException' || err?.name === 'TransactionCanceledException';
}

/**
 * Construye la parte SET/REMOVE con alias para todos los atributos.
 * Un `gsi_*` vacío nunca se escribe: pasa a REMOVE.
 */
export function expresionUpdate(set = {}, remove = []) {
  const nombres = {};
  const valores = {};
  const partesSet = [];
  const quitar = new Set(remove);
  const puestos = new Set();
  let i = 0;
  for (const [campo, valor] of Object.entries(set)) {
    if (valor === undefined) continue;
    if (campo.startsWith('gsi_') && (valor == null || valor === '')) {
      quitar.add(campo);
      continue;
    }
    puestos.add(campo);
    nombres[`#s${i}`] = campo;
    valores[`:s${i}`] = valor;
    partesSet.push(`#s${i} = :s${i}`);
    i += 1;
  }
  const partesRemove = [];
  let j = 0;
  for (const campo of quitar) {
    if (puestos.has(campo)) continue;
    nombres[`#r${j}`] = campo;
    partesRemove.push(`#r${j}`);
    j += 1;
  }
  let expr = '';
  if (partesSet.length) expr += `SET ${partesSet.join(', ')}`;
  if (partesRemove.length) expr += `${expr ? ' ' : ''}REMOVE ${partesRemove.join(', ')}`;
  return { expr, nombres, valores };
}

/**
 * Cambia el estado de un albarán META si sigue en `desde`.
 *
 * @param {string} albaranId
 * @param {{
 *   desde: string | string[],
 *   leyendoDesde?: string,
 *   leyendoDesdeOAusente?: boolean,
 *   actualizadoEn?: string,
 *   sinRevisionMarca?: boolean,
 *   set?: Record<string, unknown>,
 *   remove?: string[],
 *   claves?: { set?: Record<string, string>, remove?: string[] },
 *   ahora?: string,
 * }} opts
 *   - `leyendoDesde`: exige esa marca (`leyendoDesde = :ld`); con
 *     `leyendoDesdeOAusente`, también vale que no exista.
 *   - `actualizadoEn`: exige que el ítem no haya cambiado desde que se leyó.
 *   - `sinRevisionMarca`: exige que no haya un guardado grande de la revisión a
 *     medias (`revisionMarca` no cambia `actualizadoEn`).
 *   - `claves`: salida de `partirClavesGsi` / `clavesAlbaranMeta`.
 * @returns {Promise<boolean>} `false` si no se cumple la condición.
 */
export async function transicionAlbaran(albaranId, opts) {
  const { desde, leyendoDesde, leyendoDesdeOAusente = false, actualizadoEn, sinRevisionMarca = false, ahora } = opts;
  const set = { ...(opts.set || {}), ...(opts.claves?.set || {}) };
  const remove = [...(opts.remove || []), ...(opts.claves?.remove || [])];
  if (set.actualizadoEn === undefined) set.actualizadoEn = ahora || new Date().toISOString();
  const { expr, nombres, valores } = expresionUpdate(set, remove);

  const estados = Array.isArray(desde) ? desde : [desde];
  const marcadores = estados.map((e, k) => {
    valores[`:d${k}`] = e;
    return `:d${k}`;
  });
  nombres['#estado'] = 'estado';
  const condiciones = [
    marcadores.length === 1 ? `#estado = ${marcadores[0]}` : `#estado IN (${marcadores.join(', ')})`,
  ];
  if (leyendoDesde !== undefined || leyendoDesdeOAusente) {
    nombres['#ld'] = 'leyendoDesde';
    if (leyendoDesde != null && leyendoDesde !== '') {
      valores[':ld'] = leyendoDesde;
      condiciones.push(leyendoDesdeOAusente ? '(#ld = :ld OR attribute_not_exists(#ld))' : '#ld = :ld');
    } else {
      condiciones.push('attribute_not_exists(#ld)');
    }
  }
  if (actualizadoEn !== undefined) {
    nombres['#act'] = 'actualizadoEn';
    valores[':act'] = actualizadoEn;
    condiciones.push('#act = :act');
  }
  if (sinRevisionMarca) {
    nombres['#rmarca'] = 'revisionMarca';
    condiciones.push('attribute_not_exists(#rmarca)');
  }

  try {
    await docClient.send(new UpdateCommand({
      TableName: tables.albaranesProveedor,
      Key: { PK: pkAlbaran(albaranId), SK: SK_META },
      UpdateExpression: expr,
      ConditionExpression: condiciones.join(' AND '),
      ExpressionAttributeNames: nombres,
      ExpressionAttributeValues: valores,
    }));
    return true;
  } catch (err) {
    if (esConflicto(err)) return false;
    throw err;
  }
}
