/**
 * Acceso a Igp_AlbaranesProveedor para lotes y albaranes (checkpoint C).
 *
 * Solo Get/Query/BatchGet por clave o índice, con paginación. Nada sale al
 * cliente sin pasar por `aResumen` / `aDetalle` / `aLoteResumen`, que son listas
 * blancas: nunca `PK`, `SK` ni atributos `gsi_*`.
 */

import { randomUUID } from 'node:crypto';
import {
  DeleteCommand,
  GetCommand,
  QueryCommand,
  TransactWriteCommand,
  UpdateCommand,
} from '@aws-sdk/lib-dynamodb';
import { docClient, tables } from '../db.js';
import { batchGetTodos, batchWriteTodos } from '../dynamo/lotes.js';
import {
  ESTADOS,
  ESTADOS_EN_CURSO,
  esConflicto,
  expresionUpdate,
  transicionAlbaran,
} from './estados.js';
import { aplicarClavesGsi } from '../clavesIndice.js';
import { comprobacionAlbaran } from './vinculo.js';
import {
  GSI_ALMACEN_CREADO,
  PREFIJO_INCIDENCIA,
  PREFIJO_LINEA,
  SK_META,
  TIPO_ALBARAN,
  clavesAlbaranMeta,
  normalizeWarehouseId,
  pkAlbaran,
  pkLote,
} from './keys.js';

const TABLA = () => tables.albaranesProveedor;

/** Máximo de operaciones de una TransactWriteItems. */
export const MAX_TRANSACCION = 100;

function error(status, mensaje) {
  return Object.assign(new Error(mensaje), { status });
}

async function getMeta(pk) {
  if (!pk) return null;
  const r = await docClient.send(new GetCommand({ TableName: TABLA(), Key: { PK: pk, SK: SK_META } }));
  return r.Item || null;
}

export function getLote(loteId) {
  return getMeta(pkLote(loteId));
}

export function getAlbaran(albaranId) {
  return getMeta(pkAlbaran(albaranId));
}

/**
 * Lote META y un albarán marcador por fichero, todo o nada.
 * @param {object} lote
 * @param {object[]} marcadores
 */
export async function crearLote(lote, marcadores) {
  const items = [lote, ...marcadores].map((Item) => ({
    Put: { TableName: TABLA(), Item, ConditionExpression: 'attribute_not_exists(PK)' },
  }));
  await docClient.send(new TransactWriteCommand({ TransactItems: items }));
}

async function queryPk(pk, { prefijo, proyeccion } = {}) {
  const out = [];
  let lastKey = null;
  do {
    const r = await docClient.send(new QueryCommand({
      TableName: TABLA(),
      KeyConditionExpression: prefijo ? 'PK = :pk AND begins_with(SK, :p)' : 'PK = :pk',
      ExpressionAttributeValues: { ':pk': pk, ...(prefijo && { ':p': prefijo }) },
      ...(proyeccion && { ProjectionExpression: proyeccion }),
      ...(lastKey && { ExclusiveStartKey: lastKey }),
    }));
    out.push(...(r.Items || []));
    lastKey = r.LastEvaluatedKey || null;
  } while (lastKey);
  return out;
}

/** Líneas `LINEA#nnn` del albarán, en orden. */
export async function getLineas(albaranId) {
  const pk = pkAlbaran(albaranId);
  if (!pk) return [];
  const items = await queryPk(pk, { prefijo: PREFIJO_LINEA });
  return items.sort((a, b) => String(a.SK).localeCompare(String(b.SK)));
}

/** Incidencias `INC#nnn` del albarán, en orden. */
export async function getIncidencias(albaranId) {
  const pk = pkAlbaran(albaranId);
  if (!pk) return [];
  const items = await queryPk(pk, { prefijo: PREFIJO_INCIDENCIA });
  return items.sort((a, b) => String(a.SK).localeCompare(String(b.SK)));
}

