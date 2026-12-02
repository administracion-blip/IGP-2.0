/**
 * Incidencias de un albarán (`INC#nnn`). Cada escritura va en una TransactWrite
 * con la versión del META: actualiza `numIncidencias` y `actualizadoEn`.
 * No escribe `PRECIO#` ni en Ágora.
 */

import { TransactWriteCommand } from '@aws-sdk/lib-dynamodb';
import { docClient, tables } from '../db.js';
import { aplicarClavesGsi, diaIso } from '../clavesIndice.js';
import { esConflicto, expresionUpdate } from './estados.js';
import {
  SK_META,
  clavesIncidencia,
  normalizeProductId,
  normalizeSupplierId,
  pkAlbaran,
  skIncidencia,
} from './keys.js';
import { getIncidencias } from './store.js';

export const TIPOS_INCIDENCIA = Object.freeze([
  'no_recibido',
  'cantidad_incorrecta',
  'producto_defectuoso',
  'precio_incorrecto',
  'otro',
]);

export const ESTADOS_INCIDENCIA = Object.freeze(['abierta', 'cerrada']);

const MAX_COMENTARIO = 500;

function error(status, mensaje) {
  return Object.assign(new Error(mensaje), { status });
}

function texto(v) {
  return v == null ? '' : String(v).trim();
}

function nulo(v) {
  return v === undefined || v === '' ? null : v;
}

/** Lista blanca de una incidencia. `n` sale del SK. */
export function aIncidencia(it) {
  const n = Number(String(it?.SK || '').slice(4));
  return {
    n: Number.isInteger(n) ? n : null,
    tipoIncidencia: nulo(it?.tipoIncidencia),
    lineaIndice: it?.lineaIndice ?? null,
    productId: nulo(it?.productId),
    comentario: nulo(it?.comentario),
    estado: nulo(it?.estado),
    supplierId: nulo(it?.supplierId),
    warehouseId: nulo(it?.warehouseId),
    albaranFecha: nulo(it?.albaranFecha),
    creadoPor: nulo(it?.creadoPor),
    creadoEn: nulo(it?.creadoEn),
    cerradoPor: nulo(it?.cerradoPor),
    cerradoEn: nulo(it?.cerradoEn),
  };
}

function comentarioValido(valor, obligatorio) {
  if (valor == null || valor === '') {
    if (obligatorio) throw error(400, 'El comentario es obligatorio');
    return null;
  }
  if (typeof valor !== 'string') throw error(400, 'El comentario es obligatorio');
  const s = valor.trim();
  if (!s) throw error(400, 'El comentario es obligatorio');
  if (s.length > MAX_COMENTARIO) throw error(400, 'El comentario no puede pasar de 500 caracteres');
  return s;
}

function tipoValido(valor, obligatorio) {
  if (valor == null || valor === '') {
    if (obligatorio) throw error(400, 'Tipo de incidencia no válido');
    return null;
  }
  const s = texto(valor);
  if (!TIPOS_INCIDENCIA.includes(s)) throw error(400, 'Tipo de incidencia no válido');
  return s;
}

function lineaIndiceValido(valor) {
  if (valor == null || valor === '') return null;
  const n = Number(valor);
  if (!Number.isInteger(n) || n < 0 || n > 999) throw error(400, 'La línea de la incidencia no es válida');
  return n;
}

function exigirCabecera(meta) {
  const supplierId = normalizeSupplierId(meta?.supplierId);
  if (!supplierId) throw error(400, 'El albarán no tiene proveedor');
  const fecha = diaIso(meta?.fechaAlbaran);
  if (!fecha) throw error(400, 'El albarán no tiene fecha');
  return { supplierId, fecha };
}

function numeroDe(it) {
  const n = Number(String(it?.SK || '').slice(4));
  return Number.isInteger(n) ? n : 0;
}

async function transaccion(ops) {
  try {
    await docClient.send(new TransactWriteCommand({ TransactItems: ops }));
    return true;
  } catch (err) {
    if (esConflicto(err)) return false;
    throw err;
  }
}

function updateMeta(pk, version, estados, set) {
  const u = expresionUpdate(set);
  const nombres = { ...u.nombres, '#act': 'actualizadoEn', '#estado': 'estado' };
  const valores = { ...u.valores, ':ver': version };
  estados.forEach((e, i) => { valores[`:d${i}`] = e; });
  const estado = estados.length === 1 ? '#estado = :d0' : `#estado IN (${estados.map((_, i) => `:d${i}`).join(', ')})`;
  return {
    Update: {
      TableName: tables.albaranesProveedor,
      Key: { PK: pk, SK: SK_META },
      UpdateExpression: u.expr,
      ConditionExpression: `#act = :ver AND ${estado}`,
      ExpressionAttributeNames: nombres,
      ExpressionAttributeValues: valores,
    },
  };
}