async function batchGetMetas(pks) {
  const claves = [...new Set(pks.filter(Boolean))].map((PK) => ({ PK, SK: SK_META }));
  if (claves.length === 0) return new Map();
  const items = await batchGetTodos(TABLA(), claves);
  return new Map(items.map((it) => [it.PK, it]));
}

/** META de los albaranes en el orden de `ids` (los que no existen no salen). */
export async function batchGetAlbaranes(ids) {
  const mapa = await batchGetMetas((ids || []).map(pkAlbaran));
  return (ids || []).map((id) => mapa.get(pkAlbaran(id))).filter(Boolean);
}

export async function batchGetLotes(ids) {
  const mapa = await batchGetMetas((ids || []).map(pkLote));
  return (ids || []).map((id) => mapa.get(pkLote(id))).filter(Boolean);
}

// ─── Bandeja ───

function codificarCursor(clave) {
  return Buffer.from(JSON.stringify(clave), 'utf8').toString('base64url');
}

const CAMPOS_CURSOR = ['PK', 'SK', 'gsi_almacen', 'gsi_creado_en'];

/** Clave de continuación del cursor; lanza 400 si no es válida o es de otro almacén. */
export function decodificarCursor(cursor, warehouseId) {
  let clave;
  try {
    clave = JSON.parse(Buffer.from(String(cursor), 'base64url').toString('utf8'));
  } catch {
    throw error(400, 'Cursor no válido');
  }
  const campos = clave && typeof clave === 'object' && !Array.isArray(clave) ? Object.keys(clave).sort() : [];
  const valido = campos.length === CAMPOS_CURSOR.length
    && CAMPOS_CURSOR.every((c) => typeof clave[c] === 'string' && clave[c] !== '')
    && clave.PK.startsWith('ALB#')
    && clave.SK === SK_META;
  if (!valido) throw error(400, 'Cursor no válido');
  if (clave.gsi_almacen !== warehouseId) throw error(400, 'El cursor es de otro almacén');
  return clave;
}

function claveDeItem(it) {
  return { PK: it.PK, SK: it.SK, gsi_almacen: it.gsi_almacen, gsi_creado_en: it.gsi_creado_en };
}

/**
 * Una página de la bandeja: Query sobre WarehouseId-CreadoEn-index, más
 * recientes primero, con el estado como filtro. La página puede venir corta o
 * vacía con cursor (el filtro se aplica después del `Limit`).
 * @returns {Promise<{ albaranes: object[], cursor: string|null }>}
 */
export async function listarBandeja({ warehouseId, estados = [], limite = 50, cursor = null }) {
  const wid = normalizeWarehouseId(warehouseId);
  const exclusiveStartKey = cursor ? decodificarCursor(cursor, wid) : null;
  const valores = { ':a': wid };
  const nombres = {};
  let filtro;
  if (estados.length) {
    nombres['#estado'] = 'estado';
    filtro = `#estado IN (${estados.map((e, i) => {
      valores[`:e${i}`] = e;
      return `:e${i}`;
    }).join(', ')})`;
  }
  const r = await docClient.send(new QueryCommand({
    TableName: TABLA(),
    IndexName: GSI_ALMACEN_CREADO,
    KeyConditionExpression: 'gsi_almacen = :a',
    ScanIndexForward: false,
    Limit: limite,
    ExpressionAttributeValues: valores,
    ...(filtro && { FilterExpression: filtro, ExpressionAttributeNames: nombres }),
    ...(exclusiveStartKey && { ExclusiveStartKey: exclusiveStartKey }),
  }));
  let items = r.Items || [];
  let siguiente = r.LastEvaluatedKey || null;
  if (items.length > limite) {
    items = items.slice(0, limite);
    siguiente = claveDeItem(items[items.length - 1]);
  }
  return { albaranes: items, cursor: siguiente ? codificarCursor(siguiente) : null };
}

// ─── Escrituras ───

/**
 * META de un albarán nuevo del lote, con sus atributos de índice.
 * @param {{ loteId: string, warehouseId: string }} lote
 * @param {{ albaranId: string, paginas: object[], estado: string, leyendoDesde?: string, ahora: string, fechaAlbaran: string }} datos
 */
export function itemAlbaranMeta(lote, { albaranId, paginas, estado, leyendoDesde, ahora, fechaAlbaran }) {
  const item = {
    PK: pkAlbaran(albaranId),
    SK: SK_META,
    tipo: TIPO_ALBARAN,
    albaranId,
    loteId: lote.loteId,
    warehouseId: lote.warehouseId,
    estado,
    paginas: paginas.map((r) => ({ archivo: r.archivo, pagina: r.pagina })),
    fechaAlbaran,
    creadoEn: ahora,
    actualizadoEn: ahora,
    ...(leyendoDesde && { leyendoDesde }),
  };
  return aplicarClavesGsi(item, clavesAlbaranMeta({ warehouseId: lote.warehouseId, creadoEn: ahora }));
}

/** Borra las `LINEA#` del albarán. */
export async function borrarLineas(albaranId) {
  const pk = pkAlbaran(albaranId);
  if (!pk) return;
  const lineas = await queryPk(pk, { prefijo: PREFIJO_LINEA, proyeccion: 'PK, SK' });
  for (const Key of lineas) {
    await docClient.send(new DeleteCommand({ TableName: TABLA(), Key: { PK: Key.PK, SK: Key.SK } }));
  }
}

/** Borra todo lo que cuelga del albarán (META, líneas y lo demás). */
export async function borrarAlbaran(albaranId) {
  const pk = pkAlbaran(albaranId);
  if (!pk) return;
  const items = await queryPk(pk, { proyeccion: 'PK, SK' });
  for (const Key of items) {
    await docClient.send(new DeleteCommand({ TableName: TABLA(), Key: { PK: Key.PK, SK: Key.SK } }));
  }
}

/**
 * Guarda el resultado de una lectura si el albarán sigue en `leyendo` con la
 * marca `leyendoDesde`: comprueba la marca, sustituye las líneas y cierra el
 * META con la misma condición.
 *
 * @param {string} albaranId
 * @param {string} leyendoDesde
 * @param {{ set: object, remove?: string[], claves?: object }} meta
 * @param {object[]} lineas ítems `LINEA#nnn` completos.
 * @returns {Promise<boolean>} `false` si otra lectura se ha quedado el albarán.
 */
export async function guardarLectura(albaranId, leyendoDesde, meta, lineas) {
  const ahora = new Date().toISOString();
  const sigue = await transicionAlbaran(albaranId, {
    desde: ESTADOS.LEYENDO,
    leyendoDesde,
    set: { actualizadoEn: ahora },
  });
  if (!sigue) return false;
  await borrarLineas(albaranId);
  if (lineas.length) await batchWriteTodos(TABLA(), lineas);
  return transicionAlbaran(albaranId, {
    desde: ESTADOS.LEYENDO,
    leyendoDesde,
    set: meta.set,
    remove: [...(meta.remove || []), 'leyendoDesde'],
    claves: meta.claves,
  });
}

/**
 * Sustituye todas las líneas del albarán si sigue como se vio (`desde` y
 * `actualizadoEn`), con el patrón de `guardarLectura`: se queda el albarán con
 * una marca nueva en `actualizadoEn`, cambia las líneas y cierra el META con
 * la misma condición sobre esa marca.
 *
 * @param {string} albaranId
 * @param {{ desde: string | string[], actualizadoEn: string }} condicion
 * @param {object[]} lineas ítems `LINEA#nnn` completos.
 * @param {{ set?: object, remove?: string[], claves?: object }} [meta]
 * @returns {Promise<boolean>} `false` si otro se ha adelantado (no se escribe nada).
 */