/**
 * @returns {Promise<boolean>} `false` si la versión ya no vale.
 */
export async function crearIncidencia(meta, body, usuarioId, estados) {
  const { supplierId, fecha } = exigirCabecera(meta);
  const tipoIncidencia = tipoValido(body?.tipoIncidencia, true);
  const comentario = comentarioValido(body?.comentario, true);
  const lineaIndice = lineaIndiceValido(body?.lineaIndice);
  const productId = normalizeProductId(body?.productId);
  const existentes = await getIncidencias(meta.albaranId);
  const n = existentes.reduce((max, it) => Math.max(max, numeroDe(it)), 0) + 1;
  const sk = skIncidencia(n);
  if (!sk) throw error(400, 'Hay demasiadas incidencias');
  const ahora = new Date().toISOString();
  const item = aplicarClavesGsi({
    PK: pkAlbaran(meta.albaranId),
    SK: sk,
    tipoIncidencia,
    comentario,
    estado: 'abierta',
    supplierId,
    warehouseId: meta.warehouseId,
    albaranFecha: fecha,
    creadoPor: usuarioId || 'desconocido',
    creadoEn: ahora,
  }, clavesIncidencia({ supplierId, albaranFecha: fecha, albaranId: meta.albaranId, n }));
  if (lineaIndice != null) item.lineaIndice = lineaIndice;
  if (productId) item.productId = productId;
  if (!item.gsi_proveedor || !item.gsi_fecha) throw error(400, 'El albarán no tiene proveedor');
  const ok = await transaccion([
    {
      Put: {
        TableName: tables.albaranesProveedor,
        Item: item,
        ConditionExpression: 'attribute_not_exists(PK)',
      },
    },
    updateMeta(pkAlbaran(meta.albaranId), meta.actualizadoEn, estados, {
      numIncidencias: existentes.length + 1,
      actualizadoEn: ahora,
    }),
  ]);
  return ok;
}

/**
 * @returns {Promise<boolean>} `false` si la versión ya no vale.
 */
export async function actualizarIncidencia(meta, n, body, usuarioId, estados) {
  const sk = skIncidencia(n);
  if (!sk) throw error(400, 'Incidencia no encontrada');
  const actuales = await getIncidencias(meta.albaranId);
  const actual = actuales.find((it) => it.SK === sk);
  if (!actual) throw error(404, 'Incidencia no encontrada');
  const set = {};
  const remove = [];
  const tipo = tipoValido(body?.tipoIncidencia, false);
  if (tipo) set.tipoIncidencia = tipo;
  if (body?.comentario != null) set.comentario = comentarioValido(body.comentario, true);
  if (body?.estado != null && body.estado !== '') {
    const estado = texto(body.estado);
    if (!ESTADOS_INCIDENCIA.includes(estado)) throw error(400, 'El estado de la incidencia no es válido');
    set.estado = estado;
    if (estado === 'cerrada') {
      set.cerradoPor = usuarioId || 'desconocido';
      set.cerradoEn = new Date().toISOString();
    } else {
      remove.push('cerradoPor', 'cerradoEn');
    }
  }
  if (!Object.keys(set).length && !remove.length) throw error(400, 'No hay nada que cambiar');
  const u = expresionUpdate(set, remove);
  const ahora = new Date().toISOString();
  const ok = await transaccion([
    {
      Update: {
        TableName: tables.albaranesProveedor,
        Key: { PK: pkAlbaran(meta.albaranId), SK: sk },
        UpdateExpression: u.expr,
        ConditionExpression: 'attribute_exists(PK)',
        ExpressionAttributeNames: u.nombres,
        ExpressionAttributeValues: u.valores,
      },
    },
    updateMeta(pkAlbaran(meta.albaranId), meta.actualizadoEn, estados, {
      numIncidencias: actuales.length,
      actualizadoEn: ahora,
    }),
  ]);
  return ok;
}

/**
 * @returns {Promise<boolean>} `false` si la versión ya no vale.
 */
export async function borrarIncidencia(meta, n, estados) {
  const sk = skIncidencia(n);
  if (!sk) throw error(404, 'Incidencia no encontrada');
  const actuales = await getIncidencias(meta.albaranId);
  if (!actuales.some((it) => it.SK === sk)) throw error(404, 'Incidencia no encontrada');
  const ahora = new Date().toISOString();
  return transaccion([
    {
      Delete: {
        TableName: tables.albaranesProveedor,
        Key: { PK: pkAlbaran(meta.albaranId), SK: sk },
        ConditionExpression: 'attribute_exists(PK)',
      },
    },
    updateMeta(pkAlbaran(meta.albaranId), meta.actualizadoEn, estados, {
      numIncidencias: Math.max(0, actuales.length - 1),
      actualizadoEn: ahora,
    }),
  ]);
}