export async function reemplazarLineas(albaranId, condicion, lineas, meta = {}) {
  const marca = new Date().toISOString();
  const tomado = await transicionAlbaran(albaranId, {
    desde: condicion.desde,
    actualizadoEn: condicion.actualizadoEn,
    set: { actualizadoEn: marca },
  });
  if (!tomado) return false;
  await borrarLineas(albaranId);
  if (lineas.length) await batchWriteTodos(TABLA(), lineas);
  return transicionAlbaran(albaranId, {
    desde: condicion.desde,
    actualizadoEn: marca,
    set: { ...(meta.set || {}) },
    remove: meta.remove || [],
    claves: meta.claves,
  });
}

function fecharLineas(lineas, ahora) {
  return lineas.map((l) => {
    const item = {};
    for (const [k, v] of Object.entries(l)) if (v !== undefined) item[k] = v;
    item.actualizadoEn = ahora;
    return item;
  });
}

function condicionEstados(estados, nombres, valores, extra) {
  const lista = (estados || []).map((e, i) => {
    valores[`:d${i}`] = e;
    return `:d${i}`;
  });
  nombres['#estado'] = 'estado';
  const estado = lista.length === 1 ? '#estado = :d0' : `#estado IN (${lista.join(', ')})`;
  return extra ? `${extra} AND ${estado}` : estado;
}

/** Una marca más vieja que esto se puede retomar: el guardado que la puso ya no está. */
const VIGENCIA_MARCA_MS = 2 * 60 * 1000;

function marcaNueva() {
  return `${new Date().toISOString()}#${randomUUID()}`;
}

/** `false` si no se puede leer la fecha: se trata como vieja para poder retomarla. */
function marcaReciente(marca, ahora = Date.now()) {
  const corte = String(marca ?? '').indexOf('#');
  const t = Date.parse(corte > 0 ? String(marca).slice(0, corte) : '');
  if (!Number.isFinite(t)) return false;
  return ahora - t < VIGENCIA_MARCA_MS;
}

async function leerMetaFuerte(albaranId) {
  const r = await docClient.send(new GetCommand({
    TableName: TABLA(),
    Key: { PK: pkAlbaran(albaranId), SK: SK_META },
    ConsistentRead: true,
  }));
  return r.Item || null;
}

/**
 * Pone `revisionMarca` sin tocar `actualizadoEn`. No usa `transicionAlbaran`:
 * esa función publica siempre una versión nueva.
 * @returns {Promise<boolean>} `false` si la versión, el estado o la marca previa no cuadran.
 */
async function ponerMarca(pk, version, estados, marca, marcaPrevia) {
  const nombres = { '#act': 'actualizadoEn', '#marca': 'revisionMarca' };
  const valores = { ':ver': version, ':marca': marca };
  const extra = marcaPrevia
    ? '#act = :ver AND #marca = :previa'
    : '#act = :ver AND attribute_not_exists(#marca)';
  if (marcaPrevia) valores[':previa'] = marcaPrevia;
  const cond = condicionEstados(estados, nombres, valores, extra);
  try {
    await docClient.send(new UpdateCommand({
      TableName: TABLA(),
      Key: { PK: pk, SK: SK_META },
      UpdateExpression: 'SET #marca = :marca',
      ConditionExpression: cond,
      ExpressionAttributeNames: nombres,
      ExpressionAttributeValues: valores,
    }));
    return true;
  } catch (err) {
    if (esConflicto(err)) return false;
    throw err;
  }
}

/**
 * Guarda las líneas de la revisión sin borrar antes de escribir.
 *
 * Si cabe en 100 operaciones: una TransactWrite (META + un Put por línea nueva
 * + un Delete de cada `LINEA#` que sobre), condicionada a `actualizadoEn`.
 * Si no cabe: cerrojo `revisionMarca` que no cambia `actualizadoEn`, BatchWrite
 * de las nuevas, borrado de las que sobran y cierre condicionado a esa marca
 * y a la misma versión. Si el BatchWrite falla, las viejas se quedan.
 *
 * @returns {Promise<boolean>} `false` si la condición no se cumple.
 * @throws 409 «Hay un guardado en curso» si la marca es reciente y no es un reintento.
 */
export async function guardarRevision(albaranId, { version, estados, set, remove = [], claves, lineas, reintentar = false }) {
  const pk = pkAlbaran(albaranId);
  const viejas = await getLineas(albaranId);
  const nuevas = new Set(lineas.map((l) => l.SK));
  const sobran = viejas.filter((v) => !nuevas.has(v.SK));
  const quitar = [...new Set([...(remove || []), ...(claves?.remove || [])])];
  const poner = { ...(set || {}), ...(claves?.set || {}) };
  if (1 + lineas.length + sobran.length <= MAX_TRANSACCION) {
    const ahora = new Date().toISOString();
    return transaccionRevision(pk, version, estados, { ...poner, actualizadoEn: ahora }, quitar, fecharLineas(lineas, ahora), sobran);
  }
  const visto = await leerMetaFuerte(albaranId);
  const previa = visto?.revisionMarca || null;
  if (previa && marcaReciente(previa) && !reintentar) throw error(409, 'Hay un guardado en curso');
  const marca = marcaNueva();
  const tomado = await ponerMarca(pk, version, estados, marca, previa);
  if (!tomado) {
    const otra = await leerMetaFuerte(albaranId);
    const ajena = otra?.revisionMarca;
    const sigue = otra?.actualizadoEn === version && (estados || []).includes(otra?.estado);
    if (ajena && sigue && marcaReciente(ajena) && !reintentar) throw error(409, 'Hay un guardado en curso');
    return false;
  }
  const ahora = new Date().toISOString();
  const escritas = fecharLineas(lineas, ahora);
  if (escritas.length) await batchWriteTodos(TABLA(), escritas);
  for (const s of sobran) {
    await docClient.send(new DeleteCommand({ TableName: TABLA(), Key: { PK: s.PK, SK: s.SK } }));
  }
  return cerrarRevision(pk, marca, version, estados, { ...poner, actualizadoEn: ahora }, quitar);
}

async function transaccionRevision(pk, version, estados, set, remove, lineas, sobran) {
  const u = expresionUpdate(set, remove);
  const nombres = { ...u.nombres };
  const valores = { ...u.valores, ':ver': version };
  nombres['#act'] = 'actualizadoEn';
  const cond = condicionEstados(estados, nombres, valores, '#act = :ver');
  const ops = [{
    Update: {
      TableName: TABLA(),
      Key: { PK: pk, SK: SK_META },
      UpdateExpression: u.expr,
      ConditionExpression: cond,
      ExpressionAttributeNames: nombres,
      ExpressionAttributeValues: valores,
    },
  }];
  for (const Item of lineas) ops.push({ Put: { TableName: TABLA(), Item } });
  for (const s of sobran) ops.push({ Delete: { TableName: TABLA(), Key: { PK: s.PK, SK: s.SK } } });
  try {
    await docClient.send(new TransactWriteCommand({ TransactItems: ops }));
    return true;
  } catch (err) {
    if (esConflicto(err)) return false;
    throw err;
  }
}

async function cerrarRevision(pk, marca, version, estados, set, remove) {
  const u = expresionUpdate(set, remove);
  const nombres = { ...u.nombres, '#marca': 'revisionMarca', '#act': 'actualizadoEn' };
  const valores = { ...u.valores, ':marca': marca, ':ver': version };
  const cond = condicionEstados(estados, nombres, valores, '#marca = :marca AND #act = :ver');
  try {
    await docClient.send(new UpdateCommand({
      TableName: TABLA(),
      Key: { PK: pk, SK: SK_META },
      UpdateExpression: u.expr,
      ConditionExpression: cond,
      ExpressionAttributeNames: nombres,
      ExpressionAttributeValues: valores,
    }));
    return true;
  } catch (err) {
    if (esConflicto(err)) return false;
    throw err;
  }
}

/**
 * Aplica una nueva separación en una sola transacción: el lote con su versión y
 * cada albarán con el estado en que se vio.
 *
 * @param {{
 *   lote: object, version: string, set: object,
 *   actualizar: Array<{ albaranId: string, estadoVisto: string, set: object, remove?: string[], claves?: object }>,
 *   crear: object[],
 *   borrar: Array<{ albaranId: string, estadoVisto: string }>,
 * }} cambios
 * @throws 409 si el lote o algún albarán ha cambiado.
 */
export async function aplicarSeparacion({ lote, version, set, actualizar, crear, borrar }) {
  const ops = [];
  const loteUpd = expresionUpdate(set);
  ops.push({
    Update: {
      TableName: TABLA(),
      Key: { PK: lote.PK, SK: SK_META },
      UpdateExpression: loteUpd.expr,
      ConditionExpression: '#ver = :ver',
      ExpressionAttributeNames: { ...loteUpd.nombres, '#ver': 'actualizadoEn' },
      ExpressionAttributeValues: { ...loteUpd.valores, ':ver': version },
    },
  });
  for (const a of actualizar) {
    const u = expresionUpdate(
      { ...a.set, ...(a.claves?.set || {}) },
      [...(a.remove || []), ...(a.claves?.remove || [])],
    );
    ops.push({
      Update: {
        TableName: TABLA(),
        Key: { PK: pkAlbaran(a.albaranId), SK: SK_META },
        UpdateExpression: u.expr,
        ConditionExpression: '#estado = :visto',
        ExpressionAttributeNames: { ...u.nombres, '#estado': 'estado' },
        ExpressionAttributeValues: { ...u.valores, ':visto': a.estadoVisto },
      },
    });
  }
  for (const Item of crear) {
    ops.push({ Put: { TableName: TABLA(), Item, ConditionExpression: 'attribute_not_exists(PK)' } });
  }
  for (const b of borrar) {
    ops.push({
      Delete: {
        TableName: TABLA(),
        Key: { PK: pkAlbaran(b.albaranId), SK: SK_META },
        ConditionExpression: '#estado = :visto',
        ExpressionAttributeNames: { '#estado': 'estado' },
        ExpressionAttributeValues: { ':visto': b.estadoVisto },
      },
    });
  }
  if (ops.length > MAX_TRANSACCION) {
    throw error(400, 'Demasiados cambios a la vez: guarda la separación en dos pasos');
  }
  try {
    await docClient.send(new TransactWriteCommand({ TransactItems: ops }));
  } catch (err) {
    if (esConflicto(err)) throw error(409, 'El lote ha cambiado mientras lo editabas: recárgalo');
    throw err;
  }
}

/**
 * Recuenta `numAlbaranes`, `numLeidos` y `numError` con los albaranes de la
 * separación. No toca `actualizadoEn`: es la versión de la separación.
 */
export async function recalcularContadoresLote(loteId) {
  const lote = await getLote(loteId);
  if (!lote) return null;
  const ids = (lote.separacion || []).map((g) => g.albaranId);
  const albaranes = await batchGetAlbaranes(ids);
  const p = progresoDe(albaranes);
  try {
    await docClient.send(new UpdateCommand({
      TableName: TABLA(),
      Key: { PK: lote.PK, SK: SK_META },
      UpdateExpression: 'SET numAlbaranes = :n, numLeidos = :l, numError = :e',
      ConditionExpression: 'attribute_exists(PK)',
      ExpressionAttributeValues: { ':n': p.total, ':l': p.leidos, ':e': p.error },
    }));
  } catch (err) {
    if (!esConflicto(err)) throw err;
  }
  return p;
}

// ─── Vistas (listas blancas) ───

export function progresoDe(albaranes) {
  const p = { total: 0, leidos: 0, error: 0, enCurso: 0 };
  for (const a of albaranes || []) {
    // Un descartado sigue en el lote, pero no es lectura ni error ni trabajo en curso.
    if (a.estado === ESTADOS.DESCARTADO) continue;
    p.total += 1;
    if (a.estado === ESTADOS.ERROR_LECTURA) p.error += 1;
    else if (ESTADOS_EN_CURSO.includes(a.estado)) p.enCurso += 1;
    else p.leidos += 1;
  }
  return p;
}

const nulo = (v) => (v === undefined || v === '' ? null : v);

export function aPedidoRef(p) {
  if (!p || typeof p !== 'object' || !p.serie) return null;
  return {
    serie: p.serie,
    numero: Number(p.numero),
    fecha: nulo(p.fecha),
    origen: nulo(p.origen),
    supplierId: nulo(p.supplierId),
    puntuacion: p.puntuacion ?? null,
    manual: p.manual === true,
    elegidoEn: nulo(p.elegidoEn),
  };
}

export function aDuplicado(d) {
  if (!d || typeof d !== 'object' || !d.en) return null;
  return {
    en: d.en,
    referencia: nulo(d.referencia),
    albaranId: nulo(d.albaranId),
    estado: nulo(d.estado),
    serie: nulo(d.serie),
    numero: d.numero ?? null,
    fecha: nulo(d.fecha),
    warehouseId: nulo(d.warehouseId),
    comprobadoEn: nulo(d.comprobadoEn),
  };
}

export function aCandidato(c) {
  const d = c?.desglose || {};
  return {
    serie: c.serie,
    numero: Number(c.numero),
    fecha: nulo(c.fecha),
    status: nulo(c.status),
    origen: nulo(c.origen),
    importe: c.importe ?? null,
    numLineas: Number(c.numLineas) || 0,
    puntuacion: c.puntuacion ?? 0,
    porcentaje: c.porcentaje ?? Math.round((c.puntuacion ?? 0) * 100),
    desglose: { fecha: d.fecha ?? null, productos: d.productos ?? null, importe: d.importe ?? null },
    motivos: Array.isArray(c.motivos) ? c.motivos.map(String) : [],
  };
}

export function aResumen(meta) {
  if (!meta) return null;
  const avisos = Array.isArray(meta.avisos) ? meta.avisos : [];
  return {
    albaranId: meta.albaranId,
    loteId: meta.loteId,
    warehouseId: meta.warehouseId,
    estado: meta.estado,
    motivoError: nulo(meta.motivoError),
    faseError: nulo(meta.faseError),
    creadoEn: meta.creadoEn,
    actualizadoEn: meta.actualizadoEn,
    supplierId: nulo(meta.supplierId),
    proveedorNombre: nulo(meta.proveedorNombre),
    proveedorManual: meta.proveedorManual === true,
    cifLeido: nulo(meta.cifLeido),
    proveedorNombreLeido: nulo(meta.proveedorNombreLeido),
    numeroProveedor: nulo(meta.numeroProveedor),
    fechaProveedor: nulo(meta.fechaProveedor),
    fechaAlbaran: nulo(meta.fechaAlbaran),
    totalesLeidos: meta.totalesLeidos
      ? {
        base: meta.totalesLeidos.base ?? null,
        iva: meta.totalesLeidos.iva ?? null,
        total: meta.totalesLeidos.total ?? null,
      }
      : null,
    iaUsada: meta.iaUsada === true,
    numPaginas: Array.isArray(meta.paginas) ? meta.paginas.length : 0,
    avisos: avisos.map((a) => ({ tipo: a.tipo, nivel: a.nivel, texto: a.texto })),
    numAvisos: Number.isFinite(meta.numAvisos) ? meta.numAvisos : avisos.length,
    pedido: aPedidoRef(meta.pedido),
    sinPedido: meta.sinPedido === true,
    numCandidatos: Number.isFinite(meta.numCandidatos)
      ? meta.numCandidatos
      : (Array.isArray(meta.candidatos) ? meta.candidatos.length : 0),
    duplicado: aDuplicado(meta.duplicado),
    agoraSerie: meta.agoraNumero != null ? nulo(meta.agoraSerie) : null,
    agoraNumero: meta.agoraNumero ?? null,
    descarte: meta.descarteMotivo
      ? {
        motivo: meta.descarteMotivo,
        comentario: nulo(meta.descarteComentario),
        usuario: nulo(meta.descarteUsuario),
        fecha: nulo(meta.descarteFecha),
        estadoAnterior: nulo(meta.estadoAnterior),
      }
      : null,
    cambiosAlmacen: (Array.isArray(meta.cambiosAlmacen) ? meta.cambiosAlmacen : [])
      .filter((c) => c && c.desde && c.hacia && c.fecha)
      .slice(-20)
      .map((c) => ({
        desde: String(c.desde),
        hacia: String(c.hacia),
        usuario: nulo(c.usuario),
        fecha: String(c.fecha),
      })),
  };
}

/**
 * @param {object} meta
 * @param {{ config?: { diasAvisoFecha: number } }} [opts] para la comprobación de la fecha.
 */
export function aDetalle(meta, { config } = {}) {
  if (!meta) return null;
  return {
    ...aResumen(meta),
    empresaId: nulo(meta.empresaId),
    numeroProveedorNorm: nulo(meta.numeroProveedorNorm),
    paginas: (meta.paginas || []).map((r) => ({ archivo: r.archivo, pagina: r.pagina })),
    candidatos: (Array.isArray(meta.candidatos) ? meta.candidatos : []).map(aCandidato),
    vinculoCalculadoEn: nulo(meta.vinculoCalculadoEn),
    lineasPrecargadas: nulo(meta.lineasPrecargadas),
    revisadoPor: nulo(meta.revisadoPor),
    confirmadoPor: nulo(meta.confirmadoPor),
    confirmadoEn: nulo(meta.confirmadoEn),
    agoraNumeroReservado: meta.agoraNumeroReservado ?? null,
    numIncidencias: Number.isFinite(meta.numIncidencias) ? meta.numIncidencias : 0,
    faltas: (Array.isArray(meta.faltas) ? meta.faltas : []).map((f) => ({
      pedidoLineIndex: Number(f?.pedidoLineIndex),
      decisionFalta: f?.decisionFalta === 'servida' ? 'servida' : 'pendiente',
      sustituye: f?.sustituye === true,
    })),
    comprobacion: comprobacionAlbaran(meta, config),
  };
}

export function aLinea(it) {
  return {
    indice: it.indice,
    descripcionLeida: nulo(it.descripcionLeida),
    cantidadLeida: it.cantidadLeida ?? null,
    precioLeido: it.precioLeido ?? null,
    importeLeido: it.importeLeido ?? null,
    cantidad: it.cantidad ?? 0,
    precio: it.precio ?? 0,
    productId: nulo(it.productId),
    productName: nulo(it.productName),
    purchaseUnitId: nulo(it.purchaseUnitId),
    purchaseUnitName: nulo(it.purchaseUnitName),
    pedidoLineIndex: it.pedidoLineIndex ?? null,
    precargada: it.precargada === true,
  };
}

/**
 * @param {object} lote META.
 * @param {object[]} [albaranes] META de su separación; sin ellos el progreso sale
 *   de los contadores guardados.
 */
export function aLoteResumen(lote, albaranes) {
  if (!lote) return null;
  const numAlbaranes = Number(lote.numAlbaranes) || 0;
  const numLeidos = Number(lote.numLeidos) || 0;
  const numError = Number(lote.numError) || 0;
  const progreso = albaranes
    ? progresoDe(albaranes)
    : {
      total: numAlbaranes,
      leidos: numLeidos,
      error: numError,
      enCurso: Math.max(0, numAlbaranes - numLeidos - numError),
    };
  return {
    loteId: lote.loteId,
    warehouseId: lote.warehouseId,
    estado: lote.estado,
    motivoError: nulo(lote.motivoError),
    creadoEn: lote.creadoEn,
    creadoPorNombre: nulo(lote.creadoPorNombre),
    numPaginas: Number(lote.numPaginas) || 0,
    numAlbaranes: albaranes ? progreso.total : numAlbaranes,
    numLeidos: albaranes ? progreso.leidos : numLeidos,
    numError: albaranes ? progreso.error : numError,
    progreso,
  };
}
